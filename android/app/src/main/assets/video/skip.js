// SPDX-License-Identifier: MPL-2.0
// Only use the player's enabled skip control. Never seek, mute or change speed.
(()=>{
  let player,last,frame,watching=false;
  const selector="button:is(.ytp-skip-ad-button,.ytp-ad-skip-button,.ytp-ad-skip-button-modern)";
  function eligible(button){
    return !button.disabled&&!button.closest('[hidden],[aria-hidden="true"],[aria-disabled="true"]')&&
      button.getClientRects().length&&getComputedStyle(button).visibility==="visible"&&
      (!button.checkVisibility||button.checkVisibility({opacityProperty:true,visibilityProperty:true}));
  }
  function check(){
    frame=0;
    if(!player?.isConnected||document.hidden){last=null;return;}
    const showing=player.classList.contains("ad-showing")||player.classList.contains("ad-interrupting");
    if(showing!==watching){
      watching=showing;
      observe();
    }
    if(!showing){last=null;return;}
    const button=Array.from(player.querySelectorAll(selector)).find(eligible);
    if(!button){last=null;return;}
    if(button!==last){ last=button;button.click(); }
  }
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(check);};
  const observer=new MutationObserver(schedule);
  function observe(){
    observer.disconnect();
    if(player)observer.observe(player,watching?{subtree:true,childList:true,attributes:true,
      attributeFilter:["class","hidden","aria-hidden","aria-disabled","disabled","style"]}:
      {attributes:true,attributeFilter:["class"]});
  }
  function bind(event){
    // Shorts keeps multiple players mounted. Prefer the video actually starting.
    const source=event?.target?.closest?.(".html5-video-player,#movie_player");
    const next=(source&&event.type==="playing"?source:null)||
      document.querySelector(":is(ytd-reel-video-renderer,ytm-reel-video-renderer):is([is-active],[active]) .html5-video-player")||
      source||document.querySelector("#movie_player,.html5-video-player");
    if(next!==player){
      player=next;last=null;watching=false;observe();
    }
    schedule();
  }
  for(const event of ["DOMContentLoaded","yt-navigate-finish","yt-page-data-updated","yt-reel-active-item-changed",
                      "loadedmetadata","playing","ended","visibilitychange"])
    document.addEventListener(event,bind,true);
  window.addEventListener("pageshow",bind);
  window.addEventListener("pagehide",()=>{
    observer.disconnect();cancelAnimationFrame(frame);frame=0;player=last=null;
  });
})();
