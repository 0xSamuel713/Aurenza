"""Disposable Gecko + local Anvil only. No personal accounts, secrets or funds."""
from driver import run,TMP,ROOT
import hashlib, json, secrets, socket, tempfile, time, subprocess, urllib.request
from pathlib import Path
from contextlib import contextmanager
prefs={"serein.web3.enabled":True,"serein.web3.wallet":True,"serein.web3.provider":True}
def wallet(d,code,*args):
    r=d.chrome("""const {Wallet:w}=ChromeUtils.importESModule('resource:///modules/Wallet.sys.mjs');
       const n=ChromeUtils.importESModule('resource:///modules/Network.sys.mjs');
       const cmd=(op,data={})=>w.command({op,...data});const a=arguments;
       return (async()=>{"""+code+"""})().catch(e=>({failed:e.name,trace:e.stack?.split('\\n')[0]?.slice(0,120)}))""",*args)
    if isinstance(r,dict) and 'failed' in r:raise ValueError(r)
    return r
def reject(d,code,*args):
    try:wallet(d,code,*args)
    except ValueError:return
    raise AssertionError("Did not reject")
@contextmanager
def anvil():
    exe=TMP/"wallet-tests/node_modules/@foundry-rs/anvil-win32-amd64/bin/anvil.exe"
    assert hashlib.sha256(exe.read_bytes()).hexdigest()=="5c2217d266135a6fbe5faaccccb1e9eb2ddc1d06f8aabeef5fdb16d9846e4880"
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0));port=sock.getsockname()[1]
    url=f"http://127.0.0.1:{port}/"
    def rpc(method,*params):
        data=json.dumps(dict(jsonrpc='2.0',id=1,method=method,params=params)).encode()
        res=json.load(urllib.request.urlopen(urllib.request.Request(url,data,{"Content-Type":"application/json"}),timeout=5))
        return res['result']
    proc=subprocess.Popen([exe,'--host','127.0.0.1','--port',str(port),'--chain-id','31337','--silent'],
         stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
    try:
        for _ in range(40):
            try:
                if proc.poll() is None and rpc('eth_chainId')=='0x7a69':break
            except OSError:pass
            time.sleep(.1)
        else:raise RuntimeError("Anvil failed")
        yield dict(url=url,chain=31337),rpc
    finally:proc.terminate();proc.wait(10)

def exercise(folder,net,rpc):
    profile=Path(folder)
    password=secrets.token_urlsafe(27)
    with run(profile,extra_prefs=prefs) as d:
        start=time.monotonic()
        wallet(d,"await cmd('init',{password:a[0]});await cmd('add',{type:'new',label:'offline'})",password)
        print('Init + HD milliseconds',round((time.monotonic()-start)*1000),flush=True)
        acct=wallet(d,"return w.account")
        assert acct['tbtc'].startswith('tb1q') and acct['btc'].startswith('bc1q') and acct['trx'].startswith('T') and len(acct['sol'])>=32
        reject(d,"return cmd('reveal',{type:'phrase',...w.selected,password:a[0]})",password+'x')
        assert wallet(d,"""const password=a[0],addr=w.account.evm;
            const phrase=(await cmd('reveal',{type:'phrase',...w.selected,password})).secret;
            const pk=(await cmd('reveal',{type:'key',...w.selected,password})).secret;
            const encoded=JSON.stringify(await w.read());
            if([phrase,pk,addr,password].some(v=>encoded.includes(v)))return false;
            const backup=await w.read();
            await w.erase(password);
            await cmd('init',{password});await cmd('add',{type:'hd',value:phrase,label:'recover'});
            if(w.account.evm!==addr)return false;
            await w.erase(password);await cmd('init',{password});
            await cmd('add',{type:'key',value:pk,label:'key'});
            if(w.account.evm!==addr)return false;
            await w.erase(password);await cmd('restore',{file:backup,password});
            return w.account.evm===addr""",password)
        print("Encrypted storage, mnemonic, private key and offline restore passed",flush=True)
        wallet(d,"await cmd('derive',w.selected)")
        other=wallet(d,"return w.account.evm")
        assert other!=acct['evm']
        wallet(d,"w.select(w.selected.id,0)")
        assert wallet(d,"return (await n.connect(a[0])).url",dict(net,url='http://127.0.0.1:1',fallback=net['url']))==net['url']
        reject(d,"return n.connect(a[0])",dict(net,chain=1))
        reject(d,"return cmd('sign',{password:a[0]})",password)
        rpc("anvil_setBalance",acct['evm'],hex(30*10**18))
        assert wallet(d,"return (await n.portfolio(a[0])).balance",net)=="30"
        print('Address generation, balance, RPC failover, wrong chain and unsolicited signing checks passed',flush=True)
        def send(kind,to,amount,contract="",confirm=True,again=True):
            return wallet(d,"""const t=await n.preview(a[0],a[1]);return n.submit(t,a[2],a[3],a[4])""",
               net,dict(kind=kind,to=to,amount=amount,token=contract),password,confirm,again)
        try:send(0,other,"1",confirm=False);raise AssertionError()
        except ValueError:pass
        assert rpc('eth_getTransactionCount',acct['evm'],'latest')=='0x0'
        tx=send(0,other,"1")
        assert int(rpc('eth_getBalance',other,'latest'),16)==10**18
        assert '成功' in wallet(d,"return n.receipt(a[0],a[1])",net,tx)
        print('Simulated and signed native transfer mined, recipient credited exactly 1 test ETH',flush=True)
        sender=rpc('eth_accounts')[0]
        payload=subprocess.check_output(['node',ROOT/'tests/chain.cjs']).decode()
        deploy=rpc("eth_sendTransaction",dict(to=None,data=payload,gas="0x300000",**{"from":sender}))
        token=rpc("eth_getTransactionReceipt",deploy)['contractAddress']
        def deposit(data):
            h=rpc("eth_sendTransaction",dict(to=token,data=data,gas="0x300000",**{"from":sender}))
            assert rpc("eth_getTransactionReceipt",h)["status"]=="0x1"
        def word(x):return f'{int(x,16) if isinstance(x,str) else x:064x}'
        deposit("0xa9059cbb"+word(acct['evm'])+word(3*10**18))
        send(1,other,"1.25",token)
        assert wallet(d,"return (await n.tokenInfo(a[0],a[1],a[2])).balance",net,token,other)=="1.25"
        def grant(nft=False):return wallet(d,"return n.allowance(a[0],a[1],w.account.evm,a[2],a[3])",net,token,other,nft)
        send(2,other,"5",token);assert grant()=="5"
        send(2,other,"0",token);assert grant()=="0"
        try:send(3,other,"1",token,again=False);raise AssertionError()
        except ValueError:pass
        send(3,other,"1",token);assert grant(True)=="已授权全部 NFT"
        send(3,other,"0",token);assert grant(True)=="未授权"
        assert wallet(d,"return n.nftOwner(a[0],a[1],'1',w.account.evm,false)",net,token).lower()==sender.lower()
        deposit("0x42842e0e"+word(sender)+word(acct["evm"])+word(1))
        send(4,other,"1",token)
        assert wallet(d,"return n.nftOwner(a[0],a[1],'1',w.account.evm,false)",net,token)==other
        print("ERC20 transfer, NFT transfer, ERC20 allowance and revoke, NFT owner, operator grant, double confirmation and revoke passed",flush=True)
        wallet(d,"await cmd('add',{label:'watch',type:'watch',value:a[0]})",sender)
        reject(d,"return n.preview(a[0],a[1])",net,dict(kind=0,to=other,amount="1"))
        wallet(d,"w.touched=0;w.checkIdle()")
        assert wallet(d,"return !w.worker&&!w.view")
        reject(d,"return cmd('unlock',{password:a[0]})",password+'x')
        reject(d,"const file=await w.read();file.body=file.body.slice(2);return cmd('verify',{file,password:a[0]})",password)
    with run(profile,extra_prefs=prefs) as d:
        assert wallet(d,"await cmd('unlock',{password:a[0]});return w.account.evm===a[1]&&w.view.activity.length===7",password,acct['evm'])
        assert wallet(d,"Services.prefs.setBoolPref('serein.web3.enabled',false);return !w.view&&await w.exists()")
        print("Watch-only, timeout, tamper, restart and disable-without-deletion passed")
if __name__=="__main__":
    with tempfile.TemporaryDirectory(dir=TMP) as folder,anvil() as (net,rpc):exercise(folder,net,rpc)
