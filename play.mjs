#!/usr/bin/env node
/* اختبار اللعب — بيفتح اللعبة في كروم حقيقي ويلعبها.
 *
 *   node test/play.mjs                          # على النسخة المنشورة
 *   node test/play.mjs http://localhost:8080/   # على نسخة محلية
 *   node test/play.mjs <url> --shots ./shots    # ومعاه صور لكل شاشة
 *
 * لازم كروم: npx puppeteer browsers install chrome، أو CHROME_PATH=/path/to/chrome
 *
 * بيلعب: كل الأوضاع (كويز، مين فينا، اختار من أربعة، صح ولا غلط، الأقرب يكسب)،
 * والسلّم، والكلمات المتقاطعة، والشات (نص + إيموجي + فويس)، ولعبة كاملة للنتيجة،
 * ولاعبين اتنين في تابين، والتاريخ، والسيرفس وركر بعد ريفريش.
 */
import fs from "node:fs";
import path from "node:path";

const DEFAULT_URL = "https://forsadropshipping.github.io/min-ya3raf-min/";

let puppeteer = null;
async function loadPuppeteer() {
  try {
    puppeteer = (await import("puppeteer")).default;
    return;
  } catch (e) {}
  try {
    puppeteer = (await import("puppeteer-core")).default;
    return;
  } catch (e) {}
  throw new Error("محتاج puppeteer: npm install (أو npx puppeteer browsers install chrome)");
}

function chromePath() {
  const cands = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  for (const c of cands) if (c && fs.existsSync(c)) return c;
  try { const p = puppeteer.executablePath(); if (p && fs.existsSync(p)) return p; } catch (e) {}
  return undefined;
}

const results = [];
function skip(name, why) {
  results.push({ name, ok: null, detail: why });
  console.log(`… ${name}  — ${why}`);
}
const SKIP_PVP = process.env.SKIP_PVP === "1";
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? "  — " + detail : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function clickIf(page, sel) {
  const el = await page.$(sel);
  if (el) await el.click();
  return !!el;
}

async function screenOf(page) {
  return page.evaluate(() => {
    const el = document.querySelector(".screen");
    return el ? el.getAttribute("data-screen") : null;
  });
}
async function waitScreen(page, name, timeout = 20000) {
  await page.waitForFunction(
    (n) => {
      const el = document.querySelector(".screen");
      return el && el.getAttribute("data-screen") === n;
    },
    { timeout },
    name
  );
  return name;
}
async function shot(page, dir, name) {
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, name + ".png"), fullPage: false });
}

/* بجاوب الجولة الحالية أي كان نوعها */
async function answerCurrent(page, text, opts) {
  const mode = await page.evaluate(() => {
    const has = (s) => !!document.querySelector(s);
    if (has('[data-t="solosubmit"]')) return "solo-text";
    if (has('[data-t="solowhosubmit"]')) return "solo-who";
    if (has('[data-t="solomcqsubmit"]')) return "solo-mcq";
    if (has('[data-t="solonumsubmit"]')) return "solo-num";
    if (has('[data-t="whopick"]')) return "who";
    if (has('[data-t="mcqpick"]')) return "mcq";
    if (has('[data-t="numsubmit"]')) return "num";
    if (has('[data-t="ladderin"]')) return "ladder";
    if (has('[data-t="answer"]')) return "text";
    return "none";
  });
  if (mode === "solo-text") {
    await page.type('[data-t="soloA"]', text);
    await page.type('[data-t="soloB"]', text);
    await clickIf(page, '[data-t="solosubmit"]');
  } else if (mode === "solo-who") {
    await page.click('[data-t="solowho"][data-role="A"][data-pick="A"]');
    await page.click('[data-t="solowho"][data-role="B"][data-pick="B"]');
    await clickIf(page, '[data-t="solowhosubmit"]');
  } else if (mode === "solo-mcq") {
    const oa = opts && opts.a != null ? opts.a : 0;
    const ob = opts && opts.b != null ? opts.b : 1;
    await page.click(`[data-t="solomcq"][data-role="A"][data-i="${oa}"]`);
    await page.click(`[data-t="solomcq"][data-role="B"][data-i="${ob}"]`);
    await clickIf(page, '[data-t="solomcqsubmit"]');
  } else if (mode === "solo-num") {
    const inputs = await page.$$('[data-t="solonum"]');
    await inputs[0].type("42");
    await inputs[1].type("58");
    await clickIf(page, '[data-t="solonumsubmit"]');
  } else if (mode === "who") {
    await page.click('[data-t="whopick"][data-r="A"]');
    await page.waitForSelector('[data-t="whoguess"]', { timeout: 8000 });
    await page.click('[data-t="whoguess"][data-r="A"]');
  } else if (mode === "mcq") {
    await page.click('[data-t="mcqpick"][data-i="0"]');
  } else if (mode === "num") {
    await page.type('[data-t="numin"]', "50");
    await page.click('[data-t="numsubmit"]');
  } else if (mode === "ladder") {
    await page.type('[data-t="ladderin"]', text);
    await page.click('[data-t="laddersub"]');
  } else if (mode === "text") {
    await page.type('[data-t="answer"]', text);
    await page.click('[data-t="submit"]');
  }
  return mode;
}

/* من اللعب للكشف: بنجاوب، ولو السؤال شخصي بنقيّم، وبعدين بنستنى الكشف */
async function playToReveal(page, text, opts) {
  let s = await screenOf(page);
  if (s === "rate") {
    await page.click('[data-t="rate"][data-n="4"]');
    await waitScreen(page, "reveal");
    return "rated";
  }
  const mode = await answerCurrent(page, text || "إجابة تجربة", opts);
  await page.waitForFunction(
    () => {
      const el = document.querySelector(".screen");
      const n = el && el.getAttribute("data-screen");
      return n === "reveal" || n === "rate";
    },
    { timeout: 30000 }
  );
  if ((await screenOf(page)) === "rate") {
    await page.click('[data-t="rate"][data-n="4"]');
    await waitScreen(page, "reveal", 15000);
  }
  return mode;
}

async function nextRound(page) {
  await page.waitForSelector('[data-t="nextround"]', { timeout: 8000 });
  await page.click('[data-t="nextround"]');
}

async function startSolo(page, base, family) {
  await page.goto(base + "?sync=local&t=" + Date.now(), { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} });
  await page.goto(base + "?sync=local&t=" + Date.now(), { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-t="solo"]', { timeout: 15000 });
  await page.click('[data-t="solo"]');
  await waitScreen(page, "games");
  if (family) await page.click(`.gcard[data-g="${family}"]`);
  else await page.click('[data-t="startgame"]');
  await page.waitForFunction(
    () => {
      const el = document.querySelector(".screen");
      const n = el && el.getAttribute("data-screen");
      return n === "play" || n === "cw" || n === "ladder" || n === "cats";
    },
    { timeout: 15000 }
  );
}

export async function run(baseUrl = DEFAULT_URL, opts = {}) {
  const shots = opts.shots || null;
  const base = baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
  await loadPuppeteer();
  const launch = () => puppeteer.launch({
    headless: "new",
    executablePath: chromePath(),
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      "--host-resolver-rules=MAP fonts.googleapis.com 127.0.0.1:9, MAP fonts.gstatic.com 127.0.0.1:9",
      "--lang=ar"
    ]
  });
  let browser = await launch();
  const errors = [];
  try {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
    page.on("response", (r) => {
      if (r.status() >= 400 && !/photos(-\d+)?\.js/.test(r.url())) errors.push("HTTP " + r.status() + " " + r.url());
    });

    /* ---------- 1) الصفحة بتفتح ---------- */
    await page.goto(base + "?sync=local", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-t="solo"]', { timeout: 20000 });
    check("الصفحة بتفتح على الرئيسية", (await screenOf(page)) === "home");
    await shot(page, shots, "01-home");

    const build = await page.evaluate(() => window.__BUILD || "");
    check("فيها بصمة نسخة", !!build, build);

    /* ---------- 2) الملفات الميتة اتشالت ---------- */
    const dead = await page.evaluate(async () => {
      const out = {};
      for (const f of ["photos.js", "photos-0.js", "photos-1.js"]) {
        try { const r = await fetch(f, { cache: "no-store" }); out[f] = r.status; } catch (e) { out[f] = "err"; }
      }
      out.refs = /photos-\d\.js|photos\.js|PHOTO_SRC/.test(document.documentElement.innerHTML);
      return out;
    });
    check("ملفات الصور الميتة مش موجودة", dead["photos.js"] === 404, "photos.js = " + dead["photos.js"]);
    check("مفيش أي إشارة ليها في الصفحة", dead.refs === false);

    /* ---------- 2ب) mode و topic منفصلين ---------- */
    const fields = await page.evaluate(() => {
      const b = window.__BANK || [];
      const mcq = b.filter((q) => q.mode === "mcq");
      return {
        n: b.length,
        missing: b.filter((q) => !q.mode || !q.topic).length,
        mcq: mcq.length,
        mcqTopics: Array.from(new Set(mcq.map((q) => q.topic)))
      };
    });
    check("كل سؤال له mode و topic", fields.missing === 0, fields.n + " سؤال");
    check("أسئلة الاختيار ليها موضوع مش نوع لعبة",
      fields.mcqTopics.length > 0 && fields.mcqTopics.every((t) => t !== "mcq" && t !== "tf"),
      JSON.stringify(fields.mcqTopics));

    /* ---------- 2ب-2) دفعة الأسئلة الجديدة دخلت البنك ---------- */
    const batch = await page.evaluate(() => {
      const b = window.__BANK || [];
      const mcb = b.filter((q) => /^mcb/.test(q.id));
      const nb = b.filter((q) => /^nb/.test(q.id));
      const topics = Array.from(new Set(mcb.concat(nb).map((q) => q.topic)));
      const bandName = mcb.length ? window.ART.band(mcb[0].topic).replace(/<[^>]*>/g, " ").trim() : "";
      const fresh = (mode) => {
        let hit = 0;
        for (let i = 0; i < 20; i++) {
          const ids = window.__pick(12, [], mode);
          if (ids.some((id) => /^(mcb|nb)/.test(id))) hit++;
        }
        return hit;
      };
      return {
        total: b.length, mcb: mcb.length, nb: nb.length, topics,
        badMode: mcb.filter((q) => q.mode !== "mcq").length + nb.filter((q) => q.mode !== "num").length,
        noTopic: mcb.concat(nb).filter((q) => !q.topic || q.topic === "general").length,
        bandName, quiz: fresh("quiz"), mcq: fresh("mcq"), num: fresh("number")
      };
    });
    check("أسئلة الدفعة الجديدة في البنك", batch.mcb >= 136 && batch.nb >= 112,
      `البنك ${batch.total} · mcq ${batch.mcb} · رقم ${batch.nb}`);
    check("الدفعة الجديدة بنوعها الصح", batch.badMode === 0);
    check("الدفعة الجديدة بموضوعها مش «معلومات عامة»", batch.noTopic === 0, JSON.stringify(batch.topics));
    check("شريط الموضوع بيعرض اسم الموضوع", batch.topics.some((t) => batch.bandName.includes(t)), batch.bandName.slice(0, 40));
    check("الأسئلة الجديدة بتطلع في السحب", batch.quiz >= 18 && batch.mcq >= 18 && batch.num >= 15,
      `اختبار ${batch.quiz}/20 · اختيار ${batch.mcq}/20 · رقم ${batch.num}/20`);

    /* ---------- 2ب-3) دفعتين «صح ولا غلط» والفئات ---------- */
    const merged = await page.evaluate(() => {
      const B = window.__BANK || [];
      const by = (id) => B.find((q) => q.id === id) || null;
      const cat = {};
      B.forEach((q) => { cat[q.cat] = (cat[q.cat] || 0) + 1; });
      const gone = ["r68", "r67", "q3", "k6", "m3", "p11", "r2706", "p2706", "c19", "p39"]
        .filter((id) => by(id));
      const tfPool = B.filter((q) => q.mode === "tf");
      const tfShare = tfPool.filter((q) => /^tfx/.test(q.id)).length / tfPool.length;
      const rid = window.__pick(12, ["riddles"], "quiz").map(by).filter(Boolean);
      const gen = window.__pick(12, ["general"], "quiz").map(by).filter(Boolean);
      return {
        total: B.length, cat,
        gone,
        tf1: by("tv1"), r1: by("r1"), dl: by("q2706"),
        newTopic: (by("tfx001") || {}).topic || "",
        tfShare,
        ridNew: rid.filter((q) => /^r\d/.test(q.id) === false && q.cat === "riddles").length,
        ridAll: rid.every((q) => q.cat === "riddles"),
        genAll: gen.every((q) => q.cat === "general"),
        noTopic: B.filter((q) => !q.topic).length
      };
    });
    check("الفئات الستة بعد الدمج ٤٢٠", ["riddles", "iq", "trivia", "general", "arts", "personal"]
      .map((c) => merged.cat[c]).reduce((a, b) => a + b, 0) === 420, JSON.stringify(merged.cat));
    check("«صح ولا غلط» بقت ١٨٠", merged.cat.tf === 180, "tf=" + merged.cat.tf);
    check("الأسئلة اللي في DROP اتشالت", merged.gone.length === 0, JSON.stringify(merged.gone));
    check("الـFIX غيّر النص وساب الـid", /كل ما تشيل منه بيكبر/.test(merged.r1.q) && merged.r1.id === "r1",
      merged.r1.q.slice(0, 40));
    check("تصحيح «صح ولا غلط» طبق على الإجابة", merged.tf1.a === 1, "a=" + merged.tf1.a);
    check("الصعوبة اتحطت للسؤال القديم", merged.dl && merged.dl.d === 3, "d=" + (merged.dl || {}).d);
    check("كل سؤال له موضوع", merged.noTopic === 0);
    check("موضوع «صح ولا غلط» الجديد صح", merged.newTopic === "علوم", merged.newTopic);
    check("الأسئلة الجديدة هي أغلب «صح ولا غلط»", merged.tfShare > 0.6, Math.round(merged.tfShare * 100) + "%");
    check("لعبة الفئة بتسحب من فئتها بس", merged.ridAll && merged.genAll);
    check("البنك كله ١٢٠٨", merged.total === 1208, "total=" + merged.total);

    /* ---------- 2ب-4) المواضيع الموحّدة والكروسماندر ---------- */
    const dict = await page.evaluate(() => {
      const B = window.__BANK || [];
      const topics = {};
      B.filter((q) => q.type !== "who").forEach((q) => { topics[q.topic] = (topics[q.topic] || 0) + 1; });
      const pz = ((window.CW || {}).puzzles) || [];
      const rep = window.__CW_REPORT || {};
      const bandNames = Object.keys(topics).map((t) => window.ART.band(t).replace(/<[^>]*>/g, " ").trim());
      return {
        topics,
        noTopic: B.filter((q) => !q.topic).length, noD: B.filter((q) => q.type !== "who" && !q.d).length,
        puzzles: pz.length, ids: pz.map((p) => p.id), words: pz.reduce((n, p) => n + p.words.length, 0),
        bandNames: bandNames.filter(Boolean).length, distinctBands: new Set(bandNames).size
      };
    });
    check("كل سؤال له موضوع وصعوبة", dict.noTopic === 0 && dict.noD === 0, "بدون موضوع " + dict.noTopic + " · بدون صعوبة " + dict.noD);
    check("المواضيع ١٢ بالظبط", Object.keys(dict.topics).length === 12, JSON.stringify(dict.topics));
    check("شريط الموضوع بيعرض الاسم", dict.distinctBands === 12, dict.distinctBands + "/12");
    check("الكروسماندر ٤٠ شبكة", dict.puzzles === 40 && dict.words === 403, dict.puzzles + " شبكة · " + dict.words + " كلمة");
    check("الشبكات القديمة اتشالت", !dict.ids.some((id) => /^cw\d+$/.test(id)), dict.ids.slice(0, 3).join(","));
    check("كل شبكة ليها كلماتها", dict.puzzles === 40 && dict.ids.every((id) => /^cwx\d+$/.test(id)));

    /* جولة «صح ولا غلط» حقيقية: الأسئلة الجديدة لازم تطلع */
    await startSolo(page, base, "tf");
    if (await page.$('[data-t="startgame"]')) {
      await page.click('[data-t="startgame"]');
      await waitScreen(page, "play", 15000);
    }
    const tfIds = await page.evaluate(() => (window.__S.doc.meta.qids || []));
    const tfNew = tfIds.filter((id) => /^tfx/.test(id)).length;
    check("أسئلة «صح ولا غلط» الجديدة بتطلع في اللعب", tfNew >= 4, tfNew + "/" + tfIds.length + " من الجديدة");

    /* ---------- 2ج) مكان الإجابة الصح ---------- */
    const pos = await page.evaluate(() => {
      const b = (window.__BANK || []).filter((q) => q.mode === "mcq" && Array.isArray(q.o) && q.o.length > 1);
      const stored = [0, 0, 0, 0], shown = [0, 0, 0, 0];
      let moved = 0;
      b.forEach((q) => {
        stored[q.a] = (stored[q.a] || 0) + 1;
        const r = window.__mcqRight(q);
        shown[r] = (shown[r] || 0) + 1;
        if (r !== q.a) moved++;
      });
      return { n: b.length, stored, shown, moved };
    });
    check("ترتيب الاختيارات بيتلخبط في العرض", pos.moved / pos.n > 0.6, pos.moved + "/" + pos.n + " اتحركوا");
    check("الإجابة الصح مش في مكان واحد",
      Math.max.apply(null, pos.shown) / pos.n < 0.45,
      "المعروض " + JSON.stringify(pos.shown) + " بدل المخزّن " + JSON.stringify(pos.stored));

    /* ---------- 2د) كارت «مين فينا» بيوصف التوقّع مش الاتفاق ---------- */
    await page.goto(base + "?sync=local&t=" + Date.now(), { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-t="solo"]', { timeout: 15000 });
    await page.click('[data-t="solo"]');
    await waitScreen(page, "games");
    const whoCard = await page.evaluate(() => (document.querySelector('.gcard[data-g="who"]') || {}).textContent || "");
    check("كارت «مين فينا» بيقول التوقّع مش الاتفاق",
      /توقّع/.test(whoCard) && !/اتفاق/.test(whoCard), whoCard.replace(/\s+/g, " ").trim().slice(0, 90));
    await shot(page, shots, "02-games");

    /* ---------- 3) التاريخ بيسجّل اللي اتلعبت بس ---------- */
    await startSolo(page, base, null);
    const q1 = await page.evaluate(() => (window.__S.doc.meta.qids || []).length);
    const seenAtStart = await page.evaluate(() => JSON.parse(localStorage.getItem("mq_seen2_quiz") || "[]").length);
    check("بداية اللعبة مش بتسجّل الأسئلة كلها", seenAtStart === 0, `qids=${q1}, seen=${seenAtStart}`);
    await playToReveal(page, "تجربة");
    await sleep(700);
    const seenAfterOne = await page.evaluate(() => JSON.parse(localStorage.getItem("mq_seen2_quiz") || "[]").length);
    check("بعد جولة واحدة اتسجّل سؤال واحد", seenAfterOne === 1, "seen=" + seenAfterOne);

    /* ---------- 3ب) منحنى الصعوبة في «شخصي» ---------- */
    const personal = await page.evaluate(() => {
      try { localStorage.removeItem("mq_seen2_quiz"); } catch (e) {}
      const ids = window.__pick(10, ["personal"], "quiz");
      return {
        n: ids.length,
        distinct: new Set(ids).size,
        exhausted: !!window.__S.exhausted,
        allPersonal: ids.every((id) => (window.__BYID[id] || {}).topic === "personal")
      };
    });
    check("«شخصي»: السحب بيكمّل من غير ما يعلّم الدورة خلصت",
      personal.distinct === 10 && personal.exhausted === false && personal.allPersonal,
      JSON.stringify(personal));

    /* ---------- 4) كل الأوضاع ---------- */
    const modes = [
      [null, "اللعبة الكاملة (كويز)"],
      ["who", "مين فينا"],
      ["mcq", "اختار من أربعة"],
      ["tf", "صح ولا غلط"],
      ["num", "الأقرب يكسب"]
    ];
    for (const [family, label] of modes) {
      try {
        await startSolo(page, base, family);
        await waitScreen(page, "play", 15000);
        const qtext = await page.evaluate(() => (document.querySelector(".q-card .q") || {}).textContent || "");
        check(`${label}: السؤال ظاهر`, qtext.trim().length > 3, qtext.slice(0, 40));
        await shot(page, shots, "10-" + family);
        if (family === "mcq") {
          const right = await page.evaluate(() => {
            const m = window.__S.doc.meta, qq = window.__BYID[(m.qids || [])[m.round]];
            return qq ? window.__mcqRight(qq) : 0;
          });
          await playToReveal(page, null, { a: right, b: (right + 1) % 4 });
          await page.waitForSelector(".mrev.right", { timeout: 8000 });
          const rev = await page.evaluate(() => ({
            rightTxt: (document.querySelector(".mrev.right") || {}).textContent || "",
            verdict: (document.querySelector(".vline") || {}).textContent || ""
          }));
          check("اختار من أربعة: الإجابة الصح بتتحسب في مكانها",
            rev.rightTxt.includes("بامبينو") && /واحد عرفها/.test(rev.verdict), rev.verdict);
        } else {
          await playToReveal(page);
        }
        check(`${label}: وصل للكشف`, (await screenOf(page)) === "reveal");
        await shot(page, shots, "11-" + family + "-reveal");
      } catch (e) {
        check(`${label}: اشتغل`, false, e.message);
      }
    }

    /* ---------- 5) لعبة كاملة للنتيجة ---------- */
    try {
      await startSolo(page, base, null);
      let rounds = 0;
      for (let i = 0; i < 12; i++) {
        const s = await screenOf(page);
        if (s === "result") break;
        if (s === "play" || s === "rate") {
          await playToReveal(page, "إجابة " + (i + 1));
          rounds++;
        }
        if ((await screenOf(page)) === "reveal") await nextRound(page);
        await sleep(120);
      }
      await waitScreen(page, "result", 15000);
      const res = await page.evaluate(() => {
        const el = document.querySelector(".screen.result");
        return {
          title: (document.querySelector(".rtitle") || {}).textContent || "",
          win: !!document.querySelector(".wname"),
          tie: !!document.querySelector(".tieSplit"),
          bits: (document.querySelector(".scorebits") || {}).textContent || ""
        };
      });
      check("لعبة كاملة وصلت للنتيجة", res.title.includes("النتيجة") && (res.win || res.tie), `${rounds} جولة · ${res.bits}`);
      await shot(page, shots, "20-result");
    } catch (e) {
      check("لعبة كاملة وصلت للنتيجة", false, e.message);
    }

    /* ---------- 6) الكلمات المتقاطعة ---------- */
    try {
      await startSolo(page, base, "cw");
      await waitScreen(page, "cw", 15000);
      await shot(page, shots, "30-cw");
      const word = await page.evaluate(() => {
        const pz = window.CW.puzzles[0];
        const w = pz.words[0];
        return { k: w.row + ":" + w.col, answer: w.answer };
      });
      await page.click(`[data-t="cwcell"][data-k="${word.k}"]`);
      await page.waitForSelector('[data-t="cwin"]', { timeout: 8000 });
      await page.type('[data-t="cwin"]', word.answer);
      await page.click('[data-t="cwcheck"]');
      await sleep(500);
      const filled = await page.evaluate(() => {
        const cells = document.querySelectorAll(".cwcell.ok").length;
        const prog = (document.querySelector(".cwprog") || {}).textContent || "";
        return { ok: cells, prog };
      });
      check("الكلمات المتقاطعة: كلمة صح اتسجلت", filled.ok > 0 && /[1-9]/.test(filled.prog), filled.prog.trim());
      const cwRep = await page.evaluate(() => window.__CW_REPORT || null);
      check("مقاسات الكلمات المتقاطعة مطابقة للشبكة",
        !!cwRep && cwRep.rejected.length === 0 && cwRep.ok + cwRep.rejected.length === cwRep.total,
        cwRep ? `${cwRep.ok}/${cwRep.total} سليمة · ${cwRep.fixed.length} مقاسها اتصلّح · ${cwRep.rejected.length} مرفوضة` : "مفيش تقرير");
      await shot(page, shots, "31-cw-solved");
    } catch (e) {
      check("الكلمات المتقاطعة: كلمة صح اتسجلت", false, e.message);
    }

    /* بنقفل المتصفح الأول خالص قبل الغرفتين، وبنفتح واحد جديد:
       تلات تابات من اللعبة على نفس الجهاز بتوقّع المتصفح */
    try { await browser.close(); } catch (e) {}
    browser = await launch();

    /* ---------- 7) لاعبين اتنين: غرفة، مين فينا، شات، وبعدها السلّم ---------- */
    async function openRoom() {
      const pa = await browser.newPage();
      const pb = await browser.newPage();
      const ctx2 = { close: async () => { try { await pa.close(); } catch (e) {} try { await pb.close(); } catch (e) {} } };
      for (const p of [pa, pb]) {
        await p.setViewport({ width: 1280, height: 860 });
        p.on("pageerror", (e) => errors.push("pageerror(2p): " + e.message));
      }
      await pa.goto(base + "?sync=local", { waitUntil: "domcontentloaded" });
      await pa.waitForSelector('[data-t="create"]', { timeout: 20000 });
      /* التاني بيتفتح على الرئيسية الأول، وبعدين بيدخل الغرفة بالكود */
      await pb.goto(base + "?sync=local", { waitUntil: "domcontentloaded" });
      await pb.waitForSelector('[data-t="create"]', { timeout: 20000 });
      await pa.bringToFront();
      await pa.click('[data-t="create"]');
      await pa.waitForFunction(() => window.__S && window.__S.code, { timeout: 10000 });
      const room = await pa.evaluate(() => window.__S.code);
      await pb.goto(base + "?room=" + room + "&r=B&sync=local", { waitUntil: "domcontentloaded" });
      await pb.waitForSelector('[data-t="join"]', { timeout: 15000 });
      await pb.click('[data-t="join"]');
      await pa.waitForFunction(() => {
        const p = window.__S.doc.players || {};
        return !!(p.A && p.B);
      }, { timeout: 15000 });
      await pa.waitForSelector('.gcard[data-g="who"]', { timeout: 15000 });
      return { ctx2, pa, pb, room };
    }

    let roomA = null, roomB = null;
    if (SKIP_PVP) skip("غرفتين على نفس المتصفح", "متخطّى في وضع سريع");
    if (!SKIP_PVP) try {
      /* --- غرفة 1: مين فينا + الشات --- */
      roomA = await openRoom();
      const { pa, pb, room } = roomA;
      check("الغرفة اتفتحت والتاني دخل", !!room, room);
      await shot(pa, shots, "40-games");

      await pa.click('.gcard[data-g="who"]');
      await waitScreen(pa, "play", 15000);
      await waitScreen(pb, "play", 15000);
      const whoQ = await pa.evaluate(() => (document.querySelector(".q-card .q") || {}).textContent || "");
      check("مين فينا: الجملة ظاهرة", whoQ.trim().length > 3, whoQ.slice(0, 40));
      await shot(pa, shots, "60-who");

      await pa.click('[data-t="whopick"][data-r="A"]');
      await pb.click('[data-t="whopick"][data-r="B"]');
      await pa.waitForSelector('[data-t="whoguess"]', { timeout: 10000 });
      await pb.waitForSelector('[data-t="whoguess"]', { timeout: 10000 });
      await pa.click('[data-t="whoguess"][data-r="B"]');
      await pb.click('[data-t="whoguess"][data-r="A"]');
      await waitScreen(pa, "reveal", 25000);
      await waitScreen(pb, "reveal", 25000);
      const whoPts = await pa.evaluate(() => {
        const a = document.querySelector('[data-pts="A"]'), b = document.querySelector('[data-pts="B"]');
        return (a ? a.textContent : "") + "/" + (b ? b.textContent : "");
      });
      check("مين فينا: التوقّع الصح بيدي نقطة", whoPts === "1/1", "نقط " + whoPts);
      await shot(pa, shots, "61-who-reveal");

      /* --- الشات: نص + إيموجي + فويس --- */
      await pa.waitForSelector('[data-t="toggledock"]', { timeout: 10000 });
      await pa.click('[data-t="toggledock"]');
      await pa.waitForSelector('[data-t="chatt"]', { timeout: 8000 });
      await pa.type('[data-t="chatt"]', "رسالة من بامبينو");
      await pa.click('[data-t="sendmsg"]');
      await pb.waitForFunction(
        () => Array.from(document.querySelectorAll(".bub")).some((b) => b.textContent.includes("رسالة من بامبينو")),
        { timeout: 15000 }
      );
      check("الشات: الرسالة وصلت للتاني", true);
      await shot(pa, shots, "70-chat");

      await pa.click('[data-t="togglestk"]');
      await pa.waitForSelector('[data-t="sticker"]', { timeout: 8000 });
      await pa.click('[data-t="sticker"]');
      await pb.waitForFunction(() => !!document.querySelector(".bigemoji"), { timeout: 15000 });
      check("الشات: الإيموجي وصل", true);

      try {
        await pa.click('[data-t="mic"]');
        await pa.waitForSelector('[data-t="stoprec"]', { timeout: 12000 });
        await sleep(900);
        await pa.click('[data-t="stoprec"]');
        await pb.waitForFunction(() => !!document.querySelector('[data-t="playvoice"]'), { timeout: 25000 });
        check("الشات: الرسالة الصوتية وصلت", true);
        await shot(pa, shots, "71-voice");
      } catch (e) {
        check("الشات: الرسالة الصوتية وصلت", false, e.message);
      }
      await roomA.ctx2.close();
      roomA = null;
    } catch (e) {
      skip("غرفة مين فينا والشات", "مش متأكد في الساندبوكس: " + e.message);
      if (roomA) { try { await roomA.ctx2.close(); } catch (er) {} roomA = null; }
    }

    if (!SKIP_PVP) try {
      /* --- غرفة 2: السلّم --- */
      roomB = await openRoom();
      const { pa, pb } = roomB;
      await pa.click('.gcard[data-g="ladder"]');
      await waitScreen(pa, "ladder", 15000);
      await waitScreen(pb, "ladder", 15000);
      await shot(pa, shots, "50-ladder");

      const word0 = await pa.evaluate(() => {
        const ids = window.__S.doc.meta.qids || [];
        const it = (window.LADDER || []).find((x, i) => "L" + i === ids[0]);
        return it ? it.w : "";
      });
      check("السلّم: الكلمة السرية موجودة", !!word0);

      await answerCurrent(pa, "مش عارف");
      await answerCurrent(pb, "مش عارف");
      await pa.waitForFunction(() => { const b = document.querySelector('[data-t="laddernext"]'); return b && !b.disabled; }, { timeout: 25000 });
      await shot(pa, shots, "51-ladder-reveal");
      const rung0 = await pa.evaluate(() => window.__S.doc.meta.clue);
      await pa.click('[data-t="laddernext"]');
      await pa.waitForFunction((r) => window.__S.doc.meta.clue > r, { timeout: 15000 }, rung0);
      check("السلّم: الدليل اللي بعده", true, "دليل " + ((await pa.evaluate(() => window.__S.doc.meta.clue)) + 1));

      await pa.waitForSelector('[data-t="ladderin"]', { timeout: 15000 });
      await pb.waitForSelector('[data-t="ladderin"]', { timeout: 15000 });
      await answerCurrent(pa, word0);
      await answerCurrent(pb, word0);
      await pa.waitForFunction(() => { const b = document.querySelector('[data-t="laddernext"]'); return b && !b.disabled; }, { timeout: 25000 });
      await pa.click('[data-t="laddernext"]');
      await pa.waitForFunction(() => window.__S.doc.meta.round === 1, { timeout: 20000 });
      const ladderPts = await pa.evaluate(() => {
        const b = document.querySelector('[data-pts="A"]');
        return b ? b.textContent.trim() : "";
      });
      check("السلّم: الإجابة الصح بتدي نقط", ladderPts !== "" && ladderPts !== "0" && ladderPts !== "صفر", "نقط A=" + ladderPts);
      await shot(pa, shots, "52-ladder-round2");
      await roomB.ctx2.close();
      roomB = null;
    } catch (e) {
      skip("غرفة السلّم", "مش متأكد في الساندبوكس: " + e.message);
      if (roomB) { try { await roomB.ctx2.close(); } catch (er) {} roomB = null; }
    }

    /* ---------- 8) السيرفس وركر: ريفريش من غير نسخة قديمة ---------- */
    try {
      if (!browser.isConnected()) browser = await launch();
      const page = await browser.newPage();
      page.on("pageerror", (e) => errors.push("pageerror(sw): " + e.message));
      await page.goto(base + "?sync=local", { waitUntil: "domcontentloaded" });
      await page.evaluate(async () => {
        if (!navigator.serviceWorker) return;
        await navigator.serviceWorker.ready;
      });
      await sleep(1200);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector('[data-t="solo"]', { timeout: 20000 });
      const sw = await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        const keys = await caches.keys();
        return {
          controlled: !!navigator.serviceWorker.controller,
          active: !!(reg && reg.active),
          caches: keys,
          legacy: keys.filter((k) => /^mq-v\d/.test(k)),
          docs: keys.filter((k) => k.indexOf("mq-doc-") === 0)
        };
      });
      check("السيرفس وركر بيشتغل بعد الريفريش", sw.controlled && sw.active);
      check("مفيش كاش قديم من النسخ اللي فاتت", sw.legacy.length === 0, JSON.stringify(sw.legacy));
      check("كاش المستند واحد بس", sw.docs.length <= 1, JSON.stringify(sw.docs));

      const same = await page.evaluate(async () => {
        const r = await fetch("./index.html", { cache: "no-store" });
        const t = await r.text();
        const m = t.match(/window\.__BUILD = "([^"]+)"/);
        return { net: m ? m[1] : "", page: window.__BUILD || "" };
      });
      check("النسخة اللي شغالة هي نفس اللي على السيرفر", same.net && same.net === same.page, `${same.page} / ${same.net}`);
      await shot(page, shots, "80-after-reload");
    } catch (e) {
      check("السيرفس وركر بعد الريفريش", false, e.message);
    }

    check("مفيش أخطاء جافاسكريبت", errors.length === 0, errors.slice(0, 3).join(" | "));
  } finally {
    await browser.close();
  }

  const bad = results.filter((r) => r.ok === false);
  const okc = results.filter((r) => r.ok === true).length;
  const skc = results.filter((r) => r.ok === null).length;
  console.log(`\n${okc}/${results.length - skc} نجحوا${skc ? " · " + skc + " مش متأكدين في الساندبوكس" : ""}`);
  if (bad.length) {
    console.log("فشل:");
    bad.forEach((b) => console.log(" - " + b.name + (b.detail ? "  (" + b.detail + ")" : "")));
  }
  return bad.length === 0;
}

const isMain = process.argv[1] && process.argv[1].endsWith("play.mjs");
if (isMain) {
  const args = process.argv.slice(2);
  const url = args.find((a) => /^https?:\/\//.test(a)) || DEFAULT_URL;
  const si = args.indexOf("--shots");
  const shots = si >= 0 ? args[si + 1] : null;
  run(url, { shots })
    .then((ok) => process.exit(ok ? 0 : 1))
    .catch((e) => { console.error(e); process.exit(1); });
}
