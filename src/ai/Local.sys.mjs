// SPDX-License-Identifier: MPL-2.0
// Sparse, on-device TF-IDF. Index only explicitly selected sources.
const words=t=>t.toLowerCase().match(/[\p{Script=Han}]|[\p{L}&&\P{Script=Han}]+|\d+/gv)||[];
function counts(text){
 const v=new Map(),tokens=words(text);
 for(let i=0;i<tokens.length;i++){
   const t=tokens[i];
   if(t.length>90)continue;
   v.set(t,(v.get(t)||0)+1);
   if(i&&/^\p{Script=Han}$/u.test(t)){
     const pair=tokens[i-1]+t;v.set(pair,(v.get(pair)||0)+1);
   }
 }
 return v;
}
function* fragments(sources){
 for(const [index,s] of sources.entries()){
   let page="",part=0;
   for(const line of s.body.split(/(?<=[。！？.!?])\s*|\n+/u)){
     const hit=line.match(/^\[第 \d+ 页\]/);if(hit)page=hit[0];
     for(let start=0;start<line.length;start+=480){
       const text=line.slice(start,start+480).trim();
       if(text)yield {index,part:part++,text,page};
     }
   }
 }
}
export function retrieve(sources,query="",limit=5){
 // Keep only the best matches, not all document vectors. Reserve document
 // frequencies for query terms even when the vocabulary limit is reached.
 const q=counts(query),search=q.size>0,freq=new Map(),best=[];
 let total=0;
 for(const {text} of fragments(sources)){
   total++;
   for(const t of counts(text).keys()){
     if(freq.size<65536||q.has(t)||freq.has(t))freq.set(t,(freq.get(t)||0)+1);
   }
 }
 const idf=t=>1+Math.log((total+1)/((freq.get(t)||1)+1));
 for(const row of fragments(sources)){
   let norm=0,score=0;
   for(const [k,n] of counts(row.text)){
     const x=(1+Math.log(n))*idf(k);
     norm+=x*x;score+=x*(search?(q.get(k)||0)*idf(k):Math.log(1+(freq.get(k)||1)));
   }
   score/=Math.sqrt(norm||1);
   if(score>0&&(best.length<limit||score>best.at(-1).score)){
     best.push({row,score});best.sort((a,b)=>b.score-a.score);
     if(best.length>limit)best.pop();
   }
 }
 return best.map(hit=>hit.row);
}
export function extract(sources,query){
 if(!sources.length)throw Error("请先添加网页、文件或知识条目。本机摘录不调用生成模型。");
 const sections=sources.map((s,i)=>{
   const rows=retrieve([s],query,4).sort((a,b)=>a.part-b.part);
   return "["+(i+1)+"] "+s.title+"\n"+(rows.map(r=>(r.page&&!r.text.startsWith(r.page)?r.page+" ":"")+r.text).join("\n")||"未找到相关原文。");
 });
 return sections.join("\n\n");
}
export function redact(text){
 return text.replace(/\b(?:sk-[\w-]{12,}|AIza[\w-]{24,}|gh[pousr]_[a-zA-Z0-9]{16,})\b/g,"[已隐去凭据]")
   .replace(/\b(?:Bearer|Basic)\s+[a-z0-9._=+\/-]{8,}/gi,"[已隐去凭据]")
   .replace(/(?:0x)?\b[a-f0-9]{64}\b/gi,"[已隐去密钥]")
   .replace(/(?:password|passphrase|secret|api[_ -]?key|密码|助记词|私钥)\s*[:=：]\s*[^\n]+/gi,"[已隐去敏感字段]");
}
