// SPDX-License-Identifier: MPL-2.0
"use strict";
{
 const path=PathUtils.join(PathUtils.profileDir,"serein-cover.jpg"),max=4*1024*1024;
 const topic="serein-cover-updated";
 let turn=0;
 function dimensions(bytes){
   const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
   if(bytes.length>=33&&view.getUint32(0)===0x89504e47&&view.getUint32(4)===0x0d0a1a0a&&
      view.getUint32(8)===13&&view.getUint32(12)===0x49484452)
     return [view.getUint32(16),view.getUint32(20),"image/png"];
   if(bytes[0]===255&&bytes[1]===216){
     let i=2;
     while(i+9<bytes.length&&bytes[i++]===255){
       while(bytes[i]===255)i++;
       if(i+8>=bytes.length)break;
       const marker=bytes[i++],length=view.getUint16(i);
       if(length<2||length+i>bytes.length||marker===218||marker===217)break;
       if([192,193,194].includes(marker)&&length>=8)
         return [view.getUint16(i+5),view.getUint16(i+3),"image/jpeg"];
       i+=length;
     }
   }
   throw Error("请选择有效的 PNG 或 JPEG");
 }
 async function decode(bytes){
   if(bytes.length>max)throw Error("图片大小不能超过 4 MiB");
   const [width,height,type]=dimensions(bytes);
   if(!width||!height||width*height>16000000||Math.max(width,height)>8192)
     throw Error("最多 1600 万像素，单边不超过 8192 像素");
   return createImageBitmap(new Blob([bytes],{type}));
 }
 async function show(){
   const id=++turn,canvas=$("cover");
   const exists=await IOUtils.exists(path);
   if(id!==turn)return;
   $("removeCover").hidden=!exists;
   canvas.hidden=true;canvas.width=1;canvas.height=1;
   if(!exists)return;
   const bitmap=await decode(await IOUtils.read(path,{maxBytes:max+1}));
   try{
     if(id!==turn)return;
     canvas.width=bitmap.width;canvas.height=bitmap.height;
     canvas.getContext("2d").drawImage(bitmap,0,0);
     canvas.hidden=false;
   }finally{bitmap.close()}
 }
 async function save(bytes){
   if(privateHome)throw Error("请在普通窗口更换背景");
   const bitmap=await decode(bytes);
   try{
     // Save pixels only. Do not retain the source path, filename or EXIF.
     const canvas=document.createElement("canvas"),scale=Math.min(1,1920/bitmap.width,1080/bitmap.height);
     canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
     const ctx=canvas.getContext("2d");
     ctx.fillStyle="#103f3b";ctx.fillRect(0,0,canvas.width,canvas.height);
     ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
     const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.88));
     if(!blob||blob.size>max||blob.type!=="image/jpeg")throw Error("无法保存图片");
     await IOUtils.write(path,new Uint8Array(await blob.arrayBuffer()),{tmpPath:path+".tmp",flush:true});
   }finally{bitmap.close()}
   Services.obs.notifyObservers(null,topic);
 }
 if(!privateHome){
   $("coverActions").hidden=false;
   const refresh=()=>show().catch(()=>tell("背景读取失败，可恢复默认后重新选择"));
   Services.obs.addObserver(refresh,topic);
   window.addEventListener("unload",()=>Services.obs.removeObserver(refresh,topic),{once:true});
   refresh();
   window.saveCover=save;
   bind($("chooseCover"),async()=>{
     const fp=Components.classes["@mozilla.org/filepicker;1"].createInstance(Components.interfaces.nsIFilePicker);
     fp.init(window.browsingContext,"选择本机背景图 · 最多 4 MiB",fp.modeOpen);
     fp.appendFilter("PNG / JPEG","*.png;*.jpg;*.jpeg");
     if(await new Promise(resolve=>fp.open(resolve))!==fp.returnOK)return;
     if(!/^[A-Za-z]:[\\/]/.test(fp.file.path))throw Error("请选择本地磁盘中的图片");
     await save(await IOUtils.read(fp.file.path,{maxBytes:max+1}));
     tell("背景副本已保存到本地资料，离线备份将包含此图");
   });
   bind($("removeCover"),async()=>{
     await IOUtils.remove(path,{ignoreAbsent:true});
     Services.obs.notifyObservers(null,topic);
     tell("已删除本地背景副本");
   });
 }
}
