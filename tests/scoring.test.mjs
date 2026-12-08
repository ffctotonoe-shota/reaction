import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RULES,
  speedBonus,
  comboMultiplier,
  judgeTap,
  newGame,
  applyRound,
  isGameOver,
  summarize,
  randomWait,
  maxGameScore,
} from "../assets/scoring.js";

test("速度ボーナス：速いほど高く、範囲外は満点か0", () => {
  assert.equal(speedBonus(120), 150);
  assert.equal(speedBonus(150), 150);
  assert.equal(speedBonus(300), 75);
  assert.equal(speedBonus(450), 0);
  assert.equal(speedBonus(900), 0);
  assert.ok(speedBonus(200) > speedBonus(300));
});

test("コンボ倍率：1回目は×1、以降+0.2、上限×2", () => {
  assert.equal(comboMultiplier(1), 1);
  assert.equal(comboMultiplier(2), 1.2);
  assert.equal(comboMultiplier(6), 2);
  assert.equal(comboMultiplier(50), 2);
});

test("判定：0.1秒未満はフライング、1秒超は時間切れ", () => {
  assert.equal(judgeTap(40), "early");
  assert.equal(judgeTap(99), "early");
  assert.equal(judgeTap(100), "hit");
  assert.equal(judgeTap(1000), "hit");
  assert.equal(judgeTap(1001), "timeout");
});

test("成功：（基本点＋速度ボーナス）×コンボ倍率", () => {
  let s = newGame();
  s = applyRound(s, { type: "hit", ms: 150 }); // (50+150)×1
  assert.equal(s.score, 200);
  s = applyRound(s, { type: "hit", ms: 300 }); // (50+75)×1.2
  assert.equal(s.last.points, 150);
  assert.equal(s.score, 350);
  assert.equal(s.combo, 2);
});

test("反応速度で得点差がつく", () => {
  const one = (ms) => applyRound(newGame(), { type: "hit", ms }).score;
  assert.ok(one(180) > one(250));
  assert.ok(one(250) > one(350));
  assert.equal(one(600), RULES.basePoints);
});

test("フライング・時間切れ：0点、コンボリセット、ミス加算", () => {
  let s = newGame();
  s = applyRound(s, { type: "hit", ms: 200 });
  s = applyRound(s, { type: "hit", ms: 200 });
  const before = s.score;
  s = applyRound(s, { type: "flying" });
  assert.equal(s.score, before);
  assert.equal(s.combo, 0);
  assert.equal(s.misses, 1);
  assert.equal(s.flying, 1);
  s = applyRound(s, { type: "timeout" });
  assert.equal(s.score, before);
  assert.equal(s.timeouts, 1);
  s = applyRound(s, { type: "hit", ms: 150 });
  assert.equal(s.last.mult, 1);
});

test("ゲーム終了：規定ラウンド到達、またはミス上限", () => {
  let s = newGame();
  for (let i = 0; i < RULES.rounds - 1; i++) s = applyRound(s, { type: "hit", ms: 250 });
  assert.equal(isGameOver(s), false);
  s = applyRound(s, { type: "hit", ms: 250 });
  assert.equal(isGameOver(s), true);

  let m = newGame();
  for (let i = 0; i < RULES.maxMisses; i++) m = applyRound(m, { type: "flying" });
  assert.equal(isGameOver(m), true);
  assert.equal(m.score, 0);
});

test("連打（ミスだけ）では点が増えない", () => {
  let s = newGame();
  while (!isGameOver(s)) s = applyRound(s, { type: "flying" });
  assert.equal(s.score, 0);
});

test("集計", () => {
  let s = newGame();
  s = applyRound(s, { type: "hit", ms: 200 });
  s = applyRound(s, { type: "flying" });
  s = applyRound(s, { type: "hit", ms: 300 });
  const sum = summarize(s);
  assert.equal(sum.hits, 2);
  assert.equal(sum.avgMs, 250);
  assert.equal(sum.bestMs, 200);
  assert.equal(sum.maxCombo, 1);
});

test("待ち時間：範囲内・短め/普通/長めが混ざる・直前と近すぎない", () => {
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  let prev = null;
  let short = 0, long = 0, close = 0;
  for (let i = 0; i < 5000; i++) {
    const w = randomWait(rand, prev);
    assert.ok(w >= RULES.waitMinMs && w <= RULES.waitMaxMs, `範囲外: ${w}`);
    if (w < 2000) short++;
    if (w >= 4000) long++;
    if (prev != null && Math.abs(w - prev) < RULES.waitMinGapMs) close++;
    prev = w;
  }
  assert.ok(short > 500 && long > 700, `偏り short=${short} long=${long}`);
  assert.ok(close < 50, `直前と近い待ち時間が多すぎる: ${close}`);
});

test("1ゲームの理論上限は4,000点以下、100万点は到達可能", () => {
  const max = maxGameScore();
  assert.equal(max, 3400);
  assert.ok(max <= 4000);
  assert.ok(max > 0);
  assert.equal(Math.ceil(RULES.goal / max), 295);
});
