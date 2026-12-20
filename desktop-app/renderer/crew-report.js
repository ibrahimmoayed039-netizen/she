// ---------------- تقارير الكوادر: بحث وملف لكل كادر ----------------
const rc = { view: 'perf', q: '', dept: 'all', period: 'all', state: 'all', sort: 'attention', open: null };
const RC_PERIODS = { all: ['كل الفترات', 0], d1: ['آخر 24 ساعة', 1], d7: ['آخر 7 أيام', 7], d30: ['آخر 30 يوماً', 30] };
const RC_SORTS = {
  attention: ['الأحوج للمتابعة', (a, b) => b.late - a.late || b.open.length - a.open.length],
  done: ['الأكثر إنجازاً', (a, b) => b.done.length - a.done.length],
  rating: ['الأعلى تقييماً', (a, b) => b.rating - a.rating],
  fast: ['الأسرع إنجازاً', (a, b) => (a.avg ?? Infinity) - (b.avg ?? Infinity)],
  name: ['الاسم', (a, b) => a.crew.localeCompare(b.crew, 'ar', { numeric: true })],
};
const RC_STATES = { all: ['كل الكوادر', () => true], busy: ['مشغولة', (r) => r.open.length > 0], free: ['متاحة', (r) => !r.open.length], late: ['لديها تأخير', (r) => r.late > 0] };
// بحث متسامح مع الهمزات والتاء المربوطة والتشكيل
const rcNorm = (s) => String(s || '').toLowerCase().replace(/[\u064B-\u0652ـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

function rcRows() {
  const now = Date.now(), days = RC_PERIODS[rc.period][1], from = days ? now - days * DAY : 0;
  return crewStats().flatMap((d) => d.rows.map(({ crew }) => {
    const acc = staff.find((s) => s.role === 'crew' && s.crew === crew && s.departments.includes(d.dept)) || {};
    const jobs = list.filter((c) => c.department === d.dept && c.crew === crew && c.status !== 'new').map((c) => ({ c, i: jobInfo(c, now) }));
    const open = jobs.filter((x) => x.c.status !== 'resolved').sort((a, b) => b.i.over - a.i.over);
    const done = jobs.filter((x) => x.c.status === 'resolved' && (x.c.resolvedMs || x.c.createdMs) >= from).sort((a, b) => b.c.resolvedMs - a.c.resolvedMs);
    const durs = done.map((x) => x.i.dur).filter((v) => v !== null && v >= 0), rated = done.filter((x) => x.c.rating > 0);
    return { key: d.dept + '|' + crew, crew, dept: d.dept, acc, open, done,
      late: open.filter((x) => x.i.late).length,
      avg: durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : null,
      rating: rated.length ? rated.reduce((a, x) => a + x.c.rating, 0) / rated.length : 0,
      hay: rcNorm([crew, d.dept, acc.name, acc.email, acc.sector, ...(acc.areas || []), ...open.concat(done).flatMap((x) => [x.c.title, x.c.area, x.c.branch])].join(' ')) };
  }));
}

function rcCsv(name, rows) {
  window.api.saveCsv(name, [['الكادر', 'المسؤول', 'القسم', 'العمل', 'الحالة', 'تأخير', 'وقت الإنجاز', 'التقييم'],
    ...rows.flatMap((r) => [...r.open, ...r.done].map(({ c, i }) => [r.crew, r.acc.name || '', r.dept, c.title, STATUS[c.status] || c.status, i.late ? fmtD(i.over) : '', c.resolvedMs ? fmtT(c.resolvedMs) : '', c.rating || '']))]);
}

function rcJob({ c, i }) {
  const done = c.status === 'resolved';
  return h('div', { class: 'rc-job ' + (i.late ? 'late' : done ? 'done' : '') },
    h('b', {}, c.title),
    h('small', {}, [STATUS[c.status], c.area || c.branch, done ? (c.resolvedMs ? 'أُنجزت ' + fmtT(c.resolvedMs) : '') : 'مضى ' + fmtD(i.age), i.late ? 'متأخر ' + fmtD(i.over) : '', c.rating ? '⭐'.repeat(c.rating) : ''].filter(Boolean).join(' • ')),
    logButton(c.id));
}

function rcRow(r) {
  const isOpen = rc.open === r.key;
  const ticks = [...r.open.map((x) => (x.i.late ? 'late' : 'open')), ...r.done.map((x) => (x.i.st === 'doneLate' ? 'slow' : 'done'))];
  const num = (v, label, cls) => h('span', { class: 'rc-num ' + (cls || '') }, h('b', {}, String(v)), h('small', {}, label));
  return h('div', { class: 'rc-row' + (r.late ? ' has-late' : '') + (isOpen ? ' open' : '') },
    h('button', { class: 'rc-head', onclick: () => { rc.open = isOpen ? null : r.key; rcPaint(); } },
      h('span', { class: 'rc-who' }, h('b', {}, r.crew), h('small', {}, [r.acc.name, r.dept, r.acc.sector].filter(Boolean).join(' • ')),
        h('span', { class: 'rc-strip', title: 'كل خانة عمل واحد' }, ...ticks.slice(0, 40).map((t) => h('i', { class: t })), ticks.length > 40 ? ' +' + (ticks.length - 40) : '')),
      num(r.open.length, 'بذمته'), num(r.late, 'متأخر', r.late ? 'bad' : ''), num(r.done.length, 'منجز'),
      num(r.avg === null ? '—' : fmtD(r.avg), 'متوسط الإنجاز'), num(r.rating ? r.rating.toFixed(1) : '—', 'التقييم')),
    isOpen ? h('div', { class: 'rc-file' },
      h('p', { class: 'small' }, [r.acc.email || 'لا يوجد حساب دخول', (r.acc.areas || []).length ? 'المناطق: ' + r.acc.areas.join('، ') : ''].filter(Boolean).join(' • ')),
      h('button', { class: 'act', onclick: () => rcCsv('crew-' + r.crew, [r]) }, '⬇ تقرير هذا الكادر (Excel)'),
      h('h4', {}, 'الأعمال التي بذمته (' + r.open.length + ')'), ...(r.open.length ? r.open.map(rcJob) : [h('p', { class: 'small' }, 'لا أعمال، الكادر متاح')]),
      h('h4', {}, 'آخر المنجزات'), ...(r.done.length ? r.done.slice(0, 10).map(rcJob) : [h('p', { class: 'small' }, 'لا منجزات في هذه الفترة')])) : '');
}

// يعيد رسم النتائج فقط حتى لا يفقد حقل البحث تركيزه
function rcPaint() {
  const box = document.getElementById('rc-list');
  if (!box) return;
  const q = rcNorm(rc.q).split(/\s+/).filter(Boolean);
  const base = rcRows().filter((r) => (rc.dept === 'all' || r.dept === rc.dept) && q.every((w) => r.hay.includes(w)));
  const rows = base.filter(RC_STATES[rc.state][1]).sort(RC_SORTS[rc.sort][1]);
  box.replaceChildren(
    h('div', { class: 'rc-states' }, ...Object.entries(RC_STATES).map(([k, [label, test]]) => h('button', { class: 'rc-state ' + k + (rc.state === k ? ' on' : ''), onclick: () => { rc.state = k; rcPaint(); } }, h('b', {}, String(base.filter(test).length)), h('span', {}, label)))),
    h('div', { class: 'rc-meta' }, h('span', { class: 'small' }, 'النتائج: ' + rows.length + ' • الشريط: أحمر متأخر، أزرق قيد العمل، أخضر منجز، برتقالي أُنجز متأخراً'),
      h('button', { class: 'act', onclick: () => rcCsv('crews-report', rows) }, '⬇ تصدير النتائج (Excel)')),
    ...(rows.length ? rows.map(rcRow) : [h('div', { class: 'empty' }, 'لا يوجد كادر مطابق. جرّب كلمة أخرى أو اختر «كل الكوادر».')]));
}

function renderReportPage() {
  const tabs = h('div', { class: 'subtabs' }, ...[['perf', '📊 أداء الكوادر'], ['crews', '👷 ملف كل كادر'], ['org', '🏢 الأقسام والفروع']].map(([k, l]) => h('button', { class: 'subtab' + (rc.view === k ? ' on' : ''), onclick: () => { rc.view = k; drill.col = null; pui.crew = null; pui.job = null; render(); } }, l)));
  if (rc.view === 'org') return [tabs, ...renderReport()];
  if (rc.view === 'perf') return [tabs, ...renderPerf()];
  const pick = (key, entries) => sel(entries, rc[key], (v) => { rc[key] = v; rcPaint(); });
  const bar = h('div', { class: 'card rc-search' },
    h('input', { id: 'rc-q', type: 'search', value: rc.q, placeholder: 'ابحث باسم الكادر أو المسؤول أو المنطقة أو عنوان الشكوى…', oninput: (e) => { rc.q = e.target.value; rcPaint(); } }),
    h('div', { class: 'bar' },
      field('القسم', pick('dept', [['all', 'كل الأقسام'], ...allDepts().map((d) => [d, d])])),
      field('المنجزات خلال', pick('period', Object.entries(RC_PERIODS).map(([k, v]) => [k, v[0]]))),
      field('الترتيب', pick('sort', Object.entries(RC_SORTS).map(([k, v]) => [k, v[0]])))));
  setTimeout(rcPaint, 0);
  return [tabs, bar, h('div', { id: 'rc-list' })];
}
