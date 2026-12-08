/**
 * REACTION のルールと採点（画面に依存しない純粋なロジック）。
 * 数値の調整はこの RULES だけで行う。変更したら `npm test` で確認。
 */
export const RULES = Object.freeze({
  /** 1ゲームのラウンド数 */
  rounds: 10,
  /** ミス（フライング・時間切れ）がこの回数に達したらゲーム終了 */
  maxMisses: 3,
  /**
   * 合図までの待ち時間（ミリ秒・ランダム）。
   * 一様分布だと「そろそろ来る」と読まれるため、短め・普通・長めを確率で混ぜる。
   * さらに直前ラウンドと近い待ち時間は避け、リズムで覚えられないようにする。
   */
  waitMinMs: 1200,
  waitMaxMs: 6000,
  waitBands: [
    { p: 0.2, min: 1200, max: 2000 }, // 短め（不意打ち）
    { p: 0.55, min: 2000, max: 4000 }, // 普通
    { p: 0.25, min: 4000, max: 6000 }, // 長め（焦らし）
  ],
  /** 直前の待ち時間とこれ以上離す（ミリ秒） */
  waitMinGapMs: 500,
  /** 合図から時間切れまで（ミリ秒） */
  timeoutMs: 1000,
  /** これより速い反応は「読み・連打」とみなしてフライング扱い（人の反応の下限） */
  minHumanMs: 100,
  /** 成功時の基本点 */
  basePoints: 50,
  /** 速度ボーナス：fastMs 以下で満点、slowMs 以上で 0、間は直線 */
  speedFastMs: 150,
  speedSlowMs: 450,
  speedBonusMax: 150,
  /** コンボ倍率：連続成功1回ごとに +comboStep（上限 comboMax） */
  comboStep: 0.2,
  comboMax: 2,
  /** 最終目標（累計スコア） */
  goal: 1_000_000,
});

/** 速度ボーナス（0〜speedBonusMax の整数） */
export function speedBonus(ms, r = RULES) {
  if (!(ms >= 0)) return 0;
  const t = (r.speedSlowMs - ms) / (r.speedSlowMs - r.speedFastMs);
  return Math.round(r.speedBonusMax * Math.min(1, Math.max(0, t)));
}

/** コンボ倍率。combo = このラウンドを含む連続成功数（1以上） */
export function comboMultiplier(combo, r = RULES) {
  if (combo <= 1) return 1;
  return Math.min(r.comboMax, Math.round((1 + r.comboStep * (combo - 1)) * 100) / 100);
}

/** 反応時間からそのタップの判定を返す */
export function judgeTap(ms, r = RULES) {
  if (ms < r.minHumanMs) return "early";
  if (ms > r.timeoutMs) return "timeout";
  return "hit";
}

export function newGame() {
  return {
    round: 0, // 終了したラウンド数
    score: 0,
    combo: 0,
    maxCombo: 0,
    misses: 0,
    flying: 0,
    timeouts: 0,
    hits: [], // 成功した反応時間（ms）
    last: null, // 直前ラウンドの結果
  };
}

/**
 * ラウンドの結果を反映した新しい状態を返す。
 * outcome: { type: "hit", ms } | { type: "flying" } | { type: "timeout" }
 */
export function applyRound(state, outcome, r = RULES) {
  const s = { ...state, hits: [...state.hits], round: state.round + 1 };
  if (outcome.type === "hit") {
    const ms = Math.round(outcome.ms);
    s.combo = state.combo + 1;
    s.maxCombo = Math.max(state.maxCombo, s.combo);
    const bonus = speedBonus(ms, r);
    const mult = comboMultiplier(s.combo, r);
    const points = Math.round((r.basePoints + bonus) * mult);
    s.score = state.score + points;
    s.hits.push(ms);
    s.last = { type: "hit", ms, bonus, mult, points, combo: s.combo };
  } else {
    s.combo = 0;
    s.misses = state.misses + 1;
    if (outcome.type === "flying") s.flying = state.flying + 1;
    else s.timeouts = state.timeouts + 1;
    s.last = { type: outcome.type, points: 0 };
  }
  return s;
}

export function isGameOver(state, r = RULES) {
  return state.round >= r.rounds || state.misses >= r.maxMisses;
}

export function summarize(state) {
  const n = state.hits.length;
  return {
    score: state.score,
    hits: n,
    avgMs: n ? Math.round(state.hits.reduce((a, b) => a + b, 0) / n) : null,
    bestMs: n ? Math.min(...state.hits) : null,
    maxCombo: state.maxCombo,
    flying: state.flying,
    timeouts: state.timeouts,
    rounds: state.round,
  };
}

/**
 * 待ち時間（ランダム）。rand は 0〜1 を返す関数、prev は直前の待ち時間（なければ null）。
 */
export function randomWait(rand = Math.random, prev = null, r = RULES) {
  const pick = () => {
    let x = rand();
    let band = r.waitBands[r.waitBands.length - 1];
    for (const b of r.waitBands) {
      if (x < b.p) {
        band = b;
        break;
      }
      x -= b.p;
    }
    const ms = Math.round(band.min + rand() * (band.max - band.min));
    return Math.min(r.waitMaxMs, Math.max(r.waitMinMs, ms));
  };
  let ms = pick();
  for (let i = 0; i < 6 && prev != null && Math.abs(ms - prev) < r.waitMinGapMs; i++) ms = pick();
  return ms;
}

/** 1ゲームの理論上の最高点（全ラウンド速度満点・ノーミス） */
export function maxGameScore(r = RULES) {
  let total = 0;
  for (let c = 1; c <= r.rounds; c++) total += Math.round((r.basePoints + r.speedBonusMax) * comboMultiplier(c, r));
  return total;
}
