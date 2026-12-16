// SPDX-License-Identifier: MPL-2.0
"use strict";
const ids=["easylist","easyprivacy"];
const titles={easylist:"EasyList",easyprivacy:"EasyPrivacy"};
const source=id=>"https://easylist.to/easylist/"+id+".txt";
const limit=12*1024*1024;
const enabled=new Set(), active=new Map();
const exceptions=new Set();
const videoHost=h=>["www.youtube.com","youtube.com","m.youtube.com","www.youtube-nocookie.com"].includes(h);
function validHost(h){
  return typeof h==="string"&&h.length<=253&&!videoHost(h)&&/^[a-z0-9.-]+$/.test(h)&&
    h.split(".").every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}
async function sha256(data){
  const bytes=typeof data==="string"?new TextEncoder().encode(data):data;
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))]
    .map(n=>n.toString(16).padStart(2,"0")).join("");
}
function checkSource(id,text,previous){
  const h=text.slice(0,1500);
  const version=/^! Version: (\d{12})\r?$/m.exec(h)?.[1];
  if(!ids.includes(id)||!h.startsWith("[Adblock Plus ")||!h.split(/\r?\n/).includes("! Title: "+titles[id])||
     !version||version<previous||text.includes("\0")||text.includes("\ufffd")||/<(?:!doctype|html)\b/i.test(h))
    throw Error("列表来源、版本或格式不符");
  return version;
}
async function download(id,previous){
  const url=source(id);
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),45000);
  try{
    const response=await fetch(url,{cache:"no-store",credentials:"omit",redirect:"error",
      referrerPolicy:"no-referrer",signal:controller.signal});
    if(response.status!==200||response.url!==url||!response.body||
       !/^text\/plain\b/i.test(response.headers.get("content-type")||"")||
       Number(response.headers.get("content-length"))>limit)throw Error("下载来源或响应异常");
    const reader=response.body.getReader(),parts=[];
    let length=0;
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      if((length+=value.length)>limit){controller.abort();throw Error("列表超过大小上限");}
      parts.push(value);
    }
    const bytes=new Uint8Array(length);
    let pos=0;
    for(const p of parts){bytes.set(p,pos);pos+=p.length;}
    const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    const version=checkSource(id,text,previous.version);
    const sha=await sha256(bytes);
    if(version===previous.version&&sha!==previous.sha)throw Error("同版本内容不一致");
    return {text,version,sha};
  }finally{clearTimeout(timeout);}
}
function hydrate(id,data){
  if(data.id!==id||!/^\d{12}$/.test(data.version)||!/^[a-f0-9]{64}$/.test(data.sha)||
     !Number.isSafeInteger(data.count)||data.count<(id==="easylist"?30000:25000))throw Error("无效索引");
  const engine=AurenzaFilters.FiltersEngine.deserialize(Uint8Array.fromBase64(data.binary));
  const css=new Map();
  for(const [domain,selector,allow] of data.elements){
    if(!AurenzaFilters.validSelector(selector))continue;
    // Avoid attaching thousands of generic selectors to every mobile document.
    if(domain==="*"&&!/^[.#](?:ad|ads|adslot|ad-banner|ad-container|advertisement|sponsored-ad|adsbygoogle)$/i.test(selector))continue;
    if(!css.has(domain))css.set(domain,[]);
    css.get(domain).push([selector,allow]);
  }
  const {version,count,ignored,duplicates,sha}=data;
  return {engine,css,version,count,ignored,duplicates,sha};
}
function selectors(url,incognito=false){
  const hide=new Set(),allow=new Set();
  const {hostname,protocol}=new URL(url);
  if(!["https:","http:"].includes(protocol)||videoHost(hostname)||(!incognito&&exceptions.has(hostname)))return [];
  for(const id of enabled){
    const css=active.get(id)?.css;
    if(!css)continue;
    const add=domain=>{for(const [rule,except] of css.get(domain)||[])(except?allow:hide).add(rule);};
    add("*");
    for(let h=hostname;h.includes(".");h=h.slice(h.indexOf(".")+1))add(h);
  }
  return [...hide].filter(s=>!allow.has(s));
}
function match(d){
  if(!enabled.size||d.type==="main_frame"||d.tabId<0)return;
  const origin=d.documentUrl||d.originUrl;
  if(!/^https?:\/\//i.test(origin)||!/^https?:\/\//i.test(d.url))return;
  // The independently controlled video module owns these documents.
  const host=new URL(origin).hostname;
  if(videoHost(host)||(d.incognito===false&&exceptions.has(host)))return;
  const req=AurenzaFilters.Request.fromRawDetails({url:d.url,sourceUrl:origin,type:d.type});
  let result;
  for(const id of enabled){
    const engine=active.get(id)?.engine;
    if(!engine)continue;
    const m=engine.match(req);
    if(m.exception)return;
    if(m.match)result=id;
  }
  if(result)for(const id of enabled){
    const engine=active.get(id)?.engine;
    if(id!==result&&engine?.exceptions.match(req,engine.isFilterExcluded.bind(engine)))return;
  }
  return result;
}
