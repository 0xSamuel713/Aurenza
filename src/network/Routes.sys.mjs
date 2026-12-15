// SPDX-License-Identifier: MPL-2.0
import {OSKeyStore} from "resource://gre/modules/OSKeyStore.sys.mjs";
import {nacl} from "resource:///modules/Box.sys.mjs";
export function ensure(v,msg="配置无效"){if(!v)throw Error(msg)}
function numeric(value){
 const s=value.trim().replace(/^\[(.*)\]$/,"$1");
 ensure(/^[a-fA-F\d.:]+$/.test(s),"仅接受 IP 地址");
 if(!s.includes(":"))ensure(/^\d{1,3}(\.\d{1,3}){3}$/.test(s)&&s.split(".").every(n=>String(+n)===n&&+n<=255),"IPv4 格式无效");
 const u=Services.io.newURI("http://"+(s.includes(":")?"["+s+"]":s)+"/");
 return u.asciiHost.replace(/^\[|\]$/g,"").toLowerCase();
}
export function hostName(raw){
 const s=raw.trim().toLowerCase().replace(/\.$/,"");
 if(s.includes(":")||/^[0-9.]+$/.test(s))return numeric(s);
 ensure(s.length<=253&&s.split(".").every(x=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x)),"请使用 ASCII 域名、Punycode 或 IP");
 const canonical=Services.io.newURI("http://"+s+"/").asciiHost;
 ensure(canonical===s,"不支持缩写数字地址");return s;
}
function prefix(s){
 const [address,mask,...other]=s.split("/"),ip=numeric(address);
 ensure(!other.length&&/^\d+$/.test(mask)&&+mask<=(ip.includes(":")?128:32),"网络前缀无效");
 return ip+"/"+Number(mask);
}
function key(v){
 ensure(/^[a-zA-Z0-9+/]{43}=$/.test(v)&&!/^A{43}=$/.test(v)&&Uint8Array.fromBase64(v).toBase64()===v,"WireGuard 密钥格式无效");return v;
}
function label(s){ensure(typeof s==="string"&&s.trim().length&&s.length<=48&&!/[\x00-\x1f]/.test(s),"请输入 1–48 字符的名称");return s.trim()}
const ipPort=(ip,port)=>(ip.includes(":")?"["+ip+"]":ip)+":"+port;
function port(v){ensure(Number.isInteger(+v)&&+v>0&&+v<=65535,"端口无效");return +v}
export function wireguard(name,raw){
 ensure(raw.length<=32000);
 let part="";
 const fields={},list={Interface:["Address","PrivateKey","DNS","MTU"],Peer:["Endpoint","PublicKey","PresharedKey","AllowedIPs","PersistentKeepalive"]};
 for(const rawLine of raw.split(/\r?\n/)){
   const line=rawLine.replace(/#.*/,"").trim();
   if(!line)continue;
   if(line==="[Interface]"&&!part){part="Interface";continue}
   if(line==="[Peer]"&&part==="Interface"){part="Peer";continue}
   const i=line.indexOf("="),k=line.slice(0,i).trim(),v=line.slice(i+1).trim();
   ensure(i>0&&list[part]?.includes(k)&&!Object.hasOwn(fields,k)&&v,"仅支持单 Peer，禁止重复字段、脚本及未知指令");
   fields[k]=v;
 }
 const array=k=>{ensure(fields[k],"请填写 "+k);return fields[k].split(",").map(x=>x.trim())};
 const m=fields.Endpoint?.match(/^(\[[0-9a-f:]+\]|[\d.]+):([0-9]+)$/i);
 ensure(m,"Endpoint 需为 IP 和端口，避免隧道外解析");
 const config={private:key(fields.PrivateKey||""),public:key(fields.PublicKey||""),psk:fields.PresharedKey?key(fields.PresharedKey):"",
   endpoint:ipPort(numeric(m[1]),port(m[2])),addresses:array("Address").map(x=>prefix(x).split("/")[0]),dns:array("DNS").map(numeric),
   allowed:array("AllowedIPs").map(prefix),mtu:Number(fields.MTU??1420),keepalive:Number(fields.PersistentKeepalive??0)};
 ensure(Number.isInteger(config.mtu)&&config.mtu>=1280&&config.mtu<=1500&&Number.isInteger(config.keepalive)&&config.keepalive>=0&&config.keepalive<65536,"MTU 1280–1500，Keepalive 0–65535");
 return {name:label(name),kind:1,config};
}
export function proxy(name,type,host,p,user="",password=""){
 ensure(["socks","socks4","http","https"].includes(type),"不支持的代理类型");
 ensure(typeof user==="string"&&typeof password==="string"&&user.length<200&&password.length<200&&!/[\x00-\x1f]/.test(user+password));
 ensure(!user&&!password||type==="socks"&&user&&password&&/^[!-~]+$/.test(user+password),"仅 SOCKS5 支持此处的认证，使用可打印 ASCII");
 return {kind:2,name:label(name),type,host:numeric(host),port:port(p),user,password};
}
// Compile CIDR rules once by family and prefix width. No DNS queries or
// repeated scans over the configured network list on the request path.
const ipv4=Symbol("v4"),ipv6=Symbol("v6");
function addressBits(text){
 const octets=s=>s.split(".").reduce((v,x)=>(v<<8n)+BigInt(x),0n);
 if(!text.includes(":"))return octets(text);
 const v=text.replace(/[\d.]+\.[\d.]+$/,s=>{
   const n=octets(s);return (n>>16n).toString(16)+":"+(n&65535n).toString(16);
 });
 const [left,right]=v.split("::"),a=left?left.split(":"):[],b=right?right.split(":"):[];
 const groups=[...a,...Array(8-a.length-b.length).fill("0"),...b];
 return groups.reduce((n,x)=>(n<<16n)+BigInt("0x"+x),0n);
}
function addNetwork(table,raw,bit){
 const [ip,len]=prefix(raw).split("/"),family=ip.includes(":")?ipv6:ipv4;
 const shift=BigInt((family===ipv6?128:32)-Number(len)),addr=addressBits(ip);
 ensure(addr===((addr>>shift)<<shift),"请使用 CIDR 网段起始地址");
 if(!table.has(family))table.set(family,new Map());
 const widths=table.get(family);
 if(!widths.has(shift))widths.set(shift,new Map());
 const rows=widths.get(shift),key=addr>>shift;
 rows.set(key,(rows.get(key)||0)|bit);
}
export function rules(text,split=false){
 ensure(typeof text==="string"&&text.length<=32000);
 const table=new Map();
 for(const raw of text.split("\n")){
   const line=raw.replace(/#.*/,"").trim();if(!line)continue;
   const a=line.split(/\s+/);
   const action=split?"route":a.shift();
   ensure((split||action==="deny"||action==="allow")&&a.length===1,"每行输入 deny 或 allow 加域名、IP 或 :端口");
   const k=a[0];
   if(k.includes("/")){addNetwork(table,k,action==="deny"?1:2);continue}
   const s=k==="*"&&!split?k:/^:\d+$/.test(k)&&!split?":"+port(k.slice(1)):hostName(k);
   table.set(s,(table.get(s)||0)|(action==="deny"?1:2));
 }
 return table;
}
export function match(table,host,p){
 if(!table?.size)return 0;
 let bits=(table.get("*")||0)|(table.get(":"+p)||0)|(table.get(host)||0);
 if(!/^[\d.]+$/.test(host)&&!host.includes(":")){
   let i=-1;while((i=host.indexOf(".",i+1))!==-1)bits|=table.get(host.slice(i+1))||0;
 }else{
   const widths=table.get(host.includes(":")?ipv6:ipv4);
   if(widths){
     const address=addressBits(host);
     for(const [shift,rows] of widths)bits|=rows.get(address>>shift)||0;
   }
 }
 return bits;
}
const random=n=>Uint8Array.from(Cc["@mozilla.org/security/random-generator;1"].getService(Ci.nsIRandomGenerator).generateRandomBytes(n));
const path=()=>PathUtils.join(PathUtils.profileDir,"serein-network","routes.json");
export const defaults=()=>({v:1,profiles:[],mode:1,filters:"",split:"all",sites:"",local:true,retry:false,dns:[]});
export function checkSettings(x){
 ensure(x.v===1&&[1,2,3,4].includes(x.mode)&&["all","include","exclude"].includes(x.split)&&typeof x.local==="boolean"&&typeof x.retry==="boolean");
 rules(x.filters);const domains=rules(x.sites,true);
 ensure(x.split==="all"||domains.size,"分流列表不可为空");
 ensure(Array.isArray(x.profiles)&&x.profiles.length<=32&&Array.isArray(x.dns)&&x.dns.length<=20);
 return x;
}
export async function read(){
 if(!await IOUtils.exists(path()))return defaults();
 try{
  const env=await IOUtils.readJSON(path());
  const k=Uint8Array.fromBase64(await OSKeyStore.decrypt(env.key));
  try{
   const bytes=nacl.secretbox.open(Uint8Array.fromBase64(env.body),Uint8Array.fromBase64(env.nonce),k);
   ensure(bytes);
   try{return checkSettings(JSON.parse(new TextDecoder().decode(bytes)))}finally{bytes.fill(0)}
  }finally{k.fill(0)}
 }catch{throw Error("网络配置解密或校验失败，已阻止新请求。原文件未被覆盖。")}
}
export async function write(x){
 const data=new TextEncoder().encode(JSON.stringify(checkSettings(x)));
 ensure(data.length<=1024*1024,"配置过大");
 const k=random(32),n=random(24);
 try{
  const env={key:await OSKeyStore.encrypt(k.toBase64()),nonce:n.toBase64(),body:nacl.secretbox(data,n,k).toBase64()};
  await IOUtils.makeDirectory(PathUtils.parent(path()),{ignoreExisting:true});
  await IOUtils.writeJSON(path(),env,{tmpPath:path()+".tmp",flush:true});
 }finally{k.fill(0);data.fill(0)}
}
