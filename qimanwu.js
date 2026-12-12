/**
 * 奇漫屋 m.qimanwu.app
 * 结构：服务端渲染 PHP + 阅读页 AES 解密参数
 */
class QiManWu extends ComicSource {
    name = "奇漫屋"
    key = "qimanwu"
    version = "1.1.0"
    minAppVersion = "1.6.0"
    url = ""

    // 站点域名会变（当前 https://m.qimanwu.app 已无 A 记录），可在源设置里覆盖
    defaultBase = "https://m.qimanwu.app"
    base = "https://m.qimanwu.app"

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
        "Referer": "https://m.qimanwu.app/",
    }

    // ---------- 通用解析 ----------

    // 列表页 li 结构：a[href=/comic/xxx] > img, .info > a > p.title / p.subtitle / p.bottom
    parseList(html) {
        let doc = new HtmlDocument(html)
        let items = doc.querySelectorAll(".rankList li")
        let comics = []
        for (let li of items) {
            let link = li.querySelector("a")
            if (!link) continue
            let href = link.attributes["href"] || ""
            let m = href.match(/\/comic\/([A-Za-z0-9]+)/)
            if (!m) continue
            let img = li.querySelector("img")
            let cover = img ? img.attributes["src"] || "" : ""
            let titleEl = li.querySelector("p.title")
            let subEl = li.querySelector("p.bottom")
            comics.push(new Comic({
                id: m[1],
                title: titleEl ? titleEl.text.trim() : "",
                subTitle: subEl ? subEl.text.trim() : "",
                cover: cover.startsWith("http") ? cover : this.base + cover,
            }))
        }
        doc.dispose()
        return comics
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
        // 站点后端偶发 500（返回自带错误页「页面处理失败」），重试一次
        let lastStatus = 0
        for (let attempt = 0; attempt < 2; attempt++) {
            let res = await Network.get(url, this.headers)
            lastStatus = res.status
            if (res.status === 200) {
                if (res.body.indexOf("页面处理失败") >= 0) {
                    throw "源站后端异常（页面处理失败），请稍后重试该章节"
                }
                return res.body
            }
            if (res.status < 500) break
        }
        throw `源站返回 HTTP ${lastStatus}，请稍后重试`
    }

    // ---------- 发现页 ----------

    explore = [
        {
            title: "最新更新",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/custom/update")
                return [{ title: "最新更新", comics: this.parseList(html) }]
            },
        },
        {
            title: "精品推荐",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/custom/boutique")
                return [{ title: "精品推荐", comics: this.parseList(html) }]
            },
        },
        {
            title: "编辑推荐",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/custom/recom")
                return [{ title: "编辑推荐", comics: this.parseList(html) }]
            },
        },
    ]

    // ---------- 分类 ----------

    category = {
        title: "全部分类",
        parts: [
            {
                name: "浏览",
                type: "fixed",
                categories: [
                    {
                        label: "全部漫画",
                        target: { page: "category", attributes: { category: "all" } },
                    },
                ],
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            let url = page <= 1 ? `${this.base}/category` : `${this.base}/category/page/${page}`
            let html = await this.getHtml(url)
            return {
                comics: this.parseList(html),
                maxPage: this.maxPageOf(html),
            }
        },
    }

    // ---------- 搜索 ----------

    search = {
        load: async (keyword, options, page) => {
            let url = `${this.base}/search?key=${encodeURIComponent(keyword)}`
            if (page > 1) url += `&page=${page}`
            let html = await this.getHtml(url)
            let comics = this.parseList(html)
            return {
                comics: comics,
                // 站点不返回总页数：有结果就允许继续翻，翻到空页自然停
                maxPage: comics.length > 0 ? page + 1 : page,
            }
        },
    }

    // ---------- 详情与阅读 ----------

    comic = {
        loadInfo: async (id) => {
            let html = await this.getHtml(`${this.base}/comic/${id}`)
            let doc = new HtmlDocument(html)

            let title = doc.querySelector(".detailTop .title")
            let coverEl = doc.querySelector(".detailTop img.cover")
            let subs = doc.querySelectorAll(".detailTop .subtitle")
            let descEl = doc.querySelector(".detailContent p")

            let author = ""
            let tags = {}
            let updateTime = ""
            for (let s of subs) {
                let t = s.text.trim()
                if (t.startsWith("作者")) author = t.replace(/^作者[:：]\s*/, "")
                else if (t.startsWith("更新至")) updateTime = t.replace(/^更新至[:：]\s*/, "")
            }
            if (author) tags["作者"] = [author]

            // 章节：页面为倒序，转成正序
            let chapters = {}
            let links = doc.querySelectorAll(".chapterList li a")
            let arr = []
            for (let a of links) {
                let href = a.attributes["href"] || ""
                let m = href.match(/\/chapter\/([A-Za-z0-9]+)\.html/)
                if (!m) continue
                arr.push([m[1], a.text.trim()])
            }
            for (let i = arr.length - 1; i >= 0; i--) {
                chapters[arr[i][0]] = arr[i][1]
            }

            let cover = coverEl ? coverEl.attributes["src"] || "" : ""
            let info = new ComicDetails({
                title: title ? title.text.trim() : `漫画 ${id}`,
                cover: cover.startsWith("http") ? cover : this.base + cover,
                description: descEl ? descEl.text.trim() : "",
                tags: tags,
                chapters: chapters,
            })
            doc.dispose()
            return info
        },

        loadEp: async (comicId, epId) => {
            let html = await this.getHtml(`${this.base}/chapter/${epId}.html`)
            let images = this.decryptImages(html)
            // 空列表直接进阅读器会触发 App 的 clamp 崩溃（Invalid argument(s): 1），这里先拦住
            if (!images || images.length === 0) throw "未解析到章节图片（该话可能需登录、已下架或站点改版）"
            return { images: images }
        },

        onImageLoad: (url, comicId, epId) => {
            return {
                headers: {
                    "Referer": `${this.base}/chapter/${epId}.html`,
                    "User-Agent": this.headers["User-Agent"],
                },
            }
        },
    }

    // ---------- 阅读页参数解密 ----------
    // 页面内：var params = '<base64>'
    // 算法：base64 解码 → 前 16 字节为 IV → 其余为 AES-128-CBC 密文，key 固定
    decryptImages(html) {
        let m = html.match(/var\s+params\s*=\s*'([^']+)'/)
        if (!m) {
            // 兜底：极少数页面直接给出图片地址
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

        let buf = Convert.decodeBase64(raw)
        let bytes = new Uint8Array(buf)
        if (bytes.length <= 16) throw "章节参数异常"

        let iv = bytes.slice(0, 16).buffer
        let cipher = bytes.slice(16).buffer
        let key = Convert.encodeUtf8("9S8$vJnU2ANeSRoF")

        let plain = Convert.decodeUtf8(Convert.decryptAesCbc(cipher, key, iv))
        // 去掉可能残留的 PKCS7 填充
        plain = plain.replace(/[\u0000-\u001f]+$/g, "")
        let data = JSON.parse(plain)
        if (!data.images || !Array.isArray(data.images)) throw "章节解析失败"
        return data.images
    }
}
