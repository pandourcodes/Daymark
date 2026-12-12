const {cpSync,mkdirSync,readFileSync,statSync,writeFileSync}=require('node:fs');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const {c:createTar}=require('tar');

async function main() {
  const [unpacked,staging,output]=process.argv.slice(2).map(value=>path.resolve(value));
  const pkg=require('../package.json');
  const control=path.join(staging,'control'), data=path.join(staging,'data');
  const app=path.join(data,'opt','Daymark');
  for(const relative of ['usr/bin','usr/share/applications','usr/share/icons/hicolor/256x256/apps','opt']){
    mkdirSync(path.join(data,relative),{recursive:true});
  }
  mkdirSync(control,{recursive:true});
  cpSync(unpacked,app,{recursive:true});
  cpSync(path.join(__dirname,'logo.png'),path.join(data,'usr/share/icons/hicolor/256x256/apps/daymark.png'));
  writeFileSync(path.join(data,'usr/bin/daymark'),'#!/bin/sh\nexec /opt/Daymark/daymark "$@"\n');
  writeFileSync(path.join(data,'usr/share/applications/daymark.desktop'),[
    '[Desktop Entry]','Name=Daymark','Comment=Daily tasks and consistency tracker','Exec=/usr/bin/daymark',
    'Icon=daymark','Terminal=false','Type=Application','Categories=Utility;','StartupWMClass=daymark',''
  ].join('\n'));
  writeFileSync(path.join(app,'resources/apparmor-profile'),[
    'abi <abi/4.0>,','include <tunables/global>','profile daymark /opt/Daymark/daymark flags=(unconfined) {',
    '  userns,','  include if exists <local/daymark>','}',''
  ].join('\n'));
  writeFileSync(path.join(control,'control'),[
    'Package: daymark','Version: '+pkg.version,'Section: utils','Priority: optional','Architecture: amd64',
    'Maintainer: '+pkg.build.linux.maintainer,
    'Depends: libc6, libgtk-3-0t64 | libgtk-3-0, libasound2t64 | libasound2, libnss3, libgbm1, libdrm2, libnotify4, libxss1, libxtst6, xdg-utils, x11-utils',
    'Recommends: libayatana-appindicator3-1','Description: Daymark daily tasks and consistency tracker',''
  ].join('\n'));
  writeFileSync(path.join(control,'postinst'),[
    '#!/bin/sh','set -e','if [ "$1" = configure ]; then',
    '  if ! unshare --user true 2>/dev/null; then','    chmod 4755 /opt/Daymark/chrome-sandbox','  fi',
    '  profile=/opt/Daymark/resources/apparmor-profile',
    '  if command -v apparmor_parser >/dev/null && apparmor_parser --skip-kernel-load --debug "$profile" >/dev/null 2>&1; then',
    '    install -m 0644 "$profile" /etc/apparmor.d/daymark',
    '    apparmor_parser --replace /etc/apparmor.d/daymark >/dev/null 2>&1 || true','  fi','fi',''
  ].join('\n'));
  writeFileSync(path.join(control,'prerm'),[
    '#!/bin/sh','set -e','if [ "$1" = remove ] && [ -f /etc/apparmor.d/daymark ]; then',
    '  if command -v apparmor_parser >/dev/null; then',
    '    apparmor_parser -R /etc/apparmor.d/daymark >/dev/null 2>&1 || true','  fi',
    '  rm -f /etc/apparmor.d/daymark','fi',''
  ].join('\n'));

  function archive(cwd,name,files,executables) {
    return createTar({cwd,file:path.join(staging,name),gzip:true,portable:true,
      onWriteEntry(entry) {
        const file=entry.path.replace(/^\.\//,'');
        entry.mode=entry.type==='Directory'||executables.has(file)?0o755:0o644;
      }},files);
  }
  await archive(control,'control.tar.gz',['control','postinst','prerm'],new Set(['postinst','prerm']));
  await archive(data,'data.tar.gz',['opt','usr'],new Set([
    'opt/Daymark/daymark','opt/Daymark/chrome-sandbox','opt/Daymark/chrome_crashpad_handler','usr/bin/daymark'
  ]));
  writeFileSync(path.join(staging,'debian-binary'),'2.0\n');
  execFileSync('ar',['rcs',output,'debian-binary','control.tar.gz','data.tar.gz'],{cwd:staging,stdio:'inherit'});
  if(!readFileSync(path.join(staging,'debian-binary'),'utf8').startsWith('2.0')||statSync(output).size<10_000_000){
    throw Error('Unexpected installer output.');
  }
  console.log(output);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
