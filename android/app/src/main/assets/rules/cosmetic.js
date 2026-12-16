// SPDX-License-Identifier: MPL-2.0
// Receive inert, validated selectors only. No page text or DOM data leaves this frame.
if(document.contentType==="text/html"){
  browser.runtime.sendMessage("selectors").then(list=>{
    if(!Array.isArray(list)||!list.length)return;
    const style=document.createElement("style");
    for(let i=0;i<list.length;i+=128)
      style.textContent+=":is("+list.slice(i,i+128).join(",")+"){display:none!important}\n";
    (document.head||document.documentElement)?.append(style);
  }).catch(()=>{});
}
