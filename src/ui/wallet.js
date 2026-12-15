// SPDX-License-Identifier: MPL-2.0
"use strict";
{
const Cc=Components.classes,Ci=Components.interfaces;
const {Wallet:w}=ChromeUtils.importESModule("resource:///modules/Wallet.sys.mjs");
const net=ChromeUtils.importESModule("resource:///modules/Network.sys.mjs");
const $=id=>document.getElementById(id),text=(id,t)=>$(id).textContent=t,
 val=id=>$(id).value.trim(),take=id=>{const v=$(id).value;$(id).value="";return v};
for(const node of document.querySelectorAll("input:not([type=password])"))node.autocomplete="off";
const win=window.browsingContext.topChromeWindow,prefs=Services.prefs;
const cmd=(op,data={})=>w.command({op,...data});
const wallet=()=>w.view?.wallets.find(v=>v.id===w.selected?.id);
const selected=()=>w.view?.networks.find(n=>n.chain===Number(val("network")));
const topic="serein-wallet-update";
let exists=false,busy=false,ticket=null,secretTimer,previous="",section="portfolio";
const msg=t=>text("notice",t);
function bind(id,fn){
 const node=typeof id==="string"?$(id):id;
 node.onclick=async()=>{
   if(busy||!(w.flags(win)&1))return;
   busy=true;node.disabled=true;w.touched=Date.now();msg("正在处理…");
   try{const result=await fn();msg(result||"")}
   catch(e){msg(e.message?.startsWith("NS_")?"本机操作失败":e.message||"操作失败")}
   finally{busy=false;node.disabled=false}
 };
}
function select(id,rows){
 const el=$(id),before=el.value;
 el.replaceChildren(...rows.map(([v,t])=>new Option(t,v)));
 if(rows.some(([v])=>String(v)===before))el.value=before;
}
function entry(id,label,action,fn){
 const row=document.createElement("div");row.className="entry";row.textContent=label+" ";
 if(action){const btn=document.createElement("button");btn.textContent=action;bind(btn,fn);row.append(btn)}
 $(id).append(row);
}
function conceal(){
 clearTimeout(secretTimer);text("revealed","");$("revealed").hidden=$("conceal").hidden=true;
}
function cancel(){ticket=null;w.pending=null;$("review").hidden=true;take("authorize");text("details","")}
function clear(){
 cancel();conceal();
 for(const id of ["assets","connection","ownership","limit","quotesOut","ipfsOut","rates"])text(id,"");
}
function tab(id){
 cancel();conceal();section=id;
 for(const node of document.querySelectorAll("section"))node.hidden=node.id!==id;
 for(const btn of $("sections").children)btn.setAttribute("aria-current",btn.dataset.id===id?"page":"false");
}
for(const node of document.querySelectorAll("section")){
 const btn=document.createElement("button");btn.textContent=node.dataset.name;btn.dataset.id=node.id;
 $("sections").append(btn);bind(btn,()=>tab(node.id));
}
function receive(){
 const ctx=$("qr").getContext("2d");ctx.clearRect(0,0,500,500);
 const a=w.account?.[val("family")];text("address",a||"请先添加钱包");
 $("qr").hidden=$("copy").hidden=!a;if(!a)return;
 const q=ChromeUtils.importESModule("moz-src:///third_party/js/qrcode/qrcode.mjs").default(0,"M");
 q.addData(a);q.make();const n=q.getModuleCount();
 ctx.canvas.width=ctx.canvas.height=(n+8)*6;ctx.fillStyle="#fff";ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
 ctx.fillStyle="#000";for(let x=0;x<n;x++)for(let y=0;y<n;y++)if(q.isDark(y,x))ctx.fillRect((x+4)*6,(y+4)*6,6,6);
}
function draw(){
 const flags=w.flags(win);
 $("app").hidden=!(flags&1);$("open").hidden=$("lock").hidden=!w.view;$("locked").hidden=!!w.view;
 text("state",w.view?"本机已解锁":"本机加密");
 const account=w.account,key=account?.evm||"";
 if(previous!==key||!w.view)clear();
 previous=key;
 for(const id of ["sites","history","tokens"])$(id).replaceChildren();
 if(!w.view){
   for(const el of document.querySelectorAll("input"))el.value=el.id==="bps"?"50":"";
   msg("");text("accountName","");select("network",[]);select("account",[]);receive();
   w.exists().then(v=>{
     exists=v;text("title",v?"解锁钱包":"建立本机钱包库");text("enter",v?"解锁":"创建加密库");
     $("repeat").hidden=$("restore").hidden=v;
   });
   return;
 }
 const db=w.view;
 select("account",db.wallets.flatMap(item=>item.accounts.map((a,i)=>[item.id+":"+i,item.name+" · "+(i+1)+" · "+a.evm.slice(0,8)])));
 if(w.selected)$("account").value=w.selected.id+":"+w.selected.index;
 select("network",db.networks.length?db.networks.map(n=>[n.chain,(net.chains.get(n.chain)||"自定义")+" · "+n.chain+" · "+new URL(n.url).host]):[["","请先添加 RPC"]]);
 $("removeNetwork").hidden=!selected();
 select("family",Object.keys(account||{}).map(k=>[k,({evm:"EVM · Ethereum / BNB / Polygon 等",btc:"Bitcoin · 主网",tbtc:"Bitcoin · 测试网",trx:"TRON",sol:"Solana"})[k]]));
 text("accountName",account?wallet().name+" · 账户 "+(w.selected.index+1)+(wallet().type==="watch"?" · 只读":""):"");
 $("derive").hidden=$("phrase").hidden=wallet()?.type!=="hd";
 $("key").hidden=!account||wallet().type==="watch";$("rename").hidden=$("removeGroup").hidden=!account;
 receive();
 for(const t of db.tokens.filter(t=>t.chain===selected()?.chain))
   entry("tokens",t.token,"隐藏",async()=>{await cmd("tokens",{value:db.tokens.filter(x=>x!==t)});text("assets","")});
 for(const [origin,at] of w.grants)entry("sites",origin+" · "+new Date(at).toLocaleString(),"断开",()=>w.revoke(origin));
 $("disconnectAll").hidden=!w.grants.size;
 $("historyTools").hidden=!db.activity.length;
 if(!w.grants.size)entry("sites","暂无连接");
 for(const r of db.activity){
   const label=new Date(r.at).toLocaleString()+" · "+$("kind").options[r.kind].text+" · "+r.amount+" · "+r.to+" · "+r.hash;
   entry("history",label,"查状态",async()=>{
     if(r.chain!==selected()?.chain)throw Error("请选择对应链 "+r.chain);
     return net.receipt(await connected(),r.hash);
   });
 }
 if(!db.activity.length)entry("history","暂无本机签名记录");
 if(!account)tab("manage");
}
function connected(){
 if(!selected())throw Error("请先在网络页添加节点");
 return net.connect(selected());
}
function need(){if(!w.account)throw Error("请先添加账户");return w.account.evm}
const address=()=>w.account[val("family")];
$("family").onchange=receive;
$("account").onchange=()=>{
 const [id,index]=val("account").split(":");w.select(id,Number(index));clear();
};
$("network").onchange=()=>{clear();draw()};
$("source").onchange=()=>{take("secret");$("secret").hidden=val("source")==="new"};
$("idle").value=String(prefs.getIntPref("serein.web3.idle",5));
$("idle").onchange=()=>prefs.setIntPref("serein.web3.idle",Number(val("idle")));
select("chain",[[0,"自动识别 EVM 链 ID"],...net.chains]);
document.documentElement.dataset.theme=prefs.getStringPref("serein.theme","auto");
bind("enter",async()=>{
 const password=take("pass"),repeat=take("repeat");
 if(!exists&&(password!==repeat||password.length<12))throw Error("至少 12 个字符，且两次输入须相同");
 await cmd(exists?"unlock":"init",{password});tab(w.account?"portfolio":"manage");
});
bind("lock",()=>w.lock());
bind("copy",()=>{Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(address());return "已复制公开收款地址"});
bind("add",async()=>{
 await cmd("add",{type:val("source"),label:val("label"),value:take("secret")});
 take("label");tab("portfolio");return "已添加。请及时在安全与备份页保存并验证离线备份。";
});
bind("rename",async()=>{await cmd("rename",{...w.selected,label:take("renameTo")})});
bind("derive",async()=>{await cmd("derive",w.selected);tab("portfolio")});
bind("saveNetwork",async()=>{
 const n=await net.addNetwork({url:val("rpc"),fallback:val("fallback"),chain:Number(val("chain"))});
 $("network").value=n.chain;clear();draw();
 text("connection","已验证链 "+n.chain+" · 区块 "+n.height+" · "+n.url);
});
bind("removeNetwork",async()=>{
 const n=selected();
 if(n&&confirm("移除节点 "+n.url+"？")){await cmd("networks",{value:w.view.networks.filter(x=>x!==n)});clear()}
});
bind("balance",async()=>{
 need();if(!selected())throw Error("请先设置网络");
 const result=await net.portfolio(selected());
 text("assets",result.balance+" · "+(net.chains.get(result.chain)||"原生币")+" · 区块 "+result.height+
   "\n"+result.url+" · "+new Date(result.at).toLocaleString()+result.tokens.map(t=>"\n"+t.token+" · "+t.balance).join(""));
});
bind("addToken",async()=>{
 const owner=need(),t=await net.tokenInfo(await connected(),val("token"),owner);
 if(!confirm("合约可伪造余额。校验代码与精度不代表可信。\n"+t.token+"\n余额 "+t.balance+"\n添加至当前网络？"))return;
 const {chain,token,d}=t;
 await cmd("tokens",{value:[...w.view.tokens.filter(x=>x.token!==token||x.chain!==chain),{chain,token,d}]});
 take("token");
});
bind("allowance",async()=>{const a=need();text("limit",await net.allowance(await connected(),val("assetContract"),a,val("spender"),!!$("standard").selectedIndex))});
bind("owner",async()=>{const a=need();text("ownership",await net.nftOwner(await connected(),val("assetContract"),val("tokenId"),a,!!$("nftType").selectedIndex))});
bind("retrieve",async()=>{
 text("ipfsOut","");
 const value=await net.ipfs(val("cid"),val("gateway"));
 text("ipfsOut","SHA-256 校验通过\n"+value);
});
bind("price",async()=>{
 const currency=val("currency").toLowerCase();text("rates","");
 const rows=await net.market(currency);
 text("rates",rows.map(x=>x.id+" · "+x.rate+" "+currency.toUpperCase()+" · "+new Date(x.time).toLocaleString()).join("\n"));
});
bind("compare",async()=>{
 const n=await connected(),lines=[];
 for(const router of [val("router"),val("altRouter")].filter(Boolean)){
   const r=await net.quote(n,router,val("inputToken"),val("outputToken"),val("qty"),Number(val("bps")));
   lines.push(router+" · 报价 "+r.output+" · 最少收到 "+r.minimum);
 }
 text("quotesOut",lines.join("\n")||"请输入路由合约");
});
function kind(){
 const k=$("kind").selectedIndex;$("contract").hidden=k===0;
 $("amount").placeholder=["ETH 数量","代币数量","新额度 · 0 为撤销","1 为授权全部 · 0 为撤销","Token ID"][k];cancel();
}
$("kind").onchange=kind;
$("send").oninput=e=>{if(e.target.id!=="authorize")cancel()};
bind("revoke",()=>{
 tab("send");$("kind").selectedIndex=$("standard").selectedIndex?3:2;kind();
 $("contract").value=val("assetContract");$("dest").value=val("spender");$("amount").value="0";
});
bind("preview",async()=>{
 cancel();need();if(!selected())throw Error("请选择网络");
 ticket=await net.preview(selected(),{kind:$("kind").selectedIndex,to:val("dest"),token:val("contract"),amount:val("amount"),fee:val("fee")});
 const r=ticket.entry;
 text("details",[$("kind").options[r.kind].text+" · 本机 31337 · "+ticket.url,"发送账户 "+r.owner,"接收或授权对象 "+r.to,
   r.contract?"合约 "+r.contract:"原生资产 ETH","数量 / 额度 / ID "+r.amount,
   r.kind===0?"预计到账 "+r.amount+" ETH":r.kind===1?"预计到账 "+r.amount+"，实际可能扣税":"不适用原生币到账估算",
   "最高费用 "+r.maxFee+" ETH · "+r.gas+" Gas × "+r.gwei+" Gwei","模拟未回退 · 90 秒内有效",
   r.similar?"警告 · 与历史地址首尾相似，请逐位核对":"",r.unlimited?"警告 · 无限额度":"",
   r.receiverContract?"目标有合约代码":"",r.kind===3&&r.amount==="1"?"警告 · 允许操作全部 NFT":"",
   "合约和授权可能导致资产损失。"].filter(Boolean).join("\n"));
 $("review").hidden=false;
});
bind("cancel",cancel);
bind("submit",async()=>{
 const t=ticket,password=take("authorize");
 if(!t||!confirm("签名并广播以下测试交易？\n"+$("details").textContent))return;
 if(t.entry.risk>=2&&!confirm("高风险操作，已核对完整地址和授权范围？"))return;
 try{const hash=await net.submit(t,password,true,true);tab("logs");return "已提交 "+hash}
 finally{cancel()}
});
async function file(save){
 const fp=Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
 fp.init(window.browsingContext,save?"保存加密钱包":"选择加密钱包",save?fp.modeSave:fp.modeOpen);
 fp.appendFilter("Aurenza Wallet","*.serein");if(save)fp.defaultString="offline.serein";
 const result=await new Promise(r=>fp.open(r));
 if(result===fp.returnCancel)return;
 if(save&&fp.file.exists())throw Error("请选择新文件名");
 return fp.file.path;
}
bind("backup",async()=>{const path=await file(true);if(path){await w.backup(path);return "已保存加密备份，请验证"}});
for(const op of ["verify","restore"])bind(op,async()=>{
 const password=take(op==="verify"?"identity":"pass");take("repeat");
 const path=await file(false);if(!path)return;
 const r=await cmd(op,{password,file:await w.read(path)});
 return op==="verify"?"认证通过 · "+r.count+" 个钱包":"已恢复";
});
for(const type of ["key","phrase"])bind(type,async()=>{
 const password=take("identity");
 if(!confirm("任何看到此秘密的人都可能转移资产。确认周围无人、未共享屏幕？"))return;
 const result=await cmd("reveal",{...w.selected,type,password});
 conceal();text("revealed",result.secret);$("revealed").hidden=$("conceal").hidden=false;
 secretTimer=setTimeout(conceal,20000);
});
bind("conceal",conceal);
bind("disconnectAll",()=>{
 if(confirm("断开当前会话的所有网站？此操作不会撤销链上授权。")){w.revokeAll();cancel();return "已断开网站连接"}
});
bind("clearActivity",async()=>{
 const session=w.session,password=take("historyPassword"),value=w.view.activity.map(x=>x.hash);
 if(!password||!value.length)throw Error("请重新输入密码");
 if(!confirm("将清除整个钱包库的 "+value.length+" 条本机记录，并立即锁定。相似地址检测将失去这些历史。是否继续？"))return;
 await cmd("clearActivity",{session,password,value});
 return "本机签名历史已清除，钱包库已锁定";
});
bind("removeWallet",async()=>{
 const chosen=wallet(),password=take("identity"),session=w.session;
 conceal();
 if(!chosen||!password)throw Error("请重新输入钱包密码");
 const value=chosen.accounts.length;
 if(!confirm("从本机移除「"+chosen.name+"」及其 "+value+" 个账户？\n首个地址 "+chosen.accounts[0].evm+
    "\n请先确认已有可恢复的离线备份。")||prompt("输入 REMOVE 确认移除这个钱包")!=="REMOVE")return;
 await cmd("remove",{id:chosen.id,session,value,password});
 return "已移除并锁定钱包库";
});
bind("erase",async()=>{
 const password=take("identity");
 if(confirm("永久删除所有钱包？请先确保已有可恢复的离线备份。")&&prompt("输入 DELETE 确认永久删除")==="DELETE")await w.erase(password);
});
window.addEventListener("blur",conceal);
document.addEventListener("visibilitychange",()=>{if(document.hidden){conceal();cancel();for(const i of document.querySelectorAll("input[type=password]"))i.value=""}});
window.addEventListener("pagehide",()=>{Services.obs.removeObserver(draw,topic);w.lock()},{once:true});
if(window.browsingContext===window.browsingContext.top&&!window.opener&&w.flags(win)&1){
 Services.obs.addObserver(draw,topic);draw();tab(w.account?"portfolio":"manage");
}else text("notice","请在普通窗口的隐私设置启用原生钱包。");
}
