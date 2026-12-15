// ---------------- المواد المقترحة (اقتراح فقط — لا قرار ولا تجهيز تلقائي) ----------------
// يعتمد على الأعمال السابقة التي كتب الكادر موادها، ويقارن المعنى بنموذج BGE-M3 (Ollama).
const matSug = {}; // id -> { loading, res }

async function matSuggestRun(id) {
  matSug[id] = { loading: true };
  render();
  let r;
  try { r = await window.api.suggestMaterials(id); } catch (e) { r = { ok: false, error: e.message || String(e) }; }
  matSug[id] = { res: r };
  render();
}

function matSuggestBox(c) {
  if (!c.department || c.repairable === false || c.materials || !['routed', 'in_progress'].includes(c.status)) return '';
  const s = matSug[c.id];
  const btn = h('button', { class: 'act org-btn', disabled: !!(s && s.loading), onclick: () => matSuggestRun(c.id) },
    s && s.loading ? '⏳ جارٍ البحث في الأعمال السابقة...' : (s && s.res ? '🔄 تحديث الاقتراح' : '💡 اقتراح المواد المتوقعة'));
  const box = h('div', { class: 'matsug' }, h('div', { class: 'matsug-head' }, btn, h('span', { class: 'small' }, 'اقتراح من أعمال سابقة مشابهة — القرار للكادر والإدارة')));
  if (!s || s.loading) return box;
  const r = s.res;
  if (!r || !r.ok) { box.appendChild(h('div', { class: 'chat-err' }, '⚠️ ' + ((r && r.error) || 'تعذّر الاقتراح'))); return box; }
  if (r.note) box.appendChild(h('p', { class: r.weak ? 'rep no' : 'small' }, r.note));
  if (r.items.length) {
    box.appendChild(h('ul', { class: 'matsug-list' }, ...r.items.slice(0, 12).map((it) =>
      h('li', { class: it.count >= 2 ? 'strong' : '' },
        h('b', {}, it.name), ' ',
        h('span', { class: 'small' }, '— ' + it.count + ' من ' + it.of + ' حالات مشابهة' + (it.qtys.length > 1 ? ' (كميات سابقة: ' + it.qtys.join(' | ') + ')' : ''))))));
  }
  if (r.cases && r.cases.length) {
    box.appendChild(h('details', { class: 'matsug-cases' }, h('summary', {}, 'الحالات المشابهة المعتمدة (' + r.cases.length + ')'),
      ...r.cases.map((k) => h('p', { class: 'small' }, k.sim + '% — ' + (k.title || '').slice(0, 70) + (k.area ? ' [' + k.area + ']' : '') + ' ← ' + k.materials))));
  }
  return box;
}

// توقع مواد الشكاوى المفتوحة للمحادثة: يُحسب عند الطلب فقط ويُرفق بملخص البيانات
let matForecast = null, matForecastErr = '';
async function matForecastEnsure() {
  let r;
  try { r = await window.api.forecastMaterials(); } catch (e) { r = { ok: false, error: e.message || String(e) }; }
  matForecast = r && r.ok ? r : null;
  matForecastErr = r && r.ok ? '' : ((r && r.error) || 'خطأ غير معروف');
  return r;
}
function matForecastDigest() {
  const f = matForecast;
  if (!f) return matForecastErr ? '\n## توقع المواد\nتعذّر حساب التوقع الآن: ' + matForecastErr + ' (أخبر المدير بذلك صراحة)' : '';
  const out = ['', '## توقع المواد للشكاوى المفتوحة (اقتراح من التشابه مع أعمال سابقة، وليس قراراً)'];
  if (!f.items.length) { out.push(f.note || 'لا يوجد توقع.'); return out.join('\n'); }
  out.push(`عدد الشكاوى المفتوحة بلا تقرير مواد: ${f.n} | عدد التي وُجد لها أعمال مشابهة: ${f.used} | عدد الأعمال السابقة بمواد: ${f.basedOn}`);
  out.push('الكمية المتوقعة = مجموع احتمالات ظهور المادة (عدد مرات ظهورها بين الحالات المشابهة ÷ عدد الحالات) عبر كل الشكاوى المفتوحة؛ ليست كمية فعلية.');
  f.items.forEach((it) => out.push(`- ${it.name} | متوقعة في نحو ${it.expected} من الأعمال | تظهر لـ ${it.complaints} شكوى | ${it.depts.join('، ')}`));
  return out.join('\n');
}

// مواد الأعمال السابقة حسب القسم (عدّ بسيط بلا ذكاء اصطناعي)
function matHistoryDigest(cs) {
  const done = cs.filter((c) => c.repairable === true && String(c.materials || '').trim() && c.department);
  if (!done.length) return '';
  const norm = (s) => chNorm(s).replace(/[0-9]+([.,][0-9]+)?/g, ' ').replace(/[^\u0621-\u064Aa-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const out = ['', '## المواد المطلوبة في تقارير الكشف السابقة (عدد الأعمال التي ذُكرت فيها المادة)'];
  [...chGroup(done, (c) => c.department).entries()].forEach(([d, v]) => {
    const m = new Map();
    v.forEach((c) => {
      const seen = new Set();
      String(c.materials).split(/[،,؛;\n\r+\/|]+|\s-\s|\sو\s/).map((x) => x.trim()).filter(Boolean).forEach((raw) => {
        const k = norm(raw); if (k.length < 2 || seen.has(k)) return; seen.add(k);
        if (!m.has(k)) m.set(k, { raw, n: 0 }); m.get(k).n++;
      });
    });
    const top = [...m.values()].sort((a, b) => b.n - a.n).slice(0, 12);
    out.push(`- ${d} (${v.length} عملاً بمواد): ` + top.map((t) => `${t.raw} ×${t.n}`).join('، '));
  });
  return out.join('\n');
}
