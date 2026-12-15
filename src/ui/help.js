// SPDX-License-Identifier: MPL-2.0
"use strict";
(async () => {
  const $ = id => document.getElementById(id);
  const win = window.browsingContext.topChromeWindow;
  const prefs = Services.prefs;
  const privateMode = win.PrivateBrowsingUtils.isWindowPrivate(win) || prefs.getBoolPref("serein.isolated",false);
  const {Reminder} = ChromeUtils.importESModule("resource:///modules/Reminder.sys.mjs");
  const {loadConfig,safeURL,validAccount} = ChromeUtils.importESModule("resource:///modules/Sponsorship.sys.mjs");
  const strings = {
    zh:{
      aboutLabel:"关于浏览器",suggest:"建议赞助金额",help:"帮助与反馈",guide:"浏览器使用帮助",guideInfo:"前往 Mozilla 支持网站，查看浏览器设置指南。",
      trouble:"故障排查信息",troubleInfo:"在本机查看版本、扩展和图形信息，方便反馈问题。",
      support:"支持本项目",title:"喜欢这款浏览器吗？",
      about:"这是一款免费、开源、无广告的 Web3 浏览器。",
      ask:"如果它让你的上网体验更安全、更清爽，欢迎自愿赞助 US$10，支持后续开发和维护。",
      voluntary:"赞助完全自愿，不会影响任何功能的使用。",
      github:"赞助 US$10",choose:"自选金额",crypto:"使用加密货币赞助",later:"暂时不用",
      platform:"在新标签页打开。请在对应平台确认收款人、金额和付款频率。",
      network:"币种和网络",check:"请核对币种、网络和完整收款地址。",
      risk:"转错网络可能导致资产永久丢失。",copy:"复制地址",copied:"已复制地址",
      qrInfo:"二维码只包含公开地址。请在自己的钱包中选择正确的币种与网络，核对地址后再确认。",
      qr:"收款地址二维码",copyError:"复制失败，请手动复制并核对完整地址。",
      qrError:"二维码生成失败，请核对上方地址。",invalid:"该方式暂时不可用。",
      empty:"暂未开放赞助渠道。感谢你使用 Aurenza！",
      reminder:"你已经使用本浏览器30天。喜欢它吗？欢迎赞助 US$10，帮助项目继续保持免费、开源和独立。",
      never:"永不提醒",reminderLabel:"赞助提醒",
      inactive:"当前没有开放赞助渠道，不会计时或提醒。可提前关闭此选项。",
      reminderInfo:"累计使用满 30 天后，仅在此页提醒一次。使用天数只保存在本机。"
    },
    en:{
      aboutLabel:"About Browser",suggest:"Suggested amount",help:"Help & Feedback",guide:"Browser help",guideInfo:"Read the browser settings guide on Mozilla Support.",
      trouble:"Troubleshooting information",troubleInfo:"Review local version, extension and graphics details before reporting an issue.",
      support:"Support the Project",title:"Enjoy using our browser?",
      about:"If this browser makes your online experience better, consider supporting its development.",
      ask:"Your contribution helps keep the browser free, open-source, private, and independent.",
      voluntary:"Sponsorship is completely optional and does not affect access to any features.",
      github:"Support Development — $10",choose:"Choose an Amount",crypto:"Sponsor with Crypto",later:"Maybe Later",
      platform:"Opens in a new tab. Confirm the recipient, amount and payment frequency on the selected platform.",
      network:"Currency and network",check:"Verify the currency, network and full address.",
      risk:"Using the wrong network may result in permanent loss of funds.",copy:"Copy address",copied:"Address copied",
      qrInfo:"The QR code contains only the public address. Select the correct currency and network in your own wallet, then verify the address.",
      qr:"Receiving address QR code",copyError:"Copy failed. Copy manually and verify the full address.",
      qrError:"Could not generate a QR code. Check the address above.",invalid:"This option is unavailable.",
      empty:"Sponsorship is not available yet. Thank you for using Aurenza!",
      reminder:"You’ve been using this browser for 30 days. Enjoying it? Consider sponsoring US$10 to help keep the project free, open-source and independent.",
      never:"Never remind me",reminderLabel:"Sponsorship reminder",
      inactive:"No sponsorship options are available. No days are counted or reminders shown. You can opt out in advance.",
      reminderInfo:"Show once on this page after 30 days of use. The day count stays on this device."
    }
  };
  const labels = {
    USDT_TRC20:"USDT – TRC20 (TRON)", USDT_ERC20:"USDT – ERC20 (Ethereum)",
    USDT_BEP20:"USDT – BEP20 (BNB Smart Chain)", USDC_ERC20:"USDC – ERC20 (Ethereum)"
  };
  const config = await loadConfig();
  const wallets = config.cryptoWallets || {};
  const dialog = $("sponsor");
  const text = (id,value) => { $(id).textContent = value; };
  const error = key => {
    const target = dialog.open ? $("failure") : $("error");
    target.textContent = key ? lang[key] : "";
    target.hidden = !key;
  };
  let lang;
  function language(code) {
    code = /^zh/i.test(code) ? "zh" : "en";
    lang = strings[code];
    document.documentElement.lang = code === "zh" ? "zh-CN" : "en";
    document.title = "Aurenza · " + lang.help;
    for (const node of document.querySelectorAll("[data-text]")) node.textContent = lang[node.dataset.text];
    for (const node of document.querySelectorAll(".language")) node.value = code;
    $("qr").setAttribute("aria-label",lang.qr);
    $("close").setAttribute("aria-label",lang.later);
    text("copied","");error();updateAmount();
  }
  for (const node of document.querySelectorAll(".language")) node.onchange = () => {
    language(node.value);
    if (!privateMode) prefs.setStringPref("aurenza.help.language",node.value);
  };
  const updateTheme = () => document.documentElement.dataset.theme = prefs.getStringPref("serein.theme","auto");
  updateTheme();
  prefs.addObserver("serein.theme",updateTheme);
  window.addEventListener("unload",()=>prefs.removeObserver("serein.theme",updateTheme),{once:true});

  // Only validated destinations from the immutable configuration enter this path.
  function openExternal(url) {
    const ref = Components.classes["@mozilla.org/referrer-info;1"].createInstance(Components.interfaces.nsIReferrerInfo);
    ref.init(Components.interfaces.nsIReferrerInfo.EMPTY,false,null);
    win.openWebLinkIn(url,"tab",{allowInheritPrincipal:false,referrerInfo:ref,inBackground:false,
      triggeringPrincipal:Services.scriptSecurityManager.createNullPrincipal({}),openerBrowser:null});
  }
  $("guide").onclick = () => {
    try {
      const url = new URL("preferences",Services.urlFormatter.formatURLPref("app.support.baseURL"));
      if (url.origin !== "https://support.mozilla.org" || url.username || url.password) throw Error();
      openExternal(url.href);
    } catch { error("invalid"); }
  };
  $("build").textContent="Aurenza 0.7.0-rc.1 · Gecko "+Services.appinfo.platformVersion;
  $("about").onclick = () => win.openTrustedLinkIn("about:buildconfig","tab");
  $("troubleshoot").onclick = () => win.openTrustedLinkIn("about:support","tab");
  for (const [key,provider,action] of [
    ["githubSponsorsUrl","GitHub Sponsors","github"],["kofiUrl","Ko-fi","choose"],
    ["buyMeACoffeeUrl","Buy Me a Coffee","choose"],["paypalUrl","PayPal","choose"]
  ]) {
    const href = safeURL(key,config[key]);
    if (!href) continue;
    const button = document.createElement("button");
    button.className = action === "github" ? "provider primary" : "provider";
    button.id = key;
    button.title = href;
    const label = document.createElement("b"), name = document.createElement("span");
    label.dataset.text = action;
    name.textContent = provider;
    button.append(label,name,$("guide").lastElementChild.cloneNode(true));
    button.onclick = () => {
      try {
        const target = safeURL(key,config[key]);
        if (!target || target !== href) throw Error();
        openExternal(target);
      } catch { error("invalid"); }
    };
    $("providers").append(button);
  }
  function updateAmount(){
    const amount=$("amount").value;
    const label=$("githubSponsorsUrl")?.querySelector("b");
    if(label)label.textContent=amount?(lang===strings.zh?"赞助 US$":"Support Development — $")+amount:lang.choose;
    const note=$("platformNote");
    note.textContent=(amount?"US$"+amount+" · ":"")+lang.platform;
  }
  $("amount").onchange=updateAmount;
  $("suggestions").hidden = $("platformNote").hidden = $("providers").hidden = !$("providers").childElementCount;
  for (const key of Object.keys(wallets)) $("network").add(new Option(labels[key],key));
  $("crypto").hidden = !$("network").options.length;
  $("empty").hidden = !$("providers").hidden || !$("crypto").hidden;
  function selected() {
    const key = $("network").value;
    if (!Object.hasOwn(wallets,key) || !validAccount(key,wallets[key])) throw Error();
    return wallets[key];
  }
  function clearAddress() {
    $("qr").hidden = true;
    $("qr").width = 0;
    $("copy").disabled = true;
    for (const id of ["address","addressLabel","copied"]) text(id,"");
    error();
  }
  function showAddress() {
    clearAddress();
    let value;
    try { value = selected(); } catch { error("invalid"); return; }
    text("address",value);
    text("addressLabel",labels[$("network").value]);
    $("copy").disabled = false;
    try {
      const code = ChromeUtils.importESModule("moz-src:///third_party/js/qrcode/qrcode.mjs").default(0,"M");
      code.addData(value);code.make();
      const n = code.getModuleCount(), size = 6, canvas = $("qr");
      canvas.width = canvas.height = (n+8)*size;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "white";ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle = "black";
      for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
        if (code.isDark(y,x)) ctx.fillRect((x+4)*size,(y+4)*size,size,size);
      }
      canvas.hidden = false;
    } catch { error("qrError"); }
  }
  $("copy").onclick = () => {
    text("copied","");
    try {
      const value = selected();
      if ($("address").textContent !== value || $("payment").hidden || !dialog.open) throw Error();
      Components.classes["@mozilla.org/widget/clipboardhelper;1"]
        .getService(Components.interfaces.nsIClipboardHelper).copyString(value);
      text("copied",lang.copied);
    } catch { error("copyError"); }
  };
  $("network").onchange = showAddress;
  function expand(open) {
    $("openCrypto").setAttribute("aria-expanded",String(open));
    $("payment").hidden = !open;
    if (open) {
      showAddress();
      $("crypto").scrollIntoView({block:"nearest"});
    } else clearAddress();
  }
  $("openCrypto").onclick = () => expand($("payment").hidden);
  const open = () => {
    $("notice").hidden = true;
    expand(false);
    $("amount").value="10";updateAmount();
    dialog.showModal();dialog.scrollTop = 0;
  };
  $("see").onclick = $("support").onclick = open;
  $("close").onclick = $("later").onclick = () => dialog.close();
  dialog.onclose = () => {
    expand(false);
    if ($("empty").hidden) Reminder.defer(win);
    $("support").focus({preventScroll:true});
  };
  $("options").hidden = privateMode;
  if (!$("empty").hidden) $("options").querySelector("small").dataset.text = "inactive";
  const updateReminder = () => {
    $("reminders").checked = Reminder.enabled;
    if (!Reminder.enabled) $("notice").hidden = true;
  };
  updateReminder();
  if (!privateMode) {
    prefs.addObserver("aurenza.support.reminders",updateReminder);
    window.addEventListener("unload",()=>prefs.removeObserver("aurenza.support.reminders",updateReminder),{once:true});
  }
  $("reminders").onchange = () => {
    if (privateMode) return;
    Reminder.enabled = $("reminders").checked;
    $("notice").hidden = true;
  };
  $("never").onclick = () => {
    if (!privateMode) Reminder.enabled = false;
    $("notice").hidden = true;
  };
  $("dismiss").onclick = () => { Reminder.defer(win);$("notice").hidden = true; };
  language(prefs.getStringPref("aurenza.help.language",Services.locale.appLocaleAsBCP47));
  document.querySelector("main").hidden = false;
  function notice() {
    window.requestIdleCallback(() => {
      if (dialog.open || !$("notice").hidden || !Reminder.claim(win,document)) return;
      $("notice").hidden = false;
      // Leaving this page or entering fullscreen retires the once-only notice.
      const controller = new AbortController();
      const hide = () => { $("notice").hidden = true;controller.abort(); };
      for (const [target,type] of [[document,"visibilitychange"],[window,"pagehide"],
          [win,"fullscreen"],[win,"deactivate"],[win,"MozDOMFullscreen:Entered"],
          [win.gBrowser.tabContainer,"TabOpen"]]) {
        target.addEventListener(type,hide,{signal:controller.signal});
      }
    });
  }
  if (!privateMode && $("empty").hidden) {
    if (document.readyState === "complete") notice();
    else window.addEventListener("pageshow",notice,{once:true});
  }
})();
