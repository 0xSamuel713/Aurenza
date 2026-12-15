// SPDX-License-Identifier: MPL-2.0
// Run before first XUL layout. Keep the signed Gecko executable untouched.
// Site-specific taskbar tabs supply their own icon and group.
import {png} from "resource:///modules/WindowIcons.sys.mjs";
const images = new Map();
function icon(width) {
  const size = Object.keys(png).find(n => n >= width) || "96";
  if (!images.has(size)) {
    const bytes = atob(png[size]);
    images.set(size, Cc["@mozilla.org/image/tools;1"].getService(Ci.imgITools)
      .decodeImageFromBuffer(bytes, bytes.length, "image/png"));
  }
  return images.get(size);
}
export function applyWindowBrand(win) {
  if (Services.env.get("MOZ_HEADLESS") === "1" ||
      win.document.documentElement.hasAttribute("taskbartab")) return;
  const hwnd = win.docShell.treeOwner.QueryInterface(Ci.nsIInterfaceRequestor)
    .getInterface(Ci.nsIBaseWindow).nativeHandle;
  if (!hwnd || !Number(hwnd)) return;
  try {
    const scale = win.devicePixelRatio || 1;
    Cc["@mozilla.org/windows-ui-utils;1"].getService(Ci.nsIWindowsUIUtils)
      .setWindowIcon(win, icon(16 * scale), icon(32 * scale));
  } catch (error) {
    console.error("Aurenza window icon", error);
  }
  try {
    Cc["@mozilla.org/windows-taskbar;1"].getService(Ci.nsIWinTaskbar)
      .setGroupIdForWindow(win, "Aurenza.Browser.Desktop");
  } catch (error) {
    console.error("Aurenza taskbar identity", error);
  }
}
