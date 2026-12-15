// SPDX-License-Identifier: MPL-2.0
import {PlacesUtils as Places} from "resource://gre/modules/PlacesUtils.sys.mjs";
import {PrivateBrowsingUtils as PB} from "resource://gre/modules/PrivateBrowsingUtils.sys.mjs";
import {Privacy,permLabels} from "resource:///modules/Privacy.sys.mjs";
import {userList} from "resource:///modules/Lists.sys.mjs";
const pref=Services.prefs;
const groups=[
 ["历史、书签与下载记录",/^(places\.sqlite|favicons\.sqlite|bookmarkbackups)/,"共享数据库"],
 ["表单与搜索记录",/^formhistory\.sqlite/,"部分搜索也可能在历史中"],
 ["密码库与密钥",/^(logins\.json|key4\.db|logins-backup\.json)/,"NSS 保护登录字段，域名等元数据可见"],
 ["Cookie",/^cookies\.sqlite/],["标签页与会话",/^sessionstore/],["网站权限",/^permissions\.sqlite/],
 ["设置和自定义规则",/^(prefs|user)\.js$/],["扩展与设置",/^(extensions|browser-extension-data|extension-preferences)/],
 ["网站及扩展本地存储",/^(storage$|storage\.sqlite|webappsstore\.sqlite)/],
 ["首页背景",/^serein-cover\.jpg/,"本地图片副本，随离线备份保存，不参与同步"],
 ["Shields 统计和订阅",/^serein-(statistics|list)/],
 ["设备身份和信任记录",/^serein-device\.json/,"私钥由 Windows 保护，公钥及设备名可见"],
 ["独立 Web3 钱包",/^serein-wallet$/,"独立加密，不进普通备份与同步"],
 ["网络防护、隧道与代理",/^serein-network$/,"本机密钥保护，排除在普通备份与同步之外"],
 ["AI 设置、知识库与记录",/^serein-ai$/,"系统密钥保护，排除在普通备份和同步之外"],
 ["其余资料和缓存",/./]
];
async function measure(file,depth=0){
 if(depth>32)throw Error("目录层级过深");
 const info=await IOUtils.stat(file);
 if(info.type==="directory"){
   let bytes=0;
   for(const child of await IOUtils.getChildren(file))bytes+=await measure(child,depth+1);
   return bytes;
 }
 return info.type==="regular"?info.size:0;
}
const fields=["bookmarks","history","tabs","settings","shields","rules"];
function web(url){
 if(typeof url!=="string"||url.length>8192)return false;
 try{const u=new URL(url);return ["http:","https:"].includes(u.protocol)&&!u.username&&!u.password}catch{return false}
}
function text(x,n){return typeof x==="string"&&x.length<=n}
const roots=["menu","toolbar","unfiled","mobile"];
function locationOK(v){
 if(v.root===undefined&&v.folders===undefined)return true; // earlier Phase 3 exports
 return roots.includes(v.root)&&Array.isArray(v.folders)&&v.folders.length<=32&&
   v.folders.every(t=>text(t,4096)&&!t.includes("\0"));
}
function verify(data){
 if(!data||data.format!=="serein-3"||!data.items||Array.isArray(data.items)||typeof data.items!=="object")throw Error("文件版本不兼容");
 const items=data.items;
 for(const [kind,value] of Object.entries(items)){
   let ok=false;
   if(["bookmarks","history","tabs"].includes(kind)){
     ok=Array.isArray(value)&&value.length<=(kind==="tabs"?500:50000)&&value.every(v=>v&&web(v.url)&&text(v.title,4096)&&
       (kind!=="bookmarks"||locationOK(v))&&
       (kind!=="history"||(Number.isSafeInteger(v.date)&&v.date>0&&v.date<=Date.now()+300000)));
   }else if(kind==="settings")ok=value&&["auto","light","dark"].includes(value.theme)&&[0,1,2,3,4].includes(value.engine);
   else if(kind==="shields")ok=value&&[1,2,3].includes(value.mode)&&Number.isInteger(value.flags)&&value.flags>=0&&value.flags<=1023;
   else if(kind==="rules"&&text(value,32000)){userList(value);ok=true}
   if(!ok)throw Error("无效的类型或数据，已停止导入");
 }
 if(!Object.keys(items).length)throw Error("请选择数据");
 return data;
}
async function rows(sql,names){
 const db=await Places.promiseDBConnection(),result=[];
 await db.executeCached(sql,{},r=>{
   const v=Object.fromEntries(names.map(k=>[k,r.getResultByName(k)]));
   if(web(v.url)){v.title=(v.title||"").slice(0,4096);result.push(v)}
 });
 if(result.length>50000)throw Error("超出 5 万条限制，请使用完整备份");
 return result;
}
// Snapshot folder ancestry from Places. Tags are not user bookmark folders.
async function tree(){
 const bm=Places.bookmarks,db=await Places.promiseDBConnection(),byID=new Map(),children=new Map();
 const rootNames=new Map(roots.map(k=>[bm[k+"Guid"],k]));
 await db.executeCached("SELECT id,guid,parent,title FROM moz_bookmarks WHERE type=2 ORDER BY id",{},r=>{
   const [id,guid,parent,title]=["id","guid","parent","title"].map(k=>r.getResultByName(k));
   byID.set(id,{guid,parent,title:title||""});
 });
 if(byID.size>50000)throw Error("目录过多，请使用完整备份");
 for(const f of byID.values()){
   const parent=byID.get(f.parent);
   if(parent)children.set(JSON.stringify([parent.guid,f.title]),f.guid);
 }
 return {children,position(id){
   const folders=[];
   for(let f=byID.get(id);f;f=byID.get(f.parent)){
     if(rootNames.has(f.guid))return {root:rootNames.get(f.guid),folders};
     if(folders.length>=32)throw Error("书签层级过深，请使用完整备份");
     folders.unshift(f.title);
   }
   return null;
 }};
}
async function bookmarks(){
 const {position}=await tree(),items=[];
 const entries=await rows("SELECT p.url AS url,b.title AS title,b.parent AS parent FROM moz_bookmarks b JOIN moz_places p ON b.fk=p.id WHERE b.type=1 ORDER BY b.parent,b.position",["url","title","parent"]);
 for(const {parent,...entry} of entries){
   const loc=position(parent);
   if(loc)items.push({...entry,...loc});
 }
 return items;
}
async function historyKeys(history){
 const existing=new Set();
 if(!history?.length)return existing;
 const db=await Places.promiseDBConnection();
 // Probe only incoming URLs and visit timestamps. Large destination profiles
 // must not trip the export limit after bookmarks have already been written.
 for(let i=0;i<history.length;i+=400){
   const batch=JSON.stringify(history.slice(i,i+400).map(v=>[v.url,v.date]));
   await db.executeCached(`SELECT j.value AS item FROM json_each(:batch) j
     WHERE EXISTS (SELECT 1 FROM moz_places p JOIN moz_historyvisits v ON v.place_id=p.id
       WHERE p.url_hash=hash(json_extract(j.value,'$[0]')) AND p.url=json_extract(j.value,'$[0]')
       AND v.visit_date BETWEEN json_extract(j.value,'$[1]')*1000 AND json_extract(j.value,'$[1]')*1000+999)`,
     {batch},r=>existing.add(r.getResultByName("item")));
 }
 return existing;
}
export const Data={
 async inventory(){
   const items=groups.map(([label,,note])=>({label,files:[],bytes:0,note:note||"未做整文件加密"}));
   let missing=0;
   for(const file of await IOUtils.getChildren(PathUtils.profileDir)){
     const name=PathUtils.filename(file);if(name==="parent.lock")continue;
     const i=groups.findIndex(([,re])=>re.test(name));
     if(i<0)continue;
     const item=items[i];item.files.push(name);
     try{item.bytes+=await measure(file)}catch{missing++}
   }
   return {items,missing,total:items.reduce((n,r)=>n+r.bytes,0)};
 },
 permissions(){
   return Services.perms.all.filter(p=>Object.hasOwn(permLabels,p.type)&&p.principal.isContentPrincipal&&!p.principal.originAttributes.privateBrowsingId);
 },
 async collect(selected,win){
   if(Privacy.isolated||!win||PB.isWindowPrivate(win))throw Error("隐私会话禁止数据迁移");
   const items={};
   for(const kind of selected){
     if(!fields.includes(kind))throw Error("不支持的类型");
     if(kind==="bookmarks")items.bookmarks=await bookmarks();
     if(kind==="history")items.history=await rows("SELECT p.url AS url,p.title AS title,CAST(v.visit_date/1000 AS INTEGER) AS date FROM moz_historyvisits v JOIN moz_places p ON v.place_id=p.id WHERE v.visit_type IN (1,2,3) ORDER BY v.visit_date DESC",["url","title","date"]);
     if(kind==="tabs")items.tabs=Array.from(Services.wm.getEnumerator("navigator:browser")).filter(w=>!PB.isWindowPrivate(w)).flatMap(w=>Array.from(w.gBrowser.browsers,b=>({url:b.currentURI?.spec,title:b.contentTitle||""}))).filter(v=>web(v.url));
     if(kind==="settings")items.settings={theme:pref.getStringPref("serein.theme","auto"),engine:pref.getIntPref("serein.engine",0)};
     if(kind==="shields")items.shields={mode:Privacy.shield.mode,flags:Privacy.shield.customFlags};
     if(kind==="rules")items.rules=Privacy.shield.rules;
   }
   return verify({format:"serein-3",created:Date.now(),items});
 },
 verify,
 csv(data){
   const lines=[["category","title","url","date","value"]];
   for(const [kind,value] of Object.entries(verify(data).items)){
     if(Array.isArray(value))for(const v of value)lines.push([kind,v.title,v.url,v.date?new Date(v.date).toISOString():"",""]);
     else lines.push([kind,"","","",JSON.stringify(value)]);
   }
   return "\ufeff"+lines.map(line=>line.map(x=>'"'+(/^\s*[=+@-]/.test(x)?"'":"")+String(x).replaceAll('"','""')+'"').join(",")).join("\r\n");
 },
 async merge(data){
   if(Privacy.isolated)throw Error("隐私会话禁止导入");
   const v=verify(data).items;
   const keys=await historyKeys(v.history);
   const children=v.bookmarks?.length?(await tree()).children:new Map();
   let inserted=0;
   for(const kind of ["bookmarks","tabs"]){
     if(!v[kind]?.length)continue;
     const bm=Places.bookmarks;
     let folder;
     for(const item of v[kind]){
       if(item.root&&kind==="bookmarks"){
         let parentGuid=bm[item.root+"Guid"];
         for(const title of item.folders){
           const key=JSON.stringify([parentGuid,title]);
           if(!children.has(key)){
             const dir=await bm.insert({parentGuid,type:bm.TYPE_FOLDER,title});
             children.set(key,dir.guid);
           }
           parentGuid=children.get(key);
         }
         let found=false;
         await bm.fetch({url:item.url},entry=>{if(entry.parentGuid===parentGuid)found=true});
         if(!found){await bm.insert({parentGuid,url:item.url,title:item.title});inserted++}
         continue;
       }
       if(await bm.fetch({url:item.url}))continue;
       folder??=await bm.insert({parentGuid:bm.unfiledGuid,type:bm.TYPE_FOLDER,title:kind==="tabs"?"Aurenza · 收到的标签页":"Aurenza · 导入书签"});
       await bm.insert({parentGuid:folder.guid,url:item.url,title:item.title});
       inserted++;
     }
   }
   if(v.history?.length){
     for(const {url,title,date} of v.history){
       const k=JSON.stringify([url,date]);if(keys.has(k))continue;
       await Places.history.insert({url,title,visits:[{date:new Date(Math.min(Date.now(),date)),transition:Places.history.TRANSITIONS.LINK}]});
       keys.add(k);inserted++;
     }
   }
   if(v.settings){pref.setStringPref("serein.theme",v.settings.theme);pref.setIntPref("serein.engine",v.settings.engine)}
   if(v.shields)Privacy.shield.configure("",v.shields.mode,v.shields.flags);
   if("rules" in v)Privacy.shield.parseRules(v.rules,true);
   return inserted;
 }
};
