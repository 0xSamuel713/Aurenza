// SPDX-License-Identifier: MPL-2.0
"use strict";
const mod=name=>ChromeUtils.importESModule("resource:///modules/"+name+".sys.mjs");
const {AI}=mod("Assistant"),{presets,defaults,validate}=mod("Providers");
const {Engine,hardware,runtimes,capacity,fingerprint}=mod("Engine");
const {redact}=mod("Local");
const win=window.browsingContext.topChromeWindow,side=location.hash==="#side",prefs=Services.prefs;
const el=id=>document.getElementById(id),statusText=t=>el("status").textContent=t;
const current=()=>AI.session(win),id=()=>Services.uuid.generateUUID().toString();
const clip=(s,n)=>redact(String(s||"").slice(0,n));
const fmt=n=>"$"+(n/1e6).toFixed(6);
const tasks=["问答","总结要点","解释内容","翻译为指定语言","比较来源并指出差异","分析新闻与证据可信度","按页分析 PDF","仅根据字幕提取时间线与章节","撰写邮件","文案写作","编程辅助","分析图片"];
let view=location.hash==="#settings"?"settings":"chat",editId,editing,pending=false;
document.documentElement.dataset.theme=prefs.getStringPref("serein.theme","auto");
function node(tag,text,parent){
 const n=document.createElement(tag);n.textContent=text;parent?.append(n);return n;
}
function guard(f){
 return async event=>{
  try{
   if(!AI.usable(win))return;
   statusText("");await f(event);
  }catch(e){statusText(e.message||"操作失败")}
 };
}
const click=(key,f)=>el(key).onclick=guard(f);
function button(parent,name,fn){
 const b=node("button",name,parent);b.onclick=guard(fn);return b;
}
function row(parent,text){const n=node("div",text,el(parent));n.className="note";n.append(node("br",""));return n}
function idle(){if(AI.busy||pending)throw Error("请先停止当前请求")}
function active(s){if(!AI.usable(win)||s!==current())throw Error("会话已变更")}
function dialog(title,detail,body,image,approve="确定"){
 const box=el("review");
 if(box.open)throw Error("请先关闭预览");
 el("question").textContent=title;el("destination").textContent=detail;
 el("payload").textContent=body;el("approve").textContent=approve;
 el("photo").hidden=!image;
 if(image)el("photo").src="data:"+image.type+";base64,"+image.data;
 box.returnValue="no";box.showModal();
 return new Promise(resolve=>box.onclose=()=>{
   el("photo").removeAttribute("src");el("payload").textContent="";
   resolve(box.returnValue==="yes"&&AI.usable(win));
 });
}
el("deny").onclick=()=>el("review").close("no");
el("approve").onclick=()=>el("review").close("yes");
function review({body,model,endpoint,amount,remote,image}){
 const dump=JSON.stringify(body,null,2);
 return dialog(remote?"发送至外部 AI 服务？":"发送至本机服务？",
   endpoint+" · "+model+(remote?" · 估算 "+fmt(amount)+"\n第三方可能保留提交的数据。":"\n本地服务可能自行转发，请确认服务可信。"),
   image?dump.replace(image.data,"[见下方原图]"):dump,image,"确认发送");
}
function renderText(parent,text){
 const fence=String.fromCharCode(96).repeat(3);
 for(const [i,part] of text.split(fence,121).entries()){
   if(i%2){
     const code=part.replace(/^\w{0,20}\r?\n/,"");
     button(parent,"复制代码",()=>navigator.clipboard.writeText(code));
     const pre=node("pre","",parent);
     for(const token of code.split(/(\b(?:function|def|class|return|const|let|var|if|else|for|import|from|async|await|try|catch|throw)\b)/))
       if(token)node(/^[a-z]+$/.test(token)?"strong":"span",token,pre);
   }else part.split("**").forEach((x,j)=>node(j%2?"strong":"span",x,parent));
 }
}
function chat(){
 const s=current(),c=Engine.connection||AI.records.config,local=c.provider==="local";
 el("identity").textContent=presets[c.provider][0]+(c.model?" · "+c.model:"");
 el("hint").textContent=local?"添加网页或文件后，留空提取重点，输入关键词查找原句。要生成回答，请先在「模型」中连接服务。":"输入问题，或添加已授权的资料。发送前可审阅请求，模型输出请核对原文。";
 el("query").value=s.draft;el("welcome").hidden=!!s.messages.length;
 el("task").replaceChildren();
 (local?["关键词摘录","原文重点"]:tasks).forEach(x=>el("task").add(new Option(x)));
 el("send").textContent=local?"摘录":"发送";
 for(const k of ["export","remember","regenerate"])el(k).hidden=!s.messages.length;
 el("turns").replaceChildren();
 s.messages.forEach((m,i)=>{
   const card=node("div","",el("turns"));card.className="message "+m.role;
   node("small",m.role==="user"?"我":m.model||"历史记录",card);
   renderText(card,m.content);
   if(m.role==="user")button(card,"编辑并从这里继续",()=>{
     idle();if(confirm("将移除这一轮及后续的当前对话，继续编辑？")){
       s.draft=m.content;s.messages.splice(i);chat();el("query").focus();
     }
   });
   else{
     if(m.model!=="本机 TF-IDF 摘录")node("small","模型输出可能有误。以下为输入来源，引用需核实。",card);
     for(const r of m.refs||[]){
       const title="["+r.id+"] "+r.category+" · "+r.title;
       if(/^https?:\/\//i.test(r.url))button(card,title,()=>{
         if(confirm("打开原始来源？\n"+r.url))win.openLinkIn(r.url,"tab",{triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({}),allowInheritPrincipal:false});
       });else node("small",title,card);
     }
   }
 });
 el("stream").scrollTop=el("stream").scrollHeight;attachments();
}
function attachments(){
 const s=current();el("attachments").replaceChildren();
 for(const x of [...s.sources,...(s.image?[s.image]:[])]){
   const card=row("attachments",x.title+(x.truncated?" · 已截断":""));
   button(card,"查看",()=>dialog(x.title,x.url||"仅本机",x.body||"",x.image?x:null));
   if(!x.image)button(card,"加入知识库",async()=>{
     await addNote({title:x.title,body:x.body,url:x.url||"",category:x.category});statusText("已存入本机知识库");
   });
   button(card,"移除",()=>{idle();if(x.image)s.image=null;else s.sources=s.sources.filter(y=>y!==x);attachments()});
 }
}
function add(s,x){
 active(s);idle();
 if(x.image)s.image=x;
 else{
   if(s.sources.length>=8)throw Error("每次最多添加 8 份资料");
   s.sources.push({...x,body:redact(x.body),title:clip(x.title,220)});
 }
 attachments();
}
click("capture",async()=>{
 const s=current(),k=Number(el("kind").value);
 add(s,await AI.capture(win,k,origin=>confirm("仅本次读取 "+origin+" 的"+el("kind").selectedOptions[0].text+"？\n"+(k===6?"截图可能包含表单内容和跨站框架，图片不会自动脱敏。\n":"")+"此步骤不会发送给模型。")));
});
async function addFile(file){
 const s=current(),x=await attachment(file);
 active(s);await AI.save(db=>AI.log(db,{action:"添加文件",source:x.category||x.type}));
 add(s,x);
}
click("pick",async()=>{
 const f=await picker("文档、字幕或图片","*.txt;*.md;*.csv;*.docx;*.pptx;*.xlsx;*.srt;*.vtt;*.png;*.jpg;*.jpeg;*.webp");
 if(f)await addFile(f);
});
document.addEventListener("dragover",e=>e.preventDefault());
document.addEventListener("drop",e=>{
 e.preventDefault();if(!AI.usable(win)||view!=="chat")return;
 const files=[...e.dataTransfer.files].slice(0,8);
 guard(async()=>{
   if(!files.length||!confirm("读取拖入的本机文件？\n"+files.map(f=>f.name).join("\n")))return;
   for(const f of files){
     const file=Components.classes["@mozilla.org/file/local;1"].createInstance(Components.interfaces.nsIFile);
     file.initWithPath(f.mozFullPath);await addFile(file);
   }
 })();
});
el("query").oninput=()=>current().draft=el("query").value;
el("query").onkeydown=e=>{if(e.key==="Enter"&&e.ctrlKey&&!e.isComposing)el("send").click()};
function busy(value){
 pending=value;el("stop").hidden=!value;el("send").hidden=value;el("stopModels").hidden=!value;el("query").disabled=value;
}
async function send(){
 idle();const s=current();s.draft=el("query").value;
 const partial=el("partial");partial.hidden=false;partial.textContent="";busy(true);
 try{
   const response=await AI.run(win,{query:s.draft,instruction:el("task").selectedIndex?el("task").value:"",useKB:el("kb").checked,review,
     append:t=>{partial.append(t);el("stream").scrollTop=el("stream").scrollHeight}});
   active(s);chat();if(response.warning)statusText(response.warning);
 }finally{partial.hidden=true;partial.textContent="";busy(false)}
}
click("stopModels",()=>AI.cancel());click("send",send);click("stop",()=>AI.cancel());
click("fresh",()=>{idle();AI.session(win,true);chat()});
click("remember",async()=>{await AI.remember(current());statusText("对话已加密保存")});
click("regenerate",async()=>{
 idle();const s=current(),pair=s.messages.splice(-2);
 if(!pair.length)return;
 s.draft=pair[0].content;chat();
 try{await send()}catch(e){s.messages.push(...pair);if(AI.usable(win))chat();throw e}
});
const numbers=["context","tokens","temp","timeout","input","output","day","month"];
for(const [key,[name]] of Object.entries(presets))el("provider").add(new Option(name,key));
function form(c){
 editing=c;el("mode").selectedIndex=c.mode;
 for(const k of [...numbers,"endpoint","provider","model","instructions"])el(k).value=c[k];
 el("key").value="";el("key").placeholder=c.key?"已加密保存，留空沿用":"本地服务通常留空";
 el("remote").hidden=c.provider==="local";el("models").replaceChildren();
 el("streaming").checked=c.stream;el("agent").checked=c.agent;el("auto").checked=c.remember;el("vision").checked=c.vision;
 el("cost").open=c.mode!==0;
}
function config(){
 const c={...defaults,mode:el("mode").selectedIndex,stream:el("streaming").checked,agent:el("agent").checked,remember:el("auto").checked,vision:el("vision").checked};
 for(const k of numbers)c[k]=el(k).valueAsNumber;
 for(const k of ["endpoint","provider","model","instructions"])c[k]=el(k).value.trim();
 c.key=el("key").value.trim()||(editing?.provider===c.provider&&editing.endpoint===c.endpoint?editing.key:"");
 validate(c);return c;
}
el("provider").onchange=()=>{
 const provider=el("provider").value;
 form({...defaults,provider,endpoint:presets[provider][1],mode:el("mode").selectedIndex,instructions:el("instructions").value,agent:el("agent").checked,remember:el("auto").checked});
};
el("mode").onchange=()=>el("cost").open=el("mode").selectedIndex!==0;
el("endpoint").oninput=()=>{el("key").value="";el("key").placeholder="地址变更，请重新输入";editing=null};
el("saved").onchange=()=>form(AI.records.connections[el("saved").selectedIndex-1]||AI.records.config);
click("forget",async()=>{
 idle();const index=el("saved").selectedIndex-1;
 if(index<0)throw Error("请从列表中选择要移除的配置");
 if(Engine.process||!confirm("移除此配置和对应密钥？如正在使用，将重置为本机摘录。"))return;
 const target=AI.records.connections[index];
 AI.epoch++;await AI.save(db=>{
   const match=c=>["endpoint","provider","model"].every(k=>target[k]===c[k]);
   db.connections=db.connections.filter(c=>!match(c));if(match(db.config))db.config={...defaults};
 });settings();
});
click("save",async()=>{await AI.configure(config());settings();statusText("已保存并应用")});
click("discover",async()=>{
 idle();const c=config();
 if(c.mode!==AI.records.config.mode)throw Error("请先应用新的隐私模式，再查询模型列表");
 if(!validate(c)||!confirm("只向以下服务查询模型列表？如有配置，将携带该服务的密钥。\n"+c.endpoint))return;
 busy(true);
 try{
   const names=await AI.models(win,c,true);el("models").replaceChildren(...names.map(x=>new Option(x,x)));
   statusText("服务返回 "+names.length+" 个模型，请在模型名称栏选择。");
 }finally{busy(false)}
});
function settings(){
 const db=AI.records;
 el("saved").replaceChildren(new Option("当前配置"),...db.connections.map(c=>new Option(presets[c.provider][0]+" · "+c.model)));
 form(db.config);el("files").replaceChildren();el("unload").hidden=!Engine.process;
 for(const file of db.models){
   const r=row("files",file.path+"\n"+(file.size/1073741824).toFixed(2)+" GiB · SHA-256 "+file.hash);
   button(r,"校验",async()=>{if((await fingerprint(file.path)).hash!==file.hash)throw Error("校验不符");statusText("与登记时一致")});
   button(r,"加载",async()=>{
     idle();const name=el("runtime").value,epoch=AI.epoch;
     if(!name||db.config.mode!==0||db.config.provider!=="local")throw Error("请先应用本机摘录和仅本地模式，再检测并选择运行库");
     if(!confirm("启动本机 "+name+" 推理进程？\n"+file.path+"\n请仅加载可信模型。"))return;
     statusText("正在校验并加载…");
     await Engine.start(file,name,db.config.context,()=>AI.usable(win)&&AI.epoch===epoch&&AI.records.models.some(m=>m.hash===file.hash));
     settings();statusText("已启动本机服务");
   });
   button(r,"移除登记",async()=>{await AI.save(d=>d.models=d.models.filter(x=>x.path!==file.path));settings()});
 }
}
click("unload",async()=>{AI.cancel();await Engine.stop();settings()});
click("gguf",async()=>{
 const file=await picker("GGUF 模型","*.gguf");if(!file)return;
 statusText("计算 SHA-256…");const entry=await fingerprint(file.path);
 if(AI.usable(win))await AI.save(db=>db.models=[entry,...db.models.filter(m=>m.path!==entry.path)]);
 settings();statusText("已登记，未加载");
});
click("device",async()=>{
 const [h,list]=await Promise.all([hardware(),runtimes()]);
 el("runtime").replaceChildren(...list.map(x=>new Option(x)));
 const ctx=AI.records.config.context;
 const sizes=[1,3,4,8,12,14,30,32,70].filter(n=>capacity(n*0.65*1073741824,ctx,h.ram));
 el("hardware").textContent=h.cores+" 线程 · "+h.ram+" MiB RAM\n"+h.gpu+(h.total?" · 空闲 "+h.free+"/"+h.total+" MiB · "+h.util+"%":"")+
  "\n按 Q4 每十亿参数约 0.65 GiB、上下文 "+ctx+" 的主存初筛上限约 "+(sizes.at(-1)||"<1")+"B。实际取决于架构、显存和可用内存。"+(list.length?"":"\n未找到已验证运行库。");
});
function reset(){editId=null;el("title").value=el("note").value=""}
async function addNote(data){
 if(!data.title.trim()||!data.body.trim()||data.body.length>64000)throw Error("需要标题、正文，最多 64000 字符");
 const note={...data,id:data.id||id(),body:redact(data.body),title:clip(data.title,220),kind:"memory"};
 await AI.save(db=>db.knowledge=[note,...db.knowledge.filter(x=>x.id!==note.id)]);
}
let batch=0,folderEntries=[];
function forgetFolder(){
 batch++;folderEntries=[];el("folderFiles").replaceChildren();el("folderReview").hidden=true;
}
function localFile(path){
 const file=Components.classes["@mozilla.org/file/local;1"].createInstance(Components.interfaces.nsIFile);
 file.initWithPath(path);return file;
}
function eligible(file){
 const name=file.leafName;
 return !/^[.~]|[\u202a-\u202e\u2066-\u2069]/.test(name)&&/\.(?:txt|md|csv|vtt|srt)$/i.test(name)&&
   !file.isSymlink()&&!file.isHidden()&&file.isFile()&&file.fileSize>0&&file.fileSize<=256000;
}
async function listLocalFolder(path){
 idle();forgetFolder();
 if(!AI.usable(win)||!/^[a-z]:[\\/]/i.test(path)||localFile(path).isSymlink())throw Error("请选择本机普通目录");
 const seq=batch,paths=await IOUtils.getChildren(path);
 if(!AI.usable(win)||seq!==batch)return;
 if(paths.length>1500)throw Error("目录超过 1500 项，请选择较小的目录");
 const found=[];
 for(const [i,p] of paths.entries()){
   if(i%50===49)await new Promise(resolve=>setTimeout(resolve,0));
   if(!AI.usable(win)||seq!==batch)return;
   try{
     const f=localFile(p);
     if(eligible(f))found.push({path:p,title:f.leafName,size:f.fileSize,modified:f.lastModifiedTime});
   }catch{/* unsupported, locked or missing */}
 }
 if(!found.length)throw Error("没有可读取的文本文件");
 if(found.length>200)throw Error("可选文件超过 200 个，请选择较小的目录");
 folderEntries=found.sort((a,b)=>a.title.localeCompare(b.title));
 for(const item of folderEntries){
   const line=node("label",item.title+" · "+item.size+" B",el("folderFiles"));
   const input=document.createElement("input");input.type="checkbox";line.prepend(input);item.input=input;
 }
 el("folderReview").hidden=false;
 statusText("可选 "+found.length+" 项，未读取正文。隐藏文件、子目录和不支持的文件已略过。");
}
click("findFolder",async()=>{
 idle();forgetFolder();
 const fp=Components.classes["@mozilla.org/filepicker;1"].createInstance(Components.interfaces.nsIFilePicker);
 fp.init(window.browsingContext,"选择本机知识库目录",fp.modeGetFolder);
 if(await new Promise(resolve=>fp.open(resolve))===fp.returnOK&&AI.usable(win))await listLocalFolder(fp.file.path);
});
click("cancelFolder",forgetFolder);
click("indexFiles",async()=>{
 idle();
 const selected=folderEntries.filter(f=>f.input.checked),size=selected.reduce((n,f)=>n+f.size,0);
 if(!selected.length||selected.length>50||size>4194304)throw Error("请选择 1 至 50 个文件，总计最多 4 MiB");
 const seq=batch,epoch=AI.epoch;
 const valid=()=>{if(seq!==batch||epoch!==AI.epoch||!AI.usable(win)||AI.busy)throw Error("已取消或配置有变，未导入")};
 if(!await dialog("读取并保存这些文件？","仅本机加密存储。敏感字段过滤可能遗漏，请先检查文件。",selected.map(f=>f.title).join("\n"),null,"读取并保存"))return;
 valid();
 const items=[];
 el("indexFiles").disabled=true;
 try{
   for(const x of selected){
     valid();
     const f=localFile(x.path);
     if(!eligible(f)||f.fileSize!==x.size||f.lastModifiedTime!==x.modified)throw Error("文件发生改变，请重新选择目录");
     const bytes=await IOUtils.read(x.path,{maxBytes:x.size+1});
     if(bytes.length!==x.size||localFile(x.path).lastModifiedTime!==x.modified)throw Error("文件已改变，请重新选择");
     let raw;
     try{raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes)}
     catch{throw Error("不是有效的 UTF-8 文本，已取消整批导入")}
     if(raw.length>64000||!raw.trim()||raw.includes("\0"))throw Error("内容为空、过长或为二进制，整批未保存");
     items.push({id:id(),kind:"memory",category:"本地文档",title:clip(x.title,220),body:redact(raw)});
   }
   let added=0;
   await AI.save(db=>{
     valid();
     const known=new Set(db.knowledge.map(x=>x.body));
     for(const note of items){
       if(known.has(note.body))continue;
       db.knowledge.unshift(note);known.add(note.body);added++;
     }
     AI.log(db,{action:"文件夹导入",source:"本地文档",count:added});
   });
   if(!AI.usable(win))return;
   forgetFolder();library();statusText("已保存 "+added+" 条，跳过 "+(items.length-added)+" 条重复内容");
 }finally{el("indexFiles").disabled=false}
});
function library(){
 const needle=el("filter").value.trim().toLowerCase();
 for(const k of ["history","knowledge"]){
   el(k).replaceChildren();
   for(const x of AI.records[k]){
     if(![x.title,x.body,...(x.messages||[]).map(m=>m.content)].join("\n").toLowerCase().includes(needle))continue;
     const r=row(k,x.title);
     if(k==="history")button(r,"打开",()=>{
       idle();const s=AI.session(win,true);s.messages=structuredClone(x.messages);s.id=x.id;show("chat");
     });
     else{
       button(r,"编辑",()=>{editId=x.id;el("title").value=x.title;el("note").value=x.body;el("note").focus()});
       button(r,"添加到对话",()=>{add(current(),x);show("chat")});
     }
     button(r,"删除",async()=>{
       if(!confirm("删除这条本机记录？"))return;
       await AI.save(db=>db[k]=db[k].filter(y=>y.id!==x.id));
       if(current().id===x.id)AI.session(win,true);
       if(editId===x.id)reset();library();
     });
   }
   if(!el(k).childElementCount)node("small","暂无匹配记录",el(k));
 }
}
click("resetNote",reset);
click("saveNote",async()=>{
 await addNote({title:el("title").value,body:el("note").value,category:"笔记",id:editId});reset();library();
});
el("filter").oninput=library;
click("clearMemory",async()=>{
 idle();if(!confirm("清除保存的历史与知识库，并清空当前对话？用量与日志保留。"))return;
 await AI.save(db=>{db.history=[];db.knowledge=[]});AI.session(win,true);reset();chat();library();
});
async function saveJSON(data){
 if(!confirm("以明文 JSON 导出所选资料？文件可能包含私人内容和网页地址。"))return;
 const file=await picker("JSON","*.json",true);
 if(file&&AI.usable(win)){await IOUtils.writeUTF8(file.path,JSON.stringify(data,null,2),{mode:"create"});statusText("已导出明文 JSON")}
}
click("export",()=>saveJSON({version:1,history:[{messages:current().messages}],knowledge:[]}));
click("backup",()=>saveJSON({version:1,history:AI.records.history,knowledge:AI.records.knowledge}));
async function restore(file){
 if(file.fileSize>12000000)throw Error("资料包超过 12 MB");
 const x=await IOUtils.readJSON(file.path);
 if(x.version!==1||!Array.isArray(x.history)||!Array.isArray(x.knowledge)||x.history.length>80||x.knowledge.length>200)throw Error("资料格式或数量不符");
 const knowledge=x.knowledge.map(v=>({id:id(),title:clip(v.title,220),kind:"memory",category:"导入资料",body:clip(v.body,64000)}));
 const history=x.history.map(v=>{
   if(!Array.isArray(v.messages)||!v.messages.length||v.messages.length%2)throw Error("对话结构无效");
   const messages=v.messages.map((m,i)=>{
     if(m.role!==(i%2?"assistant":"user")||typeof m.content!=="string")throw Error("只接受用户和助手消息");
     return {role:m.role,content:redact(m.content),model:"导入 · 未验证"};
   });
   return {id:id(),messages,title:messages[0].content.slice(0,60),at:Date.now()};
 });
 if(AI.usable(win)&&confirm("追加 "+history.length+" 条对话与 "+knowledge.length+" 条资料？导入内容未经验证，将忽略来源链接及配置。")){
   await AI.save(db=>{
     if(db.history.length+history.length>80||db.knowledge.length+knowledge.length>200)throw Error("超出资料上限");
     db.history.unshift(...history);db.knowledge.unshift(...knowledge);
   });library();
 }
}
click("restore",async()=>{const f=await picker("JSON","*.json");if(f)await restore(f)});
function privacy(){
 const db=AI.records,date=new Date().toISOString().slice(0,10);
 el("summary").textContent=[["今日",date],["本月",date.slice(0,7)],["全部",""]].map(([label,start])=>{
   const sum=k=>Object.entries(db.usage).reduce((n,[day,v])=>n+(day.startsWith(start)?v[k]:0),0);
   return label+" · "+sum("count")+" 次任务 · 估算 "+fmt(sum("cost"))+"\n已知 tokens "+(sum("input")+sum("output"))+"（输入 "+sum("input")+" / 输出 "+sum("output")+"）";
 }).join("\n\n");
 el("audit").replaceChildren();
 for(const a of db.audit)row("audit",[new Date(a.at).toLocaleString(),a.action,a.model,a.origin,a.source,a.category,a.status,
   a.elapsed?a.elapsed+" ms":"",a.output&&a.elapsed?(a.output*1000/a.elapsed).toFixed(1)+" 输出 tokens/s（含等待）":"",
   a.cost?"估算 "+fmt(a.cost):""].filter(Boolean).join(" · "));
}
click("clearLog",async()=>{idle();if(confirm("清空审计记录？预算与用量将保留。")){await AI.save(db=>db.audit=[]);privacy()}});
click("preview",async()=>{
 const k=el("action").selectedIndex+1;
 if(!side&&k>=3)throw Error("请从网页侧边栏操作");
 const p=AI.plan(win,k,el("target").value);
 if(await dialog("确认操作？",el("action").selectedOptions[0].text,p.target,null,"执行一次")){
   await p.run(true);statusText("已执行");
 }
});
function show(name){
 if(name!=="library")forgetFolder();
 view=name;statusText("");
 for(const btn of document.querySelectorAll("nav button")){
   const selected=btn.dataset.view===view;
   btn.setAttribute("aria-current",selected?"page":"false");el(btn.dataset.view).hidden=!selected;
 }
 ({chat,settings,privacy,library})[view]?.();
}
for(const btn of document.querySelectorAll("nav button"))btn.onclick=guard(()=>show(btn.dataset.view));
el("hide").hidden=el("expand").hidden=!side;
el("kind").hidden=el("capture").hidden=!side;
click("hide",()=>win.SereinAI.close());
click("expand",()=>{
 win.openTrustedLinkIn("chrome://serein/content/ai.html","tab");win.SereinAI.close();
});
el("left").checked=prefs.getBoolPref("serein.ai.left",false);
el("width").value=prefs.getIntPref("serein.ai.width",408);
el("left").onchange=()=>{prefs.setBoolPref("serein.ai.left",el("left").checked);win.SereinAI.layout()};
el("width").oninput=()=>{prefs.setIntPref("serein.ai.width",el("width").valueAsNumber);win.SereinAI.layout()};
async function state(){
 el("workspace").hidden=true;
 el("enabled").disabled=!AI.normal(win);el("enabled").checked=AI.usable(win);
 if(!AI.usable(win)){
   forgetFolder();
   if(el("review").open)el("review").close("no");
   for(const key of ["identity","destination","question","payload","turns","partial","attachments","history","knowledge","audit","summary","files","saved","models"])el(key).replaceChildren();
   for(const key of ["query","key","instructions","title","note","filter","target","endpoint","model"])el(key).value="";
   el("photo").removeAttribute("src");editing=null;reset();
   statusText(AI.normal(win)?"助手已关闭。启用后默认使用本机摘录。不会自动读取网页或下载模型。":"此窗口不允许使用 AI 助手。");
   return;
 }
 try{
   await AI.load(win);
   if(!AI.usable(win))return;
   el("workspace").hidden=false;show(view);
 }catch(e){statusText(e.message)}
}
el("enabled").onchange=()=>{if(AI.normal(win))prefs.setBoolPref("serein.ai.enabled",el("enabled").checked)};
Services.obs.addObserver(state,"serein-ai-state");
window.addEventListener("unload",()=>{
 Services.obs.removeObserver(state,"serein-ai-state");
 if(pending)AI.cancel();
},{once:true});
state();
