"""Pair two separate real Gecko profiles and negotiate a LAN WebRTC channel."""
from sync import run,js
import time
def ui(d,code,*args):
    return d.chrome("const el=id=>d.getElementById(id),W=d.defaultView;"+code,*args)
def wait(d,expr):
    for i in range(80):
        result=ui(d,"return "+expr)
        if result:return result
        time.sleep(.15)
    raise AssertionError((expr,ui(d,"return [el('toast').textContent,el('linkState').textContent,el('syncState').textContent]")))
def accept(d,title):
    for i in range(40):
        try:message=d.call('WebDriver:GetAlertText')
        except Exception:time.sleep(.15);continue
        assert title in message,message
        d.call('WebDriver:AcceptAlert')
        return
    raise AssertionError("No confirmation dialog")
if __name__=='__main__':
 with run() as a,run() as b:
    x=js(a,'return v.create()');y=js(b,'return v.create()')
    for d,key in [(a,y),(b,x)]:
        js(d,"await v.trust(arguments[0],'Second');v.setMode(1)",key)
        ui(d,"return W.tab('devices')")
        assert ui(d,"""const c=el('pairQR'),{jsQR}=ChromeUtils.importESModule('resource:///modules/DecodeQR.sys.mjs');
           return jsQR(c.getContext('2d').getImageData(0,0,c.width,c.height).data,c.width,c.height).data===('serein3:'+el('myID').textContent)""")
        ui(d,"return W.tab('sync')")
        assert ui(d,"return !el('exchange').hidden && !el('direct').hidden")
    print('QR public key round trip passed',flush=True)
    ui(a,"el('offer').click()")
    invite=wait(a,"el('signalOut').value")
    ui(b,"el('signalIn').value=arguments[0];el('answer').click()",invite)
    answer=wait(b,"el('signalOut').value")
    ui(a,"el('signalIn').value=arguments[0];el('finish').click()",answer)
    for d in [a,b]:wait(d,"!el('directSend').hidden")
    print("WebRTC direct channel opened",flush=True)
    js(a,"s.parseRules('||serein-peer-test.invalid^',true)")
    ui(a,"el('sendTypes').querySelector('[value=rules]').checked=true;W.setTimeout(()=>el('directSend').click(),200)")
    accept(a,"发送")
    accept(b,"合并")
    for _ in range(30):
        if js(b,'return s.rules')=='||serein-peer-test.invalid^':break
        time.sleep(.2)
    assert js(b,'return s.rules')=='||serein-peer-test.invalid^'
    print('Direct peer rule transfer and import passed')
