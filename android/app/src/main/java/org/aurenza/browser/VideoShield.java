// SPDX-License-Identifier: MPL-2.0
package org.aurenza.browser;

import org.json.JSONObject;
import org.mozilla.geckoview.*;

/** Runtime-scoped service. No Activity references, URLs, persisted counters or content-script bridge. */
final class VideoShield implements WebExtension.MessageDelegate {
    private static final String ID="video@aurenza.local";
    private final WebExtensionController controller;
    private WebExtension extension;
    private boolean busy;
    private long requests,players,cards,inspected,errors;

    VideoShield(GeckoRuntime runtime){
        controller=runtime.getWebExtensionController();
        install();
    }
    void install(){
        if(busy)return;
        busy=true;
        controller.ensureBuiltIn("resource://android/assets/video/",ID).accept(ext->{
            if(ext.metaData.allowedInPrivateBrowsing)ready(ext);
            else controller.setAllowedInPrivateBrowsing(ext,true).accept(this::ready,e->ready(ext));
        },e->busy=false);
    }
    private void ready(WebExtension ext){
        extension=ext;
        ext.setMessageDelegate(this,"aurenza_video");
        busy=false;
    }
    boolean enabled(){return extension!=null&&extension.metaData.enabled;}
    boolean available(){return extension!=null&&!busy;}
    String state(boolean incognito){
        if(busy)return "准备中";
        if(extension==null)return "加载失败";
        if(!enabled())return "已关闭";
        if(incognito&&!extension.metaData.allowedInPrivateBrowsing)return "无痕模式不可用";
        return "已启用";
    }
    String summary(){
        return "本次普通浏览会话 · 已检查 "+inspected+" 个响应\n广告请求取消 "+requests+" 次　移除广告卡片 "+cards+" 张\n清理播放器响应 "+players+" 个"+(errors>0?"　过滤中断 "+errors+" 次":"");
    }
    void toggle(Runnable done){
        if(!available())return;
        busy=true;
        int source=WebExtensionController.EnableSource.USER;
        (enabled()?controller.disable(extension,source):controller.enable(extension,source))
            .accept(ext->{ready(ext);done.run();},e->{busy=false;done.run();});
    }
    @Override public GeckoResult<Object> onMessage(String app,Object value,WebExtension.MessageSender sender){
        if(!ID.equals(sender.webExtension.id)||sender.session!=null||
           sender.environmentType!=WebExtension.MessageSender.ENV_TYPE_EXTENSION ||
           !"aurenza_video".equals(app)||!(value instanceof JSONObject msg))return null;
        int n=msg.optInt("n");
        if(n<=0||n>100000)return null;
        switch(msg.optString("metric")){
            case "requests" -> requests+=n;
            case "cards" -> cards+=n;
            case "players" -> players+=n;
            case "inspected" -> inspected+=n;
            case "errors" -> errors+=n;
        }
        return GeckoResult.fromValue(Boolean.TRUE);
    }
}
