"""Single page-load samples, clean profiles, no autoplay or media controls."""
import json, os, time
import driver, benchmark
from watch_regression import URL, ID, prefs

benchmark.PREFS.update(prefs)
patched=driver.APP
old=driver.ROOT/'dist/Phase3/Serein/runtime'
rows=[]
for label,browser,runtime in [
    ("Serein 0.3","serein",old), ("Aurenza 0.7.0-rc.1","serein",patched),
    ("Firefox","firefox",patched), ("Firefox + uBO","ubo",patched), ("Brave","brave",patched)]:
    if not (runtime/'firefox.exe').exists():continue
    driver.APP=runtime
    os.environ['SEREIN_TEST_LOG']='comparison-engine.log'
    row={"browser":label,"url":URL}
    with benchmark.browser(browser) as d:
        d.go("about:blank")
        time.sleep(.5)
        cpu,_=benchmark.sample(d.pid)
        start=time.monotonic()
        d.go(URL)
        for _ in range(100):
            time.sleep(.25)
            try:
                sample=d.js("""const p=(window.wrappedJSObject||window).ytInitialPlayerResponse;
                  const nav=performance.getEntriesByType('navigation')[0],v=document.querySelector('#movie_player video');
                  if(!p||!nav)return null;
                  return {id:p.videoDetails?.videoId,ms:Math.round(nav.loadEventEnd),status:nav.responseStatus,
                    placements:p.adPlacements?.length||0,slots:p.adSlots?.length||0,playerAds:p.playerAds?.length||0,
                    heartbeat:!!p.adBreakHeartbeatParams,ready:v?.readyState,paused:v?.paused,
                    controls:!!document.querySelector(".ytp-play-button"),playability:p.playabilityStatus?.status};""")
            except Exception:continue
            if sample:row.update(sample)
            if row.get("id")==ID and row.get('ms') and row.get("controls") and (row.get("ready") or 0)>=2:break
        after,ram=benchmark.sample(d.pid)
        row.update(seconds=round(time.monotonic()-start,2),rssMiB=ram,cpuSeconds=round(after-cpu,3))
        print(row,flush=True)
        rows.append(row)
        (benchmark.OUT/'watch-compare-063.json').write_text(json.dumps(rows,indent=2))
        d.go('about:blank')
