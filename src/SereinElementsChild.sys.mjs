// SPDX-License-Identifier: MPL-2.0
function unique(doc,el){
  if(!el||["html","body","head"].includes(el.localName))return null;
  const path=[];
  for(let e=el;e&&path.length<14;e=e.parentElement){
    if(/^[\p{L}_][\p{L}\p{N}_-]{0,90}$/u.test(e.id)&&doc.querySelectorAll("#"+e.id).length===1){
      path.unshift("#"+e.id);break
    }
    if(!/^[a-z][a-z0-9-]*$/.test(e.localName))return null;
    let pos=1;
    for(let p=e.previousElementSibling;p;p=p.previousElementSibling)if(p.localName===e.localName)pos++;
    path.unshift(e.localName+":nth-of-type("+pos+")");
    if(e.parentElement===doc.body){path.unshift("body");break}
  }
  const selector=path.join(" > ");
  return selector.length<=400&&doc.querySelectorAll(selector).length===1?selector:null;
}
export class SereinElementsChild extends JSWindowActorChild {
  sheet(css){
    const utils=this.contentWindow.windowUtils;
    const url="data:text/css;charset=utf-8,"+encodeURIComponent(css);
    utils.loadSheetUsingURIString(url,utils.USER_SHEET);
    return ()=>{try{utils.removeSheetUsingURIString(url,utils.USER_SHEET)}catch{}}
  }
  async handleEvent(event){
    if(!event.isTrusted)return;
    if(event.type==="contextmenu"){this.target=event.composedTarget||event.target;return}
    if(event.type==="DOMContentLoaded"||(event.type==="pageshow"&&event.persisted))await this.refresh();
  }
  generation=0;
  sheets=[];
  reset(){
    this.stopHelpers?.();this.stopHelpers=null;
    for(const remove of this.sheets.splice(0))remove();
    this.preview?.();this.preview=null;
  }
  async refresh(){
    const generation=++this.generation;
    try{
      const {rules,scriptlets}=await this.sendQuery("Selectors");
      if(generation!==this.generation||!this.contentWindow)return;
      this.reset();
      if(!rules.length)this.cancel?.();
      for(let i=0;i<rules.length;i+=200)
        this.sheets.push(this.sheet(":is("+rules.slice(i,i+200).join(",")+"){display:none!important}"));
      if(scriptlets)this.runHelpers();
    }catch(e){if(e.name!=="AbortError")console.error("Aurenza styles",e.name)}
  }
  runHelpers(){
    const doc=this.document,win=this.contentWindow;
    this.sheets.push(this.sheet(".ad-wrapper:empty,.ad-placeholder:empty,[data-ad-container]:empty,.ad-wrapper:has(>ins.adsbygoogle:only-child),.ad-wrapper:has(>.ad-banner:only-child){display:none!important}"));
    if(!["youtube.com","www.youtube.com","m.youtube.com","www.youtube-nocookie.com"].includes(doc.location.hostname))return;
    // Rebind on SPA navigation. Watch only the current player and never seek,
    // mute or replace the video. The same button may be reused for later ads.
    let player,frame=0,last=null;
    const check=()=>{
      frame=0;
      if(!player?.isConnected||!player.classList.contains("ad-showing")){last=null;return}
      const btn=player.querySelector("button:is(.ytp-skip-ad-button,.ytp-ad-skip-button,.ytp-ad-skip-button-modern)");
      if(!btn||btn.disabled||btn.closest('[hidden],[aria-hidden="true"]')||
         !btn.getClientRects().length||win.getComputedStyle(btn).visibility!=="visible"){last=null;return}
      if(btn!==last){last=btn;btn.click()}
    };
    const obs=new win.MutationObserver(()=>{
      if(!frame)frame=win.requestAnimationFrame(check);
    });
    const bind=()=>{
      obs.disconnect();player=doc.getElementById("movie_player");last=null;
      if(player)obs.observe(player,{childList:true,subtree:true,attributes:true,attributeFilter:["class","disabled","aria-hidden","hidden"]});
      if(!frame)frame=win.requestAnimationFrame(check);
    };
    // The SPA may replace the player after navigation has already fired.
    // Rebind on lifecycle signals instead of observing the entire feed.
    const signals=["yt-navigate-finish","yt-player-updated","yt-page-data-updated"];
    const recheck=()=>{
      if(!player?.isConnected||player!==doc.getElementById("movie_player"))bind();
      else if(!frame)frame=win.requestAnimationFrame(check);
    };
    bind();
    for(const event of signals)doc.addEventListener(event,recheck);
    doc.addEventListener("loadedmetadata",recheck,true);
    win.addEventListener("load",recheck);
    this.stopHelpers=()=>{
      obs.disconnect();if(frame)win.cancelAnimationFrame(frame);
      for(const event of signals)doc.removeEventListener(event,recheck);
      doc.removeEventListener("loadedmetadata",recheck,true);
      win.removeEventListener("load",recheck);
    };
  }
  didDestroy(){this.generation++;this.cancel?.();this.reset()}
  receiveMessage({name,data}){
    if(name==="MaySleep"){
      const doc=this.document;
      return doc.hidden&&doc.readyState==="complete"&&!this.contentWindow.navigator.userActivation.hasBeenActive&&
        !doc.querySelector("iframe,frame,audio,video,form,input,textarea,select,[contenteditable],embed,object");
    }
    if(name==="Refresh")return this.refresh();
    if(name==="Revert"){this.preview?.();this.preview=null;return}
    if(name!=="Pick")return;
    this.cancel?.();this.preview?.();
    const win=this.contentWindow,doc=this.document;
    return new Promise(resolve=>{
      let unmark;
      const move=e=>{
        if(!e.isTrusted)return;
        unmark?.();
        const css=unique(doc,e.target);
        if(css)unmark=this.sheet(css+"{outline:3px solid #ef643e!important;cursor:crosshair!important}");
      };
      const finish=el=>{
        unmark?.();this.cancel=null;
        for(const [name,fn] of handlers)win.removeEventListener(name,fn,true);
        const css=el&&unique(doc,el);
        if(css)this.preview=this.sheet(css+"{display:none!important}");
        resolve(css||null);
      };
      const click=e=>{
        if(!e.isTrusted)return;
        e.preventDefault();e.stopImmediatePropagation();finish(e.target);
      };
      const handlers=[["mousemove",move],["click",click],["keydown",e=>{if(e.key==="Escape")finish(null)}],["pagehide",()=>finish(null)]];
      this.cancel=()=>finish(null);
      if(data.context&&this.target?.isConnected){finish(this.target);return}
      for(const [name,fn] of handlers)win.addEventListener(name,fn,true);
    })
  }
}
