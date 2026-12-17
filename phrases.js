// 当選画面の景品名を、言葉の途中で折り返さないための区切り。白金祭の garaponpon（public/js/core.js）からそのまま写した

// 商品名を、改行してよい切れ目で区切る（当選画面で言葉の途中で折り返さないため）。
// 空白の前後と、文字の種類が変わるところ（カタカナ⇔漢字、ひらがな→カタカナ、英数字⇔かな など）で切る。
// ただし、送りがな（小さめ）・助詞（ネコの）・数字と単位（500円）・「ご招待券」「お茶」の「ご」「お」は切らない。
// 空白があるときは、書いた人が区切ったところなので空白でだけ切る（「美容｜ソープ」のように空白の間で切らない）。
// カタカナだけの長い言葉は切れ目がわからないので切らない（画面の側で文字を小さくして収める）
function charClass(ch) {
  if (/\s/.test(ch)) return 'S';
  if (/[ぁ-ゟ]/.test(ch)) return 'H';
  if (/[ァ-ヺヽ-ヿｦ-ﾟ]/.test(ch)) return 'K';
  if (/[一-鿿㐀-䶿々〆ヶ]/.test(ch)) return 'C';
  if (/[0-9０-９]/.test(ch)) return 'D';
  if (/[A-Za-zＡ-Ｚａ-ｚ'’\-.%+/]/.test(ch)) return 'L';
  if (/[〈《「『【（(［[]/.test(ch)) return 'O';
  if (/[〉》」』】）)］\]、。,&＆・!！?？]/.test(ch)) return 'P';
  // 「ー」「〜」などは前の文字の続き
  return null;
}

export function phrases(text) {
  const words = String(text).match(/\S+\s*/g) ?? [];
  if (words.length > 1) return words;
  const chars = [...String(text)];
  const cls = [];
  for (const ch of chars) cls.push(charClass(ch) ?? cls[cls.length - 1] ?? 'X');
  // 同じ種類が続く長さ（i から前へ／後ろへ）
  const runBack = (i) => {
    let n = 1;
    while (i - n >= 0 && cls[i - n] === cls[i]) n++;
    return n;
  };
  const runFwd = (i) => {
    let n = 1;
    while (i + n < cls.length && cls[i + n] === cls[i]) n++;
    return n;
  };
  const latin = (c) => c === 'L' || c === 'D';
  const canBreak = (i) => {
    const a = cls[i - 1];
    const b = cls[i];
    if (a === b || (latin(a) && latin(b))) return false;
    if (b === 'S' || b === 'P' || a === 'O') return false;
    if (a === 'S' || a === 'P' || b === 'O') return true;
    // カタカナ⇔漢字は、どちらも2文字以上のときだけ（「メモ帳」「森ビル」「肌ケア」は切らない）。
    // 漢字のあとの送りがなは漢字の続きとして数える（「マスク｜小さめ」は切る）
    if (a === 'K' && b === 'C') {
      let n = runFwd(i);
      while (cls[i + n] === 'H') n++;
      return runBack(i - 1) >= 2 && n >= 2;
    }
    if (a === 'C' && b === 'K') return runBack(i - 1) >= 2 && runFwd(i) >= 2;
    if (a === 'H' && b === 'K') return true;
    // ひらがな→漢字は、ひらがなが2文字以上で「お」「ご」で終わらず、漢字が2文字以上のときだけ（「とんでみ｜割引券」）
    if (a === 'H' && b === 'C') return runBack(i - 1) >= 2 && !/[おご]/.test(chars[i - 1]) && runFwd(i) >= 2;
    // 英数字のあと。数字のあとの漢字は単位なので切らない。1文字の英字（Tシャツ）も切らない
    if (latin(a)) return b !== 'C' ? runBack(i - 1) >= 2 : a === 'L' && runFwd(i) >= 2;
    // 英数字の前（パセラリゾート｜500円）
    if (latin(b)) return true;
    return false;
  };
  const out = [];
  let cur = '';
  for (let i = 0; i < chars.length; i++) {
    if (i > 0 && canBreak(i) && cur) {
      out.push(cur);
      cur = '';
    }
    cur += chars[i];
  }
  if (cur) out.push(cur);
  return out;
}
