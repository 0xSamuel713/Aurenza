// SPDX-License-Identifier: MPL-2.0
import {setInterval,clearInterval} from "resource://gre/modules/Timer.sys.mjs";
import {api_sleep} from "resource:///modules/Rush.sys.mjs";
const pref="aurenza.sleep";
export const MemorySaver={
  get limit(){return Services.prefs.getIntPref(pref,0)},
  init(){
    Services.prefs.addObserver(pref,this);
    this.observe();
  },
  observe(){
    if(this.timer!=null)clearInterval(this.timer);
    this.timer=null;
    if([30,60,120].includes(this.limit)&&!Services.prefs.getBoolPref("serein.isolated",false)){
      this.timer=setInterval(()=>Services.tm.idleDispatchToMainThread(()=>this.sweep().catch(()=>{})),60000);
    }
  },
  async sweep(){
    const limit=this.limit;
    if(!this.timer||this.running)return false;
    this.running=true;
    try{
      const {TabUnloader}=ChromeUtils.importESModule("moz-src:///browser/components/tabbrowser/TabUnloader.sys.mjs");
      for(const {tab,gBrowser,weight} of await TabUnloader.getSortedTabs(limit*60000)){
        if(this.limit!==limit)return false;
        const b=tab.linkedBrowser,ctx=b?.browsingContext;
        if(!ctx||!b.isConnected||weight!==0||!/^https?$/.test(b.currentURI.scheme))continue;
        const guard=tab.selected||tab.pinned||tab.closing||tab.multiselected||tab.undiscardable||
          tab.hasAttribute("busy")||b.webProgress.isLoadingDocument||tab.soundPlaying||tab.pictureinpicture||
          ctx.usePrivateBrowsing||ctx.isActive||ctx.hasValidTransientUserGestureActivation||
          ctx.currentWindowGlobal?.hasActivePeerConnections()||ctx.currentWindowGlobal?.hasBeforeUnload||
          ctx.currentWindowGlobal?.hasUserInteraction||ctx.currentWindowGlobal?.hasFormInteraction||
          gBrowser.selectedTab===tab||tab.hasAttribute("sharing")||tab.hasAttribute("activemedia-blocked");
        const minutes=Math.floor((Date.now()-tab.lastAccessed)/60000);
        if(!Number.isSafeInteger(minutes)||!api_sleep(minutes,0,limit,0,!!guard))continue;
        const page=ctx.currentWindowGlobal,last=tab.lastAccessed;
        try{
          if(!await page.getActor("SereinElements").sendQuery("MaySleep"))continue;
          if(this.limit===limit&&page===ctx.currentWindowGlobal&&tab.lastAccessed===last&&
             !ctx.isActive&&!tab.selected&&!tab.pinned&&!tab.closing&&!tab.soundPlaying&&!tab.pictureinpicture&&
             !page.hasActivePeerConnections()&&!b.webProgress.isLoadingDocument&&gBrowser.discardBrowser(tab))return true;
        }catch{/* A closing or navigating page is never forced out. */}
      }
      return false;
    }finally{this.running=false}
  }
};
