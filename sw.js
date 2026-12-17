// ネットなしでも開けるようにする（Service Worker）。
// ファイルを足したら SHELL にも足し、中身を変えて公開したら VERSION を上げる。
const VERSION = 'v9';
const CACHE = `nojima-${VERSION}`;
const FONT_CACHE = 'nojima-fonts';
const SHELL = ['./', './index.html', './style.css', './app.js', './logic.js', './fx.js', './phrases.js', './garapon3d.js', './deco/tsurunomaru.svg', './deco/ume.svg', './manifest.webmanifest', './icon-180.png', './icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== FONT_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') e.respondWith(fontFirst(req));
  else if (url.origin === self.location.origin) e.respondWith(networkFirst(req));
});

// フォント: 一度読んだものは保存して、次からは保存したものを使う
async function fontFirst(req) {
  const c = await caches.open(FONT_CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') c.put(req, res.clone());
  return res;
}

// アプリのファイル: つながっていれば最新を読み（3秒まで待つ）、だめなら保存してあるものを使う
async function networkFirst(req) {
  const c = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000))]);
    if (res.ok) c.put(req, res.clone());
    return res;
  } catch (e) {
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw e;
  }
}
