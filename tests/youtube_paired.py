"""Compare the same anonymously fetched, in-memory HTML before and after
stream filtering. Do not start a page or store the response, media URLs or IDs."""
from driver import ROOT,run
import json,sys
from youtube_live import video,prefs
session='--session' in sys.argv
rows=[]
with run(extra_prefs=prefs) as d:
    for label,path in [('watch','watch?v='+video),('search','results?search_query=laptop'),('search-browser','results?search_query=firefox+browser'),('home',''),('shorts','shorts/')]:
        r=d.chrome(r"""
         const target=arguments[0], {PlayerStream}=ChromeUtils.importESModule("resource:///modules/VideoData.sys.mjs");
         return (async()=>{
           const res=await window.fetch("https://www.youtube.com/"+target,{cache:"no-store",credentials:arguments[1]?"include":"omit",
             referrerPolicy:"no-referrer",signal:window.AbortSignal.timeout(16000)});
           if(!res.ok||new URL(res.url).hostname!=="www.youtube.com")return {status:res.status};
           const buf=new Uint8Array(await res.arrayBuffer());
           if(buf.length>12000000)return {skip:"oversize"};
           const parts=[];
           for(let i=0;i<buf.length;i+=8192)parts.push(String.fromCharCode(...buf.subarray(i,i+8192)));
           const html=parts.join('');
           function read(text){
             let slots=0,ads=0,breaks=0,normal=[],next=[],details=[],captions=[],streams=[],status=[],assignments=0;
             const walk=(o,depth=0)=>{
               if(!o||typeof o!=="object"||depth>48)return;
               if(o.adSlotRenderer)ads++;
               if(o.videoRenderer?.videoId)normal.push(o.videoRenderer);
               if(o.continuationItemRenderer)next.push(o.continuationItemRenderer);
               for(const obj of Object.values(o))walk(obj,depth+1);
             };
             for(const m of text.matchAll(/<script\b[^>]*>\s*(?:var |let |const |window\.)?(ytInitialData|ytInitialPlayerResponse)\s*=\s*(\{.*?\})\s*;?\s*<\/script>/gs)){
               const obj=JSON.parse(m[2]);assignments++;
               if(m[1]==='ytInitialData')walk(obj);
               else{
                 slots+=(obj.adPlacements?.length||0)+(obj.adSlots?.length||0)+(obj.playerAds?.length||0);
                 breaks+=Number(!!(obj.adBreakParams||obj.adBreakHeartbeatParams));
                 details.push(obj.videoDetails);streams.push(obj.streamingData);captions.push(obj.captions);status.push(obj.playabilityStatus);
               }
             }
             return {slots,ads,breaks,normal,next,details,captions,streams,status,assignments};
           }
           const baseline=read(html);
           let result,ms=[],groups=0,players=0;
           for(let i=0;i<6;i++){
             const output=[];let n=0,v=0;
             const stream=new PlayerStream(true,x=>output.push(x),e=>{n+=e.cards;v+=Number(e.player)});
             const t=window.performance.now();
             for(const part of parts)stream.write(part);
             stream.write("",true);
             const filtered=output.join('');
             if(i)ms.push(window.performance.now()-t);
             if(filtered.length!==html.length||i&&filtered!==result)return {unstable:true};
             result=filtered;groups=n;players=v;
           }
           const after=read(result);
           const same=['details','captions','streams','status','next','normal','assignments'].every(k=>JSON.stringify(baseline[k])===JSON.stringify(after[k]));
           const counts=x=>({placementsOrSlots:x.slots,adRenderers:x.ads,adBreakFlags:x.breaks});
           return {bytes:html.length,parsed:baseline.assignments,normal:baseline.normal.length,
             pagination:baseline.next.length,stream:!!baseline.streams[0],preserved:same,
             before:counts(baseline),after:counts(after),groups,players,medianMs:+ms.sort((a,b)=>a-b)[2].toFixed(3)};
         })().catch(e=>({error:e.name}))""",path,session)
        r.update(label=label)
        print(r,flush=True)
        rows.append(r)
(ROOT/'docs/bench'/('youtube-session-063.json' if session else 'youtube-paired-063.json')).write_text(json.dumps(rows,indent=2)+'\n')
for r in rows:
    assert r.get('preserved') and r.get("parsed",0)>0,r
    assert not any(r["after"].values()),r
    if r["label"]=="watch":assert r["stream"],r
    if r["label"].startswith("search"):assert r["normal"] and r["pagination"],r
