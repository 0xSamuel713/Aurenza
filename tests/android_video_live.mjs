// SPDX-License-Identifier: MPL-2.0
// Opt-in document-only replay. No cookies, accounts, JS execution or media.
import assert from "node:assert/strict";
import {PlayerStream} from "../src/shields/VideoData.sys.mjs";
for(const form of ["Mobile","Tablet"]){
  for(const path of ["results?search_query=laptop","watch?v=QCB3xDd8LRo","shorts/"]){
    const response=await fetch("https://m.youtube.com/"+path,{
      headers:{"User-Agent":"Mozilla/5.0 (Android 14; "+form+"; rv:162.0) Gecko/162.0 Firefox/162.0"},
      signal:AbortSignal.timeout(20000)
    });
    assert.equal(response.status,200);
    assert.ok(response.headers.get("content-type").startsWith("text/html"));
    const source=Buffer.from(await response.arrayBuffer()).toString("latin1");
    let out="",players=0,cards=0;
    const stream=new PlayerStream(true,b=>out+=b,e=>{players+=Number(e.player);cards+=e.cards;});
    for(let i=0;i<source.length;i+=16384)stream.write(source.slice(i,i+16384));
    stream.write("",true);
    assert.equal(out.length,source.length);
    assert.equal(out!==source,!!(cards||players));
    for(const field of ["videoId","streamingData","captionTracks","continuationItemRenderer","videoRenderer","playabilityStatus"]){
      const token='"'+field+'":';
      if(!cards)assert.equal(source.split(token).length,out.split(token).length);
    }
    const normalized=[source,out].map(s=>s.replaceAll("\\x22",'"').replaceAll("\\x5b","[").replaceAll("\\x7b","{"));
    const counts=pattern=>normalized.map(s=>s.match(pattern)?.length||0);
    const normal=counts(/"(?:videoRenderer|videoWithContextRenderer|compactVideoRenderer|lockupViewModel)":/g);
    assert.equal(normal[0],normal[1]);
    const videoId=normalized[1].includes('"videoId":"QCB3xDd8LRo"');
    if(path.startsWith("watch"))assert.ok(videoId,"Expected watch document was not returned");
    else if(path.startsWith("shorts")){
      assert.ok(normalized[0].includes("ytInitialReelWatchSequenceResponse"),"Shorts document missing");
      for(const key of ["continuationCommand","reelPlayerOverlayRenderer","reelWatchEndpoint"]){
        const [before,after]=counts(new RegExp('"'+key+'":',"g"));
        if(!cards||key==="continuationCommand")assert.equal(after,before);
      }
    }else assert.ok(normal[0]>0,"No ordinary search results returned");
    const slots=counts(/"(?:adPlacements|adSlots|playerAds)":\s*\[\s*\{/g);
    if(slots[0])assert.ok(players>0&&slots[1]<slots[0],"Unfiltered player ad array");
    console.log({form,page:path.split("?")[0],host:new URL(response.url).hostname,bytes:out.length,
      players,cards,videoId,slots,normal,
      timings:counts(/AD_PLACEMENT_KIND_(?:END|MIDDLE)|AD_SLOT_TIMING_TYPE_(?:MID_ROLL|POST_ROLL)/g)});
  }
}
