#!/usr/bin/env node
/*
 * Writes the HomeOps icon package from assets/js/icons.js:
 *   icons/svg/<name>.svg   one file per icon (colour follows the text colour)
 *   icons/preview.html     every icon on one page
 * Run after adding or changing an icon:  npm run icons
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "icons");
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "assets/js/icons.js"), "utf8"), { window, document: {}, console });
const { names, svgString } = window.HomeOpsIcons;
const list = [...(typeof names === "function" ? names() : names)].sort();

fs.rmSync(path.join(OUT, "svg"), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "svg"), { recursive: true });
for (const n of list) fs.writeFileSync(path.join(OUT, "svg", `${n}.svg`), svgString(n) + "\n");

fs.writeFileSync(
  path.join(OUT, "preview.html"),
  `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>HomeOps icons</title>
<style>
@font-face{font-family:B;src:url(../assets/fonts/bricolage-grotesque-latin-wght-normal.woff2);font-weight:200 800}
@font-face{font-family:J;src:url(../assets/fonts/plus-jakarta-sans-latin-wght-normal.woff2);font-weight:200 800}
body{margin:0;padding:40px;background:#d9dddb;color:#121a17;font:500 13px/1.3 J,sans-serif}
header{display:flex;align-items:center;gap:16px;margin-bottom:28px}header img{width:64px}
h1{font:700 34px/1.1 B,sans-serif;letter-spacing:-.03em;margin:0}p{margin:4px 0 0;color:#48544e;font-size:15px}
ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:10px}
li{background:#f8faf9;border-radius:18px;padding:18px 6px 12px;text-align:center;overflow-wrap:anywhere}
li svg{width:34px;height:34px;color:#13734a;display:block;margin:0 auto 10px}
</style>
<header><img src="../assets/img/logo.svg" alt=""><div><h1>HomeOps icons</h1><p>${list.length} icons, drawn from the logo: a roof line over ledger bars.</p></div></header>
<ul>
${list.map((n) => `<li>${svgString(n)}${n}</li>`).join("\n")}
</ul>
</html>
`
);
console.log(`${list.length} icons written to icons/svg, and icons/preview.html`);
