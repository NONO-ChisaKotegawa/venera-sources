/**
 * 嗨皮漫画 m.hipmh.com
 * 参考 keiyoushi 的 xipimanhua 扩展：
 *   API  https://hipapi1.s3file.top
 *     /v1/mangas?sort=popular|updated&page=&per_page=18
 *     /v1/search?q=&page=&page_size=20
 *     /v1/manga?mid=            详情
 *     /v1/manga/chapters?mid=&page=&per_page=50&order=desc
 *     /v2/chapter?hid=          章节图片（images 为自定义编码字符串）
 *   图片基址按 line 选择（line=9 用 "<line>s" 那组）
 *   mid / hid 都是 base64url，章节 hid = b64("m:<mid>-c:<cid>")-<suffix>
 */
class XiPiManhua extends ComicSource {
    name = "嗨皮漫画"
    key = "hipmh"
    version = "1.1.0"
    minAppVersion = "1.6.0"
    url = ""

    base = "https://m.hipmh.com"
    api = "https://hipapi1.s3file.top"
    coverUrl = "https://cover.s3imgs.top"

    imageHosts = {
        "line1": "https://hip-tx-1.s3imgs.top",
        "line1s": "https://hip-tx-s1.s3imgs.top",
        "line2": "https://hip-cf-1.s3imgs.top",
        "line2s": "https://hip-cf-s1.s3imgs.top",
    }

    // 站点阅读器自己的字母表（用于还原 pages 列表）
    encAlphabet = "_-9876543210abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
    decAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Referer": "https://m.hipmh.com/",
        "Accept": "application/json, text/plain, */*",
    }

    async getJson(url) {
        let res = await Network.get(url, this.headers)
        if (res.status !== 200) throw `HTTP ${res.status}: ${url}`
        let data = JSON.parse(res.body)
        if (data.code && data.code !== 200) throw data.message || "接口返回异常"
        return data.data
    }

    toBase64Url(text) {
        let b = Convert.encodeBase64(Convert.encodeUtf8(text))
        return b.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
    }

    fromBase64Url(text) {
        let b = String(text).replace(/-/g, "+").replace(/_/g, "/")
        // 站点的 base64url 不带 = padding，长度可能是 22/23，直接解会报 Invalid length
        let pad = b.length % 4
        if (pad === 2) b += "=="
        else if (pad === 3) b += "="
        else if (pad === 1) b += "==="
        return Convert.decodeUtf8(Convert.decodeBase64(b))
    }

    toComic(item) {
        let mid = (item.mid || item.id || "").split("-")[0]
        let cover = item.vertical_image_url || ""
        return new Comic({
            id: mid,
            title: (item.title || "").trim(),
            cover: cover ? this.coverUrl + cover : "",
        })
    }

    // ---------- 发现页 ----------

    explore = [
        {
            title: "热门",
            type: "multiPartPage",
            load: async () => {
                let d = await this.getJson(`${this.api}/v1/mangas?sort=popular&page=1&per_page=18`)
                return [{ title: "热门", comics: (d.items || []).map((x) => this.toComic(x)) }]
            },
        },
        {
            title: "最近更新",
            type: "multiPartPage",
            load: async () => {
                let d = await this.getJson(`${this.api}/v1/mangas?sort=updated&page=1&per_page=18`)
                return [{ title: "最近更新", comics: (d.items || []).map((x) => this.toComic(x)) }]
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
                    { label: "热门", target: { page: "category", attributes: { category: "popular" } } },
                    { label: "最近更新", target: { page: "category", attributes: { category: "updated" } } },
                ],
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            let sort = category === "updated" ? "updated" : "popular"
            let d = await this.getJson(`${this.api}/v1/mangas?sort=${sort}&page=${page}&per_page=18`)
            return {
                comics: (d.items || []).map((x) => this.toComic(x)),
                maxPage: d.total_pages || page,
            }
        },
    }

    // ---------- 搜索 ----------

    search = {
        load: async (keyword, options, page) => {
            let url = `${this.api}/v1/search?q=${encodeURIComponent(keyword)}&page=${page}&page_size=20`
            let d = await this.getJson(url)
            let comics = []
            let seen = {}
            for (let it of d.data || []) {
                let c = this.toComic(it)
                if (seen[c.id]) continue
                seen[c.id] = true
                comics.push(c)
            }
            return { comics: comics, maxPage: d.total_pages || page }
        },
        enableTagsSuggestions: false,
    }

    // ---------- 详情与阅读 ----------

    comic = {
        loadInfo: async (id) => {
            let d = await this.getJson(`${this.api}/v1/manga?mid=${id}`)

            let tags = {}
            let authors = (d.authors || []).map((x) => (x.name || "").trim()).filter((x) => x)
            if (authors.length > 0) tags["作者"] = authors
            let genres = (d.categories || []).concat(d.genres || []).map((x) => (x.name || "").trim())
            if (genres.length > 0) tags["题材"] = genres

            // 章节：接口分页，逐页取完
            let chapters = {}
            let arr = []
            let totalPages = 1
            for (let p = 1; p <= 20; p++) {
                let c = await this.getJson(`${this.api}/v1/manga/chapters?mid=${id}&page=${p}&per_page=50&order=desc`)
                totalPages = c.total_pages || 1
                for (let it of c.items || []) {
                    arr.push([it.hid, (it.title || "").trim()])
                }
                if (p >= totalPages) break
            }
            // 接口是倒序，反转成正序
            for (let i = arr.length - 1; i >= 0; i--) {
                if (!arr[i][0]) continue
                chapters[arr[i][0]] = arr[i][1] || arr[i][0]
            }

            let cover = d.vertical_image_url || ""
            return new ComicDetails({
                title: (d.title || `漫画 ${id}`).trim(),
                cover: cover ? this.coverUrl + cover : "",
                description: d.description || "",
                tags: tags,
                chapters: chapters,
            })
        },

        loadEp: async (comicId, epId) => {
            let hid = epId
            // 章节 hid = b64url("m:<mid>-c:<cid>") + "-" + b64url("<mid>:<ver>")
            // 接口要 b64url("c:<cid>")，带不带后面的 suffix 都能返回
            // 注意 base64url 字母表本身含 "-"，不能简单 split("-")[0]，要逐个位置试
            let cid = ""
            let suffix = ""
            let pos = hid.indexOf("-")
            while (pos > 0) {
                try {
                    let left = this.fromBase64Url(hid.slice(0, pos))
                    let m = left.match(/^m:(\d+)-c:(\d+)$/)
                    if (m) {
                        cid = m[2]
                        suffix = hid.slice(pos + 1)
                        break
                    }
                } catch (e) {
                    // 该切点不是分隔符，继续
                }
                pos = hid.indexOf("-", pos + 1)
            }
            let apiHid = cid
                ? this.toBase64Url("c:" + cid) + (suffix ? "-" + suffix : "")
                : hid

            let d = await this.getJson(`${this.api}/v2/chapter?hid=${encodeURIComponent(apiHid)}`)
            let images = []
            if (typeof d.images === "string") {
                images = this.decodeImages(d.images)
            } else if (Array.isArray(d.images)) {
                images = d.images
            }

            // 站点会混入一张干扰图，按它的算法剔除
            this.dropDecoy(images, d.order_id, d.sid)

            let line = d.line === 9 ? "line1s" : "line1"
            if (d.line === 2) line = "line2"
            let host = this.imageHosts[line] || this.imageHosts["line1"]

            let urls = []
            for (let p of images) {
                if (!p) continue
                urls.push(p.startsWith("http") ? p : host + p)
            }
            if (urls.length === 0) throw "未解析到章节图片"
            return { images: urls }
        },

        onImageLoad: (url, comicId, epId) => {
            return { headers: { "Referer": "https://m.hipmh.com/" } }
        },
    }

    // 阅读器的 pages 字符串：头 "qM9" 尾 "Z7"，中间按 head/mid/tail 三段重排，
    // 再按 7 字符分块、奇数块反转，最后做字母表替换 + base64 解码
    decodeImages(encoded) {
        let body = encoded.substring(3, encoded.length - 2)
        let tailLength = Math.floor((body.length - 5) / 3)
        let headLength = Math.floor((body.length - 5 - tailLength) / 2)

        let head = body.substring(0, headLength)
        let mid = body.substring(headLength + 2, body.length - 3 - tailLength)
        let tail = body.substring(body.length - tailLength)

        let s = tail + head + mid
        let out = ""
        for (let i = 0; i < s.length; i += 7) {
            let blk = s.substring(i, i + 7)
            if ((i / 7) % 2 === 1) blk = blk.split("").reverse().join("")
            out += blk
        }

        let mapped = ""
        for (let ch of out) {
            let idx = this.encAlphabet.indexOf(ch)
            mapped += idx >= 0 ? this.decAlphabet[idx] : ch
        }

        let b64 = mapped.replace(/-/g, "+").replace(/_/g, "/")
        let text = Convert.decodeUtf8(Convert.decodeBase64(b64))
        let list = JSON.parse(text)
        if (!Array.isArray(list)) throw "章节图片解析失败"
        return list
    }

    // key = (sid * 0x9E3779B1 XOR size * 0x85EBCA6B) % size；要删的索引 = order_id XOR key
    dropDecoy(images, orderId, sid) {
        let size = images.length
        if (size === 0) return
        try {
            let sizeB = BigInt(size)
            let key = ((BigInt(sid) * 0x9E3779B1n) ^ (sizeB * 0x85EBCA6Bn)) % sizeB
            let idx = BigInt(orderId) ^ key
            if (idx >= 0n && idx < sizeB) images.splice(Number(idx), 1)
        } catch (e) {
            // 引擎不支持 BigInt 时放弃剔除，多一张图不影响阅读
        }
    }
}
