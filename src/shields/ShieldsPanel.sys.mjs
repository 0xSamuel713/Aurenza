// SPDX-License-Identifier: MPL-2.0
import {enabled as videoEnabled} from "resource:///modules/Video.sys.mjs";
const PAGE="chrome://serein/content/home.html";
const NS="http://www.w3.org/1999/xhtml";
export function install(win,s){
  const doc=win.document,$=id=>doc.getElementById(id);
  if($("serein-shields"))return;
  const host=()=>{
    const uri=win.gBrowser.currentURI;
    return uri&&["http","https"].includes(uri.scheme)?uri.asciiHost.toLowerCase().replace(/\.$/,""):"";
  };
  const html=(name,parent,text,style)=>{
    const node=doc.createElementNS(NS,name);parent.append(node);
    if(text!=null)node.textContent=text;
    if(style)node.style.cssText=style;
    return node
  };
  const btn=doc.createXULElement("hbox");
  btn.id="serein-shields";btn.className="urlbar-page-action";
  for(const [key,v] of Object.entries({role:"button",tooltiptext:"Aurenza Shields","aria-label":"Aurenza Shields",tabindex:"0"}))btn.setAttribute(key,v);
  const img=doc.createXULElement("image");img.className="urlbar-icon";
  img.setAttribute("src","chrome://serein/content/shield.svg");btn.append(img);
  $("page-action-buttons").prepend(btn);
  const panel=doc.createXULElement("panel");panel.id="serein-panel";
  panel.setAttribute("type","arrow");panel.setAttribute("noautofocus","true");
  $("mainPopupSet").append(panel);
  const body=html("div",panel,null,"width:338px;padding:18px;box-sizing:border-box;color:CanvasText;background:Canvas;font:14px/1.55 'Segoe UI','Microsoft YaHei UI';white-space:normal");
  const line=parent=>html("div",parent,null,"display:flex;align-items:center;gap:6px;margin:10px 0;flex-wrap:wrap");
  const action=(parent,id,label,fn,on=false)=>{
    const b=html("button",parent,label,"cursor:pointer;border-radius:8px;padding:7px 10px;border:1px solid #7d9c9244;font:inherit;flex:1;background:"+(on?"#12644e;color:white":"#76988e19;color:inherit"));
    b.id="serein-"+id;b.addEventListener("click",()=>{try{fn()}catch(e){message(e.message)}});return b;
  };
  const message=msg=>html("div",body,msg,"overflow-wrap:anywhere;margin:8px 0;color:#b24b34");
  const open=tab=>{panel.hidePopup();win.openTrustedLinkIn(PAGE+"#"+tab,"tab")};
  const show=()=>panel.openPopup(btn,"bottomcenter topright");
  let revert=null;
  panel.addEventListener("popuphidden",()=>{revert?.();revert=null});
  function render(){
    body.replaceChildren();
    const site=host();
    const pvt=win.PrivateBrowsingUtils.isWindowPrivate(win);
    const settings=s.settings(site,pvt);
    const toggle=()=>{
      if(host()!==site)return;
      s.toggle(site,pvt);render();
    };
    const header=line(body);
    html("b",header,"Aurenza Shields","font-size:18px;flex:2");
    if(site)action(header,"switch",settings.enabled?"ON":"OFF",toggle,settings.enabled);
    html("div",body,site||"浏览器内部页面","font-size:15px;overflow-wrap:anywhere;font-weight:600");
    if(site){
      const a=s.stats.site(site);
      if(!pvt){
        const numbers=line(body);
        for(const [name,val] of [["广告",a.ads],["追踪器",a.trackers],["脚本",a.scripts]]){
          const cell=html("div",numbers,null,"flex:1;border-radius:10px;padding:10px;background:#51897816");
          html("strong",cell,String(val),"display:block;font-size:23px");html("small",cell,name);
        }
      }else html("p",body,"隐私窗口不记录拦截统计。本站更改只在本次隐私会话内有效。");
      html("small",body,"本站策略 · 脚本为交叉统计");
      if(/^(?:(?:www|m)\.)?youtube\.com$|^www\.youtube-nocookie\.com$/.test(site)){
        html("div",body,"播放器过滤 · "+(videoEnabled(settings)?"开启":"关闭")+
          (pvt?"":" · 本站已处理 "+a.playerResponses+" 份播放器响应 · "+a.adCards+" 个广告卡片组"),"font-size:12px;margin-top:6px");
      }
      const modes=line(body);
      ["标准","强力","自定义"].forEach((t,i)=>action(modes,"mode"+(i+1),t,()=>{
        if(host()!==site)return;
        s.configure(site,i+1,settings.flags,pvt);render()
      },settings.mode===i+1));
      if(settings.mode===3){
        const choices=line(body);
        for(const [bit,label] of [[1,"广告"],[2,"第一方"],[4,"追踪器"],[8,"隐藏元素"],[16,"进阶样式"],[32,"脚本助手"],[64,"弹窗跳转"],[128,"CNAME"],[256,"第三方脚本"],[512,"第三方框架"]]){
          const box=html("label",choices,null,"min-width:86px;font-size:12px");
          const cb=html("input",box);cb.type="checkbox";cb.checked=!!(settings.flags&bit);box.append(label);
          cb.onchange=()=>{if(host()===site){s.configure(site,3,settings.flags^bit,pvt);render()}};
        }
      }
      const privacy=line(body);
      if(!pvt)action(privacy,"privacy","隐私 · "+["","标准","增强","最高","自定义"][s.level],()=>open("privacy"));
      const choice=html("select",privacy,null,"padding:6px;max-width:155px");
      choice.id="serein-sitePrivacy";
      for(const [v,t] of [[-1,"本站跟随全局"],[0,"本站暂停"],[1,"本站标准"],[2,"本站增强"],[3,"本站最高"]]){
        const opt=html("option",choice,t);opt.value=v;
      }
      choice.value=s.siteLevel(site,pvt);
      choice.onchange=()=>{if(host()===site){s.setSite(site,Number(choice.value),pvt);render()}};
      html("small",body,"本站例外仅改变请求与元素过滤，系统隐私选项全局生效。");
      const matches=pvt?[]:s.rules.split("\n").filter(x=>x.startsWith(site+"##")||x.includes("domain="+site)||x.includes("||"+site+"^"));
      if(!pvt)html("div",body,settings.enabled?("本站自定义规则 "+matches.length+" 条"):"此网站已加入白名单","margin-top:6px");
      if(matches.length)html("pre",body,matches.join("\n"),"font-size:11px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:60px;overflow:auto");
      const settingsRow=line(body);
      action(settingsRow,"whitelist",settings.enabled?"加入白名单":"移出白名单",toggle);
      action(settingsRow,"inherit","跟随全局",()=>{if(host()===site){s.configure(site,-1,settings.flags,pvt);s.setSite(site,-1,pvt);render()}});
      const row=line(body);
      if(settings.enabled&&(settings.features&8)&&!pvt)action(row,"pick","选择元素",()=>pick(false));
      action(row,"reload","重新加载网页",()=>{panel.hidePopup();win.gBrowser.reload()});
    }
    const last=line(body);
    if(!pvt)action(last,"settings","高级设置",()=>open("shield"),true);
    if(site)action(last,"report","报告网站故障",()=>{
      const note="Aurenza 0.7.0-rc.1\n站点 "+site+"\nShields "+(settings.enabled?"ON":"OFF")+"\n模式 "+["","Standard","Aggressive","Custom"][settings.mode]+"\n问题描述 ";
      Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(note);
      html("div",body,"本地报告已复制，请补充问题描述。未发送。")
    });
  }
  async function pick(context){
    const browser=win.gBrowser.selectedBrowser,site=host();
    if(!site||!(s.settings(site).features&8)||win.PrivateBrowsingUtils.isWindowPrivate(win))return;
    const actor=browser.browsingContext.currentWindowGlobal.getActor("SereinElements");
    if(panel.state==="open")panel.hidePopup();
    try{
      const css=await actor.sendQuery("Pick",{context});
      if(!css)return;
      const undo=()=>{try{actor.sendAsyncMessage("Revert")}catch{}};
      if(host()!==site||browser!==win.gBrowser.selectedBrowser){undo();return}
      body.replaceChildren();revert=undo;
      const rule=site+"##"+css;
      html("b",body,"已临时隐藏 · 预览");
      html("p",body,rule,"overflow-wrap:anywhere");
      const controls=line(body);
      action(controls,"cancel","取消",()=>panel.hidePopup());
      action(controls,"commit","保存规则",()=>{
        if(host()!==site||browser!==win.gBrowser.selectedBrowser)return;
        s.parseRules([s.rules,rule].filter(Boolean).join("\n"),true);
        revert=null;panel.hidePopup();
      },true);
      show();
    }catch(e){console.error("Aurenza picker",e.name)}
  }
  const togglePanel=()=>{if(panel.state==="open")panel.hidePopup();else{render();show()}};
  btn.addEventListener("click",e=>{if(!e.button)togglePanel()});
  btn.addEventListener("keydown",e=>{if(["Enter"," "].includes(e.key))togglePanel()});
  const menu=$("contentAreaContextMenu");
  const item=doc.createXULElement("menuitem");
  item.id="serein-block-element";item.setAttribute("label","屏蔽元素 · Block Element");
  menu.insertBefore(item,$("context-inspect"));
  menu.addEventListener("popupshowing",()=>{
    item.hidden=!host()||!(s.settings(host()).features&8)||win.PrivateBrowsingUtils.isWindowPrivate(win);
  });
  item.addEventListener("command",()=>pick(true));
  win.gBrowser.tabContainer.addEventListener("TabSelect",()=>panel.hidePopup());
}
