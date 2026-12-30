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
// player markets the feed is asked for, by sport (odds-feed holds the same list)
const PLAYERS={player_touchdowns:'Touchdowns',player_goals:'Goals',player_points:'Points',player_rebounds:'Rebounds',player_assists:'Assists',player_made_threes:'Threes',player_points_rebounds_assists:'Pts + Reb + Ast',
  player_passing_yards:'Pass yards',player_rushing_yards:'Rush yards',player_receiving_yards:'Rec yards',player_receptions:'Receptions',player_shots_on_goal:'Shots on goal'};
const HAS_PLAYERS=new Set(['nba','nbl','nfl','nhl']); // the feed has no AFL or NRL player markets, and can't price their multis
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
// Each side also keeps "ref", the feed's own name for it, which a multi quote needs.
function readPrices(oc){
  const prices={};
  for(const p of oc.prices||[]){
    if(!(p.price>1)||p.single_only)continue;
    prices[String(p.bookmaker).toLowerCase()]={p:+p.price,at:p.read_at||null,max:(p.liquidity&&p.liquidity.stake)||null,link:/^https:\/\//.test(p.deep_link||'')?p.deep_link:null};
  }
  return prices;
}
function oddsFromArbifold(res){
  // Only the full game totals: the feed also sends total assists, fouls, threes and so on.
  // The 3-way result is left out, because it settles differently (a draw or overtime loses) from the plain win market.
  const kind={h2h:'h2h',spreads:'spreads',total_points_ou:'totals',total_goals_ou:'totals'},events=[];
  for(const e of res.data||[]){
    const markets={},players={};
    for(const m of e.markets||[]){
      const stat=m.key.replace(/_ou$/,'');
      if(m.category==='player'&&Object.hasOwn(PLAYERS,stat)){readPlayers(players[stat]=players[stat]||{},m);continue}
      if(m.participant||(m.category&&m.category!=='main'))continue;
      const k=kind[m.key];if(!k)continue;
      const lines=new Map();
      for(const oc of m.outcomes||[]){
        // both sides of a spread share the home team's line, so they pair up
        const name=oc.name||oc.label,l=oc.line==null?null:+oc.line;
        const key=k==='spreads'&&name===e.away?0-l:l;
        if(!lines.has(key))lines.set(key,[]);
        lines.get(key).push({name,own:l,prices:readPrices(oc),ref:{market:m.key,label:oc.label,line:l}});
      }
      const list=[...lines].filter(([,s])=>s.length===2).map(([line,sides])=>({line,sides}));
      if(list.length&&!markets[k])markets[k]=list;
    }
    if(Object.keys(markets).length||Object.keys(players).length)events.push({id:String(e.id),home:e.home||'',away:e.away||'',start:e.commence_time,markets,players});
  }
  return{at:(res.meta&&res.meta.snapshot_at)||new Date().toISOString(),delay:res.delay_minutes||0,left:res.credits_left==null?null:res.credits_left,events};
}
// Overs come in one market and Unders in another, so they are put back together here: { player: [{ line, sides:[Over, Under] }] }
// A bookie's "10+" is an Over 9.5. Many lines have only the Over.
function readPlayers(into,m){
  for(const oc of m.outcomes||[]){
    if(!oc.player||oc.line==null||!/^(Over|Under)$/.test(oc.name))continue;
    const line=+oc.line,list=into[oc.player]=into[oc.player]||[];
    let ln=list.find(l=>l.line===line);if(!ln)list.push(ln={line,sides:[]});
    const old=ln.sides.find(s=>s.name===oc.name),prices=readPrices(oc);
    if(old){for(const b in prices)if(!old.prices[b]||prices[b].p>old.prices[b].p)old.prices[b]=prices[b];continue}
    ln.sides.push({name:oc.name,own:line,prices,ref:{market:m.key,label:oc.label,line}});
    ln.sides.sort((a,b)=>a.name<b.name?-1:1);
  }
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
// Three pages (Best bets, Games, Filters), and a bet or a game opens on a page of its own.
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PRESETS={
  pinnacle:['Pinnacle','The sharpest bookie. Skips any line it has no price for.',{pinnacle:100}],
  mix:['Sharp mix','60% Pinnacle, 20% Kalshi, 20% Polymarket. Covers more lines, a little less reliable.',{pinnacle:60,kalshi:20,polymarket:20}],
  custom:['Custom','Choose how much each source counts.',null]};
const PAGES=[['bets','Best bets'],['games','Games'],['filters','Filters']];
const DEF={page:'bets',sport:'nba',market:'h2h',preset:'pinnacle',custom:{pinnacle:60,kalshi:20,polymarket:20},minEv:2,maxOdds:4,hours:24,mine:false};
const REUSE_MIN=5; // going back to a sport within this long shows the prices already pulled, because every pull costs credits
const CSS=`
#od-root{max-width:760px;margin:0 auto}
#od-root button{font-family:inherit;cursor:pointer}
#od-root button:disabled{cursor:default}
#od-root :is(button,input,select,a):focus-visible{outline:2px solid var(--ev);outline-offset:-2px}
.od-nav{display:flex;border-bottom:1px solid var(--bdr);margin-bottom:16px}
.od-nav button{flex:1;min-height:48px;padding:0 8px;border:0;border-bottom:2px solid transparent;margin-bottom:-1px;background:none;color:var(--tx3);font-size:14px;font-weight:700}
.od-nav button[aria-current]{color:var(--tx);border-color:var(--red)}
.od-sports{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none}
.od-sports::-webkit-scrollbar{display:none}
.od-sports button{flex:none;min-height:40px;padding:0 13px;border:1px solid var(--bdr);background:none;color:var(--tx3);font-size:13px;font-weight:700}
.od-sports button[aria-pressed=true],.od-seg button[aria-pressed=true]{background:var(--acc);border-color:var(--acc);color:var(--on)}
.od-age{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:44px;margin:6px 0 8px;font-size:12px;color:var(--tx3)}
.od-link{min-height:44px;padding:0;border:0;background:none;color:var(--ev);font-size:13px;font-weight:700}
.od-link:disabled{opacity:.5}
.od-sum{display:flex;justify-content:space-between;align-items:center;gap:12px;width:100%;min-height:48px;padding:8px 14px;margin-bottom:20px;border:0;background:var(--surf);color:var(--tx3);font-size:12px;line-height:1.5;text-align:left}
.od-sum b{color:var(--ev);flex:none}
.od-h{font-size:13px;font-weight:700;color:var(--tx3);margin:24px 0 4px}
.od-h:first-child{margin-top:0}
.od-row{display:grid;align-items:center;gap:4px 14px;width:100%;padding:14px 2px;border:0;border-bottom:1px solid var(--bdr2);background:none;color:var(--tx);text-align:left}
@media(hover:hover){.od-row:hover{background:var(--hover)}}
.od-bet{grid-template-columns:74px minmax(0,1fr) auto}
.od-ev{font-family:'Unbounded',sans-serif;font-size:16px;font-weight:500;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.od-row b,.od-row i{display:block;font-style:normal;overflow-wrap:anywhere}
.od-row b{font-size:14px;line-height:1.4}.od-row i{font-size:12px;line-height:1.5;color:var(--tx3)}
.od-end{text-align:right}.od-end b{font-size:16px;font-variant-numeric:tabular-nums}
.od-g{grid-template-columns:52px minmax(0,1fr) auto}
.od-g i{font-variant-numeric:tabular-nums}
.od-g .od-end b,.od-g span b{font-size:14px;line-height:1.75}
.od-back{min-height:44px;padding:0 12px 0 0;border:0;background:none;color:var(--ev);font-size:14px;font-weight:700}
.od-title{font-size:20px;line-height:1.3;font-weight:800;margin:6px 0 4px;overflow-wrap:anywhere}
.od-title:focus{outline:none}
.od-sub{font-size:13px;line-height:1.5;color:var(--tx3);margin:0 0 18px}
.od-seg{display:flex;margin-bottom:16px}
.od-seg button{flex:1;min-height:44px;border:1px solid var(--bdr);border-right-width:0;background:none;color:var(--tx3);font-size:13px;font-weight:700}
.od-seg button:last-child{border-right-width:1px}
.od-step{display:flex;margin-bottom:16px}
.od-step button{flex:none;width:48px;min-height:46px;border:1px solid var(--bdr);background:none;color:var(--tx);font-size:20px}
.od-step button:disabled{opacity:.3}
.od-step select{flex:1;min-width:0;min-height:46px;margin:0 -1px;border:1px solid var(--bdr);border-radius:0;font-size:16px;font-weight:700;text-align:center;text-align-last:center}
.od-two{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:var(--bdr);border:1px solid var(--bdr);margin-bottom:8px}
.od-two>div{background:var(--surf);padding:14px;min-width:0}
.od-two small{display:block;font-size:12px;line-height:1.45;color:var(--tx3);overflow-wrap:anywhere}
.od-two strong{display:block;font-family:'Unbounded',sans-serif;font-size:24px;font-weight:500;letter-spacing:-.03em;margin:6px 0 4px;font-variant-numeric:tabular-nums}
.od-t{width:100%;font-size:14px;table-layout:fixed;border-collapse:collapse}
.od-t th{font-size:12px;letter-spacing:0;text-transform:none;font-weight:600;color:var(--tx3);white-space:normal;padding:8px 2px;vertical-align:bottom;overflow-wrap:anywhere}
.od-t td{padding:11px 2px;white-space:normal;border-bottom:1px solid var(--bdr2);font-variant-numeric:tabular-nums}
.od-t :is(th,td):first-child{width:40%;text-align:left}.od-t :is(th,td):not(:first-child){text-align:right}
.od-t .best{color:var(--up);font-weight:800}
.od-t .old{opacity:.4;text-decoration:line-through}
.od-t .fair td{color:var(--ev);font-weight:700}
.od-btn{display:flex;align-items:center;justify-content:center;width:100%;min-height:48px;padding:0 14px;border:1px solid var(--bdr);background:none;color:var(--tx);font-size:14px;font-weight:700;text-decoration:none;text-align:center}
.od-btn.main{background:var(--acc);border-color:var(--acc);color:var(--on)}
.od-btns{display:grid;gap:10px;margin:18px 0 26px}
@media(min-width:561px){.od-btns{grid-auto-flow:column;grid-auto-columns:1fr}}
.od-chips{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin-bottom:6px}.od-chips::-webkit-scrollbar{display:none}
.od-chips button{flex:none;min-height:40px;padding:0 13px;border:1px solid var(--bdr);background:none;color:var(--tx3);font-size:13px;font-weight:700}
.od-chips button[aria-pressed=true]{background:var(--surf2);border-color:var(--tx3);color:var(--tx)}
.od-p{grid-template-columns:minmax(0,1fr) auto}
.od-p .od-end{display:grid;grid-template-columns:auto auto;gap:0 10px;align-items:baseline}.od-p .od-end b{font-size:14px;line-height:1.6}
.od-add{width:100%;min-height:44px;margin-top:12px;padding:0 6px;border:1px solid var(--bdr);background:none;color:var(--tx);font-size:13px;font-weight:700}
.od-add[aria-pressed=true]{border-color:var(--ev);color:var(--ev)}
.od-bar{position:sticky;bottom:12px;z-index:5;display:flex;justify-content:space-between;align-items:center;width:100%;min-height:52px;margin-top:20px;padding:0 16px;border:0;background:var(--acc);color:var(--on);font-size:14px;font-weight:700;box-shadow:0 8px 24px #0006}
.od-leg{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:14px;align-items:center;padding:8px 2px;border-bottom:1px solid var(--bdr2);font-size:14px}
.od-q{grid-template-columns:minmax(0,1fr) auto auto auto}.od-leg a{display:inline-flex;align-items:center;text-decoration:none}
.od-leg b{overflow-wrap:anywhere}.od-leg span{font-variant-numeric:tabular-nums;font-weight:700}
.od-dl{margin:0}.od-dl div{display:flex;justify-content:space-between;gap:16px;padding:12px 2px;border-bottom:1px solid var(--bdr2);font-size:14px}
.od-dl dt{color:var(--tx3)}.od-dl dd{margin:0;text-align:right;font-weight:700;font-variant-numeric:tabular-nums}
.od-note{font-size:12px;line-height:1.6;color:var(--tx3);margin:16px 0 0}
.od-empty{padding:26px 18px;background:var(--surf);font-size:14px;line-height:1.6;color:var(--tx3)}
.od-pick{display:grid;grid-template-columns:22px minmax(0,1fr);gap:12px;padding:13px 2px;border-bottom:1px solid var(--bdr2);cursor:pointer}
.od-pick input{width:20px;height:20px;margin:1px 0 0;accent-color:var(--acc)}
.od-pick b{display:block;font-size:14px;color:var(--tx)}.od-pick span span{font-size:12px;line-height:1.5;color:var(--tx3)}
.od-f{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:60px;border-bottom:1px solid var(--bdr2);font-size:14px;color:var(--tx)}
.od-f input[type=number]{width:96px;min-height:44px;font-size:16px;text-align:right}
.od-f input[type=range]{flex:1;max-width:280px;padding:0;min-height:44px;accent-color:var(--acc)}
.od-f input[type=checkbox]{width:22px;height:22px;flex:none;accent-color:var(--acc)}
.od-f span{min-width:0}.od-f span b{display:inline-block;min-width:34px;color:var(--tx3);font-weight:600}`;

root.startOdds=function(el,host){
  // host: { load(sport)->data, players(sport,id)->data, quote(id,legs)->{quoted,refused}, bookies()->names, kelly(odds,fair)->stake|null, log(bet), key, note }
  let S={...DEF},data=null,err='',busy=false,req=0,detail=null,bets=[],all=false,stat='',left=null;
  const trail=[]; // the pages to go back through, each with where it was scrolled to
  const props={},multi={}; // per game: player markets pulled, and the multi being built
  const pulled={},pick={};
  try{S={...DEF,...JSON.parse(localStorage.getItem(host.key)||'{}')}}catch(e){}
  if(!PRESETS[S.preset])S.preset='pinnacle';if(!MARKETS[S.market]&&S.market!=='players')S.market='h2h';if(!PAGES.some(p=>p[0]===S.page))S.page='bets';
  const sports=host.sports||SPORTS;if(!sports.some(s=>s[0]===S.sport))S.sport=sports[0][0];
  const save=()=>{try{localStorage.setItem(host.key,JSON.stringify(S))}catch(e){}};
  if(!document.getElementById('od-css')){const s=document.createElement('style');s.id='od-css';s.textContent=CSS;document.head.appendChild(s)}
  el.innerHTML='<div id="od-root"></div>';const box=el.firstChild;

  const mine=b=>!S.mine||host.bookies().some(n=>sameBook(n,b));
  const weights=()=>S.preset==='custom'?S.custom:PRESETS[S.preset][2];
  const now=()=>host.fixed?Date.parse(data.at):Date.now();
  // when the prices on this page were read: player markets are pulled apart from the rest
  const asOf=()=>{const p=detail&&(detail.kind==='player'||(detail.kind==='game'&&S.market==='players'))&&props[detail.id];return p&&p.at||data.at};
  const time=t=>new Date(t).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'}).replace(' ','\u00a0');
  const day=t=>{const d=new Date(t),n=new Date(now()),k=x=>x.toDateString();if(k(d)===k(n))return'Today';n.setDate(n.getDate()+1);return k(d)===k(n)?'Tomorrow':d.toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'short'})};
  const sg=l=>l>0?'+'+l:String(l);
  const pct=v=>(v>0?'+':'')+(v*100).toFixed(1)+'%';
  const title=g=>g.away+' at '+g.home;
  // away team first, the way the game is written
  const order=(g,sides)=>sides.map((s,i)=>i).sort((a,b)=>(sides[a].name===g.home)-(sides[b].name===g.home));
  const sideName=(s,mk,ln)=>s.name+(mk==='spreads'?' '+sg(s.own):mk==='totals'?' '+ln.line:'');
  const live=(s,b)=>s.prices[b]&&!stale(s.prices[b],asOf())?s.prices[b].p:0;
  const softs=ln=>[...new Set(ln.sides.flatMap(s=>Object.keys(s.prices)))].filter(b=>!SHARP[b]&&mine(b));
  const best=(ln,s)=>softs(ln).reduce((a,b)=>live(s,b)>a.p?{p:live(s,b),b}:a,{p:0,b:''});
  const seg=(act,cur,list,label)=>`<div class="od-seg" role="group" aria-label="${label}">`+list.map(([v,t])=>`<button type="button" data-act="${act}" data-v="${v}" aria-pressed="${v===cur}">${t}</button>`).join('')+'</div>';

  // ── shared top ──
  function head(){
    return '<nav class="od-nav" aria-label="Odds pages">'+PAGES.map(([v,t])=>`<button type="button" data-act="page" data-v="${v}"${v===S.page?' aria-current="page"':''}>${t}</button>`).join('')+'</nav>'+
      (S.page==='filters'?'':(sports.length>1?'<div class="od-sports" role="group" aria-label="Sport">'+sports.map(([v,t])=>`<button type="button" data-act="sport" data-v="${v}" aria-pressed="${v===S.sport}">${t}</button>`).join('')+'</div>':'')+
      `<div class="od-age"><span>${busy?'Getting odds…':data?'Prices from '+time(data.at)+(data.delay?', '+data.delay+' min behind':''):''}</span>${host.fixed?'':`<button type="button" class="od-link" data-act="refresh"${busy?' disabled':''}>Refresh</button>`}</div>`);
  }
  const back=t=>`<button type="button" class="od-back" data-act="back">‹ ${t}</button>`;
  const empty=t=>`<div class="od-empty">${t}</div>`;
  const waiting=()=>!data?empty(esc(err)||'Getting odds…'):'';
  const warn=()=>err&&data?`<div style="margin-bottom:16px">${empty(esc(err)+' Showing the last prices.')}</div>`:'';

  // ── Best bets ──
  const betId=b=>[b.g.id,b.mk,b.line,b.name,b.book].join('|');
  function getBets(){
    const r=findBets(data,{weights:weights(),only:mine}),from=now(),end=from+S.hours*3600000;
    r.bets=r.bets.filter(b=>{const t=Date.parse(b.g.start);return t>from&&t<=end});
    r.bets.forEach(b=>{b.ln=b.g.markets[b.mk].find(l=>l.line===b.line);b.side=b.ln.sides.find(s=>s.name===b.name);b.label=sideName(b.side,b.mk,b.ln);b.id=betId(b)});
    return r;
  }
  const betRow=b=>`<button type="button" class="od-row od-bet" data-act="bet" data-v="${bets.indexOf(b)}"><span class="od-ev ${b.ev>0?'g':'mu'}">${pct(b.ev)}</span><span><b>${esc(b.label)}</b><i>${esc(title(b.g))}</i></span><span class="od-end"><b>${b.odds.toFixed(2)}</b><i>${esc(bookName(b.book))}</i></span></button>`;
  function betsPage(){
    if(!data)return waiting();
    const r=getBets(),ok=r.bets.filter(b=>b.odds<=S.maxOdds);bets=ok;
    const hit=ok.filter(b=>b.ev*100>=S.minEv),near=ok.filter(b=>b.ev*100<S.minEv).slice(0,5);
    const sum=`<button type="button" class="od-sum" data-act="page" data-v="filters"><span>${PRESETS[S.preset][0]} benchmark, ${S.minEv}%+ edge, odds up to ${S.maxOdds}, next ${S.hours} hours${S.mine?', my bookies only':''}</span><b>Change</b></button>`;
    if(S.mine&&!host.bookies().length)return sum+empty('There are no bookies in your tracker yet. Add them in Settings, or turn off "Only my bookies" in Filters.');
    return warn()+sum+(hit.length?`<h2 class="od-h">${hit.length} bet${hit.length===1?'':'s'} above fair price</h2>`+hit.map(betRow).join(''):empty(ok.length?`Nothing beats the benchmark by ${S.minEv}% right now.`:`No games with prices to check in the next ${S.hours} hours.`))+
      (near.length?'<h2 class="od-h">Closest below your cut-off</h2>'+near.map(betRow).join(''):'');
  }
  function betPage(){
    const b=getBets().bets.find(x=>x.id===detail.id);
    if(!b)return back('Best bets')+empty('This price is gone from the feed.');
    detail.bet=b;
    const stake=b.ev>0?host.kelly(b.odds,b.fair):null;
    const others=softs(b.ln).filter(x=>live(b.side,x)).sort((x,y)=>live(b.side,y)-live(b.side,x)).slice(0,6);
    return back('Best bets')+`<h2 class="od-title" tabindex="-1">${esc(b.label)}</h2><p class="od-sub">${esc(title(b.g))}<br>${day(b.g.start)}, ${time(b.g.start)}</p>`+
      `<div class="od-two"><div><small>${esc(bookName(b.book))}</small><strong>${b.odds.toFixed(2)}</strong><small>Bookie's price</small></div><div><small>Edge</small><strong class="${b.ev>0?'g':'mu'}">${pct(b.ev)}</strong><small>Fair price ${b.fair.toFixed(2)}</small></div></div>`+
      `<div class="od-btns">${b.ev>0?'<button type="button" class="od-btn main" data-act="log">Log this bet</button>':''}${b.link?`<a class="od-btn" href="${esc(b.link)}" target="_blank" rel="noopener">Open ${esc(bookName(b.book))}</a>`:''}</div>`+
      `<dl class="od-dl">${stake?`<div><dt>Suggested stake</dt><dd>$${stake.toFixed(0)}</dd></div>`:''}<div><dt>Chance of winning</dt><dd>${(b.prob*100).toFixed(1)}%</dd></div><div><dt>Fair price from</dt><dd>${esc(b.used.map(bookName).join(', '))}</dd></div></dl>`+
      `<h3 class="od-h">Same bet elsewhere</h3><table class="od-t"><tbody>${others.map((x,i)=>`<tr><td>${esc(bookName(x))}</td><td class="${live(b.side,x)===live(b.side,others[0])?'best':''}">${live(b.side,x).toFixed(2)}</td></tr>`).join('')}</tbody></table>`+
      `<p class="od-note">Check the price at the bookie first. ${data.delay?'These are at least '+data.delay+' minutes behind.':'Prices move.'}</p>`;
  }

  // ── Games ──
  function gamesPage(){
    if(!data)return waiting();
    let d='';
    const games=data.events.filter(g=>Date.parse(g.start)>now());
    const rows=games.map(g=>{
      const ln=(g.markets.h2h||[])[0],h=day(g.start)===d?'':`<h2 class="od-h">${d=day(g.start)}</h2>`;
      const p=n=>{const s=ln&&ln.sides.find(x=>x.name===n),x=s&&best(ln,s);return x&&x.p?x.p.toFixed(2):'-'};
      return h+`<button type="button" class="od-row od-g" data-act="game" data-v="${esc(g.id)}"><i>${time(g.start).replace('\u00a0','<br>')}</i><span><b>${esc(g.away)}</b><b>${esc(g.home)}</b></span><span class="od-end"><b>${p(g.away)}</b><b>${p(g.home)}</b></span></button>`}).join('');
    return warn()+(rows?rows+'<p class="od-note">The best bookie price to win. Tap a game for every bookie, lines and totals.</p>':empty('No games with prices right now. The sport may be out of season.'));
  }
  const count=l=>softs(l).length;
  const game=()=>data&&data.events.find(x=>x.id===detail.id);
  const gameTop=g=>back('Games')+`<h2 class="od-title" tabindex="-1">${esc(title(g))}</h2><p class="od-sub">${day(g.start)}, ${time(g.start)}</p>`;
  function gamePage(){
    const g=game();
    if(!g)return back('Games')+(waiting()||empty('This game is gone from the feed.'));
    const canPlayers=host.players&&HAS_PLAYERS.has(S.sport),mk=S.market==='players'&&!canPlayers?'h2h':S.market;
    const top=gameTop(g)+seg('market',mk,Object.entries(MARKETS).concat(canPlayers?[['players','Players']]:[]),'Market');
    if(mk==='players')return top+playersList(g)+bar(g);
    return top+lineView(g,(g.markets[mk]||[]).filter(count),mk,g.id+mk,(sd,ln)=>sideName(sd,mk,ln),ln=>mk==='spreads'?g.home+' '+sg(ln.line):ln.line+' '+(S.sport==='nhl'?'goals':'points'))+bar(g);
  }
  // One market at one line: best price each side, every bookie, then the sharp prices
  function lineView(g,all_,mk,id,nameOf,lineName){
    const lines=[...all_].sort((a,b)=>a.line-b.line);if(!lines.length)return empty('No bookie prices for this yet.');
    let at=lines.findIndex(l=>String(l.line)===pick[id]);if(at<0)at=lines.indexOf(mainLine(lines));
    const ln=lines[at],o=mk==='totals'||mk==='player'?ln.sides.map((x,i)=>i):order(g,ln.sides),bm=benchmark(ln,weights(),asOf()),tops=ln.sides.map(x=>best(ln,x));
    const step=lines.length>1?`<div class="od-step"><button type="button" data-act="step" data-k="${esc(id)}" data-v="${at?esc(lines[at-1].line):''}" aria-label="Lower line"${at?'':' disabled'}>‹</button><select data-line="${esc(id)}" aria-label="Line">${lines.map(l=>`<option value="${l.line}"${l===ln?' selected':''}>${esc(lineName(l))}</option>`).join('')}</select><button type="button" data-act="step" data-k="${esc(id)}" data-v="${at<lines.length-1?esc(lines[at+1].line):''}" aria-label="Higher line"${at<lines.length-1?'':' disabled'}>›</button></div>`:'';
    const lead=b=>Math.max(...ln.sides.map((x,i)=>tops[i].p?live(x,b)/tops[i].p:0));
    const bk=softs(ln).sort((a,b)=>lead(b)-lead(a)||a.localeCompare(b)),show=all?bk:bk.slice(0,8);
    const sharps=Object.keys(SHARP).filter(b=>ln.sides.some(x=>x.prices[b]));
    const cell=(x,i,b)=>{const y=x.prices[b];return y?`<td class="${stale(y,asOf())?'old':!SHARP[b]&&y.p===tops[i].p?'best':''}">${y.p.toFixed(2)}</td>`:'<td>-</td>'};
    const table=(books,extra)=>`<table class="od-t"><thead><tr><th>Bookie</th>${o.map(i=>`<th>${esc(nameOf(ln.sides[i],ln))}</th>`).join('')}</tr></thead><tbody>${books.map(b=>`<tr><td>${esc(bookName(b))}</td>${o.map(i=>cell(ln.sides[i],i,b)).join('')}</tr>`).join('')}${extra||''}</tbody></table>`;
    legs=[];
    const add=(i)=>{const x=ln.sides[i],t=tops[i];if(!host.quote||!HAS_PLAYERS.has(S.sport)||!x.ref||!t.p)return'';
      const leg={slot:id,ref:x.ref,name:(mk==='player'?detail.player+' ':'')+nameOf(x,ln)+(mk==='player'?' '+PLAYERS[detail.stat].toLowerCase():''),p:t.p},on=slip(g.id).legs.some(l=>same(l,leg));
      return`<button type="button" class="od-add" data-act="leg" data-v="${legs.push(leg)-1}" aria-pressed="${on}">${on?'In multi':'Add to multi'}</button>`};
    return step+`<div class="od-two"${o.length<2?' style="grid-template-columns:1fr"':''}>`+o.map(i=>{const t=tops[i],e=bm&&t.p?ev(t.p,bm.probs[i]):null;
        return `<div><small>${esc(nameOf(ln.sides[i],ln))}</small><strong>${t.p?t.p.toFixed(2):'-'}</strong><small>${t.p?esc(bookName(t.b)):'No price'}${e==null?'':`<br><span class="${e>0?'g':'mu'}">${pct(e)} edge</span>`}</small>${add(i)}</div>`}).join('')+'</div>'+
      '<h3 class="od-h">Bookies</h3>'+table(show)+(bk.length>8?`<div class="od-btns" style="margin-bottom:0"><button type="button" class="od-btn" data-act="all">${all?'Show fewer':'Show all '+bk.length+' bookies'}</button></div>`:'')+
      (sharps.length?'<h3 class="od-h">Sharp prices</h3>'+table(sharps,bm?`<tr class="fair"><td>Fair price</td>${o.map(i=>`<td>${(1/bm.probs[i]).toFixed(2)}</td>`).join('')}</tr>`:'')+(bm?`<p class="od-note">Fair price from ${esc(bm.used.map(bookName).join(', '))}, with the margin taken out.</p>`:''):'')+
      (bm?'':'<p class="od-note">No fair price here, because your benchmark has no price on both sides of this line.</p>');
  }
  // the line most bookies price, and priced on both sides if there is one
  function mainLine(lines){
    const both=l=>l.sides.length>1&&l.sides.every(x=>best(l,x).p),p=lines.filter(both),even=l=>Math.abs(best(l,l.sides[0]).p-1.95);
    return(p.length?p:lines).reduce((a,b)=>count(b)>count(a)||(count(b)===count(a)&&even(b)<even(a))?b:a);
  }

  // ── Players ──
  function playersList(g){
    const p=props[g.id];
    if(!p||(!p.d&&p.busy))return empty('Getting player prices…');
    if(!p.d)return empty(esc(p.err||'Could not get player prices.')+'<div class="od-btns" style="margin-bottom:0"><button type="button" class="od-btn" data-act="players">Try again</button></div>');
    const has=Object.keys(PLAYERS).filter(k=>p.d[k]&&Object.values(p.d[k]).some(l=>l.some(count)));
    if(!has.length)return empty('No player prices for this game yet. Bookies usually add them closer to the start.');
    if(!has.includes(stat))stat=has[0];
    const list=Object.entries(p.d[stat]).map(([name,ls_])=>{const lines=ls_.filter(count);if(!lines.length)return null;
      let top=null;for(const l of lines){const bm=benchmark(l,weights(),asOf());if(bm)l.sides.forEach((x,i)=>{const t=best(l,x);if(t.p&&t.p<=S.maxOdds){const e=ev(t.p,bm.probs[i]);if(!top||e>top.e)top={e,t:x.name+' '+l.line}}})}
      return{name,ln:mainLine(lines),top}}).filter(Boolean).sort((a,b)=>b.ln.line-a.ln.line||a.name.localeCompare(b.name));
    return'<div class="od-chips" role="group" aria-label="Stat">'+has.map(k=>`<button type="button" data-act="stat" data-v="${k}" aria-pressed="${k===stat}">${PLAYERS[k]}</button>`).join('')+'</div>'+
      `<div class="od-age"><span>${p.busy?'Getting player prices…':'Prices from '+time(p.at)}</span><button type="button" class="od-link" data-act="players"${p.busy?' disabled':''}>Refresh</button></div>`+
      list.map(x=>`<button type="button" class="od-row od-p" data-act="player" data-v="${esc(x.name)}"><span><b>${esc(x.name)}</b><i>${x.ln.line} ${PLAYERS[stat].toLowerCase()}${x.top&&x.top.e*100>=S.minEv?`<br><span class="g">${pct(x.top.e)} on ${x.top.t}</span>`:''}</i></span><span class="od-end">${x.ln.sides.map(sd=>`<i>${sd.name}</i><b>${best(x.ln,sd).p?best(x.ln,sd).p.toFixed(2):'-'}</b>`).join('')}</span></button>`).join('');
  }
  function playerPage(){
    const g=game(),p=props[detail.id],lines=p&&p.d&&p.d[detail.stat]&&p.d[detail.stat][detail.player];
    if(!g||!lines)return back('Players')+empty('These prices are gone from the feed.');
    const unit=PLAYERS[detail.stat].toLowerCase();
    return back('Players')+`<h2 class="od-title" tabindex="-1">${esc(detail.player)}</h2><p class="od-sub">${PLAYERS[detail.stat]}<br>${esc(title(g))}</p>`+
      lineView(g,lines.filter(count),'player',g.id+detail.stat+detail.player,(sd,ln)=>sd.name+' '+ln.line,l=>l.line+' '+unit)+bar(g);
  }
  async function loadPlayers(id,force){
    const had=props[id];if(had&&(had.busy||(!force&&had.d&&Date.now()-had.t<REUSE_MIN*60000)))return;
    const p=props[id]={...had,busy:true,err:''};draw();
    try{const d=await host.players(S.sport,id),e=d.events.find(x=>x.id===id);p.d=e?e.players:{};p.at=d.at;p.t=Date.now();if(d.left!=null)left=d.left}
    catch(e){p.err=(e&&e.message)||''}
    p.busy=false;if(detail&&detail.id===id)draw();
  }

  // ── Multi ── legs from one game. Bookies price these their own way, so the real price has to be asked for.
  let legs=[];
  const slip=id=>multi[id]=multi[id]||{legs:[],res:null,err:'',busy:false};
  const same=(a,b)=>a.ref.market===b.ref.market&&a.ref.label===b.ref.label&&a.ref.line===b.ref.line;
  const product=m=>m.legs.reduce((a,l)=>a*l.p,1);
  const bar=g=>{const n=slip(g.id).legs.length;return n?`<button type="button" class="od-bar" data-act="multi"><span>Multi: ${n} leg${n===1?'':'s'}</span><span>View ›</span></button>`:''};
  function multiPage(){
    const g=game(),m=slip(detail.id);if(!g)return back('Game')+empty('This game is gone from the feed.');
    const q=m.res&&m.res.quoted.filter(x=>mine(x.bookmaker)).sort((a,b)=>b.price-a.price),no=m.res?m.res.refused.filter(x=>mine(x.bookmaker)):[];
    return back('Back')+`<h2 class="od-title" tabindex="-1">Same game multi</h2><p class="od-sub">${esc(title(g))}</p>`+
      (m.legs.length?m.legs.map((l,i)=>`<div class="od-leg"><b>${esc(l.name)}</b><span>${l.p.toFixed(2)}</span><button type="button" class="od-link" data-act="unleg" data-v="${i}" aria-label="Remove ${esc(l.name)}">Remove</button></div>`).join(''):empty('No legs yet. Open a game or player and press Add to multi.'))+
      (m.legs.length>1?`<dl class="od-dl"><div><dt>Best prices multiplied</dt><dd>${product(m).toFixed(2)}</dd></div></dl><div class="od-btns"><button type="button" class="od-btn main" data-act="quote"${m.busy?' disabled':''}>${m.busy?'Asking the bookies…':'Get real multi prices'}</button></div>`+
        `<p class="od-note" style="margin-top:-14px">Can use up to 25 ${left==null?'feed credits':'of your '+left+' feed credits'}, with a daily limit on how many you can ask for.</p>`:m.legs.length?'<p class="od-note">Add at least one more leg from this game.</p>':'')+
      (m.err?`<div style="margin-top:16px">${empty(esc(m.err))}</div>`:'')+
      (m.res?'<h3 class="od-h">Bookie prices for this multi</h3>'+(q.length?q.map((x,i)=>`<div class="od-leg od-q"><b>${esc(bookName(x.bookmaker))}</b>${/^https:\/\//.test(x.bet_slip_url||'')?`<a class="od-link" href="${esc(x.bet_slip_url)}" target="_blank" rel="noopener">Open</a>`:'<i></i>'}<span class="${i?'':'g'}">${(+x.price).toFixed(2)}</span><button type="button" class="od-link" data-act="logmulti" data-v="${esc(x.bookmaker)}">Log bet</button></div>`).join(''):empty('No bookie would price this multi. That costs no credits.'))+
        (no.length?`<p class="od-note">No price from ${esc(no.map(x=>bookName(x.bookmaker)).join(', '))}.</p>`:'')+
        '<p class="od-note">There is no fair price for multis yet. The legs affect each other, so multiplying them only gives a rough guide.</p>':'');
  }
  async function getQuote(){
    const id=detail.id,m=slip(id);if(m.busy||m.legs.length<2)return;
    const asked=m.legs.map(l=>l.ref);m.busy=true;m.err='';m.res=null;draw();again('quote');
    try{const r=await host.quote(id,asked);if(r.credits_left!=null)left=r.credits_left;if(asked.length===m.legs.length&&asked.every((x,i)=>x===m.legs[i].ref))m.res={quoted:(r.quoted||[]).filter(x=>x.price>1),refused:r.refused||[]}}
    catch(e){m.err=(e&&e.message)||'Could not get multi prices. Try again.'}
    m.busy=false;if(detail&&detail.id===id)draw();
  }

  // ── Filters ──
  function filtersPage(){
    const num=(k,t,step)=>`<label class="od-f"><span>${t}</span><input type="number" data-num="${k}" value="${S[k]}" step="${step}" min="0" inputmode="decimal"></label>`;
    return '<h2 class="od-h">Fair price comes from</h2>'+Object.entries(PRESETS).map(([k,v])=>`<label class="od-pick"><input type="radio" name="od-preset" value="${k}"${k===S.preset?' checked':''}><span><b>${v[0]}</b><span>${v[1]}</span></span></label>`).join('')+
      (S.preset==='custom'?Object.keys(SHARP).filter(b=>!host.sharps||host.sharps.includes(b)).map(b=>`<label class="od-f"><span>${SHARP[b]} <b data-w="${b}">${+S.custom[b]||0}</b></span><input type="range" data-wt="${b}" min="0" max="100" step="5" value="${+S.custom[b]||0}"></label>`).join(''):'')+
      '<h2 class="od-h">Best bets</h2>'+num('minEv','Smallest edge (%)',.5)+num('maxOdds','Highest odds',.5)+num('hours','Starts within (hours)',1)+
      `<h2 class="od-h">Bookies</h2><label class="od-f"><span>Only bookies in my tracker</span><input type="checkbox" data-chk="mine"${S.mine?' checked':''}></label>`+
      (left==null?'':`<h2 class="od-h">Odds feed</h2><div class="od-f"><span>Credits left this month</span><b>${left}</b></div>`)+
      '<div class="od-btns"><button type="button" class="od-btn main" data-act="page" data-v="bets">Show best bets</button></div>';
  }

  function draw(){
    const page=detail?(detail.kind==='bet'&&!data?back('Best bets')+waiting():{bet:betPage,game:gamePage,player:playerPage,multi:multiPage}[detail.kind]()):head()+{bets:betsPage,games:gamesPage,filters:filtersPage}[S.page]();
    const bars='.od-sports,.od-chips',sc=box.querySelector(bars),x=sc?sc.scrollLeft:0;
    box.innerHTML=page+(host.note&&!detail&&S.page!=='filters'?`<p class="od-note">${esc(host.note)}</p>`:'');
    const n=box.querySelector(bars);if(n)n.scrollLeft=x;
  }
  const again=(act,v)=>{const f=[...box.querySelectorAll(`[data-act="${act}"]`)].find(b=>v==null||b.dataset.v===v);if(f)f.focus({preventScroll:true})};
  async function load(force){
    const sport=S.sport,had=pulled[sport];
    if(!force&&had&&Date.now()-had.t<REUSE_MIN*60000){req++;busy=false;err='';data=had.d;return draw()}
    const n=++req;busy=true;err='';draw();
    try{const d=await host.load(sport);d.events.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));pulled[sport]={d,t:Date.now()};if(d.left!=null)left=d.left;if(n!==req)return;data=d}
    catch(e){if(n!==req)return;err=(e&&e.message)||'Could not get odds. Try again.'}
    busy=false;
    // don't redraw under someone typing in Filters
    if(S.page!=='filters'||detail)draw();
  }
  function show(d){trail.push({d:detail,y:window.scrollY});detail=d;all=false;draw();window.scrollTo(0,0);const h=box.querySelector('.od-title');if(h)h.focus({preventScroll:true})}
  el.onclick=e=>{
    const t=e.target.closest('[data-act]');if(!t)return;const a=t.dataset.act,v=t.dataset.v;
    if(a==='refresh')return load(true);
    if(a==='page'){if(S.page===v)return;S.page=v;save();draw();window.scrollTo(0,0);return again('page',v)}
    if(a==='sport'){if(S.sport===v)return;S.sport=v;save();data=null;load();return again('sport',v)}
    if(a==='bet'){const b=bets[+v];return b&&show({kind:'bet',id:b.id})}
    if(a==='game'){show({kind:'game',id:v});if(S.market==='players'&&host.players&&HAS_PLAYERS.has(S.sport))loadPlayers(v);return}
    if(a==='player')return show({kind:'player',id:detail.id,stat,player:v});
    if(a==='multi')return show({kind:'multi',id:detail.id});
    if(a==='players')return loadPlayers(detail.id,true);
    if(a==='stat'){stat=v;draw();return again('stat',v)}
    if(a==='leg'){const m=slip(detail.id),l=legs[+v],i=m.legs.findIndex(x=>same(x,l));if(m.busy)return;
      if(i>=0)m.legs.splice(i,1);else{const j=m.legs.findIndex(x=>x.slot===l.slot);if(j>=0)m.legs[j]=l;else if(m.legs.length<6)m.legs.push(l);else return host.say&&host.say('A multi can have 6 legs at most.')}
      m.res=null;m.err='';draw();return again('leg',v)}
    if(a==='unleg'){const m=slip(detail.id);if(m.busy)return;m.legs.splice(+v,1);m.res=null;m.err='';return draw()}
    if(a==='quote')return getQuote();
    if(a==='logmulti'){const m=slip(detail.id),x=m.res.quoted.find(y=>y.bookmaker===v);return host.log({book:v,odds:+(+x.price).toFixed(2),note:'Multi: '+m.legs.map(l=>l.name).join(' + ')+' · '+title(game())})}
    if(a==='back'){const k=detail.kind,id=k==='player'?detail.player:detail.id,was=trail.pop();detail=was.d;all=false;draw();window.scrollTo(0,was.y);return again(k,k==='bet'?String(bets.findIndex(b=>b.id===id)):k==='multi'?null:id)}
    if(a==='all'){all=!all;draw();return again('all')}
    if(a==='market'){if(S.market===v)return;S.market=v;all=false;save();draw();again('market',v);if(v==='players')loadPlayers(detail.id);return}
    if(a==='step'){pick[t.dataset.k]=v;const up=t.getAttribute('aria-label');draw();const b=box.querySelector(`[aria-label="${up}"]`);if(b)b.focus({preventScroll:true});return}
    if(a==='log'){const b=detail.bet;return host.log({book:b.book,odds:b.odds,note:b.label+' · '+title(b.g)+' · fair '+b.fair.toFixed(2)})}
  };
  el.oninput=e=>{
    const d=e.target.dataset;
    if(d.num){const n=parseFloat(e.target.value);if(n>=0){S[d.num]=n;save()}}
    else if(d.wt){S.custom={...S.custom,[d.wt]:+e.target.value};box.querySelector(`[data-w="${d.wt}"]`).textContent=e.target.value;save()}
  };
  el.onchange=e=>{const t=e.target,d=t.dataset;
    if(t.name==='od-preset'){S.preset=t.value;save();draw();box.querySelector('[name=od-preset]:checked').focus({preventScroll:true})}
    else if(d.chk){S[d.chk]=t.checked;save()}
    else if(d.line){pick[d.line]=t.value;draw();box.querySelector('[data-line]').focus({preventScroll:true})}};
  load();
  return{reload:()=>load(true)};
};
Object.assign(root.startOdds,api);
})(typeof window!=='undefined'?window:globalThis);
