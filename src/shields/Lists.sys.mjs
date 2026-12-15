// SPDX-License-Identifier: MPL-2.0
import {FiltersEngine,Request,compile,validSelector} from "resource:///modules/Filtering.sys.mjs";
import {bundled} from "resource:///modules/Bundled.sys.mjs";
import {setTimeout,clearTimeout,setInterval} from "resource://gre/modules/Timer.sys.mjs";

export const sources=new Map([
  ["easylist",["EasyList","https://easylist.to/easylist/easylist.txt"]],
  ["easyprivacy",["EasyPrivacy","https://easylist.to/easylist/easyprivacy.txt"]],
  ["base",["AdGuard Base","https://filters.adtidy.org/extension/ublock/filters/2.txt"]],
  ["protection",["AdGuard Tracking Protection","https://filters.adtidy.org/extension/ublock/filters/3.txt"]],
  ["lowe",["Peter Lowe","https://pgl.yoyo.org/adservers/serverlist.php?hostformat=hosts&showintro=1&mimetype=plaintext"]],
  ["fanboy",["Fanboy’s Annoyance","https://secure.fanboy.co.nz/fanboy-annoyance.txt"]],
  ["chinese",["EasyList China","https://easylist-downloads.adblockplus.org/easylistchina.txt"]],
  ["local",["自定义本地订阅",null]]
]);
const pref=Services.prefs;
const cache=id=>PathUtils.join(PathUtils.profileDir,"serein-list-v2-"+id+".json");
const previous=id=>cache(id)+".previous";
const persist=(path,value)=>IOUtils.writeJSON(path,value,{tmpPath:path+".tmp",flush:true});
async function verified(id,path){
  if(!await IOUtils.exists(path))return null;
  const {data,sum}=await IOUtils.readJSON(path);
  if(data?.id!==id||data.url!==sources.get(id)[1]||digest(new TextEncoder().encode(JSON.stringify(data)))!==sum)
    throw Error("缓存校验失败");
  return {data,sum};
}
const tracker=id=>id==="easyprivacy"||id==="protection";
const MAX=24*1024*1024;
function digest(bytes){
  const h=Cc["@mozilla.org/security/hash;1"].createInstance(Ci.nsICryptoHash);
  h.init(h.SHA256);h.update(bytes,bytes.length);
  return Array.from(h.finish(false),s=>s.charCodeAt(0).toString(16).padStart(2,"0")).join("");
}
function compileAsync(text,id){
  return new Promise((resolve,reject)=>{
    const worker=new ChromeWorker("resource:///modules/ListWorker.js");
    const close=()=>{clearTimeout(timer);worker.terminate()};
    const timer=setTimeout(()=>{close();reject(Error("解析超时"))},90000);
    worker.onerror=e=>{close();reject(Error(e.message||"无法启动规则工作线程"))};
    worker.onmessage=e=>{close();const {error,value}=e.data;error?reject(Error(error)):resolve(value)};
    worker.postMessage({text,id});
  });
}
function hydrate(data){
  const decode=raw=>FiltersEngine.deserialize(typeof raw==="string"?Uint8Array.fromBase64(raw):raw);
  const engine=decode(data.binary),popup=data.popup&&decode(data.popup);
  const css=new Map();
  for(const [domain,selector,allow] of data.elements){
    if(!validSelector(selector))continue;
    if(domain==="*"&&!/ad[-_]|[-_]ads?|sponsored|advert|cookie[-_]|consent[-_]/i.test(selector))continue;
    if(!css.has(domain))css.set(domain,[]);
    css.get(domain).push([selector,allow]);
  }
  return {engine,popup,css,count:data.count,version:data.version,sha:data.sha,updated:data.updated||0,
          ignored:data.ignored,duplicates:data.duplicates};
}
export function userList(text){
  if(typeof text!=="string"||text.length>32000||new TextEncoder().encode(text).byteLength>32000)
    throw Error("规则限 32000 个 UTF-8 字节");
  if(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\p{Cs}]/u.test(text))
    throw Error("规则中包含无效控制字符");
  const lines=[...new Set(text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))];
  const data=hydrate(compile(lines.join("\n")));
  const exceptions=lines.filter(s=>s.startsWith("@@")).map(s=>s.slice(2));
  if(exceptions.length)data.allow=hydrate(compile(exceptions.join("\n")));
  return {text:lines.join("\n"),...data};
}
async function download(url){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),45000);
  try{
    const res=await fetch(url,{redirect:"error",credentials:"omit",cache:"no-store",referrerPolicy:"no-referrer",signal:controller.signal});
    if(!res.ok || res.url!==url || !res.body || Number(res.headers.get("content-length"))>MAX)throw Error("来源或 HTTP 响应无效 "+res.status);
    const reader=res.body.getReader(),chunks=[];let len=0;
    while(true){
      const {done,value}=await reader.read();if(done)break;
      if((len+=value.length)>MAX){await reader.cancel();throw Error("超过 24 MiB 上限")}
      chunks.push(value);
    }
    const bytes=new Uint8Array(len);let n=0;
    for(const chunk of chunks){bytes.set(chunk,n);n+=chunk.length}
    return bytes;
  } finally {clearTimeout(timer)}
}
export const Lists={
  active:new Map(), rollbackAvailable:new Set(), errors:new Map(),busy:false,
  get auto(){return pref.getBoolPref("serein.updates",false)},
  set auto(v){pref.setBoolPref("serein.updates",!!v)},
  enabled(id){return pref.getBoolPref("serein.list."+id,!!bundled[id])},
  get count(){let n=0;for(const item of this.active.values())n+=item.count;return n},
  init(){
    for(const id of Object.keys(bundled))if(this.enabled(id))this.active.set(id,hydrate(bundled[id]));
    this.ready=this.restore();
    setInterval(()=>this.due(),3600000);
    setTimeout(()=>this.due(),30000);
  },
  async cached(id){
    const backup=await IOUtils.exists(previous(id));
    this.errors.delete(id);
    try{
      const file=await verified(id,cache(id));
      if(file){
        const item=hydrate(file.data);
        if(backup)this.rollbackAvailable.add(id);
        return item;
      }
      if(!backup)return null;
    }catch(e){if(!backup)throw e}
    const item=await this.recover(id);
    this.errors.set(id,"当前缓存损坏或缺失，已恢复上一版");
    return item;
  },
  async recover(id){
    const saved=await verified(id,previous(id));
    if(!saved)throw Error("没有可恢复的存档");
    const item=hydrate(saved.data);
    await persist(cache(id),saved);
    this.rollbackAvailable.delete(id);
    await IOUtils.remove(previous(id),{ignoreAbsent:true}).catch(()=>{});
    return item;
  },
  async rollback(id){
    await this.ready;
    if(this.busy||!sources.has(id)||!this.active.has(id)||!this.rollbackAvailable.has(id))throw Error("不能回退该列表");
    this.busy=true;
    try{
      const next=await this.recover(id);
      this.active.set(id,next);this.errors.delete(id);this.changed?.();
    }finally{this.busy=false}
  },
  async restore(){
    this.localAvailable=await IOUtils.exists(cache("local"))||await IOUtils.exists(previous("local"));
    for(const id of sources.keys()){
      if(!this.enabled(id))continue;
      try{
        const item=await this.cached(id);
        if(item&&this.enabled(id))this.active.set(id,item);
      }catch(e){this.errors.set(id,e.message)}
    }
    this.changed?.();
  },
  async due(){
    if(!this.auto||this.busy)return;
    for(const [id,[,url]] of sources){
      if(!this.auto||this.busy)break;
      if(url&&this.enabled(id)&&Date.now()-(this.active.get(id)?.updated||0)>86400000)
        try{await this.update(id)}catch{}
    }
  },
  async enable(id,on){
    await this.ready;
    if(this.busy||!sources.has(id))throw Error("列表忙或来源未知");
    if(!on){pref.setBoolPref("serein.list."+id,false);this.active.delete(id);this.changed?.();return}
    this.busy=true;
    try{
      let item;
      try{item=await this.cached(id)}
      catch(e){this.errors.set(id,e.message);if(!bundled[id])throw e}
      if(!item&&bundled[id])item=hydrate(bundled[id]);
      if(item){
        this.active.set(id,item);pref.setBoolPref("serein.list."+id,true);this.changed?.();return;
      }
    }finally{this.busy=false}
    await this.update(id);
  },
  async update(id,local=null){
    await this.ready;
    if(this.busy||!sources.has(id))throw Error("请等待当前更新完成");
    this.busy=true;
    try{
      const [,url]=sources.get(id);
      if(!url&&!local)throw Error("请选择本地列表文件");
      const bytes=url?await download(url):local;
      if(bytes.length>MAX)throw Error("超过 24 MiB 上限");
      const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
      const result=await compileAsync(text,id);
      const old=this.active.get(id);
      if(old&&url&&result.count<old.count*.65)throw Error("规则数骤降，已取消更新");
      if(old&&url&&/^\d{12}$/.test(old.version)&&(!/^\d{12}$/.test(result.version)||result.version<old.version))throw Error("拒绝旧版本");
      if(old&&url&&/^\d+(?:\.\d+)+$/.test(old.version)&&
        (!/^\d+(?:\.\d+)+$/.test(result.version)||result.version.localeCompare(old.version,"en",{numeric:true})<0))throw Error("拒绝旧版本");
      const data={...result,id,url,binary:result.binary.toBase64(),popup:result.popup?.toBase64()||null,sha:digest(bytes),updated:Date.now()};
      const next=hydrate(data);
      const sum=digest(new TextEncoder().encode(JSON.stringify(data)));
      // Only promote an integrity-checked, loadable, distinct revision.
      // A corrupt current file must never displace an intact backup.
      let last;
      try{
        const current=await verified(id,cache(id));
        if(current&&current.data.sha!==data.sha){hydrate(current.data);last=current}
      }catch{/* keep the previous known-good revision */}
      if(last)await persist(previous(id),last);
      await persist(cache(id),{data,sum});
      if(last)this.rollbackAvailable.add(id);
      this.active.set(id,next);pref.setBoolPref("serein.list."+id,true);this.errors.delete(id);
      if(id==="local")this.localAvailable=true;
      this.changed?.();return next;
    } catch(e){this.errors.set(id,e.message);throw e}
    finally{this.busy=false}
  },
  async reset(){
    await this.ready;
    if(this.busy)throw Error("请等待更新完成");
    this.auto=false;
    for(const id of sources.keys()){
      await IOUtils.remove(previous(id),{ignoreAbsent:true});
      this.rollbackAvailable.delete(id);
      await IOUtils.remove(cache(id),{ignoreAbsent:true});
      pref.clearUserPref("serein.list."+id);
    }
    this.active.clear();this.errors.clear();this.localAvailable=false;
    for(const id of Object.keys(bundled))this.active.set(id,hydrate(bundled[id]));
  },
  match(url,sourceUrl,type,user,opener=false,third=false){
    // Explicit port rules see the original URL. Also match host/path rules
    // on custom HTTP ports, giving user exceptions priority on either form.
    const plain=url.replace(/^(https?:\/\/[a-z0-9.-]+):\d+(?=\/)/i,"$1");
    const primary=this.matchURL(url,sourceUrl,type,user,opener,third);
    if(plain===url||primary[0]===2)return primary;
    const other=this.matchURL(plain,sourceUrl,type,user,opener,third);
    if(other[0]===2||!primary[0]&&(other[0]||other[1]===3||!primary[1]))return other;
    return primary;
  },
  matchURL(url,sourceUrl,type,user,opener,third){
    const req=Request.fromRawDetails({url,sourceUrl,type});
    if(type==="main_frame"){req.isThirdParty=third;req.isFirstParty=!third}
    if(user?.count){
      if(user.allow?.engine.match(req).match||(opener&&user.allow?.popup?.match(req).match))return [2,0,"自定义例外"];
      if(opener&&user.popup?.match(req).match)return [1,0,"自定义弹窗"];
      const u=user.engine.match(req);
      if(u.exception||u.match)return [u.exception?2:1,0,"自定义"];
    }
    let code=0,source="";
    for(const [id,{engine,popup}] of this.active){
      if(opener&&popup?.match(req).match){code=1;source=id}
      const m=engine.match(req);
      if(m.exception)return [0,3,id];
      if(m.match&&(!code||tracker(id))){code=tracker(id)?2:1;source=id}
    }
    // The matcher consults exceptions only if that same index contained a block.
    if(code)for(const [id,{engine,popup}] of this.active){
      if((opener||id!==source)&&engine.exceptions.match(req,engine.isFilterExcluded.bind(engine)))return [0,3,id];
      if(opener&&popup?.exceptions.match(req,popup.isFilterExcluded.bind(popup)))return [0,3,id];
    }
    return [0,code,source];
  },
  selectors(host,user,advanced){
    const allow=new Set(),hide=new Set();
    const add=items=>{for(const [css,except] of items||[])(except?allow:hide).add(css)};
    for(const {css} of this.active.values()){
      if(advanced)add(css.get("*"));
      for(let d=host;d.includes(".");d=d.slice(d.indexOf(".")+1))add(css.get(d));
    }
    add(user.css.get(host));
    return [...hide].filter(x=>!allow.has(x));
  }
};
