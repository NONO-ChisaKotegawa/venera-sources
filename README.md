# Venera 漫画源

自用/分享的 [Venera](https://github.com/venera-app/venera) 漫画源集合，共 15 个。

## 订阅

在 Venera 中打开 **漫画源 → 右上角 + → 从网络导入**，填入下面的地址：

```
https://raw.githubusercontent.com/<你的用户名>/<仓库名>/main/index.json
```

或使用 jsDelivr（国内更快）：

```
https://cdn.jsdelivr.net/gh/<你的用户名>/<仓库名>@main/index.json
```

## 源列表

| 名称 | 文件 | 版本 | 说明 |
|---|---|---|---|
| 漫畫狗 | `dogemanga.js` | 1.1.0 | 漫畫狗 dogemanga.com |
| 瓜子漫画 | `guazimanhua.js` | 1.0.0 | 瓜子漫画 www.guazimanhua.com |
| 花火漫画 | `hanabi.js` | 1.0.0 | 花火漫画 web.hanabimanga.com |
| 嗨皮漫画 | `hipmh.js` | 1.0.0 | 嗨皮漫画 m.hipmh.com |
| 爱看漫 | `ikmmh.js` | 1.0.9 | 爱看漫 ymcdnyfqdapp.ikmmh.com |
| 六漫画 | `liumanhua.js` | 1.1.0 | 六漫画 m.liumanhua.com（WebView 登录） |
| 漫画社 | `manhuashe311.js` | 1.2.0 | 漫画社 www.311s.com（WebView 登录） |
| 漫蛙漫画 | `manwame.js` | 2.0.0 | 漫蛙漫画 多镜像 manwa*.cc（图片 AES-256 解密） |
| 漫画1234 | `mh1234.js` | 2.0.0 | 漫画1234 m.wmh1234.com |
| 漫画160 | `mh160.js` | 1.2.0 | 漫画160 m.mh160mh.com |
| 妙趣漫画 | `miaoqumh.js` | 1.0.0 | 妙趣漫画 m.miaoqumh.org |
| 奇漫屋 | `qimanwu.js` | 1.0.0 | 奇漫屋 m.qimanwu.app |
| W漫画 | `wmanhua.js` | 1.0.0 | W漫画 www.wmanhua.com |
| Yaimer | `yaimer.js` | 1.0.0 | Yaimer bx.yaimer.com |
| YY漫画 | `yymanhua.js` | 1.0.0 | YY漫画 yymanhua.com |

## 更新源

1. 修改对应的 `.js` 文件；
2. 把该文件里的 `version` 加一（如 `1.0.0` → `1.0.1`）；
3. 同步修改 `index.json` 里对应条目的 `version`；
4. 提交推送后在 App 里「检查更新」。

> jsDelivr 有缓存（约 12 小时）。需要立刻生效可访问
> `https://purge.jsdelivr.net/gh/<用户名>/<仓库名>@main/index.json` 刷新，或直接用 raw.githubusercontent 地址。

## 目录结构

```
index.json      # 索引：name / fileName / key / version / description
*.js            # 各个源脚本
```

## 自动校验

每次 push 会跑 `.github/workflows/validate.yml`，检查：

- `index.json` 字段齐全、`key` / `fileName` 不重复
- 每个 `fileName` 指向的文件真实存在
- 文件里的 `name` / `key` / `version` 与 `index.json` 一致（版本不一致会导致 App 不提示更新）
- 每个 `.js` 通过 `node --check` 语法检查

提交前可以先在本地跑一遍：

```bash
node scripts/validate.mjs
```

校验通过会输出 `✅ 全部通过`，失败则以非 0 退出并列出具体文件和原因。

## 注意

- `key` 是源的唯一标识，**不要随意改动**，否则已有的收藏/阅读记录会丢失；
- 脚本仅抓取公开页面，请自行确认所在地区的合规性与站点条款；
- 站点改版会导致解析失效，欢迎提 issue。
