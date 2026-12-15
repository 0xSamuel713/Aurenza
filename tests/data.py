"""Round-trip a bookmark and clear data from a local website in a disposable profile."""
from driver import run, TMP
from network import load, Handler,ThreadingHTTPServer,threading
with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server,run() as dr:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        load(dr,server,8,False)
        assert dr.js('return document.cookie.includes("sample=local")')
        result=dr.chrome("""
          return (async()=>{
            const {SiteDataManager:sd}=ChromeUtils.importESModule("resource:///modules/SiteDataManager.sys.mjs");
            await sd.updateSites();
            const before=(await sd.getSite("127.0.0.1"))?.cookies.length;
            await sd.remove("127.0.0.1");
            const after=(await sd.getSite("127.0.0.1"))?.cookies.length || 0;
            return [before,after]
          })()
        """)
        print("Local cookies before and after site removal",result)
        assert result==[1,0]
        result=dr.chrome("""
          return (async()=>{
            const {PlacesUtils}=ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
            const {BookmarkHTMLUtils:io}=ChromeUtils.importESModule("resource://gre/modules/BookmarkHTMLUtils.sys.mjs");
            const bookmarks=PlacesUtils.bookmarks;
            const url="https://example.org/serein-local-regression";
            const file=PathUtils.join(PathUtils.profileDir,"test-export.html");
            const item=await bookmarks.insert({parentGuid:bookmarks.unfiledGuid,title:"Serein QA",url});
            await io.exportToFile(file);
            await bookmarks.remove(item.guid);
            if(await bookmarks.fetch({url})) throw Error("Bookmark still present");
            await io.importFromFile(file,{replace:false});
            const restored=await bookmarks.fetch({url});
            return restored?.title;
          })()
        """)
        assert result=="Serein QA",result
        print("Bookmark HTML export, removal and merge import passed")
    finally: server.shutdown()

