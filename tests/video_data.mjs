// Parser fixtures only. Real watch-page measurements are in watch_regression.py.
import assert from "node:assert/strict";
import {PlayerStream,filterPlayer} from "../src/shields/VideoData.sys.mjs";
const meta={playabilityStatus:{status:"OK"},videoDetails:{videoId:"abc",title:'有 "adSlots" ] }'},
  streamingData:{formats:[{quality:"hd720"}]},captions:{track:"中文"},extra:{adPlacements:[1]}};
const fields={adPlacements:[{config:'"\\[quoted]'}],adSlots:[1],playerAds:[2],adBreakHeartbeatParams:"a",adBreakParams:"b"};
const raw=JSON.stringify({...meta,...fields}),clean={...meta,adPlacements:[],adSlots:[],playerAds:[],adBreakHeartbeatParams:"",adBreakParams:""};
const head='<html><script nonce="123">var ytInitialPlayerResponse = ',tail=";</script><main>©</main>";
for(const [source,html] of [[head+raw+tail,true],[raw,false]]){
  const data=Buffer.from(source).toString("latin1"),out=filterPlayer(data,html);
  assert.equal(data.length,out.length);
  let parsed=Buffer.from(out,"latin1").toString();
  if(html){
    assert.ok(parsed.startsWith(head)&&parsed.endsWith(tail));
    parsed=parsed.slice(head.length,-tail.length);
  }
  assert.deepEqual(JSON.parse(parsed),clean);
  for(let i=0;i<=data.length;i++){
    let chunks="",count=0;
    const stream=new PlayerStream(html,b=>chunks+=b,()=>count++);
    stream.write(data.slice(0,i));stream.write(data.slice(i));stream.write("",true);
    assert.equal(chunks,out);assert.equal(count,1);
  }
}
for(const lhs of ["const ytInitialPlayerResponse","let ytInitialPlayerResponse","ytInitialPlayerResponse",
    "window.ytInitialPlayerResponse",'window["ytInitialPlayerResponse"]',"window['ytInitialPlayerResponse']"]){
  const prefix='<script nonce="'+"x".repeat(480)+'">'+lhs+" = ";
  let body="",edits=0;
  const p=new PlayerStream(true,s=>body+=s,()=>edits++);
  for(const c of prefix+raw+tail)p.write(c);
  p.write("",true);
  assert.equal(edits,1);
  assert.deepEqual(JSON.parse(body.slice(prefix.length,-tail.length)),clean);
}
for(const lhs of ["let other","document.ytInitialPlayerResponse","window['unrelated']"]){
  const html="<script>"+lhs+" = "+raw+tail;
  assert.equal(filterPlayer(html,true),html);
}
assert.deepEqual(JSON.parse(filterPlayer(JSON.stringify({reelWatchEndpoint:{playerResponse:JSON.parse(raw)}}))).reelWatchEndpoint.playerResponse,clean);
const prefix=")]}'\n",nested=prefix+'[{"playerResponse":'+raw+'}]';
assert.deepEqual(JSON.parse(filterPlayer(nested).slice(prefix.length)),[{playerResponse:clean}]);
for(const [s,h] of [[raw.slice(0,-1),false],[raw+"0",false],[JSON.stringify(fields),false],
   [head+raw+" + other;</script>",true],["var ytInitialPlayerResponse = "+raw+tail,true],
   [" ".repeat(3*1024*1024)+raw,false]]){
  assert.equal(filterPlayer(s,h),s);
}
const promoted={adSlotRenderer:{slot:"known"}},keep={videoRenderer:{videoId:"xx",title:"sponsored"}};
const grouped={searchPyvRenderer:{ads:[promoted,promoted]}},rich={richItemRenderer:{content:promoted}};
const continuation={continuationItemRenderer:{continuationEndpoint:{token:"opaque"}}};
for(const items of [[promoted],[promoted,grouped],[promoted,keep],[keep,promoted],
  [keep,promoted,grouped,continuation,rich],[keep,continuation],[rich,promoted,keep,promoted,keep,promoted]]){
  const wrap=items=>({onResponseReceivedCommands:[{appendContinuationItemsAction:{continuationItems:items}}]});
  const orig=JSON.stringify(wrap(items)),filtered=filterPlayer(orig);
  assert.equal(filtered.length,orig.length);
  assert.deepEqual(JSON.parse(filtered),wrap(items.filter(x=>x===keep||x===continuation)));
  assert.equal(filterPlayer(filtered),filtered);
}
const feed=JSON.stringify({contents:{sectionListRenderer:{contents:[{itemSectionRenderer:{contents:[promoted,keep,grouped]}}]}}});
const initial='<script>var ytInitialData = ',trailer=';</script>';
const many=head+"{}"+tail+head+"notJson()"+tail+head+raw+tail+initial+feed+trailer+head+raw+tail;
const expected=head+"{}"+tail+head+"notJson()"+tail+head+filterPlayer(raw)+tail+initial+filterPlayer(feed)+trailer+head+filterPlayer(raw)+tail;
for(const size of [1,2,11,64,980,many.length]){
  const events=[];let out="";
  const p=new PlayerStream(true,b=>out+=b,e=>events.push(e));
  for(let i=0;i<many.length;i+=size)p.write(many.slice(i,i+size));
  p.write("",true);assert.equal(out,expected);
  assert.deepEqual(events,[{player:true,cards:0},{player:false,cards:2}]);
}
for(const obj of [{other:{contents:[promoted]}},{contents:[{...keep,...promoted}]},
    {contents:[{adSlotRenderer:"ordinary"}]},{contents:[{searchPyvRenderer:{ads:[keep]}}]}]){
  const text=JSON.stringify(obj);
  assert.equal(filterPlayer(text),text);
}
const exact='{"contents":[{"adSlotRenderer":{}},{"videoRenderer":{"id":9007199254740997,"title":"\\u003c/script>"}}]}';
assert.ok(filterPlayer(exact).endsWith('{"videoRenderer":{"id":9007199254740997,"title":"\\u003c/script>"}}]}'));
console.log("Feed, continuation, mixed cards, multi-script, precision and escape checks passed");
const encodeMobile=obj=>JSON.stringify(obj).replace(/["'{}\[\]\\\/]/g,c=>
  c==="/"||c==="\\"?"\\"+c:"\\x"+c.charCodeAt(0).toString(16));
const mobile=(data)=>initial+"'"+encodeMobile(data)+"'"+trailer;
const decodeMobile=html=>JSON.parse(html.slice(initial.length+1,-trailer.length-1)
  .replace(/\\(?:x([0-9a-f]{2})|(.))/g,(_,hex,c)=>hex?String.fromCharCode(parseInt(hex,16)):c));
const organic={videoWithContextRenderer:{title:"中文 ' \" \\ /"},...promoted};
for(const [data,want] of [[{contents:[promoted,organic,promoted]},{contents:[organic]}],
                         [{...meta,...fields},clean]]){
  const input=mobile(data);
  for(const step of [1,17,input.length]){
    let output="";
    const p=new PlayerStream(true,s=>output+=s,()=>{});
    for(let i=0;i<input.length;i+=step)p.write(input.slice(i,i+step));
    p.write("",true);
    assert.equal(output.length,input.length);
    assert.deepEqual(decodeMobile(output),want);
  }
}
const encoded=mobile({contents:[promoted]});
for(const input of [encoded.replace("adSlot","\\u0061dSlot"),encoded.replace("adSlot","'adSlot"),
                    encoded.replace("';","'+unknown;"),encoded.replace("\\x22","\\xZZ")]){
  assert.equal(filterPlayer(input,true),input);
}
console.log("Mobile escaped assignments, mixed entries, malformed input and byte boundaries passed");
const sequence=obj=>mobile(obj).replace("ytInitialData","ytInitialReelWatchSequenceResponse");
const organicReel={command:{reelWatchEndpoint:{videoId:"v",adClientParams:"metadata"}}};
const adReel={command:{reelWatchEndpoint:{isAd:true,adClientParams:"ad"}}};
const nextPage={command:{continuationCommand:{token:"opaque"}}};
const mixed={...promoted,shortsLockupViewModel:{videoId:"safe"}};
const reels={entries:[organicReel,promoted,adReel,mixed,nextPage]};
const reelResult={entries:[organicReel,mixed,nextPage]};
const sourceSequence=sequence(reels);
const sequenceOut=filterPlayer(sourceSequence,true);
assert.equal(sequenceOut.length,sourceSequence.length);
assert.deepEqual(decodeMobile(sequenceOut.replace("ytInitialReelWatchSequenceResponse","ytInitialData")),reelResult);
assert.deepEqual(JSON.parse(filterPlayer(JSON.stringify({reelWatchSequenceResponse:reels}))),{reelWatchSequenceResponse:reelResult});
console.log("Shorts escaped sequence, organic video and continuation preservation passed");
console.log("Player metadata, byte boundaries, nested responses, unrelated keys and pass-through passed");
