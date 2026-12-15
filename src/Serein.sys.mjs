// SPDX-License-Identifier: MPL-2.0
import {setTimeout} from "resource://gre/modules/Timer.sys.mjs";
import {examine,adEndpoint} from "resource:///modules/Video.sys.mjs";
import {Privacy} from "resource:///modules/Privacy.sys.mjs";
import * as policy from "resource:///modules/Rush.sys.mjs";
import {Lists,userList} from "resource:///modules/Lists.sys.mjs";
import {Stats} from "resource:///modules/Statistics.sys.mjs";
import {canonical,clearAliases} from "resource:///modules/Aliases.sys.mjs";
const pref=Services.prefs,key="serein.";
const counters=["","ads","trackers","manual","scripts"];
const validHost=/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const normalize=s=>s.toLowerCase().replace(/\.$/,"");
const types=new Map(Object.entries({DOCUMENT:"main_frame",SUBDOCUMENT:"sub_frame",SCRIPT:"script",MEDIA:"media",
  IMAGE:"image",IMAGESET:"image",STYLESHEET:"stylesheet",FONT:"font",XMLHTTPREQUEST:"xmlhttprequest",
  FETCH:"xmlhttprequest",BEACON:"beacon",PING:"ping",OBJECT:"object",WEBSOCKET:"websocket"})
  .map(([k,v])=>[Ci.nsIContentPolicy["TYPE_"+k],v]));
function base(uri){try{return Services.eTLD.getBaseDomain(uri)}catch{return normalize(uri.asciiHost)}}
function saveMap(name,map){
  const data=JSON.stringify([...map]);
  if(data.length>32000)throw Error("站点设置已满");
  pref.setStringPref(key+name,data);return map;
}
function readMap(name){
  try{return new Map(JSON.parse(pref.getStringPref(key+name,"[]")))}catch{return new Map()}
}
export const Shield={
  active:false,audit:false,events:[],sites:new Map(),profiles:new Map(),stats:Stats,lists:Lists,
  privateSites:new Map(),privateProfiles:new Map(),privatePaused:new Map(),
  get size(){return Lists.count},
  get level(){return pref.getIntPref(key+"level",1)},
  get mode(){return pref.getIntPref(key+"mode",1)},
  get customFlags(){return pref.getIntPref(key+"customFlags",77)},
  get rules(){return pref.getStringPref(key+"rules","")},
  get counts(){return counters.slice(1).map(k=>pref.getIntPref(key+k,0))},
  init(){
    if(this.active)return;
    ChromeUtils.importESModule("resource:///modules/NetGuard.sys.mjs").Net.init();
    // Old home and AI search used a separate Google preference (index 2).
    // Migrate once, so a later explicit engine choice survives restarts.
    if(!pref.getBoolPref("aurenza.search.migrated",false)){
      if(pref.getIntPref("serein.engine",0)===2)pref.setIntPref("serein.engine",0);
      for(const k of ["browser.urlbar.placeholderName","browser.urlbar.placeholderName.private"]){
        if(pref.getStringPref(k,"")==="Google")pref.clearUserPref(k);
      }
      pref.setBoolPref("aurenza.search.migrated",true);
    }
    this.setLevel(this.level);
    this.sites=readMap("sites");this.paused=readMap("paused");this.profiles=readMap("profiles");
    try{this.parseRules(this.rules)}catch{this.ruleError=true;this.parseRules("")}
    Lists.changed=()=>this.refresh();Lists.init();Stats.init();Privacy.init(this);
    for(const topic of ["last-pb-context-exited","http-on-modify-request","http-on-stop-request","http-on-examine-response","http-on-examine-cached-response","http-on-examine-merged-response","browser:purge-session-history","browser-delayed-startup-finished"])
      Services.obs.addObserver(this,topic);
    this.active=true;
    ChromeUtils.importESModule("resource:///modules/MemorySaver.sys.mjs").MemorySaver.init();
  },
  setLevel(value,flags){Privacy.apply(value,flags);this.refresh()},
  refresh(){
    if(!this.active||this.refreshPending)return;
    this.refreshPending=true;
    setTimeout(()=>{
      this.refreshPending=false;
      for(const win of Services.wm.getEnumerator("navigator:browser")){
        for(const b of win.gBrowser?.browsers||[]){
          try{
            const g=b.browsingContext?.currentWindowGlobal;
            if(g&&/^https?$/.test(g.documentURI.scheme))g.getActor("SereinElements").sendAsyncMessage("Refresh");
          }catch{/* A closing or discarded tab will obtain the policy on its next load. */}
        }
      }
    },50);
  },
  siteLevel(host,pvt=false){
    return (pvt?this.privateSites.get(host):undefined)??this.sites.get(host)??-1;
  },
  toggle(host,pvt=false){
    const resume=pvt?(this.privatePaused.get(host)??this.paused.get(host)):this.paused.get(host);
    this.setSite(host,this.siteLevel(host,pvt)===0?(resume??-1):0,pvt);
  },
  setSite(input,value,pvt=false){
    const host=normalize(input.trim()),updated=new Map(this.sites);
    if(!validHost.test(host)||![-1,0,1,2,3].includes(value))throw Error("请输入完整主机名，不含协议、路径或端口");
    if(pvt){
      const previous=this.siteLevel(host,true);
      if(value!==0)this.privatePaused.delete(host);
      else if(previous>0)this.privatePaused.set(host,previous);
      this.privateSites.set(host,value);this.refresh();return;
    }
    if(value===-1)updated.delete(host);else updated.set(host,value);
    const previous=this.sites.get(host),paused=new Map(this.paused);
    if(value!==0)paused.delete(host);
    else if(previous>0)paused.set(host,previous);
    this.sites=saveMap("sites",updated);
    this.paused=saveMap("paused",paused);
    this.refresh();
  },
  configure(host,mode,flags=this.customFlags,pvt=false){
    if(![-1,1,2,3].includes(mode)||!Number.isInteger(flags)||flags<0||flags>1023)throw Error("策略无效");
    if(!host){
      if(mode===-1)throw Error("需要全局策略");
      pref.setIntPref(key+"mode",mode);pref.setIntPref(key+"customFlags",flags);this.refresh();return;
    }
    host=normalize(host.trim());
    if(!validHost.test(host))throw Error("站点无效");
    if(pvt){
      this.privateProfiles.set(host,mode===-1?null:{mode,flags});this.refresh();return;
    }
    const next=new Map(this.profiles);
    if(mode===-1)next.delete(host);else next.set(host,{mode,flags});
    this.profiles=saveMap("profiles",next);this.refresh();
  },
  parseRules(text,save=false){
    const user=userList(text);
    if(save){pref.setStringPref(key+"rules",user.text);this.ruleError=false}
    this.user=user;if(save)this.refresh();
  },
  effectiveLevel(site,pvt=false){
    const override=this.siteLevel(site,pvt);
    return policy.api_site_privacy(this.level,0,override,override>>31,Privacy.custom,0);
  },
  settings(site,pvt=false){
    const level=this.effectiveLevel(site,pvt);
    const profile=pvt&&this.privateProfiles.has(site)?this.privateProfiles.get(site):this.profiles.get(site);
    const mode=profile?.mode??this.mode,flags=profile?.flags??this.customFlags;
    const features=policy.api_features(mode,0,flags,0,level,0);
    return {mode,level,flags,features,enabled:level!==0};
  },
  selectors(host,pvt=false){
    host=normalize(host);
    const {features}=this.settings(host,pvt);
    if(!(features&8))return [];
    const list=Lists.selectors(host,this.user,!!(features&16));
    list.push("ins.adsbygoogle",".ad-banner",".advertisement-banner","[id^='div-gpt-ad-']","[data-ad-slot][data-ad-client]");
    if(features&16)list.push(".sponsored-ad",".promoted-ad",".floating-ad",".sticky-ad",".video-ad-container","[data-advertisement='true']","[data-testid='ad-slot']","[data-ad-unit]");
    if(/(^|\.)youtube\.com$/.test(host))list.push("ytd-display-ad-renderer","ytd-promoted-sparkles-web-renderer","ytd-ad-slot-renderer","ytd-in-feed-ad-layout-renderer","ytd-banner-promo-renderer","ytd-promoted-video-renderer","ytd-reel-video-renderer[is-ad]",
      "ytd-search-pyv-renderer","ytm-promoted-sparkles-web-renderer","ytm-ad-slot-renderer","ytm-promoted-video-renderer",
      "ytd-rich-item-renderer:has(>#content>ytd-ad-slot-renderer:only-child)",
      "ytd-rich-item-renderer:has(>#content>ytd-in-feed-ad-layout-renderer:only-child)",
      "ytd-engagement-panel-section-list-renderer[target-id='engagement-panel-ads']",
      "#masthead-ad:has(ytd-ad-slot-renderer)","ytd-companion-slot-renderer:has(ytd-ad-slot-renderer)");
    if(/(^|\.)(facebook|instagram)\.com$/.test(host))list.push("article:has(a[href*='/ads/about/'])","div[role='article']:has(a[href*='/ads/about/'])");
    if(/(^|\.)tiktok\.com$/.test(host))list.push("[data-e2e='feed-ad']","[data-e2e='search-ad']");
    if(/(^|\.)twitch\.tv$/.test(host))list.push("[data-a-target='ad-banner']","[data-test-selector='display-ad']");
    if(/(^|\.)dailymotion\.com$/.test(host))list.push(".dm-ad-banner","[data-testid='ad-container']");
    return [...new Set(list)];
  },
  setAudit(enabled){this.audit=!!enabled;if(!enabled)this.events.length=0},
  clear(){
    this.events.length=0;clearAliases();
    for(const k of counters.slice(1))pref.clearUserPref(key+k);
    return Stats.clear();
  },
  forgetPrivate(){
    this.privateSites.clear();this.privatePaused.clear();this.privateProfiles.clear();
  },
  async reset(){
    this.forgetPrivate();
    await Lists.reset();
    this.paused=saveMap("paused",new Map());this.sites=saveMap("sites",new Map());this.profiles=saveMap("profiles",new Map());
    this.parseRules("",true);this.configure("",1,77);this.setAudit(false);this.setLevel(1);
  },
  observe(subject,topic){
    if(topic==="last-pb-context-exited"){this.forgetPrivate();return}
    if(topic==="browser:purge-session-history"){this.clear();return}
    if(topic==="browser-delayed-startup-finished"){
      if(pref.getBoolPref("aurenza.support.available",false) &&
         pref.getBoolPref("aurenza.support.reminders",true) && !pref.getBoolPref("aurenza.support.shown",false)){
        subject.requestIdleCallback(()=>{
          if(!subject.closed)ChromeUtils.importESModule("resource:///modules/Reminder.sys.mjs").Reminder.attach(subject);
        });
      }
      try{ChromeUtils.importESModule("resource:///modules/ShieldsPanel.sys.mjs").install(subject,this)}
      catch(e){console.error("Aurenza panel",e)}
      try{ChromeUtils.importESModule("resource:///modules/Wallet.sys.mjs").installWallet(subject)}
      catch{console.error("Aurenza Wallet initialization failed")}
      try{ChromeUtils.importESModule("resource:///modules/Assistant.sys.mjs").installAI(subject)}
      catch{console.error("Aurenza AI panel initialization failed")}
      try{ChromeUtils.importESModule("resource:///modules/NetGuard.sys.mjs").Net.install(subject)}catch(e){console.error("Aurenza network",e)}
      try{Privacy.attach(subject)}catch(e){console.error("Aurenza privacy",e)}
      return;
    }
    if(topic.startsWith("http-on-examine-")){
      try{
        const channel=subject.QueryInterface(Ci.nsIHttpChannel);
        Privacy.restrictDocument(channel);
        if(topic!=="http-on-examine-merged-response")examine(channel,this);
      }
      catch(e){if(!this.videoErrors)console.error("Aurenza Video",e.name,e.message);this.videoErrors=(this.videoErrors||0)+1}
      return;
    }
    try{this.evaluate(subject.QueryInterface(Ci.nsIHttpChannel),topic==="http-on-stop-request")}
    catch(e){if(!this.errors)console.error("Aurenza request error",e.name,e.message);this.errors=(this.errors||0)+1}
  },
  evaluate(ch,finished){
    const info=ch.loadInfo,ctx=info.browsingContext;
    if(finished)Privacy.finish(ch);
    const uri=ch.URI,type=types.get(info.externalContentPolicyType)||"other";
    if(!ctx||!ctx.isContent){
      if(!finished&&this.audit&&!Privacy.isolated&&policy.api_monitor(info.originAttributes?.privateBrowsingId??-1,0,false,
          !!info.triggeringPrincipal?.isSystemPrincipal,true,false)===4){
        Privacy.start(ch,{site:"浏览器",host:uri.asciiHost,third:false,background:true,reason:0,type,source:"系统主体"});
      }
      return;
    }
    if(!finished&&/\.(?:eth|sol|crypto|nft|zil)\.?$/i.test(uri.asciiHost)){
      ch.cancel(Cr.NS_BINDING_ABORTED);return;
    }
    const doc=type==="main_frame";
    const pb=ctx.top.usePrivateBrowsing||ctx.top.originAttributes?.privateBrowsingId?1:(info.originAttributes?.privateBrowsingId??-1);
    if(finished){if(Privacy.stats&&pb===0&&Components.isSuccessCode(ch.status)&&!doc)Stats.observe(ch,type);return}
    const previous=info.redirectChain?.length?info.redirectChain[0]?.principal?.URI:null;
    const opener=doc&&(!ctx.currentWindowGlobal||ctx.currentWindowGlobal.documentURI?.spec==="about:blank")&&ctx.opener?.currentWindowGlobal?.documentURI;
    const risk=doc&&(opener||previous);
    let top=doc?(risk||uri):ctx.top.currentWindowGlobal?.documentURI;
    if(!top||!(top.schemeIs("https")||top.schemeIs("http")))return;
    const host=normalize(uri.asciiHost),site=normalize(top.asciiHost);
    let third=base(uri)!==base(top);
    const settings=this.settings(site,pb===1),{features,level,enabled}=settings;
    const kind=doc?1:type==="script"?2:type==="sub_frame"?3:0;
    const popup=!!opener&&!!(features&64);
    let [user,sub,source]=enabled?Lists.match(uri.spec,top.prePath,type,this.user,popup,third):[0,0,""];
    let alias=null;
    if(!user&&!sub&&host!==site&&policy.api_alias(features,0,third,kind,0,pb,pb>>31)){
      const real=canonical(host,site,info.originAttributes);
      if(real){
        const mapped=uri.mutate().setHost(real).finalize();
        if(base(mapped)!==base(top)){
          const [,code,id]=Lists.match(mapped.spec,top.prePath,type,null);
          if(code===1||code===2){alias=real;sub=code;source=id;third=true}
        }
      }
    }
    if(!sub&&third&&((host==="connect.facebook.net"&&/\/fbevents\.js(?:\?|$)/.test(uri.pathQueryRef))||
      (host==="www.facebook.com"&&uri.pathQueryRef.split("?")[0]==="/tr/")||/(^|\.)google-analytics\.com$/.test(host))){
      sub=2;source="Tracking pixel";
    }
    const videoAd=adEndpoint(uri)&&policy.api_video_request(settings.mode,0,features,0,enabled,user,0,sub,0,doc,third);
    if(videoAd&&!sub){sub=1;source="YouTube · 广告接口"}
    const reason=enabled?policy.api_network(videoAd?features|2:features,0,user,0,sub,0,third,kind,0,!!risk,level===3):0;
    if(reason)ch.cancel(Cr.NS_BINDING_ABORTED);
    const mask=policy.api_monitor(pb,pb>>31,true,false,this.audit,Privacy.stats);
    if(doc&&(mask&1)&&info.unstrippedURI)Stats.protection("stripped");
    if(reason&&(mask&1)){
      const k=key+counters[reason];
      pref.setIntPref(k,Math.min(2147483647,pref.getIntPref(k,0)+1));
      Stats.record(site,reason,type);
    }
    if(mask&2){
      Privacy.start(ch,{site,host,third,background:false,reason,type,source:reason?(source||"动态策略"):"",alias});
    }
  }
};
