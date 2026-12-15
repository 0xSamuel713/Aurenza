// SPDX-License-Identifier: MPL-2.0
import { Shield } from "resource:///modules/Serein.sys.mjs";
export class SereinElementsParent extends JSWindowActorParent {
  receiveMessage({name}) {
    const ctx=this.browsingContext,uri=ctx.currentWindowGlobal?.documentURI;
    if(name!=="Selectors"||!Shield.active||!uri||ctx!==ctx.top||!(uri.schemeIs("https")||uri.schemeIs("http")))return {rules:[]};
    const host=uri.asciiHost.toLowerCase().replace(/\.$/,"");
    const pvt=!!(ctx.usePrivateBrowsing||ctx.originAttributes?.privateBrowsingId);
    return {rules:Shield.selectors(host,pvt),scriptlets:!!(Shield.settings(host,pvt).features&32)};
  }
}
