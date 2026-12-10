// Makes the web page for a shared library: one plain file that searches the notes in the reader's own browser.
// It loads nothing from other websites and has no tracking. DAJ only writes it to your folder; putting it online is up to you.
"use strict";

const crypto = require("crypto");
const { keywords } = require("./lectures");

const MARK = "<!-- Made by DAJ. DAJ rewrites this file when the library changes. -->";
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const address = (file) => file.split("/").map(encodeURIComponent).join("/");

/** Up to three other notes that share the most uncommon words. */
function related(items) {
  const words = items.map((i) => new Set(keywords(`${i.title} ${i.about} ${i.text}`).keys()));
  const count = new Map();
  for (const set of words) for (const w of set) count.set(w, (count.get(w) || 0) + 1);
  return items.map((_, a) => items.map((_, b) => {
    if (a === b) return null;
    const shared = [...words[a]].filter((w) => words[b].has(w));
    const score = shared.reduce((n, w) => n + Math.log(1 + items.length / count.get(w)), 0) / Math.sqrt(words[b].size + 20);
    return shared.length >= 2 ? { b, score } : null;
  }).filter(Boolean).sort((x, y) => y.score - x.score).slice(0, 3).map((x) => x.b));
}

const STYLE = `:root{color-scheme:light dark;--bg:#f7f6f3;--panel:#fff;--text:#1f2328;--muted:#5d636c;--line:#dedad2;--main:#1f5f5b}
@media(prefers-color-scheme:dark){:root{--bg:#17191c;--panel:#1f2226;--text:#e7e9ec;--muted:#9aa1aa;--line:#30343a;--main:#5fb3aa}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.55 "Segoe UI",system-ui,sans-serif}
main{max-width:820px;margin:0 auto;padding:36px 20px 60px}h1{margin:0;font-size:30px}h2{font-size:18px;margin:30px 0 8px}p{margin:6px 0}.muted{color:var(--muted);font-size:14px}
.find{display:flex;flex-wrap:wrap;gap:8px;margin:20px 0 8px}input,select,button{font:inherit;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--text)}input{flex:1;min-width:200px}
:is(input,select,button,a,summary):focus-visible{outline:2px solid var(--main);outline-offset:2px}a{color:var(--main)}
article{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 18px;margin:10px 0;overflow-wrap:anywhere}article h3{margin:0;font-size:17px}article img{max-width:100%;border-radius:8px;margin-top:8px}
summary{cursor:pointer;color:var(--main);margin-top:6px}pre{white-space:pre-wrap;font:inherit;font-size:15px;margin:8px 0 0}.link{border:0;background:none;padding:0;color:var(--main);text-decoration:underline;cursor:pointer;text-align:left}`;

const SCRIPT = `const items=JSON.parse(document.getElementById("data").textContent),box=document.getElementById("list"),q=document.getElementById("q"),c=document.getElementById("c"),n=document.getElementById("n");
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
const all=items.map(i=>(i.title+" "+i.about+" "+i.course+" "+i.by+" "+i.text).toLowerCase());
for(const x of [...new Set(items.map(i=>i.course))].sort())c.append(el("option",{textContent:x}));
function card(i,k){const a=el("article",{id:"note-"+k,tabIndex:-1},el("h3",{textContent:i.title}));
if(i.about)a.append(el("p",{textContent:i.about}));a.append(el("p",{className:"muted",textContent:[i.by&&"Shared by "+i.by,i.added].filter(Boolean).join(" · ")}));
if(i.image)a.append(el("img",{src:i.url,alt:i.title,loading:"lazy"}));
if(i.text)a.append(el("details",{},el("summary",{textContent:i.readable?"Read":"Read the text"}),el("pre",{textContent:i.text}),...(i.cut?[el("p",{className:"muted",textContent:"Cut short here. Open the file for the rest."})]:[])));
const file=el("a",{href:i.url,textContent:i.image?"Open the picture":"Download the file"});if(!i.image)file.download="";a.append(el("p",{},file));
if(i.related.length){const p=el("p",{className:"muted",textContent:"Related: "});i.related.forEach((r,x)=>{if(x)p.append(", ");p.append(el("button",{className:"link",textContent:items[r].title,onclick(){q.value="";c.value="";draw();const t=document.getElementById("note-"+r);t.scrollIntoView({block:"center"});t.focus()}}))});a.append(p)}return a}
function draw(){const words=q.value.toLowerCase().split(/\\s+/).filter(Boolean),show=items.map((i,k)=>k).filter(k=>(!c.value||items[k].course===c.value)&&words.every(w=>all[k].includes(w)));
n.textContent=show.length===items.length?items.length+(items.length===1?" note":" notes"):show.length+" of "+items.length+" notes match";box.replaceChildren();let last="";
for(const k of show){if(items[k].course!==last){last=items[k].course;box.append(el("h2",{textContent:last}))}box.append(card(items[k],k))}
if(!show.length)box.append(el("p",{textContent:items.length?"Nothing matches. Try fewer words.":"Nothing shared yet."}))}
q.addEventListener("input",draw);c.addEventListener("change",draw);draw();`;

const hash = (s) => `'sha256-${crypto.createHash("sha256").update(s).digest("base64")}'`;

/** items: [{ file, title, about, by, course, added, text, cut }] */
function pageHtml(name, items) {
  const sorted = [...items].sort((a, b) => a.course.localeCompare(b.course) || a.title.localeCompare(b.title, undefined, { numeric: true }));
  const links = related(sorted);
  const data = sorted.map((i, k) => ({
    title: i.title, about: i.about || "", by: i.by || "", course: i.course, added: i.added || "", text: i.text || "", cut: !!i.cut,
    url: address(i.file), image: /\.jpg$/i.test(i.file), readable: /\.md$/i.test(i.file), related: links[k],
  }));
  // Notes can contain anything, so they're stored as data and shown as plain text. Only DAJ's own script may run.
  return `<!doctype html>
${MARK}
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src ${hash(STYLE)}; script-src ${hash(SCRIPT)}; base-uri 'none'; form-action 'none'">
<title>${esc(name)}</title><style>${STYLE}</style></head><body><main>
<h1>${esc(name)}</h1><p class="muted">Notes shared by the people who made them, or with their permission. They can contain mistakes, so check them against your class materials. Follow your school's rules on sharing and using notes.</p>
<div class="find"><input id="q" type="search" placeholder="Search the notes" aria-label="Search the notes"><select id="c" aria-label="Class or project"><option value="">Everything</option></select></div>
<p id="n" class="muted" role="status"></p><div id="list"></div></main>
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script><script>${SCRIPT}</script></body></html>
`;
}

const readme = (name) => `# ${name.replace(/[\r\n<>]/g, " ")}

A shared library of notes. Open \`index.html\`, or this project's web page, to search it. To use it in Obsidian, download the folder and open it as a vault, then start with \`Start here.md\`.

## Adding notes

Send your file to whoever runs this library. They add it for you, so nobody can change or delete anyone else's notes.

- Share only things you made, or have permission to share.
- No assignments, tests, answer keys, teachers' slides, textbook pages, or recordings.
- Take out private information, such as full names, student numbers, and faces.

## Taking something down

Ask whoever runs this library. Older versions can stay in the project's history, and people may have saved copies, so think before you share.
`;

module.exports = { pageHtml, readme, MARK };
