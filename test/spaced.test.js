const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createSpaced, schedule, answer, dayOf, dayStart, recall } = require("../spaced");

const DAY = 86400000;
const NOON = new Date(2027, 0, 11, 12).getTime(); // a Monday, local time
const at = (days, hour = 12) => new Date(2027, 0, 11 + days, hour).getTime();

test("a new card: Forgot comes back in 10 minutes, then Hard, Got it and Easy wait longer each", () => {
  const s = schedule(null, NOON);
  assert.equal(s[0].days, 0);
  assert.equal(s[0].due, NOON + 10 * 60000);
  assert.deepEqual(s.map((o) => o.days), [0, 1, 3, 16]);
  assert.equal(s[2].due, at(3, 4)); // 4 AM three days later
  for (const o of s) assert.ok(o.d >= 1 && o.d <= 10);
});

test("remembering a card on time makes it wait longer; forgetting it brings it back soon", () => {
  let card = answer(null, 3, NOON);
  assert.equal(card.reps, 1);
  let gaps = [];
  let when = NOON;
  for (let i = 0; i < 4; i++) {
    when = card.due + 8 * 3600000; // studied at noon on its due day
    const before = card.s;
    card = answer(card, 3, when);
    assert.ok(card.s > before, "stability grows");
    gaps.push(dayOf(card.due) - dayOf(when));
  }
  for (let i = 1; i < gaps.length; i++) assert.ok(gaps[i] > gaps[i - 1], `gaps grow: ${gaps}`);
  const lapse = answer(card, 1, card.due + 3600000 * 8);
  assert.ok(lapse.s < card.s);
  assert.equal(lapse.lapses, 1);
  assert.equal(lapse.due - (card.due + 3600000 * 8), 10 * 60000);
});

test("a second answer the same day is a short step, not a full review", () => {
  const forgot = answer(null, 1, NOON);
  const again = schedule(forgot, NOON + 11 * 60000);
  assert.deepEqual(again.map((o) => o.days).slice(0, 3), [0, 1, 2], "after forgetting: Hard tomorrow, Got it the day after");
  assert.ok(again[3].days > again[2].days);
  assert.ok(again[2].s < 1, "one good step after forgetting is still a weak memory");
});

test("a study day starts at 4 AM, so 1 AM still counts as the day before", () => {
  assert.equal(dayOf(at(1, 1)), dayOf(at(0, 23)));
  assert.equal(dayOf(at(1, 5)), dayOf(at(0, 23)) + 1);
  assert.equal(dayStart(at(1, 1), 1), at(1, 4));
  assert.ok(Math.abs(recall(3.173, 3.173) - 0.9) < 1e-9);
});

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-spaced-"));
  const items = {
    "11111111-1111-1111-1111-111111111111": { kind: "cards", course: "EEE-1", title: "Filters", data: { cards: [{ front: "fc?", back: "cutoff" }, { front: "RC?", back: "tau" }] } },
    "22222222-2222-2222-2222-222222222222": { kind: "quiz", course: "MAT-2", title: "Matrices", data: { questions: [{ question: "det(I)?", choices: ["0", "1"], answer: 1, why: "ones on the diagonal" }] } },
  };
  let clock = NOON;
  const make = () => createSpaced({ file: path.join(dir, "review.json"), now: () => clock, item: async (id) => { if (!items[id]) throw Object.assign(new Error("gone"), { status: 404 }); return items[id]; } });
  return { dir, make, set: (t) => { clock = t; }, deck: Object.keys(items)[0], quiz: Object.keys(items)[1] };
}

test("answers are kept on disk, and cards show up when they're due, by class", async () => {
  const t = setup();
  try {
    const sp = t.make();
    await Promise.all([sp.rate({ item: t.deck, n: 0, grade: 3 }), sp.rate({ item: t.deck, n: 1, grade: 1 })]);
    let due = await sp.due();
    assert.equal(due.total, 2);
    assert.equal(due.cards.length, 0, "nothing due right away");
    t.set(NOON + 11 * 60000);
    due = await t.make().due(); // a fresh start reads the file
    assert.deepEqual(due.cards.map((c) => [c.front, c.course]), [["RC?", "EEE-1"]]);
    assert.deepEqual(due.byCourse, { "EEE-1": 1 });
    assert.equal(due.cards[0].next.length, 4);
    t.set(at(3, 5));
    due = await sp.due("EEE-1");
    assert.equal(due.cards.length, 2);
    assert.equal((await sp.due("MAT-2")).cards.length, 0);
    const states = await sp.forItem(t.deck);
    assert.deepEqual(states.map((s) => s.reps), [1, 1]);
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test("a missed quiz question becomes a card for tomorrow; a right one only counts if it's already a card", async () => {
  const t = setup();
  try {
    const sp = t.make();
    assert.equal(await sp.rate({ item: t.quiz, n: 0, grade: 3 }), null);
    const card = await sp.rate({ item: t.quiz, n: 0, grade: 1 });
    assert.equal(card.due, at(1, 4));
    assert.match(card.back, /^1\n\nones on the diagonal$/);
    t.set(at(1, 9));
    const again = await sp.rate({ item: t.quiz, n: 0, grade: 3 });
    assert.ok(again.due > at(1, 9));
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test("bad answers are refused, deleted items take their cards along, and a broken file is kept aside", async () => {
  const t = setup();
  try {
    const sp = t.make();
    await assert.rejects(sp.rate({ item: t.deck, n: 0, grade: 5 }), /couldn't be saved/);
    await assert.rejects(sp.rate({ item: "../x", n: 0, grade: 3 }), /couldn't be saved/);
    await assert.rejects(sp.rate({ item: t.deck, n: 9, grade: 3 }), /isn't there/);
    await sp.rate({ item: t.deck, n: 0, grade: 3 });
    await sp.rate({ item: t.quiz, n: 0, grade: 1 });
    assert.equal(await sp.forget(t.deck), 1);
    assert.equal((await sp.due()).total, 1);
    fs.writeFileSync(path.join(t.dir, "review.json"), "{ broken");
    assert.equal((await t.make().due()).total, 0);
    assert.ok(fs.readdirSync(t.dir).some((f) => f.startsWith("review.json.unreadable-")));
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test("a card whose set was deleted some other way leaves the review instead of blocking it", async () => {
  const t = setup();
  try {
    const sp = t.make();
    await sp.rate({ item: t.deck, n: 0, grade: 1 });
    await sp.rate({ item: t.quiz, n: 0, grade: 1 });
    const file = path.join(t.dir, "review.json");
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    saved.cards["33333333-3333-3333-3333-333333333333:0"] = { ...saved.cards[`${t.deck}:0`], item: "33333333-3333-3333-3333-333333333333", due: 0 };
    fs.writeFileSync(file, JSON.stringify(saved));
    const fresh = t.make();
    await assert.rejects(fresh.rate({ item: "33333333-3333-3333-3333-333333333333", n: 0, grade: 3 }), /gone/);
    t.set(at(2));
    const due = await fresh.due();
    assert.equal(due.total, 2);
    assert.ok(due.cards.every((c) => c.item !== "33333333-3333-3333-3333-333333333333"));
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});

test("a review file that's busy for a moment is never started over", async () => {
  const t = setup();
  try {
    await t.make().rate({ item: t.deck, n: 0, grade: 3 });
    const file = path.join(t.dir, "review.json");
    const before = fs.readFileSync(file, "utf8");
    fs.renameSync(file, `${file}.hold`);
    fs.mkdirSync(file); // reading a folder fails like a locked file does
    const sp = t.make();
    await assert.rejects(sp.due());
    fs.rmdirSync(file);
    fs.renameSync(`${file}.hold`, file);
    assert.equal((await sp.due()).total, 1);
    assert.equal(fs.readFileSync(file, "utf8"), before);
    assert.ok(!fs.readdirSync(t.dir).some((f) => f.includes("unreadable")));
  } finally { fs.rmSync(t.dir, { recursive: true, force: true }); }
});
