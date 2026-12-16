// SPDX-License-Identifier: MPL-2.0
// Offline unit tests for the GeckoView adapter. Browser measurements are separate.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
function read(path){return readFileSync(new URL("../"+path,import.meta.url),"utf8");}
const assets="android/app/src/main/assets/video/";
const parser=read("src/shields/VideoData.sys.mjs").replace(/^export /gm,"");
const manifest=JSON.parse(read(assets+"manifest.json"));
assert.ok(!manifest.permissions.includes("<all_urls>"));
assert.ok(!manifest.permissions.some(s=>s.includes("googlevideo.com")));
let cancel,inspect,filter;
const messages=[];
const context=vm.createContext({URL,browser:{
  runtime:{sendNativeMessage:async(name,data)=>{messages.push([name,data.metric,data.n]);}},
  webRequest:{
    onBeforeRequest:{addListener:f=>cancel=f},
    onHeadersReceived:{addListener:f=>inspect=f},
    filterResponseData:()=>filter
  }
}});
vm.runInContext(parser+"\n"+read(assets+"network.js"),context);
const watch="https://m.youtube.com/watch?v=X";
const sample={url:"https://m.youtube.com/pagead/adview",type:"xmlhttprequest",documentUrl:watch,incognito:false};
assert.equal(cancel(sample).cancel,true);
assert.equal(cancel({...sample,url:"https://googleads.g.doubleclick.net/pagead/ads"}).cancel,true);
for(const url of [watch,"https://rr1.googlevideo.com/videoplayback","https://www.youtube.com/api/timedtext",
  "https://m.youtube.com/youtubei/v1/player","https://m.youtube.com/api/stats/watchtime",
  "https://m.youtube.com/youtubei/v1/player/ad_breaks","https://notdoubleclick.net/ad"]){
  assert.equal(cancel({...sample,url}),undefined);
}
assert.equal(cancel({...sample,documentUrl:"https://www.youtube.com.evil.example/"}),undefined);
assert.equal(cancel({...sample,type:"main_frame"}),undefined);
assert.equal(cancel({...sample,incognito:true}).cancel,true);
assert.equal(messages.length,2);
const response={...sample,type:"main_frame",url:watch,statusCode:200,responseHeaders:[{name:"Content-Type",value:"text/html; charset=utf-8"}]};
for(const invalid of [{statusCode:206},{url:"https://m.youtube.com/account"},{responseHeaders:[]},
  {url:"https://unrelated.example/watch"},{type:"media"}]){
  filter={};
  inspect({...response,...invalid});
  assert.equal(filter.ondata,undefined);
}
const prefix='<script>var ytInitialPlayerResponse = {"playabilityStatus":{},"videoDetails":{"videoId":"XYZ","title":"中文"},"adSlots":';
const suffix=',"captions":{"title":"字幕"}};</script>';
function replay(details,input,expected){
  const out=[];
  let closed=0;
  filter={write:b=>out.push(Buffer.from(b)),close:()=>closed++};
  inspect(details);
  const bytes=Buffer.from(input);
  for(let i=0;i<bytes.length;i+=3)filter.ondata({data:bytes.subarray(i,i+3)});
  filter.onstop();
  assert.equal(closed,1);
  assert.equal(Buffer.concat(out).toString(),expected);
}
replay(response,prefix+"[1]"+suffix,prefix+"[] "+suffix);
const json={...response,url:"https://youtubei.googleapis.com/youtubei/v1/search?key=x",type:"xmlhttprequest",responseHeaders:[{name:"content-type",value:"application/json"}]};
const item='{"adSlotRenderer":{}}';
replay(json,'{"contents":['+item+']}','{"contents":['+" ".repeat(item.length)+']}');
replay(json,'{"broken":','{"broken":');
assert.deepEqual(messages.map(m=>m[1]),["requests","requests","players","inspected","cards","inspected","inspected"]);
replay({...response,incognito:true},prefix+"[1]"+suffix,prefix+"[] "+suffix);
assert.equal(messages.length,7);
console.log("Android routing, private counts, split UTF-8, HTML/JSON, captions and pass-through passed");
for(const path of ["get_midroll_info?v=X","youtubei/v1/player/ad_break?key=x","youtubei/v1/player/ad_break_heartbeat"]){
  assert.equal(cancel({...sample,url:"https://m.youtube.com/"+path}).cancel,true);
  assert.equal(cancel({...sample,url:"https://m.youtube.com/"+path,documentUrl:"https://example.org/"}),undefined);
}
for(const path of ["player","next","get_watch","reel/reel_item_watch","reel/reel_watch_sequence/"]){
  const detail={...json,url:"https://m.youtube.com/youtubei/v1/"+path,documentUrl:"https://m.youtube.com/shorts/abc"};
  const player={playabilityStatus:{status:"OK"},videoDetails:{videoId:"X"},streamingData:{formats:[{itag:18}]},
    adPlacements:["MID_ROLL","POST_ROLL"].map(kind=>({adPlacementRenderer:{config:{adPlacementConfig:{kind}}}})),
    captions:{captionTracks:[{languageCode:"zh"}]},adBreakHeartbeatParams:"abc"};
  const nested={entries:[{command:{reelWatchEndpoint:{playerResponse:player}}}]};
  const src=JSON.stringify(nested);
  const before=JSON.stringify(player.adPlacements);
  replay(detail,src,src.replace(before,"[]".padEnd(before.length)).replace('"abc"','""   '));
}
console.log("Mid/post placement and Shorts player routing checks passed");
// Exercise the button guard without loading a live ad. No synthetic playback results.
const listeners={};
let notify,frame,clicks=0,showing=false,visible=true;
const button={disabled:false,closest:()=>null,getClientRects:()=>visible?[{}]:[],click:()=>clicks++};
const player={isConnected:true,classList:{contains:()=>showing},querySelectorAll:()=>[{disabled:true},button]};
const on=(event,fn)=>listeners[event]=fn;
const dom={document:{addEventListener:on,querySelector:()=>player},window:{addEventListener:on},
  getComputedStyle:()=>({visibility:"visible"}),requestAnimationFrame:f=>{frame=f;return 1;},
  cancelAnimationFrame:()=>{},MutationObserver:class{constructor(f){notify=f;}disconnect(){}observe(){}}};
vm.runInNewContext(read(assets+"skip.js"),dom);
listeners.DOMContentLoaded();frame();
visible=false;showing=true;notify();frame();
visible=true;button.disabled=true;notify();frame();
assert.equal(clicks,0);
button.disabled=false;notify();frame();notify();frame();
assert.equal(clicks,1);
showing=false;notify();frame();showing=true;notify();frame();
assert.equal(clicks,2);
let shortsClicks=0;
const reel={...player,querySelectorAll:()=>[{...button,click:()=>shortsClicks++}]};
listeners.playing({type:"playing",target:{closest:()=>reel}});frame();
assert.equal(shortsClicks,1);
assert.equal(clicks,2);
listeners.pagehide();
console.log("Skip control visibility, disabled state, repeated mutations and subsequent ad checks passed");
