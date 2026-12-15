"""Negative tests. No upstream access, API token, private profiles or model required."""
from ai import ai,denied,run
from driver import TMP
import tempfile
from pathlib import Path
with tempfile.TemporaryDirectory(dir=TMP,ignore_cleanup_errors=True) as t:
    path=Path(t)/'serein-ai'/'records.json'
    with run(t,extra_prefs={'serein.ai.enabled':True}) as d:
        ai(d,"""await AI.load(w);
        w.attempts=0;w.guard=channel=>{
          const ch=channel.QueryInterface(Components.interfaces.nsIHttpChannel);
          if(ch.URI.host==='provider.invalid'){w.attempts++;ch.cancel(Components.results.NS_BINDING_ABORTED)}
        };Services.obs.addObserver(w.guard,'http-on-modify-request')""")
        denied(d,"await AI.models(w,{...P.defaults,provider:'custom',endpoint:'https://provider.invalid',mode:2},true)","隐私模式")
        denied(d,"await AI.models(w,{...P.defaults,provider:'custom',endpoint:'https://provider.invalid'},true)","仅本地")
        denied(d,"await AI.configure({...P.defaults,provider:'custom',endpoint:'https://provider.invalid'})","仅本地")
        assert ai(d,"""Services.io.offline=true;
           try{
              const s=AI.session(w,true);s.sources.push({kind:"memory",title:"离线",body:"离线关键词检索。"});
              const reply=await AI.run(w,{query:"关键词"});
              return reply.content.includes("检索")&&w.attempts===0;
           }finally{Services.io.offline=false;Services.obs.removeObserver(w.guard,'http-on-modify-request')}""")
        tmp=Path(t)/'create-test.txt'
        assert ai(d,"""await IOUtils.writeUTF8(a[0],"first",{mode:"create"});
           try{await IOUtils.writeUTF8(a[0],"second",{mode:"create"});return false}
           catch{return (await IOUtils.readUTF8(a[0]))==="first"}""",str(tmp))
        print('Offline retrieval, unsaved mode, remote endpoint denial and no-overwrite passed',flush=True)
    raw=path.read_bytes()
    import json
    envelope=json.loads(raw)
    body=envelope['body']
    envelope['body']=('A' if body[0]!='A' else 'B')+body[1:]
    tampered=json.dumps(envelope).encode()
    path.write_bytes(tampered)
    with run(t,extra_prefs={'serein.ai.enabled':True}) as d:
        denied(d,"await AI.load(w)","无法解密")
        assert path.read_bytes()==tampered
        print('Modified encrypted record rejected and preserved')
