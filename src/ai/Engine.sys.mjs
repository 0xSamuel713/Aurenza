// SPDX-License-Identifier: MPL-2.0
import {Subprocess} from "resource://gre/modules/Subprocess.sys.mjs";
import {setTimeout,clearTimeout} from "resource://gre/modules/Timer.sys.mjs";
import {api_ai_fit} from "resource:///modules/Rush.sys.mjs";
const env=Cc["@mozilla.org/process/environment;1"].getService(Ci.nsIEnvironment);
const MiB=1048576;
const binaries=[
 ["CPU","avx2","7b013f3de8c47bfd2aa1270008defe3fc7a46785dda550e04e769fa00958251c"],
 ["CUDA 12","nvidia-cuda12-avx2","68dfd54f8c629210ad4a081d5bee23a24c2bc8d38def920aa40049e6fbcb5c91"],
 ["CUDA","nvidia-cuda-avx2","ee827ac5845030f3a86c74c117470dc2a9f23780e59180837f0d31c0cc174f7a"],
 ["Vulkan","vulkan-avx2","a8425c625e4ffa1994551497cbcb76172e97e1de58fe7733b5563abe4f5e106d"]
];
const exe=name=>PathUtils.join(env.get("USERPROFILE"),".lmstudio","extensions","backends",
  "llama.cpp-win-x86_64-"+name+"-2.25.2","llama-server.exe");
export async function runtimes(){
 const out=[];
 for(const [name,variant,sum] of binaries){
   const path=exe(variant);
   if(await IOUtils.exists(path)&&await IOUtils.computeHexDigest(path,"sha256")===sum)out.push(name);
 }
 return out;
}
export async function fingerprint(path){
 if(!/^[A-Za-z]:[\\/]/.test(path))throw Error("只接受本机盘符下的模型");
 const info=await IOUtils.stat(path);
 if(info.type!=="regular"||info.size<32||info.size>128*1024*MiB||!path.toLowerCase().endsWith(".gguf"))throw Error("无效 GGUF 文件");
 const magic=await IOUtils.read(path,{maxBytes:8});
 if(String.fromCharCode(...magic.slice(0,4))!=="GGUF"||![2,3].includes(new DataView(magic.buffer).getUint32(4,true)))throw Error("不支持的 GGUF 格式");
 return {path,size:info.size,hash:await IOUtils.computeHexDigest(path,"sha256")};
}
export function capacity(size,ctx,ram=Math.floor(Services.sysinfo.getProperty("memsize")/MiB)){
 return !!api_ai_fit(ram,0,Math.ceil(size/MiB),0,ctx,0);
}
// GUI launches on Windows may have no inherited stderr. Consume but
// never retain local runtime logs or let a full pipe stall the process.
async function drain(pipe){
 try{while((await pipe.read()).byteLength){}}catch{}
}
export async function hardware(){
 const ram=Math.floor(Services.sysinfo.getProperty("memsize")/MiB);
 const info={ram,cores:(Services.wm.getMostRecentWindow("navigator:browser")?.navigator.hardwareConcurrency||1),gpu:"未获取显存数据"};
 try{
   const path=PathUtils.join(env.get("SystemRoot"),"System32","nvidia-smi.exe");
   if(await IOUtils.exists(path)){
     const proc=await Subprocess.call({command:path,stderr:"pipe",arguments:["--query-gpu=name,memory.total,memory.free,utilization.gpu","--format=csv,noheader,nounits"]});
     drain(proc.stderr);
     let data="",chunk;
     while((chunk=await proc.stdout.readString()))data+=chunk;
     const line=data.trim().split("\n")[0];
     const [gpu,total,free,util]=line.split(", ");
     if(Number(free)>=0)Object.assign(info,{gpu,total:Number(total),free:Number(free),util});
   }
 }catch{}
 return info;
}
export const Engine={
 process:null,connection:null,sequence:0,
 touch(){
   clearTimeout(this.timer);
   if(this.process)this.timer=setTimeout(()=>this.stop(),600000);
 },
 async stop(){
   this.sequence++;this.connection=null;clearTimeout(this.timer);
   const proc=this.process;this.process=null;
   if(proc)try{await proc.kill()}catch{}
 },
 async start(file,name,ctx,allowed){
   if(this.process||!allowed())throw Error("请先卸载当前实例");
   const n=++this.sequence;
   const valid=()=>n===this.sequence&&allowed();
   if(!(await runtimes()).includes(name)||!capacity(file.size,ctx))throw Error("运行库校验或内存预检未通过");
   if((await fingerprint(file.path)).hash!==file.hash||!valid())throw Error("模型已改变或操作已取消");
   const socket=Cc["@mozilla.org/network/server-socket;1"].createInstance(Ci.nsIServerSocket);
   socket.init(-1,true,1);const port=socket.port;socket.close();
   const key=Services.uuid.generateUUID().toString()+Services.uuid.generateUUID().toString();
   const auth=PathUtils.join(PathUtils.profileDir,"serein-ai","session-"+Services.uuid.generateUUID()+".tmp");
   await IOUtils.writeUTF8(auth,key+"\n",{mode:"create"});
   try{
     if(!valid())throw Error();
     const command=exe(binaries.find(v=>v[0]===name)[1]);
     const proc=await Subprocess.call({command,stderr:"pipe",workdir:PathUtils.parent(command),arguments:[
       "--offline","--no-webui","--log-disable","--host","127.0.0.1","--port",String(port),
       "--api-key-file",auth,"--model",file.path,"--alias","serein-local","--ctx-size",String(ctx),
       "--parallel","1","--threads",String(Math.max(1,Math.floor((Services.wm.getMostRecentWindow("navigator:browser")?.navigator.hardwareConcurrency||1)/2))),
       "--gpu-layers",name==="CPU"?"0":"auto"]});
     drain(proc.stdout);drain(proc.stderr);
     if(!valid()){await proc.kill();throw Error()}
     this.process=proc;this.touch();
     proc.wait().then(()=>{if(this.process===proc){this.connection=null;this.process=null}});
     const endpoint="http://127.0.0.1:"+port;
     for(let i=0;i<120&&this.process===proc&&valid();i++){
       await new Promise(resolve=>setTimeout(resolve,500));
       try{
         const res=await fetch(endpoint+"/health",{redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(1000)});
         if(res.ok&&valid()&&this.process===proc){
           this.connection={provider:"llama",endpoint:endpoint+"/v1",model:"serein-local",key,context:ctx};return;
         }
       }catch{}
     }
     throw Error();
   }catch{
     if(this.sequence===n)await this.stop();
     throw Error("未启动模型，请检查文件、运行库及可用内存");
   }finally{await IOUtils.remove(auth,{ignoreAbsent:true})}
 }
};
