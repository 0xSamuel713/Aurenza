// SPDX-License-Identifier: MPL-2.0
const excluded="script,style,noscript,svg,iframe,object,embed,form,input,textarea,option,button,select,[contenteditable],[hidden],[aria-hidden=true],[inert],[autocomplete],[role=textbox]";
function safe(el){
 return el&&!el.closest(excluded)&&el.checkVisibility({visibilityProperty:true,opacityProperty:true});
}
export class SereinAIChild extends JSWindowActorChild {
 async receiveMessage({name,data}){
   const d=this.document,w=this.contentWindow,ctx=this.browsingContext;
   if(name!=="Read"||ctx!==ctx.top||ctx.usePrivateBrowsing||ctx.originAttributes?.privateBrowsingId||
     !["https:","http:","file:"].includes(d.location.protocol)||w!==w.top)return null;
   let body="",truncated=false;
   function add(s){
     if(!s)return;
     if(body.length+s.length>64000)truncated=true;
     body+=(s+"\n").slice(0,64000-body.length);
   }
   if(data===5){
     if(d.contentType!=="application/pdf"||d.nodePrincipal.originNoSuffix!=="resource://pdf.js")return null;
     // Only use the built-in PDF viewer. Read actual text items, never OCR guesses.
     const pdf=w.wrappedJSObject.PDFViewerApplication?.pdfDocument;
     if(!pdf)return null;
     for(let i=1;i<=Math.min(pdf.numPages,100)&&body.length<64000;i++){
       const p=Cu.waiveXrays(await pdf.getPage(i));
       const content=Cu.waiveXrays(await p.getTextContent());
       add("[第 "+i+" 页] "+Array.from(content.items,x=>x.str||"").join(" ").trim());
     }
     if(pdf.numPages>100||body.length>=64000)truncated=true;
   }else{
     if(d.location.protocol==="file:"||!d.body||d.contentType!=="text/html")return null;
     if(data===2){
       const s=w.getSelection();if(!s||s.isCollapsed||s.rangeCount!==1)return null;
       const range=s.getRangeAt(0),node=range.commonAncestorContainer,root=node.nodeType===1?node:node.parentElement;
       if(!safe(root)||Array.from(root.querySelectorAll(excluded)).some(el=>range.intersectsNode(el)))return null;
       add(s.toString());
     }else if(data===3){
       for(const table of d.querySelectorAll("table")){
         if(!safe(table))continue;
         for(const row of table.rows){
           if(body.length>=64000)break;
           add(Array.from(row.cells,c=>safe(c)&&!c.querySelector(excluded)?c.innerText.trim():"").join(" | "));
         }
       }
     }else if(data===4){
       for(const video of d.querySelectorAll("video,audio")){
         if(video.mediaKeys)continue;
         const track=Array.from(video.textTracks).find(t=>["subtitles","captions"].includes(t.kind)&&t.cues?.length);
         if(!track)continue;
         for(const cue of track.cues){
           if(body.length>=64000)break;
           if(typeof cue.text==="string")add("["+Math.floor(cue.startTime)+"s] "+cue.text);
         }
         break;
       }
       if(!body&&/(^|\.)youtube\.com$/.test(d.location.hostname))
         for(const el of d.querySelectorAll("ytd-transcript-segment-renderer,transcript-segment-view-model"))if(safe(el))add(el.innerText);
     }else if(data===1){
       const walk=d.createTreeWalker(d.querySelector("article,main")||d.body,w.NodeFilter.SHOW_TEXT);
       let count=0;
       while(walk.nextNode()&&body.length<64000&&++count<=24000){
         const node=walk.currentNode,t=node.data.trim();
         if(t&&safe(node.parentElement))add(t);
       }
       truncated||=count>=24000;
     }else return null;
   }
   if(!body.trim()||data===5&&!body.replace(/\[第 \d+ 页\]/g,"").trim())return null;
   return {body:body.trim(),title:d.title.slice(0,150),truncated:truncated||body.length>=64000};
 }
}
