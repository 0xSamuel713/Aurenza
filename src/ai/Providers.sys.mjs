// SPDX-License-Identifier: MPL-2.0
import {api_ai_route,api_ai_budget} from "resource:///modules/Rush.sys.mjs";
export const presets={
 local:["本机摘录 · 无生成模型",""],
 ollama:["Ollama","http://127.0.0.1:11434"],
 studio:["LM Studio","http://127.0.0.1:1234/v1"],
 llama:["llama.cpp","http://127.0.0.1:8080/v1"],
 openai:["OpenAI","https://api.openai.com/v1"],
 claude:["Anthropic Claude","https://api.anthropic.com/v1"],
 gemini:["Google Gemini","https://generativelanguage.googleapis.com/v1beta/openai"],
 deepseek:["DeepSeek","https://api.deepseek.com/v1"],
 xai:["xAI Grok","https://api.x.ai/v1"],
 mistral:["Mistral AI","https://api.mistral.ai/v1"],
 qwen:["Qwen · DashScope 国际","https://dashscope-intl.aliyuncs.com/compatible-mode/v1"],
 router:["OpenRouter","https://openrouter.ai/api/v1"],
 custom:["自定义 OpenAI 兼容接口",""]
};
export const defaults={mode:0,provider:"local",endpoint:"",model:"",key:"",temp:0.5,tokens:512,context:8192,timeout:90,stream:true,
 input:0,output:0,day:0,month:0,instructions:"",remember:false,agent:false,vision:false};
function require(ok,msg="配置无效"){if(!ok)throw Error(msg)}
export function validate(c){
 require(Object.hasOwn(presets,c.provider)&&[0,1,2].includes(c.mode));
 for(const [k,min,max] of [["tokens",1,32768],["context",512,131072],["timeout",5,600]])
   require(Number.isInteger(c[k])&&c[k]>=min&&c[k]<=max,k+" 超出范围");
 require(c.tokens<c.context&&Number.isFinite(c.temp)&&c.temp>=0&&c.temp<=2,"请检查上下文、输出长度和温度");
 for(const k of ["input","output","day","month"])require(Number.isFinite(c[k])&&c[k]>=0&&c[k]<=10000);
 require(typeof c.instructions==="string"&&c.instructions.length<=4000&&typeof c.model==="string"&&c.model.length<=180&&!/[\u0000-\u001f]/.test(c.model));
 require(typeof c.key==="string"&&c.key.length<=4096&&!/[\r\n]/.test(c.key));
 if(c.provider==="local"){require(c.mode!==2,"云端模式需选择 HTTPS 提供商");return 0}
 let u;try{u=new URL(c.endpoint)}catch{throw Error("请输入完整 API 基础地址")}
 const loop=["127.0.0.1","[::1]"].includes(u.hostname);
 require(!u.username&&!u.password&&!u.search&&!u.hash&&u.href.length<600&&
    (u.protocol==="https:"||loop&&u.protocol==="http:"),"只接受回环 IP 或 HTTPS，禁止网址凭据、参数和片段");
 require(!["ollama","llama","studio"].includes(c.provider)||loop,"本地适配器要求回环 IP");
 if(!["custom","ollama","llama","studio"].includes(c.provider))
   require(u.origin===new URL(presets[c.provider][1]).origin,"服务商域名不符，自建服务请用自定义接口");
 require(c.mode!==0||loop,"仅本地模式禁止外部服务");
 require(c.mode!==2||!loop,"云端模式需要 HTTPS 服务");
 require(!loop||!/(?:^|[:/_-])cloud(?:$|[:/_-])/i.test(c.model),"本地模式禁止标记为云端的模型");
 return loop?1:2;
}
export function permit(c,enabled,pb,approved,busy){
 const target=validate(c);
 require(api_ai_route(c.mode,0,target,0,enabled,pb,approved,busy),"隐私策略禁止本次请求，或已有任务运行");
 return target;
}
export function estimate(c,inputBytes,usedDay,usedMonth,cloud){
 // Price units are USD per million tokens. Reserve a conservative byte-based
 // estimate before sending. The provider may use a different tokenizer.
 const n=inputBytes+c.tokens;
 require(n<=c.context,"内容超出本地预算，请缩短输入、移除来源或增大上下文");
 if(!cloud)return 0;
 require([c.input,c.output,c.day,c.month].every(x=>x>0),"云端需填写输入与输出单价、每日和每月预算");
 const amount=Math.ceil(inputBytes*c.input+c.tokens*c.output);
 const day=Math.floor(c.day*1e6)-usedDay,month=Math.floor(c.month*1e6)-usedMonth;
 const args=[amount,day,month,n,c.context].flatMap(v=>[v|0,Math.floor(v/4294967296)]);
 require(api_ai_budget(...args),"估算费用将超过本机预算，已拒绝发送");
 return amount;
}
export function payload(c,messages,image){
 const ollama=c.provider==="ollama",anthropic=c.provider==="claude";
 const input=messages.map(x=>({role:x.role,content:x.content}));
 if(image){
   require(c.vision,"请先确认所选模型支持图片");
   const last=input.at(-1);
   if(ollama)last.images=[image.data];
   else if(anthropic)last.content=[{type:"text",text:last.content},{type:"image",source:{type:"base64",media_type:image.type,data:image.data}}];
   else last.content=[{type:"text",text:last.content},{type:"image_url",image_url:{url:"data:"+image.type+";base64,"+image.data}}];
 }
 const body={model:c.model,stream:c.stream,messages:input};
 if(ollama){
   body.options={temperature:c.temp,num_ctx:c.context,num_predict:c.tokens};body.keep_alive="5m";
 }else{
   body.temperature=c.temp;
   if(c.provider==="openai")body.max_completion_tokens=c.tokens;
   else body.max_tokens=c.tokens;
   if(anthropic)body.system=input.shift().content;
   else if(c.stream)body.stream_options={include_usage:true};
 }
 return body;
}
function endpoint(c,path){
 return c.endpoint.replace(/\/+$/,"")+path;
}
async function request(c,path,signal,body){
 const headers={"Content-Type":"application/json"};
 if(c.provider==="claude"){
   headers["anthropic-version"]="2023-06-01";if(c.key)headers["x-api-key"]=c.key;
 }else if(c.key)headers.Authorization="Bearer "+c.key;
 let res;
 try{
   res=await fetch(endpoint(c,path),{method:body?"POST":"GET",body:body?JSON.stringify(body):undefined,
     credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",cache:"no-store",headers,signal});
 }catch{throw Error("无法连接所选端点，已禁止重定向及自动切换")}
 if(!res.ok||!res.body)throw Error("服务返回 HTTP "+res.status+"，请检查地址、模型和凭据");
 return res.body.getReader();
}
async function read(reader,lines){
 const decoder=new TextDecoder("utf-8",{fatal:true});
 let bytes=0,buffer="";
 for(;;){
   const part=await reader.read();
   if(part.done)break;
   bytes+=part.value.length;
   if(bytes>4194304){await reader.cancel();throw Error("响应超过 4 MiB")}
   buffer+=decoder.decode(part.value,{stream:true});
   if(lines){
     const records=buffer.split("\n");buffer=records.pop();
     for(const line of records)lines(line.trim());
   }
 }
 buffer+=decoder.decode();if(lines&&buffer.trim())lines(buffer.trim());
 return buffer;
}
function parse(text){try{return JSON.parse(text)}catch{throw Error("服务响应格式无效")}}
export async function listModels(c,signal){
 const data=parse(await read(await request(c,c.provider==="ollama"?"/api/tags":"/models",signal)));
 const rows=c.provider==="ollama"?data.models:data.data;
 require(Array.isArray(rows),"端点没有返回模型列表");
 return rows.map(x=>x.id||x.name||x.model).filter(s=>typeof s==="string"&&s.length<=180).slice(0,500);
}
export async function chat(c,body,signal,append){
 const ollama=c.provider==="ollama",claude=c.provider==="claude";
 const reader=await request(c,ollama?"/api/chat":claude?"/messages":"/chat/completions",signal,body);
 let text="",input=null,output=null,done=false;
 function event(data){
   if(data.error)throw Error("模型返回错误，已隐藏服务端详情");
   const usage=data.usage||data.message?.usage;
   const i=usage?.prompt_tokens??usage?.input_tokens??data.prompt_eval_count;
   const o=usage?.completion_tokens??usage?.output_tokens??data.eval_count;
   if(Number.isSafeInteger(i)&&i>=0)input=i;
   if(Number.isSafeInteger(o)&&o>=0)output=o;
   const piece=ollama?data.message?.content:claude?data.delta?.text??data.content?.map(x=>x.text||"").join(""):
     data.choices?.[0]?.delta?.content??data.choices?.[0]?.message?.content;
   if(typeof piece==="string"&&piece){text+=piece;append(piece)}
   done||=data.done===true||data.type==="message_stop"||!!data.choices?.[0]?.finish_reason;
 }
 if(!c.stream)event(parse(await read(reader)));
 else{
   await read(reader,line=>{
     if(!line||line.startsWith(":")||line.startsWith("event:"))return;
     if(!ollama&&!line.startsWith("data:"))return;
     const raw=ollama?line:line.slice(5).trim();
     if(raw==="[DONE]"){done=true;return}
     if(raw)event(parse(raw));
   });
   require(done,"流式响应中断，未记录为完成");
 }
 require(text.trim(),"没有收到可显示的模型文本");
 return {text,input,output};
}
