/** @type {import('./_venera_.js')} */
/**
 * 漫画1234 m.wmh1234.com
 * 说明：原域名 mh1234.com 已停放（跳 ww17.amh1234.com 停车页），站点迁到 wmh1234.com 并换了新模板（mint）。
 *  - 详情 /comic/{id}.html，章节 /comic/{id}/{chapterId}.html
 *  - 章节页只是跳转壳，location.replace 到 reader.hqread.cc/r/{base64} 才是阅读器
 *  - 阅读器里图片在 img[data-src]（带 st/e 签名）
 *  - 搜索参数是 key（不是 keywords）
 */
// 站点给图片加了 ?st=签名&e=过期时间，过期后返回 410 Gone；
// 实测去掉查询串后同一路径直接 200，因此统一剥离
function cleanImageUrl(url) {
    let u = String(url || "");
    let i = u.indexOf("?");
    if (i >= 0) u = u.slice(0, i);
    i = u.indexOf("#");
    if (i >= 0) u = u.slice(0, i);
    return u;
}

class MH1234 extends ComicSource {
    name = "漫画1234";
    key = "mh1234";
    version = "2.1.1";
    minAppVersion = "1.5.0";
    url = "https://cdn.jsdelivr.net/gh/venera-app/venera-configs@main/mh1234.js";

    base = "https://m.wmh1234.com";

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Referer": "https://m.wmh1234.com/",
    };

    async getHtml(url) {
        // 阅读器域名 reader.hqread.cc 的 TLS 偶发被对端直接断开（UnexpectedEof / tls handshake eof），
        // 属于瞬时故障，重试即可；另外 5xx 也重试
        let lastErr = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                let res = await Network.get(url, this.headers);
                if (res.status === 200) return res.body;
                if (res.status < 500) throw `HTTP ${res.status}: ${url}`;
                lastErr = `HTTP ${res.status}: ${url}`;
            } catch (e) {
                let msg = (e && e.message) || String(e);
                // 4xx 不重试
                if (/^HTTP 4\d\d/.test(msg)) throw e;
                lastErr = msg;
            }
            if (attempt < 2) {
                await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
            }
        }
        throw lastErr || `请求失败: ${url}`;
    }

    // 列表卡片：指向 /comic/{id}.html 且带图
    parseCards(html) {
        let doc = new HtmlDocument(html);
        let comics = [];
        let seen = {};
        for (let a of doc.querySelectorAll('a[href*="/comic/"]')) {
            let m = (a.attributes["href"] || "").match(/^\/comic\/(\d+)\.html$/);
            if (!m) continue;
            let id = m[1];
            if (seen[id]) continue;
            let img = a.querySelector("img");
            if (!img) continue;
            seen[id] = true;

            let title = img.attributes["alt"] || "";
            if (!title) {
                let box = a.parent;
                if (box) {
                    let t = box.querySelector("h2, h3, .comic-card__title");
                    if (t) title = t.text.trim();
                }
            }
            comics.push(new Comic({
                id: id,
                title: title.trim(),
                cover: img.attributes["data-src"] || img.attributes["src"] || "",
            }));
        }
        doc.dispose();
        return comics;
    }

    maxPageOf(html, seg) {
        let max = 1;
        let re = new RegExp("/" + seg + "/page/(\\d+)", "g");
        let m;
        while ((m = re.exec(html)) != null) {
            let n = parseInt(m[1]);
            if (n > max) max = n;
        }
        return max;
    }

    // 发现页
    explore = [
        {
            title: "首页推荐",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/");
                return [{ title: "首页推荐", comics: this.parseCards(html) }];
            },
        },
        {
            title: "最近更新",
            type: "multiPartPage",
            load: async () => {
                let html = await this.getHtml(this.base + "/custom/update");
                return [{ title: "最近更新", comics: this.parseCards(html) }];
            },
        },
    ];

    // 分类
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
    };

    categoryComics = {
        load: async (category, param, options, page) => {
            let url = page <= 1 ? `${this.base}/category/` : `${this.base}/category/page/${page}`;
            let html = await this.getHtml(url);
            return { comics: this.parseCards(html), maxPage: this.maxPageOf(html, "category") };
        },
    };

    // 搜索
    search = {
        load: async (keyword, options, page) => {
            let url = `${this.base}/search/?key=${encodeURIComponent(keyword)}&page=${page}`;
            let html = await this.getHtml(url);
            let comics = this.parseCards(html);
            let total = 0;
            let tm = html.match(/共\s*<strong>(\d+)<\/strong>/);
            if (tm) total = parseInt(tm[1]);
            let maxPage = total > 0 ? Math.ceil(total / 10) : page;
            if (comics.length === 0) maxPage = page > 1 ? page - 1 : 1;
            return { comics: comics, maxPage: maxPage };
        },
        enableTagsSuggestions: false,
    };

    // 详情与阅读
    comic = {
        loadInfo: async (id) => {
            let html = await this.getHtml(`${this.base}/comic/${id}.html`);
            let doc = new HtmlDocument(html);

            let titleEl = doc.querySelector("#mintWorkTitle");
            if (!titleEl) titleEl = doc.querySelector(".mint-work-info h2");
            let coverEl = doc.querySelector(".mint-work-cover");
            let introEl = doc.querySelector(".mint-work-description, .mint-detail-desc");

            // 作者 / 题材都在 mint-work-info 的 p 里，第一个 p 是作者
            let tags = {};
            let infoEl = doc.querySelector(".mint-work-info");
            if (infoEl) {
                let ps = infoEl.querySelectorAll("p");
                if (ps.length > 0) {
                    let author = ps[0].text.trim().replace(/\s*著\s*$/, "");
                    if (author) tags["作者"] = [author];
                }
                if (ps.length > 1) {
                    let genre = ps[1].text.trim();
                    if (genre) tags["题材"] = genre.split(/\s+/);
                }
            }

            let chapters = {};
            let arr = [];
            for (let a of doc.querySelectorAll(".mint-chapter-grid a[data-chapter-id]")) {
                let cid = a.attributes["data-chapter-id"];
                if (!cid) continue;
                arr.push([cid, a.text.trim() || cid]);
            }
            // 页面是倒序（最新在前），反转成正序
            for (let i = arr.length - 1; i >= 0; i--) chapters[arr[i][0]] = arr[i][1];

            let info = new ComicDetails({
                title: titleEl ? titleEl.text.trim() : `漫画 ${id}`,
                cover: coverEl ? (coverEl.attributes["src"] || "") : "",
                description: introEl ? introEl.text.trim() : "",
                tags: tags,
                chapters: chapters,
            });
            doc.dispose();
            return info;
        },

        loadEp: async (comicId, epId) => {
            let html = await this.getHtml(`${this.base}/comic/${comicId}/${epId}.html`);

            // 正常情况下章节页是跳转壳；若站点改成直接渲染，也兼容
            let readerUrl = "";
            let rm = html.match(/location\.replace\("([^"]+)"\)/);
            if (rm) readerUrl = rm[1];
            if (!readerUrl) {
                let rd = new HtmlDocument(html);
                let imgs = rd.querySelectorAll("img[data-src]");
                let out = [];
                for (let im of imgs) {
                    let u = im.attributes["data-src"] || "";
                    if (u.indexOf("/images/comic/") >= 0) out.push(cleanImageUrl(u));
                }
                rd.dispose();
                if (out.length > 0) return { images: out };
                throw "章节页既没有跳转也没有图片";
            }

            let page = await this.getHtml(readerUrl);
            let doc = new HtmlDocument(page);
            let images = [];
            for (let im of doc.querySelectorAll("img[data-src]")) {
                let u = im.attributes["data-src"] || "";
                if (!u) continue;
                if (u.indexOf("/images/comic/") < 0) continue;
                images.push(cleanImageUrl(u));
            }
            doc.dispose();
            if (images.length === 0) throw "未解析到章节图片";
            return { images: images };
        },

        onImageLoad: (url, comicId, epId) => {
            return {
                url: cleanImageUrl(url),
                headers: { "Referer": "https://reader.hqread.cc/" },
            };
        },

        onThumbnailLoad: (url) => {
            return { url: cleanImageUrl(url) };
        },
    };
}
