// SPDX-License-Identifier: MPL-2.0
import * as policy from "resource:///modules/Rush.sys.mjs";
import {setInterval,setTimeout} from "resource://gre/modules/Timer.sys.mjs";
import {PrivateBrowsingUtils as PB} from "resource://gre/modules/PrivateBrowsingUtils.sys.mjs";
const prefs=Services.prefs;
const {nsIWebProgressListener:P}=Ci;
const fingerprints=P.STATE_BLOCKED_FINGERPRINTING_CONTENT|P.STATE_BLOCKED_SUSPICIOUS_FINGERPRINTING;
const cookies=P.STATE_COOKIES_BLOCKED_TRACKER|P.STATE_COOKIES_BLOCKED_SOCIALTRACKER|P.STATE_COOKIES_BLOCKED_FOREIGN;
const token=()=>Cc["@mozilla.org/security/internalkeytoken;1"].createInstance(Ci.nsIPKCS11Token);
export const flags=[
 ["privacy.query_stripping.enabled","移除跟踪参数"],["privacy.fingerprintingProtection","Gecko 指纹保护"],
 ["media.peerconnection.ice.default_address_only","WebRTC 限制默认接口"],["privacy.resistFingerprinting","严格抗指纹"],
 ["media.peerconnection.enabled","关闭 WebRTC"],["network.cookie.cookieBehavior","阻止第三方 Cookie（关闭则分区）"],
 ["dom.security.https_only_mode","仅 HTTPS"],["privacy.trackingprotection.enabled","跟踪保护"],
 ["webgl.disabled","停用 WebGL"],["privacy.bounceTrackingProtection.mode","反跳转追踪"]
];
export const permLabels={"serein-script":"页面 JavaScript",camera:"相机",microphone:"麦克风",geo:"位置","desktop-notification":"通知",cookie:"Cookie",popup:"弹窗","persistent-storage":"持久存储",canvas:"Canvas 读取","autoplay-media":"自动播放",screen:"屏幕共享"};
export const shutdown={browsingHistoryAndDownloads:"历史与下载记录",formdata:"表单与搜索",cookiesAndStorage:"Cookie 和站点存储",cache:"缓存",siteSettings:"网站设置"};
export const Privacy={
 get custom(){return prefs.getIntPref("serein.privacyFlags",707)},
 get stats(){return prefs.getBoolPref("serein.statistics",true)},
 get isolated(){return prefs.getBoolPref("serein.isolated",false)||prefs.getBoolPref("browser.privatebrowsing.autostart",false)},
 get primary(){return token().hasPassword},
 rtcAllowed(locked,level=prefs.getIntPref("serein.level",1),custom=this.custom){
   return !!policy.api_rtc_allowed(level,0,custom,0,prefs.getBoolPref("serein.keepRTC",false),locked);
 },
 apply(level,custom=this.custom){
   if(![1,2,3,4].includes(level)||!Number.isInteger(custom)||custom<0||custom>1023)throw Error("无效隐私策略");
   const bits=policy.api_privacy(level,0,custom,0);
   const rtc=this.rtcAllowed(prefs.getBoolPref("serein.net.armed",false),level,custom);
   flags.forEach(([name],i)=>{
     const enabled=!!(bits&(1<<i));
     if(i===5){for(const suffix of ["",".pbmode"])prefs.setIntPref(name+suffix,enabled?1:5)}
     else if(i===9)prefs.setIntPref(name,enabled?1:0);
     else prefs.setBoolPref(name,i===4?rtc:enabled);
   });
   prefs.setBoolPref("privacy.query_stripping.enabled.pbmode",!!(bits&1));
   prefs.setIntPref("serein.privacyFlags",custom);
   prefs.setIntPref("serein.level",level);
 },
 dns(mode,uri){
   if(prefs.getBoolPref("serein.net.armed",false))throw Error("路由已锁定，DNS 由当前连接处理");
   if(mode===3){
     const u=new URL(uri);
     if(u.protocol!=="https:"||u.username||u.password||u.hash||u.search)throw Error("请输入不含凭据和查询参数的 HTTPS DoH 端点");
     prefs.setStringPref("network.trr.uri",u.href);
   }else if(mode!==5)throw Error("DNS 模式无效");
   prefs.setIntPref("network.trr.mode",mode);
 },
 init(shield){
   this.shield=shield;
   if(prefs.getBoolPref("serein.isolated",false))IOUtils.writeUTF8(PathUtils.join(PathUtils.profileDir,"serein-isolated.ready"),"started");
   const idle=Cc["@mozilla.org/widget/useridleservice;1"].getService(Ci.nsIUserIdleService);
   setInterval(()=>{
     const delay=prefs.getIntPref("serein.lockMinutes",5);
     if(delay>0&&idle.idleTime>=delay*60000)this.lock();
     this.prune();
   },15000);
   setTimeout(()=>this.expire(),30000);setInterval(()=>this.expire(),3600000);
 },
 lock(){const t=token();if(t.hasPassword&&t.isLoggedIn)return t.logout()},
 async expire(){
   const days=prefs.getIntPref("serein.historyDays",0);
   if(this.isolated||![1,7,30,90].includes(days))return;
   const {PlacesUtils}=ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
   await PlacesUtils.history.removeVisitsByFilter({endDate:new Date(Date.now()-days*86400000)});
 },
 async clear(items,minutes){
   const {Sanitizer}=ChromeUtils.importESModule("resource:///modules/Sanitizer.sys.mjs");
   if(!items.length||items.some(x=>!["history","downloads","cookies","formdata","cache","siteSettings","cookiesAndStorage"].includes(x)))throw Error("请选择清理项目");
   if(minutes===0)return Sanitizer.sanitize(items,{ignoreTimespan:true});
   if(!Number.isInteger(minutes)||!policy.api_expiry(minutes,0)||items.some(x=>!["history","downloads","formdata","cookies"].includes(x)))throw Error("所选范围无效");
   const now=Date.now()*1000;
   return Sanitizer.sanitize(items,{ignoreTimespan:false,range:[now-minutes*60000000,now]});
 },
 setShutdown(items){
   if(items.some(i=>!Object.hasOwn(shutdown,i)))throw Error("不支持的清理类型");
   for(const k of [...Object.keys(shutdown),"historyFormDataAndDownloads"])prefs.setBoolPref("privacy.clearOnShutdown_v2."+k,items.includes(k));
   prefs.setBoolPref("privacy.sanitize.sanitizeOnShutdown",!!items.length);
 },
 // Apply an additional CSP to documents only. This cannot weaken an
 // existing server policy and does not rewrite the document or its scripts.
 restrictDocument(ch){
   const type=ch.loadInfo.externalContentPolicyType,c=Ci.nsIContentPolicy;
   if(type!==c.TYPE_DOCUMENT&&type!==c.TYPE_SUBDOCUMENT)return;
   const uri=ch.URI;
   if(!uri.schemeIs("http")&&!uri.schemeIs("https"))return;
   const principal=Services.scriptSecurityManager.createContentPrincipal(uri,{});
   if(Services.perms.testExactPermissionFromPrincipal(principal,"serein-script")!==Ci.nsIPermissionManager.DENY_ACTION)return;
   try{
     const directive="script-src 'none'; worker-src 'none'";
     let previous="";
     try{previous=ch.getResponseHeader("Content-Security-Policy")}catch{}
     if(!previous.split(",").some(x=>x.trim()===directive))
       ch.setResponseHeader("Content-Security-Policy",directive,true);
   }catch{ch.cancel(Cr.NS_BINDING_ABORTED)}
 },
 permission(origin,type,action,browser=null){
   if(!Object.hasOwn(permLabels,type)||!["allow","block","reset","temporary"].includes(action))throw Error("权限类型无效");
   if(type==="serein-script"&&!["block","reset"].includes(action))throw Error("页面脚本只能阻止或恢复默认");
   const u=new URL(origin);
   if(!["http:","https:"].includes(u.protocol)||u.username||u.password||u.href!==u.origin+"/")throw Error("仅填写完整来源，如 https://example.org");
   if(action!=="reset"&&["screen","autoplay-media"].includes(type))throw Error("请在 Firefox 中设置该权限");
   if(["allow","temporary"].includes(action)&&u.protocol!=="https:"&&!["127.0.0.1","localhost"].includes(u.hostname))throw Error("请使用安全来源");
   let principal=Services.scriptSecurityManager.createContentPrincipal(Services.io.newURI(u.origin),{});
   if(action==="temporary"){
     if(!browser||PB.isBrowserPrivate(browser)||browser.contentPrincipal.originNoSuffix!==u.origin||!["camera","microphone","geo"].includes(type))throw Error("请先打开对应的普通网页标签，仅支持相机、麦克风和位置");
     const {SitePermissions:sp}=ChromeUtils.importESModule("resource:///modules/SitePermissions.sys.mjs");
     principal=browser.contentPrincipal;
     if(Services.perms.testPermissionFromPrincipal(principal,type)!==0)throw Error("请先撤销已有的长期权限");
     sp.setForPrincipal(principal,type,sp.ALLOW,sp.SCOPE_TEMPORARY,browser,300000);
   }else if(action==="reset")Services.perms.removeFromPrincipal(principal,type);
   else Services.perms.addFromPrincipal(principal,type,action==="allow"?1:2);
 },
 attach(win){
   const seen=new WeakMap(),owner=this;
   win.gBrowser.addTabsProgressListener({
     onContentBlockingEvent(browser,progress,request,state){
       if(!owner.stats||PB.isBrowserPrivate(browser))return;
       const id=browser.browsingContext?.currentWindowGlobal?.innerWindowId;
       if(!id)return;
       const prev=seen.get(browser),old=prev?.id===id?prev.state:0;
       if((state&fingerprints)&&!(old&fingerprints))owner.shield.stats.protection("fingerprints");
       if((state&cookies)&&!(old&cookies))owner.shield.stats.protection("cookies");
       seen.set(browser,{id,state:old|state});
     }
   });
 },
 prune(){
   const list=this.shield.events,cut=Date.now()-prefs.getIntPref("serein.logMinutes",15)*60000;
   while(list.length&&(list.length>150||list.at(-1).time<cut))list.pop();
 },
 start(ch,details){
   const e={...details,time:Date.now(),https:ch.URI.schemeIs("https"),bytes:null,state:details.reason?"已拦截":"进行中"};
   this.shield.events.unshift(e);this.prune();
   if(!details.reason)try{e.id=ch.channelId}catch{}
 },
 finish(ch){
   if(!this.shield.audit)return;
   try{
     const id=ch.channelId;
     if(!id)return;
     const event=this.shield.events.find(e=>e.id===id);
     if(!event)return;
     const bytes=Number(ch.transferSize);
     if(Number.isSafeInteger(bytes)&&bytes>=0)event.bytes=bytes;
     event.state=Components.isSuccessCode(ch.status)?"完成":"中止或失败";
   }catch{}
 }
};
