"""0.6.1 regressions, real Gecko, disposable storage and no remote account."""
import hashlib, secrets, tempfile, time
from pathlib import Path
from driver import TMP, run
from network import shield
from wallet import wallet, prefs, reject
from peer import ui, wait, accept
from ai import ai, denied

def local(d,name):
    assert shield(d,"return s.lists.update('local',new TextEncoder().encode('||'+arguments[0]+'.example^')).then(x=>x.count)",name)==1

def check_list(d,name):
    assert shield(d,"""const url="https://"+arguments[0]+".example/file.js";
        return s.lists.ready.then(()=>s.lists.match(url,'https://news.example/',"script")[2]==="local")""",name)

def regress(root):
    key=secrets.token_urlsafe(25)
    extra={**prefs,'serein.ai.enabled':True}
    main=root/'serein-list-v2-local.json'
    previous=main.with_suffix('.json.previous')
    vault=root/'serein-wallet'/'vault.json'
    with run(root,extra_prefs=extra) as d:
        assert ui(d,"return W.archiveTarget('https://example.org/docs?token=secret#fragment')")== "https://example.org/docs"
        assert ui(d,r"""return ['plain query','http://127.1','http://user:pass@example.org/','https://mail.local',
            'file:///profile','http://hidden.onion/a','https://test.invalid','http://[::1]/','https://x.internal./',
            'https://localhost','https://private.eth','https://host.org:9000'].every(v=>{
            try{W.archiveTarget(v);return false}catch{return true}
        })""")
        ui(d,"el('query').value='https://example.org/x?secret=never#send';W.setTimeout(()=>el('archive').click(),5)")
        for _ in range(30):
            try:confirm=d.call('WebDriver:GetAlertText');break
            except Exception:time.sleep(.1)
        else:raise AssertionError("No archive consent")
        assert 'https://example.org/x' in confirm and 'never' not in confirm
        d.call('WebDriver:DismissAlert')
        assert len(d.call('WebDriver:GetWindowHandles'))==1
        print("Archive target privacy and cancellation passed",flush=True)

        assert ui(d,"""return (async()=>{
          const c=d.createElement('canvas');c.width=320;c.height=100;
          c.getContext("2d").drawImage(el("brand").querySelector("img"),0,0,80,80);
          const blob=await new Promise(resolve=>c.toBlob(resolve,"image/png"));
          await W.saveCover(new W.Uint8Array(await blob.arrayBuffer()));
          try{await W.saveCover(new W.Uint8Array([0,1,2]));return false}catch{return true}
        })().catch(e=>{throw Error(String(e))})""")
        wait(d,"!el('cover').hidden&&el('cover').width===320")
        assert (root/'serein-cover.jpg').read_bytes().startswith(b"\xff\xd8")
        local(d,'oldrev')
        local(d,'newrev')
        check_list(d,'newrev')
        assert previous.exists()
        assert ui(d,"W.refreshShields();return !!el('local-rollback')")
        assert shield(d,"return s.lists.rollback('local').then(()=>!s.lists.rollbackAvailable.has('local'))")
        check_list(d,'oldrev')
        assert not previous.exists()
        local(d,'freshrev')
        local(d,'freshrev')
        assert shield(d,"return s.lists.update('local',new TextEncoder().encode('<html>invalid')).then(()=>false,()=>true)")
        check_list(d,'freshrev')
        print("Manual rollback, identical refresh and rejected updates passed",flush=True)

        survivor=wallet(d,"""await cmd('init',{password:a[0]});await cmd('add',{type:'new',label:'retain'});
            const first=w.account.evm;await cmd('add',{type:'new',label:'remove'});
            await cmd('derive',{...w.selected});return first""",key)
        snapshot=hashlib.sha256(vault.read_bytes()).digest()
        delete="await cmd('remove',{id:w.selected.id,value:2,session:w.session,password:a[0]})"
        reject(d,delete.replace('session:w.session','session:w.session-1'),key)
        reject(d,delete,key+"bad")
        assert hashlib.sha256(vault.read_bytes()).digest()==snapshot
        assert wallet(d,"""await cmd('unlock',{password:a[0]});const x=w.view.wallets[1];w.select(x.id,1);
            return x.accounts.length===2""",key)
        assert wallet(d,delete+";return !w.view&&!w.worker&&!w.pending&&!w.grants.size",key)
        print("Stale wallet selection and wrong password rejected, group removal locked the vault",flush=True)

        assert ai(d,"""await AI.load(w);const s=AI.session(w);s.messages.push({role:'user',content:'save-once'});
            await AI.remember(s);s.messages.push({role:'user',content:'unsaved'});
            return AI.records.history[0].messages.length===1""")
        assert ai(d,"""await AI.save(db=>{
            for(let i=1;i<80;i++)db.history.push({id:'id'+i,messages:[{role:'user',content:'archived'}]});
            for(let i=0;i<200;i++)db.knowledge.push({id:''+i,title:'Note '+i,kind:'memory',body:'text.'});
            db.knowledge[0].body='text. '.repeat(5500);
            db.knowledge[199].body='finalkeyword survives past the old fragment limit.';
            for(let i=0;i<16;i++)db.connections.push({...P.defaults,provider:'ollama',model:'entry'+i,endpoint:P.presets.ollama[1]});
            db.config.remember=true;
        });return AI.records.knowledge.length===200""")
        denied(d,"await AI.save(db=>db.knowledge.unshift({id:'over'}))","200")
        denied(d,"await AI.configure({...AI.records.connections[0],model:'extra'})","16")
        assert ai(d,"""const s=AI.session(w,true);
           const reply=await AI.run(w,{query:'finalkeyword',useKB:true});
           return reply.content.includes("finalkeyword")&&reply.warning.includes("80")&&AI.records.audit[0].status==="完成"
             &&AI.records.history.length===80&&AI.records.history.at(-1).id==="id79"&&s.messages.length===2""")
        assert ai(d,"""const s=AI.session(w);s.id="id2";await AI.remember(s);
           await AI.configure({...AI.records.connections[0],temp:.4});
           return AI.records.connections.length===16&&AI.records.history[0].id==='id2'""")
        print("Encrypted history snapshots, capacity limits, update and worker retrieval past fragment 5500 passed",flush=True)
    assert main.exists() and previous.exists()
    with run(root,private=True) as d:
        d.chrome("window.openTrustedLinkIn('chrome://serein/content/home.html','current')")
        wait(d,"el('archive')?.hidden&&el('coverActions').hidden")
        assert ui(d,"return !W.saveCover&&el('cover').hidden&&el('privateTitle').hidden===false")
        print("Personal cover and archive actions absent in private mode",flush=True)
    main.write_text('{"data":{},"sum":"tampered"}')
    with run(root,extra_prefs=extra) as d:
        wait(d,"!el('cover').hidden&&el('cover').width===320")
        ui(d,"el('removeCover').click()")
        wait(d,"el('cover').hidden&&el('removeCover').hidden")
        assert not (root/'serein-cover.jpg').exists()
        print("Local background decoding, restart, invalid input and reset passed",flush=True)
        check_list(d,'oldrev')
        assert shield(d,"return s.lists.errors.get('local')?.includes('已恢复')")
        assert not previous.exists()
        assert wallet(d,"await cmd('unlock',{password:a[0]});return w.view.wallets.length===1&&w.account.evm===a[1]",key,survivor)
        assert ai(d,"""await AI.load(w);return AI.records.history.length===80&&AI.records.knowledge.length===200&&
            AI.records.connections.length===16&&AI.records.history.at(-1).id==='id79'""")
        local(d,'nextrev')
        d.chrome("window.openTrustedLinkIn('chrome://serein/content/wallet.html','current')")
        wait(d,"el('removeGroup')&&!el('removeGroup').hidden")
        ui(d,"d.querySelector('[data-id=security]').click()")
        def remove():
            ui(d,"el('identity').value=arguments[0];W.setTimeout(()=>el('removeWallet').click(),10)",key)
            accept(d,"retain")
            for _ in range(30):
                try:message=d.call('WebDriver:GetAlertText');break
                except Exception:time.sleep(.1)
            else:raise AssertionError("No typed confirmation")
            assert 'REMOVE' in message
        remove()
        d.call('WebDriver:DismissAlert')
        wait(d,"!el('removeWallet').disabled")
        assert wallet(d,"return w.account.evm===a[0]",survivor)
        remove()
        d.call('WebDriver:SendAlertText',text="REMOVE")
        d.call('WebDriver:AcceptAlert')
        wait(d,"el('open').hidden&&!el('identity').value")
        assert wallet(d,"await cmd('unlock',{password:a[0]});return !w.view.wallets.length&&!w.account",key)
        print("Real wallet UI cancellation and typed removal of last group passed",flush=True)
    previous.write_bytes(b'invalid')
    main.write_bytes(b'invalid')
    with run(root) as d:
        assert shield(d,"return s.lists.ready.then(()=>!s.lists.active.has('local')&&s.lists.errors.has('local'))")
        shield(d,"return s.lists.reset()")
        assert not previous.exists() and not main.exists()
        print("Restart, automatic repair and dual-corruption rejection passed",flush=True)
if __name__=='__main__':
    with tempfile.TemporaryDirectory(dir=TMP,ignore_cleanup_errors=True) as folder:
        regress(Path(folder))
