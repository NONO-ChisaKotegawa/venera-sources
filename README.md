# Venera 漫画源

自用的 [Venera](https://github.com/venera-app/venera) 漫画源集合，共 17 个，全部为中文站点。

- 覆盖国漫 / 日漫 / 港台漫画，含分类、搜索、章节阅读
- 部分源支持 WebView 登录（解锁登录后可见内容）
- 每次推送自动跑语法与索引一致性校验（见 `.github/workflows/validate.yml`）

## 订阅

在 Venera 中打开 **漫画源 → 右上角 + → 从网络导入**，填入：

```
https://raw.githubusercontent.com/NONO-ChisaKotegawa/venera-sources/main/index.json
```

国内推荐 jsDelivr：

```
https://cdn.jsdelivr.net/gh/NONO-ChisaKotegawa/venera-sources@main/index.json
```

## 源列表

| 名称 | 文件 | 版本 | 备注 |
|---|---|---|---|
| W漫画 | `wmanhua.js` | 1.0.0 | — |
| YY漫画 | `yymanhua.js` | 1.0.1 | 图片需 Referer |
| Yaimer | `yaimer.js` | 1.0.0 | 图片为签名 URL，约 30 分钟过期 |
| 六漫画 | `liumanhua.js` | 1.1.1 | 需 WebView 登录 |
| 嗨皮漫画 | `hipmh.js` | 1.0.0 | 章节图为自定义编码 + 干扰图剔除 |
| 奇漫屋 | `qimanwu.js` | 1.0.1 | 部分作品图源桶已失效（内容下架） |
| 漫画bz | `mangabz.js` | 1.1.0 | 三镜像自动切换（防 DNS 污染） |
| xmanhua | `xmanhua.js` | 1.1.0 | 三镜像自动切换（防 DNS 污染） |
| 妙趣漫画 | `miaoqumh.js` | 1.0.1 | — |
| 漫画1234 | `mh1234.js` | 2.0.0 | 站点迁移至 wmh1234.com 后重写 |
| 漫画160 | `mh160.js` | 1.2.0 | 图床按章节 id 取模轮换 |
| 漫画社 | `manhuashe311.js` | 1.2.1 | 需 WebView 登录 |
| 漫畫狗 | `dogemanga.js` | 1.2.0 | 条目 503 时自动切换同作品另一简/繁条目 |
| 漫蛙漫画 | `manwame.js` | 2.0.0 | 多镜像自动切换；图片 AES-256 解密 |
| 爱看漫 | `ikmmh.js` | 1.0.9 | 域名会轮换，可在源设置里改 |
| 瓜子漫画 | `guazimanhua.js` | 1.0.0 | — |
| 花火漫画 | `hanabi.js` | 1.0.0 | 图片为签名 URL，约 30 分钟过期 |

## 文档

[发布与维护指南](docs/发布与维护指南.md)：上传流程、订阅、日常改源、提交规范、校验与排错速查。

## 更新机制

1. 修改对应的 `.js`；
2. 把文件里的 `version` 加一（如 `1.0.0` → `1.0.1`）；
3. **同步修改 `index.json` 里对应条目的 `version`**（不一致时 App 不会提示更新，CI 也会判红）；
4. 推送后在 App 里「检查更新」。

> jsDelivr 有约 12 小时缓存。需要立刻生效可访问
> `https://purge.jsdelivr.net/gh/NONO-ChisaKotegawa/venera-sources@main/index.json`，CI 在 push 时也会自动 purge。

## 仓库结构

```
index.json                        # 索引：name / fileName / key / version / description
*.js                              # 各个源脚本
scripts/validate.mjs              # 本地/CI 校验脚本
.github/workflows/validate.yml    # push 时自动校验
```

## 自动校验

每次 push / PR 会检查：

- `index.json` 字段齐全，`key`、`fileName` 不重复
- 每个 `fileName` 指向的文件真实存在
- 文件内的 `key` / `version` 与 `index.json` 一致
- 每个 `.js` 通过 `node --check` 语法检查

本地提交前可以先跑：

```bash
node scripts/validate.mjs
```

通过时输出 `✅ 全部通过`，失败会列出具体文件与原因并以非 0 退出。

## 常见问题

**导入后看不到源？**
确认仓库是 **Public**，且浏览器能直接打开 `index.json` 的 URL。

**改了源但 App 没提示更新？**
`index.json` 与 `.js` 里的 `version` 必须同时改。另外 jsDelivr 有缓存。

**某个源报 403 / Invalid image data？**
多为图床防盗链，检查该源的 `onImageLoad` 是否带了正确的 `Referer`。

**阅读进度 / 收藏丢失？**
源的 `key` 不能改，改了会被当成新源。

## 免责声明

本项目仅用于学习与技术研究，所有内容均来自第三方公开站点，仓库不存储任何漫画资源。
请自行确认所在地区的法律法规与站点服务条款，因使用产生的后果由使用者自负。

## 致谢

- [Venera](https://github.com/venera-app/venera)
- [venera-configs](https://github.com/venera-app/venera-configs)
- [Keiyoushi extensions](https://github.com/keiyoushi/extensions-source)
