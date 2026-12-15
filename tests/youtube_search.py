"""Opt-in on-site navigation check. Never play or store media."""
import json,time
from driver import ROOT,run
from network import shield
from youtube_live import prefs,host
rows=[]
with run(extra_prefs=prefs) as d:
    d.chrome("""window.searchCalls=0;window.guard=ch=>{
      ch.QueryInterface(Components.interfaces.nsIHttpChannel);
      if(ch.URI.asciiHost==='www.youtube.com'&&ch.URI.pathQueryRef.startsWith('/youtubei/v1/search?'))window.searchCalls++;
      if(ch.loadInfo.externalContentPolicyType===Components.interfaces.nsIContentPolicy.TYPE_MEDIA||
         ch.URI.asciiHost.endsWith('.googlevideo.com')||ch.URI.pathQueryRef?.includes('videoplayback'))
         ch.cancel(Components.results.NS_BINDING_ABORTED);
    };Services.obs.addObserver(window.guard,'http-on-modify-request')""")
    shield(d,"s.configure(arguments[0],1,77);s.clear()",host)
    d.chrome("window.openTrustedLinkIn('https://www.youtube.com/results?search_query=laptop','current')")
    start=None
    previous=None
    for term in ['laptop','firefox browser','computer monitor']:
        before=shield(d,"return s.stats.all.adCards")
        if start:
            d.js("""const w=window.wrappedJSObject,app=document.querySelector('ytd-app').wrappedJSObject;
              const query=arguments[0],endpoint={searchEndpoint:{query},commandMetadata:{webCommandMetadata:{
                url:'/results?search_query='+encodeURIComponent(query),webPageType:'WEB_PAGE_TYPE_SEARCH',rootVe:4724}}};
              app.dispatchEvent(new w.CustomEvent('yt-navigate',{bubbles:true,composed:true,
                detail:w.JSON.parse(JSON.stringify({endpoint}))}));""",term)
        for _ in range(60):
            time.sleep(.3)
            state=d.js("""const app=document.querySelector('ytd-app')?.wrappedJSObject;
              const s=document.querySelector('ytd-search')||document.querySelector('ytd-page-manager');
              return {ready:!!app?.handleNavigate&&document.readyState==='complete'&&
                 (new URL(location.href)).searchParams.get("search_query")===arguments[0],
                sameDocument:!arguments[1]||performance.timeOrigin===arguments[1],
                first:s?.querySelector('a[href*="/watch?"]')?.getAttribute('href')?.split('&')[0]||null,
                ordinary:s?.querySelectorAll('a[href*="/watch?"]').length||0}""",term,start)
            if state.get('ready') and state.get('ordinary') and previous!=state['first']:break
        current=state.pop('first',None)
        state['changed']=bool(current and previous!=current)
        previous=current
        time.sleep(2)
        state.update(d.js("""const s=document.querySelector('ytd-search')||document.querySelector('ytd-page-manager');
          const visible=x=>x.getClientRects().length>0;
          const videos=new Set(Array.from(s?.querySelectorAll('a[href*="/watch?"]')||[]).filter(visible).map(a=>new URL(a.href).searchParams.get('v')).filter(Boolean));
          return {visible:videos.size,
           visibleAds:Array.from(s?.querySelectorAll('ytd-ad-slot-renderer,ytd-search-pyv-renderer,ytd-promoted-video-renderer')||[]).filter(visible).length,
           renderers:document.querySelectorAll('ytd-video-renderer,yt-lockup-view-model').length}"""))
        state['api']=d.chrome('return window.searchCalls')
        state.update(term=term,removed=shield(d,"return s.stats.all.adCards")-before,
                     errors=shield(d,"return (s.videoErrors||0)+(s.errors||0)"))
        print(state,flush=True);rows.append(state)
        if not state.get('ready'):break
        if not start:start=d.js('return performance.timeOrigin')
    d.chrome("Services.obs.removeObserver(window.guard,'http-on-modify-request')")
(ROOT/'docs/bench/youtube-search-063.json').write_text(json.dumps(rows,indent=2)+'\n')
assert len(rows)==3 and rows[-1]['api']>=2
for row in rows:assert row['ready'] and row['changed'] and row['sameDocument'] and row['visible'] and not row['errors'] and not row['visibleAds'],row
