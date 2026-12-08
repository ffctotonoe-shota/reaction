/**
 * 100万点の達成証明画像（1080×1350 PNG）を canvas で描く。
 * 外部ライブラリ・画面キャプチャに頼らないので、Instagram 内ブラウザ等でも同じ画像になる。
 */
const W = 1080;
const H = 1350;
const SANS = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic UI","Meiryo",system-ui,sans-serif';
const MONO = 'ui-monospace,"SF Mono",Menlo,Consolas,monospace';

const fmt = (n) => Number(n).toLocaleString("ja-JP");

function formatDate(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function metal(ctx, x0, y0, x1, y1) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.45, "#d9dce0");
  g.addColorStop(0.7, "#8e939a");
  g.addColorStop(1, "#e9ebee");
  return g;
}

function logo(ctx, cx, cy, size) {
  const s = size / 64;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(s, s);
  ctx.strokeStyle = metal(ctx, 0, 0, 64, 64);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(32, 32, 30, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2.4;
  ctx.lineCap = "square";
  ctx.beginPath();
  ctx.moveTo(15, 44);
  ctx.lineTo(25, 44);
  ctx.lineTo(25, 36);
  ctx.lineTo(35, 36);
  ctx.lineTo(35, 28);
  ctx.lineTo(45, 28);
  ctx.lineTo(45, 20);
  ctx.stroke();
  ctx.strokeStyle = "#ffffff";
  ctx.beginPath();
  ctx.moveTo(40, 20);
  ctx.lineTo(49, 20);
  ctx.lineTo(49, 29);
  ctx.stroke();
  ctx.restore();
}

function spaced(ctx, text, x, y, spacing) {
  // letterSpacing 非対応のブラウザ向けに1文字ずつ描く（中央揃え）
  const widths = [...text].map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (widths.length - 1);
  let cx = x - total / 2;
  ctx.textAlign = "left";
  [...text].forEach((c, i) => {
    ctx.fillText(c, cx, y);
    cx += widths[i] + spacing;
  });
  ctx.textAlign = "center";
}

/**
 * @param {{ total:number, achievedAt:string, achievementId:string, plays:number, best:number, bestMs:number|null }} rec
 * @returns {HTMLCanvasElement}
 */
export function drawCertificate(rec, { brand, title, campaign }) {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  // 背景
  ctx.fillStyle = "#050506";
  ctx.fillRect(0, 0, W, H);
  let g = ctx.createRadialGradient(W / 2, -80, 0, W / 2, -80, 900);
  g.addColorStop(0, "rgba(200,205,214,0.22)");
  g.addColorStop(1, "rgba(200,205,214,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  g = ctx.createRadialGradient(W / 2, 560, 0, W / 2, 560, 520);
  g.addColorStop(0, "rgba(34,197,94,0.16)");
  g.addColorStop(1, "rgba(34,197,94,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // グリッド
  ctx.strokeStyle = "rgba(255,255,255,0.035)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 60) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += 60) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
    ctx.stroke();
  }

  // 枠
  ctx.strokeStyle = "rgba(255,255,255,0.16)";
  ctx.lineWidth = 2;
  ctx.strokeRect(40, 40, W - 80, H - 80);

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  logo(ctx, W / 2, 150, 84);
  ctx.fillStyle = "#c9ccd1";
  ctx.font = `300 26px ${SANS}`;
  spaced(ctx, brand, W / 2, 238, 12);

  ctx.fillStyle = metal(ctx, 0, 270, 0, 360);
  ctx.font = `800 104px ${SANS}`;
  spaced(ctx, title, W / 2, 360, 10);
  ctx.fillStyle = "#8b9097";
  ctx.font = `500 28px ${MONO}`;
  spaced(ctx, campaign, W / 2, 412, 4);

  // CLEAR
  ctx.fillStyle = "#22c55e";
  ctx.font = `800 64px ${SANS}`;
  spaced(ctx, "CHALLENGE CLEAR", W / 2, 540, 6);

  // 累計スコア
  ctx.fillStyle = "#8b9097";
  ctx.font = `500 28px ${SANS}`;
  ctx.fillText("達成時の累計スコア", W / 2, 640);
  ctx.fillStyle = metal(ctx, 0, 650, 0, 770);
  ctx.font = `800 132px ${MONO}`;
  ctx.fillText(fmt(rec.achievedTotal ?? rec.total), W / 2, 770);

  // 明細
  const rows = [
    ["達成日時", formatDate(rec.achievedAt)],
    ["プレイ回数", `${fmt(rec.plays)} 回`],
    ["1ゲーム最高点", fmt(rec.best)],
    ["最速反応", rec.bestMs == null ? "-" : `${rec.bestMs} ms`],
  ];
  const left = 170;
  const right = W - 170;
  let y = 880;
  ctx.font = `500 32px ${SANS}`;
  rows.forEach(([k, v]) => {
    ctx.textAlign = "left";
    ctx.fillStyle = "#8b9097";
    ctx.fillText(k, left, y);
    ctx.textAlign = "right";
    ctx.fillStyle = "#f4f5f6";
    ctx.fillText(v, right, y);
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.beginPath();
    ctx.moveTo(left, y + 22);
    ctx.lineTo(right, y + 22);
    ctx.stroke();
    y += 72;
  });

  // 達成ID
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  roundRect(ctx, 220, 1172, W - 440, 96, 20);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.2)";
  ctx.stroke();
  ctx.fillStyle = "#8b9097";
  ctx.font = `500 22px ${SANS}`;
  ctx.fillText("達成ID", W / 2, 1206);
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 40px ${MONO}`;
  ctx.fillText(rec.achievementId, W / 2, 1252);

  return c;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function fileName(rec) {
  return `REACTION_1000000_${rec.achievementId}.png`;
}
