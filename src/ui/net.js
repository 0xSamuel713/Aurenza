// SPDX-License-Identifier: MPL-2.0
"use strict";
const mod=n=>ChromeUtils.importESModule("resource:///modules/"+n+".sys.mjs");
const {Net:n}=mod("NetGuard"),R=mod("Routes"),{Privacy}=mod("Privacy");
const p=Services.prefs,win=window.browsingContext.topChromeWindow;
const el=id=>document.getElementById(id),set=(id,x)=>el(id).textContent=x;
const msg=x=>set("message",x),fmt=x=>x<1024?x+" B":x<1048576?(x/1024).toFixed(1)+" KiB":(x/1048576).toFixed(2)+" MiB";
const safe=()=>!Privacy.isolated&&!ChromeUtils.importESModule("resource://gre/modules/PrivateBrowsingUtils.sys.mjs").PrivateBrowsingUtils.isWindowPrivate(win);
document.documentElement.dataset.theme=p.getStringPref("serein.theme","auto");
let page="servers",busy=false;
function handler(f){
 return async()=>{
   if(!safe()||busy)return;
   busy=true;msg("");
   try{await f();render()}catch(e){msg(e.message||"操作未完成")}finally{busy=false}
 };
}
const on=(id,f)=>el(id).onclick=handler(f);
function row(id,text){
 const r=document.createElement("div");r.className="entry";
 const s=document.createElement("span");s.textContent=text;r.append(s);el(id).append(r);return r;
}
function button(r,title,f){
 const b=document.createElement("button");b.textContent=title;b.onclick=handler(f);r.append(b);
}
async function file(save,conf=false){
 const fp=Components.classes["@mozilla.org/filepicker;1"].createInstance(Components.interfaces.nsIFilePicker);
 fp.init(window.browsingContext,save?"导出规则":"选择文件",save?fp.modeSave:fp.modeOpen);
 fp.appendFilter(conf?"WireGuard":"JSON",conf?"*.conf":"*.json");
 if(save)fp.defaultString="Aurenza-Rules.json";
 if(await new Promise(resolve=>fp.open(resolve))===fp.returnCancel)return null;
 if(!/^[a-z]:[\\/]/i.test(fp.file.path))throw Error("请使用本机磁盘");
 if(!save&&fp.file.fileSize>200000)throw Error("文件过大");
 return fp.file.path;
}
function switchPage(next){
 page=next;
 for(const b of document.querySelectorAll("nav button")){
  const here=page===b.dataset.page;el(b.dataset.page).hidden=!here;b.setAttribute("aria-current",here?"page":"false");
 }
 render();
}
for(const b of document.querySelectorAll("nav button"))b.onclick=()=>switchPage(b.dataset.page);
function status(){
 const wg=n.selected?.kind===1,up=n.ready(),s=n.stats;
 set("state",n.status);
 set("scope",n.armed?"浏览器路由锁已启用 · "+(n.db.split==="all"?"全部目标":"已配置分流"):"原有网络 · 未启用浏览器隧道");
 set("target",n.selected?n.selected.name+" · "+(wg?n.selected.config.endpoint:n.selected.type+" / "+n.selected.host+" :"+n.selected.port)+(wg&&up?" · 首次握手后 "+Math.floor((Date.now()-n.since)/1000)+" 秒":""):"使用 Aurenza 当前网络设置");
 el("pause").hidden=!n.selected;el("release").hidden=!n.armed;
 set("hand",s?.last_handshake_time_sec?Math.max(0,Math.floor(Date.now()/1000)-s.last_handshake_time_sec)+" 秒前":"—");
 set("volume",s?fmt(s.rx_bytes)+" / "+fmt(s.tx_bytes):"—");
 set("speed",s&&up?fmt(Math.round(n.rate))+"/s":"—");
 set("streams",s?String(s.active):"—");
 set("dnsState",n.armed?wg?"当前选定隧道 DNS · "+n.selected.config.dns.join(" / "):"路由已锁定，暂不能修改解析方式":p.getIntPref("network.trr.mode")===3?"严格 DoH · "+p.getStringPref("network.trr.uri",""):"Gecko DNS 模式 "+p.getIntPref("network.trr.mode"));
 el("applyDNS").disabled=n.armed;
 if(page==="diagnose"){
  el("report").replaceChildren();
  row("report","WireGuard · "+(wg&&up?"近期有握手":"无近期握手")+"     Tor · 未连接");
  row("report","防火墙 · "+el("mode").options[n.db.mode-1].text+"    已保存 "+n.table.size+" 条规则");
  row("report","WebRTC · "+(p.getBoolPref("media.peerconnection.enabled")?"允许":"关闭")+"     HTTP/3 · "+(p.getBoolPref("network.http.http3.enable",true)?"允许":"关闭"));
  row("report","IPv6 · "+(wg?"隧道内按 AllowedIPs 处理，未覆盖目标无法建立连接":"未验证外部路径"));
  row("report",el("dnsState").textContent);
 }
 if(page==="monitor")monitor();
}
function render(){
 if(!safe())return;
 el("list").replaceChildren();
 if(!n.db.profiles.length)row("list","尚无服务器。请先添加你信任的配置。");
 for(const v of [...n.db.profiles].sort((a,b)=>Number(!!b.star)-Number(!!a.star))){
   const r=row("list",v.name+"\n"+(v.kind===1?"WireGuard · "+v.config.endpoint+" · "+v.config.allowed.join(", "):v.type+" · "+v.host+" : "+v.port));
   button(r,v.star?"取消收藏":"收藏",()=>n.save(x=>{x.profiles.find(y=>y.name===v.name).star=!v.star}));
   button(r,"使用",async()=>{
     if(!confirm("将此资料下的新网页请求交由 "+v.name+" 处理？\n将取消当前网页请求，关闭 WebRTC 和 HTTP/3。浏览器路由锁会跨重启保留，需手动恢复原有网络。\n"+(n.db.local?"回环地址保留直连。":"回环地址也会被阻止。")+(n.db.split!=="all"?"\n分流中指定的直接连接可见真实出口。":"")))return;
     set("public","");await n.connect(v.name);
   });
   button(r,"移除",async()=>{
     if(n.armed)throw Error("请先恢复原有网络");
     if(confirm("移除已保存的 "+v.name+"？"))await n.save(x=>x.profiles=x.profiles.filter(y=>y.name!==v.name));
   });
 }
 el("bans").replaceChildren();
 for(const [k,until] of n.temporary)button(row("bans",k+" · "+new Date(until).toLocaleTimeString()+" 到期"),"撤销",()=>{n.temporary.delete(k)});
 status();
}
function form(x){
 for(const k of ["mode","filters","sites","split"])el(k).value=x[k];
 for(const k of ["local","retry"])el(k).checked=x[k];
}
function monitor(){
 n.prune();set("log",n.audit?"停止并清空":"开始记录");
 const query=el("filter").value.toLowerCase();
 el("rows").replaceChildren();let count=0,bytes=0,blocked=0;
 for(const e of n.events){
   const text=[new Date(e.at).toLocaleTimeString(),e.scheme,e.host+" : "+e.port,e.remote,e.route,e.state,e.ms!==undefined?e.ms+" ms":"",e.bytes?fmt(e.bytes):""].filter(Boolean).join(" · ");
   if(!text.toLowerCase().includes(query))continue;
   row("rows",text);count++;bytes+=e.bytes||0;if(e.code)blocked++;
 }
 set("totals",count+" 条 · 阻止 "+blocked+" 条 · 已知传输 "+fmt(bytes));
}
el("type").onchange=()=>{
 const type=el("type").value;
 el("proxy").hidden=type==="wg";el("wire").hidden=type!=="wg";el("auth").hidden=type!=="socks";
 el("user").value=el("password").value="";
};
on("home",()=>win.openTrustedLinkIn("chrome://serein/content/home.html","current"));
on("import",async()=>{
 const path=await file(false,true);if(!path)return;
 let v;
 try{v=R.wireguard(el("name").value,await IOUtils.readUTF8(path))}catch{throw Error("请检查名称和单 Peer 配置的地址、密钥、DNS、Endpoint 与 AllowedIPs")}
 if(confirm("保存到本机加密资料？\n"+v.config.endpoint+"\n"+v.config.allowed.join(", ")))await n.put(v);
});
on("saveProxy",async()=>{
 const val=k=>el(k).value;
 try{await n.put(R.proxy(val("name"),val("type"),val("host"),val("port"),val("user"),val("password")))}
 finally{el("password").value="";el("user").value=""}
 msg("已保存，尚未发起连接");
});
on("pause",()=>{n.disconnect();set("public","")});
on("release",()=>{if(confirm("解除路由锁并恢复原网络？后续请求可能直接连接。")){n.release();set("public","")}});
on("apply",async()=>{
 const x={mode:Number(el("mode").value),filters:el("filters").value,sites:el("sites").value,split:el("split").value,local:el("local").checked,retry:el("retry").checked};
 if((x.mode>=2||x.split!=="all")&&!confirm("新规则可能阻止网页或让部分请求直接连接。确认应用并中止正在进行的网页请求？"))return;
 await n.settings(x);msg("规则已生效");
});
on("reset",async()=>{if(confirm("清除永久与临时规则并恢复默认分流？")){await n.settings(R.defaults());n.temporary.clear();form(n.db)}});
on("ban",()=>{n.ban(el("temporary").value);el("temporary").value=""});
on("export",async()=>{
 const dest=await file(true);if(!dest)return;
 const {mode,filters,split,sites,local,retry}=n.db;
 await IOUtils.writeUTF8(dest,JSON.stringify({mode,filters,split,sites,local,retry},null,2),{mode:"create"});msg("已导出规则");
});
on("restore",async()=>{
 const src=await file(false);if(!src)return;
 const {mode,filters,split,sites,local,retry}=await IOUtils.readJSON(src);
 form(R.checkSettings({...R.defaults(),mode,filters,split,sites,local,retry}));msg("已载入预览，请核对后应用");
});
el("resolver").onchange=()=>{el("uri").value=el("resolver").value==="custom"?"":el("resolver").value;el("uri").disabled=el("resolver").value!=="custom"};
on("applyDNS",()=>{
 const uri=el("uri").value.trim();
 if(el("resolver").value&&!uri)throw Error("请输入 DoH 地址");
 if(confirm("仅修改此浏览器资料的解析方式？\n"+(uri||"系统 DNS"))){Privacy.dns(uri?3:5,uri);Services.dns.clearCache(true)}
});
on("clearDNS",()=>{Services.dns.clearCache(true);msg("已清除 Gecko DNS 缓存")});
on("log",()=>{n.audit=!n.audit;n.clear()});
on("clear",()=>n.clear());
el("filter").oninput=monitor;
on("check",()=>{
 const name=R.hostName(el("checkHost").value);
 set("result",name+" · 路由判定 "+["Gecko 默认","阻止","直接连接","WireGuard","指定代理"][n.path(name,false)]+"。防火墙和 Shields 还会单独判定。");
});
on("ip",async()=>{
 if(!confirm("访问 api64.ipify.org？该服务会看到出口 IP，本次不会提交网页或其他资料。"))return;
 const epoch=n.epoch;set("public","检测中…");
 try{
   const res=await fetch("https://api64.ipify.org/",{credentials:"omit",referrerPolicy:"no-referrer",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
   const data=(await res.text()).trim();
   R.ensure(epoch===n.epoch&&res.ok&&data.length<=45&&/^[0-9a-f.:]+$/i.test(data));
   set("public",new Date().toLocaleTimeString()+" · "+R.hostName(data));
 }catch{set("public","无法获得出口读数")}
});
on("newTor",()=>n.launchTor());
function torPanel(){
 el("torSession").hidden=false;set("torState",n.status);
 el("torConnect").hidden=!n.torData||n.torData.enabled;el("renew").hidden=!n.ready();
}
el("torConnect").onclick=()=>{if(confirm("允许 Tor 进程联网建立线路？运营商和入口可能观察到您的连接。"))n.torAction("connect").catch(()=>msg("未建立线路"))};
el("renew").onclick=()=>n.torAction("renew").then(()=>msg("已请求更换线路，Tor 可能限制频率。此操作不会清除 Cookie。")).catch(()=>msg("操作失败"));
el("end").onclick=()=>{if(confirm("关闭本次独立会话的所有窗口？"))Services.startup.quit(Components.interfaces.nsIAppStartup.eAttemptQuit)};
n.loading.then(()=>{
 if(n.tor){torPanel();setInterval(torPanel,1000);return}
 if(!safe()){msg("请在普通窗口管理网络设置");return}
 if(!n.loaded){msg(n.status);return}
 el("content").hidden=false;form(n.db);
 el("resolver").value=p.getIntPref("network.trr.mode")===3?"custom":"";
 el("resolver").onchange();if(el("resolver").value)el("uri").value=p.getStringPref("network.trr.uri","");
 switchPage("servers");setInterval(status,1000);
});
