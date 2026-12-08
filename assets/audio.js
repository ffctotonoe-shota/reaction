/**
 * REACTION のサウンド（BGM・効果音）。
 *
 * - すべて Web Audio API でその場で合成するオリジナル音（音声ファイルなし＝著作権・読み込み失敗の心配なし）。
 * - ブラウザの制限により、最初のタップ・キー操作のあとで音が出る（unlock）。
 * - 音が使えない環境・エラー時は何もしない（ゲームはそのまま動く）。この中の例外は外に出さない。
 * - 設定は localStorage `reaction.sound` に保存。
 *
 * BGM: 138BPM・Aマイナーのエレクトロ。キック4つ打ち＋ローリングベース＋16分アルペジオ（8小節ループ）。
 *      待機中（合図待ち）はフィルターを閉じて緊張感を出す。合図の瞬間には音を変えない（耳で合図が分からないように）。
 */

const KEY = "reaction.sound";
const DEFAULTS = { bgm: true, se: true, bgmVol: 0.7, seVol: 0.8 };

/* 相対ゲイン（スライダー100%のときの大きさ） */
const BGM_GAIN = 0.32;
const SE_GAIN = 0.9;

const BPM = 138;
const STEP = 60 / BPM / 4; // 16分音符の長さ（秒）
const LOOP_STEPS = 16 * 8;

// コード進行（Aマイナー）: Am F C G | Am F G E
const PROG = [
  { root: 33, arp: [69, 72, 76] }, // Am
  { root: 29, arp: [65, 69, 72] }, // F
  { root: 36, arp: [64, 67, 72] }, // C
  { root: 31, arp: [62, 67, 71] }, // G
  { root: 33, arp: [69, 72, 76] }, // Am
  { root: 29, arp: [65, 69, 72] }, // F
  { root: 31, arp: [62, 67, 71] }, // G
  { root: 28, arp: [64, 68, 71] }, // E
];

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/* ---------------- 設定 ---------------- */
function loadSettings() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "{}");
    const s = { ...DEFAULTS, ...(raw && typeof raw === "object" ? raw : {}) };
    s.bgm = !!s.bgm;
    s.se = !!s.se;
    s.bgmVol = clamp01(Number(s.bgmVol));
    s.seVol = clamp01(Number(s.seVol));
    return s;
  } catch {
    return { ...DEFAULTS };
  }
}
function clamp01(v) {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.7;
}
let settings = loadSettings();
function saveSettings() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* 保存できなくても今の表示中は有効 */
  }
}

/* ---------------- オーディオグラフ ---------------- */
let ctx = null;
let failed = false;
let master, comp, seBus, bgmBus, bgmFilter, bgmDuck, arpBus, noiseBuf;

function safe(fn) {
  try {
    return fn();
  } catch (e) {
    console.warn("[REACTION audio]", e);
    return undefined;
  }
}

function ensure() {
  if (ctx || failed) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) {
    failed = true;
    return null;
  }
  try {
    ctx = new AC();
    comp = ctx.createDynamicsCompressor(); // 最終段のリミッター（音割れ防止）
    comp.threshold.value = -10;
    comp.knee.value = 6;
    comp.ratio.value = 12;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;
    master = ctx.createGain();
    master.gain.value = 1;
    comp.connect(master).connect(ctx.destination);

    seBus = ctx.createGain();
    seBus.gain.value = SE_GAIN * settings.seVol;
    seBus.connect(comp);

    bgmBus = ctx.createGain();
    bgmBus.gain.value = 0;
    bgmFilter = ctx.createBiquadFilter();
    bgmFilter.type = "lowpass";
    bgmFilter.frequency.value = 18000;
    bgmFilter.Q.value = 0.9;
    bgmDuck = ctx.createGain();
    bgmDuck.gain.value = 1;
    bgmBus.connect(bgmFilter).connect(bgmDuck).connect(comp);

    // アルペジオ用のディレイ（近未来感の残響）
    arpBus = ctx.createGain();
    arpBus.gain.value = 1;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = STEP * 3;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    arpBus.connect(bgmBus);
    arpBus.connect(delay);
    delay.connect(fb).connect(delay);
    delay.connect(wet).connect(bgmBus);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) {
    console.warn("[REACTION audio] 初期化に失敗。無音で続行します", e);
    failed = true;
    ctx = null;
  }
  return ctx;
}

/* ---------------- 音の部品 ---------------- */
function env(g, t, peak, attack, decay) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function tone(dest, t, { type = "sine", freq, to, dur = 0.15, peak = 0.3, attack = 0.005, cutoff, q = 1, detune = 0 }) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  if (detune) o.detune.value = detune;
  const g = ctx.createGain();
  env(g, t, peak, attack, dur);
  let node = o;
  if (cutoff) {
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = cutoff;
    f.Q.value = q;
    node.connect(f);
    node = f;
  }
  node.connect(g).connect(dest);
  o.start(t);
  o.stop(t + attack + dur + 0.05);
}

function noise(dest, t, { type = "highpass", freq = 7000, q = 0.7, dur = 0.05, peak = 0.2 }) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  env(g, t, peak, 0.002, dur);
  s.connect(f).connect(g).connect(dest);
  s.start(t, Math.random() * 0.5);
  s.stop(t + dur + 0.05);
}

/* ---------------- BGM ---------------- */
let seqTimer = null;
let nextT = 0;
let step = 0;
let intensity = 0; // 0 = トップ・結果（軽め） / 1 = プレイ中（全パート）

function kick(t) {
  const o = ctx.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  const g = ctx.createGain();
  env(g, t, 0.9, 0.002, 0.28);
  o.connect(g).connect(bgmBus);
  o.start(t);
  o.stop(t + 0.35);
}

function scheduleStep(s, t) {
  const bar = Math.floor(s / 16) % PROG.length;
  const st = s % 16;
  const chord = PROG[bar];

  if (st % 4 === 0) kick(t);
  if (st === 4 || st === 12) noise(bgmBus, t, { type: "bandpass", freq: 1600, q: 0.8, dur: 0.14, peak: 0.28 }); // クラップ
  if (st % 2 === 1) noise(bgmBus, t, { freq: 8000, dur: st % 4 === 2 ? 0.12 : 0.035, peak: st % 4 === 3 ? 0.07 : 0.11 }); // ハット
  if (st % 4 === 2) noise(bgmBus, t, { freq: 6000, dur: 0.12, peak: 0.08 }); // オープンハット

  // ローリングベース（キックの位置は空ける）
  if (st % 4 !== 0) {
    const oct = st % 4 === 2 ? 12 : 0;
    tone(bgmBus, t, { type: "sawtooth", freq: hz(chord.root + 12 + oct), dur: STEP * 0.9, peak: 0.22, cutoff: 700, q: 4 });
  }

  // 16分アルペジオ（プレイ中は常に、トップでは後半4小節だけ）
  if (intensity >= 1 || bar >= 4) {
    const pat = [0, 1, 2, 1, 0, 2, 1, 2];
    const n = chord.arp[pat[st % 8]] + (st >= 8 ? 12 : 0);
    tone(arpBus, t, { type: "square", freq: hz(n), dur: STEP * 0.8, peak: intensity >= 1 ? 0.06 : 0.04, cutoff: 3200, q: 2 });
  }

  // 4小節ごとのライザー（高揚感）
  if (intensity >= 1 && s % 64 === 60) {
    noise(bgmBus, t, { type: "bandpass", freq: 3000, q: 1.5, dur: STEP * 4, peak: 0.12 });
  }
}

function tick() {
  safe(() => {
    if (!ctx) return;
    const now = ctx.currentTime;
    if (nextT < now - 0.05) nextT = now + 0.05; // 一時停止明けに溜まった分を飛ばす
    while (nextT < now + 0.12) {
      scheduleStep(step, nextT);
      nextT += STEP;
      step = (step + 1) % LOOP_STEPS;
    }
  });
}

function startBgm() {
  safe(() => {
    if (!ctx || !settings.bgm || seqTimer) return;
    const t = ctx.currentTime;
    bgmBus.gain.cancelScheduledValues(t);
    bgmBus.gain.setValueAtTime(bgmBus.gain.value, t);
    bgmBus.gain.linearRampToValueAtTime(BGM_GAIN * settings.bgmVol, t + 1.2);
    nextT = t + 0.08;
    step = 0;
    seqTimer = setInterval(tick, 25);
    tick();
  });
}

function stopBgm() {
  safe(() => {
    if (!seqTimer) return;
    const timer = seqTimer;
    seqTimer = null;
    if (ctx) {
      const t = ctx.currentTime;
      bgmBus.gain.cancelScheduledValues(t);
      bgmBus.gain.setValueAtTime(bgmBus.gain.value, t);
      bgmBus.gain.linearRampToValueAtTime(0, t + 0.3);
    }
    setTimeout(() => clearInterval(timer), 320);
  });
}

/** 効果音の間だけ BGM を下げる（効果音優先） */
function duck(amount = 0.45, hold = 0.25) {
  if (!seqTimer) return;
  const t = ctx.currentTime;
  bgmDuck.gain.cancelScheduledValues(t);
  bgmDuck.gain.setValueAtTime(bgmDuck.gain.value, t);
  bgmDuck.gain.linearRampToValueAtTime(amount, t + 0.03);
  bgmDuck.gain.setValueAtTime(amount, t + hold);
  bgmDuck.gain.linearRampToValueAtTime(1, t + hold + 0.5);
}

/* ---------------- 効果音 ---------------- */
const SE = {
  /** START：上昇スイープ＋和音 */
  start(t) {
    tone(seBus, t, { type: "sawtooth", freq: 180, to: 1400, dur: 0.38, peak: 0.16, cutoff: 3000 });
    [69, 73, 76, 81].forEach((n) => tone(seBus, t + 0.36, { type: "square", freq: hz(n), dur: 0.45, peak: 0.07, cutoff: 4000 }));
    noise(seBus, t + 0.36, { freq: 5000, dur: 0.3, peak: 0.12 });
    duck(0.35, 0.7);
  },
  /** READY：ラウンド開始の2連ブリップ */
  ready(t) {
    tone(seBus, t, { type: "sine", freq: 880, dur: 0.07, peak: 0.18 });
    tone(seBus, t + 0.1, { type: "sine", freq: 1320, dur: 0.09, peak: 0.16 });
  },
  /** 待機中の鼓動（合図とは無関係の間隔で鳴る） */
  tick(t) {
    tone(seBus, t, { type: "sine", freq: 95, to: 50, dur: 0.16, peak: 0.42 });
    tone(seBus, t + 0.17, { type: "sine", freq: 80, to: 45, dur: 0.14, peak: 0.25 });
  },
  /** GO（成功）：速いほど高く明るい */
  hit(t, ms = 300) {
    const fast = Math.max(0, Math.min(1, (450 - ms) / 300));
    const base = 76 + Math.round(fast * 7);
    tone(seBus, t, { type: "square", freq: hz(base), dur: 0.09, peak: 0.12, cutoff: 5000 });
    tone(seBus, t + 0.05, { type: "square", freq: hz(base + 12), dur: 0.16, peak: 0.1, cutoff: 6000 });
    tone(seBus, t, { type: "sine", freq: hz(base + 12), dur: 0.2, peak: 0.12 });
    duck(0.55, 0.15);
  },
  /** COMBO：連続数に応じて音程が上がる3連アルペジオ */
  combo(t, n = 2) {
    const up = Math.min(n - 2, 8) * 2;
    [0, 4, 7].forEach((iv, i) =>
      tone(seBus, t + 0.12 + i * 0.05, { type: "triangle", freq: hz(84 + up + iv), dur: 0.12, peak: 0.12 }),
    );
  },
  /** MISS：下降ブザー */
  miss(t) {
    tone(seBus, t, { type: "sawtooth", freq: 260, to: 70, dur: 0.38, peak: 0.2, cutoff: 1200, q: 3 });
    tone(seBus, t, { type: "square", freq: 130, to: 60, dur: 0.3, peak: 0.08, cutoff: 600 });
    noise(seBus, t, { type: "lowpass", freq: 900, dur: 0.2, peak: 0.12 });
    duck(0.4, 0.35);
  },
  /** RECORD：自己ベスト更新ジングル */
  record(t) {
    [72, 76, 79, 84].forEach((n, i) => {
      tone(seBus, t + i * 0.09, { type: "square", freq: hz(n), dur: 0.14, peak: 0.09, cutoff: 5000 });
      tone(seBus, t + i * 0.09, { type: "triangle", freq: hz(n + 12), dur: 0.14, peak: 0.07 });
    });
    [72, 76, 79, 84].forEach((n) => tone(seBus, t + 0.4, { type: "sawtooth", freq: hz(n), dur: 0.7, peak: 0.05, cutoff: 3500, detune: 6 }));
    noise(seBus, t + 0.4, { freq: 6000, dur: 0.5, peak: 0.1 });
    duck(0.3, 1);
  },
  /** MILLION：100万点達成ファンファーレ（約3秒） */
  million(t) {
    const brass = (n, at, dur, peak = 0.07) => {
      tone(seBus, at, { type: "sawtooth", freq: hz(n), dur, peak, attack: 0.02, cutoff: 3000, detune: -7 });
      tone(seBus, at, { type: "sawtooth", freq: hz(n), dur, peak, attack: 0.02, cutoff: 3000, detune: 7 });
    };
    // タタタ・ターン
    [69, 69, 69].forEach((n, i) => brass(n, t + i * 0.13, 0.1));
    brass(76, t + 0.42, 0.35);
    brass(74, t + 0.8, 0.12);
    brass(76, t + 0.95, 0.12);
    // 終止の和音（A メジャー）
    [57, 69, 73, 76, 81].forEach((n) => brass(n, t + 1.15, 1.8, 0.06));
    [0, 0.42, 1.15].forEach((d) => kick(t + d));
    noise(seBus, t + 1.15, { freq: 5000, dur: 1.6, peak: 0.16 }); // シンバル
    [88, 91, 93, 96].forEach((n, i) => tone(seBus, t + 1.3 + i * 0.08, { type: "triangle", freq: hz(n), dur: 0.3, peak: 0.06 }));
    duck(0.15, 2.6);
  },
};

/* ---------------- 公開API ---------------- */
let unlocked = false;

export const sound = {
  get settings() {
    return { ...settings };
  },

  /** タップ・キー操作のたびに呼ぶ。初回で音を有効化し、BGM を開始する */
  unlock() {
    safe(() => {
      if (!ensure()) return;
      if (ctx.state === "suspended" && !document.hidden) ctx.resume();
      if (!unlocked) {
        unlocked = true;
        // 古い iOS 向け：無音を1回鳴らしてオーディオを有効化
        const b = ctx.createBufferSource();
        b.buffer = ctx.createBuffer(1, 1, 22050);
        b.connect(ctx.destination);
        b.start(0);
      }
      if (settings.bgm) startBgm();
    });
  },

  get active() {
    return unlocked && !!ctx;
  },

  play(name, arg) {
    safe(() => {
      if (!settings.se || !unlocked || !ensure() || ctx.state !== "running") return;
      SE[name]?.(ctx.currentTime + 0.01, arg);
    });
  },

  /** 0 = トップ・結果 / 1 = プレイ中 */
  setIntensity(v) {
    intensity = v;
  },

  /** 合図待ちの緊張感：BGM のこもり具合を変える */
  setTension(on) {
    safe(() => {
      if (!ctx) return;
      const t = ctx.currentTime;
      bgmFilter.frequency.cancelScheduledValues(t);
      bgmFilter.frequency.setTargetAtTime(on ? 650 : 18000, t, on ? 0.25 : 0.08);
    });
  },

  set(partial) {
    settings = { ...settings, ...partial };
    settings.bgmVol = clamp01(settings.bgmVol);
    settings.seVol = clamp01(settings.seVol);
    saveSettings();
    safe(() => {
      if (!ctx) return;
      const t = ctx.currentTime;
      seBus.gain.setTargetAtTime(SE_GAIN * settings.seVol, t, 0.03);
      if (settings.bgm) {
        if (seqTimer) bgmBus.gain.setTargetAtTime(BGM_GAIN * settings.bgmVol, t, 0.05);
        else if (unlocked) startBgm();
      } else stopBgm();
    });
    return this.settings;
  },
};

// 別アプリへ切替・画面ロックで一時停止、戻ったら再開
document.addEventListener("visibilitychange", () => {
  safe(() => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else if (unlocked) ctx.resume();
  });
});

// デバッグ用（ブラウザのコンソールから状態確認）
window.__reactionAudio = {
  state: () => ({ ctx: ctx?.state ?? null, failed, unlocked, bgmPlaying: !!seqTimer, settings: { ...settings } }),
};
