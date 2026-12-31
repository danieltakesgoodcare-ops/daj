# Paste Ready

An AI's answer in, a clean page for Word out: equations you can click and edit, real tables, real headings.
**[Open it](https://danieltakesgoodcare-ops.github.io/daj/paste.html)**

It's one HTML file, [docs/paste.html](../../docs/paste.html). It works without internet, and its security rule doesn't let it connect to anything, so nothing you paste can leave it.

| File | What it does |
|---|---|
| `page.html`, `page.js` | The page and its buttons |
| `read.js` | Turns what a browser copies from an AI's page back into Markdown with LaTeX |
| `mathml.js` | Turns a formula's MathML back into LaTeX. Browsers leave the LaTeX out when you select an answer and copy it |
| `build.js` | Puts everything into the one file |

Reading the Markdown and writing Word's equations is DAJ's own code in [public](../../public): `markdown.js`, `equations.js` and `office.js`. [KaTeX](https://katex.org) (MIT license) reads the formulas.

After a change:

```
node tools/paste-page/build.js
node --test test/paste.test.js
```
