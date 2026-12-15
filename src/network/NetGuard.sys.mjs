// SPDX-License-Identifier: MPL-2.0
import {Subprocess} from "resource://gre/modules/Subprocess.sys.mjs";
import {PrivateBrowsingUtils as PB} from "resource://gre/modules/PrivateBrowsingUtils.sys.mjs";
import {setTimeout,clearTimeout,setInterval} from "resource://gre/modules/Timer.sys.mjs";
import * as policy from "resource:///modules/Rush.sys.mjs";
import {Privacy} from "resource:///modules/Privacy.sys.mjs";
import {expected} from "resource:///modules/TunnelHash.sys.mjs";
import {read,write,rules,match,defaults,ensure,hostName} from "resource:///modules/Routes.sys.mjs";
const p=Services.prefs,locked="serein.net.armed",saved="serein.net.previous";
const pps=Cc["@mozilla.org/network/protocol-proxy-service;1"].getService(Ci.nsIProtocolProxyService);
const remote=Ci.nsIProxyInfo.TRANSPARENT_PROXY_RESOLVES_HOST;
const changes={"media.peerconnection.enabled":false,"network.http.http3.enable":false,"network.dns.disablePrefetch":true,
 "network.predictor.enabled":false,"network.prefetch-next":false,"network.proxy.failover_direct":false,
 "network.http.speculative-parallel-limit":0,"network.proxy.socks_remote_dns":true,
 "network.proxy.socks5_remote_dns":true,"network.trr.mode":5,"network.proxy.type":1,
 "network.proxy.http":"","network.proxy.ssl":"","network.proxy.socks":"127.0.0.1","network.proxy.socks_port":1,
 "network.proxy.socks_version":5,"network.proxy.no_proxies_on":""};
const kind=v=>typeof v==="boolean"?"Bool":typeof v==="number"?"Int":"String";
function harden(){
 if(!p.prefHasUserValue(saved)){
   const prev={rtcPolicy:Privacy.rtcAllowed(false)};
   for(const [key,v] of Object.entries(changes)){
     ensure(!p.prefIsLocked(key),"受管理的配置不允许切换");
     prev[key]=p.prefHasUserValue(key)?p["get"+kind(v)+"Pref"](key):null;
   }
   p.setStringPref(saved,JSON.stringify(prev));
 }
 p.setBoolPref(locked,true);
 for(const [key,v] of Object.entries(changes))p["set"+kind(v)+"Pref"](key,v);
 p.savePrefFile(null);
}
function restore(){
 if(p.prefHasUserValue(saved)){
   const prev=JSON.parse(p.getStringPref(saved));
   // Retain an existing stricter Gecko setting if the policy did not change.
   const allowed=Privacy.rtcAllowed(false);
   if(!allowed||prev.rtcPolicy===false)prev["media.peerconnection.enabled"]=allowed;
   for(const [key,v] of Object.entries(changes)){
     if(prev[key]===null)p.clearUserPref(key);
     else p["set"+kind(v)+"Pref"](key,prev[key]);
   }
   p.clearUserPref(saved);
 }
 p.clearUserPref(locked);p.savePrefFile(null);
}
const safePrefs=()=>Object.entries(changes).every(([key,v])=>p["get"+kind(v)+"Pref"](key,null)===v);
const host=u=>u.asciiHost.toLowerCase().replace(/\.$/,"").replace(/^\[|\]$/g,"");
function site(uri){try{return Services.eTLD.getBaseDomain(uri)}catch{return host(uri)}}
function privateChannel(ch){
 const info=ch.loadInfo;
 return !!(info?.browsingContext?.top?.usePrivateBrowsing||info?.originAttributes?.privateBrowsingId||p.getBoolPref("serein.isolated",false));
}
const reason=["通过","洋葱域名需专用浏览器","拒绝规则","配置保护","HTTPS 降级","未列入允许规则","第三方限制","路由锁定","配置载入中"];
const routeLabels=["Gecko 默认","阻止","直接连接","WireGuard","代理"];
const closed=()=>pps.newProxyInfo("socks","127.0.0.1",1,"","serein-locked",remote,0,null);
function makeProxy(v,tag){
 if(v.user)return pps.newProxyInfoWithAuth(v.type,v.host,v.port,v.user,v.password,"",tag,remote,0,null);
 return pps.newProxyInfo(v.type,v.host,v.port,"",tag,v.type==="socks"?remote:0,0,null);
}
export const Net={
 db:defaults(),loaded:false,armed:false,live:null,selected:null,epoch:0,status:"未指定隧道",events:[],audit:false,temporary:new Map(),inflight:new Map(),
 get tor(){return p.getBoolPref("serein.tor",false)},
 launchTor(){
   ensure(!this.tor&&!this.armed,"请先恢复原网络。独立 Tor 窗口不会继承此资料的路由。");
   const exe=Services.dirsvc.get("GreD",Ci.nsIFile).parent;
   exe.append("Aurenza.exe");
   const proc=Cc["@mozilla.org/process/util;1"].createInstance(Ci.nsIProcess);
   proc.init(exe);proc.runwAsync(["--tor"],1);
 },
 async startTor(){
   ensure(this.tor&&p.getBoolPref("serein.isolated",false)&&p.getBoolPref("browser.privatebrowsing.autostart",false));
   this.armed=true;this.status="启动本机 Tor · 禁用联网";
   const id=this.epoch;
   const command=PathUtils.join(PathUtils.parent(Services.dirsvc.get("GreD",Ci.nsIFile).path),"AurenzaTunnel.exe");
   ensure(await IOUtils.computeHexDigest(command,"sha256")===expected);
   const workdir=PathUtils.join(PathUtils.profileDir,"serein-tor");
   await IOUtils.makeDirectory(workdir,{ignoreExisting:false});
   const proc=await Subprocess.call({command,workdir,stderr:"pipe",arguments:["tor"]});
   if(id!==this.epoch){await proc.kill();return}
   this.proc=proc;
   const dead=()=>{if(id===this.epoch){this.torData=null;this.stop();this.status="Tor 进程停止 · 已锁定，请关闭此独立窗口"}};
   proc.wait().then(dead);
   let buffer="";
   try{
    while(id===this.epoch){
      const chunk=await proc.stdout.readString();
      if(id!==this.epoch)return;
      ensure(chunk);buffer+=chunk;ensure(buffer.length<=8192);
      const lines=buffer.split("\n");buffer=lines.pop();
      for(const line of lines){
        const x=JSON.parse(line);
        ensure(Number.isInteger(x.progress)&&x.progress>=0&&x.progress<=100&&Number.isInteger(x.port)&&x.port>=0&&x.port<65536);
        this.torData=x;this.seen=Date.now();
        this.status=x.enabled?"Tor 引导 "+x.progress+"% · "+(x.established?"控制端报告线路已建立":"等待线路，网页已锁定"):"Tor 控制端就绪 · 未允许联网";
        if(x.established&&x.enabled&&x.port&&x.progress===100){
          if(!this.live)this.live={kind:2,proxy:makeProxy({type:"socks",host:"127.0.0.1",port:x.port,user:"serein",password:Services.uuid.generateUUID().toString()},Services.uuid.generateUUID().toString())};
        }else if(this.live){this.live=null;this.flush()}
      }
    }
   }finally{dead()}
 },
 async torAction(action){
   ensure(this.tor&&this.proc&&this.torData);
   ensure(action==="connect"&&!this.torData.enabled||action==="renew"&&this.ready());
   if(action==="renew"){this.live=null;this.flush()}
   await this.proc.stdin.write(action+"\n");
 },
 init(){
   if(this.loading)return;
   this.armed=this.tor||p.getBoolPref(locked,false)||p.prefHasUserValue(saved);
   if(this.armed){this.status="重启后锁定，请重连或明确解除";try{harden()}catch{}}
   this.loading=read().then(x=>{this.apply(x);this.loaded=true}).catch(()=>{this.status="配置不可读取，已锁定";this.error=true});
   pps.registerChannelFilter(this,2147483646);
   for(const topic of ["http-on-modify-request","http-on-stop-request","quit-application-granted","sleep_notification","wake_notification","network:link-status-changed","browser:purge-session-history"])
     Services.obs.addObserver(this,topic);
   setInterval(()=>{this.prune();if(this.armed&&this.live?.kind===1&&!this.ready()&&this.hadHandshake)this.failed("握手或心跳过期")},2000);
 },
 apply(x){
   this.table=rules(x.filters);this.sites=rules(x.sites,true);this.db=x;
 },
 async save(fn){
   await this.loading;ensure(this.loaded&&!this.writing,"请等待写入完成或检查配置");
   this.writing=true;
   try{
     const x=JSON.parse(JSON.stringify(this.db));fn(x);
     await write(x);this.apply(x);
   }finally{this.writing=false}
 },
 async put(profile){
   ensure(!this.armed,"先解除路由锁再变更服务器");
   await this.save(x=>{ensure(!x.profiles.some(v=>v.name===profile.name),"名称重复");x.profiles.push(profile)});
 },
 async settings({mode,filters,split,sites,local,retry}){
   ensure(!this.armed||this.db.split===split&&this.db.sites===sites&&this.db.local===local&&this.db.retry===retry,"请先断开路由再修改分流或重连");
   await this.save(x=>Object.assign(x,{mode,filters,split,sites,local,retry}));
   this.flush();
 },
 ban(name,minutes=15){
   ensure([5,15,60].includes(minutes)&&this.temporary.size<500);
   this.temporary.set(hostName(name),Date.now()+minutes*60000);
   this.flush();
 },
 prune(){
   const now=Date.now();
   for(const [k,v] of this.temporary)if(v<=now)this.temporary.delete(k);
   while(this.events.length&&this.events.at(-1).at<=now-900000)this.events.pop();
 },
 clear(){this.events=[];this.inflight.clear()},
 flush(){
   for(const channel of this.channels||[])try{channel.cancel(Cr.NS_BINDING_ABORTED)}catch{}
   this.channels?.clear();this.inflight.clear();
   try{Services.dns.clearCache(true)}catch{}
   for(const name of ["net:prune-all-connections","net:cancel-all-connections"])Services.obs.notifyObservers(null,name);
 },
 channels:new Set(),
 ready(){
   if(!this.live||!this.armed||!safePrefs())return false;
   if(this.tor)return !!this.torData?.established&&Date.now()-this.seen<5000;
   if(this.live.kind===2)return true;
   const now=Date.now(),age=Math.floor(now/1000)-this.stats.last_handshake_time_sec,beat=Math.floor((now-this.seen)/1000);
   return !!policy.api_net_state(!!this.proc,age,age>>31,beat,beat>>31);
 },
 path(name,pb){
   if(!this.loaded)return 1;
   if(!this.armed)return 0;
   if(this.tor)return this.ready()?4:1;
   const mode=this.live?.kind||-1;
   const local=["127.0.0.1","::1"].includes(name);
   if(local)return this.db.local?2:1;
   return policy.api_net_path(mode,mode>>31,this.ready(),false,this.db.split==="exclude",this.db.split==="include",!!match(this.sites,name,0),pb);
 },
 decide(ch){
   const u=ch.URI,info=ch.loadInfo,name=host(u),pb=privateChannel(ch);
   const port=u.port===-1?(["https","wss"].includes(u.scheme)?443:80):u.port;
   const route=this.path(name,pb);
   const top=info?.browsingContext?.top?.currentWindowGlobal?.documentURI;
   const third=!!(top&&["https","http"].includes(top.scheme)&&info.externalContentPolicyType!==Ci.nsIContentPolicy.TYPE_DOCUMENT&&site(top)!==site(u));
   const prev=info?.redirectChain?.at(-1)?.principal?.URI;
   const downgrade=!!(prev?.scheme==="https"&&u.scheme==="http");
   const bits=match(this.table,name,port),temp=this.temporary.size&&[...this.temporary].some(([k,v])=>v>Date.now()&&(name===k||name.endsWith("."+k)));
   let code=policy.api_firewall(this.db.mode,0,!!((bits&1)||temp),!!(bits&2),third,downgrade,!this.tor&&/(^|\.)onion$/.test(name));
   if(!this.loaded)code=8;else if(route===1)code=7;
   return {code,name,pb,port,route};
 },
 denied:new WeakSet(),
 record(ch,r){
   if(!policy.api_net_log(this.audit,r.pb,0,0)||this.denied.has(ch))return;
   if(r.code)this.denied.add(ch);
   const e={at:Date.now(),host:r.name,port:r.port,scheme:ch.URI.scheme,route:routeLabels[r.route],code:r.code,state:r.code?reason[r.code]:"请求中"};
   this.events.unshift(e);if(this.events.length>300)this.events.pop();
   if(!r.code)this.inflight.set(ch,e);
 },
 applyFilter(ch,original,callback){
   let proxy=original;
   try{
     const u=ch.URI;
     if(["http","https","ws","wss"].includes(u.scheme)){
       const r=this.decide(ch);
       if(r.code){this.record(ch,r);proxy=closed();ch.cancel(Cr.NS_BINDING_ABORTED)}
       else if(r.route===2)proxy=null;
       else if(r.route>=3)proxy=this.live.proxy;
     }else if(this.armed)proxy=closed();
   }catch{
     proxy=closed();try{ch.cancel(Cr.NS_BINDING_ABORTED)}catch{}
   }
   callback.onProxyFilterResult(proxy);
 },
 observe(subject,topic){
   if(topic==="quit-application-granted"){this.stop();return}
   if(topic==="browser:purge-session-history"){this.clear();return}
   if(!topic.startsWith("http-")){
     if(this.armed&&this.selected?.kind===1){
       if(topic==="sleep_notification"){this.stop();this.status="休眠锁定"}
       else if(topic==="wake_notification"||subject&&topic==="network:link-status-changed")this.failed("网络发生变化");
     }
     return;
   }
   try{
     const ch=subject.QueryInterface(Ci.nsIHttpChannel);
     if(topic==="http-on-stop-request"){
       this.channels.delete(ch);
       const e=this.inflight.get(ch);if(!e)return;
       this.inflight.delete(ch);e.ms=Date.now()-e.at;
       if(!e.code)e.state=Components.isSuccessCode(ch.status)?"完成":"中止或失败";
       try{e.bytes=Math.max(0,ch.transferSize||0)}catch{}
       try{e.remote=ch.remoteAddress||""}catch{}
       return;
     }
     if(!["http","https","ws","wss"].includes(ch.URI.scheme))return;
     const r=this.decide(ch);
     if(r.code)ch.cancel(Cr.NS_BINDING_ABORTED);
     else this.channels.add(ch);
     this.record(ch,r);
   }catch{if(topic==="http-on-modify-request")try{subject.cancel(Cr.NS_BINDING_ABORTED)}catch{}}
 },
 stop(){
   this.epoch++;clearTimeout(this.retryTimer);clearTimeout(this.startTimer);
   const proc=this.proc;this.live=null;this.proc=null;this.hadHandshake=false;this.stats=null;
   if(proc)proc.kill().catch(()=>{});
   this.flush();
 },
 failed(text){
   this.stop();this.status=text+" · 保持锁定";
   if(this.armed&&this.db.retry&&this.selected?.kind===1){
     const id=this.epoch;
     this.retryTimer=setTimeout(()=>{if(id===this.epoch)this.connect(this.selected.name).catch(()=>{})},Math.min(60000,5000*2**Math.min(4,this.attempts++)));
   }
 },
 disconnect(){
   this.stop();this.selected=null;this.status="等待用户解除或重连";this.attempts=0;
 },
 release(){
   ensure(!this.tor);this.disconnect();restore();this.armed=false;this.status="已恢复原有 Gecko 路由";
 },
 attempts:0,
 async connect(name){
   await this.loading;
   ensure(!this.tor);const v=this.db.profiles.find(x=>x.name===name);
   ensure(this.loaded&&v,"服务器不存在");
   this.armed=true;this.stop();this.selected=v;this.status="准备连接";
   const id=this.epoch;
   try{
     harden();ensure(safePrefs(),"无法应用路由限制");
     const tag=Services.uuid.generateUUID().toString();
     if(v.kind===2){
       this.live={kind:2,proxy:makeProxy(v,tag)};this.status="已指定代理 · 连通性未验证";return;
     }
     ensure(v.kind===1);
     const command=PathUtils.join(PathUtils.parent(Services.dirsvc.get("GreD",Ci.nsIFile).path),"AurenzaTunnel.exe");
     ensure(await IOUtils.computeHexDigest(command,"sha256")===expected,"隧道程序校验失败");
     if(id!==this.epoch)return;
     const proc=await Subprocess.call({command,stderr:"pipe",arguments:[]});
     if(id!==this.epoch){await proc.kill();return}
     this.proc=proc;this.status="等待 WireGuard 握手";
     const secret=Services.uuid.generateUUID().toString()+Services.uuid.generateUUID().toString();
     this.watch(proc,id,tag,secret).catch(()=>{if(id===this.epoch)this.failed("隧道进程已停止")});
     proc.wait().then(()=>{if(id===this.epoch)this.failed("隧道进程已退出")});
     this.startTimer=setTimeout(()=>{if(id===this.epoch&&!this.hadHandshake)this.failed("握手超时")},18000);
     await proc.stdin.write(JSON.stringify({...v.config,secret})+"\n");
   }catch{if(id===this.epoch)this.failed("连接失败");throw Error("连接未建立，请检查服务器、配置和程序完整性")}
 },
 async watch(proc,id,tag,secret){
   let buffer="";
   while(id===this.epoch){
     const chunk=await proc.stdout.readString();
     if(id!==this.epoch)return;
     ensure(chunk);buffer+=chunk;ensure(buffer.length<=32768);
     const lines=buffer.split("\n");buffer=lines.pop();
     for(const line of lines){
       const row=JSON.parse(line);
       for(const k of ["port","rx_bytes","tx_bytes","last_handshake_time_sec","active"])ensure(Number.isSafeInteger(row[k])&&row[k]>=0);
       ensure(row.port>0&&row.port<=65535);
       const now=Date.now();
       this.rate=this.stats?Math.max(0,(row.rx_bytes+row.tx_bytes-this.stats.rx_bytes-this.stats.tx_bytes)*1000/Math.max(1,now-this.seen)):0;
       this.seen=now;this.stats=row;
       if(!this.live)this.live={kind:1,proxy:makeProxy({type:"socks",host:"127.0.0.1",port:row.port,user:"serein",password:secret},tag)};
       if(this.ready()&&!this.hadHandshake){
         this.hadHandshake=true;this.since=now;this.status="WireGuard 已有握手";this.attempts=0;
       }
     }
   }
 },
 install(win){
   if(!this.tor&&(PB.isWindowPrivate(win)||p.getBoolPref("serein.isolated",false)))return;
   const doc=win.document,b=doc.createXULElement("toolbarbutton");
   b.id="serein-network-button";b.className="toolbarbutton-1";
   b.setAttribute("tooltiptext","网络安全与路由");b.setAttribute("aria-label","网络安全与路由");
   b.setAttribute("image","chrome://serein/content/net.svg");
   b.addEventListener("command",()=>win.openTrustedLinkIn("chrome://serein/content/net.html","tab"));
   doc.getElementById("PanelUI-button").before(b);
   if(this.tor){
     win.openTrustedLinkIn("chrome://serein/content/net.html","current");
     if(!this.torStarted){
       this.torStarted=true;
       setTimeout(()=>this.startTor().catch(()=>{this.status="Tor 未启动 · 保持锁定"}),1500);
     }
   }
 }
};
