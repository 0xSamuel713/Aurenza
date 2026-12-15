// SPDX-License-Identifier: MPL-2.0
"use strict";
{
const {Vault:vault}=ChromeUtils.importESModule("resource:///modules/Vault.sys.mjs");
const names={bookmarks:"书签",history:"历史",tabs:"普通标签",settings:"主题与搜索",shields:"Shields 策略",rules:"自定义规则"};
for(const id of ["exportTypes","sendTypes"])checks(id,names,["bookmarks"]);
const confirmData=data=>confirm("合并 "+Object.keys(data.items).map(k=>names[k]).join("、")+"？对应设置和规则将被覆盖，标签页作为书签保存。请仅导入可信数据。");
async function pick(save,ext,title){
 ordinary();
 const fp=Components.classes["@mozilla.org/filepicker;1"].createInstance(Components.interfaces.nsIFilePicker);
 fp.init(window.browsingContext,title,save?fp.modeSave:fp.modeOpen);fp.appendFilter(ext,"*."+ext);
 if(save)fp.defaultString="Aurenza-"+Date.now()+"."+ext;
 const status=await new Promise(resolve=>fp.open(resolve));
 if(![fp.returnOK,fp.returnReplace].includes(status))return;
 const f=fp.file;
 if(!save&&f.fileSize>17000000)throw Error("文件过大");
 if(save&&f.exists())throw Error("请选择新文件名，不覆盖现有文件");
 return f.path;
}
const write=async(path,data)=>IOUtils.writeUTF8(path,data,{noOverwrite:true});
for(const id of ["plain","csv","seal"])bind($(id),async()=>{
 const encrypted=id==="seal";
 if(!encrypted&&!confirm("导出明文？网址和标题可能包含私人信息。"))return;
 const f=await pick(true,id==="csv"?"csv":"json","保存导出");if(!f)return;
 const data=await ownership.collect(selected("exportTypes"),chromeWin);
 const str=id==="csv"?ownership.csv(data):JSON.stringify(encrypted?await vault.seal(data):data);
 if(str.length>16000000||new TextEncoder().encode(str).length>17000000)throw Error("超出导出上限，请分批导出");
 await write(f,str);tell("已保存");
});
bind($("merge"),async()=>{
 const f=await pick(false,"json","导入迁移文件");if(!f)return;
 const file=await IOUtils.readJSON(f);
 const data=file.format==="serein-local-1"?await vault.unseal(file):ownership.verify(file);
 if(confirmData(data)){const count=await ownership.merge(data);syncRules();tell("已合并，新增 "+count+" 条记录。请刷新设置页")}
});
bind($("passwordCSV"),async()=>{
 ordinary();
 if(!confirm("CSV 会明文暴露全部密码，任何能打开文件的人都可查看。确定验证身份并继续？"))return;
 const f=await pick(true,"csv","导出明文密码");if(!f)return;
 const {OSKeyStore:os}=ChromeUtils.importESModule("resource://gre/modules/OSKeyStore.sys.mjs");
 const t=tokenStore();
 if(t.hasPassword){
   await t.logout();await t.login();
   if(!t.isLoggedIn)throw Error("未通过主密码验证");
 }else{
   if(!os.canReauth())throw Error("无法验证系统身份，请先设置主密码");
   const result=await os.ensureLoggedIn("导出保存的密码","Aurenza",chromeWin,false);
   if(!result.authenticated||result.auth_details!=="success")throw Error("未完成系统验证，请使用主密码");
 }
 const {LoginExport}=ChromeUtils.importESModule("resource://gre/modules/LoginExport.sys.mjs");
 await LoginExport.exportAsCSV(f);tell("已导出明文密码，请妥善保存");
});
function qr(id){
 const q=ChromeUtils.importESModule("moz-src:///third_party/js/qrcode/qrcode.mjs").default(0,"M");
 q.addData("serein3:"+id);q.make();
 const canvas=$("pairQR"),n=q.getModuleCount(),scale=6;
 canvas.width=canvas.height=(n+8)*scale;
 const ctx=canvas.getContext("2d");
 ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.fillStyle="#000";
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(q.isDark(y,x))ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);
}
bind($("saveQR"),async()=>{
 const f=await pick(true,"png","保存设备公钥二维码");if(!f)return;
 await IOUtils.write(f,Uint8Array.fromBase64($("pairQR").toDataURL().split(",")[1]),{noOverwrite:true});
});
bind($("loadQR"),async()=>{
 const f=await pick(false,"png","打开设备二维码");if(!f)return;
 const b=await IOUtils.read(f);
 if(b.length<24||b.length>4000000||new DataView(b.buffer).getUint32(0)!==0x89504e47)throw Error("需要 PNG 图片");
 const view=new DataView(b.buffer);
 if(view.getUint32(16)>2048||view.getUint32(20)>2048)throw Error("图片尺寸过大");
 const img=await createImageBitmap(new Blob([b],{type:"image/png"}));
 const c=document.createElement("canvas");c.width=img.width;c.height=img.height;
 const ctx=c.getContext("2d");ctx.drawImage(img,0,0);img.close();
 const {jsQR}=ChromeUtils.importESModule("resource:///modules/DecodeQR.sys.mjs");
 const code=jsQR(ctx.getImageData(0,0,c.width,c.height).data,c.width,c.height);
 if(!/^serein3:[\w-]{43}$/.test(code?.data))throw Error("无效的设备二维码");
 $("peerKey").value=code.data.slice(8);tell("请核对公钥后手动添加");
});
window.refreshDevices=async()=>{
 const state=confidential?null:await vault.state(),mode=vault.mode();
 $("peerList").replaceChildren();$("targetPeer").replaceChildren();
 for(const p of state?.peers||[]){
   const label=p.name+" · "+p.id;
   row("peerList",[label,p.last?"最近接收 "+new Date(p.last).toLocaleString():"未接收"],"撤销",async()=>{
     ordinary();if(confirm("撤销对 "+p.name+" 的信任？")){await vault.revoke(p.id);await window.refreshDevices()}
   });
   makeNode($("targetPeer"),"option",p.name+" · "+p.id.slice(0,8)).value=p.id;
 }
 deviceCount=state?.peers.length||0;
 $("myID").textContent=state?.id||(confidential?"隐私窗口不使用同步密钥":"尚未建立身份");
 for(const id of ["copyID","saveQR","pairQR"])$(id).hidden=!state;
 $("identity").textContent=state?"轮换身份密钥":"创建设备身份";
 if(state)qr(state.id);
 $("syncMode").value=mode;$("syncURL").value=prefs.getStringPref("serein.syncURL","");
 $("syncURL").hidden=mode!==2;
 $("syncState").textContent=confidential?"隐私窗口禁止同步":mode?("已信任 "+deviceCount+" 台设备 · "+(deviceCount?"无自动发送":"请先配对")):"仅本机 · 未开启任何传输";
 $("exchange").hidden=confidential||!mode||!deviceCount;
 $("direct").hidden=mode!==1;
 $("push").textContent=mode===2?"上传加密快照":"导出设备密文";
 $("pull").textContent=mode===2?"接收加密快照":"导入设备密文";
};
bind($("identity"),async()=>{
 ordinary();const rotate=!!await vault.state();
 if(rotate&&!confirm("清空信任并替换本机身份？旧密钥对应的设备消息将无法解密。"))return;
 await vault.create(rotate);await window.refreshDevices();
});
bind($("copyID"),()=>{
 ordinary();Components.classes["@mozilla.org/widget/clipboardhelper;1"].getService(Components.interfaces.nsIClipboardHelper).copyString($("myID").textContent);tell("已复制设备公钥");
});
bind($("trust"),async()=>{
 ordinary();const id=$("peerKey").value.trim();
 if(!confirm("已通过可信渠道核对以下完整公钥？\n"+id))return;
 await vault.trust(id,$("peerName").value.trim());$("peerName").value=$("peerKey").value="";await window.refreshDevices();
});
$("syncMode").onchange=()=>{$("syncURL").hidden=$("syncMode").value!=="2";$("exchange").hidden=true;window.closePeer()};
bind($("syncApply"),async()=>{
 ordinary();window.closePeer();vault.setMode(Number($("syncMode").value),$("syncURL").value);await window.refreshDevices();
});
async function packet(id,mode){
 ordinary();
 const kinds=selected("sendTypes");
 if(!confirm("向 "+id+" 发送 "+kinds.map(k=>names[k]).join("、")+"？\n"+(mode===2?prefs.getStringPref("serein.syncURL",""):"仅所选设备可读取。")))return;
 return vault.send(id,mode,await ownership.collect(kinds,chromeWin),true);
}
async function receive(id,mode,body){
 ordinary();const pending=await vault.receive(id,mode,body,true);
 if(confirmData(pending.data)){
   const n=await pending.commit();syncRules();tell("合并完成，新增 "+n+" 条记录");
 }
}
bind($("push"),async()=>{
 const mode=vault.mode(),id=$("targetPeer").value;
 const f=mode===1?await pick(true,"box","发送给可信设备"):null;
 if(mode===1&&!f)return;
 const data=await packet(id,mode);if(!data)return;
 if(mode===1)await write(f,JSON.stringify(data));tell("加密快照已写入");
});
bind($("pull"),async()=>{
 const mode=vault.mode(),id=$("targetPeer").value;
 const f=mode===1?await pick(false,"box","接收设备密文"):null;
 if(mode===1&&!f)return;
 await receive(id,mode,f?await IOUtils.readJSON(f):null);
});
// One manually negotiated LAN channel. No STUN or TURN. Only authenticated boxes travel over it.
let pc,dc,timer,peer;
window.closePeer=()=>{
 clearTimeout(timer);dc?.close();pc?.close();pc=dc=null;
 $("signalIn").value=$("signalOut").value="";$("directSend").hidden=$("disconnect").hidden=true;
 $("linkState").textContent="未连接";
};
function attach(channel){
 dc=channel;let buffer="";
 channel.onopen=()=>{$("directSend").hidden=false;$("linkState").textContent="数据通道已连接，接收时验证发送方"};
 channel.onclose=()=>{if(dc===channel)window.closePeer()};
 channel.onmessage=async e=>{
   if(channel!==dc)return;
   try{
     if(typeof e.data!=="string"||buffer.length+e.data.length>17000000)throw Error("数据超限");
     if(e.data!=="END"){buffer+=e.data;return}
     const body=JSON.parse(buffer),id=peer;window.closePeer();await receive(id,1,body);
   }catch(err){window.closePeer();tell(err.message)}
 };
}
async function negotiate(kind){
 ordinary();
 if(vault.mode()!==1||!$("targetPeer").value||typeof RTCPeerConnection!=="function")throw Error("请先启用直连和 WebRTC");
 const remote=$("signalIn").value.trim();
 if(remote.length>50000)throw Error("连接信息过长");
 if(kind==="finish"){
   if(!pc||pc.signalingState!=="have-local-offer")throw Error("请先生成邀请");
   await pc.setRemoteDescription({type:"answer",sdp:JSON.parse(remote).sdp});return;
 }
 window.closePeer();peer=$("targetPeer").value;
 const conn=pc=new RTCPeerConnection({iceServers:[]});
 timer=setTimeout(()=>window.closePeer(),180000);$("disconnect").hidden=false;
 if(kind==="offer")attach(conn.createDataChannel("Serein"));
 else{
   conn.ondatachannel=e=>attach(e.channel);
   await conn.setRemoteDescription({type:"offer",sdp:JSON.parse(remote).sdp});
 }
 await conn.setLocalDescription(await (kind==="offer"?conn.createOffer():conn.createAnswer()));
 for(let i=0;i<60&&conn.iceGatheringState!=="complete";i++)await new Promise(r=>setTimeout(r,100));
 if(pc!==conn)return;
 $("signalOut").value=JSON.stringify(conn.localDescription.toJSON());
 $("linkState").textContent="请在三分钟内交换连接信息";
}
for(const k of ["offer","answer","finish"])bind($(k),()=>negotiate(k));
bind($("disconnect"),window.closePeer);
$("targetPeer").onchange=window.closePeer;
bind($("directSend"),async()=>{
 const channel=dc,encrypted=await packet(peer,1);if(!encrypted)return;
 const msg=JSON.stringify(encrypted);
 for(let i=0;i<msg.length;i+=16000){
   while(channel.readyState==="open"&&channel.bufferedAmount>256000)await new Promise(r=>setTimeout(r,50));
   channel.send(msg.slice(i,i+16000));
 }
 channel.send("END");$("directSend").hidden=true;tell("已提交给数据通道，接收端仍需确认");
});
window.addEventListener("pagehide",window.closePeer);
const go=()=>{const key=location.hash.slice(1);if(Object.hasOwn(pages,key)||["home","shield"].includes(key))tab(key).catch(e=>tell(e.message))};
window.addEventListener("hashchange",go);go();update();
}
