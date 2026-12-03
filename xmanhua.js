/** @type {import('./_venera_.js')} */
/**
 * xmanhua.com（与 mangabz 同一套 CMS）
 * 结构参考 keiyoushi 的 mangabz 扩展：
 *   列表 /manga-list-p{n}/（人气）、/manga-list-0-0-2-p{n}/（最新）
 *   搜索 /search?title=xxx&page=n
 *   详情 .detail-info-title / .detail-info-cover / .detail-info-tip / .detail-info-content
 *   章节 #chapterlistload 子元素，章节名里带页数（如「（12P）」）
 *   取图 {章节地址}chapterimage.ashx?cid={id}&page={n} → 返回 packer 压缩的 JS，
 *        解包后取 pix="前缀" 与 ["路径1","路径2",...]，一次通常给 2 页（缓存命中时 15 页）
 */
class XManHua extends ComicSource {
    name = "xmanhua"
    key = "xmanhua"
    version = "1.0.0"
    minAppVersion = "1.5.0"
    url = ""

    base = "https://www.xmanhua.com"

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept-Language": "zh-CN,zh;q=0.9",
        "Referer": "https://www.xmanhua.com/",
    }

    async getHtml(url) {
        let last = 0
        for (let i = 0; i < 3; i++) {
            let res = await Network.get(url, this.headers)
            last = res.status
            if (res.status === 200) return res.body
            if (res.status < 500) break
            if (i < 2) await new Promise((r) => setTimeout(r, 400 * (i + 1)))
        }
        throw `HTTP ${last}: ${url}`
    }

    parseList(html) {
        let doc = new HtmlDocument(html)
        let comics = []
        let box = doc.querySelector(".mh-list")
        if (!box) {
            doc.dispose()
            return comics
        }
        for (let el of box.children) {
            let a = el.querySelector("a")
            let h2 = el.querySelector("h2")
            let img = el.querySelector("img")
            if (!a) continue
            let href = a.attributes["href"] || ""
            if (!href) continue
            comics.push(new Comic({
                id: href,
                title: h2 ? h2.text.trim() : "",
                cover: img ? (img.attributes["src"] || "") : "",
            }))
        }
        doc.dispose()
        return comics
    }

    hasNext(html) {
        let doc = new HtmlDocument(html)
        let p = doc.querySelector(".page-pagination")
        let ok = false
        if (p) {
            let links = p.querySelectorAll("a")
            if (links.length > 0) ok = links[links.length - 1].text.trim() === ">"
        }
        doc.dispose()
        return ok
    }

    explore = [
        {
            title: "人气",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(`${this.base}/manga-list-p1/`)
                return [{ title: "人气", comics: this.parseList(html) }]
            },
        },
        {
            title: "最近更新",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(`${this.base}/manga-list-0-0-2-p1/`)
                return [{ title: "最近更新", comics: this.parseList(html) }]
            },
        },
    ]

    category = {
        title: "分类",
        parts: [
            {
                name: "浏览",
                type: "fixed",
                categories: [
                    { label: "人气", target: { page: "category", attributes: { category: "hot" } } },
                    { label: "最新", target: { page: "category", attributes: { category: "new" } } },
                ],
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            let url = category === "new"
                ? `${this.base}/manga-list-0-0-2-p${page}/`
                : `${this.base}/manga-list-p${page}/`
            let html = await this.getHtml(url)
            return { comics: this.parseList(html), maxPage: this.hasNext(html) ? page + 1 : page }
        },
    }

    search = {
        load: async (keyword, options, page) => {
            let url = `${this.base}/search?title=${encodeURIComponent(keyword)}&page=${page}`
            let html = await this.getHtml(url)
            return { comics: this.parseList(html), maxPage: this.hasNext(html) ? page + 1 : page }
        },
        enableTagsSuggestions: false,
    }

    comic = {
        loadInfo: async (id) => {
            let html = await this.getHtml(this.base + id)
            let doc = new HtmlDocument(html)

            let titleEl = doc.querySelector(".detail-info-title")
            let coverEl = doc.querySelector(".detail-info-cover")
            let contentEl = doc.querySelector(".detail-info-content")

            let tags = {}
            let tip = doc.querySelector(".detail-info-tip")
            if (tip) {
                let kids = tip.children
                if (kids.length > 0) {
                    let names = []
                    for (let a of kids[0].querySelectorAll("a, span")) {
                        let t = a.text.trim()
                        if (t) names.push(t)
                    }
                    if (names.length > 0) tags["作者"] = names
                }
                if (kids.length > 2) {
                    let genres = []
                    for (let a of kids[2].querySelectorAll("a, span")) {
                        let t = a.text.trim()
                        if (t) genres.push(t)
                    }
                    if (genres.length > 0) tags["题材"] = genres
                }
            }

            let chapters = {}
            let box = doc.querySelector("#chapterlistload")
            if (box) {
                for (let el of box.children) {
                    let a = el.querySelector("a")
                    if (!a) continue
                    let href = a.attributes["href"] || ""
                    if (!href) continue
                    let text = el.text.trim()
                    // 页数藏在括号里，如「第12话（12P）」
                    let m = text.match(/[（(](\d+)\s*P[）)]/i)
                    let count = m ? parseInt(m[1]) : 0
                    let name = text.replace(/[（(]\d+\s*P[）)]/gi, "").trim() || text
                    chapters[count > 0 ? `${href}|${count}` : href] = name
                }
            }

            let info = new ComicDetails({
                title: titleEl ? titleEl.text.trim() : `漫画 ${id}`,
                cover: coverEl ? (coverEl.attributes["src"] || "") : "",
                description: contentEl ? contentEl.text.trim() : "",
                tags: tags,
                chapters: chapters,
            })
            doc.dispose()
            return info
        },

        loadEp: async (comicId, epId) => {
            let parts = epId.split("|")
            let chapterPath = parts[0]
            let total = parts.length > 1 ? parseInt(parts[1]) : 0

            let cidM = chapterPath.match(/\/m(\d+)/)
            let cid = cidM ? cidM[1] : ""

            let pix = ""
            let paths = []
            let page = 1
            let guard = 0
            while (guard < 40) {
                guard++
                let url = `${this.base}${chapterPath}chapterimage.ashx?cid=${cid}&page=${page}`
                let js = await this.getHtml(url)
                let unpacked = this.unpack(js)
                let pm = unpacked.match(/pix\s*=\s*"([^"]+)"/)
                let lm = unpacked.match(/\[\s*"([\s\S]*?)"\s*\]/)
                if (!pm || !lm) break
                pix = pm[1]
                let batch = lm[1].split('","')
                if (batch.length === 0) break
                for (let p of batch) paths.push(p)
                if (total > 0 && paths.length >= total) break
                if (total === 0 && batch.length < 2) break
                page += batch.length
            }

            if (paths.length === 0) throw "未解析到章节图片（站点可能改版或该话受限）"
            let images = paths.map((p) => (p.indexOf("http") === 0 ? p : pix + p))
            return { images: images }
        },

        onImageLoad: (url) => ({
            headers: { "Referer": this.base + "/", "User-Agent": this.headers["User-Agent"] },
        }),

        onThumbnailLoad: (url) => ({
            headers: { "Referer": this.base + "/" },
        }),
    }

    // packer（Dean Edwards）解包：eval(function(p,a,c,k,e,d){...}('...',62,123,'a|b'.split('|'),0,{}))
    unpack(js) {
        let m = js.match(/eval\(function\(p,a,c,k,e,[a-z]*\)\{[\s\S]*?\}\('([\s\S]*?)',(\d+),(\d+),'([\s\S]*?)'\.split\('\|'\)/)
        if (!m) return js
        let p = m[1]
        let a = parseInt(m[2])
        let c = parseInt(m[3])
        let k = m[4].split("|")

        let enc = (n) => {
            let s = ""
            do {
                let r = n % a
                s = (r > 35 ? String.fromCharCode(r + 29) : r.toString(36)) + s
                n = Math.floor(n / a)
            } while (n > 0)
            return s
        }

        for (let i = c - 1; i >= 0; i--) {
            if (k[i]) {
                p = p.replace(new RegExp("\\b" + enc(i) + "\\b", "g"), k[i])
            }
        }
        // 处理常见转义
        return p.replace(/\\'/g, "'").replace(/\\\//g, "/")
    }
}
