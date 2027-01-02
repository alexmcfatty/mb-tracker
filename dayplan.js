// The day's betting plan at the top of To do: what to do in order, at which bookie, for how much. One account only for now (_oneTap in
// index.html). The plans are made outside the app and read from day_plans (supabase/day_plans.sql), so none of it is in this file.
// Bets, bonuses and balances are only read here, to count what is logged. The one thing it saves is which steps are ticked.
(function(){
const KEY='dayplan_ticks',e=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),usd=n=>'$'+Math.round(n).toLocaleString('en-AU');
const dayOf=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),today=()=>dayOf(new Date());
let cp=null,days=[],who='',cur='',at=0,asking=false;
// Ticks are kept on the device first: {day:{m:{step:1 done, 2 not on today},w:1 while the server hasn't got them}}
let ticks={};try{ticks=JSON.parse(localStorage.getItem(KEY)||'{}')||{}}catch(x){}
const keep=()=>{try{const old=dayOf(new Date(Date.now()-21*864e5));Object.keys(ticks).forEach(k=>{if(k<old)delete ticks[k]});localStorage.setItem(KEY,JSON.stringify(ticks))}catch(x){}};
const marks=d=>(ticks[d]||{}).m||{};
async function send(d){
  const t=ticks[d];if(!t||!t.w||!who)return;const sent=JSON.stringify(t.m);
  try{const{error}=await supa.from('day_plans').update({marks:t.m}).eq('user_id',who).eq('day',d);
    if(!error&&ticks[d]&&JSON.stringify(ticks[d].m)===sent){delete ticks[d].w;keep()}}catch(x){}   // no signal: it goes next time
}
async function load(){
  if(asking||typeof _syncUser==='undefined'||!_syncUser||!_oneTap)return;
  const id=_syncUser.id;asking=true;
  try{const{data,error}=await supa.from('day_plans').select('day,plan,marks').eq('user_id',id).gte('day',dayOf(new Date(Date.now()-864e5))).order('day').limit(10);
    if(!error&&data&&_syncUser&&_syncUser.id===id){
      who=id;at=Date.now();days=data.filter(x=>x.plan&&Array.isArray(x.plan.steps));
      data.forEach(x=>{const t=ticks[x.day];if(t&&t.w)send(x.day);else ticks[x.day]={m:x.marks||{}}});keep();redraw();
    }}catch(x){}
  asking=false;
}
const redraw=()=>{if(typeof queueNext==='function')queueNext()};
const mine=()=>typeof _oneTap!=='undefined'&&_oneTap&&typeof _syncUser!=='undefined'&&_syncUser&&!COACHVIEW&&!READONLY;
const clock=()=>{const n=new Date();return n.getHours()*60+n.getMinutes()};
const say=m=>{m=Math.round(m)%1440;const h=Math.floor(m/60);return(h%12||12)+(m%60?':'+String(m%60).padStart(2,'0'):'')+(h<12?' am':' pm')};
// Bonus bets waiting in the tracker become a step of their own. Anything over 30 days old has most likely run out, so it isn't counted
function bonusStep(p){
  const all=activeBonuses().filter(b=>b.result==='Pending'&&!(b.fixedOdds>1||b.backOdds>1||b.layStake>0)),old=all.filter(b=>_daysSince(_localDay(b.createdAt))>30),a=all.filter(b=>!old.includes(b));if(!a.length)return null;
  const sum=a.reduce((t,b)=>t+(+b.bonusAmount||0),0),by=new Map();a.forEach(b=>{const k=bkName(b.bookieId);by.set(k,(by.get(k)||0)+(+b.bonusAmount||0))});
  return{id:'bonus',when:'Before they run out',title:'Use '+(a.length===1?'your '+usd(sum)+' bonus bet':a.length+' bonus bets, '+usd(sum)+' in total'),phones:[...by].map(([k,v])=>{const m=k.match(/^(.*?)[ -]+([A-Z]{2})$/);return m?[m[2],m[1]+' '+usd(v)]:['',k+' '+usd(v)]}),
    stake:'The whole bonus on one bet at $6 to $16, a game or a horse',pick:'Bet now finds the game. For a horse, pick a race where the bookie is within 10% of Betfair. Those are worth about 90c in the dollar. At 15% or more under, it drops to about 69c, so try another race.',
    why:'Most of them lose. It is the average over many that pays.'+(old.length?' '+(old.length===1?'One more is':old.length+' more are')+' over 30 days old. If '+(old.length===1?'it has':'they have')+' run out, mark '+(old.length===1?'it':'them')+' off in Bonuses.':''),
    sure:'you',worth:0,n:a.length,likely:0,worthTxt:'worth about '+usd(sum*((p.rules||{}).bonus||.78)),at:[600,1380],mins:3*a.length,hr:clock()<1200?500:100,go:'bonus'};
}
const stepsOf=d=>{const b=d.day===today()?bonusStep(d.plan):null,s=d.plan.steps;return b?[...s.filter(x=>x.id==='look'),b,...s.filter(x=>x.id!=='look')]:s};
// The day being worked on: a Hong Kong night runs past midnight, so until 2:10 am it is still yesterday's
function work(){
  const y=days.find(x=>x.day===dayOf(new Date(Date.now()-864e5))),t=clock();
  if(y&&t<130&&y.plan.steps.some(x=>x.at&&x.at[1]>1440+t&&!marks(y.day)[x.id]))return{d:y,t:t+1440};
  const d=days.find(x=>x.day===today());return d?{d,t}:null;
}
// Each plan says which day it was made. A remake that didn't run leaves one made earlier, so from 7:30 am that is said out loud,
// and an offer confirmed back then only counts as one that might be on. Hong Kong's race days are set months ahead
const longDay=v=>new Date(v+'T00:00:00').toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'long'});
const old=d=>!!d.plan.made&&d.plan.made<d.day&&d.day===today()&&clock()>=450;
const tag=(x,d)=>SURE[x.sure==='yes'&&x.id!=='hk'&&old(d)?'check':x.sure]||SURE.check;
const oldNote=d=>old(d)?`<p class="dp-old"><b>This plan is from ${e(longDay(d.plan.made))}.</b> This morning’s update didn’t come through, so check each offer is still on.</p>`:'';
// What to do first: see what's on, then whatever is about to close, then bonus bets, then the most money for the time it takes
let later={};
function order(w){
  const m=marks(w.d.day),todo=stepsOf(w.d).filter(x=>!m[x.id]&&x.at),soon=x=>x.at[1]-w.t<(x.mins||5)+50;
  const open=todo.filter(x=>x.at[0]<=w.t&&x.at[1]>w.t),rank=x=>(later[x.id]>Date.now()?-1e6:0)+(x.id==='look'?1e5:0)+(soon(x)&&x.likely?5e4:0)+(x.id==='join'?250:x.hr||0);
  return{open:open.sort((a,b)=>rank(b)-rank(a)),next:todo.filter(x=>x.at[0]>w.t).sort((a,b)=>a.at[0]-b.at[0]),gone:todo.filter(x=>x.at[1]<=w.t&&x.id!=='look'&&!logged(x,w.d.day)),m};
}
// What is logged for a step: same day (a free hit from Bet now counts on the day of its game, even if it went on the night before), same bookie and phone, same kind of promo
const flat=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
function logged(x,day){
  if(!x.m)return 0;
  const want=new Set(x.phones.map(p=>flat(p[1])+flat(p[0]))),re=new RegExp(x.m,'i'),bk=new Map(peek(K.bookies,[]).map(b=>[b.id,flat(b.name)])),pr=new Map(peek(K.promos,[]).map(p=>[p.id,p.name]));
  const on=b=>b.feed&&b.feed.w==='offer'&&b.feed.s?_localDay(b.feed.s):b.date;
  return peek(K.bets,[]).filter(b=>!b.deleted&&on(b)===day&&want.has(bk.get(b.bookieId))&&(x.m==='hk'?b.betCategory==='non-promo'&&/^hk/i.test(b.nonPromoType||''):b.betCategory==='promo'&&re.test(pr.get(b.promoId)||''))).length;
}
const SURE={yes:['Confirmed',''],usual:['Usually runs',''],check:['Might not be on','q'],you:['','']};
// A bookie's chip opens Log Bet with that bookie, the promo and the usual stake already in. Nothing is saved until a result is pressed there
const acct=p=>peek(K.bookies,[]).find(b=>b.active&&flat(b.name)===flat(p[1])+flat(p[0]));
function fill(x,p){
  const k=acct(p);if(!k)return showTab('logbet');
  const hk=x.m==='hk',re=new RegExp(x.m||'.','i'),types=peek(hk?K.npt:K.promos,[]),ok=new Map(types.filter(t=>hk?/^hk/i.test(t.name):re.test(t.name)).map(t=>[t.id,t.name])),key=hk?'nonPromoType':'promoId';
  const used=peek(K.bets,[]).filter(b=>!b.deleted&&b.betCategory===(hk?'non-promo':'promo')&&(ok.has(b[key])||hk&&/^hk/i.test(b[key]||''))),here=used.filter(b=>b.bookieId===k.id),n={};
  (here.length?here:used).slice(-60).forEach(b=>{const t=ok.get(b[key])||b[key];n[t]=(n[t]||0)+1});
  const type=Object.keys(n).sort((a,b)=>n[b]-n[a])[0]||[...ok.values()][0]||'',last=here[here.length-1],v=i=>(document.getElementById(i)||{}).value,took=document.querySelector('#dp-a.yes');
  showTab('logbet');setBetCat(hk?'non-promo':'promo');const put=(i,y)=>{document.getElementById(i).value=y};
  put('f-bookie',k.alias||k.name);put(hk?'f-nonpromo-type':'f-promo',type);put('f-stake',hk?'':took&&v('dp-s')||last&&last.stake||(String(x.stake).match(/\$(\d+)/)||[])[1]||'');put('f-odds',took?v('dp-o'):'');put('f-bsp','');
  updateKellyDisplay();updateEVPreview();if(typeof drawGoodBet==='function')drawGoodBet();
  toast('Filled in for '+(k.alias||k.name)+'. Check it, add the odds, then press Pending.','info');
}
const chips=x=>{const own=((cp||{}).rules||{}).own;return x.phones.length?`<div class="dp-ph">${[...x.phones].sort((a,b)=>(b[0]===own)-(a[0]===own)).map(p=>{const t=x.m&&acct(p)?'button':'span';return`<${t}${t==='button'?` type="button" data-fill="${e(x.id+'|'+p[0]+'|'+p[1])}" title="Log a bet here"`:''}${own&&/^[A-Z]{2}$/.test(p[0])&&p[0]!==own?' class="ot"':''}>${p[0]?`<b>${e(own===p[0]?'You':own&&/^[A-Z]{2}$/.test(p[0])?p[0]+' to do':p[0])}</b> `:''}${e(p[1])}${t==='button'?'<i>Log</i>':''}</${t}>`}).join('')}</div>`:''};
// A racing promo's own button opens racepick.js with the offer and the phone already picked. This account's own phone goes first
const raceKind=x=>!x.m||/^(hk|mega)$/.test(x.m)?'':/boost/i.test(x.m)?'boost':/cash/i.test(x.m)?'cash':/3rd/i.test(x.m)?'mb':/2nd/i.test(x.m)?'mb2':'';
const raceAcc=x=>{const own=((cp||{}).rules||{}).own,a=[...x.phones].sort((p,q)=>(q[0]===own)-(p[0]===own)).map(acct).find(Boolean);return a?a.id:''};
const goBtn=(x,c)=>raceKind(x)&&!x.go&&window.racePick&&cp&&cp.rules?`<button type="button" class="btn ${c} btn-sm" data-race="${e(x.id)}">Pick a horse</button>`:x.go==='odds'?`<button type="button" class="btn ${c} btn-sm" data-go="odds">Open Bet now</button>`:x.go==='freehit'?`<button type="button" class="btn ${c} btn-sm" data-go="odds">Find the multi</button><button type="button" class="btn btn-s btn-sm" data-go="log">Log Bet</button>`:x.go==='bonus'?`<button type="button" class="btn ${c} btn-sm" data-go="odds">Find a game</button><button type="button" class="btn btn-s btn-sm" data-go="bonus">Open Bonuses</button>`:x.go==='settle'&&typeof oneWaiting==='function'&&oneWaiting().length?`<button type="button" class="btn ${c} btn-sm" data-go="odds">Results in Bet now</button><button type="button" class="btn btn-s btn-sm" data-go="log">Log Bet</button>`:x.m||x.go==='settle'?`<button type="button" class="btn ${c} btn-sm" data-go="log">Log Bet</button>`:'';
const worth=x=>x.worthTxt||(x.likely?'about '+usd(x.likely)+' on average'+(x.n>1&&x.id!=='odds'?', $'+(x.worth%1?x.worth.toFixed(2):x.worth)+' a bet':''):'');
function row(x,i,m,d){
  const day=d.day,late=day===today()&&x.at&&x.at[1]<=clock();
  const s=m[x.id]||0,t=tag(x,d),w=worth(x),n=logged(x,day),label=s===2?'Not on today':(late&&!s?'Time has passed':x.when)+(n?' · '+n+' logged':'');
  return`<div class="dp-row${s?' dp-s'+s:''}"><button type="button" class="dp-tick" data-tick="${e(x.id)}" aria-pressed="${s===1}" aria-label="Done: ${e(x.title)}">${s===1?'✓':s===2?'–':i+1}</button><div class="dp-in"><small>${e(label)}</small><b>${e(x.title)}</b>${s?'':`${chips(x)}${x.stake?`<p class="dp-k">${e(x.stake)}</p>`:''}${x.pick?`<p>${e(x.pick)}</p>`:''}<p class="dp-why">${e(x.why)}</p>${t[0]||w?`<div class="dp-tags">${t[0]?`<span class="${t[1]}">${t[0]}</span>`:''}${w?`<em>${e(w)}</em>`:''}</div>`:''}<div class="dp-act">${goBtn(x,x.go==='odds'?'btn-p':'btn-s')}${x.sure==='you'?'':`<button type="button" class="btn btn-s btn-sm" data-off="${e(x.id)}">Not on today</button>`}</div>`}</div></div>`;
}
// Everything for the top of To do, or nothing when this account has no plan
function html(){
  if(!mine()){home();return''}
  if(who&&who!==_syncUser.id){days=[];who='';at=0}
  if(Date.now()-at>6e5)load();
  home();
  const now=today(),list=days.filter(x=>x.day>=now);if(!list.length)return'';
  const d=list.find(x=>x.day===cur)||list[0];cur=d.day;const p=cp=d.plan,m=marks(d.day),st=stepsOf(d),left=st.filter(x=>!m[x.id]).length,r=p.racing||{};
  return`<div class="dp" onclick="DayPlan.tap(event)"><div class="dp-days">${list.slice(0,8).map(x=>{const q=new Date(x.day+'T00:00:00');return`<button type="button" data-day="${x.day}" aria-pressed="${x.day===d.day}" aria-label="${e(x.plan.name)}">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][q.getDay()]}<b>${q.getDate()}</b></button>`}).join('')}</div>
<div class="dp-head"><h3>${e(p.name)}</h3>${oldNote(d)}${list[0].day!==now?'<p class="dp-old"><b>Today’s plan hasn’t come through.</b> The next one is below.</p>':''}<p>${e(p.line)}</p><p><b>${left?left+' of '+st.length+' to go':'All done'}${p.likely?', about '+usd(p.likely)+' on average if you do the lot':''}</b></p></div>
${st.map((x,i)=>row(x,i,m,d)).join('')}
<details><summary>${r.list?'Best races':'Racing'}</summary><p>${e(r.note)}</p>${r.list?`<table>${r.list.map(x=>`<tr><td>${e(x.t)}</td><td>${e(x.track)} race ${e(x.r)}</td><td>${e(x.n)} runners</td></tr>`).join('')}</table>`:''}${r.bad?`<p>${e(r.bad)}</p>`:''}</details>
<details><summary>If something goes wrong</summary><ul><li>The offer isn’t there: press Not on today and go to the next step.</li><li>Your horse is scratched: the bookie gives the stake back. Delete the bet and pick another race.</li><li>Scratchings take the field under 8: most offers stop paying 3rd, and some stop altogether. Read the offer before you bet.</li><li>You missed a race: leave it. Only take the next one if its price passes too.</li><li>No signal: keep going. Ticks stay on this phone and save when you’re back.</li></ul></details>
<details><summary>Leave these alone</summary><ul>${(p.skip||[]).map(x=>`<li>${e(x)}</li>`).join('')}</ul></details>
<p class="dp-foot">${e(p.checked)} The dollar figures are averages over many bets. Any single day can lose.</p></div>`;
}
const left=()=>{const d=days.find(x=>x.day===today());return d?stepsOf(d).filter(x=>!marks(d.day)[x.id]&&!(x.at&&x.at[1]<=clock())).length:0};
// To do closes when a button in it is pressed, so a tick keeps the press to itself
const set=(id,v)=>{const t=ticks[cur]=ticks[cur]||{m:{}};t.m={...t.m};v?t.m[id]=v:delete t.m[id];t.w=1;keep();send(cur)};
function tap(ev){
  const b=ev.target.closest('button');if(!b)return;const D=b.dataset;
  if(D.fill){const f=D.fill.split('|'),d=days.find(x=>x.day===cur);closeNext();fill(d.plan.steps.find(x=>x.id===f[0]),f.slice(1));return}
  if(D.go==='log'){showTab('logbet');return}
  if(D.go==='bonus'){showTab('bonuses');return}
  if(D.go==='odds'){openOdds();return}
  if(D.race){const x=(days.find(x=>x.day===cur)||{plan:{steps:[]}}).plan.steps.find(x=>x.id===D.race);closeNext();if(x)racePick({kind:raceKind(x),acc:raceAcc(x)});return}
  ev.stopPropagation();
  if(D.day)cur=D.day;
  if(D.tick)set(D.tick,marks(cur)[D.tick]?0:1);
  if(D.off)set(D.off,2);
  const box=document.querySelector('#next-modal .modal-box'),y=box?box.scrollTop:0;refreshNext();if(box)box.scrollTop=D.day?0:y;
}
// The card at the top of Home: one thing to do now, what comes after it, and a check on whether a price is good enough
function home(){
  const pane=document.getElementById('tab-dashboard');let c=document.getElementById('dp-home');
  const w=mine()?work():null;
  if(!w){
    if(!mine()||!at||!days.length){if(c)c.remove();return}
    if(!c||!c.dataset.none){if(c)c.remove();c=document.createElement('section');c.id='dp-home';c.className='card';c.dataset.none=1;c.innerHTML='<div id="dp-now"><div class="dp-top"><span>Today</span></div><h2>Today’s plan hasn’t come through</h2><p>Bet now still works, and so do any offers you can see in the apps.</p><div class="dp-act"><button type="button" class="btn btn-p btn-sm" data-none="1">Open Bet now</button></div></div>';pane.prepend(c);c.addEventListener('click',ev=>{if(ev.target.closest('[data-none]'))openOdds()})}
    return}
  if(c&&c.dataset.none){c.remove();c=null}
  if(!c){c=document.createElement('section');c.id='dp-home';c.className='card';c.innerHTML='<div id="dp-now"></div>'+(w.d.plan.rules?check():'');pane.prepend(c);c.addEventListener('click',press);c.addEventListener('input',answer)}
  cp=w.d.plan;const o=order(w),x=o.open[0]&&betNow(o.open[0]),all=stepsOf(w.d),done=all.filter(s=>o.m[s.id]).length,t=x&&tag(x,w.d),n=x?logged(x,w.d.day):0,then=[...o.open.slice(1),...o.next];
  const line=s=>`<li><b>${e(s.title)}</b><span>${s.at[0]>w.t?'from '+say(s.at[0]):s.likely?'about '+usd(s.likely):''}</span></li>`;
  const h=`<div class="dp-top"><span>${x?'Do this now':then.length?'Nothing to do right now':o.gone.length?'That’s it for today':'All done for today'}</span><button type="button" data-all="1">${done} of ${all.length} done</button></div>${oldNote(w.d)}
${x?`<h2>${e(x.title)}</h2>${chips(x)}${x.stake?`<p class="dp-k">${e(x.stake)}</p>`:''}${x.pick?`<p>${e(x.pick)}</p>`:''}<p class="dp-why">${e(x.why)}</p>
<div class="dp-tags">${t[0]?`<span class="${t[1]}">${t[0]}</span>`:''}<em>${[worth(x),x.hr&&x.likely?'about '+usd(x.hr)+' an hour when it’s on':'',x.at[1]<1440&&x.likely?'until about '+say(x.at[1]):'',n?n+' logged':''].filter(Boolean).map(e).join(' · ')}</em></div>
${x.id==='look'?`<div class="dp-on"><p>Tap the ones that aren’t on today:</p>${all.filter(s=>s.likely&&s.sure!=='you'&&s.sure!=='yes').map(s=>`<button type="button" data-flip="${e(s.id)}" aria-pressed="${o.m[s.id]===2}">${e(s.title)}</button>`).join('')}</div>`:''}<div class="dp-act">${goBtn(x,'btn-p')}<button type="button" class="btn ${goBtn(x,'')?'btn-s':'btn-p'} btn-sm" data-tick="${e(x.id)}">Done</button>${x.sure==='you'?'':`<button type="button" class="btn btn-s btn-sm" data-off="${e(x.id)}">Not on today</button>`}${o.open.length>1?`<button type="button" class="btn btn-s btn-sm" data-later="${e(x.id)}">Later</button>`:''}</div>`:then.length?`<h2>Next: ${e(then[0].title)}</h2><p>From ${say(then[0].at[0])}.</p>`:`<h2>Nothing left on today’s plan</h2>${o.gone.length?`<p>Not ticked, and the time has passed: ${e(o.gone.slice(0,3).map(s=>s.title).join(', '))}${o.gone.length>3?' and '+(o.gone.length-3)+' more':''}. If you did them, tick them in To do.</p>`:''}<p>Tomorrow’s is in To do.</p>`}
${then.length>(x?0:1)?`<ol class="dp-then">${then.slice(x?0:1,x?3:4).map(line).join('')}</ol>`:''}`,box=document.getElementById('dp-now');
  if(box._h!==h){box._h=h;box.innerHTML=h}   // left alone when nothing changed, so a tap never lands on a button that was just swapped
}
function press(ev){
  const b=ev.target.closest('button');if(!b)return;const D=b.dataset,w=work();if(!w)return;
  if(D.all){openNext();return}
  if(D.fill){const f=D.fill.split('|');fill(w.d.plan.steps.find(x=>x.id===f[0]),f.slice(1));return}
  if(D.race){const s=w.d.plan.steps.find(x=>x.id===D.race),on=document.querySelector('#dp-check [aria-pressed=true]');if(window.racePick)racePick(s?{kind:raceKind(s),acc:raceAcc(s)}:{kind:on&&on.dataset.kind});return}
  if(D.kind){document.querySelectorAll('#dp-check [data-kind]').forEach(k=>k.setAttribute('aria-pressed',k===b));answer();return}
  if(D.go){if(D.go==='odds')openOdds();else showTab(D.go==='bonus'?'bonuses':'logbet');return}
  if(D.flip){const was=cur;cur=w.d.day;set(D.flip,marks(cur)[D.flip]===2?0:2);cur=was}
  if(D.later)later[D.later]=Date.now()+36e5;
  if(D.tick||D.off){const was=cur;cur=w.d.day;set(D.tick||D.off,D.off?2:1);cur=was;toast(D.off?'Marked not on today. Undo it in To do.':'Done. Undo it in To do.','ok')}
  home();redraw();
}
// Is this price good enough? The chances of running 2nd or 3rd come with the plan, so no figures live in this file
const check=()=>`<details id="dp-check"><summary>Is this price good enough?</summary><div class="dp-kinds">${[['mb','2nd or 3rd'],['mb2','2nd only'],['cash','Cash back'],['boost','Boost'],['bonus','Bonus bet']].map((k,i)=>`<button type="button" data-kind="${k[0]}" aria-pressed="${!i}">${k[1]}</button>`).join('')}</div>
<div class="dp-in4"><label>Bookie price<input id="dp-o" inputmode="decimal" autocomplete="off" placeholder="3.60"></label><label>Betfair price<input id="dp-b" inputmode="decimal" autocomplete="off" placeholder="4.00"></label><label>Runners<input id="dp-n" inputmode="numeric" autocomplete="off" placeholder="10"></label><label>Stake $<input id="dp-s" inputmode="decimal" autocomplete="off" value="50"></label></div><p id="dp-a" role="status">Put in both prices.</p><button type="button" class="btn btn-s btn-sm" data-race="1" style="min-height:44px;width:100%;margin-top:10px">Compare the whole race</button></details>`;
function price(k,o,b,n,s,R){
  const T=R.t,i=T.b.filter(x=>b>=x).length,f=n>=14?3:n>=12?2:n>=10?1:0,P=k==='mb2'?T.p2[i][n<8?0:f+1]:n<8?T.p2[i][0]:T.p23[i][f],gap=o/b-1;
  const low={mb:.85,cash:.85,mb2:.95,boost:1.08,bonus:.9}[k]*b,ok=o>=low-1e-9,ev=k==='bonus'?s*(o-1)/b:s*(gap+(k==='boost'?0:P*(k==='cash'?1:R.bonus)));
  return{ok:ok&&ev>0,low:Math.ceil(low*100-1e-6)/100,ev,gap,small:n<8&&(k==='mb'||k==='cash'),long:(k==='mb'||k==='cash'||k==='mb2')&&o>5};
}
function answer(){
  const v=i=>parseFloat(String((document.getElementById(i)||{}).value||'').replace(',','.')),a=document.getElementById('dp-a'),on=document.querySelector('#dp-check [aria-pressed=true]');if(!a||!on||!cp||!cp.rules)return;
  const k=on.dataset.kind,o=v('dp-o'),b=v('dp-b'),n=v('dp-n'),s=v('dp-s')||50;
  document.getElementById('dp-n').parentElement.style.display=k==='boost'||k==='bonus'?'none':'';
  if(!(o>1)||!(b>1)){a.className='';a.textContent='Put in both prices.';return}
  if(k!=='boost'&&k!=='bonus'&&!(n>1)){a.className='';a.textContent='Now the number of runners.';return}
  const r=price(k,o,b,n,s,cp.rules),m='$'+Math.abs(r.ev).toFixed(2);a.className=r.ok?'yes':'no';
  a.innerHTML=`<b>${r.ok?'Take it':k==='bonus'?'Try another race':'Skip it'}</b> ${r.ok?'Worth about '+m+' on average.':'You need $'+r.low.toFixed(2)+' or more at this Betfair price.'}${r.ok&&r.small?' With under 8 runners I only counted 2nd, so check the offer pays 3rd.':''}${r.ok&&r.long?' Longer than $5 has been up and down, so shorter is better.':''}${r.ok&&k==='bonus'?' It loses most of the time.':''}`;
}
// An app left open overnight asks for the new plan when it is looked at again
const wake=()=>{if(document.hidden||!mine())return;if(Date.now()-at>6e5)load();home()};
setInterval(wake,6e4);document.addEventListener('visibilitychange',wake);
const openOdds=()=>typeof openBetNow==='function'?openBetNow():showTab('odds');   // index.html: straight to Bet now
// What Bet now has on top, once the Odds tab has read prices. It only reads what is already loaded
function betNow(x){
  if(x.go!=='odds')return x;let n=null;try{n=window.startOdds&&startOdds.now?startOdds.now():null}catch(er){}
  return n&&n.count&&n.title?{...x,title:'Bet now has '+n.count+' waiting',pick:'First up: '+n.title+(n.game?', '+n.game:'')+(n.book?' at '+n.book:'')+(n.stake?', '+usd(n.stake):'')+'.'}:x;
}
document.head.insertAdjacentHTML('beforeend',`<style>
.dp{padding-bottom:14px;margin-bottom:14px;border-bottom:1px solid var(--line)}.dp button{font-family:inherit;cursor:pointer}.dp-days{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:4px;margin-bottom:14px}
.dp-days button{min-height:52px;padding:2px 0;border:0;border-radius:12px;background:var(--soft);color:var(--tx2);font-size:12px;font-weight:600}.dp-days b{display:block;font-size:16px}.dp-days [aria-pressed=true]{background:var(--main);color:var(--on-main)}
.dp-head h3{margin:0 0 4px;font-size:21px}.dp-head p{margin:0 0 6px;font-size:14.5px;line-height:1.5;color:var(--tx2)}.dp-head p b{color:var(--tx)}
.dp-row{display:flex;gap:12px;padding:15px 0;border-top:1px solid var(--line)}.dp-tick{flex:0 0 44px;height:44px;border:2px solid var(--tx4);border-radius:50%;background:none;color:var(--tx);font-size:16px;font-weight:800}
.dp-s1 .dp-tick{background:#15803d;border-color:#15803d;color:#fff}.dp-s1 .dp-in>b,.dp-s2 .dp-in>b{color:var(--tx3)}.dp-s1 .dp-in>b{text-decoration:line-through}
.dp-in{flex:1;min-width:0;overflow-wrap:anywhere}.dp-in>small{display:block;font-size:13px;font-weight:600;color:var(--tx3)}.dp-in>b{display:block;font-size:17px;line-height:1.3;color:var(--tx)}.dp-in p{margin:0 0 7px;font-size:14px;line-height:1.5;color:var(--tx2)}.dp-in .dp-k{font-size:15px;font-weight:700;color:var(--tx)}.dp-in .dp-why{color:var(--tx3)}
.dp-ph{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.dp-ph span,.dp-ph button{padding:4px 10px;border-radius:9px;background:var(--soft2);color:var(--tx2);font-size:13px}.dp-ph b{color:var(--tx)}.dp-ph button{min-height:44px;padding:4px 12px;border:0;font-size:14px;display:inline-flex;align-items:center;gap:5px}.dp-ph i{font-style:normal;font-weight:700;color:var(--tx);border-left:1px solid var(--tx4);padding-left:8px;margin-left:3px}
.dp-tags{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:13px}.dp-tags span{padding:3px 10px;border-radius:99px;background:#22b86626;color:#22b866;font-weight:700}body.light .dp-tags span{color:#12783f}.dp-tags .q,body.light .dp-tags .q{background:#e0a10026;color:var(--tx)}.dp-tags em{font-style:normal;color:var(--tx3)}
.dp-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.dp-act .btn{width:auto;min-height:44px;padding:10px 16px;border-radius:99px}
.dp details{border-top:1px solid var(--line)}.dp summary{padding:14px 0;font-size:15px;font-weight:700;color:var(--tx);cursor:pointer}.dp details p,.dp li,.dp-foot{font-size:13.5px;line-height:1.5;color:var(--tx3)}.dp ul{margin:0 0 12px;padding-left:20px}.dp table{width:100%;border-collapse:collapse;font-size:14px;margin-bottom:10px}.dp td{padding:8px 8px 8px 0;border-top:1px solid var(--line);color:var(--tx2)}.dp-foot{margin:12px 0 0}
#dp-home{margin-bottom:16px;padding:20px}#dp-home h2{margin:6px 0 8px;font-size:24px;line-height:1.2;color:var(--tx)}#dp-home p{margin:0 0 8px;font-size:15px;line-height:1.5;color:var(--tx2)}#dp-home .dp-k{font-size:17px;font-weight:700;color:var(--tx)}#dp-home .dp-why{font-size:14px;color:var(--tx3)}#dp-home button{font-family:inherit;cursor:pointer}
.dp-top{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:14px;font-weight:700;color:var(--tx2)}.dp-top button{min-height:44px;padding:0 14px;border:0;border-radius:99px;background:var(--soft2);color:var(--tx);font-size:13px;font-weight:700}
.dp-ph .ot{background:none;box-shadow:inset 0 0 0 1.5px var(--tx4)}.dp-then{list-style:none;margin:16px 0 0;padding:0}.dp-then li{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--line);font-size:14px}.dp-then b{font-weight:600;color:var(--tx)}.dp-then span{flex:none;color:var(--tx3)}
#dp-home .dp-on p{margin:12px 0 8px;font-weight:600;color:var(--tx)}.dp-on button{min-height:44px;margin:0 6px 6px 0;padding:6px 14px;border:0;border-radius:14px;background:var(--soft2);color:var(--tx);font-size:14px;font-weight:600;text-align:left}.dp-on [aria-pressed=true]{background:none;box-shadow:inset 0 0 0 1.5px var(--tx4);color:var(--tx3);text-decoration:line-through}
#dp-check{margin-top:6px;border-top:1px solid var(--line)}#dp-check summary{padding:14px 0 4px;font-size:15px;font-weight:700;color:var(--tx);cursor:pointer}.dp-kinds{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}.dp-kinds button{min-height:44px;padding:0 14px;border:0;border-radius:99px;background:var(--soft2);color:var(--tx2);font-size:14px;font-weight:600}.dp-kinds [aria-pressed=true]{background:var(--main);color:var(--on-main)}
.dp-in4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}@media(max-width:520px){.dp-in4{grid-template-columns:1fr 1fr}}.dp-in4 label{font-size:13px;font-weight:600;color:var(--tx3)}.dp-in4 input{width:100%;min-height:48px;margin-top:4px;font-size:17px}#dp-home #dp-a{margin:12px 0 0;padding:12px 14px;border-radius:12px;background:var(--soft)}#dp-a b{display:block;font-size:18px;color:var(--tx)}#dp-home #dp-a.yes{background:#22b86626}#dp-home #dp-a.no{background:#e0a10026}
.dp .dp-old,#dp-home .dp-old{margin:8px 0;padding:10px 14px;border-radius:12px;background:#e0a10026;font-size:14px;color:var(--tx)}
.dp-rest>summary{padding:4px 0 14px;font-size:15px;font-weight:700;color:var(--tx);cursor:pointer}
</style>`);
window.DayPlan={html,left,tap,load,price,rules:()=>{const w=mine()?work():null;return w&&w.d.plan.rules||null}};
redraw();
})();
