// SPDX-License-Identifier: MPL-2.0
export class SereinWalletChild extends JSWindowActorChild {
 receiveMessage({name,data}){if(name==="Invalidate")this.clear?.(data)}
 async handleEvent(event){
   if(!Services.prefs.getBoolPref("serein.web3.provider",false)||!Services.prefs.getBoolPref("serein.web3.wallet",false)||!Services.prefs.getBoolPref("serein.web3.enabled",false))return;
   if(!event.isTrusted||this.bound||!this.contentWindow?.isSecureContext||this.browsingContext.usePrivateBrowsing)return;
   try{
     if(!(await this.sendQuery("Request","ready")).value||this.bound)return;
     const win=this.contentWindow,page=win.wrappedJSObject;
     this.bound=true;
     const provider=Cu.createObjectIn(win);
     const request=({method}={})=>new win.Promise((resolve,reject)=>{
       if(method==="eth_requestAccounts"&&!win.navigator.userActivation.isActive){
         reject(Cu.cloneInto({code:4001,message:"User interaction required"},win));return;
       }
       if(typeof method!=="string"||method.length>48){reject(Cu.cloneInto({code:-32600,message:"Invalid request"},win));return}
       this.sendQuery("Request",method).then(r=>{
         if(!r.error){resolve(Cu.cloneInto(r.value,win));return}
         reject(Cu.cloneInto({code:r.error,message:r.error===4200?"Unsupported method":"Not authorized"},win));
       },()=>reject(Cu.cloneInto({code:4900,message:"Disconnected"},win)));
     });
     Cu.exportFunction(request,provider,{defineAs:"request"});
     const subscriptions=new Set();
     Cu.exportFunction((event,fn)=>{
       if(event==="accountsChanged"&&typeof fn==="function"&&subscriptions.size<32)subscriptions.add(fn);
       return provider;
     },provider,{defineAs:"on"});
     Cu.exportFunction((event,fn)=>{if(event==="accountsChanged")subscriptions.delete(fn);return provider},provider,{defineAs:"removeListener"});
     this.clear=disabled=>{
       for(const fn of subscriptions)try{fn(Cu.cloneInto([],win))}catch{}
       if(disabled){
         subscriptions.clear();
         win.removeEventListener("eip6963:requestProvider",announce);
         if(page.ethereum===Cu.waiveXrays(provider))delete page.ethereum;
       }
     };
     const info=Cu.cloneInto({uuid:"ada84753-6c32-42c2-a855-31c51c8add64",name:"Aurenza Local",rdns:"local.serein.wallet",
       icon:"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Crect x='1' y='3' width='18' height='14' rx='3' fill='%2312644e'/%3E%3C/svg%3E"},win);
     const detail=Cu.waiveXrays(Cu.createObjectIn(win));detail.info=info;detail.provider=provider;
     const announce=()=>win.dispatchEvent(new win.CustomEvent("eip6963:announceProvider",{detail}));
     win.addEventListener("eip6963:requestProvider",announce,false,true);
     if(!page.ethereum)page.ethereum=provider;
     announce();
   }catch{/* An inaccessible page cannot connect. */}
 }
}
