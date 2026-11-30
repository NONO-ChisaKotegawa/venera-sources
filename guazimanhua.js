/**
 * 瓜子漫画 www.guazimanhua.com
 * 结构：PHP 服务端渲染，页面内含 JSON-LD 结构化数据（详情/章节/阅读页图片都在里面）
 * 思路：列表页用「卡片链接 + 封面」通用解析，跨模板都能命中；
 *      详情与阅读页直接读 JSON-LD，比抓 CSS 更稳。
 */
class GuaZi extends ComicSource {
    name = "瓜子漫画"
    key = "guazimanhua"
    version = "1.0.0"
    minAppVersion = "1.6.0"
    url = ""

    base = "https://www.guazimanhua.com"

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Referer": "https://www.guazimanhua.com/",
    }

    async getHtml(url) {
        let res = await Network.get(url, this.headers)
        if (res.status !== 200) throw `HTTP ${res.status}: ${url}`
        return res.body
    }

    // 通用列表解析：所有指向 comic.php?id= 且含封面的链接
    parseList(html) {
        let doc = new HtmlDocument(html)
        let comics = []
        let seen = {}
        for (let a of doc.querySelectorAll('a[href*="comic.php?id="]')) {
            let href = a.attributes["href"] || ""
            let m = href.match(/id=(\d+)/)
            if (!m) continue
            let img = a.querySelector("img")
            if (!img) continue
            let id = m[1]
            if (seen[id]) continue
            seen[id] = true

            let alt = img.attributes["alt"] || ""
            let title = alt.replace(/漫画?封面$/, "").trim()
            if (!title) {
                // 部分模板标题在同级 h3 里
                let parent = a.parent
                let h3 = parent ? parent.querySelector("h3 a") : null
                if (h3) title = h3.text.trim()
            }
            comics.push(new Comic({
                id: id,
                title: title,
                cover: img.attributes["src"] || "",
            }))
        }
        doc.dispose()
        return comics
    }

    maxPageOf(html) {
        let m = html.match(/[?&]page=(\d+)/g)
        if (!m) return 1
        let max = 1
        for (let s of m) {
            let n = parseInt(s.replace(/\D/g, ""))
            if (n > max) max = n
        }
        return max
    }

    // 从页面所有 JSON-LD 中找指定 @type 的对象
    findLd(html, type) {
        let doc = new HtmlDocument(html)
        let result = null
        for (let el of doc.querySelectorAll('script[type="application/ld+json"]')) {
            let txt = el.text.trim()
            if (!txt) continue
            let data
            try { data = JSON.parse(txt) } catch (e) { continue }
            let nodes = data["@graph"] ? data["@graph"] : [data]
            for (let n of nodes) {
                if (n["@type"] === type) result = n
            }
        }
        doc.dispose()
        return result
    }

    // ---------- 发现页 ----------

    explore = [
        {
            title: "今日热门",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/")
                return [{ title: "今日热门", comics: this.parseList(html) }]
            },
        },
        {
            title: "最近更新",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/update.php")
                return [{ title: "最近更新", comics: this.parseList(html) }]
            },
        },
        {
            title: "排行榜",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/top.php")
                return [{ title: "排行榜", comics: this.parseList(html) }]
            },
        },
    ]

    // ---------- 分类 / 搜索（同一个列表接口） ----------

    category = {
        title: "全部分类",
        parts: [
            {
                name: "浏览",
                type: "fixed",
                categories: [
                    { label: "全部漫画", target: { page: "category", attributes: { category: "all" } } },
                ],
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            let url = `${this.base}/category.php?page=${page}`
            let html = await this.getHtml(url)
            return { comics: this.parseList(html), maxPage: this.maxPageOf(html) }
        },
    }

    search = {
        load: async (keyword, options, page) => {
            let url = `${this.base}/category.php?keyword=${encodeURIComponent(keyword)}&page=${page}`
            let html = await this.getHtml(url)
            let comics = this.parseList(html)
            return {
                comics: comics,
                maxPage: this.maxPageOf(html),
            }
        },
    }

    // ---------- 详情与阅读 ----------

    comic = {
        loadInfo: async (id) => {
            let url = `${this.base}/comic.php?id=${id}`
            let html = await this.getHtml(url)

            let story = this.findLd(html, "ComicStory")
            let list = this.findLd(html, "ItemList")

            let title = story && story.name ? story.name : `漫画 ${id}`
            let cover = story && story.image ? story.image : ""
            let desc = story && story.description ? story.description : ""

            let tags = {}
            if (story) {
                if (story.author && story.author.name) tags["作者"] = [story.author.name]
                if (story.genre && story.genre.length > 0) tags["题材"] = story.genre
            }

            let chapters = {}
            // 章节列表在页面里是全量的（JSON-LD 只给前 50 条），优先直接抓链接
            let doc = new HtmlDocument(html)
            let seen = {}
            let links = doc.querySelectorAll(".all-chapter-grid a[href*='chapter.php?id=']")
            if (links.length === 0) links = doc.querySelectorAll('a[href*="chapter.php?id="]')
            for (let a of links) {
                let href = a.attributes["href"] || ""
                let m = href.match(/id=(\d+)/)
                if (!m) continue
                let cid = m[1]
                if (seen[cid]) continue
                seen[cid] = true
                chapters[cid] = a.text.trim() || cid
            }
            doc.dispose()

            // 兜底：链接没抓到就用 JSON-LD
            if (Object.keys(chapters).length === 0 && list && list.itemListElement) {
                for (let it of list.itemListElement) {
                    let u = (it.url || "") + ""
                    let m = u.match(/id=(\d+)/)
                    if (!m) continue
                    chapters[m[1]] = (it.name || "").trim()
                }
            }

            return new ComicDetails({
                title: title,
                cover: cover,
                description: desc,
                tags: tags,
                chapters: chapters,
            })
        },

        loadEp: async (comicId, epId) => {
            let html = await this.getHtml(`${this.base}/chapter.php?id=${epId}`)
            // 阅读页把每页图片放在 JSON-LD 的 ImageObject 里
            let images = []
            let re = /"url"\s*:\s*"(https:\/\/[^"]*\/chapters\/[^"]+\.(?:webp|jpg|jpeg|png))"/g
            let r
            while ((r = re.exec(html)) != null) images.push(r[1])
            if (images.length === 0) throw "未解析到图片"
            return { images: images }
        },
    }
}
