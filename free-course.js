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
  const PHASES=['Get set','First bets','Bonus one','Bonus two','Cash out'];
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
      add('find');add('prices');add('same');add('bet1');add('bet2');add('wait');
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
    const hedge=bonus?Math.round(s*(ob-1)/oa):B().deposit;
    return bonus?{bonus,s,hedge,ifA:r2(hedge*(oa-1)),ifB:r2(s*(ob-1)-hedge)}
      :{bonus,s,hedge,ifA:r2(s*oa-s-hedge),ifB:r2(hedge*ob-hedge-s)};
  }
  function check(id,oa,ob){
    if(!(oa>1&&ob>1))return{bad:'Type both prices',why:'They look like 1.52 or 2.50.'};
    if(oa>ob)return{bad:'Are these the right way round?',why:'The favourite is the team with the lower price.',swap:true};
    const w=work(id,oa,ob),worst=Math.min(w.ifA,w.ifB),tip=w.bonus?C.tips.bonus.replace('{bookie}',bonusOf(id).at.name):C.tips.cash;
    // Two prices that add up to less than this nearly always mean a draw is possible, or a slip of the finger
    if(1/oa+1/ob<0.97)return{bad:'Those prices look too good',why:'Check two things. Is there a third option called Draw? If so, find another match. Or did a decimal point go missing, like 15.2 for 1.52?'};
    if(!w.bonus&&(oa<A().minPrice||ob<B().minPrice))return{bad:'Not this one',why:tip};
    if(w.bonus?worst/w.s<0.5:-worst/(w.s+w.hedge)>0.065)return{bad:'Not this one',why:'You would give up too much at these prices. '+tip};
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
  const checks=(a,todo)=>`<ul class="fc-checks${todo?' todo':''}">${a.map(x=>`<li>${todo?'<i></i>':tick}<span>${x}</span></li>`).join('')}</ul>`;
  // A bet slip, the same shape every time, so they only have to copy it
  const slip=(o)=>`<div class="fc-slip ${o.t}${o.dim?' dim':''}"><div class="fc-slip-top"><b>${o.book}</b>${o.bonus?'<i>BONUS BET</i>':'<i>YOUR CASH</i>'}</div>
    <div class="fc-slip-row"><span>Bet on</span><b>${o.team}</b></div><div class="fc-slip-row"><span>Price</span><b>${o.price}</b></div>
    <div class="fc-slip-row big"><span>Amount</span><b>${o.amount}</b></div></div>`;
  function slips(id,which){
    const m=S.m[id],w=work(id,m.oa,m.ob),bonus=w.bonus,x=bonus?bonusOf(id):null;
    const one=bonus?{t:'b',book:x.at.name,team:Name(id,'b'),price:m.ob.toFixed(2),amount:money(w.s),bonus:true}
      :{t:'a',book:A().name,team:Name(id,'a'),price:m.oa.toFixed(2),amount:money(w.s)};
    const two=bonus?{t:'a',book:x.cashAt.name,team:Name(id,'a'),price:m.oa.toFixed(2),amount:money(w.hedge)}
      :{t:'b',book:B().name,team:Name(id,'b'),price:m.ob.toFixed(2),amount:money(w.hedge)};
    return which===1?slip(one):which===2?slip(two):`<div class="fc-two">${slip(one)}${slip(two)}</div>`;
  }

  // ── Each kind of screen ──
  const V={
    demo(s){return head(s.title,s.body)+`<div class="fc-demo"><div class="fc-vs">
      ${slip({t:'b',book:'Bookie one',team:'Blue',price:C.demo.ob.toFixed(2),amount:money(C.demo.bonus),bonus:true})}
      ${slip({t:'a',book:'Bookie two',team:'Red',price:C.demo.oa.toFixed(2),amount:money(Math.round(C.demo.bonus*(C.demo.ob-1)/C.demo.oa))})}</div>
      <p class="fc-ask">Who wins? Tap one.</p><div class="fc-pick">${btn('Red wins',"fcDemo('a')",'a')}${btn('Blue wins',"fcDemo('b')",'b')}</div>
      <div class="fc-demo-out" role="status"></div></div>`+acts(btn(s.go,'fcNext()'));},
    info(s){return head(s.title,s.body)+(s.checks?checks(s.checks,1):'')+(s.note?`<p class="fc-note">${s.note}</p>`:'')
      +acts(btn(s.go,'fcNext()'),s.no?btn(s.no.label,"fcStop('"+s.id+"')",'fc-alt'):'')+`<div class="fc-stop" role="status"></div>`;},
    'offer-a'(){return offer(A());},'offer-b'(){return offer(B());},
    put(){return head('Now put the money in','You can see both deals, so you\'re right to go. It sits in your own betting accounts, not with us.')
      +`<div class="fc-puts"><div><span>${A().name}</span><b>${money(A().deposit)}</b></div><div><span>${B().name}</span><b>${money(B().deposit)}</b></div></div>`
      +checks(['Pick the deal while you deposit. If you skip it, you can miss the bonus.','Don\'t bet anything yet.'],1)+acts(btn('Both are in','fcNext()'));},
    see(s){const x=bonusOf(s.pair),st=stakeOf(s.pair);return head(`Can you see your ${money(st)} bonus at ${x.at.name}?`,C.tips.bonusIs)
      +`<p class="fc-note">${C.tips.where}</p>`+acts(btn(`Yes, ${money(st)} is there`,'fcNext()'),btn('Not yet',"fcHelp('bonus')",'fc-alt'))
      +`<button type="button" class="fc-link" onclick="fcAmount()">It's there, but a different amount</button><div class="fc-amount"></div>`;},
    money(s){
      const x=bonusOf(s.pair),bal=balances(),have=Math.max(0,bal[x.cashAt.name]),need=needFor(s.pair),short=Math.ceil(need-have),other=x.at.name,spare=Math.floor(Math.max(0,bal[other]));
      if(short<=0)return head(`${x.cashAt.name} is ready`,`You have about ${money(have)} there, which covers the next bet.`)+acts(btn('Find a match','fcNext()'));
      const draw=spare>=short;
      return head(`You need ${money(short)} more in ${x.cashAt.name}`,`The next bet takes about ${money(need)} of your own cash there. You have ${money(have)}.`)
        +`<div class="fc-opt"><b>Quickest: add ${money(short)} from your bank</b><p>It comes back to you at the end, like the rest.</p>${btn(`I've added ${money(short)}`,`fcMoved('','${x.cashAt.name}',${short})`)}</div>`
        +(draw?`<div class="fc-opt"><b>Or move it from ${other}</b><p>Withdraw ${money(short)}, wait for it to reach your bank, then put it into ${x.cashAt.name}. This can take a day or more. <b>First check in ${other} that withdrawing won't cancel your bonus.</b></p>${btn(`I've moved ${money(short)}`,`fcMoved('${other}','${x.cashAt.name}',${short})`,'fc-alt')}</div>`:'');
    },
    find(s){const b=s.pair!=='deposits',x=b?bonusOf(s.pair):null;
      const fav=b?x.cashAt:A(),dog=b?x.at:B();
      return head(b?'Find another match':'Find a match',C.tips.sport)
      +`<div class="fc-look"><div class="fc-look-h">What you're looking for</div><div class="fc-look-r a"><span>Favourite<small>on ${fav.name}</small></span><b>${b?C.tips.favBonus:A().minPrice.toFixed(2)+' or more'}</b></div>
        <div class="fc-look-r b"><span>Other team<small>on ${dog.name}</small></span><b>${b?C.tips.dogBonus:B().minPrice.toFixed(2)+' or more'}</b></div></div>`
      +checks(['In both apps, open the same match and choose <b>Head to Head</b> or <b>Match Winner</b>.','If there\'s a <b>Draw</b> option, skip that match.','Pick one that starts soon, so you\'re not waiting all week.'],1)
      +acts(btn('I found one','fcNext()'),btn("I can't find one","fcHelp('find')",'fc-alt'));},
    prices(s){const b=s.pair!=='deposits',x=b?bonusOf(s.pair):null,m=S.m[s.pair]||{},fav=b?x.cashAt.name:A().name,dog=b?x.at.name:B().name;
      const f=(t,l,bk,n,p,e)=>`<div class="fc-in ${t}"><div class="fc-in-h">${l} <span>on ${bk}</span></div><label>Team or player<input id="fc-n${t}" maxlength="24" autocomplete="off" placeholder="Optional" value="${esc(n||'')}"></label><label>Price<input id="fc-o${t}" inputmode="decimal" autocomplete="off" placeholder="like ${e}" value="${p||''}"></label></div>`;
      return head('Type in what you found','Copy the two prices exactly as you see them right now.')+f('a','Favourite',fav,m.na,m.oa,b?'1.54':'1.52')+f('b','Other team',dog,m.nb,m.ob,b?'2.50':'2.53')
        +'<div class="fc-verdict" role="status"></div>'+acts(btn('Check my match',`fcCheck('${s.pair}')`));},
    same(s){const w=work(s.pair,S.m[s.pair].oa,S.m[s.pair].ob),lo=Math.min(w.ifA,w.ifB);
      return `<div class="fc-pass">${tick}<b>This match works</b></div>`+head('Get both apps ready',(w.bonus?`Whoever wins, you should end up about <b>${about(lo)} ahead</b> on this one.`:`Whoever wins, you should end up about <b>${about(-lo)} down</b>. That's meant to happen. It's what gets you ${money(A().bonus+B().bonus)} in bonuses.`))
      +checks(['Both apps are open on this match.','The prices still say <b>'+S.m[s.pair].oa.toFixed(2)+'</b> and <b>'+S.m[s.pair].ob.toFixed(2)+'</b>.','You have five minutes to place both bets, one straight after the other.'],1)
      +acts(btn("I'm ready",'fcNext()'),btn('A price changed','fcBack()','fc-alt'));},
    bet1(s){const b=s.pair!=='deposits';return head('Bet 1 of 2',b?'Turn on <b>Use bonus bet</b> first. If it\'s off, you\'d be using your own money.':'Copy this into the app.')+slips(s.pair,1)
      +acts(btn('It went through',`fcPlaced('${s.pair}')`),btn("It didn't","fcHelp('bet1')",'fc-alt'));},
    bet2(s){return head('Bet 2 of 2. Do it now','The other app, the other team.')+slips(s.pair,2)
      +acts(btn('It went through','fcNext()'),btn('The price changed','fcMovedPrice()','fc-alt'))+`<div class="fc-newprice"></div>`;},
    wait(s){const b=s.pair!=='deposits';return head("Both bets are on. That's it for now",'Nothing to do until the match ends. Close the app and come back then.')+slips(s.pair)
      +`<p class="fc-note">${b?'One of these will lose. That\'s meant to happen, because the other one pays.':'One app will drop to $0. That\'s meant to happen, because the other one pays.'} Take a screenshot of both bets.</p>
      <p class="fc-ask">Match finished? Tap who won.</p><div class="fc-pick">${btn(Name(s.pair,'a'),`fcLog('${s.pair}','a')`,'a')}${btn(Name(s.pair,'b'),`fcLog('${s.pair}','b')`,'b')}</div>
      <button type="button" class="fc-link" onclick="fcHelp('void')">It was cancelled or postponed</button>`;},
    won(s){const e=entry(s.pair),b=s.pair!=='deposits',last=finished();
      const undo=laterThan(s.pair)?'':`<button type="button" class="fc-link" onclick="fcChange('${s.pair}')">I tapped the wrong winner</button>`;
      if(!b)return `<div class="fc-big"><span>First bets done</span><b>${money(e.amount)}</b></div>`+head("That's the plan",`That's what it costs to unlock <b>${money(A().bonus+B().bonus)}</b> in bonus bets. The next two rounds are where you get it back, and more.`)+acts(btn('Use my first bonus','fcNext()'))+undo;
      return `<div class="fc-big up"><span>That bonus turned into</span><b>${e.amount>0?'+':''}${money(e.amount)}</b></div>`
        +head(last?'You did both':'One more to go',last?'Last thing: take your money out.':`You've done the hard one. The next is the same steps, the other way around.`)
        +acts(btn(last?'Take my money out':'Use my second bonus','fcNext()'))+(last?'':`<p class="fc-note">${C.tips.more} <button type="button" class="fc-link in" onclick="fcContact()">Book a free call</button></p>`)+undo;},
    cash(){const bal=balances(),mine=A().deposit+B().deposit+moves().filter(m=>!m.move.from).reduce((a,m)=>a+m.move.amount,0),back=r2(Object.values(bal).reduce((a,b)=>a+b,0));
      return head('Take your money out','Withdraw what\'s left in each app to your bank.')+`<div class="fc-puts">${Object.entries(bal).filter(([,v])=>v>0).map(([k,v])=>`<div><span>${k}</span><b>${money(v)}</b></div>`).join('')}</div>`
      +`<div class="fc-sum"><div><span>You get back</span><b>${money(back)}</b></div><div><span>You put in</span><b>${money(mine)}</b></div><div class="t"><span>${back>=mine?'You\'re ahead':'You\'re behind'}</span><b>${money(Math.abs(r2(back-mine)))}</b></div></div>`
      +'<p class="fc-note">A few dollars different in the app? Go by the app.</p>'+acts(btn('See my result','fcNext()'));},
    finish(){return finishHtml();}
  };
  const offer=b=>head(`Can you see this deal in ${b.name}?`,'Look before you put any money in. It\'s usually under Promotions, or on the deposit screen.')
    +`<div class="fc-deal"><small>${b.name}</small><span>Deposit ${money(b.deposit)}</span><b>Get a ${money(b.bonus)} bonus bet</b></div>`
    +`<p class="fc-note" style="margin-bottom:4px">Open its terms and check:</p>`+checks([`You only have to bet your deposit <b>once</b>.`,`A bet at <b>${b.minPrice.toFixed(2)}</b> counts.`,'You get at least <b>a week</b> to use the bonus.'],1)
    +acts(btn('Yes, all of it','fcNext()'),btn("No, or it's different","fcStop('offer')",'fc-alt'))+`<div class="fc-stop" role="status"></div>`;
  const laterThan=id=>{const l=entries().map(e=>e.step);return l.indexOf(id)<l.length-1;};

  // ── Taps ──
  window.fcNext=()=>go(1);
  window.fcBack=()=>go(-1);
  window.fcGoTo=to;
  window.fcDemo=w=>{
    const c=C.demo,h=Math.round(c.bonus*(c.ob-1)/c.oa),win=w==='a'?h*(c.oa-1):c.bonus*(c.ob-1)-h;
    S.demo=(S.demo||'')+w;
    document.querySelectorAll('#tab-course .fc-vs .fc-slip').forEach(x=>{const won=x.classList.contains(w);x.classList.toggle('won',won);x.classList.toggle('lost',!won);});
    $('.fc-demo-out').innerHTML=`<b>You're about ${about(win)} ahead</b><span>${/a/.test(S.demo)&&/b/.test(S.demo)?'Same either way. That\'s the whole trick.':w==='a'?'Now tap Blue.':'Now tap Red.'}</span>`;
  };
  window.fcStop=id=>{
    const s=C.stops[id],el=$('.fc-stop');S.stop=id;save();
    el.innerHTML=`<b>${s.title}</b><p>${s.body}</p>${helpBtn(s.button)}`;el.scrollIntoView({block:'nearest',behavior:'smooth'});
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
  window.fcSwap=()=>{const a=$('#fc-oa'),b=$('#fc-ob'),x=a.value;a.value=b.value;b.value=x;const n=$('#fc-na'),k=$('#fc-nb'),y=n.value;n.value=k.value;k.value=y;const{L,i}=place();window.fcCheck(L[i].pair);};
  window.fcCheck=id=>{
    const oa=num($('#fc-oa').value),ob=num($('#fc-ob').value),r=check(id,oa,ob),el=$('.fc-verdict');
    if(!r.ok){el.innerHTML=`<div class="fc-no"><b>${r.bad}</b><p>${r.why}</p>${r.swap?btn('Swap them','fcSwap()','fc-alt'):''}</div>`;el.scrollIntoView({block:'nearest',behavior:'smooth'});return;}
    if(r.short){const c=bonusOf(id).cashAt.name;el.innerHTML=`<div class="fc-no"><b>Nearly. This one needs ${money(r.short)} more in ${c}</b><p>Put it in before you place either bet, or find a match closer to ${C.tips.dogBonus}.</p>${btn(`I've added ${money(r.short)}`,`fcTopUp('${id}',${r.short})`,'fc-alt')}</div>`;el.scrollIntoView({block:'nearest',behavior:'smooth'});return;}
    S.m[id]={...(S.m[id]||{}),na:$('#fc-na').value.trim().slice(0,24),nb:$('#fc-nb').value.trim().slice(0,24),oa,ob,on:false};go(1);
  };
  window.fcTopUp=(id,v)=>{const t=bonusOf(id).cashAt.name;addRecord({amount:0,move:{from:null,to:t,amount:v},note:'Moved money to '+t});window.fcCheck(id);};
  window.fcPlaced=id=>{S.m[id].on=true;go(1);};
  // Bet 1 is already on, so they still need the other side. Never tell them to walk away here.
  window.fcMovedPrice=()=>{$('.fc-newprice').innerHTML=`<div class="fc-no"><b>What is it now?</b><label>New price<input id="fc-np" inputmode="decimal"></label>${btn('Update my bet','fcNewPrice()','fc-alt')}<div class="fc-err" role="alert"></div></div>`;$('#fc-np').focus();};
  window.fcNewPrice=()=>{
    const v=num($('#fc-np').value),{L,i}=place(),id=L[i].pair,m=S.m[id],b=id!=='deposits';
    if(!(v>1&&v<50)){$('.fc-err').textContent='Type the new price, like 2.40.';return;}
    if(b)m.oa=v;else m.ob=v;
    const w=work(id,m.oa,m.ob),lo=Math.min(w.ifA,w.ifB),x=b?bonusOf(id):null,have=b?Math.max(0,balances()[x.cashAt.name]):Infinity;
    save();render();
    $('.fc-newprice').innerHTML=`<div class="fc-note"><b>Still place it.</b> Your first bet is already on, so you need this side covered. ${lo>=0?`You should still end up about ${about(lo)} ahead.`:`The worst result is now about ${about(-lo)} down, instead of losing the whole first bet.`}${w.hedge>have?` You'll need ${money(Math.ceil(w.hedge-have))} more in ${x.cashAt.name}. If you can't add it in time, bet what you have there.`:''}</div>`;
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
    to(S.m[id]&&S.m[id].oa?id+':wait':id+':find');
  };
  const helpUrl=()=>{const u=C.help&&C.help.url;return u&&/^https:\/\//.test(u)?u:'';};
  const helpBtn=t=>btn(t||C.help.label,'fcPerson()','fc-alt');
  // With no chat link set, the question is kept with their progress, where the coaches see it
  window.fcPerson=()=>{
    if(helpUrl()){S.asked=new Date().toISOString();save(true);window.open(helpUrl(),'_blank','noopener');return;}
    const m=document.getElementById('fc-help');if(!m.classList.contains('open'))helpFrom=document.activeElement;
    m.querySelector('.fc-help-in').innerHTML=`<h3 id="fc-help-h" tabindex="-1">Ask a person</h3><p>${C.help.promise}</p><textarea id="fc-ask" rows="4" maxlength="600" aria-label="Your question" placeholder="What are you stuck on?"></textarea><div class="fc-err" role="alert"></div><div class="fc-help-b">${btn('Send it','fcAsk()')}${btn('Back to my step','fcHelpClose()','fc-alt')}</div>`;
    m.classList.add('open');document.getElementById('fc-ask').focus();
  };
  window.fcAsk=async()=>{
    const box=document.getElementById('fc-ask'),err=document.querySelector('#fc-help .fc-err'),q=box.value.trim();
    if(q.length<3){err.textContent='Type your question first.';return;}
    S.ask={t:q,at:new Date().toISOString(),step:S.cur};save();clearTimeout(saveT);
    err.textContent='';
    if(!await push()){err.textContent='That didn\'t send. Check your connection and try again.';return;}
    document.querySelector('#fc-help .fc-help-in').innerHTML=`<h3 id="fc-help-h" tabindex="-1">Sent</h3><p>${C.help.sent}</p><div class="fc-help-b">${btn('Back to my step','fcHelpClose()')}</div>`;
    document.getElementById('fc-help-h').focus();
  };
  window.fcContact=()=>{S.call=new Date().toISOString();save(true);const u=C.cta.url;if(u&&/^https:\/\//.test(u))window.open(u,'_blank','noopener');else toast(C.cta.message||'Booking opens soon.','info');};
  let helpFrom=null;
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
    const P=C.page,t=total(),b=`${btn(P.button,'fcContact()')}<p class="fc-note c">${P.under}</p>`;
    return `<div class="fc-big up"><span>${P.kicker}</span><b>${t>0?'+':''}${money(t)}</b></div>${head(t>0?P.title:P.titleDown,t>0?P.lead:P.leadDown)}${b}
      <h3>${P.pathTitle}</h3><div class="fc-path">${P.path.map(x=>`<div class="${x.state}">${x.state==='done'?tick:'<i></i>'}<span>${x.text}</span></div>`).join('')}</div>
      <h3>${P.turnTitle}</h3><p>${P.turn}</p>${checks(P.gets)}
      <h3>${P.callTitle}</h3><ol class="fc-ol">${P.call.map(c=>`<li>${c}</li>`).join('')}</ol>
      <h3>${P.faqTitle}</h3><div class="fc-faq">${P.faq.map(f=>`<details><summary>${f.q}</summary><p>${f.a}</p></details>`).join('')}</div>
      ${b}<p class="fc-note">${P.legal}</p>`;
  }

  // ── Drawing ──
  function bar(L,i){
    const ph=L[i].ph,inPh=L.filter(s=>s.ph===ph),at=inPh.indexOf(L[i]);
    return `<div class="fc-bar" role="img" aria-label="Part ${ph+1} of ${PHASES.length}: ${PHASES[ph]}">${PHASES.map((_,k)=>`<i><u style="width:${k<ph?100:k>ph?0:Math.round((at+1)/inPh.length*100)}%"></u></i>`).join('')}</div>
      <div class="fc-where"><span>Part ${ph+1} of ${PHASES.length}<b>${PHASES[ph]}</b></span>${entries().length&&L[i].k!=='finish'?`<span class="fc-tot ${total()<0?'':'up'}">So far <b>${money(total())}</b></span>`:''}</div>`;
  }
  let hello='';
  function render(){
    const el=document.getElementById('tab-course');if(!el||!C||!S)return;
    const{L,i}=place(),s=L[i];S.cur=s.id;
    if(['same','bet1','bet2','wait'].includes(s.k)&&!(S.m[s.pair]&&S.m[s.pair].oa)){S.cur=s.pair+':find';return render();}
    if(!S.seen[s.id]){S.seen[s.id]=new Date().toISOString();save();}
    // No going back into a pair whose result is in, or behind a bet that is already on
    const back=i>0&&s.k!=='won'&&!(s.k==='bet2'&&S.m[s.pair].on)&&s.k!=='wait';
    el.innerHTML=`<div class="fc-wrap">${bar(L,i)}${hello?`<div class="fc-hello">${hello}</div>`:''}<div class="fc-card" data-k="${s.k}">${V[s.k](s)}</div>
      <div class="fc-foot">${back?btn('‹ Back','fcBack()','fc-link'):'<span></span>'}${btn('Stuck? Get help','fcHelp()','fc-link')}</div>
      <p class="fc-small">18+ only. Profit isn't guaranteed and mistakes can cost you money. Gambling Help Online is free, 24/7: <a href="tel:1800858858">1800 858 858</a>. ${btn(document.body.classList.contains('light')?'Dark mode':'Light mode','fcTheme()','fc-link in')}</p></div>`;
    hello='';
  }
  function lock(){
    if(document.getElementById('tab-course'))return;
    document.head.insertAdjacentHTML('beforeend','<link rel="stylesheet" href="/free-course.css?v=1">');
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
      const{data,error}=await supa.from('free_course').select('content').eq('id','v2').single();
      if(error||!data){loading=null;document.getElementById('tab-course').innerHTML='<div class="empty">The course didn\'t load. Check your connection.<br><br><button class="btn btn-p" onclick="startFreeCourse()">Try again</button></div>';return;}
      await load();C=data.content;
      if(Object.keys(S.seen).length>1)hello='Welcome back. You\'re up to here.';
      render();
    })();
  };
})();
