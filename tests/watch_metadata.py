"""Opt-in live check. Only the watch HTML is needed. Never start the player."""
import json, time
from driver import run, ROOT
from network import shield
video="QCB3xDd8LRo"
url="https://www.youtube.com/watch?v="+video
rows=[]
with run(extra_prefs={"media.autoplay.default":5,"media.autoplay.allow-muted":False,
                       "media.autoplay.blocking_policy":2,"media.mediasource.enabled":False}) as d:
    d.chrome("""window.stopAssets=ch=>{
        ch.QueryInterface(Components.interfaces.nsIHttpChannel);
        if(ch.loadInfo.externalContentPolicyType!==Components.interfaces.nsIContentPolicy.TYPE_DOCUMENT)
            ch.cancel(Components.results.NS_BINDING_ABORTED);
    };Services.obs.addObserver(window.stopAssets,'http-on-modify-request');
    window.gBrowser.selectedBrowser.browsingContext.allowJavascript=false""")
    for mode in (0,1,2):
        shield(d,"""s.setSite("www.youtube.com",arguments[0]===0?0:-1);
            s.configure('www.youtube.com',arguments[0]||1,77);s.clear();
            Services.cache2.clear();""",mode)
        d.chrome("window.openTrustedLinkIn(arguments[0],'current')",url)
        row={}
        for _ in range(40):
            time.sleep(.35)
            row=d.js(r"""for(const tag of document.scripts){
                const m=tag.textContent.match(/^(?:\s*(?:var |let |const |window\.)?ytInitialPlayerResponse\s*=\s*)(\{.*\})\s*;?\s*$/s);
                if(!m)continue;
                try{
                    const p=JSON.parse(m[1]);
                    return {id:p.videoDetails?.videoId||null,status:p.playabilityStatus?.status,
                      placements:p.adPlacements?.length||0,slots:p.adSlots?.length||0,
                      heartbeat:!!p.adBreakHeartbeatParams,playerAds:p.playerAds?.length||0,
                      stream:!!p.streamingData,captionTracks:p.captions?.playerCaptionsTracklistRenderer?.captionTracks?.length||0};
                }catch{}
            }return {}""")
            if row:break
        row.update(mode=mode,edited=shield(d,"return s.stats.all.playerResponses"))
        print(row,flush=True)
        rows.append(row)
        d.chrome("window.openTrustedLinkIn('about:blank','current')")
        time.sleep(.5)
    d.chrome("Services.obs.removeObserver(window.stopAssets,'http-on-modify-request')")
(ROOT/'docs/bench/watch-metadata-063.json').write_text(json.dumps(rows,indent=2)+"\n")
for row in rows:
    assert row.get('id')==video and row.get('stream') and row.get('status')=='OK',row
    if row["mode"]:
        assert not any(row[k] for k in ("placements","slots","heartbeat","playerAds"))
    else:
        assert row['edited']==0
