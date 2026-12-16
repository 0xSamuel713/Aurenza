// SPDX-License-Identifier: MPL-2.0
"use strict";
const sites = new Set(["youtube.com","www.youtube.com","m.youtube.com","www.youtube-nocookie.com"]);
const api = "youtubei.googleapis.com";
const destinations = [...sites,api].map(host=>"https://"+host+"/*");
const advertising = ["*.doubleclick.net","*.googlesyndication.com","www.googleadservices.com"];
const docs = /^\/(?:(?:watch|results|shorts)\/?|(?:embed|shorts|live)\/[\w-]+\/?|feed\/(?:trending|subscriptions|explore))?$/;
const calls = /^\/youtubei\/v1\/(?:player|next|get_watch|browse|search|reel\/(?:reel_item_watch|reel_watch_sequence))\/?$/;
const ad = /^\/(?:pagead\/|get_midroll_info(?:\/|$)|youtubei\/v1\/player\/(?:ad_break|ad_break_heartbeat)(?:\/|$)|api\/stats\/ads(?:\/|$))/;
function sourceIsVideo(d) {
  try {
    const u = new URL(d.documentUrl || d.originUrl);
    return u.protocol==="https:" && sites.has(u.hostname);
  } catch { return false; }
}
function record(d, metric, n=1) {
  if(d.incognito!==false || !n)return;
  browser.runtime.sendNativeMessage("aurenza_video",{metric,n}).catch(()=>{});
}
function cancel(d) {
  if(d.type==="main_frame" || !sourceIsVideo(d))return;
  const u=new URL(d.url);
  if(u.protocol!=="https:")return;
  if(sites.has(u.hostname)||u.hostname===api) {
    if(!ad.test(u.pathname))return;
  } else if(!advertising.some(host=>host.startsWith("*.")
    ? u.hostname===host.slice(2)||u.hostname.endsWith(host.slice(1)) : u.hostname===host))return;
  record(d,"requests");
  return {cancel:true};
}
function classify(d) {
  const u=new URL(d.url);
  if(u.protocol!=="https:" || d.statusCode!==200)return;
  const type=d.responseHeaders.find(h=>h.name.toLowerCase()==="content-type")?.value?.split(";")[0].trim().toLowerCase();
  if(d.type==="xmlhttprequest"){
    if((sites.has(u.hostname)||u.hostname===api) && sourceIsVideo(d) && calls.test(u.pathname) &&
       (type==="application/json"||type==="text/json"))return "json";
  }else if(sites.has(u.hostname)&&type==="text/html"&&docs.test(u.pathname)&&
           (d.type==="main_frame"||d.type==="sub_frame"&&u.pathname.startsWith("/embed/")))return "html";
}
// Keep arbitrary bytes intact, including split UTF-8 sequences and escapes.
function binary(bytes) {
  let result="";
  for(let i=0;i<bytes.length;i+=8192)result+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return result;
}
function writeBinary(filter, s) {
  const bytes=new Uint8Array(s.length);
  for(let i=0;i<s.length;i++)bytes[i]=s.charCodeAt(i);
  filter.write(bytes);
}
function inspect(d) {
  const kind=classify(d);
  if(!kind)return;
  let filter;
  try { filter=browser.webRequest.filterResponseData(d.requestId); }
  catch { record(d,"errors");return; }
  const stream=new PlayerStream(kind==="html",s=>writeBinary(filter,s),event=>{
    if(event.player)record(d,"players");
    record(d,"cards",event.cards);
  });
  filter.ondata=e=>{
    stream.write(binary(new Uint8Array(e.data)));
    if(stream.done)filter.disconnect();
  };
  filter.onstop=()=>{
    try { stream.write("",true);record(d,"inspected"); }
    finally { filter.close(); }
  };
  filter.onerror=()=>record(d,"errors");
}
browser.webRequest.onBeforeRequest.addListener(cancel,{
  urls:destinations.concat(advertising.map(host=>"https://"+host+"/*")),
  types:["sub_frame","xmlhttprequest","script","image","media","ping","other"]
},["blocking"]);
browser.webRequest.onHeadersReceived.addListener(inspect,
  {urls:destinations,types:["main_frame","sub_frame","xmlhttprequest"]},["blocking","responseHeaders"]);
