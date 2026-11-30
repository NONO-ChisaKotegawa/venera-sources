/** @type {import('./_venera_.js')} */
/**
 * 漫蛙漫画 manwame.com（独立站，cms-2.0.1 模板）
 * 已实现：首页/更新/排行/分类/搜索/详情/章节列表
 * 已知限制：正文页把图片列表放在 params 里，由站点混淆脚本（jsjiami v7 + CryptoJS）前端解密，
 *   纯 JS 源无法执行那段代码，阅读可能失败并给出明确提示。
 */
class ManWaMe extends ComicSource {
    name = "漫蛙漫画";
    key = "manwame";
    version = "1.0.0";
    minAppVersion = "1.5.0";
    url = "";

    base = "https://manwame.com";

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Referer": "https://manwame.com/",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9",
    };

    async getHtml(url) {
        let res = await Network.get(url, this.headers);
        if (res.status !== 200) throw `HTTP ${res.status}: ${url}`;
        return res.body;
    }

    parseList(html) {
        let doc = new HtmlDocument(html);
        let comics = [];
        let seen = {};
        for (let a of doc.querySelectorAll('a[href^="/book/"]')) {
            let m = (a.attributes["href"] || "").match(/^\/book\/([A-Za-z0-9-]+)$/);
            if (!m) continue;
            let slug = m[1];
            if (seen[slug]) continue;
            let img = a.querySelector("img");
            if (!img) continue;
            seen[slug] = true;

            let title = img.attributes["alt"] || "";
            if (!title) {
                let card = a.parent;
                if (card) {
                    let t = card.querySelector("h3 a, h3");
                    if (t) title = t.text.trim();
                }
            }
            comics.push(new Comic({
                id: slug,
                title: title.trim(),
                cover: img.attributes["data-src"] || img.attributes["src"] || "",
            }));
        }
        doc.dispose();
        return comics;
    }

    maxPageOf(html) {
        let max = 1;
        let re = /[?&]page=(\d+)/g;
        let m;
        while ((m = re.exec(html)) != null) {
            let n = parseInt(m[1]);
            if (n > max) max = n;
        }
        return max;
    }

    explore = [
        {
            title: "首页",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/");
                return [{ title: "首页推荐", comics: this.parseList(html) }];
            },
        },
        {
            title: "更新",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/update");
                return [{ title: "最近更新", comics: this.parseList(html) }];
            },
        },
        {
            title: "排行",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/ranking");
                return [{ title: "排行榜", comics: this.parseList(html) }];
            },
        },
    ];

    category = {
        title: "分类",
        parts: [
            {
                name: "浏览",
                type: "fixed",
                categories: [
                    { label: "分类", target: { page: "category", attributes: { category: "category" } } },
                    { label: "更新", target: { page: "category", attributes: { category: "update" } } },
                    { label: "排行", target: { page: "category", attributes: { category: "ranking" } } },
                ],
            },
        ],
    };

    categoryComics = {
        load: async (category, param, options, page) => {
            let seg = category || "category";
            let url = page <= 1 ? `${this.base}/${seg}` : `${this.base}/${seg}?page=${page}`;
            let html = await this.getHtml(url);
            return { comics: this.parseList(html), maxPage: this.maxPageOf(html) };
        },
    };

    search = {
        load: async (keyword, options, page) => {
            let url = `${this.base}/search?q=${encodeURIComponent(keyword)}`;
            if (page > 1) url += `&page=${page}`;
            let html = await this.getHtml(url);
            return { comics: this.parseList(html), maxPage: this.maxPageOf(html) };
        },
        enableTagsSuggestions: false,
    };

    comic = {
        loadInfo: async (slug) => {
            let html = await this.getHtml(`${this.base}/book/${slug}`);
            let doc = new HtmlDocument(html);

            let titleEl = doc.querySelector("h1");
            let cover = "";
            let coverEl = doc.querySelector(".profile-cover img");
            if (coverEl) cover = coverEl.attributes["src"] || "";
            if (!cover) {
                let om = html.match(/property="og:image"\s+content="([^"]+)"/);
                if (om) cover = om[1];
            }

            let descEl = doc.querySelector(".intro-text");

            let chapters = {};
            for (let a of doc.querySelectorAll(".chapter-list a[href]")) {
                let m = (a.attributes["href"] || "").match(/\/book\/[^/]+\/(\d+)\.html$/);
                if (!m) continue;
                chapters[m[1]] = a.text.trim() || m[1];
            }

            let info = new ComicDetails({
                title: titleEl ? titleEl.text.trim() : `漫画 ${slug}`,
                cover: cover,
                description: descEl ? descEl.text.trim() : "",
                tags: {},
                chapters: chapters,
            });
            doc.dispose();
            return info;
        },

        loadEp: async (comicId, epId) => {
            let html = await this.getHtml(`${this.base}/book/${comicId}/${epId}.html`);

            let m = html.match(/params\s*=\s*'([^']+)'/);
            if (!m) throw "未找到章节参数，页面结构可能已变";

            let raw = m[1]
                .replace(/\\\//g, "/")
                .replace(/\\u002b/gi, "+")
                .replace(/\\u003d/gi, "=")
                .replace(/\\u002f/gi, "/");

            let bytes = new Uint8Array(Convert.decodeBase64(raw));
            if (bytes.length <= 16) throw "章节参数异常";

            // 站点用 AES-128-CBC：key 固定，IV 取密文前 16 字节
            let key = Convert.encodeUtf8("5V&RoR%Jf@rJPydF");
            let iv = bytes.slice(0, 16).buffer;
            let ct = bytes.slice(16).buffer;

            let data = null;
            try {
                let plain = Convert.decodeUtf8(Convert.decryptAesCbc(ct, key, iv));
                data = JSON.parse(plain);
            } catch (e) {
                data = null;
            }
            if (!data) {
                throw "本章正文由站点前端脚本混淆加密，源内无法解密（需要浏览器环境执行站点 JS）";
            }

            let list = data.chapter_images || [];
            let host = data.images_domain || (data.images_hosts && data.images_hosts[0]) || data.cdnurl || "";
            let images = [];
            for (let u of list) {
                if (!u) continue;
                images.push(u.indexOf("http") === 0 ? u : host + u);
            }
            if (images.length === 0) throw "未解析到章节图片";
            return { images: images };
        },

        onImageLoad: (url, comicId, epId) => {
            return { headers: { "Referer": "https://manwame.com/" } };
        },
    };
}
