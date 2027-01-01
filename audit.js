// Weekly self-audit. The app fills in what it can see about a Monday to Sunday week, the student says what happened and picks
// one thing to do better. It opens by itself once after a week has ended, or from "Check my week" in To do at any time.
// A week that is still going is only ever described as "so far": nothing in it counts as missed.
// It only READS bets and bonuses. Answers go to their own table, self_audits (supabase/self_audits.sql), one row a week.
(function(){
const $=id=>document.getElementById(id);
if(!$('next-btn'))return;
// The course's rules, the same numbers the coach dashboard flags (coach/index.html)
const MIN=1.7,MAX=4.5,BONUS_MIN=7,CONV_MIN=70,BSP_MIN=95;
// These have their own price rules, which the log doesn't hold enough to judge
const OWN_RULES=/free ?hit|boost|\bleg|multi|double|deposit|match/i,SPORT=/sport|nrl|afl|nba|nfl|soccer|tennis|cricket|ufc/i;
// Before this, a bet logged in the morning was saved under yesterday's date, so those can't be called late
const DATES_RIGHT_FROM='2027-01-02';
const DAY=86400000;
const addDays=(day,n)=>{const d=new Date(day+'T12:00:00');d.setDate(d.getDate()+n);return _localDay(d)};
const monday=()=>{const d=new Date();d.setDate(d.getDate()-((d.getDay()||7)-1));return _localDay(d)};
const short=day=>new Date(day+'T12:00:00').toLocaleDateString('en-AU',{day:'numeric',month:'short'});

// learn-practice.js has closer topics once it is there; until then, the practice games
const topic=(id,or)=>window.openPracticePage?openPracticePage(id):or();
const SLIPS={
  price:{why:'Under $1.70 there isn\'t enough value in it. Over $4.50 you lose more often, so your results swing harder.',next:'Check the price before you bet. If nothing in the race fits, skip that race.',
    reasons:['Didn\'t check the price','Nothing else fitted','Logged it wrong'],learn:['Practise spotting a good bet',s=>s&&s.promo?topic('promo',()=>openGame('startValidGame')):openGame('startValidGame')],goal:'Check the price before every bet'},
  nonpromo:{why:'Non-promos make your account look normal, which helps you keep getting promos there.',next:'Place one for every promo, at the same bookie, at about half the stake.',
    reasons:['Ran out of time','Forgot about them','Couldn\'t find good ones'],learn:['Practise spotting a good bet',()=>openGame('startValidGame')],goal:'Match every promo with a non-promo'},
  bsp:{why:'The further your price is under Betfair\'s, the more each non-promo costs you. It takes practice, so look for it getting better.',next:'Only take a price that is at least 95% of the Betfair lay price.',
    reasons:['Took the first one I saw','Price moved after I bet','Not sure how to check'],learn:['Practise spotting a good bet',()=>openGame('startValidGame')],goal:'Get my non-promos to 95% of BSP'},
  bonus:{why:'A low price, or a big gap to the lay price, means you keep less of the bonus.',next:'Wait for $7 or more, and 70% or better on the calculator. The only time to take less is when the bonus is about to run out.',
    reasons:['It was about to run out','Didn\'t check the calculator','Couldn\'t find a good race'],learn:['Practise with the calculator',()=>topic('pick',()=>openGame('startCalcGame'))],goal:'Wait for 70% or better on every bonus bet'},
  nolay:{why:'With no lay, a bonus bet is a gamble, and most of them lose. Laying it locks in cash either way.',next:'Put the bonus bet on first, then lay it on Betfair, then log both.',
    reasons:['Laid it, didn\'t log it','Didn\'t lay it','Not sure how to lay'],learn:['Practise laying a bonus bet',(s,why)=>topic(/log it/.test(why||'')?'log':'lay',openPractice)],goal:'Lay and log every bonus bet'},
  late:{why:'Bets you log later are easy to forget or get wrong, and then your numbers can\'t be trusted.',next:'Log each bet as soon as it is on.',
    reasons:['Too busy on the day','Forgot','Saved them up to do together'],goal:'Log every bet the same day'},
  open:{now:1,why:'Until these are filled in, your profit and EV are wrong.',next:'You can still do this one now.',
    reasons:['Forgot','Was waiting on the result','Not sure where to find it'],goal:'Add results and BSP every night'},
  missed:{why:'A promo you miss doesn\'t come back. Skipping one because nothing fitted the rules is the right call, so those don\'t count.',next:'Look at what is on before the first race and plan which ones you\'ll do.',goal:'Plan my promos before the first race'},
  expired:{why:'A bonus bet that runs out is worth nothing.',next:'Check your bonus bets each morning and use the one that runs out first.',goal:'Check my bonus bets every morning'},
};

// ── What the app can see. from and to are days, and over says whether the week has ended ──
function look(from,to,over){
  const all=(window.peek||ls)(K.bets,[]).filter(b=>!b.deleted&&b.result!=='Void'&&b.betCategory!=='bonus'),inWk=d=>!!d&&d>=from&&d<=to;
  const bets=all.filter(b=>inWk(b.date)),cfg={...DEF_SETTINGS,...ls(K.settings,{})},promos=new Map(ls(K.promos,[]).map(p=>[p.id,p]));
  const bons=activeBonuses().filter(b=>(b.result==='Win'||b.result==='Loss')&&inWk(_localDay(bonWhen(b))));
  const slips=[],good=[],wd=day=>new Date(day+'T12:00:00').toLocaleDateString('en-AU',{weekday:'short'}),line=(b,x)=>({id:b.id,t:wd(b.date)+': '+bkName(b.bookieId)+', '+betType(b),x});
  const add=(k,t,list,more)=>slips.push({k,t,list,n:list.length,...more});

  // Price. A promo over $4.50 is fine at half the usual stake or less
  const stakes=new Map();all.forEach(b=>{if(b.betCategory!=='non-promo'&&+b.stake)stakes.set(+b.stake,(stakes.get(+b.stake)||0)+1)});
  const usual=[...stakes].sort((a,b)=>b[1]-a[1]||b[0]-a[0])[0];
  const judged=bets.filter(b=>{
    if(!(+b.fixedOdds>1))return false;
    if(b.betCategory==='non-promo')return!SPORT.test(b.nonPromoType||'');
    const p=promos.get(b.promoId);return!!p&&p.evMode!=='formula'&&!OWN_RULES.test(p.name);
  });
  const half=b=>b.betCategory!=='non-promo'&&usual&&+b.stake<=usual[0]*.55;
  const out=judged.filter(b=>+b.fixedOdds<MIN||(+b.fixedOdds>MAX&&!half(b)));
  if(out.length)add('price',_plural(out.length,'bet')+' outside $1.70 to $4.50',out.map(b=>line(b,'$'+(+b.fixedOdds).toFixed(2))),{of:judged.length,promo:out.every(b=>b.betCategory!=='non-promo')});
  if(judged.length>out.length)good.push((judged.length-out.length)+' of '+_plural(judged.length,'bet')+' inside the price rules');

  // One non-promo for every promo at the same bookie. Being ahead from earlier weeks counts, and a finished student isn't asked
  if(over&&!cfg.cpDone){
    const upTo=groupBy(all.filter(b=>b.date&&b.date<=to),b=>b.bookieId),list=[];let need=0,behind=0;
    groupBy(bets,b=>b.bookieId).forEach((wk,id)=>{
      const n=(l,np)=>l.filter(b=>(b.betCategory==='non-promo')===np).length,ever=upTo.get(id)||[];
      const p=n(wk,false),P=n(ever,false),N=n(ever,true);need+=p;
      const gap=P&&N/P<.95?Math.max(0,Math.min(p-n(wk,true),P-N)):0;
      if(gap){behind+=gap;list.push({t:bkName(id),x:(p-gap)+' of '+p})}
    });
    if(behind)add('nonpromo',(need-behind)+' of the '+_plural(need,'non-promo')+' you needed',list,{n:behind,of:need});
    else if(need)good.push('A non-promo for every promo');
  }

  // Average price against BSP
  const np=bets.filter(b=>b.betCategory==='non-promo'&&+b.bsp>1&&+b.fixedOdds>1);
  if(np.length>=3){
    const pc=b=>b.fixedOdds/b.bsp*100,avg=Math.round(np.reduce((s,b)=>s+pc(b),0)/np.length*10)/10;
    if(avg<BSP_MIN)add('bsp','Non-promos averaged '+avg+'% of BSP. Aim for 95%',np.filter(b=>pc(b)<BSP_MIN).sort((a,b)=>pc(a)-pc(b)).map(b=>line(b,Math.round(pc(b))+'%')),{of:np.length,avg});
    else good.push('Non-promos averaged '+avg+'% of BSP');
  }

  // Bonus bets turned into cash this week
  const laid=bons.filter(b=>+b.layStake>0&&+b.layOdds>1&&+b.bonusAmount>0),conv=b=>Math.round(b.layStake*.9/b.bonusAmount*100);
  const low=laid.filter(b=>conv(b)<CONV_MIN||(b.sourceType!=='deposit_match'&&+b.fixedOdds>1&&+b.fixedOdds<BONUS_MIN));
  const bl=(b,x)=>({id:b.id,t:bkName(b.bookieId)+', '+fmt$(+b.bonusAmount||0)+' bonus',x});
  if(low.length)add('bonus',_plural(low.length,'bonus bet')+' under $7 or under 70%',low.map(b=>bl(b,'$'+(+b.fixedOdds||0).toFixed(2)+', '+conv(b)+'%')),{of:laid.length});
  else if(laid.length)good.push('Every bonus bet you laid kept 70% or more');
  const raw=cfg.cpDone?[]:bons.filter(b=>!laid.includes(b)&&+b.bonusAmount>0);
  if(raw.length)add('nolay',_plural(raw.length,'bonus bet')+' with no lay logged',raw.map(b=>bl(b,b.result)),{of:bons.length});

  // Logged after 6am the next day, so a late night still counts as the same day
  const timed=bets.filter(b=>b.createdAt&&b.date>=DATES_RIGHT_FROM),late=timed.filter(b=>_localDay(+new Date(b.createdAt)-DAY/4)>b.date);
  if(late.length)add('late',_plural(late.length,'bet')+' logged after the day',late.map(b=>line(b,_localDay(b.createdAt)===addDays(b.date,1)?'next day':_plural(Math.round((new Date(_localDay(b.createdAt))-new Date(b.date))/DAY),'day')+' later')),{of:timed.length});
  else if(timed.length)good.push('Every bet logged on the day');

  // The only one that can still be put right
  const noRes=bets.filter(b=>b.result==='Pending'&&_daysSince(_betDay(b))>0),noBsp=bets.filter(b=>b.betCategory==='non-promo'&&b.result!=='Pending'&&!b.bsp);
  if(noRes.length+noBsp.length)add('open',_plural(noRes.length+noBsp.length,'bet')+' still missing a result or BSP',[...noRes.map(b=>line(b,'no result')),...noBsp.map(b=>line(b,'no BSP'))],{go:noRes.length?['pending',noRes[0].betCategory==='non-promo'?'non-promo':'promo']:['history','non-promo']});
  return{bets:bets.length,bonuses:bons.length,slips,good};
}

// ── Kept on this device per account, so a half-done audit survives closing the app ──
let uid='',mem={},rows=null,week='',over=true,sending=false;
const key=()=>'mb_audit_'+uid;
const keep=()=>{try{localStorage.setItem(key(),JSON.stringify(mem))}catch(e){}};
const lastWeek=()=>addDays(monday(),-7);
// "This week so far" takes no answers, so it gets a throwaway one and last week's half-done answers stay as they are
let soFar=null;const blank=()=>({week,why:{},fine:{},missed:null,expired:null,goal:'',how:''});
const draft=()=>{if(!over)return soFar&&soFar.week===week?soFar:(soFar=blank());if(!mem.draft||mem.draft.week!==week)mem.draft=blank();return mem.draft};
const doneRow=w=>(mem.waiting&&mem.waiting.week_start===w?mem.waiting:null)||(rows||mem.rows||[]).find(r=>r.week_start===w);
const before=w=>(rows||mem.rows||[]).filter(r=>r.week_start<w&&r.answers&&r.answers.goal)[0];
const allowed=()=>!!_syncUser&&!COACHVIEW&&!READONLY&&!$('tab-course')&&!document.querySelector('.nav-tabs .locked');
const betIn=(w,bets)=>{const e=addDays(w,6);return(bets||(window.peek||ls)(K.bets,[])).some(b=>!b.deleted&&b.result!=='Void'&&b.date>=w&&b.date<=e)};
const due=bets=>{const w=lastWeek();return!doneRow(w)&&betIn(w,bets)};
function account(){
  const id=_syncUser?_syncUser.id:'';if(id===uid)return;
  uid=id;rows=null;mem={};close();
  if(id)try{mem=JSON.parse(localStorage.getItem(key()))||{}}catch(e){}
}
async function send(){
  if(!mem.waiting||sending||!allowed())return;
  const id=uid,w=mem.waiting;sending=true;let error;
  try{({error}=await supa.from('self_audits').insert({user_id:id,week_start:w.week_start,answers:w.answers}))}catch(e){error=e}
  sending=false;if(uid!==id)return;
  // 23505: this week is already saved, from another device
  if(!error||error.code==='23505'){mem.rows=[w,...(rows||mem.rows||[]).filter(r=>r.week_start!==w.week_start)].slice(0,4);rows=null;delete mem.waiting;keep();if(modal.classList.contains('open')&&week===w.week_start)draw()}
}
// Called once the account has loaded, and when the app is opened again after being in the background
async function start(){
  account();if(!allowed())return;
  const id=uid;await send();
  let data,error;try{({data,error}=await supa.from('self_audits').select('week_start,answers,done_at').eq('user_id',id).order('week_start',{ascending:false}).limit(4))}catch(e){error=e}
  if(uid!==id||error||!data)return;   // no signal: To do still offers it, but nothing opens by itself
  rows=data;mem.rows=data;keep();refreshNext();
  const w=lastWeek();
  if(!due()||mem.shown===w||document.hidden||document.querySelector('.modal.open')||document.body.classList.contains('touring')||!$('tab-dashboard').classList.contains('active'))return;
  mem.shown=w;keep();open(true);
}

// ── The sheet ──
document.head.insertAdjacentHTML('beforeend',`<style>
#audit-modal .modal-box{display:flex;flex-direction:column;max-height:88vh;max-height:88dvh}#au-body{margin-top:6px!important;overflow-y:auto;flex:1;min-height:0;margin:0 -6px;padding:0 6px;overscroll-behavior:contain}@media(min-width:681px){#audit-modal .modal-box{width:520px}}
#audit-modal h3{margin:0;font-size:20px}.au-sub{margin:6px 0 14px;font-size:14px;line-height:1.5;color:var(--tx3)}
.au-seg{display:flex;gap:4px;padding:4px;border-radius:15px;background:var(--soft);margin:0 0 12px}.au-seg button{flex:1;border:0;background:none;color:var(--tx3);font-family:inherit;font-weight:700;font-size:13px;min-height:40px;border-radius:12px;cursor:pointer}.au-seg button[aria-pressed=true]{background:var(--main);color:var(--on-main)}
.au-card{padding:15px 16px;border:1px solid var(--line);border-radius:18px;background:var(--soft);margin-bottom:11px;font-size:14px;line-height:1.5;color:var(--tx3)}.au-card>b:first-child{display:block;font-size:15.5px;line-height:1.35;color:var(--tx);margin-bottom:4px}
.au-card p{margin:8px 0 0}.au-card p b{color:var(--tx2)}.au-good{background:color-mix(in srgb,#22b866 11%,transparent);border-color:color-mix(in srgb,#22b866 30%,transparent)}.au-good div{display:flex;gap:9px;margin-top:5px;color:var(--tx2)}.au-good i{color:#22b866;font-style:normal;font-weight:800}
.au-q{margin:14px 0 8px;font-size:13px;font-weight:700;color:var(--tx2)}.au-chips{display:flex;flex-wrap:wrap;gap:7px}.au-chips button{border:1px solid var(--line);background:var(--soft2);color:var(--tx2);font-family:inherit;font-size:13px;font-weight:600;padding:10px 13px;min-height:42px;border-radius:13px;cursor:pointer;text-align:left}.au-chips button[aria-pressed=true]{background:var(--main);color:var(--on-main);border-color:transparent}
.au-card details{margin-top:8px}.au-card summary{cursor:pointer;font-size:13px;font-weight:700;color:var(--tx2);padding:7px 0}.au-row{display:flex;align-items:center;gap:10px;padding:7px 0;border-top:1px solid var(--line);font-size:13.5px}.au-row span:first-child{flex:1;min-width:0;overflow-wrap:anywhere}.au-row b{color:var(--tx);white-space:nowrap}.au-row.fine :is(span,b){opacity:.5;text-decoration:line-through}
.au-row button{border:1px solid var(--line);background:none;color:var(--tx3);font-family:inherit;font-size:12px;font-weight:600;padding:8px 10px;min-height:36px;border-radius:10px;cursor:pointer;flex-shrink:0}.au-learn{margin-top:12px}
.au-step{display:flex;align-items:center;gap:12px;margin-top:10px}.au-step span{flex:1;color:var(--tx2)}.au-step b{min-width:26px;text-align:center;font-size:17px;color:var(--tx)}.au-step button{width:44px;height:44px;padding:0;font-size:20px;border-radius:13px;border:1px solid var(--line);background:var(--soft2);color:var(--tx);cursor:pointer}
#au-foot{padding-top:12px;display:flex;gap:8px}#au-foot .btn{flex:1;padding:13px}.au-who{margin:4px 0 2px;font-size:12.5px;line-height:1.5;color:var(--tx4)}
</style>`);
document.body.insertAdjacentHTML('beforeend','<div class="modal" id="audit-modal"><div class="modal-box" role="dialog" aria-labelledby="au-title"><h3 id="au-title" tabindex="-1" style="outline:none"></h3><div id="au-body"></div><div id="au-foot"></div></div></div>');
const modal=$('audit-modal');
function close(){modal.classList.remove('open')}
const chips=(act,opts,on,k='')=>`<div class="au-chips">${opts.map(o=>`<button type="button" data-a="${act}" data-k="${esc(k)}" data-v="${esc(o)}" aria-pressed="${on===o}">${esc(o)}</button>`).join('')}</div>`;
// A bet the student says was fine comes off the count
function counted(){
  const f=draft().fine,v=look(week,over?addDays(week,6):today(),over);
  v.slips.forEach(s=>{const n=s.list.filter(x=>x.id&&f[s.k+x.id]).length;s.fine=n;s.left=s.n-n});
  return v;
}
function goals(v){
  const d=draft(),k=v.slips.filter(s=>s.left>0).map(s=>s.k);
  if(d.missed>0)k.push('missed');if(d.expired>0)k.push('expired');
  return k.length?k.map(x=>SLIPS[x].goal):['Keep doing what I did this week'];
}
function slipCard(s){
  const r=SLIPS[s.k],d=draft(),can=s.k!=='nonpromo'&&s.k!=='bsp'&&s.k!=='open'&&over;
  return`<div class="au-card"><b>${esc(s.fine?(s.left?s.left+' left to look at':'All fine, nothing to change'):s.t)}</b>${s.fine?`<div>${esc(s.t)}, and you said ${s.fine===1?'one was':s.fine+' were'} fine.</div>`:''}
    ${s.list.length?`<details data-d="${s.k}"${openList[s.k]?' open':''}><summary>${s.k==='nonpromo'?'See which bookies':'See which ones'}</summary>${s.list.map(x=>{const on=x.id&&d.fine[s.k+x.id];return`<div class="au-row${on?' fine':''}"><span>${esc(x.t)}</span><b>${esc(x.x)}</b>${can?`<button type="button" data-a="fine" data-k="${esc(s.k+x.id)}" aria-pressed="${!!on}">${on?'Undo':'It was fine'}</button>`:''}</div>`}).join('')}</details>`:''}
    ${over&&s.left>0?`<div class="au-q">What happened?</div>${chips('why',r.reasons,d.why[s.k],s.k)}`:''}
    ${s.left>0&&(!over||d.why[s.k])?`<p><b>Why it matters:</b> ${esc(r.why)}</p><p><b>${r.now?'Good news':'Next time'}:</b> ${esc(r.next)}</p>${r.now?'<button type="button" class="btn btn-s btn-sm au-learn" data-a="now">Fill them in</button>':`<div class="au-chips au-learn">${r.learn?`<button type="button" data-a="learn" data-k="${s.k}">${esc(r.learn[0])}</button>`:''}<button type="button" data-a="ask" data-k="${s.k}">Ask the AI coach</button></div>`}`:''}</div>`;
}
let openList={};
function draw(){
  const body=$('au-body'),top=body.scrollTop,w=lastWeek(),saved=over&&doneRow(week),v=counted(),d=draft();
  $('au-title').textContent=over?'Your week in review':'Your week so far';
  let h=`<div class="au-sub">${over||week!==today()?short(week)+' to '+(over?short(addDays(week,6)):'today'):'Today'}. ${_plural(v.bets,'bet')}, and ${_plural(v.bonuses,'bonus bet')} used.${over?'':' The week isn\'t over, so this only looks at what you\'ve done so far.'}</div>`;
  if(betIn(w)||!over)h+=`<div class="au-seg"><button type="button" data-a="wk" data-v="last" aria-pressed="${over}">Last week</button><button type="button" data-a="wk" data-v="now" aria-pressed="${!over}">This week so far</button></div>`;
  let foot='<button type="button" class="btn btn-s" data-a="close">Close</button>';
  if(saved){
    const a=saved.answers;
    h+=`<div class="au-card au-good"><b>${mem.waiting===saved?'Done. It will send when you have signal':'Done for the week'}</b>This week's goal: ${esc(a.goal)}.</div>`;
    h+=(a.slips||[]).map(s=>`<div class="au-card"><b>${esc(s.t)}</b>${s.why?esc(s.why)+'. ':''}<p><b>Next time:</b> ${esc((SLIPS[s.k]||{}).next||'')}</p></div>`).join('');
  }else if(!v.bets&&!v.bonuses)h+=`<div class="au-card"><b>Nothing logged ${over?'that week':'yet this week'}</b>There's nothing to look back on here.</div>`;
  else{
    const was=over&&before(week);
    if(was){const p=(was.answers.slips||[]).find(s=>(SLIPS[s.k]||{}).goal===was.answers.goal),c=p&&v.slips.find(s=>s.k===p.k);
      h+=`<div class="au-card"><b>Your last goal: ${esc(was.answers.goal)}</b>${p&&p.k!=='bsp'?`It was ${p.n} that week and ${c?c.left:0} this time.`:''}<div class="au-q">How did it go?</div>${chips('how',['Did it','Partly','Not this time'],d.how)}</div>`}
    if(v.good.length)h+=`<div class="au-card au-good"><b>What you did well</b>${v.good.slice(0,4).map(g=>`<div><i>✓</i><span>${esc(g)}</span></div>`).join('')}</div>`;
    h+=v.slips.map(slipCard).join('');
    if(!v.slips.length)h+='<div class="au-card"><b>Nothing slipped that the app can see</b>Nice work.</div>';
    if(over){
      const step=(k,t)=>`<div class="au-step"><span>${t}</span><button type="button" data-a="step" data-k="${k}" data-v="-1" aria-label="One less">−</button><b>${d[k]||0}</b><button type="button" data-a="step" data-k="${k}" data-v="1" aria-label="One more">+</button></div>`;
      h+=`<div class="au-card"><b>Two things the app can't see</b>${step('missed','Promos you meant to do but missed')}${step('expired','Bonus bets that ran out')}${['missed','expired'].filter(k=>d[k]>0).map(k=>`<p>${esc(SLIPS[k].why)} <b>Next time:</b> ${esc(SLIPS[k].next)}</p>`).join('')}</div>`;
      const g=goals(v);if(!g.includes(d.goal))d.goal='';
      h+=`<div class="au-card"><b>Pick one thing for this week</b><div style="margin-bottom:9px">You'll be asked how it went next time.</div>${chips('goal',g,d.goal)}</div><div class="au-who">Your coaches can see your answers and when you did this. It's there so they can help.</div>`;
      foot='<button type="button" class="btn btn-s" data-a="close">Later</button><button type="button" class="btn btn-p" data-a="done">Done</button>';
    }
  }
  body.innerHTML=h;$('au-foot').innerHTML=foot;body.scrollTop=top;
}
function open(last){
  account();if(!allowed())return;
  over=last;week=last?lastWeek():monday();openList={};draw();modal.classList.add('open');$('au-body').scrollTop=0;$('au-title').focus();
}
function finish(){
  const v=counted(),d=draft(),was=before(week);
  if(!d.goal){toast('Pick one thing for this week first','warn');const c=$('au-body');c.scrollTop=c.scrollHeight;return}
  const slips=v.slips.filter(s=>s.left>0).map(s=>({k:s.k,t:s.fine?s.t+' ('+s.fine+' marked fine)':s.t,n:s.left,...(s.of?{of:s.of}:{}),...(d.why[s.k]?{why:d.why[s.k]}:{})}));
  const fine=v.slips.filter(s=>s.fine&&!s.left).map(s=>s.t);
  mem.waiting={week_start:week,answers:{v:1,bets:v.bets,good:v.good.slice(0,4),slips,...(fine.length?{fine}:{}),missed:d.missed||0,expired:d.expired||0,goal:d.goal,...(was?{last_goal:was.answers.goal,last_how:d.how||'Didn\'t say'}:{})}};
  delete mem.draft;keep();draw();$('au-body').scrollTop=0;refreshNext();toast('Nice one. That\'s your week done');send();
}
// The list stays open or shut when the sheet is drawn again
modal.addEventListener('toggle',e=>{const k=e.target.dataset&&e.target.dataset.d;if(k&&e.target.isConnected)openList[k]=e.target.open},true);
modal.onclick=e=>{
  if(e.target===modal)return close();
  const b=e.target.closest('[data-a]');if(!b)return;
  const{a,k,v}=b.dataset,d=draft(),same=()=>[...modal.querySelectorAll('[data-a]')].find(x=>x.dataset.a===a&&x.dataset.k===k&&x.dataset.v===v);
  if(a==='close')return close();
  if(a==='done')return finish();
  if(a==='wk')return open(v==='last');
  if(a==='learn'){SLIPS[k].learn[1](counted().slips.find(s=>s.k===k),d.why[k]);return}
  if(a==='now'){const s=counted().slips.find(s=>s.k==='open');close();if(s)nextGo(...s.go);return}
  if(a==='ask'){const s=counted().slips.find(s=>s.k===k);close();askCoachAbout('In my week I had this: '+(s?s.t:SLIPS[k].goal)+'. Why does it matter, and what should I do differently?');return}
  if(a==='why')d.why[k]=d.why[k]===v?'':v;
  if(a==='fine')d.fine[k]?delete d.fine[k]:d.fine[k]=1;
  if(a==='step')d[k]=Math.max(0,Math.min(99,(d[k]||0)+ +v));
  if(a==='goal')d.goal=v;
  if(a==='how')d.how=v;
  keep();draw();const f=same();if(f)f.focus({preventScroll:true});
};
modal.onkeydown=e=>{if(e.key==='Escape')close()};
// One row in To do. It only adds to the number on the button while last week's is waiting
function row(bets){
  account();if(!allowed())return null;
  if(due(bets))return{due:true,t:'Look back on your week',d:'See what went well and what slipped. It takes about two minutes.',btn:'Start',go:'SelfAudit.open(true)'};
  const r=doneRow(lastWeek());
  return{t:'Check my week',d:r&&r.answers?'This week\'s goal: '+r.answers.goal+'.':'See how you\'re going so far, any time.',btn:'Check',go:'SelfAudit.open(false)'};
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&uid&&(rows||mem.rows))start()});
window.addEventListener('online',()=>send());
window.SelfAudit={open,row,start};
})();
