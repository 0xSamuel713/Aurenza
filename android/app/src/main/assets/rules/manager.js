// SPDX-License-Identifier: MPL-2.0
"use strict";
const local=browser.storage.local;
const meta={},info={},hits={easylist:0,easyprivacy:0};
let auto=false,busy=true,port,timer,connected=false;
function status(){
  if(!connected)return;
  const message={auto,busy,exceptions:[...exceptions]};
  for(const id of ids){
    const entry=active.get(id);
    message[id]={enabled:enabled.has(id),count:entry?.count||0,version:entry?.version||"",
      ignored:entry?.ignored||0,duplicates:entry?.duplicates||0,blocked:hits[id],info:info[id]||"",
      cached:!!meta[id]?.cached,checked:meta[id]?.checked||0};
  }
  try{port.postMessage(message);}catch{}
}
function connect(){
  port=browser.runtime.connectNative("aurenza_lists");
  port.onMessage.addListener(msg=>{
    connected=true;
    if(msg.action==="status"){status();return;}
    command(msg.action,msg.id);
  });
  port.onDisconnect.addListener(()=>{connected=false;setTimeout(connect,2500);});
}
function compileAsync(text,id){
  return new Promise((resolve,reject)=>{
    const worker=new Worker("worker.js");
    const stop=()=>{clearTimeout(timeout);worker.terminate();};
    const fail=()=>{stop();reject(Error("列表编译失败"));};
    const timeout=setTimeout(fail,90000);
    worker.onerror=fail;
    worker.onmessage=({data})=>{if(!data)return fail();stop();resolve(data);};
    worker.postMessage({text,id});
  });
}
async function seed(id){
  const response=await fetch(browser.runtime.getURL(id+".json"));
  return hydrate(id,await response.json());
}
async function load(id,prefs){
  if(prefs[id]!==false)enabled.add(id);
  meta[id]={checked:prefs[id+"Checked"]||0,cached:false};
  const key=id+"Cache";
  try{
    const bundled=await seed(id);
    active.set(id,bundled);
    const saved=(await local.get(key))[key];
    if(saved){
      if(saved.hash!==await sha256(saved.body))throw Error();
      const next=hydrate(id,JSON.parse(saved.body));
      if(next.version>=bundled.version){
        active.set(id,next);meta[id].cached=true;
      }else await local.remove(key);
    }
  }catch{
    info[id]=active.has(id)?"缓存无效，已回退内置版":"加载失败";
  }
}
async function update(id){
  const old=active.get(id);
  if(!old)throw Error();
  const {text,version,sha}=await download(id,old);
  const checked=Date.now();
  if(sha===old.sha){
    await local.set({[id+"Checked"]:checked});
    meta[id].checked=checked;
    info[id]="已是最新版本";
    return;
  }
  const data=await compileAsync(text,id);
  data.sha=sha;
  if(data.version!==version||data.count<old.count*0.8)throw Error("规则数量异常");
  const next=hydrate(id,data);
  const body=JSON.stringify(data);
  // Swap only after the validated replacement has been persisted.
  await local.set({[id+"Cache"]:{body,hash:await sha256(body)},[id+"Checked"]:checked});
  active.set(id,next);meta[id]={checked,cached:true};
  info[id]="已更新，刷新网页生效";
}
async function command(action,id){
  if(busy||(!ids.includes(id)&&action!=="auto"&&action!=="except"))return;
  if(action==="except"&&!validHost(id))return;
  busy=true;
  if(action==="update")info[id]="正在校验和编译…";
  status();
  try{
    if(action==="auto"){
      await local.set({auto:!auto});auto=!auto;
    }else if(action==="except"){
      const next=new Set(exceptions);
      if(next.has(id))next.delete(id);else next.add(id);
      if(next.size>100)throw Error();
      await local.set({exceptions:[...next]});
      exceptions.clear();for(const h of next)exceptions.add(h);
    }else if(action==="toggle"){
      const on=!enabled.has(id);
      await local.set({[id]:on});
      if(on)enabled.add(id);else enabled.delete(id);
      info[id]="刷新网页生效";
    }else if(action==="reset"){
      const next=await seed(id);
      await local.remove([id+"Cache",id+"Checked"]);
      active.set(id,next);meta[id]={checked:0,cached:false};
      info[id]="已恢复内置版";
    }else if(action==="update")await update(id);
  }catch{
    info[ids.includes(id)?id:ids[0]]=action==="update"?"更新失败，保留原版":"修改未保存";
  }finally{busy=false;status();}
}
async function schedule(){
  for(const id of ids){
    if(auto&&!busy&&enabled.has(id)&&Date.now()-meta[id].checked>=4*86400000)
      await command("update",id);
  }
}
const ready=(async()=>{
  const prefs=await local.get(["auto","exceptions",...ids,...ids.map(id=>id+"Checked")]).catch(()=>({}));
  if(Array.isArray(prefs.exceptions))for(const h of prefs.exceptions.slice(0,100))if(validHost(h))exceptions.add(h);
  auto=prefs.auto===true;
  await Promise.all(ids.map(id=>load(id,prefs)));
  busy=false;status();
  setTimeout(schedule,60000);
  setInterval(schedule,6*3600000);
})();
function block(d){
  const id=match(d);
  if(!id)return;
  if(d.incognito===false){
    hits[id]++;
    if(!timer)timer=setTimeout(()=>{timer=null;status();},650);
  }
  return {cancel:true};
}
// Do not race a first navigation against loading the two local indexes. A
// bounded startup wait never includes a network update or worker compilation.
let starting=true;
const firstLoad=Promise.race([ready,new Promise(resolve=>setTimeout(resolve,2000))])
  .finally(()=>{starting=false;});
browser.webRequest.onBeforeRequest.addListener(d=>{
  if(d.tabId<0)return;
  return starting?firstLoad.then(()=>block(d)):block(d);
},{urls:["http://*/*","https://*/*"],types:["script","image","xmlhttprequest","stylesheet",
  "font","media","sub_frame","ping","object","other"]},["blocking"]);
browser.runtime.onMessage.addListener((message,sender)=>{
  if(message==="selectors"&&sender.tab&&sender.url)return ready.then(()=>selectors(sender.url,sender.tab.incognito!==false));
});
connect();
