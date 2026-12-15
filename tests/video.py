"""Real playback and network oracle. Only local silent test patterns are generated."""
from driver import run,TMP
from network import BaseHTTPRequestHandler,ThreadingHTTPServer,threading,time,tempfile,shield
from shields import click
from pathlib import Path
import subprocess
hits=[]
assets={'/':('text/html',b'''<!doctype html>
<video muted controls id="v" src="/320.webm" width="480"><track kind="subtitles" srclang="en" src="/en.vtt" default></video>
<button id="play" onclick="v.play()">play</button>
<button id="full" onclick="v.requestFullscreen()">fullscreen</button>'''),
'/en.vtt':('text/vtt',b'WEBVTT\n\n00:00:00.000 --> 00:00:07.000\nTest\n')}
class Serve(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_GET(self):
        hits.append(self.path)
        mime,body=assets.get(self.path,assets['/320.webm'])
        offset=int(self.headers.get('Range','bytes=0-')[6:].split('-')[0])
        self.send_response(206 if 'Range' in self.headers else 200)
        self.send_header('Content-Type',mime)
        self.send_header('Accept-Ranges','bytes')
        self.send_header('Cache-Control','no-store')
        if 'Range' in self.headers:self.send_header('Content-Range',f'bytes {offset}-{len(body)-1}/{len(body)}')
        self.send_header('Content-Length',str(len(body)-offset))
        self.end_headers()
        try:self.wfile.write(body[offset:])
        except ConnectionError:pass
def wait(d,expr):
    for _ in range(70):
        if d.js('const v=document.querySelector("#v");return v && ('+expr+')'):return
        time.sleep(.1)
    raise AssertionError((expr,d.js("return [v.currentSrc,v.currentTime,v.paused,v.readyState,v.error?.message]")))
def slot(d,part):
    before=shield(d,'return s.stats.all.total')
    d.js("""let ad=document.createElement('video');ad.muted=true;ad.preload="auto";ad.src=arguments[0];
      document.body.append(ad);ad.load()""",'/commercial/'+part+'.webm')
    time.sleep(.55)
    assert not any(x.startswith('/commercial/') for x in hits),hits
    assert shield(d,'return s.stats.all.total')>before
    print('Blocked before server',part)
with tempfile.TemporaryDirectory(dir=TMP) as p:
    for w in [320,640]:
        name=f'/{w}.webm'
        path=Path(p)/name[1:]
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i',f'testsrc2=size={w}x{w*9//16}:rate=15:duration=8',
          '-an','-c:v','libvpx','-deadline','realtime','-cpu-used','6',path],check=True)
        assets[name]=('video/webm',path.read_bytes())
with ThreadingHTTPServer(('127.0.0.1',0),Serve) as server,run() as d:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        shield(d,"s.configure('',2);s.parseRules('/commercial/*.webm$media',true);s.setAudit(true)")
        d.chrome("window.openTrustedLinkIn(arguments[0],'current')",f'http://127.0.0.1:{server.server_port}/')
        time.sleep(.6)
        slot(d,'before')
        click(d,'#play')
        wait(d,"v.videoWidth===320 && v.currentTime>0.4 && v.textTracks[0].activeCues?.length>0")
        start=d.js("return [performance.timeOrigin,document.querySelector('#v').currentTime]")
        d.chrome("Services.prefs.setBoolPref('serein.ai.enabled',true);window.SereinAI.open()")
        time.sleep(.45)
        assert d.js("return performance.timeOrigin===arguments[0] && !document.querySelector('#v').paused && document.querySelector('#v').currentTime>arguments[1]",*start)
        assert d.chrome("""const {AI}=ChromeUtils.importESModule("resource:///modules/Assistant.sys.mjs");
         return AI.load(window).then(()=>AI.capture(window,4,()=>true)).then(x=>x.body.includes("Test"))""")
        d.chrome("Services.prefs.setBoolPref('serein.ai.enabled',false)")
        print("AI sidebar during playback and explicit WebVTT read passed")
        slot(d,'during')
        wait(d,"v.currentTime>1.2 && !v.paused && v.controls")
        d.js("const v=document.querySelector('#v');v.pause();v.src='/640.webm';v.load()")
        click(d,'#play')
        wait(d,"v.videoWidth===640 && v.currentTime>0.3")
        click(d,'#full')
        wait(d,"document.fullscreenElement===v")
        d.js("const v=document.querySelector('#v');document.exitFullscreen();v.currentTime=7.5")
        wait(d,"v.ended && !v.error && !document.fullscreenElement")
        slot(d,'after')
        print("Playback/controls, subtitles, resolution, fullscreen, seeking and end passed",hits)
        shield(d,"s.setSite('127.0.0.1',0)")
        d.js("const v=document.querySelector('#v');v.src='/commercial/control.webm';v.load()")
        wait(d,'v.videoWidth===320')
        assert '/commercial/control.webm' in hits
        print("Off control passed")
    finally:server.shutdown()
