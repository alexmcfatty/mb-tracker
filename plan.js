// Today's plan: what is worth doing today, in order, worked out from what the student has logged. It fills the To do box.
// ONLY READS. Nothing here changes a bet, bonus, balance or setting, and every button just opens the right place.
// Every dollar figure comes from the student's own numbers (their conversion rate, what they logged on this weekday before).
// Where there is nothing to go on, no figure is shown. A deposit or a new kind of promo is never counted in the day's total.
(function(){
const FULL=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const MONTH=['January','February','March','April','May','June','July','August','September','October','November','December'];
const dayOf=t=>{const d=t?new Date(t):new Date();return isNaN(d)?'':d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const gap=(a,b)=>Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/86400000);
const sum=(a,f)=>a.reduce((s,x)=>s+(+f(x)||0),0);
const plural=(n,w,ws)=>n+' '+(n===1?w:ws||w+'s');
const usd=n=>'$'+Math.round(n).toLocaleString('en-AU');
const median=a=>{if(!a.length)return 0;const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2};
const to5=n=>Math.max(5,Math.round(n/5)*5);
const and=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a[a.length-1];
// "7 days", "2 weeks", "24 hours", as a coach typed it in the bookie list. Anything else gives no date at all
function lifeDays(text){
  const m=/(\d+)\s*(hour|hr|day|week|month)/i.exec(text||'');if(!m)return null;
  const n=+m[1],u=m[2].toLowerCase();
  return u[0]==='h'?Math.max(1,Math.round(n/24)):u[0]==='d'?n:u[0]==='w'?n*7:n*30;
}
// The sort of promo, so one a student has never tried can be told from one they do every week
const KINDS=[['money back',/money\s*back|cash\s*back|2nd|3rd|second|third/i],['free hit',/free\s*hit|stake\s*back|bonus\s*back|bet\s*back/i],['multi',/\bleg|fail|multi|insurance/i],['boost',/boost/i],['deposit',/deposit/i]];
const kind=name=>(KINDS.find(([,re])=>re.test(name||''))||[''])[0];
const byWhen=(on,today)=>{const left=gap(today,on);return left<=0?'today':left===1?'by tomorrow':left<7?'by '+FULL[new Date(on+'T00:00:00').getDay()]:'in '+left+' days'};

// d: everything the plan looks at, gathered by read() below. Kept apart so it can be tested with made-up students.
function build(d){
  const today=dayOf(d.now),wd=new Date(today+'T00:00:00').getDay(),cfg=d.cfg||{},items=[],info=[];
  const bets=d.bets||[],bonuses=d.bonuses||[],bookies=(d.bookies||[]).filter(k=>k.active&&!k.deleted);
  const name=id=>{const k=(d.bookies||[]).find(x=>x.id===id);return k?(k.alias||k.name):'your bookie'};
  const canon=d.canon||(x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,''));
  const since=oncePer(x=>gap(x,today));
  const head={day:FULL[wd]+' '+(+today.slice(8))+' '+MONTH[+today.slice(5,7)-1]};

  // ── Brand new: nothing logged yet ──
  if(!bets.length&&!bonuses.length){
    if(!bookies.length)items.push({k:'Track',t:'Add your bookies',d:'Put in the bookies you have joined. It makes logging a bet quick.',mins:2,btn:'Add',go:'goBookies()'});
    const next=(d.prac||[]).find(t=>!t.done);
    if(next)items.push({k:'Learn',t:'Practice: '+next.name,d:next.desc+'. Made-up money, so nothing can go wrong.',mins:5,btn:'Practice',go:"planPractice('"+next.id+"')"});
    items.push({k:'Track',t:'After your first bet, log it here',d:'Wait for your coach to tell you which bet comes first. Then put it in here straight after you place it.',mins:1,btn:'Log Bet',go:"showTab('logbet')"});
    return finish({...head,hello:'Welcome. Three small steps to get going.',items,info,starter:true});
  }

  // ── Back after time away ──
  const last=[...bets.map(b=>b.date||dayOf(b.createdAt)),...bonuses.map(b=>dayOf(b.settledAt||b.createdAt))].filter(x=>x&&x<=today).sort().pop();
  const away=last?gap(last,today):0,back=away>=14;
  if(back)head.hello='Welcome back. No rush. Start at the top: tidy up first, then ease back in.';

  // The student's own conversion rate once there is enough to go on; before that, the 70% that is the least to accept
  const fin=bonuses.filter(b=>(b.result==='Win'||b.result==='Loss')&&b.sourceType!=='deposit_match'),face=sum(fin,b=>b.bonusAmount);
  const own=face>0?sum(fin,d.bonusPnl)/face:0,mine=fin.length>=10&&own>=.4&&own<=.9,rate=mine?own:.7;
  const rateTxt=mine?'you usually keep '+Math.round(own*100)+'% of a bonus bet':'if you keep 70%, the lowest to accept';

  // ── Bets that need a result ──
  const betDay=b=>{const c=dayOf(b.createdAt);return (b.date||'')>c?b.date:(c||today)};
  const open=bets.filter(b=>b.result==='Pending').map(b=>({b,n:since(betDay(b))}));
  const due=open.filter(x=>x.n>0).sort((x,y)=>y.n-x.n);
  const settle=due.length?{k:'Track',t:plural(due.length,'bet')+(due.length===1?' needs a result':' need results'),d:'The oldest is '+name(due[0].b.bookieId)+', logged '+ago(due[0].n)+'. Your profit is only right once '+(due.length===1?'it is':'they are')+' in.',mins:Math.min(15,Math.max(1,due.length)),btn:'Settle',go:"nextGo('pending','"+(due[0].b.betCategory==='non-promo'?'non-promo':'promo')+"')"}:null;

  // ── Bonus bets ──
  // One with odds or a lay already typed in has been placed and is only waiting on its race
  const pend=bonuses.filter(b=>b.result==='Pending');
  const placed=pend.filter(b=>b.layStake>0||b.backOdds>1||b.fixedOdds>1),unused=pend.filter(b=>!placed.includes(b)).map(b=>{
    const life=lifeDays(d.expiry?d.expiry(name(b.bookieId)):''),age=b.createdAt?since(dayOf(b.createdAt)):0;
    return{b,amt:+b.bonusAmount||0,age,life,left:life==null?null:life-age,bk:name(b.bookieId)};
  });
  const soon=unused.filter(x=>x.left!=null&&x.left>=0&&x.left<=2).sort((x,y)=>x.left-y.left);
  const gone=unused.filter(x=>x.left!=null&&x.left<0).sort((x,y)=>x.left-y.left);
  const rest=unused.filter(x=>!soon.includes(x)&&!gone.includes(x)).sort((x,y)=>(x.left==null?99:x.left)-(y.left==null?99:y.left)||y.age-x.age);
  // Laying needs money in the exchange. Only said when the tracker has a Betfair figure and it is small next to the bonus
  const bfNote=list=>{const big=Math.max(0,...list.map(x=>x.amt));return cfg.bonusTurnoverMethod!=='nolay'&&d.bfFree!=null&&list.length&&d.bfFree<big*2?' You have '+usd(Math.max(0,d.bfFree))+' in Betfair. Check that is enough to cover the lay before you bet.':''};
  const bonusMins=n=>Math.min(30,n*10);
  let urgent=null,check=null,cash=null;
  if(soon.length){
    const f=soon[0],tot=sum(soon,x=>x.amt),when=byWhen(addDays(today,f.left),today);
    urgent={k:'Place',hot:true,t:soon.length===1?'Use your '+usd(f.amt)+' '+f.bk+' bonus bet '+when:'Use '+soon.length+' bonus bets before they run out ('+usd(tot)+')',
      d:(soon.length===1?'':'The first to go is '+f.bk+' '+usd(f.amt)+', '+when+'. ')+'Logged '+ago(f.age)+'. '+f.bk+' bonus bets usually last '+plural(f.life,'day')+', so check the exact date in your account.'+bfNote(soon),
      mins:bonusMins(soon.length),worth:tot*rate,note:rateTxt,btn:'Use it',go:"showTab('bonuses')"};
  }
  if(gone.length){
    const f=gone[0],tot=sum(gone,x=>x.amt);
    check={k:'Track',t:gone.length===1?'Check your '+usd(f.amt)+' '+f.bk+' bonus bet is still there':'Check '+gone.length+' bonus bets that may have run out ('+usd(tot)+')',
      d:f.bk+' bonus bets usually last '+plural(f.life,'day')+', and '+(gone.length===1?'this one':'the oldest')+' was logged '+ago(f.age)+'. Look in your '+f.bk+' account. If it is still there, use it today. If it is gone, tell your coach so your numbers stay right.',
      mins:2*gone.length,btn:'Check it',go:"showTab('bonuses')"};
  }
  if(rest.length){
    const f=rest[0],tot=sum(rest,x=>x.amt);
    cash={k:'Place',t:rest.length===1?'Use your '+usd(f.amt)+' '+f.bk+' bonus bet':rest.length+' bonus bets to use ('+usd(tot)+')',
      d:(f.left!=null?'The first to run out is '+f.bk+', '+byWhen(addDays(today,f.left),today)+'.':f.age>=4?'The oldest is '+f.bk+', from '+ago(f.age)+'. Look in your '+f.bk+' account for the date it runs out.':'Look in your bookie account for the date '+(rest.length===1?'it runs':'they run')+' out.')+bfNote(rest),
      mins:bonusMins(rest.length),worth:tot*rate,note:rateTxt,btn:'Use it',go:"showTab('bonuses')"};
  }
  if(placed.length){
    const late=placed.filter(b=>b.createdAt&&since(dayOf(b.updatedAt||b.createdAt))>=2);
    info.push({t:plural(placed.length,'bonus bet')+' placed and waiting on '+(placed.length===1?'its result':'results'),d:late.length?'Put the result in when the race is over. '+(late.length===1?'One has':late.length+' have')+' been waiting 2 days or more.':'Nothing to do until the race is over.'});
  }

  // ── Today's promos at the student's own bookies ──
  const promoBets=bets.filter(b=>b.betCategory==='promo'&&b.result!=='Void'&&b.date);
  const kindOf=oncePer(id=>kind((d.ptypes||[]).find(p=>p.id===id)?.name)),known=new Set(promoBets.map(b=>kindOf(b.promoId)).filter(Boolean));
  const pr=d.promos?d.promos(0):null,yours=pr?pr.yours.filter(p=>p.left>0):[];
  // What this student really does on this weekday: the middle of their last few, never a guess from the promo list
  const byDay=new Map();promoBets.forEach(b=>{const n=since(b.date);if(n>0&&n<=56&&n%7===0){const x=byDay.get(b.date)||{n:0,ev:0};x.n++;x.ev+=+d.betEV(b)||0;byDay.set(b.date,x)}});
  const usual=[...byDay.values()],habit=usual.length>=2?{n:Math.round(median(usual.map(x=>x.n))),ev:median(usual.map(x=>x.ev)),days:usual.length}:null;
  const done=promoBets.filter(b=>b.date===today),doneEv=sum(done,d.betEV);
  let promo=null;
  if(yours.length||(habit&&habit.days>=3&&!(pr&&pr.yours.length))){
    const fresh=yours.filter(p=>kind(p.promo)&&known.size&&!known.has(kind(p.promo))),beginner=promoBets.length<5;
    // Money in the bookie: only mentioned when the tracker has a figure for it and it is under their usual bet there
    const short=[...new Set(yours.map(p=>p.bookie))].map(bk=>{
      const k=bookies.find(x=>canon(x.name||x.alias)===canon(bk));if(!k||!(k.id in (d.balances||{})))return null;
      const st=median(promoBets.filter(b=>b.bookieId===k.id).slice(-10).map(b=>+b.stake||0)),bal=+d.balances[k.id]||0;
      return st>0&&bal<st?{bk,bal,st}:null}).filter(Boolean);
    const allShort=yours.length&&short.length===new Set(yours.map(p=>p.bookie)).size;
    const left=habit?Math.max(0,habit.ev-doneEv):0,leftN=habit?Math.max(0,habit.n-done.length):0;
    const caught=habit&&done.length>=habit.n;
    const first=[...yours].sort((a,b)=>known.has(kind(b.promo))-known.has(kind(a.promo))).slice(0,2).map(p=>p.bookie+' '+p.promo.toLowerCase());
    const usualTxt=habit?' Your usual '+FULL[wd]+' is about '+plural(habit.n,'promo bet')+'.':'';
    let txt=yours.length?(yours.length>2?first.join(', ')+' and '+(yours.length-2)+' more':and(first))+'.':'No promo list from your coach today. If you want to bet, check your bookies\' promo pages.';
    txt+=usualTxt;
    if(done.length)txt+=' You have logged '+done.length+' so far today.';
    if(beginner&&yours.length)txt+=' Only do the ones your coach has shown you.';
    else if(fresh.length&&!cfg.cpDone)txt+=' '+(fresh.length===1?fresh[0].bookie+' '+fresh[0].promo.toLowerCase()+' is new to you. Ask your coach before trying it.':fresh.length+' are new to you. Ask your coach before trying those.');
    if(back)txt+=' Start with one you have done before.';
    short.slice(0,2).forEach(s=>txt+=' '+s.bk+' only has '+usd(s.bal)+' in it.');
    if(short.length)txt+=' Only top up if that is already in your plan.';
    if(caught)info.push({t:FULL[wd]+"'s promos: "+done.length+' logged',d:'That is about your usual '+FULL[wd]+'. Anything more is a bonus.'});
    else promo={k:'Find',t:yours.length?FULL[wd]+"'s promos: "+yours.length+' at your bookies':FULL[wd]+' is one of your usual betting days',d:txt,
      mins:habit?to5(leftN*3):Math.min(15,5*Math.max(1,yours.length)),minsTxt:habit?'':'5 min each',worth:habit&&!beginner&&!allShort&&left>=1?left:0,note:'your usual '+FULL[wd]+(done.length?', less what is logged':''),
      btn:yours.length?'See promos':'Log Bet',go:d.promos&&yours.length?'planPromos()':"showTab('logbet')"};
  }
  // The next day with something on, for a quiet day
  let nextUp='';
  if(d.promos)for(let i=1;i<=6&&!nextUp;i++){const p=d.promos(i);if(p&&p.yours.length)nextUp=(i===1?'Tomorrow':FULL[(wd+i)%7])+' has '+plural(p.yours.length,'promo')+' at your bookies.'}

  // ── A deposit offer from a forwarded email: a heads up, never counted, never pushed ──
  let offer=null;
  const offers=(d.offers||[]).filter(o=>o.kind==='offer'&&o.status==='new'&&(o.expires?o.expires>=today&&gap(today,o.expires)<=7:o.received_at&&since(dayOf(o.received_at))<=7)).sort((a,b)=>(a.expires||'9')<(b.expires||'9')?-1:1);
  if(offers.length){
    const o=offers[0],bk=o.bookie||'A bookie',money=[o.deposit!=null?'deposit $'+o.deposit:'',o.bonus!=null?'get a $'+o.bonus+' bonus':''].filter(Boolean).join(', ');
    offer={k:'Find',t:bk+' deposit offer'+(o.expires?' ends '+byWhen(o.expires,today).replace(/^by /,''):'')+(offers.length>1?', and '+(offers.length-1)+' more':''),
      d:(money?money[0].toUpperCase()+money.slice(1)+'. ':'')+'Just a heads up. You don\'t have to take it. Ask your coach before you put money in.',mins:5,btn:'Look',go:"showTab('bonuses')"};
  }

  // ── Non-promos behind, same rule and words as before ──
  let behindRow=null,bsp=null;
  if(!cfg.cpDone){
    const at=new Map();bets.filter(b=>b.result!=='Void').forEach(b=>{const l=at.get(b.bookieId);l?l.push(b):at.set(b.bookieId,[b])});
    const behind=bookies.map(k=>{const x=at.get(k.id)||[],p=x.filter(b=>b.betCategory==='promo').length,n=x.filter(b=>b.betCategory==='non-promo').length;
      return{k,gap:p-n,ok:!p||n/p>=0.95,live:x.some(b=>b.date&&since(b.date)<=14)}}).filter(r=>!r.ok&&r.live).sort((x,y)=>y.gap-x.gap);
    // Someone a long way behind isn't keeping non-promos level, so it isn't put in front of them every day
    if(behind.length&&behind[0].gap<=10)behindRow={k:'Place',t:'Place a non-promo at '+(behind[0].k.alias||behind[0].k.name),d:'It is '+behind[0].gap+' behind its promos'+(behind.length>1?', and '+plural(behind.length-1,'other bookie')+(behind.length===2?' is':' are')+' behind too':'')+'. One today is enough.',mins:5,btn:'Log one',go:"nextGo('log','non-promo')"};
  }
  const noBsp=bets.filter(b=>b.betCategory==='non-promo'&&!b.bsp&&b.result!=='Pending'&&b.result!=='Void'&&b.date&&since(b.date)<=14);
  if(noBsp.length&&noBsp.length<=10)bsp={k:'Track',t:plural(noBsp.length,'non-promo')+' missing a BSP',d:'Without it the bet counts as no EV.',mins:Math.min(10,noBsp.length),btn:'Add',go:"nextGo('history','non-promo')"};

  // ── Looking back, and learning ──
  const audit=d.audit&&d.audit.due?{k:'Review',t:d.audit.t,d:d.audit.d,mins:2,btn:d.audit.btn,go:d.audit.go}:null;
  const cp=parseInt(cfg.checkpoint,10)||1,topic=!back&&!cfg.cpDone&&cp<=2?(d.prac||[]).find(t=>!t.done&&(cp<2||t.late)):null;
  const learn=topic?{k:'Learn',t:'Practice: '+topic.name,d:topic.desc+'. Made-up money.',mins:5,btn:'Practice',go:"planPractice('"+topic.id+"')"}:null;

  const today0=open.filter(x=>x.n<=0).length;
  if(today0)info.unshift({t:plural(today0,'bet')+' from today waiting on '+(today0===1?'a result':'results'),d:'Nothing to do until '+(today0===1?'it finishes':'they finish')+'.'});

  // In order: what runs out first, then what makes the numbers right, then today's chances, then the rest.
  // After time away the tidying comes before any new bet.
  const order=back?[settle,check,urgent,cash,audit,promo,offer,behindRow,bsp]:[urgent,settle,check,promo,audit,offer,cash,behindRow,bsp,learn];
  order.filter(Boolean).forEach(x=>items.push(x));
  return finish({...head,items,info,nextUp,back});
}
function finish(p){
  p.mins=sum(p.items,x=>x.mins);p.worth=sum(p.items,x=>x.worth);
  p.quiet=!p.items.length;
  return p;
}
function ago(n){return n<=0?'today':n===1?'yesterday':n+' days ago'}
function addDays(day,n){const d=new Date(day+'T00:00:00');d.setDate(d.getDate()+n);return dayOf(d)}
function oncePer(f){const m=new Map();return x=>{if(!m.has(x))m.set(x,f(x));return m.get(x)}}

// ── In the app ───────────────────────────────────────────────────────────────
let offers=[],offersFor='';
// Gathers what build() needs. peek() hands back shared copies, so nothing from here is ever changed.
function read(bets,bonuses,cfg){
  const PR=window.PromoRoutine||{},uid=typeof _syncUser!=='undefined'&&_syncUser?_syncUser.id:'';
  let prac=[];try{if(window.practiceTopics)prac=practiceTopics()}catch(e){}
  return{now:new Date(),bets,bonuses,cfg,bookies:peek(K.bookies,[]),balances:peek(K.balances,{}),ptypes:peek(K.promos,[]),
    bonusPnl,betEV:b=>betEV(b)||0,canon:PR.canon,expiry:PR.expiry,promos:PR.day,offers:offersFor===uid?offers:[],
    bfFree:typeof bfAvailable==='function'?bfAvailable():null,prac,audit:window.SelfAudit?SelfAudit.row(bets):null};
}
// Deposit offers are read once per sign-in, the same rows the Bonuses tab shows. Missing table or no signal: simply none.
async function loadOffers(uid){
  try{const{data,error}=await supa.from('deposit_offers').select('kind,bookie,deposit,bonus,expires,status,received_at').neq('status','dismissed').order('received_at',{ascending:false}).limit(40);
    if(error||!uid)return;offers=data||[];offersFor=uid;if(typeof queueNext==='function')queueNext()}catch(e){}
}
const e=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const hrs=m=>{const h=Math.round(m/30)/2;return h+(h===1?' hour':' hours')};
const time=x=>x.mins?'<span>'+(x.minsTxt||(x.mins<60?x.mins+' min':hrs(x.mins)))+'</span>':'';
// The rows for To do. canAct is false for a coach looking at a student's app without Edit on.
function html(p,canAct){
  const SHOW=4,fold=p.items.length>SHOW+1;   // a short list first: the rest waits behind one tap
  const first=fold?p.items.slice(0,SHOW):p.items,later=fold?p.items.slice(SHOW):[],m1=sum(first,x=>x.mins),w1=sum(first,x=>x.worth),m2=sum(later,x=>x.mins);
  const top=p.quiet?'':[m1?(fold?'First '+SHOW+': about ':'About ')+(m1<60?m1+' minutes':hrs(m1)):'',w1>=1?'worth about '+usd(w1)+' on average':''].filter(Boolean).join(', ');
  let h=`<div class="pl-head"><h3>Today's plan</h3><p>${e(p.day)}${top?'<br><b>'+e(top)+'</b>':''}</p></div>`;
  if(p.hello)h+=`<div class="pl-hello">${e(p.hello)}</div>`;
  if(p.quiet)h+=`<div class="pl-quiet"><b>Nothing worth doing today</b>No bets waiting on a result and no bonus bets to use. ${e(p.nextUp||'Enjoy the day off.')}</div>`;
  const one=(x,i)=>`<div class="pl-row${x.hot?' hot':''}"><i>${i+1}</i><div class="pl-txt"><small>${e(x.k)}</small><b>${e(x.t)}</b><p>${e(x.d)}</p><div class="pl-act"><div class="pl-tags">${time(x)}${x.worth>=1?`<span class="v">about ${usd(x.worth)} on average</span><em>${e(x.note||'')}</em>`:''}</div>${canAct?`<button class="btn ${i?'btn-s':'btn-p'} btn-sm" onclick="${x.go}">${e(x.btn)}</button>`:''}</div></div></div>`;
  h+=p.items.slice(0,fold?SHOW:99).map(one).join('');
  if(fold)h+=`<details class="pl-more"><summary>${p.items.length-SHOW} more if you have time${m2?' (about '+(m2<60?m2+' min':hrs(m2))+')':''}</summary>${p.items.slice(SHOW).map((x,i)=>one(x,i+SHOW)).join('')}</details>`;
  h+=p.info.map(x=>`<div class="pl-row wait"><i>·</i><div class="pl-txt"><b>${e(x.t)}</b><p>${e(x.d)}</p></div></div>`).join('');
  if(!p.quiet&&!p.starter&&p.nextUp)h+=`<div class="pl-next">${e(p.nextUp)}</div>`;
  if(p.worth>=1)h+='<div class="pl-foot">The dollar figures are averages over many bets, going by your own numbers. They are not a promise for today. Only bet what your checkpoint and the money already in your accounts allow.</div>';
  return h;
}
// Today's promos are the card at the top of Home, where they are ticked off
window.planPromos=()=>{showTab('dashboard');const t=document.getElementById('today-promos');if(t&&!t.hidden)window.scrollTo(0,Math.max(0,t.getBoundingClientRect().top+window.scrollY-document.querySelector('.nav').offsetHeight-12))};
window.planPractice=id=>{showTab('agent');setLearn('more');if(window.openPracticePage)openPracticePage(id)};
document.head.insertAdjacentHTML('beforeend',`<style>
.pl-head h3{margin:0 0 2px;font-size:19px}.pl-head p{margin:0 0 6px;font-size:13.5px;line-height:1.5;color:var(--tx3)}.pl-head p b{color:var(--tx);font-weight:700}
.pl-hello,.pl-quiet{margin:8px 0 4px;padding:13px 15px;border-radius:16px;background:var(--soft);font-size:14px;line-height:1.5;color:var(--tx2)}.pl-quiet b{display:block;font-size:16px;color:var(--tx);margin-bottom:2px}
.pl-row{display:flex;align-items:flex-start;gap:12px;padding:14px 0;border-bottom:1px solid var(--line)}
.pl-row>i{flex:0 0 26px;height:26px;margin-top:1px;border-radius:50%;background:var(--soft2);color:var(--tx);font-style:normal;font-size:13px;font-weight:800;display:grid;place-items:center}
.pl-row.hot>i{background:var(--red);color:#fff}.pl-row.wait>i{background:none;color:var(--tx4);font-size:22px}.pl-row.wait b{font-weight:600}
.pl-txt{flex:1;min-width:0;overflow-wrap:anywhere}.pl-txt small{display:block;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--tx4)}
.pl-txt b{display:block;font-size:15px;line-height:1.35;color:var(--tx)}.pl-txt p{margin:3px 0 0;font-size:13.5px;line-height:1.5;color:var(--tx3)}
.pl-act{display:flex;align-items:flex-end;gap:10px;margin-top:10px}.pl-tags{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:6px}.pl-tags span{padding:3px 10px;border-radius:99px;background:var(--soft2);color:var(--tx2);font-size:12px;font-weight:700}
.pl-tags .v{background:#22b86626;color:#22b866}body.light .pl-tags .v{color:#12783f}.pl-tags em{font-style:normal;font-size:12px;color:var(--tx4)}
.pl-row .btn{flex:0 0 auto;width:auto;min-width:84px;min-height:44px;padding:10px 18px;border-radius:99px}
.pl-more>summary{padding:14px 0;font-size:14px;font-weight:700;color:var(--tx);cursor:pointer;border-bottom:1px solid var(--line)}.pl-more[open]>summary{color:var(--tx3)}
.pl-next{padding:13px 0 0;font-size:13.5px;color:var(--tx3)}.pl-foot{margin-top:12px;font-size:12px;line-height:1.5;color:var(--tx4)}
.pl-rest{margin-top:6px;border-top:1px solid var(--line)}.pl-row:last-child{border-bottom:0}
</style>`);
if(typeof supa!=='undefined')supa.auth.onAuthStateChange((_,session)=>setTimeout(()=>{
  const u=session&&session.user;
  if(!u||typeof COACHVIEW!=='undefined'&&COACHVIEW||typeof READONLY!=='undefined'&&READONLY){offers=[];offersFor='';return}
  if(u.id!==offersFor)loadOffers(u.id);
},0));
window.Plan={build,read,html,lifeDays,kind};
if(typeof queueNext==='function')queueNext();   // the page may have drawn To do before this file arrived
})();
