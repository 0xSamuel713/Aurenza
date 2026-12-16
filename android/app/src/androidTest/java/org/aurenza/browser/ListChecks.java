// SPDX-License-Identifier: MPL-2.0
package org.aurenza.browser;

import android.app.*;
import android.content.Intent;
import android.os.Bundle;
import java.io.*;
import java.lang.reflect.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.json.JSONObject;

/** Run on a disposable debug emulator. No port forwarding, accounts or external server. */
public final class ListChecks extends Instrumentation {
    private FilterLists lists;
    private Browser activity;
    private final Bundle results=new Bundle();
    @Override public void onCreate(Bundle args){super.onCreate(args);start();}
    @Override public void onStart(){
        int code=Activity.RESULT_CANCELED;
        try{
            activity=(Browser)startActivitySync(new Intent(getTargetContext(),Browser.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            Field f=Browser.class.getDeclaredField("filterLists");
            f.setAccessible(true);
            lists=(FilterLists)f.get(null);
            boolean a=state("easylist"),b=state("easyprivacy");
            try{
                for(int mode:new int[]{0,1,3,2}){
                    boolean ads=(mode&1)!=0,privacy=(mode&2)!=0;
                    set("easylist",ads);set("easyprivacy",privacy);
                    verify(ads,privacy);
                }
                set("easylist",true);set("easyprivacy",true);
                exception(true);
                try{verify(false,false);}
                finally{exception(false);}
                results.putString("except_loopback","passed");
                verifySkipControl();
                code=Activity.RESULT_OK;
            }finally{set("easylist",a);set("easyprivacy",b);}
        }catch(Throwable e){
            results.putString("error",e.toString());code=Activity.RESULT_CANCELED;
        }
        finish(code,results);
    }
    private void exception(boolean expected)throws Exception{
        runOnMainSync(()->lists.send("except","127.0.0.1"));
        for(int i=0;i<50;i++){
            Thread.sleep(100);
            boolean[] found={false};
            runOnMainSync(()->found[0]=lists.snapshot().optJSONArray("exceptions").toString().contains("\"127.0.0.1\""));
            if(found[0]==expected)return;
        }
        throw new AssertionError("Exception was not applied");
    }
    private void openLocal(ServerSocket server)throws Exception{
        String url="http://127.0.0.1:"+server.getLocalPort()+"/";
        Method navigate=Browser.class.getDeclaredMethod("navigate",String.class);
        navigate.setAccessible(true);
        runOnMainSync(()->{
            try{navigate.invoke(activity,url);}catch(Exception e){throw new RuntimeException(e);}
        });
    }
    // Real Gecko DOM and production script, intentionally no media or network ads.
    private void verifySkipControl()throws Exception{
        StringBuilder script=new StringBuilder();
        try(BufferedReader reader=new BufferedReader(new InputStreamReader(
                activity.getAssets().open("video/skip.js"),StandardCharsets.UTF_8))){
            for(String l;(l=reader.readLine())!=null;)script.append(l).append('\n');
        }
        String body="<!doctype html><meta charset=utf-8><script>"+script+"</script>"+"""
            <div id="movie_player" class="html5-video-player">
              <button class="ytp-skip-ad-button" hidden>Hidden</button>
              <button class="ytp-skip-ad-button" disabled id="first">Skip</button>
            </div>
            <div id="second" class="html5-video-player ad-showing">
              <button class="ytp-ad-skip-button-modern" id="next">Skip</button>
              <video id="reel"></video>
            </div>
            <script>
            const clicks=[];
            document.addEventListener('click',e=>clicks.push(e.target.id));
            const pause=()=>new Promise(r=>setTimeout(r,250));
            window.onload=async()=>{
              const player=document.getElementById("movie_player"),btn=document.getElementById("first");
              player.classList.add("ad-showing");await pause();
              if(clicks.length)clicks.push('disabled');
              btn.disabled=false;await pause();
              player.appendChild(document.createElement("span"));await pause();
              player.classList.remove("ad-showing");await pause();
              player.classList.add("ad-interrupting");await pause();
              document.getElementById("reel").dispatchEvent(new Event("playing"));await pause();
              fetch("/clicks/"+clicks.join("-"));
            };
            </script>
            """;
        try(ServerSocket server=new ServerSocket(0,8,InetAddress.getByName("127.0.0.1"))){
            server.setSoTimeout(12000);
            openLocal(server);
            for(int i=0;i<10;i++){
                try(Socket peer=server.accept()){
                    String path=readPath(peer);
                    if(path==null)continue;
                    send(peer,path.equals("/")?body:"","text/html");
                    if(path.startsWith("/clicks/")){
                        results.putString("skip_dom",path);
                        if(path.equals("/clicks/first-first-next"))return;
                        throw new AssertionError("Unexpected button sequence");
                    }
                }
            }
            throw new AssertionError("Missing DOM result");
        }
    }
    private String readPath(Socket peer)throws IOException{
        peer.setSoTimeout(4000);
        BufferedReader request=new BufferedReader(new InputStreamReader(peer.getInputStream(),StandardCharsets.US_ASCII));
        String line=request.readLine();
        if(line==null)return null;
        String path=line.split(" ")[1];
        while((line=request.readLine())!=null&&!line.isEmpty()){}
        return path;
    }
    private void send(Socket peer,String content,String type)throws IOException{
        byte[] bytes=content.getBytes(StandardCharsets.UTF_8);
        String response="HTTP/1.1 200 OK\r\nContent-Type: "+type+"\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: "+bytes.length+"\r\n\r\n";
        peer.getOutputStream().write(response.getBytes(StandardCharsets.US_ASCII));
        peer.getOutputStream().write(bytes);
    }
    private boolean state(String id)throws Exception{
        JSONObject[] data={null};
        for(int i=0;i<180;i++){
            runOnMainSync(()->data[0]=lists.snapshot());
            JSONObject row=data[0]==null?null:data[0].optJSONObject(id);
            if(row!=null&&!data[0].optBoolean("busy")&&row.optInt("count")>0)return row.getBoolean("enabled");
            Thread.sleep(100);
        }
        throw new AssertionError("Index unavailable "+id);
    }
    private void set(String id,boolean on)throws Exception{
        if(state(id)==on)return;
        runOnMainSync(()->lists.send("toggle",id));
        for(int i=0;i<40;i++){
            Thread.sleep(100);
            if(state(id)==on)return;
        }
        throw new AssertionError("Toggle failed "+id);
    }
    private void verify(boolean ads,boolean privacy)throws Exception{
        try(ServerSocket server=new ServerSocket(0,8,InetAddress.getByName("127.0.0.1"))){
            server.setSoTimeout(15000);
            openLocal(server);
            Set<String> hits=new TreeSet<>();
            for(int i=0;i<16;i++){
                try(Socket peer=server.accept()){
                    String path=readPath(peer);
                    if(path==null)continue;
                    String content=path.equals("/")?
                        "<!doctype html><div class=adslot>test</div><script src=/control.js></script>"+
                        "<script src=/ads/cbr.js></script><script src=/analytics/analytics.js></script>"+
                        "<script>onload=()=>setTimeout(()=>fetch('/done/'+getComputedStyle(document.querySelector('.adslot')).display),500)</script>":"void 0";
                    String type=path.equals("/")?"text/html":"application/javascript";
                    send(peer,content,type);
                    if(path.endsWith(".js")||path.startsWith("/done/"))hits.add(path);
                    if(path.startsWith("/done/"))break;
                }
            }
            results.putString("ads_"+ads+"_privacy_"+privacy,hits.toString());
            if(!hits.contains("/control.js")||hits.contains("/ads/cbr.js")==ads||
               hits.contains("/analytics/analytics.js")==privacy||!hits.contains(ads?"/done/none":"/done/block"))
                throw new AssertionError("Unexpected requests "+hits);
        }
    }
}
