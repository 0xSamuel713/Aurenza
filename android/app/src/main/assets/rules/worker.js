// SPDX-License-Identifier: MPL-2.0
importScripts("engine.js");
self.onmessage=({data:{text,id}})=>{
  try {
    const {binary,elements,count,popupCount,version,ignored,duplicates}=AurenzaFilters.compile(text,id);
    self.postMessage({id,version,count:count-popupCount,elements,binary:binary.toBase64(),
      ignored:ignored+popupCount,duplicates});
  }catch{ self.postMessage(null); }
};
