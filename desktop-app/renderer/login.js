const $ = (id) => document.getElementById(id);
const MODES = {
  setup: { hint: 'أول تشغيل: أنشئ حساب المدير', fields: ['user', 'pw', 'pw2'], go: 'إنشاء الحساب', alt: '' },
  login: { hint: 'أدخل اسم المستخدم ورمز المرور', fields: ['user', 'pw'], go: 'دخول', alt: 'نسيت رمز المرور؟' },
  recover: { hint: 'أدخل رمز الاسترداد ورمز مرور جديداً', fields: ['code', 'pw', 'pw2'], go: 'تغيير الرمز', alt: 'رجوع' },
  code: { hint: '', fields: [], go: 'حفظتُ الرمز — متابعة', alt: '' },
};
let mode = 'login';
function show(m) {
  mode = m;
  const c = MODES[m];
  ['code', 'user', 'pw', 'pw2'].forEach((id) => { $(id).hidden = !c.fields.includes(id); $(id).value = ''; });
  $('hint').textContent = c.hint; $('go').textContent = c.go; $('alt').textContent = c.alt; $('alt').hidden = !c.alt; $('msg').textContent = '';
  (c.fields[0] ? $(c.fields[0]) : $('go')).focus();
}
function showCode(code) {
  show('code');
  const b = document.createElement('div'); b.className = 'code'; b.textContent = code;
  $('hint').replaceChildren('رمز الاسترداد (يظهر مرة واحدة). اكتبه واحفظه في مكان آمن:', b);
}
$('alt').onclick = () => show(mode === 'login' ? 'recover' : 'login');
$('form').onsubmit = async (e) => {
  e.preventDefault();
  if (mode === 'code') return window.api.authEnter();
  const user = $('user').value, pw = $('pw').value;
  if (mode !== 'login' && pw !== $('pw2').value) { $('msg').textContent = 'رمزا المرور غير متطابقين'; return; }
  $('go').disabled = true;
  const r = mode === 'setup' ? await window.api.authSetup(user, pw) : mode === 'recover' ? await window.api.authRecover($('code').value, pw) : await window.api.authLogin(user, pw);
  $('go').disabled = false;
  if (!r.ok) { $('msg').textContent = r.error; return; }
  if (r.code) return showCode(r.code);
  window.api.authEnter();
};
window.api.authState().then((s) => show(s.exists ? 'login' : 'setup'));
