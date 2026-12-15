// دخول الحاسبة الرئيسية: يُخزَّن رمز المرور ورمز الاسترداد مجزّأين (scrypt + ملح) لا كنص
const crypto = require('crypto');
const MAX_TRIES = 5, LOCK_MS = 5 * 60 * 1000;

const hash = (v, salt) => crypto.scryptSync(String(v), salt, 64).toString('hex');
const make = (v) => { const salt = crypto.randomBytes(16).toString('hex'); return { salt, hash: hash(v, salt) }; };
const same = (v, r) => crypto.timingSafeEqual(Buffer.from(hash(v, r.salt), 'hex'), Buffer.from(r.hash, 'hex'));
const cleanUser = (u) => String(u || '').trim().toLowerCase();
const cleanCode = (c) => String(c || '').replace(/[^0-9a-f]/gi, '').toUpperCase();
const fail = (error) => ({ ok: false, error });

module.exports = (store) => {
  const account = () => store.get('auth');
  const save = (user, pw) => {
    const code = crypto.randomBytes(8).toString('hex').toUpperCase();
    store.set('auth', { user: cleanUser(user), pw: make(pw), rec: make(code) });
    store.set('authLock', { tries: 0, until: 0 });
    return { ok: true, code: code.match(/.{4}/g).join('-') };
  };
  const checkNew = (pw) => (String(pw || '').length < 6 ? 'رمز المرور 6 أحرف على الأقل' : '');
  // يعدّ المحاولات الخاطئة ويقفل مؤقتاً؛ يبقى القفل بعد إعادة تشغيل البرنامج
  const guard = (isRight, wrongText) => {
    const lock = store.get('authLock') || { tries: 0, until: 0 };
    const wait = lock.until - Date.now();
    if (wait > 0) return fail(`محاولات كثيرة خاطئة. انتظر ${Math.ceil(wait / 60000)} دقيقة`);
    if (isRight()) { store.set('authLock', { tries: 0, until: 0 }); return { ok: true }; }
    const tries = lock.tries + 1;
    store.set('authLock', tries >= MAX_TRIES ? { tries: 0, until: Date.now() + LOCK_MS } : { tries, until: 0 });
    return fail(tries >= MAX_TRIES ? 'محاولات كثيرة خاطئة. أُقفل الدخول 5 دقائق' : wrongText);
  };
  return {
    exists: () => !!account(),
    setup(user, pw) {
      if (account()) return fail('الحساب موجود مسبقاً');
      if (cleanUser(user).length < 3) return fail('اسم المستخدم 3 أحرف على الأقل');
      return checkNew(pw) ? fail(checkNew(pw)) : save(user, pw);
    },
    login(user, pw) {
      const a = account();
      if (!a) return fail('لم يُنشأ حساب بعد');
      return guard(() => same(String(pw || ''), a.pw) && cleanUser(user) === a.user, 'اسم المستخدم أو رمز المرور غير صحيح');
    },
    recover(code, pw) {
      const a = account();
      if (!a) return fail('لم يُنشأ حساب بعد');
      if (checkNew(pw)) return fail(checkNew(pw));
      const r = guard(() => same(cleanCode(code), a.rec), 'رمز الاسترداد غير صحيح');
      return r.ok ? { ...save(a.user, pw), user: a.user } : r;
    },
    change(oldPw, pw) {
      const a = account();
      if (!a) return fail('لم يُنشأ حساب بعد');
      if (checkNew(pw)) return fail(checkNew(pw));
      const r = guard(() => same(String(oldPw || ''), a.pw), 'رمز المرور الحالي غير صحيح');
      if (r.ok) store.set('auth', { ...a, pw: make(pw) });
      return r;
    },
  };
};
