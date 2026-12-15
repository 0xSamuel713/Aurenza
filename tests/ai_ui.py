"""Exercise the actual chrome page, offline retrieval and model request preview."""
from ai import run,ai,wait,time
from peer import ui
def ready(d,expr):
    for i in range(50):
        if ui(d,"return "+expr):return
        time.sleep(.1)
    raise AssertionError((expr,ui(d,"return el('status')?.textContent")))
with run() as d:
    d.chrome("""d.querySelector('nav button[data-open*="ai.html"]').click()""")
    ready(d,"!!el('enabled')&&!!el('status').textContent")
    assert ui(d,"return el('workspace').hidden&&!el('enabled').checked")
    ui(d,"el('enabled').click()")
    ready(d,"!el('workspace').hidden")
    ui(d,"""W.show('library');el('title').value='Phase 5';
      el('note').value='本地检索。<img src=x onerror=alert(1)>';el('saveNote').click()""")
    ready(d,"el('knowledge').textContent.includes('Phase 5')")
    ui(d,"""W.show('chat');el('kb').checked=true;el('query').value='本地';el('send').click()""")
    ready(d,"el('turns').textContent.includes('本地检索')")
    assert ui(d,"return !el('turns').querySelector('img')")
    ui(d,"el('remember').click()")
    ready(d,"el('status').textContent.includes('加密')")
    ui(d,"W.show('library');el('history').querySelector('button').click()")
    ready(d,"!el('chat').hidden")
    ui(d,"""W.show('settings');el('provider').value='studio';el('provider').onchange();
      el('model').value='preview-only';el('save').click()""")
    ready(d,"el('status').textContent.includes('应用')")
    ui(d,"W.show('chat');el('kb').checked=false;el('query').value='review';el('send').click()")
    ready(d,"el('review').open")
    assert ui(d,"return el('destination').textContent.includes('127.0.0.1')&&el('payload').textContent.includes('review')")
    ui(d,"el('deny').click()")
    ready(d,"el('status').textContent.includes('隐私')")
    assert ai(d,"return !AI.busy && !AI.records.audit.some(e=>e.action==='请求')")
    ui(d,"W.show('privacy')")
    assert ui(d,"return el('summary').textContent.includes('1 次任务')")
    ui(d,"el('enabled').click()")
    ready(d,"el('workspace').hidden&&!el('turns').childElementCount")
    print('Home, full tab, knowledge, history, model switching, review rejection, usage and shutdown passed')
