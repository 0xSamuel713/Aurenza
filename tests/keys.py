"""Device identity continuity and authenticated local export across a process restart."""
from sync import run,js,tempfile,TMP,refused
from pathlib import Path
import json
with tempfile.TemporaryDirectory(dir=TMP) as tmp:
    with run(tmp) as d:
        identity=js(d,'return v.create()')
        js(d,"s.parseRules('||serein-secret.invalid^',true)")
        sealed=js(d,"return v.seal(await x.collect(['settings','rules'],window))")
        another=js(d,"return v.seal(await x.collect(['settings','rules'],window))")
        assert sealed["cipher"]!=another["cipher"] and sealed["key"]!=another["key"]
        js(d,"s.parseRules('',true)")
    stored=json.loads((Path(tmp)/'serein-device.json').read_bytes())
    assert set(stored)=={'id','wrapped','peers','version'}
    assert stored['id']==identity and 'serein-secret' not in json.dumps(sealed)
    with run(tmp) as d:
        assert js(d,"return (await v.state()).id") == identity
        assert js(d,"return v.mode()")==0
        refused(d,"return v.unseal(arguments[0])",dict(sealed,key=another['key']))
        assert js(d,"await x.merge(await v.unseal(arguments[0]));return s.rules",sealed)=='||serein-secret.invalid^'
        refused(d,"return v.trust(arguments[0],'invalid')",'A'*43)
        refused(d,"return x.merge({format:'serein-3',items:{settings:{theme:'invalid',engine:17}}})")
        print('Independent wrapped keys, restart, authenticated restore and invalid-key rejection passed')
