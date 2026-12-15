"""Assemble the local Aurenza Windows application against the pinned Mozilla runtime."""
import base64,io,json,struct,zipfile,sys,os,shutil,subprocess as sp
from pathlib import Path
from prepare import ROOT,TMP,ENGINE
SRC=ROOT/'src'
OUT=ROOT/'dist/Phase7/Aurenza'
APP=OUT/'runtime'
HOME='chrome://serein/content/home.html'
def readzip(path):
    # Mozilla optimized JAR: central directory precedes local file records.
    b=path.read_bytes()
    if b[4:8]==b'PK\x01\x02':
        length,offset=struct.unpack_from('<II',b,-10)
        assert offset==4 and b[-22:-18]==b'PK\x05\x06'
        b=b[:-22]+b[4:4+length]+b[-22:-6]+struct.pack('<I',len(b)-22)+b[-2:]
    return zipfile.ZipFile(io.BytesIO(b))

def edit_jar(rel,patches,extra):
    with readzip(ENGINE/rel) as src, zipfile.ZipFile(APP/rel,'w') as jar:
        assert set(patches)<=set(src.namelist())
        for item in src.infolist():
            data=src.read(item)
            if item.filename in patches:
                txt=data.decode()
                for before,after in patches[item.filename]:
                    if before not in txt: raise RuntimeError((item.filename,before))
                    txt=txt.replace(before,after)
                data=txt.encode()
            jar.writestr(item,extra.pop(item.filename,data))
        for name,data in extra.items(): jar.writestr(name,data,zipfile.ZIP_DEFLATED)

def build():
    lock=TMP/'phase2/package-lock.json'
    if not (TMP/'phase2/node_modules/esbuild').exists() or not lock.exists() or lock.read_bytes()!=(ROOT/'tools/shields/package-lock.json').read_bytes():
        (TMP/'phase2').mkdir(exist_ok=True)
        for name in ['package.json','package-lock.json']:
            shutil.copy(ROOT/'tools/shields'/name,TMP/'phase2')
        sp.run([shutil.which('npm.cmd'),'ci','--ignore-scripts','--no-fund','--no-audit'],cwd=TMP/'phase2',check=True)
    wallet=TMP/'wallet'
    wallet.mkdir(exist_ok=True)
    if not (wallet/'node_modules/micro-eth-signer').exists() or not (wallet/'package-lock.json').exists() or (wallet/'package-lock.json').read_bytes()!=(ROOT/'tools/wallet/package-lock.json').read_bytes():
        for name in ['package.json','package-lock.json']: shutil.copy(ROOT/'tools/wallet'/name,wallet)
        sp.run([shutil.which('npm.cmd'),'ci','--ignore-scripts','--no-fund','--no-audit'],cwd=wallet,check=True)
    sp.run(['node','tools/wallet/build.mjs'],cwd=ROOT,check=True)
    sp.run(['node','tools/shields/build.mjs'],cwd=ROOT,check=True)
    sp.run([sys.executable,ROOT/'tools/package.py','--launcher'],check=True)
    sp.run([TMP/'rush-compiler-wasm.exe',SRC/'shield.rush'],cwd=TMP,check=True)
    sp.run(['node',TMP/'binaryen/node_modules/binaryen/bin/wasm2js',TMP/'output.wasm','-O3','-o',TMP/'gen.mjs'],check=True)
    generated=(TMP/'gen.mjs').read_text().replace("import * as env from 'env';","const env={setTempRet0(hi){ if(hi!==0) throw Error('Rush result overflow'); }};")
    assert 'import ' not in generated and 'eval(' not in generated
    (TMP/'Rush.sys.mjs').write_text(generated)
    sp.run(['node',ROOT/'tests/policy.mjs'],check=True)
    sp.run(['node',ROOT/'tests/video_data.mjs'],check=True)
    if not (APP/'xul.dll').exists():
        shutil.copytree(ENGINE,APP,dirs_exist_ok=True)
    (APP/'distribution').mkdir(exist_ok=True)
    shutil.copy(SRC/'policies.json',APP/'distribution')
    ini=(ENGINE/'application.ini').read_text().split('[XRE]')[0]
    ini=ini.replace('Name=Firefox','Name=Aurenza').replace('Vendor=Mozilla','Vendor=Aurenza').replace('RemotingName=firefox','RemotingName=aurenza')
    (APP/'browser/application.ini').write_text(ini+'[XRE]\nEnableProfileMigrator=0\n[Crash Reporter]\nEnabled=0\n')
    anchor='lazy.SessionStartup.init();'
    init='try { ChromeUtils.importESModule("resource:///modules/Serein.sys.mjs").Shield.init(); } catch (e) { console.error("Aurenza startup",e); }'
    registry='let JSWINDOWACTORS = {'
    actor=registry+"""
      SereinAI: {
        parent: { esModuleURI: "resource:///actors/SereinAIParent.sys.mjs" },
        child: { esModuleURI: "resource:///actors/SereinAIChild.sys.mjs" },
        matches: ["http://*/*","https://*/*","file://*/*"],
        safeForUntrustedWebProcess: true
      },
      SereinWallet: {
        parent: { esModuleURI: "resource:///actors/SereinWalletParent.sys.mjs" },
        child: { esModuleURI: "resource:///actors/SereinWalletChild.sys.mjs", events: { DOMWindowCreated: {}, DOMContentLoaded: {}, pageshow: {} } },
        matches: ["https://*/*","http://localhost/*","http://127.0.0.1/*"],
        safeForUntrustedWebProcess: true
      },
      SereinElements: {
        parent: { esModuleURI: "resource:///actors/SereinElementsParent.sys.mjs" },
        child: { esModuleURI: "resource:///actors/SereinElementsChild.sys.mjs", events: { DOMContentLoaded: {}, pageshow: {}, contextmenu: { capture: true } } },
        matches: ["http://*/*", "https://*/*"],
        safeForUntrustedWebProcess: true
      },"""
    search_defaults=(SRC/'desktop/SearchDefaults.js').read_text('utf8')
    search_return='return refinedSearchConfig;'
    edit_jar('omni.ja',{'moz-src/browser/components/BrowserGlue.sys.mjs':[(anchor,anchor+'\n    '+init)],
             'moz-src/toolkit/components/search/SearchEngineSelector.sys.mjs':[(search_return,search_defaults+'\n    '+search_return)],
             'moz-src/browser/components/DesktopActorRegistry.sys.mjs':[(registry,actor)]},{})
    settings=json.loads((SRC/'defaults.json').read_text())
    sponsorship=(wallet/'sponsorship.json').read_bytes()
    settings["aurenza.support.available"]=bool(json.loads(sponsorship))
    defaults='\n'.join('pref('+json.dumps(k)+','+json.dumps(v)+');' for k,v in settings.items())
    patches={
        'chrome/browser/content/browser/browser-init.js':[
          ('    TabBarVisibility.update();','''    TabBarVisibility.update();
    try {
      ChromeUtils.importESModule("resource:///modules/WindowBrand.sys.mjs").applyWindowBrand(window);
    } catch (error) { console.error("Aurenza desktop", error); }''')],
        'chrome/browser/content/browser/preferences/preferences.xhtml':[
          ('        support-page="preferences"','        href="chrome://serein/content/help.html"'),
          ('data-l10n-id="help-button-label2"','title="Help &amp; Feedback"'),
          ('<!-- Footer links -->','''<!-- Footer links -->
      <html:moz-page-nav-button id="serein-network" slot="secondary-nav" title="网络防护" iconsrc="chrome://serein/content/net.svg" href="chrome://serein/content/net.html">网络防护</html:moz-page-nav-button>
      <html:moz-page-nav-button id="serein-ai" slot="secondary-nav" title="AI 模型管理" iconsrc="chrome://serein/content/ai.svg" href="chrome://serein/content/ai.html#settings">AI 模型管理</html:moz-page-nav-button>
      <html:moz-page-nav-button id="serein-ownership" slot="secondary-nav" title="数据自主权" iconsrc="chrome://serein/content/mark.svg" href="chrome://serein/content/home.html#data">数据自主权</html:moz-page-nav-button>
      <html:moz-page-nav-button id="serein-settings" slot="secondary-nav" title="Shields &amp; AdBlock" iconsrc="chrome://serein/content/shield.svg" href="chrome://serein/content/home.html#shield">Shields &amp; AdBlock</html:moz-page-nav-button>''')],
        'chrome/browser/content/browser/preferences/preferences.js':[
          ('    document.getElementById("addonsButton").addEventListener', '''    const help = document.getElementById("helpButton");
    const updateHelpLabel = () => {
      const lang = Services.prefs.getStringPref("aurenza.help.language",Services.locale.appLocaleAsBCP47);
      help.title = help.textContent = /^zh/i.test(lang) ? "帮助与反馈" : "Help & Feedback";
      help.setAttribute("aria-label",help.title);
    };
    updateHelpLabel();
    Services.prefs.addObserver("aurenza.help.language",updateHelpLabel);
    window.addEventListener("unload", () => Services.prefs.removeObserver("aurenza.help.language",updateHelpLabel),{once:true});
    help.addEventListener("click", event => {
      event.preventDefault();
      if (event.button < 2) window.browsingContext.topChromeWindow.openTrustedLinkIn("chrome://serein/content/help.html","tab");
    });
    document.getElementById("serein-network").addEventListener("click", event => {
      event.preventDefault();
      window.browsingContext.topChromeWindow.openTrustedLinkIn("chrome://serein/content/net.html","tab");
    });
    document.getElementById("serein-ai").addEventListener("click", event => {
      event.preventDefault();
      window.browsingContext.topChromeWindow.openTrustedLinkIn("chrome://serein/content/ai.html#settings","tab");
    });
    document.getElementById("serein-ownership").addEventListener("click", event => {
      event.preventDefault();
      window.browsingContext.topChromeWindow.openTrustedLinkIn("chrome://serein/content/home.html#data","tab");
    });
    document.getElementById("serein-settings").addEventListener("click", event => {
      event.preventDefault();
      window.browsingContext.topChromeWindow.openTrustedLinkIn("chrome://serein/content/home.html#shield","tab");
    });
    document.getElementById("addonsButton").addEventListener''')],

        'chrome.manifest':[('manifest chrome/chrome.manifest','manifest chrome/chrome.manifest\ncontent serein serein/')],
        'modules/AboutNewTab.sys.mjs':[('return this._newTabURL;',f'return this._newTabURLOverridden ? this._newTabURL : "{HOME}";')],
        'chrome/zh-CN/locale/branding/brand.properties':[('Mozilla Firefox','Aurenza'),('Firefox','Aurenza')],
    }
    for lang in ['zh-CN','en-US']:
        name=f'localization/{lang}/branding/brand.ftl'
        with readzip(ENGINE/'browser/omni.ja') as z:
            lines=z.read(name).decode().splitlines()
        patches[name]=[(s,s.split('=')[0]+'= Aurenza') for s in lines if s.startswith('-brand-') and 'Firefox' in s]
    from network_build import native
    digest=native(OUT)
    extra={'modules/TunnelHash.sys.mjs':('export const expected='+json.dumps(digest)).encode(),'modules/Serein.sys.mjs':(SRC/'Serein.sys.mjs').read_bytes(),
           'modules/Rush.sys.mjs':generated}
    shutil.copy(TMP/'phase2/subscriptions.json',OUT)
    for f in (SRC/'network').glob('*.sys.mjs'): extra['modules/'+f.name]=f.read_bytes()
    icons={s:base64.b64encode((TMP/f'icon{s}.png').read_bytes()).decode('ascii')
           for s in (16,20,24,28,32,36,40,48,64,72,96)}
    extra['modules/MemorySaver.sys.mjs']=(SRC/'desktop/MemorySaver.sys.mjs').read_bytes()
    extra['modules/WindowBrand.sys.mjs']=(SRC/'desktop/WindowBrand.sys.mjs').read_bytes()
    extra['modules/Sponsorship.sys.mjs']=(wallet/'Sponsorship.sys.mjs').read_bytes()
    extra['modules/sponsorship.json']=sponsorship
    extra['modules/Reminder.sys.mjs']=(SRC/'support/Reminder.sys.mjs').read_bytes()
    extra['modules/WindowIcons.sys.mjs']=('export const png='+json.dumps(icons)+';').encode()
    for f in (SRC/'ai').glob('*.sys.mjs'): extra['modules/'+f.name]=f.read_bytes()
    extra['modules/LocalWorker.js']=( (SRC/'ai/Local.sys.mjs').read_bytes().replace(b'export function ',b'function ')+
                                       (SRC/'ai/LocalWorker.js').read_bytes())
    for f in (SRC/'wallet').glob('*.sys.mjs'): extra['modules/'+f.name]=f.read_bytes()
    for name in ['WalletWorker.js','WalletCodec.sys.mjs']: extra['modules/'+name]=(TMP/'wallet'/name).read_bytes()
    for f in (SRC/'privacy').glob('*.sys.mjs'): extra['modules/'+f.name]=f.read_bytes()
    for f in (SRC/'shields').glob('*.sys.mjs'): extra['modules/'+f.name]=f.read_bytes()
    for name in ['Bundled.sys.mjs','Filtering.sys.mjs','ListWorker.js','Box.sys.mjs','DecodeQR.sys.mjs']:
        extra['modules/'+name]=(TMP/'phase2'/name).read_bytes()
    with readzip(ENGINE/'browser/omni.ja') as z:
        path='defaults/preferences/firefox.js'
        extra[path]=z.read(path)+b'\n'+defaults.encode()+b'\n'
    for f in (SRC/'ui').iterdir(): extra['serein/'+f.name]=f.read_bytes()
    for f in SRC.glob('Serein*Parent.sys.mjs'): extra['actors/'+f.name]=f.read_bytes()
    for f in SRC.glob('Serein*Child.sys.mjs'): extra['actors/'+f.name]=f.read_bytes()
    for size in (16,32,48,64,128):
        name=f'icon{size}.png'
        extra['chrome/browser/content/branding/'+name]=(TMP/name).read_bytes()
    extra['chrome/browser/content/branding/about-logo.svg']=(SRC/'ui/mark.svg').read_bytes()
    for name in ['about-wordmark.svg','firefox-wordmark.svg']:
        extra['chrome/browser/content/branding/'+name]=(SRC/'desktop/wordmark.svg').read_bytes()
    for name in ['about-logo','about-logo-private']:
        for suffix,size in [('',128),('@2x',256)]:
            extra[f'chrome/browser/content/branding/{name}{suffix}.png']=(TMP/f'icon{size}.png').read_bytes()
    extra['chrome/browser/content/branding/document.ico']=(TMP/'Aurenza.ico').read_bytes()
    edit_jar('browser/omni.ja',patches,extra)
    print('Assembled',OUT.name)
if __name__=='__main__': build()

