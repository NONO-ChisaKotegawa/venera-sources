/**
 * W漫画 www.wmanhua.com
 * 结构：服务端渲染；阅读页用 totalPages + imgBaseUrl 拼图片地址
 */
class WManHua extends ComicSource {
    name = "W漫画"
    key = "wmanhua"
    version = "1.1.0"
    minAppVersion = "1.6.0"
    url = ""

    base = "https://www.wmanhua.com"

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Referer": "https://www.wmanhua.com/",
    }

    async getHtml(url) {
        let res = await Network.get(url, this.headers)
        if (res.status !== 200) throw `HTTP ${res.status}: ${url}`
        return res.body
    }

    parseList(html) {
        let doc = new HtmlDocument(html)
        let comics = []
        let seen = {}
        for (let a of doc.querySelectorAll('a[href*="/comic/"]')) {
            let href = a.attributes["href"] || ""
            let m = href.match(/\/comic\/(\d+)\.html/)
            if (!m) continue
            let id = m[1]
            if (seen[id]) continue
            seen[id] = true

            // 封面可能来自 img，也可能来自 style 里的 background-image
            let cover = ""
            let img = a.querySelector("img")
            if (img) cover = img.attributes["data-src"] || img.attributes["src"] || ""
            if (!cover) {
                let inner = a.innerHTML || ""
                let ci = inner.match(/background-image\s*:\s*url\(['"]?([^'")]+)['"]?\)/)
                if (ci) cover = ci[1]
            }

            let title = a.attributes["title"] || ""
            if (!title) {
                let h3 = a.querySelector("h3")
                if (h3) title = h3.text.trim()
            }
            if (!title) {
                let inner = a.innerHTML || ""
                let ti = inner.match(/aria-label="([^"]+)"/)
                if (ti) title = ti[1]
            }
            if (!title && img) title = (img.attributes["alt"] || "").replace(/漫画封面$/, "")

            comics.push(new Comic({
                id: id,
                title: title.trim(),
                cover: cover,
            }))
        }
        doc.dispose()
        return comics
    }

    maxPageOf(html) {
        let m = html.match(/第\s*\d+\s*\/\s*(\d+)\s*页/)
        return m ? parseInt(m[1]) : 1
    }

    // ---------- 发现页 ----------

    explore = [
        {
            title: "首页推荐",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/")
                return [{ title: "首页推荐", comics: this.parseList(html) }]
            },
        },
        {
            title: "最近更新",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/new")
                return [{ title: "最近更新", comics: this.parseList(html) }]
            },
        },
        {
            title: "全部分类",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/sort")
                return [{ title: "全部分类", comics: this.parseList(html) }]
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
                    { label: "最近更新", target: { page: "category", attributes: { category: "new" } } },
                    { label: "排行榜", target: { page: "category", attributes: { category: "hot" } } },
                    { label: "全部分类", target: { page: "category", attributes: { category: "sort" } } },
                ],
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            let path = "/sort"
            if (category === "new") path = "/new"
            else if (category === "hot") path = "/hot"
            let url = page > 1 ? `${this.base}${path}?page=${page}` : this.base + path
            let html = await this.getHtml(url)
            return { comics: this.parseList(html), maxPage: this.maxPageOf(html) }
        },
    }

    // ---------- 搜索 ----------

    search = {
        load: async (keyword, options, page) => {
            let url = `${this.base}/search?query=${encodeURIComponent(keyword)}&page=${page}`
            let html = await this.getHtml(url)
            let comics = this.parseList(html)
            return { comics: comics, maxPage: this.maxPageOf(html) }
        },
        enableTagsSuggestions: false,
    }

    // ---------- 详情与阅读 ----------

    comic = {
        loadInfo: async (id) => {
            let html = await this.getHtml(`${this.base}/comic/${id}.html`)
            let doc = new HtmlDocument(html)

            let titleEl = doc.querySelector(".profile-title h1")
            let coverEl = doc.querySelector(".comic-profile .cover")
            let descEl = doc.querySelector(".profile-desc")

            let cover = ""
            if (coverEl) {
                let style = coverEl.attributes["style"] || ""
                let m = style.match(/url\(['"]?([^'")]+)['"]?\)/)
                if (m) cover = m[1]
                if (!cover) cover = coverEl.attributes["data-line-path"] || ""
            }

            let tags = {}
            for (let p of doc.querySelectorAll(".profile-meta p")) {
                let t = p.text.trim()
                if (t.indexOf("作者") === 0 || t.indexOf("作者：") === 0) {
                    let v = t.replace(/^作者[:：]\s*/, "").trim()
                    if (v) tags["作者"] = [v]
                }
            }
            let tagList = []
            for (let a of doc.querySelectorAll(".profile-tags a")) {
                let t = a.text.trim()
                if (t) tagList.push(t)
            }
            if (tagList.length > 0) tags["题材"] = tagList

            // 章节：详情页只渲染最新 12 话，全量要 POST /comic/{id}
            let chapters = {}
            let full = []
            try {
                let res = await Network.post(
                    `${this.base}/comic/${id}`,
                    Object.assign({}, this.headers, {
                        "X-Requested-With": "XMLHttpRequest",
                        "Referer": `${this.base}/comic/${id}.html`,
                        "Accept": "application/json, text/plain, */*",
                    }),
                    ""
                )
                if (res.status === 200) {
                    let data = JSON.parse(res.body)
                    full = (data && data.data && data.data.chapters) || []
                }
            } catch (e) {
                full = []
            }

            if (full.length > 0) {
                // 接口按 chapterNum 升序返回，直接按序展示
                full.forEach((c) => {
                    if (!c || c.id === undefined) return
                    chapters[String(c.id)] = c.chapterName || String(c.id)
                })
            } else {
                // 兜底：页面上的 12 条（倒序 → 正序）
                let arr = []
                for (let a of doc.querySelectorAll("#chaptersList a, .chapters a")) {
                    let href = a.attributes["href"] || ""
                    let m = href.match(/\/chapter\/(\d+)-(\d+)\.html/)
                    if (!m) continue
                    arr.push([m[2], a.text.trim() || m[2]])
                }
                for (let i = arr.length - 1; i >= 0; i--) {
                    chapters[arr[i][0]] = arr[i][1]
                }
            }

            let info = new ComicDetails({
                title: titleEl ? titleEl.text.trim() : `漫画 ${id}`,
                cover: cover,
                description: descEl ? descEl.text.trim() : "",
                tags: tags,
                chapters: chapters,
            })
            doc.dispose()
            return info
        },

        loadEp: async (comicId, epId) => {
            let html = await this.getHtml(`${this.base}/chapter/${comicId}-${epId}.html`)
            return { images: this.parseImages(html) }
        },
    }

    // 阅读页：totalPages + imgBaseUrl（'前缀' + ('uuid' || '名字') + '/'），图名从 1 开始 .webp
    parseImages(html) {
        let totalM = html.match(/var\s+totalPages\s*=\s*parseInt\('(\d+)'\)/)
        let baseM = html.match(/var\s+imgBaseUrl\s*=\s*'([^']+)'\s*\+\s*\('([^']+)'/)
        if (!totalM || !baseM) throw "未解析到章节图片参数"

        let total = parseInt(totalM[1])
        let prefix = baseM[1]
        let uuid = baseM[2]
        if (prefix.charAt(prefix.length - 1) !== "/") prefix += "/"
        if (uuid.charAt(uuid.length - 1) !== "/") uuid += "/"
        let base = prefix + uuid

        let images = []
        for (let i = 1; i <= total; i++) {
            images.push(base + i + ".webp")
        }
        if (images.length === 0) throw "章节图片为空"
        return images
    }
}
