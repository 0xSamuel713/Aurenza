"use strict";
const $ = id => document.getElementById(id);
const all = selector => document.querySelectorAll(selector);
const {Shield:s} = ChromeUtils.importESModule("resource:///modules/Serein.sys.mjs");
const prefs = Services.prefs;
let savedRules=s.rules;
function syncRules(){
  if(savedRules===s.rules)return;
  if($("rules").value!==savedRules)throw Error("另一标签页已更新规则。请复制当前草稿并刷新设置页后合并。");
  $("rules").value=savedRules=s.rules;
}
function saveRules(text){
  if(savedRules!==s.rules)throw Error("另一标签页已更新规则。请复制当前草稿并刷新设置页后合并。");
  s.parseRules(text,true);
  $("rules").value=savedRules=s.rules;
  window.refreshShields?.();
}
const chromeWin = window.browsingContext.topChromeWindow;
const privateHome=chromeWin.PrivateBrowsingUtils.isWindowPrivate(chromeWin)||prefs.getBoolPref("serein.isolated",false);
if(privateHome){
  for(const node of all("nav,#theme,#home .grid,#dashboard,#hero .metrics"))node.hidden=true;
  $("total").parentElement.hidden=true;
  $("privateTitle").hidden=false;
}
if(!privateHome){
  $("introSetup").hidden=prefs.getBoolPref("aurenza.welcome.done",false);
  $("skipSetup").onclick=()=>{prefs.setBoolPref("aurenza.welcome.done",true);$("introSetup").hidden=true};
  $("defaultApps").onclick=()=>Components.classes["@mozilla.org/uriloader/external-protocol-service;1"].getService(Components.interfaces.nsIExternalProtocolService).loadURI(Services.io.newURI("ms-settings:defaultapps"));
}
const levels = ["暂停过滤","标准","增强","最高","自定义"];
const reasons = ["放行","广告","追踪","自定义","第三方脚本"];
const names = ["ads","trackers"];
const descriptions = ["","拦截广告和第三方追踪请求，隔离第三方 Cookie。","同时拦截第一方追踪和第三方 Cookie，加强指纹与 WebRTC 防护。","额外阻止第三方脚本，开启抗指纹识别，禁用 WebRTC。部分网站可能无法使用。","按本机自定义设置保护。"];
const engines = ["https://duckduckgo.com/","https://search.brave.com/search","https://www.google.com/search","https://www.bing.com/search"];
let timer;
function tell(message) {
  $("toast").textContent=message;
  $("toast").hidden=false;
  clearTimeout(timer);
  timer=setTimeout(()=>{$("toast").hidden=true},3800);
}
function bind(node,action,event="click") {
  node.addEventListener(event,async e=>{
    e.preventDefault();
    try { await action(e); }
    catch(err) { tell("操作失败 · "+err.message); }
  });
}
function row(id,fields,label,action) {
  const r=document.createElement("div");
  r.className="row";
  for(const value of fields) {
    const span=document.createElement("span");
    span.textContent=String(value);
    r.append(span);
  }
  if(label) {
    const button=document.createElement("button");
    button.textContent=label;
    bind(button,action);
    r.append(button);
  }
  $(id).append(r);
}
function update() {
  const counts=s.counts;
  const ok=s.active&&!s.errors&&!s.videoErrors;
  $("status").textContent=ok?levels[s.level]+"防护已开启":"防护异常";
  $("error").hidden=!!ok;
  $("error").textContent="拦截模块启动或处理请求失败，请检查浏览器控制台。";
  $("date").textContent=new Date().toLocaleDateString("zh-CN",{month:"long",day:"numeric",weekday:"long"});
  if(privateHome)return;
  $("total").textContent=counts.reduce((a,b)=>a+b,0).toLocaleString();
  names.forEach((n,i)=>$(n).textContent=counts[i].toLocaleString());
  $("scriptTotal").textContent=s.stats.all.scripts.toLocaleString();
  $("otherTotal").textContent=(counts[2]+counts[3]).toLocaleString();
  window.updateDashboard?.();window.showPrivacy?.();
  $("description").textContent=descriptions[s.level];
  for(const btn of all("[data-level]")) btn.setAttribute("aria-pressed",Number(btn.dataset.level)===s.level);
  $("telemetry").textContent=prefs.getBoolPref("datareporting.healthreport.uploadEnabled")?"遥测上传已开启":"遥测上传已关闭";
  if(!$("audit").hidden) audit();
}
function sites(){
  $("sites").replaceChildren();
  for(const [host,l] of s.sites) row("sites",[host,levels[l]],"移除",()=>{s.setSite(host,-1);sites()});
}
function audit(){
  $("toggle").textContent=s.audit?"关闭并清空":"开启审计";
  $("events").replaceChildren();
  if(!s.events.length) row("events",[s.audit?"正在等待网页请求":"审计已关闭"]);
  window.renderAudit?.();
}
async function data(){
  const {SiteDataManager:sd}=ChromeUtils.importESModule("resource:///modules/SiteDataManager.sys.mjs");
  $("path").textContent=PathUtils.profileDir;
  $("permissions").replaceChildren();
  const labels={camera:"相机",microphone:"麦克风",geo:"定位","desktop-notification":"通知"};
  for(const permission of Services.perms.all){
    const {type,principal,capability}=permission;
    if(!Object.hasOwn(labels,type)||!principal.isContentPrincipal||principal.originAttributes.privateBrowsingId) continue;
    row("permissions",[principal.origin,labels[type],["默认","允许","禁止","询问"][capability]||String(capability)],"撤销",async()=>{
      Services.perms.removeFromPrincipal(principal,type);
      await data();
    });
  }
  if(!$("permissions").childElementCount) row("permissions",["没有已保存的相关权限"]);
  $("usage").textContent="正在读取本机存储…";
  await sd.updateSites();
  const list=(await sd.getSites()).filter(item=>item.baseDomain);
  $("storage").replaceChildren();
  let bytes=0,cookies=0;
  for(const site of list.sort((a,b)=>b.usage-a.usage)) {
    bytes+=site.usage;
    cookies+=site.cookies.length;
    row("storage",[site.baseDomain,site.cookies.length+" Cookie",Math.ceil(site.usage/1024)+" KiB"],"删除",async()=>{
      if(!window.confirm("删除 "+site.baseDomain+" 及其子域名的 Cookie、缓存与网站存储？所有容器中的相关账号可能退出登录。"))return;
      await sd.remove(site.baseDomain);
      await data();
      if([...$("storage").children].some(r=>r.firstChild.textContent===site.baseDomain)) tell("网站仍有存储，可能正在使用中");
    });
  }
  $("usage").textContent=list.length+" 个网站 · "+cookies+" 个 Cookie · "+Math.ceil(bytes/1024).toLocaleString()+" KiB 网站存储（不含缓存和 Cookie）";
}
async function tab(name) {
  if(privateHome&&name!=="home"){tell("请在普通窗口中管理资料和全局设置");return}
  for(const section of all("section"))section.hidden=section.id!==name;
  for(const btn of all("nav button")) {
    if(btn.dataset.tab===name)btn.setAttribute("aria-current","page");
    else btn.removeAttribute("aria-current");
  }
  update();
  if(name==="data")await data();
  await window.showCenter?.(name);
  if(name==="shield"){sites();$("statsSlot").append($("dashboard"));window.refreshShields?.()}
  if(name==="home")$("home").append($("dashboard"));
  window.scrollTo(0,0);
}
async function bookmarks(save){
  const {BookmarkHTMLUtils}=ChromeUtils.importESModule("resource://gre/modules/BookmarkHTMLUtils.sys.mjs");
  const fp=Components.classes["@mozilla.org/filepicker;1"].createInstance(Components.interfaces.nsIFilePicker);
  fp.init(window.browsingContext,save?"导出书签":"合并导入书签",save?fp.modeSave:fp.modeOpen);
  fp.appendFilter("HTML","*.html;*.htm");
  if(save)fp.defaultString="Aurenza-bookmarks.html";
  const result=await new Promise(resolve=>fp.open(resolve));
  if(result!==fp.returnOK&&result!==fp.returnReplace)return;
  if(save) await BookmarkHTMLUtils.exportToFile(fp.file.path);
  else if(window.confirm("仅导入可信的书签备份。合并后可能有重复条目，继续吗？"))
    await BookmarkHTMLUtils.importFromFile(fp.file.path,{replace:false});
  else return;
  tell(save?"书签已导出":"书签已合并");
}
function endpoint(value){
  const u=new URL(value);
  if(u.username||u.password||u.hash||!(u.protocol==="https:"||(u.protocol==="http:"&&["127.0.0.1","localhost","[::1]"].includes(u.hostname))))
    throw Error("仅支持不含凭据的 HTTPS 地址或本机 HTTP");
  return u;
}
function destination(q){
  if(/^(?:ipfs:|ipns:|(?:https?:\/\/)?[^/\s]+\.(?:eth|sol|crypto|nft|zil)(?:[/:?#]|$))/i.test(q))
    throw Error("去中心化域名不能作为普通网址打开。原始 IPFS 文本可在钱包的 IPFS 页验证。");
  let url;
  // Never send local addresses, file paths or unsupported URI schemes to a search engine.
  const local=/^(?:localhost|(?:\d{1,3}\.){3}\d{1,3}|\[[a-f\d:.]+\])(?::\d+)?(?:[/?#]\S*)?$/i.test(q);
  const domain=/^(?:[\p{L}\p{N}_-]+\.)+[\p{L}][\p{L}\p{N}-]+(?::\d+)?(?:[/?#]\S*)?$/iu.test(q);
  const intranet=/^[\w-]+:\d+(?:[/?#]\S*)?$/.test(q);
  if(/^https?:\/\//i.test(q)||local||domain||intranet){
    url=new URL(/^https?:\/\//i.test(q)?q:"https://"+q);
  }else{
    if(/^(?:[a-z][\w+.-]*:\/\/|[a-z]:[\\/]|\\\\|\/\/|https?:|about:|data:|javascript:|file:|blob:|mailto:|[^\s/]+:[^\s/]*@)/i.test(q))
      throw Error("无法打开此地址，未发送至搜索引擎");
    const target=engines[$("engine").selectedIndex]||prefs.getStringPref("serein.endpoint","");
    if(!target){if(privateHome)throw Error("请先在普通窗口设置搜索端点");tab("shield");$("endpoint").focus();tell("请先设置 SearXNG 地址");return}
    url=endpoint(target);
    url.searchParams.set("q",q);
  }
  if(!["http:","https:"].includes(url.protocol)||url.username||url.password)throw Error("网址无效");
  return url.href;
}
function archiveTarget(q){
  if(privateHome||!/^https?:\/\/[^/?#\s@\\]+(?:[/?#][^\s\\]*)?$/i.test(q)||q.length>4096)
    throw Error("请在普通窗口输入完整的 HTTP 或 HTTPS 网址");
  const u=new URL(q),host=u.hostname.replace(/\.$/,"");
  if(u.username||u.password||u.port||!/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(host)||
    /\.(?:local|onion|lan|localhost|home|arpa|internal|intranet|test|example|invalid|alt|i2p|eth|sol|crypto|nft|zil)$/i.test(host))
    throw Error("仅支持无凭据、默认端口的普通域名网址");
  u.search="";u.hash="";
  return u.href;
}
$("archive").hidden=privateHome;
bind($("archive"),()=>{
  const target=archiveTarget($("query").value.trim());
  if(!window.confirm("将向 web.archive.org 提交以下网址查询存档。已移除查询参数和片段，路径仍可能含个人信息。\n\n"+target))return;
  chromeWin.openLinkIn("https://web.archive.org/web/*/"+target,"tab",{
    triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({}),allowInheritPrincipal:false});
});
if(!privateHome){
  const key="serein.shortcuts";
  let editing=null;
  function valid(title,raw){
    if(typeof raw!=="string"||typeof title!=="string"||!title.trim()||title.length>32||
       !/^https?:\/\/[^\s\\]+$/i.test(raw)||raw.length>1200||/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(raw+title))
      throw Error("请填写名称及完整 HTTP(S) 网址");
    const href=destination(raw);
    if(!href||href.length>1200||new URL(href).hostname.endsWith(".onion"))throw Error("不支持此网址");
    return {title:title.trim(),href};
  }
  const load=()=>JSON.parse(prefs.getStringPref(key,"[]")).slice(0,12).map(x=>valid(x.title,x.href));
  function updateQuick(list){
    if(list.length>12)throw Error("最多保存 12 个快捷网站");
    if(new Set(list.map(x=>x.href)).size!==list.length)throw Error("该网址已添加");
    prefs.setStringPref(key,JSON.stringify(list));
  }
  function resetQuick(){editing=null;$("quickForm").reset();$("quickCancel").hidden=true}
  function renderQuick(){
    $("quickLinks").replaceChildren();$("quickRows").replaceChildren();
    for(const item of load()){
      const btn=document.createElement("button");
      btn.textContent=item.title;btn.title=item.href;$("quickLinks").append(btn);
      bind(btn,()=>chromeWin.openLinkIn(item.href,"current",{triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({}),allowInheritPrincipal:false}));
      row("quickRows",[item.title+" · "+item.href],"修改",()=>{
        editing=item;$("quickLabel").value=item.title;$("quickURL").value=item.href;
        $("quickCancel").hidden=false;$("quickLabel").focus();
      });
      const del=document.createElement("button");del.textContent="移除";$("quickRows").lastElementChild.append(del);
      bind(del,()=>{
        if(editing?.href===item.href)resetQuick();
        updateQuick(load().filter(x=>x.href!==item.href));
      });
    }
  }
  bind($("manageQuick"),()=>{
    const open=$("quickEditor").hidden;
    $("quickEditor").hidden=!open;$("manageQuick").setAttribute("aria-expanded",String(open));
    if(open)$("quickLabel").focus();else resetQuick();
  });
  bind($("quickCancel"),resetQuick);
  bind($("quickForm"),()=>{
    const list=load(),item=valid($("quickLabel").value,$("quickURL").value.trim());
    if(editing){
      const i=list.findIndex(x=>x.href===editing.href&&x.title===editing.title);
      if(i<0)throw Error("快捷网站已在另一窗口变更，请取消修改后重试");
      list[i]=item;
    }else list.push(item);
    updateQuick(list);resetQuick();
  },"submit");
  $("quick").hidden=false;
  const watcher=()=>{try{renderQuick()}catch{tell("快捷网站配置无效")}};
  prefs.addObserver(key,watcher);
  window.addEventListener("unload",()=>prefs.removeObserver(key,watcher),{once:true});
  watcher();
}
function search(){
  const q=$("query").value.trim();
  if(!q)return;
  const target=destination(q);
  if(!target)return;
  chromeWin.openLinkIn(target,"current",{triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({}),allowInheritPrincipal:false});
}
for(const btn of all("[data-tab]"))bind(btn,()=>tab(btn.dataset.tab));
for(const btn of all("[data-level]"))bind(btn,()=>{s.setLevel(Number(btn.dataset.level));update();tell("已应用，请刷新已打开的网站")});
for(const btn of all("[data-open]"))bind(btn,()=>chromeWin.openTrustedLinkIn(btn.dataset.open,"tab"));
bind($("siteForm"),()=>{s.setSite($("site").value,Number($("siteLevel").value));$("site").value="";sites()},"submit");
bind($("save"),()=>{saveRules($("rules").value);tell("规则已验证、去重并保存")});
bind($("reset"),()=>{if(window.confirm("清空所有拦截计数和本次审计记录？")){s.clear();update();tell("已清空")}});
bind($("toggle"),()=>{s.setAudit(!s.audit);audit()});
bind($("clear"),()=>{s.events.length=0;audit()});
bind($("folder"),()=>Services.dirsvc.get("ProfD",Components.interfaces.nsIFile).launch());
bind($("tools"),()=>Services.dirsvc.get("GreD",Components.interfaces.nsIFile).parent.launch());
bind($("refresh"),data);
bind($("export"),()=>bookmarks(true));
bind($("import"),()=>bookmarks(false));
bind($("search"),search,"submit");
bind($("endpointForm"),()=>{
  const raw=$("endpoint").value.trim();
  prefs.setStringPref("serein.endpoint",raw?endpoint(raw).href:"");
  tell("已保存");
},"submit");
if(!privateHome)$("endpoint").value=prefs.getStringPref("serein.endpoint","");
$("engine").selectedIndex=prefs.getIntPref("serein.engine",0);
bind($("engine"),()=>!privateHome&&prefs.setIntPref("serein.engine",$("engine").selectedIndex),"change");
$("theme").value=prefs.getStringPref("serein.theme","auto");
document.documentElement.dataset.theme=$("theme").value;
bind($("theme"),()=>{prefs.setStringPref("serein.theme",$("theme").value);document.documentElement.dataset.theme=$("theme").value},"change");
if(!privateHome)$("rules").value=s.rules;
document.addEventListener("visibilitychange",()=>{
  if(document.hidden||privateHome)return;
  try{syncRules()}catch(e){tell(e.message)}
  if(!$("shield").hidden){sites();window.refreshShields?.()}
  update()
});
let refreshTimer;
function scheduleRefresh(){
  clearInterval(refreshTimer);
  if(!document.hidden&&!privateHome)refreshTimer=setInterval(update,2000);
}
document.addEventListener("visibilitychange",scheduleRefresh);
scheduleRefresh();
update();

