// SPDX-License-Identifier: MPL-2.0
import {PlayerStream} from "resource:///modules/VideoData.sys.mjs";
import {api_video} from "resource:///modules/Rush.sys.mjs";
import {Privacy} from "resource:///modules/Privacy.sys.mjs";
const hosts=new Set(["youtube.com","www.youtube.com","m.youtube.com","www.youtube-nocookie.com"]);
const hooked=new WeakSet();
export function adEndpoint(uri){
  return uri.schemeIs("https")&&hosts.has(uri.asciiHost)&&
    /^\/(?:pagead\/|youtubei\/v1\/player\/ad_break(?:[/?]|$)|api\/stats\/ads(?:[/?]|$))/.test(uri.pathQueryRef);
}
export function enabled(settings){
  return !!api_video(settings.mode,0,settings.features,0,settings.enabled);
}
export function examine(ch,shield){
  const url=ch.URI,host=url.asciiHost;
  if(!url.schemeIs("https")||(!hosts.has(host)&&host!=="youtubei.googleapis.com")||
     ch.responseStatus!==200||hooked.has(ch))return;
  const info=ch.loadInfo,ctx=info.browsingContext;
  if(!ctx?.isContent)return;
  const t=info.externalContentPolicyType,c=Ci.nsIContentPolicy;
  const doc=t===c.TYPE_DOCUMENT||t===c.TYPE_SUBDOCUMENT;
  const page=doc&&ctx===ctx.top?url:ctx.top.currentWindowGlobal?.documentURI;
  if(!page?.schemeIs("https"))return;
  const frame=doc?url:ctx.currentWindowGlobal?.documentURI;
  const embed=ctx!==ctx.top&&frame?.schemeIs("https")&&hosts.has(frame.asciiHost)&&
    /^\/embed\/[\w-]+(?:[/?#]|$)/.test(frame.pathQueryRef);
  if(!hosts.has(page.asciiHost)&&!embed)return;
  const site=page.asciiHost;
  const pvt=!!(ctx.top.usePrivateBrowsing||info.originAttributes?.privateBrowsingId);
  if(!enabled(shield.settings(site,pvt))||(embed&&!enabled(shield.settings(frame.asciiHost,pvt))))return;
  const path=url.filePath||url.pathQueryRef.split(/[?#]/)[0];
  if(doc){
    if(ch.contentType!=="text/html"||!/^\/(?:(?:watch|results|shorts)\/?|(?:embed|shorts|live)\/[\w-]+\/?|feed\/(?:trending|subscriptions))?$/.test(path))return;
  }else if(!/^\/youtubei\/v1\/(?:player|next|get_watch|browse|search|reel\/(?:reel_item_watch|reel_watch_sequence))$/.test(path)||
           !["application/json","text/json"].includes(ch.contentType))return;
  if(shield.user?.allow&&shield.lists.match(url.spec,page.prePath,doc?(ctx===ctx.top?"main_frame":"sub_frame"):"xmlhttprequest",shield.user)[0]===2)return;
  const record=!ctx.top.usePrivateBrowsing&&info.originAttributes?.privateBrowsingId===0&&Privacy.stats;
  const listener={
    QueryInterface:ChromeUtils.generateQI(["nsIStreamListener","nsIRequestObserver"]),
    onStartRequest(req){
      // Gecko normally delegates decoding to the content process. Tell the
      // downstream listener to expect decoded bytes, then enable the native
      // parent decoder before the network stack starts delivering chunks.
      const encoded=req.QueryInterface(Ci.nsIEncodedChannel);
      if(!encoded.applyConversion||!encoded.contentEncodings){
        if(!encoded.applyConversion&&encoded.contentEncodings)stream.done=true;
        this.original.onStartRequest(req);return;
      }
      encoded.applyConversion=false;
      try{this.original.onStartRequest(req)}
      finally{encoded.applyConversion=true}
    },
    onDataAvailable(req,input,offset,count){
      if(stream.done){this.original.onDataAvailable(req,input,offset,count);return}
      const bin=Cc["@mozilla.org/binaryinputstream;1"].createInstance(Ci.nsIBinaryInputStream);
      bin.setInputStream(input);
      stream.write(bin.readBytes(count));
    },
    onStopRequest(req,status){
      try{if(Components.isSuccessCode(status))stream.write("",true)}
      finally{this.original.onStopRequest(req,status)}
    }
  };
  let offset=0;
  const stream=new PlayerStream(doc,bytes=>{
    const data=Cc["@mozilla.org/io/string-input-stream;1"].createInstance(Ci.nsIStringInputStream);
    data.setByteStringData(bytes);
    listener.original.onDataAvailable(ch,data,offset,bytes.length);
    offset+=bytes.length;
  },({player,cards})=>{
    if(!record||!Privacy.stats)return;
    if(player)shield.stats.protection("playerResponses",site);
    if(cards)shield.stats.protection("adCards",site,cards);
  });
  listener.original=ch.QueryInterface(Ci.nsITraceableChannel).setNewListener(listener,true);
  hooked.add(ch);
}
