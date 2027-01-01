/* سيرفس وركر — نسخة 11
   اللعبة كلها في index.html، فالكاش القديم هو اللي كان بيخلّي النسخة القديمة شغالة.
   القاعدة هنا:
   1) المستند بيتجاب من الشبكة الأول دايمًا (no-store)، فلو في نت بتيجي أحدث نسخة.
   2) الكاش بيتخزن باسم بصمة محتوى الملف (SHA-256)، فأي تعديل بيعمل كاش جديد
      ويمسح اللي قبله. مفيش «نسخة محفوظة من أول تثبيت» بتفضل للأبد.
   3) الكاش مالوش لازمة غير وقت انقطاع النت.
*/
const SHELL_CACHE = "mq-shell-v11";
const SHELL = ["./manifest.webmanifest", "./icon-192.png", "./icon-512.png", "./apple-touch-icon.png"];
const DOC_PREFIX = "mq-doc-";
const DOC_KEY = "./index.html";

async function hashText(text) {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).slice(0, 10).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
  } catch (e) {
    /* لو المتصفح مش سامح بـ crypto.subtle: الطول على الأقل بيتغير مع التعديل */
    return "len" + text.length;
  }
}

self.addEventListener("install", function (e) {
  e.waitUntil((async function () {
    try {
      const c = await caches.open(SHELL_CACHE);
      await Promise.all(SHELL.map(function (u) { return c.add(u).catch(function () {}); }));
    } catch (e) {}
    try { await self.skipWaiting(); } catch (e) {}
  })());
});

self.addEventListener("activate", function (e) {
  e.waitUntil((async function () {
    try {
      const keys = await caches.keys();
      /* كواشي النسخ القديمة (mq-v9, mq-v10, …) بتتمسح */
      await Promise.all(keys.filter(function (k) {
        return k !== SHELL_CACHE && k.indexOf(DOC_PREFIX) !== 0;
      }).map(function (k) { return caches.delete(k); }));
    } catch (e) {}
    try { await self.clients.claim(); } catch (e) {}
  })());
});

self.addEventListener("message", function (e) {
  if (e.data === "skip-waiting") self.skipWaiting();
});

/* بنحفظ نسخة المستند تحت اسم بصمتها، وبعدها بنمسح أي نسخة تانية */
async function saveDoc(res) {
  const text = await res.clone().text();
  const name = DOC_PREFIX + (await hashText(text));
  const c = await caches.open(name);
  await c.put(DOC_KEY, new Response(text, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" }
  }));
  const keys = await caches.keys();
  await Promise.all(keys.filter(function (k) {
    return k.indexOf(DOC_PREFIX) === 0 && k !== name;
  }).map(function (k) { return caches.delete(k); }));
}

self.addEventListener("fetch", function (e) {
  const req = e.request;
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (er) { return; }
  if (url.origin !== location.origin) return;

  if (req.mode === "navigate") {
    e.respondWith((async function () {
      try {
        const res = await fetch(req, { cache: "no-store" });
        if (res && res.ok) { try { await saveDoc(res); } catch (er) {} }
        return res;
      } catch (er) {
        const hit = await caches.match(DOC_KEY);
        if (hit) return hit;
        return new Response("مفيش نت ومفيش نسخة محفوظة. افتح اللعبة وأنت متصل مرة واحدة.", {
          status: 503,
          headers: { "content-type": "text/plain; charset=utf-8" }
        });
      }
    })());
    return;
  }

  /* الأيقونات والمانيفست: من الكاش، والتحديث في الخلفية */
  e.respondWith((async function () {
    const hit = await caches.match(req, { cacheName: SHELL_CACHE });
    if (hit) return hit;
    const res = await fetch(req);
    if (res && res.ok) {
      try { const c = await caches.open(SHELL_CACHE); c.put(req, res.clone()).catch(function () {}); } catch (er) {}
    }
    return res;
  })());
});
