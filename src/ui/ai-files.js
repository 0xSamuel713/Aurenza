// SPDX-License-Identifier: MPL-2.0
"use strict";
const picker=async(title,filter,save=false)=>{
 const fp=Components.classes["@mozilla.org/filepicker;1"].createInstance(Components.interfaces.nsIFilePicker);
 fp.init(window.browsingContext,title,save?fp.modeSave:fp.modeOpen);
 fp.appendFilter(title,filter);if(save)fp.defaultString="Aurenza-AI.json";
 const result=await new Promise(r=>fp.open(r));
 if(result===fp.returnCancel)return null;
 if(save&&fp.file.exists())throw Error("请选择新文件，避免覆盖已有文件");
 return fp.file;
};
function office(file,ext){
 const z=Components.classes["@mozilla.org/libjar/zip-reader;1"].createInstance(Components.interfaces.nsIZipReader);
 z.open(file);
 try{
   const entries=z.findEntries(null),names=[];
   let total=0,count=0;
   while(entries.hasMore()){
     if(++count>4096)throw Error("压缩包条目过多");
     const key=entries.getNext();
     if(!/^(word\/document|ppt\/slides\/slide\d+|xl\/sharedStrings|xl\/worksheets\/sheet\d+)\.xml$/.test(key))continue;
     total+=z.getEntry(key).realSize;
     if(total>4194304||names.length>100)throw Error("展开的文档超过 4 MiB 或 100 个部件");
     names.push(key);
   }
   const rows=[],strings=[];
   for(const name of names.sort((a,b)=>a.localeCompare(b,"en",{numeric:true}))){
     const stream=z.getInputStream(name);
     const bin=Components.classes["@mozilla.org/binaryinputstream;1"].createInstance(Components.interfaces.nsIBinaryInputStream);
     bin.setInputStream(stream);
     const xml=new TextDecoder("utf-8",{fatal:true}).decode(Uint8Array.from(bin.readByteArray(z.getEntry(name).realSize)));
     bin.close();
     if(/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml))throw Error("拒绝带外部实体的文档");
     const doc=new DOMParser().parseFromString(xml,"application/xml");
     const nodes=(el,tag)=>Array.from(el.getElementsByTagNameNS("*",tag));
     if(nodes(doc,"parsererror").length)throw Error("文档解析失败");
     if(name==="xl/sharedStrings.xml"){for(const node of nodes(doc,"si"))strings.push(node.textContent);continue}
     rows.push("["+name+"]");
     if(ext==="xlsx"){
       for(const row of nodes(doc,"row"))rows.push(nodes(row,"c").map(c=>{
          const value=nodes(c,"v")[0]?.textContent||nodes(c,"t")[0]?.textContent||"";
          return c.getAttribute("t")==="s"?strings[Number(value)]||"":value;
       }).join(" | "));
     }else for(const p of nodes(doc,"p"))rows.push(nodes(p,"t").map(x=>x.textContent).join(""));
   }
   return rows.join("\n");
 }finally{z.close()}
}
async function attachment(file){
 if(!/^[A-Za-z]:[\\/]/.test(file.path))throw Error("请从本机磁盘添加文件");
 if(file.fileSize>8388608||!file.isFile())throw Error("单文件上限 8 MiB");
 const ext=file.leafName.toLowerCase().split(".").pop();
 if(["png","jpg","jpeg","webp"].includes(ext)){
   if(file.fileSize>2097152)throw Error("图片上限 2 MiB");
   const data=await IOUtils.read(file.path);
   const sig=data.slice(0,12);
   const type=sig[0]===137&&sig[1]===80?"image/png":sig[0]===255&&sig[1]===216?"image/jpeg":
    String.fromCharCode(...sig.slice(8,12))==="WEBP"?"image/webp":"";
   if(!type)throw Error("图片格式无法识别");
   return {image:true,type,data:data.toBase64(),title:file.leafName};
 }
 const body=["txt","md","csv","vtt","srt"].includes(ext)?await IOUtils.readUTF8(file.path):
    ["docx","pptx","xlsx"].includes(ext)?office(file,ext):"";
 if(!body.trim())throw Error("未提取到文本。PDF 请在浏览器中打开，再从侧边栏添加。");
 return {kind:"file",title:file.leafName,body:body.slice(0,64000),truncated:body.length>64000,category:ext.toUpperCase()};
}
