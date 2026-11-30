/**
 * 漫畫狗 dogemanga.com
 * 结构参考 keiyoushi 的 dogemanga 扩展：
 *   列表/搜索走 JSON 接口 /_search（返回 manga_cards 片段 + next 翻页地址）
 *   详情 /m/{id}?l=en，章节在 #site-manga__tab-pane-all .site-manga-thumbnail__link
 *   阅读页把整话图片放在隐藏 img 的 data-page-image-url 上
 */
class DogeManga extends ComicSource {
    name = "漫畫狗"
    key = "dogemanga"
    version = "1.2.0"
    minAppVersion = "1.6.0"
    url = ""

    base = "https://dogemanga.com"
    pageSize = 24

    // id -> 标题，用于条目 503 时按标题找同作品
    _titles = {}

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Referer": "https://dogemanga.com/",
        "X-Requested-With": "XMLHttpRequest",
        "Accept": "application/json, text/javascript, */*; q=0.01",
    }

    async sleep(ms) {
        return new Promise((resolve) => {
            setTimeout(resolve, ms)
        })
    }

    async getHtml(url, tries) {
        // 站点会偶发 503（Cloudflare 限速 + 部分条目自身渲染失败），多试几次并留间隔
        let last = 0
        let n = tries || 3
        for (let i = 0; i < n; i++) {
            let res = await Network.get(url, this.headers)
            last = res.status
            if (res.status === 200) return res.body
            if (res.status < 500) break
            if (i + 1 < n) await this.sleep(400 * (i + 1))
        }
        let err = new Error(`HTTP ${last}: ${url}`)
        err.status = last
        throw err
    }

    parseList(html) {
        let doc = new HtmlDocument(html)
        let comics = []
        let seen = {}
        for (let card of doc.querySelectorAll(".site-card")) {
            let id = card.attributes["data-manga-id"] || ""
            if (!id) {
                let a = card.querySelector('a[href*="/m/"]')
                if (!a) continue
                let m = (a.attributes["href"] || "").match(/\/m\/([A-Za-z0-9_-]+)/)
                if (!m) continue
                id = m[1]
            }
            if (seen[id]) continue

            let img = card.querySelector("img")
            let t = card.querySelector(".card-title a")
            // 站点保留的空卡片（作品已下架）直接跳过
            if (!t && !img) continue
            seen[id] = true

            let title = t ? t.text.trim() : (img ? (img.attributes["alt"] || "") : "")
            this._titles[id] = title
            comics.push(new Comic({
                id: id,
                title: title,
                cover: this.base + "/images/manga-thumbnails/" + id + ".jpg",
            }))
        }
        doc.dispose()
        return comics
    }

    // 按标题搜索，尝试其它同作品条目（排除自身），返回第一个能打开的
    async findUsableEntry(badId, title) {
        let body = ""
        try {
            body = await this.getHtml(`${this.base}/_search?q=${encodeURIComponent(title)}`)
        } catch (e) {
            return null
        }
        let data = JSON.parse(body)
        let cards = this.parseList((data.manga_cards || []).join(""))

        let tried = 0
        for (let c of cards) {
            if (c.id === badId) continue
            if (tried >= 4) break
            tried++
            try {
                let html = await this.getHtml(`${this.base}/m/${c.id}?l=en`, 1)
                return { id: c.id, html: html }
            } catch (e) {
                await this.sleep(300)
            }
        }
        return null
    }

    // /_search 系列接口：返回 { manga_cards: [html...], next: url|null }
    async searchJson(url, page) {
        let body = await this.getHtml(url)
        let data = JSON.parse(body)
        let html = (data.manga_cards || []).join("")
        let comics = this.parseList(html)
        return {
            comics: comics,
            maxPage: data.next ? page + 1 : page,
        }
    }

    // ---------- 发现页 ----------

    explore = [
        {
            title: "熱門",
            type: "multiPartPage",
            load: async () => {
                let r = await this.searchJson(this.base + "/_search", 1)
                return [{ title: "熱門", comics: r.comics }]
            },
        },
        {
            title: "最新",
            type: "multiPartPage",
            load: async () => {
                let r = await this.searchJson(this.base + "/_search?s=1", 1)
                return [{ title: "最新", comics: r.comics }]
            },
        },
    ]

    // ---------- 分类 ----------

    category = {
        title: "分类",
        parts: [
            {
                name: "浏览",
                type: "fixed",
                categories: [
                    { label: "熱門", target: { page: "category", attributes: { category: "hot" } } },
                    { label: "最新", target: { page: "category", attributes: { category: "new" } } },
                ],
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            let url = category === "new" ? `${this.base}/_search?s=1` : `${this.base}/_search`
            return this.searchJson(url, page)
        },
    }

    // ---------- 搜索 ----------

    search = {
        load: async (keyword, options, page) => {
            let offset = (page - 1) * this.pageSize
            let url = `${this.base}/_search?q=${encodeURIComponent(keyword)}`
            if (offset > 0) url += `&o=${offset}`
            return this.searchJson(url, page)
        },
        enableTagsSuggestions: false,
    }

    // ---------- 详情与阅读 ----------

    comic = {
        loadInfo: async (id) => {
            let html = ""
            try {
                html = await this.getHtml(`${this.base}/m/${id}?l=en`)
            } catch (e) {
                // 站点上同一部作品常有简/繁两个条目，其中一个会稳定 503，换另一个
                let title = this._titles[id] || ""
                if (title) {
                    let alt = await this.findUsableEntry(id, title)
                    if (alt) {
                        id = alt.id
                        html = alt.html
                    }
                }
                if (!html) {
                    let tip = title
                        ? `该作品当前条目异常（HTTP ${e.status || "503"}），且未找到可用的同名条目`
                        : `该作品当前条目异常（HTTP ${e.status || "503"}）。请从列表重新进入，或换其他源阅读`
                    throw new Error(tip)
                }
            }
            let doc = new HtmlDocument(html)

            let card = doc.querySelector(".site-main-content > .site-card")
            let titleEl = card ? card.querySelector(".site-card__manga-title") : null
            let coverEl = card ? card.querySelector("img.site-manga__cover-image") : null
            let briefEl = card ? card.querySelector(".site-card__brief") : null

            let title = titleEl ? titleEl.text.trim() : ""
            if (!title) {
                let tm = html.match(/<title>([^<]*)<\/title>/)
                if (tm) title = tm[1].replace(/\s*-\s*漫畫狗\s*$/, "").replace(/\s*-\s*Doge Manga\s*$/, "").trim()
            }

            let cover = coverEl ? (coverEl.attributes["src"] || "") : ""
            if (!cover) {
                let om = html.match(/property="og:image"\s+content="([^"]+)"/)
                if (om) cover = om[1]
            }

            let tags = {}
            let authors = []
            if (card) {
                for (let a of card.querySelectorAll("h4 a")) {
                    let t = a.text.trim()
                    if (t) authors.push(t)
                }
            }
            if (authors.length > 0) tags["作者"] = authors

            // 章节：来自「全部章节」面板
            let chapters = {}
            let arr = []
            for (let a of doc.querySelectorAll("#site-manga__tab-pane-all .site-manga-thumbnail__link")) {
                let href = a.attributes["href"] || ""
                let pid = href.split("?")[0].split("/").filter((s) => s !== "").pop()
                if (!pid) continue
                let sp = a.querySelector("span.text-center")
                arr.push([pid, sp ? sp.text.trim() : pid])
            }
            for (let i = arr.length - 1; i >= 0; i--) {
                chapters[arr[i][0]] = arr[i][1]
            }

            let info = new ComicDetails({
                title: title || `漫画 ${id}`,
                cover: cover,
                description: briefEl ? briefEl.text.trim() : "",
                tags: tags,
                chapters: chapters,
            })
            doc.dispose()
            return info
        },

        loadEp: async (comicId, epId) => {
            let html = await this.getHtml(`${this.base}/p/${epId}`)
            let doc = new HtmlDocument(html)
            let images = []
            for (let img of doc.querySelectorAll("img.site-reader__image[data-page-image-url]")) {
                let u = img.attributes["data-page-image-url"]
                if (u) images.push(u)
            }
            doc.dispose()

            if (images.length === 0) {
                // 兜底：属性顺序不同
                let re = /data-page-index="(\d+)"[^>]*data-page-image-url="([^"]+)"/g
                let m
                let tmp = []
                while ((m = re.exec(html)) != null) tmp.push([parseInt(m[1]), m[2]])
                tmp.sort((a, b) => a[0] - b[0])
                images = tmp.map((x) => x[1])
            }
            if (images.length === 0) throw "未解析到章节图片"
            return { images: images }
        },
    }
}
