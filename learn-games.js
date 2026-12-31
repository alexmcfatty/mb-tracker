// Two practice games for the Learn tab: "Is this bet valid?" and "Use the calculator".
// Loaded on demand by openGame() in index.html. Everything is made up: no real prices, no account data, and nothing is
// saved except the best score on this device. The rules are the ones in the AI coach's notes (coach_kb):
//   promos and non-promos: $1.70 to $4.50, bookie price at least 95% of the Betfair lay price
//   every race: at least $10,000 matched. Money back 2nd only: six-runner fields
//   sport free hits: two legs, total price $3 to $6, best price of the bookies compared
//   bonus bets: lay price $7 to $15, bookie price $7 or more, 70% or more after 10% commission
// Prices near a limit are never dealt, so no question turns on a rounding argument. If a rule changes there, change it here.
(function(){
  const COMM=0.10, MIN_MATCHED=10000;
  const NAMES=['Silver Harbour','Ruby Gate','Dusty Road','Night Tide','Coral Bay','Iron Lantern','Mellow Run','Quiet Storm','Paper Moon','Cedar Hill','Fast Lane','Blue Anchor','Red Kite','Gold Dust','Hollow Oak','Lucky Strike'];
  const BOOKS=['TAB','Sportsbet','Bet365','Neds'];
  const $m=n=>'$'+Math.round(n).toLocaleString('en-AU');
  const $c=n=>'$'+n.toLocaleString('en-AU',{minimumFractionDigits:2,maximumFractionDigits:2});
  const rnd=(a,b)=>a+Math.random()*(b-a);
  const r2=x=>Math.round(x*100)/100;
  const step=(x,s)=>r2(Math.round(x/s)*s);
  const pick=a=>a[Math.floor(Math.random()*a.length)];
  const shuffle=a=>{const b=a.slice();for(let i=b.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[b[i],b[j]]=[b[j],b[i]];}return b;};
  const matchedOk=()=>step(rnd(13000,70000),100), matchedThin=()=>step(rnd(1500,8000),100);
  const pct=x=>Math.round(x*100)+'%';

  // The same sums, rounded the same way, as calcBonus() in index.html
  function calc(bonus,back,lay){
    const stake=Math.round(bonus*(back-1)/(lay-COMM)*100)/100;
    const liability=Math.round(stake*(lay-1)*100)/100;
    const locked=Math.round(stake*(1-COMM)*100)/100;
    return {stake,liability,locked,conv:parseFloat((locked/bonus*100).toFixed(1))};
  }

  // ── Game 1: is this bet valid? ─────────────────────────────
  // Each maker returns {title, facts:[[label,value]], ok, lines:[why]}. fault picks what is wrong, or null for a good bet.
  function raceBet(title,fault,extra){
    let back,lay;
    do{
      lay=step(rnd(2.4,4.4),0.05);
      back=fault==='price'?step(lay*rnd(0.80,0.91),0.05):step(lay*rnd(0.97,1.04),0.05);
      if(fault==='short'){lay=step(rnd(1.25,1.55),0.01);back=step(lay*rnd(0.98,1.02),0.01);}
    }while(back>4.4||(fault!=='short'&&back<2.2)||(fault==='price'?back/lay>0.92:back/lay<0.96));
    const matched=fault==='thin'?matchedThin():matchedOk();
    const facts=[['Bookie price',$c(back)],['Betfair lay price (pink)',$c(lay)],['Matched on Betfair',$m(matched)]].concat(extra||[]);
    const sum=$c(back)+' ÷ '+$c(lay)+' = '+pct(back/lay);
    const lines=fault==='price'?['The bookie price is too far under Betfair: '+sum+', and it needs 95% or more.']
      :fault==='short'?['The price is under $1.70, so there isn’t enough value in it, even though it is close to Betfair.']
      :fault==='thin'?['Only '+$m(matched)+' is matched. Under $10,000 the Betfair price isn’t reliable enough to judge by, so skip it. It can pass later, as the jump gets closer.']
      :['The price check passes: '+sum+', and it needs 95% or more.','The odds are between $1.70 and $4.50, and more than $10,000 is matched.'];
    return {title,facts,ok:!fault,lines};
  }
  const MAKERS={
    moneyback(bad){
      const f=bad?pick(['price','price','short','thin']):null;
      return raceBet('Money back if your horse runs 2nd or 3rd',f);
    },
    stake(bad){
      const unit=pick([10,20,25]),max=50;
      const q=raceBet('Money back 2nd or 3rd, up to $'+max,null,[['Your unit',$m(unit)],['You are about to bet',$m(bad?max:unit)]]);
      q.ok=!bad;
      q.lines=bad?['The horse is fine, but the stake isn’t. The promo’s limit never overrides your unit. If your unit is '+$m(unit)+', bet '+$m(unit)+'.','Sticking to 1% of your bankroll is what lets you get through a bad run.']
        :q.lines.concat('The stake is right too: your unit, not the promo’s limit.');
      return q;
    },
    second(bad){
      const runners=bad?pick([9,10,11,12,14]):6;
      const q=raceBet('Money back if your horse runs 2nd (2nd only)',null,[['Runners in the race',String(runners)]]);
      q.ok=!bad;
      q.lines=bad?['The price is fine, but there are '+runners+' runners. Money back 2nd is only worth doing in six-runner fields.','With fewer runners, your horse is more likely to run 2nd if it doesn’t win. In bigger fields the protection is too weak.']
        :['Six runners is what you want for a 2nd-only promo.'].concat(q.lines,'It is a thin promo, worth about 6%, so the closer to the Betfair price the better.');
      return q;
    },
    freehit(bad){
      const f=bad?pick(['legs','legs','best','long']):null;
      const mine=pick(BOOKS),others=shuffle(BOOKS.filter(b=>b!==mine)).slice(0,2);
      const total=f==='long'?step(rnd(9,16),0.1):step(rnd(3.4,5.6),0.05);
      const legs=f==='legs'?pick([3,4]):2;
      const other=f==='best'?[step(total*rnd(1.08,1.14),0.05),step(total*rnd(0.93,0.98),0.05)]:[step(total*rnd(0.92,0.97),0.05),step(total*rnd(0.90,0.96),0.05)];
      const facts=[['Legs',String(legs)],[mine+' total price (has the free hit)',$c(total)]].concat(shuffle([0,1]).map(i=>[others[i]+', same multi',$c(other[i])]));
      const lines=f==='legs'?['It has '+legs+' legs. Sport free hits are always two-leg multis, never three or more.']
        :f==='best'?[others[0]+' pays '+$c(other[0])+' for the same multi. You want the bookie with the free hit to have the best price, so look for a different two-leg multi.']
        :f==='long'?['A total price of '+$c(total)+' is too long. The sweet spot is $3 to $6.']
        :['Two legs, a total price between $3 and $6, and '+mine+' pays the most of the three.'];
      return {title:'Sport free hit: your stake comes back as a bonus bet, win or lose',facts,ok:!f,lines};
    },
    boost(bad){
      const lay=step(rnd(3,6),0.1),was=step(lay*rnd(0.72,0.8),0.1);
      const back=bad?step(lay*rnd(0.86,0.93),0.1):step(lay*rnd(1.25,1.8),0.1);
      return {title:'Bet365 Megaboost',ok:!bad,
        facts:[['Normal price',$c(was)],['Boosted price',$c(back)],['Betfair lay price (pink)',$c(lay)],['Matched on Betfair',$m(matchedOk())]],
        lines:bad?['The boosted price is still under Betfair’s '+$c(lay)+'. A boost is only good if it takes the price above the Betfair lay price. “Boosted” on its own means nothing.']
          :['The boosted price is above Betfair’s '+$c(lay)+', so you are getting more than the horse’s real price. Check the most you’re allowed to bet, usually $20.']};
    },
    nonpromo(bad){
      const f=bad?pick(['price','price','thin']):null;
      const q=raceBet('Non-promo bet, to keep the account looking normal',f);
      if(!f)q.lines.push('Stake about half your unit, and use a different race from your promo bets.');
      else q.lines.push('Never force a non-promo. Wait for a better price.');
      return q;
    },
    bonus(bad){
      const f=bad?pick(['conv','conv','low','thin']):null;
      let lay,back,c;
      do{
        lay=f==='low'?step(rnd(3.5,6),0.1):step(rnd(8.6,14),0.2);
        back=f==='conv'?step(lay*rnd(0.72,0.8),0.5):step(lay*rnd(0.95,1.0),f==='low'?0.1:0.5);
        c=calc(50,back,lay);
      }while(f==='conv'?(c.conv>67||back<7):f==='low'?false:(c.conv<72.5||back<7.5||(back-1)/lay<0.82));
      const matched=f==='thin'?matchedThin():matchedOk();
      const lines=f==='conv'?['The bookie price is too far under the lay price. The calculator shows '+c.conv+'% after commission, and it needs 70% or more.','Quick check: '+$c(lay)+' × 0.8 + 1 = '+$c(lay*0.8+1)+', so the bookie needs to be at least that.']
        :f==='low'?['The lay price is '+$c(lay)+'. For a bonus bet you want a lay price between $7 and $15. You don’t get your stake back on a bonus bet, so short prices waste most of it.']
        :f==='thin'?['Only '+$m(matched)+' is matched. You need $10,000 or more, or your lay may not get matched.']
        :['The lay price is between $7 and $15, more than $10,000 is matched, and the calculator shows '+c.conv+'% after commission.','Next: bonus bet on at the bookie first, wait until it is accepted, then lay.'];
      return {title:'A $50 bonus bet to turn into cash',facts:[['Bookie price',$c(back)],['Betfair lay price (pink)',$c(lay)],['Matched on Betfair',$m(matched)]],ok:!f,lines};
    }
  };
  // Eight questions: one of each kind plus a second money back, half good and half bad, in any order
  function makeBets(){
    const kinds=['moneyback','moneyback','stake','second','freehit','boost','nonpromo','bonus'];
    const bad=shuffle([true,true,true,true,false,false,false,false]);
    return shuffle(kinds.map((k,i)=>({kind:k,...MAKERS[k](bad[i])})));
  }

  // ── Game 2: use the calculator ─────────────────────────────
  // want: 'go' passes and the money is there, 'short' passes but Betfair can't cover it, 'fail' doesn't pass
  function makeCalcRound(want){
    for(;;){
      const bonus=pick([25,50,50,100]),lay=step(rnd(8,14),0.2);
      const back=step(lay*(want==='fail'?rnd(0.70,0.79):rnd(0.94,1.0)),0.5);
      const c=calc(bonus,back,lay);
      if(back<7||(want==='fail'?c.conv>67:c.conv<72))continue;
      const balance=want==='short'?step(c.liability*rnd(0.45,0.75),10):step(c.liability*rnd(1.15,1.6)+20,10);
      return {want,bonus,back,lay,blue:step(lay-pick([0.2,0.4,0.6]),0.2),balance,matched:matchedOk(),horse:pick(NAMES),book:pick(BOOKS),...c};
    }
  }
  const makeCalcRounds=()=>shuffle(['go','go','short','fail']).map(makeCalcRound);

  // ── Screen ─────────────────────────────────────────────────
  function h(tag,css,text){const e=document.createElement(tag);if(css)e.style.cssText=css;if(text!=null)e.textContent=text;return e;}
  function btn(label,onclick,primary){
    const b=h('button','font:inherit;cursor:pointer;padding:12px 14px;border-radius:8px;text-align:left;width:100%;border:1px solid var(--bdr);background:'+(primary?'var(--acc)':'var(--surf2)')+';color:'+(primary?'var(--on)':'var(--tx)'),label);
    b.type='button';b.addEventListener('click',onclick);return b;
  }
  const card=()=>h('div','background:var(--surf);border:1px solid var(--bdr);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:10px');
  const note=(text,color)=>h('div','font-size:14px;line-height:1.55;color:'+(color||'var(--tx2)'),text);
  const head=(text,color)=>h('h2','margin:0;font-size:16px;line-height:1.35;font-weight:700;color:'+(color||'var(--tx)'),text);
  function table(rows){
    const d=h('dl','margin:0;display:grid;grid-template-columns:1fr auto;gap:8px 14px;font-size:14px');
    rows.forEach(([a,b])=>d.append(h('dt','color:var(--tx3)',a),h('dd','margin:0;text-align:right;font-weight:700',b)));
    return d;
  }
  let root,body,back,name;
  function close(){
    if(!root)return;
    root.remove();root=null;document.body.style.overflow='';document.removeEventListener('keydown',onKey);
    if(back&&back.isConnected)back.focus({preventScroll:true});
  }
  function onKey(e){
    if(e.key==='Escape')return close();
    if(e.key!=='Tab')return; // keep the keyboard inside the game
    const f=[...root.querySelectorAll('button,input')],first=f[0],last=f[f.length-1],on=document.activeElement;
    if(e.shiftKey&&(on===first||!root.contains(on))){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&(on===last||!root.contains(on))){e.preventDefault();first.focus();}
  }
  function open(title){
    const from=root?back:document.activeElement;
    close();back=from;name=title;
    root=h('div','position:fixed;inset:0;z-index:9000;background:var(--bg);overflow-y:auto;-webkit-overflow-scrolling:touch');
    root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label',title);
    const top=h('div','position:sticky;top:0;z-index:1;background:var(--bg);border-bottom:1px solid var(--bdr);display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 16px;padding-top:max(12px,env(safe-area-inset-top))');
    top.append(h('div','font-weight:700;font-size:14px',title));
    const x=btn('Close',close);x.style.width='auto';top.append(x);
    body=h('div','max-width:560px;margin:0 auto;padding:16px;padding-bottom:max(16px,env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:12px');
    root.append(top,body);document.body.append(root);document.body.style.overflow='hidden';
    document.addEventListener('keydown',onKey);
  }
  // Every new screen starts at the top, and a screen reader reads its heading
  function screen(...els){
    body.replaceChildren(...els);root.scrollTop=0;
    const t=body.querySelector('h2');if(t){t.tabIndex=-1;t.style.outline='none';t.focus({preventScroll:true});}
  }
  const progress=(i,n,score)=>{const p=h('div','display:flex;justify-content:space-between;font-size:13px;color:var(--tx3)');p.append(h('span','','Question '+(i+1)+' of '+n),h('span','','Score '+score));return p;};
  function finish(key,score,max,lines,again){
    let best=0;try{best=parseInt(localStorage.getItem(key)||'0',10)||0;}catch(e){}
    const p=max?Math.round(score/max*100):0;
    try{if(p>best)localStorage.setItem(key,String(p));}catch(e){}
    const c=card();
    c.append(head('You scored '+score+' of '+max+' ('+p+'%)'));
    if(best)c.append(note(p>best?'That beats your best, which was '+best+'%.':'Your best so far is '+best+'%.'));
    lines.forEach(l=>c.append(note(l)));
    c.append(note('These prices are made up. If you’re ever unsure about a real bet, ask your coach before you place it.','var(--tx3)'));
    c.append(btn('Play again',again,true),btn('Close',close));
    screen(c);
  }

  // ── Playing game 1 ─────────────────────────────────────────
  const LABEL={moneyback:'money back 2nd or 3rd',stake:'how much to bet',second:'money back 2nd only',freehit:'sport free hits',boost:'boosts',nonpromo:'non-promo bets',bonus:'bonus bets'};
  function startValid(){
    open('Practice: is this bet valid?');
    const c=card();
    c.append(head('Would you place it?'));
    c.append(note('You’ll see eight bets. Check each one against the rules, then say whether you’d place it or skip it. You’re judging the price, not picking winners.'));
    c.append(note('Have your phone’s calculator ready. For most bets: bookie price ÷ Betfair lay price should be 0.95 or more.'));
    c.append(btn('Start',()=>{const g={i:0,score:0,qs:makeBets(),missed:[]};validQ(g);},true));
    screen(c);
  }
  function validQ(g){
    const q=g.qs[g.i],c=card();
    c.append(progress(g.i,g.qs.length,g.score),head(q.title),table(q.facts));
    const answer=yes=>{
      const right=yes===q.ok;if(right)g.score++;else g.missed.push(LABEL[q.kind]);
      const a=card();
      a.append(progress(g.i,g.qs.length,g.score));
      a.append(head((right?'✓ Right. ':'✗ Not this time. ')+(q.ok?'This one is good to place.':'Skip this one.'),right?'var(--up)':'var(--down)'));
      q.lines.forEach(l=>a.append(note(l)));
      a.append(table(q.facts));
      const lastQ=g.i===g.qs.length-1;
      a.append(btn(lastQ?'See your score':'Next bet',()=>{
        g.i++;
        if(!lastQ)return validQ(g);
        const miss=[...new Set(g.missed)];
        finish('mb_game_valid_best',g.score,g.qs.length,[miss.length?'Worth another look: '+miss.join(', ')+'.':'No mistakes. That’s the check to do on every real bet.'],startValid);
      },true));
      screen(a);
    };
    c.append(btn('Place it',()=>answer(true)),btn('Skip it',()=>answer(false)));
    screen(c);
  }

  // ── Playing game 2 ─────────────────────────────────────────
  function startCalc(){
    open('Practice: use the calculator');
    const c=card();
    c.append(head('Work out the lay'));
    c.append(note('You have a bonus bet to turn into cash. Put the right numbers in the calculator, then read what it tells you. It works just like the one on your Bonuses tab.'));
    c.append(note('There are four horses. You get a point for each thing you get right first time.'));
    c.append(btn('Start',()=>calcQ({i:0,score:0,max:0,qs:makeCalcRounds(),miss:{}}),true));
    screen(c);
  }
  const scene=q=>table([['Bonus bet',$m(q.bonus)],[q.book+' price',$c(q.back)],['Betfair, blue',$c(q.blue)],['Betfair, pink',$c(q.lay)],['Matched on Betfair',$m(q.matched)],['Money in your Betfair',$m(q.balance)]]);
  function results(c){
    const pass=c.conv>=70,box=h('div','display:grid;grid-template-columns:1fr 1fr;gap:8px');
    [['Lay stake',$c(c.stake)],['Liability',$c(c.liability)],['Locked return',$c(c.locked)],['Conversion',c.conv.toFixed(1)+'%']].forEach(([a,b],i)=>{
      const d=h('div','border:1px solid var(--bdr);border-radius:8px;padding:10px');
      d.append(h('div','font-size:12px;color:var(--tx3)',a),h('div','font-size:18px;font-weight:800;color:'+(i===3?(pass?'var(--up)':'var(--down)'):'var(--tx)'),b));box.append(d);
    });
    return box;
  }
  function calcQ(g){
    const q=g.qs[g.i],c=card();let tries=0;
    c.append(progress(g.i,g.qs.length,g.score),head(q.horse),scene(q));
    const k=card();k.append(note('Fill in the calculator with these numbers.'));
    const inputs=[['Bonus ($)','bonus'],['Back odds','back'],['Lay odds','lay']].map(([label,key])=>{
      const l=h('label','display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:14px;color:var(--tx2)',label);
      const i=h('input','font-family:inherit;font-size:16px;width:130px;padding:10px;border-radius:8px;border:1px solid var(--bdr);background:var(--inp,var(--bg));color:var(--tx)');
      i.type='number';i.step='0.01';i.min='0';i.inputMode='decimal';i.dataset.k=key;l.append(i);k.append(l);
      i.addEventListener('keydown',e=>{if(e.key==='Enter')check();});
      return i;
    });
    const out=h('div'),msg=note('','var(--down)');msg.setAttribute('role','alert');msg.style.display='none';
    const vals=()=>Object.fromEntries(inputs.map(i=>[i.dataset.k,parseFloat(i.value)]));
    k.addEventListener('input',()=>{const v=vals();out.replaceChildren(...(v.bonus>0&&v.back>1&&v.lay>1?[results(calc(v.bonus,v.back,v.lay))]:[]));msg.style.display='none';});
    const say=t=>{msg.textContent=t;msg.style.display='';};
    function check(){
      const v=vals(),bad=inputs.find(i=>v[i.dataset.k]!==q[i.dataset.k]);
      if(inputs.some(i=>!(v[i.dataset.k]>0)))return say('Fill in all three boxes first.');
      if(bad){
        tries++;bad.focus();
        const key=bad.dataset.k;
        return say(key==='bonus'?'Check the bonus box. It should be the size of the bonus bet.'
          :key==='back'?(v.back===q.lay||v.back===q.blue?'That’s a Betfair price. Back odds is the price at the bookie, where the bonus bet goes on.':'Check the back odds. Use the price at the bookie, '+q.book+'.')
          :v.lay===q.blue?'That’s the blue price. You’re laying, so use the pink one.':'Check the lay odds. Use the pink price on Betfair.');
      }
      g.max++;if(!tries)g.score++;else g.miss.box=1;
      calcPass(g,q);
    }
    k.append(out,msg,btn('Done, what does it say?',check,true));
    screen(c,k);
  }
  // A question under the calculator's answer. opts: [label, right?]. Moves on through next(right).
  function ask(g,q,title,opts,why,missKey,next){
    const c=card();
    c.append(progress(g.i,g.qs.length,g.score),head(title),results(q));
    shuffle(opts).forEach(([label,right])=>c.append(btn(label,()=>{
      g.max++;if(right)g.score++;else g.miss[missKey]=1;
      const a=card();
      a.append(progress(g.i,g.qs.length,g.score),head(right?'✓ Right':'✗ Not quite',right?'var(--up)':'var(--down)'));
      why.forEach(l=>a.append(note(l)));
      a.append(btn(next.label,next.go,true));
      screen(a);
    })));
    const s=card();s.append(scene(q));
    screen(c,s);
  }
  function calcNext(g){
    const last=g.i===g.qs.length-1;
    return {label:last?'See your score':'Next horse',go:()=>{
      g.i++;if(!last)return calcQ(g);
      const w=[g.miss.box&&'which number goes in which box',g.miss.pass&&'when to skip a horse',g.miss.stake&&'what to type into Betfair',g.miss.money&&'checking you can cover the liability'].filter(Boolean);
      finish('mb_game_calc_best',g.score,g.max,[w.length?'Worth another look: '+w.join(', ')+'.':'No mistakes. You’re reading the calculator the way you should on a real race.'],startCalc);
    }};
  }
  function calcPass(g,q){
    const fail=q.want==='fail';
    ask(g,q,'Would you use this horse?',[['Yes, it passes',!fail],['No, find another horse',fail]],
      fail?['The conversion is '+q.conv.toFixed(1)+'%, and it needs 70% or more. '+q.book+'’s price is too far under the lay price, so find another horse.']
        :['The conversion is '+q.conv.toFixed(1)+'%. Anything from 70% up is a pass.'],
      'pass',fail?calcNext(g):{label:'Next',go:()=>calcStake(g,q)});
  }
  function calcStake(g,q){
    ask(g,q,'What do you type into Betfair as the stake?',[[$c(q.stake),true],[$c(q.liability),false],[$c(q.locked),false],[$c(q.bonus),false]],
      ['Type the lay stake, '+$c(q.stake)+'. The liability, '+$c(q.liability)+', is what Betfair holds from your balance in case the horse wins. You don’t type that in.'],
      'stake',{label:'Next',go:()=>calcMoney(g,q)});
  }
  function calcMoney(g,q){
    const short=q.want==='short';
    ask(g,q,'Is there enough money in your Betfair?',[['Yes, go ahead',!short],['No, not for this one',short]],
      short?['You need '+$c(q.liability)+' for the liability and you have '+$m(q.balance)+'. Split the bonus into smaller bets, or add money to Betfair first.']
        :['The liability is '+$c(q.liability)+' and you have '+$m(q.balance)+', so it’s covered.','Next: put the bonus bet on at '+q.book+' first and wait until it’s accepted. Only then lay it on Betfair.'],
      'money',calcNext(g));
  }

  window.startValidGame=startValid;
  window.startCalcGame=startCalc;
  window.__learnGamesTest={MAKERS,makeBets,makeCalcRounds,calc};
})();
