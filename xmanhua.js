/** @type {import('./_venera_.js')} */
/**
 * xmanhua.com（与 mangabz 同一套 CMS）
 *
 * 重要：mangabz.com / xmanhua.com 在国内常被 DNS 污染（会解析到 Facebook/Dropbox 的 IP，
 * 表现为 ConnectionAborted / RhttpTimeoutException）。因此本源支持：
 *   1) 自动在三个同 CMS 的镜像间切换（mangabz / xmanhua / yymanhua）
 *   2) 在「源设置 → 站点域名」里手动填可用域名
 *
 * 站点结构（参考 keiyoushi 的 mangabz 扩展）：
 *   列表 /manga-list-p{n}/（人气）、/manga-list-0-0-2-p{n}/（最新）
 *   搜索 /search?title=xxx&page=n
 *   详情 .detail-info-title / -cover / -tip / -content
 *   章节 #chapterlistload 子元素，名称里带页数（如「（12P）」）
 *   取图 {章节地址}chapterimage.ashx?cid={id}&page={n} → packer 压缩 JS，
 *        解包取 pix="前缀" 与 ["路径1","路径2"...]，一次 2 页（缓存命中 15 页）
 */
class XManHua extends ComicSource {
    name = "xmanhua"
    key = "xmanhua"
    version = "1.1.0"
    minAppVersion = "1.5.0"
    url = ""

    // 同 CMS 的镜像，按顺序探测
    fallbacks = [
        "https://www.xmanhua.com",
        "https://www.mangabz.com",
        "https://www.yymanhua.com",
    ]

    base = ""

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept-Language": "zh-CN,zh;q=0.9",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    }

    settings = {
        domain: {
            title: "站点域名（留空则自动探测镜像）",
            type: "input",
            validator: "^$|^https?://[^/]+/?$",
            default: "",
        },
    }

    init() {
        let d = ""
        try {
            d = this.loadSetting("domain") || ""
        } catch (e) {
            d = ""
        }
        this.base = String(d).trim().replace(/\/+$/, "")
    }

    // 探测可用域名：自定义优先，否则依次试 fallbacks
    async ensureBase() {
        if (this.base) return this.base
        let list = this.fallbacks
        for (let i = 0; i < list.length; i++) {
            let b = list[i].replace(/\/+$/, "")
            try {
                let res = await Network.get(b + "/manga-list-p1/", Object.assign({}, this.headers, { "Referer": b + "/" }))
                if (res.status === 200 && (res.body || "").indexOf("mh-list") >= 0) {
                    this.base = b
                    return b
                }
            } catch (e) {
                // 下一个
            }
        }
        throw "所有镜像都无法访问（mangabz / xmanhua / yymanhua）。域名可能被 DNS 污染，请在「源设置 → 站点域名」里填入可用地址"
    }

    async getHtml(path) {
        let base = await this.ensureBase()
        let last = 0
        for (let i = 0; i < 3; i++) {
            let res = await Network.get(base + path, Object.assign({}, this.headers, { "Referer": base + "/" }))
            last = res.status
            if (res.status === 200) return res.body
            if (res.status < 500) break
            if (i < 2) await new Promise((r) => setTimeout(r, 400 * (i + 1)))
        }
        throw `HTTP ${last}: ${path}`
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
        let ok = false
        let p = doc.querySelector(".page-pagination")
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
                let html = await this.getHtml("/manga-list-p1/")
                return [{ title: "人气", comics: this.parseList(html) }]
            },
        },
        {
            title: "最近更新",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml("/manga-list-0-0-2-p1/")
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
            let path = category === "new" ? `/manga-list-0-0-2-p${page}/` : `/manga-list-p${page}/`
            let html = await this.getHtml(path)
            return { comics: this.parseList(html), maxPage: this.hasNext(html) ? page + 1 : page }
        },
    }

    search = {
        load: async (keyword, options, page) => {
            let html = await this.getHtml(`/search?title=${encodeURIComponent(keyword)}&page=${page}`)
            return { comics: this.parseList(html), maxPage: this.hasNext(html) ? page + 1 : page }
        },
        enableTagsSuggestions: false,
    }

    comic = {
        loadInfo: async (id) => {
            let html = await this.getHtml(id)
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
                    let m = text.match(/[（(](\d+)\s*P[）)]/i)
                    let count = m ? parseInt(m[1]) : 0
                    let name = text.replace(/[（(]\d+\s*P[）)]/gi, "").trim() || text
                    // 页数编码进 epId，loadEp 才能知道要取多少页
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
                let js = await this.getHtml(`${chapterPath}chapterimage.ashx?cid=${cid}&page=${page}`)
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
            if (total > 0 && paths.length > total) paths = paths.slice(0, total)
            let images = paths.map((p) => (p.indexOf("http") === 0 ? p : pix + p))
            return { images: images }
        },

        onImageLoad: (url) => ({
            headers: { "Referer": this.base ? this.base + "/" : "", "User-Agent": this.headers["User-Agent"] },
        }),

        onThumbnailLoad: (url) => ({
            headers: { "Referer": this.base ? this.base + "/" : "" },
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
            if (k[i]) p = p.replace(new RegExp("\\b" + enc(i) + "\\b", "g"), k[i])
        }
        return p.replace(/\\'/g, "'").replace(/\\\//g, "/")
    }
}
