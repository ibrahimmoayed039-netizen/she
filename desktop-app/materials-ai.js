// ---------- اقتراح المواد المتوقعة بالتشابه (BGE-M3 عبر Ollama) ----------
// لا يقرر شيئاً ولا يغيّر أي بيانات: يقرأ الشكاوى السابقة التي كتب الكادر مواد لها (الحقل materials)
// ويجد الأقرب معنىً للشكوى المطلوبة، ثم يجمع موادها ويحسب تكرار كل مادة. النتيجة اقتراح يعرضه البرنامج فقط.
// الحاجة: ollama pull bge-m3   (الاسم قابل للتغيير من الإعدادات: embedModel)
const fs = require('fs');
const path = require('path');

const K = 8;            // عدد الأعمال المشابهة المعتمدة
const MIN_SIM = 0.5;    // أدنى تشابه مقبول (جيب التمام)
const MAX_CORPUS = 1500; // أحدث أعمال بمواد تُفهرس
const BATCH = 16;

module.exports = function init({ ipcMain, store, app, log, getList }) {
  const file = () => path.join(app.getPath('userData'), 'shakawi-embeddings.json');
  let cache = null, saveTimer = null, lock = Promise.resolve();

  const base = () => (store.get('ollamaUrl') || 'http://localhost:11434').replace(/\/+$/, '');
  const model = () => (store.get('embedModel') || 'bge-m3').trim() || 'bge-m3';

  function load() {
    if (cache) return cache;
    cache = { model: model(), items: {} };
    try {
      const j = JSON.parse(fs.readFileSync(file(), 'utf8'));
      if (j && j.model === model() && j.items) cache = j;
    } catch (e) { /* ملف جديد */ }
    return cache;
  }
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { const t = file() + '.tmp'; fs.writeFileSync(t, JSON.stringify(cache)); fs.renameSync(t, file()); }
      catch (e) { log('تعذّر حفظ فهرس التشابه: ' + e.message); }
    }, 3000);
  }

  // ---- تطبيع النص العربي ----
  const norm = (s) => String(s || '').toLowerCase().replace(/[\u064B-\u0652ـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const hash = (s) => { let x = 5381; for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0; return String(x); };
  const textOf = (c) => [c.title, c.aiSummary, String(c.text || '').slice(0, 500), String(c.voiceText || '').slice(0, 300)]
    .map((s) => String(s || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' . ');

  // ---- متجهات مضغوطة (int8) ----
  const pack = (v) => { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; const a = new Int8Array(v.length); for (let i = 0; i < v.length; i++) a[i] = Math.round((v[i] / n) * 127); return Buffer.from(a.buffer).toString('base64'); };
  const unpack = (b64) => { const buf = Buffer.from(b64, 'base64'); const a = new Int8Array(buf.buffer, buf.byteOffset, buf.length); const f = new Float32Array(a.length); let n = 0; for (let i = 0; i < a.length; i++) { f[i] = a[i]; n += f[i] * f[i]; } n = Math.sqrt(n) || 1; for (let i = 0; i < f.length; i++) f[i] /= n; return f; };
  const dot = (a, b) => { let s = 0; const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) s += a[i] * b[i]; return s; };

  async function embedBatch(texts) {
    const res = await fetch(base() + '/api/embed', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: model(), input: texts, keep_alive: '30m' }),
      signal: AbortSignal.timeout(180000),
    });
    if (!res.ok) {
      const t = (await res.text()).slice(0, 200);
      if (res.status === 404 || /not found/i.test(t)) throw new Error('نموذج التشابه «' + model() + '» غير مثبت. نفّذ في موجه الأوامر: ollama pull ' + model());
      throw new Error('محرك التشابه ' + res.status + ': ' + t);
    }
    const out = await res.json();
    if (!Array.isArray(out.embeddings) || out.embeddings.length !== texts.length) throw new Error('رد غير متوقع من محرك التشابه');
    return out.embeddings;
  }

  // يضمن وجود متجه لكل شكوى في القائمة (يحسب الناقص فقط)
  async function ensure(cs) {
    const c0 = load();
    const need = [];
    cs.forEach((c) => { const t = textOf(c); if (!t) return; const h = hash(t); const it = c0.items[c.id]; if (!it || it.h !== h) need.push({ id: c.id, t, h }); });
    for (let i = 0; i < need.length; i += BATCH) {
      const part = need.slice(i, i + BATCH);
      let vecs;
      try { vecs = await embedBatch(part.map((p) => p.t)); }
      catch (e) { if (e.name === 'TimeoutError' || /fetch failed/i.test(e.message)) throw new Error('تعذّر الاتصال بمحرك التشابه (Ollama). تأكد أنه يعمل: ' + base()); throw e; }
      part.forEach((p, j) => { c0.items[p.id] = { h: p.h, v: pack(vecs[j]) }; });
    }
    if (need.length) save();
  }
  const withLock = (fn) => { const run = lock.then(fn, fn); lock = run.catch(() => { }); return run; };

  // ---- تفكيك نص المواد إلى عناصر ----
  const UNITS = /\b(متر|م|سم|ملم|مم|انج|انش|بوصه|قطعه|قطع|عدد|كيس|اكياس|كيلو|كغم|لتر|حبه|حبات|لفه|رول|علبه)\b/g;
  const splitMat = (t) => String(t || '').split(/[،,؛;\n\r+\/|]+|\s-\s|\sو\s/).map((s) => s.trim()).filter(Boolean);
  const keyOf = (raw) => norm(raw).replace(/[0-9]+([.,][0-9]+)?/g, ' ').replace(UNITS, ' ').replace(/[^\u0621-\u064Aa-z\s]/g, ' ').replace(/\s+/g, ' ').trim();

  function suggestFor(target, corpus, vecOf) {
    const tv = vecOf(target.id);
    if (!tv) return { cases: [], items: [] };
    const scored = [];
    corpus.forEach((c) => { const v = vecOf(c.id); if (v) scored.push({ c, sim: dot(tv, v) }); });
    scored.sort((a, b) => b.sim - a.sim);
    const top = scored.filter((s) => s.sim >= MIN_SIM).slice(0, K);
    const agg = new Map();
    top.forEach(({ c, sim }) => {
      const seen = new Set();
      splitMat(c.materials).forEach((raw) => {
        const k = keyOf(raw);
        if (k.length < 2 || seen.has(k)) return;
        seen.add(k);
        if (!agg.has(k)) agg.set(k, { key: k, count: 0, w: 0, raws: new Map() });
        const a = agg.get(k); a.count++; a.w += sim; a.raws.set(raw, (a.raws.get(raw) || 0) + 1);
      });
    });
    const items = [...agg.values()].sort((a, b) => b.count - a.count || b.w - a.w).map((a) => {
      const variants = [...a.raws.entries()].sort((x, y) => y[1] - x[1]).map((e) => e[0]);
      return { name: variants[0], key: a.key, count: a.count, of: top.length, qtys: variants.slice(0, 3) };
    });
    return {
      cases: top.map(({ c, sim }) => ({ id: c.id, title: c.title || c.aiSummary || '', sim: Math.round(sim * 100), materials: c.materials, resolved: c.status === 'resolved', area: c.area || '' })),
      items,
    };
  }

  const corpusOf = (list, target) => list
    .filter((c) => c.id !== (target && target.id) && c.repairable === true && String(c.materials || '').trim() && (!target || !target.department || c.department === target.department))
    .sort((a, b) => (b.assessedMs || b.createdMs) - (a.assessedMs || a.createdMs)).slice(0, MAX_CORPUS);

  ipcMain.handle('materials:suggest', (_, id) => withLock(async () => {
    try {
      const list = getList() || [];
      const t = list.find((c) => c.id === id);
      if (!t) return { ok: false, error: 'الشكوى غير موجودة' };
      if (!textOf(t)) return { ok: false, error: 'لا يوجد نص في الشكوى (صورة أو صوت فقط) لقياس التشابه' };
      const corpus = corpusOf(list, t);
      if (!corpus.length) return { ok: true, items: [], cases: [], model: model(), note: 'لا توجد أعمال سابقة في «' + (t.department || 'هذا القسم') + '» سُجّلت لها مواد في تقرير الكشف، فلا أساس للاقتراح بعد.' };
      await ensure([t, ...corpus]);
      const c0 = load();
      const r = suggestFor(t, corpus, (i) => (c0.items[i] ? unpack(c0.items[i].v) : null));
      const weak = r.cases.length < 3 || (r.cases[0] && r.cases[0].sim < 60);
      return { ok: true, ...r, model: model(), basedOn: corpus.length, weak,
        note: !r.cases.length ? 'لا توجد شكاوى سابقة قريبة المعنى بدرجة كافية.' : weak ? 'ثقة منخفضة: عدد الحالات المشابهة قليل أو تشابهها ضعيف.' : '' };
    } catch (e) { return { ok: false, error: e.message || String(e) }; }
  }));

  // توقع المواد للشكاوى المفتوحة التي لم يكتب لها الكادر مواد بعد (للمحادثة)
  ipcMain.handle('materials:forecast', () => withLock(async () => {
    try {
      const list = getList() || [];
      const open = list.filter((c) => ['routed', 'in_progress'].includes(c.status) && c.department && !String(c.materials || '').trim() && c.repairable !== false && textOf(c))
        .sort((a, b) => b.createdMs - a.createdMs).slice(0, 60);
      if (!open.length) return { ok: true, n: 0, items: [], note: 'لا توجد شكاوى مفتوحة بانتظار تقرير الكشف.' };
      const corpusAll = corpusOf(list, null);
      if (!corpusAll.length) return { ok: true, n: open.length, items: [], note: 'لا توجد أعمال سابقة بمواد، فلا أساس للتوقع بعد.' };
      await ensure([...open, ...corpusAll]);
      const c0 = load();
      const vecOf = (i) => (c0.items[i] ? unpack(c0.items[i].v) : null);
      const tot = new Map(); let used = 0;
      open.forEach((t) => {
        const r = suggestFor(t, corpusAll.filter((c) => c.department === t.department), vecOf);
        if (!r.cases.length) return;
        used++;
        r.items.forEach((it) => {
          if (!tot.has(it.key)) tot.set(it.key, { name: it.name, key: it.key, expected: 0, complaints: 0, depts: new Set() });
          const a = tot.get(it.key); a.expected += it.count / it.of; a.complaints++; a.depts.add(t.department);
        });
      });
      const items = [...tot.values()].sort((a, b) => b.expected - a.expected).slice(0, 30)
        .map((a) => ({ name: a.name, expected: Math.round(a.expected * 10) / 10, complaints: a.complaints, depts: [...a.depts] }));
      return { ok: true, n: open.length, used, items, basedOn: corpusAll.length };
    } catch (e) { return { ok: false, error: e.message || String(e) }; }
  }));
};
