#!/usr/bin/env node
/**
 * 校验 Venera 源仓库：
 *  1. index.json 字段完整、key/fileName 不重复
 *  2. fileName 指向的文件真实存在
 *  3. 文件里的 name/key/version 与 index.json 一致
 *  4. 每个 .js 通过 `node --check` 语法检查
 * 任一项失败则以非 0 退出，让 CI 变红。
 */
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const warnings = [];

function fail(msg) {
  errors.push(msg);
}

// ---------- index.json ----------
let index;
try {
  index = JSON.parse(readFileSync(join(root, "index.json"), "utf8"));
} catch (e) {
  console.error("❌ index.json 无法解析：", e.message);
  process.exit(1);
}

if (!Array.isArray(index)) {
  console.error("❌ index.json 顶层必须是数组");
  process.exit(1);
}

const REQUIRED = ["name", "fileName", "key", "version"];
const seenKey = new Map();
const seenFile = new Map();

for (const [i, item] of index.entries()) {
  const tag = `index[${i}] ${item?.name || item?.fileName || ""}`;
  for (const f of REQUIRED) {
    if (!item || typeof item[f] !== "string" || item[f].trim() === "") {
      fail(`${tag}: 缺少字段 ${f}`);
    }
  }
  if (!item || typeof item.key !== "string") continue;

  if (seenKey.has(item.key)) fail(`key 重复：${item.key}（${seenKey.get(item.key)} 与 ${tag}）`);
  else seenKey.set(item.key, tag);

  if (seenFile.has(item.fileName)) fail(`fileName 重复：${item.fileName}`);
  else seenFile.set(item.fileName, tag);

  const file = join(root, item.fileName);
  if (!existsSync(file)) {
    fail(`${tag}: 文件不存在 ${item.fileName}`);
    continue;
  }

  // ---------- 文件内元数据 ----------
  const src = readFileSync(file, "utf8");
  const grab = (field) => {
    const m = src.match(new RegExp(`\\b${field}\\s*=\\s*"([^"]*)"`));
    return m ? m[1] : null;
  };

  const fileKey = grab("key");
  const fileVersion = grab("version");
  const fileName = grab("name");

  if (fileKey && fileKey !== item.key) {
    fail(`${item.fileName}: 文件里 key="${fileKey}" ≠ index 里 "${item.key}"`);
  }
  if (fileVersion && fileVersion !== item.version) {
    fail(`${item.fileName}: 文件里 version="${fileVersion}" ≠ index 里 "${item.version}"（两边必须一致才会提示更新）`);
  }
  if (fileName && fileName !== item.name) {
    warnings.push(`${item.fileName}: 显示名 index="${item.name}" / 文件="${fileName}"`);
  }

  // ---------- 语法检查 ----------
  const r = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (r.status !== 0) {
    fail(`${item.fileName}: 语法检查失败\n${(r.stderr || "").trim()}`);
  }
}

// ---------- 未被索引的 .js ----------
const jsFiles = readdirSync(root).filter((f) => f.endsWith(".js"));
for (const f of jsFiles) {
  if (!seenFile.has(f)) warnings.push(`未被 index.json 收录：${f}`);
}

// ---------- 输出 ----------
if (warnings.length) {
  console.log("⚠️  警告：");
  for (const w of warnings) console.log("   -", w);
}

if (errors.length) {
  console.error("\n❌ 校验失败：");
  for (const e of errors) console.error("   -", e);
  process.exit(1);
}

console.log(`\n✅ 全部通过：${index.length} 个源，${jsFiles.length} 个 js 文件`);
