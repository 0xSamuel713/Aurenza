// SPDX-License-Identifier: MPL-2.0
"use strict";
{
 const {sources}=ChromeUtils.importESModule("resource:///modules/Lists.sys.mjs");
 const lists=s.lists;
 const features=["广告请求","第一方匹配","追踪器","元素隐藏","进阶样式","本地脚本助手","弹窗与重定向","缓存 CNAME","所有第三方脚本","所有第三方框架"];
 const labels=["","标准","强力","自定义"];
 const desc=["","优先保持兼容性，过滤常见第三方广告与追踪器，并隐藏广告位。启用 YouTube 播放器广告过滤。","增加第一方匹配、进阶样式、CNAME 缓存检查和本地视频脚本助手。","同时开启广告请求与本地脚本助手可过滤 YouTube 播放器广告。可在地址栏盾牌面板单独调整网站。"];
 const format=n=>n.toLocaleString("zh-CN");
 const make=(id,name,txt)=>{const el=document.createElement(name);el.textContent=txt;$(id).append(el);return el};
 let last="";
 window.updateDashboard=()=>{
   if($("dashboard").closest("[hidden]"))return;
   const days=Number($("range").value),data=days?s.stats.period(days):s.stats.all;
   const fingerprint=[days,data.total,s.stats.all.total,$("totals").parentElement.open,s.stats.error].join();
   if(fingerprint===last)return;
   last=fingerprint;
   $("period").replaceChildren();
   for(const [title,n] of [["请求",data.total],["广告",data.ads],["追踪器",data.trackers],["脚本",data.scripts]]){
     const cell=make("period","div",title);
     const value=document.createElement("b");value.textContent=format(n);cell.append(value);
   }
   $("estimate").textContent=(data.samples?
     "估算节省 "+format(Math.round(data.bytes/1024))+" KiB · 估算请求耗时 "+(data.ms/1000).toFixed(2)+" 秒。按同类请求实测均值推算，覆盖 "+format(data.samples)+" 次拦截，不等于页面提速。":
     "流量与耗时估算 · 暂无足够的同类传输样本。")+" 脚本与广告、追踪器可重叠。"+(s.stats.error||"");
   $("totals").replaceChildren();
   if($("totals").parentElement.open){
     if(!s.stats.sites.size)row("totals",["暂无网站记录"]);
     for(const [site,a] of [...s.stats.sites].sort((a,b)=>b[1].total-a[1].total))row("totals",[site,"请求 "+a.total,"广告 "+a.ads,"追踪 "+a.trackers,"脚本 "+a.scripts]);
   }
 };
 async function file(save,title){
   const fp=Components.classes["@mozilla.org/filepicker;1"].createInstance(Components.interfaces.nsIFilePicker);
   fp.init(window.browsingContext,title,save?fp.modeSave:fp.modeOpen);
   fp.appendFilter("Text","*.txt");
   if(save)fp.defaultString="Aurenza-rules.txt";
   const result=await new Promise(resolve=>fp.open(resolve));
   return [fp.returnOK,fp.returnReplace].includes(result)?fp.file:null;
 }
 async function change(id,fn){
   if(lists.busy)throw Error("当前列表仍在处理");
   const title=sources.get(id)[0];
   $("listStatus").textContent="正在处理 "+title+"…";
   try{await fn();$("listStatus").textContent=title+" 已处理"}
   catch(e){$("listStatus").textContent=title+" 操作失败，未替换旧规则 · "+e.message;throw e}
   finally{window.refreshShields()}
 }
 window.refreshShields=()=>{
   if(privateHome)return;
   $("mode").value=s.mode;$("auto").checked=lists.auto;
   $("modeInfo").textContent=desc[s.mode];
   $("customOptions").replaceChildren();
   if(s.mode===3)features.forEach((txt,i)=>{
      const label=make("customOptions","label",txt),cb=document.createElement("input");
      cb.type="checkbox";cb.checked=!!(s.customFlags&(1<<i));label.prepend(cb);
      cb.onchange=()=>s.configure("",3,s.customFlags^(1<<i));
   });
   $("subscription").textContent="已加载 "+format(lists.count)+" 条网络规则（各列表相加）。"+(s.ruleError?"上次自定义规则解析失败，请修改。":"");
   for(const id of ["lists","profiles","elementRules"])$(id).replaceChildren();
   for(const [id,[name,url]] of sources){
     const item=lists.active.get(id),error=lists.errors.get(id);
     const line=make("lists","div","");line.className="row";
     const span=document.createElement("span");span.textContent=name;
     const hint=document.createElement("small");
     hint.textContent=(item?format(item.count)+" 条网络规则 · "+item.version+" · 跳过 "+item.ignored+" 行":"未启用")+(error?" · "+error:"");
     hint.title=[url,item?.sha].filter(Boolean).join("\n");
     span.append(hint);line.append(span);
     for(const [label,fn] of [[item?"停用":"启用",()=>lists.enable(id,!item)],["更新",()=>lists.update(id)]]){
       if((!url&&!item&&!lists.localAvailable)||(label==="更新"&&(!item||!url)))continue;
       const btn=document.createElement("button");btn.textContent=label;btn.id=id+"-"+(label==="更新"?"refresh":"switch");line.append(btn);
       bind(btn,()=>change(id,fn));
     }
     if(item&&lists.rollbackAvailable.has(id)){
       const btn=document.createElement("button");btn.textContent="回退";btn.id=id+"-rollback";line.append(btn);
       bind(btn,()=>{if(confirm("恢复 "+name+" 的上一版并替换当前缓存？自动更新仍按原设置运行。"))return change(id,()=>lists.rollback(id))});
     }
   }
   for(const [host,p] of s.profiles)row("profiles",[host,labels[p.mode]],"跟随全局",()=>{s.configure(host,-1);window.refreshShields()});
   for(const rule of s.rules.split("\n").filter(x=>x.includes("##")&&!x.startsWith("!"))){
     row("elementRules",[rule],"撤销",()=>{
       if($("rules").value!==s.rules)throw Error("请先保存编辑内容");
       saveRules(s.rules.split("\n").filter(x=>x!==rule).join("\n"));tell("已撤销元素规则")
     });
   }
   if(!$("elementRules").childElementCount)row("elementRules",["右键网页元素或使用地址栏盾牌开始选择"]);
 };
 $("mode").onchange=()=>{s.configure("",Number($("mode").value));window.refreshShields()};
 $("auto").onchange=()=>{lists.auto=$("auto").checked;if(lists.auto)lists.due().finally(window.refreshShields)};
 bind($("refreshLists"),async()=>{
   const failures=[];
   for(const [id,[name,url]] of sources)if(url&&lists.enabled(id)){
     try{await change(id,()=>lists.update(id))}catch{failures.push(name)}
   }
   $("listStatus").textContent=failures.length?"保留旧版本 · "+failures.join("、"):"更新检查完成";
 });
 bind($("region"),()=>change("chinese",()=>lists.enable("chinese",/^zh\b/i.test(Services.locale.appLocaleAsBCP47))));
 bind($("loadList"),async()=>{
   const f=await file(false,"导入列表（覆盖本地订阅）");if(!f)return;
   if(f.fileSize>24*1024*1024)throw Error("列表超过 24 MiB");
   await change("local",async()=>lists.update("local",await IOUtils.read(f.path)));
 });
 bind($("importRules"),async()=>{
   const f=await file(false,"合并规则");if(!f)return;
   if(f.fileSize>32000)throw Error("文件超过 32000 字节");
   saveRules([$("rules").value,await IOUtils.readUTF8(f.path)].filter(Boolean).join("\n"));
   tell("已合并并去重");
 });
 bind($("exportRules"),async()=>{
   const f=await file(true,"导出已保存规则");if(f){await IOUtils.writeUTF8(f.path,s.rules);tell("已导出")}
 });
 bind($("defaults"),async()=>{
   if(!window.confirm("重置防护、隐私等级、订阅、网站例外和自定义规则？统计会保留。"))return;
   await s.reset();$("rules").value=savedRules="";sites();window.refreshShields();update();
 });
 $("range").onchange=window.updateDashboard;
 $("totals").parentElement.ontoggle=window.updateDashboard;
 Promise.all([s.stats.ready,lists.ready]).then(()=>{window.refreshShields();update()});
}
