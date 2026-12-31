// Puts the page Paste Ready together as one file that works without internet: docs/paste.html
//   node tools/paste-page/build.js
"use strict";
const fs = require("fs");
const path = require("path");
const { createHash } = require("crypto");

const ROOT = path.join(__dirname, "..", "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8").replace(/\r\n/g, "\n");
const SCRIPTS = ["vendor/katex/katex.min.js", "public/equations.js", "public/markdown.js", "public/office.js", "tools/paste-page/mathml.js", "tools/paste-page/read.js", "tools/paste-page/page.js"];

function build() {
  const code = SCRIPTS.map((file) => {
    const text = `\n${read(file).trim()}\n`;
    if (/<\/script/i.test(text)) throw new Error(`${file} would end the page's script too early`);
    return text.replaceAll("<!--", "\\x3c!--"); // the same to JavaScript, but no start of a comment to the page
  });
  const hash = (text) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
  const notice = `<!-- KaTeX, which reads the formulas, comes with this license:\n${read("vendor/katex/LICENSE").trim()}\n-->`;
  return read("tools/paste-page/page.html")
    .replace("{{RULE}}", () => code.map(hash).join(" ")) // only these scripts may run
    .replace("{{SCRIPTS}}", () => `${notice}\n${code.map((text) => `<script>${text}</script>`).join("\n")}`);
}

if (require.main === module) { const page = build(); fs.writeFileSync(path.join(ROOT, "docs/paste.html"), page); console.log(`docs/paste.html, ${Math.round(page.length / 1024)} KB`); }
module.exports = { build };
