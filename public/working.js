// "I'm working on the topic 6 essay for STG-242": notice what you're working on, so DAJ can show an example of it from your
// reference folder beside the chat. Plain functions, used by the page (app.js) and by the tests.
(function (root) {
  "use strict";
  const END = String.raw`(.{3,120}?)(?=[.!?\n]|,|\s+(?:and|but)\s+(?:i|need|can|could|want)\b|\s+(?:can|could|would) you\b|\s+(?:need|want)s?\s+help\b|$)`;
  const MY = String.raw`\s+(?:the\s+|my\s+|this\s+|a\s+|an\s+)?`;
  const DOING = new RegExp(String.raw`\b(?:i'?m|i am|im)\s+(?:currently\s+|now\s+|still\s+)?(?:working|starting|stuck)\s+on${MY}${END}`, "i");
  // These say less, so they only count when they name a piece of schoolwork.
  const ASKING = new RegExp(String.raw`\b(?:help(?:\s+me)?\s+(?:with|on|start|write|finish|do)|(?:i'?m|i am|im)\s+(?:writing|doing|finishing)|i\s+(?:have|need|got)\s+to\s+(?:write|do|finish|start))${MY}${END}`, "i");
  const SCHOOLWORK = /\b(?:essays?|papers?|reports?|labs?|homework|hw|assignments?|projects?|worksheets?|presentations?|slides|discussion|case study|problem set|reflection|proposal|outline)\b/i;
  /** What you said you're working on, or "". */
  function workingOn(text) {
    const t = String(text || "").replace(/’/g, "'"); // phones and Word type a curly one
    const asked = ASKING.exec(t)?.[1] || "";
    const what = (DOING.exec(t)?.[1] || (SCHOOLWORK.test(asked) ? asked : "")).trim().replace(/\s+(?:right now|now|today|tonight)$/i, "");
    return /^(?:it|that|this|something|stuff|things?)$/i.test(what) ? "" : what;
  }
  const NUMBERED = /(?<!\p{L})(topic|lab|week|homework|hw|chapter|assignment|project|module|unit|worksheet|essay|problem set)[\s_#-]*0*(\d+)/giu;
  const numbersIn = (text) => [...String(text).matchAll(NUMBERED)].map((m) => [m[1].toLowerCase().replace("hw", "homework"), m[2]]);
  /**
   * The best example of it among the files DAJ found, best first. The same number wins (topic 6 for topic 6) and another number never
   * counts. A loose match has to be the same kind of work, since a wrong example is worse than none.
   */
  function pickExample(what, files, sure) {
    const mine = numbersIn(what);
    const kind = SCHOOLWORK.exec(what)?.[0].toLowerCase().replace(/s$/, "");
    const fits = files.map((f) => {
      const has = numbersIn(f.path);
      const same = mine.filter(([k, n]) => has.some(([k2, n2]) => k === k2 && n === n2)).length;
      const other = mine.some(([k, n]) => has.some(([k2]) => k === k2) && !has.some(([k2, n2]) => k === k2 && n === n2));
      return { f, same, ok: !other && (sure || same > 0 || (!!kind && f.name.toLowerCase().includes(kind))) };
    }).filter((x) => x.ok);
    return fits.sort((a, b) => b.same - a.same)[0]?.f || null;
  }
  /** "Need help on it", "help me", "I'm stuck". */
  const wantsHelp = (text) => /\b(?:need|want|get|could use)\s+(?:some\s+)?help\b|\bhelp me\b|\bi'?m stuck\b/i.test(String(text || "").replace(/’/g, "'"));
  /** The search for an example of it: the class code stays in, so a code you typed wins over the page you're on. */
  const exampleQuery = (what) => `example ${what}`;
  const api = { workingOn, wantsHelp, pickExample, exampleQuery };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.dajWorking = api;
})(typeof window === "object" ? window : globalThis);
