// DAJ's own sums and units, which mark practice exams and check the tutor's steps.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const g = require("../public/grade");
const close = (a, b) => assert.ok(a !== null && Math.abs(a - b) <= Math.abs(b) * 1e-6 + 1e-12, `${a} is not ${b}`);

test("sums are worked out in the right order", () => {
  close(g.calculate("1/(2*pi*10e3*10e-9)"), 1591.549431);
  close(g.calculate("-47/4.7"), -10);
  close(g.calculate("2^3^2"), 512);
  close(g.calculate("-2^2"), -4);
  close(g.calculate("2 pi (3)"), 6 * Math.PI);
  close(g.calculate("fc = 1 / (2 × π × 1,000 × 1e-6)"), 159.1549431);
  close(g.calculate("50e3/(pi*(20e-3)^2/4)"), 159154943.1);
  close(g.calculate("10*sin(30 deg)"), 5);
  close(g.calculate("20*log10(0.7071)"), 20 * Math.log10(0.7071));
  close(g.calculate("√(3^2+4^2)"), 5);
  close(g.calculate("2e-3**2"), 4e-6);
});
test("anything that isn't a clear sum gives nothing", () => {
  for (const bad of ["", "V/R", "alert(1)", "constructor", "1+", "(1", "1/0", "sin(30)", "3 4 +", "process.exit()", "1..2", "__proto__", "(".repeat(300)]) assert.equal(g.calculate(bad), null, bad);
});
test("answers are read with their units", () => {
  assert.deepEqual(g.quantity("fc ≈ 1.59 kHz"), { value: 1.59, unit: "kHz" });
  assert.deepEqual(g.quantity("It's about 1,591 Hz because of the RC product"), { value: 1591, unit: "Hz" });
  assert.deepEqual(g.quantity("R = 5 Ω so V = I R = 2 × 10^-3 V"), { value: 0.002, unit: "V" });
  assert.deepEqual(g.quantity("−10"), { value: -10, unit: "" });
  assert.deepEqual(g.quantity("3.2e-3 A."), { value: 0.0032, unit: "A" });
  assert.equal(g.quantity("10k").value, 10000);
  assert.equal(g.quantity("1/2").value, 0.5);
  assert.equal(g.quantity("no idea"), null);
});
test("the same amount in another unit is the same answer", () => {
  const ok = (given, value, unit) => assert.deepEqual(g.same(given, { value, unit }), { ok: true, why: "" }, given);
  ok("1.59 kHz", 1591.5, "Hz");
  ok("159 MPa", 159154943, "Pa");
  ok("159 N/mm^2", 159, "MPa");
  ok("10 kilohms", 10000, "Ω");
  ok("4.7 kohm", 4.7, "kΩ");
  ok("12 N·m", 12, "J");
  ok("0.5 V/μs", 5e5, "V/s");
  ok("30°", 0.5236, "rad");
  ok("707 mV", 0.7071, "V");
  ok("50%", 0.5, "");
  ok("25 kg*m/s^2", 25, "N");
  ok("9.81 m/s²", 9.81, "m/s^2");
  ok("4186 J/(kg·K)", 4186, "J/(kg*K)");
  ok("0.6 W/(m*K)", 0.6, "W/(m·K)");
  ok("5 V (peak)", 5, "V");
  ok("10^-6 F", 1, "μF");
});
test("a wrong answer says what kind of mistake it looks like", () => {
  const why = (given, value, unit) => g.same(given, { value, unit });
  assert.deepEqual(why("1591", 1591.5, "Hz"), { ok: true, why: "unit" });
  assert.deepEqual(why("1.59 Hz", 1591.5, "Hz"), { ok: false, why: "size" });
  assert.deepEqual(why("10", -10, ""), { ok: false, why: "sign" });
  assert.deepEqual(why("1591 V", 1591.5, "Hz"), { ok: false, why: "wrong unit" });
  assert.deepEqual(why("1591 rad/s", 1591.5, "Hz"), { ok: false, why: "wrong unit" });
  assert.deepEqual(why("900 Hz", 1591.5, "Hz"), { ok: false, why: "number" });
  assert.deepEqual(why("dunno", 5, "V"), { ok: false, why: "none" });
  assert.equal(why("0", 0, "V").ok, true);
});
test("a sum that forgets a kilo or a micro is noticed", () => {
  const slew = "An op amp has a slew rate of 0.5 volts per microsecond. What is the highest frequency for a sine wave with an amplitude of 10 volts?";
  assert.equal(g.misscaled(slew, "0.5/(2*pi*10)", "Hz"), true);
  assert.equal(g.misscaled(slew, "0.5e6/(2*pi*10)", "Hz"), false);
  assert.equal(g.misscaled("R = 22 kΩ and C = 50 nF.", "1/(2*pi*22e3*50e-9)", "Hz"), false);
  assert.equal(g.misscaled("Rf = 47 kΩ and Rin = 4.7 kΩ", "-47/4.7", ""), false); // the prefixes cancel in a ratio
  assert.equal(g.misscaled("A 20 mm rod carries 50 kN.", "50000/314.16", "MPa"), false);
  assert.equal(g.misscaled("A 5 kg mass speeds up at 2 m/s^2.", "5*2", "N"), false);
});
test("numbers are shown short", () => {
  assert.deepEqual([1591.549, 0.00015921, 5, 0, -10, 12345678].map((v) => g.tidyNumber(v)), ["1592", "1.592e-4", "5", "0", "-10", "1.235e7"]);
});
