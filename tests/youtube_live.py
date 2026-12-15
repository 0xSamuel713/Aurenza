"""Opt-in YouTube HTML verification. No scripts, media playback or personal profile."""
from driver import ROOT,run
from network import shield
import json,time
prefs={'media.autoplay.default':5,'media.autoplay.allow-muted':False,'media.autoplay.blocking_policy':2,
       'media.mediasource.enabled':False,'browser.cache.disk.enable':False}
rows=[]
video='QCB3xDd8LRo'
host='www.youtube.com'
def setup(d):
    d.chrome("""window.documentsOnly=ch=>{
      ch.QueryInterface(Components.interfaces.nsIHttpChannel);
      if(ch.loadInfo.externalContentPolicyType!==Components.interfaces.nsIContentPolicy.TYPE_DOCUMENT)
        ch.cancel(Components.results.NS_BINDING_ABORTED);
    };Services.obs.addObserver(window.documentsOnly,'http-on-modify-request');
    window.gBrowser.selectedBrowser.browsingContext.allowJavascript=false""")
def inspect(d,mode,watch=False):
    page='/watch?v='+video if watch else '/results?search_query=laptop'
    shield(d,"""const [mode,site,page]=arguments;
      s.setSite(site,mode==='off'?0:-1);s.configure(site,mode==='aggressive'?2:mode==='custom-off'?3:1,77);
      s.parseRules(mode==='exception'?'@@||'+site+page.split('?')[0]+'$document':'',true);
      Services.prefs.setBoolPref('serein.statistics',mode!=='no-stats');
      s.clear();Services.cache2.clear()""",mode,host,page)
    d.chrome("window.openTrustedLinkIn(arguments[0],'current')",'https://'+host+page)
    result={}
    for _ in range(55):
        time.sleep(.25)
        result=d.js(r"""if(!['complete','interactive'].includes(document.readyState))return {};
          const out={};
          for(const s of document.scripts){
            const m=s.textContent.match(/^\s*(?:(?:var|let|const) |window\.)?(ytInitialData|ytInitialPlayerResponse)\s*=\s*(\{.*\})\s*;?\s*$/s);
            if(!m)continue;
            const p=JSON.parse(m[2]);
            if(m[1]==="ytInitialPlayerResponse"){
              Object.assign(out,{id:p.videoDetails?.videoId||null,status:p.playabilityStatus?.status,
                stream:!!p.streamingData,captions:p.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length||0,
                breaks:!!(p.adBreakHeartbeatParams||p.adBreakParams),
                slots:(p.adPlacements?.length||0)+(p.adSlots?.length||0)+(p.playerAds?.length||0)});
            }else{
              let ads=0,normal=0,next=0;
              const walk=(o,n=0)=>{
                if(n>50||!o||typeof o!=='object')return;
                if(o.adSlotRenderer)ads++;
                if(o.videoRenderer?.videoId)normal++;
                if(o.continuationItemRenderer)next++;
                for(const x of Object.values(o))walk(x,n+1);
              };walk(p);Object.assign(out,{ads,normal,next});
            }
          }return out""")
        if ("id" if watch else "normal") in result:break
    result.update(mode=mode,page='watch' if watch else 'search')
    result.update(shield(d,"return {players:s.stats.all.playerResponses,cards:s.stats.all.adCards||0,errors:(s.videoErrors||0)+(s.errors||0)}"))
    print(result,flush=True);rows.append(result)
    d.chrome("window.openTrustedLinkIn('about:blank','current')")
    time.sleep(.3)

def main():
    with run(extra_prefs=prefs) as d:
        setup(d)
        for mode in ('off','standard','aggressive','custom-off','exception','no-stats'):
            inspect(d,mode)
        for mode in ('off','standard','aggressive'):
            inspect(d,mode,True)
    with run(extra_prefs=prefs,private=True) as d:
        setup(d);inspect(d,'private');inspect(d,'private',True)
    (ROOT/'docs/bench/youtube-live-063.json').write_text(json.dumps(rows,indent=2)+'\n')
    for r in rows:
        assert not r['errors'],r
        if r['page']=='search':assert r.get('normal',0)>0 and r.get('next',0)>0,r
        else:assert r.get('id')==video and r.get('stream') and r['status']=='OK',r
        if r['mode'] not in ('off','exception','custom-off'):
            assert not (r.get('slots') or r.get('breaks') or r.get('ads')),r
        if r['mode'] not in ('standard','aggressive'):
            assert not r['cards'] and not r['players'],r
if __name__=='__main__':main()
