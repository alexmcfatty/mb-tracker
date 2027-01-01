// First sign-in tour for paid accounts, and the "Show me around" button on the Learn tab.
// Loaded on demand by openTour() in index.html. It points at the real screens and changes nothing itself: the example bet
// and bonus are only drawn on the page, never saved. The bookies and turnover steps leave those two real settings usable,
// so anything saved there is the student pressing the app's own buttons. All that is kept is a "seen" mark on this device.
(function(){
  if(window.startTour)return;   // loaded twice when the button is tapped again on slow signal: one tour is enough
  const $=s=>document.querySelector(s);
  const phone=()=>window.innerWidth<=680;
  const acc=id=>{const c=$('#acc-'+id);if(c&&!c.classList.contains('open'))toggleAcc(id);return()=>{if(c&&c.classList.contains('open'))toggleAcc(id);};};

  // Drawn only when the list is empty, so a real bet is never covered. The returned function puts the real list back.
  function exampleBet(){
    if(ls(K.bets,[]).some(b=>b.result==='Pending'&&!b.deleted))return;
    const b=(t,c)=>`<button class="btn btn-sm" tabindex="-1" style="border:2px solid var(${c});color:var(${c});background:transparent">${t}</button>`;
    const el=$('#pending-bets-list');
    el.innerHTML=`<table class="bet-cards"><thead><tr><th>Bookie</th><th>Type</th><th>Stake</th><th>Odds</th><th>Settle (example)</th></tr></thead><tbody><tr>
      <td class="bc-name">Sportsbet</td><td>Money Back 2nd/3rd</td><td data-l="Stake">$50.00</td><td data-l="Odds">3.4</td>
      <td class="bc-wide"><div class="flex gap-1 items-center" style="gap:6px">${b('W','--up')}${b('L','--down')}${b('B','--acc')}${b('V','--tx3')}</div></td></tr></tbody></table>`;
    el.scrollLeft=el.scrollWidth;
    return renderPendingBets;
  }
  function exampleBonus(){
    if(activeBonuses().some(b=>b.result==='Pending'))return;
    $('#pending-list').innerHTML=`<div class="pcard"><div class="pinfo"><div class="pname">Sportsbet</div><div class="pamount">$50.00</div><div class="ptype">Example</div></div>
      ${renderPcardActions({id:'tour-example',bonusAmount:50},'<option>Horses</option>')}</div>`;
    return renderBonuses;
  }

  const STEPS=[
    {title:'Welcome. Here is how the app works',
      body:'Three parts: set it up, log a bet, and find your lessons. It takes about 3 minutes, and nothing you see here gets logged.'},

    {part:'Set up',tab:'settings',at:'.nav-tab[data-tab="settings"]',title:'Start in Settings',
      body:'You only need three things in here. The rest can stay as it is until your coach brings it up.'},
    {part:'Set up',tab:'settings',at:'#acc-bookies',open:()=>acc('bookies'),use:true,title:'Add your bookies',
      body:'Type the bookie with your initials after it, like <b>TAB&nbsp;-&nbsp;AM</b>, then tap <b>Add</b>. Do it now for each bookie you have. You can only log a bet with a bookie on this list.<br><br>Why initials? There are ways to scale up to more accounts later on, and this keeps them easy to tell apart.'},
    {part:'Set up',tab:'settings',at:'#acc-bonus-method',open:()=>acc('bonus-method'),use:true,title:'Keep this on Lay',
      body:'This is how you turn bonus bets into cash. In this course we always lay, so <b>Lay (Betfair)</b> should be the one selected. If it isn\'t, tap it now. The lay bet video in Learn shows you how it works.'},
    {part:'Set up',tab:'settings',at:'#acc-promos',open:()=>acc('promos'),title:'Check your promo types',
      body:'These are the names you pick from when you log a promo bet. The common ones are already here. If a promo is missing, add its name at the bottom of this list.'},

    {part:'Log a bet',tab:'logbet',at:'.nav-tab[data-tab="logbet"]',title:'Log every bet here',
      body:'Do it as soon as the bet is on, while you still have the bookie open.'},
    {part:'Log a bet',tab:'logbet',at:['#cat-promo-btn','#cat-nonpromo-btn'],open:()=>{setBetCat('promo');},title:'Promo or Non-Promo',
      body:'<b>Promo</b> is a bet you placed for a bookie\'s offer. <b>Non-Promo</b> is any other bet.'},
    {part:'Log a bet',tab:'logbet',at:'#tab-logbet .form-grid',title:'Fill in the bet',
      body:'Start typing the bookie and promo, then tap the match. Add your stake and the odds you got. Leave <b>BSP</b> empty on promo bets for now. You\'ll learn about it from the AI coach in the Learn tab.'},
    {part:'Log a bet',tab:'logbet',at:'#rbtns-div',title:'Tapping a result saves the bet',
      body:'There is no save button, so fill in everything else first.<br><br>Not run yet? Tap <b>Pending</b>. If it has finished, tap how it went. <b>Bonus</b> means it lost but you got a bonus bet back.'},
    {part:'Log a bet',tab:'logbet',at:'#pending-bets-list',open:exampleBet,title:'Settle it when it finishes',
      body:'Pending bets wait here. Tap <b>W</b> for a win, <b>L</b> for a loss, <b>B</b> if you got a bonus bet back, or <b>V</b> if it was voided.'},
    {part:'Log a bet',tab:'logbet',at:'#today-bets',up:true,title:'Made a mistake?',
      body:'Every bet you log shows in Bet History. Tap <b>Edit</b> on it to change it, or to find the bin that deletes it.'},
    {part:'Log a bet',tab:'bonuses',at:'#pending-list',open:exampleBonus,title:'Your bonus bets land here',
      body:()=>'When you tap Bonus or B, the bonus bet appears in this tab by itself. Once you have used it, fill in '+(getBonusTurnoverMethod()==='lay'?'the back odds and lay odds you got':'its odds')+'. When it finishes, tap <b>Win</b> or <b>Loss</b> for how the bookie bet went.<br><br>For a deposit bonus, use <b>+ Add Bonus</b> above this list.'},
    {part:'Log a bet',tab:'balances',at:'.nav-tab[data-tab="balances"]',title:'Keep your balances right',
      body:'Each bookie you added is on this tab. Tap <b>Dep</b> when you put money in and <b>With</b> when you take it out. Bets you log move the balance for you.'},

    {part:'Learn',tab:'agent',at:'.nav-tab[data-tab="agent"]',title:'Your lessons are in Learn',
      body:'Videos, practice and the AI coach are all on this one tab.'},
    {part:'Learn',tab:'agent',open:()=>setLearn('more'),at:['#learn-cp-row','#learn-video-row'],title:'Watch the videos',
      body:'Tap one to play it, and the cross to close it. Swipe sideways if there are more. You see the videos for your checkpoint (CP), and more open when your coach moves you up.'},
    {part:'Learn',tab:'agent',open:()=>setLearn('more'),at:'#learn-pp .pp-top',title:'Practise before you use real money',
      body:'This is a made-up bookie and a made-up betting exchange that works like Betfair. <b>Walkthrough</b> shows you every step of turning a bonus bet into cash. <b>Sim</b> gives you race after race to try yourself, then tells you what you got right and wrong.'},
    {part:'Learn',tab:'agent',open:()=>setLearn('more'),at:'#learn-pp .pp-list button',title:'Stuck on one part? Open just that',
      body:'Each topic takes a minute or two and ends with a quick question. It gets a tick once you\'ve answered it, so you can see what\'s left.'},
    {part:'Learn',tab:'agent',open:()=>setLearn('more'),at:'#learn-practice-row',title:'Quick games',
      body:'Three short games for when you want to check you\'ve got it: is this bet valid, pick the lay, and use the calculator.'},
    {part:'Learn',tab:'agent',open:()=>setLearn('chat'),at:['#agent-input','#agent-send-btn'],title:'Stuck? Ask the AI coach',
      body:'Type your question and tap <b>Send</b>. It can see the bets you have logged, so you can ask about your own. It can also open the right practice for you. It can get things wrong, so check with your coach if you are unsure.'},

    {title:'That\'s everything you need',last:true,
      body:()=>(hasBookie()?'Log your first bet when you\'re ready.':'Next, add your first bookie so you can log a bet.')+' To see this again, open <b>Learn</b> and tap <b>Show me around the app</b>.'}
  ];
  const hasBookie=()=>ls(K.bookies,[]).some(b=>b.active);

  const CSS=`#tour-dim{position:fixed;inset:0;z-index:8000;background:#000000b8}
#tour-stop{position:fixed;inset:0;z-index:8001}
#tour-ring{position:fixed;z-index:8002;border:2px solid var(--red);border-radius:14px;pointer-events:none}
#tour-card{position:fixed;z-index:8003;width:380px;max-width:calc(100vw - 24px);max-height:70vh;overflow-y:auto;background:var(--surf);border-radius:22px;box-shadow:var(--pop);padding:20px;color:var(--tx)}
#tour-card h3{font-size:17px;font-weight:700;line-height:1.3;margin:0 0 8px}
#tour-card h3:focus{outline:none}
#tour-card p{font-size:14px;line-height:1.55;color:var(--tx2);margin:0 0 16px}#tour-card p b{color:var(--tx)}
.tour-top{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:12px;color:var(--tx4);margin-bottom:8px}
.tour-top button{background:none;border:0;color:var(--tx3);font:inherit;text-decoration:underline;cursor:pointer;padding:6px 0 6px 12px}
.tour-row{display:flex;justify-content:space-between;gap:10px}#tour-card .tour-row .btn{font-size:14px;padding:11px 18px}
#tour-card .tour-row .btn-p{margin-left:auto}
body.touring .content{padding-bottom:75vh}body.touring .content .content{padding-bottom:18px}`;

  let steps=STEPS,i=0,on=false,undo=null,dim,stop,ring,card,watch;
  const seenKey=()=>'mb_tour_seen_'+(_syncUser?_syncUser.id:'');
  const targets=s=>[].concat(s.at||[]).map($).filter(e=>e&&e.offsetParent!==null);

  function box(s){
    const rs=targets(s).map(e=>e.getBoundingClientRect());
    if(!rs.length)return null;
    return{l:Math.min(...rs.map(r=>r.left)),t:Math.min(...rs.map(r=>r.top)),r:Math.max(...rs.map(r=>r.right)),b:Math.max(...rs.map(r=>r.bottom))};
  }
  // The card sits under the highlighted part (along the bottom on a phone). The highlight stops short of the card.
  function place(){
    if(!on)return;
    const s=steps[i],r=box(s),W=document.documentElement.clientWidth,H=window.innerHeight,cw=card.offsetWidth,ch=card.offsetHeight;
    if(!r){
      dim.style.clipPath='none';ring.style.display='none';
      card.style.left=(W-cw)/2+'px';card.style.top=Math.max(12,(H-ch)/2)+'px';return;
    }
    // On a phone the tabs are along the bottom, so the card goes above anything down there
    const low=phone()&&r.t>H*.7,top=low?r.t-ch-18:phone()?H-ch-12:Math.min(r.b+18,H-ch-12);
    const l=Math.max(2,r.l-6),t=Math.max(2,r.t-6),R=Math.min(W-2,r.r+6),b=low?Math.min(H-2,r.b+6):Math.max(t+20,Math.min(r.b+6,top-8));
    card.style.top=Math.max(12,top)+'px';
    card.style.left=(phone()?(W-cw)/2:Math.max(12,Math.min(r.l,W-cw-12)))+'px';
    ring.style.cssText=`display:block;left:${l}px;top:${t}px;width:${R-l}px;height:${b-t}px`;
    // The hole in the dimming also lets taps through, which only the "use" steps want: #tour-stop covers the rest
    dim.style.clipPath=`polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${l}px ${t}px,${R}px ${t}px,${R}px ${b}px,${l}px ${b}px,${l}px ${t}px)`;
  }
  function go(n){
    if(undo){undo();undo=null;}
    i=n;const s=steps[i],end1=s.last||i===steps.length-1;
    if(s.tab)showTab(s.tab);
    if(s.open)undo=s.open()||null;
    const nav=$('.nav'),page=document.querySelector('body>.content');
    nav.inert=true;page.inert=!s.use;stop.style.display=s.use?'none':'block';
    const body=typeof s.body==='function'?s.body():s.body;
    card.innerHTML=`<div class="tour-top"><span>${s.part?s.part+' · ':''}${i+1} of ${steps.length}</span>${end1?'':'<button type="button" data-go="end">Skip</button>'}</div>
      <h3 id="tour-title" tabindex="-1">${s.title}</h3><p>${body}</p>
      <div class="tour-row">${i?'<button type="button" class="btn btn-s" data-go="back">Back</button>':''}
      <button type="button" class="btn btn-p" data-go="${s.last?'finish':end1?'done':'next'}">${s.last?(hasBookie()?'Log my first bet':'Add my first bookie'):end1?'Done':i||s.part?'Next':'Show me around'}</button></div>`;
    const tab=s.tab&&$(`.nav-tab[data-tab="${s.tab}"]`),tabs=$('.nav-tabs');
    if(tab)tabs.scrollLeft=tab.offsetLeft-tabs.offsetLeft-(tabs.clientWidth-tab.offsetWidth)/2;
    const el=targets(s)[0];
    const sc=el&&el.closest('#learn-more');   // on a phone this part of Learn scrolls inside the page
    if(sc)sc.scrollTop+=el.getBoundingClientRect().top-sc.getBoundingClientRect().top-10;
    if(el&&!nav.contains(el))window.scrollTo(0,el.getBoundingClientRect().top+window.scrollY-nav.offsetHeight-(s.up?90:22));
    else window.scrollTo(0,0);
    watch.disconnect();targets(s).forEach(e=>watch.observe(e));watch.observe(card);
    place();
    $('#tour-title').focus({preventScroll:true});
  }
  function end(next){
    if(!on)return;
    if(undo){undo();undo=null;}
    on=false;watch.disconnect();
    const all=steps===STEPS;if(all)try{localStorage.setItem(seenKey(),'1');}catch(e){}
    [dim,stop,ring,card].forEach(e=>e.remove());
    document.body.classList.remove('touring');
    $('.nav').inert=false;document.querySelector('body>.content').inert=false;
    document.removeEventListener('keydown',keys);window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true);
    if(!all){showTab('agent');setLearn('more');}
    else if(next==='finish'&&!hasBookie()){showTab('settings');acc('bookies');}
    else showTab(next==='finish'?'logbet':'dashboard');
    window.scrollTo(0,0);
  }
  function keys(e){if(e.key==='Escape')end();}

  window.startTour=function(part){
    if(on)return;
    on=true;steps=part?STEPS.filter(s=>s.part===part):STEPS;
    if(!$('#tour-css'))document.head.insertAdjacentHTML('beforeend',`<style id="tour-css">${CSS}</style>`);
    const add=id=>{const e=document.createElement('div');e.id=id;document.body.appendChild(e);return e;};
    dim=add('tour-dim');stop=add('tour-stop');ring=add('tour-ring');card=add('tour-card');
    card.setAttribute('role','dialog');card.setAttribute('aria-labelledby','tour-title');
    card.addEventListener('click',e=>{
      const b=e.target.closest('[data-go]');if(!b)return;
      const g=b.dataset.go;
      if(g==='next')go(i+1);else if(g==='back')go(i-1);else end(g);
    });
    watch=new ResizeObserver(place);
    document.body.classList.add('touring');
    document.addEventListener('keydown',keys);window.addEventListener('resize',place);window.addEventListener('scroll',place,true);
    go(0);
  };
})();
