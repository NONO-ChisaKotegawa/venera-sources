/**
 * 六漫画 m.liumanhua.com
 * 结构：漫城CMS(mccms)，服务端渲染卡片；阅读页 params 为 AES 加密（与前两站同密钥）
 * 登录：登录页带图形验证码，脚本无法代填，改用 WebView 登录（登录后 cookie 由 App 持久化）
 */
class LiuManHua extends ComicSource {
    name = "六漫画"
    key = "liumanhua"
    version = "1.2.0"
    minAppVersion = "1.6.0"
    url = ""

    // 站点域名会变（当前 m.liumanhua.com 已无 A 记录），可在源设置里覆盖
    defaultBase = "https://m.liumanhua.com"
    base = "https://m.liumanhua.com"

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
        if (this.account && this.account.loginWithWebview) {
            this.account.loginWithWebview.url = this.base + "/user/login"
        }
        if (this.account) this.account.registerWebsite = this.base + "/user/login"
    }

    // 登录状态用于解锁付费/金币章节
    account = {
        loginWithWebview: {
            url: "https://m.liumanhua.com/user/login",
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
            Network.deleteCookies(this.base)
        },
        registerWebsite: "https://m.liumanhua.com/user/login",
    }

    headers = {
        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
        "Referer": "https://m.liumanhua.com/",
    }

    async getHtml(url) {
        let res
        try {
            res = await Network.get(url, this.headers)
        } catch (e) {
            throw `无法连接 ${this.base}：${(e && e.message) || e}。该域名可能已失效，请在「源设置 → 站点域名」填入新地址`
        }
        if (res.status !== 200) throw `HTTP ${res.status}: ${url}`
        return res.body
    }

    // 卡片：li.comic-item-* > a[href="/数字"] > img[data-src] + .comic-name
    // 搜索结果用 .comic-list-item 结构，两种都兼容
    parseList(html) {
        let doc = new HtmlDocument(html)
        let comics = []
        let seen = {}

        let push = (a, img, name) => {
            if (!a) return
            let href = a.attributes["href"] || ""
            let m = href.match(/^\/(\d+)/)
            if (!m) return
            if (seen[m[1]]) return
            seen[m[1]] = true
            comics.push(new Comic({
                id: m[1],
                title: name ? name.text.trim() : "",
                cover: img ? (img.attributes["data-src"] || img.attributes["src"] || "") : "",
            }))
        }

        for (let li of doc.querySelectorAll("li[class*='comic-item']")) {
            push(li.querySelector("a"), li.querySelector("img"), li.querySelector(".comic-name"))
        }
        for (let box of doc.querySelectorAll(".comic-list-item")) {
            push(box.querySelector("a.cover"), box.querySelector("img"), box.querySelector(".comic-name"))
        }
        doc.dispose()
        return comics
    }

    maxPageOf(html) {
        let m = html.match(/\/category\/page\/(\d+)/g)
        if (!m) return 1
        let max = 1
        for (let s of m) {
            let n = parseInt(s.replace(/\D/g, ""))
            if (n > max) max = n
        }
        return max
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
            title: "分类浏览",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/category")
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
                    { label: "全部漫画", target: { page: "category", attributes: { category: "all" } } },
                ],
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            let url = page <= 1 ? `${this.base}/category` : `${this.base}/category/page/${page}`
            let html = await this.getHtml(url)
            let comics = this.parseList(html)
            // 站点不暴露总页数：有结果就允许继续翻，翻到空页自然停
            return { comics: comics, maxPage: comics.length > 0 ? page + 1 : page }
        },
    }

    // ---------- 搜索 ----------

    search = {
        load: async (keyword, options, page) => {
            if (page > 1) return { comics: [], maxPage: 1 }
            let url = `${this.base}/search?key=${encodeURIComponent(keyword)}`
            let html = await this.getHtml(url)
            let comics = this.parseList(html)
            return { comics: comics, maxPage: 1 }
        },
        enableTagsSuggestions: false,
    }

    // ---------- 详情与阅读 ----------

    comic = {
        loadInfo: async (id) => {
            let html = await this.getHtml(`${this.base}/${id}`)
            let doc = new HtmlDocument(html)

            let titleEl = doc.querySelector(".comic-info .comic-name")
            if (!titleEl) titleEl = doc.querySelector(".comic-name")
            let authorEl = doc.querySelector(".au-name")
            let introEl = doc.querySelector(".comic-intro")
            let bgEl = doc.querySelector(".box-back")

            let cover = ""
            if (bgEl) {
                let style = bgEl.attributes["style"] || ""
                let m = style.match(/url\(['"]?([^'")]+)['"]?\)/)
                if (m) cover = m[1]
            }

            let tags = {}
            if (authorEl) {
                let a = authorEl.text.trim().replace(/^作者[:：]\s*/, "")
                if (a) tags["作者"] = [a]
            }

            let chapters = {}
            for (let a of doc.querySelectorAll('.chapter-item a, a[href^="/' + id + '/"]')) {
                let href = a.attributes["href"] || ""
                let m = href.match(/^\/(\d+)\/(\d+)\.html/)
                if (!m) continue
                let name = a.text.trim()
                if (!name || name.indexOf("开始阅读") >= 0) continue
                chapters[m[2]] = name
            }

            let info = new ComicDetails({
                title: titleEl ? titleEl.text.trim() : `漫画 ${id}`,
                cover: cover,
                description: introEl ? introEl.text.trim() : "",
                tags: tags,
                chapters: chapters,
            })
            doc.dispose()
            return info
        },

        loadEp: async (comicId, epId) => {
            let html = await this.getHtml(`${this.base}/${comicId}/${epId}.html`)
            let images = this.decryptImages(html)
            // 空列表直接进阅读器会触发 App 的 clamp 崩溃（Invalid argument(s): 1），这里先拦住
            if (!images || images.length === 0) throw "未解析到章节图片（该话可能需登录、已下架或站点改版）"
            return { images: images }
        },
    }

    // ---------- 阅读页解密（同族 CMS 通用） ----------
    decryptImages(html) {
        let m = html.match(/params\s*=\s*'([^']+)'/)
        if (!m) {
            // 付费/VIP 章节：页面不输出 params，只渲染购买弹层
            if (html.indexOf("pay-chapter-box") >= 0 || html.indexOf("buy-box") >= 0) {
                throw "本章需金币购买或 VIP，请先在「漫画源设置」里登录账号"
            }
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
