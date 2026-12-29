const test = require("node:test"), assert = require("node:assert/strict"), { plain, address, RAW } = require("../public/strike.js");
test("an answer becomes typed text without markdown signs", () => {
  assert.equal(plain("## Idea\n**V** = `I R`\n- one\n* two\n\n\n\n[book](https://a.b/c)\n```js\nx = a * b * c\n```"), "IDEA\nV = I R\n• one\n• two\n\nbook\n\nx = a * b * c");
  assert.equal(plain("2 * 3 * 4 = 24, x_1 and x_2"), "2 * 3 * 4 = 24, x_1 and x_2", "math stays");
});
test("Strike Notes only opens at https or on this computer, and only PDFs and pictures go over as they are", () => {
  assert.equal(address("https://a.b/c#d"), "https://a.b/c"); assert.equal(address("http://localhost:8080/"), "http://localhost:8080/");
  for (const x of ["http://a.b/", "javascript:alert(1)", "data:text/html,x", "", null]) assert.equal(address(x), "");
  assert.ok(RAW.test("a.PDF") && RAW.test("b.jpeg") && !RAW.test("c.docx") && !RAW.test("pdf"));
});
