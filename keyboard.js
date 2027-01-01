// Phones: iOS lifts the bottom tabs on top of the keyboard, where they cover what you are typing into.
// This hides them while the keyboard is up (look.css, body.typing) and brings them back when it goes. Used by both apps.
(function(){
  const touch=matchMedia('(pointer:coarse)'),vv=window.visualViewport;
  const root=document.documentElement;
  addEventListener('touchstart',()=>root.classList.add('tapped'),{passive:true,capture:true});
  addEventListener('keydown',e=>{if(e.key==='Tab'||e.key.startsWith('Arrow'))root.classList.remove('tapped')},true);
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

// iPhone Home Screen app: on opening, or coming back to it, iOS sometimes gets the page's place on the screen wrong. Two faults:
// 1. It puts the page below the clock but still asks for room for the clock, so there is a gap above the header. .below-clock
//    (look.css) takes that room away. Before iOS 26 the page stays under the clock when this happens, so it still needs the room.
// 2. It leaves the page pulled out of place, so it is drawn in one spot and taps land in another (dead bottom tabs). A tiny
//    scroll there and back makes iOS line them up again.
// Neither can be made to happen in a test browser. The last odd opening is noted on this phone and shown under Settings.
(function(){
  if(!navigator.standalone||window.top!==window)return;
  const root=document.documentElement,vv=window.visualViewport,KEY='pl_screen',ios26=!!window.CSS&&CSS.supports('animation-timeline:scroll()');
  let busy=false,touching=false,timers=[];
  const typing=()=>document.body&&document.body.classList.contains('typing');
  const moved=()=>Math.round(Math.min(0,window.scrollY)||(vv&&vv.scale===1?vv.offsetTop:0));
  function note(short,more){
    const t=[new Date().toLocaleString('en-AU'),screen.width+'x'+screen.height,'page '+innerHeight,'top '+(parseFloat(getComputedStyle(root).outlineOffset)||0),'moved '+moved(),short?'below clock':'',more||'','iOS '+(ios26?'26+':'older')].filter(Boolean).join(' · ');
    try{localStorage.setItem(KEY,t)}catch(e){}
  }
  function room(){
    if(typing())return;
    const top=parseFloat(getComputedStyle(root).outlineOffset)||0;
    const short=ios26&&innerHeight>innerWidth&&top>=20&&Math.abs(screen.height-innerHeight-top)<=3;
    if(short===root.classList.contains('below-clock'))return;
    const y=window.scrollY;root.classList.toggle('below-clock',short);if(short)note(true);
    if(y<=1&&!touching)window.scrollTo(0,0);
    window.dispatchEvent(new Event('resize'));
  }
  function nudge(){
    if(busy||touching||typing()||!document.body)return;
    const off=moved();if(off)note(false);
    if(window.scrollY>1&&!off)return;   // already scrolled down, so iOS has lined it up
    const y=Math.max(0,window.scrollY);busy=true;
    root.style.minHeight='calc(100vh + 4px)';   // room to move, even on a page that fits the screen
    window.scrollTo(0,y+2);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{root.style.minHeight='';if(!touching&&Math.abs(window.scrollY-y)<80)window.scrollTo(0,y);busy=false}));
  }
  function settle(){timers.forEach(clearTimeout);timers=[0,250,800,1800,3500].map(ms=>setTimeout(()=>{room();nudge()},ms))}
  addEventListener('touchstart',()=>{touching=true},{passive:true,capture:true});
  // If a tap on the bottom tabs still lands somewhere else, press the tab that is under the finger. It goes by where the finger
  // is on the glass, so it does nothing while the tabs work: then the tap has already landed on one of them.
  let from=null;
  addEventListener('touchstart',e=>{const t=e.touches[0];from=e.touches.length===1?{x:t.screenX,y:t.screenY,at:Date.now()}:null},{passive:true,capture:true});
  addEventListener('touchend',e=>{
    const t=e.changedTouches[0],f=from,on=e.target&&e.target.closest?e.target:null;from=null;
    if(!f||innerHeight<innerWidth||typing()||Date.now()-f.at>600||Math.hypot(t.screenX-f.x,t.screenY-f.y)>10||t.screenY<screen.height-64)return;
    if(!on||on.closest('.nav-tab,.vtab,button,a,input,select,textarea,label,summary,[onclick],[role=button],.modal')||document.querySelector('.modal.open'))return;
    const tab=[...document.querySelectorAll('.nav-tab,.vtab')].find(x=>{const r=x.getBoundingClientRect();return r.width&&t.clientX>=r.left&&t.clientX<r.right&&r.top>innerHeight/2});
    if(!tab)return;
    const r=tab.getBoundingClientRect(),top=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);
    if(!top||!tab.contains(top))return;   // something is open over the tabs
    note(false,'tap missed by '+Math.round(t.screenY-t.clientY));
    e.preventDefault();tab.click();settle();
  },{passive:false,capture:true});
  ['touchend','touchcancel'].forEach(t=>addEventListener(t,()=>{touching=false},{passive:true,capture:true}));
  addEventListener('resize',e=>{if(e.isTrusted)room()});
  addEventListener('orientationchange',settle);addEventListener('pageshow',settle);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){touching=false;settle()}});
  addEventListener('typing',()=>{if(!typing())setTimeout(()=>{if(moved())settle()},350)});   // the keyboard can leave it out of place too
  document.addEventListener('DOMContentLoaded',()=>{
    settle();
    const s=document.getElementById('tab-settings');let t='';try{t=localStorage.getItem(KEY)||''}catch(e){}
    if(s&&t){const d=document.createElement('p');d.style.cssText='font-size:12px;color:var(--tx5);text-align:center;padding:14px 0';d.textContent='Screen check: '+t;s.appendChild(d)}
  });
  room();
})();
