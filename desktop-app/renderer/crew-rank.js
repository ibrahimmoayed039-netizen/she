// ترتيب الكوادر لشكوى ما — منطق مشترك بين برنامج الحاسوب (الواجهة) والإسناد التلقائي (main.js).
// الترتيب: (1) تطابق القاطع مع موقع الشكوى (نطاق الخريطة) وإلا تطابق الحي  (2) ثم الأقل انشغالاً والأقرب:
// كل عمل مفتوح يعادل loadKm كم. «موقع الكادر» تقديري: موقع عمله الحالي، وإلا آخر عمل أنجزه، وإلا مركز نطاق قاطعه.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CrewRank = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const CS = { loadKm: 2, unknownKm: 5 };
  const num = (v) => typeof v === 'number' && isFinite(v);
  const hasLoc = (c) => num(c.lat) && num(c.lng);

  // نقطة داخل مضلع (خوارزمية الشعاع): r = [[lat,lng],...]
  function inRing(lat, lng, r) {
    let ins = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const yi = r[i][0], xi = r[i][1], yj = r[j][0], xj = r[j][1];
      if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  }
  // اسم القاطع (من قواطع قسم الشكوى secs) الذي يقع موقع الشكوى داخل نطاقه ('' إن لم يوجد)
  function sectorByGeo(c, secs) {
    if (!hasLoc(c)) return '';
    const hit = (secs || []).find((x) => (x.polys || []).some((r) => r.length >= 3 && inRing(c.lat, c.lng, r)));
    return hit ? hit.name : '';
  }
  function haversineKm(a, b) {
    const R = 6371, rad = (x) => (x * Math.PI) / 180;
    const dLa = rad(b[0] - a[0]), dLn = rad(b[1] - a[1]);
    const x = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLn / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function crewPoint(k, all, secs) {
    const mine = all.filter((c) => c.crew === k.name && hasLoc(c));
    const open = mine.filter((c) => c.status !== 'resolved').sort((a, b) => (b.crewMs || 0) - (a.crewMs || 0))[0];
    if (open) return { p: [open.lat, open.lng], kind: 'عمله الحالي' };
    const done = mine.filter((c) => c.status === 'resolved').sort((a, b) => (b.resolvedMs || 0) - (a.resolvedMs || 0))[0];
    if (done) return { p: [done.lat, done.lng], kind: 'آخر عمل أنجزه' };
    const sec = k.sector && (secs || []).find((x) => x.name === k.sector);
    const ring = sec && (sec.polys || [])[0];
    if (ring && ring.length) return { p: [ring.reduce((a, q) => a + q[0], 0) / ring.length, ring.reduce((a, q) => a + q[1], 0) / ring.length], kind: 'مركز قاطعه' };
    return null;
  }

  // c: الشكوى {lat,lng,area}  crews: [{name,person,sector,areas}]  all: شكاوى القسم {status,crew,lat,lng,crewMs,resolvedMs}  secs: قواطع القسم
  function rank(c, crews, all, secs, opts) {
    const o = { ...CS, ...(opts || {}) };
    const geo = sectorByGeo(c, secs);
    const known = !!(geo || c.area);
    const rows = crews.map((k) => {
      const areas = Array.isArray(k.areas) ? k.areas : [];
      const open = all.filter((x) => x.crew === k.name && x.status !== 'resolved').length;
      let group = 1;
      const why = [];
      if (known) {
        const match = geo ? k.sector === geo : areas.includes(c.area);
        if (match) { group = 0; why.push(geo ? 'نفس القاطع (حسب الموقع)' : 'يشمل حي الشكوى'); }
        else if (k.sector || areas.length) group = 2;
      }
      why.push(open ? 'عنده ' + open + ' ' + (open === 1 ? 'عمل' : 'أعمال') : 'متاح الآن');
      let km = null;
      if (hasLoc(c)) {
        const pt = crewPoint(k, all, secs);
        if (pt) { km = haversineKm([c.lat, c.lng], pt.p); why.push('يبعد ~' + km.toFixed(1) + ' كم (' + pt.kind + ')'); } else why.push('موقعه غير معروف');
      }
      return { ...k, open, km, group, why, score: open * o.loadKm + (km === null ? o.unknownKm : km) };
    });
    return rows.sort((a, b) => a.group - b.group || a.score - b.score || String(a.name).localeCompare(String(b.name), 'ar'));
  }
  return { CS, hasLoc, inRing, sectorByGeo, haversineKm, rank };
});
