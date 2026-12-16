// SPDX-License-Identifier: MPL-2.0
// Test the very indexes and JavaScript that ship. Run after tools/shields/android.mjs.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import vm from "node:vm";
const path="../android/app/";
const read=file=>readFileSync(new URL(file,import.meta.url),"utf8");
const assets=file=>read(path+"src/main/assets/rules/"+file);
const built=file=>read(path+"build/generated/ruleAssets/rules/"+file);
const saved={};
let handler,portMessage,latest;
const local={get:async keys=>Object.fromEntries([keys].flat().map(key=>[key,saved[key]])),
  set:async values=>Object.assign(saved,values),remove:async keys=>[keys].flat().forEach(k=>delete saved[k])};
const runtime={getURL:path=>"local:"+path,onMessage:{addListener(){}},connectNative:()=>({
  onMessage:{addListener:f=>portMessage=f},onDisconnect:{addListener(){}},postMessage:v=>latest=v})};
const browser={runtime,storage:{local},webRequest:{onBeforeRequest:{addListener:f=>handler=f}}};
let attempts=0;
const ctx=vm.createContext({browser,URL,TextEncoder,TextDecoder,crypto:webcrypto,Buffer,AbortController,
  clearTimeout(){},setInterval(){},setTimeout(){return 1;},fetch:async(url,opts)=>{
    if(url.startsWith("local:"))return {json:async()=>JSON.parse(built(url.slice(6)))};
    attempts++;
    assert.equal(opts.credentials,"omit");assert.equal(opts.redirect,"error");
    throw Error("offline");
  }});
const run=src=>vm.runInContext(src,ctx);
run("Uint8Array.fromBase64 ||= s=>new Uint8Array(Buffer.from(s,'base64'))");
run(built("engine.js"));run(assets("policy.js"));run(assets("manager.js"));
await run("firstLoad");portMessage({action:"status"});
assert.equal(latest.auto,false);
for(const id of ["easylist","easyprivacy"]){
  const data=JSON.parse(built(id+".json"));
  const text=read("../filters/"+id+".txt");
  assert.equal(await ctx.sha256(text),data.sha);
  assert.equal(ctx.checkSource(id,text,data.version),data.version);
  assert.equal(latest[id].count,data.count);
  assert.throws(()=>ctx.checkSource(id,text,"999999999999"));
  assert.throws(()=>ctx.checkSource(id,text.replace("! Title:","! Wrong:"),data.version));
  assert.throws(()=>ctx.checkSource(id,text.slice(0,220)+"<html>",data.version));
  assert.throws(()=>ctx.hydrate(id,{...data,binary:data.binary.slice(0,-300)}));
  assert.throws(()=>ctx.hydrate(id,{...data,count:1}));
}
const request=path=>({url:"https://local.example"+path,type:"script",tabId:3,
  documentUrl:"https://local.example/",incognito:false});
const ad=request("/ads/cbr.js"),track=request("/analytics/analytics.js");
assert.equal(ctx.match(ad),"easylist");assert.equal(ctx.match(track),"easyprivacy");
assert.equal(ctx.match(request("/control.js")),undefined);
assert.equal(ctx.match({...ad,tabId:-1}),undefined);
assert.equal(ctx.match({...ad,type:"main_frame"}),undefined);
assert.equal(ctx.match({...ad,documentUrl:"https://m.youtube.com/shorts/123"}),undefined);
assert.ok(ctx.selectors(ad.documentUrl).includes(".adslot"));
assert.ok(handler({...track,incognito:true}).cancel);
assert.equal(run("hits.easyprivacy"),0);
assert.ok(handler(track).cancel);
assert.equal(run("hits.easyprivacy"),1);
await ctx.command("except","local.example");
assert.equal(ctx.match(ad),undefined);
assert.equal(ctx.selectors(ad.documentUrl).length,0);
assert.equal(ctx.match({...ad,incognito:true}),"easylist");
assert.ok(ctx.selectors(ad.documentUrl,true).includes(".adslot"));
assert.equal(ctx.match({...ad,documentUrl:"https://sub.local.example/"}),"easylist");
await ctx.command("except","https://not-a-host.example/");
assert.equal(saved.exceptions.length,1);
await ctx.command("except","local.example");
assert.equal(ctx.match(ad),"easylist");
await ctx.command("toggle","easylist");
assert.equal(ctx.match(ad),undefined);assert.equal(ctx.match(track),"easyprivacy");
assert.equal(saved.easylist,false);
await ctx.schedule();assert.equal(attempts,0);
await ctx.command("auto","");await ctx.schedule();
assert.equal(attempts,1);assert.equal(saved.auto,true);
assert.match(latest.easyprivacy.info,/保留原版/);
assert.equal(ctx.match(track),"easyprivacy");
saved.easylistCache={hash:"bad",body:"{}"};
await ctx.load("easylist",{easylist:true});
assert.equal(ctx.match(ad),"easylist");
assert.match(run("info.easylist"),/回退/);
await ctx.command("reset","easylist");
assert.equal(saved.easylistCache,undefined);
console.log("Packaged indexes, isolation, opt-in scheduling, validation, cache fallback and reset passed");
