"""Real independent Gecko processes, Windows keystore and a loopback ciphertext store."""
from driver import run,TMP,ROOT
import sys,tempfile,threading,os,json
sys.path.insert(0,str(ROOT/'tools'))
from local_sync import local
from network import shield
def js(d,code,*args):
    v=shield(d,"""const {Vault:v}=ChromeUtils.importESModule("resource:///modules/Vault.sys.mjs"),
       {Data:x}=ChromeUtils.importESModule("resource:///modules/Data.sys.mjs"),
       {Privacy:p}=ChromeUtils.importESModule("resource:///modules/Privacy.sys.mjs");
       return (async()=>{"""+code+"""})().catch(e=>({problem:String(e),stack:e.stack?.slice(0,180)}))""",*args)
    if isinstance(v,dict) and 'problem' in v:raise ValueError(v)
    return v
def refused(d,code,*args):
    try:js(d,code,*args)
    except ValueError as e:
        print("Rejected",e.args[0]['problem'][:100])
        return
    raise AssertionError("expected refusal")
if __name__=="__main__":
 with tempfile.TemporaryDirectory(dir=TMP) as tmp,local(tmp) as server,run() as a,run() as b:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        url='http://127.0.0.1:'+str(server.server_port)+'/'
        first=js(a,'return v.create()')
        second=js(b,'return v.create()')
        js(a,"await v.trust(arguments[0],'B');s.parseRules('||serein-example.invalid^',true);",second)
        js(a,"""const {PlacesUtils:u}=ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');
          await u.bookmarks.insert({parentGuid:u.bookmarks.unfiledGuid,title:'Serein round trip',url:'https://serein-example.invalid/'});
          const bm=u.bookmarks;
          const group=await bm.insert({type:bm.TYPE_FOLDER,parentGuid:bm.toolbarGuid,title:"Research"});
          const sub=await bm.insert({type:bm.TYPE_FOLDER,parentGuid:group.guid,title:"资料"});
          await bm.insert({parentGuid:sub.guid,title:"Same link, different folder",url:"https://serein-example.invalid/"});
          await u.history.insert({url:'https://serein-example.invalid/recent',title:'History',visits:[{date:new Date()}]})""")
        data=js(a,"return x.collect(['history','bookmarks','tabs','settings','shields','rules'],window)")
        assert data['items']['history']
        def paths(value):
            return sorted((v['root'],v['folders']) for v in value['items']['bookmarks'] if v['url']=='https://serein-example.invalid/')
        assert paths(data)==[('toolbar',['Research','资料']),('unfiled',[])]
        invalid=dict(format="serein-3",items=dict(bookmarks=[dict(data["items"]["bookmarks"][0],root="unknown")]))
        refused(b,"return x.merge(arguments[0])",invalid)
        enc=js(a,'return v.seal(arguments[0])',data)
        assert 'serein-example' not in json.dumps(enc)
        assert js(a,'return v.unseal(arguments[0])',enc)==data
        assert 'serein-example' in js(a,'return x.csv(arguments[0])',data)
        enc['cipher']='xx'+enc['cipher'][2:]
        refused(a,"return v.unseal(arguments[0])",enc)
        print("OS-protected local ciphertext and CSV passed")
        send='return v.send(arguments[0],2,arguments[1],true)'
        get='return (await v.receive(arguments[0],2,null,true)).commit()'
        refused(a,send,second,data)
        refused(a,"v.setMode(2,'http://example.org/')")
        for d in [a,b]:js(d,'v.setMode(2,arguments[0])',url)
        refused(a,send.replace("true","false"),second,data)
        js(a,send,second,data)
        fn=next(server.root.glob('*.box'))
        raw=fn.read_bytes()
        assert all(k not in raw for k in [b'serein-example',b'History',b'bookmarks',b'https:'])
        print("Opaque packet",len(raw),"bytes")
        refused(b,get,first)
        js(b,"await v.trust(arguments[0],'A')",first)
        msg=json.loads(raw)
        msg['nonce']=('a' if msg['nonce'][0]!='a' else 'b')+msg['nonce'][1:]
        fn.write_text(json.dumps(msg))
        refused(b,get,first)
        fn.write_bytes(raw)
        n=js(b,get,first)
        assert paths(js(b,"return x.collect(['bookmarks'],window)"))==paths(data)
        print("Bookmark roots, nested folders and same URL in two folders preserved")
        assert n>=3 and js(b,"return s.rules")=='||serein-example.invalid^'
        assert js(b,"return (await x.collect(['history'],window)).items.history.some(h=>h.url.includes('serein-example'))")
        refused(b,get,first)
        for d in [a,b]:js(d,'v.setMode(1)')
        packet=js(a,'return v.send(arguments[0],1,arguments[1],true)',second,data)
        assert js(b,'return (await v.receive(arguments[0],1,arguments[1],true)).commit()',first,packet)==0
        js(b,"await v.revoke(arguments[0])",first)
        refused(b,"return v.receive(arguments[0],1,arguments[1],true)",first,packet)
        js(b,"await v.trust(arguments[0],'A again')",first)
        refused(b,"return v.receive(arguments[0],1,arguments[1],true)",first,packet)
        assert js(b,"""const key=arguments[0];
          await Promise.all([v.revoke(key),v.trust(key,'re-authorized')]);
          return (await v.state()).peers.filter(p=>p.id===key).length;""",first)==1
        packet=js(a,'return v.send(arguments[0],1,arguments[1],true)',second,data)
        assert js(b,"""const pending=await v.receive(arguments[0],1,arguments[1],true);
          const results=await Promise.allSettled([pending.commit(),pending.commit()]);
          return results.map(r=>r.status)""",first,packet)==["fulfilled","rejected"]
        packet=js(a,'return v.send(arguments[0],1,arguments[1],true)',second,data)
        refused(b,"""const pending=await v.receive(arguments[0],1,arguments[1],true);
          await v.revoke(arguments[0]);await v.trust(arguments[0],'A once more');
          return pending.commit()""",first,packet)
        print("Re-pairing, concurrent mutation, pending authorization and replay checks passed")
        assert js(b,"return v.create(true)")!=second
        print("Trust, revocation, identity rotation, tamper, replay and merge checks passed")
    finally:server.shutdown()
