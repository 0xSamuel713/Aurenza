"""Trusted secondary mouse button and native Gecko context menu."""
import threading,time
from driver import run
from network import ThreadingHTTPServer,shield
from shields import Pages,load,control
with ThreadingHTTPServer(('127.0.0.1',0),Pages) as server,run() as d:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        load(d,server,7)
        item=d.call('WebDriver:FindElement',using='css selector',value='#target')
        d.call('WebDriver:PerformActions',actions=[{'type':'pointer','id':'mouse','parameters':{'pointerType':'mouse'},
           'actions':[{'type':'pointerMove','origin':item,'x':0,'y':0,'duration':100},
                      {'type':'pointerDown','button':2},{'type':'pointerUp','button':2}]}])
        time.sleep(.6)
        assert control(d,"return window.document.getElementById('contentAreaContextMenu').state==='open' && !el('block-element').hidden")
        control(d,"el('block-element').doCommand();window.document.getElementById('contentAreaContextMenu').hidePopup()")
        time.sleep(.6)
        print(control(d,"return [el('panel').state,el('panel').textContent]"))
        assert d.js("return !document.querySelector('#target').offsetHeight")
        control(d,"el('commit').click()")
        assert shield(d,"return s.rules==='127.0.0.1###target'")
        print('Native context menu selection passed')
    finally:server.shutdown()
