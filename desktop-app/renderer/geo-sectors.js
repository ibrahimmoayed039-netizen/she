// ---------------- حدود القواطع على الخريطة ----------------
// كل قاطع يمكن أن يملك نطاقاً: مضلعات تُرسم على الخريطة وتُحفظ في الإعدادات (settings.sectors[i].polys = [[[lat,lng],...], ...]).
// تُسنَد الشكوى تلقائياً إلى القاطع الذي يقع موقعها داخل نطاقه (انظر sectorByGeo في renderer.js).
// الخريطة: Leaflet + OpenStreetMap تُحمَّل من الإنترنت عند أول فتح فقط.
const LEAFLET_V = '1.9.4';
let leafletP = null;
function loadLeaflet() {
  if (window.L && window.L.map) return Promise.resolve();
  if (leafletP) return leafletP;
  leafletP = new Promise((res, rej) => {
    const base = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/' + LEAFLET_V + '/';
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = base + 'leaflet.css';
    document.head.append(css);
    const s = document.createElement('script');
    s.src = base + 'leaflet.js';
    s.onload = () => res();
    s.onerror = () => { leafletP = null; rej(new Error('تعذّر تحميل الخريطة، تحقق من الاتصال بالإنترنت')); };
    document.head.append(s);
  });
  return leafletP;
}

const GM_DEFAULT_CENTER = [33.3152, 44.3661];
const ringCenter = (r) => [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];

async function openSectorMap(dept, secName) {
  const sec = sectorsOf(dept).find((x) => x.name === secName);
  if (!sec) return;
  const msg = h('span', { class: 'gm-msg' }, 'جارٍ تحميل الخريطة...');
  const mapDiv = h('div', { class: 'gm-map' });
  const side = h('div', { class: 'gm-side' });
  const btn = (t, f, cls) => h('button', { class: 'act ' + (cls || ''), onclick: f }, t);
  let rings = (sec.polys || []).map((r) => r.map((p) => [p[0], p[1]]));
  let draft = [];
  let drawing = false;
  let map, ringLayer, draftLayer, bDraw, bFinish, bUndo, bCancel;

  const ov = h('div', { class: 'gm-ov' });
  const close = () => { try { map && map.remove(); } catch (e) { } ov.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);

  function paintSide() {
    const mine = (settings.sectors || []).filter((x) => x.dept === dept);
    const inThis = (c) => rings.some((r) => inRing(c.lat, c.lng, r));
    const pts = (typeof list !== 'undefined' ? list : []).filter((c) => c.department === dept && typeof c.lat === 'number' && typeof c.lng === 'number');
    side.replaceChildren(
      h('b', {}, '📐 نطاق «' + secName + '»'),
      rings.length ? h('div', {}, ...rings.map((r, i) => h('div', { class: 'gm-ring' }, h('span', {}, 'مضلع ' + (i + 1) + ' (' + r.length + ' نقطة)'),
        h('a', { href: '#', title: 'حذف المضلع', onclick: (e) => { e.preventDefault(); rings.splice(i, 1); redraw(); } }, '🗑'))))
        : h('p', { class: 'small' }, 'لم يُرسم نطاق بعد. اضغط «رسم مضلع جديد» ثم انقر على الخريطة لتحديد زوايا المنطقة.'),
      pts.length ? h('p', { class: 'small' }, '📍 ' + pts.filter(inThis).length + ' من ' + pts.length + ' شكوى (لها موقع) تقع داخل هذا النطاق حالياً.') : '',
      mine.length > 1 ? h('p', { class: 'small' }, 'النطاقات الرمادية لقواطع أخرى في القسم. عند التداخل يُعتمد أول قاطع تطابق.') : '');
  }

  function redraw() {
    ringLayer.clearLayers(); draftLayer.clearLayers();
    // نطاقات القواطع الأخرى في القسم
    (settings.sectors || []).filter((x) => x.dept === dept && x.name !== secName).forEach((x) => (x.polys || []).forEach((r) => {
      L.polygon(r, { color: '#64748b', weight: 1.5, dashArray: '5 4', fillOpacity: 0.08, interactive: false }).bindTooltip(x.name, { sticky: true }).addTo(ringLayer);
    }));
    rings.forEach((r) => L.polygon(r, { color: '#2563eb', weight: 2.5, fillOpacity: 0.18, interactive: false }).addTo(ringLayer));
    // نقاط الشكاوى (لها موقع) في القسم
    (typeof list !== 'undefined' ? list : []).filter((c) => c.department === dept && typeof c.lat === 'number' && typeof c.lng === 'number').slice(0, 400).forEach((c) => {
      const ok = rings.some((r) => inRing(c.lat, c.lng, r));
      L.circleMarker([c.lat, c.lng], { radius: 4, color: ok ? '#15803d' : '#c2410c', weight: 1, fillOpacity: 0.85 }).bindTooltip(c.title || 'شكوى').addTo(ringLayer);
    });
    // الرسم الجاري
    if (draft.length) {
      L.polyline(draft, { color: '#7c3aed', weight: 2.5, dashArray: '6 4' }).addTo(draftLayer);
      draft.forEach((p) => L.circleMarker(p, { radius: 5, color: '#7c3aed', fillOpacity: 1 }).addTo(draftLayer));
    }
    bFinish.disabled = draft.length < 3; bUndo.disabled = !draft.length; bCancel.disabled = !drawing;
    bDraw.textContent = drawing ? '✏️ انقر على الخريطة لإضافة نقاط...' : '✏️ رسم مضلع جديد';
    paintSide();
  }

  bDraw = btn('✏️ رسم مضلع جديد', () => { drawing = true; draft = []; msg.textContent = 'انقر على الخريطة لتحديد زوايا النطاق، ثم اضغط «إنهاء المضلع».'; msg.className = 'gm-msg'; redraw(); }, 'primary');
  bFinish = btn('✅ إنهاء المضلع', () => { if (draft.length < 3) return; rings.push(draft); draft = []; drawing = false; msg.textContent = ''; redraw(); });
  bUndo = btn('↩ تراجع عن نقطة', () => { draft.pop(); redraw(); });
  bCancel = btn('✖ إلغاء الرسم', () => { draft = []; drawing = false; msg.textContent = ''; redraw(); });
  const bFit = btn('🎯 تركيز', () => { const pts = rings.flat(); if (pts.length) map.fitBounds(pts); });

  const save = async () => {
    if (drawing && draft.length >= 3) { rings.push(draft); draft = []; drawing = false; }
    close();
    await saveSectors((settings.sectors || []).map((x) => (x.dept === dept && x.name === secName ? { ...x, polys: rings } : x)),
      rings.length ? 'حُفظ نطاق القاطع «' + secName + '» (' + rings.length + ' مضلع)' : 'أُزيل نطاق القاطع «' + secName + '»', dept);
  };

  ov.append(h('div', { class: 'gm-box' },
    h('div', { class: 'gm-head' }, h('b', {}, '🗺 نطاق القاطع «' + secName + '» — ' + dept), btn('✖ إغلاق', close)),
    h('div', { class: 'gm-tools' }, bDraw, bFinish, bUndo, bCancel, bFit, msg),
    h('div', { class: 'gm-body' }, mapDiv, side),
    h('div', { class: 'gm-foot' }, h('span', { class: 'small' }, 'الشكوى التي يقع موقعها داخل النطاق تُسنَد تلقائياً إلى هذا القاطع.'), btn('💾 حفظ النطاق', save, 'primary'))));
  document.body.append(ov);

  try { await loadLeaflet(); } catch (e) { msg.textContent = '❌ ' + e.message; msg.className = 'gm-msg err'; return; }
  msg.textContent = '';
  const pts = (typeof list !== 'undefined' ? list : []).filter((c) => c.department === dept && typeof c.lat === 'number' && typeof c.lng === 'number');
  const center = rings.length ? ringCenter(rings[0]) : pts.length ? [pts.reduce((a, c) => a + c.lat, 0) / pts.length, pts.reduce((a, c) => a + c.lng, 0) / pts.length] : GM_DEFAULT_CENTER;
  map = L.map(mapDiv).setView(center, 14);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  ringLayer = L.layerGroup().addTo(map); draftLayer = L.layerGroup().addTo(map);
  map.on('click', (e) => { if (!drawing) return; draft.push([+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)]); redraw(); });
  if (rings.length) map.fitBounds(rings.flat());
  redraw();
  setTimeout(() => map.invalidateSize(), 150);
}
