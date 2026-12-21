// ---------------- اقتراح الكادر الأنسب + الإسناد/التغيير من المدير ----------------
// الحساب في crew-rank.js (مشترك مع الإسناد التلقائي في main.js).
const csPick = {}; // اختيار المدير لكل شكوى (لئلا يضيع عند إعادة الرسم)

function csCrewsOf(dept) {
  const out = new Map();
  (staff || []).filter((s) => s.role === 'crew' && s.crew && (s.departments || []).includes(dept) && s.disabled !== true)
    .forEach((s) => out.set(s.crew, { name: s.crew, person: s.name || '', sector: s.sector || '', areas: Array.isArray(s.areas) ? s.areas : [] }));
  (typeof deptCrewNames === 'function' ? deptCrewNames(dept) : []).forEach((n) => { if (!out.has(n)) out.set(n, { name: n, person: '', sector: '', areas: [] }); });
  return [...out.values()];
}

// كوادر قسم الشكوى مرتبة من الأنسب إلى الأقل (نفس ترتيب الإسناد التلقائي)
function suggestCrews(c) {
  const dept = c.department;
  return CrewRank.rank(c, csCrewsOf(dept), list.filter((x) => x.department === dept), sectorsOf(dept));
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
