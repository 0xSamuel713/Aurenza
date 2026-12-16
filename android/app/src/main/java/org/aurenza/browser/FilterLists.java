// SPDX-License-Identifier: MPL-2.0
package org.aurenza.browser;

import org.json.JSONObject;
import org.mozilla.geckoview.*;

/** Only a local background port can supply status. No URLs or browsing history. */
final class FilterLists implements WebExtension.MessageDelegate, WebExtension.PortDelegate {
    private static final String ID="lists@aurenza.local";
    private final WebExtensionController controller;
    private WebExtension.Port port;
    private boolean installing,privateReady;
    private String state="准备中";
    private JSONObject snapshot;
    Runnable changed;

    FilterLists(GeckoRuntime runtime){
        controller=runtime.getWebExtensionController();
        install();
    }
    void install(){
        if(installing)return;
        installing=true;
        controller.ensureBuiltIn("resource://android/assets/rules/",ID).accept(ext->{
            if(ext.metaData.allowedInPrivateBrowsing)bind(ext);
            else controller.setAllowedInPrivateBrowsing(ext,true).accept(this::bind,e->bind(ext));
        },e->{installing=false;state="加载失败";notifyView();});
    }
    private void bind(WebExtension ext){
        installing=false;
        privateReady=ext.metaData.allowedInPrivateBrowsing;
        ext.setMessageDelegate(this,"aurenza_lists");
        state="正在连接";
        notifyView();
    }
    private void notifyView(){if(changed!=null)changed.run();}
    @Override public void onConnect(WebExtension.Port p){
        if(!ID.equals(p.sender.webExtension.id)||!"aurenza_lists".equals(p.name)||
           p.sender.session!=null||p.sender.environmentType!=WebExtension.MessageSender.ENV_TYPE_EXTENSION){
            p.disconnect();return;
        }
        port=p;
        p.setDelegate(this);
        send("status","");
    }
    @Override public void onPortMessage(Object message,WebExtension.Port p){
        if(port!=p||!(message instanceof JSONObject data)||!data.has("busy"))return;
        snapshot=data;
        notifyView();
    }
    @Override public void onDisconnect(WebExtension.Port p){
        if(port!=p)return;
        port=null;snapshot=null;state="正在重新连接";notifyView();
    }
    void send(String action,String id){
        if(port==null){install();return;}
        java.util.HashMap<String,String> msg=new java.util.HashMap<>();
        msg.put("action",action);msg.put("id",id);
        port.postMessage(new JSONObject(msg));
    }
    String state(){return state;}
    boolean privateReady(){return privateReady;}
    JSONObject snapshot(){return snapshot;}
}
