// 数の計算のテスト。npm test（または node --test test/）で動かす
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

const two = () => ({
  title: 'テスト',
  items: [
    { id: 'a', r: '1等', n: '', b: '金', total: 3, stock: 2, drum: 1, won: 0, other: 0 },
    { id: 'b', r: '参加賞', n: '', b: '白', total: 10, stock: 5, drum: 5, won: 0, other: 0 },
  ],
  pending: null,
});

test('最初の状態は全部が在庫で、ガラポンの中は空', () => {
  const s = L.defaultState();
  assert.equal(L.drumTotal(s), 0);
  assert.equal(L.stockTotal(s), 330);
  for (const it of s.items) assert.equal(L.gap(it), 0);
});

test('ガラポンの中の玉の順に選ぶ（実機と同じく残りの数に比例）', () => {
  const s = two();
  assert.equal(L.pickIndex(s.items, 0), 0);
  assert.equal(L.pickIndex(s.items, 1), 1);
  assert.equal(L.pickIndex(s.items, 5), 1);
  assert.equal(L.pickIndex(s.items, 6), -1);
});

test('ガラポンの中が0の景品は選ばれない', () => {
  const s = two();
  s.items[0].drum = 0;
  for (let r = 0; r < L.drumTotal(s); r++) assert.equal(L.pickIndex(s.items, r), 1);
});

test('randInt は範囲の外を出さず、かたよりを避けて引き直す', () => {
  const seq = [2 ** 32 - 1, 7];
  assert.equal(L.randInt(6, () => seq.shift()), 1);
  for (let i = 0; i < 1000; i++) {
    const r = L.randInt(330, () => Math.floor(Math.random() * 2 ** 32));
    assert.ok(r >= 0 && r < 330);
  }
});

test('当選するとガラポンの中が1減り、当選が1増え、元の状態は変えない', () => {
  const s = two();
  const t = L.applyDraw(s, 'a');
  assert.equal(t.items[0].drum, 0);
  assert.equal(t.items[0].won, 1);
  assert.deepEqual(t.pending, { id: 'a' });
  assert.equal(s.items[0].drum, 1);
  assert.equal(L.gap(t.items[0]), 0);
  assert.throws(() => L.applyDraw(t, 'a'));
  assert.equal(L.closeWin(t).pending, null);
});

test('今日入れる: 在庫からガラポンの中へ移す', () => {
  const r = L.putIn(two(), { a: 2, b: '3' });
  assert.deepEqual(r.errors, []);
  assert.equal(r.state.items[0].stock, 0);
  assert.equal(r.state.items[0].drum, 3);
  assert.equal(r.state.items[1].drum, 8);
  assert.equal(r.moved.length, 2);
});

test('今日入れる: 在庫より多いと何も変えない', () => {
  const s = two();
  const r = L.putIn(s, { a: 3, b: 1 });
  assert.equal(r.errors.length, 1);
  assert.equal(r.state, s);
  assert.equal(r.moved.length, 0);
});

test('ほかに使った: 在庫から先に引き、足りなければガラポンの中から', () => {
  const r = L.useOther(two(), 'a', 3);
  assert.equal(r.fromStock, 2);
  assert.equal(r.fromDrum, 1);
  assert.equal(r.state.items[0].stock, 0);
  assert.equal(r.state.items[0].drum, 0);
  assert.equal(r.state.items[0].other, 3);
  assert.equal(L.gap(r.state.items[0]), 0);
  assert.ok(L.useOther(two(), 'a', 4).error);
  assert.ok(L.useOther(two(), 'a', 0).error);
});

test('ずれ: 合計が全部の数と合わなければ差を返す', () => {
  const it = { total: 10, stock: 3, drum: 2, won: 1, other: 1 };
  assert.equal(L.gap(it), 3);
});

test('保存データをそろえる: 壊れた値は直し、使えないものは null', () => {
  assert.equal(L.normalize(null), null);
  assert.equal(L.normalize({ items: 'x' }), null);
  const s = L.normalize({
    items: [
      { id: 'a', r: ' 1等 ', n: ' テレビ ', b: '虹', total: '5', stock: -2, drum: 1.7 },
      { id: 'a', r: '', n: '', b: '銀', total: 1 },
      null,
    ],
    pending: { id: 'zz' },
  });
  assert.equal(s.title, L.TITLE);
  assert.equal(s.items.length, 2);
  assert.equal(s.items[0].r, '1等');
  assert.equal(s.items[0].n, 'テレビ');
  assert.equal(L.label(s.items[0]), '1等 テレビ');
  assert.equal(s.sub, L.SUB);
  assert.equal(s.items[0].b, '金');
  assert.equal(s.items[0].total, 5);
  assert.equal(s.items[0].stock, 0);
  assert.equal(s.items[0].drum, 1);
  assert.notEqual(s.items[1].id, 'a');
  assert.equal(s.items[1].r, '景品');
  assert.equal(L.label({ r: '', n: '商品券' }), '商品券');
  assert.equal(s.pending, null);
});

test('最初の状態にする: 全部を在庫に戻す', () => {
  const t = L.resetCounts(L.applyDraw(two(), 'b'));
  assert.equal(t.items[1].stock, 10);
  assert.equal(t.items[1].drum + t.items[1].won + t.items[1].other, 0);
  assert.equal(t.pending, null);
});

test('前の版の決まったタイトルは、新しいタイトルに入れかわる', () => {
  const old = L.normalize({ title: '抽選会', sub: '歳末大感謝祭', items: [] });
  assert.equal(old.title, L.TITLE);
  assert.equal(old.sub, L.SUB);
  // 自分で変えたタイトルはそのまま
  const mine = L.normalize({ title: '抽選会', sub: '年末セール', items: [] });
  assert.equal(mine.title, '抽選会');
  assert.equal(mine.sub, '年末セール');
});
