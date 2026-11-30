/**
 * 漫画社 www.311s.com
 * 结构：服务端渲染，阅读页图片直接是 img 标签，无加密
 * 登录：站点登录带图形验证码，脚本无法代填，改用 WebView 登录（登录后 cookie 由 App 持久化）
 */
class ManHuaShe extends ComicSource {
    name = "漫画社"
    key = "manhuashe311"
    version = "1.2.1"
    minAppVersion = "1.6.0"
    url = ""

    base = "https://www.311s.com"

    // 登录状态用于解锁付费/VIP 章节
    account = {
        loginWithWebview: {
            url: "https://www.311s.com/user/login",
            checkStatus: (url, title) => {
                if (!url) return false
                if (url.indexOf("/user/login") >= 0) return false
                if (url.indexOf("/user") >= 0) return true
                return (title || "").indexOf("个人中心") >= 0 || (title || "").indexOf("我的") >= 0
            },
            onLoginSuccess: () => {
                UI.showMessage("登录成功")
            },
        },
        logout: () => {
            Network.deleteCookies("https://www.311s.com")
        },
        registerWebsite: "https://www.311s.com/user/login",
    }

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Referer": "https://www.311s.com/",
    }

    async getHtml(url) {
        let res = await Network.get(url, this.headers)
        if (res.status !== 200) throw `HTTP ${res.status}: ${url}`
        return res.body
    }

    // 卡片：.comic-item > a.comic-cover[href=/comic_13041.html] + h3.comic-title
    parseList(html) {
        let doc = new HtmlDocument(html)
        let comics = []
        let seen = {}
        for (let box of doc.querySelectorAll(".comic-item")) {
            let a = box.querySelector("a.comic-cover")
            if (!a) {
                a = box.querySelector("a")
            }
            if (!a) continue
            let href = a.attributes["href"] || ""
            let m = href.match(/\/comic_(\d+)\.html/)
            if (!m) continue
            if (seen[m[1]]) continue
            seen[m[1]] = true

            let img = box.querySelector("img")
            let t = box.querySelector(".comic-title")
            comics.push(new Comic({
                id: m[1],
                title: t ? t.text.trim() : (img ? (img.attributes["alt"] || "") : ""),
                cover: img ? img.attributes["src"] || "" : "",
            }))
        }
        doc.dispose()
        return comics
    }

    // 分页：div.pagination 里的数字链接，取最大值
    maxPageOf(html) {
        let max = 1
        let re = /\/page\/(\d+)/g
        let m
        while ((m = re.exec(html)) != null) {
            let n = parseInt(m[1])
            if (n > max) max = n
        }
        return max
    }

    // ---------- 发现页 ----------

    explore = [
        {
            title: "推荐",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/")
                return [{ title: "推荐", comics: this.parseList(html) }]
            },
        },
        {
            title: "最近更新",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/category/order/addtime/page/1")
                return [{ title: "最近更新", comics: this.parseList(html) }]
            },
        },
        {
            title: "人气榜",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/category/order/hits/page/1")
                return [{ title: "人气榜", comics: this.parseList(html) }]
            },
        },
    ]

    // ---------- 分类 ----------

    category = {
        title: "分类",
        parts: [
            {
                name: "排序",
                type: "fixed",
                categories: [
                    { label: "人气", target: { page: "category", attributes: { category: "hits" } } },
                    { label: "最新", target: { page: "category", attributes: { category: "addtime" } } },
                ],
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            let order = category === "addtime" ? "addtime" : "hits"
            let html = await this.getHtml(`${this.base}/category/order/${order}/page/${page}`)
            return { comics: this.parseList(html), maxPage: this.maxPageOf(html) }
        },
    }

    // ---------- 搜索 ----------

    search = {
        load: async (keyword, options, page) => {
            let url = `${this.base}/search/${encodeURIComponent(keyword)}/${page}`
            let html = await this.getHtml(url)
            return { comics: this.parseList(html), maxPage: this.maxPageOf(html) }
        },
        enableTagsSuggestions: false,
    }

    // ---------- 详情与阅读 ----------

    comic = {
        loadInfo: async (id) => {
            let html = await this.getHtml(`${this.base}/comic_${id}.html`)
            let doc = new HtmlDocument(html)

            let titleEl = doc.querySelector(".comic-meta-info h1")
            let coverEl = doc.querySelector("img[alt$='封面']")
            let descEl = doc.querySelector(".comic-description p")

            let tags = {}
            for (let s of doc.querySelectorAll(".comic-stats .stat-item span")) {
                let t = s.text.trim()
                if (t.startsWith("作者")) {
                    let v = t.replace(/^作者[:：]\s*/, "")
                    if (v) tags["作者"] = [v]
                }
            }
            let tagList = []
            for (let s of doc.querySelectorAll(".comic-tags .tag")) {
                for (let k of s.text.trim().split(/\s+/)) {
                    if (k && k !== "连载中" && k !== "已完结") tagList.push(k)
                }
            }
            if (tagList.length > 0) tags["题材"] = tagList

            let chapters = {}
            for (let a of doc.querySelectorAll(".chapter-list a, .chapter-item a")) {
                let href = a.attributes["href"] || ""
                let m = href.match(/\/chapter_(\d+)_(\d+)\.html/)
                if (!m) continue
                chapters[m[2]] = a.text.trim() || m[2]
            }

            let info = new ComicDetails({
                title: titleEl ? titleEl.text.trim() : `漫画 ${id}`,
                cover: coverEl ? coverEl.attributes["src"] || "" : "",
                description: descEl ? descEl.text.trim() : "",
                tags: tags,
                chapters: chapters,
            })
            doc.dispose()
            return info
        },

        // 图床有防盗链：不带 Referer 会返回 HTML 占位页（表现为 Invalid image data）
        onImageLoad: (url, comicId, epId) => {
            return { headers: { "Referer": this.base + "/", "User-Agent": this.headers["User-Agent"] } }
        },

        onThumbnailLoad: (url) => {
            return { headers: { "Referer": this.base + "/", "User-Agent": this.headers["User-Agent"] } }
        },

        loadEp: async (comicId, epId) => {
            let html = await this.getHtml(`${this.base}/chapter_${comicId}_${epId}.html`)
            let doc = new HtmlDocument(html)
            let images = []
            for (let img of doc.querySelectorAll("img")) {
                let src = img.attributes["data-src"] || img.attributes["src"] || ""
                if (!src) continue
                if (src.indexOf("manhua.5um.net") < 0 && src.indexOf("/chapter") < 0) continue
                if (src.indexOf("logo") >= 0 || src.indexOf("icon") >= 0) continue
                images.push(src)
            }
            doc.dispose()
            if (images.length === 0) {
                // 付费/VIP 章节：服务端不会给出图片，只渲染购买弹层
                if (html.indexOf("buy-title") >= 0 || html.indexOf("read-chapter-buy") >= 0) {
                    throw "本章为付费/VIP 章节，请先在「漫画源设置」里登录账号"
                }
                throw "未解析到章节图片"
            }
            return { images: images }
        },
    }
}
