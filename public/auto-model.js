// Auto (best for this question): picks one of the models on this computer for each question, by simple rules.
// No AI is asked to decide, and online models are never picked: sending to those is always the user's own choice.
// Used by the chat page (window.dajAuto) and by the node tests (require).
"use strict";
(function (root) {
  const NAMES = [
    [/deepseek-r1/i, "DeepSeek R1"],
    [/qwen3\.5/i, "Qwen 3.5"],
    [/qwen/i, "Qwen"],
    [/nemotron/i, "Nemotron 3 Nano"],
    [/phi-?4/i, "Phi-4 mini"],
    [/mistral/i, "Mistral 7B"],
    [/llama-?3\.2/i, "Llama 3.2 3B"],
    [/gemma/i, "Gemma"],
  ];
  /** "deepseek-r1-8b" reads as "DeepSeek R1". Unknown names stay as they are. */
  const niceName = (model) => (NAMES.find(([re]) => re.test(model)) || [, String(model)])[1];

  const REASONING_MODEL = /deepseek-r1/i;
  const DEFAULT_MODEL = /qwen3\.5|qwen/i;
  const MATH = /\b(math|maths|solve|solving|equations?|integrals?|derivatives?|differentiate|proofs?|prove|theorems?|lemma|calculate|calculation|compute|simplify|algebra|calculus|trig|trigonometry|geometry|polynomials?|logarithms?|quadratic|matrix|matrices|eigen\w*|probability|statistics)\b/i;
  const SCIENCE = /\b(physics|velocity|acceleration|torque|momentum|kinematics|thermodynamics|circuits?|voltage|resistors?|free[- ]body|statics|engineering|stress and strain)\b/i;
  const CODE = /\b(code|coding|debug|python|javascript|typescript|java|c\+\+|c#|sql|html|css|algorithms?|compiler?|compile|regex|recursion)\b|```/i;
  const STEPS = /\bstep[- ]by[- ]step\b/i;
  const SYMBOLS = /\d\s*[-+*/^=]\s*\d|[∫∑√π≤≥≠∞]|\\frac|\b[xy]\s*\^\s*\d|\b\d*[xy]\s*[-+=]\s*\d/;
  const SIMPLE = /^(hi|hey|hello|thanks|thank you|define|what does|what is|what's|who is|who was|when is|when was|where is|translate|spell|how do you spell|synonym)\b/i;
  const LONG_FILES = 4000; // characters of attached text

  /** What kind of question this is, as one word. */
  function kindOf(text) {
    if (STEPS.test(text)) return "step-by-step";
    if (CODE.test(text)) return "code";
    if (SCIENCE.test(text)) return /engineering|statics|stress and strain|free[- ]body/i.test(text) ? "engineering" : "physics";
    if (MATH.test(text) || SYMBOLS.test(text)) return "math";
    return "";
  }
  const words = (text) => (String(text).match(/\S+/g) || []).length;

  /**
   * Pick a model for one question.
   * @param {object} q
   * @param {string} q.text - the question as typed
   * @param {number} [q.pictures] - pictures attached to it
   * @param {number} [q.fileChars] - characters of attached text files
   * @param {boolean} [q.classFiles] - DAJ will read class files for it
   * @param {string[]} q.installed - local models, smallest first (as DAJ's AI lists them)
   * @param {string} [q.visionModel] - the model DAJ uses for pictures, if any can see
   * @param {boolean} [q.fixed] - DAJ on a home server, which can't add a model by itself
   * @param {string} [q.fallback] - the model picked in the menu before, used when no Qwen is installed
   * @returns {{ model: string, reason: string, note: string }} note is the plain line shown under the answer
   */
  function chooseModel(q) {
    const installed = (q.installed || []).filter((m) => m && !String(m).startsWith("online:"));
    if (!installed.length) return { model: "", reason: "none", note: "" };
    const text = String(q.text || "");
    const def = installed.find((m) => DEFAULT_MODEL.test(m)) || (installed.includes(q.fallback) ? q.fallback : installed[0]);
    const say = (model, reason, why, extra = "") => ({ model, reason, note: `Auto picked ${niceName(model)} ${why}.${extra}` });

    if (q.pictures > 0) {
      if (q.visionModel && installed.includes(q.visionModel)) return say(q.visionModel, "picture", "because it can look at pictures");
      return say(def, "picture", "for your picture", " None of your models can look at pictures, so it may only read the words.");
    }
    const kind = kindOf(text);
    if (kind) {
      const thinker = installed.find((m) => REASONING_MODEL.test(m));
      const what = kind === "step-by-step" ? "step-by-step question" : `${kind} question`;
      if (thinker) return say(thinker, "reasoning", `for this ${what}. It thinks it through first, so it's slower`);
      return say(def, "reasoning", `for this ${what}`, q.fixed ? "" : " DeepSeek R1 would think it through more carefully. You can get it in Settings, More AI models.");
    }
    if (q.classFiles || (q.fileChars || 0) >= LONG_FILES) {
      return say(def, "files", q.classFiles && !q.fileChars ? "to read your class files" : "to read your files");
    }
    const n = words(text);
    if (!q.fileChars && (n <= 12 || (n <= 30 && SIMPLE.test(text.trim())))) {
      const small = installed.find((m) => !REASONING_MODEL.test(m)) || installed[0];
      return say(small, "short", "because it's the quickest for a short question");
    }
    return say(def, "default", "for this question");
  }

  const api = { chooseModel, niceName, kindOf, REASONING_MODEL };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.dajAuto = api;
})(typeof window !== "undefined" ? window : this);
