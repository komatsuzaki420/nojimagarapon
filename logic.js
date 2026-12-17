// 数の計算だけを置く（画面には触らない）。test/logic.test.mjs から Node で読んでテストしている。
//
// 景品1種類ごとに、等級（r。特賞・一等など）・景品名（n）・玉の色（b）と、次の数を持つ。
//   total … 全部の数（最初に用意した数）
//   stock … 在庫（まだガラポンに入れていない数）
//   drum  … ガラポンの中（今日抽選で出せる数）
//   won   … 当選した数
//   other … ほかの用途に使った数
// ふつうは total = stock + drum + won + other になる（合わないときは画面に「ずれ」を出す）。

export const BALLS = { 金: '#f2c230', 銀: '#d4d8de', 赤: '#e3262f', 青: '#2f6fe0', 緑: '#25a55f', 黄: '#ffe14d', 紫: '#9b4dd6', 桃: '#ff8fb8', 橙: '#ff8a1f', 白: '#ffffff' };
export const BALL_NAMES = Object.keys(BALLS);
export const MAX_ITEMS = 10;
export const TITLE = '歳末大感謝祭';
export const SUB = 'ノジマ 東急百貨店日吉店';
// 前の版の決まった文字（設定で変えていなければ、新しい文字に入れかえる）
const OLD_TITLE = '抽選会';
const OLD_SUB = '歳末大感謝祭';

// 最初に入っている景品（あとで設定画面で直す）。[等級, 景品名, 玉の色, 全部の数]
const DEFAULTS = [
  ['特賞', '商品券', '金', 2],
  ['一等', '', '赤', 5],
  ['二等', '', '緑', 15],
  ['三等', '', '紫', 30],
  ['四等', '', '白', 78],
  ['五等', '', '青', 200],
];

export function defaultState() {
  return {
    title: TITLE,
    sub: SUB,
    items: DEFAULTS.map(([r, n, b, t], i) => ({ id: `p${i + 1}`, r, n, b, total: t, stock: t, drum: 0, won: 0, other: 0 })),
    pending: null,
  };
}

// 0 以上の整数にする（文字・小数・マイナスは 0 か切り捨て）
export function count(x) {
  const v = Math.floor(Number(x));
  return Number.isFinite(v) && v > 0 ? v : 0;
}

const clone = (s) => JSON.parse(JSON.stringify(s));

// 新しい景品の ID（ほかと重ならないもの）
export function newId(items) {
  let k = items.length + 1;
  while (items.some((it) => it.id === `p${k}`)) k++;
  return `p${k}`;
}

// 保存してあったデータや、設定画面で入れた値を、正しい形にそろえる。使えなければ null
export function normalize(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return null;
  const items = [];
  raw.items
    .filter((it) => it && typeof it === 'object')
    .slice(0, MAX_ITEMS)
    .forEach((it, i) => {
      let id = typeof it.id === 'string' && it.id ? it.id : '';
      if (!id || items.some((x) => x.id === id)) id = newId(items.concat(raw.items.filter((x) => x && typeof x.id === 'string')));
      const r = typeof it.r === 'string' ? it.r.trim() : '';
      const n = typeof it.n === 'string' ? it.n.trim() : '';
      items.push({
        id,
        r: r || n ? r : '景品',
        n,
        b: BALLS[it.b] ? it.b : BALL_NAMES[i % BALL_NAMES.length],
        total: count(it.total),
        stock: count(it.stock),
        drum: count(it.drum),
        won: count(it.won),
        other: count(it.other),
      });
    });
  const pid = raw.pending && raw.pending.id;
  const oldDefault = raw.title === OLD_TITLE && raw.sub === OLD_SUB;
  return {
    title: oldDefault ? TITLE : typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : TITLE,
    sub: oldDefault ? SUB : typeof raw.sub === 'string' ? raw.sub.trim() : SUB,
    items,
    pending: items.some((it) => it.id === pid) ? { id: pid } : null,
  };
}

// 画面やメッセージに出す呼び名。「特賞 商品券」のように等級と景品名を並べる
export const label = (it) => [it.r, it.n].filter(Boolean).join(' ') || '景品';

export const drumTotal = (s) => s.items.reduce((a, it) => a + it.drum, 0);
export const stockTotal = (s) => s.items.reduce((a, it) => a + it.stock, 0);

// 全部の数と、4つの数の合計の差。0 なら合っている。プラスなら足りない、マイナスなら多い
export const gap = (it) => it.total - (it.stock + it.drum + it.won + it.other);

// 0 以上 n 未満の整数をかたよりなく選ぶ。getRandom は 0〜2^32-1 の整数を返す関数
export function randInt(n, getRandom) {
  const limit = 2 ** 32 - (2 ** 32 % n);
  let x;
  do x = getRandom();
  while (x >= limit);
  return x % n;
}

// 実機のガラポンと同じ: ガラポンの中の玉を1列に並べ、r 番目（0 から数える）の玉の景品を選ぶ
export function pickIndex(items, r) {
  for (let i = 0; i < items.length; i++) {
    if (r < items[i].drum) return i;
    r -= items[i].drum;
  }
  return -1;
}

// 当選: ガラポンの中を1つ減らし、当選を1つ増やす。当選画面を閉じるまで pending に残す
export function applyDraw(s, id) {
  const t = clone(s);
  const it = t.items.find((x) => x.id === id);
  if (!it || it.drum < 1) throw new Error('出せる玉がありません');
  it.drum--;
  it.won++;
  t.pending = { id };
  return t;
}

export function closeWin(s) {
  const t = clone(s);
  t.pending = null;
  return t;
}

// 今日ガラポンに入れる: amounts は { 景品の ID: 数 }。在庫より多ければ何も変えずに errors を返す
export function putIn(s, amounts) {
  const errors = [];
  const moved = [];
  for (const it of s.items) {
    const n = count(amounts[it.id]);
    if (n > it.stock) errors.push(`${label(it)}の在庫は${it.stock}個です`);
    else if (n) moved.push({ id: it.id, n: label(it), count: n });
  }
  if (errors.length || !moved.length) return { state: s, errors, moved: [] };
  const t = clone(s);
  for (const m of moved) {
    const it = t.items.find((x) => x.id === m.id);
    it.stock -= m.count;
    it.drum += m.count;
  }
  return { state: t, errors, moved };
}

// ほかの用途に使った: 在庫から先に引き、足りない分はガラポンの中から引く
export function useOther(s, id, n) {
  n = count(n);
  const src = s.items.find((x) => x.id === id);
  if (!src) return { error: '景品が見つかりません' };
  if (!n) return { error: '引く数を入れてください' };
  if (n > src.stock + src.drum) return { error: `${label(src)}は在庫とガラポンの中を合わせて${src.stock + src.drum}個です` };
  const t = clone(s);
  const it = t.items.find((x) => x.id === id);
  const fromStock = Math.min(n, it.stock);
  const fromDrum = n - fromStock;
  it.stock -= fromStock;
  it.drum -= fromDrum;
  it.other += n;
  return { state: t, fromStock, fromDrum };
}

// 最初の状態: 全部を在庫に戻し、ガラポンの中・当選・ほかに使ったを 0 にする
export function resetCounts(s) {
  const t = clone(s);
  for (const it of t.items) Object.assign(it, { stock: it.total, drum: 0, won: 0, other: 0 });
  t.pending = null;
  return t;
}
