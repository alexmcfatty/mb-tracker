// ODDS TAB: compare every bookie's price, and find prices that beat a sharp benchmark ("Benchmark EV").
// Coaches only for now. Loaded by index.html the first time the tab is opened.
// It only reads odds. The one link to the tracker is "Log bet", which fills the Log Bet form and saves nothing.
//
// Every feed is turned into this one shape first (oddsFromArbifold below), so the feed can be swapped later:
// { at, delay, events:[{ id, home, away, start, markets:{ h2h|spreads|totals:[{ line, sides:[{ name, prices:{ book:{ p, at, max, link } } }] }] } }] }
// "sides" always holds every result of that market at that line, so the margin can be taken out.
(function(root){
const SHARP={pinnacle:'Pinnacle',betfair:'Betfair',kalshi:'Kalshi',polymarket:'Polymarket',novig:'Novig',matchbook:'Matchbook'};
const MARKETS={h2h:'Win',spreads:'Line',totals:'Total'};
const SPORTS=[['nba','NBA'],['nbl','NBL'],['afl','AFL'],['nrl','NRL'],['nfl','NFL'],['nhl','NHL']];
const STALE_MIN=10; // a price not seen for this long before the pull is shown faded and never counted

// ── MATHS ──
// Take the margin out with the power method: raise every implied chance to one power so they add up to 1.
function fairProbs(odds){
  if(!odds||odds.length<2||odds.some(o=>!(o>1)))return null;
  const q=odds.map(o=>1/o);let lo=.05,hi=20;
  const sum=k=>q.reduce((a,x)=>a+Math.pow(x,k),0);
  for(let i=0;i<70;i++){const k=(lo+hi)/2;if(sum(k)>1)lo=k;else hi=k}
  const p=q.map(x=>Math.pow(x,(lo+hi)/2)),t=p.reduce((a,x)=>a+x,0);
  return p.map(x=>x/t);
}
// Fair chances from the benchmark: each source's own fair chances, averaged by weight over the sources that priced every side.
function benchmark(line,weights,at){
  let total=0;const used=[],out=line.sides.map(()=>0);
  for(const b in weights){
    const w=+weights[b];if(!(w>0))continue;
    const pr=line.sides.map(s=>s.prices[b]);
    if(pr.some(x=>!x||stale(x,at)))continue;
    const f=fairProbs(pr.map(x=>x.p));if(!f)continue;
    f.forEach((v,i)=>out[i]+=v*w);total+=w;used.push(b);
  }
  return total?{probs:out.map(v=>v/total),used}:null;
}
function stale(x,at){return !!(x.at&&at&&Date.parse(at)-Date.parse(x.at)>STALE_MIN*60000)}
const ev=(odds,prob)=>odds*prob-1;
function findBets(data,o){
  const bets=[];let priced=0,unpriced=0;
  for(const g of data.events)for(const mk in MARKETS)for(const ln of g.markets[mk]||[]){
    const soft=ln.sides.some(s=>Object.keys(s.prices).some(b=>!SHARP[b]));if(!soft)continue;
    const bm=benchmark(ln,o.weights,data.at);
    if(!bm){unpriced++;continue}
    priced++;
    ln.sides.forEach((s,i)=>{for(const b in s.prices){
      const x=s.prices[b];if(SHARP[b]||stale(x,data.at)||(o.only&&!o.only(b)))continue;
      bets.push({g,mk,line:ln.line,name:s.name,book:b,odds:x.p,link:x.link,prob:bm.probs[i],fair:1/bm.probs[i],ev:ev(x.p,bm.probs[i]),used:bm.used});
    }});
  }
  bets.sort((a,b)=>b.ev-a.ev);
  return{bets,priced,unpriced};
}

// ── FEED ── Arbifold's answer into the shape above
function oddsFromArbifold(res){
  // Only the full game totals: the feed also sends total assists, fouls, threes and so on.
  // The 3-way result is left out, because it settles differently (a draw or overtime loses) from the plain win market.
  const kind={h2h:'h2h',spreads:'spreads',total_points_ou:'totals',total_goals_ou:'totals'},events=[];
  for(const e of res.data||[]){
    const markets={};
    for(const m of e.markets||[]){
      if(m.participant||(m.category&&m.category!=='main'))continue;
      const k=kind[m.key];if(!k)continue;
      const lines=new Map();
      for(const oc of m.outcomes||[]){
        // both sides of a spread share the home team's line, so they pair up
        const name=oc.name||oc.label,l=oc.line==null?null:+oc.line;
        const key=k==='spreads'&&name===e.away?0-l:l;
        if(!lines.has(key))lines.set(key,[]);
        const prices={};
        for(const p of oc.prices||[]){
          if(!(p.price>1)||p.single_only)continue;
          const b=String(p.bookmaker).toLowerCase();
          prices[b]={p:+p.price,at:p.read_at||null,max:(p.liquidity&&p.liquidity.stake)||null,link:/^https:\/\//.test(p.deep_link||'')?p.deep_link:null};
        }
        lines.get(key).push({name,own:l,prices});
      }
      const list=[...lines].filter(([,s])=>s.length===2).map(([line,sides])=>({line,sides}));
      if(list.length&&!markets[k])markets[k]=list;
    }
    if(Object.keys(markets).length)events.push({id:String(e.id),home:e.home||'',away:e.away||'',start:e.commence_time,markets});
  }
  return{at:(res.meta&&res.meta.snapshot_at)||new Date().toISOString(),delay:res.delay_minutes||0,events};
}

// ── BOOKIE NAMES ── "Sportsbet AM" and "Sportsbet" in the tracker both mean the feed's "sportsbet"
const norm=s=>String(s||'').toLowerCase().replace(/\(.*?\)|\.com(\.au)?|[^a-z0-9 ]/g,'').trim();
function sameBook(tracker,feed){
  const f=norm(feed.replace(/_/g,' ')).replace(/ (au|aus)$/,'').replace(/ /g,''),words=norm(tracker).split(/\s+/);
  if(!f||!words[0])return false;
  if(words.join('')===f)return true;
  return words.length>1&&words[words.length-1].length<=3&&words.slice(0,-1).join('')===f;
}
const NICE={tab:'TAB',tabtouch:'TABtouch',pointsbet:'PointsBet',betr:'Betr',betright:'BetRight',bet365:'bet365',playup:'PlayUp',palmerbet:'PalmerBet'};
const bookName=b=>SHARP[b]||NICE[b]||b.replace(/_/g,' ').replace(/\b[a-z]/g,c=>c.toUpperCase());

const api={fairProbs,benchmark,findBets,oddsFromArbifold,sameBook,bookName,ev,SHARP};
if(typeof module!=='undefined'&&module.exports){module.exports=api;return}

// ── SCREEN ──
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PRESETS={pinnacle:['Pinnacle',{pinnacle:100}],mix:['Sharp mix',{pinnacle:60,kalshi:20,polymarket:20}],custom:['Custom',null]};
const DEF={view:'compare',sport:'nba',market:'h2h',preset:'pinnacle',custom:{pinnacle:60,kalshi:20,polymarket:20},minEv:2,maxOdds:4,hours:24,mine:false};
const CSS=`
.od-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:14px}
.od-seg{display:flex;border:1px solid var(--bdr);overflow-x:auto;scrollbar-width:none;max-width:100%}
.od-seg button{flex:none;min-height:40px;padding:0 14px;border:0;background:transparent;color:var(--tx3);font-size:13px;font-weight:700;cursor:pointer}
.od-seg button[aria-pressed=true]{background:var(--acc);color:var(--on)}
#od-root button:focus-visible,#od-root input:focus-visible,#od-root summary:focus-visible{outline:2px solid var(--ev);outline-offset:-2px}
.od-note{font-size:12px;line-height:1.5;color:var(--tx3)}
.od-age{margin-left:auto;font-size:12px;color:var(--tx3);display:flex;gap:10px;align-items:center}
.od-btn{min-height:40px;padding:0 14px;border:1px solid var(--bdr);background:transparent;color:var(--tx);font-size:13px;font-weight:700;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}
.od-btn:hover{border-color:var(--tx4)}.od-btn:disabled{opacity:.5}
.od-games{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:12px;align-items:start}
.od-game{border:1px solid var(--bdr);background:color-mix(in srgb,var(--surf) 55%,transparent);padding:14px}
.od-game h3{font-size:14px;font-weight:700;line-height:1.35}
.od-when{font-size:12px;color:var(--tx3);margin:2px 0 10px}
.od-t{font-size:13px;table-layout:fixed}
.od-t th{font-size:12px;letter-spacing:0;text-transform:none;font-weight:600;color:var(--tx3);white-space:normal;padding:6px 4px;vertical-align:bottom;overflow-wrap:anywhere}
.od-t td{padding:8px 4px;white-space:normal;font-variant-numeric:tabular-nums}
.od-t th:not(:first-child),.od-t td:not(:first-child){text-align:right}
.od-t td.best{color:var(--up);font-weight:800}
.od-t tr.sharp td{color:var(--tx3)}.od-t tr.first-sharp td{border-top:1px solid var(--tx5)}
.od-t .old{opacity:.4;text-decoration:line-through}
.od-t tr.fair td{color:var(--ev);font-weight:700}
.od-more{width:100%;margin-top:8px;justify-content:center}
.od-sel{display:flex;align-items:center;gap:8px;margin-bottom:6px;font-size:12px;color:var(--tx3)}
.od-sel select{width:auto;min-height:36px;font-size:16px;padding:4px 8px}
.od-set{border:1px solid var(--bdr);margin-bottom:14px}
.od-set summary{padding:12px 14px;cursor:pointer;font-size:13px;font-weight:700}
.od-set>div{padding:4px 14px 14px;display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))}
.od-set label{display:grid;gap:5px;font-size:12px;color:var(--tx3)}
.od-set input[type=number]{font-size:16px;min-height:42px}
.od-set input[type=range]{padding:0;min-height:30px;accent-color:var(--acc)}
.od-set .chk{display:flex;align-items:center;gap:9px;min-height:42px}.od-set .chk input{width:20px;height:20px;accent-color:var(--acc)}
.od-bets{display:grid;gap:8px}
.od-bet{display:grid;grid-template-columns:78px minmax(0,1fr) auto;gap:4px 14px;align-items:center;border:1px solid var(--bdr);background:color-mix(in srgb,var(--surf) 55%,transparent);padding:12px 14px}
.od-ev{font-family:'Unbounded',sans-serif;font-size:17px;font-weight:500;letter-spacing:-.03em}
.od-bet b{font-size:14px}.od-bet p{font-size:12px;line-height:1.5;color:var(--tx3);margin:0;overflow-wrap:anywhere}
.od-bet p strong{color:var(--tx)}
.od-act{display:flex;gap:8px}.od-act:empty{display:none!important}
.od-h{font-size:14px;font-weight:700;margin:18px 0 8px}
.od-empty{border:1px solid var(--bdr);padding:22px 16px;font-size:13px;line-height:1.6;color:var(--tx3)}
@media(max-width:560px){.od-bet{grid-template-columns:70px minmax(0,1fr)}.od-act{grid-column:1/-1;margin-top:6px}.od-act>*{flex:1;justify-content:center}.od-age{margin-left:0;width:100%;justify-content:space-between}}`;

root.startOdds=function(el,host){
  // host: { load(sport)->data, bookies()->names, kelly(odds,fair)->stake|null, log(bet), key, note }
  let S={...DEF},data=null,err='',busy=false,req=0;const open=new Set(),pick={};
  try{S={...DEF,...JSON.parse(localStorage.getItem(host.key)||'{}')}}catch(e){}
  if(!PRESETS[S.preset])S.preset='pinnacle';if(!MARKETS[S.market])S.market='h2h';
  const save=()=>{try{localStorage.setItem(host.key,JSON.stringify(S))}catch(e){}};
  if(!document.getElementById('od-css')){const s=document.createElement('style');s.id='od-css';s.textContent=CSS;document.head.appendChild(s)}
  el.innerHTML='<div id="od-root"><div id="od-top"></div><div id="od-setbox"></div><div id="od-body" aria-live="polite"></div></div>';
  const $=id=>el.querySelector('#'+id);
  const mine=b=>!S.mine||host.bookies().some(n=>sameBook(n,b));
  const weights=()=>S.preset==='custom'?S.custom:PRESETS[S.preset][1];
  const when=t=>new Date(t).toLocaleString('en-AU',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
  const sg=l=>l>0?'+'+l:String(l);
  const pickName=(s,mk,line)=>s+(mk==='totals'?' '+line:'');
  const seg=(act,cur,list,label)=>`<div class="od-seg" role="group" aria-label="${label}">`+list.map(([v,t])=>`<button type="button" data-act="${act}" data-v="${v}" aria-pressed="${v===cur}">${t}</button>`).join('')+'</div>';

  function top(){
    const sports=host.sports||SPORTS;
    $('od-top').innerHTML='<div class="od-bar">'+seg('view',S.view,[['compare','Odds comparison'],['ev','Benchmark EV']],'Screen')+
      '<div class="od-age"><span>'+(busy?'Getting odds…':data?'Prices from '+new Date(data.at).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'})+(data.delay?', '+data.delay+' min behind':''):'')+'</span>'+
      (host.fixed?'':`<button type="button" class="od-btn" data-act="refresh"${busy?' disabled':''}>Refresh</button>`)+'</div></div>'+
      '<div class="od-bar">'+(sports.length>1?seg('sport',S.sport,sports,'Sport'):'')+
      (S.view==='compare'?seg('market',S.market,Object.entries(MARKETS),'Market'):seg('preset',S.preset,Object.entries(PRESETS).map(([k,v])=>[k,v[0]]),'Benchmark'))+'</div>'+
      (host.note?`<p class="od-note" style="margin-bottom:14px">${esc(host.note)}</p>`:'');
  }
  function settings(){
    const box=$('od-setbox');
    if(S.view!=='ev'){box.innerHTML='';return}
    const was=box.querySelector('details'),isOpen=was?was.open:S.preset==='custom';
    const num=(k,t,step)=>`<label>${t}<input type="number" id="od-${k}" data-num="${k}" value="${S[k]}" step="${step}" min="0" inputmode="decimal"></label>`;
    box.innerHTML=`<details class="od-set"${isOpen?' open':''}><summary>Filters</summary><div>`+
      num('minEv','Smallest edge (%)',.5)+num('maxOdds','Highest odds',.5)+num('hours','Starts within (hours)',1)+
      `<label class="chk"><input type="checkbox" id="od-mine" data-chk="mine"${S.mine?' checked':''}>Only bookies in my tracker</label>`+
      (S.preset==='custom'?Object.keys(SHARP).filter(b=>!host.sharps||host.sharps.includes(b)).map(b=>`<label><span>${SHARP[b]}: <b data-w="${b}">${+S.custom[b]||0}</b></span><input type="range" id="od-w-${b}" data-wt="${b}" min="0" max="100" step="5" value="${+S.custom[b]||0}"></label>`).join(''):'')+'</div></details>';
  }
  function mainLine(lines){return lines.reduce((a,b)=>score(b)>score(a)?b:a)}
  function score(l){return new Set(l.sides.flatMap(s=>Object.keys(s.prices))).size}
  function gameCard(g){
    const lines=g.markets[S.market];if(!lines||!lines.length)return'';
    const id=g.id+S.market,ln=lines.find(l=>String(l.line)===pick[id])||mainLine(lines);
    const books=[...new Set(ln.sides.flatMap(s=>Object.keys(s.prices)))];
    const live=(s,b)=>s.prices[b]&&!stale(s.prices[b],data.at)?s.prices[b].p:0;
    const softs=books.filter(b=>!SHARP[b]),sharps=books.filter(b=>SHARP[b]);
    const best=ln.sides.map(s=>Math.max(0,...softs.map(b=>live(s,b))));
    const lead=b=>Math.max(...ln.sides.map((s,i)=>best[i]?live(s,b)/best[i]:0));
    softs.sort((a,b)=>lead(b)-lead(a)||a.localeCompare(b));
    const all=open.has(id),show=all?softs:softs.slice(0,6);
    const row=(b,cls)=>`<tr class="${cls}"><td>${esc(bookName(b))}</td>`+ln.sides.map((s,i)=>{const x=s.prices[b];
      return x?`<td class="${stale(x,data.at)?'old':!SHARP[b]&&x.p===best[i]?'best':''}">${x.p.toFixed(2)}</td>`:'<td>-</td>'}).join('')+'</tr>';
    const bm=benchmark(ln,weights(),data.at);
    const opts=[...lines].sort((a,b)=>a.line-b.line).map(l=>`<option value="${l.line}"${l===ln?' selected':''}>${S.market==='spreads'?esc(g.home)+' '+sg(l.line):l.line} (${score(l)})</option>`).join('');
    return `<section class="od-game"><h3>${esc(g.away)} at ${esc(g.home)}</h3><p class="od-when">${when(g.start)}</p>`+
      (lines.length>1?`<label class="od-sel">Line <select data-line="${esc(id)}">${opts}</select></label>`:'')+
      `<table class="od-t"><thead><tr><th style="width:36%">Bookie</th>${ln.sides.map(s=>`<th>${esc(s.name)}${S.market==='spreads'?' '+sg(s.own):S.market==='totals'?' '+ln.line:''}</th>`).join('')}</tr></thead><tbody>`+
      show.map(b=>row(b,'')).join('')+sharps.map((b,i)=>row(b,'sharp'+(i?'':' first-sharp'))).join('')+
      (bm?`<tr class="fair"><td>Fair price (${esc(bm.used.map(bookName).join(', '))})</td>${bm.probs.map(p=>`<td>${(1/p).toFixed(2)}</td>`).join('')}</tr>`:'')+'</tbody></table>'+
      (softs.length>6?`<button type="button" class="od-btn od-more" data-act="more" data-v="${esc(id)}">${all?'Show fewer':'Show all '+softs.length+' bookies'}</button>`:'')+'</section>';
  }
  let shown=[];
  function betRow(b,i){
    const stake=b.ev>0?host.kelly(b.odds,b.fair):null;
    const sel=pickName(b.name,b.mk,b.line)+(b.mk==='spreads'?' '+sg(b.own):'');
    return `<article class="od-bet"><div class="od-ev ${b.ev>0?'g':'mu'}">${b.ev>0?'+':''}${(b.ev*100).toFixed(1)}%</div>`+
      `<div><b>${esc(sel)}</b><p><strong>${esc(bookName(b.book))} ${b.odds.toFixed(2)}</strong>, fair ${b.fair.toFixed(2)} (${esc(b.used.map(bookName).join(', '))})${stake?', stake $'+stake.toFixed(0):''}</p>`+
      `<p>${esc(b.g.away)} at ${esc(b.g.home)}, ${when(b.g.start)}</p></div>`+
      `<div class="od-act">${b.link?`<a class="od-btn" href="${esc(b.link)}" target="_blank" rel="noopener">Open</a>`:''}${b.ev>0?`<button type="button" class="od-btn" data-act="log" data-v="${i}">Log bet</button>`:''}</div></article>`;
  }
  function evBody(){
    const r=findBets(data,{weights:weights(),only:mine});
    const from=host.fixed?Date.parse(data.at):Date.now(),end=from+S.hours*3600000;
    const ok=r.bets.filter(b=>{const t=Date.parse(b.g.start);return t>from&&t<=end&&b.odds<=S.maxOdds});
    ok.forEach(b=>{if(b.mk==='spreads')b.own=b.g.markets.spreads.find(l=>l.line===b.line).sides.find(s=>s.name===b.name).own});
    const hit=ok.filter(b=>b.ev*100>=S.minEv),near=ok.filter(b=>b.ev*100<S.minEv).slice(0,5);
    shown=[...hit,...near];
    if(S.mine&&!host.bookies().length)return '<div class="od-empty">There are no bookies in your tracker yet. Add them in Settings, or turn off "Only bookies in my tracker".</div>';
    return `<p class="od-note" style="margin-bottom:12px">Checked ${ok.length} prices. `+(r.unpriced?`${r.unpriced} line${r.unpriced===1?'':'s'} skipped because the benchmark has no price there.`:'')+'</p>'+
      (hit.length?'<div class="od-bets">'+hit.map(betRow).join('')+'</div>':`<div class="od-empty">Nothing beats the benchmark by ${S.minEv}% or more right now.</div>`)+
      (near.length?'<h3 class="od-h">Closest below your cut-off</h3><div class="od-bets">'+near.map((b,i)=>betRow(b,hit.length+i)).join('')+'</div>':'');
  }
  function body(){
    const b=$('od-body');
    if(err&&!data){b.innerHTML=`<div class="od-empty">${esc(err)}</div>`;return}
    if(!data){b.innerHTML='<div class="od-empty">Getting odds…</div>';return}
    const warn=err?`<div class="od-empty" style="margin-bottom:12px">${esc(err)} Showing the last prices.</div>`:'';
    if(S.view==='ev'){b.innerHTML=warn+evBody();return}
    // games already under way are left out: their prices move too fast for a feed
    const cards=data.events.filter(g=>host.fixed||Date.parse(g.start)>Date.now()).map(gameCard).filter(Boolean).join('');
    b.innerHTML=warn+(cards?'<div class="od-games">'+cards+'</div>':'<div class="od-empty">No prices for this market right now. The sport may be out of season.</div>');
  }
  const draw=()=>{top();settings();body()};
  async function load(){
    const n=++req;busy=true;err='';top();body();
    try{const d=await host.load(S.sport);if(n!==req)return;data=d;data.events.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start))}
    catch(e){if(n!==req)return;err=(e&&e.message)||'Could not get odds. Try again.'}
    busy=false;draw();
  }
  el.onclick=e=>{
    const t=e.target.closest('[data-act]');if(!t)return;const a=t.dataset.act,v=t.dataset.v;
    if(a==='refresh')return load();
    if(a==='log'){const b=shown[+v];if(b)host.log({book:b.book,odds:b.odds,note:pickName(b.name,b.mk,b.line)+(b.mk==='spreads'?' '+sg(b.own):'')+' · '+b.g.away+' at '+b.g.home+' · fair '+b.fair.toFixed(2)});return}
    if(a==='more'){open.has(v)?open.delete(v):open.add(v);return body()}
    if(S[a]===v)return;
    S[a]=v;save();
    if(a==='sport'){data=null;draw();return load()}
    draw();const f=el.querySelector(`[data-act="${a}"][data-v="${v}"]`);if(f)f.focus();
  };
  el.oninput=e=>{
    const d=e.target.dataset;
    if(d.num){const n=parseFloat(e.target.value);if(n>=0){S[d.num]=n;save();body()}}
    else if(d.wt){S.custom={...S.custom,[d.wt]:+e.target.value};el.querySelector(`[data-w="${d.wt}"]`).textContent=e.target.value;save();body()}
  };
  el.onchange=e=>{const d=e.target.dataset;if(d.chk){S[d.chk]=e.target.checked;save();body()}else if(d.line){pick[d.line]=e.target.value;body()}};
  draw();load();
  return{reload:load};
};
Object.assign(root.startOdds,api);
})(typeof window!=='undefined'?window:globalThis);
