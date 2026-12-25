// ---------------- محادثة الشكاوى: التكرار ومدة الحل بمساعدة الذكاء الاصطناعي ----------------
// البرنامج يحسب الأرقام بنفسه (دقيقة وثابتة) ثم يرسل الملخص مع السؤال للنموذج ليحلل ويجيب،
// فلا يخمّن النموذج الأرقام. يعمل مع Claude أو النموذج المحلي أو الهجين حسب الإعدادات.
const chat = { msgs: [], busy: false, draft: '', err: '', period: 'all', id: null, saved: [], showSaved: false, q: '', del: null, scroll: 0 };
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

  const spots = [...chGroup(cs, (c) => ((c.area || c.sector || c.branch) ? areaName(c.area || c.sector || c.branch) + ' / ' + (c.department || '؟') : '')).entries()]
    .filter(([, v]) => v.length >= 2).sort((a, b) => b[1].length - a[1].length).slice(0, cloud ? 15 : 8);
  if (spots.length) { out.push('', '## المناطق التي تكررت فيها الشكاوى (منطقة / قسم)'); spots.forEach(([k, v]) => out.push(chLine(k, v, now))); }

  const months = [...chGroup(cs, (c) => (c.createdMs ? new Date(c.createdMs).toISOString().slice(0, 7) : '')).entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
  if (months.length > 1) { out.push('', '## عدد الشكاوى شهرياً'); months.forEach(([k, v]) => out.push(`- ${k}: ${v.length} (منجزة ${v.filter((c) => c.status === 'resolved').length})`)); }

  const lines = [...cs].sort((a, b) => b.createdMs - a.createdMs).slice(0, cloud ? 150 : 40);
  out.push('', `## أحدث ${lines.length} شكوى (الرقم | التاريخ | القسم | المنطقة | العنوان | الحالة | مدة الحل)`);
  lines.forEach((c, n) => {
    const i = jobInfo(c, now);
    const t = String(c.title || c.aiSummary || c.text || '').replace(/\s+/g, ' ').slice(0, 70);
    out.push(['#' + (n + 1), new Date(c.createdMs).toISOString().slice(0, 10), c.department || '؟', areaName(c.area || c.sector || c.branch) || '-', t, STATUS[c.status] || c.status,
      c.status === 'resolved' && i.dur !== null ? fmtD(i.dur) : c.status === 'new' ? '-' : 'مفتوحة منذ ' + fmtD(i.age || 0)].join(' | '));
  });
  if (days && !cs.length) out.push('لا توجد شكاوى في هذه الفترة.');
  if (typeof matHistoryDigest === 'function') { const m = matHistoryDigest(cs); if (m) out.push(m); }
  if (typeof matForecastDigest === 'function') { const m = matForecastDigest(); if (m) out.push(m); }
  return out.join('\n');
}

// ---- أسماء الشكاوى داخل الإجابة (روابط تفتح الشكوى) ----
const CH_REF = /\[\[\s*[#ش]?\s*(\d+)\s*\|([^\]\n]*)\]\]|\[\s*[#ش]\s*(\d+)\s*\]/g;
const chName = (c) => String(c.title || c.aiSummary || c.text || 'شكوى').replace(/\s+/g, ' ').trim().slice(0, 70);

// أرقام الأسطر في الملخص ← معرّفات الشكاوى (نفس ترتيب chDigest)
function chRefs(cs) {
  return [...cs].sort((a, b) => b.createdMs - a.createdMs).slice(0, 150).map((c) => c.id);
}
// الروابط التي وردت في الإجابة تُحفظ بمعرّف الشكوى حتى تبقى صحيحة لاحقاً
function chLinksOf(text, ids) {
  const out = {};
  for (const m of text.matchAll(CH_REF)) { const n = m[1] || m[3]; if (ids[n - 1]) out[n] = ids[n - 1]; }
  return out;
}
// النص بلا رموز الروابط (يُرسل للنموذج ضمن تاريخ المحادثة)
const chPlain = (m) => m.content.replace(CH_REF, (all, n, name, bare) => {
  if (name) return name;
  const c = list.find((x) => x.id === (m.links || {})[bare]);
  return c ? chName(c) : '';
});

function chOpen(ids) {
  const found = ids.map((id) => list.find((c) => c.id === id)).filter(Boolean);
  if (!found.length) return chToast('هذه الشكوى لم تعد موجودة');
  if (found.length === 1) return dashOpen(found[0]);
  // أكثر من شكوى بنفس الاسم: يختار المدير
  const close = () => el.remove();
  const el = h('div', { class: 'gm-ov', onclick: (e) => { if (e.target === el) close(); } },
    h('div', { class: 'gm-box' },
      h('div', { class: 'gm-head' }, h('b', {}, 'توجد ' + found.length + ' شكاوى بهذا الاسم'), h('button', { class: 'act', onclick: close }, '✖ إغلاق')),
      h('div', { class: 'chat-pick' }, ...found.sort((a, b) => b.createdMs - a.createdMs).map((c) => h('button', { class: 'chip chat-q', onclick: () => { close(); dashOpen(c); } },
        [chName(c), c.area || c.sector, c.department, c.createdMs ? fmtT(c.createdMs) : '', STATUS[c.status]].filter(Boolean).join(' • '))))));
  document.body.append(el);
}
function chToast(t) {
  const el = h('div', { class: 'chat-toast' }, t);
  document.body.append(el);
  setTimeout(() => el.remove(), 2500);
}
const chLink = (label, ids) => h('button', { class: 'chat-link', title: 'فتح الشكوى', onclick: () => chOpen(ids) }, label);

// احتياط: إن ذكر النموذج عنوان شكوى دون الرمز
function chByTitle(text) {
  const map = new Map();
  list.forEach((c) => { const t = String(c.title || '').trim(); if (t.length >= 8) { if (!map.has(t)) map.set(t, []); map.get(t).push(c.id); } });
  const titles = [...map.keys()].filter((t) => text.includes(t)).sort((a, b) => b.length - a.length);
  if (!titles.length) return [text];
  const re = new RegExp('(' + titles.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'g');
  return text.split(re).map((part) => (map.has(part) ? chLink(part, map.get(part)) : part));
}
function chRich(m) {
  if (m.role !== 'assistant') return [m.content];
  const out = [];
  let last = 0;
  for (const x of m.content.matchAll(CH_REF)) {
    out.push(...chByTitle(m.content.slice(last, x.index)));
    last = x.index + x[0].length;
    const n = x[1] || x[3], id = (m.links || {})[n];
    const c = id && list.find((y) => y.id === id);
    const label = (x[2] || '').trim() || (c ? chName(c) : '');
    if (id) out.push(chLink(label || 'الشكوى', [id])); else out.push(...chByTitle(label));
  }
  out.push(...chByTitle(m.content.slice(last)));
  return out;
}

// ---- المحادثات المحفوظة ----
function chTake(r) {
  if (r && r.ok) chat.saved = r.chats;
  else chat.err = 'تعذّر حفظ/قراءة المحادثات: ' + ((r && r.error) || '');
}
async function chSave() {
  if (!chat.id) chat.id = 'c' + Date.now();
  const first = chat.msgs.find((m) => m.role === 'user');
  chTake(await window.api.chatsSave({ id: chat.id, title: first.content.slice(0, 80), updated: Date.now(), period: chat.period, msgs: chat.msgs }));
}
function chNew() { Object.assign(chat, { id: null, msgs: [], err: '', draft: '', scroll: 0 }); render(); }
function chLoad(s) {
  Object.assign(chat, { id: s.id, msgs: s.msgs.map((m) => ({ ...m })), period: CHAT_PERIODS[s.period] ? s.period : 'all', err: '', draft: '', showSaved: false });
  chatPaint();
}
async function chDelete(id) {
  if (chat.del !== id) { chat.del = id; return render(); } // الضغطة الثانية تؤكد الحذف
  chat.del = null;
  chTake(await window.api.chatsDelete(id));
  if (chat.id === id) chNew(); else render();
}
function chSavedCard() {
  const rows = chat.saved.map((s) => {
    const row = h('div', { class: 'chat-srow' + (s.id === chat.id ? ' on' : '') },
      h('button', { class: 'chat-stitle', disabled: chat.busy, onclick: () => chLoad(s) },
        h('b', {}, s.title),
        h('span', { class: 'small' }, fmtT(s.updated) + ' • ' + s.msgs.filter((m) => m.role === 'user').length + ' سؤال')),
      h('button', { class: 'act org-btn', disabled: chat.busy, onclick: () => chDelete(s.id) }, chat.del === s.id ? '⚠️ تأكيد الحذف' : '🗑 حذف'));
    row.dataset.q = chNorm(s.msgs.map((m) => m.content).join(' '));
    return row;
  });
  const filter = () => rows.forEach((r) => { r.hidden = !r.dataset.q.includes(chNorm(chat.q)); });
  const search = h('input', { type: 'text', placeholder: 'بحث في المحادثات...', value: chat.q });
  search.addEventListener('input', () => { chat.q = search.value; filter(); });
  filter();
  return h('div', { class: 'card chat-saved' }, chat.saved.length ? [search, h('div', { class: 'chat-slist' }, ...rows)] : h('p', { class: 'small' }, 'لا توجد محادثات محفوظة بعد. تُحفظ المحادثة تلقائياً بعد أول إجابة.'));
}

// ---- الواجهة ----
function chatPaint() {
  if (tab !== 'chat') return;
  chat.scroll = 1e9;
  render();
  const inp = document.getElementById('chat-in');
  if (inp && !chat.busy) inp.focus();
}

// نص الانتظار: الإجابة الجزئية وعدّاد الثواني
function chatWaitText() {
  const sec = Math.floor((Date.now() - chat.since) / 1000);
  const state = chat.part ? '✍️ يكتب' : chat.thinking ? '🤔 النموذج يفكّر' : '⏳ جارٍ التحليل';
  return (chat.part ? chPlain({ content: chat.part }).replace(/\[\[[^\]|]*\|?/g, '') + '\n\n' : '') + state + '... ' + sec + ' ثانية';
}
function chatWaitPaint() {
  const el = document.getElementById('chat-wait'), log = document.getElementById('chat-log');
  if (!el) return;
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  el.textContent = chatWaitText();
  if (atEnd) log.scrollTop = log.scrollHeight;
}
window.api.onChatPartial((d) => { if (!chat.busy) return; chat.part = d.text; chat.thinking = d.thinking; chatWaitPaint(); });

async function chatSend(text) {
  text = String(text || '').trim();
  if (!text || chat.busy) return;
  chat.err = '';
  chat.msgs.push({ role: 'user', content: text });
  chat.draft = '';
  chat.busy = true;
  chat.part = '';
  chat.thinking = false;
  chat.since = Date.now();
  chat.stopped = false;
  const tick = setInterval(chatWaitPaint, 1000);
  chatPaint();
  let r;
  try {
    if (text === CHAT_MAT_Q || /(مواد|مادة|مستلزمات)/.test(text)) {
      await matForecastEnsure();
    }
    if (chat.stopped) throw new Error('أُوقفت الإجابة'); // أُوقفت أثناء تجهيز المواد
    const cs = chScope(), now = Date.now();
    const ids = chRefs(cs);
    r = await window.api.chatAsk(chat.msgs.map((m) => ({ role: m.role, content: m.role === 'assistant' ? chPlain(m) : m.content })), chDigest(cs, now, true), chDigest(cs, now, false));
    if (r && r.ok) r.links = chLinksOf(r.text, ids);
  } catch (e) { r = { ok: false, error: e.message || String(e) }; }
  clearInterval(tick);
  if (r && r.ok) {
    chat.msgs.push({ role: 'assistant', content: r.text, via: r.via, links: r.links });
    try { await chSave(); } catch (e) { chat.err = 'تعذّر حفظ المحادثة: ' + e.message; }
    chat.busy = false;
  }
  else { chat.busy = false; chat.msgs.pop(); chat.draft = text; chat.err = (r && r.error) || 'تعذّر الحصول على رد'; }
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
    h('div', { class: 'chat-txt' }, ...chRich(m))));
  if (chat.busy) bubbles.push(h('div', { class: 'chat-msg ai wait' }, h('div', { class: 'chat-txt', id: 'chat-wait' }, chatWaitText()),
    h('button', { class: 'act org-btn', onclick: () => { chat.stopped = true; window.api.chatStop(); } }, '⏹ إيقاف')));
  if (!chat.msgs.length) bubbles.push(h('div', { class: 'chat-hello' },
    h('b', {}, '👋 اسألني عن الشكاوى المتكررة ومدة حلها'),
    h('p', { class: 'small' }, 'أطّلع على بيانات النظام الحالية (' + cs.length + ' شكوى في الفترة المختارة) وأحسب التكرار والمدد. اختر سؤالاً من الأسفل أو اكتب سؤالك.')));

  const input = h('textarea', { id: 'chat-in', class: 'chat-in', placeholder: 'اكتب سؤالك... (Enter للإرسال، Shift+Enter لسطر جديد)', value: chat.draft, disabled: chat.busy });
  input.addEventListener('input', () => { chat.draft = input.value; });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); chatSend(input.value); } });

  const log = h('div', { id: 'chat-log', class: 'chat-log' }, ...bubbles);
  const keep = chat.scroll;
  setTimeout(() => { log.scrollTop = keep; log.addEventListener('scroll', () => { chat.scroll = log.scrollTop; }); });

  return [
    h('div', { class: 'card bar' },
      field('الفترة', sel(Object.entries(CHAT_PERIODS).map(([k, x]) => [k, x[0]]), chat.period, (val) => { chat.period = val; render(); })),
      h('span', { class: 'small' }, 'مصدر الإجابة: ' + ({ claude: 'Claude (سحابي)', local: 'نموذج محلي', hybrid: 'هجين' }[settings.provider || 'claude'] || 'Claude')),
      h('button', { class: 'act org-btn', disabled: chat.busy || !chat.msgs.length, onclick: chNew }, '➕ محادثة جديدة'),
      h('button', { class: 'act org-btn', onclick: () => { chat.showSaved = !chat.showSaved; chat.del = null; render(); } }, '🗂 المحادثات المحفوظة (' + chat.saved.length + ')')),
    chat.showSaved ? chSavedCard() : '',
    chatSummary(cs, now),
    h('div', { class: 'card chat-box' },
      log,
      chat.err ? h('div', { class: 'chat-err' }, '⚠️ ' + chat.err) : '',
      h('div', { class: 'chat-qs' }, ...CHAT_QS.map((q) => h('button', { class: 'chip chat-q', disabled: chat.busy, onclick: () => chatSend(q) }, q))),
      h('div', { class: 'chat-row' }, input,
        h('button', { class: 'act', disabled: chat.busy, onclick: () => chatSend(input.value) }, '📤 إرسال'))),
  ];
}

window.api.chatsList().then((r) => { chTake(r); if (tab === 'chat') render(); });
