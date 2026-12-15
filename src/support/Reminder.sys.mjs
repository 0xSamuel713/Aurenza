// SPDX-License-Identifier: MPL-2.0
// Ordinary windows only. Count distinct active calendar days, not time since install.
const prefs = Services.prefs;
const prefix = "aurenza.support.";
const day = 86400000;
const attached = new WeakSet();
function dateNumber(now) {
  const d = new Date(now);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / day;
}
function ordinary(win) {
  return !win.closed && !prefs.getBoolPref("serein.isolated",false) &&
    !win.PrivateBrowsingUtils.isWindowPrivate(win);
}
export const Reminder = {
  get enabled() { return prefs.getBoolPref(prefix+"reminders",true); },
  set enabled(value) {
    prefs.setBoolPref(prefix+"reminders",!!value);
    if (value && !this.shown && prefs.getBoolPref(prefix+"available",false)) {
      for (const win of Services.wm.getEnumerator("navigator:browser")) {
        if (win.gBrowser?.tabContainer) this.attach(win);
      }
    }
  },
  get shown() { return prefs.getBoolPref(prefix+"shown",false); },
  attach(win) {
    if (attached.has(win) || !ordinary(win)) return;
    attached.add(win);
    const record = () => {
      if (!this.enabled || this.shown || !ordinary(win) || win.document.hidden) return;
      const today = dateNumber(Date.now());
      if (today <= prefs.getIntPref(prefix+"lastDay",0)) return;
      prefs.setIntPref(prefix+"lastDay",today);
      prefs.setIntPref(prefix+"days",Math.min(30,prefs.getIntPref(prefix+"days",0)+1));
    };
    win.addEventListener("activate",record);
    win.gBrowser.tabContainer.addEventListener("TabSelect",record);
    record();
  },
  defer(win) {
    if (this.enabled && ordinary(win) && !this.shown) prefs.setStringPref(prefix+"after",String(Date.now()+90*day));
  },
  // Never inspect checkout contents. Only offer the inline notice when every
  // browser tab is a local, non-transactional page and no other dialog is open.
  safeContext(win,doc) {
    if (!ordinary(win) || doc.hidden || !doc.hasFocus() || win.gBrowser.selectedBrowser.contentDocument !== doc) return false;
    for (const w of Services.wm.getEnumerator("navigator:browser")) {
      if (!ordinary(w) || w.fullScreen || w.document.fullscreenElement ||
          w.document.querySelector("dialog[open], panel[state='open']")) return false;
      for (const b of w.gBrowser.browsers) {
        if (b.webProgress?.isLoadingDocument ||
            !/^(?:about:preferences|chrome:\/\/serein\/content\/(?:home|help)\.html)(?:#.*)?$/.test(b.currentURI.spec)) return false;
      }
    }
    return true;
  },
  claim(win,doc) {
    if (!this.enabled || this.shown || prefs.getIntPref(prefix+"days",0)<30 ||
        !(Date.now() >= Number(prefs.getStringPref(prefix+"after","0"))) ||
        !this.safeContext(win,doc)) return false;
    prefs.setBoolPref(prefix+"shown",true);
    return true;
  }
};
