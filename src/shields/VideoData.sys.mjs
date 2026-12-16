// SPDX-License-Identifier: MPL-2.0
// Treat decoded response bytes as a binary string, never as executable JS.
// Only edit spans of validated JSON. Keep every unrelated byte and all offsets.
const MAX=3*1024*1024;
const assignment=/<script\b[^>]{0,512}>\s{0,32}(?:(?:(?:var|let|const)\s{1,16}|window\.)?ytInitial(?:PlayerResponse|ReelWatchSequenceResponse|Data)|window\[(["'])ytInitial(?:PlayerResponse|ReelWatchSequenceResponse|Data)\1\])\s{0,16}=/i;
const slots=new Map([["adPlacements","[]"],["adSlots","[]"],["playerAds","[]"],
  ["adBreakHeartbeatParams",'""'],["adBreakParams",'""']]);
function endString(s,i){
  while((i=s.indexOf('"',i+1))>=0){
    let k=i;while(k&&s[k-1]==="\\")k--;
    if((i-k)%2===0)return i+1;
  }
  return -1;
}
function endValue(s,i){
  if(s[i]==='"')return endString(s,i);
  if(s[i]!=="["&&s[i]!=="{")return -1;
  let depth=0;
  for(;i<s.length;i++){
    const c=s[i];
    if(c==='"'){i=endString(s,i)-1;if(i<0)return -1}
    else if(c==="{"||c==="[")depth++;
    else if((c==="]"||c==="}")&&!--depth)return i+1;
  }
  return -1;
}
function spaces(s,i){while(i<s.length&&/\s/.test(s[i]))i++;return i}
const playerKeys=new Set(["playerResponse","playerResponses","response","reelWatchEndpoint","raw_player_response",
  "reelWatchSequenceResponse","reelItemWatchResponse","entries","command","watchEndpoint","playerResponseWrapper"]);
const feedKeys=new Set(["contents","items","results","entries","content","continuationItems","continuationContents",
  "response","twoColumnSearchResultsRenderer","twoColumnBrowseResultsRenderer","singleColumnBrowseResultsRenderer",
  "twoColumnWatchNextResults","secondaryResults","primaryContents","secondaryContents","tabs","tabRenderer",
  "sectionListRenderer","itemSectionRenderer","richGridRenderer","richSectionRenderer","richItemRenderer",
  "shelfRenderer","richShelfRenderer","horizontalListRenderer","verticalListRenderer","compactVideoRenderer",
  "onResponseReceivedCommands","onResponseReceivedActions","onResponseReceivedEndpoints",
  "appendContinuationItemsAction","reloadContinuationItemsCommand","sectionListContinuation","itemSectionContinuation",
  "richGridContinuation","reelWatchSequenceResponse","reelWatchSequenceContinuation","reelShelfRenderer",
  "reelItemWatchResponse","singleColumnWatchNextResults","playlistPanelRenderer"]);
const cardArrays=new Set(["contents","items","results","entries","continuationItems"]);
const adTypes=["adSlotRenderer","displayAdRenderer","inFeedAdLayoutRenderer","promotedVideoRenderer",
  "promotedSparklesWebRenderer","promotedSparklesTextSearchRenderer","mastheadAdRenderer","promotedVideoPaidRenderer"];
function adCard(entry,container){
  if(!entry||typeof entry!=="object"||Array.isArray(entry))return false;
  if(entry.continuationItemRenderer||entry.continuationEndpoint||entry.command?.continuationCommand)return false;
  if(container==="entries"){
    const reel=entry.command?.reelWatchEndpoint||entry.reelWatchEndpoint;
    if(reel){
      // Never infer an ad merely from tracking parameters, titles or a sponsor label.
      return reel.isAd===true&&!!(reel.adClientParams||reel.adSlotRenderer);
    }
    if(entry.command?.watchEndpoint||entry.videoId)return false;
  }
  const card=entry.richItemRenderer?.content||entry.richSectionRenderer?.content||entry;
  if(card?.reelItemRenderer||card?.shortsLockupViewModel)return false;
  if(!card||typeof card!=="object"||card.continuationItemRenderer||card.videoRenderer||card.lockupViewModel||
      card.compactVideoRenderer||card.videoWithContextRenderer||card.playlistRenderer||card.channelRenderer)return false;
  if(adTypes.some(k=>card[k]&&typeof card[k]==="object"&&!Array.isArray(card[k])))return true;
  const ads=card.searchPyvRenderer?.ads;
  return Array.isArray(ads)&&ads.length>0&&ads.every(x=>x?.adSlotRenderer||x?.promotedVideoRenderer);
}
const mayContainAds=/"(?:adPlacements|adSlots|playerAds|adBreakHeartbeatParams|adBreakParams|adClientParams|adSlotRenderer|displayAdRenderer|inFeedAdLayoutRenderer|promotedVideoRenderer|promotedSparklesWebRenderer|promotedSparklesTextSearchRenderer|mastheadAdRenderer|promotedVideoPaidRenderer)"\s*:/;
// Produce spans against the original binary string. Never reserialize untrusted
// JSON into a script tag (escaping, number precision and offsets must survive).
function filterOne(raw,html,changed,encoded){
  if(raw.length>MAX)return raw;
  if(!mayContainAds.test(raw)&&!(html&&raw.includes("\\x22")))return raw;
  const mark=html?assignment.exec(raw):/^(?:\)\]\}'[^\n]*\n)?\s*(?=[{[])/.exec(raw);
  if(!mark)return raw;
  const from=spaces(raw,mark.index+mark[0].length);
  if(html&&raw[from]==="'")return mobileAssignment(raw,from,changed);
  const end=endValue(raw,from);
  if(end===-1||(!html&&raw.slice(end).trim()))return raw;
  if(html&&!/^\s*(?:;|<\/script\s*>)/i.test(raw.slice(end)))return raw;
  const root=JSON.parse(raw.slice(from,end));
  const edits=[];
  let cards=0,playerEdit=false;
  function visit(start,obj,depth,playerPath,feedPath,container){
    if(depth>32||!obj||typeof obj!=="object")return endValue(raw,start);
    const array=Array.isArray(obj),list=array&&feedPath&&cardArrays.has(container);
    const player=playerPath&&obj.playabilityStatus&&(obj.videoDetails?.videoId||obj.streamingData);
    let n=0,i=spaces(raw,start+1),first=-1,comma=-1,previous=-1;
    while(i<end&&raw[i]!=="}"&&raw[i]!=="]"){
      let name=n++;
      if(!array){
        const stop=endString(raw,i);
        if(stop<0)throw Error();
        name=raw.slice(i+1,stop-1);
        if(name.includes("\\"))name=JSON.parse(raw.slice(i,stop));
        i=spaces(raw,spaces(raw,stop)+1);
      }
      if(!Object.hasOwn(obj,name))throw Error();
      const value=obj[name],replacement=player&&slots.get(name);
      const remove=list&&adCard(value,container);
      if(remove){
        if(first===-1){first=i;previous=comma}
        cards++;
      }else if(first!==-1){
        // Remove a run of items together with the comma before the next item.
        edits.push([first,i,""]);first=-1;
      }
      const nextPlayer=playerPath&&(array||playerKeys.has(name));
      const nextFeed=feedPath&&(array||feedKeys.has(name));
      let finish;
      if(raw[i]==="["||raw[i]==="{"){
        finish=!remove&&(nextPlayer||nextFeed)?visit(i,value,depth+1,nextPlayer,nextFeed,name):endValue(raw,i);
      }else if(raw[i]==='"')finish=endString(raw,i);
      else{finish=i;while(finish<end&&!",}]".includes(raw[finish]))finish++}
      if(finish<=i||finish>end)throw Error();
      if(replacement&&raw[i]===replacement[0]&&value?.length&&
        ((replacement==="[]"&&Array.isArray(value))||(replacement==='""'&&typeof value==="string"))){
        edits.push([i,finish,replacement]);playerEdit=true;
      }
      i=spaces(raw,finish);
      if(raw[i]!==",")break;
      comma=i;i=spaces(raw,i+1);
    }
    if(first!==-1)edits.push([previous<0?first:previous,i,""]);
    if(raw[i]!== (array?"]":"}"))throw Error();
    return i+1;
  }
  if(visit(from,root,0,true,true,"")!==end||!edits.length)return raw;
  if(encoded)return encoded(edits,{player:playerEdit,cards});
  let out="",pos=0;
  for(const [i,j,value] of edits){
    if(i<pos||j-i<value.length)return raw;
    out+=raw.slice(pos,i)+value.padEnd(j-i," ");pos=j;
  }
  changed?.({player:playerEdit,cards});
  return out+raw.slice(pos);
}
// m.youtube.com also delivers single-quoted, hex-escaped JSON. Never evaluate
// script text. Only map validated edit boundaries back to the source bytes.
function mobileAssignment(raw,from,changed){
  const suffix=/'\s{0,32}(?:;|<\/script\s*>)/i.exec(raw.slice(from+1));
  if(!suffix)return raw;
  const body=raw.slice(from+1,from+1+suffix.index);
  if(!body.startsWith("\\x7b")||!/(?:adSlot|adPlacement|adBreak|adClientParams|playerAds|displayAd|promoted|inFeedAd|mastheadAd)/.test(body))return raw;
  const escape=/\\(?:x([\da-fA-F]{2})|([\\/'"])|(.?))|['\r\n]/g;
  const text=body.replace(escape,(_,hex,simple)=>{
    if(hex)return String.fromCharCode(parseInt(hex,16));
    if(simple)return simple;
    throw Error();
  });
  let result=raw;
  filterOne(text,false,null,(edits,event)=>{
    let src=0,decoded=0,last=0;
    function offset(n){
      while(decoded<n&&src<body.length){
        src+=body[src]!=="\\"?1:body[src+1]==="x"?4:2;
        decoded++;
      }
      if(decoded!==n||src>body.length)throw Error();
      return from+1+src;
    }
    let out="";
    for(const [i,j,value] of edits){
      const a=offset(i),b=offset(j);
      if(last>a||b-a<value.length)throw Error();
      out+=raw.slice(last,a)+value.padEnd(b-a," ");last=b;
    }
    result=out+raw.slice(last);
    changed?.(event);
  });
  return result;
}
export function filterPlayer(raw,html=false,changed){
  try{return filterOne(raw,html,changed)}catch{return raw}
}

// Bound buffering per script. Keep scanning after empty placeholders, invalid
// assignments and the first player. Count at most one player edit per response.
export class PlayerStream {
  constructor(html,emit,changed){this.html=html;this.emit=emit;this.changed=changed}
  pending="";
  found=false;
  done=false;
  processed=0;
  playerReported=false;
  rewrite(s){
    let event;
    const out=filterPlayer(s,this.html,info=>event=info);
    if(out.length!==s.length||!event){if(s)this.emit(s);return}
    this.emit(out);
    const player=event.player&&!this.playerReported;
    if(player)this.playerReported=true;
    if(player||event.cards)this.changed({player,cards:event.cards});
  }
  write(chunk,final=false){
    if(this.done){if(chunk)this.emit(chunk);return}
    let s=this.pending+chunk;this.pending="";
    if(!this.html){
      if(!final&&s.length<=MAX){this.pending=s;return}
      this.done=true;this.rewrite(s);return;
    }
    let look=this.found?Math.max(0,s.length-chunk.length-24):0;
    while(s){
      if(!this.found){
        const at=s.search(assignment);
        if(at<0){
          const n=final?s.length:Math.max(0,s.length-768);
          if(n)this.emit(s.slice(0,n));
          this.pending=s.slice(n);break;
        }
        if(at)this.emit(s.slice(0,at));
        s=s.slice(at);this.found=true;
      }
      const close=/<\/script\s{0,12}>/i.exec(s.slice(look));
      if(!close){
        if(!final&&s.length<=MAX)this.pending=s;
        else{this.done=true;this.emit(s)}
        return;
      }
      const stop=look+close.index+close[0].length;
      this.rewrite(s.slice(0,stop));
      this.found=false;s=s.slice(stop);look=0;
      if(++this.processed>=12){this.done=true;if(s)this.emit(s);return}
    }
    if(final)this.done=true;
  }
}
