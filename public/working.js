// "I'm working on the topic 6 essay for STG-242": notice what you're working on, so DAJ can show an example of it from your
// reference folder beside the chat. Plain functions, used by the page (app.js) and by the tests.
(function (root) {
  "use strict";
  /** What you said you're working on, or "". */
  function workingOn(text) {
    const m = /\b(?:i'?m|i am|im|currently|right now|now)\s+(?:working|starting|stuck)\s+on\s+(?:the\s+|my\s+|this\s+)?(.{3,120}?)(?=[.!?\n]|,|\s+and\s+(?:i|need|can|could|want)\b|\s+(?:can|could|would) you\b|\s+(?:need|want)s?\s+help\b|$)/i.exec(String(text || ""));
    const what = m ? m[1].trim().replace(/\s+(?:right now|now|today|tonight)$/i, "") : "";
    return /^(?:it|that|this|something|stuff|things?)$/i.test(what) ? "" : what;
  }
  /** "Need help on it", "help me", "I'm stuck". */
  const wantsHelp = (text) => /\b(?:need|want|get|could use)\s+(?:some\s+)?help\b|\bhelp me\b|\bi'?m stuck\b|\bstuck on\b/i.test(String(text || ""));
  /** The search for an example of it: the class code stays in, so a code you typed wins over the page you're on. */
  const exampleQuery = (what) => `example ${what}`;
  const api = { workingOn, wantsHelp, exampleQuery };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.dajWorking = api;
})(typeof window === "object" ? window : globalThis);
