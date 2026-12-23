// ---------------- لوحة القيادة (Dashboard) ----------------
// أرقام حية بمقارنة أمس، خريطة حية بنطاقات القواطع، قائمة «تحتاج تدخلاً الآن» بإسناد بنقرة، حالة الكوادر، اتجاهات 14 يوماً،
// وضع شاشة العرض (ملء الشاشة). تعيد استعمال jobInfo وsuggestCrews وcard وloadLeaflet من الملفات الأخرى.
const dash = { att: 'all', dept: '', map: null, mapEl: null, layer: null, mapBusy: false, mapErr: '', fitKey: null, ov: null, lv: null, crewF: null };
const D_DAY = 86400000;
const DPRI_COL = { urgent: '#dc2626', high: '#ea580c', medium: '#2563eb', low: '#64748b' };
const dsod = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dpct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : a ? 100 : 0);
const dnum = (n) => Number(n).toLocaleString('en-US');
const DLOC = 'ar-IQ-u-nu-latn'; // عربي بأرقام لاتينية

function svg_(tag, attrs = {}, ...kids) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  kids.flat().forEach((x) => e.append(x));
  return e;
}
const svTitle = (t) => { const e = svg_('title'); e.textContent = t; return e; };

// ---------- الحساب ----------
function dashCompute() {
  const now = Date.now(), t0 = dsod();
  const cs = list.filter((c) => !dash.dept || c.department === dash.dept);
  const open = cs.filter((c) => c.status !== 'resolved');
  const live = open.filter((c) => c.status !== 'new');
  const late = live.filter((c) => jobInfo(c, now).late);
  const unassigned = cs.filter(isUnassigned);
  const days = [...Array(14)].map((_, i) => t0 - (13 - i) * D_DAY);
  const created = days.map((d) => cs.filter((c) => c.createdMs >= d && c.createdMs < d + D_DAY).length);
  const resolved = days.map((d) => cs.filter((c) => c.status === 'resolved' && c.resolvedMs >= d && c.resolvedMs < d + D_DAY).length);
  const done30 = cs.filter((c) => c.status === 'resolved' && c.resolvedMs >= now - 30 * D_DAY);
  const inSla = done30.filter((c) => jobInfo(c, now).st === 'done').length;
  const rated = done30.filter((c) => c.rating > 0);
  const durs = (a, b) => cs.filter((c) => c.status === 'resolved' && c.resolvedMs >= a && c.resolvedMs < b && workStart(c) && c.resolvedMs - workStart(c) >= 0).map((c) => c.resolvedMs - workStart(c));
  return {
    now, t0, cs, open, live, late, unassigned, days, created, resolved,
    sla: done30.length ? Math.round((inSla / done30.length) * 100) : null, done30: done30.length,
    rating: rated.length ? mean(rated.map((c) => c.rating)) : null, ratedN: rated.length,
    dur7: mean(durs(now - 7 * D_DAY, now + 1)), durPrev: mean(durs(now - 14 * D_DAY, now - 7 * D_DAY)),
    oldestUn: unassigned.reduce((m, c) => Math.max(m, now - (c.routedMs || c.createdMs)), 0),
    oldestLate: late.reduce((m, c) => Math.max(m, jobInfo(c, now).over), 0),
  };
}

function dashAttention(d) {
  const out = [];
  d.cs.forEach((c) => {
    const r = [], f = {}; let s = 0, i = null;
    if (c.status === 'new') {
      const age = d.now - c.createdMs;
      if (age > 3600000) { r.push(['warn', '📥 بانتظار التحليل منذ ' + fmtD(age)]); s += 15 + Math.min(20, age / 3600000); f.nw = 1; }
    } else if (c.status !== 'resolved') {
      i = jobInfo(c, d.now);
      if (i.late) { r.push(['bad', '🔴 متأخرة ' + fmtD(i.over)]); s += 40 + Math.min(30, i.over / 3600000); f.late = 1; }
      if (i.st === 'unassigned') { r.push(['warn', '📌 غير مسندة منذ ' + fmtD(i.age)]); s += 25; f.un = 1; }
      if (i.st === 'blocked') { r.push(['warn', '↩️ أعادها الكادر: ' + c.blockedReason]); s += 25; f.blk = 1; }
      if (r.length && c.priority === 'urgent') { r.push(['bad', 'عاجلة']); s += 20; } else if (r.length && c.priority === 'high') s += 8;
    } else if (c.rating > 0 && c.rating <= 2 && c.resolvedMs > d.now - 3 * D_DAY) {
      r.push(['bad', '⭐ تقييم منخفض (' + c.rating + ')']); s += 30; f.low = 1;
    }
    if (r.length) out.push({ c, r, s, i, f });
  });
  return out.sort((a, b) => b.s - a.s);
}

// ---------- مكوّنات صغيرة ----------
function spark(vals, cls) {
  const W = 92, H = 30, n = vals.length, mx = Math.max(1, ...vals);
  const pts = vals.map((v, i) => [(i * (W - 4)) / (n - 1) + 2, H - 3 - (v / mx) * (H - 8)]);
  return svg_('svg', { class: 'dk-spark ' + (cls || ''), viewBox: '0 0 ' + W + ' ' + H, width: W, height: H },
    svg_('polyline', { points: pts.map((p) => p.join(',')).join(' '), fill: 'none', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
    svg_('circle', { cx: pts[n - 1][0], cy: pts[n - 1][1], r: 2.6 }));
}
function kpiCard(o) {
  return h('div', { class: 'dk dk-click tone-' + o.tone, title: 'اضغط لعرض الشكاوى', onclick: () => dashList(o.label, o.items) },
    h('div', { class: 'dk-top' }, h('span', { class: 'dk-ico' }, o.icon), h('span', { class: 'dk-l' }, o.label)),
    h('div', { class: 'dk-v' }, o.value, o.unit ? h('small', {}, o.unit) : ''),
    h('div', { class: 'dk-row' }, h('span', { class: 'dk-sub' }, o.sub || ''), o.spark ? spark(o.spark) : ''));
}
const delta = (p, goodWhenDown) => {
  if (!p) return '=';
  const good = goodWhenDown ? p < 0 : p > 0;
  return h('span', { class: 'dk-delta ' + (good ? 'g' : 'b') }, (p > 0 ? '▲ ' : '▼ ') + Math.abs(p) + '%');
};

function lineChart(d) {
  const W = 640, H = 210, P = { l: 30, r: 12, t: 12, b: 26 }, n = d.days.length;
  const mx = Math.max(4, ...d.created, ...d.resolved);
  const x = (i) => P.l + (i * (W - P.l - P.r)) / (n - 1), y = (v) => H - P.b - (v / mx) * (H - P.t - P.b);
  const line = (arr) => arr.map((v, i) => x(i) + ',' + y(v)).join(' ');
  const g = svg_('svg', { class: 'dc-chart', viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'xMidYMid meet' });
  for (let k = 0; k <= 4; k++) {
    const v = Math.round((mx * k) / 4), yy = y((mx * k) / 4);
    g.append(svg_('line', { class: 'dc-grid', x1: P.l, x2: W - P.r, y1: yy, y2: yy }));
    const t = svg_('text', { class: 'dc-axis', x: P.l - 6, y: yy + 4, 'text-anchor': 'end' }); t.textContent = v; g.append(t);
  }
  d.days.forEach((dd, i) => { if (i % 2 === 0 || i === n - 1) { const t = svg_('text', { class: 'dc-axis', x: x(i), y: H - 7, 'text-anchor': 'middle' }); const dt = new Date(dd); t.textContent = dt.getDate() + '/' + (dt.getMonth() + 1); g.append(t); } });
  g.append(svg_('polygon', { class: 'dc-area-a', points: x(0) + ',' + y(0) + ' ' + line(d.created) + ' ' + x(n - 1) + ',' + y(0) }));
  g.append(svg_('polyline', { class: 'dc-line-a', points: line(d.created), fill: 'none' }));
  g.append(svg_('polyline', { class: 'dc-line-b', points: line(d.resolved), fill: 'none' }));
  const openDay = (day, i, done) => dashList((done ? 'أُنجزت' : 'وردت') + ' — ' + day, () => {
    const a = d.days[i];
    return dashScope().filter((c) => { const t = done ? (c.status === 'resolved' ? c.resolvedMs : 0) : c.createdMs; return t >= a && t < a + D_DAY; });
  });
  d.days.forEach((dd, i) => {
    const day = new Date(dd).toLocaleDateString(DLOC, { weekday: 'long', day: 'numeric', month: 'long' });
    const a = svg_('circle', { class: 'dc-dot-a', cx: x(i), cy: y(d.created[i]), r: 5 }, svTitle(day + ' — وردت: ' + d.created[i]));
    const b = svg_('circle', { class: 'dc-dot-b', cx: x(i), cy: y(d.resolved[i]), r: 3.4 }, svTitle(day + ' — أُنجزت: ' + d.resolved[i]));
    a.addEventListener('click', () => openDay(day, i, false));
    b.addEventListener('click', () => openDay(day, i, true));
    g.append(a, b);
  });
  return g;
}

function donut(d) {
  const priOf = (c) => (PRI[c.priority] ? c.priority : 'medium');
  const openPri = (p) => dashList('المفتوحة — أولوية ' + PRI[p], () => dashCompute().open.filter((c) => priOf(c) === p));
  const by = ['urgent', 'high', 'medium', 'low'].map((p) => [p, d.open.filter((c) => priOf(c) === p).length]);
  const tot = by.reduce((a, b) => a + b[1], 0), R = 52, C = 2 * Math.PI * R;
  let off = 0;
  const g = svg_('svg', { class: 'dc-donut', viewBox: '0 0 140 140' }, svg_('circle', { class: 'dc-ring-bg', cx: 70, cy: 70, r: R, fill: 'none', 'stroke-width': 18 }));
  by.forEach(([p, n]) => {
    if (!n) return;
    const len = (n / tot) * C;
    const seg = svg_('circle', { class: 'dc-seg dc-p-' + p, cx: 70, cy: 70, r: R, fill: 'none', 'stroke-width': 18, 'stroke-dasharray': len + ' ' + (C - len), 'stroke-dashoffset': -off, transform: 'rotate(-90 70 70)' }, svTitle(PRI[p] + ': ' + n));
    seg.addEventListener('click', () => openPri(p));
    g.append(seg);
    off += len;
  });
  const t1 = svg_('text', { class: 'dc-donut-n', x: 70, y: 74, 'text-anchor': 'middle' }); t1.textContent = tot; g.append(t1);
  const t2 = svg_('text', { class: 'dc-donut-l', x: 70, y: 92, 'text-anchor': 'middle' }); t2.textContent = 'مفتوحة'; g.append(t2);
  return h('div', { class: 'dc-donut-wrap' }, g,
    h('ul', { class: 'dc-legend' }, ...by.map(([p, n]) => h('li', { class: 'dc-click', onclick: () => openPri(p) }, h('i', { class: 'dc-sw dc-bg-' + p }), PRI[p], h('b', {}, dnum(n))))));
}

function topAreas(d) {
  const m = new Map();
  d.cs.filter((c) => c.createdMs >= d.now - 30 * D_DAY).forEach((c) => { const id = areaKey(c.area); const e = m.get(id) || [areaName(c.area) || 'غير محدد', 0, id]; e[1]++; m.set(id, e); });
  const rows = [...m.values()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (!rows.length) return h('p', { class: 'small' }, 'لا بيانات.');
  const mx = rows[0][1];
  return h('div', { class: 'dc-bars' }, ...rows.map(([k, n, id]) => {
    const bar = h('i', {}); bar.style.setProperty('--w', Math.max(4, (n / mx) * 100) + '%');
    return h('div', { class: 'dc-bar dc-click', onclick: () => dashList('شكاوى: ' + k + ' (30 يوماً)', () => dashScope().filter((c) => c.createdMs >= Date.now() - 30 * D_DAY && areaKey(c.area) === id)) }, h('span', { class: 'dc-bn' }, k), h('span', { class: 'dc-bt' }, bar), h('b', {}, dnum(n)));
  }));
}

function crewStrip(d) {
  const depts = dash.dept ? [dash.dept] : (settings.departments || []);
  const rows = [];
  depts.forEach((dep) => csCrewsOf(dep).forEach((k) => {
    const mine = list.filter((c) => c.department === dep && c.crew === k.name);
    const opens = mine.filter((c) => c.status !== 'resolved');
    const late = opens.some((c) => jobInfo(c, d.now).late);
    const doneToday = mine.filter((c) => c.status === 'resolved' && c.resolvedMs >= d.t0).length;
    rows.push({ dep, k, n: opens.length, late, doneToday, st: late ? 0 : opens.length ? 1 : 2 });
  }));
  rows.sort((a, b) => a.st - b.st || b.n - a.n);
  const cnt = [0, 1, 2].map((s) => rows.filter((r) => r.st === s).length);
  const shown = dash.crewF === null ? rows : rows.filter((r) => r.st === dash.crewF);
  return h('div', {},
    h('div', { class: 'dc-chips' }, ...[['bad', '🔴 متأخر '], ['info', '🔧 مشغول '], ['ok', '🟢 متاح ']].map(([cls, t], s) =>
      h('button', { class: 'dc-chip pick ' + cls + (dash.crewF === s ? ' on' : ''), onclick: () => { dash.crewF = dash.crewF === s ? null : s; render(); } }, t + dnum(cnt[s])))),
    rows.length ? h('div', { class: 'dc-crews' }, ...shown.slice(0, 18).map((r) => h('div', { class: 'dc-crew dc-click st' + r.st, title: r.k.person || '',
      onclick: () => dashList(r.k.name + ' • ' + r.dep + ' (المفتوحة ومنجزات اليوم)', () => list.filter((c) => c.department === r.dep && c.crew === r.k.name && (c.status !== 'resolved' || c.resolvedMs >= dsod()))) },
      h('i', { class: 'dc-dot' }), h('span', { class: 'dc-cn' }, r.k.name + (depts.length > 1 ? ' • ' + r.dep : '')),
      h('small', {}, r.n + ' مفتوح • ✔' + r.doneToday)))) : h('p', { class: 'small' }, 'لا كوادر مسجلة.'),
    shown.length > 18 ? h('p', { class: 'small' }, '+' + (shown.length - 18) + ' كوادر أخرى') : '');
}

// ---------- قائمة «تحتاج تدخلاً الآن» ----------
const ATT_F = [['all', 'الكل'], ['late', '🔴 متأخرة'], ['un', '📌 غير مسندة'], ['blk', '↩️ أعادها كادر'], ['nw', '📥 بانتظار التحليل'], ['low', '⭐ تقييم منخفض']];
function attentionList(d) {
  const all = dashAttention(d);
  if (!all.length) return h('div', { class: 'dc-empty' }, '✅ لا شيء يحتاج تدخلاً الآن');
  const cnt = (k) => (k === 'all' ? all.length : all.filter((x) => x.f[k]).length);
  if (dash.att !== 'all' && !cnt(dash.att)) dash.att = 'all';
  const items = dash.att === 'all' ? all : all.filter((x) => x.f[dash.att]);
  const chips = h('div', { class: 'dc-chips dc-fl' }, ...ATT_F.filter(([k]) => k === 'all' || cnt(k)).map(([k, t]) =>
    h('button', { class: 'dc-chip btn' + (dash.att === k ? ' on' : ''), onclick: () => { dash.att = k; render(); } }, t + ' ' + dnum(cnt(k)))));
  return h('div', { class: 'dc-att' }, chips,
    h('div', { class: 'dc-att-list' },
      ...items.slice(0, 30).map((x) => {
      const c = x.c, sug = x.i && x.i.st === 'unassigned' ? suggestCrews(c)[0] : null;
      const msg = h('span', { class: 'small' });
      const act = sug ? h('button', { class: 'act org-btn', title: sug.why.join(' • '), onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; msg.textContent = '...';
        const r = await window.api.assignCrew(c.id, sug.name);
        if (r && r.ok) msg.textContent = '✅ أُسندت'; else { msg.textContent = '❌ ' + ((r && r.error) || 'تعذّر'); b.disabled = false; }
      } }, '✅ إسناد لـ ' + sug.name) : '';
      return h('div', { class: 'dc-ai' },
        h('div', { class: 'dc-ai-t' }, h('i', { class: 'dc-sw dc-bg-' + (PRI[c.priority] ? c.priority : 'medium') }), h('b', {}, c.title || 'شكوى'),
          h('small', {}, [c.department, c.area].filter(Boolean).join(' • '))),
        h('div', { class: 'dc-reasons' }, ...x.r.map(([k, t]) => h('span', { class: 'dc-r ' + k }, t))),
        h('div', { class: 'dc-ai-a' }, h('button', { class: 'act', onclick: () => dashOpen(c) }, '📄 فتح'), act, msg));
    })));
}

// ---------- نافذة قائمة الشكاوى (عند الضغط على رقم أو عنصر) ----------
const dashScope = () => list.filter((c) => !dash.dept || c.department === dash.dept);
function dashFillList() {
  if (!dash.lv) return;
  const { body, head, title, get } = dash.lv, top = body.scrollTop, now = Date.now();
  const items = [...get()].sort((a, b) => b.createdMs - a.createdMs);
  head.textContent = title + ' — ' + dnum(items.length) + ' شكوى';
  body.replaceChildren(...(items.length ? items.map((c) => {
    const i = c.status !== 'new' ? jobInfo(c, now) : null;
    return h('button', { class: 'dc-row', onclick: () => dashOpen(c) },
      h('span', { class: 'dc-ai-t' }, h('i', { class: 'dc-sw dc-bg-' + (PRI[c.priority] ? c.priority : 'medium') }), h('b', {}, c.title || 'شكوى')),
      h('small', {}, [c.department, c.area, c.crew, STATUS[c.status], c.createdMs ? fmtT(c.createdMs) : '', c.rating ? '⭐ ' + c.rating : ''].filter(Boolean).join(' • ')),
      i && i.late && c.status !== 'resolved' ? h('span', { class: 'dc-r bad' }, '🔴 متأخرة ' + fmtD(i.over)) : '');
  }) : [h('p', { class: 'small' }, 'لا توجد شكاوى.')]));
  body.scrollTop = top;
}
function dashListClose() { if (dash.lv) { dash.lv.el.remove(); dash.lv = null; } }
function dashList(title, get) {
  dashListClose();
  const head = h('b', {}), body = h('div', { class: 'dash-ov-body dc-rows' });
  const el = h('div', { class: 'gm-ov', onclick: (e) => { if (e.target === el) dashListClose(); } },
    h('div', { class: 'gm-box' }, h('div', { class: 'gm-head' }, head, h('button', { class: 'act', onclick: dashListClose }, '✖ إغلاق')), body));
  dash.lv = { el, head, body, title, get };
  dashFillList();
  document.body.append(el);
}

// ---------- نافذة تفاصيل الشكوى ----------
function dashFillOv() {
  dashFillList();
  if (!dash.ov) return;
  const c = list.find((x) => x.id === dash.ov.id);
  dash.ov.body.replaceChildren(c ? card(c) : h('p', {}, 'الشكوى غير موجودة.'));
}
function dashClose() { if (dash.ov) { dash.ov.el.remove(); dash.ov = null; } }
function dashOpen(c) {
  dashClose();
  openCards.add(c.id);
  const body = h('div', { class: 'dash-ov-body' });
  const el = h('div', { class: 'gm-ov', onclick: (e) => { if (e.target === el) dashClose(); } },
    h('div', { class: 'gm-box' }, h('div', { class: 'gm-head' }, h('b', {}, '📄 تفاصيل الشكوى'), h('button', { class: 'act', onclick: dashClose }, '✖ إغلاق')), body));
  dash.ov = { el, id: c.id, body };
  dashFillOv();
  document.body.append(el);
}
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (dash.ov) dashClose(); else dashListClose(); });
// أي إعادة رسم (وصول بيانات جديدة) تُحدّث النافذة المفتوحة أيضاً
const renderBase = render;
render = function () { renderBase(); dashFillOv(); };

// ---------- الخريطة الحية ----------
function dashDrawMap() {
  if (!dash.map || !dash.layer) return;
  dash.layer.clearLayers();
  const secs = (settings.sectors || []).filter((s) => !dash.dept || s.dept === dash.dept);
  secs.forEach((s) => (s.polys || []).forEach((r) => L.polygon(r, { color: '#6366f1', weight: 1.5, dashArray: '5 4', fillOpacity: 0.06 }).bindTooltip(s.name + ' — ' + s.dept, { sticky: true }).addTo(dash.layer)));
  const now = Date.now(), pts = [];
  list.filter((c) => c.status !== 'resolved' && (!dash.dept || c.department === dash.dept) && typeof c.lat === 'number' && typeof c.lng === 'number').forEach((c) => {
    const late = c.status !== 'new' && jobInfo(c, now).late, col = DPRI_COL[PRI[c.priority] ? c.priority : 'medium'];
    const m = L.circleMarker([c.lat, c.lng], { radius: late ? 8 : 6, color: late ? '#7f1d1d' : '#ffffff', weight: late ? 3 : 1.5, fillColor: col, fillOpacity: 0.9 });
    m.bindTooltip((c.title || 'شكوى') + (c.area ? ' — ' + c.area : '') + (late ? ' (متأخرة)' : ''));
    m.on('click', () => dashOpen(c));
    m.addTo(dash.layer);
    pts.push([c.lat, c.lng]);
  });
  const key = dash.dept + '|' + (pts.length > 0);
  if (dash.fitKey !== key && pts.length) { dash.map.fitBounds(pts, { padding: [30, 30], maxZoom: 15 }); dash.fitKey = key; }
}
async function dashEnsureMap() {
  if (dash.map || dash.mapBusy) { if (dash.map) { dashDrawMap(); setTimeout(() => dash.map && dash.map.invalidateSize(), 60); } return; }
  dash.mapBusy = true;
  try { await loadLeaflet(); } catch (e) { dash.mapErr = e.message; dash.mapBusy = false; if (dash.mapEl) dash.mapEl.textContent = '❌ ' + e.message; return; }
  dash.map = L.map(dash.mapEl).setView(GM_DEFAULT_CENTER, 13);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(dash.map);
  dash.layer = L.layerGroup().addTo(dash.map);
  dash.mapBusy = false;
  dashDrawMap();
  setTimeout(() => dash.map && dash.map.invalidateSize(), 120);
}

// ---------- وضع شاشة العرض ----------
function dashTv(on) {
  document.body.classList.toggle('tv', on);
  try { if (on) document.documentElement.requestFullscreen(); else if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { }
  render();
  setTimeout(() => dash.map && dash.map.invalidateSize(), 250);
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('tv')) { document.body.classList.remove('tv'); if (tab === 'dash') render(); } });

// ---------- الصفحة ----------
function renderDash() {
  const d = dashCompute();
  const tv = document.body.classList.contains('tv');
  const dayName = new Date().toLocaleDateString(DLOC, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const deptSel = h('select', { onchange: (e) => { dash.dept = e.target.value; dash.fitKey = null; render(); } },
    h('option', { value: '' }, 'كل الأقسام'), ...(settings.departments || []).map((x) => h('option', { value: x }, x)));
  deptSel.value = dash.dept;
  const bar = h('div', { class: 'dash-bar' },
    h('div', {}, h('b', { class: 'dash-h' }, 'لوحة القيادة'), h('small', {}, dayName + ' • آخر تحديث ' + new Date().toLocaleTimeString(DLOC, { hour: '2-digit', minute: '2-digit' }))),
    h('div', { class: 'dash-ctl' }, deptSel,
      h('button', { class: 'act org-btn', onclick: () => dashTv(!tv) }, tv ? '⤫ إنهاء وضع العرض' : '🖥 وضع شاشة العرض')));

  const todayDelta = dpct(d.created[13], d.created[12]);
  const durP = d.dur7 !== null && d.durPrev ? dpct(d.dur7, d.durPrev) : 0;
  const lateP = d.live.length ? Math.round((d.late.length / d.live.length) * 100) : 0;
  const kpis = h('div', { class: 'dash-kpis' },
    kpiCard({ tone: 'info', icon: '📨', label: 'شكاوى اليوم', items: () => dashScope().filter((c) => c.createdMs >= dsod()), value: dnum(d.created[13]), sub: h('span', {}, delta(todayDelta, false), ' عن أمس (' + dnum(d.created[12]) + ')'), spark: d.created.slice(-7) }),
    kpiCard({ tone: 'info', icon: '📂', label: 'المفتوحة', items: () => dashCompute().open, value: dnum(d.open.length), sub: dnum(d.live.length) + ' قيد المعالجة • ' + dnum(d.open.length - d.live.length) + ' بانتظار التحليل' }),
    kpiCard({ tone: d.late.length ? 'bad' : 'ok', icon: '⏰', label: 'متأخرة', items: () => dashCompute().late, value: dnum(d.late.length), sub: d.late.length ? 'أقدمها متأخرة ' + fmtD(d.oldestLate) + ' • ' + lateP + '%' : 'لا تأخير 👌' }),
    kpiCard({ tone: d.unassigned.length ? 'warn' : 'ok', icon: '📌', label: 'غير مسندة', items: () => dashCompute().unassigned, value: dnum(d.unassigned.length), sub: d.unassigned.length ? 'أقدمها منذ ' + fmtD(d.oldestUn) : 'كلها مسندة' }),
    kpiCard({ tone: d.sla === null ? 'info' : d.sla >= 90 ? 'ok' : d.sla >= 75 ? 'warn' : 'bad', icon: '🎯', label: 'الإنجاز ضمن المهلة', items: () => dashScope().filter((c) => c.status === 'resolved' && c.resolvedMs >= Date.now() - 30 * D_DAY), value: d.sla === null ? '—' : dnum(d.sla), unit: d.sla === null ? '' : '%', sub: dnum(d.done30) + ' منجزة (30 يوماً)' + (d.dur7 !== null ? ' • متوسط ' + fmtD(d.dur7) : '') }),
    kpiCard({ tone: d.rating === null ? 'info' : d.rating >= 4 ? 'ok' : d.rating >= 3 ? 'warn' : 'bad', icon: '⭐', label: 'رضا المواطنين', items: () => dashScope().filter((c) => c.status === 'resolved' && c.resolvedMs >= Date.now() - 30 * D_DAY && c.rating > 0), value: d.rating === null ? '—' : d.rating.toFixed(1), unit: d.rating === null ? '' : '/5', sub: dnum(d.ratedN) + ' تقييم (30 يوماً)' }));

  if (!dash.mapEl) dash.mapEl = h('div', { class: 'dash-map' });
  const mapCard = h('div', { class: 'dc dc-map' },
    h('div', { class: 'dc-hd' }, h('b', {}, '🗺 الخريطة الحية'),
      h('span', { class: 'dc-lg' }, ...[['urgent', 'عاجلة'], ['high', 'عالية'], ['medium', 'متوسطة'], ['low', 'منخفضة']].map(([p, t]) => h('span', {}, h('i', { class: 'dc-sw dc-bg-' + p }), t)), h('span', {}, h('i', { class: 'dc-sw dc-late' }), 'متأخرة'))),
    dash.mapEl);

  const grid = h('div', { class: 'dash-grid' },
    mapCard,
    h('div', { class: 'dc' }, h('div', { class: 'dc-hd' }, h('b', {}, '🚨 تحتاج تدخلاً الآن')), attentionList(d)),
    h('div', { class: 'dc' }, h('div', { class: 'dc-hd' }, h('b', {}, '📈 الوارد والمنجز — آخر 14 يوماً'),
      h('span', { class: 'dc-lg' }, h('span', {}, h('i', { class: 'dc-sw dc-bg-a' }), 'وردت'), h('span', {}, h('i', { class: 'dc-sw dc-bg-b' }), 'أُنجزت'))), lineChart(d)),
    h('div', { class: 'dc' }, h('div', { class: 'dc-hd' }, h('b', {}, '👷 الكوادر الآن')), crewStrip(d)),
    h('div', { class: 'dc' }, h('div', { class: 'dc-hd' }, h('b', {}, '🎚 المفتوحة حسب الأولوية')), donut(d)),
    h('div', { class: 'dc' }, h('div', { class: 'dc-hd' }, h('b', {}, '📍 أكثر الأحياء شكاوى (30 يوماً)')), topAreas(d)));

  setTimeout(dashEnsureMap, 0);
  return [bar, kpis, grid];
}
setInterval(() => { if (tab === 'dash') render(); }, 30000);
if (tab === 'dash') render(); // تحميل هذا الملف بعد أول رسم: أعد الرسم
