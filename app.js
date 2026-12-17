// ノジマ ガラポン抽選：画面と操作。
// 数の計算は logic.js、効果音と紙吹雪は fx.js（白金祭の garaponpon から写した）。
// データは この iPad の中（localStorage）にだけ保存する。サーバーには送らない。
import * as L from './logic.js';
import * as fx from './fx.js';
import { phrases } from './phrases.js';

const KEY = 'nojima-garapon-v2';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const col = (it) => L.BALLS[it.b] || '#f2c230';
const rand = (n) => L.randInt(n, () => crypto.getRandomValues(new Uint32Array(1))[0]);
const reduced = () => {
  try {
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

let S; // 保存してある状態
let mode = 'draw'; // 'draw' = 抽選画面、'edit' = 設定画面
let busy = false; // 抽選の演出中・当選画面を出している間
let winShown = false;
let watchdog = null;
let draft = null; // 「景品の登録・数を直す」で書きかけの値（保存するまで S は変えない）
let dirty = false;
let fixOpen = false;

// 抽選の演出（白金祭と同じ時間の流れ）。ms はボタンを押してからの時間
const TIMELINE = { coast: 1800, drop: 1000, land: 1420, big: 1800, burst: 2800, win: 3050 };
const TIMELINE_REDUCED = { coast: 500, drop: 200, land: 620, big: 700, burst: 1100, win: 1250 };
const timeline = () => (reduced() ? TIMELINE_REDUCED : TIMELINE);
// 当選画面を閉じてから少しのあいだは、抽選を受け付けない（「とじる」の2回押しで次が始まらないように）
const AFTER_CLOSE_MS = 1000;
let noDrawUntil = 0;
let drumRot = 0; // ドラムの角度。描き直しても同じ向きから続ける
let coastRaf = 0;
let stopConfetti = null;
let wakeLock = null;

// ドラムの絵（見本のフリー素材の絵と同じ配置。SVG の座標）
// 手前の面の中心＝取っ手の軸。指で回すときの角度もここから測る
const CX = 248;
const CY = 142;
const R = 110; // 手前の面の大きさ
const SX = 0.84; // 斜めから見ているので、横を縮める
const DX = -47; // 奥行き（奥の面は左にずれて見える）
const VB = [24, 4, 330, 340]; // 絵の見える範囲（x, y, 幅, 高さ）

// ---- 保存 ----
function load() {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY));
  } catch {
    // 壊れていたら最初の状態から始める（下の defaultState）
  }
  S = L.normalize(raw) || L.defaultState();
}

// 保存できたときだけ S を新しい状態にする
function save(next) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    toast('保存できませんでした。もう一度やってください');
    return false;
  }
  S = next;
  return true;
}

function toast(t, ms = 3500) {
  const el = $('toast');
  el.textContent = t;
  el.style.display = 'block';
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.style.display = 'none'), ms);
}

// 押しまちがいを防ぐ: 1回目はボタンの文字が変わり、3秒以内にもう一度押すと実行する
function confirmTap(btn, label, fn) {
  if (btn.dataset.armed) {
    clearTimeout(btn._t);
    delete btn.dataset.armed;
    return fn();
  }
  const old = btn.textContent;
  btn.dataset.armed = '1';
  btn.textContent = label;
  btn.classList.add('arm');
  btn._t = setTimeout(() => {
    delete btn.dataset.armed;
    btn.textContent = old;
    btn.classList.remove('arm');
  }, 3000);
}

// 画面に出す文字のフォントを、ネットにつながっているうちに読んでおく（sw.js が保存する）
function warmFonts() {
  if (!document.fonts?.load) return;
  const words = S.title + S.sub + S.items.map((it) => it.r + it.n).join('') + L.BALL_NAMES.join('');
  const mincho = words + 'おめでとうございますとじる0123456789';
  document.fonts.load('800 40px "Shippori Mincho B1"', mincho).catch(() => {});
  document.fonts.load('600 40px "Shippori Mincho B1"', mincho).catch(() => {});
  document.fonts.load('900 20px "Zen Kaku Gothic New"', `${words}画面をタップして回すそのまま回してあと少し！回していますぜんぶ出ました準備中です`).catch(() => {});
}

// ---- 飾り：松と水引 ----
// 松の葉のかたまり。扇のように針を広げ、明るい緑を重ねる
function tuft(x, y, s) {
  let dark = '';
  let light = '';
  for (let k = 0; k <= 18; k++) {
    const a = Math.PI + (k * Math.PI) / 18;
    const len = 26 * s * (0.8 + 0.2 * Math.sin(k * 1.7));
    const x2 = (x + Math.cos(a) * len).toFixed(1);
    const y2 = (y + Math.sin(a) * len * 0.62).toFixed(1);
    dark += `M${x} ${y}L${x2} ${y2}`;
    if (k % 2) light += `M${x} ${y - 1}L${(x + Math.cos(a) * len * 0.72).toFixed(1)} ${(y - 1 + Math.sin(a) * len * 0.45).toFixed(1)}`;
  }
  return `<ellipse cx="${x}" cy="${y + 1}" rx="${(24 * s).toFixed(1)}" ry="${(4 * s).toFixed(1)}" fill="#1b4226"/><path d="${dark}" stroke="#1f4a2a" stroke-width="2.4"/><path d="${light}" stroke="#4f8a4e" stroke-width="1.4"/>`;
}

function pineSvg() {
  const branches = [
    ['M-6 150 C 40 128, 80 96, 130 86 C 180 76, 230 64, 320 46', 12],
    ['M118 90 C 140 70, 160 56, 186 46', 6],
    ['M60 116 C 62 96, 66 80, 72 66', 6],
    ['M212 68 C 224 62, 234 58, 242 56', 5],
    ['M150 82 C 156 92, 160 100, 162 106', 4],
  ];
  const tufts = [[72, 62, 1.1], [128, 78, 1.25], [186, 42, 1.05], [242, 52, 1.2], [300, 36, 1], [32, 104, 0.9], [162, 106, 0.8]];
  return `<svg viewBox="0 0 320 170"><g fill="none" stroke-linecap="round">${branches
    .map(([d, w]) => `<path d="${d}" stroke="#3b2412" stroke-width="${w}"/><path d="${d}" stroke="#6a4424" stroke-width="${Math.max(1, w / 4)}" transform="translate(0 -${w / 4})"/>`)
    .join('')}${tufts.map(([x, y, s]) => tuft(x, y, s)).join('')}</g><circle cx="262" cy="58" r="2.5" fill="#c8102e"/></svg>`;
}

// 紅白と金の水引。横の線は画面の幅いっぱいに伸ばし、結び目は真ん中に置く
function mizuhikiSvg() {
  const lines = [
    [20, '#d4a63a', 2.5],
    [26, '#c8102e', 4],
    [32, '#ffffff', 3],
    [38, '#c8102e', 4],
    [44, '#d4a63a', 2.5],
  ];
  const knot = (cx) =>
    `<ellipse cx="${cx}" cy="32" rx="30" ry="15" stroke="#c8102e" stroke-width="4"/><ellipse cx="${cx}" cy="32" rx="25" ry="11" stroke="#fff" stroke-width="2.5"/><ellipse cx="${cx}" cy="32" rx="20" ry="7" stroke="#c8102e" stroke-width="3"/>`;
  return `<svg viewBox="0 0 1000 64" preserveAspectRatio="none"><g fill="none">${lines.map(([y, c, w]) => `<path d="M0 ${y}H1000" stroke="${c}" stroke-width="${w}"/>`).join('')}</g></svg>
    <svg class="knot" viewBox="0 0 150 64"><g fill="none">${knot(45)}${knot(105)}</g><ellipse cx="75" cy="32" rx="9" ry="13" fill="#d4a63a" stroke="#9a7424" stroke-width="1.5"/></svg>`;
}

function drawDecor() {
  $('pine-l').innerHTML = pineSvg();
  $('pine-r').innerHTML = pineSvg();
  $('mizuhiki').innerHTML = mizuhikiSvg();
}

// ---- 画面 ----
function render() {
  document.title = `${S.sub} ${S.title}`.trim();
  $('title').textContent = S.title;
  document.body.classList.toggle('drawing', mode === 'draw');
  const gear = $('gear');
  gear.textContent = mode === 'draw' ? '設定' : '抽選にもどる';
  gear.className = mode === 'draw' ? 'gear quiet' : 'gear';
  if (mode === 'draw') drawView();
  else editView();
}

function setupGear() {
  const g = $('gear');
  let timer = null;
  let opened = false;
  const cancel = () => {
    clearTimeout(timer);
    timer = null;
    g.classList.remove('pressing');
  };
  g.addEventListener('pointerdown', (e) => {
    // 下の抽選の「タップで回す」に伝えない
    e.stopPropagation();
    if (mode !== 'draw' || busy) return;
    opened = false;
    g.classList.add('pressing');
    timer = setTimeout(() => {
      cancel();
      opened = true;
      openEdit();
    }, 800);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) g.addEventListener(ev, cancel);
  g.addEventListener('contextmenu', (e) => e.preventDefault());
  g.addEventListener('click', () => {
    // 長押しで開いた直後の click は無視する（すぐ閉じてしまわないように）
    if (opened) return void (opened = false);
    if (mode === 'edit') return closeEdit();
    if (!busy) toast('設定は長押し（1秒）で開きます');
  });
}

function draftFromS() {
  draft = { title: S.title, sub: S.sub, items: JSON.parse(JSON.stringify(S.items)) };
  dirty = false;
}

function openEdit() {
  mode = 'edit';
  draftFromS();
  render();
  scrollTo(0, 0);
}

function closeEdit() {
  if (dirty) toast('保存していない「数を直す」の変更は取り消しました');
  mode = 'draw';
  draft = null;
  dirty = false;
  render();
  scrollTo(0, 0);
}

// ---- 抽選画面 ----
// ドラムの頂点。a はドラムの角度（度）。斜めから見ているので、横を SX 倍に縮める
const octPts = (a, dx = 0, r = R) =>
  Array.from({ length: 8 }, (_, k) => {
    const t = ((22.5 + 45 * k + a) * Math.PI) / 180;
    return [CX + dx + r * SX * Math.cos(t), CY + r * Math.sin(t)];
  });
const pts = (p) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

// 側面の色。左上から光が当たっているように、左上を向いた面ほど明るくする
function sideColor(nx, ny) {
  const k = Math.max(0, Math.min(1, (-nx * 0.35 - ny * 0.9 + 1) / 2));
  const mix = (a, b) => Math.round(a + (b - a) * k);
  return `rgb(${mix(112, 214)},${mix(8, 34)},${mix(24, 52)})`;
}

// 八角形のドラム（奥の面・見えている側面・手前の面と木目）。角度 a に合わせて描き直す
function drumBody(a) {
  const front = octPts(a);
  const back = octPts(a, DX);
  let sides = '';
  for (let k = 0; k < 8; k++) {
    const m = ((45 + 45 * k + a) * Math.PI) / 180;
    const nx = Math.cos(m);
    const ny = Math.sin(m);
    // 奥行きの向き（左）を向いた側面だけが見える
    if (nx >= 0) continue;
    const j = (k + 1) % 8;
    sides += `<polygon points="${pts([front[k], front[j], back[j], back[k]])}" fill="${sideColor(nx, ny)}" stroke="#e8b04e" stroke-width="2" stroke-linejoin="round"/>`;
  }
  return `<polygon points="${pts(back)}" fill="#6e0818" stroke="#e8b04e" stroke-width="2" stroke-linejoin="round"/>${sides}
    <polygon points="${pts(front)}" fill="url(#rg)"/>
    <g clip-path="url(#faceclip)" opacity=".16" stroke="#fff" stroke-width="1.2" fill="none">${grain(a)}</g>
    <polygon points="${pts(front)}" fill="none" stroke="#e8b04e" stroke-width="3" stroke-linejoin="round"/>
    <clipPath id="faceclip"><polygon points="${pts(front)}"/></clipPath>`;
}

// 手前の面の木目（ゆるく波打つ縦の線）。ドラムと一緒に回る
function grain(a) {
  let d = '';
  for (let i = -5; i <= 5; i++) {
    const x = i * 19;
    d += `M${x} -120 C ${x + 6} -40, ${x - 6} 40, ${x + 3} 120 `;
  }
  return `<path d="${d}" transform="translate(${CX} ${CY}) scale(${SX} 1) rotate(${a.toFixed(1)})"/>`;
}

function drumSvg() {
  const rot = `rotate(${drumRot.toFixed(1)} ${CX} ${CY})`;
  return `<svg class="drum-svg" viewBox="${VB.join(' ')}" aria-hidden="true">
    <defs>
      <linearGradient id="gg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".45" stop-color="#e2b54e"/><stop offset=".7" stop-color="#b8862a"/><stop offset="1" stop-color="#e8c25e"/></linearGradient>
      <radialGradient id="rg" cx=".38" cy=".3" r=".8"><stop offset="0" stop-color="#e8303f"/><stop offset="1" stop-color="#b00c25"/></radialGradient>
      <linearGradient id="brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0d27a"/><stop offset=".6" stop-color="#d4a63a"/><stop offset="1" stop-color="#b8862a"/></linearGradient>
      <linearGradient id="rod" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset="1" stop-color="#c99a3a"/></linearGradient>
      <radialGradient id="dish" cx=".5" cy=".4" r=".6"><stop offset="0" stop-color="#f6df9a"/><stop offset="1" stop-color="#e0b44c"/></radialGradient>
    </defs>
    <g class="whoosh" fill="none" stroke="#8a6a3a" stroke-width="2" stroke-linecap="round">
      <path d="M121 96 A 135 135 0 0 1 170 31"/><path d="M104 82 A 152 152 0 0 1 166 12"/><path d="M352 70 A 135 135 0 0 1 380 150"/></g>
    <polygon points="30,300 300,262 342,282 76,322" fill="#a5642f"/>
    <polygon points="76,322 342,282 342,297 76,337" fill="#6e3a1a"/>
    <polygon points="30,300 76,322 76,337 30,315" fill="#84461f"/>
    <path d="M44 303 L296 268 M60 311 L320 275" stroke="#8a4e24" stroke-width="1.2" opacity=".8"/>
    <g id="drum3d">${drumBody(drumRot)}</g>
    <ellipse cx="156" cy="219" rx="11" ry="12" fill="url(#gg)" stroke="#8a6420" stroke-width="1.2"/>
    <ellipse cx="153" cy="219" rx="6.5" ry="8" fill="#2a1608"/>
    <ellipse cx="128" cy="292" rx="52" ry="15" fill="#b8862a"/>
    <ellipse cx="128" cy="289" rx="52" ry="15" fill="url(#dish)" stroke="#9a7424" stroke-width="1.5"/>
    <ellipse cx="128" cy="290" rx="42" ry="10" fill="#e8c25e" stroke="#c99a3a" stroke-width="1"/>
    <polygon points="258,${CY - 6} 266,${CY - 2} 307,288 300,292" fill="#9a7424" stroke="#8a6420" stroke-width="1" stroke-linejoin="round"/>
    <path fill="url(#brass)" stroke="#8a6420" stroke-width="1.5" stroke-linejoin="round" d="M238 ${CY - 6} L258 ${CY - 6} L300 292 L276 295 Q 262 256 246 297 L206 301 Z"/>
    <g id="crank" transform="${rot}">
      <line x1="${CX}" y1="${CY}" x2="${CX - 60}" y2="${CY + 50}" stroke="#7a5a1a" stroke-width="10" stroke-linecap="round"/>
      <line x1="${CX}" y1="${CY}" x2="${CX - 60}" y2="${CY + 50}" stroke="url(#rod)" stroke-width="7" stroke-linecap="round"/>
      <g transform="translate(${CX - 60} ${CY + 50}) rotate(${(-drumRot).toFixed(1)})" class="grip"><ellipse cx="2" cy="6" rx="20" ry="8" fill="#2a1608"/><ellipse cx="-3" cy="3" rx="10" ry="3" fill="#6a4424"/></g>
    </g>
    <circle cx="${CX}" cy="${CY}" r="11" fill="url(#brass)" stroke="#7a5a1a" stroke-width="2"/>
    <circle cx="${CX}" cy="${CY}" r="4" fill="#7a5a1a"/>
    <circle id="ball" class="out-ball" cx="154" cy="220" r="11"/>
  </svg>`;
}

const HINT_IDLE = '画面をタップして回す';
const HINT_TURN = ['そのまま回して', 'あと少し！'];

function setHint(text, idle = false) {
  const h = $('hint');
  if (!h) return;
  h.textContent = text;
  h.classList.toggle('idle', idle);
}

function drawView() {
  const can = L.drumTotal(S) > 0;
  const msg = can ? HINT_IDLE : L.stockTotal(S) ? '準備中です' : 'ぜんぶ出ました';
  $('view').innerHTML = `<div class="draw-layout${can ? '' : ' off'}" id="stage">
      ${S.sub ? `<p class="ttl-sub min">${esc(S.sub)}</p>` : ''}<h2 class="ttl-main min">${esc(S.title)}</h2>
      <div class="drum-wrap">${drumSvg()}</div>
      <p class="draw-hint${can ? ' idle' : ''}" id="hint">${msg}</p>
    </div>
    <div class="bigball" id="bigball"><i></i></div>`;
  crank();
  keepAwake();
}

// 抽選画面を出している間は、iPad の画面が消えないようにする（対応している Safari のみ）
async function keepAwake() {
  try {
    if (!wakeLock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => (wakeLock = null));
    }
  } catch {
    // 断られた（電池が少ない・省電力モードなど）。画面が消えるだけで抽選には関係ない
  }
}

// 抽選する。v は回り始めの勢い（度/ms）
function startDraw(v) {
  if (busy || mode !== 'draw' || Date.now() < noDrawUntil) return;
  const n = L.drumTotal(S);
  if (!n) return;
  const it = S.items[L.pickIndex(S.items, rand(n))];
  if (!it) return;
  // 画面に出す前に保存する。演出の途中でアプリが閉じても、数がずれないように
  if (!save(L.applyDraw(S, it.id))) return render();
  busy = true;
  winShown = false;
  // 演出が止まっても、当選画面は必ず出す
  clearTimeout(watchdog);
  watchdog = setTimeout(() => showWin(it.id), 12000);
  try {
    $('stage').classList.add('busy');
    setHint('回しています');
    spinDown(v);
    animateDrum(col(it));
  } catch {
    // 演出だけの失敗。当選は保存してあるので、そのまま当選画面を出す
  }
  setTimeout(() => showWin(it.id), timeline().win);
}

// ドラムを角度 r に向ける。30° 進むごとに「カチッ」と鳴らす
function setRot(r) {
  if (Math.floor(r / 30) !== Math.floor(drumRot / 30)) fx.tick();
  drumRot = r;
  const body = $('drum3d');
  if (body) body.innerHTML = drumBody(r);
  $('crank')?.setAttribute('transform', `rotate(${r.toFixed(1)} ${CX} ${CY})`);
  // 握りは回っても横向きのまま（手前に突き出して見えるように）
  document.querySelector('.grip')?.setAttribute('transform', `translate(${CX - 60} ${CY + 50}) rotate(${(-r).toFixed(1)})`);
}

// 指を離したあとのように、v（度/ms）の勢いから減速して止まる。速く回した人ほど長く回る
function spinDown(v) {
  cancelAnimationFrame(coastRaf);
  const ms = timeline().coast;
  const speed = Math.min(1.6, Math.max(0.6, Math.abs(v)));
  const dist = ((v < 0 ? -1 : 1) * speed * ms) / 3;
  const from = drumRot;
  const start = performance.now();
  const svg = document.querySelector('.drum-svg');
  svg?.classList.add('spinning');
  const step = (tm) => {
    if (!svg?.isConnected) return;
    const t = Math.min(1, Math.max(0, (tm - start) / ms));
    setRot(from + dist * (1 - (1 - t) ** 3));
    if (t < 1) coastRaf = requestAnimationFrame(step);
    else svg.classList.remove('spinning');
  };
  coastRaf = requestAnimationFrame(step);
}

// 玉が出て、真ん中に大きく出て、はじけるまで（白金祭と同じ）。失敗しても抽選結果には関係ない
function animateDrum(color) {
  const tl = timeline();
  const at = (ms, fn) =>
    setTimeout(() => {
      try {
        if (!winShown) fn();
      } catch {
        // 演出だけの失敗
      }
    }, ms);
  $('ball').setAttribute('fill', color);
  $('bigball').style.setProperty('--c', color);
  at(tl.drop, () => $('ball').classList.add('drop'));
  at(tl.land, fx.drop);
  at(tl.big, () => {
    $('bigball').classList.add('show');
    fx.roll(tl.burst - tl.big);
  });
  at(tl.burst, () => {
    $('bigball').classList.add('burst');
    fx.pop();
  });
}

// 画面をタップすると回る。ドラムのまわりを指でぐるっと1回まわしても回る（どちら向きでもよい）
function crank() {
  const area = document.querySelector('main');
  const sv = document.querySelector('.drum-svg');
  if (!area || !sv) return;
  let pid = null;
  let last = null;
  let net = 0;
  let vel = 0;
  let lastT = 0;
  let sx = 0;
  let sy = 0;
  let moved = 0;
  const polar = (e) => {
    const r = sv.getBoundingClientRect();
    const dx = e.clientX - (r.left + (r.width * (CX - VB[0])) / VB[2]);
    const dy = e.clientY - (r.top + (r.height * (CY - VB[1])) / VB[3]);
    return { a: (Math.atan2(dy, dx) * 180) / Math.PI, d: Math.hypot(dx, dy), min: r.width * 0.12 };
  };
  const reset = () => {
    pid = null;
    net = 0;
    $('stage')?.classList.remove('turning');
    if (!busy) setHint(HINT_IDLE, true);
  };
  area.onpointerdown = (e) => {
    fx.unlock();
    if (mode !== 'draw' || busy || Date.now() < noDrawUntil || !L.drumTotal(S)) return;
    pid = e.pointerId;
    net = 0;
    vel = 0;
    moved = 0;
    sx = e.clientX;
    sy = e.clientY;
    lastT = e.timeStamp;
    const p = polar(e);
    last = p.d < p.min ? null : p.a;
    try {
      area.setPointerCapture(e.pointerId);
    } catch {
      // 捕まえられなくても、タップと回す操作はできる
    }
  };
  area.onpointermove = (e) => {
    if (e.pointerId !== pid || busy) return;
    moved = Math.max(moved, Math.hypot(e.clientX - sx, e.clientY - sy));
    const p = polar(e);
    // 中心の近くは、少し動いただけで角度が大きく跳ねるので数えない
    if (p.d < p.min) return void (last = null);
    if (last === null) {
      last = p.a;
      lastT = e.timeStamp;
      return;
    }
    let d = p.a - last;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    d = Math.max(-90, Math.min(90, d));
    last = p.a;
    const dt = Math.max(8, e.timeStamp - lastT);
    lastT = e.timeStamp;
    vel = vel * 0.6 + (d / dt) * 0.4;
    net += d;
    if (moved < 12) return;
    $('stage').classList.add('turning');
    setRot(drumRot + d);
    const prog = Math.abs(net) / 360;
    setHint(prog < 0.6 ? HINT_TURN[0] : HINT_TURN[1]);
    if (prog >= 1) {
      pid = null;
      $('stage').classList.remove('turning');
      startDraw(Math.abs(vel) > 0.1 ? vel : Math.sign(net));
    }
  };
  area.onpointerup = (e) => {
    fx.unlock();
    if (e.pointerId !== pid) return;
    const tap = moved < 12;
    reset();
    // 指をほとんど動かさずに離したら「タップ」として回す
    if (tap) startDraw(1.2);
  };
  area.onpointercancel = (e) => {
    if (e.pointerId === pid) reset();
  };
}

// 改行してよい切れ目（phrases.js）の間だけで折り返すようにする
function phraseHtml(text) {
  return phrases(text)
    .map((p) => {
      const word = p.trimEnd();
      return `<span class="ph">${esc(word)}</span>${word === p ? '<wbr>' : ' '}`;
    })
    .join('');
}

// はみ出す・行が多すぎるときは文字を小さくする。いちばん小さくしても入らなければ、切れ目の中でも折り返す
function fitText(el, minPx, maxLines) {
  if (!el) return;
  el.style.fontSize = '';
  el.classList.remove('loose');
  const cs = getComputedStyle(el);
  let size = parseFloat(cs.fontSize);
  const lines = () => el.clientHeight / (parseFloat(cs.lineHeight) || size * 1.2);
  const bad = () => el.scrollWidth > el.clientWidth + 1 || lines() > maxLines + 0.5;
  while (bad() && size > minPx) {
    size = Math.max(minPx, size - 4);
    el.style.fontSize = `${size}px`;
  }
  if (bad()) el.classList.add('loose');
}

// 当選画面：おめでとうございます・玉・等級・景品名
function showWin(id, celebrate = true) {
  if (winShown) return;
  winShown = true;
  clearTimeout(watchdog);
  const it = S.items.find((x) => x.id === id);
  const close = () => {
    fx.unlock();
    noDrawUntil = Date.now() + AFTER_CLOSE_MS;
    stopConfetti?.();
    stopConfetti = null;
    save(L.closeWin(S));
    $('ov').classList.remove('on');
    document.body.classList.remove('winning');
    busy = false;
    winShown = false;
    render();
  };
  if (!it) return close();
  try {
    const big = it.r || it.n;
    const card = $('card');
    card.className = `card win${big.length > 4 ? ' long' : ''}`;
    card.style.setProperty('--c', col(it));
    card.innerHTML = `<p class="win-head min">おめでとうございます</p><div class="win-ball"></div>
      <h2 class="win-rank min">${phraseHtml(big)}</h2>${it.r && it.n ? `<p class="win-name min">${phraseHtml(it.n)}</p>` : ''}
      <button class="go-btn" id="cl" disabled>とじる</button>`;
    $('ov').classList.add('on');
    document.body.classList.add('winning');
    fitText(card.querySelector('.win-rank'), 40, 2);
    fitText(card.querySelector('.win-name'), 20, 2);
    const cl = $('cl');
    cl.onclick = close;
    // 喜んで画面を続けて押しても、見る前に閉じないように少し待つ
    setTimeout(() => (cl.disabled = false), 1500);
    if (celebrate) {
      fx.fanfare();
      if (!reduced()) stopConfetti = fx.confetti($('confetti'), ['#c8102e', '#ffffff', '#d4a63a', '#e8323f', '#f3dc9c'], 4000);
    }
  } catch {
    toast(`当選：${L.label(it)}`);
    close();
  }
}

// ---- 設定画面 ----
const nameHtml = (it) => `${it.r ? `<b>${esc(it.r)}</b>` : ''}${it.r && it.n ? ' ' : ''}${esc(it.n)}`;

function countsHtml() {
  const sum = (k) => S.items.reduce((a, it) => a + it[k], 0);
  const rows = S.items
    .map((it) => {
      const g = L.gap(it);
      const warn = g ? `<em class="warn">ずれ：${g > 0 ? `${g}個たりない` : `${-g}個多い`}</em>` : '';
      return `<tr><td><span class="bl sm" style="background:${col(it)}"></span>${nameHtml(it)}${warn}</td><td>${it.drum}</td><td>${it.stock}</td><td>${it.won}</td><td>${it.other}</td><td>${it.total}</td></tr>`;
    })
    .join('');
  return `<section class="panel wide"><h2>景品の数</h2>
    <div class="tbl"><table class="cntt"><thead><tr><th>景品</th><th>ガラポンの中</th><th>在庫</th><th>当選</th><th>ほかに使った</th><th>全部</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td>合計</td><td>${sum('drum')}</td><td>${sum('stock')}</td><td>${sum('won')}</td><td>${sum('other')}</td><td>${sum('total')}</td></tr></tfoot></table></div>
    <p class="note">全部 ＝ ガラポンの中 ＋ 在庫 ＋ 当選 ＋ ほかに使った。合わない景品には「ずれ」が出ます。</p></section>`;
}

function putHtml() {
  const rows = S.items
    .map((it) => `<label class="line"><span class="bl sm" style="background:${col(it)}"></span><span class="nm">${nameHtml(it)}<small>在庫 ${it.stock}・ガラポンの中 ${it.drum}</small></span><input type="number" min="0" max="${it.stock}" inputmode="numeric" placeholder="0" data-put="${esc(it.id)}" aria-label="${esc(L.label(it))}を入れる数"></label>`)
    .join('');
  return `<section class="panel"><h2>今日ガラポンに入れる</h2>
    <p class="note">在庫から入れる数を書いて「ガラポンに入れる」を押します。前の日の残りは、ガラポンの中に入ったままです。</p>
    ${rows}<div class="acts"><button class="btn gold" data-act="put">ガラポンに入れる</button></div></section>`;
}

function otherHtml() {
  const rows = S.items
    .map((it) => `<div class="line"><span class="bl sm" style="background:${col(it)}"></span><span class="nm">${nameHtml(it)}<small>在庫 ${it.stock}・ガラポンの中 ${it.drum}</small></span><input type="number" min="1" value="1" inputmode="numeric" data-oth="${esc(it.id)}" aria-label="${esc(L.label(it))}を引く数"><button class="btn" data-act="other" data-id="${esc(it.id)}">引く</button></div>`)
    .join('');
  return `<section class="panel"><h2>ほかの用途に使った</h2>
    <p class="note">ガラポン以外で使った景品を引きます。在庫から先に引き、在庫がなければガラポンの中から引きます。</p>${rows}</section>`;
}

function soundHtml() {
  const on = fx.isSoundEnabled();
  return `<section class="panel"><h2>効果音</h2><p class="note">回す音・玉の音・ファンファーレ。いまは<b>${on ? 'オン' : 'オフ'}</b>です。</p>
    <div class="acts"><button class="btn" data-act="sound">${on ? 'オフにする' : 'オンにする'}</button></div></section>`;
}

function fixHtml() {
  const opts = (b) => L.BALL_NAMES.map((k) => `<option${k === b ? ' selected' : ''}>${k}</option>`).join('');
  const num = (i, k, v) => `<input type="number" min="0" inputmode="numeric" data-i="${i}" data-k="${k}" value="${esc(v)}">`;
  const rows = draft.items
    .map(
      (it, i) =>
        `<tr><td><select data-i="${i}" data-k="b" aria-label="玉の色">${opts(it.b)}</select></td><td><input data-i="${i}" data-k="r" value="${esc(it.r)}" aria-label="等級"></td><td><input data-i="${i}" data-k="n" value="${esc(it.n)}" aria-label="景品名"></td><td>${num(i, 'total', it.total)}</td><td>${num(i, 'drum', it.drum)}</td><td>${num(i, 'stock', it.stock)}</td><td>${num(i, 'won', it.won)}</td><td>${num(i, 'other', it.other)}</td><td><button class="x" data-act="del" data-i="${i}">消す</button></td></tr>`,
    )
    .join('');
  return `<details class="panel wide" id="fix"${fixOpen ? ' open' : ''}><summary>景品の登録・数を直す</summary>
    <p class="note">最初の設定と、iPad を替えたとき・数がずれたときに使います。iPad を替えたときは、前の iPad の「景品の数」の表のとおりに入れます。直したら「保存する」を押します。<br>
    当選画面には「等級」が大きく、「景品名」がその下に出ます（どちらかだけでもよい）。</p>
    <div class="ttls"><label class="ttl">タイトルの上の小さい文字<input data-f="sub" value="${esc(draft.sub)}"></label><label class="ttl">タイトル<input data-f="title" value="${esc(draft.title)}"></label></div>
    <div class="tbl"><table class="fixt"><thead><tr><th>玉の色</th><th>等級</th><th>景品名</th><th>全部</th><th>ガラポンの中</th><th>在庫</th><th>当選</th><th>ほかに使った</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="acts"><button class="btn" data-act="add">＋景品を足す</button><button class="btn gold" data-act="save">保存する</button></div>
    <div class="acts danger"><button class="btn" data-act="reset">最初の状態にする（全部を在庫に戻す）</button></div></details>`;
}

function editView() {
  // 抽選画面の「タップで回す」を外す
  const area = document.querySelector('main');
  area.onpointerdown = area.onpointermove = area.onpointerup = area.onpointercancel = null;
  $('view').innerHTML = `<div class="edit">${countsHtml()}${putHtml()}${otherHtml()}${soundHtml()}${fixHtml()}</div>`;
  const v = $('view');
  v.oninput = (e) => {
    const d = e.target.dataset;
    if (d.k !== undefined) {
      draft.items[+d.i][d.k] = e.target.value;
      dirty = true;
    }
    if (d.f) {
      draft[d.f] = e.target.value;
      dirty = true;
    }
  };
  v.onclick = (e) => {
    const b = e.target.closest('[data-act]');
    if (b) acts[b.dataset.act](b);
  };
  $('fix').ontoggle = (e) => (fixOpen = e.target.open);
}

// 在庫やガラポンの中が変わったら、書きかけの「数を直す」を捨てて今の数にそろえる
// （古い数のまま保存して、いま引いた数を元に戻してしまわないように）
function afterChange(msg) {
  const lost = dirty;
  draftFromS();
  render();
  toast(lost ? `${msg}（保存していない「数を直す」の変更は取り消しました）` : msg);
}

const acts = {
  put(b) {
    const amounts = {};
    for (const el of document.querySelectorAll('[data-put]')) amounts[el.dataset.put] = el.value;
    const r = L.putIn(S, amounts);
    if (r.errors.length) return toast(r.errors.join(' / '));
    if (!r.moved.length) return toast('入れる数を書いてください');
    confirmTap(b, `もう一度押すと入れます（合計${r.moved.reduce((a, m) => a + m.count, 0)}個）`, () => {
      if (save(r.state)) afterChange(`入れました：${r.moved.map((m) => `${m.n} ${m.count}個`).join('、')}`);
    });
  },
  other(b) {
    const id = b.dataset.id;
    const input = [...document.querySelectorAll('[data-oth]')].find((el) => el.dataset.oth === id);
    const r = L.useOther(S, id, input?.value);
    if (r.error) return toast(r.error);
    const name = L.label(S.items.find((x) => x.id === id));
    const from = [r.fromStock ? `在庫から${r.fromStock}` : '', r.fromDrum ? `ガラポンの中から${r.fromDrum}` : ''].filter(Boolean).join('・');
    if (save(r.state)) afterChange(`${name}を${r.fromStock + r.fromDrum}個引きました（${from}）`);
  },
  sound() {
    fx.setSoundEnabled(!fx.isSoundEnabled());
    if (fx.isSoundEnabled()) fx.unlock();
    render();
  },
  add() {
    if (draft.items.length >= L.MAX_ITEMS) return toast(`景品は${L.MAX_ITEMS}種類までです`);
    draft.items.push({ id: L.newId(draft.items), r: '新しい等級', n: '', b: L.BALL_NAMES[draft.items.length % L.BALL_NAMES.length], total: 0, stock: 0, drum: 0, won: 0, other: 0 });
    dirty = true;
    render();
  },
  del(b) {
    confirmTap(b, 'もう一度で消す', () => {
      draft.items.splice(+b.dataset.i, 1);
      dirty = true;
      render();
    });
  },
  save() {
    const next = L.normalize({ ...S, title: draft.title, sub: draft.sub, items: draft.items });
    if (!next) return toast('保存できない値があります');
    if (save(next)) {
      draftFromS();
      render();
      toast('保存しました');
      warmFonts();
    }
  },
  reset(b) {
    confirmTap(b, 'もう一度押すと、全部を在庫に戻します', () => {
      if (save(L.resetCounts(S))) afterChange('全部を在庫に戻しました');
    });
  },
};

// ---- 起動 ----
load();
drawDecor();
setupGear();
render();
warmFonts();
// 当選画面の途中でアプリが閉じたときは、開き直したらもう一度当選画面を出す
if (S.pending) {
  busy = true;
  showWin(S.pending.id, false);
}
document.addEventListener('visibilitychange', () => {
  if (mode === 'draw' && document.visibilityState === 'visible') keepAwake();
});
// iPad が空き容量の少ないときに、データを消されにくくする
navigator.storage?.persist?.()?.catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
