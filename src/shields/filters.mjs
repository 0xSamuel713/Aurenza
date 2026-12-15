// SPDX-License-Identifier: MPL-2.0
// Static matcher library only. No Ghostery remote services, extension or injected resources.
import {FiltersEngine, NetworkFilter, Request} from "@ghostery/adblocker";
export {FiltersEngine,Request};
const config={integrityCheck:true,loadCosmeticFilters:false,loadCSPFilters:false,
  enableHtmlFiltering:false,enableOptimizations:true,enableInMemoryCache:true};
const names={easylist:"EasyList",easyprivacy:"EasyPrivacy",base:"AdGuard Base filter",
  protection:"AdGuard Tracking Protection filter",fanboy:"Fanboy's Annoyance List",chinese:"EasyList China"};
const limits={easylist:30000,easyprivacy:25000,base:25000,protection:4000,lowe:2000,fanboy:300,chinese:500};
const host=/^(?=.{1,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)*[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;
export function validSelector(css) {
  // No URLs, styles, scriptlets, attribute values or pseudo classes accepting arbitrary parameters.
  return css.length<=400 && /^(?:[.#]?[\p{L}_][\p{L}\p{N}_-]*(?::nth-of-type\([1-9]\d{0,4}\))?)(?:[ >]+[.#]?[\p{L}_][\p{L}\p{N}_-]*(?::nth-of-type\([1-9]\d{0,4}\))?){0,15}$/u.test(css)
    && !/^(?:html|body|head|main|video|audio|form|input)$/i.test(css);
}
// Only normalize an unambiguous hostname. Leave selectors and comments in UTF-8.
// Network patterns remain ASCII, so Unicode paths need URL percent-encoding.
function hostASCII(domain) {
  if(!/[^\x00-\x7f]/.test(domain))return domain;
  if(!/^[\p{L}\p{N}.-]+$/u.test(domain))throw Error();
  const name=new URL("https://"+domain+"/").hostname;
  if(!host.test(name)||!name.includes("xn--"))throw Error();
  return name;
}
function internationalRule(text){
  const cosmetic=/^([^#]*)(##|#@#)(.*)$/.exec(text);
  if(cosmetic)return cosmetic[1].split(",").map(hostASCII).join(",")+cosmetic[2]+cosmetic[3];
  const line=text.replace(/^(@@)?\|\|([^/^$]+)/,(_,ex,name)=>(ex||"")+"||"+hostASCII(name));
  if(/[^\x00-\x7f]/.test(line))throw Error();
  return line;
}
export function compile(text,id="user") {
  const strict=id==="user", header=text.slice(0,2500);
  if(text.includes("\0") || text.includes("\ufffd") || /<(?:html|!doctype)\b/i.test(header)) throw Error("无效的列表内容");
  if(names[id]&&!header.includes("! Title: "+names[id]))throw Error("列表标题不匹配");
  if(id==="lowe"&&!header.includes("Peter Lowe"))throw Error("缺少来源信息");
  const seen=new Set(), rules=[],popups=[],elements=[];
  let n=0,ignored=0,duplicates=0;
  function invalid(){ if(strict)throw Error("第 "+n+" 行无效或不受支持，未保存"); ignored++; }
  for(let line of text.split("\n")){
    n++; line=line.trim();
    if(!line||line.startsWith('!')||line.startsWith('[')||line.startsWith('# '))continue;
    if(strict&&/[^\x00-\x7f]/.test(line)){
      try{line=internationalRule(line)}catch{invalid();continue}
    }
    const hosts=/^(?:127\.0\.0\.1|0\.0\.0\.0)\s+([\w.-]+)(?:\s+#.*)?$/.exec(line);
    if(hosts&&host.test(hosts[1])&&hosts[1].includes('.'))line='||'+hosts[1]+'^';
    if(seen.has(line)){duplicates++;continue}
    seen.add(line);
    if(line.length>650){invalid();continue}
    const c=/^([a-z0-9.,-]*)(##|#@#)(.+)$/i.exec(line);
    if(c){
      if(!validSelector(c[3])||(!c[1]&&(strict||!/^([.#])/.test(c[3])))){invalid();continue}
      const domains=c[1]?c[1].toLowerCase().split(','):['*'];
      if(domains.length>30||domains.some(h=>h!=='*'&&!host.test(h))){invalid();continue}
      for(const h of domains)elements.push([h,c[3],c[2]==='#@#']);
      continue;
    }
    // Restrict remotely sourced rules to bounded network patterns and inert modifiers.
    const pattern=line.replace(/^@@/,'').split('$')[0];
    const parts=line.split('$'),opts=parts[1]?.split(',')||[];
    const popup=opts.includes("popup");
    if(popup){
      if(parts.length!==2||opts.some(x=>! /^(?:popup|third-party|first-party|1p|3p|match-case|important|domain=[~a-z0-9.|_-]+)$/i.test(x))){invalid();continue}
      // A separate document index is consulted only for new opener windows.
      line=parts[0]+'$'+opts.map(x=>x==="popup"?"document":x).join(',');
    }
    if(!pattern || /#|\s/.test(line) || /^\/.*\/$/.test(pattern) ||
       (pattern.match(/\*/g)||[]).length>3 || /^(?:\*+|\|+)$/.test(pattern) ||
       (line.includes('$')&&!line.slice(line.indexOf('$')+1).split(',').every(
         x=>/^(?:~?(?:third-party|first-party|1p|3p|script|stylesheet|image|media|subdocument|frame|object|font|xhr|xmlhttprequest|ping|other|websocket|document)|match-case|important|badfilter|domain=[~a-z0-9.|_-]+)$/i.test(x))) ||
       (strict && !/^(?:\|\|[a-z0-9][\w.-]*(?:\^|\/)|\|https?:\/\/|\/[\w-])/i.test(pattern)) ||
       !NetworkFilter.parse(line)) {invalid();continue}
    (popup?popups:rules).push(line);
  }
  const engine=FiltersEngine.parse(rules.join('\n'),config);
  const popupEngine=popups.length?FiltersEngine.parse(popups.join('\n'),config):null;
  const popupCount=popupEngine?.getFilters().networkFilters.length||0;
  const count=engine.getFilters().networkFilters.length+popupCount;
  if(count<(limits[id]??0) || (!strict&&!elements.length&&!count))throw Error("有效规则过少，保留旧版");
  return {binary:engine.serialize(),popup:popupEngine?.serialize()||null,popupCount,elements,count,ignored,duplicates,
    version:header.match(/^!\s*Version:\s*([.\d]+)/m)?.[1]??header.match(/last updated:\s*([^\r\n]+)/)?.[1]??"本机"};
}
