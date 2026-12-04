// يدمج الأيقونة داخل ملف البرنامج (.exe) بعد التجميع.
// السبب: signAndEditExecutable=false يمنع electron-builder من وضع الأيقونة،
// فتظهر أيقونة Electron الافتراضية على اختصار سطح المكتب وقائمة ابدأ.
const path = require('path');
const fs = require('fs');

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const ico = path.join(context.packager.projectDir, 'build', 'icon.ico');
  if (!fs.existsSync(exe) || !fs.existsSync(ico)) {
    console.warn('[afterPack] تعذّر إيجاد exe أو icon.ico، تخطّي دمج الأيقونة');
    return;
  }
  const mod = await import('rcedit');
  const rcedit = typeof mod === 'function' ? mod
    : (mod.default && mod.default.rcedit) || mod.rcedit
    || (typeof mod.default === 'function' ? mod.default : mod.default && mod.default.default);
  await rcedit(exe, {
    icon: ico,
    'version-string': {
      ProductName: 'مركز الشكاوى',
      FileDescription: 'مركز الشكاوى',
    },
  });
  console.log('[afterPack] تم دمج الأيقونة في', exe);
};
