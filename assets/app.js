import { RULES, newGame, applyRound, isGameOver, summarize, randomWait, judgeTap } from "./scoring.js";
import { load, recordGame, isPersistent } from "./store.js";
import { drawCertificate, fileName } from "./certificate.js";
import { SITE, PRIZE } from "./config.js";

/*
 * サウンドは別ファイルを後から読み込む。読み込みや初期化に失敗しても、
 * 何もしない代わり（NO_SOUND）のままゲームは普通に動く。
 */
const NO_SOUND = {
  settings: { bgm: false, se: false, bgmVol: 0.7, seVol: 0.8 },
  unlock() {},
  play() {},
  setIntensity() {},
  setTension() {},
  set() {
    return this.settings;
  },
};
let sound = NO_SOUND;
import("./audio.js")
  .then((m) => {
    sound = m.sound;
    renderSoundPanel();
  })
  .catch((e) => {
    console.warn("[REACTION] サウンドを読み込めませんでした。無音で続行します", e);
    $("btn-sound").hidden = true;
  });

// 最初のタップ・キー操作で音を有効化（以後も iPhone 等の一時停止からの復帰に使う）
for (const ev of ["pointerdown", "keydown"]) {
  window.addEventListener(ev, () => sound.unlock(), { capture: true, passive: true });
}

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString("ja-JP");

const play = $("play");
const padMain = $("pad-main");
const padSub = $("pad-sub");

/* ================= 画面切替（Android の戻るでトップに戻れるようにする） ================= */
function show(name) {
  if (name !== "title" && history.state?.reaction !== 1) history.pushState({ reaction: 1 }, "");
  if (name === "play") toggleSoundPanel(false);
  document.body.dataset.screen = name;
  window.scrollTo(0, 0);
}
function goTitle() {
  stopGame();
  if (history.state?.reaction === 1) history.back(); // popstate でトップを描画
  else renderTitle();
}
window.addEventListener("popstate", () => {
  stopGame();
  renderTitle();
});

function haptic(ms) {
  try {
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(ms);
  } catch {
    /* noop */
  }
}

/* ================= TITLE ================= */
function setProgress(prefix, total) {
  const pct = Math.min(100, (total / RULES.goal) * 100);
  const label = pct >= 100 ? "100%" : `${pct < 10 ? pct.toFixed(1) : Math.floor(pct)}%`;
  $(`${prefix}-total`).textContent = fmt(total);
  $(`${prefix}-percent`).textContent = label;
  $(`${prefix}-bar-fill`).style.width = `${pct}%`;
  const bar = $(`${prefix}-bar`);
  if (bar) bar.setAttribute("aria-valuenow", String(Math.floor(pct)));
}

function renderTitle() {
  const rec = load();
  setProgress("t", rec.total);
  $("t-best").textContent = rec.plays ? fmt(rec.best) : "-";
  $("t-bestms").textContent = rec.bestMs == null ? "-" : `${rec.bestMs}ms`;
  $("t-plays").textContent = fmt(rec.plays);
  $("btn-show-clear").hidden = !rec.achievedAt;
  if (!isPersistent()) {
    $("storage-note").textContent = "※ このブラウザでは記録を保存できません（ページを閉じると記録が消えます）。通常のブラウザで開いてください。";
  }
  document.body.dataset.screen = "title";
  window.scrollTo(0, 0);
}

/* ================= PLAY ================= */
let game = null;
let phase = "idle";
let signalAt = 0;
let timers = [];
let lastWait = null;
let heartbeat = null;

/** 待機中の鼓動音。合図とは無関係の一定間隔で鳴らし、合図の瞬間にも止めない（耳で合図が分からないように） */
function startHeartbeat() {
  stopHeartbeat();
  heartbeat = setInterval(() => sound.play("tick"), 640);
}
function stopHeartbeat() {
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = null;
}

function later(fn, ms) {
  timers.push(setTimeout(fn, ms));
}
function clearTimers() {
  timers.forEach(clearTimeout);
  timers = [];
}

function setPhase(p, main, sub = "") {
  phase = p;
  play.dataset.phase = p;
  padMain.textContent = main;
  padSub.textContent = sub;
  padMain.classList.remove("pop");
  void padMain.offsetWidth; // アニメーションを再生し直す
  padMain.classList.add("pop");
}

function updateHud() {
  // 結果表示中は「今終わったラウンド」、それ以外は「これから始まるラウンド」
  const n = phase === "hit" || phase === "flying" || phase === "timeout" ? game.round : game.round + 1;
  $("h-round").textContent = `${Math.min(Math.max(n, 1), RULES.rounds)}/${RULES.rounds}`;
  $("h-score").textContent = fmt(game.score);
  $("h-combo").textContent = game.combo > 1 ? `×${game.combo}` : "-";
  $("h-miss").textContent = "●".repeat(game.misses) + "○".repeat(Math.max(0, RULES.maxMisses - game.misses));
}

function startGame() {
  clearTimers();
  game = newGame();
  lastWait = null;
  show("play");
  sound.setIntensity(1);
  sound.play("start");
  nextRound(1200);
}

function stopGame() {
  clearTimers();
  stopHeartbeat();
  sound.setTension(false);
  sound.setIntensity(0);
  phase = "idle";
  game = null;
}

/** ラウンド開始：短い案内（この間のタップは無視）→ 待機 → 合図 */
function nextRound(introMs = 600) {
  clearTimers();
  setPhase("ready", `ROUND ${game.round + 1}`, "画面が緑になったらタップ");
  updateHud();
  later(() => sound.play("ready"), Math.max(0, introMs - 450));
  later(() => {
    setPhase("wait", "WAIT…", "まだタップしない");
    sound.setTension(true);
    startHeartbeat();
    lastWait = randomWait(Math.random, lastWait);
    later(signal, lastWait);
  }, introMs);
}

function signal() {
  setPhase("go", "TAP!", "");
  signalAt = performance.now();
  // 緑が実際に描画されるフレームの時刻に合わせる
  requestAnimationFrame(() => {
    if (phase === "go") signalAt = performance.now();
  });
  later(() => {
    if (phase === "go") finishRound({ type: "timeout" });
  }, RULES.timeoutMs);
}

function finishRound(outcome) {
  clearTimers();
  stopHeartbeat();
  sound.setTension(false);
  game = applyRound(game, outcome);
  const l = game.last;
  if (l.type === "hit") {
    const combo = l.mult > 1 ? `　COMBO ×${l.mult.toFixed(1)}` : "";
    setPhase("hit", `${l.ms} ms`, `+${fmt(l.points)}${combo}`);
    sound.play("hit", l.ms);
    if (l.combo >= 2) sound.play("combo", l.combo);
    haptic(10);
  } else if (l.type === "flying") {
    setPhase("flying", "フライング", outcome.early ? "速すぎ（0.1秒未満）　コンボリセット" : "緑になる前にタップ　コンボリセット");
    sound.play("miss");
    haptic([30, 40, 30]);
  } else {
    setPhase("timeout", "時間切れ", "1秒以内にタップ　コンボリセット");
    sound.play("miss");
    haptic(30);
  }
  updateHud();
  later(() => (isGameOver(game) ? endGame() : nextRound()), 1300);
}

function press(time) {
  if (document.body.dataset.screen !== "play" || !game) return;
  if (phase === "wait") {
    finishRound({ type: "flying" });
  } else if (phase === "go") {
    const ms = time - signalAt;
    const j = judgeTap(ms);
    if (j === "hit") finishRound({ type: "hit", ms });
    else if (j === "early") finishRound({ type: "flying", early: true });
    else finishRound({ type: "timeout" });
  } else if (phase === "paused") {
    isGameOver(game) ? endGame() : nextRound();
  }
  // ready / 結果表示中のタップは無視（連打しても点は増えない）
}

/** イベントの発生時刻（performance.now と同じ基準）。古いブラウザは今の時刻 */
function eventTime(e) {
  const now = performance.now();
  return e.timeStamp > 0 && e.timeStamp <= now && now - e.timeStamp < 1000 ? e.timeStamp : now;
}

play.addEventListener("pointerdown", (e) => {
  if (e.target.closest("#btn-quit")) return;
  if (e.pointerType === "mouse" && e.button !== 0) return;
  e.preventDefault();
  press(eventTime(e));
});
play.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("keydown", (e) => {
  if (document.body.dataset.screen !== "play" || e.repeat) return;
  if (e.code === "Space" || e.code === "Enter") {
    e.preventDefault();
    press(eventTime(e));
  }
});

// 別アプリへ切替・画面ロック時は一時停止（そのラウンドはやり直し・ペナルティなし）
document.addEventListener("visibilitychange", () => {
  if (document.hidden && document.body.dataset.screen === "play" && game && phase !== "paused") {
    clearTimers();
    stopHeartbeat();
    sound.setTension(false);
    setPhase("paused", "PAUSE", "タップで再開");
  }
});

$("btn-start").addEventListener("click", startGame);
$("btn-quit").addEventListener("click", goTitle);

/* ================= RESULT ================= */
function endGame() {
  clearTimers();
  const s = summarize(game);
  const res = recordGame(s, RULES.goal);
  game = null;
  phase = "idle";
  stopHeartbeat();
  sound.setTension(false);
  sound.setIntensity(0);

  if (res.justAchieved) {
    renderClear(res.next);
    show("clear");
    sound.play("million");
    return;
  }
  if (res.newBest) sound.play("record");

  $("r-score").textContent = fmt(s.score);
  $("r-gain").textContent = `+${fmt(s.score)}`;
  $("r-newbest").hidden = !res.newBest;
  $("r-hits").textContent = `${s.hits}/${s.rounds}`;
  $("r-avg").textContent = s.avgMs == null ? "-" : `${s.avgMs}ms`;
  $("r-best").textContent = s.bestMs == null ? "-" : `${s.bestMs}ms`;
  $("r-combo").textContent = s.maxCombo ? `×${s.maxCombo}` : "-";
  $("r-flying").textContent = String(s.flying);
  $("r-timeout").textContent = String(s.timeouts);
  setProgress("r", res.next.total);
  $("r-remain").textContent = res.next.achievedAt
    ? "100万点達成済み。記録はこれからも累計されます。"
    : `100万点まで あと ${fmt(RULES.goal - res.next.total)} 点`;
  show("result");
}

$("btn-again").addEventListener("click", startGame);
$("btn-top").addEventListener("click", goTitle);

/* ================= CLEAR（100万点達成） ================= */
let certCanvas = null;

function renderClear(rec) {
  certCanvas = drawCertificate(rec, { brand: SITE.brand, title: SITE.title, campaign: SITE.campaign });
  $("cert-img").src = certCanvas.toDataURL("image/png");
  $("save-msg").textContent = "";
}

$("btn-show-clear").addEventListener("click", () => {
  const rec = load();
  if (!rec.achievedAt) return;
  renderClear(rec);
  show("clear");
});

$("btn-save").addEventListener("click", async () => {
  const rec = load();
  if (!certCanvas || !rec.achievedAt) return;
  const msg = $("save-msg");
  const blob = await new Promise((r) => certCanvas.toBlob(r, "image/png"));
  if (!blob) {
    msg.textContent = "画像を作れませんでした。上の画像を長押しして保存してください。";
    return;
  }
  const file = new File([blob], fileName(rec), { type: "image/png" });

  // スマホ：共有シートから「画像を保存」
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `${SITE.title} 100万点達成` });
      msg.textContent = "共有シートから「画像を保存」を選んでください。";
      return;
    } catch (err) {
      if (err?.name === "AbortError") return;
    }
  }
  // PC 等：ダウンロード
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  msg.textContent = "保存されない場合は、上の画像を長押しして保存してください。";
});

$("btn-clear-top").addEventListener("click", goTitle);

function renderPrize() {
  $("p-item").textContent = PRIZE.item;
  $("p-member").textContent = PRIZE.memberOnly;
  $("p-steps").replaceChildren(...PRIZE.steps.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
  $("p-notes").replaceChildren(...PRIZE.notes.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
  const link = $("p-link");
  if (PRIZE.url) {
    link.href = PRIZE.url;
    link.textContent = PRIZE.urlLabel;
    link.hidden = false;
  }
}

/* ================= サウンド設定 ================= */
function renderSoundPanel() {
  const s = sound.settings;
  $("sw-bgm").setAttribute("aria-checked", String(s.bgm));
  $("sw-se").setAttribute("aria-checked", String(s.se));
  $("vol-bgm").value = String(Math.round(s.bgmVol * 100));
  $("vol-se").value = String(Math.round(s.seVol * 100));
  $("vol-bgm").disabled = !s.bgm;
  $("vol-se").disabled = !s.se;
  $("btn-sound").classList.toggle("is-muted", !s.bgm && !s.se);
}

function toggleSoundPanel(open) {
  const panel = $("sound-panel");
  const next = open ?? panel.hidden;
  panel.hidden = !next;
  $("btn-sound").setAttribute("aria-expanded", String(next));
  if (next) renderSoundPanel();
}

$("btn-sound").addEventListener("click", () => toggleSoundPanel());
$("btn-sound-close").addEventListener("click", () => toggleSoundPanel(false));
$("sw-bgm").addEventListener("click", () => {
  sound.set({ bgm: !sound.settings.bgm });
  renderSoundPanel();
});
$("sw-se").addEventListener("click", () => {
  const on = !sound.settings.se;
  sound.set({ se: on });
  renderSoundPanel();
  if (on) sound.play("ready");
});
$("vol-bgm").addEventListener("input", (e) => sound.set({ bgmVol: Number(e.target.value) / 100 }));
$("vol-se").addEventListener("input", (e) => sound.set({ seVol: Number(e.target.value) / 100 }));
$("vol-se").addEventListener("change", () => sound.play("hit", 200));
// パネルの外をタップしたら閉じる
document.addEventListener("pointerdown", (e) => {
  if ($("sound-panel").hidden) return;
  if (e.target.closest("#sound-panel, #btn-sound")) return;
  toggleSoundPanel(false);
});

/* ================= 起動 ================= */
renderPrize();
renderTitle();
