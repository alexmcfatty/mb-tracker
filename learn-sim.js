// Practice simulator for the Learn tab: "Pick the lay".
// Loaded on demand by openPractice() in index.html. Everything is made-up practice data: no real prices, no account data,
// nothing is saved except the best score on this device. Rules follow the coaching rules: pink lay price $7 to $15,
// at least $10,000 matched, conversion after 10% commission at least 70%, bonus bet first (and accepted) then the lay,
// Take SP at once if the lay isn't matched.
(function(){
  const COMMISSION=0.10, MIN_LAY=7, MAX_LAY=15, MIN_MATCHED=10000, MIN_CONV=0.70, ROUNDS=6;
  const NAMES=['Silver Harbour','Ruby Gate','Dusty Road','Night Tide','Coral Bay','Iron Lantern','Mellow Run','Quiet Storm','Paper Moon','Cedar Hill','Fast Lane','Blue Anchor','Red Kite','Gold Dust','Hollow Oak','Lucky Strike'];
  const money=n=>'$'+Math.round(n).toLocaleString('en-AU');
  const rnd=(a,b)=>a+Math.random()*(b-a);
  const r1=x=>Math.round(x*10)/10;
  const pick=a=>a[Math.floor(Math.random()*a.length)];
  const conv=(back,lay)=>(1-COMMISSION)*(back-1)/(lay-COMMISSION);
  const layStake=(bonus,back,lay)=>bonus*(back-1)/(lay-COMMISSION);
  const passes=(h,back)=>h.lay>=MIN_LAY&&h.lay<=MAX_LAY&&h.matched>=MIN_MATCHED&&conv(back,h.lay)>=MIN_CONV;
  // The highest lay price that still converts 70% after commission, for this bookie price
  const maxLayFor=back=>Math.min(MAX_LAY,(1-COMMISSION)*(back-1)/MIN_CONV+COMMISSION);

  function why(h,back){
    const bad=[];
    if(h.lay<MIN_LAY)bad.push('the lay price '+('$'+h.lay.toFixed(1))+' is under $7');
    if(h.lay>MAX_LAY)bad.push('the lay price '+('$'+h.lay.toFixed(1))+' is over $15');
    if(h.matched<MIN_MATCHED)bad.push('only '+money(h.matched)+' is matched, and the market needs at least $10,000');
    const c=conv(back,h.lay);
    if(c<MIN_CONV&&h.lay>=MIN_LAY&&h.lay<=MAX_LAY)bad.push('it converts only '+Math.round(c*100)+'% after commission, and it needs 70% or more');
    return bad;
  }

  function decoy(kind,back){
    const limit=maxLayFor(back);
    if(kind==='high')return {lay:r1(rnd(Math.max(limit+1.5,10),Math.max(limit+4,16))),matched:rnd(12000,60000)};
    if(kind==='low')return {lay:r1(rnd(3.5,6.6)),matched:rnd(12000,60000)};
    return {lay:r1(rnd(MIN_LAY,Math.max(MIN_LAY+0.5,limit-0.5))),matched:rnd(1500,8500)}; // thin market
  }
  function good(back){return {lay:r1(rnd(MIN_LAY,Math.max(MIN_LAY+0.4,maxLayFor(back)-0.6))),matched:rnd(11000,70000)};}

  function makeRound(forceSkip){
    for(let tries=0;tries<200;tries++){
      const back=r1(rnd(8,14)),bonus=pick([25,50,50,100]);
      const names=NAMES.slice().sort(()=>Math.random()-0.5).slice(0,4);
      const skip=forceSkip;
      const goods=skip?0:(Math.random()<0.4?2:1);
      const kinds=[];
      for(let i=0;i<4-goods;i++)kinds.push(pick(['high','low','thin']));
      if(new Set(kinds).size<2&&kinds.length>2)kinds[0]=kinds[0]==='high'?'low':'high';
      const horses=[];
      for(let i=0;i<goods;i++)horses.push(good(back));
      kinds.forEach(k=>horses.push(decoy(k,back)));
      horses.sort(()=>Math.random()-0.5);
      horses.forEach((h,i)=>{h.name=names[i];h.lay=r1(h.lay);h.matched=Math.round(h.matched/100)*100;});
      const okCount=horses.filter(h=>passes(h,back)).length;
      if((skip&&okCount===0)||(!skip&&okCount>=1&&okCount===goods))return {back,bonus,horses,skip,unmatched:Math.random()<0.5};
    }
    return null;
  }

  // ---- UI helpers
  function h(tag,css,text){const e=document.createElement(tag);if(css)e.style.cssText=css;if(text!=null)e.textContent=text;return e;}
  function btn(label,onclick,primary){
    const b=h('button','font:inherit;cursor:pointer;padding:10px 14px;border-radius:8px;text-align:left;width:100%;border:1px solid var(--bdr);background:'+(primary?'var(--acc)':'var(--surf2)')+';color:'+(primary?'var(--on)':'var(--tx)'),label);
    b.type='button';b.addEventListener('click',onclick);return b;
  }
  let root,body,state;
  function close(){if(root){root.remove();root=null;}document.body.style.overflow='';document.removeEventListener('keydown',onKey);}
  function onKey(e){if(e.key==='Escape')close();}
  function open(){
    close();
    root=h('div','position:fixed;inset:0;z-index:9000;background:var(--bg);overflow-y:auto;-webkit-overflow-scrolling:touch');
    root.setAttribute('role','dialog');root.setAttribute('aria-label','Practice: pick the lay');
    const top=h('div','position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--bdr);display:flex;justify-content:space-between;align-items:center;padding:12px 16px;padding-top:max(12px,env(safe-area-inset-top))');
    top.append(h('div','font-weight:700;font-size:14px','Practice: pick the lay'));
    const x=btn('Close',close);x.style.width='auto';x.style.textAlign='center';top.append(x);
    body=h('div','max-width:560px;margin:0 auto;padding:16px;display:flex;flex-direction:column;gap:12px');
    root.append(top,body);document.body.append(root);document.body.style.overflow='hidden';
    document.addEventListener('keydown',onKey);
  }
  function card(){const c=h('div','background:var(--surf);border:1px solid var(--bdr);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:10px');return c;}
  function note(text,color){return h('div','font-size:13px;line-height:1.55;color:'+(color||'var(--tx2)'),text);}

  function start(){
    open();
    const skips=Math.random()<0.5?2:1;
    const slots=Array.from({length:ROUNDS},(_,i)=>i);
    const skipSet=new Set(slots.sort(()=>Math.random()-0.5).slice(0,skips));
    state={i:0,score:0,max:0,miss:{horse:0,order:0,sp:0,skip:0},rounds:Array.from({length:ROUNDS},(_,i)=>makeRound(skipSet.has(i))).filter(Boolean)};
    if(!state.rounds.length){body.replaceChildren(note('Could not build a practice round. Close and try again.'));return;}
    intro();
  }
  function intro(){
    const c=card();
    c.append(h('div','font-size:16px;font-weight:700','Find the right horse to lay'));
    c.append(note('You have a bonus bet to turn into cash. For each race, pick the horse to lay on Betfair, or say none of them are good enough. The prices are made up, so mistakes here cost nothing.'));
    c.append(note('Remember: the pink lay price should be between $7 and $15, at least $10,000 matched, and the calculator should show a conversion of 70% or more after commission. If it is red, try another horse.'));
    c.append(btn('Start ('+state.rounds.length+' rounds)',()=>round(),true));
    body.replaceChildren(c);
  }
  function header(r){
    const c=card();
    c.append(h('div','display:flex;justify-content:space-between;font-size:12px;color:var(--tx4)','Round '+(state.i+1)+' of '+state.rounds.length).appendChild(h('span',null,'Score '+state.score)).parentNode);
    c.append(h('div','font-size:15px;font-weight:700','Bonus bet: '+money(r.bonus)+' at bookie odds of $'+r.back.toFixed(1)));
    return c;
  }
  function round(){
    const r=state.rounds[state.i];
    const c=header(r);
    c.append(note('Which horse do you lay on Betfair? (Pink lay price, and how much has been matched.)'));
    r.horses.forEach(hh=>{
      c.append(btn(hh.name+'  ·  lay '+('$'+hh.lay.toFixed(1))+'  ·  '+money(hh.matched)+' matched',()=>chooseHorse(r,hh)));
    });
    c.append(btn('None of these. Wait for another race.',()=>chooseHorse(r,null)));
    body.replaceChildren(c);
  }
  function feedback(r,good,title,lines,nextLabel,nextFn){
    const c=card();
    c.append(h('div','font-size:15px;font-weight:700;color:'+(good?'var(--up)':'var(--down)'),(good?'✓ ':'✗ ')+title));
    lines.forEach(l=>c.append(note(l)));
    c.append(btn(nextLabel,nextFn,true));
    body.replaceChildren(c);
  }
  function nextRound(){
    state.i++;
    if(state.i>=state.rounds.length)return summary();
    round();
  }
  function chooseHorse(r,hh){
    const goodOnes=r.horses.filter(x=>passes(x,r.back));
    if(!hh){
      state.max+=2;
      if(goodOnes.length===0){state.score+=2;return feedback(r,true,'Right call: none of them qualify',r.horses.map(x=>x.name+': '+why(x,r.back).join(', and ')+'.'),'Next round',nextRound);}
      state.miss.skip++;
      const b=goodOnes[0];
      return feedback(r,false,'A good horse was available',['You passed, but '+b.name+' qualified: lay '+('$'+b.lay.toFixed(1))+', '+money(b.matched)+' matched, converting '+Math.round(conv(r.back,b.lay)*100)+'% after commission.','Waiting is right when nothing qualifies. Here something did.'],'Next round',nextRound);
    }
    state.max+=2;
    if(!passes(hh,r.back)){
      state.miss.horse++;
      const best=goodOnes[0];
      const lines=[hh.name+' fails because '+why(hh,r.back).join(', and ')+'.'];
      lines.push('Calculator for '+hh.name+': lay stake '+money(layStake(r.bonus,r.back,hh.lay))+', liability '+money(layStake(r.bonus,r.back,hh.lay)*(hh.lay-1))+', conversion '+Math.round(conv(r.back,hh.lay)*100)+'%.');
      lines.push(best?'A better pick was '+best.name+' (lay '+('$'+best.lay.toFixed(1))+', '+money(best.matched)+' matched, converting '+Math.round(conv(r.back,best.lay)*100)+'%).':'None of the four qualified, so the right move was to wait for another race.');
      return feedback(r,false,'Not that one',lines,'Next round',nextRound);
    }
    state.score+=2;
    const st=layStake(r.bonus,r.back,hh.lay),liab=st*(hh.lay-1),cv=conv(r.back,hh.lay);
    const c=card();
    c.append(h('div','font-size:15px;font-weight:700;color:var(--up)','✓ Good pick: '+hh.name));
    c.append(note('The calculator shows: lay stake '+money(st)+', liability '+money(liab)+', conversion '+Math.round(cv*100)+'% after commission. Green, so it passes.'));
    c.append(note('What do you do first?'));
    const opts=[
      ['Place the bonus bet at the bookie and wait until it is accepted',true],
      ['Place the lay on Betfair first so the price is locked in',false],
      ['Log the lay in the tracker first',false]
    ];
    opts.sort(()=>Math.random()-0.5);
    state.max+=1;
    opts.forEach(([label,right])=>c.append(btn(label,()=>{
      if(right){state.score+=1;}else{state.miss.order++;}
      orderFeedback(r,hh,right);
    })));
    body.replaceChildren(c);
  }
  function orderFeedback(r,hh,right){
    const lines=right?['The bonus bet goes on first, and only once it is accepted do you lay. That way you are never left with a lay and no bet.']
      :['The order matters most: the bonus bet goes on at the bookie FIRST and must be accepted. Only then the lay on Betfair. Laying first can leave you with a lay and no bet.'];
    if(r.unmatched){
      return feedback(r,right,right?'Right order':'Order matters',lines,'Continue',()=>twist(r,hh));
    }
    lines.push('Your lay matched straight away. Now log it: open the Bonuses tab, find the bonus and enter the back odds, lay odds and lay stake you actually got.');
    feedback(r,right,right?'Right order, and the lay matched':'Order matters, but your lay matched',lines,'Next round',nextRound);
  }
  function twist(r,hh){
    const c=card();
    c.append(h('div','font-size:15px;font-weight:700','The bonus bet is accepted. Your lay is not matched, and the race jumps in 30 seconds.'));
    c.append(note('What do you do?'));
    const opts=[
      ['Press Take SP now',true],
      ['Wait and see if it matches before the jump',false],
      ['Cancel the bonus bet',false]
    ];
    opts.sort(()=>Math.random()-0.5);
    state.max+=1;
    opts.forEach(([label,right])=>c.append(btn(label,()=>{
      if(right)state.score+=1;else state.miss.sp++;
      feedback(r,right,right?'Right: Take SP at once':'Not quite',[right?'If the lay is not matched straight away, press Take SP immediately, not after the jump. Then log the lay once it is matched.':'If the lay is not matched straight away, press Take SP immediately. Waiting risks the race starting with the bonus bet on and no lay.'],'Next round',nextRound);
    })));
    body.replaceChildren(c);
  }
  function summary(){
    const best=(()=>{try{return parseInt(localStorage.getItem('mb_sim_best')||'0',10)}catch(e){return 0}})();
    const pct=state.max?Math.round(state.score/state.max*100):0;
    try{if(pct>best)localStorage.setItem('mb_sim_best',String(pct));}catch(e){}
    const c=card();
    c.append(h('div','font-size:18px;font-weight:700','You scored '+state.score+' of '+state.max+' ('+pct+'%)'));
    if(best)c.append(note('Your best so far: '+Math.max(best,pct)+'%.'));
    const weak=[];
    if(state.miss.horse)weak.push('picking a horse that breaks a rule ('+state.miss.horse+')');
    if(state.miss.skip)weak.push('passing when a good horse was there ('+state.miss.skip+')');
    if(state.miss.order)weak.push('the order: bonus bet first, then the lay ('+state.miss.order+')');
    if(state.miss.sp)weak.push('pressing Take SP at once ('+state.miss.sp+')');
    c.append(note(weak.length?'To work on: '+weak.join('; ')+'.':'No slips. That is the process you want on a real race.'));
    c.append(note('Practice only: these prices are made up. On a real race, always use the tracker’s calculator and ask your coach if you are unsure.'));
    c.append(btn('Play again',start,true));
    c.append(btn('Close',close));
    body.replaceChildren(c);
  }

  window.startLaySim=start;
  window.__laySimTest={makeRound,passes,conv,layStake,maxLayFor,getState:()=>state};
})();
