// SPDX-License-Identifier: MPL-2.0
import {nacl} from "resource:///modules/Box.sys.mjs";
import {OSKeyStore as OS} from "resource://gre/modules/OSKeyStore.sys.mjs";
import {Privacy} from "resource:///modules/Privacy.sys.mjs";
import {Data} from "resource:///modules/Data.sys.mjs";
import {api_transfer} from "resource:///modules/Rush.sys.mjs";
const path=()=>PathUtils.join(PathUtils.profileDir,"serein-device.json");
const rng=Cc["@mozilla.org/security/random-generator;1"].getService(Ci.nsIRandomGenerator);
nacl.setPRNG((buf,n)=>buf.set(rng.generateRandomBytes(n)));
const bytes=s=>new TextEncoder().encode(s);
const json=b=>JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(b));
const encode=b=>b.toBase64({alphabet:"base64url",omitPadding:true});
const decode=(s,len)=>{
 if(typeof s!=="string"||s.length>17000000)throw Error("数据大小无效");
 const b=Uint8Array.fromBase64(s,{alphabet:"base64url"});
 if((len&&b.length!==len)||encode(b)!==s)throw Error("无效编码");
 return b;
};
const readKey=s=>{
 const point=decode(s,32);
 if((point[31]&128)||!nacl.scalarMult(new Uint8Array(32),point).some(Boolean))throw Error("无效的设备公钥");
 return point;
};
function checkURL(url){
 const u=new URL(url);
 if((u.protocol!=="https:"&&!(u.protocol==="http:"&&["127.0.0.1","[::1]"].includes(u.hostname)))||
   u.username||u.password||u.search||u.hash)throw Error("仅允许 HTTPS 或本机回环 HTTP 的目录地址，不含凭据或参数");
 if(!u.pathname.endsWith("/"))u.pathname+="/";
 return u.href;
}
function normal(){if(Privacy.isolated)throw Error("隐私会话不使用设备密钥")}
function pack(data){
 const b=bytes(JSON.stringify(data));
 if(b.length>12000000)throw Error("数据超过 12 MB，请分批或使用完整备份");
 return b;
}
async function request(url,body){
 const controller=new AbortController();
 const {setTimeout,clearTimeout}=ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
 const timer=setTimeout(()=>controller.abort(),30000);
 try{
   const res=await fetch(url,{method:body?"PUT":"GET",body,credentials:"omit",referrerPolicy:"no-referrer",
     redirect:"error",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/octet-stream"}});
   if(!res.ok||res.url!==url)throw Error("同步服务器响应异常 "+res.status);
   if(body)return;
   const reader=res.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
   let total=0,s="";
   while(true){
     const {done,value}=await reader.read();
     if(done)break;
     if((total+=value.length)>17000000){await reader.cancel();throw Error("同步包过大")}
     s+=decoder.decode(value,{stream:true});
   }
   return JSON.parse(s+decoder.decode());
 }finally{clearTimeout(timer)}
}
// One writer per Gecko parent process. Do not hold the queue during network
// requests or confirmation dialogs. Revalidate the pairing at commit time.
let mutations=Promise.resolve();
function mutate(fn){
 const result=mutations.then(fn);
 mutations=result.catch(()=>{});
 return result;
}
function marker(id){return encode(nacl.hash(readKey(id)))}
export const Vault={
 mode(){return Services.prefs.getIntPref("serein.syncMode",0)},
 setMode(mode,url=""){
   normal();
   if(![0,1,2].includes(mode))throw Error("同步模式无效");
   if(mode===2)Services.prefs.setStringPref("serein.syncURL",checkURL(url));
   Services.prefs.setIntPref("serein.syncMode",mode);
 },
 async seal(data){
   normal();const key=nacl.randomBytes(32),nonce=nacl.randomBytes(24);
   try{return {format:"serein-local-1",key:await OS.encrypt(encode(key)),nonce:encode(nonce),cipher:encode(nacl.secretbox(pack(Data.verify(data)),nonce,key))}}
   finally{key.fill(0)}
 },
 async unseal(file){
   normal();if(file.format!=="serein-local-1")throw Error("不是本地密文");
   const key=decode(await OS.decrypt(file.key,"serein"),32);
   try{
     const b=nacl.secretbox.open(decode(file.cipher),decode(file.nonce,24),key);
     if(!b)throw Error("密文验证失败");
     return Data.verify(json(b));
   }finally{key.fill(0)}
 },
 async state(){
   normal();
   if(!await IOUtils.exists(path()))return null;
   const item=await IOUtils.readJSON(path());
   if(item.version!==1||!Array.isArray(item.peers))throw Error("设备记录不兼容");
   readKey(item.id);return item;
 },
 async write(state){
   normal();await IOUtils.writeJSON(path(),state,{tmpPath:path()+".tmp"});
 },
 async create(rotate=false){
   return mutate(async()=>{
     if(await this.state()&&!rotate)throw Error("设备身份已存在");
     const kp=nacl.box.keyPair();
     try{
       const state={version:1,id:encode(kp.publicKey),wrapped:await OS.encrypt(encode(kp.secretKey)),peers:[]};
       this.setMode(0);await this.write(state);return state.id;
     }finally{kp.secretKey.fill(0)}
   });
 },
 async trust(id,name){
   return mutate(async()=>{
     const st=await this.state();readKey(id);
     if(!st||id===st.id||!name.trim()||name.length>48||st.peers.length>=32||st.peers.some(p=>p.id===id))throw Error("请检查设备名称、公钥或重复项");
     const last=st.revoked?.[marker(id)]??0;
     st.peers.push({id,name:name.trim(),last,pair:encode(nacl.randomBytes(16))});
     if(st.revoked)delete st.revoked[marker(id)];
     await this.write(st);
   });
 },
 async revoke(id){
   return mutate(async()=>{
     const st=await this.state();
     const peer=st?.peers.find(p=>p.id===id);
     if(!peer)return;
     // Keep a replay floor without retaining the display name or raw public key.
     st.revoked??={};st.revoked[marker(id)]=Math.max(peer.last,Date.now());
     st.peers=st.peers.filter(p=>p.id!==id);await this.write(st);
   });
 },
 async access(id,mode,approved){
   const st=await this.state(),peer=st?.peers.find(p=>p.id===id);
   if(mode!==this.mode())throw Error("同步模式未启用");
   const url=mode===2?checkURL(Services.prefs.getStringPref("serein.syncURL","")):"";
   if(mode!==this.mode()||!api_transfer(mode,0,0,0,!!peer,approved===true,!!url))throw Error("同步未授权或设备不受信任");
   return {st,peer,url};
 },
 async withKey(st,fn){
   const key=decode(await OS.decrypt(st.wrapped,"serein"),32);
   try{
     if(encode(nacl.box.keyPair.fromSecretKey(key).publicKey)!==st.id)throw Error("身份校验失败");
     return fn(key);
   }finally{key.fill(0)}
 },
 async send(id,mode,data,approved){
   const {st,peer,url}=await this.access(id,mode,approved);
   const nonce=nacl.randomBytes(24),sent=Date.now();
   const message=pack({from:st.id,to:id,sent,data:Data.verify(data)});
   const cipher=await this.withKey(st,key=>nacl.box(message,nonce,readKey(id),key));
   const envelope={version:1,nonce:encode(nonce),cipher:encode(cipher)};
   const current=await this.access(id,mode,approved);
   if(current.st.id!==st.id||current.url!==url||current.peer.pair!==peer.pair)throw Error("同步设置已变更");
   if(mode===2)await request(url+st.id+"-"+id+".box",JSON.stringify(envelope));
   return envelope;
 },
 async receive(id,mode,packet,approved){
   const {st,peer,url}=await this.access(id,mode,approved);
   if(mode===2)packet=await request(url+id+"-"+st.id+".box");
   if(packet?.version!==1)throw Error("消息版本不受支持");
   const plain=await this.withKey(st,key=>nacl.box.open(decode(packet.cipher),decode(packet.nonce,24),readKey(id),key));
   if(!plain)throw Error("密文或发送方身份验证失败");
   const msg=json(plain);
   if(msg.to!==st.id||msg.from!==id||!Number.isSafeInteger(msg.sent)||msg.sent<=peer.last||msg.sent>Date.now()+300000)throw Error("身份不匹配、时间异常或重复消息");
   Data.verify(msg.data);
   return {data:msg.data,commit:()=>mutate(async()=>{
       const current=await this.access(id,mode,approved);
       if(current.st.id!==msg.to||msg.sent<=current.peer.last||current.url!==url||current.peer.pair!==peer.pair)throw Error("重复包或授权已改变");
       const count=await Data.merge(msg.data);
       current.peer.last=msg.sent;await this.write(current.st);
       return count;
   })};
 }
};
