// Free accounts only (app_metadata.plan === 'free', which only the server can set).
// All course wording, bookies and amounts come from the free_course table, not from this file.
(function(){
  let C=null,step=0;
  const money=v=>(v<0?'-$':'$')+Math.abs(v).toFixed(2);
  const r2=v=>Math.round(v*100)/100;
  const all=()=>ls(K.adj,[]).filter(a=>a.source==='free-course');
  const entries=()=>all().filter(a=>a.delta);
  const moves=()=>all().filter(a=>a.move);
  const addRecord=rec=>{const adj=ls(K.adj,[]);adj.push({id:uid(),source:'free-course',date:today(),createdAt:new Date().toISOString(),...rec});ss(K.adj,adj);};
  const dropRecord=id=>ss(K.adj,ls(K.adj,[]).filter(a=>a.id!==id));
  const done=id=>entries().some(a=>a.step===id);

  const CSS=`.fc-wrap{max-width:720px;margin:0 auto}
.fc-profit{border-top:2px solid var(--red);border-bottom:1px solid var(--bdr);text-align:center;padding:24px 8px}
.fc-profit b{display:block;font-family:'Unbounded',sans-serif;font-weight:500;font-size:42px;margin-top:8px}
.fc-steps{display:flex;gap:4px;margin:18px 0}.fc-steps i{flex:1;height:5px;background:var(--bdr);cursor:pointer}.fc-steps i.on{background:var(--ev)}
.fc-h{font-size:18px;font-weight:700;margin-bottom:10px}.fc-p{line-height:1.7;color:var(--tx2);margin-bottom:10px}
.fc-wrap ol{margin:0 0 14px 18px;line-height:1.8;color:var(--tx2)}
.fc-warn{border-left:3px solid var(--warn);padding:8px 12px;font-size:12px;color:var(--tx2);margin:12px 0;line-height:1.6}
.fc-calc{border:1px solid var(--bdr);padding:16px;margin:14px 0}
.fc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.fc-out{margin-top:14px;font-size:13px;line-height:1.8}.fc-out b{font-family:'Unbounded',sans-serif;font-weight:500}
.fc-small{font-size:11px;color:var(--tx5);margin-top:10px;line-height:1.6}
.fc-up{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border:1px solid var(--bdr);border-left:3px solid var(--red);padding:12px 14px;margin:18px 0;font-size:13px}
.fc-nav{display:flex;justify-content:space-between;margin:18px 0}
.fc-log div{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--bdr2);font-size:12px}
.fc-list{list-style:none;margin:0 0 14px;padding:0}.fc-list li{display:flex;gap:10px;align-items:center;padding:9px 0;border-bottom:1px solid var(--bdr2);font-size:13px;color:var(--tx)}.fc-list li i,.fx-gets i{width:22px;height:22px;flex:none;border-radius:50%!important;background:center/13px no-repeat url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 14 14' fill='none' stroke='%23fff' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 7.500l2.700 2.700L11 4.500'/%3E%3C/svg%3E") #22b866}.fc-list li div{line-height:1.5;color:var(--tx2)}.fc-list li b{color:var(--tx)}#fc-modal .modal-box{max-height:90vh;overflow-y:auto}
.fx-hero{text-align:center;padding:38px 8px 30px;border-top:2px solid var(--red);border-bottom:1px solid var(--bdr)}
.fx-kicker{font-size:10px;letter-spacing:.26em;text-transform:uppercase;color:var(--tx4)}
.fx-num{font-family:'Unbounded',sans-serif;font-weight:500;font-size:clamp(52px,16vw,96px);letter-spacing:-.045em;color:var(--up);margin:10px 0 6px}
.fx-title{font-family:'Unbounded',sans-serif;font-weight:500;font-size:clamp(21px,5.6vw,32px);letter-spacing:-.025em;line-height:1.25;margin:0 0 12px}
.fx-sec{margin:38px 0}.fx-sec>.fx-kicker{margin-bottom:14px;display:block}
.fx-path div{display:flex;gap:14px;align-items:center;padding:13px 0;border-bottom:1px solid var(--bdr2);font-size:14px}
.fx-path i{font-style:normal;width:26px;height:26px;display:flex;align-items:center;justify-content:center;border:1px solid var(--bdr);font-size:12px;flex:none}
.fx-path .done i{border-color:var(--up);color:var(--up)}.fx-path .next{border-left:3px solid var(--red);padding-left:12px;font-weight:700}.fx-path .lock{color:var(--tx5)}
.fx-gets div{display:flex;gap:12px;padding:12px 0;border-bottom:1px solid var(--bdr2);line-height:1.55;color:var(--tx2)}.fx-gets b{color:var(--tx)}
.fx-call{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:1px;background:var(--bdr)}.fx-call div{background:var(--bg);padding:16px;font-size:13px;line-height:1.6;color:var(--tx3)}.fx-call b{display:block;font-family:'Unbounded',sans-serif;font-weight:500;color:var(--tx);margin-bottom:6px}
.fx-faq details{border-bottom:1px solid var(--bdr2);padding:13px 0}.fx-faq summary{cursor:pointer;font-weight:700;font-size:14px}.fx-faq p{margin-top:8px;line-height:1.65;color:var(--tx3);font-size:13px}
.fx-btn{display:block;width:100%;max-width:420px;margin:20px auto 8px;background:var(--acc);color:var(--on);border:0;padding:18px;font-family:'Unbounded',sans-serif;font-size:15px;cursor:pointer}
.fx-note{font-size:12px;color:var(--tx4);text-align:center;line-height:1.6}
.fx-bar{position:sticky;bottom:0;z-index:50;background:var(--surf);border-top:1px solid var(--bdr);padding:10px 12px calc(10px + env(safe-area-inset-bottom));margin:0 -14px;display:flex;gap:12px;align-items:center;justify-content:space-between;font-size:12px}
.fx-bar button{background:var(--acc);color:var(--on);border:0;padding:12px 18px;font-weight:700;cursor:pointer;white-space:nowrap;font-family:inherit}
.fc-wrap ol.fc-do{list-style:none;margin:6px 0 16px;padding:0}
.fc-do li{display:flex;gap:12px;align-items:flex-start;padding:13px 0;border-bottom:1px solid var(--bdr2);cursor:pointer;line-height:1.55}
.fc-do li:before{content:'';width:22px;height:22px;border:1px solid var(--tx5);flex:none;display:flex;align-items:center;justify-content:center;font-size:13px}
.fc-do li.on{color:var(--tx5)}.fc-do li.on b{color:var(--tx4)}.fc-do li.on:before{content:'\\2713';border-color:var(--up);color:var(--up)}
.fc-count{font-size:11px;color:var(--tx4);margin-top:4px}
.fc-why{font-size:13px;color:var(--tx2);margin-top:10px;line-height:1.6}
.fc-win{border:1px solid var(--bdr);border-top:2px solid var(--up);text-align:center;padding:24px 14px;margin:14px 0}
.fc-win b{display:block;font-family:'Unbounded',sans-serif;font-weight:500;font-size:44px;color:var(--up);margin:6px 0 8px}
.fc-theme{display:flex;justify-content:flex-end;margin-bottom:10px}
.fc-orders summary{cursor:pointer;padding:8px 0 2px;color:var(--tx2);font-size:13px}.fc-orders summary::marker{color:var(--red);font-size:17px}.fc-orders summary::-webkit-details-marker{color:var(--red);font-size:17px}
.fc-orders{border:1px solid var(--bdr);border-top:3px solid var(--up);padding:14px}.fc-orders.bad{border-top-color:var(--warn)}
.fc-orders>b{font-size:16px}.fc-wrap .fc-orders ol{margin:10px 0 0 20px;font-size:15px;line-height:2}
.nav-tab.locked{opacity:.45}.nav-tab.locked::after{content:' \\1F512';font-size:9px}`;

  // books: {a:{name,deposit}, b:{name,deposit}}. 'a' takes the favourite in the deposit pair.
  const books=()=>({[C.books.a.name]:C.books.a.deposit,[C.books.b.name]:C.books.b.deposit});
  function balances(){
    const bal=books();
    entries().forEach(e=>Object.entries(e.delta).forEach(([k,v])=>bal[k]+=v));
    moves().forEach(m=>{if(m.move.from)bal[m.move.from]-=m.move.amount;bal[m.move.to]+=m.move.amount;});
    Object.keys(bal).forEach(k=>bal[k]=r2(bal[k]));
    return bal;
  }
  const where=bal=>`<div class="flex" style="gap:26px;margin:8px 0 4px;flex-wrap:wrap">${Object.entries(bal).map(([k,v])=>`<div><div class="stat-lbl">${k}</div><div style="font-size:20px;font-weight:700">${money(v)}</div></div>`).join('')}</div>`;
  function getTo(target,need,bal){
    const other=Object.keys(bal).find(k=>k!==target);
    const short=Math.ceil(need-bal[target]);
    if(short<=0)return `<div class="g">You're set: ${target} already has enough for the ${money(need)} bet.</div>`;
    const fromOther=Math.max(0,Math.min(short,Math.floor(bal[other]))),fromBank=short-fromOther;
    let out=`<div class="fc-p">The next bet needs about <b>${money(need)}</b> of cash at ${target}. You are <b>${money(short)}</b> short.</div><ol>`;
    if(fromOther>0)out+=`<li>Withdraw <b>${money(fromOther)}</b> from ${other}.</li><li>Once it lands in your bank, deposit it into ${target}.</li>`;
    if(fromBank>0)out+=`<li>Add <b>${money(fromBank)}</b> from your bank into ${target}.</li>`;
    out+='</ol><div class="flex gap-2 fw">';
    if(fromOther>0)out+=`<button class="btn btn-s btn-sm" onclick="fcMoved('${other}','${target}',${fromOther})">I've moved the ${money(fromOther)}</button>`;
    if(fromBank>0)out+=`<button class="btn btn-s btn-sm" onclick="fcMoved('','${target}',${fromBank})">I've added the ${money(fromBank)}</button>`;
    return out+'</div>';
  }
  function moneyPanel(s){
    const bal=balances(),first=C.steps.find(x=>x.calc&&x.calc.kind==='cash');
    const box=inner=>`<div class="fc-calc"><div class="slabel">Where your money is</div>${inner}${moves().length?'<div class="fc-small"><a style="cursor:pointer" onclick="fcUndoMove()">Undo last money move</a></div>':''}</div>`;
    if(s.calc&&s.calc.kind==='cash')return done(s.id)?box(where(bal)+'<div class="fc-p">Those bets are settled. Wait for your bonus bets to show up, then go to the next section.</div>'):'';
    if(s.calc&&s.calc.kind==='bonus'){
      if(!done(first.id))return box('<div class="fc-p">Log the result of your first two bets, and this will tell you what to move.</div>');
      if(done(s.id))return box(where(bal)+'<div class="fc-p">This one is done. Go to the next section.</div>');
      return box(where(bal)+getTo(s.calc.labelB,s.calc.need,bal));
    }
    if(s.finish&&entries().length){
      const mine=Object.values(books()).reduce((a,b)=>a+b,0)+moves().filter(m=>!m.move.from).reduce((a,m)=>a+m.move.amount,0);
      const total=Object.values(bal).reduce((a,b)=>a+b,0);
      return box(where(bal)+`<ol>${Object.entries(bal).filter(([,v])=>v>0).map(([k,v])=>`<li>Withdraw <b>${money(v)}</b> from ${k}.</li>`).join('')}</ol><div class="fc-p">That is ${money(total)} back for ${money(mine)} of your own money: <b>${money(total-mine)}</b> profit.</div>`);
    }
    return '';
  }
  function turnBars(){
    return '<div class="fc-calc"><div class="slabel">Turnover</div>'+Object.entries(books()).map(([bk,need])=>{
      const have=entries().reduce((t,e)=>t+((e.turnover&&e.turnover[bk])||0),0),left=need-have;
      return `<div class="flex" style="justify-content:space-between;font-size:12px;margin-top:8px"><span>${bk}</span><span>${money(have)} of ${money(need)} · ${left>0.005?money(left)+' to go':'done'}</span></div><div style="height:5px;background:var(--bdr)"><div style="height:100%;width:${Math.min(100,have/need*100)}%;background:${left>0.005?'var(--ev)':'var(--up)'}"></div></div>`;
    }).join('')+'<div class="fc-small">Counts only the bets you log here, at the exact stakes shown.</div></div>';
  }
  function calcHtml(c){
    const cash=c.kind==='cash';
    const field=(cls,team,book,hint)=>`<div class="fg"><label class="lbl">Team ${team} price on ${book}</label><input class="${cls}" type="number" inputmode="decimal" step="0.01" placeholder="${hint}" oninput="fcCalc()"></div>`;
    const first=cash?field('fc-oa','A',c.labelA,c.hintA):field('fc-ob','A',c.labelB,c.hintB);
    const second=cash?field('fc-ob','B',c.labelB,c.hintB):field('fc-oa','B',c.labelA,c.hintA);
    return `<div class="fc-calc fc-live"><div class="slabel">${cash?'Type the two prices':'Type the two prices for your bonus bet'}</div><div class="fc-grid">
      <input class="fc-s" type="hidden" value="${c.stake}">${first}${second}
    </div><div class="fc-out">Team A is the one more likely to win (the lower price).</div></div>`;
  }
  let pending=null;
  const priceKey=()=>'mb_fc_prices_'+(_syncUser?_syncUser.id:'');
  const prices=()=>{try{return JSON.parse(localStorage.getItem(priceKey())||'{}');}catch(e){return{};}};
  // The prices are kept, so they are still there when the match has finished
  function restorePrices(el,st){
    const saved=st.calc&&prices()[st.id];if(!saved)return;
    el.querySelector('.fc-oa').value=saved[0];el.querySelector('.fc-ob').value=saved[1];window.fcCalc();
  }
  window.fcCalc=function(){
    const st=C.steps[step],c=st.calc,box=document.querySelector('#tab-course .fc-live'),out=box.querySelector('.fc-out');
    const s=+box.querySelector('.fc-s').value,oa=+box.querySelector('.fc-oa').value,ob=+box.querySelector('.fc-ob').value;
    pending=null;
    if(!(oa>1&&ob>1)){out.textContent='Type both prices you can see right now.';return;}
    const all=prices();all[st.id]=[oa,ob];try{localStorage.setItem(priceKey(),JSON.stringify(all));}catch(e){}
    const bonus=c.kind==='bonus';
    // The first pair always bets the whole of the second deposit; a bonus pair balances the two results
    const hedge=bonus?r2(s*(oa-1)/ob):C.books.b.deposit;
    const ifA=r2((bonus?s*(oa-1):s*oa-s)-hedge),ifB=r2(hedge*(ob-1)-(bonus?0:s));
    const worst=Math.min(ifA,ifB);
    const good=bonus?worst/s>=0.5:-worst/(s+hedge)<=0.065;
    // Both sides paying this much means a mistyped price, usually 15.2 for 1.52
    if(bonus?worst/s>0.95:worst/(s+hedge)>0.05){
      out.innerHTML=`<div class="fc-orders bad"><b>\u2717 Check those prices</b><div class="fc-small">They look too good to be true. Did a decimal point go missing or land in the wrong spot, like 15.2 instead of 1.52?</div></div>`;
      return;
    }
    const have=bonus&&entries().length?balances()[c.labelB]:null;
    pending={bonus,c,s,hedge,ifA,ifB,oa,ob};
    // which maths side each on-screen team is
    const sideA=bonus?'b':'a',sideB=bonus?'a':'b';
    const won=`<div class="fc-small" style="margin:14px 0 6px">When the match has finished, tap who won:</div><div class="flex gap-2 fw"><button class="btn btn-s btn-sm" onclick="fcLog('${sideA}')">Team A won</button><button class="btn btn-s btn-sm" onclick="fcLog('${sideB}')">Team B won</button></div>`;
    if(!good){
      out.innerHTML=`<div class="fc-orders bad"><b>\u2717 Try a different match</b><div class="fc-small">${c.tip}</div><details class="fc-small"><summary>I already placed these bets</summary>${won}</details></div>`;
      return;
    }
    const move=have!==null&&hedge>have?`<div class="fc-warn">Put ${money(Math.ceil(hedge-have))} more into ${c.labelB} <b>before placing either bet</b>.</div>`:'';
    out.innerHTML=`<div class="fc-orders"><b>\u2713 Good to go</b>${move}<ol>
      <li>In <b>${c.labelA}</b>, bet <b>${money(s)}</b>${bonus?' <b>bonus bet</b>':''} on <b>Team ${bonus?'B':'A'}</b></li>
      <li>Check it went through</li>
      <li>In <b>${c.labelB}</b>, bet <b>${money(hedge)}</b> on <b>Team ${bonus?'A':'B'}</b></li></ol>${won}</div>`;
  };
  window.fcLog=function(side){
    if(!pending||!_syncUser)return;
    const {bonus,c,s,hedge,ifA,ifB,oa,ob}=pending,st=C.steps[step];
    const delta={[c.labelA]:r2(side==='a'?s*(oa-1):(bonus?0:-s)),[c.labelB]:r2(side==='b'?hedge*(ob-1):-hedge)};
    const who='team '+((side==='a')!==bonus?'A':'B');
    addRecord({amount:side==='a'?ifA:ifB,step:st.id,delta,turnover:bonus?null:{[c.labelA]:s,[c.labelB]:hedge},note:`${st.title} (${who} won)`});
    toast('Logged','ok');render();
  };
  window.fcMoved=(from,to,amount)=>{addRecord({amount:0,move:{from:from||null,to,amount},note:'Moved money to '+to});toast('Balances updated','ok');render();};
  window.fcUndoMove=()=>{const m=moves();if(m.length){dropRecord(m[m.length-1].id);render();}};
  window.fcUndo=id=>{dropRecord(id);render();};
  window.fcGo=i=>{step=Math.max(0,Math.min(C.steps.length-1,i));render();window.scrollTo(0,0);};
  window.fcPremium=()=>document.getElementById('fc-modal').classList.add('open');
  window.fcContact=()=>{const u=C&&C.cta.url;if(u&&/^https:\/\//.test(u))window.open(u,'_blank','noopener');else toast(C?C.cta.message:'Booking opens soon.','info');};

  // The last page. All wording comes from the course content (s.page); the figures are the person's own.
  function finishHtml(s,total,list){
    const P=s.page,bets=list.filter(a=>a.delta).length,won=total>0&&done(C.steps.filter(x=>x.calc).slice(-1)[0].id);
    const btn=`<button class="fx-btn" onclick="fcContact()">${P.button}</button><div class="fx-note">${P.under}</div>`;
    return `<div class="fc-wrap">${themeSwitch()}
      <div class="fc-steps">${C.steps.map((_,i)=>`<i class="on" onclick="fcGo(${i})"></i>`).join('')}</div>
      <div class="fx-hero">
        <div class="fx-kicker">${won?P.kicker:'Your profit so far'}</div>
        <div class="fx-num ${total<0?'r':''}">${money(total)}</div>
        <div class="fx-title">${won?P.title:P.notYet}</div>
        ${won?`<div class="fc-p">${P.lead.replace('{bets}',bets)}</div>${btn}`:''}
      </div>
      ${moneyPanel(s)}
      <div class="fx-sec"><span class="fx-kicker">${P.pathTitle}</span><div class="fx-path">${P.path.map(x=>`<div class="${x.state}"><i>${x.state==='done'?'✓':x.state==='next'?'→':'🔒'}</i><span>${x.text}</span></div>`).join('')}</div></div>
      <div class="fx-sec"><div class="fx-title">${P.turnTitle}</div><div class="fc-p">${P.turn}</div><div class="fx-gets">${P.gets.map(g=>`<div><i></i><span>${g}</span></div>`).join('')}</div></div>
      <div class="fx-sec"><span class="fx-kicker">${P.callTitle}</span><div class="fx-call">${P.call.map((c,i)=>`<div><b>0${i+1}</b>${c}</div>`).join('')}</div></div>
      <div class="fx-sec fx-faq"><span class="fx-kicker">${P.faqTitle}</span>${P.faq.map(f=>`<details><summary>${f.q}</summary><p>${f.a}</p></details>`).join('')}</div>
      <div class="fx-sec" style="text-align:center"><div class="fx-title">${P.closeTitle}</div><div class="fc-p">${P.close}</div>${btn}</div>
      <div class="fc-small">${P.legal}</div>
      <div class="fc-nav"><button class="btn btn-s" onclick="fcGo(${step-1})">Back</button></div>
      <div class="slabel">Your logged results</div>
      <div class="fc-log">${list.length?list.map(a=>`<div><span>${a.note}</span><b class="${a.amount<0?'r':'g'}">${money(a.amount)}</b></div>`).join(''):'<div><span>Nothing yet</span></div>'}</div>
      <div class="fx-bar"><span>${P.bar}</span><button onclick="fcContact()">${P.button}</button></div>
    </div>`;
  }

  const tickKey=()=>'mb_fc_ticks_'+(_syncUser?_syncUser.id:'');
  const ticks=()=>{try{return JSON.parse(localStorage.getItem(tickKey())||'{}');}catch(e){return{};}};
  function wireTicks(el,id){
    const items=[...el.querySelectorAll('.fc-do li')];if(!items.length)return;
    const saved=ticks()[id]||[];
    const count=document.createElement('div');count.className='fc-count';
    items[0].parentElement.before(count);
    const show=()=>{count.textContent=items.filter(li=>li.classList.contains('on')).length+' of '+items.length+' ticked';};
    items.forEach((li,i)=>{
      li.innerHTML='<span>'+li.innerHTML+'</span>';
      if(saved.includes(i))li.classList.add('on');
      li.onclick=()=>{li.classList.toggle('on');const all=ticks();all[id]=items.map((x,j)=>x.classList.contains('on')?j:null).filter(j=>j!==null);try{localStorage.setItem(tickKey(),JSON.stringify(all));}catch(e){}show();};
    });
    show();
  }
  // A loss right after the first pair is expected, so say so instead of just showing red
  function expectedLoss(total){
    const first=C.steps.find(x=>x.calc&&x.calc.kind==='cash');
    const anyBonus=C.steps.some(x=>x.calc&&x.calc.kind==='bonus'&&done(x.id));
    return total<0&&first&&first.expected&&done(first.id)&&!anyBonus?first.expected:'';
  }
  // Celebrate a bonus that has just paid
  function winCard(st){
    if(!st.calc||st.calc.kind!=='bonus')return '';
    const e=entries().filter(a=>a.step===st.id).pop();
    return e&&e.amount>0?`<div class="fc-win"><span class="slabel">That bonus just paid</span><b>+${money(e.amount)}</b><div class="fc-p" style="margin:0">${st.win||''}</div></div>`:'';
  }
  const themeSwitch=()=>`<div class="fc-theme"><button class="btn btn-s btn-xs" onclick="fcTheme()">${document.body.classList.contains('light')?'Dark mode':'Light mode'}</button></div>`;
  window.fcTheme=()=>{
    const light=!document.body.classList.contains('light');
    setTheme(light);
    document.querySelectorAll('#tab-course .fc-theme button').forEach(b=>b.textContent=light?'Dark mode':'Light mode');
  };
  function render(){
    const el=document.getElementById('tab-course');if(!el||!C)return;
    const list=entries(),total=list.reduce((t,a)=>t+a.amount,0),s=C.steps[step];
    if(s.finish&&s.page){el.innerHTML=finishHtml(s,total,list);return;}
    const body=s.body.replace('__RULE__',`<div class="fc-warn">${C.rule}</div>`).replace('__TURN__',turnBars());
    el.innerHTML=`<div class="fc-wrap">${themeSwitch()}
      <div class="fc-profit"><span class="slabel">Your profit so far</span><b class="${total<0?(expectedLoss(total)?'':'r'):'g'}">${money(total)}</b>${expectedLoss(total)?`<div class="fc-why">${expectedLoss(total)}</div>`:''}</div>
      <div class="fc-steps">${C.steps.map((_,i)=>`<i class="${i<=step?'on':''}" onclick="fcGo(${i})"></i>`).join('')}</div>
      <div class="slabel">Section ${step+1} of ${C.steps.length}</div><div class="fc-h">${s.title}</div>
      ${step===0?`<div class="fc-warn"><b>18+ only. Profit is not guaranteed.</b> Results vary, and a mistake or a losing bet can cost you money. Only use money you can afford to lose. Gambling Help Online is free, 24/7: 1800 858 858.</div>`:''}
      ${winCard(s)}${moneyPanel(s)}${body}${s.calc?calcHtml(s.calc):''}
      <div class="fc-up"><span>${s.sell}</span><button class="btn btn-p btn-sm" onclick="fcContact()">${C.cta.label}</button></div>
      <div class="fc-nav"><button class="btn btn-s" ${step?'':'style="visibility:hidden"'} onclick="fcGo(${step-1})">Back</button>${step<C.steps.length-1?`<button class="btn btn-p" onclick="fcGo(${step+1})">Next section</button>`:''}</div>
      <div class="slabel">Your logged results</div>
      <div class="fc-log">${list.length?list.map(a=>`<div><span>${a.note}</span><span><b class="${a.amount<0?'r':'g'}">${money(a.amount)}</b> <a onclick="fcUndo('${a.id}')" style="cursor:pointer;color:var(--tx5);margin-left:10px">undo</a></span></div>`).join(''):'<div><span>Nothing yet</span></div>'}</div>
      <div class="fc-small">18+ only. Gambling Help Online is free, 24/7: 1800 858 858.</div>
    </div>`;
    wireTicks(el,s.id);
    restorePrices(el,s);
  }

  function lock(){
    if(document.getElementById('tab-course'))return;
    document.head.insertAdjacentHTML('beforeend',`<style>${CSS}</style>`);
    const tabs=document.querySelector('.nav-tabs');
    tabs.querySelectorAll('.nav-tab').forEach(t=>t.classList.add('locked'));
    tabs.insertAdjacentHTML('afterbegin','<div class="nav-tab" data-free="course">Free course</div>');
    document.querySelector('.content').insertAdjacentHTML('afterbegin','<div class="tab-pane" id="tab-course"><div class="empty">Loading…</div></div>');
    tabs.addEventListener('click',e=>{const t=e.target.closest('.nav-tab');if(!t)return;e.stopPropagation();if(!t.dataset.free)window.fcPremium();},true);
    document.body.insertAdjacentHTML('beforeend','<div class="modal" id="fc-modal"><div class="modal-box"><h3>That was just the warm-up</h3><div class="fc-p">You\'ve used two offers. Premium shows you what comes next.</div><ul class="fc-list"><li><i></i><div><b>More offers, week after week</b>, and which are worth your time</div></li><li><i></i><div><b>Never guess your next move:</b> which bookie, which bet, in what order</div></li><li><i></i><div><b>Turn bonus bets into real cash</b> and keep more of each one</div></li><li><i></i><div><b>Watch your profit build</b>, tracked bet by bet</div></li><li><i></i><div><b>Stuck at 9pm?</b> The AI coach answers straight away</div></li><li><i></i><div><b>Real coaches in your corner:</b> onboarding call and Telegram group</div></li></ul><div class="fc-p">Your profit so far comes with you.</div><div class="flex gap-2"><button class="btn btn-p btn-sm" onclick="fcContact()">Book my call</button><button class="btn btn-s btn-sm" onclick="document.getElementById(\'fc-modal\').classList.remove(\'open\')">Not yet</button></div></div></div>');
  }
  function show(){
    document.querySelectorAll('.tab-pane').forEach(p=>p.classList.remove('active'));
    document.querySelectorAll('.nav-tab').forEach(t=>t.classList.remove('active'));
    document.getElementById('tab-course').classList.add('active');
    document.querySelector('.nav-tab[data-free]').classList.add('active');
  }
  window.startFreeCourse=async function(){
    lock();show();
    if(!C){
      const{data,error}=await supa.from('free_course').select('content').eq('id','main').single();
      if(error||!data){document.getElementById('tab-course').innerHTML='<div class="empty">The course could not load. Check your connection and reload.</div>';return;}
      C=data.content;
    }
    render();
  };
})();
