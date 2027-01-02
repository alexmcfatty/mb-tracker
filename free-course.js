// Free accounts only (app_metadata.plan === 'free', which only the server can set).
// One thing to do per screen. The bookies, amounts and course wording come from the free_course table (row 'v2'), not from this
// file, because this repo is public.
//
// What is saved where:
//   results and money moves: the tracker's own list (K.adj), in the same shape as always, so the coach dashboard and an
//     upgraded account read them as before
//   where they are up to, the match they picked and its prices: free_progress (one row each), with a copy on the device. It is
//     separate from the tracker's saving, so nothing here can touch a student's bets
(function(){
  let C=null,S=null,saveT=0;
  const PHASES=['Get set','First bets','Bonus one','Bonus two','Withdraw'];
  const r2=v=>Math.round(v*100)/100;
  const money=v=>{const n=r2(Math.abs(v));return(v<0?'-$':'$')+(n%1?n.toFixed(2):n.toLocaleString('en-AU'));};
  const about=v=>(v<0?'-$':'$')+Math.round(Math.abs(v)).toLocaleString('en-AU');
  const $=s=>document.querySelector('#tab-course '+s);

  // ── Results and money (the tracker's list, same shape as before) ──
  const all=()=>ls(K.adj,[]).filter(a=>a.source==='free-course');
  const entries=()=>all().filter(a=>a.delta);
  const moves=()=>all().filter(a=>a.move);
  const addRecord=rec=>{const adj=ls(K.adj,[]);adj.push({id:uid(),source:'free-course',date:today(),createdAt:new Date().toISOString(),...rec});ss(K.adj,adj);};
  const entry=id=>entries().filter(a=>a.step===id).pop();
  const done=id=>!!entry(id);
  const total=()=>r2(entries().reduce((t,a)=>t+a.amount,0));
  const A=()=>C.books.a,B=()=>C.books.b;
  function balances(){
    const bal={[A().name]:A().deposit,[B().name]:B().deposit};
    entries().forEach(e=>Object.entries(e.delta).forEach(([k,v])=>bal[k]+=v));
    moves().forEach(m=>{if(m.move.from)bal[m.move.from]-=m.move.amount;bal[m.move.to]+=m.move.amount;});
    Object.keys(bal).forEach(k=>bal[k]=r2(bal[k]));
    return bal;
  }
  // The bonus that needs cash where the cash already is goes first, so most people never have to move money.
  // bonus1 is the one at bookie b (it needs cash at a); bonus2 is the one at bookie a.
  function bonusOrder(){
    if(done('bonus1')&&!done('bonus2'))return['bonus1','bonus2'];
    if(done('bonus2')&&!done('bonus1'))return['bonus2','bonus1'];
    if(done('bonus1')&&done('bonus2')){const l=entries().map(e=>e.step);return l.indexOf('bonus1')<l.indexOf('bonus2')?['bonus1','bonus2']:['bonus2','bonus1'];}
    const d=entry('deposits');
    return d&&d.delta[B().name]>0?['bonus2','bonus1']:['bonus1','bonus2'];
  }
  const bonusOf=id=>id==='bonus1'?{at:B(),cashAt:A(),need:B().cashNeeded}:{at:A(),cashAt:B(),need:A().cashNeeded};

  // ── Where they are up to ──
  const key=()=>'mb_fc2_'+(_syncUser?_syncUser.id:'');
  const fresh=()=>({cur:'hello',seen:{},m:{},at:''});
  const local=()=>{try{const s=JSON.parse(localStorage.getItem(key())||'null');return s&&s.cur?s:null;}catch(e){return null;}};
  function save(now){
    S.at=new Date().toISOString();
    try{localStorage.setItem(key(),JSON.stringify(S));}catch(e){}
    clearTimeout(saveT);saveT=setTimeout(push,now?0:600);
  }
  async function push(){
    saveT=0;
    if(!_syncUser||!S)return false;
    try{const{error}=await supa.from('free_progress').upsert({user_id:_syncUser.id,step:S.cur,state:S,updated_at:S.at});return !error;}catch(e){return false;}
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&saveT){clearTimeout(saveT);push();}});
  async function load(){
    const mine=local();let theirs=null;
    try{const{data}=await supa.from('free_progress').select('state').eq('user_id',_syncUser.id).maybeSingle();theirs=data&&data.state&&data.state.cur?data.state:null;}catch(e){}
    S=!mine?theirs:!theirs?mine:(theirs.at>mine.at?theirs:mine);
    if(!S)S=fresh();
    S.seen=S.seen||{};S.m=S.m||{};
  }

  // ── The screens, in order. Each pair of bets is the same run of screens. ──
  function screens(){
    const out=C.screens.map(s=>({...s,ph:0}));
    const pair=(id,ph)=>{
      const add=(k,x)=>out.push({id:id+':'+k,k,pair:id,ph,...x});
      if(done(id)){add('won');return;}
      if(id==='deposits'){add('offer-a');add('offer-b');add('put');}
      else{add('see');if(balances()[bonusOf(id).cashAt.name]<needFor(id)||(S.m[id]&&S.m[id].moved))add('money');}
      if(id==='deposits')add('spot');add('find');add('prices');add('same');add('bet1');add('bet2');add('wait');
    };
    pair('deposits',1);bonusOrder().forEach((id,i)=>pair(id,2+i));
    out.push({id:'cash',k:'cash',ph:4},{id:'finish',k:'finish',ph:4});
    return out;
  }
  const finished=()=>['deposits','bonus1','bonus2'].every(done);
  const stakeOf=id=>{const m=S.m[id];return(m&&m.stake)||(id==='deposits'?A().deposit:bonusOf(id).at.bonus);};
  const needFor=id=>id==='deposits'?0:Math.ceil(bonusOf(id).need*stakeOf(id)/bonusOf(id).at.bonus);
  // Never later than the first pair that hasn't been logged, and never before one that has
  function place(){
    const L=screens();let i=L.findIndex(s=>s.id===S.cur);
    const firstOpen=L.findIndex(s=>s.pair&&!done(s.pair));
    if(i<0){const p=(S.cur||'').split(':')[0];i=L.findIndex(s=>s.pair===p);}
    if(i<0)i=0;
    if(firstOpen>=0&&i>firstOpen&&L[i].pair!==L[firstOpen].pair)i=firstOpen;
    // Results already logged (another phone, or the older version of the course): start at the first pair left to do
    const lastDone=L.map(s=>!!(s.pair&&done(s.pair))).lastIndexOf(true);
    if(lastDone>=0&&i<lastDone&&!(L[i].pair&&done(L[i].pair)))i=lastDone;
    return{L,i};
  }
  function go(d){
    const{L,i}=place();S.cur=L[Math.max(0,Math.min(L.length-1,i+d))].id;save(true);render();window.scrollTo(0,0);
  }
  const to=id=>{S.cur=id;save(true);render();window.scrollTo(0,0);};

  // ── The sums ──
  // oa is the favourite's price, ob the other team's. Returns what to bet and what happens, or what is wrong.
  function work(id,oa,ob){
    const bonus=id!=='deposits',s=stakeOf(id);
    const cap=(S.m[id]||{}).cap,full=bonus?Math.round(s*(ob-1)/oa):B().deposit,hedge=bonus&&cap?Math.min(cap,full):full;   // cap: all the cash they had for bet 2
    return bonus?{bonus,s,hedge,ifA:r2(hedge*(oa-1)),ifB:r2(s*(ob-1)-hedge)}
      :{bonus,s,hedge,ifA:r2(s*oa-s-hedge),ifB:r2(hedge*ob-hedge-s)};
  }
  const even=id=>id==='deposits'&&!!C.books.even, maxLoss=()=>C.books.maxLoss||0.065;
  function check(id,oa,ob){
    if(!(oa>1&&ob>1))return{bad:'Type both prices',why:'They look like 1.52 or 2.50.'};
    if(oa>=10||ob>=30)return{bad:'Did a decimal point go missing?',why:'Prices look like 1.52 or 2.50, not 152 or 250.'};
    if(oa>ob&&!even(id))return{bad:'Are these the right way round?',why:'The favourite is the team with the lower price.',swap:true};
    const w=work(id,oa,ob),worst=Math.min(w.ifA,w.ifB),tip=w.bonus?C.tips.bonus.replace('{bookie}',bonusOf(id).at.name):C.tips.cash;
    // Two prices that add up to less than this nearly always mean a draw is possible, or a slip of the finger
    if(1/oa+1/ob<0.97)return{bad:'Those prices look too good',why:'Check two things. Is there a third option called Draw? If so, find another match. Or did a decimal point go missing, like 15.2 for 1.52?'};
    if(!w.bonus&&(oa<A().minPrice||ob<B().minPrice))return{bad:'Not this one',why:tip};
    if(w.bonus?worst/w.s<0.48:-worst/(w.s+w.hedge)>maxLoss())return{bad:'Not this one',why:'You would give up too much at these prices. '+tip};
    if(w.bonus){
      const bal=balances(),c=bonusOf(id).cashAt.name,pot=Object.values(bal).reduce((a,b)=>a+Math.max(0,b),0);
      if(w.hedge>Math.max(pot,needFor(id)))return{bad:'This one needs too much cash',why:'You would have to put '+money(w.hedge)+' on the favourite. '+tip};
      if(w.hedge>Math.max(0,bal[c]))w.short=Math.ceil(w.hedge-Math.max(0,bal[c]));
    }
    return{ok:true,...w};
  }
  const num=v=>{const t=String(v).trim().replace(/^\$/,'').replace(',','.');return/^\d+(\.\d+)?$/.test(t)?+t:NaN;};
  const name=(id,t)=>{const m=S.m[id]||{};return esc((t==='a'?m.na:m.nb)||(t==='a'?'the favourite':'the other team'));};
  const Name=(id,t)=>{const n=name(id,t);return n.charAt(0).toUpperCase()+n.slice(1);};

  // ── Pieces ──
  const btn=(t,js,c='fc-go')=>`<button type="button" class="${c}" onclick="${js}">${t}</button>`;
  const acts=(...b)=>`<div class="fc-acts">${b.join('')}</div>`;
  const head=(t,p)=>`<h2 class="fc-h" tabindex="-1">${t}</h2>${p?`<p class="fc-lead">${p}</p>`:''}`;
  const tick='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.500 4.500L19 7.500"/></svg>';
  // Ticks are for things that are true or included. Things still to do get an empty circle, so nothing looks done before it is.
  const checks=(a,todo)=>`<ul class="fc-checks${todo?' todo':''}">${a.map(x=>todo?`<li><button type="button" aria-pressed="false" onclick="fcTick(this)">${tick}<span>${x}</span></button></li>`:`<li>${tick}<span>${x}</span></li>`).join('')}</ul>`;
  // A bet slip, the same shape every time, so they only have to copy it
  // Each bookie keeps one colour the whole way through: the first is red, the second blue
  const col=(id,t)=>id==='bonus2'?(t==='a'?'b':'a'):t;
  const slip=(o)=>`<div class="fc-slip ${o.t}${o.dim?' dim':''}"><div class="fc-slip-top"><b>${o.book}</b>${o.bonus?'<i>BONUS BET</i>':'<i>YOUR CASH</i>'}</div>
    <div class="fc-slip-row"><span>Bet on</span><b>${o.team}</b></div><div class="fc-slip-row"><span>Price</span><b>${o.price}</b></div>
    <div class="fc-slip-row big"><span>Amount</span><b>${o.amount}</b></div></div>`;
  function bets(id){
    const m=S.m[id],w=work(id,m.oa,m.ob),x=w.bonus?bonusOf(id):null,T=(t,book,amt,bonus)=>({once:x&&x.at.once,t:col(id,t),book,team:Name(id,t),other:Name(id,t==='a'?'b':'a'),price:(t==='a'?m.oa:m.ob).toFixed(2),amount:money(amt),raw:amt,bonus});
    return w.bonus?[T('b',x.at.name,w.s,true),T('a',x.cashAt.name,w.hedge)]:[T('a',A().name,w.s),T('b',B().name,w.hedge)];
  }
  const slips=id=>`<div class="fc-two">${bets(id).map(slip).join('')}</div>`;
  // A picture of the bookie's app with the taps numbered in order
  function app(id,n){
    const o=bets(id)[n-1];let k=0;const row=(t,x)=>`<li><em>${++k}</em><div><span>${t}</span>${x}</div></li>`;
    return `<div class="fc-app ${o.t}"><div class="fc-slip-top"><b>${o.book}</b>${o.bonus?'<i>BONUS BET</i>':'<i>YOUR CASH</i>'}</div><ol>
      ${row('Tap this team',`<div class="fc-odds"><b class="on">${o.team}<u>${o.price}</u></b><b>${o.other}</b></div>`)}
      ${o.bonus?row('Turn this on','<div class="fc-tog"><b>Use bonus bet</b><i></i></div><small>Can\'t find it? Stop here and tap Get help.</small>'):''}
      ${row('Type this amount',`<div class="fc-amt"><b>${o.amount}</b><button type="button" onclick="fcCopy(this,'${o.raw}')">Copy</button></div>${o.bonus&&o.once?`<small>${o.once}</small>`:''}`)}
      ${row('Check the team, price and amount, then place it once','<small>It\'s on when you can see it in My Bets.</small>')}</ol></div><p class="fc-note c">${o.book} may look a little different. The steps are the same.</p>`;
  }
  // Same result whoever wins, side by side
  function either(id){
    const m=S.m[id],w=work(id,m.oa,m.ob),c=(t,v)=>`<div class="${col(id,t)}"><span>If ${name(id,t)} win${m['n'+t]?'':'s'}</span><b>${v>0?'+':''}${about(v)}</b></div>`;
    return `<div class="fc-either">${c('a',w.ifA)}<i>or</i>${c('b',w.ifB)}</div>`;
  }
  // What has happened so far, one bar per round
  function steps(){
    const N={deposits:'First bets',bonus1:B().name+' bonus',bonus2:A().name+' bonus'};
    return bars([...entries().map(e=>[N[e.step]||'',e.amount]),['Total',total(),total()>0?'t up':'t']]);
  }
  function bars(rows){
    const top=Math.max(...rows.map(r=>Math.abs(r[1])),1);
    return `<div class="fc-steps">${rows.map(([l,v,c])=>`<div class="${c||''}"><span>${l}</span><i><u class="${v<0?'dn':''}" style="width:${Math.max(4,Math.round(Math.abs(v)/top*100))}%"></u></i><b>${v>0?'+':''}${money(v)}</b></div>`).join('')}</div>`;
  }
  // Each account with its cash and its bonus
  function pots(){
    const bal=balances(),{L,i}=place(),q=L[i],live={};
    if(q.pair&&['bet2','wait'].includes(q.k)&&S.m[q.pair]&&S.m[q.pair].oa)bets(q.pair).slice(0,q.k==='wait'?2:1).forEach(o=>{if(!o.bonus)live[o.book]=o.raw;});
    const bonus=(id,x)=>{const v=money(stakeOf(id));return done(id)?`${v} bonus used`:done('deposits')?`${v} bonus to use`:`${v} bonus on the way`;};
    return `<div class="fc-pots">${[[A(),'bonus2'],[B(),'bonus1']].map(([x,id])=>`<div><span>${x.name}</span><b>${money(Math.max(0,bal[x.name]-(live[x.name]||0)))}</b>${live[x.name]?`<small>${money(live[x.name])} is on a bet now</small>`:''}<small class="${done(id)?'used':''}">${GIFT}${bonus(id,x)}</small></div>`).join('')}</div>`;
  }
  const gift=(v,l)=>`<div class="fc-gift"><div>${GIFT}<b>${money(v)}</b><span>${l}</span></div><i>${svg('<path d="M4 12h15m-5.500-5.500L19 12l-5.500 5.500"/>')}</i><div class="c">${ICO.bank}<b>${about(v*.53)}</b><span>or so in cash</span></div></div>`;
  const svg=d=>`<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const GIFT=svg('<path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7S10.500 3 8 3.500 8 7 12 7zm0 0s1.500-4 4-3.500S16 7 12 7z"/>');
  const ICO={bank:svg('<path d="M3 9.500 12 4l9 5.500H3zM5.500 10v7M10 10v7M14 10v7M18.500 10v7M3.500 20h17"/>'),two:svg('<path d="M7 4v16M7 4 3.500 7.500M7 4l3.500 3.500M17 20V4m0 16-3.500-3.500M17 20l3.500-3.500"/>'),gift:GIFT,up:svg('<path d="m3.500 17 6-6 4 4 7-8M15 7h5.500v5.500"/>'),
    phone:svg('<rect x="7" y="2.500" width="10" height="19" rx="2.500"/><path d="M11 18.500h2"/>'),id:svg('<rect x="3" y="5" width="18" height="14" rx="2.500"/><circle cx="8.500" cy="11" r="2"/><path d="M5.500 16c.6-1.800 5.400-1.800 6 0M14.500 10H18M14.500 13.500H18"/>'),lock:svg('<rect x="5" y="11" width="14" height="9.500" rx="2.500"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>')};
  const flow=a=>`<div class="fc-flow">${a.map(([i,t])=>`<div><i>${ICO[i]}</i><span>${t}</span></div>`).join('')}</div>`;
  // The picture on each of the "get set" screens
  const ART={
    plan:()=>flow([['bank','Put '+money(A().deposit+B().deposit)+' in'],['two','Bet on both teams'],['gift','Get '+money(A().bonus+B().bonus)+' in bonuses'],['up','Turn them into cash']]),
    cash400:()=>`<div class="fc-pots"><div><span>${A().name}</span><b>${money(A().deposit)}</b></div><div><span>${B().name}</span><b>${money(B().deposit)}</b></div></div>`,
    'open-a':()=>flow([['phone','Get the app'],['id','Show your ID'],['lock','No money yet']]),
    'open-b':()=>flow([['phone','Get the app'],['id','Show your ID'],['lock','No money yet']])
  };
  // "Which would you pick?" The right answers follow the same rules as check()
  // One $100 bonus from start to finish. Keep it the same as /start/ and the videos.
  const EX=[{t:'It doesn\'t matter who wins. Try it',p:'A bookie says: "Deposit $100, bet it once, and we\'ll give you a $100 bonus bet." So you bet on <b>both</b> teams.',
      c:[{t:'a',book:'Bookie one',team:'Red',price:'1.90',amount:'$100'},{t:'b',book:'Bookie two',team:'Blue',price:'1.90',amount:'$100'}],
      out:'You get $190 back',sub:'You put in $200, so it cost $10. <b>That unlocks the $100 bonus.</b>',go:'Now use the bonus'},
    {t:'Now turn the bonus into cash',p:'A bonus bet is like a gift card. Put it on one team, and your own cash on the other.',
      c:[{t:'a',book:'Bookie two',team:'Red',price:'1.40',amount:'$143'},{t:'b',book:'Bookie one',team:'Blue',price:'3.00',amount:'$100',bonus:true}],
      out:'You keep about $57',sub:'That\'s after paying for your own $143 bet.',go:'Add it up'}];
  let beat=0,tapped='';
  const SPOT=[{k:'draw',p:[['Lions',1.9],['Draw',3.4],['Bears',4.1]],no:'This one has a Draw',why:'If it\'s a draw, both your bets lose. Skip any match with a third option.'},
    {k:'far',p:[['Sharks',1.08],['Crows',8]],no:'These two are too far apart',why:'The favourite\'s price is too low. You want about 1.50, not 1.08.'},
    {k:'yes',p:[['Kings',1.52],['Hawks',2.53]]}];
  const spots=()=>C.books.even?[SPOT[0],{...SPOT[1],why:'You want both prices close to 1.90, not 1.08 and 8.00.'},{k:'yes',p:[['Kings',1.88],['Hawks',1.92]]}]:SPOT;
  const WORDS=[['Price','The number next to a team, also called the odds. Bet $10 at 2.50 and you get $25 back if they win.'],['Favourite','The team more likely to win. It has the lower price.'],['Head to Head','A bet on who wins. Some apps call it Match Winner.'],['Bonus bet','Like a gift card. If it wins you keep the winnings, but not the bonus itself.'],['Settled','The match is over and the app has paid out.'],['Withdraw','Move money from the app back to your bank.']];

  // ── Each kind of screen ──
  const WORDBTN='<button type="button" class="fc-link" onclick="fcWords()">What do these words mean?</button>';
  const V={
    demo(){const d=EX[beat];
      if(d)return head(d.t,d.p)+`<div class="fc-demo"><div class="fc-vs">${d.c.map(slip).join('')}</div>
        <p class="fc-ask">Who wins? Tap one.</p><div class="fc-pick">${btn('Red wins',"fcDemo('a')",'a')}${btn('Blue wins',"fcDemo('b')",'b')}</div>
        <div class="fc-demo-out" role="status"></div></div>`+acts(btn(d.go,'fcBeat(1)'))+(beat?'':btn('I\'ve seen this. Skip to a real one','fcNext()','fc-link'));
      return `<div class="fc-big up"><span>You end up about</span><b>$47</b><span>ahead, whoever wins, for about 10 minutes of work</span></div>`+bars([['Unlock the bonus',-10],['Use the bonus',57],['Total',47,'t up']])
        +checks(['You know the numbers before you bet.','You don\'t need to know sport.','It all happens on your phone.'])
        +`<p class="fc-note">Our example. Yours will differ, and your first one will take longer.</p>`+acts(btn('Now do a real one','fcNext()'));},
    info(s){return head(s.title,s.body)+(ART[s.id]?ART[s.id]():'')+(s.checks?checks(s.checks,s.id!=='plan'):'')+(s.note?`<p class="fc-note">${s.note}</p>`:'')
      +acts(btn(s.go,'fcNext()'),s.no?btn(s.no.label,"fcStop('"+s.id+"')",'fc-alt'):'')+(s.id==='had'&&S.stop==='had'?`<p class="fc-no"><b>You told us you've had one before.</b> Carry on only if we've said it's fine, or you'd bet without getting the bonus.</p>`:'')+`<div class="fc-stop" role="status"></div>`;},
    'offer-a'(){return offer(A());},'offer-b'(){return offer(B());},
    put(){return head('Now put the money in','You can see both deals, so you\'re right to go. It sits in your own betting accounts, not with us.')
      +`<div class="fc-puts"><div><span>${A().name}</span><b>${money(A().deposit)}</b></div><div><span>${B().name}</span><b>${money(B().deposit)}</b></div></div>`
      +checks(['Pick the deal while you deposit. If you skip it, you can miss the bonus.',...[A(),B()].filter(b=>b.pick).map(b=>`<b>${b.name}.</b> ${b.pick}`),'Don\'t bet anything yet.'],1)+acts(btn('Both are in','fcNext()'),btn('I can\'t see the deal',"fcStop('offer')",'fc-alt'))+`<div class="fc-stop" role="status"></div>`;},
    see(s){const x=bonusOf(s.pair),st=stakeOf(s.pair);return head(`Can you see your ${money(st)} bonus at ${x.at.name}?`,C.tips.bonusIs)
      +gift(st,'bonus bet')
      +(x.at.once?`<p class="fc-swap">${x.at.once}</p>`:'')+`<p class="fc-note">${C.tips.where}</p>`+acts(btn(`Yes, ${money(st)} is there`,'fcNext()'),btn('Not yet',"fcHelp('bonus')",'fc-alt'))
      +`<button type="button" class="fc-link" onclick="fcAmount()">It's there, but a different amount</button><div class="fc-amount"></div>`;},
    money(s){
      const x=bonusOf(s.pair),bal=balances(),have=Math.max(0,bal[x.cashAt.name]),need=needFor(s.pair),short=Math.ceil(need-have),other=x.at.name,spare=Math.floor(Math.max(0,bal[other]));
      if(short<=0)return head(`${x.cashAt.name} is ready`,`You have about ${money(have)} there, which covers the next bet.`)+acts(btn('Find a match','fcNext()'));
      const draw=spare>=short,T=x.cashAt.name;
      const m=S.m[s.pair]||{};
      if(draw&&m.sent)return head(`Waiting for ${money(short)} to reach your bank`,`You've taken it out of ${other}. When it lands, put it into ${T}.`)+`<p class="fc-swap">Bonus bets run out, often after about a week. Check the date in the app.</p>`
        +acts(btn(`It's in ${T} now`,`fcMoved('${other}','${T}',${short})`),btn('I haven\'t withdrawn it',`fcSent('${s.pair}',0)`,'fc-alt'));
      return head(draw?`Move ${money(short)} to ${T}`:`You need ${money(short)} more in ${T}`,(draw?`The winning bet paid out in ${other}, so most of your money is there. `:'')+`The next bet takes about ${money(need)} of your own cash in ${T}. You have ${money(have)}.`)
        +(draw?`<div class="fc-opt"><b>Move your own money across</b><p>Withdraw ${money(short)} from ${other}, wait for it to reach your bank, then put it into ${T}. It can take a day or more, so start now. <b>First check in ${other} that withdrawing won't cancel your bonus.</b></p>${btn('I\'ve withdrawn it, now waiting',`fcSent('${s.pair}',1)`)}${btn(`It's already in ${T}`,`fcMoved('${other}','${T}',${short})`,'fc-alt')}</div>`:'')
        +`<div class="fc-opt"><b>${draw?'Or add':'Add'} ${money(short)} from your bank</b><p>${draw?'Faster, but it\'s extra money in until you finish. Skip this if you\'d miss it.':'It stays in your own account, and you take it out at the end with the rest.'}</p>${btn(`I've added ${money(short)}`,`fcMoved('','${T}',${short})`,draw?'fc-alt':'fc-go')}</div>`;
    },
    spot(){return head('Which match would you pick?','A quick practice. You want two teams, <b>no draw</b>, and '+(C.books.even?'both prices close to <b>1.90</b>.':'prices around <b>1.50</b> and <b>2.50</b>.'))
      +`<div class="fc-spot">${spots().map(m=>`<button type="button" data-k="${m.k}" onclick="fcSpot('${m.k}')">${m.p.map(([n,v])=>`<span>${n}<b>${v.toFixed(2)}</b></span>`).join('')}</button>`).join('')}</div><div class="fc-spot-out" role="status"></div>`
      +acts(btn('Find a real one','fcNext()'))+WORDBTN;},
    find(s){const b=s.pair!=='deposits',x=b?bonusOf(s.pair):null;
      const fav=b?x.cashAt:A(),dog=b?x.at:B();
      const o=['deposits',...bonusOrder()],was=o[o.indexOf(s.pair)-1],before=was&&(was==='deposits'?A():bonusOf(was).cashAt);
      return head(b?'Find another match':'Find a match',b?'Same as last time: basketball, Head to Head, the same match in both apps.':C.tips.sport)
      +(before&&before!==fav?`<div class="fc-swap">${ICO.two}<span><b>The apps swap this time.</b> Now the favourite is on ${fav.name}.</span></div>`:'')
      +`<div class="fc-look"><div class="fc-look-h">What you're looking for</div><div class="fc-look-r ${col(s.pair,'a')}"><span>${even(s.pair)?'One team':'Favourite, the lower price'}<small>on ${fav.name}</small></span><b>${b?C.tips.favBonus:A().minPrice.toFixed(2)+' or more'}</b></div>
        <div class="fc-look-r ${col(s.pair,'b')}"><span>${even(s.pair)?'The other team':'Other team, the higher price'}<small>on ${dog.name}</small></span><b>${b?C.tips.dogBonus:B().minPrice.toFixed(2)+' or more'}</b></div></div>`
      +(b?'':`<p class="fc-path-t">In both apps, tap:</p><div class="fc-crumbs"><span>Sports</span><span>Basketball</span><span>Same match</span><span>Head to Head</span></div>`)+checks(['If there\'s a <b>Draw</b> option, skip that match.','Pick one that starts soon.',b?'Close to these prices is fine. We check it next.':even(s.pair)?'You want two teams about as good as each other, so both prices are close to 1.90.':'Neither price can be lower than these. A bit higher is fine.'],1)
      +acts(btn('I found one','fcNext()'),btn("I can't find one","fcHelp('find')",'fc-alt'))+WORDBTN;},
    prices(s){const b=s.pair!=='deposits',x=b?bonusOf(s.pair):null,m=(S.m[s.pair]||{}).d||S.m[s.pair]||{},fav=b?x.cashAt.name:A().name,dog=b?x.at.name:B().name;
      const f=(t,l,bk,n,p,e)=>`<div class="fc-in ${col(s.pair,t)}"><div class="fc-in-h">${l} <span>on ${bk}</span></div><label>Team or player<input id="fc-n${t}" maxlength="24" autocomplete="off" oninput="fcLive('${s.pair}')" placeholder="like ${t==='a'?'Kings':'Hawks'}" value="${esc(n||'')}"></label><label>Price<input id="fc-o${t}" inputmode="decimal" oninput="fcLive('${s.pair}')" autocomplete="off" placeholder="like ${e}" value="${esc(p||'')}"></label></div>`;
      return head('Type in what you found','Copy the two prices exactly as you see them right now.')+f('a',even(s.pair)?'One team':'Favourite, the lower price',fav,m.na,m.oa,b?'1.54':even(s.pair)?'1.90':'1.52')+f('b',even(s.pair)?'The other team':'Other team, the higher price',dog,m.nb,m.ob,b?'2.50':even(s.pair)?'1.90':'2.53')
        +meter(s.pair)+'<div class="fc-verdict" role="status"></div>'+acts(btn('Check my match',`fcCheck('${s.pair}')`));},
    same(s){const w=work(s.pair,S.m[s.pair].oa,S.m[s.pair].ob),lo=Math.min(w.ifA,w.ifB);
      return `<div class="fc-pass">${tick}<b>This match works</b></div>`+head('Get both apps ready',(w.bonus?`Whoever wins, you should end up about <b>${about(lo)} ahead</b> on this one.`:`About <b>${about(-lo)}</b> unlocks <b>${money(A().bonus+B().bonus)}</b> in bonus bets. It costs about the same whoever wins.`))
      +either(s.pair)+(w.bonus?'':`<p class="fc-note c">That's the price of ${money(A().bonus+B().bonus)} in bonuses.</p>`)+checks([(w.bonus?`You have at least <b>${money(w.hedge)}</b> in ${bonusOf(s.pair).cashAt.name}. If not, don't place either bet.`:'Both apps are open on this match.'),'The prices still say <b>'+S.m[s.pair].oa.toFixed(2)+'</b> and <b>'+S.m[s.pair].ob.toFixed(2)+'</b>.','You can place both bets now, one straight after the other.'],1)
      +acts(btn("I'm ready",'fcNext()'),btn('A price changed','fcBack()','fc-alt'));},
    bet1(s){const b=s.pair!=='deposits';return head('Bet 1 of 2',b?'Make sure <b>Use bonus bet</b> is on before you place it. If it\'s off, you\'d be using your own money.':'Copy this into the app.')+app(s.pair,1)
      +acts(btn('It went through',`fcPlaced('${s.pair}')`),btn("It didn't","fcHelp('bet1')",'fc-alt'));},
    bet2(s){if(S.m[s.pair].late)return late(s);return head('Bet 2 of 2. Do it now',`Now open ${bets(s.pair)[1].book}. Bet 1 is on, so don't stop here.`)+app(s.pair,2)
      +acts(btn('It went through',`fcOn2('${s.pair}')`),btn('The price changed','fcMovedPrice()','fc-alt'),btn('It didn\'t go through',"fcHelp('bet2')",'fc-alt'))+`<div class="fc-newprice"></div>`+btn('The match has already started',`fcLate('${s.pair}',1)`,'fc-link')+btn('I tapped too soon, bet 1 isn\'t on',`fcUnplace('${s.pair}')`,'fc-link');},
    wait(s){const b=s.pair!=='deposits',who=`<p class="fc-ask">Match finished? Tap who won.</p><div class="fc-pick">${btn(Name(s.pair,'a'),`fcLog('${s.pair}','a')`,col(s.pair,'a'))}${btn(Name(s.pair,'b'),`fcLog('${s.pair}','b')`,col(s.pair,'b'))}</div>`;
      return head("Both bets are on. That's it for now",'Nothing to do until the match ends. Close everything and come back here then.')+(again?who+'<br>':'')+slips(s.pair)
      +`<p class="fc-note">${b?'One of these will lose. That\'s meant to happen, because the other one pays.':'Your balances may show $0 for now. One bet will lose, and that\'s meant to happen, because the other one pays.'} Take a screenshot of both bets.</p>
      <p class="fc-no"><b>See a Cash Out button in the betting app?</b> Don't tap it. It would undo one side.</p>
      ${b?'':`<h3>What this is for</h3>${gift(A().bonus+(S.m.deposits.low?0:B().bonus),'in bonuses')}`}${again?'':who}
      <button type="button" class="fc-link" onclick="fcHelp('void')">It was cancelled or postponed</button><button type="button" class="fc-link" onclick="fcOff2('${s.pair}')">Bet 2 isn't on yet</button>`;},
    won(s){const e=entry(s.pair),b=s.pair!=='deposits',last=finished(),low=!b&&S.m.deposits&&S.m.deposits.low;
      const undo=laterThan(s.pair)?'':`<button type="button" class="fc-link" onclick="fcChange('${s.pair}')">I tapped the wrong winner</button>`;
      if(!b)return `<div class="fc-big up"><span>You just unlocked</span><b>${money(A().bonus+(low?0:B().bonus))}</b><span>in bonus bets, ${e.amount<0?'for '+money(-e.amount):'and you\'re '+money(e.amount)+' ahead already'}</span></div>`+(low?`<p class="fc-no"><b>Check your ${B().name} bonus.</b> Your bet there was at ${S.m.deposits.ob.toFixed(2)} and the deal needs ${B().minPrice.toFixed(2)}, so it may not come. We'll ask about it when you get to it.</p>`:'')+head('That\'s the plan','Now turn those bonuses into cash. Two more rounds, same steps, and we do the sums.')+acts(btn('Use my first bonus','fcNext()'))+undo;
      return `<div class="fc-big up"><span>That bonus turned into</span><b>${e.amount>0?'+':''}${money(e.amount)}</b></div>`
        +steps()+head(last?'You did both':'One more to go',last?'Last thing: take your money out.':`You've done the hard one. The next is the same steps, the other way around.`)
        +acts(btn(last?'Take my money out':'Use my second bonus','fcNext()'))+(!last?'':`<p class="fc-note c">${C.tips.more} <button type="button" class="fc-link in" onclick="fcContact()">Book a free call</button></p>`)+undo;},
    cash(){const bal=balances(),mine=A().deposit+B().deposit+moves().filter(m=>!m.move.from).reduce((a,m)=>a+m.move.amount,0),back=r2(Object.values(bal).reduce((a,b)=>a+b,0));
      return head('Take your money out','In each app, go to your account, tap Withdraw and send it all to your bank.')+`<div class="fc-puts">${Object.entries(bal).filter(([,v])=>v>0).map(([k,v])=>`<div><span>${k}</span><b>${money(v)}</b></div>`).join('')}</div>`
      +`<div class="fc-sum"><div><span>You get back</span><b>${money(back)}</b></div><div><span>You put in</span><b>${money(mine)}</b></div><div class="t"><span>${back>=mine?'You\'re ahead':'You\'re behind'}</span><b>${money(Math.abs(r2(back-mine)))}</b></div></div>`
      +'<p class="fc-note">A few dollars different in the app? Go by the app.</p>'+acts(btn('See my result','fcNext()'));},
    finish(){return finishHtml();}
  };
  const offer=b=>head(`Can you see this deal in ${b.name}?`,'Look before you put any money in. It\'s usually under Promotions, or on the deposit screen.')
    +`<div class="fc-deal"><small>${b.name}</small><span>Deposit ${money(b.deposit)}</span><b>Get a ${money(b.bonus)} bonus bet</b></div>`
    +(b.wait?`<p class="fc-swap">${b.wait}</p>`:'')+`<p class="fc-note" style="margin-bottom:4px">Open its terms and check:</p>`+checks([...(b.pick?[b.pick]:[]),`You only have to bet your deposit <b>once</b>.`,`A bet at <b>${b.minPrice.toFixed(2)}</b> counts.`,'You get at least <b>a week</b> to use the bonus.'],1)
    +acts(btn('Yes, all of it','fcNext()'),btn("No, or it's different","fcStop('offer')",'fc-alt'))+`<div class="fc-stop" role="status"></div>`;
  const laterThan=id=>{const l=entries().map(e=>e.step);return l.indexOf(id)<l.length-1;};

  // ── Taps ──
  window.fcNext=()=>go(1);
  window.fcBack=()=>{if(beat&&place().i===0)return window.fcBeat(-1);go(-1);};
  window.fcGoTo=to;
  window.fcTick=b=>b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');
  window.fcDemo=w=>{
    const d=EX[beat];tapped+=w;
    document.querySelectorAll('#tab-course .fc-vs .fc-slip').forEach(x=>{const won=x.classList.contains(w);x.classList.toggle('won',won);x.classList.toggle('lost',!won);});
    const both=/a/.test(tapped)&&/b/.test(tapped);
    $('.fc-demo-out').innerHTML=`<b>${d.out}</b><span>${d.sub}</span><em>${both?'Same either way.':w==='a'?'Now tap Blue. It\'s the same.':'Now tap Red. It\'s the same.'}</em>`;
    const r=$('.fc-demo-out'),over=r.getBoundingClientRect().bottom-innerHeight+16;if(over>0)window.scrollBy({top:over,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
  };
  window.fcBeat=n=>{beat=Math.max(0,Math.min(EX.length,beat+n));tapped='';render();window.scrollTo(0,0);};
  window.fcSpot=k=>{
    const m=spots().find(x=>x.k===k),el=$('.fc-spot-out');
    document.querySelectorAll('#tab-course .fc-spot button').forEach(x=>{if(x.dataset.k===k)x.classList.add(m.no?'no':'yes');});
    el.className='fc-spot-out '+(m.no?'no':'yes');
    el.innerHTML=m.no?`<b>${m.no}</b><p>${m.why} Try another.</p>`:`<b>That's the one</b><p>Two teams, no draw. ${C.books.even?'Both prices are close to 1.90.':`The favourite is over ${A().minPrice.toFixed(2)} and the other is over ${B().minPrice.toFixed(2)}.`}</p>`;
  };
  window.fcCopy=async(el,v)=>{try{await navigator.clipboard.writeText(v);el.textContent='Copied';}catch(e){el.textContent='Type '+v;}setTimeout(()=>{if(el.isConnected)el.textContent='Copy';},1600);};
  // Moves as they type, so they can try match after match without pressing anything
  const meter=id=>{const m=S.m[id];return `<div class="fc-meter" aria-hidden="true">${gauge(id,num((m&&m.d||m||{}).oa||''),num((m&&m.d||m||{}).ob||''))}</div>`;};
  function gauge(id,oa,ob){
    let at=null,t='Type both prices to see if it works';
    if(oa>1&&ob>1){
      const r=check(id,oa,ob);
      if(r.ok){const w=Math.min(r.ifA,r.ifB),q=r.bonus?(w/r.s-.5)/.12:1-(-w/(r.s+r.hedge))/maxLoss();at=68+Math.max(0,Math.min(1,q))*28;t=r.short?'Good prices. It needs a bit more cash':'This one works';}
      else{at=r.swap?34:12;t=r.bad;}
    }
    return `<div class="fc-m-bar${at===null?' off':''}">${at===null?'':`<i style="left:${at}%"></i>`}</div><span class="${at===null?'':at>60?'ok':'no'}">${t}</span>`;
  }
  window.fcLive=id=>{S.m[id]={...(S.m[id]||{}),d:{na:$('#fc-na').value.slice(0,24),nb:$('#fc-nb').value.slice(0,24),oa:$('#fc-oa').value,ob:$('#fc-ob').value}};save();$('.fc-meter').innerHTML=gauge(id,num($('#fc-oa').value),num($('#fc-ob').value));$('.fc-verdict').innerHTML='';};
  window.fcStop=id=>{
    const s=C.stops[id],el=$('.fc-stop');S.stop=id;save();
    el.innerHTML=`<b>${s.title}</b><p>${s.body}</p>${btn(s.button,`fcPerson('${id}')`,'fc-alt')}${s.link?`<p class="c"><a class="fc-link" href="${s.link[1]}">${s.link[0]}</a></p>`:''}`;el.scrollIntoView({block:'nearest',behavior:'smooth'});
  };
  window.fcAmount=()=>{const el=$('.fc-amount');el.innerHTML=`<label>How much is it?<input id="fc-amt" inputmode="decimal" placeholder="like 50"></label>${btn('Use this amount','fcSetAmount()','fc-alt')}<div class="fc-err" role="alert"></div>`;$('#fc-amt').focus();};
  window.fcSetAmount=()=>{
    const v=num($('#fc-amt').value),{L,i}=place(),id=L[i].pair;
    if(!(v>=5&&v<=500)){$('.fc-err').textContent='Type the dollar amount of the bonus bet, between 5 and 500.';return;}
    S.m[id]={...(S.m[id]||{}),stake:v};save();render();
  };
  window.fcMoved=(from,t,amount)=>{
    const{L,i}=place(),id=L[i].pair;S.m[id]={...(S.m[id]||{}),moved:true};
    addRecord({amount:0,move:{from:from||null,to:t,amount},note:'Moved money to '+t});go(1);
  };
  window.fcSwap=()=>{const a=$('#fc-oa'),b=$('#fc-ob'),x=a.value;a.value=b.value;b.value=x;const n=$('#fc-na'),k=$('#fc-nb'),y=n.value;n.value=k.value;k.value=y;const{L,i}=place(),id=L[i].pair,x2=id==='deposits'?A():bonusOf(id).cashAt;window.fcLive(id);$('.fc-verdict').innerHTML=`<div class="fc-no"><b>Swapped</b><p>Check the top one really is the price in ${x2.name}. Then tap Check my match.</p></div>`;};
  window.fcCheck=id=>{if(S.m[id])delete S.m[id].cap;
    const oa=num($('#fc-oa').value),ob=num($('#fc-ob').value),r=check(id,oa,ob),el=$('.fc-verdict');
    if(!r.ok){el.innerHTML=`<div class="fc-no"><b>${r.bad}</b><p>${r.why}</p>${r.swap?btn('Swap them','fcSwap()','fc-alt'):''}</div>`;el.scrollIntoView({block:'nearest',behavior:'smooth'});return;}
    const na=$('#fc-na').value.trim().slice(0,24),nb=$('#fc-nb').value.trim().slice(0,24);
    if(!na||!nb||na.toLowerCase()===nb.toLowerCase()){el.innerHTML='<div class="fc-no"><b>'+(na&&nb?'Those are the same team':'Type both team names')+'</b><p>We use them to show you exactly who to bet on.</p></div>';(na?$('#fc-nb'):$('#fc-na')).focus();return;}
    if(r.short){const c=bonusOf(id).cashAt.name;el.innerHTML=`<div class="fc-no"><b>Nearly. This one needs ${money(r.short)} more in ${c}</b><p>Put it in before you place either bet, or find a match closer to ${C.tips.dogBonus}.</p>${btn(`I've added ${money(r.short)}`,`fcTopUp('${id}',${r.short})`,'fc-alt')}</div>`;el.scrollIntoView({block:'nearest',behavior:'smooth'});return;}
    S.m[id]={...(S.m[id]||{}),na,nb,oa,ob,on:false,late:null,lateRes:null,low:false,d:null,cap:null,on2:false};go(1);
  };
  window.fcSent=(id,y)=>{S.m[id]={...(S.m[id]||{}),sent:y?new Date().toISOString():null};save(true);render();window.scrollTo(0,0);};
  window.fcTopUp=(id,v)=>{const t=bonusOf(id).cashAt.name;addRecord({amount:0,move:{from:null,to:t,amount:v},note:'Moved money to '+t});window.fcCheck(id);};
  // They came back, or looked up, and the match had gone without the second bet
  window.fcLate=(id,y)=>{S.m[id].late=y?new Date().toISOString():null;away=0;save(true);render();window.scrollTo(0,0);};
  const shortBy=id=>{if(id==='deposits')return 0;const m=S.m[id],w=work(id,m.oa,m.ob);return Math.max(0,Math.ceil(w.hedge-Math.max(0,balances()[bonusOf(id).cashAt.name])));};
  const shortHtml=id=>{const v=shortBy(id),c=bonusOf(id).cashAt.name,have=Math.floor(Math.max(0,balances()[c]));return `<div class="fc-no"><b>That's ${money(v)} more than you have in ${c}</b><p>Which one will you do?</p>${btn(`I've added ${money(v)}`,`fcShort('${id}',${v})`,'fc-alt')}${have>=1?btn(`I'll bet the ${money(have)} I have`,`fcShort('${id}',0,${have})`,'fc-alt'):''}</div>`;};
  window.fcShort=(id,v,have)=>{if(v)addRecord({amount:0,move:{from:null,to:bonusOf(id).cashAt.name,amount:v},note:'Moved money to '+bonusOf(id).cashAt.name});else S.m[id].cap=have;save(true);render();$('.fc-newprice').innerHTML=`<div class="fc-note"><b>Now place ${money(work(id,S.m[id].oa,S.m[id].ob).hedge)}.</b> The amount above is up to date.</div>`;};
  window.fcOn2=id=>{if(shortBy(id)){const e=$('.fc-newprice');e.innerHTML=shortHtml(id);e.scrollIntoView({block:'nearest',behavior:'smooth'});return;}S.m[id].on2=true;go(1);};
  window.fcOff2=id=>{S.m[id].on2=false;to(id+':bet2');};
  window.fcUnplace=id=>{S.m[id].on=false;S.m[id].late=null;away=0;to(id+':bet1');};
  window.fcBoth=id=>{S.m[id].late=null;away=0;to(id+':wait');};
  const late=s=>{
    const o=bets(s.pair)[0],r=S.m[s.pair].lateRes;
    if(r)return head(r==='won'?'Your bet won':'Your bet lost',(r==='won'?'That one was luck, so let\'s get you back on the plan.':'That\'s a rough one. Don\'t bet more to win it back.')+' We\'ve got the details and will email you your next step.')+slip(o)+acts(btn('Add a message',"fcPerson('late')",'fc-alt'))+btn('I tapped the wrong one',`fcLateRes('${s.pair}','')`,'fc-link');
    return head('Leave bet 2. It\'s too late for this match','Your first bet is on its own now, so it wins or loses like a normal bet. Don\'t bet more to try to fix it.')+slip(o)
      +`<p class="fc-ask">How did it go?</p><div class="fc-pick">${btn('It won',`fcLateRes('${s.pair}','won')`,'b')}${btn('It lost',`fcLateRes('${s.pair}','lost')`,'b')}</div><p class="fc-note c">This tells Alex and Lenny, and they'll work out your next step with you. Not finished? Come back after the match.</p><div class="fc-err" role="alert"></div>`
      +acts(btn('It hasn\'t started yet',`fcLate('${s.pair}',0)`,'fc-alt'))+btn('I did place bet 2',`fcBoth('${s.pair}')`,'fc-link');};
  window.fcLateRes=async(id,r)=>{
    const m=S.m[id];if(!r){m.lateRes=null;save(true);return render();}
    const o=bets(id)[0],old=S.ask;S.ask={t:`Only bet 1 went on. ${o.team} at ${o.price}, ${o.amount}${o.bonus?' bonus bet':''} in ${o.book}. It ${r}.`,at:new Date().toISOString(),step:S.cur};m.lateRes=r;save();clearTimeout(saveT);
    if(!await push()){m.lateRes=null;S.ask=old;save();$('.fc-err').textContent='That didn\'t send. Check your connection and try again.';return;}
    render();
  };
  window.fcPlaced=id=>{S.m[id].on=true;go(1);};
  // Bet 1 is already on, so they still need the other side. Never tell them to walk away here.
  window.fcMovedPrice=()=>{$('.fc-newprice').innerHTML=`<div class="fc-no"><b>What is it now?</b><label>New price<input id="fc-np" inputmode="decimal"></label>${btn('Update my bet','fcNewPrice()','fc-alt')}<div class="fc-err" role="alert"></div></div>`;$('#fc-np').focus();};
  let sure=0;
  window.fcNewPrice=()=>{
    const v=num($('#fc-np').value),{L,i}=place(),id=L[i].pair,m=S.m[id],b=id!=='deposits';
    if(!(v>1&&v<50)){$('.fc-err').textContent='Type the new price, like 2.40.';return;}
    const was=work(id,m.oa,m.ob).hedge;delete m.cap;
    const mine=b?m.oa:m.ob,theirs=b?m.ob:m.oa;
    if(sure!==v&&Math.abs(v-theirs)<.12&&Math.abs(v-mine)>.3){sure=v;$('.fc-err').textContent=`That looks like the price for ${Name(id,b?'b':'a')}. We need ${Name(id,b?'a':'b')}. If it's right, tap Update again.`;return;}
    if(b)m.oa=v;else{m.ob=v;m.low=v<B().minPrice;}
    const w=work(id,m.oa,m.ob),lo=Math.min(w.ifA,w.ifB),x=b?bonusOf(id):null,have=b?Math.max(0,balances()[x.cashAt.name]):Infinity;
    const now=w.hedge!==was?` <b>The amount is now ${money(w.hedge)}</b>, not ${money(was)}.`:'';
    save();render();
    $('.fc-newprice').innerHTML=m.low?`<div class="fc-no"><b>${B().name} needs ${B().minPrice.toFixed(2)} or more for its bonus</b><p>At ${v.toFixed(2)} you might not get the ${money(B().bonus)} bonus bet.</p><p><b>Starting soon?</b> Place it anyway, so both teams are covered. The worst result is about ${about(-lo)} down.</p><p><b>Plenty of time?</b> Watch the price for a few minutes. If it gets back to ${B().minPrice.toFixed(2)}, update it here and bet then. Don't let the match start without it.</p></div>`
      :check(id,m.oa,m.ob).ok&&w.hedge<=have?`<div class="fc-note"><b>Updated. Place it now.</b> ${lo>=0?`You should end up about ${about(lo)} ahead.`:`It costs about ${about(-lo)}.`}${now}</div>`
      :`<div class="fc-note"><b>Still place it.</b> Your first bet is already on, so you need this side covered. ${lo>=0?`You should still end up about ${about(lo)} ahead.`:`The worst result is now about ${about(-lo)} down, instead of losing the whole first bet.`}${now}</div>${w.hedge>have?shortHtml(id):''}`;
    $('.fc-newprice').scrollIntoView({block:'nearest',behavior:'smooth'});
  };
  window.fcLog=(id,t)=>{
    if(!_syncUser||done(id)||!S.m[id])return render();   // one result each, even if it was logged on another phone
    const m=S.m[id],w=work(id,m.oa,m.ob),x=w.bonus?bonusOf(id):null;
    const first=w.bonus?x.at.name:A().name,second=w.bonus?x.cashAt.name:B().name;
    // side 'a' is the first bet (the bonus, or the bigger deposit) winning
    const firstWon=w.bonus?t==='b':t==='a';
    const delta={[first]:firstWon?r2(w.s*((w.bonus?m.ob:m.oa)-1)):(w.bonus?0:-w.s),[second]:firstWon?-w.hedge:r2(w.hedge*((w.bonus?m.oa:m.ob)-1))};
    addRecord({amount:t==='a'?w.ifA:w.ifB,step:id,delta,turnover:w.bonus?null:{[first]:w.s,[second]:w.hedge},note:`${id==='deposits'?'Your two deposits':'Your '+x.at.name+' bonus'} (team ${t==='a'?'A':'B'} won)`});
    to(id+':won');
  };
  // Takes back a result, and any money moves noted after it, since they were worked out from it
  window.fcChange=id=>{
    const e=entry(id);if(!e||laterThan(id))return;
    const adj=ls(K.adj,[]),at=adj.findIndex(a=>a.id===e.id);
    ss(K.adj,adj.filter((a,i)=>a.id!==e.id&&!(i>at&&a.source==='free-course'&&a.move)));
    // Prices typed for a later round were for a match picked on the wrong result
    Object.keys(S.m).forEach(k=>{if(k!==id&&!done(k))S.m[k]=S.m[k].stake?{stake:S.m[k].stake}:{};});
    to(S.m[id]&&S.m[id].oa?id+':wait':id+':find');
  };
  // One side is on and the other isn't yet
  const halfOn=()=>{const{L,i}=place();return L[i].k==='bet2'&&!S.m[L[i].pair].late;};
  const helpUrl=()=>{const u=C.help&&C.help.url;return u&&/^https:\/\//.test(u)?u:'';};
  const helpBtn=t=>btn(t||C.help.label,'fcPerson()','fc-alt');
  // With no chat link set, the question is kept with their progress, where the coaches see it
  const ASK={had:['Which bookies have you had?','List every bookie you\'ve signed up with'],cash400:['Ask about the money','Roughly how much you have, and your question'],offer:['What does the deal say?','Type the words you can see'],stuck:['Ask a person','What are you stuck on?'],off:['What put you off?','Tell us in your own words'],ask:['Ask a question','What would you like to know?'],time:['When suits you?','Days and times that work'],late:['What happened?','Which team, how much, and did it win?']};
  let why='stuck';
  window.fcPerson=(k='stuck')=>{why=k;
    if(helpUrl()){S.asked=new Date().toISOString();save(true);window.open(helpUrl(),'_blank','noopener');return;}
    const m=document.getElementById('fc-help');if(!m.classList.contains('open'))helpFrom=document.activeElement;
    m.querySelector('.fc-help-in').innerHTML=`<h3 id="fc-help-h" tabindex="-1">${ASK[k][0]}</h3><p>${k==='stuck'?C.help.promise:C.help.short}</p>${halfOn()?`<p class="fc-no"><b>Your first bet is already on, so don't wait for us.</b> Place the second one now, even if the price has moved.</p>`:''}<textarea id="fc-ask" rows="4" maxlength="600" aria-label="Your question" placeholder="${ASK[k][1]}"></textarea><div class="fc-err" role="alert"></div><div class="fc-help-b">${btn('Send it','fcAsk()')}${btn('Back to my step','fcHelpClose()','fc-alt')}</div>`;
    m.classList.add('open');document.getElementById('fc-ask').focus();
  };
  window.fcAsk=async()=>{
    const box=document.getElementById('fc-ask'),err=document.querySelector('#fc-help .fc-err'),q=box.value.trim();
    if(q.length<3){err.textContent='Type your question first.';return;}
    S.ask={t:(why==='stuck'?'':ASK[why][0]+' ')+q,at:new Date().toISOString(),step:S.cur};save();clearTimeout(saveT);
    err.textContent='';
    if(!await push()){err.textContent='That didn\'t send. Check your connection and try again.';return;}
    document.querySelector('#fc-help .fc-help-in').innerHTML=`<h3 id="fc-help-h" tabindex="-1">Sent</h3><p>${C.help.sent}</p><div class="fc-help-b">${btn('Back to my step','fcHelpClose()')}</div>`;
    document.getElementById('fc-help-h').focus();
  };
  window.fcContact=()=>{S.call=new Date().toISOString();delete S.booked;save(true);const u=C.cta.url;if(u&&/^https:\/\//.test(u))window.open(u,'_blank','noopener');else return toast(C.cta.message||'Booking opens soon.','info');
    if(place().L[place().i].k==='finish'){render();const b=$('.fc-book');if(b)b.scrollIntoView({block:'center'});}};
  window.fcBooked=y=>{if(y)S.booked=new Date().toISOString();else{delete S.booked;delete S.call;}save(true);render();const b=$('.fc-book');if(b)b.scrollIntoView({block:'center'});};
  let helpFrom=null;
  // Every pop-up sheet: a title, what's in it, and one way back
  function sheet(t,body){
    helpFrom=document.activeElement;const m=document.getElementById('fc-help');
    m.querySelector('.fc-help-in').innerHTML=`<h3 id="fc-help-h" tabindex="-1">${t}</h3>${body}<div class="fc-help-b">${btn('Back to my step','fcHelpClose()')}</div>`;
    m.classList.add('open');m.querySelector('.fc-help-in').scrollTop=0;document.getElementById('fc-help-h').focus();
  }
  window.fcWords=()=>sheet('What the words mean',`<dl class="fc-words">${WORDS.map(([w,d])=>`<dt>${w}</dt><dd>${d}</dd>`).join('')}</dl>`);
  window.fcMap=()=>{
    const{L,i}=place(),ph=L[i].ph,o=bonusOrder(),T=['Open two betting accounts. No money yet.',`Put your money in and bet on both teams. This unlocks the bonuses.`,...o.map(id=>`Turn your ${bonusOf(id).at.name} bonus into cash.`),'Send it all back to your bank and see your result.'];
    sheet('Your course',`<div class="fc-map">${PHASES.map((p,k)=>`<div class="${k<ph?'done':k===ph?'now':''}">${k<ph?tick:`<i>${k+1}</i>`}<span><b>${p}</b>${k===ph?'<em>You\'re here</em>':''}<small>${T[k]}</small></span></div>`).join('')}</div>`);
  };
  window.fcMoney=()=>sheet('Your money',pots()+(entries().length?steps():'')+`<p class="fc-small2">This is worked out from the bets you told us about. A few dollars different in the app? Go by the app.</p>`);
  window.fcHelp=k=>{
    helpFrom=document.activeElement;
    const m=document.getElementById('fc-help'),list=C.helps,open=k&&list.find(h=>h.id===k);
    m.querySelector('.fc-help-in').innerHTML=`<h3 id="fc-help-h" tabindex="-1">${open?open.q:'What\'s up?'}</h3>`
      +(open?`<p>${open.a}</p>${open.back?btn('Find another match',`fcHelpClose();fcRefind()`,'fc-alt'):''}`:list.map(h=>`<details><summary>${h.q}</summary><p>${h.a}</p></details>`).join(''))
      +`<div class="fc-help-b">${helpBtn()}${btn('Back to my step','fcHelpClose()','fc-go')}</div>`;
    m.classList.add('open');document.getElementById('fc-help-h').focus();
  };
  window.fcHelpClose=()=>{document.getElementById('fc-help').classList.remove('open');if(helpFrom&&helpFrom.isConnected)helpFrom.focus();};
  window.fcRefind=()=>{const{L,i}=place();if(L[i].pair&&!done(L[i].pair))to(L[i].pair+':find');};
  window.fcTheme=()=>{setTheme(!document.body.classList.contains('light'));render();};

  // ── The last page ──
  function finishHtml(){
    const P=C.page,t=total(),W=P.who;
    const faces=`<div class="fc-faces" aria-hidden="true">${W.names.map(n=>`<i>${n[0]}</i>`).join('')}</div>`;
    const book=S.booked?`<div class="fc-book on">${tick}<h3>${W.bookedTitle}</h3><p>${W.booked}</p><ul>${W.ready.map(x=>`<li>${x}</li>`).join('')}</ul>${btn(W.undo,'fcBooked(0)','fc-link')}</div>`
      :S.call?`<div class="fc-book">${faces}<h3>${W.askTitle}</h3>${btn(W.yes,'fcBooked(1)')}${btn(W.again,'fcContact()','fc-alt')}${btn(W.none,"fcPerson('time')",'fc-link')}</div>`
      :`<div class="fc-book">${faces}<h3>${W.title}</h3><p>${P.under}</p>${btn(P.button,'fcContact()')}${btn(W.ask,"fcPerson('ask')",'fc-link')}</div>`;
    return `<div class="fc-big${t>0?' up':''}"><span>${t>0?P.kicker:'Your result'}</span><b>${t>0?'+':''}${money(t)}</b></div>${head(t>0?P.title:P.titleDown,t>0?P.lead:P.leadDown)}${book}
      <div class="fc-stairs" role="img" aria-label="${P.stairs.join(', then ')}">${P.stairs.map((x,i)=>`<div><span>${i?x:x+'<small>You did this</small>'}</span><i>${i?'':tick}</i></div>`).join('')}</div>
      <h3>${P.turnTitle}</h3><div class="fc-vsc" role="table" aria-label="${P.turnTitle}"><div role="row" class="h"><span role="columnheader">${P.vsHead[0]}</span><span role="columnheader">${P.vsHead[1]}</span></div>${P.vs.map(([q,x,y])=>`<h4>${q}</h4><div role="row"><span role="cell">${x}</span><span role="cell">${tick}${y}</span></div>`).join('')}</div><p class="fc-note">${P.turn}</p>
      <h3>${P.callTitle}</h3><ol class="fc-ol">${P.call.map(c=>`<li>${c}</li>`).join('')}</ol>
      <h3>${P.faqTitle}</h3><div class="fc-faq">${P.faq.map(f=>`<details><summary>${f.q}</summary><p>${f.a}</p></details>`).join('')}</div>
      ${S.booked?'':`<div class="fc-acts">${btn(S.call?W.again:P.button,'fcContact()')}</div>`}`;
  }

  // ── Coming back after a break ──
  // Shown once, in front of the step they stopped at. Never in front of a bet that is half done.
  let away=0;
  const NEXT={spot:'a quick practice at picking a match',find:'find a match',prices:'type in the prices',same:'get both apps ready',bet1:'place your two bets',see:'check your bonus has shown up',money:'move some money across',put:'put your money in',won:'use your next bonus',cash:'take your money out'};
  function backHtml(s){
    if(away==='bet1'){const o=bets(s.pair)[0];return head('Did you place this bet?',`Look in My Bets in ${o.book} if you're not sure.`)+slip(o)+acts(btn('Yes, it\'s on',`fcWas('${s.pair}',1)`),btn('No, not yet',`fcWas('${s.pair}',0)`,'fc-alt'));}
    if(away==='bet2'){const o=bets(s.pair)[1];return head('Has the match started?','Bet 1 is on. This one still needs to go on before the match starts.')+slip(o)+acts(...(hours>=20?[['Yes, it\'s started or finished',`fcLate('${s.pair}',1)`],['I already placed this bet',`fcBoth('${s.pair}')`],['No, I\'ll place it now','fcResume()']]:[['No, I\'ll place it now','fcResume()'],['I already placed this bet',`fcBoth('${s.pair}')`],['Yes, it\'s started or finished',`fcLate('${s.pair}',1)`]]).map(([t,j],i)=>btn(t,j,i?'fc-alt':'fc-go')));}
    const E=entries(),t=total(),n=E.filter(e=>e.step!=='deposits').length,left=[A(),B()].filter(b=>!E.some(e=>e.step==='bonus'+(b===B()?1:2))),sum=left.reduce((x,b)=>x+b.bonus,0);
    const[h,p]=!E.length&&S.ask?['We\'ve got your question','Look out for an email from Alex or Lenny. You can carry on when you hear from us.']:!E.length?['Your spot is saved',`You haven't placed a bet yet, so there's nothing to catch up on.`]
      :!n?[`You've got ${money(sum)} in bonuses to use`,'You\'ve done the part that costs money. Next is the part that pays you back.']
      :left.length?[t>0?`You're ${money(t)} ahead, with one to go`:'One bonus to go',`Your ${money(sum)} ${left[0].name} bonus is next. Same steps as last time.`]
      :['Your bets are all done','Last thing: take your money out and see your result.'];
    return head(h,p)+(E.length?steps():'')+(E.length&&left.length?`<p class="fc-swap">Bonus bets run out, often after about a week. Check the date in the app.</p>`:'')
      +(S.ask&&E.length?'<p class="fc-note">We\'ve got your question. Look out for an email from Alex or Lenny.</p>':'')+`<p class="fc-note">Next up: ${(s.k==='won'&&finished()?NEXT.cash:NEXT[s.k])||s.title||'carry on from your last step'}</p>`+acts(btn(!E.length&&S.ask?'I\'ve heard back':'Keep going','fcResume()'),btn('Something put me off',"fcPerson('off')",'fc-alt'));
  }
  let hours=0;
  const again0=id=>{S.m[id]=S.m[id].stake?{stake:S.m[id].stake,moved:S.m[id].moved}:{moved:S.m[id].moved};hello='Prices have moved since last time, so pick a fresh match.';S.cur=id+':find';};
  window.fcWas=(id,y)=>{
    if(y){S.m[id].on=true;S.cur=id+':bet2';away='bet2';}
    else{away=0;if(hours>=20)again0(id);else{S.cur=id+':same';hello='Check both prices again before you bet.';}}
    save(true);render();window.scrollTo(0,0);
  };
  window.fcResume=()=>{away=0;render();window.scrollTo(0,0);};
  function cameBack(was){
    const{L,i}=place(),s=L[i],gone=(Date.now()-new Date(was))/36e5;
    if(s.k==='wait'){hello='Welcome back. Has your match finished?';return;}
    if(s.k==='finish')return;hours=gone;
    if(s.k==='bet1'||s.k==='bet2'){if(s.k==='bet2'&&S.m[s.pair].late)return;if(gone>=1&&S.m[s.pair]&&S.m[s.pair].oa){away=s.k;return;}}
    hello='Welcome back. You\'re up to here.';
    if(!(gone>=20)||['demo','bet2'].includes(s.k))return;
    // Prices typed in yesterday are no good today
    if(s.k==='same'||s.k==='prices')again0(s.pair);
    if(gone>=44)away=1;
  }

  // ── Drawing ──
  function bar(L,i){
    const ph=L[i].ph,inPh=L.filter(s=>s.ph===ph),at=inPh.indexOf(L[i]);
    return `<button type="button" class="fc-bar" onclick="fcMap()" aria-label="Part ${ph+1} of ${PHASES.length}: ${PHASES[ph]}. See the whole course">${PHASES.map((_,k)=>`<i><u style="width:${k<ph?100:k>ph?0:Math.round((at+1)/inPh.length*100)}%"></u></i>`).join('')}</button>
      <div class="fc-where"><span>Part ${ph+1} of ${PHASES.length}<b>${PHASES[ph]}</b></span>${entries().length&&L[i].k!=='finish'?`<button type="button" class="fc-tot ${total()<0?'':'up'}" onclick="fcMoney()">So far <b>${money(total())}</b></button>`:''}</div>`;
  }
  let hello='',again=false;
  function render(){
    const el=document.getElementById('tab-course');if(!el||!C||!S)return;
    const{L,i}=place(),s=L[i];S.cur=s.id;
    if(['same','bet1','bet2','wait'].includes(s.k)&&!(S.m[s.pair]&&S.m[s.pair].oa)){S.cur=s.pair+':find';return render();}
    const first=!S.seen[s.id];if(first){S.seen[s.id]=new Date().toISOString();save();}
    again=!first;
    // No going back into a pair whose result is in, or behind a bet that is already on
    const back=(i>0||beat>0)&&s.k!=='won'&&!(s.k==='bet2'&&S.m[s.pair].on)&&s.k!=='wait';
    el.innerHTML=`<div class="fc-wrap">${bar(L,i)}${hello&&!away?`<div class="fc-hello">${hello}</div>`:''}<div class="fc-card" data-k="${away?'back':s.k}">${away?backHtml(s):V[s.k](s)}</div>
      <div class="fc-foot">${back&&!away?btn('‹ Back','fcBack()','fc-link'):'<span></span>'}${s.ph>0&&!['offer-a','offer-b','put','finish'].includes(s.k)?btn('My money','fcMoney()','fc-link'):''}${btn('Stuck? Get help','fcHelp()','fc-link')}</div>
      <p class="fc-small">18+ only. Profit isn't guaranteed and mistakes can cost you money. Gambling Help Online is free, 24/7: <a href="tel:1800858858">1800 858 858</a>. ${btn(document.body.classList.contains('light')?'Dark mode':'Light mode','fcTheme()','fc-link in')}</p></div>`;
    if(!away)hello='';
    if(first&&(s.k==='won'||s.k==='finish'))countUp(el.querySelector('.fc-big b'));
  }
  function countUp(b){
    if(!b||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
    const t=b.textContent,v=parseFloat(t.replace(/[^\d.]/g,'')),pre=t.slice(0,t.indexOf('$')+1),dp=/\.\d\d$/.test(t)?2:0,t0=performance.now();
    b.setAttribute('aria-label',t);
    (function f(now){const k=Math.min(1,(now-t0)/700);b.textContent=k<1?pre+(v*(1-(1-k)**3)).toFixed(dp):t;if(k<1&&b.isConnected)requestAnimationFrame(f);})(t0);
  }
  function lock(){
    if(document.getElementById('tab-course'))return;
    document.head.insertAdjacentHTML('beforeend','<link rel="stylesheet" href="/free-course.css?v=6">');
    document.body.classList.add('fc-on');
    document.querySelector('.nav-tabs').insertAdjacentHTML('afterbegin','<div class="nav-tab" data-free="course">Free course</div>');
    document.querySelector('.content').insertAdjacentHTML('afterbegin','<div class="tab-pane" id="tab-course"><div class="empty">Loading…</div></div>');
    document.body.insertAdjacentHTML('beforeend','<div id="fc-help" role="dialog" aria-modal="true" aria-labelledby="fc-help-h"><div class="fc-help-in"></div></div>');
    const m=document.getElementById('fc-help');
    m.addEventListener('click',e=>{if(e.target===m)window.fcHelpClose();});
    document.addEventListener('keydown',e=>{
      if(!m.classList.contains('open'))return;
      if(e.key==='Escape')return window.fcHelpClose();
      if(e.key!=='Tab')return;
      const f=[...m.querySelectorAll('button,summary,textarea')],a=document.activeElement;
      if(e.shiftKey&&(a===f[0]||!f.includes(a))){e.preventDefault();f[f.length-1].focus();}else if(!e.shiftKey&&a===f[f.length-1]){e.preventDefault();f[0].focus();}
    });
  }
  function show(){
    document.querySelectorAll('.tab-pane').forEach(p=>p.classList.remove('active'));
    document.querySelectorAll('.nav-tab').forEach(t=>t.classList.remove('active'));
    document.getElementById('tab-course').classList.add('active');
    document.querySelector('.nav-tab[data-free]').classList.add('active');
  }
  let loading=null;
  window.startFreeCourse=function(){
    lock();show();
    if(C&&S){render();return;}
    return loading=loading||(async()=>{
      const[{data,error}]=await Promise.all([supa.from('free_course').select('content').eq('id','v2').single(),load()]);
      if(error||!data){loading=null;document.getElementById('tab-course').innerHTML='<div class="empty">The course didn\'t load. Check your connection.<br><br><button class="btn btn-p" onclick="startFreeCourse()">Try again</button></div>';return;}
      C=data.content;
      if(Object.keys(S.seen).length>1)cameBack(S.at);
      render();
    })();
  };
})();
