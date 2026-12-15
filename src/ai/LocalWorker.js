// SPDX-License-Identifier: MPL-2.0
// Bundled with the same Local.sys.mjs functions used by the browser.
self.onmessage=({data:{action,sources,query}})=>{
 try{
   const value=action==="retrieve"?retrieve(sources,query,5):extract(sources,query);
   self.postMessage({value});
 }catch(e){self.postMessage({error:e.message||"本机检索失败"})}
};
