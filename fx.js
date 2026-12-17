// 抽選画面の演出（効果音・紙吹雪）。白金祭の garaponpon（public/js/fx.js）からそのまま写した。
// 演出が失敗しても抽選は止めない（呼ぶ側で try/catch し、ここでも例外を外に出さない）
// 音は Web Audio で合成する（音声ファイルを持たないので、オフラインでも鳴る）

const SOUND_KEY = 'nojima-garapon-sound';

let soundOn = loadSoundSetting();
let ctx = null;
let out = null;
let noise = null;
let lastTick = 0;

function loadSoundSetting() {
  // 読めないとき（プライベートブラウズなど）は、初期値のオンにする
  try {
    return localStorage.getItem(SOUND_KEY) !== '0';
  } catch {
    return true;
  }
}

export function isSoundEnabled() {
  return soundOn;
}

export function setSoundEnabled(on) {
  soundOn = !!on;
  // 保存できなくても、開き直すまではこの設定で動く
  try {
    localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0');
  } catch {}
}

// iOS は、画面に触れた操作の中でしか音を鳴らし始められない。触れるたびに呼んで、止まっていたら動かし直す
export function unlock() {
  if (!soundOn) return;
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      // iPad の消音設定に関係なく鳴らす（対応している Safari のみ）
      try {
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
      } catch {}
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.connect(ctx.destination);
      out = ctx.createGain();
      out.gain.value = 0.9;
      out.connect(comp);
      noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running') {
      ctx.resume().catch(() => {});
      // 無音を1つ鳴らすと、古い iOS でも音が出るようになる
      const s = ctx.createBufferSource();
      s.buffer = ctx.createBuffer(1, 1, 22050);
      s.connect(ctx.destination);
      s.start(0);
    }
  } catch {}
}

// 音を鳴らせる状態なら、今の時刻を返す
function now() {
  if (!soundOn || !ctx || ctx.state !== 'running') return null;
  return ctx.currentTime;
}

function tone(t, freq, dur, { type = 'sine', gain = 0.3, attack = 0.005, to = null, dest = out } = {}) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function burst(t, dur, { freq = 2500, q = 1, gain = 0.4, type = 'bandpass' } = {}) {
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 0.3);
  s.stop(t + dur + 0.02);
}

// ドラムが 30° 進むごとの「カチッ」
export function tick() {
  try {
    const t = now();
    if (t === null || t - lastTick < 0.03) return;
    lastTick = t;
    burst(t, 0.025, { freq: 3200, q: 4, gain: 0.5 });
    tone(t, 1900, 0.03, { type: 'square', gain: 0.06 });
  } catch {}
}

// 玉が受け皿に落ちたときの「コロン」
export function drop() {
  try {
    const t = now();
    if (t === null) return;
    burst(t, 0.03, { freq: 1800, q: 2, gain: 0.3 });
    tone(t, 1175, 0.16, { type: 'triangle', gain: 0.5 });
    tone(t + 0.13, 880, 0.35, { type: 'triangle', gain: 0.45 });
  } catch {}
}

// 玉が大きく出ているあいだの「ドロロロ…」
export function roll(ms) {
  try {
    const t = now();
    if (t === null) return;
    const n = Math.floor(ms / 45);
    for (let i = 0; i < n; i++) burst(t + i * 0.045, 0.05, { freq: 900, q: 0.8, gain: 0.12 + (0.3 * i) / n, type: 'lowpass' });
  } catch {}
}

// 玉がはじけるときの「パン」
export function pop() {
  try {
    const t = now();
    if (t === null) return;
    burst(t, 0.18, { freq: 1600, q: 0.6, gain: 0.7, type: 'lowpass' });
    tone(t, 600, 0.15, { type: 'sine', gain: 0.3, to: 1400 });
  } catch {}
}

function bell(t, f) {
  // 金属っぽく聞こえるよう、整数倍でない倍音を重ねる
  for (const [r, g] of [[1, 0.22], [2.76, 0.1], [5.4, 0.05]]) tone(t, f * r, 0.7, { gain: g, attack: 0.002 });
}

// 当選のファンファーレ（パッパッパッパーン）と、ハンドベルの「カランカラン」
export function fanfare() {
  try {
    const t = now();
    if (t === null) return;
    const brass = ctx.createBiquadFilter();
    brass.type = 'lowpass';
    brass.frequency.value = 2600;
    brass.connect(out);
    const note = (at, f, dur) => {
      tone(t + at, f, dur, { type: 'sawtooth', gain: 0.12, attack: 0.02, dest: brass });
      tone(t + at, f * 2, dur, { type: 'square', gain: 0.03, attack: 0.02, dest: brass });
    };
    note(0, 523, 0.12);
    note(0.13, 659, 0.12);
    note(0.26, 784, 0.12);
    for (const f of [523, 659, 784, 1047]) note(0.4, f, 0.95);
    [1760, 1568, 1760, 1568].forEach((f, i) => bell(t + 1.0 + i * 0.22, f));
  } catch {}
}

// 紙吹雪。ms たったら必ず止めて消す。止める関数を返す
export function confetti(canvas, colors, ms = 3000) {
  let raf = 0;
  let timer = 0;
  let g = null;
  const stop = () => {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    try {
      g?.clearRect(0, 0, canvas.width, canvas.height);
    } catch {}
  };
  try {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth;
    const H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    g = canvas.getContext('2d');
    if (!g) return stop;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const parts = Array.from({ length: 70 }, (_, i) => {
      const left = i % 2 === 0;
      return {
        x: left ? -10 : W + 10,
        y: H * (0.45 + Math.random() * 0.25),
        vx: (left ? 1 : -1) * (4 + Math.random() * 7),
        vy: -(9 + Math.random() * 9),
        r: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.4,
        w: 8 + Math.random() * 8,
        h: 5 + Math.random() * 5,
        c: colors[i % colors.length],
      };
    });
    const start = performance.now();
    const frame = (tm) => {
      const el = tm - start;
      if (el >= ms || !canvas.isConnected) return stop();
      g.clearRect(0, 0, W, H);
      g.globalAlpha = Math.min(1, (ms - el) / 600);
      for (const p of parts) {
        p.vy = Math.min(p.vy + 0.35, 6);
        p.vx *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.r);
        g.scale(1, Math.cos(p.r * 3));
        g.fillStyle = p.c;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        g.restore();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    // 画面が隠れて requestAnimationFrame が止まっても、時間がたったら消す
    timer = setTimeout(stop, ms + 200);
  } catch {
    stop();
  }
  return stop;
}

// スタッフが設定画面などで触ったときにも音を使えるようにしておく（iOS は指を離したときを操作として扱う）
try {
  for (const type of ['pointerup', 'touchend', 'click']) document.addEventListener(type, unlock, { capture: true, passive: true });
} catch {}
