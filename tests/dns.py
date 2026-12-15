"""Exercise a real, explicitly primed Gecko DNS cache. Resolve public test pages only."""
import time
from driver import run
with run() as d:
    for name in ('www.youtube.com','www.wikipedia.org','www.twitch.tv'):
        result=d.chrome("""const host=arguments[0],dns=Ci.nsIDNSService;
          return new Promise(resolve=>{
            Services.dns.asyncResolve(host,dns.RESOLVE_TYPE_DEFAULT,dns.RESOLVE_CANONICAL_NAME,null,{
              onLookupComplete(req,record,status){
                if(!Components.isSuccessCode(status)){resolve(null);return}
                try{resolve(record.QueryInterface(Ci.nsIDNSAddrRecord).canonicalName)}catch(e){resolve(null)}
              }
            },null,{})
          })""",name)
        code="""const {canonical}=ChromeUtils.importESModule("resource:///modules/Aliases.sys.mjs");
          return canonical(arguments[0],arguments[0].slice(4),{})"""
        first=d.chrome(code,name)
        time.sleep(.5)
        second=d.chrome(code,name)
        print(name,'DNS',result,'cache-only',first,second)
        if result and result.rstrip('.').lower()!=name:
            assert second==result.rstrip('.').lower()
