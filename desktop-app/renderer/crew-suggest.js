// ---------------- اقتراح الكادر الأنسب + الإسناد/التغيير من المدير ----------------
// الترتيب: 1) تطابق القاطع/الحي مع موقع الشكوى  2) الأقل انشغالاً والأقرب (كل عمل مفتوح يعادل CS.loadKm كم).
// «موقع الكادر» تقديري: موقع عمله الحالي، وإلا آخر عمل أنجزه، وإلا مركز نطاق قاطعه المرسوم (لا يوجد تتبع حي للكوادر).
const CS = { loadKm: 2, unknownKm: 5 };
const csPick = {}; // اختيار المدير لكل شكوى (لئلا يضيع عند إعادة الرسم)

function haversineKm(a, b) {
  const R = 6371, rad = (x) => (x * Math.PI) / 180;
  const dLa = rad(b[0] - a[0]), dLn = rad(b[1] - a[1]);
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const hasLoc = (c) => typeof c.lat === 'number' && typeof c.lng === 'number';

function csCrewsOf(dept) {
  const out = new Map();
  (staff || []).filter((s) => s.role === 'crew' && s.crew && (s.departments || []).includes(dept) && s.disabled !== true)
    .forEach((s) => out.set(s.crew, { name: s.crew, person: s.name || '', sector: s.sector || '', areas: Array.isArray(s.areas) ? s.areas : [] }));
  (typeof deptCrewNames === 'function' ? deptCrewNames(dept) : []).forEach((n) => { if (!out.has(n)) out.set(n, { name: n, person: '', sector: '', areas: [] }); });
  return [...out.values()];
}

function csCrewPoint(k, dept) {
  const mine = list.filter((c) => c.department === dept && c.crew === k.name && hasLoc(c));
  const open = mine.filter((c) => c.status !== 'resolved').sort((a, b) => (b.crewMs || 0) - (a.crewMs || 0))[0];
  if (open) return { p: [open.lat, open.lng], kind: 'عمله الحالي' };
  const done = mine.filter((c) => c.status === 'resolved').sort((a, b) => (b.resolvedMs || 0) - (a.resolvedMs || 0))[0];
  if (done) return { p: [done.lat, done.lng], kind: 'آخر عمل أنجزه' };
  const sec = k.sector && sectorsOf(dept).find((x) => x.name === k.sector);
  const ring = sec && (sec.polys || [])[0];
  if (ring && ring.length) return { p: [ring.reduce((a, q) => a + q[0], 0) / ring.length, ring.reduce((a, q) => a + q[1], 0) / ring.length], kind: 'مركز قاطعه' };
  return null;
}

// كوادر قسم الشكوى مرتبة من الأنسب إلى الأقل
function suggestCrews(c) {
  const dept = c.department;
  const geo = sectorByGeo(c);
  const known = !!(geo || c.area);
  const rows = csCrewsOf(dept).map((k) => {
    const open = list.filter((x) => x.department === dept && x.crew === k.name && x.status !== 'resolved').length;
    let group = 1, why = [];
    if (known) {
      const match = geo ? k.sector === geo : k.areas.includes(c.area);
      if (match) { group = 0; why.push(geo ? 'نفس القاطع (حسب الموقع)' : 'يشمل حي الشكوى'); }
      else if (k.sector || k.areas.length) group = 2;
    }
    why.push(open ? 'عنده ' + open + ' ' + (open === 1 ? 'عمل' : 'أعمال') : 'متاح الآن');
    let km = null;
    if (hasLoc(c)) { const pt = csCrewPoint(k, dept); if (pt) { km = haversineKm([c.lat, c.lng], pt.p); why.push('يبعد ~' + km.toFixed(1) + ' كم (' + pt.kind + ')'); } else why.push('موقعه غير معروف'); }
    return { ...k, open, km, group, why, score: open * CS.loadKm + (km === null ? CS.unknownKm : km) };
  });
  return rows.sort((a, b) => a.group - b.group || a.score - b.score || a.name.localeCompare(b.name, 'ar'));
}

function crewAssignBox(c) {
  if (!c.department || !['routed', 'in_progress'].includes(c.status)) return '';
  const all = suggestCrews(c);
  const cand = c.crew ? all.filter((x) => x.name !== c.crew) : all;
  if (!cand.length) return c.crew ? '' : h('p', { class: 'small' }, 'لا كوادر مسجلة لهذا القسم.');
  const best = cand[0].name;
  const chosen = () => (cand.some((x) => x.name === csPick[c.id]) ? csPick[c.id] : best);
  const label = (x) => (x.name === best ? '⭐ ' : '') + x.name + (x.person ? ' (' + x.person + ')' : '');
  const why = h('div', { class: 'small cs-why' });
  const msg = h('span', { class: 'small' });
  const showWhy = () => { const x = cand.find((y) => y.name === chosen()); why.textContent = (x.name === best ? 'المقترح: ' : '') + x.why.join(' • '); };
  const select = h('select', { onchange: (e) => { csPick[c.id] = e.target.value; showWhy(); } },
    ...cand.map((x) => h('option', { value: x.name }, label(x) + ' — ' + (x.open ? x.open + ' أعمال' : 'متاح'))));
  select.value = chosen(); showWhy();
  const go = h('button', { class: 'act org-btn', onclick: async (e) => {
    const b = e.currentTarget; b.disabled = true; msg.textContent = '...';
    const r = await window.api.assignCrew(c.id, select.value);
    if (r && r.ok) { delete csPick[c.id]; msg.textContent = '✅ تم'; } else { msg.textContent = '❌ ' + ((r && r.error) || 'تعذّر الإسناد'); b.disabled = false; }
  } }, c.crew ? '🔄 تغيير الكادر' : '✅ إسناد');
  return h('div', { class: 'cs-box' },
    h('b', { class: 'small' }, c.crew ? '🔄 تغيير الكادر (الحالي: ' + c.crew + ')' : '👷 اقتراح الكادر الأنسب'),
    h('div', { class: 'cs-row' }, select, go, msg), why);
}
