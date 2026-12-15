// SPDX-License-Identifier: MPL-2.0
import {api_wallet,api_rpc} from "resource:///modules/Rush.sys.mjs";
import {clearInterval,setInterval,setTimeout,clearTimeout} from "resource://gre/modules/Timer.sys.mjs";
import {PrivateBrowsingUtils as PB} from "resource://gre/modules/PrivateBrowsingUtils.sys.mjs";
const prefs=Services.prefs,dir=()=>PathUtils.join(PathUtils.profileDir,"serein-wallet");
const path=()=>PathUtils.join(dir(),"vault.json");
const topic="serein-wallet-update";
const fail=()=>Error("钱包已锁定、未启用或操作已失效");
const idle=Cc["@mozilla.org/widget/useridleservice;1"].getService(Ci.nsIUserIdleService);
const pref=k=>prefs.getBoolPref("serein.web3."+k,false);
export const Wallet={
 view:null,worker:null,epoch:0,busy:false,clients:new Set(),controllers:new Set(),grants:new Map(),session:0,
 get active(){return pref("enabled")&&pref("wallet")&&!prefs.getBoolPref("browser.privatebrowsing.autostart",false)&&!prefs.getBoolPref("serein.isolated",false)},
 get provider(){return this.active&&pref("provider")},
 flags(win){
   return api_wallet(this.active,pref("wallet"),PB.isWindowPrivate(win),!!this.view,pref("provider"));
 },
 init(){
   if(this.started)return;
   this.started=true;
   prefs.addObserver("serein.web3.",this);
   Services.obs.addObserver(this,"quit-application-granted");
   Services.obs.addObserver(this,"sleep_notification");
 },
 observe(){this.lock()},
 stopIdle(){if(this.idleTimer!=null)clearInterval(this.idleTimer);this.idleTimer=null},
 checkIdle(){
   const min=prefs.getIntPref("serein.web3.idle",5);
   const ms=([1,5,15].includes(min)?min:5)*60000;
   if(this.worker&&(Date.now()-this.touched>=ms||idle.idleTime>=ms))this.lock();
 },
 notify(){Services.obs.notifyObservers(null,topic)},
 invalidate(origin=null){
   for(const actor of this.clients)try{
     if(!origin||actor.manager.documentPrincipal.origin===origin)actor.sendAsyncMessage("Invalidate",!this.provider);
   }catch{this.clients.delete(actor)}
 },
 lock(){
   this.authorization=null;this.epoch++;this.session++;this.view=null;this.selected=null;this.grants.clear();this.invalidate();this.pending=null;
   this.stopIdle();this.cancel?.();this.worker?.terminate();this.worker=null;
   for(const controller of this.controllers)controller.abort();
   this.notify();
 },
 assert(epoch=this.epoch){
   this.checkIdle();
   if(epoch!==this.epoch||!this.active||!this.view)throw fail();
 },
 select(id,index){
   this.assert();
   if(!this.view.wallets.find(w=>w.id===id)?.accounts[index])throw fail();
   this.selected={id,index};this.pending=null;this.session++;this.grants.clear();this.invalidate();this.notify();
 },
 get account(){
   const w=this.view?.wallets.find(w=>w.id===this.selected?.id);
   return w?.accounts[this.selected.index];
 },
 exists(){return IOUtils.exists(path())},
 async read(file=path()){
   const stat=await IOUtils.stat(file);
   if(stat.type!=="regular"||stat.size>1100000)throw Error("备份大小无效");
   return IOUtils.readJSON(file);
 },
 async backup(file){
   this.assert();
   if(this.busy)throw fail();
   await IOUtils.copy(path(),file,{noOverwrite:true});
 },
 async erase(password){
   await this.command({op:"verify",password,file:await this.read()});
   if(!this.active||this.busy)throw fail();
   this.busy=true;this.lock();
   try{
     await IOUtils.remove(path()+".tmp",{ignoreAbsent:true});
     await IOUtils.remove(path());
   }finally{this.busy=false;this.notify()}
 },
 async command(data){
   const clearHistory=data.op==="clearActivity";
   if(clearHistory){
     this.assert();
     if(data.session!==this.session||this.pending||this.authorization)throw fail();
   }
   if(data.op==="remove"){
     this.assert();
     if(!this.selected||data.id!==this.selected.id||data.session!==this.session)throw fail();
   }
   if(data.op==="sign"){
     if(!this.authorization||data.tx!==this.authorization)throw fail();
     this.authorization=null;
   }
   if(!this.active||this.busy)throw fail();
   const epoch=this.epoch;
   const first=["unlock","init","restore"].includes(data.op);
   if(first?!!this.view:!this.view&&data.op!=="verify")throw fail();
   this.busy=true;this.touched=Date.now();
   try{
     if(data.op==="unlock")data.file=await this.read();
     if((data.op==="init"||data.op==="restore")&&await this.exists())throw Error("已存在钱包，禁止覆盖");
     if(epoch!==this.epoch)throw fail();
     const worker=this.worker??=new ChromeWorker("resource:///modules/WalletWorker.js");
     this.idleTimer??=setInterval(()=>this.checkIdle(),1000);
     const result=await new Promise((resolve,reject)=>{
       const timer=setTimeout(()=>this.lock(),60000);
       const stop=()=>{clearTimeout(timer);this.cancel=null;worker.onmessage=worker.onerror=null};
       this.cancel=()=>{stop();reject(fail())};
       worker.onerror=e=>{e.preventDefault();stop();reject(Error("密钥工作线程异常"))};
       worker.onmessage=e=>{
         stop();
         if(e.data.failed)reject(Error("操作被拒绝，请检查密码、备份、重复账户和输入格式"));
         else resolve(e.data.result);
       };
       worker.postMessage({...data,op:data.op==="restore"?"unlock":data.op});
     });
     if(epoch!==this.epoch)throw fail();
     const file=data.op==="restore"?data.file:result.file;
     if(file){
       await IOUtils.makeDirectory(dir(),{ignoreExisting:true});
       if(epoch!==this.epoch)throw fail();
       if((clearHistory||data.op==="remove")&&this.session!==data.session)throw fail();
       await IOUtils.writeJSON(path(),file,{tmpPath:path()+".tmp",noOverwrite:first,flush:true});
     }
     if(epoch!==this.epoch)throw fail();
     if(clearHistory||data.op==="remove"){this.lock();return {}}
     if(result.view){
       this.view=result.view;
       if(data.op==="add"||data.op==="derive"){
         const w=data.op==="add"?this.view.wallets.at(-1):this.view.wallets.find(x=>x.id===data.id);
         this.select(w.id,w.accounts.length-1);
       }else if(!this.selected&&this.view.wallets.length)this.select(this.view.wallets[0].id,0);
       else this.notify();
     }
     if(!this.view){this.stopIdle();worker.terminate();this.worker=null}
     return result;
   }catch(e){
     if(!["verify","sign","reveal"].includes(data.op)||!this.view)this.lock();
     throw e;
   }finally{this.busy=false}
 },
 revokeAll(){
   this.assert();this.session++;this.grants.clear();this.invalidate();this.pending=null;this.notify();
 },
 revoke(origin){this.session++;this.grants.delete(origin);this.invalidate(origin);this.notify()},
 request(actor,method){
   const g=actor.manager,ctx=g.browsingContext,principal=g.documentPrincipal,uri=new URL(principal.originNoSuffix);
   const win=ctx.topChromeWindow,origin=principal.origin;
   const valid=()=>this.provider&&!ctx.usePrivateBrowsing&&!PB.isWindowPrivate(win)&&ctx===ctx.top&&
     ctx.currentWindowGlobal===g&&principal.isContentPrincipal&&(uri.protocol==="https:"||uri.protocol==="http:"&&["localhost","127.0.0.1"].includes(uri.hostname))&&!principal.originAttributes.privateBrowsingId;
   if(!valid())return {error:4100};
   if(method==="ready")return {value:true};
   this.checkIdle();
   const code=({eth_chainId:1,eth_requestAccounts:2,eth_accounts:3})[method];
   if(!Number.isInteger(code))return {error:4200};
   const route=api_rpc(code,0,this.grants.has(origin),!!this.account,true);
   if(route===1)return {value:"0x7a69"};
   if(!route)return code===3?{value:[]}:{error:4100};
   if(route===2){
     if(this.prompting||win.gBrowser.selectedBrowser!==ctx.embedderElement)return {error:4001};
     const session=this.session,addr=this.account.evm;
     this.prompting=true;
     try{
       const ok=Services.prompt.confirm(win,"Aurenza · 只读连接",origin+"\n\n允许此来源在本次解锁期间读取以下地址？\n"+addr+"\n本地链 31337 · 不授权签名、转账或代币支出。");
       this.checkIdle();
       if(!ok||session!==this.session||!valid()||win.gBrowser.selectedBrowser!==ctx.embedderElement)return {error:4001};
       this.grants.set(origin,Date.now());this.notify();
     }finally{this.prompting=false}
   }
   return {value:[this.account.evm]};
 }
};
export function installWallet(win){
 Wallet.init();
 if(PB.isWindowPrivate(win))return;
 const d=win.document,btn=d.createXULElement("hbox"),img=d.createXULElement("image");
 btn.id="serein-wallet";btn.className="toolbarbutton-1";btn.setAttribute("tooltiptext","Aurenza Wallet");
 btn.setAttribute("role","button");btn.setAttribute("aria-label","Aurenza Wallet");btn.setAttribute("tabindex","0");
 img.className="urlbar-icon";img.setAttribute("src","chrome://serein/content/wallet.svg");btn.append(img);
 btn.style.cssText="padding:6px;cursor:pointer;align-items:center";
 img.style.cssText="width:18px;height:18px";
 d.getElementById("PanelUI-button").before(btn);
 const panel=d.createXULElement("panel");panel.id="serein-wallet-popup";panel.setAttribute("type","arrow");
 d.getElementById("mainPopupSet").append(panel);
 function render(){
   const flags=Wallet.flags(win);btn.hidden=!(flags&1);
   panel.replaceChildren();
   if(btn.hidden){panel.hidePopup();return}
   const make=(parent,tag,text,style)=>{
     const e=d.createElementNS("http://www.w3.org/1999/xhtml",tag);parent.append(e);e.textContent=text;e.style.cssText=style;return e;
   };
   const box=make(panel,"div","","width:320px;padding:20px;color:CanvasText;background:Canvas;font:14px/1.6 'Segoe UI';overflow-wrap:anywhere");
   make(box,"b","Aurenza Wallet","font-size:20px");
   make(box,"p",Wallet.view?(Wallet.account?.evm||"尚未添加账户"):"已锁定 · 本机加密","margin:12px 0");
   const button=(text,fn)=>make(box,"button",text,"padding:9px 16px;border:none;background:#12644e;color:white;border-radius:8px;margin-right:8px;cursor:pointer").onclick=fn;
   button("打开钱包",()=>{panel.hidePopup();win.openTrustedLinkIn("chrome://serein/content/wallet.html","tab")});
   if(Wallet.view)button("锁定",()=>Wallet.lock());
 }
 const show=()=>{render();if(!btn.hidden)panel.openPopup(btn,"bottomcenter topright")};
 btn.addEventListener("click",show);btn.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" ")show()});
 Services.obs.addObserver(render,topic);win.addEventListener("unload",()=>Services.obs.removeObserver(render,topic),{once:true});
 render();
}
