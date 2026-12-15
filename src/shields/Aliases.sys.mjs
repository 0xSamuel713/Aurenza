// SPDX-License-Identifier: MPL-2.0
// Never issue fresh DNS lookups. Cache-only results affect subsequent requests.
const cache=new Map();
export function canonical(host,site,attrs){
  const key=JSON.stringify([site,attrs.partitionKey,attrs.firstPartyDomain,attrs.userContextId,host]);
  let entry=cache.get(key);
  if(entry&&entry.until>Date.now())return entry.name;
  if(cache.size>=1024)cache.delete(cache.keys().next().value);
  entry={until:Date.now()+60000,name:null};
  cache.set(key,entry);
  try{
    Services.dns.asyncResolve(host,Ci.nsIDNSService.RESOLVE_TYPE_DEFAULT,
      Ci.nsIDNSService.RESOLVE_OFFLINE|Ci.nsIDNSService.RESOLVE_CANONICAL_NAME,null,{
        onLookupComplete(request,record,status){
          if(!Components.isSuccessCode(status))return;
          try {
            const name=record.QueryInterface(Ci.nsIDNSAddrRecord).canonicalName?.toLowerCase().replace(/\.$/,"");
            if(name!==host&&/^[a-z0-9.-]+$/.test(name))entry.name=name;
          }catch{}
        }
      },null,attrs);
  }catch{}
  return null;
}
export function clearAliases(){cache.clear()}
