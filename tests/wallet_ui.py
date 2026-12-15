from driver import run,TMP
from wallet import wallet,anvil
from peer import ui,accept
import time,secrets
def wait(d,expression):
 for _ in range(75):
    if ui(d,"return "+expression):return
    time.sleep(.2)
 raise AssertionError(ui(d,"return [el('notice')?.textContent,el('state')?.textContent,el('app')?.hidden]"))
def screen(d,key):
 d.call("Marionette:SetContext",value="chrome")
 d.screenshot(key+".png")
 d.call("Marionette:SetContext",value="content")
with run() as d:
 assert d.chrome("return window.document.getElementById('serein-wallet').hidden")
 ui(d,"return W.tab('privacy')")
 ui(d,"el('web3enabled').click();el('web3wallet').click()")
 d.chrome("window.document.getElementById('serein-wallet').click()")
 time.sleep(.5)
 assert d.chrome("const el=window.document.getElementById('serein-wallet');return !el.hidden && el.getBoundingClientRect().width>0 && window.document.getElementById('serein-wallet-popup').state==='open'")
 d.chrome("window.document.getElementById('serein-wallet-popup').hidePopup();window.openTrustedLinkIn('chrome://serein/content/wallet.html','current')")
 time.sleep(.8)
 wait(d,"el('app')&&!el('app').hidden")
 screen(d,"wallet-locked")
 password=secrets.token_urlsafe(20)
 ui(d,"el('pass').value=el('repeat').value=arguments[0];el('enter').click()",password)
 wait(d,"!el('open').hidden&&!el('manage').hidden&&!el('enter').disabled")
 ui(d,"el('label').value='Ephemeral';el('add').click()")
 wait(d,"!el('portfolio').hidden&&el('address').textContent.startsWith('0x')")
 assert ui(d,"return el('family').length===5&&el('qr').width>100&&el('sections').children.length===10")
 screen(d,"wallet-open")
 with anvil() as (net,rpc):
    addr=wallet(d,"return w.account.evm")
    rpc('anvil_setBalance',addr,hex(5*10**18))
    receiver=rpc('eth_accounts')[1]
    initial=int(rpc("eth_getBalance",receiver,"latest"),16)
    ui(d,"el('rpc').value=arguments[0];el('saveNetwork').click()",net["url"])
    wait(d,"el('connection').textContent.includes('31337')&&!el('saveNetwork').disabled")
    ui(d,"el('balance').click()")
    wait(d,"el('assets').textContent.includes('Anvil')&&!el('balance').disabled")
    ui(d,"d.querySelector('[data-id=send]').click();")
    time.sleep(.2)
    ui(d,"el('dest').value=arguments[0];el('amount').value='0.5';el('preview').click()",receiver)
    wait(d,"!el('review').hidden&&!el('preview').disabled")
    assert ui(d,"return el('details').textContent.includes('0.5') && el('details').textContent.toLowerCase().includes(arguments[0].toLowerCase())",receiver)
    ui(d,"el('authorize').value=arguments[0];W.setTimeout(()=>el('submit').click(),10)",password)
    accept(d,"签名并广播")
    wait(d,"el('notice').textContent.includes('已提交')")
    assert int(rpc("eth_getBalance",receiver,"latest"),16)-initial==5*10**17
    print("Wallet UI preview, confirmation, sign and receipt passed")
 ui(d,"d.querySelector('[data-id=logs]').click()")
 wait(d,"!el('historyTools').hidden")
 assert wallet(d,"return w.view.activity.length===1")
 ui(d,"el('historyPassword').value=arguments[0];W.setTimeout(()=>el('clearActivity').click(),10)",password)
 accept(d,"清除整个钱包库")
 wait(d,"el('open').hidden&&!el('historyPassword').value")
 assert wallet(d,"await cmd('unlock',{password:a[0]});return w.account.evm===a[1]&&!w.view.activity.length",password,addr)
 print("Confirmed removal of real local transaction history retained account and locked wallet")
 ui(d,"el('lock').click()")
 assert ui(d,"return el('open').hidden && !el('pass').value && !el('account').options.length")
 assert wallet(d,"return !w.view&&!w.worker")
 print('Toolbar, consent, initialization, HD accounts, QR and lock UI passed')
