/**
 * スコアの保存（端末のブラウザ内 localStorage）。
 * 保存できない環境（プライベートモード等）では、ページを開いている間だけ記録を保持する。
 */
const KEY = "reaction.v1";

const EMPTY = Object.freeze({
  total: 0, // 累計スコア
  best: 0, // 1ゲームの最高点
  bestMs: null, // 最速反応（ms）
  plays: 0, // 完了したゲーム数
  achievedAt: null, // 100万点達成日時（ISO文字列）
  achievementId: null, // 達成ID
  achievedTotal: null, // 達成時点の累計
});

let memory = null;
let persistent = true;

function read() {
  if (memory) return memory;
  try {
    const raw = window.localStorage.getItem(KEY);
    window.localStorage.setItem(`${KEY}.probe`, "1"); // 書き込めるかを確認
    window.localStorage.removeItem(`${KEY}.probe`);
    const data = raw ? JSON.parse(raw) : {};
    memory = { ...EMPTY, ...(data && typeof data === "object" ? data : {}) };
  } catch {
    persistent = false;
    memory = { ...EMPTY };
  }
  return memory;
}

function write(data) {
  memory = data;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(data));
    persistent = true;
  } catch {
    persistent = false;
  }
}

export function load() {
  return { ...read() };
}

export function isPersistent() {
  read();
  return persistent;
}

/** 読み間違えにくい文字だけで作る達成ID（例: RX-7KQ4-M2PD） */
function makeId() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  (window.crypto || window.msCrypto).getRandomValues(bytes);
  const s = Array.from(bytes, (b) => abc[b % abc.length]).join("");
  return `RX-${s.slice(0, 4)}-${s.slice(4)}`;
}

/**
 * ゲーム結果を記録する。戻り値に「今回で初めて目標を超えたか」を含む。
 */
export function recordGame(summary, goal) {
  const prev = read();
  const next = {
    ...prev,
    total: prev.total + summary.score,
    best: Math.max(prev.best, summary.score),
    bestMs: summary.bestMs == null ? prev.bestMs : prev.bestMs == null ? summary.bestMs : Math.min(prev.bestMs, summary.bestMs),
    plays: prev.plays + 1,
  };
  const justAchieved = !prev.achievedAt && next.total >= goal;
  if (justAchieved) {
    next.achievedAt = new Date().toISOString();
    next.achievementId = makeId();
    next.achievedTotal = next.total;
  }
  write(next);
  return { prev: { ...prev }, next: { ...next }, newBest: summary.score > prev.best && summary.score > 0, justAchieved };
}
