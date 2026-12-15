// SPDX-License-Identifier: MPL-2.0
"use strict";
const {Privacy:privacy,flags:privacyFlags,permLabels,shutdown}=ChromeUtils.importESModule("resource:///modules/Privacy.sys.mjs");
const {Data:ownership}=ChromeUtils.importESModule("resource:///modules/Data.sys.mjs");
const {PrivateBrowsingUtils:privateWindows}=ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs");
const confidential=privacy.isolated||privateWindows.isWindowPrivate(chromeWin);
const ordinary=()=>{if(confidential)throw Error("请在普通窗口中操作")};
$("sleepMinutes").value=String(prefs.getIntPref("aurenza.sleep",0));
$("sleepMinutes").onchange=()=>{ordinary();prefs.setIntPref("aurenza.sleep",Number($("sleepMinutes").value))};
function web3Controls(){
 for(const key of ["enabled","wallet","provider"]){
   const box=$("web3"+key);
   box.checked=prefs.getBoolPref("serein.web3."+key,false);
   box.disabled=confidential||(key!=="enabled"&&!$("web3enabled").checked)||(key==="provider"&&!$("web3wallet").checked);
   box.onchange=()=>{ordinary();prefs.setBoolPref("serein.web3."+key,box.checked);web3Controls()};
 }
 $("openWallet").hidden=confidential||!$("web3enabled").checked||!$("web3wallet").checked;
}
web3Controls();
bind($("openWallet"),()=>{ordinary();chromeWin.openTrustedLinkIn("chrome://serein/content/wallet.html","tab")});
const pages={data:"数据自主权",privacy:"隐私与安全",encryption:"数据加密",sync:"安全同步",devices:"可信设备",access:"网站权限",audit:"网络监控",backup:"备份与恢复",cleanup:"数据清理"};
const makeNode=(parent,tag,label)=>{
 const el=document.createElement(tag);parent.append(el);if(label!=null)el.textContent=label;return el;
};
function checks(id,map,initial=[]){
 $(id).replaceChildren();
 for(const [key,name] of Object.entries(map)){
   const label=makeNode($(id),"label"),box=makeNode(label,"input");
   box.type="checkbox";box.value=key;box.checked=initial.includes(key);
   label.append(name);
 }
}
const selected=id=>Array.from($(id).querySelectorAll("input:checked"),el=>el.value);
const size=n=>n<1024?n+" B":n<1048576?(n/1024).toFixed(1)+" KiB":(n/1048576).toFixed(2)+" MiB";
const tokenStore=()=>Components.classes["@mozilla.org/security/internalkeytoken;1"].createInstance(Components.interfaces.nsIPKCS11Token);
const launch=(name,args=[])=>{
 const file=Services.dirsvc.get("GreD",Components.interfaces.nsIFile).parent;
 file.append(name);
 const proc=Components.classes["@mozilla.org/process/util;1"].createInstance(Components.interfaces.nsIProcess);
 proc.init(file);proc.runwAsync(args,args.length);
};
function showGrants(){
 const dest=$("grants");dest.replaceChildren();
 for(const perm of ownership.permissions()){
   row("grants",[perm.principal.origin,permLabels[perm.type],["默认","允许","阻止","询问"][perm.capability]||"原生策略"],"撤销",()=>{
     Services.perms.removeFromPrincipal(perm.principal,perm.type);showGrants()
   });
 }
 const {SitePermissions:sp}=ChromeUtils.importESModule("resource:///modules/SitePermissions.sys.mjs");
 for(const b of chromeWin.gBrowser.browsers){
   if(!b.currentURI||!["http","https"].includes(b.currentURI.scheme))continue;
   for(const grant of sp.getAllForBrowser(b)){
     if(grant.scope!==sp.SCOPE_TEMPORARY||!Object.hasOwn(permLabels,grant.id))continue;
     row("grants",[b.contentPrincipal.origin,permLabels[grant.id],"标签临时授权"],"撤销",()=>{
       sp.removeFromPrincipal(b.contentPrincipal,grant.id,b);showGrants()
     });
   }
 }
 if(!dest.childElementCount)row("grants",["没有匹配的权限记录"]);
}
for(const [key,label] of Object.entries(permLabels)){
 if(["screen","autoplay-media"].includes(key))continue;
 makeNode($("permissionType"),"option",label).value=key;
}
$("permissionType").onchange=()=>{
 const type=$("permissionType").value,actions=$("permissionAction");
 for(const opt of actions.options){
   opt.disabled=type==="serein-script"&&opt.value==="allow"||
     opt.value==="temporary"&&!["camera","microphone","geo"].includes(type);
 }
 if(actions.selectedOptions[0]?.disabled)actions.value="reset";
};
$("permissionType").onchange();
bind($("applyPermission"),()=>{
 ordinary();
 const origin=new URL($("origin").value).origin,action=$("permissionAction").value;
 const found=Array.from(chromeWin.gBrowser.browsers).filter(b=>b.contentPrincipal?.originNoSuffix===origin);
 if(action==="temporary"&&found.length!==1)throw Error("请在本窗口只打开一个与来源匹配的普通标签");
 if((action==="allow"||action==="temporary")&&!confirm("确认向 "+origin+" 授予"+permLabels[$("permissionType").value]+"权限？"))return;
 privacy.permission($("origin").value,$("permissionType").value,action,found[0]);showGrants();tell("已提交给 Gecko，网页可能需要刷新");
});
let usageLabel="",deviceCount=0,invPending;
async function scan(){
 if(invPending)return invPending;
 $("diskNote").textContent="正在读取资料目录…";
 invPending=(async()=>{
 const result=await ownership.inventory();
 const {Vault}=ChromeUtils.importESModule("resource:///modules/Vault.sys.mjs");
 deviceCount=confidential?0:(await Vault.state())?.peers.length||0;
 usageLabel=size(result.total);
 $("diskFacts").replaceChildren();
 for(const [title,v] of [["本机资料",usageLabel],["权限记录",ownership.permissions().length],["主密码",privacy.primary?"已设置":"未设置"],["可信设备",deviceCount]]){
   const cell=makeNode($("diskFacts"),"div",title);makeNode(cell,"b",v);
 }
 $("inventory").replaceChildren();
 for(const item of result.items){
   const r=makeNode($("inventory"),"div");r.className="row";
   makeNode(r,"strong",item.label);makeNode(r,"span",size(item.bytes));
   const files=makeNode(r,"div",item.files.join(" · ")||"尚未发现对应文件");
   makeNode(files,"small",item.note);
 }
 $("diskNote").textContent="相对于 "+PathUtils.profileDir+" · "+(result.missing?result.missing+" 个项目无法读取，合计不完整":"文件大小快照")+"。未开启持续同步。只能查看审计开启后的连接，无法从请求元数据推断传输了哪些个人信息。";
 window.showPrivacy();
 })().finally(()=>invPending=null);
 return invPending;
}
bind($("scan"),scan);
bind($("viewHistory"),()=>chromeWin.PlacesCommandHook.showPlacesOrganizer("History"));
bind($("viewBookmarks"),()=>chromeWin.PlacesCommandHook.showPlacesOrganizer("AllBookmarks"));
function drawPrivacy(){
 const value=Number($("privacyLevel").value),bits=ChromeUtils.importESModule("resource:///modules/Rush.sys.mjs").api_privacy(value,0,privacy.custom,0);
 checks("privacyOptions",privacyFlags.map(v=>v[1]),privacyFlags.map((v,i)=>i).filter(i=>bits&(1<<i)).map(String));
 for(const el of $("privacyOptions").querySelectorAll("input")){
   el.disabled=value!==4;
   if(value===3&&el.value==="4")el.checked=!$("keepRTC").checked;
 }
 $("rtcKeep").hidden=value!==3;
 $("privacyDesc").textContent=descriptions[value];
}
$("privacyLevel").onchange=drawPrivacy;$("keepRTC").onchange=drawPrivacy;
bind($("applyPrivacy"),()=>{
 ordinary();const value=Number($("privacyLevel").value);
 prefs.setBoolPref("serein.keepRTC",$("keepRTC").checked);
 s.setLevel(value,value===4?selected("privacyOptions").reduce((n,i)=>n|(1<<i),0):privacy.custom);
 update();tell("已应用，部分选项需重新加载页面或重启")
});
bind($("applyDNS"),()=>{ordinary();privacy.dns(Number($("dnsMode").value),$("dnsURL").value);tell("DNS 设置已保存")});
bind($("isolated"),()=>launch("Aurenza.exe",["--private"]));
bind($("backupTool"),()=>{ordinary();launch("Aurenza-Backup.exe")});
bind($("lockNow"),async()=>{
 if(!privacy.primary)throw Error("请先设置主密码");
 await privacy.lock();tell(tokenStore().isLoggedIn?"密码库仍已解锁":"已退出密码库");
});
$("lockDelay").onchange=()=>prefs.setIntPref("serein.lockMinutes",Number($("lockDelay").value));
function clearChoices(){
 const types={history:"浏览历史",downloads:"下载记录",cookies:"Cookie",formdata:"表单与搜索记录"};
 if($("rangeDelete").value==="0")Object.assign(types,{cache:"缓存",cookiesAndStorage:"Cookie 与站点数据",siteSettings:"网站设置"});
 checks("deleteTypes",types);
}
$("rangeDelete").onchange=clearChoices;
bind($("deleteNow"),async()=>{
 ordinary();const items=selected("deleteTypes");
 if(!items.length)throw Error("请选择清理类型");
 if(!confirm("永久清理"+$("rangeDelete").selectedOptions[0].textContent+"的所选数据？此操作无法撤销。"))return;
 await privacy.clear(items,Number($("rangeDelete").value));usageLabel="";tell("Gecko 清理已完成");
});
bind($("applyExit"),()=>{
 ordinary();if(!confirm("保存自动清理？历史自动过期及退出清理无法撤销。"))return;
 privacy.setShutdown(selected("exitTypes"));prefs.setIntPref("serein.historyDays",Number($("expire").value));tell("保存成功");
});
$("saveStats").onchange=()=>prefs.setBoolPref("serein.statistics",$("saveStats").checked);
window.showPrivacy=()=>{
 $("saveStats").checked=privacy.stats;
 const n=Number($("range").value),v=n?s.stats.period(n):s.stats.all;
 $("realProtection").textContent="指纹拦截页面 "+v.fingerprints+" · 第三方 Cookie 拦截页面 "+v.cookies+" · 跟踪网址清理 "+v.stripped+"。页面按 Gecko 阻断通知计数。YouTube 已过滤 "+v.playerResponses+" 份播放器响应和 "+v.adCards+" 个广告卡片组，单独统计，不计入请求拦截数。";
 const mode=prefs.getIntPref("serein.syncMode",0);
 $("localSummary").textContent=(confidential?"隐私窗口":(["仅本机","手动直连","手动自建同步"][mode]))+" · "+(privacy.primary?"已设置主密码":"未设置主密码")+(usageLabel?" · "+usageLabel+" · 可信设备 "+deviceCount:"");
};
$("range").addEventListener("change",window.showPrivacy);
const purpose=h=>h.endsWith(".services.mozilla.com")?"Mozilla 服务":h.includes("firefox-settings")?"远程设置资源":h.includes("safebrowsing")?"安全浏览":h.includes("ocsp")?"证书状态":"用途未确认";
window.renderAudit=()=>{
 privacy.prune();
 const mode=$("eventOrigin").value,q=$("eventHost").value.trim().toLowerCase();
 for(const e of s.events){
   if(q&&!e.host.includes(q)&&!e.site.includes(q))continue;
   if(mode&&!({background:e.background,third:e.third,page:!e.background,tracker:e.reason===2,block:e.reason,allowed:!e.reason})[mode])continue;
   const r=makeNode($("events"),"div");r.className="row";
   makeNode(r,"span",new Date(e.time).toLocaleTimeString());
   const line=makeNode(r,"div",e.site+" → "+e.host+(e.alias?" → "+e.alias:""));
   makeNode(line,"small",e.background?purpose(e.host):e.third?"第三方":"同站");
   makeNode(r,"span",(e.https?"HTTPS":"HTTP")+" · "+e.type+" · "+(e.bytes==null?"未测量":size(e.bytes)));
   makeNode(r,"span",reasons[e.reason]+" · "+e.state+" "+e.source);
 }
 if(!$("events").childElementCount)row("events",["暂无匹配事件"]);
};
$("retain").value=prefs.getIntPref("serein.logMinutes",15);
$("retain").onchange=()=>{prefs.setIntPref("serein.logMinutes",Number($("retain").value));audit()};
$("eventOrigin").onchange=audit;$("eventHost").oninput=audit;
for(const [name,label] of Object.entries(pages)){
 const btn=makeNode($("centerNav"),"button",label);btn.dataset.page=name;
}
for(const btn of all("[data-page]"))bind(btn,()=>tab(btn.dataset.page));
window.showCenter=async name=>{
 web3Controls();
 const visible=Object.hasOwn(pages,name);
 $("centerNav").hidden=!visible;
 for(const btn of $("centerNav").children)btn.setAttribute("aria-current",btn.dataset.page===name?"page":"false");
 if(name!=="sync")window.closePeer?.();
 if(!visible)return;
 if(name==="data")await scan();
 if(name==="access")showGrants();
 if(name==="privacy"){
   $("privacyLevel").value=s.level;$("keepRTC").checked=prefs.getBoolPref("serein.keepRTC",false);drawPrivacy();
   $("dnsMode").value=prefs.getIntPref("network.trr.mode",5);$("dnsURL").value=prefs.getStringPref("network.trr.uri","");
   $("transparency").replaceChildren();
   for(const [title,k] of [["遥测上传","datareporting.healthreport.uploadEnabled"],["使用统计","datareporting.usage.uploadEnabled"],["崩溃自动提交","browser.crashReports.unsubmittedCheck.autoSubmit2"],["赞助建议","browser.urlbar.suggest.quicksuggest.sponsored"],["首页赞助","browser.newtabpage.activity-stream.showSponsored"],["实验研究","app.shield.optoutstudies.enabled"],["安全浏览 · 钓鱼","browser.safebrowsing.phishing.enabled"],["安全浏览 · 恶意软件","browser.safebrowsing.malware.enabled"]])row("transparency",[title,prefs.getBoolPref(k,false)?"启用":"关闭",k]);
 }
 if(name==="encryption"){
   $("primaryState").textContent=privacy.primary?"已设置主密码":"尚未设置主密码。登录字段由 NSS 保存，当前 Windows 会话中的其他使用者可能访问。";
   $("lockDelay").value=prefs.getIntPref("serein.lockMinutes",5);$("lockNow").hidden=!privacy.primary;
 }
 if(name==="cleanup"){
   clearChoices();$("expire").value=prefs.getIntPref("serein.historyDays",0);
   checks("exitTypes",shutdown,prefs.getBoolPref("privacy.sanitize.sanitizeOnShutdown",false)?Object.keys(shutdown).filter(k=>prefs.getBoolPref("privacy.clearOnShutdown_v2."+k,false)):[]);
 }
 if(["devices","sync"].includes(name))await window.refreshDevices();
};
