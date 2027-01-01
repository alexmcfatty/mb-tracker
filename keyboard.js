// Phones: iOS lifts the bottom tabs on top of the keyboard, where they cover what you are typing into.
// This hides them while the keyboard is up (look.css, body.typing) and brings them back when it goes. Used by both apps.
(function(){
  const touch=matchMedia('(pointer:coarse)'),vv=window.visualViewport;
  const types=/^(text|search|email|password|number|tel|url)$/;
  const box=e=>e&&(e.tagName==='TEXTAREA'||e.isContentEditable||(e.tagName==='INPUT'&&types.test(e.type)))&&!e.readOnly;
  let full=vv?vv.height:0,width=innerWidth,wait;
  const up=()=>vv&&full-vv.height*vv.scale>110;
  // The page hears about it as a 'typing' event, with the height left above the keyboard (0 while that isn't known yet)
  const set=on=>{document.body.classList.toggle('typing',on);window.dispatchEvent(new CustomEvent('typing',{detail:on&&up()?vv.height:0}))};
  document.addEventListener('focusin',e=>{
    if(!touch.matches||!box(e.target))return;
    clearTimeout(wait);set(true);
    // No keyboard came up (a separate one is connected, or the app put the cursor there itself): keep the tabs
    wait=setTimeout(()=>set(!vv||up()),700);
  });
  document.addEventListener('focusout',()=>{clearTimeout(wait);wait=setTimeout(()=>{if(!box(document.activeElement))set(false)},80)});
  if(vv)vv.addEventListener('resize',()=>{
    if(innerWidth!==width){width=innerWidth;full=0}          // turned sideways: measure again
    full=Math.max(full,vv.height*vv.scale);
    if(touch.matches&&box(document.activeElement)){clearTimeout(wait);wait=setTimeout(()=>set(up()),120)}   // closed with the cursor still in the box
  });
})();
