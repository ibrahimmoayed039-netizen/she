// ---------------- محادثة الشكاوى: التكرار ومدة الحل بمساعدة الذكاء الاصطناعي ----------------
// البرنامج يحسب الأرقام بنفسه (دقيقة وثابتة) ثم يرسل الملخص مع السؤال للنموذج ليحلل ويجيب،
// فلا يخمّن النموذج الأرقام. يعمل مع Claude أو النموذج المحلي أو الهجين حسب الإعدادات.
const chat = { msgs: [], busy: false, draft: '', err: '', period: 'all' };
const CHAT_PERIODS = { all: ['كل الفترات', 0], d30: ['آخر 30 يوماً', 30], d90: ['آخر 90 يوماً', 90], d365: ['آخر سنة', 365] };
const CHAT_QS = [
  'ما أكثر الشكاوى تكراراً وما عددها؟',
  'كم يستغرق حل كل نوع من الشكاوى؟',
  'أي المناطق تتكرر فيها الشكاوى؟',
  'ما الشكاوى الأبطأ حلاً ولماذا برأيك؟',
  'أي الشكاوى تعود وتُفتح من جديد؟',
  'اقترح خطوات لتقليل تكرار الشكاوى',
  'ما المواد التي نتوقع احتياجها للشكاوى المفتوحة؟',
];
const CHAT_MAT_Q = 'ما المواد التي نتوقع احتياجها للشكاوى المفتوحة؟';

const chNorm = (s) => String(s || '').toLowerCase().replace(/[\u064B-\u0652ـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const CH_STOP = new Set(('في من علي الي الى عن مع هذا هذه هاذا ذلك التي الذي اللي ان انه انها كل لا ما هو هي هم نحن انا انت او بس لو يا ثم قد قبل بعد عند منذ حتي حتى شكوي شكاوي مشكله مشاكل منطقه حي شارع ' +
  'يوجد وجود اكو ماكو ماكو اريد نريد ارجو اتمني رجاء الرجاء مرجو شكرا لكم لدينا عندنا عندي كثير جدا الان اليوم امس بسبب بدون ايضا فقط').split(/\s+/));

const chStatsOf = (cs, now) => {
  const infos = cs.map((c) => ({ c, i: jobInfo(c, now) }));
  const done = infos.filter((x) => x.i.st === 'done' || x.i.st === 'doneLate');
  const dur = done.map((x) => x.i.dur).filter((v) => v !== null && v >= 0).sort((a, b) => a - b);
  const tot = done.map((x) => x.c.resolvedMs - x.c.createdMs).filter((v) => v >= 0);
  const avg = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null);
  const rated = done.filter((x) => x.c.rating > 0);
  return {
    n: cs.length, done: done.length, open: cs.length - done.length,
    late: infos.filter((x) => x.c.status !== 'new' && x.i.late).length,
    avg: avg(dur), med: dur.length ? dur[Math.floor(dur.length / 2)] : null, nDur: dur.length, avgTotal: avg(tot),
    reopened: cs.filter((c) => c.reopenCount > 0).length,
    rating: rated.length ? rated.reduce((p, x) => p + x.c.rating, 0) / rated.length : null,
  };
};

const chScope = () => {
  const days = CHAT_PERIODS[chat.period][1];
  const from = days ? Date.now() - days * 86400000 : 0;
  return list.filter((c) => !from || c.createdMs >= from);
};

function chGroup(cs, keyFn) {
  const m = new Map();
  cs.forEach((c) => { const ks = [].concat(keyFn(c)).filter(Boolean); ks.forEach((k) => { if (!m.has(k)) m.set(k, []); m.get(k).push(c); }); });
  return m;
}

// الكلمات المفتاحية المتكررة (كل كلمة تُحسب مرة واحدة لكل شكوى)
function chTokens(c) {
  const src = chNorm((c.title || '') + ' ' + (c.aiSummary || '') + ' ' + String(c.text || '').slice(0, 200));
  return [...new Set(src.split(/[^\u0621-\u064Aa-z0-9]+/).map((t) => t.replace(/^ال/, '')).filter((t) => t.length >= 3 && !CH_STOP.has(t) && !/^\d+$/.test(t)))];
}

function chTopics(cs, min = 3) {
  const g = chGroup(cs, chTokens);
  return [...g.entries()].filter(([, v]) => v.length >= min).sort((a, b) => b[1].length - a[1].length).slice(0, 25);
}

const chD = (v) => (v === null || v === undefined ? 'غير متوفر' : fmtD(v));
const chLine = (label, cs, now) => {
  const s = chStatsOf(cs, now);
  return `- ${label}: ${s.n} شكوى (منجزة ${s.done}، مفتوحة ${s.open}، متأخرة ${s.late}، أُعيد فتحها ${s.reopened}) | متوسط مدة الحل ${chD(s.avg)} | الوسيط ${chD(s.med)} | عدد الأعمال المحسوب منها المتوسط ${s.nDur}`;
};

function chDigest(cs, now, cloud) {
  const days = CHAT_PERIODS[chat.period][1];
  const out = [
    'اليوم: ' + new Date(now).toISOString().slice(0, 10) + ' | الفترة المحللة: ' + CHAT_PERIODS[chat.period][0],
    'تعريف: «مدة الحل» = من استلام الكادر للشكوى (وإن لم يُسند فمن التوجيه) حتى الإنجاز. «المدة الكلية» = من وصول الشكوى حتى الإنجاز. المتأخرة = مفتوحة تجاوزت مهلة أولويتها.',
  ];
  const all = chStatsOf(cs, now);
  out.push('', '## الإجمالي', chLine('كل الشكاوى', cs, now), `- متوسط المدة الكلية للمنجزة: ${chD(all.avgTotal)}${all.rating ? ' | متوسط تقييم المواطنين: ' + all.rating.toFixed(1) + ' من 5' : ''}`);
  const dups = cs.filter((c) => c.dupTitle || c.dupCount > 0).length;
  if (dups) out.push(`- شكاوى كشف النظام أنها مكررة أو لها مكررات: ${dups}`);

  out.push('', '## حسب القسم');
  [...chGroup(cs, (c) => c.department || 'بانتظار التحليل').entries()].sort((a, b) => b[1].length - a[1].length).forEach(([k, v]) => out.push(chLine(k, v, now)));

  const cats = [...chGroup(cs, (c) => c.category).entries()].sort((a, b) => b[1].length - a[1].length);
  if (cats.length) { out.push('', '## حسب النوع الذي اختاره المواطن'); cats.slice(0, 15).forEach(([k, v]) => out.push(chLine(k, v, now))); }

  const topics = chTopics(cs, 3).slice(0, cloud ? 20 : 10);
  if (topics.length) {
    out.push('', '## كلمات متكررة في عناوين الشكاوى (كل كلمة محسوبة مرة لكل شكوى؛ قد تتداخل الكلمات)');
    topics.forEach(([k, v]) => out.push(chLine('«' + k + '»', v, now)));
  }

  const spots = [...chGroup(cs, (c) => ((c.area || c.sector || c.branch) ? (c.area || c.sector || c.branch) + ' / ' + (c.department || '؟') : '')).entries()]
    .filter(([, v]) => v.length >= 2).sort((a, b) => b[1].length - a[1].length).slice(0, cloud ? 15 : 8);
  if (spots.length) { out.push('', '## المناطق التي تكررت فيها الشكاوى (منطقة / قسم)'); spots.forEach(([k, v]) => out.push(chLine(k, v, now))); }

  const months = [...chGroup(cs, (c) => (c.createdMs ? new Date(c.createdMs).toISOString().slice(0, 7) : '')).entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
  if (months.length > 1) { out.push('', '## عدد الشكاوى شهرياً'); months.forEach(([k, v]) => out.push(`- ${k}: ${v.length} (منجزة ${v.filter((c) => c.status === 'resolved').length})`)); }

  const lines = [...cs].sort((a, b) => b.createdMs - a.createdMs).slice(0, cloud ? 150 : 40);
  out.push('', `## أحدث ${lines.length} شكوى (التاريخ | القسم | المنطقة | العنوان | الحالة | مدة الحل)`);
  lines.forEach((c) => {
    const i = jobInfo(c, now);
    const t = String(c.title || c.aiSummary || c.text || '').replace(/\s+/g, ' ').slice(0, 70);
    out.push([new Date(c.createdMs).toISOString().slice(0, 10), c.department || '؟', c.area || c.sector || c.branch || '-', t, STATUS[c.status] || c.status,
      c.status === 'resolved' && i.dur !== null ? fmtD(i.dur) : c.status === 'new' ? '-' : 'مفتوحة منذ ' + fmtD(i.age || 0)].join(' | '));
  });
  if (days && !cs.length) out.push('لا توجد شكاوى في هذه الفترة.');
  if (typeof matHistoryDigest === 'function') { const m = matHistoryDigest(cs); if (m) out.push(m); }
  if (typeof matForecastDigest === 'function') { const m = matForecastDigest(); if (m) out.push(m); }
  return out.join('\n');
}

// ---- الواجهة ----
function chatPaint() {
  if (tab !== 'chat') return;
  render();
  const lg = document.getElementById('chat-log');
  if (lg) lg.scrollTop = lg.scrollHeight;
  const inp = document.getElementById('chat-in');
  if (inp && !chat.busy) inp.focus();
}

async function chatSend(text) {
  text = String(text || '').trim();
  if (!text || chat.busy) return;
  chat.err = '';
  chat.msgs.push({ role: 'user', content: text });
  chat.draft = '';
  chat.busy = true;
  chatPaint();
  let r;
  try {
    if (text === CHAT_MAT_Q || /(مواد|مادة|مستلزمات)/.test(text)) {
      await matForecastEnsure();
    }
    const cs = chScope(), now = Date.now();
    r = await window.api.chatAsk(chat.msgs.map(({ role, content }) => ({ role, content })), chDigest(cs, now, true), chDigest(cs, now, false));
  } catch (e) { r = { ok: false, error: e.message || String(e) }; }
  chat.busy = false;
  if (r && r.ok) chat.msgs.push({ role: 'assistant', content: r.text, via: r.via });
  else { chat.msgs.pop(); chat.draft = text; chat.err = (r && r.error) || 'تعذّر الحصول على رد'; }
  chatPaint();
}

function chatSummary(cs, now) {
  const topics = chTopics(cs, 3).slice(0, 8);
  const row = (k, v) => { const s = chStatsOf(v, now); return h('tr', {}, h('td', {}, k), h('td', {}, String(s.n)), h('td', {}, chD(s.avg)), h('td', {}, String(s.late)), h('td', {}, String(s.reopened))); };
  const head = (t) => h('thead', {}, h('tr', {}, h('th', {}, t), h('th', {}, 'العدد'), h('th', {}, 'متوسط الحل'), h('th', {}, 'متأخرة'), h('th', {}, 'أُعيد فتحها')));
  const depts = [...chGroup(cs, (c) => c.department).entries()].sort((a, b) => b[1].length - a[1].length);
  return h('details', { class: 'card chat-sum' },
    h('summary', {}, '📊 ملخص سريع محسوب بدون ذكاء اصطناعي (' + cs.length + ' شكوى)'),
    h('div', { class: 'chat-tbls' },
      h('div', {}, h('table', {}, head('القسم'), h('tbody', {}, ...depts.map(([k, v]) => row(k, v))))),
      topics.length ? h('div', {}, h('table', {}, head('أكثر المواضيع تكراراً'), h('tbody', {}, ...topics.map(([k, v]) => row(k, v))))) : h('p', { class: 'small' }, 'لا توجد مواضيع متكررة بعد (تحتاج 3 شكاوى فأكثر بكلمة مشتركة).')));
}

function renderChat() {
  const now = Date.now(), cs = chScope();
  const bubbles = chat.msgs.map((m) => h('div', { class: 'chat-msg ' + (m.role === 'user' ? 'me' : 'ai') },
    h('div', { class: 'chat-who' }, m.role === 'user' ? '🧑‍💼 أنت' : '🤖 المساعد' + (m.via ? ' (' + m.via + ')' : '')),
    h('div', { class: 'chat-txt' }, m.content)));
  if (chat.busy) bubbles.push(h('div', { class: 'chat-msg ai wait' }, h('div', { class: 'chat-txt' }, '⏳ جارٍ التحليل...')));
  if (!chat.msgs.length) bubbles.push(h('div', { class: 'chat-hello' },
    h('b', {}, '👋 اسألني عن الشكاوى المتكررة ومدة حلها'),
    h('p', { class: 'small' }, 'أطّلع على بيانات النظام الحالية (' + cs.length + ' شكوى في الفترة المختارة) وأحسب التكرار والمدد. اختر سؤالاً من الأسفل أو اكتب سؤالك.')));

  const input = h('textarea', { id: 'chat-in', class: 'chat-in', placeholder: 'اكتب سؤالك... (Enter للإرسال، Shift+Enter لسطر جديد)', value: chat.draft, disabled: chat.busy });
  input.addEventListener('input', () => { chat.draft = input.value; });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); chatSend(input.value); } });

  return [
    h('div', { class: 'card bar' },
      field('الفترة', sel(Object.entries(CHAT_PERIODS).map(([k, x]) => [k, x[0]]), chat.period, (val) => { chat.period = val; render(); })),
      h('span', { class: 'small' }, 'مصدر الإجابة: ' + ({ claude: 'Claude (سحابي)', local: 'نموذج محلي', hybrid: 'هجين' }[settings.provider || 'claude'] || 'Claude')),
      h('button', { class: 'act org-btn', disabled: chat.busy || !chat.msgs.length, onclick: () => { chat.msgs = []; chat.err = ''; chat.draft = ''; render(); } }, '🗑 محادثة جديدة')),
    chatSummary(cs, now),
    h('div', { class: 'card chat-box' },
      h('div', { id: 'chat-log', class: 'chat-log' }, ...bubbles),
      chat.err ? h('div', { class: 'chat-err' }, '⚠️ ' + chat.err) : '',
      h('div', { class: 'chat-qs' }, ...CHAT_QS.map((q) => h('button', { class: 'chip chat-q', disabled: chat.busy, onclick: () => chatSend(q) }, q))),
      h('div', { class: 'chat-row' }, input,
        h('button', { class: 'act', disabled: chat.busy, onclick: () => chatSend(input.value) }, '📤 إرسال'))),
  ];
}
