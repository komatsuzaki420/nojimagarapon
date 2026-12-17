// ガラポンを本当の立体（3D）として計算し、SVG に描く。
// 角度（yaw: 横から回り込む角度、pitch: 上から見下ろす角度）を変えるだけで、どの向きからでも描ける。
// ドラムの角度 a を変えると、出口もドラムと一緒に回る。
//
// 座標: X 右、Y 下、Z 手前。ドラムの軸は Z 方向。軸の中心が原点。

const R = 100; // ドラムの半径（八角形の角まで）
const D = 84; // ドラムの奥行き
const FLOOR = 150; // 床（台の上面）の高さ
const LEG_GAP = 12; // ドラムと脚のすき間
const LEG_Z = D / 2 + LEG_GAP;
const LEG_T = 10;

// アプリで使う向き（見本の絵に近い斜め）と、絵の見える範囲
export const YAW = 35;
export const PITCH = 14;
export const VIEWBOX = [-235, -140, 470, 362];
// 玉が出るときのドラムの角度。出口が左の側面（見えている面）に来たところ
export const EXIT = 45;
// 受け皿の中心（X, Z）。玉が出る出口の真下
export const DISH = [-104, 0];
export const BALL_R = 8; // 出てくる玉の大きさ（出口の穴を通れる大きさ）
const OUTLET = 2; // 出口がある側面の番号

const rad = (d) => (d * Math.PI) / 180;

export function makeView(yawDeg, pitchDeg) {
  const cy = Math.cos(rad(yawDeg));
  const sy = Math.sin(rad(yawDeg));
  const cp = Math.cos(rad(pitchDeg));
  const sp = Math.sin(rad(pitchDeg));
  // 3D の点 → 画面の点と奥行き（z が大きいほど手前）
  const p = ([x, y, z]) => {
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    return [x1, y * cp + z1 * sp, -y * sp + z1 * cp];
  };
  // 向き（法線）を画面向きに直す。z が正なら見えている
  const n = ([x, y, z]) => {
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    return [x1, y * cp + z1 * sp, -y * sp + z1 * cp];
  };
  return { p, n };
}

// 光は左上手前から
const LIGHT = (() => {
  const v = [-0.45, -0.75, 0.5];
  const l = Math.hypot(...v);
  return v.map((c) => c / l);
})();
function shade(hex, normal, amb = 0.5) {
  const k = amb + (1 - amb) * Math.max(0, normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2]);
  const c = [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)));
  return `rgb(${c.join(',')})`;
}

// 面（3D の点の並び＋向き）を集めて、奥から順に描く
function faceSvg(view, f) {
  const sn = view.n(f.normal);
  if (!f.always && sn[2] <= 0.001) return null; // 裏を向いている面は描かない
  const sp = f.pts.map(view.p);
  const depth = f.depth ?? sp.reduce((s, q) => s + q[2], 0) / sp.length;
  const fill = f.fill ?? shade(f.color, f.normal, f.amb);
  const d = sp.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ');
  return {
    depth: depth + (f.bias || 0),
    svg: `<polygon points="${d}" fill="${fill}" stroke="${f.stroke || 'none'}" stroke-width="${f.sw || 0}" stroke-linejoin="round"/>`,
  };
}

// 2D の多角形（XY 平面）を z0〜z1 に押し出した立体の面
function prism(poly, z0, z1, color, opt = {}) {
  // 画面で時計回りにそろえる（向きの計算のため）
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    area += x0 * y1 - x1 * y0;
  }
  if (area < 0) poly = [...poly].reverse();
  const faces = [
    { pts: poly.map(([x, y]) => [x, y, z1]), normal: [0, 0, 1], color, ...opt },
    { pts: poly.map(([x, y]) => [x, y, z0]).reverse(), normal: [0, 0, -1], color, ...opt },
  ];
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    // 外向きの法線（多角形は時計回り＝画面では Y 下なので）
    const nx = (y1 - y0) / l;
    const ny = -(x1 - x0) / l;
    faces.push({ pts: [[x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]], normal: [nx, ny, 0], color, ...opt });
  }
  return faces;
}

// 床にある円（XZ 平面）
function disc(cx, cz, r, y, n = 36) {
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    return [cx + r * Math.cos(t), y, cz + r * Math.sin(t)];
  });
}

export const COLORS = {
  drum: '#d01c33',
  rim: '#e8b84e',
  leg: '#d9a940',
  wood: '#b06a34',
  crank: '#e6c46a',
  grip: '#3a2010',
  dish: '#e9c260',
};

// a: ドラムの角度（度）。outlet: 出口がある側面の番号
export function garaponSvg({ yaw = YAW, pitch = PITCH, a = 0, crank = true, legs = 'a', outlet = OUTLET } = {}) {
  const view = makeView(yaw, pitch);
  const faces = [];
  const C = COLORS;

  // ---- 木の台 ----
  const bx = 175;
  const bz = 120;
  faces.push(
    ...prism(
      [[-bx, FLOOR], [bx, FLOOR], [bx, FLOOR + 16], [-bx, FLOOR + 16]],
      -bz, bz, C.wood, { bias: -400 },
    ),
  );

  // ---- 受け皿 ----
  faces.push({ pts: disc(DISH[0], DISH[1], 34, FLOOR - 0.5), normal: [0, -1, 0], color: C.dish, stroke: '#a07a28', sw: 1.5, bias: -300, always: true });
  faces.push({ pts: disc(DISH[0], DISH[1], 27, FLOOR - 4), normal: [0, -1, 0], color: '#f6e0a0', stroke: '#c99a3a', sw: 1, bias: -299, always: true });

  // ---- 脚 ----
  const legZ = LEG_Z;
  const legT = LEG_T;
  let legPoly;
  if (legs === 'a') {
    // A の字。太さは「台形」と「2本の棒」の中間（下の幅 30）
    legPoly = [[-12, -14], [12, -14], [66, FLOOR], [36, FLOOR], [0, FLOOR - 80], [-36, FLOOR], [-66, FLOOR]];
  } else {
    // 2本脚（ハの字）
    legPoly = [[-10, -12], [10, -12], [70, FLOOR], [52, FLOOR], [0, 14], [-52, FLOOR], [-70, FLOOR]];
  }
  // 奥の脚はドラムの後ろ、手前の脚はドラムの前に描く
  faces.push(...prism(legPoly, -legZ - legT, -legZ, C.leg, { stroke: '#8a6420', sw: 0.8, bias: -200 }));
  faces.push(...prism(legPoly, legZ, legZ + legT, C.leg, { stroke: '#8a6420', sw: 0.8, bias: 100 }));

  // ---- 軸 ----
  faces.push(...prism(octagon(7, 0), -legZ - legT - 4, legZ + legT + 6, '#b8862a', { bias: -100 }));

  // ---- ドラム（a 度回っている） ----
  const front = octagon(R, a).map(([x, y]) => [x, y, D / 2]);
  const back = octagon(R, a).map(([x, y]) => [x, y, -D / 2]);
  faces.push({ pts: front, normal: [0, 0, 1], color: C.drum, stroke: C.rim, sw: 3.5, amb: 0.75 });
  faces.push({ pts: [...back].reverse(), normal: [0, 0, -1], color: C.drum, stroke: C.rim, sw: 3 });
  for (let k = 0; k < 8; k++) {
    const j = (k + 1) % 8;
    const m = rad(45 * k + 45 + a);
    const normal = [Math.cos(m), Math.sin(m), 0];
    faces.push({ pts: [front[k], front[j], back[j], back[k]], normal, color: C.drum, stroke: C.rim, sw: 2 });
    if (k === outlet) {
      // 出口: この側面のまん中の丸い穴（金のふち）。ドラムと一緒に回る
      const c = front[k].map((v, i) => (v + front[j][i] + back[k][i] + back[j][i]) / 4);
      const td = [-Math.sin(m), Math.cos(m), 0]; // 側面にそった向き
      const ring = (r, lift) =>
        Array.from({ length: 28 }, (_, i) => {
          const s = (i / 28) * Math.PI * 2;
          return [0, 1, 2].map((ax) => c[ax] + normal[ax] * lift + td[ax] * r * Math.cos(s) + (ax === 2 ? r * Math.sin(s) : 0));
        });
      faces.push({ pts: ring(13, 0.5), normal, color: C.rim, amb: 0.8, bias: 0.5 });
      faces.push({ pts: ring(9, 1), normal, fill: '#2a1608', bias: 0.6 });
    }
  }

  // ---- 取っ手（手前の脚の外側。ドラムと一緒に回る） ----
  if (crank) {
    const zc = legZ + legT + 4;
    const arm = rad(a + 125);
    const L = 64;
    const ex = L * Math.cos(arm);
    const ey = L * Math.sin(arm);
    const w = 5;
    const px = -Math.sin(arm) * w;
    const py = Math.cos(arm) * w;
    faces.push(...prism([[px, py], [ex + px, ey + py], [ex - px, ey - py], [-px, -py]], zc, zc + 6, C.crank, { bias: 200 }));
    // 握り（手前に突き出す棒）
    faces.push(...prism(octagon(7, 0).map(([x, y]) => [x + ex, y + ey]), zc + 6, zc + 46, C.grip, { bias: 210 }));
    // 軸のふた
    faces.push(...prism(octagon(11, 22.5), zc - 2, zc + 8, '#e2b54e', { bias: 220 }));
  }

  const drawn = faces.map((f) => faceSvg(view, f)).filter(Boolean);
  drawn.sort((p, q) => p.depth - q.depth);

  return drawn.map((d) => d.svg).join('');
}

function octagon(r, a) {
  return Array.from({ length: 8 }, (_, k) => {
    const t = rad(22.5 + 45 * k + a);
    return [r * Math.cos(t), r * Math.sin(t)];
  });
}

// ---- アプリの演出で使う位置 ----
const VIEW = makeView(YAW, PITCH);
// 3D の点 → SVG の点
export const project = (pt) => VIEW.p(pt).slice(0, 2);

// ドラムが角度 a のとき、出口の穴の中心から外へ lift だけ出た玉の中心（3D）
export function outletBall(a, lift = BALL_R + 1) {
  const m = rad(45 * OUTLET + 45 + a);
  const r = R * Math.cos(rad(22.5)) + lift;
  return [r * Math.cos(m), r * Math.sin(m), 0];
}
// 受け皿で止まった玉の中心（3D）
export const DISH_BALL = [DISH[0], FLOOR - 4 - BALL_R, DISH[1]];
// 取っ手の軸（手前の端）。指で回すときの角度はここから測る
export const AXLE = project([0, 0, LEG_Z + LEG_T + 8]);
