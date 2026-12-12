/**
 * 妙趣漫画 m.miaoqumh.org
 * 结构：PHP + layui 服务端渲染；阅读页图片参数 AES 加密
 * 注意：该站 /search 路由已 404（站点自身问题），故不提供搜索能力
 */
class MiaoQu extends ComicSource {
    name = "妙趣漫画"
    key = "miaoqumh"
    version = "1.1.0"
    minAppVersion = "1.6.0"
    url = ""

    // 站点域名会变（当前 https://m.miaoqumh.org 已无 A 记录），可在源设置里覆盖
    defaultBase = "https://m.miaoqumh.org"
    base = "https://m.miaoqumh.org"

    settings = {
        domain: {
            title: "站点域名（留空用默认）",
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
        let b = String(d).trim().replace(/\/+$/, "")
        this.base = b || this.defaultBase
    }

    headers = {
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    }

    async getHtml(url) {
        try {
            return await this._getHtml(url)
        } catch (e) {
            let m = (e && e.message) || String(e)
            if (/HTTP \d+/.test(m) || m.indexOf("源站后端异常") >= 0) throw e
            throw `无法连接 ${this.base}：${m}。该域名可能已失效，请在「源设置 → 站点域名」填入新地址`
        }
    }

    async _getHtml(url) {
        let res = await Network.get(url, this.headers)
        if (res.status !== 200) throw `HTTP ${res.status}: ${url}`
        return res.body
    }

    maxPageOf(html) {
        let m = html.match(/\/page\/(\d+)"/g)
        if (!m) return 1
        let max = 1
        for (let s of m) {
            let n = parseInt(s.replace(/\D/g, ""))
            if (n > max) max = n
        }
        return max
    }

    // 首页若干 .comic_box 区块 → [{title, comics}]
    parseHome(html) {
        let doc = new HtmlDocument(html)
        let boxes = doc.querySelectorAll(".comic_box")
        let parts = []
        for (let box of boxes) {
            let t = box.querySelector(".title .h2")
            let comics = []
            for (let li of box.querySelectorAll("ul li")) {
                let a = li.querySelector("a.pic")
                if (!a) continue
                let href = a.attributes["href"] || ""
                let img = li.querySelector("img")
                let name = li.querySelector("a.txt")
                let author = li.querySelector("span.author")
                comics.push(new Comic({
                    id: href.replace(/^\//, ""),
                    title: name ? name.text.trim() : (img ? img.attributes["alt"] || "" : ""),
                    subTitle: author ? author.text.trim() : "",
                    cover: img ? img.attributes["src"] || "" : "",
                }))
            }
            if (comics.length > 0) {
                parts.push({ title: t ? t.text.trim() : "推荐", comics: comics })
            }
        }
        doc.dispose()
        return parts
    }

    // 最新/热门/完结 用 .u_list 列表
    parseUpdate(html) {
        let doc = new HtmlDocument(html)
        let comics = []
        for (let li of doc.querySelectorAll(".u_list li")) {
            let a = li.querySelector(".pic a")
            if (!a) continue
            let href = a.attributes["href"] || ""
            let img = li.querySelector("img")
            let name = li.querySelector("a.name")
            let tag = li.querySelector(".tage")
            comics.push(new Comic({
                id: href.replace(/^\//, ""),
                title: name ? name.text.trim() : "",
                subTitle: tag ? tag.text.trim() : "",
                cover: img ? img.attributes["src"] || "" : "",
            }))
        }
        doc.dispose()
        return comics
    }

    // 分类页 .catagory-list
    parseCategory(html) {
        let doc = new HtmlDocument(html)
        let comics = []
        for (let li of doc.querySelectorAll(".catagory-list li")) {
            let a = li.querySelector("a.img")
            let txt = li.querySelector("a.txt")
            let info = li.querySelector("span.info")
            if (!a) continue
            let img = li.querySelector("img")
            comics.push(new Comic({
                id: (a.attributes["href"] || "").replace(/^\//, ""),
                title: txt ? txt.text.trim() : "",
                subTitle: info ? info.text.trim() : "",
                cover: img ? img.attributes["src"] || "" : "",
            }))
        }
        doc.dispose()
        return comics
    }

    // ---------- 发现页 ----------

    explore = [
        {
            title: "首页推荐",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/")
                return this.parseHome(html)
            },
        },
        {
            title: "最新更新",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/custom/update")
                return [{ title: "最新更新", comics: this.parseUpdate(html) }]
            },
        },
        {
            title: "热门",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/custom/hot")
                return [{ title: "热门", comics: this.parseUpdate(html) }]
            },
        },
        {
            title: "完结",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/custom/end")
                return [{ title: "完结", comics: this.parseUpdate(html) }]
            },
        },
    ]

    // ---------- 分类 ----------

    category = {
        title: "分类",
        parts: [
            {
                name: "地区",
                type: "fixed",
                categories: [
                    { label: "国产漫画", target: { page: "category", attributes: { category: "list/1" } } },
                    { label: "日本漫画", target: { page: "category", attributes: { category: "list/2" } } },
                    { label: "韩国漫画", target: { page: "category", attributes: { category: "list/3" } } },
                    { label: "欧美漫画", target: { page: "category", attributes: { category: "list/4" } } },
                ],
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            let path = category || "list/2"
            let url = page <= 1
                ? `${this.base}/category/${path}`
                : `${this.base}/category/${path}/page/${page}`
            let html = await this.getHtml(url)
            return { comics: this.parseCategory(html), maxPage: this.maxPageOf(html) }
        },
    }

    // ---------- 搜索 ----------
    // 该站 /search 路由已下线，只能退化为「扫分类列表 + 标题匹配」
    // 注意：search 字段不能省略。Venera 解析器会无条件检查
    // search.onTagSuggestionSelected，缺失 search 会在导入时抛
    // TypeError: cannot read property 'onTagSuggestionSelected' of undefined
    search = {
        load: async (keyword, options, page) => {
            let kw = (keyword || "").trim().toLowerCase()
            if (!kw || page > 1) return { comics: [], maxPage: 1 }

            let found = []
            // 分类列表共 50 页、每页约 18 部，扫前 12 页做标题匹配
            for (let p = 1; p <= 12; p++) {
                let url = p === 1 ? `${this.base}/category` : `${this.base}/category/page/${p}`
                let html
                try {
                    html = await this.getHtml(url)
                } catch (e) {
                    break
                }
                let list = this.parseCategory(html)
                if (list.length === 0) break
                for (let c of list) {
                    if ((c.title || "").toLowerCase().indexOf(kw) >= 0) found.push(c)
                }
                if (found.length >= 30) break
            }
            return { comics: found, maxPage: 1 }
        },
        enableTagsSuggestions: false,
    }

    // ---------- 详情与阅读 ----------

    comic = {
        loadInfo: async (id) => {
            let html = await this.getHtml(`${this.base}/${id}`)
            let doc = new HtmlDocument(html)

            let title = doc.querySelector(".infobox .title")
            let coverEl = doc.querySelector(".infobox .info .img img")
            let descEl = doc.querySelector(".infocomic .text")

            let tags = {}
            for (let p of doc.querySelectorAll(".infobox .tage")) {
                let t = p.text.trim()
                if (t.startsWith("作者")) {
                    tags["作者"] = [t.replace(/^作者[:：]\s*/, "")]
                } else if (t.startsWith("类型")) {
                    let names = []
                    for (let a of p.querySelectorAll("a")) names.push(a.text.trim())
                    if (names.length > 0) tags["题材"] = names
                }
            }

            // 章节：正序，epId 保留 "comicId/chapterId"
            let chapters = {}
            for (let a of doc.querySelectorAll(".chapterbox ul.list li a")) {
                let href = a.attributes["href"] || ""
                let m = href.match(/^\/(\d+)\/(\d+)\.html/)
                if (!m) continue
                chapters[`${m[1]}/${m[2]}`] = a.text.trim()
            }

            let info = new ComicDetails({
                title: title ? title.text.trim() : `漫画 ${id}`,
                cover: coverEl ? coverEl.attributes["src"] || "" : "",
                description: descEl ? descEl.text.trim() : "",
                tags: tags,
                chapters: chapters,
            })
            doc.dispose()
            return info
        },

        loadEp: async (comicId, epId) => {
            let html = await this.getHtml(`${this.base}/${epId}.html`)
            let images = this.decryptImages(html)
            // 空列表直接进阅读器会触发 App 的 clamp 崩溃（Invalid argument(s): 1），这里先拦住
            if (!images || images.length === 0) throw "未解析到章节图片（该话可能需登录、已下架或站点改版）"
            return { images: images }
        },
    }

    // 阅读页：var params = '<base64>'，前 16 字节为 IV，其余 AES-128-CBC，key 固定
    decryptImages(html) {
        let m = html.match(/var\s+params\s*=\s*'([^']+)'/)
        if (!m) {
            let imgs = []
            let re = /<img[^>]+data-src="([^"]+)"/g
            let r
            while ((r = re.exec(html)) != null) imgs.push(r[1])
            if (imgs.length > 0) return imgs
            throw "未找到章节参数"
        }

        let raw = m[1]
            .replace(/\\\//g, "/")
            .replace(/\\u002b/gi, "+")
            .replace(/\\u002f/gi, "/")

        let bytes = new Uint8Array(Convert.decodeBase64(raw))
        if (bytes.length <= 16) throw "章节参数异常"

        let iv = bytes.slice(0, 16).buffer
        let cipher = bytes.slice(16).buffer
        let key = Convert.encodeUtf8("9S8$vJnU2ANeSRoF")

        let plain = Convert.decodeUtf8(Convert.decryptAesCbc(cipher, key, iv))
        plain = plain.replace(/[\u0000-\u001f]+$/g, "")
        let data = JSON.parse(plain)
        if (!data.images || !Array.isArray(data.images)) throw "章节解析失败"
        return data.images
    }
}
