/** @type {import('./_venera_.js')} */
/**
 * 漫蛙漫画
 * 说明：站点会轮换域名，入口 https://mwmw.cc/ 上有一份候选列表，
 *   每个域名可用时访问 /check 会返回 "mw"。
 * 接口（与 Mihon 的 manwamanhua 扩展一致）：
 *   分类 POST /api/cate/{tags}   {page:{page,pageSize},sort,comic:{status,day,level,areaId}}
 *   搜索 GET  /api/search?type=mh&page=&pageSize=20&keyword=
 *   详情 GET  /api/comic/{id}
 *   章节 GET  /api/comic/{id}/chapters
 *   取图 GET  /api/comic/image/{chapterId}?page=&page_size=100&image_source=
 * 图片：/en_images/ 下的响应是 AES-256-CBC（IV 前置 16 字节），需在 onResponse 里解密
 */
class ManWaMe extends ComicSource {
    name = "漫蛙漫画";
    key = "manwame";
    version = "2.0.0";
    minAppVersion = "1.5.0";
    url = "";

    // 备用域名（来自 mwmw.cc 的域名页，会在运行时逐个 /check 探测）
    mirrors = [
        "https://manwabc.cc",
        "https://manwabd.cc",
        "https://manwauu.cc",
        "https://manwamm.cc",
        "https://manwawz.cc",
        "https://manwabb.cc",
        "https://manwarr.cc",
        "https://manwayy.cc",
        "https://manwahh.cc",
    ];

    // 图片解密用（32 字节，AES-256-CBC）
    imageKey = "0B6666A0-BB59-1381-B746-a0E4C9AC";

    pageSize = 36;
    searchPageSize = 20;

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9",
    };

    // 探测可用域名（失败时换下一个）
    async ensureBase(from) {
        if (this._base && from === undefined) return this._base;
        let start = from || 0;
        for (let i = start; i < this.mirrors.length; i++) {
            let m = this.mirrors[i];
            try {
                let res = await Network.get(m + "/check", Object.assign({}, this.headers, { "Referer": m + "/" }));
                if (res.status === 200 && (res.body || "").indexOf("mw") >= 0) {
                    this._base = m;
                    return m;
                }
            } catch (e) {
                // 换下一个
            }
        }
        this._base = this.mirrors[0];
        return this._base;
    }

    async getJson(path, referer) {
        for (let attempt = 0; attempt < 2; attempt++) {
            let base = await this.ensureBase(attempt === 0 ? undefined : this.mirrors.indexOf(this._base) + 1);
            let h = Object.assign({}, this.headers, { "Referer": base + (referer || "/") });
            let res
            try {
                res = await Network.get(base + path, h)
            } catch (e) {
                this._base = null
                continue
            }
            if (res.status !== 200) {
                this._base = null
                if (attempt === 0) continue
                throw `HTTP ${res.status}: ${path}`
            }
            let data = JSON.parse(res.body)
            if (data.code && data.code !== 200) throw data.msg || "接口返回异常"
            return data.data
        }
        throw `接口请求失败：${path}`
    }

    async postJson(path, body, referer) {
        for (let attempt = 0; attempt < 2; attempt++) {
            let base = await this.ensureBase(attempt === 0 ? undefined : this.mirrors.indexOf(this._base) + 1);
            let h = Object.assign({}, this.headers, {
                "Referer": base + (referer || "/"),
                "Content-Type": "application/json",
                "Origin": base,
            });
            let res
            try {
                res = await Network.post(base + path, h, JSON.stringify(body))
            } catch (e) {
                this._base = null
                continue
            }
            if (res.status !== 200) {
                this._base = null
                if (attempt === 0) continue
                throw `HTTP ${res.status}: ${path}`
            }
            let data = JSON.parse(res.body)
            if (data.code && data.code !== 200) throw data.msg || "接口返回异常"
            return data.data
        }
        throw `接口请求失败：${path}`
    }

    toComic(item) {
        // 分类接口给的是 url:"/comic/172946"，搜索接口给的是 id:172946
        let id = "";
        if (item.id !== undefined && item.id !== null) {
            id = String(item.id);
        } else if (item.url) {
            let m = String(item.url).match(/(\d+)/);
            id = m ? m[1] : String(item.url);
        }
        return new Comic({
            id: id,
            title: (item.title || "").trim(),
            subTitle: item.author || "",
            cover: item.cover || item.pic || "",
            tags: item.tags ? String(item.tags).split(/[,，]/).map((s) => s.trim()).filter((s) => s) : [],
        });
    }

    // 分类列表（page 从 1 开始）
    async cateList(page, sort) {
        let d = await this.postJson(
            "/api/cate/",
            {
                page: { page: page, pageSize: this.pageSize },
                sort: sort,
                comic: { status: -1, day: 0, level: 0, areaId: 0 },
            },
            "/cate/"
        );
        let list = (d.list || []).map((x) => this.toComic(x));
        let total = d.total || 0;
        return { comics: list, maxPage: page * this.pageSize < total ? page + 1 : page };
    }

    explore = [
        {
            title: "人气",
            type: "multiPartPage",
            load: async () => {
                let r = await this.cateList(1, 2);
                return [{ title: "人气", comics: r.comics }];
            },
        },
        {
            title: "最新",
            type: "multiPartPage",
            load: async () => {
                let r = await this.cateList(1, 0);
                return [{ title: "最新", comics: r.comics }];
            },
        },
    ];

    category = {
        title: "分类",
        parts: [
            {
                name: "排序",
                type: "fixed",
                categories: [
                    { label: "人气", target: { page: "category", attributes: { category: "2" } } },
                    { label: "最新", target: { page: "category", attributes: { category: "0" } } },
                ],
            },
        ],
    };

    categoryComics = {
        load: async (category, param, options, page) => {
            let sort = parseInt(category || "2");
            if (isNaN(sort)) sort = 2;
            return this.cateList(page, sort);
        },
    };

    search = {
        load: async (keyword, options, page) => {
            let path = `/api/search?type=mh&page=${page}&pageSize=${this.searchPageSize}&keyword=${encodeURIComponent(keyword)}`;
            let d = await this.getJson(path, "/search/");
            let list = (d.list || []).map((x) => this.toComic(x));
            let total = d.total || 0;
            return { comics: list, maxPage: page * this.searchPageSize < total ? page + 1 : page };
        },
        enableTagsSuggestions: false,
    };

    comic = {
        loadInfo: async (id) => {
            let d = await this.getJson(`/api/comic/${id}`, `/comic/${id}`);

            let tags = {}
            if (d.author) tags["作者"] = [String(d.author).trim()]
            if (d.tags) {
                let g = String(d.tags).split(/[,，]/).map((s) => s.trim()).filter((s) => s)
                if (g.length > 0) tags["题材"] = g
            }

            let chapters = {}
            try {
                let c = await this.getJson(`/api/comic/${id}/chapters`, `/comic/${id}`);
                let list = (c.list || []).slice();
                // 正序显示
                list.sort((a, b) => {
                    let sa = Number(a.sortId || 0), sb = Number(b.sortId || 0);
                    if (sa !== sb) return sa - sb;
                    return Number(a.id || 0) - Number(b.id || 0);
                });
                for (let it of list) {
                    chapters[String(it.id)] = it.title || String(it.id);
                }
            } catch (e) {
                throw `章节列表加载失败：${(e && e.message) || e}`;
            }

            return new ComicDetails({
                title: (d.title || `漫画 ${id}`).trim(),
                cover: d.cover || "",
                description: d.description || "",
                tags: tags,
                chapters: chapters,
            });
        },

        loadEp: async (comicId, epId) => {
            let images = []
            let page = 1
            let totalPages = 1
            for (let i = 0; i < 10; i++) {
                let d = await this.getJson(
                    `/api/comic/image/${epId}?page=${page}&page_size=100&image_source=`,
                    `/comic/${comicId}/${epId}`
                )
                let list = d.images || []
                for (let im of list) {
                    // 站点用 width=-1 标记缺失页
                    if (!im || !im.url) continue
                    if (im.width === -1) continue
                    images.push(im.url)
                }
                let pg = d.pagination || {}
                totalPages = pg.total_pages || 1
                if (page >= totalPages) break
                page++
            }
            if (images.length === 0) throw "未解析到章节图片（该话可能需要 VIP/金币）"
            return { images: images }
        },

        // /en_images/ 下的图片是「16 字节 IV + AES-256-CBC 密文」
        onImageLoad: (url, comicId, epId) => {
            return this.imageConfig(url)
        },

        onThumbnailLoad: (url) => {
            return this.imageConfig(url)
        },
    }

    imageConfig(url) {
        if (!url || url.indexOf("/en_images/") < 0) {
            return {}
        }
        let key = Convert.encodeUtf8(this.imageKey)
        return {
            onResponse: (data) => {
                let bytes = new Uint8Array(data)
                if (bytes.length <= 16) return data
                let iv = bytes.slice(0, 16).buffer
                let ct = bytes.slice(16).buffer
                return Convert.decryptAesCbc(ct, key, iv)
            },
        }
    }
}
