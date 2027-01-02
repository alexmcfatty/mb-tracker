// ODDS TAB: compare every bookie's price, and find prices that beat a sharp benchmark ("Benchmark EV").
// Coaches only for now. Loaded by index.html the first time the tab is opened.
// It only reads odds. The one link to the tracker is "Log bet", which fills the Log Bet form and saves nothing.
//
// Every feed is turned into this one shape first (oddsFromArbifold below), so the feed can be swapped later:
// { at, delay, events:[{ id, home, away, start, markets:{ h2h|spreads|totals:[{ line, sides:[{ name, prices:{ book:{ p, at, max, link } } }] }] } }] }
// "sides" always holds every result of that market at that line, so the margin can be taken out.
(function(root){
const SHARP={pinnacle:'Pinnacle',betfair:'Betfair',kalshi:'Kalshi',polymarket:'Polymarket',novig:'Novig',matchbook:'Matchbook',smarkets:'Smarkets',sxbet:'SX Bet'};
const EXCH=new Set(['kalshi','polymarket','novig','matchbook','smarkets','sxbet']); // prices set by people betting against each other
const MARKETS={h2h:'Win',spreads:'Line',totals:'Total'};
const SPORTS=[['nba','NBA'],['nbl','NBL'],['afl','AFL'],['nrl','NRL'],['nfl','NFL'],['nhl','NHL'],['soccer','Soccer'],['tennis','Tennis'],['cricket','Cricket'],['ufc','UFC'],['ncaab','US college basketball'],['ncaaf','US college football']];
const VS=new Set(['soccer','tennis','cricket','ufc']); // written "home v away", the rest are "away at home"
const GOAL_LEAGUES=new Set(['epl','laliga','seriea','bundesliga','ligue1','aleague','ucl','uel','efl1','efl2']);
const ALT=new Set(['tennis','cricket','ufc','ncaab','ncaaf']); // Pinnacle hardly prices these, so the exchanges set the fair price (odds-feed has the same list)
// player markets the feed is asked for, by sport (odds-feed holds the same list)
const PLAYERS={player_touchdowns:'Touchdowns',player_goals:'Goals',player_points:'Points',player_rebounds:'Rebounds',player_assists:'Assists',player_made_threes:'Threes',player_points_rebounds_assists:'Pts + Reb + Ast',
  player_passing_yards:'Pass yards',player_rushing_yards:'Rush yards',player_receiving_yards:'Rec yards',player_receptions:'Receptions',player_shots_on_goal:'Shots on goal',
  // these are only asked for on the Starter plan, where credits are plentiful
  player_points_assists:'Pts + Ast',player_points_rebounds:'Pts + Reb',player_rebounds_assists:'Reb + Ast',player_steals:'Steals',player_blocks:'Blocks',player_passing_touchdowns:'Pass TDs',
  player_passing_completions:'Completions',player_passing_attempts:'Pass attempts',player_rushing_attempts:'Rush attempts',player_rushing_yards_receiving_yards:'Rush + rec yards',player_interceptions_thrown:'Interceptions',player_field_goals_made:'Field goals'};
// Starter plan only: halves, quarters, periods and team totals. feed key: [part of the game, kind]. Each is kept apart from the full game.
const MORE={result_1st_half_2w:['1st half','h2h'],spreads_1h:['1st half','spreads'],'1st_half_total_points_ou':['1st half','totals'],
  result_1st_quarter_2w:['1st quarter','h2h'],spreads_q1:['1st quarter','spreads'],'1st_quarter_total_points_ou':['1st quarter','totals'],
  '1st_period_money_line':['1st period','h2h'],'1st_period_spreads':['1st period','spreads'],'1st_period_total_goals_ou':['1st period','totals'],
  team_totals_away:['Away team','totals'],team_totals_home:['Home team','totals'],team_totals_away_goals:['Away team','totals'],team_totals_home_goals:['Home team','totals']};
const HAS_PLAYERS=new Set(['nba','nbl','nfl','nhl']); // the feed has no AFL or NRL player markets, and can't price their multis
const STALE_MIN=10; // a price not seen for this long before the pull is shown faded and never counted

// ── MATHS ──
// Take the margin out with the power method: raise every implied chance to one power so they add up to 1.
function fairProbs(odds){
  if(!odds||odds.length<2||odds.some(o=>!(o>1)))return null;
  const l=odds.map(o=>-Math.log(o));let k=1,p=l.map(Math.exp);
  for(let i=0;i<40;i++){ // Newton's method: a few steps instead of 70 halvings, which counts once a week of games is on the page
    const g=p.reduce((a,x)=>a+x,0)-1,n=Math.min(20,Math.max(.05,k-g/p.reduce((a,x,j)=>a+x*l[j],0))),done=Math.abs(n-k)<1e-13;
    k=n;p=l.map(x=>Math.exp(k*x));if(done)break;
  }
  const t=p.reduce((a,x)=>a+x,0);return p.map(x=>x/t);
}
// Fair chances from the benchmark: each source's own fair chances, averaged by weight over the sources that priced every side.
function benchmark(line,weights,at,own){const b=direct(line,weights,at);return b||own?b:carried(line,weights,at)} // own: this line's prices only
function direct(line,weights,at){
  let total=0;const used=[],out=line.sides.map(()=>0);
  for(const b in weights){
    const w=+weights[b];if(!(w>0))continue;
    const pr=line.sides.map(s=>s.prices[b]);
    if(pr.some(x=>!x||stale(x,at)||thin(b,x,weights)))continue;
    const f=fairProbs(pr.map(x=>x.p));if(!f)continue;
    f.forEach((v,i)=>out[i]+=v*w);total+=w;used.push(b);
  }
  if(!total)for(const b of line.alt?EXCH:BACKUP){ // no price from the chosen source: real money on an exchange is the next best guide
    const pr=line.sides.map(s=>s.prices[b]);if(pr.some(x=>!x||stale(x,at)||thin(b,x,weights)))continue;
    const o=pr.map(x=>x.p);if(o.reduce((a,x)=>a+1/x,0)>1.03)continue; // a gap over 3c misleads: on 125,000 player lines its middle was 2 to 7 points out, and a tight one was right
    const f=fairProbs(o);if(!f)continue;f.forEach((v,i)=>out[i]+=v);total++;used.push(b);
  }
  return total?{probs:out.map(v=>v/total),used}:null;
}
// ── THE SAME BET ON ANOTHER LINE ── Pinnacle prices one line for a player, and bookies price ten (20+, 25+, Over 5.5 and 6.5). The fair chance
// on one line says what it is on the next, because how far results spread around the average is known for each kind of bet. Measured on Kalshi's
// prices before games and the results, November 2026 to January 2027, 40,000 pairs of lines: within 1.2 to 2 points in later games it was not
// fitted on. [a, b, safe, reach, low]: variance = a x average^b. reach is how far it goes, as a share of the line. low is the
// smallest chance a sharp line may have to be used, .25 unless said: most NHL players score less often than that. safe is how far off it can be, and it is taken off both sides, so an edge has to be bigger
// than the doubt. {sd}: a game total or a handicap, which spread like a bell.
// How often an NFL game is won by 0, 1, 2, 3... points against a smooth bell: 3, 7, 10 and 14 stand out. 3,000 games since 2015, and then within
// 1.4 points of Kalshi's own lines in 91 games it was not fitted on.
const NFL_WIN=[.07,.4,.42,1.37,.44,.42,.7,.91,.48,.18,.59,.27,.26,.31,.84,.29,.45,.82,.57,.31,.64,.82,.47,.67,1.06,.79,.74,.69];
const CARRY={nba:{player_points:[4.034,.878,.02],player_assists:[1.156,1.026,.013],player_rebounds:[1.099,1.114,.015],player_made_threes:[1.174,.974,.012],player_points_rebounds_assists:[4.878,.807,.02],player_steals:[1.09,1,.013,1,.15],player_blocks:[1.15,1,.016,1,.15],totals:{sd:17.36,safe:.01},spreads:{sd:12.62,safe:.015}},
  nfl:{player_touchdowns:[1,1,.009,1,.15],player_receptions:[1.224,.992,.013],player_rushing_yards:[10.993,1.128,.018,.5],player_receiving_yards:[14.747,1.127,.022,.5],player_passing_yards:[1.532,1.484,.03,.5],player_passing_completions:[5.951,.5,.015,.5],player_passing_attempts:[1.531,1.032,.016,.35],player_rushing_attempts:[1.216,1.114,.02,.5],player_interceptions_thrown:[1,1,.016,1,.15],player_rushing_yards_receiving_yards:[21.089,.957,.013,1],totals:{sd:12.68,safe:.014},spreads:{sd:11,safe:.016,reach:10,w:NFL_WIN}},
  nhl:{player_points:[1,1,.013,1,.15],player_assists:[1,1,.013,1,.15],player_goals:[1,1,.01,1,.15]}};
// Points + rebounds + assists and the like have no sharp price at all, but each part does. The averages add up, and the parts move together a little
// (LINK). On 3,046 Kalshi lines of later games this came within 1.7 points, as close as the sums above.
const LINK={nba:.15,nhl:0,nfl:-.1},COMBO={nba:{player_points_assists:['player_points','player_assists'],player_points_rebounds:['player_points','player_rebounds'],player_rebounds_assists:['player_rebounds','player_assists'],player_points_rebounds_assists:['player_points','player_rebounds','player_assists']},nhl:{player_points:['player_goals','player_assists']},nfl:{player_rushing_yards_receiving_yards:['player_rushing_yards','player_receiving_yards']}},COMBO_SAFE=.02;
const KIN=new WeakMap(),kin=(lines,c,up='Over')=>{if(c&&lines&&lines.length>1)for(const l of lines)KIN.set(l,{lines,c,up})};
// every line of one bet has to know the others. Called for prices fresh from the feed and for ones kept on the device
const kinOf=(events,sport)=>{const c=CARRY[sport];if(c)for(const g of events){for(const k in g.players||{})if(c[k])for(const p in g.players[k])kin(g.players[k][p],c[k]);for(const k in COMBO[sport]||{})for(const p in g.players&&g.players[k]||{}){const ps=COMBO[sport][k].map(x=>(g.players[x]||{})[p]);if(ps.every(Boolean))for(const l of g.players[k][p])PARTS.set(l,{ps,link:LINK[sport],cs:COMBO[sport][k].map(x=>c[x]),name:COMBO[sport][k].map(x=>x.slice(7).replace(/_/g,' ')).join(', ').replace(/, ([\w ]+)$/,' and $1')})}kin(g.markets&&g.markets.totals,c.totals);kin(g.markets&&g.markets.spreads,c.spreads,g.away)}};
const LG=[76.18009172947146,-86.50532032941677,24.01409824083091,-1.231739572450155,.001208650973866179,-.000005395239384953];
const lgam=x=>{let y=x,t=x+5.5,s=1.000000000190015;t-=(x+.5)*Math.log(t);for(const c of LG)s+=c/++y;return Math.log(2.5066282746310005*s/x)-t};
function betaInc(a,b,x){ // the share of a beta curve below x
  if(x<=0)return 0;if(x>=1)return 1;if(x>(a+1)/(a+b+2))return 1-betaInc(b,a,1-x);
  let c=1,d=1/(1-(a+b)*x/(a+1)),h=d;
  for(let m=1;m<200;m++){let u=m*(b-m)*x/((a+2*m-1)*(a+2*m));d=1/(1+u*d);c=1+u/c;h*=d*c;u=-(a+m)*(a+b+m)*x/((a+2*m)*(a+2*m+1));d=1/(1+u*d);c=1+u/c;h*=d*c;if(Math.abs(d*c-1)<1e-8)break}
  return Math.exp(lgam(a+b)-lgam(a)-lgam(b)+a*Math.log(x)+b*Math.log(1-x))*h/a}
// the chance of more than k when the average is mu (a negative binomial: counts that spread more than chance alone)
const moreThan=(k,mu,c)=>{const v=Math.max(c[0]*mu**c[1],mu*1.0005),p=mu/v;return 1-betaInc(mu*p/(1-p),Math.floor(k)+1,p)};
const AVG=new Map(); // one sharp line is asked about for every other line of that player
function averageFor(k,p,c){const id=k+'|'+p+'|'+c[0],h=AVG.get(id);if(h)return h;let lo=-3,hi=6.5;for(let i=0;i<26;i++){const m=(lo+hi)/2;if(moreThan(k,Math.exp(m),c)<p)lo=m;else hi=m}const r=Math.exp((lo+hi)/2);if(AVG.size>4000)AVG.clear();AVG.set(id,r);return r}
// the chance of winning by more than L when the average is mu. Landing on L gives the money back, so it doesn't count
function winBy(L,mu,c){let a=0,b=0;for(let m=-60;m<=60;m++){const q=Math.exp(-((m-mu)**2)/2/c.sd/c.sd)*(c.w[Math.abs(m)]||1);if(m>L)a+=q;else if(m<L)b+=q}return a/(a+b)}
function carry(k0,p0,k1,c){if(c.w){const id=k0+'|'+p0+'|w';let m=AVG.get(id);if(m==null){let lo=-40,hi=40;for(let i=0;i<24;i++){m=(lo+hi)/2;if(winBy(k0,m,c)<p0)lo=m;else hi=m}AVG.set(id,m)}return winBy(k1,m,c)}return c.sd?Phi(zOf(p0)-(k1-k0)/c.sd):moreThan(k1,averageFor(k0,p0,c),c)}
const spread=(mu,c)=>Math.max(c[0]*mu**c[1],mu*1.0005);
function comboOver(k,mus,cs,link){const v=mus.map((m,i)=>spread(m,cs[i])),mu=mus.reduce((a,x)=>a+x,0);let t=v.reduce((a,x)=>a+x,0);for(let i=0;i<v.length;i++)for(let j=0;j<i;j++)t+=2*link*Math.sqrt(v[i]*v[j]);return moreThan(k,mu,[t/mu,1])}
// the line a fair price came from, as this team would say it: -3.5 for one side is +3.5 for the other
const fromOf=(l,mk,g,sd)=>mk!=='spreads'?l:(l=>(l>0?'+':'')+l)(sd.name===g.away?0-l:l);
const safeOf=c=>c.sd?c.safe:c[2];
const PARTS=new WeakMap(),meanM=new WeakMap();
// the sharp lines of one bet that a price can be moved from, worked out once for each set of prices
const sharpM=new WeakMap();
function sharpLines(lines,up,whole,low,weights,key,at){
  const had=sharpM.get(lines);if(had&&had.key===key)return had.r;const r=[];
  for(const l of lines){if(l.sides.length!==2||!whole&&l.line%1===0)continue;const b=direct(l,weights,at);if(!b)continue;const p=b.probs[l.sides.findIndex(x=>x.name===up)];if(p>=(low||.25)&&p<=.75)r.push({l,b,p})}
  sharpM.set(lines,{key,r});return r;
}
// a player's average for one stat, from the sharp line closest to even
function meanOf(lines,c,weights,key,at){
  const had=meanM.get(lines);if(had&&had.key===key)return had.r;let a=null;
  for(const x of sharpLines(lines,'Over',false,c[4],weights,key,at))if(!a||(Math.abs(x.p-.5)-Math.abs(a.p-.5)||x.l.line-a.l.line)<0)a=x;
  const r=a?{mu:averageFor(a.l.line,a.p,c),l:a.l,used:a.b.used}:null;meanM.set(lines,{key,r});return r;
}
function added(ln,weights,key,at){
  const k=PARTS.get(ln);if(!k||ln.line%1===0||!/^(Over|Under)$/.test(ln.sides[0].name))return null;
  const ms=k.ps.map((l,i)=>meanOf(l,k.cs[i],weights,key,at));if(!ms.every(Boolean))return null;
  const q=comboOver(ln.line,ms.map(x=>x.mu),k.cs,k.link);if(!(q>=.1&&q<=.9))return null;
  return{probs:ln.sides.map(x=>Math.max(.001,(x.name==='Over'?q:1-q)-COMBO_SAFE)),used:[...new Set(ms.flatMap(x=>x.used))],from:{line:k.name,parts:ms}};
}
const carriedM=new WeakMap();
function carried(ln,weights,at){
  if(!KIN.has(ln)&&!PARTS.has(ln))return null;const key=at+JSON.stringify(weights),had=carriedM.get(ln);if(had&&had.key===key)return had.r;
  const r=moved(ln,weights,key,at)||added(ln,weights,key,at);carriedM.set(ln,{key,r});return r;
}
// up: the side that gets less likely as the line goes up. For a handicap the line is the home team's, so that is the away team
function moved(ln,weights,key,at){
  const k=KIN.get(ln);if(!k||k.up==='Over'&&!/^(Over|Under)$/.test(ln.sides[0].name)||!k.c.sd&&ln.line%1===0)return null;
  const far=x=>Math.abs(x.l.line-ln.line);let a=null;for(const x of sharpLines(k.lines,k.up,!!k.c.sd,k.c[4],weights,key,at))if(x.l!==ln&&(!a||(far(x)-far(a)||x.l.line-a.l.line)<0))a=x;
  let r=null;if(a&&(k.c.sd?Math.abs(a.l.line-ln.line)<=(k.c.reach||k.c.sd):Math.abs(a.l.line-ln.line)<=Math.max(1,a.l.line*(k.c[3]||1)))){
    const q=carry(a.l.line,a.p,ln.line,k.c),s=safeOf(k.c);if(q>=.1&&q<=.95)r={probs:ln.sides.map(x=>Math.max(.001,(x.name===k.up?q:1-q)-s)),used:a.b.used,from:a.l}}
  return r;
}
// ── A SECOND OPINION ── One sharp price can be off, mostly on players, where even Pinnacle takes small bets and a 7% margin. So the other bookies
// are asked too: each one's own fair chance, margin out, and the middle answer. Brands on one platform copy each other, so they count once.
// When they see less in a bet than the sharp price does, the answer goes halfway. Taking only the lower one was too strict: on the prices saved on
// 2 Jan 2027, bets Pinnacle liked and the bookies didn't still beat Kalshi and Novig by 1.6% (28 bets), as much as those both liked (1.7%).
// Bookies never raise an edge. Needs CROWD_MIN different platforms. The server has the same sums (crowdOf, halfway).
const BACKUP=['kalshi','novig'];
const halfway=(s,c)=>c==null?s:Math.min(s,(s+c)/2);
const PLATFORM={neds:'ladbrokes',betcha:'ladbrokes',tabtouch:'unibet',palmerbet:'sportsbet',teambet:'betfocus',chasebet:'betfocus'},CROWD_MIN=3;
const ONE_SIDE=1.09; // what a bookie who only offers the Over builds in. Measured on 1,052 real player lines, 2 Jan 2027
const crowds=new WeakMap();
function crowdOf(ln,at){
  const had=crowds.get(ln);if(had&&had.at===at)return had.r;
  const sides=ln.sides,g={},names=new Set(sides.flatMap(s=>Object.keys(s.prices)));
  for(const b of names){if(SHARP[b])continue;const pr=sides.map(s=>{const x=s.prices[b];return x&&!stale(x,at)&&x.p>1?x.p:0});let f=null;
    if(sides.length>1&&pr.every(Boolean))f=fairProbs(pr);else if(sides.length===1){if(pr[0]&&/^(Over|Under)$/.test(sides[0].name))f=[1/pr[0]/ONE_SIDE]}else if(sides.length===2&&/^(Over|Under)$/.test(sides[0].name)){const i=pr[0]?0:1,v=1/pr[i]/ONE_SIDE;if(pr[i])f=i?[1-v,v]:[v,1-v]}
    if(f)(g[PLATFORM[b]||b]=g[PLATFORM[b]||b]||[]).push(f)}
  const all=Object.values(g).map(v=>sides.map((_,i)=>v.reduce((a,x)=>a+x[i],0)/v.length)),mid=i=>{const v=all.map(x=>x[i]).sort((a,b)=>a-b),m=v.length>>1;return v.length%2?v[m]:(v[m-1]+v[m])/2};
  const r=all.length>=CROWD_MIN?{p:sides.map((_,i)=>mid(i)),n:all.length}:null;crowds.set(ln,{at,r});return r;
}
const careful=(ln,bm,i,at)=>{const c=crowdOf(ln,at);return halfway(bm.probs[i],c&&c.p[i])};
// ── MONEY BEHIND THE FAIR PRICE ── US$: the most Pinnacle takes on this line, or what can be bet at an exchange right now. The best source used counts.
// Less than this, or unknown, and the stake is halved and the bet says so. Pinnacle's usual limit on a player is $250 to $500, and a main bet far
// from the middle can be that low too. The server has the same sums (sharpFair, MONEY_MIN).
const MONEY_MIN={main:1000,small:250};
const moneyOf=(ln,used)=>{if(ln.parts){const v=ln.parts.map(x=>moneyOf(x.l,x.used));return v.every(x=>x>0)?Math.min(...v):null}let m=null;for(const b of used){const v=ln.sides.map(s=>s.prices[b]&&s.prices[b].max);if(v.every(x=>x>0))m=Math.max(m||0,Math.min(...v))}return m};
const lowMoney=(m,mk)=>!(m>=(mk==='players'||mk==='more'?MONEY_MIN.small:MONEY_MIN.main));
// ── FURTHER AHEAD ── A bet more than FAR_H hours off ties the money up, so those together never take more than half of what may ride at once. When
// edges are close the sooner bet goes first: each day past the first counts as 0.3% less edge. Only for the order, never for the stake.
const FAR_H=48,rankOf=(e,start,t)=>e-.003*Math.max(0,(Date.parse(start)-t)/864e5-1);
const LASTS={nba:2.5,nbl:2.25,nfl:3.25,nhl:2.75,afl:2.75,nrl:2,soccer:2,ncaab:2.25,ncaaf:3.5}; // hours from the start to the result. The rest vary too much to say
// an exchange price with too little money behind it. weights._min is the least that counts, in US dollars (0 counts everything)
const thin=(b,x,w)=>!!(w&&w._min>0&&EXCH.has(b)&&!(x.max>=w._min));
let tAt='',tMs=0; // one pull's time is asked for again and again, and reading a date is slow
const msOf=at=>{if(at!==tAt){tAt=at;tMs=Date.parse(at)}return tMs};
const ageMin=(x,at)=>x.at&&at?(msOf(at)-(x.ms||Date.parse(x.at)))/60000:0;
function stale(x,at,max){return ageMin(x,at)>(max||STALE_MIN)}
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
      bets.push({g,mk,line:ln.line,name:s.name,book:b,odds:x.p,link:x.link,prob:careful(ln,bm,i,data.at),fair:1/careful(ln,bm,i,data.at),ev:ev(x.p,careful(ln,bm,i,data.at)),used:bm.used});
    }});
  }
  bets.sort((a,b)=>b.ev-a.ev);
  return{bets,priced,unpriced};
}

// ── BET SLIPS ── Several legs from different games in one link, for the bookies whose links can hold more than one.
// Opened for real on 2 Jan 2027: Sportsbet, Unibet and TABtouch filled the slip with both legs. bet365 asks you to log in first, so
// its version is not confirmed. PointsBet and TAB take one leg a link. null = can't be joined.
function joinSlip(book,links){
  if(!links.length||links.some(l=>!l))return null;if(links.length===1)return links[0];
  try{
    if(book==='bet365'){const b=links.map(l=>new URL(l).searchParams.get('bs'));return b.every(x=>/^\d+-\d+~[\d./]+$/.test(x||''))?links[0].split('?')[0]+'?bs='+b.join('|')+'&bet=1':null}
    if(book==='sportsbet'){const s={};for(const l of links){const d=JSON.parse(new URL(l).searchParams.get('data')),k=Object.keys(d.s||{});if(d.t!=='m'||k.length!==1||s[k[0]])return null;s[k[0]]=d.s[k[0]]}
      return links[0].split('?')[0]+'?data='+encodeURIComponent(JSON.stringify({t:'m',r:{},s}))}
    if(book==='unibet'||book==='tabtouch'){const m=links.map(l=>l.match(/^(.+#event\/\d+\?coupon=)single\|(\d+)\|/));return m.every(Boolean)?m[0][1]+'combination|'+m.map(x=>x[2]).join(',')+'||replace':null}
  }catch(e){}
  return null;
}

// ── FEED ── Arbifold's answer into the shape above
// Each side also keeps "ref", the feed's own name for it, which a multi quote needs.
function readPrices(oc){
  const prices={};
  for(const p of oc.prices||[]){
    if(!(p.price>1)||p.single_only)continue;
    prices[String(p.bookmaker).toLowerCase()]={p:+p.price,at:p.read_at||null,ms:p.read_at?Date.parse(p.read_at):0,max:(p.liquidity&&p.liquidity.stake)||null,link:/^https:\/\//.test(p.deep_link||'')?p.deep_link:null,lt:p.link_type||''};
  }
  return prices;
}
// the feed's own fair chance, made from sharp books and exchanges first, then the steadier bookies
const readFair=oc=>{const f=oc.fair&&typeof oc.fair==='object'?oc.fair.prob:oc.fair;return f>0&&f<1?+f:null};
function oddsFromArbifold(res){
  // Only the full game totals: the feed also sends total assists, fouls, threes and so on.
  // The 3-way result is left out, because it settles differently (a draw or overtime loses) from the plain win market.
  const kind={h2h:'h2h',spreads:'spreads',total_points_ou:'totals',total_goals_ou:'totals'},events=[];
  for(const e of res.data||[]){
    const markets={},players={},more={},soccer=GOAL_LEAGUES.has(e.sport),alt=ALT.has(e.sport);
    for(const m of e.markets||[]){
      const stat=m.key.replace(/_ou$/,'');
      if(m.category==='player'&&Object.hasOwn(PLAYERS,stat)){readPlayers(players[stat]=players[stat]||{},m);continue}
      const own=Object.hasOwn(MORE,m.key);
      if(!own&&(m.participant||(m.category&&m.category!=='main')))continue;
      const three=soccer&&m.key==='result_match_3w',k=own?MORE[m.key][1]:three?'h2h':kind[m.key];if(!k)continue;
      const lines=new Map();
      for(const oc of m.outcomes||[]){
        // both sides of a spread share the home team's line, so they pair up
        const name=oc.name||oc.label,l=oc.line==null?null:+oc.line;
        if(soccer&&l!=null&&Math.abs(l%1)!==.5)continue; // a goal line that can tie or half win isn't a plain bet
        const key=k==='spreads'&&name===e.away?0-l:l;
        if(!lines.has(key))lines.set(key,[]);
        lines.get(key).push({name,own:l,fair:readFair(oc),prices:readPrices(oc),ref:{market:m.key,label:oc.label,line:l}});
      }
      const list=[...lines].filter(([,s])=>s.length===(three?3:2)).map(([line,sides])=>alt?{line,sides,alt}:{line,sides});
      if(own){if(list.length)more[m.key]=list}
      else if(list.length&&!markets[k])markets[k]=list;
    }
    if(Object.keys(markets).length||Object.keys(players).length||Object.keys(more).length)events.push({id:String(e.id),home:e.home||'',away:e.away||'',start:e.commence_time,markets,players,more});
  }
  for(const e of res.data||[]){const g=events.find(x=>x.id===String(e.id));if(g)kinOf([g],e.sport)}
  return{at:(res.meta&&res.meta.snapshot_at)||new Date().toISOString(),delay:res.delay_minutes||0,left:res.credits_left==null?null:res.credits_left,events};
}
// Overs come in one market and Unders in another, so they are put back together here: { player: [{ line, sides:[Over, Under] }] }
// Lines that add two players together are left out. A bookie's "10+" is an Over 9.5. Many lines have only the Over.
function readPlayers(into,m){
  for(const oc of m.outcomes||[]){
    if(!oc.player||/ [+&] /.test(oc.player)||oc.line==null||!/^(Over|Under)$/.test(oc.name))continue;
    const line=+oc.line,list=into[oc.player]=into[oc.player]||[];
    let ln=list.find(l=>l.line===line);if(!ln)list.push(ln={line,sides:[]});
    const old=ln.sides.find(s=>s.name===oc.name),prices=readPrices(oc);
    if(old){for(const b in prices)if(!old.prices[b]||prices[b].p>old.prices[b].p)old.prices[b]=prices[b];continue}
    ln.sides.push({name:oc.name,own:line,fair:readFair(oc),prices,ref:{market:m.key,label:oc.label,line}});
    ln.sides.sort((a,b)=>a.name<b.name?-1:1);
  }
}

// ── MULTIS ──
// What a multi is worth, for each kind of promo, per $1 staked. o = its odds, ps = each leg's fair chance, worth = what $1 of bonus bet turns into.
const PROMOS={
  plain:{name:'No promo',hint:'',val:(o,p)=>o*p-1},
  bonus:{name:'Using a bonus bet',hint:"The stake doesn't come back, so longer odds keep more.",val:(o,p)=>(o-1)*p},
  lossback:{name:'Bonus back if it loses',hint:'You get your stake back as a bonus bet if the multi loses.',val:(o,p,ps,c)=>o*p-1+(1-p)*c.worth},
  oneleg:{name:'Bonus back if one leg fails',hint:'You get your stake back as a bonus bet if exactly one leg loses.',val:(o,p,ps,c)=>o*p-1+(ps.length===2?Math.max(0,ps[0]+ps[1]-2*p):oneFails(ps))*c.worth},
  freehit:{name:'Free hit',hint:'You get your stake back as a bonus bet, win or lose.',val:(o,p,ps,c)=>o*p-1+c.worth},
  boost:{name:'Odds boost',hint:'Your winnings are boosted by a set percentage.',val:(o,p,ps,c)=>(1+(o-1)*(1+c.boost))*p-1}};
const oneFails=ps=>ps.reduce((a,x,i)=>a+(1-x)*ps.reduce((b,y,j)=>j===i?b:b*y,1),0);
const multiply=a=>a.reduce((x,y)=>x*y,1);
// The fair chance of one side: your benchmark if it prices the line, otherwise (if allowed) the feed's own fair price, marked rough.
function fairOf(ln,i,o,at){
  const bm=benchmark(ln,o.weights,at,o.raw);if(bm){const c=o.raw?null:crowdOf(ln,at),p=halfway(bm.probs[i],c&&c.p[i]);return{p,used:bm.used,rough:false,sharp:bm.probs[i],crowd:c&&c.p[i],n:c&&c.n,from:bm.from}} // o.raw: one source only, for the gap in a middle and for closing prices
  let f=ln.sides[i].fair;if(!o.fill||!(f>0&&f<1))return null;
  // With few prices to go on, the feed's "fair" is just one bookie's own price, margin and all. That says nothing about value.
  const ps=Object.values(ln.sides[i].prices).map(x=>x.p);if(ps.length<2||Math.abs(f*Math.max(...ps)-1)<.003)return null;
  const sum=ln.sides.length>1&&ln.sides.every(x=>x.fair>0)?ln.sides.reduce((a,x)=>a+x.fair,0):0;if(sum>1)f/=sum;
  return{p:f,used:['feed'],rough:true};
}
// Team totals and half time totals move with the game total, and a half time lead moves with the result.
const groupOf=(mk,x)=>mk==='players'?'p:'+x.player:(mk==='more'?MORE[x.stat][1]:mk)==='totals'?'total':'result';
// Every leg one bookie offers that can be given a fair chance.
// o: { book, markets:Set of h2h|spreads|totals|players, legMin, legMax, from, to, weights, fill, skip:Set of leg ids, maxAge: minutes }
// The feed sometimes can't read a bookie (bet365 most of all) for an hour, so older prices can be let in. Each leg keeps its age.
function legPool(data,props,o){
  const pool=[];
  const add=(g,mk,ln,at,x)=>ln.sides.forEach((sd,i)=>{
    const pr=sd.prices[o.book];if(!pr||stale(pr,at,o.maxAge)||pr.p<o.legMin||pr.p>o.legMax)return;
    const leg={id:[g.id,mk,x?x.stat:'',x?x.player:'',ln.line,sd.name].join('|'),g,mk,ln,i,side:sd,p:pr.p,age:ageMin(pr,at),...x};
    if(o.skip&&o.skip.has(o.book+'|'+leg.id))return;
    const f=fairOf(ln,i,o,at);if(!f)return;
    leg.prob=f.p;leg.used=f.used;leg.rough=f.rough;
    // legs in one group never go in a multi together: they are the same bet in other words, or the same player twice
    leg.group=groupOf(mk,x);
    const others=Object.keys(sd.prices).filter(b=>b!==o.book&&!SHARP[b]&&!stale(sd.prices[b],at)).map(b=>sd.prices[b].p).sort((a,b)=>a-b);
    leg.odd=others.length>1&&pr.p>1.15*others[others.length-1]; // well above every other bookie: often a mistake or an old price
    pool.push(leg);
  });
  for(const g of data.events){
    const t=Date.parse(g.start);if(!(t>o.from&&t<=o.to))continue;
    for(const mk in MARKETS)if(o.markets.has(mk))for(const ln of g.markets[mk]||[])add(g,mk,ln,data.at);
    const pp=o.markets.has('players')&&props[g.id];
    if(pp&&pp.d)for(const stat in pp.d)for(const player in pp.d[stat])for(const ln of pp.d[stat][player])add(g,'players',ln,pp.at,{stat,player});
    const mm=o.markets.has('more')&&o.more&&o.more[g.id];
    if(mm&&mm.d)for(const stat in mm.d)for(const ln of mm.d[stat])add(g,'more',ln,mm.at,{stat,player:''});
  }
  return pool;
}
// The best multis from a pool. o: { n legs, lo, hi, same: one game or different games, promo, worth, boost, top }
// Works through the games (or, inside one game, the players) one at a time, keeping the best few part-built multis for every
// size and odds band. Checked against trying every combination: the top result matches to within a small fraction of a percent.
function findMultis(pool,o){
  const W=.03,KEEP=12,band=x=>Math.floor(Math.log(x)/W),found=[];
  const runs=new Map();for(const l of pool){const k=o.same?l.g.id:'';if(!runs.has(k))runs.set(k,new Map());const gs=runs.get(k),gk=o.same?l.group:l.g.id;if(!gs.has(gk))gs.set(gk,[]);gs.get(gk).push(l)}
  for(const groups of runs.values()){
    if(groups.size<o.n)continue;
    const best=Array.from({length:o.n+1},()=>new Map());best[0].set(0,[{o:1,p:1,f:0,legs:[]}]);
    for(const all of groups.values()){
      const bands=new Map();for(const l of all){const b=band(l.p);if(!bands.has(b))bands.set(b,[]);bands.get(b).push(l)}
      const legs=[...bands.values()].flatMap(a=>a.sort((x,y)=>y.p*y.prob-x.p*x.prob).slice(0,3));
      for(let n=o.n-1;n>=0;n--)for(const part of [...best[n].values()])for(const c of part)for(const l of legs){
        const od=c.o*l.p;if(od>o.hi+1e-9)continue;
        if(n+1===o.n&&od<o.lo-1e-9)continue;
        const p=c.p*l.prob,f=c.f*l.prob+c.p*(1-l.prob),b=band(od),m=best[n+1],e=od*p+(o.promo==='oneleg'?o.worth*f:0); // f: the chance exactly one leg has failed so far
        let a=m.get(b);if(!a)m.set(b,a=[]);
        if(a.length===KEEP&&a[KEEP-1].e>=e)continue;
        let k=a.length;while(k&&a[k-1].e<e)k--;a.splice(k,0,{o:od,p,f,e,legs:[...c.legs,l]});if(a.length>KEEP)a.pop();
      }
    }
    for(const a of best[o.n].values())found.push(...a);
  }
  const val=PROMOS[o.promo].val;
  for(const c of found)c.val=val(c.o,c.p,c.legs.map(l=>l.prob),o);
  found.sort((a,b)=>b.val-a.val);
  // spread the list out: no near copies, and no leg in more than three of them
  const out=[],uses=new Map(),seen=new Set();
  for(const c of found){
    const who=c.legs.map(l=>l.g.id+l.group).sort().join();
    if(seen.has(who)||c.legs.some(l=>(uses.get(l.id)||0)>=3))continue;
    seen.add(who);c.legs.forEach(l=>uses.set(l.id,(uses.get(l.id)||0)+1));c.legs.sort((a,b)=>Date.parse(a.g.start)-Date.parse(b.g.start)||b.prob-a.prob);
    out.push(c);if(out.length>=(o.top||20))break;
  }
  return out;
}
// ── LEGS IN ONE GAME ── How often two legs land together. Each number is how closely two things moved together in real games, against what was
// expected of each: 7,900 NBA team games and 3 NFL seasons (2022-23 to 2025, NFL against the closing line, the newer NFL stats also checked on 2022 and 2026), and 2 NHL seasons. 0 = no link.
// Checked on real NBA games: 20% over your usual points and half your usual rebounds both landed 28.0% of the time. Multiplying says 26.1%, this 28.1%.
// win, total: a player's Over with his own team doing better than expected, and with a high score. self: two Overs by one player.
// near: two different players' Overs, [same team, other team]. Without knowing who plays for whom it is anywhere between the two.
const LINKS={
  nba:{win:{points:.12,rebounds:.09,assists:.13,made_threes:.12,_:.14},total:{points:.18,rebounds:-.06,assists:.14,made_threes:.13,points_assists:.2,rebounds_assists:.03,_:.14},mt:0,
    self:{'assists|points':.13,'points|rebounds':.26,'assists|rebounds':.17,'made_threes|points':.68,'made_threes|rebounds':.09,'assists|made_threes':.08,
      'points|points_rebounds':.95,'points|points_assists':.96,'points|rebounds_assists':.25,'points|points_rebounds_assists':.91,'points_rebounds|rebounds':.59,'points_assists|rebounds':.27,'rebounds|rebounds_assists':.85,'points_rebounds_assists|rebounds':.58,'assists|points_rebounds':.16,'assists|points_assists':.43,'assists|rebounds_assists':.76,'assists|points_rebounds_assists':.43,'made_threes|points_rebounds':.62,'made_threes|points_assists':.63,'made_threes|rebounds_assists':.10,'made_threes|points_rebounds_assists':.58,'points_assists|points_rebounds':.92,'points_rebounds|rebounds_assists':.52,'points_rebounds|points_rebounds_assists':.97,'points_assists|rebounds_assists':.44,'points_assists|points_rebounds_assists':.96,'points_rebounds_assists|rebounds_assists':.65,_:.1},near:{'points|points':[-.02,.03],'points|rebounds':[.02,-.01],'assists|points':[.09,.02],'made_threes|points':[-.02,.01],'points|points_rebounds':[-.01,.03],'points|points_assists':[0,.04],'points|rebounds_assists':[.06,0],'points|points_rebounds_assists':[.01,.03],'rebounds|rebounds':[-.01,.02],'assists|rebounds':[.01,-.01],'made_threes|rebounds':[.01,-.02],'points_rebounds|rebounds':[.01,0],'points_assists|rebounds':[.02,-.01],'rebounds|rebounds_assists':[0,.01],'points_rebounds_assists|rebounds':[.02,0],'assists|assists':[-.03,.01],'assists|made_threes':[.08,.01],'assists|points_rebounds':[.07,.01],'assists|points_assists':[.07,.02],'assists|rebounds_assists':[-.01,0],'assists|points_rebounds_assists':[.07,.02],'made_threes|made_threes':[0,0],'made_threes|points_rebounds':[-.02,0],'made_threes|points_assists':[0,.01],'made_threes|rebounds_assists':[.05,-.01],'made_threes|points_rebounds_assists':[0,.01],'points_rebounds|points_rebounds':[0,.02],'points_assists|points_rebounds':[.01,.03],'points_rebounds|rebounds_assists':[.05,.01],'points_rebounds|points_rebounds_assists':[.01,.03],'points_assists|points_assists':[.02,.04],'points_assists|rebounds_assists':[.05,0],'points_assists|points_rebounds_assists':[.03,.03],'rebounds_assists|rebounds_assists':[-.01,.01],'points_rebounds_assists|rebounds_assists':[.05,.01],'points_rebounds_assists|points_rebounds_assists':[.03,.03],
      _:[-.03,.09]}},
  nfl:{win:{passing_yards:.12,rushing_yards:.25,receiving_yards:.05,receptions:-.03,passing_touchdown:.32,passing_touchdowns:.32,touchdowns:.19,passing_completions:0,passing_attempts:.16,interceptions_thrown:.29,rushing_attempts:.28,rushing_yards_receiving_yards:.12,field_goals_made:.2,_:.1},total:{passing_yards:.33,rushing_yards:.07,receiving_yards:.19,receptions:.11,passing_touchdown:.46,passing_touchdowns:.46,touchdowns:.23,passing_completions:.17,passing_attempts:.1,interceptions_thrown:0,rushing_attempts:.03,rushing_yards_receiving_yards:.16,field_goals_made:0,_:.1},mt:.05,
    self:{'passing_touchdowns|passing_yards':.47,'receiving_yards|receptions':.77,'rushing_yards|touchdowns':.39,'receiving_yards|touchdowns':.38,'receptions|touchdowns':.29,'passing_yards|rushing_yards':.05,
      // rushing + receiving yards as measured on running backs, who most of those lines are for
      'passing_attempts|passing_completions':.87,'passing_completions|passing_yards':.77,'passing_attempts|passing_yards':.68,'passing_completions|passing_touchdowns':.32,'passing_attempts|passing_touchdowns':.18,
      'interceptions_thrown|passing_attempts':.23,'interceptions_thrown|passing_completions':.12,'interceptions_thrown|passing_yards':.08,'interceptions_thrown|passing_touchdowns':-.08,
      'rushing_attempts|rushing_yards':.73,'rushing_attempts|touchdowns':.32,'rushing_yards|rushing_yards_receiving_yards':.87,'receiving_yards|rushing_yards_receiving_yards':.5,'receptions|rushing_yards_receiving_yards':.34,
      'rushing_attempts|rushing_yards_receiving_yards':.67,'rushing_yards_receiving_yards|touchdowns':.42,_:0},
    near:{'passing_yards|receiving_yards':[.38,.06],'passing_yards|receptions':[.28,.01],'passing_yards|touchdowns':[.13,.05],'passing_touchdowns|receiving_yards':[.18,.08],'passing_touchdowns|touchdowns':[.27,.04],'passing_touchdowns|receptions':[.11,.08],
      'passing_yards|rushing_yards':[-.08,.02],'rushing_yards|rushing_yards':[.01,-.14],'touchdowns|touchdowns':[-.06,.02],'receptions|receptions':[.03,-.01],'receiving_yards|receptions':[.02,.01],'receiving_yards|receiving_yards':[.02,.03],'receiving_yards|rushing_yards':[-.03,0],'receptions|rushing_yards':[-.05,-.01],'rushing_yards|touchdowns':[.01,-.02],
      'passing_completions|receptions':[.36,-.02],'passing_completions|receiving_yards':[.26,.03],'passing_attempts|receptions':[.31,-.03],'passing_attempts|receiving_yards':[.23,.02],
      'passing_completions|rushing_yards':[-.12,0],'passing_attempts|rushing_yards':[-.16,.06],'passing_completions|rushing_attempts':[-.09,-.05],'passing_attempts|rushing_attempts':[-.13,.03],'passing_completions|touchdowns':[.05,.05],'passing_attempts|touchdowns':[-.01,.06],
      'passing_yards|rushing_yards_receiving_yards':[.26,.05],'passing_completions|rushing_yards_receiving_yards':[.17,.02],'passing_attempts|rushing_yards_receiving_yards':[.12,.04],'passing_touchdowns|rushing_yards_receiving_yards':[.15,.05],
      'passing_completions|passing_touchdowns':[.05,.13],'passing_attempts|passing_touchdowns':[.05,.13],'passing_touchdowns|passing_yards':[.05,.14],'interceptions_thrown|rushing_attempts':[-.08,.1],'interceptions_thrown|rushing_yards':[-.06,.06],'interceptions_thrown|touchdowns':[-.07,.03],'rushing_attempts|rushing_attempts':[-.04,-.24],'rushing_attempts|rushing_yards':[.02,-.17],
      'field_goals_made|passing_touchdowns':[-.19,-.03],'field_goals_made|interceptions_thrown':[-.11,.16],'field_goals_made|rushing_attempts':[.17,-.1],'field_goals_made|rushing_yards':[.11,-.11],'field_goals_made|touchdowns':[-.08,-.03],'field_goals_made|passing_attempts':[.11,.03],'field_goals_made|passing_yards':[.08,-.02],'field_goals_made|passing_completions':[.08,-.02],_:[-.05,.05]}},
  nhl:{win:{goals:.23,assists:.26,points:.34,shots_on_goal:.02,_:.2},total:{goals:.21,assists:.26,points:.33,shots_on_goal:.05,_:.2},mt:0,
    self:{'goals|points':.65,'assists|points':.79,'goals|shots_on_goal':.33,'points|shots_on_goal':.21,_:0},near:{'assists|goals':[.15,0],'goals|points':[.12,-.01],'assists|points':[.16,0],'points|points':[.2,0],'assists|assists':[.09,0],'goals|goals':[0,-.01],_:[-.02,.03]}}};
LINKS.nbl=LINKS.nba;
// Who plays for whom, from public team lists (odds-teams.json: sport, team, names in small letters with nothing else in them). Only a player on exactly
// one of the two teams in the game counts, so a trade or an old list leaves things unknown rather than wrong. After 60 days it isn't used.
let ROSTER={};const plain=new Map(),teamSets=new Map();
const plainName=n=>{let v=plain.get(n);if(v===undefined)plain.set(n,v=String(n).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g,'').replace(/[^a-z]/g,''));return v};
const useTeams=(t,now=Date.now())=>{teamSets.clear();linkMemo.clear();ROSTER=t&&now-Date.parse(t.at)<60*864e5?t:{}};
const onTeam=(sport,team,n)=>{const k=sport+'|'+team;let v=teamSets.get(k);if(!v){const l=(ROSTER[sport]||{})[team];teamSets.set(k,v=new Set(typeof l==='string'?l.split(','):[]))}return v.has(n)};
// 1 his team is at home, -1 away, 0 not known
const teamSide=(g,player)=>{if(!ROSTER[g.sport]||!player)return 0;const n=plainName(player),h=onTeam(g.sport,g.home,n),a=onTeam(g.sport,g.away,n);return h===a?0:h?1:-1};
const linkMemo=new Map(); // the same two legs come up in hundreds of combinations
// what one leg leans on: which number, and whether it wants it higher (1) or lower (-1). The home side's margin is the number behind a line or a win
const leanOf=l=>{const more=l.mk==='more',m=more?MORE[l.stat]:null,kind=more?m[1]:l.mk,nm=l.side.name,part=m?m[0]:'';
  if(l.mk==='players')return{k:'p',who:l.player,st:l.stat.replace(/^player_/,''),d:nm==='Over'?1:-1};
  if(kind==='totals')return/team$/.test(part)?{k:part[0]==='H'?'th':'ta',d:nm==='Over'?1:-1}:{k:'t',part,d:nm==='Over'?1:-1};
  return{k:'m',part,d:nm===l.g.home?1:-1}};
// the link between two legs landing, as [least, most]. 2 or -2: the same number twice, so they can be worked out exactly
function linkOf(a,b){
  const x=leanOf(a),y=leanOf(b),L=LINKS[a.g.sport]||LINKS.nba,d=x.d*y.d,out=(lo,hi=lo)=>d>0?[lo,hi]:[-hi,-lo];
  if(x.k==='p'&&y.k==='p'){const k=[x.st,y.st].sort().join('|');if(x.who===y.who){if(x.st===y.st)return out(2);if(L.self[k]!=null)return out(L.self[k]);
      const P=['points','rebounds','assists'].filter(z=>x.st.includes(z)&&y.st.includes(z));return out(P.length?.85:L.self._)}
    const near=L.near[k],s=near?teamSide(a.g,x.who)*teamSide(b.g,y.who):0;return s?out(near[s>0?0:1]):out(...(near?[Math.min(...near),Math.max(...near)]:L.near._))}
  if(y.k==='p')return linkOf(b,a);
  if(x.k==='p'){const w=L.win[x.st]??L.win._,t=L.total[x.st]??L.total._;if(y.k==='m'){const s=teamSide(a.g,x.who);return s?out(w*s):[-Math.abs(w),Math.abs(w)]}return out(t*(y.part||y.k!=='t'?.6:1))}
  if(x.k===y.k)return x.part===y.part?out(2):out(.7); // a half is about half of the game it sits in
  if(x.k==='m'&&y.k==='t'||x.k==='t'&&y.k==='m')return out(x.part===y.part?L.mt:0);
  if(x.k[0]==='t'&&y.k[0]==='t')return x.k==='t'||y.k==='t'?out(.7):out(0);
  const th=x.k==='m'?y.k:x.k;return th==='th'?out(.7):out(-.7); // one team's own score against the margin
}
const Phi=z=>z<-8?0:z>8?1:bell(z),phi=z=>Math.exp(-z*z/2)*.3989422804;
const zOf=p=>{let lo=-8,hi=8;for(let i=0;i<46;i++){const m=(lo+hi)/2;if(Phi(m)<p)lo=m;else hi=m}return(lo+hi)/2};
// the chance both land, when each lands p and q of the time and they move together by r
function bothLand(p,q,r){
  if(r>=.98)return Math.min(p,q);if(r<=-.98)return Math.max(0,p+q-1);if(Math.abs(r)<.005)return p*q;
  const a=zOf(p),b=zOf(q),s=Math.sqrt(1-r*r),n=48,lo=-7,h=(a-lo)/n;let t=0;
  for(let i=0;i<=n;i++){const x=lo+i*h;t+=(i===0||i===n?1:i%2?4:2)*phi(x)*Phi((b-r*x)/s)}
  return Math.min(p,q,Math.max(p+q-1,t*h/3));
}
// 2 or 3 legs together. lo is the careful answer, hi what it could be if every unsure link goes the right way. one: the chance exactly one leg loses
function allLand(legs){
  const memo=(a,b,k)=>{const r=linkOf(a,b)[k],q=a.prob<b.prob?[a.prob,b.prob]:[b.prob,a.prob],id=q[0].toFixed(5)+q[1].toFixed(5)+r;let v=linkMemo.get(id);if(v===undefined){if(linkMemo.size>40000)linkMemo.clear();linkMemo.set(id,v=bothLand(q[0],q[1],r))}return v};
  const n=legs.length,ps=legs.map(l=>l.prob),pair=(i,j,k)=>legs[i].g.id!==legs[j].g.id?ps[i]*ps[j]:memo(legs[i],legs[j],k);
  const sum=k=>{if(n===1)return{all:ps[0],one:1-ps[0]};if(n===2){const b=pair(0,1,k);return{all:b,one:ps[0]+ps[1]-2*b}}
    const a=pair(0,1,k),b=pair(0,2,k),c=pair(1,2,k),all=Math.max(0,a+b-ps[0],a+c-ps[1],b+c-ps[2],Math.min(a,b,c,a*b*c/(ps[0]*ps[1]*ps[2])));return{all,one:Math.max(0,a+b+c-3*all)}};
  const lo=sum(0),hi=sum(1);return{p:lo.all,hi:hi.all,one:lo.one};
}
// ── MULTIS FOR AN OFFER ── "I need a 2 leg multi for a free hit", or 3 legs where one may fail. One leg the bookie pays too much on, and short ones
// to fill it up. o: {n, lo, hi: total odds, same: one game, promo, worth, legMax: a short leg is this or under, top, cover: two legs may be on the same
// number when one of them always lands}. Each: {legs, o: legs multiplied, p, hi, one, fair, guess: about what the bookie should show, min: the lowest price worth taking, val, shape: 'edge'|'even'}
const SGM_CUT=.92; // bookies keep more on a same game multi than on its legs. A guess: bet365's can't be read, so the real price is always typed in
const SHORT=1.45,GOOD={freehit:.6,oneleg:.2,lossback:.2};
// one player's points + rebounds with his rebounds is partly the same bet twice, which bookies refuse or cut
const shared=(x,y)=>x.includes(y.slice(7))||y.includes(x.slice(7))||['points','rebounds','assists'].some(k=>x.includes(k)&&y.includes(k));
function offerMultis(pool,o){
  const runs=new Map(),found=[],ev_=l=>l.p*l.prob;
  for(const l of pool){if(l.odd||!(l.prob>0))continue;const k=o.same?l.g.id:'';if(!runs.has(k))runs.set(k,[]);runs.get(k).push(l)}
  const clash=(a,b)=>{if(a.g.id!==b.g.id)return false;const r=linkOf(a,b)[0];if(Math.abs(r)<1.5)return a.group===b.group&&a.mk==='players'&&(Math.abs(r)>.6||shared(a.stat,b.stat));return!(o.cover&&r<0&&a.p<=SHORT&&b.p<=SHORT)}; // two short legs on one number, set so that one of them always lands
  const cheap=(v,n)=>v.sort((a,b)=>ev_(b)-ev_(a)).slice(0,n);
  for(const ls of runs.values()){
    // the edge has to be one Pinnacle or the exchanges back up. A guess will do for a short leg
    const three=o.n>2,edge=cheap(ls.filter(l=>!l.rough&&l.p>1.3),three?14:24),any=[...new Set([...edge,...cheap(ls.filter(l=>l.p<=SHORT),three?24:40),...(o.cover?cheap(ls.filter(l=>l.p<=SHORT&&l.mk!=='players'),14):[])])];
    const try_=legs=>{const od=multiply(legs.map(l=>l.p));if(od>o.hi*(o.same?1.6:1)||od<o.lo*(o.same?.6:1))return;
      const a=allLand(legs),ind=multiply(legs.map(l=>l.prob)),guess=Math.max(...legs.map(l=>l.p),od*ind/Math.max(a.p,1e-9)*(o.same?SGM_CUT:1));if(guess<o.lo-1e-9||guess>o.hi+1e-9||!(a.p>0))return;
      const rest=legs.slice(1),shape=rest.every(l=>l.p<=SHORT)?'edge':'even',c={legs,o:od,p:a.p,hi:a.hi,one:a.one,fair:1/a.p,guess,shape,rough:a.hi/a.p>1.12};
      c.val=offerVal(o.promo,guess,c,o);c.min=Math.max(o.lo,(1+(ifLoses(o)&&o.promo==='freehit'?.4:GOOD[o.promo])-o.worth*(o.promo==='oneleg'?a.one:ifLoses(o)?1-a.p:1))/a.p);found.push(c)};
    for(const a of edge)for(let i=0;i<any.length;i++){const b=any[i];if(b===a||clash(a,b)||edge.includes(b)&&edge.indexOf(b)<edge.indexOf(a))continue;if(o.n===2){try_([a,b]);continue}
      for(let j=i+1;j<any.length;j++){const c=any[j];if(c!==a&&!clash(a,c)&&!clash(b,c)&&!(edge.includes(c)&&edge.indexOf(c)<edge.indexOf(a))&&(o.same||new Set([a.g.id,b.g.id,c.g.id]).size===3))try_([a,b,c])}}
  }
  found.sort((a,b)=>b.val-a.val);
  // what was asked for first: one edge and short legs. No edge leg more than once, no short leg more than twice
  const pickFrom=(l,n)=>{const out=[],uses=new Map(),first=new Set();for(const c of l){if(first.has(c.legs[0].id)||c.legs.slice(1).some(x=>(uses.get(x.id)||0)>=2))continue;first.add(c.legs[0].id);c.legs.slice(1).forEach(x=>uses.set(x.id,(uses.get(x.id)||0)+1));out.push(c);if(out.length>=n)break}return out};
  const list=pickFrom(found.filter(c=>c.shape==='edge'),o.top||4),even=pickFrom(found.filter(c=>c.shape==='even'),1)[0]||null;
  return{list,even,n:found.length};
}
// what an offer is worth for each $1 at price q
// A free hit's bonus comes back win or lose, or with some bookies only if it loses (o.back is 'lose'), which is worth less.
const ifLoses=o=>o.promo==='lossback'||o.promo==='freehit'&&o.back==='lose';
const offerVal=(promo,q,c,o)=>promo==='oneleg'?q*c.p-1+c.one*o.worth:PROMOS[ifLoses({...o,promo})?'lossback':promo].val(q,c.p,c.legs.map(l=>l.prob),o);
// Legs in one game affect each other. When bookies have priced the multi, how far their prices sit from their own legs multiplied
// shows by how much. A lower multi price can mean the legs help each other, or just more margin, and there is no telling which.
// So it can only bring the chance down, never up, and it stays marked rough.
function sameGameChance(product,quoted){
  const r=quoted.map(q=>+q.ratio).filter(x=>x>.3&&x<3).sort((a,b)=>a-b);
  return r.length<3?null:Math.min(.99,product/Math.max(1,r[Math.ceil((r.length-1)*.75)]));
}

// ── BOOKIE NAMES ── "Sportsbet AM" and "Sportsbet" in the tracker both mean the feed's "sportsbet"
const norm=s=>String(s||'').toLowerCase().replace(/\(.*?\)|\.com(\.au)?|[^a-z0-9 ]/g,'').trim();
function sameBook(tracker,feed){
  const f=norm(feed.replace(/_/g,' ')).replace(/ (au|aus)$/,'').replace(/ /g,''),words=norm(tracker).split(/\s+/);
  if(!f||!words[0])return false;
  const is=w=>w===f||w+'s'===f; // "Allbet" is the feed's "allbets"
  return is(words.join(''))||words.length>1&&words[words.length-1].length<=3&&is(words.slice(0,-1).join(''));
}
const NICE={tab:'TAB',tabtouch:'TABtouch',pointsbet:'PointsBet',betr:'Betr',betright:'BetRight',bet365:'bet365',playup:'PlayUp',palmerbet:'PalmerBet'};
const bookName=b=>SHARP[b]||NICE[b]||b.replace(/_/g,' ').replace(/\b[a-z]/g,c=>c.toUpperCase());

// ── TWO BOOKIES AT ONCE ── (Starter plan: these need prices with no delay)
// Each item: { g, mk, stat, player, at, lines }. o.ok(book, price, at) says which prices may be used.
const top2=(sd,at,ok)=>Object.keys(sd.prices).filter(b=>!SHARP[b]&&ok(b,sd.prices[b],at)).map(b=>({p:sd.prices[b].p,b})).sort((a,b)=>b.p-a.p).slice(0,2);
// best price on each side at two different bookies. If one bookie is best on both, its next best rival takes one side.
const pairUp=(x,y)=>{let top=null;for(const a of x)for(const b of y)if(a.b!==b.b){const back=1/(1/a.p+1/b.p);if(!top||back>top.back)top={a,b,back}}return top};
// Backing every side of one line so the result doesn't matter. profit is per $1 staked in total; just below zero is a low hold.
function findArbs(items,o){
  const out=[];
  for(const it of items)for(const ln of it.lines){
    if(ln.sides.length!==2)continue;
    const t=pairUp(top2(ln.sides[0],it.at,o.ok),top2(ln.sides[1],it.at,o.ok));if(!t||t.back-1<o.min)continue;
    const{a,b,back}=t;
    out.push({...it,profit:back-1,legs:[{ln,i:0,...a,share:back/a.p},{ln,i:1,...b,share:back/b.p}]});
  }
  return out.sort((x,y)=>y.profit-x.profit);
}
// Two different lines with a gap between them: land in the gap and both win. hit = chance of that, cost = what a miss loses.
function findMiddles(items,o){
  const out=[];
  for(const it of items){
    const kind=it.mk==='more'?MORE[it.stat][1]:it.mk;if(kind==='h2h')continue;
    const ls_=it.lines.filter(l=>l.sides.length===2||it.mk==='players').map(ln=>{
      // "low" wins above the line. For a spread, the home side at line L wins when home wins by more than -L.
      const lo=kind==='spreads'?ln.sides.findIndex(x=>x.name===it.g.home):ln.sides.findIndex(x=>x.name==='Over');
      const hi=kind==='spreads'?ln.sides.findIndex(x=>x.name===it.g.away):ln.sides.findIndex(x=>x.name==='Under');
      const at=kind==='spreads'?-ln.line:ln.line;
      return{ln,lo,hi,at,over:lo<0?[]:top2(ln.sides[lo],it.at,o.ok),under:hi<0?[]:top2(ln.sides[hi],it.at,o.ok)}});
    let top=null;
    for(const a of ls_)if(a.over.length)for(const b of ls_){
      if(!(b.at>a.at)||!b.under.length)continue;
      // at least one whole number has to sit strictly between the two lines
      if(!(Math.ceil(b.at)-1>=Math.floor(a.at)+1))continue;
      const t=pairUp(a.over,b.under);if(!t)continue;
      const{back}=t;if(back-1<o.min)continue;
      if(a.fa===undefined)a.fa=o.fair(a.ln,a.lo,it.at);if(b.fb===undefined)b.fb=o.fair(b.ln,b.hi,it.at);const{fa}=a,{fb}=b;if(!fa||!fb)continue;
      const hit=fa.p+fb.p-1;if(!(hit>0))continue;
      const e=back-1+hit*back,c={...it,cost:back-1,hit,win:2*back-1,e,rough:fa.rough||fb.rough,legs:[{ln:a.ln,i:a.lo,...t.a,share:back/t.a.p},{ln:b.ln,i:b.hi,...t.b,share:back/t.b.p}]};
      if(!top||e>top.e)top=c; // one for each game and stat, the best gap
    }
    if(top)out.push(top);
  }
  return out.sort((x,y)=>y.e-x.e);
}
// ── WHO IS ON WHICH LINE ── For one bet (one player's points, one game's spread): the line most bookies use, and who is off it.
// kind: spreads (a line belongs to the home team) or anything else (Over and Under). ok(book, price, at) says which prices count.
// A bookie is only "different" when it prices both sides, and has nothing at the usual line. Ladders like 20+, 25+, 30+ don't count.
function lineMap(lines,o){
  const two=lines.filter(l=>l.sides.length===2),on=(l,b)=>l.sides.every(x=>x.prices[b]&&o.ok(b,x.prices[b],o.at)),own={},votes=new Map();
  const names=new Set(two.flatMap(l=>l.sides.flatMap(x=>Object.keys(x.prices))));
  for(const b of names){if(SHARP[b])continue;let top=null,gap=9;
    for(const l of two)if(on(l,b)){const d=Math.abs(1/l.sides[0].prices[b].p-1/l.sides[1].prices[b].p);if(d<gap-1e-9){gap=d;top=l}}
    if(top)own[b]={ln:top}}
  for(const b in own)votes.set(own[b].ln,(votes.get(own[b].ln)||0)+1);
  let most=null;const mid=[...votes].flatMap(([l,n])=>Array(n).fill(l.line)).sort((a,b)=>a-b),m=mid[mid.length>>1];
  for(const[l,n]of votes)if(!most||n>votes.get(most)||n===votes.get(most)&&Math.abs(l.line-m)<Math.abs(most.line-m))most=l;
  const out={most,n:most?votes.get(most):0,books:own,diff:[]};
  if(!most||out.n<3)return out; // too few to call anything usual
  const side=(l,nm)=>l.sides.findIndex(x=>x.name===nm),up=o.kind==='spreads'?o.home:'Under',down=o.kind==='spreads'?o.away:'Over';
  for(const b in own){const ln=own[b].ln;if(ln===most||on(most,b))continue;
    // a higher line helps the home team in a spread, and the Under in a total
    const nm=ln.line>most.line?up:down,i=side(ln,nm);if(i<0)continue;
    // the best anyone else pays for the same side at the usual, harder line
    let other=null;const j=side(most,nm);
    for(const c in most.sides[j].prices){const q=most.sides[j].prices[c];if(c!==b&&!SHARP[c]&&o.ok(c,q,o.at)&&(!other||q.p>other.p))other={p:q.p,b:c}}
    own[b].diff=true;const price=ln.sides[i].prices[b].p;
    out.diff.push({b,ln,i,name:nm,gap:Math.abs(ln.line-most.line),p:price,other,beats:!!other&&price>=other.p});
  }
  return out;
}
// ── CASHING IN A PROMO ── Bet the promo at its bookie and the other side at another bookie, so the result doesn't matter.
// t: bonus (stake not returned) | lossback (stake back as a bonus if it loses) | boost (bigger winnings) | turn (only the turnover counts)
// For a stake of 1: what comes back if the promo bet wins, and what is already in hand if it loses.
const promoLegs=(t,a,c)=>({win:t==='bonus'?a-1:t==='boost'?(a-1)*(1+c.boost):a-1,lose:t==='bonus'?0:t==='lossback'?c.worth-1:-1});
// other = the price on the other side. hedge = what to put on it, keep = what is left whichever side wins. Both per $1 of promo.
function hedgeBook(t,a,other,c){const{win,lose}=promoLegs(t,a,c),h=(win-lose)/other;return{hedge:h,keep:win-h}}
// The same with a Betfair lay. com = commission on winnings. risk = what the lay can cost.
function hedgeLay(t,a,lay,com,c){const{win,lose}=promoLegs(t,a,c),h=(win-lose)/(lay-com);return{hedge:h,keep:lose+h*(1-com),risk:h*(lay-1)}}
// The best pairs for one promo. o: { type, at(book) is the promo's bookie, with(book) may take the other side, lo, hi odds, worth, boost, ok }
function findPromo(items,o){
  const out=[];
  for(const it of items){let top=null;
    for(const ln of it.lines){if(ln.sides.length!==2)continue;
      for(const i of[0,1]){const A=ln.sides[i].prices,B=ln.sides[1-i].prices;
        for(const a in A){if(SHARP[a]||!o.at(a)||!(A[a].p>=o.lo&&A[a].p<=o.hi)||!o.ok(a,A[a],it.at))continue;
          let b='';for(const x in B)if(x!==a&&!SHARP[x]&&(!b||B[x].p>B[b].p)&&o.with(x)&&o.ok(x,B[x],it.at))b=x; // a better price on the other side always keeps more
          if(!b)continue;const h=hedgeBook(o.type,A[a].p,B[b].p,o);if(o.most&&h.hedge>o.most)continue;if(!top||h.keep>top.keep)top={...it,...h,ln,i,a,b,pa:A[a].p,pb:B[b].p}}}}
    if(top)out.push(top)}
  return out.sort((x,y)=>y.keep-x.keep);
}
// ── A BONUS BET ON ITS OWN ── One straight bet with a bonus, where the stake doesn't come back, so longer odds keep more of it.
// keep = what $1 of bonus is worth on average, counting only half of any edge. o: { at(book), ok(book,x,at), lo, hi, weights }
const bonusKeep=(p,odds)=>(odds-1)*(p*odds>1?(1+(p*odds-1)/2)/odds:p);
function findBonus(items,o){
  const out=[];
  for(const it of items)for(const ln of it.lines){const bm=benchmark(ln,o.weights,it.at);if(!bm)continue;
    ln.sides.forEach((sd,i)=>{for(const b in sd.prices){const x=sd.prices[b];if(SHARP[b]||!o.at(b)||!(x.p>=o.lo&&x.p<=o.hi)||!o.ok(b,x,it.at))continue;
      const rest=Object.keys(sd.prices).filter(y=>y!==b&&!SHARP[y]&&!stale(sd.prices[y],it.at)).map(y=>sd.prices[y].p);
      const p=careful(ln,bm,i,it.at);if(!(p>0)||ev(x.p,bm.probs[i])>TOO_GOOD||rest.length>1&&x.p>1.15*Math.max(...rest))continue; // far above everyone else is a mistake or an old price
      out.push({...it,ln,i,side:sd,book:b,p:x.p,prob:p,fair:1/p,keep:bonusKeep(p,x.p),few:!crowdOf(ln,it.at)})}})}
  return out;
}
const TOO_GOOD=.15; // real edges are rarely this big. A wrong or old price usually is.
// ── WHAT A MONTH LOOKS LIKE ── edge = the edge shown, hold = how much of it is real. Bets are treated as separate.
const bell=z=>{const t=1/(1+.2316419*Math.abs(z)),d=.3989423*Math.exp(-z*z/2),p=d*t*(.3193815+t*(-.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return z>0?1-p:p};
function outlook({bets,stake,edge,hold,odds}){const n=bets*30,e=edge*hold,p=Math.min(.99,(1+e)/odds),mean=n*stake*e,sd=stake*Math.sqrt(n)*odds*Math.sqrt(p*(1-p));return{n,turn:n*stake,mean,sd,lo:mean-1.28*sd,hi:mean+1.28*sd,losing:losing(n,p,odds)}}
// chance that n bets at these odds, all the same stake, end up behind: every possible number of wins added up
function losing(n,p,odds){let l=n*Math.log(1-p),t=0;for(let w=0;w*odds<n-1e-9;w++){t+=Math.exp(l);l+=Math.log((n-w)/(w+1)*p/(1-p))}return Math.min(1,t)}
// ── KELLY ── k: {bank, frac: 4 for a quarter, cap: most of the bank on one bet in %, open: $ already riding, per: {game id: $ riding on it}}.
// Goes down the bets in order, best first, as if each one is placed before the next: never more than the cap on one bet, twice that on one
// game, or KELLY_ALL of the bank at once. Rounds down to a normal looking amount. 0 = don't bet. The server has the same sums (stakesFor).
const KELLY_ALL=.2;
const kellyRound=x=>{if(x<5)return 0;const st=x>=200?25:x>=100?10:5;return Math.floor(x/st+1e-9)*st};
// under 1.50 a small slip in the fair price swings the stake a lot, so those never go over 2%
// thin: how many doubts there are about the fair price (too few bookies to check it against, too little money behind it). Each one halves the stake.
// far: starts more than FAR_H hours from now
const kellyWant=(k,odds,fair,thin)=>k.bank>0&&odds>1&&fair>1&&odds>fair?Math.pow(.5,+thin||0)*Math.min((odds/fair-1)/(odds-1)/k.frac,(odds<1.5?Math.min(k.cap,2):k.cap)/100)*k.bank:0;
function kellyStakes(k,bets){
  let room=Math.max(0,k.bank*KELLY_ALL-(k.open||0));const per={...(k.per||{})};
  return bets.map(b=>{const s=kellyRound(Math.min(kellyWant(k,b.odds,b.fair,b.thin),b.far?room-k.bank*KELLY_ALL/2:room,Math.max(0,k.bank*k.cap/50-(per[b.game]||0))));room-=s;per[b.game]=(per[b.game]||0)+s;return s});
}
const api={useTeams,teamSide,benchmark_:direct,carry,CARRY,kinOf,averageFor,moreThan,offerMultis,allLand,bothLand,linkOf,moneyOf,lowMoney,rankOf,MONEY_MIN,kellyStakes,kellyWant,kellyRound,joinSlip,findPromo,findBonus,bonusKeep,hedgeBook,hedgeLay,outlook,lineMap,findArbs,findMiddles,MORE,fairProbs,benchmark,findBets,oddsFromArbifold,sameBook,bookName,ev,SHARP,PROMOS,legPool,findMultis,oneFails,sameGameChance,fairOf,crowdOf,CROWD_MIN};
if(typeof module!=='undefined'&&module.exports){module.exports=api;return}

// ── SCREEN ──
// Three pages (Multis, Best bets, Games) and Settings. A bet, multi, game or player opens on a page of its own.
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PRESETS={
  pinnacle:['Pinnacle','The sharpest bookie. When it has no price, Kalshi and Novig are used instead.',{pinnacle:100}],
  mix:['Sharp mix','60% Pinnacle, 20% Kalshi, 20% Polymarket. Covers more lines, a little less reliable.',{pinnacle:60,kalshi:20,polymarket:20}],
  custom:['Custom','Choose how much each source counts.',null]};
const PAGES=[['multis','Multis'],['bets','Best bets'],['games','Games']];
const KINDS={...MARKETS,players:'Players',more:'Halves'};
const BOOST_OK=.2;       // a boost this big usually beats the margin in a multi
const PICK_LEG=1.867;    // Bet Sniper's published cut-off for a leg in a 3 leg Pick'em
const FIND={book:'bet365',n:2,lo:2,hi:4,same:false,game:'',promo:'plain',worth:75,boost:25,stake:50,legMin:1.2,legMax:10,hours:48,mk:['h2h','spreads','totals','players'],scan:4,more:false};
// the bets a coach always wants to take. Kept here and with the odds-feed function, which uses the same rules for messages
const MY={sports:['nba','nfl'],kinds:['h2h','spreads','totals','players'],who:'mine',minEv:2,minOdds:1.5,maxOdds:4,hours:168,worth:1,stake:50,from:7,to:23,every:10,arbs:1};
// the two multi offers worth building for, with the limits each bookie usually sets. Shortest leg and totals are Alex's own numbers, 2 Jan 2027: always check the promo's terms
const OFFER={freehit:{book:'bet365',back:'lose',n:2,lo:3,hi:6,legMin:1.1,stake:50,same:true,mk:['h2h','spreads','totals','players'],stat:'',game:'',hours:48},oneleg:{book:'bet365',n:3,lo:2,hi:10,legMin:1.1,stake:50,same:true,mk:['h2h','spreads','totals','players'],stat:'',game:'',hours:48}};
const DEF={page:'multis',sport:'nba',market:'h2h',preset:'pinnacle',custom:{pinnacle:60,kalshi:20,polymarket:20},fill:true,my:MY,mySet:0,myFirst:false,myGone:[],now:null,last:null,okDay:'',bonNo:{},offers:[],wSport:'',wKind:'',kOn:1,kOwn:0,kBank:0,kFrac:0,kCap:5,kPick:0,h72:1,wk:1,minMoney:250,minEv:2,maxOdds:4,hours:168,go:'',book:'',auto:0,arbT:0,every:true,off:[],hid:[],list:[],lBud:0,lMix:'both',lCash:0,b0:1,lBook:'mine',q:'',way:'',sort:'best',agree:0,pT:'bonus',pBook:'bet365',pAmt:50,pLo:2,pBoost:25,pMine:0,pMost:0,pHrs:24,cBack:5,cLay:5.2,cCom:6,ptab:'expect',gBets:10,gStake:50,gEdge:3,gHold:50,gOdds:2.4,cv:'all',cg:'',saved:[],of:'',offr:OFFER,f:FIND};
const REUSE_MIN=10; // prices this fresh are used again, even after closing the app, because every pull costs credits
const KEEP_MIN=720;  // older than that, saved prices aren't worth showing
const WARN_MIN=15;   // a price older than this says so
const OLD_OK=180;   // the finder lets in prices up to 3 hours old, with a warning: the feed sometimes can't read bet365 for an hour
// short name and colours for each bookie's tile
const TILE={bet365:['365','#0b6b4f','#ffdf1b'],sportsbet:['SB','#0a66c9','#fff'],tab:['TAB','#00843d','#fff'],ladbrokes:['LB','#e01a22','#fff'],neds:['N','#ff6a13','#fff'],unibet:['U','#147b45','#fff'],pointsbet:['PB','#e5343d','#fff'],betr:['betr','#3b2bd6','#fff'],betright:['BR','#f4b21b','#1b1b1b'],dabble:['D','#6d3df5','#fff'],palmerbet:['P','#12315c','#fff'],tabtouch:['tt','#5b2d90','#fff'],swiftbet:['SW','#0c9bd8','#fff'],betnation:['BN','#1d3f8f','#fff'],nextbet:['NX','#111','#8cf04b'],elitebet:['EB','#a3852c','#fff'],colossalbet:['CB','#c81e5b','#fff'],topbet:['TB','#0f766e','#fff'],betcha:['BC','#ec3c7f','#fff'],
  pinnacle:['PIN','#f05a22','#fff'],kalshi:['K','#00b685','#fff'],polymarket:['PM','#2e5cff','#fff'],novig:['NV','#2b2f37','#fff'],matchbook:['MB','#a21caf','#fff'],smarkets:['SM','#1f8a5b','#fff'],sxbet:['SX','#2463eb','#fff'],betfair:['BF','#ffb80c','#1b1b1b']};
const tile=b=>{const t=TILE[b]||[bookName(b).slice(0,2),'#4a5059','#fff'];return`<i class="od-tile" aria-hidden="true" style="background:${t[1]};color:${t[2]}">${esc(t[0])}</i>`};
const I={back:'<path d="M15 5l-7 7 7 7"/>',go:'<path d="M9 5l7 7-7 7"/>',set:'<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>',fresh:'<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>',warn:'<path d="M12 4l9 16H3zM12 10v4M12 17h.01"/>',plus:'<path d="M12 5v14M5 12h14"/>',tick:'<path d="M5 12l5 5 9-11"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>',swap:'<path d="M4 8h15l-4-4M20 16H5l4 4"/>',copy:'<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4V4h11v1"/>',save:'<path d="M6 4h12v16l-6-4-6 4z"/>',out:'<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',down:'<path d="M5 9l7 7 7-7"/>'};
const ic=n=>`<svg class="od-i" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;
const CSS=`
#od-root{--od-solid:var(--surf);max-width:1080px;margin:0 auto;--r:18px;padding-bottom:20px}
#od-root *{box-sizing:border-box}
#od-root button{font-family:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
#od-root button:disabled{cursor:default;opacity:.55}
#od-root h2,#od-root h3,#od-root p,#od-root dl,#od-root dd{margin:0}
.od-i{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;vertical-align:-4px}
.od-head{display:flex;gap:10px;align-items:center;margin-bottom:12px}
.od-nav{flex:1;display:flex;padding:4px;border-radius:15px;background:var(--soft);border:1px solid var(--line)}
.od-nav button{flex:1;min-height:44px;padding:0 6px;border:0;border-radius:11px;background:none;color:var(--tx3);font-size:14px;font-weight:700;white-space:nowrap}
.od-nav button[aria-current]{background:var(--main);color:var(--on-main);box-shadow:var(--main-sh)}
.od-sq{flex:none;display:grid;place-items:center;width:50px;height:50px;border-radius:15px;border:1px solid var(--line);background:var(--soft);color:var(--tx2)}
.od-sq[aria-current]{background:var(--main);color:var(--on-main)}
.od-chips{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:0 -14px;padding:2px 14px}
.od-chips::-webkit-scrollbar{display:none}
.od-chip{flex:none;display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:0 13px;border:1px solid var(--line);border-radius:99px;background:var(--soft);color:var(--tx3);font-size:13px;font-weight:700}
.od-chip[aria-pressed=true]{background:var(--soft2);border-color:color-mix(in srgb,var(--tx) 45%,transparent);color:var(--tx)}
.od-wrap{display:flex;flex-wrap:wrap;gap:7px}
.od-warn{display:flex;gap:7px;margin:-4px 2px 12px!important;font-size:12.5px;line-height:1.45;color:var(--warn,#e8b84a)}.od-warn .od-i{width:16px;height:16px}
.od-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.od-off{transition:border-color .2s}.od-off.good{border-color:var(--up)}.od-off.bad{opacity:.62}.od-off .od-og{display:block;margin-top:6px}.od-need{display:grid;grid-template-columns:1fr 1fr 1.25fr;gap:10px;align-items:end;margin:12px 0;padding:12px;border-radius:14px;background:var(--soft2)}.od-need small{display:block;color:var(--tx3);font-size:12px;margin-bottom:4px}.od-need b{font-size:18px;line-height:44px}.od-need input{width:100%;min-height:44px;font-size:17px;font-weight:700}.od-off .od-mut{margin:0 0 10px}
.od-two-links{display:flex;justify-content:space-between;margin:-8px 0}.od-two-links .on .od-i{fill:currentColor}
.od-tag.g{color:var(--up);background:color-mix(in srgb,var(--up) 16%,transparent)}
.od-age{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:44px;margin:4px 2px 8px;font-size:12.5px;color:var(--tx3)}
.od-link{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 2px;border:0;background:none;color:var(--ev);font-size:13px;font-weight:700;text-decoration:none;white-space:nowrap}
.od-card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow);padding:16px}
.od-list{display:grid;gap:12px;align-items:start}
.od-h{display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:15px;font-weight:700;color:var(--tx);margin:22px 2px 10px!important}
.od-h:first-child{margin-top:0!important}.od-h small{font-size:12.5px;font-weight:600;color:var(--tx3)}
.od-tile{flex:none;display:inline-grid;place-items:center;width:34px;height:28px;padding:0 2px;border-radius:8px;font:800 10.5px/1 Manrope,system-ui,sans-serif;font-style:normal;letter-spacing:-.02em;box-shadow:inset 0 1px 0 #ffffff33}
.od-tile.sm,.od-sm .od-tile{width:24px;height:20px;padding:0 4px;border-radius:6px;font-size:8.5px}
.od-big{font-family:'Unbounded',sans-serif;font-weight:500;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
.od-tap{display:block;width:100%;text-align:left;color:var(--tx);transition:transform .12s,border-color .15s}
.od-tap:active{transform:scale(.985)}
@media(hover:hover){.od-tap:hover{border-color:color-mix(in srgb,var(--tx) 28%,transparent)}}
.od-top{display:flex;justify-content:space-between;align-items:center;gap:12px}
.od-val{display:grid;gap:3px;min-width:0}.od-val .od-big{font-size:21px;line-height:1.15}
.od-val small,.od-mut{font-size:12.5px;line-height:1.45;color:var(--tx3)}
.od-px{display:flex;align-items:center;gap:9px}.od-px .od-big{font-size:19px}
.od-legs{display:grid;margin-top:13px;border-top:1px solid var(--line)}
.od-leg{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 12px;align-items:center;padding:11px 0;border-bottom:1px solid var(--line)}
.od-leg:last-child{border-bottom:0;padding-bottom:0}
.od-legs.in{margin:0;border:0}.od-legs.in .od-leg:first-child{padding-top:0}
.od-leg b{font-size:14px;line-height:1.35;font-weight:700;overflow-wrap:anywhere}
.od-leg strong,.od-num{font-size:15px;font-weight:800;font-variant-numeric:tabular-nums}
.od-leg>span{min-width:0;display:grid;gap:2px}
.od-leg .od-acts{display:flex;align-items:center;gap:4px}
.od-ico{display:grid;place-items:center;width:44px;height:44px;margin:-6px -8px -6px 0;border:0;border-radius:12px;background:none;color:var(--tx3)}
.od-tags{display:flex;flex-wrap:wrap;gap:6px}.od-tags:empty{display:none}
.od-tag{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:99px;background:var(--soft2);color:var(--tx2);font-size:11.5px;font-weight:600}
.od-tag .od-i{width:13px;height:13px;vertical-align:0}
.od-tag.w{background:color-mix(in srgb,var(--warn,#e8b84a) 17%,transparent);color:var(--warn,#e8b84a)}
.od-form{display:grid;gap:15px}
.od-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.od-fl{display:grid;gap:7px;min-width:0;font-size:13px;font-weight:600;color:var(--tx3)}
.od-fl input,.od-fl select,.od-in{width:100%;min-height:48px;margin:0;font-size:16px;font-weight:600;color:var(--tx)}
.od-pick{position:relative;display:block}.od-pick .od-tile{position:absolute;left:11px;top:10px;pointer-events:none}.od-pick select{padding-left:54px!important}
.od-range{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center}.od-range select{padding-left:10px;padding-right:22px;background-position:right 6px center;min-width:0}.od-grid.od-wake{grid-template-columns:1fr}.od-range input{text-align:center;padding-left:4px;padding-right:4px}
#od-root input::placeholder{color:var(--tx3);opacity:1}
.od-seg{display:flex;padding:4px;border-radius:14px;background:var(--inp);border:1px solid var(--bdr)}
.od-seg button{flex:1;min-height:44px;padding:0 4px;border:0;border-radius:10px;background:none;color:var(--tx3);font-size:13.5px;font-weight:700}
.od-seg button[aria-pressed=true]{background:var(--main);color:var(--on-main);box-shadow:var(--main-sh)}
.od-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:50px;padding:8px 16px;border:1px solid var(--line);border-radius:14px;background:var(--soft);color:var(--tx);font-size:14.5px;font-weight:700;text-decoration:none;text-align:center;transition:transform .12s}
.od-btn:active{transform:scale(.98)}
.od-btn.main{background:var(--main);color:var(--on-main);border-color:transparent;box-shadow:var(--main-sh)}
.od-btns{display:grid;gap:10px}.od-btns.two{grid-template-columns:1fr 1fr}.od-go{margin-top:12px}.od-slip{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;text-decoration:none}.od-slip svg{width:15px;height:15px}
.od-cta{display:grid;gap:12px;margin-bottom:12px;background:radial-gradient(360px 160px at 100% 0,color-mix(in srgb,var(--ev) 22%,transparent),transparent),var(--card)}
.od-cta b{font-size:15px}
.od-cta.row{grid-template-columns:minmax(0,1fr) auto;align-items:center}.od-cta.row .od-btn{width:auto;min-height:44px;padding:4px 16px}
.od-tour{padding:16px;margin-bottom:16px;border-radius:var(--r);border:1px solid color-mix(in srgb,var(--ev) 45%,transparent);background:color-mix(in srgb,var(--ev) 12%,var(--card))}
@media(max-width:899px){.od-tour{padding:12px 14px}.od-tour h2{margin:0 0 3px;font-size:17px}.od-tour p{font-size:13.5px;line-height:1.42}.od-tnav{margin-top:10px}}.od-tour.slim{display:flex;align-items:center;gap:16px;padding:0 14px;margin-bottom:12px}.od-tour.slim small{flex:1;font-size:12.5px}
.od-tour small{color:var(--tx3)}.od-tour h2{font-size:19px;margin:8px 0 4px;outline:none}.od-tour p{color:var(--tx2);font-size:14px;line-height:1.5;margin:0}
.od-tnav{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:12px;align-items:center;margin-top:14px;font-size:13px;color:var(--tx3)}
.od-look{margin:4px 2px 12px}.od-look h2{font-size:19px;font-weight:800;letter-spacing:-.01em;color:var(--tx)}.od-look p{margin-top:3px!important;font-size:13px;line-height:1.5;color:var(--tx3)}
.od-pickers{display:grid;gap:8px;margin-bottom:16px}.od-p1{display:grid;gap:8px}.od-p2{display:grid;grid-template-columns:1fr 1fr;gap:8px}.od-p2 select{width:100%;min-height:46px;margin:0;font-size:16px;font-weight:600;color:var(--tx)}
@media(min-width:900px){.od-p1{grid-template-columns:1.5fr 1fr}.od-p2{max-width:560px}}
#od-root.od-full{max-width:1560px}
.od-key{display:flex;flex-wrap:wrap;gap:6px 16px;margin:0 2px 10px;font-size:12.5px;color:var(--tx2)}.od-key span{display:inline-flex;align-items:center;gap:7px}
.od-key i{width:16px;height:16px;border-radius:5px;border:1px solid var(--line)}.od-key .win{background:color-mix(in srgb,var(--up) 34%,transparent);border-color:var(--up)}.od-key .best{border:2px solid var(--up)}.od-key .diff{background:color-mix(in srgb,var(--warn,#e8b84a) 30%,transparent);border-color:var(--warn,#e8b84a)}
.od-board{overflow:auto;max-height:76vh;border:1px solid var(--line);border-radius:var(--r);background:var(--card);box-shadow:var(--shadow);scrollbar-width:thin}
.od-board table{border-collapse:separate;border-spacing:0;width:100%;font-variant-numeric:tabular-nums;color:var(--tx);table-layout:auto}
.od-board th,.od-board td{padding:0;text-align:center;border-bottom:1px solid var(--line);font-weight:600}
.od-board thead th{position:sticky;top:0;z-index:3;padding:9px 4px 7px;background:var(--od-solid);font-size:12px;color:var(--tx3);vertical-align:bottom}
.od-board thead small{display:block;max-width:74px;margin:4px auto 0;font-size:10.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.od-board thead th:first-child{left:0;z-index:4;text-align:left;padding-left:14px}
.od-board tbody th[scope=row]{position:sticky;left:0;z-index:2;min-width:112px;max-width:170px;padding:8px 8px 8px 14px;background:var(--od-solid);text-align:left;border-right:1px solid var(--line)}
.od-board tbody th[scope=row] b{display:block;color:var(--tx);height:20px;font-size:12.5px;font-weight:800;line-height:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.od-board th span,.od-board td span{display:flex;align-items:center;justify-content:center;gap:5px;height:28px;font-size:13.5px;font-weight:700}.od-board tbody th span{justify-content:flex-start;font-weight:600;color:var(--tx2)}
.od-board td b{display:block;height:20px}.od-board td small{font-size:10.5px;font-weight:600;color:var(--tx3);min-width:24px;text-align:right}
.od-board td.top{min-width:108px;padding:0;background:var(--soft)}.od-board td.top span{justify-content:flex-start}.od-board td.fair{min-width:54px;padding:8px 2px;color:var(--ev)}.od-board .no{height:56px;color:var(--tx3)}
.od-board td button{display:block;width:100%;min-width:78px;padding:8px 5px;border:0;background:none;color:inherit}
.od-board td button span{border-radius:7px;border:2px solid transparent;height:28px}.od-board .best{border-color:color-mix(in srgb,var(--up) 70%,transparent)!important}.od-board .win{background:color-mix(in srgb,var(--up) 30%,transparent);border-color:var(--up)!important}
.od-board td.sharp{color:var(--ev)}.od-board td.diff{background:color-mix(in srgb,var(--warn,#e8b84a) 20%,transparent)}.od-board td.diff small{color:var(--warn,#e8b84a);font-weight:800;font-size:11.5px}
.od-board tr.g th{position:static;background:var(--soft2);text-align:left}.od-board tr.g button{position:sticky;left:0;display:inline-block;min-height:36px;padding:0 14px;border:0;background:none;color:var(--tx3);font-size:12.5px;font-weight:600}.od-board tr.g b{color:var(--tx)}
@media(hover:hover){.od-board td button:hover{background:var(--soft2)}}
.od-vs{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:13px 0 11px}.od-vs>div{display:grid;gap:3px;padding:11px 13px;border-radius:13px;background:var(--soft);border:1px solid var(--line);min-width:0}.od-vs .on{border-color:color-mix(in srgb,var(--warn,#e8b84a) 65%,transparent);background:color-mix(in srgb,var(--warn,#e8b84a) 13%,transparent)}
.od-vs small{font-size:12px;color:var(--tx3)}.od-vs .od-big{font-size:23px;line-height:1.2}.od-vs b{font-size:13.5px;color:var(--tx2)}.od-diff .od-val b{font-size:15px;line-height:1.35}.od-diff .od-btn{min-height:44px;margin-top:13px}
.od-off{width:100%;border:0;border-top:1px solid var(--line);background:none;text-align:left}.od-off .od-num small{color:var(--warn,#e8b84a)}
.od-alert{display:grid;grid-template-columns:auto minmax(0,1fr);gap:11px;padding:13px 15px;margin-bottom:12px;border-radius:14px;background:color-mix(in srgb,var(--warn,#e8b84a) 13%,transparent);color:var(--tx2);font-size:13px;line-height:1.5}
.od-alert .od-i{color:var(--warn,#e8b84a);margin-top:1px}
.od-empty{padding:30px 20px;text-align:center;font-size:14px;line-height:1.6;color:var(--tx3)}
.od-empty b{display:block;margin-bottom:4px;font-size:16px;color:var(--tx)}
.od-empty .od-btn{max-width:260px;margin:16px auto 0}
.od-sk{height:148px;border-radius:var(--r);border:1px solid var(--line);background:linear-gradient(100deg,var(--soft) 30%,var(--soft2) 50%,var(--soft) 70%) 0/220% 100%;animation:od-sh 1.3s linear infinite}
@keyframes od-sh{from{background-position:120% 0}to{background-position:-100% 0}}
.od-back{display:inline-flex;align-items:center;gap:6px;min-height:44px;margin:-4px 0 8px;padding:0 14px 0 10px;border:1px solid var(--line);border-radius:99px;background:var(--soft);color:var(--tx);font-size:13.5px;font-weight:700}
.od-title{font-size:23px;line-height:1.25;font-weight:800;letter-spacing:-.02em;color:var(--tx);overflow-wrap:anywhere}.od-title:focus{outline:none!important}
.od-sub{margin:5px 0 16px!important;font-size:13.5px;line-height:1.5;color:var(--tx3)}
.od-hero{display:grid;gap:14px;background:radial-gradient(420px 220px at 100% 0,color-mix(in srgb,var(--glow,var(--tx5)) 26%,transparent),transparent 75%),var(--card)}
.od-hero .od-big{font-size:34px;line-height:1.05}
.od-hero .od-px{align-items:center}.od-hero .od-top{flex-wrap:wrap}
.od-dl{display:grid}.od-dl div{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:42px;padding:8px 0;border-top:1px solid var(--line);font-size:13.5px}
.od-dl dt{color:var(--tx3)}.od-dl dd{text-align:right;font-weight:700;font-variant-numeric:tabular-nums}
.od-rows{display:grid}.od-r{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:11px;align-items:center;min-height:48px;padding:7px 0;border-top:1px solid var(--line);font-size:14px;color:var(--tx)}
.od-r:first-child{border-top:0}.od-r.c2{grid-template-columns:auto minmax(0,1fr) 78px 78px}.od-r.c2 .od-num{text-align:right}.od-r.c3{grid-template-columns:auto minmax(0,1fr) repeat(3,62px)}.od-r.c3 .od-num,.od-r.c3.hd span{text-align:right}.od-two.three{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
.od-r small{display:block;font-size:12px;color:var(--tx3)}.od-r .best{color:var(--up)}.od-r .old{opacity:.45}.od-r a{color:inherit;text-decoration:none}
.od-r.hd{min-height:0;padding:0 0 8px;font-size:12px;font-weight:600;color:var(--tx3)}.od-r.hd span{text-align:right;overflow-wrap:anywhere}.od-r.hd span:first-child{grid-column:1/3;text-align:left}
.od-r.fair{color:var(--ev)}
.od-bd{display:grid;grid-template-columns:minmax(0,1fr) repeat(3,minmax(0,76px));gap:7px;align-items:center}
.od-bd .t{min-width:0;font-size:14px;font-weight:700;line-height:1.3;overflow-wrap:break-word}
.od-bd .t small{display:block;font-size:11.5px;font-weight:600;color:var(--tx3)}
.od-bd .h{font-size:11.5px;font-weight:600;color:var(--tx3);text-align:center}
.od-gt{grid-column:1/-1;display:flex;justify-content:space-between;align-items:center;gap:10px;min-height:44px;margin:-8px 0 -2px;padding:0;border:0;background:none;color:var(--tx3);font-size:12.5px;font-weight:600;text-align:left}
.od-cell{display:grid;gap:2px;place-items:center;align-content:center;min-height:54px;padding:5px 2px;border:1px solid var(--line);border-radius:12px;background:var(--soft);color:var(--tx)}
.od-cell b{font-size:14.5px;font-weight:800;font-variant-numeric:tabular-nums}.od-cell small{font-size:11px;color:var(--tx3);white-space:nowrap}
.od-cell.on{border-color:color-mix(in srgb,var(--up) 60%,transparent)}.od-cell.on b{color:var(--up)}
.od-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.od-two.one{grid-template-columns:1fr}
.od-side{display:grid;gap:9px;align-content:start;padding:14px;border-radius:15px;background:var(--soft);border:1px solid var(--line);min-width:0}
.od-side>small{font-size:13px;font-weight:600;line-height:1.35;color:var(--tx2);overflow-wrap:anywhere}.od-side .od-big{font-size:27px;line-height:1.1}
.od-side .od-who{display:flex;align-items:center;gap:7px;font-size:12.5px;color:var(--tx3);min-width:0}
.od-side .od-btn{min-height:44px;font-size:13px;padding:4px 8px}.od-side .od-btn[aria-pressed=true]{border-color:var(--ev);color:var(--ev)}
.od-step{display:grid;grid-template-columns:50px minmax(0,1fr) 50px;gap:8px;margin:12px 0}
.od-step .od-sq{height:48px}.od-step select{min-height:48px;font-size:16px;font-weight:700;text-align:center;text-align-last:center}
.od-pl{display:grid;grid-template-columns:minmax(0,1fr);grid-auto-flow:column;grid-auto-columns:auto;gap:8px;align-items:center}
.od-pl .od-cell{min-width:66px;pointer-events:none}
.od-set{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:60px;padding:6px 0;border-top:1px solid var(--line);font-size:14px;color:var(--tx)}
.od-set:first-of-type{border-top:0}.od-set>span{min-width:0}.od-set small{display:block;font-size:12.5px;line-height:1.45;color:var(--tx3)}
.od-set input[type=number]{width:96px;flex:none;min-height:46px;font-size:16px;text-align:right}.od-set select{width:auto;max-width:52%;min-height:46px;font-size:16px}
.od-set input[type=range]{flex:1;max-width:280px;padding:0;min-height:44px;accent-color:var(--ev)}
.od-set input[type=radio]{width:22px;height:22px;flex:none;margin:0;accent-color:var(--ev)}
label.od-set{cursor:pointer}
.od-bar{position:sticky;bottom:16px;z-index:40;display:flex;justify-content:space-between;align-items:center;width:100%;min-height:50px;margin-top:18px;padding:0 18px;border:0;border-radius:17px;background:var(--main);color:var(--on-main);font-size:15px;font-weight:800;box-shadow:0 12px 34px -8px #000b}
.od-foot{margin:16px 2px 0!important;font-size:12.5px;line-height:1.6;color:var(--tx3)}
.od-more{display:grid;gap:15px;padding-top:15px;border-top:1px solid var(--line)}
@media(max-width:680px){.od-board{max-height:66vh}.od-board .fair{display:none}.od-board tbody th[scope=row]{min-width:84px;max-width:112px;padding-left:10px;padding-right:4px}.od-board td.top{min-width:72px}.od-board td.top small{display:none}.od-board td.top span{justify-content:center}.od-board td button{min-width:72px;padding:8px 1px}.od-board td button span{gap:3px;font-size:13px}.od-board thead th:first-child{padding-left:10px}}
@media(max-width:680px){.od-bar{bottom:calc(env(safe-area-inset-bottom) + 84px)}}
.od-in2{padding:0;border:0;background:none;font:inherit}.od-cf{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:6px 0 -8px;min-height:44px}.od-cf .od-link{margin-left:auto}.od-cf .od-link,.od-top>.od-link+.od-link{color:var(--tx3)}.od-r2{display:grid;gap:2px;justify-items:end;text-align:right}.od-r2 small{font-size:12.5px;color:var(--tx3)}.od-r2 b{font-size:12.5px;color:var(--tx)}
.od-bkb{padding:5px;border:0;border-radius:11px;background:none}.od-bkb[aria-pressed=true]{opacity:.35;position:relative}.od-bkb[aria-pressed=true]::after{content:'';position:absolute;left:2px;right:2px;top:50%;height:2.5px;background:var(--tx);transform:rotate(-35deg)}.od-filters summary{display:flex;align-items:center;min-height:36px;cursor:pointer;font-size:13px;font-weight:700;color:var(--ev)}
.od-nav.five button{padding:0 2px}@media(max-width:480px){.od-nav.five button{flex:1 1 auto;padding:0 7px;font-size:12.5px;letter-spacing:-.01em}}
.od-pxn{display:grid;gap:3px;justify-items:end}.od-pxn small{display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--tx2)}.od-pxn .od-tile{width:26px;height:20px;border-radius:6px;font-size:8.5px}.od-stk{color:var(--tx2)!important}.od-stk b{display:inline!important;font-size:inherit!important;color:var(--tx)}
.od-actl{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:2px 12px;margin-top:10px;padding:10px 12px;border-radius:12px;background:var(--soft);font-size:13px;color:var(--tx2)}.od-actl b{font-size:14.5px;color:var(--tx)}.od-tour.slim small{font-weight:700;color:var(--tx2)}
.od-ways{display:grid;gap:3px}.od-ways button{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;min-height:46px;padding:5px 12px;border:1px solid transparent;border-radius:12px;background:none;color:var(--tx2);font-size:14px;font-weight:700;text-align:left}
.od-ways button small{display:block;font-size:11.5px;font-weight:600;color:var(--tx3)}.od-ways button i{font-style:normal;font-size:12.5px;font-weight:700;color:var(--tx3);font-variant-numeric:tabular-nums}.od-ways button[aria-pressed=true]{background:var(--soft2);border-color:var(--line);color:var(--tx)}
.od-chip i{font-style:normal;font-weight:600;color:var(--tx3);font-variant-numeric:tabular-nums}
.od-tools{display:flex;gap:8px;align-items:center;margin:10px 0 0}.od-tools .od-sq{width:46px;height:46px;border-radius:13px}.od-when{margin:8px 2px 10px!important}.od-tip{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 16px}.od-tip b{display:block;font-size:14.5px}.od-tip small{font-size:12.5px;color:var(--tx3)}.od-promos .pf .od-seg button{padding:0 2px;font-size:12.5px;white-space:nowrap}@media(max-width:480px){.od-nums b{font-size:15px}}.od-promos,.od-plan{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;align-items:start}.od-tools select{flex:1;min-width:0;min-height:44px;margin:0;font-size:16px;font-weight:600}.od-tools .od-btn{width:auto;flex:1;min-height:44px}
.od-on{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0}.od-on button{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 11px;border:1px solid color-mix(in srgb,var(--ev) 45%,transparent);border-radius:99px;background:color-mix(in srgb,var(--ev) 12%,transparent);color:var(--tx);font-size:12.5px;font-weight:600}.od-on .od-i{width:13px;height:13px}
.od-filters{display:grid;gap:16px}.od-filters>div{display:grid;gap:8px}.od-filters>div>span{font-size:13px;font-weight:600;color:var(--tx3)}.od-filters select,.od-filters input{width:100%;min-height:46px;margin:0;font-size:16px;font-weight:600;color:var(--tx)}.od-filters .od-seg button{min-height:40px;font-size:13px}
.od-sheet{position:fixed;inset:auto 0 0;width:100%;max-width:none;max-height:86dvh;margin:0;padding:18px 16px 0;overflow:auto;border:1px solid var(--line);border-bottom:0;border-radius:24px 24px 0 0;background:var(--surf);color:var(--tx);overscroll-behavior:contain}.od-sheet::backdrop{background:#000a}
.od-sheet h2{font-size:19px;font-weight:800}.od-sheet .od-foot2{position:sticky;bottom:0;margin:18px -16px 0;padding:12px 16px calc(env(safe-area-inset-bottom) + 14px);background:var(--surf);border-top:1px solid var(--line)}
.od-cfb{display:flex;gap:14px;margin-left:auto;flex:none}.od-cfb [aria-pressed=true]{color:var(--up)!important}.od-find .od-list{align-items:stretch}.od-find .od-list>.od-card{display:flex;flex-direction:column}.od-find .od-list>.od-card>.od-cf{margin-top:auto;padding-top:6px}.od-find .od-list>.od-card>.od-in2{width:100%}
.od-bkb small{display:block;max-width:58px;margin-top:3px;font-size:10.5px;color:var(--tx3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.od-bkb{width:60px;text-align:center}.od-bkb .od-tile{margin:0 auto}.od-on:empty{display:none}.od-promos .pf{grid-template-columns:minmax(0,1fr)}.od-promos .pf .od-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.od-promos .od-pm{white-space:normal;text-align:left;line-height:1.4}.od-tips{display:grid;gap:10px;grid-template-columns:1fr 1fr}.od-tips .od-tip{padding:12px 14px;gap:6px}@media(max-width:699px){.od-tips svg{display:none}}.od-vs>div{align-content:start}@media(min-width:700px){.od-tips{grid-template-columns:1fr 1fr}}.od-drop{display:grid;gap:8px;margin-top:14px;max-width:320px;margin-inline:auto}
.od-do{display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--line)}.od-do:first-child{border-top:0}.od-do b{display:block;font-size:14.5px;line-height:1.3;color:var(--tx);overflow-wrap:anywhere}.od-do small{font-size:12.5px;line-height:1.4;color:var(--tx3)}.od-do .amt{text-align:right}.od-do .amt strong{display:block;font-size:16px;font-variant-numeric:tabular-nums}.od-3>:nth-child(3){grid-column:1/-1}.od-la .od-link{min-height:36px}.od-do.done b{text-decoration:line-through;color:var(--tx3)}
.od-check{width:44px;height:44px;border:0;background:none;display:grid;place-items:center;padding:0;cursor:pointer}.od-check i{width:26px;height:26px;border-radius:50%;border:2px solid var(--tx5);display:grid;place-items:center;color:transparent}.od-check[aria-pressed=true] i{background:var(--up);border-color:var(--up);color:#fff}.od-check svg{width:15px;height:15px}
.od-bh{display:flex;align-items:center;gap:10px;margin-bottom:4px}.od-bh b{font-size:15.5px;color:var(--tx)}.od-bh span{margin-left:auto;font-weight:700;font-variant-numeric:tabular-nums;color:var(--tx2)}.od-la{grid-column:2/4;display:flex;gap:18px;align-items:center;min-height:32px}.od-la .od-tag{margin-right:auto}
.od-money{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:8px}.od-money>span{display:flex;align-items:center;gap:8px;padding:9px 8px;border-radius:13px;background:var(--soft);border:1px solid var(--line);min-width:0}.od-money small{display:block;font-size:11.5px;color:var(--tx3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.od-money>span>span{min-width:0}.od-money .od-short{color:var(--warn,#b7791f);font-weight:700}.od-money b{font-size:15px;color:var(--tx);font-variant-numeric:tabular-nums}.od-top2 summary{cursor:pointer;min-height:28px;font-size:15px;font-weight:700}.od-top2 .od-form{margin-top:10px}@media(min-width:900px){.od-bar{width:340px;margin-left:auto}}
.od-pm{display:none}@media(max-width:899px){.od-pm{display:block;justify-self:start}.od-pf2.shut{display:none}}
.od-sec{margin-top:26px}.od-sec:first-child{margin-top:12px}.od-sech{display:flex;justify-content:space-between;align-items:end;gap:14px;margin:0 2px 11px}.od-sech h2{font-size:18px;font-weight:800;letter-spacing:-.01em;color:var(--tx)}.od-sech p{margin-top:2px!important;font-size:13px;line-height:1.45;color:var(--tx3)}
.od-pair{display:grid;gap:8px;margin-top:13px}.od-pair>div{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:11px;align-items:center;padding:11px 12px;border-radius:13px;background:var(--soft);border:1px solid var(--line)}.od-pair b{display:block;font-size:14px;line-height:1.3;overflow-wrap:anywhere}.od-pair small{font-size:12px;color:var(--tx3)}.od-pair strong{display:block;font-size:15px;text-align:right;font-variant-numeric:tabular-nums}.od-pair span:last-child{text-align:right}
.od-wb{display:grid;grid-template-columns:104px 1fr 38px;gap:10px;align-items:center;min-height:34px;font-size:14px;color:var(--tx2)}.od-wb i{height:10px;border-radius:9px;background:linear-gradient(var(--tx3),var(--tx3)) left/var(--w) 100% no-repeat var(--soft2)}.od-wb b{text-align:right;color:var(--tx);font-variant-numeric:tabular-nums}.od-wb.on i{background-image:linear-gradient(var(--up),var(--up))}.od-rep{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:12px;align-items:center;padding:12px 0;border-top:1px solid var(--line);font-size:14px}.od-rep:first-child{border-top:0;padding-top:0}.od-rep:last-child{padding-bottom:0}.od-rep b,.od-rep small{display:block}.od-rep small{color:var(--tx3);margin-top:3px;font-size:13px}
.od-usual{width:100%;margin-bottom:12px;border-color:color-mix(in srgb,var(--up) 45%,var(--line))}.od-usual>span{flex:1}.od-usual i{font-style:normal;font-weight:800;min-width:30px;padding:4px 9px;text-align:center;border-radius:99px;background:var(--up);color:var(--od-solid)}a.od-btn{display:flex;align-items:center;justify-content:center;gap:8px;text-decoration:none}.od-btns.three{display:grid;grid-template-columns:1fr 1fr;gap:10px}.od-btns.three>:first-child{grid-column:1/-1}.od-ub .od-btns{margin-top:12px}.od-ub a.od-btn,.od-form a.od-btn{display:flex;align-items:center;justify-content:center;text-decoration:none}.od-ub p b{color:var(--tx)}.od-narrow{max-width:620px}.od-usplit{display:grid;gap:8px;grid-template-columns:minmax(0,1fr)}@media(min-width:900px){.od-usplit{grid-template-columns:minmax(0,1fr) 320px;gap:24px}}
.od-slide{display:grid;grid-template-columns:1fr auto;gap:2px 12px;font-size:14px;font-weight:600;color:var(--tx2)}.od-slide b{color:var(--tx);font-variant-numeric:tabular-nums}.od-slide input{grid-column:1/-1;width:100%;min-height:36px;margin:0;padding:0;accent-color:var(--ev)}.od-slide small{grid-column:1/-1;font-size:12px;font-weight:500;color:var(--tx3)}
.od-nums{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}.od-nums>div{padding:12px;border-radius:13px;background:var(--soft);border:1px solid var(--line)}.od-nums small{display:block;font-size:12px;line-height:1.35;color:var(--tx3)}.od-nums b{display:block;margin-bottom:2px;font-size:17px;font-weight:800;color:var(--tx);font-variant-numeric:tabular-nums}
.od-truth{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;width:100%;padding:14px 0;border:0;border-top:1px solid var(--line);background:none;color:var(--tx);text-align:left}.od-truth:first-child{border-top:0;padding-top:0}.od-truth:last-child{padding-bottom:0}.od-truth b{font-size:15px}.od-truth p{grid-column:1/-1;font-size:13.5px;line-height:1.5;color:var(--tx2)}.od-tag.b{color:var(--ev);background:color-mix(in srgb,var(--ev) 15%,transparent)}
.od-tnav select{flex:1;min-width:0;min-height:44px;margin:0;font-size:16px;font-weight:600;text-overflow:ellipsis}
@media(max-width:899px){.od-head+.od-chips.od-sp{display:none}.od-tools{margin-top:8px}.od-find>.od-stick{display:none}.od-few>:nth-child(n+3){display:none}}
@media(max-width:899px){.od-promos>.bf{order:3}.od-plan>#od-res{order:-1}}
@media(min-width:900px){.od-sp{margin-bottom:16px!important}.od-promos{grid-template:'f r' auto 'b r' 1fr/360px minmax(0,1fr);column-gap:20px}.od-promos>.pf{grid-area:f}.od-promos>.bf{grid-area:b}.od-promos>#od-res{grid-area:r}.od-plan{grid-template:'s r' auto 's t' 1fr/360px minmax(0,1fr);column-gap:20px}.od-plan>.ps{grid-area:s}.od-plan>#od-res{grid-area:r}.od-plan>.pt{grid-area:t}.od-ways button{min-height:40px}.od-find{display:grid;grid-template-columns:272px minmax(0,1fr);gap:24px;align-items:start}.od-find>.od-stick{position:sticky;top:76px;max-height:calc(100vh - 88px);overflow:auto;scrollbar-width:thin;display:grid;gap:12px}.od-find .od-phone{display:none}.od-tools{margin-top:0}.od-tools{float:right}.od-tools select{flex:none;width:200px}.od-when{padding-top:14px}.od-find #od-res{clear:both}}
@media(min-width:1400px){.od-find .od-list.wide{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(min-width:900px) and (max-width:1399px){.od-few>:nth-child(n+5){display:none}}
@media(prefers-reduced-motion:no-preference){.od-sheet.new{animation:od-up .2s ease-out}@keyframes od-up{from{transform:translateY(40px);opacity:0}}}
@media(max-width:389px){.od-bd{grid-template-columns:minmax(0,1fr) repeat(3,minmax(0,62px));gap:5px}.od-nav button{font-size:12.5px}}
@media(min-width:900px){
  .od-split{display:grid;grid-template-columns:360px minmax(0,1fr);gap:20px;align-items:start}.od-split>.od-stick{position:sticky;top:84px}
  .od-list.wide{grid-template-columns:1fr 1fr}.od-list.wide>.od-h{grid-column:1/-1;margin-bottom:0!important}.od-chips{margin:0;padding:2px 0;flex-wrap:wrap}
}
@media(max-width:899px){.od-split>*+*{margin-top:16px}}
@media(prefers-reduced-motion:no-preference){.od-in-page{animation:od-in .22s ease-out}@keyframes od-in{from{opacity:0;transform:translateY(7px)}}}
.od-one{display:grid;gap:12px;margin-bottom:12px;border-color:color-mix(in srgb,var(--up) 45%,var(--line))}.od-one .od-val .od-big{font-size:30px}.od-one.od-form .od-val .od-big{font-size:21px}.od-one .od-1go{min-height:64px;font-size:17px}.od-1n{padding-top:12px;border-top:1px solid var(--line)}.od-1n b{display:block;font-size:18px;line-height:1.3;color:var(--tx);overflow-wrap:anywhere}.od-1n small,.od-1f{font-size:13.5px;line-height:1.5;color:var(--tx3)}.od-1f b{color:var(--tx)}.od-1f b.g{color:var(--up)}.od-1f:empty{display:none}.od-1c{text-align:center}.od-1more summary{cursor:pointer;font-weight:700;min-height:28px;color:var(--tx)}.od-1r{width:100%;border:0;background:none;color:var(--tx);text-align:left;font-size:14px}.od-one [hidden]{display:none}
@media(prefers-reduced-motion:reduce){.od-sk{animation:none}.od-tap,.od-btn{transition:none}}`;

// Prices already paid for are kept on this device (not in the tracker's own storage), so opening the tab again costs nothing.
const store={
  open(){return this.db=this.db||new Promise((ok,no)=>{const r=indexedDB.open('mb_odds',1);r.onupgradeneeded=()=>r.result.createObjectStore('pulls');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})},
  async get(k){try{const d=await this.open();return await new Promise(ok=>{const r=d.transaction('pulls').objectStore('pulls').get(k);r.onsuccess=()=>ok(r.result||null);r.onerror=()=>ok(null)})}catch(e){return null}},
  async set(k,v){try{const d=await this.open();d.transaction('pulls','readwrite').objectStore('pulls').put(v,k)}catch(e){}}
};

root.startOdds=function(el,host){
  // host: { load(sport)->data, players(sport,ids)->data, quote(id,legs)->{quoted,refused}, bookies()->names, bank()->the tracker's adjusted bankroll, frac()->its Kelly fraction, open()->$ on bets not settled yet (all three only read), log(bet), say(text), worth()->what a bonus turns into (%), key }
  let S={...DEF,my:{...MY},f:{...FIND}},data=null,at=0,err='',busy=false,req=0,detail=null,all=false,stat='',left=null,slip=[],shown=[],scan=null;
  const trail=[],pulled={},pick={},skip=new Set(),quotes={};
  let props={},halves={},part_='';
  // kPick: the cap was chosen by hand. Otherwise it follows the usual one, whatever an older version saved. Same for the old $100 and $200 amounts
  try{const p=JSON.parse(localStorage.getItem(host.key)||'{}');if(p.mine)p.book='mine';if(!p.kPick)delete p.kCap;delete p.total;if(p.lBud===200)p.lBud=0;if(!p.wk){if([24,72].includes(p.hours))delete p.hours;if(p.my&&[12,24,72].includes(p.my.hours))p.my.hours=168;p.h72=p.wk=1}if(!p.b0){delete p.lCash;p.b0=1}S={...DEF,...p,my:{...MY,...(p.my||{})},f:{...FIND,...(host.worth?{worth:Math.round(host.worth())||75}:{}),...(p.f||{})}}}catch(e){}
  const sports=host.sports||SPORTS;
  if(!PRESETS[S.preset])S.preset='pinnacle';if(!KINDS[S.market])S.market='h2h';if(!['settings','bets','find','promos','plan'].includes(S.page)&&!PAGES.some(p=>p[0]===S.page))S.page='multis';if(!sports.some(s=>s[0]===S.sport))S.sport=sports[0][0];
  if(!PROMOS[S.f.promo])S.f.promo='plain';for(const[o,d]of[[S,DEF],[S.f,FIND]])for(const k in d)if(typeof d[k]==='number'&&!(o[k]>=0&&typeof o[k]==='number')||Array.isArray(d[k])&&!Array.isArray(o[k]))o[k]=d[k];S.saved=S.saved.filter(x=>x&&x.name&&x.book);if(!(S.f.n>=1&&S.f.n<=5))S.f.n=2;S.f.game='';
  S.offr=Object.fromEntries(Object.entries(OFFER).map(([k,v])=>[k,{...v,...((S.offr&&typeof S.offr==='object'&&S.offr[k])||{}),n:v.n,game:''}]));if(!OFFER[S.of])S.of='';
  for(const k of['way','sort','pT','pBook','ptab','betMk','book','wSport','wKind'])if(S[k]!=null&&typeof S[k]!=='string')S[k]=DEF[k]||'';
  const save=()=>{if(host.key)try{localStorage.setItem(host.key,JSON.stringify(S))}catch(e){}};
  let css=document.getElementById('od-css');if(!css){css=document.createElement('style');css.id='od-css';document.head.appendChild(css)}css.textContent=CSS;
  el.innerHTML='<div id="od-root"></div>';const box=el.firstChild;
  const say=m=>host.say&&host.say(m),db=host.store||store;
  const voice=document.createElement('div');voice.setAttribute('role','status');voice.className='od-sr';el.appendChild(voice);
  const say2=t=>{if(voice.textContent!==t)voice.textContent=t}; // for screen readers: the headline, not the whole list

  // ── small helpers ──
  // asked about every single price, and a coach can have 50 accounts, so the answer is kept for a second
  let mineT=-1e9;const mineM=new Map(),mine=b=>{const t=performance.now();if(t-mineT>1000){mineT=t;mineM.clear()}let v=mineM.get(b);if(v===undefined)mineM.set(b,v=host.bookies().some(n=>sameBook(n,b)));return v};
  const allowed=b=>!(S.off.length&&S.off.includes(b)&&pro())&&(!S.book||pro()&&detail&&['game','player'].includes(detail.kind)||(S.book==='mine'?mine(b):b===S.book));
  const weights=()=>({...(S.preset==='custom'?S.custom:PRESETS[S.preset][2]),_min:+S.minMoney||0});
  const now=()=>host.fixed?Date.parse(data.at):Date.now();
  const time=t=>new Date(t).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'}).replace(' ','\u00a0');
  const day=t=>{const d=new Date(t),n=new Date(now()),k=x=>x.toDateString();if(k(d)===k(n))return'Today';n.setDate(n.getDate()+1);return k(d)===k(n)?'Tomorrow':d.toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'short'})};
  // past six days off, "Sat" could be either one, so the date goes in too
  const short=t=>{const d=day(t);return(d==='Today'||d==='Tomorrow'?d:new Date(t).toLocaleDateString('en-AU',{weekday:'short',...(Date.parse(t)-now()>6*864e5?{day:'numeric',month:'short'}:{})}))+' '+time(t)};
  const span=h=>h>=720?'any time':h>=48?'next '+Math.round(h/24)+' days':'next '+h+' hours',far=g=>Date.parse(g.start)-now()>FAR_H*3600000;
  // about when the money comes back. Blank for sports that run for anything from an hour to five
  const settles=g=>{const h=LASTS[g.sport];return h?short(new Date(Math.round((Date.parse(g.start)+h*3600000)/1800000)*1800000).toISOString()).replace(/^T/,'t'):''};
  const sg=l=>l>0?'+'+l:String(l);
  const pct=v=>(v>0?'+':'')+(v*100).toFixed(1)+'%';
  const cash=v=>(v<0?'-':'')+'$'+Math.abs(v).toFixed(Math.abs(v)<100?2:0);
  const r2=v=>Math.round(v*100)/100,stk=v=>'$'+(r2(v)%1?r2(v).toFixed(2):r2(v).toFixed(0)); // what to type in at the bookie, never rounded away
  const nick=(n,sp)=>['nba','nfl','nhl','nbl'].includes(sp||S.sport)?n.split(' ').pop():n,city=n=>nick(n)===n?'':n.slice(0,-nick(n).length-1);
  const title=g=>VS.has(g.sport)?g.home+' v '+g.away:g.away+' at '+g.home,vsOf=g=>VS.has(g.sport)?title(g):nick(g.away,g.sport)+' at '+nick(g.home,g.sport);
  const unit=k=>PLAYERS[k]==='Pts + Reb + Ast'?'pts + reb + ast':PLAYERS[k].toLowerCase();
  const goals=sp=>['nhl','soccer'].includes(sp||S.sport)?'goals':'points';
  const part=(g,st)=>{const p=MORE[st][0];return p==='Home team'?nick(g.home,g.sport):p==='Away team'?nick(g.away,g.sport):p};
  const nameOf=l=>l.mk==='more'?part(l.g,l.stat)+': '+nameOf({...l,mk:MORE[l.stat][1]}).replace(/ to win$/,' to win it'):l.mk==='players'?l.player+' '+l.side.name+' '+l.ln.line+' '+unit(l.stat):l.mk==='spreads'?l.side.name+' '+sg(l.side.own):l.mk==='totals'?l.side.name+' '+l.ln.line+' '+goals(l.g.sport):l.side.name==='Draw'?'Draw':l.side.name+' to win';
  const live=(x,b,t)=>x.prices[b]&&!stale(x.prices[b],t)?x.prices[b].p:0;
  const softs=ln=>[...new Set(ln.sides.flatMap(x=>Object.keys(x.prices)))].filter(b=>!SHARP[b]);
  const best=(x,t)=>Object.keys(x.prices).filter(b=>!SHARP[b]&&allowed(b)).reduce((a,b)=>live(x,b,t)>a.p?{p:live(x,b,t),b}:a,{p:0,b:''});
  const fo=(fill=S.fill)=>({weights:weights(),fill});
  const from=u=>u[0]==='feed'?"the feed's own estimate":u.map(bookName).join(', ');
  const upcoming=()=>data?data.events.filter(g=>Date.parse(g.start)>now()&&Object.values(g.markets).some(ls=>ls.some(l=>softs(l).length))):[];
  const realAge=x=>host.demo?1:x.at?(now()-(x.ms||Date.parse(x.at)))/60000:0; // minutes since the feed last read it, right now
  const mins=m=>m>=90?Math.round(m/60)+' hours':Math.round(m)+' min';
  // player prices for a game more than a day off move slowly, so they are read once an hour
  const plKeep=g=>!pro()||Date.parse(g.start)-now()>864e5?60:10;
  const freshProps=id=>{const p=props[id],g=data&&data.events.find(e=>e.id===id);return!!(p&&p.d&&Date.now()-p.t<(g?plKeep(g):10)*60000&&(!pro()||p.full))};
  // the games whose player prices are worth reading: started ones and those no bookie has up yet would only cost credits
  const wantPl=(q,hours,most,hand)=>q.d.events.filter(g=>{const t=Date.parse(g.start);if(!(t>now()&&t<=now()+hours*3600000)||!Object.values(g.markets).some(ls=>ls.some(l=>softs(l).length)))return false;
    const p=q.props[g.id];g.need_=!(p&&p.d&&(p.full||!pro())&&Date.now()-p.t<(hand?1:plKeep(g))*60000);return true}).sort((a,b)=>Date.parse(a.start)-Date.parse(b.start)).slice(0,most);
  const canPlayers=()=>!!host.players&&HAS_PLAYERS.has(S.sport);
  const books=()=>{const s=new Set([...Object.keys(TILE).filter(b=>!SHARP[b]),...(S.f.book==='mine'?[]:[S.f.book])]);if(data)for(const g of data.events)for(const k in g.markets)for(const l of g.markets[k])softs(l).forEach(b=>s.add(b));return[...s].sort((a,b)=>bookName(a).localeCompare(bookName(b)))};
  const bookOpts=cur=>{const b=books(),m=b.filter(mine),o=b.filter(x=>!m.includes(x)),f=a=>a.map(x=>`<option value="${esc(x)}"${x===cur?' selected':''}>${esc(bookName(x))}</option>`).join('');return m.length?`<optgroup label="In your tracker">${f(m)}</optgroup><optgroup label="Others">${f(o)}</optgroup>`:f(o)};
  // a leg's id is enough to find it again after prices are refreshed
  function findLeg(id){
    const[gid,mk,st,player,line,name]=id.split('|');let g=null,ps=null,t0=null,hs=null;
    for(const k in pulled){g=pulled[k].d.events.find(x=>x.id===gid);if(g){ps=pulled[k].props;hs=pulled[k].halves||{};t0=pulled[k].d.at;break}}
    if(!g)return null;
    const pp=mk==='players'?ps[gid]:mk==='more'?hs[gid]:null,ls_=mk==='more'?pp&&pp.d&&pp.d[st]:pp?pp.d&&pp.d[st]&&pp.d[st][player]:g.markets[mk];
    const ln=(ls_||[]).find(l=>String(l.line==null?'':l.line)===line),i=ln?ln.sides.findIndex(x=>x.name===name):-1;if(i<0)return null;
    const t=pp?pp.at:t0,f=fairOf(ln,i,fo(),t);
    return{id,g,mk,ln,i,side:ln.sides[i],at:t,prob:f&&f.p,used:f&&f.used,rough:f&&f.rough,sharp:f&&f.sharp,crowd:f&&f.crowd,...(f&&!f.rough?(m=>({money:m,low:lowMoney(m,mk),few:!f.n,thin:+!f.n+ +lowMoney(m,mk)+ +!!f.from}))(moneyOf(f.from||ln,f.used)):{thin:0}),from:f&&f.from?fromOf(f.from.line,mk,g,ln.sides[i]):null,far:far(g),group:groupOf(mk,{player,stat:st}),...(pp?{stat:st,player}:{})};
  }
  const legId=(g,mk,ln,x,st,player)=>[g.id,mk,st||'',player||'',ln.line,x.name].join('|');

  // ── shared pieces ──
  const back=()=>`<button type="button" class="od-back" data-act="back">${ic('back')}Back</button>`;
  const chip=(act,v,t,on)=>`<button type="button" class="od-chip" data-act="${act}" data-v="${esc(v)}" aria-pressed="${!!on}">${t}</button>`;
  const seg=(act,cur,list,label)=>`<div class="od-seg" role="group" aria-label="${label}">`+list.map(([v,t])=>`<button type="button" data-act="${act}" data-v="${v}" aria-pressed="${String(v)===String(cur)}">${t}</button>`).join('')+'</div>';
  const empty=(h,t,btn)=>`<div class="od-card od-empty"><b>${h}</b>${t||''}${btn||''}</div>`;
  const alert=t=>`<div class="od-alert">${ic('warn')}<span>${t}</span></div>`;
  const oldData=()=>{const m=data&&!host.fixed?(Date.now()-Date.parse(data.at))/60000:0;return m>60?alert(`These prices are ${mins(m)} old. Refresh before you bet.`):''};
  const bones=()=>'<div class="od-list" aria-label="Getting odds">'+'<div class="od-sk"></div>'.repeat(3)+'</div>';
  const waiting=()=>err?empty('Could not get odds',esc(err),`<button type="button" class="od-btn" data-act="refresh">Try again</button>`):bones();
  const tags=l=>(l.rough?'<span class="od-tag">Fair price is a guess</span>':'')+(l.old>WARN_MIN?`<span class="od-tag w">Price ${mins(l.old)} old</span>`:'')+(l.odd?`<span class="od-tag w">${ic('warn')}Far above others, check it</span>`:'');
  const cost=()=>data?Math.max(1,Math.ceil(data.events.reduce((a,g)=>a+Object.keys(g.markets).length,0)/10)):3;
  function head(){
    return '<div class="od-head"><nav class="od-nav'+(pro()?' five':'')+'" aria-label="Odds pages">'+pages().map(([v,t])=>`<button type="button" data-act="page" data-v="${v}"${v===page()?' aria-current="page"':''}>${t}</button>`).join('')+`</nav><button type="button" class="od-sq" data-act="page" data-v="settings" aria-label="Odds settings"${page()==='settings'?' aria-current="page"':''}>${ic('set')}</button></div>`+
      (S.page==='settings'||page()==='plan'?'':(sports.length>1?'<div class="od-chips'+(page()==='find'?' od-sp':'')+'" role="group" aria-label="Sport">'+(canWide()?chip('every','','All sports',wide()):'')+sports.map(([v,t])=>chip('sport',v,t,v===S.sport&&!wide())).join('')+'</div>':'')+
      (page()==='find'?'':`<div class="od-age"><span>${wideNow?'Checking '+esc(wideNow)+'…':busy?'Getting odds…':data?ageText():''}</span>${host.fixed?'':`<button type="button" class="od-link" data-act="refresh"${busy||wideNow?' disabled':''}>${ic('fresh')}Refresh</button>`}</div>`))+
      `<div id="od-note">${err&&data?alert(esc(err)+' Showing the last prices.'):S.page==='settings'||page()==='plan'?'':oldData()}</div>`;
  }
  function ageText(){const m=Math.round((Date.now()-Date.parse(data.at))/60000);return'Checked '+time(data.at)+(host.fixed?'':m>=90?', '+Math.round(m/60)+' hours ago':m>=2?', '+m+' min ago':'')}
  // Asks for player markets, with the price of asking on the button
  function playersCta(games,words){
    const need=games.filter(g=>!freshProps(g.id));if(!canPlayers()||!need.length)return'';
    if(scan)return`<div class="od-card od-cta"><b>Getting player prices, ${scan.done} of ${scan.of} games</b><div class="od-sk" style="height:10px;border-radius:9px"></div></div>`;
    return`<div class="od-card od-cta row"><div><b>${pro()&&words==='Add player prices'?'Add player and half prices':words}</b><p class="od-mut" style="margin-top:3px">${need.length===1?esc(title(need[0])):'Next '+need.length+' games'}, about ${need.length*(pro()?3:1)} credit${need.length*(pro()?3:1)===1?'':'s'}${left==null?'':' of '+left}</p></div><button type="button" class="od-btn main" data-act="scan" data-v="${esc(need.map(g=>g.id).join(','))}">Get them</button></div>`;
  }

  // ── Multis ──
  const worthOf=v=>{const k=S.f.promo;return k==='bonus'?[(v*100).toFixed(0)+'% kept',cash(v*S.f.stake)+(pro()?' on average':'')+' from a '+cash(S.f.stake).replace('.00','')+' bonus']:[pct(v),cash(v*S.f.stake)+' on average per '+cash(S.f.stake).replace('.00','')]};
  const fc=()=>({worth:S.f.worth/100,boost:S.f.boost/100});
  const good=v=>S.f.promo==='bonus'?v>=.65:v>0;
  const inWindow=()=>{const end=now()+S.f.hours*3600000;return upcoming().filter(g=>Date.parse(g.start)<=end&&(!S.f.same||S.f.n<2||!S.f.game||g.id===S.f.game))};
  // 'mine' looks through every bookie in the tracker; each multi still sits at one bookie
  const mineBooks=()=>books().filter(b=>b!=='mine'&&mine(b));
  const nameBk=b=>b==='mine'?'your bookies':bookName(b);
  function pool(book=S.f.book){
    const f=S.f,only=f.same&&f.n>1&&f.game?{...data,events:data.events.filter(g=>g.id===f.game)}:data;
    return legPool(only,props,{book,markets:new Set(f.mk),legMin:f.legMin,legMax:f.legMax,from:now(),to:now()+f.hours*3600000,...fo(),skip,maxAge:OLD_OK,more:pro()?halves:null});
  }
  const searchName=f=>(f.book==='mine'?'My bookies':bookName(f.book))+', '+f.n+(f.n===1?' leg':f.same?' legs same game':' legs')+', '+f.lo+' to '+f.hi+(f.promo==='plain'?'':', '+PROMOS[f.promo].name.toLowerCase());
  const saved=()=>S.saved.some(x=>x.name===searchName(S.f));
  function form(){
    const f=S.f,num=(k,label,step,lab)=>`<label class="od-fl">${label}<input type="number" inputmode="decimal" data-f="${k}" value="${f[k]}" step="${step}" min="0"${lab?` aria-label="${lab}"`:''}></label>`;
    const games=upcoming().filter(g=>Date.parse(g.start)<=now()+f.hours*3600000);
    return`<div class="od-card od-form">
      ${S.saved.length?`<div class="od-chips" role="group" aria-label="Saved searches">${S.saved.map((x,i)=>chip('load',i,(x.book==='mine'?'':tile(x.book).replace('od-tile','od-tile sm'))+esc(x.name),JSON.stringify({...x,name:0,game:'',more:0})===JSON.stringify({...f,name:0,game:'',more:0}))).join('')}</div>`:''}
      <div class="od-grid"><label class="od-fl">Bookie<span class="od-pick">${f.book==='mine'?'<i class="od-tile" style="background:var(--soft2);color:var(--tx)">ALL</i>':tile(f.book)}<select data-f="book">${host.bookies().length>1?`<option value="mine"${f.book==='mine'?' selected':''}>All mine</option>`:''}${bookOpts(f.book)}</select></span></label><label class="od-fl">Promo<select data-f="promo">${Object.entries(PROMOS).map(([k,v])=>`<option value="${k}"${k===f.promo?' selected':''}>${v.name}</option>`).join('')}</select></label></div>
      <div class="od-fl"><span>Legs</span>${seg('legs',f.n,[1,2,3,4,5].map(n=>[n,n]),'Legs')}</div>
      <div class="od-grid"><div class="od-fl"><span>Total odds</span><div class="od-range"><input type="number" inputmode="decimal" data-f="lo" value="${f.lo}" step=".1" min="1" aria-label="Lowest total odds"><span>to</span><input type="number" inputmode="decimal" data-f="hi" value="${f.hi}" step=".1" min="1" aria-label="Highest total odds"></div></div>
      <label class="od-fl">Games<select data-f="same"${f.n>1?'':' disabled'}><option value="">Different</option><option value="1"${f.same?' selected':''}>Same game</option></select></label></div>
      ${f.same&&f.n>1&&data?`<label class="od-fl">Game<select data-f="game"><option value="">Any game</option>${games.map(g=>`<option value="${esc(g.id)}"${g.id===f.game?' selected':''}>${esc(title(g))}</option>`).join('')}</select></label>`:''}
      ${f.more?`<div class="od-more">
        <div class="od-fl"><span>Use these markets</span><div class="od-wrap">${kinds().map(([k,t])=>chip('mk',k,t,f.mk.includes(k))).join('')}</div></div>
        <div class="od-fl"><span>Odds for each leg</span><div class="od-range"><input type="number" inputmode="decimal" data-f="legMin" value="${f.legMin}" step=".05" min="1" aria-label="Lowest odds for each leg"><span>to</span><input type="number" inputmode="decimal" data-f="legMax" value="${f.legMax}" step=".5" min="1" aria-label="Highest odds for each leg"></div></div>
        <div class="od-grid">${num('stake','Stake ($)',5)}${num('hours','Starts within (hours)',1)}${['lossback','oneleg'].includes(f.promo)?num('worth','A bonus is worth (%)',1):''}${f.promo==='boost'?num('boost','Boost (%)',5):''}
        ${canPlayers()?`<label class="od-fl">Player prices for<select data-f="scan">${[2,4,6,9,12].map(n=>`<option value="${n}"${n===+f.scan?' selected':''}>Next ${n} games</option>`).join('')}</select></label>`:''}</div></div>`:''}
      <div class="od-two-links"><button type="button" class="od-link" data-act="more" aria-expanded="${!!f.more}">${f.more?'Fewer options':'More options'}</button><button type="button" class="od-link${saved()?' on':''}" data-act="save" aria-pressed="${saved()}">${ic('save')}${saved()?'Saved':'Save search'}</button></div>
      ${f.promo==='plain'?'':`<p class="od-mut">${PROMOS[f.promo].hint}${['lossback','oneleg'].includes(f.promo)?` Counts each $1 of bonus as ${f.worth}c.`:f.promo==='boost'?` Set to ${f.boost}%.`:''}</p>`}</div>`;
  }
  function results(){
    if(!data)return waiting();
    const f=S.f,w=inWindow(),players=f.mk.includes('players')?playersCta(w.slice(0,f.same&&f.game?1:+f.scan),f.same?'Same game multis need player prices':'Add player prices'):'';
    if(!(f.lo>=1&&f.hi>f.lo))return empty('Check the odds range','The second number has to be higher than the first.');
    if(!w.length)return empty('No games coming up',`Nothing with prices starts in the next ${f.hours} hours.`);
const at1=f.book==='mine'?mineBooks():[f.book],legs=[],r=[];
    for(const book of at1){const p=pool(book);legs.push(...p.map(l=>({...l,bk:book})));r.push(...findMultis(p,{n:f.n,lo:f.lo,hi:f.hi,same:f.same&&f.n>1,promo:f.promo,...fc(),top:at1.length>1?8:20}).map(c=>({...c,book})))}
    r.sort((a,b)=>b.val-a.val);r.splice(20);shown=r;
    const old=legs.length?Math.round(legs.map(l=>realAge(l.side.prices[l.bk])).sort((a,b)=>a-b)[legs.length>>1]):0;
    const sk=skip.size?`<button type="button" class="od-link" data-act="unskip">Bring back ${skip.size} skipped leg${skip.size===1?'':'s'}</button>`:'';
    allOld=at1.length<2&&old>WARN_MIN;const none=!r.length||f.same&&f.n>1,cards=r.map(multiCard),some=r.some(c=>c.val>0);
    const warn=allOld&&r.length?`<p class="od-warn">${ic('warn')}<span>${esc(bookName(f.book))} prices are ${mins(old)} old. Check before you bet.</span></p>`:'';
    say2(r.length?r.length+(f.n===1?' bets':' multis')+', best '+worthOf(r[0].val)[0]:'None found');
    return(none?players:'')+
      (r.length?`<h2 class="od-h"><span>${some?`Best ${f.n===1?'bets':'multis'} at ${esc(nameBk(f.book))}`:'Nothing beats fair here. Closest:'}</span>${sk||`<small>${legs.length} legs checked</small>`}</h2>${warn}<div class="od-list">${cards.slice(0,3).join('')}${none?'':players}${cards.slice(3).join('')}</div>`+
        (f.same&&f.n>1?`<p class="od-foot">Legs from one game affect each other, so the bookie's real multi price will differ from these. Open one to check it.</p>`:'')
      :empty(legs.length?'No multis in that range':f.book==='mine'?'None of your bookies have prices here yet':bookName(f.book)+' has no prices here right now',legs.length?'Widen the odds range, allow longer legs in More options, or try fewer legs.':f.book==='mine'?'Bookies add more markets closer to the start.':`The feed loses a bookie now and then. Look at your other bookies, open a multi, then type ${esc(bookName(f.book))}'s price to see if it beats fair.`,(legs.length||f.book==='mine'||host.bookies().length<2?'':'<button type="button" class="od-btn main" data-act="mine">Look at all my bookies</button>')+sk));
  }
  // the button that opens a bet at its bookie. What it says depends on what the link can do: fill the slip, or only find the game
  const LEAGUE=new Set(['winnersbet','jimmybet','topbet','teambet','betfocus','chasebet','123bet','puntsport']);
  const goWord=(b,x)=>x.lt==='bet_slip'?'Open with the slip filled':x.lt!=='event'?'Open bookie':LEAGUE.has(b)?'Open the league':'Open the game';
  // Opened from an iPhone's Home Screen, a new window is a pop-up that shares no sign-ins and never hands over to the bookie's app. So there the
  // link goes to Safari instead (iOS 17 and up; Apple doesn't document it), or whichever way was picked in the Odds settings. Everywhere else: a new tab.
  const homeApp=()=>navigator.standalone===true,iosVer=()=>+((navigator.userAgent.match(/OS (\d+)_/)||[])[1]||0);
  const goWay=()=>!homeApp()?'new':['safari','same','new'].includes(S.go)?S.go:iosVer()>=17?'safari':'new';
  const goTo=(link,way=goWay())=>way==='safari'?`href="${esc('x-safari-'+link)}"`:way==='same'?`href="${esc(link)}"`:`href="${esc(link)}" target="_blank" rel="noopener noreferrer"`;
  function goTry(){
    if(!homeApp())return'';let b='',x=null,nm='';
    for(const w of['sportsbet','pointsbet','tab','unibet','tabtouch']){for(const k in pulled)for(const g of pulled[k].d.events)if(!x&&Date.parse(g.start)>now())for(const mk in g.markets)for(const l of g.markets[mk])for(const sd of l.sides){const y=sd.prices[w];if(!x&&y&&y.link&&y.lt==='bet_slip'&&(mine(w)||!host.bookies().length)){x=y;b=w;nm=nameOf({g,mk,ln:l,side:sd})+', '+vsOf(g)+', about '+y.p.toFixed(2)}}if(x)break}
    return`<h2 class="od-h">Bookie links on this phone</h2><div class="od-card od-form"><p class="od-mut">${x?`Each one should open ${esc(bookName(b))} with <b>${esc(nm)}</b> in the slip. Nothing is placed. Then pick the one that got you closest.`:'Open Find first so there are prices to try, then come back here.'}</p>
      ${x?[['safari','1. Open in Safari'],['same','2. Open from here'],['new','3. Open in a pop-up']].map(([w,t])=>`<a class="od-btn" ${goTo(x.link,w)}>${ic('out')}${t}</a>`).join(''):''}
      <div class="od-fl"><span>Use this one for every bet</span><div class="od-seg" role="group" aria-label="How bookie links open">${[['safari','Safari'],['same','From here'],['new','Pop-up']].map(([w,t])=>`<button type="button" data-act="set" data-k="go" data-v="${w}" aria-pressed="${goWay()===w}">${t}</button>`).join('')}</div></div></div>`;
  }
  const goBtn=(b,x,cls='',word)=>x&&x.link?`<a class="od-btn${cls}" ${goTo(x.link)}>${ic('out')}${word||goWord(b,x)}</a>`:'';
  const goSmall=(b,x)=>x&&x.link?`<a class="od-link od-slip" ${goTo(x.link)} aria-label="${goWord(b,x)} at ${esc(bookName(b))}">${ic('out')}${x.lt==='bet_slip'?'Fills slip':x.lt!=='event'?'Open':LEAGUE.has(b)?'League':'Game only'}</a>`:'';
  // a whole multi: one link where the bookie allows it, otherwise a link on each leg
  function multiGo(legs,bk,own){
    const xs=legs.map(l=>l.side.prices[bk]),nm=esc(bookName(bk));if(!bk||!xs[0])return{};
    if(legs.length===1)return{x:xs[0]};
    const games=new Set(legs.map(l=>l.g.id)).size,sgm=own&&/^https:\/\/www\.sportsbet\.com\.au\//.test(own.bet_slip_url||'')?own.bet_slip_url:null;
    if(games===1)return sgm?{x:{link:sgm,lt:'bet_slip'}}:{x:xs[0].link?{...xs[0],lt:'event'}:null,hint:xs[0].link?`${nm} can't be sent a same game multi. This opens the game${xs[0].lt==='bet_slip'?' with the first leg picked':''}, so build it there.`:''};
    if(games===legs.length&&xs.every(x=>x&&x.link&&x.lt==='bet_slip')){const link=joinSlip(bk,xs.map(x=>x.link));if(link)return{x:{link,lt:'bet_slip'},hint:bk==='bet365'?'Log in to bet365 first. If a leg is missing from the slip, add it there.':''}}
    if(!xs.some(x=>x&&x.link))return{};
    return{each:true,hint:bk==='pointsbet'?'Open each leg below. PointsBet adds them up into one multi.':bk==='tab'?'TAB only takes one leg from a link. Open one below, then add the others there.':`${nm} can't be sent a whole multi. Open each leg below.`};
  }
  const legRow=(l,extra)=>`<div class="od-leg"><span><b>${esc(nameOf(l))}</b><small class="od-mut">${esc(vs(l))}, ${short(l.g.start)}</small>${tags(l)?`<span class="od-tags">${tags(l)}</span>`:''}</span>${extra}</div>`;
  let allOld=false; // the whole bookie is old and said so once, so the legs needn't repeat it
  const multiCard=(c,i)=>{const[v,s]=worthOf(c.val);
    return`<button type="button" class="od-card od-tap" data-act="multi" data-v="${i}"><span class="od-top"><span class="od-val"><span class="od-big ${good(c.val)?'g':''}">${v}</span><small>${s}</small></span><span class="od-px">${tile(c.book)}<span class="od-big">${c.o.toFixed(2)}</span></span></span><span class="od-legs">${c.legs.map(l=>legRow({...l,old:allOld?0:realAge(l.side.prices[c.book])},`<strong>${l.p.toFixed(2)}</strong>`)).join('')}</span></button>`};
  // ── A multi for an offer ── Free hits and 1 leg fails. Same game prices can't be read from bet365, so this says what each one should pay and the
  // least worth taking. Type what the bookie really shows, and it says which of them to put on.
  const typed={};let offQ='';
  const offOpts=()=>({...S.offr[S.of],promo:S.of,worth:S.f.worth/100});
  // the legs one bookie has for an offer. which: another thread's own settings, for the one-tap page
  function offerPool(o,qs=[{data,props,halves}]){
    const end=now()+o.hours*3600000,mk=new Set(o.mk);return qs.filter(q=>q.data).flatMap(q=>legPool({...q.data,events:q.data.events.filter(g=>!o.game||g.id===o.game)},q.props,{book:o.book,markets:mk,legMin:o.legMin,legMax:8,from:now()+5*60000,to:end,...fo(true),maxAge:OLD_OK})).filter(l=>!o.stat||l.mk!=='players'||l.stat===o.stat);
  }
  const offerFind=(o,qs)=>offerMultis(offerPool(o,qs),{...o,cover:o.promo==='oneleg',top:o.top||4});
  const offId=c=>c.legs.map(l=>l.id).sort().join('&');
  let offKey='',offRes=null;
  function offList(){const o=offOpts(),k=JSON.stringify([ver,ROSTER.at,o,S.sport,S.preset,S.custom,S.minMoney,Math.floor(now()/60000)]);if(k!==offKey){offKey=k;offRes=offerFind(o)}return offRes}
  function offForm(){
    const o=S.offr[S.of],num=(k,l,st)=>`<label class="od-fl">${l}<input type="number" inputmode="decimal" data-of="${k}" value="${o[k]}" step="${st}" min="0"></label>`,games=upcoming().filter(g=>Date.parse(g.start)<=now()+o.hours*3600000);
    const stats=[...new Set(Object.values(props).flatMap(p=>p&&p.d?Object.keys(p.d):[]))].filter(k=>PLAYERS[k]);
    return`<div class="od-card od-form"><div class="od-grid"><label class="od-fl">Bookie<span class="od-pick">${tile(o.book)}<select data-of="book">${bookOpts(o.book)}</select></span></label>${num('stake','Stake ($)',5)}</div>
      ${S.of==='freehit'?`<label class="od-fl">Bonus bet comes back<select data-of="back"><option value="lose"${o.back==='lose'?' selected':''}>Only if it loses</option><option value="always"${o.back==='always'?' selected':''}>Win or lose</option></select></label>`:''}
      <label class="od-fl">Game<select data-of="game"><option value="">Any game, next ${o.hours} hours</option>${games.map(g=>`<option value="${esc(g.id)}"${g.id===o.game?' selected':''}>${esc(title(g))}, ${short(g.start)}</option>`).join('')}</select></label>
      ${S.of==='oneleg'||o.more?`<div class="od-fl"><span>Markets the promo is on</span><div class="od-wrap">${['h2h','spreads','totals','players'].filter(k=>k!=='players'||canPlayers()).map(k=>chip('ofmk',k,KINDS[k],o.mk.includes(k))).join('')}</div></div>${o.mk.includes('players')&&stats.length?`<label class="od-fl">Which player bets<select data-of="stat"><option value="">All of them</option>${stats.map(k=>`<option value="${k}"${k===o.stat?' selected':''}>${PLAYERS[k]}</option>`).join('')}</select></label>`:''}`:''}
      ${o.more?`<div class="od-more"><div class="od-grid"><div class="od-fl"><span>Total odds</span><div class="od-range"><input type="number" inputmode="decimal" data-of="lo" value="${o.lo}" step=".1" min="1" aria-label="Lowest total odds"><span>to</span><input type="number" inputmode="decimal" data-of="hi" value="${o.hi}" step=".5" min="1" aria-label="Highest total odds"></div></div>${num('legMin','Shortest leg allowed',.05)}</div>
        <div class="od-grid">${S.of==='oneleg'?`<label class="od-fl">Legs from<select data-of="same"><option value="1"${o.same?' selected':''}>One game</option><option value=""${o.same?'':' selected'}>Different games</option></select></label>`:''}${num('hours','Starts within (hours)',12)}<label class="od-fl">A bonus is worth (%)<input type="number" inputmode="decimal" data-f="worth" value="${S.f.worth}" step="1" min="0"></label></div></div>`:''}
      <button type="button" class="od-link" data-act="ofmore" aria-expanded="${!!o.more}">${o.more?'Fewer options':`Odds ${(+o.lo).toFixed(2)} to ${(+o.hi).toFixed(2)}, each leg ${(+o.legMin).toFixed(2)} or more. Change`}</button></div>`;
  }
  const offPrice=(c,q,o)=>({v:offerVal(o.promo,q,c,o),ok:q>=c.min-1e-9&&q>=o.lo-1e-9});
  function offCard(c,i,o,best){
    const id=offId(c),q=typed[id]||0,at_=offPrice(c,q>1?q:c.guess,o),nm=esc(bookName(o.book)),k=quoteOf(c.legs),own=(k.res&&k.res.quoted||[]).find(x=>x.bookmaker===o.book),others=(k.res&&k.res.quoted||[]).filter(x=>x.bookmaker!==o.book).sort((a,b)=>b.price-a.price).slice(0,3),go=multiGo(c.legs,o.book,own);
    const top=others[0]&&+others[0].price,beat=q>1&&top>q+.005;
    return`<article class="od-card od-off${q>1?at_.ok?' good':' bad':''}" data-off="${i}"><div class="od-top"><div class="od-val"><span class="od-big ${at_.v>0?'g':''}" data-ov>${cash(at_.v*o.stake)}</span><small data-ow>${offWords(c,q,o)}</small></div>${best?'<span class="od-tag g">Best one</span>':''}</div>
      <small class="od-mut od-og">${o.same?esc(title(c.legs[0].g))+', '+short(c.legs[0].g.start):c.legs.length+' different games'}</small>
      <div class="od-legs">${c.legs.map((l,j)=>`<div class="od-leg"><span><b>${esc(nameOf(l))}</b>${o.same?(t=>t?`<small class="od-mut">${esc(t>0?l.g.home:l.g.away)}</small>`:'')(teamSide(l.g,l.player)):`<small class="od-mut">${esc(vs(l))}, ${short(l.g.start)}</small>`}<span class="od-tags"><span class="od-tag ${j?'':'g'}">${j?l.p<=SHORT?'Short leg':'Second leg':l.p*l.prob>1?'Edge leg, '+pct(l.p*l.prob-1):'Closest to fair'}</span></span></span><strong>${l.p.toFixed(2)}</strong></div>`).join('')}</div>
      <div class="od-need"><div><small>Fair price</small><b>${c.fair.toFixed(2)}</b></div><div><small>Take it at</small><b>${c.min.toFixed(2)}+</b></div><label><small>${nm} shows</small><input type="number" inputmode="decimal" data-ot="${i}" value="${q||''}" step=".05" min="1" placeholder="${c.guess.toFixed(2)}?" aria-label="What ${nm} shows for this multi"></label></div>
      ${others.length?`<p class="od-mut">Same legs: ${others.map(x=>esc(bookName(x.bookmaker))+' '+(+x.price).toFixed(2)).join(', ')}.${beat?` ${nm} should be the highest, so try another one.`:''}</p>`:''}${c.rough?`<p class="od-mut">These legs may help each other more than we can tell, so the fair price could be as low as ${(1/c.hi).toFixed(2)}.</p>`:''}
      <div class="od-btns two">${go.x&&go.x.link?goBtn(o.book,go.x,'','Open '+nm):`<button type="button" class="od-btn" data-act="ofcopy" data-v="${i}">${ic('copy')}Copy legs</button>`}<button type="button" class="od-btn${q>1&&at_.ok?' main':''}" data-act="oflog" data-v="${i}">Log it</button></div></article>`;
  }
  const offWords=(c,q,o)=>{const v=offPrice(c,q,o);return q>1?v.ok?`ahead on average from ${stk(o.stake)}`:q<o.lo?`but the promo needs ${(+o.lo).toFixed(2)}`:`too low, leave this one`:`ahead on average from ${stk(o.stake)}, if it pays about ${c.guess.toFixed(2)}`};
  // the best of the ones with a real price typed in
  const offBest=(l,o)=>{let b=-1,bv=0;l.forEach((c,i)=>{const q=typed[offId(c)],x=q>1&&offPrice(c,q,o);if(x&&x.ok&&x.v>bv){bv=x.v;b=i}});return b};
  function offAll(){const r=offList();return r.even&&S.of==='freehit'&&r.list.length&&r.even.val>r.list[0].val+.01?[...r.list.slice(0,3),r.even]:r.list}
  function offView(){
    if(!data)return waiting();const o=offOpts(),w=upcoming().filter(g=>Date.parse(g.start)<=now()+o.hours*3600000&&(!o.game||g.id===o.game)),need=o.mk.includes('players')?playersCta(w.slice(0,o.game?1:6),'Player prices make these much better'):'';
    if(!w.length)return empty('No games soon',`Nothing in this sport starts in the next ${o.hours} hours. Pick another sport above.`);
    const r=offList(),l=offAll(),b=offBest(l,o),ages=l.flatMap(c=>c.legs).map(x=>realAge(x.side.prices[o.book])).sort((a,b)=>a-b),old=ages.length?Math.round(ages[ages.length>>1]):0,nm=esc(bookName(o.book));
    if(!l.length)return need+(scan?'':empty(nm+' has nothing that fits yet','Its prices for these games may not be up, or the limits are tight. Try More options, another sport, or closer to the start.'));
    say2(l.length+' options');if(pro()&&!scan)offAsk(l);
    const shape=S.of==='oneleg'&&r.even?r.even.val>r.list[0].val+.02?`Here three more even legs do better: about ${cash(r.even.val*o.stake)} instead of ${cash(r.list[0].val*o.stake)}. `:'One edge leg with two short ones beats three even legs here. ':'';
    return need+`<p class="od-warn">${ic('warn')}<span>Build each one at ${nm}, type in what it shows, and bet the one marked best. ${old>WARN_MIN?`The leg prices are ${mins(old)} old. `:''}Use cash, not a bonus bet.</span></p><div class="od-list wide">${l.map((c,i)=>offCard(c,i,o,i===b)).join('')}</div>
      <p class="od-foot">${shape}${o.same?'Fair prices allow for legs in one game helping or hurting each other, measured on real games. ':''}Counts each $1 of bonus as ${S.f.worth}c. Check the promo's own rules on shortest leg and total odds.</p>`;
  }
  // the bookies the feed can ask, for the same legs: once for each set of options, and only with plenty of credits
  async function offAsk(l){
    const o=S.offr[S.of];if(!o.same||!host.quote||host.fixed||left!=null&&left<5000||!HAS_PLAYERS.has(S.sport))return;const k=l.map(offId).join();if(k===offQ)return;offQ=k;
    for(const c of l){const key=c.legs.map(x=>x.id).sort().join('&');if(quoteOf(c.legs).res||quotes[key])continue;const q=quotes[key]={busy:true};
      try{const r=await host.quote(c.legs[0].g.id,c.legs.map(x=>x.side.ref));if(r.credits_left!=null)left=r.credits_left;q.t=Date.now();q.res={quoted:(r.quoted||[]).filter(x=>x.price>1),refused:r.refused||[]}}catch(e){delete quotes[key];break}
      q.busy=false}
    if(S.of&&page()==='multis'&&!detail)soft();
  }
  function offType(i,v){
    const o=offOpts(),l=offAll(),c=l[i];if(!c)return;const id=offId(c);if(v>1)typed[id]=v;else delete typed[id];
    const b=offBest(l,o);l.forEach((x,j)=>{const el_=box.querySelector(`[data-off="${j}"]`);if(!el_)return;const q=typed[offId(x)]||0,p=offPrice(x,q>1?q:x.guess,o);el_.classList.toggle('good',q>1&&p.ok);el_.classList.toggle('bad',q>1&&!p.ok);
      el_.querySelector('[data-ov]').textContent=cash(p.v*o.stake);el_.querySelector('[data-ow]').textContent=offWords(x,q,o);let t=el_.querySelector('.od-top>.od-tag');if(t)t.remove();if(j===b)el_.querySelector('.od-top').insertAdjacentHTML('beforeend','<span class="od-tag g">Best one</span>');
      el_.querySelector('[data-act=oflog]').classList.toggle('main',q>1&&p.ok)})}
  function offPick(k){
    S.of=S.of===k&&k?k:k;const d=new Date(now()).getDay();
    // bet365 runs its NFL free hit on Mondays and its NBA one on Tuesdays (Sydney)
    const v=k==='freehit'&&S.ofDay!==new Date(now()).toDateString()?d===1?'nfl':d===2?'nba':'':'';if(k==='freehit')S.ofDay=new Date(now()).toDateString();
    if(!HAS_PLAYERS.has(S.sport)||v&&v!==S.sport){S.sport=v||'nba';S.every=false;S.offr[k].game='';save();data=null;props={};halves={};load();return again('offer',k)}
    save();draw();fillUp();again('offer',k)}
  const offTabs=()=>`<div style="margin-bottom:14px">${seg('offer',S.of,[['freehit','Free hit'],['oneleg','1 leg fails'],['','Build my own']],'What the multi is for')}</div>`;
  const multisPage=()=>`${offTabs()}<div class="od-split"><div class="od-stick">${S.of?offForm():form()}</div><div id="od-res">${S.of?offView():results()}</div></div>`;

  // ── One multi (or one bet), on its own page ──
  const comboLegs=()=>detail.slip?slip.map(findLeg):detail.ids.map(findLeg);
  function comboPage(){
    const raw=comboLegs(),legs=raw.filter(Boolean),f=S.f;
    if(detail.slip&&!slip.length)return back()+'<h2 class="od-title" tabindex="-1">My multi</h2><p class="od-sub"></p>'+empty('No legs yet','Open a game or player and press Add to multi.');
    if(legs.length<raw.length&&!detail.slip)return back()+empty('These prices are gone','The feed no longer lists one of these legs.');
    const games=new Set(legs.map(l=>l.g.id)).size,same=legs.length>1&&games===1,mixed=legs.length>1&&games>1&&games<legs.length;
    const product=b=>legs.every(l=>l.side.prices[b]&&!stale(l.side.prices[b],l.at,OLD_OK))?multiply(legs.map(l=>l.side.prices[b].p)):0;
    const tbl=[...new Set(legs.flatMap(l=>Object.keys(l.side.prices)))].filter(b=>!SHARP[b]&&product(b)).map(b=>({b,p:product(b),old:Math.max(...legs.map(l=>realAge(l.side.prices[b])))})).sort((a,b)=>b.p-a.p);
    const q=quoteOf(legs),quoted=(q.res&&q.res.quoted)||[];
    let bk=detail.book;if(!bk||!(tbl.some(x=>x.b===bk)||quoted.some(x=>x.bookmaker===bk)))bk=detail.slip||!bk?(tbl[0]||{b:''}).b:bk;
    detail.now=bk;
    const ps=legs.map(l=>l.prob),priced=ps.every(Boolean),est=same?sameGameChance(multiply(ps.map(x=>x||0)),quoted):null,P=!priced?0:same?est||multiply(ps):multiply(ps);
    const own=quoted.find(x=>x.bookmaker===bk),go_=multiGo(legs,bk,own),begun=legs.some(l=>Date.parse(l.g.start)<=now()),rough=mixed||same||legs.some(l=>l.rough);
    const made=same&&!own&&!(detail.price>1);   // only the legs multiplied: no bookie has offered this
    const o=detail.price>1?detail.price:own?+own.price:product(bk);
    const promo=detail.promo||f.promo,v=o>1&&P&&!begun?PROMOS[promo].val(o,P,ps,fc()):null;
    const old=tbl.find(x=>x.b===bk),aged=!!old&&old.old>WARN_MIN&&!(detail.price>1);
    const odd=!(detail.price>1)&&legs.some(l=>{const ps=Object.keys(l.side.prices).filter(b=>b!==bk&&!SHARP[b]&&!stale(l.side.prices[b],l.at)).map(b=>l.side.prices[b].p);return l.side.prices[bk]&&(legs.length===1&&l.sharp&&ev(l.side.prices[bk].p,l.sharp)>TOO_GOOD||ps.length>1&&l.side.prices[bk].p>1.15*Math.max(...ps))});
    const stake=promo==='plain'&&v>0&&!rough&&!aged&&!odd&&kellyOn()?kelly(o,1/P,legs.length===1?legs[0].g.id:'',Math.max(...legs.map(l=>l.thin||0)),legs.some(l=>l.far)):null;detail.st=stake||0;
    const big=promo==='bonus'?v==null?'-':(v*100).toFixed(0)+'%':v==null?'-':pct(v);
    const head1=legs.length===1?esc(nameOf(legs[0])):detail.slip?'My multi':legs.length+' leg '+(same?'same game ':'')+'multi';
    return back()+`<div class="od-split"><div class="od-stick"><h2 class="od-title" tabindex="-1">${head1}</h2><p class="od-sub">${legs.length===1||same?esc(title(legs[0].g))+', '+short(legs[0].g.start):'From '+games+' games'}</p>
      ${begun?alert((legs.length>1?'A game here has':'This game has')+' started, so these prices no longer count.'):aged?alert(`${esc(bookName(bk))} prices are ${mins(old.old)} old. Check before you bet.`):odd?alert('This price looks too good. Check it is real before you bet.'):''}
      <div class="od-card od-hero" style="--glow:${v>0&&(promo!=='bonus'||v>=.65)?'var(--up)':'var(--tx5)'}">
        <div class="od-top" id="od-nums"><div class="od-val"><small>${promo==='bonus'?'Bonus kept':'Edge over fair'}${rough?' (rough)':''}</small><span class="od-big ${v>0?'g':''}">${big}</span><small>${v==null?begun?'Started':'No fair price for every leg':cash(v*f.stake)+(promo==='bonus'?' from a ':' on average per ')+cash(f.stake).replace('.00','')}</small></div>
        <div class="od-val" style="justify-items:end"><small>${esc(bookName(bk)||'No bookie')}</small><span class="od-px">${bk?tile(bk):''}<span class="od-big">${o>1?o.toFixed(2):'-'}</span></span><small>${made?'Legs multiplied':P?'Fair '+(1/P).toFixed(2):''}</small></div></div>
        <label class="od-fl">Promo<select data-c="promo">${Object.entries(PROMOS).map(([k,x])=>`<option value="${k}"${k===promo?' selected':''}>${x.name}</option>`).join('')}</select></label>${pro()&&promo!=='plain'&&promo!=='bonus'?`<p class="od-mut">${promo==='boost'?`Counts a ${f.boost}% boost on your winnings.`:`Counts each $1 of bonus as ${f.worth}c.`} Change it in More options on Multis.</p>`:''}
        ${made?`<p class="od-mut">${esc(bookName(bk))} will offer a different price for legs from one game. Build it there and type the price below.</p>`:''}<label class="od-fl">${same?`${esc(bookName(bk))}'s real price`:'Price you can actually get'}<input type="number" inputmode="decimal" step=".01" min="1" data-c="price" placeholder="${o>1?o.toFixed(2):'Type the odds'}" value="${detail.price>1?detail.price:''}"></label>
        <dl class="od-dl" id="od-dl">${stake==null?'':`<div><dt>Kelly stake</dt><dd>${stake?stk(stake):'Leave it'}</dd></div>`}${P?`<div><dt>Chance of winning</dt><dd>${(P*100).toFixed(1)}%</dd></div>`:''}${legs.length===1&&legs[0].used?`<div><dt>Fair price from</dt><dd>${esc(from(legs[0].used))}${legs[0].crowd&&legs[0].crowd<legs[0].sharp*.98?`, but it says ${(1/legs[0].sharp).toFixed(2)} and the other bookies say ${(1/legs[0].crowd).toFixed(2)}, so we go halfway`:legs[0].few?'. Too few other bookies to check it':''}</dd></div>${legs[0].rough?'':`<div><dt>Money behind it</dt><dd>${legs[0].money?'US'+whole(legs[0].money)+(legs[0].low?', not much':''):'Unknown'}</dd></div>`}`:''}${stake&&legs.some(l=>l.thin)?`<div><dt>Stake cut to</dt><dd>${Math.max(...legs.map(l=>l.thin||0))>1?'A quarter':'Half'}</dd></div>`:''}${legs.length===1&&settles(legs[0].g)?`<div><dt>Settles about</dt><dd>${settles(legs[0].g)}</dd></div>`:''}</dl>
        <div class="od-btns two" id="od-go">${bk&&o>1&&!begun?`${goBtn(bk,go_.x,' main')}<button type="button" class="od-btn${go_.x&&go_.x.link?'':' main'}" data-act="log">${promo==='bonus'?'Use in Bonuses':'Log this bet'}</button>`:''}${bk&&o>1&&!begun&&go_.x&&go_.x.link?'':`<button type="button" class="od-btn" data-act="copy">${ic('copy')}Copy</button>`}</div>${go_.hint&&!begun?`<p class="od-mut" style="margin:0">${go_.hint}</p>`:''}
      </div></div><div>
      ${legs.length>1||detail.slip?`<h3 class="od-h"><span>Legs</span>${detail.slip?'<button type="button" class="od-link" data-act="clear">Clear all</button>':'<button type="button" class="od-link" data-act="edit">Change legs</button>'}</h3><div class="od-card"><div class="od-legs in">${raw.map((l,i)=>l?legRow({...l},`<span class="od-acts">${go_.each&&!begun?goSmall(bk,l.side.prices[bk]):''}<strong>${l.side.prices[bk]?l.side.prices[bk].p.toFixed(2):'-'}</strong><button type="button" class="od-ico" data-act="${detail.slip?'unleg':'swap'}" data-v="${i}" aria-label="${detail.slip?'Remove':'Swap'} ${esc(nameOf(l))}">${ic(detail.slip?'x':'swap')}</button></span>`):`<div class="od-leg"><span><b>${esc(slip[i].split('|').slice(3).filter(Boolean).join(' '))}</b><small class="od-mut">Gone from the feed</small></span><button type="button" class="od-ico" data-act="unleg" data-v="${i}" aria-label="Remove leg">${ic('x')}</button></div>`).join('')}</div></div>${detail.slip?'':'<p class="od-foot">Leg not at the bookie, or the price has moved? Press the arrows to swap it for the next best one.</p>'}`:
        `<div class="od-btns${pro()&&!begun?' two od-3':''}" style="margin-bottom:22px">${pro()&&legs[0].mk&&!begun?`<button type="button" class="od-btn" data-act="keepbet" data-v="${esc(legs[0].id)}" aria-pressed="${inList(legs[0].id)}">${ic(inList(legs[0].id)?'tick':'save')}${inList(legs[0].id)?'On my list':'Save to list'}</button>`:''}<button type="button" class="od-btn" data-act="leg" data-v="${esc(legs[0].id)}" aria-pressed="${slip.includes(legs[0].id)}">${ic(slip.includes(legs[0].id)?'tick':'plus')}${slip.includes(legs[0].id)?'In my multi':'Add to my multi'}</button>${pro()&&legs[0].mk!=='h2h'?`<button type="button" class="od-btn" data-act="cell" data-m="${legs[0].mk}" data-k="${keyOf(legs[0])}" data-v="${legs[0].ln.line==null?'':legs[0].ln.line}">See every line and bookie</button>`:''}</div>`}
      ${same?sameGame(legs,q,quoted,P,promo,ps,bk):''}
      ${mixed?alert('Some of these legs share a game and some don\'t. The prices below just multiply them, and the bookie will price the shared ones differently.'):''}
      ${tbl.length?`<h3 class="od-h"><span>${same?'Legs multiplied, by bookie':legs.length===1?'Every bookie':'This multi at every bookie'}</span></h3><div class="od-card od-rows">${tbl.slice(0,all?99:8).map((x,i)=>`<button type="button" class="od-r od-tap" style="border-width:${i?'1px 0 0':'0'};background:none" data-act="usebook" data-v="${esc(x.b)}">${tile(x.b)}<span>${esc(bookName(x.b))}${x.old>WARN_MIN?`<small>${Math.round(x.old)} min old</small>`:''}</span><span class="od-num ${i?'':'best'}">${x.p.toFixed(2)}</span></button>`).join('')}${tbl.length>8?`<button type="button" class="od-btn" style="margin-top:10px" data-act="all">${all?'Show fewer':'Show all '+tbl.length}</button>`:''}</div>`:legs.length>1?empty('No bookie has every leg','Take one out to compare prices.'):''}
      ${pro()&&legs.length===1?offLines(legs[0],tbl):''}
      </div></div>`;
  }
  // bookies that don't have this exact line, and the one they do have
  function offLines(l,tbl){
    const x=items().find(y=>y.g.id===l.g.id&&y.mk===l.mk&&(y.stat||'')===(l.stat||'')&&(y.player||'')===(l.player||''));if(!x||x.kind==='h2h')return'';
    const m=mapOf(x),have=new Set(tbl.map(t=>t.b)),r=[];
    for(const b in m.books){const ln=m.books[b].ln,i=ln.sides.findIndex(s_=>s_.name===l.side.name);if(have.has(b)||SHARP[b]||ln===l.ln||i<0)continue;const sd=ln.sides[i],f=fairOf(ln,i,fo(),x.at);r.push({b,ln,sd,p:sd.prices[b].p,e:f&&!f.rough?ev(sd.prices[b].p,f.p):null})}
    if(!r.length)return'';r.sort((a,b)=>(b.e==null?-1:b.e)-(a.e==null?-1:a.e)||b.p-a.p);
    return`<h3 class="od-h"><span>On a different line</span></h3><div class="od-card od-rows">${r.slice(0,all?99:8).map((q,i)=>`<button type="button" class="od-r od-tap" style="border-width:${i?'1px 0 0':'0'};background:none" data-act="bet" data-v="${esc(legId(l.g,l.mk,q.ln,q.sd,l.stat,l.player))}" data-b="${esc(q.b)}">${tile(q.b)}<span>${esc(bookName(q.b))}<small>${esc(nameOf({...l,ln:q.ln,side:q.sd}))}</small></span><span style="text-align:right"><span class="od-num">${q.p.toFixed(2)}</span>${q.e==null?'':`<small class="${q.e>0?'g':''}">${pct(q.e)}</small>`}</span></button>`).join('')}</div>`;
  }
  function sameGame(legs,q,quoted,P,promo,ps,bk){
    if(!host.quote||!HAS_PLAYERS.has(legs[0].g.sport||S.sport))return'';
    const no=(q.res&&q.res.refused)||[],list=[...quoted].sort((a,b)=>b.price-a.price);
    return`<h3 class="od-h" id="od-real" tabindex="-1"><span>Real same game prices</span></h3>`+(q.res?(list.length?`<div class="od-card od-rows">${list.map((x,i)=>{const v=ps.every(Boolean)&&quoted.length>2?PROMOS[promo].val(+x.price,P,ps,fc()):null;return`<button type="button" class="od-r od-tap" style="border-width:${i?'1px 0 0':'0'};background:none" data-act="usebook" data-v="${esc(x.bookmaker)}">${tile(x.bookmaker)}<span>${esc(bookName(x.bookmaker))}${v==null?'':`<small class="${v>0?'g':''}">${promo==='bonus'?(v*100).toFixed(0)+'% kept':pct(v)}, rough</small>`}</span><span class="od-num ${i?'':'best'}">${(+x.price).toFixed(2)}</span></button>`}).join('')}</div>`:empty('No bookie would price it','Try swapping a leg.'))+
      (no.length?`<p class="od-foot">No price from ${esc(no.map(x=>bookName(x.bookmaker)).join(', '))}.</p>`:'')+(quoted.length>2?'<p class="od-foot">The fair price here treats the legs as separate, so it is only a guide. Legs that help each other are worth more than it says.</p>':''):
      `<div class="od-card od-cta" style="margin:0"><div><b>Ask the bookies for this exact multi</b><p class="od-mut" style="margin-top:3px">Up to 19 bookies answer. ${bk==='bet365'?"bet365 can't be asked, so build it there and type its price above. ":''}Can use up to 25 credits${left==null?'':' of your '+left}, with a daily limit.</p></div><button type="button" class="od-btn main" data-act="quote"${q.busy?' disabled':''}>${q.busy?'Asking the bookies…':'Get real prices'}</button></div>`)+
      (q.err?`<div style="margin-top:12px">${alert(esc(q.err))}</div>`:'');
  }
  const quoteOf=legs=>{const k=legs.map(l=>l.id).sort().join('&'),q=quotes[k];if(q&&q.t&&Date.now()-q.t>REUSE_MIN*60000)delete quotes[k];return quotes[k]||{}};
  async function getQuote(){
    const legs=comboLegs().filter(Boolean),key=legs.map(l=>l.id).sort().join('&'),d=detail;if(legs.length<2||(quotes[key]&&quotes[key].busy))return;
    const q=quotes[key]={busy:true};draw();again('quote');
    try{if(!await enough(25))throw new Error(lowMsg());const r=await host.quote(legs[0].g.id,legs.map(l=>l.side.ref));if(r.credits_left!=null)left=r.credits_left;q.t=Date.now();q.res={quoted:(r.quoted||[]).filter(x=>x.price>1),refused:r.refused||[]}}
    catch(e){q.err=(e&&e.message)||'Could not get multi prices. Try again.'}
    q.busy=false;
    // show the best real offer, unless the multi was built for one bookie the feed can't ask
    const top=q.res&&[...q.res.quoted].sort((a,b)=>b.price-a.price)[0];
    if(top&&d.slip&&!(d.price>1))d.book=top.bookmaker;
    if(detail&&detail.kind==='combo'){draw();focusOn('#od-real')}
  }
  function swap(i){
    const f=S.f,ids=detail.ids,legs=ids.map(findLeg),bk=detail.now,rest=legs.filter((l,j)=>j!==i);
    skip.add(bk+'|'+ids[i]);
    const keep=f.book;f.book=bk;const p=data?pool():[];f.book=keep;
    const same=legs.length>1&&new Set(legs.map(l=>l.g.id)).size===1,ok=l=>!ids.includes(l.id)&&rest.every(r=>same?r.g.id===l.g.id&&r.group!==l.group:r.g.id!==l.g.id);
    const ro=multiply(rest.map(l=>l.side.prices[bk]?l.side.prices[bk].p:1)),rp=rest.map(l=>l.prob||0);let top=null;
    for(const l of p){if(!ok(l))continue;const o=ro*l.p;if(legs.length>1&&(o<f.lo||o>f.hi))continue;const ps=[...rp,l.prob],v=PROMOS[detail.promo||f.promo].val(o,multiply(ps),ps,fc());if(!top||v>top.v)top={v,l}}
    if(!top){skip.delete(bk+'|'+ids[i]);return say('Nothing else fits your odds range. Widen it, or get more player prices.')}
    detail.ids=ids.map((x,j)=>j===i?top.l.id:x);detail.price=0;draw();again('swap',i);say('Swapped for '+nameOf(top.l)+'.');
  }
  const vs=l=>vsOf(l.g);
  // in words that still make sense later: a total says which game it is, and a same game multi names the game once
  const listOf=legs=>{const one=new Set(legs.map(l=>l.g.id)).size===1;return legs.map(l=>nameOf(l)+(!one&&l.mk==='totals'?' ('+vs(l)+')':'')).join(' + ')+(one?' ('+vs(legs[0])+')':'')};
  function textOf(legs,bk,o){return listOf(legs)+' ('+bookName(bk)+' '+o.toFixed(2)+')'}

  // ── Best bets ──
  const betKinds=()=>[['','All'],...kinds()];
  function betList(){
    if(S.betMk==='more'&&!pro())S.betMk='';
    const t0=now(),end=t0+S.hours*3600000,out=[];let checked=0;
    const each=(g,mk,ln,t,x)=>{const bm=benchmark(ln,weights(),t);if(!bm)return;ln.sides.forEach((sd,i)=>{for(const b in sd.prices){if(SHARP[b]||!allowed(b)||stale(sd.prices[b],t))continue;checked++;if(sd.prices[b].p>S.maxOdds)continue;
      const pr=sd.prices[b],o2=Object.keys(sd.prices).filter(y=>y!==b&&!SHARP[y]&&!stale(sd.prices[y],t)).map(y=>sd.prices[y].p);
      out.push({id:legId(g,mk,ln,sd,x&&x.stat,x&&x.player),g,mk,ln,side:sd,book:b,p:pr.p,e:ev(pr.p,careful(ln,bm,i,t)),fair:1/careful(ln,bm,i,t),used:bm.used,odd:o2.length>1&&pr.p>1.15*Math.max(...o2),...x})}})};
    for(const g of data.events){const s=Date.parse(g.start);if(!(s>t0&&s<=end))continue;
      for(const mk in MARKETS)if(!S.betMk||S.betMk===mk)for(const ln of g.markets[mk]||[])each(g,mk,ln,data.at);
      const pp=props[g.id];if((!S.betMk||S.betMk==='players')&&pp&&pp.d)for(const st in pp.d)for(const player in pp.d[st])for(const ln of pp.d[st][player])each(g,'players',ln,pp.at,{stat:st,player});
      const hh=pro()&&halves[g.id];if((!S.betMk||S.betMk==='more')&&hh&&hh.d)for(const st in hh.d)for(const ln of hh.d[st])each(g,'more',ln,hh.at,{stat:st,player:''})}
    // one card for each bet, at the bookie paying most
    const top=new Map();for(const b of out.sort((a,b)=>b.e-a.e)){const h=top.get(b.id);if(h)h.more++;else top.set(b.id,{...b,more:0})}
    return{list:[...top.values()],checked};
  }
  const betCard=b=>`<article class="od-card"><button type="button" class="od-in2 od-tap" data-act="bet" data-v="${esc(b.id)}" data-b="${esc(b.book)}"><span class="od-top"><span class="od-val"><span class="od-big ${b.e>0?'g':'mu'}">${pct(b.e)}</span><small>Fair ${b.fair.toFixed(2)} from ${esc(from(b.used))}</small></span><span class="od-px">${tile(b.book)}<span class="od-big">${b.p.toFixed(2)}</span></span></span><span class="od-legs">${legRow({...b,old:realAge(b.side.prices[b.book])},'')}</span></button>${goBtn(b.book,b.side.prices[b.book],' od-go')}</article>`;
  function betsRes(){
    if(!data)return waiting();
    if(S.book==='mine'&&!host.bookies().length)return empty('No bookies in your tracker yet','Add them in the tracker\'s Settings, or choose All bookies.');
    const{list,checked}=betList(),hit=list.filter(b=>b.e*100>=S.minEv),near=list.filter(b=>b.e*100<S.minEv).slice(0,hit.length?4:6);
    const w=upcoming().filter(g=>Date.parse(g.start)<=now()+S.hours*3600000).slice(0,4);
    return(!S.betMk||S.betMk==='players'?playersCta(w,'Add player prices'):'')+
      (hit.length?`<h2 class="od-h"><span>${hit.length} bet${hit.length===1?'':'s'} at ${S.minEv}% or better</span><small>${checked} prices checked</small></h2><div class="od-list wide">${hit.slice(0,60).map(betCard).join('')}</div>`:empty(checked?`Nothing beats fair by ${S.minEv}% right now`:'No prices to check',checked?`Checked ${checked} prices against ${PRESETS[S.preset][0]==='Custom'?'your custom mix':PRESETS[S.preset][0]}.`:`${S.preset==='pinnacle'?'Pinnacle has':'Your fair price sources have'} nothing for games in the next ${S.hours} hours.`))+
      (near.length?`<h2 class="od-h"><span>Smaller edges</span></h2><div class="od-list wide">${near.map(betCard).join('')}</div>`:'');
  }
  const bookSel=()=>`<label class="od-fl">Bookies<select data-s="book"><option value="">All bookies</option><option value="mine"${S.book==='mine'?' selected':''}>Only mine</option>${bookOpts(S.book)}</select></label>`;
  const betsPage=()=>usualCard()+`<div class="od-card od-form" style="margin-bottom:16px"><div class="od-grid">${bookSel()}<label class="od-fl">Smallest edge<select data-s="minEv">${[...new Set([0,1,2,3,5,S.minEv])].sort((a,b)=>a-b).map(n=>`<option value="${n}"${n===S.minEv?' selected':''}>${n}%</option>`).join('')}</select></label></div><div class="od-wrap" role="group" aria-label="Market">${betKinds().map(([k,t])=>chip('betmk',k,t,(S.betMk||'')===k)).join('')}</div></div><div id="od-res">${betsRes()}</div>`;

  // ── Games ──
  const count=l=>softs(l).filter(allowed).length;
  function mainLine(lines,t){
    const b2=l=>l.sides.length>1&&l.sides.every(x=>best(x,t).p),p=lines.filter(b2),even=l=>Math.abs(best(l.sides[0],t).p-1.95),n=new Map(lines.map(l=>[l,count(l)]));
    return(p.length?p:lines).reduce((a,b)=>n.get(b)>n.get(a)||(n.get(b)===n.get(a)&&even(b)<even(a))?b:a);
  }
  function gamesRes(){
    if(!data)return waiting();
    let d='';const list=upcoming();
    const cell=(g,mk,ln,nm)=>{const x=ln&&ln.sides.find(y=>mk==='totals'?y.name===nm:y.name===nm),t=x?best(x,data.at):{p:0};if(!x||!t.p)return'<span class="od-cell"><small>-</small></span>';
      const i=ln.sides.indexOf(x),bm=benchmark(ln,weights(),data.at),on=bm&&ev(t.p,careful(ln,bm,i,data.at))*100>=S.minEv,l=mk==='spreads'?sg(x.own):mk==='totals'?(nm==='Over'?'O ':'U ')+ln.line:bookName(t.b);
      return`<button type="button" class="od-cell${on?' on':''}" data-act="game" data-v="${esc(g.id)}" data-m="${mk}" aria-label="${esc(nm)} ${esc(l)} ${t.p.toFixed(2)} at ${esc(bookName(t.b))}"><b>${t.p.toFixed(2)}</b><small>${esc(l)}</small></button>`};
    const cards=list.map(g=>{const m={};for(const k in MARKETS){const ls_=(g.markets[k]||[]).filter(count);if(ls_.length)m[k]=mainLine(ls_,data.at)}
      const h=day(g.start)===d?'':`<h2 class="od-h">${d=day(g.start)}</h2>`,n=new Set(Object.values(g.markets).flatMap(ls_=>ls_.flatMap(softs))).size;
      return h+`<section class="od-card"><div class="od-bd"><button type="button" class="od-gt" data-act="game" data-v="${esc(g.id)}" aria-label="Open ${esc(title(g))}"><span>${time(g.start)}, ${n} bookie${n===1?'':'s'}</span>${ic('go')}</button><span></span><span class="h">Win</span><span class="h">Line</span><span class="h">Total</span>
        ${[[g.away,'Over'],[g.home,'Under']].map(([t,o])=>`<span class="t">${city(t)?`<small>${esc(city(t))}</small>`:''}${esc(nick(t))}</span>${cell(g,'h2h',m.h2h,t)}${cell(g,'spreads',m.spreads,t)}${cell(g,'totals',m.totals,o)}`).join('')}</div></section>`}).join('');
    return cards?`<div class="od-list wide">${cards}</div><p class="od-foot">Each price is the best you can get. Green means it beats fair by ${S.minEv}% or more. Tap one to see every bookie.</p>`:empty('No games with prices right now','The sport may be out of season, or bookies haven\'t opened it yet.');
  }
  const gamesPage=()=>`<div class="od-card od-form" style="margin-bottom:16px">${bookSel()}</div><div id="od-res">${gamesRes()}</div>`;
  const game=()=>data&&data.events.find(x=>x.id===detail.id);
  function gamePage(){
    const g=game();if(!g)return back()+(data?empty('This game is gone from the feed'):waiting());
    const mk=!kinds().some(x=>x[0]===S.market)?'h2h':S.market;
    return back()+`<h2 class="od-title" tabindex="-1">${esc(title(g))}</h2><p class="od-sub">${short(g.start)}</p>`+seg('market',mk,kinds(),'Market')+'<div style="height:14px"></div>'+
      (mk==='players'?playersList(g):mk==='more'?halvesList(g):lineView(g,(g.markets[mk]||[]).filter(l=>softs(l).length),mk,g.id+mk,data.at,ln=>mk==='spreads'?nick(g.home)+' '+sg(ln.line):ln.line+' '+goals()));
  }
  function halvesList(g){
    const h=halves[g.id];if(scan&&!(h&&h.d))return bones();
    if(!h||!h.d)return(err?alert(esc(err)):'')+playersCta([g],'Get player and half prices');
    const has=Object.keys(MORE).filter(k=>h.d[k]&&h.d[k].some(l=>softs(l).length));
    if(!has.length)return empty('No half or quarter prices yet','Bookies usually add them closer to the game.');
    if(!has.includes(part_))part_=has[0];
    const k=MORE[part_][1];
    return'<div class="od-chips" role="group" aria-label="Part of the game">'+has.map(x=>chip('part',x,esc(part(g,x))+(/team$/.test(MORE[x][0])?' total':' '+MARKETS[MORE[x][1]].toLowerCase()),x===part_)).join('')+'</div><div style="height:12px"></div>'+
      lineView(g,h.d[part_].filter(l=>softs(l).length),k,g.id+part_,h.at,ln=>k==='spreads'?nick(g.home)+' '+sg(ln.line):ln.line+' '+goals(),{stat:part_,player:'',as:'more'});
  }
  // One market at one line: best price each side, every bookie, then the sharp prices
  function lineView(g,lines,mk,id,t,lineName,x){
    lines=[...lines].sort((a,b)=>a.line-b.line);if(!lines.length)return empty('No bookie prices for this yet','Bookies usually add it closer to the start.');
    let k=lines.findIndex(l=>String(l.line)===pick[id]);if(k<0)k=lines.indexOf(mainLine(lines,t));
    const ln=lines[k],o=mk==='totals'||mk==='players'?ln.sides.map((y,i)=>i).filter(i=>best(ln.sides[i],t).p||ln.sides.every(y=>!best(y,t).p)):ln.sides.length>2?ln.sides.map((y,i)=>i):ln.sides.map((y,i)=>i).sort((a,b)=>(ln.sides[a].name===g.home)-(ln.sides[b].name===g.home));
    const tops=ln.sides.map(y=>best(y,t)),label=y=>mk==='spreads'?y.name+' '+sg(y.own):mk==='h2h'?y.name:y.name+' '+ln.line;
    const step=lines.length>1?`<div class="od-step"><button type="button" class="od-sq" data-act="step" data-k="${esc(id)}" data-v="${k?esc(lines[k-1].line):''}" aria-label="Lower line"${k?'':' disabled'}>${ic('back')}</button><select data-line="${esc(id)}" aria-label="Line">${lines.map(l=>`<option value="${l.line}"${l===ln?' selected':''}>${esc(lineName(l))}</option>`).join('')}</select><button type="button" class="od-sq" data-act="step" data-k="${esc(id)}" data-v="${k<lines.length-1?esc(lines[k+1].line):''}" aria-label="Higher line"${k<lines.length-1?'':' disabled'}>${ic('go')}</button></div>`:'';
    const lead=b=>Math.max(...ln.sides.map((y,i)=>tops[i].p?live(y,b,t)/tops[i].p:0)),bk=softs(ln).filter(allowed).sort((a,b)=>pro()&&(b===S.book)-(a===S.book)||lead(b)-lead(a)||a.localeCompare(b)),sharps=Object.keys(SHARP).filter(b=>ln.sides.some(y=>y.prices[b]));
    const c2=o.length>2?' c3':o.length>1?' c2':'',cell=(y,i,b)=>{const q=y.prices[b];return`<span class="od-num ${!q?'':stale(q,t)?'old':!SHARP[b]&&q.p===tops[i].p?'best':''}">${q?q.p.toFixed(2):'-'}</span>`};
    const age=b=>Math.max(...ln.sides.map(y=>y.prices[b]?realAge(y.prices[b]):0));
    const row=b=>`<div class="od-r${c2}">${tile(b)}<span>${esc(bookName(b))}${age(b)>WARN_MIN?`<small>${Math.round(age(b))} min old</small>`:''}${ln.sides.some(y=>y.prices[b]&&thin(b,y.prices[b],weights()))?`<small>Too little money there to count</small>`:''}</span>${o.map(i=>cell(ln.sides[i],i,b)).join('')}</div>`;
    const hd=`<div class="od-r hd${c2}"><span></span>${o.map(i=>`<span>${esc(mk==='h2h'||mk==='spreads'?nick(ln.sides[i].name)+(mk==='spreads'?' '+sg(ln.sides[i].own):''):label(ln.sides[i]))}</span>`).join('')}</div>`;
    const fr=ln.sides.map((y,i)=>fairOf(ln,i,fo(),t)),src=fr.find(Boolean);
    return`<div class="od-split"><div class="od-stick">${step}<div class="od-two${o.length<2?' one':o.length>2?' three':''}">`+o.map(i=>{const y=ln.sides[i],p=tops[i],f=fr[i],e=f&&p.p?ev(p.p,f.p):null,lid=legId(g,x&&x.as||mk,ln,y,x&&x.stat,x&&x.player),on=slip.includes(lid);
        return`<div class="od-side"><small>${esc(label(y))}</small><span class="od-big">${p.p?p.p.toFixed(2):'-'}</span><span class="od-who">${p.p?tile(p.b).replace('od-tile','od-tile sm')+esc(bookName(p.b)):'No price'}</span>${e==null?'':`<span class="od-tag ${e>0?'g':''}" style="justify-self:start">${pct(e)} ${pro()&&page()==='promos'?'as a cash bet':'edge'}${f.rough?', rough':''}</span>`}${pro()&&f?`<small>Good at ${(Math.ceil(100/f.p-1e-6)/100).toFixed(2)} or better</small>`:''}
          ${p.p?`<button type="button" class="od-btn" data-act="leg" data-v="${esc(lid)}" aria-pressed="${on}">${ic(on?'tick':'plus')}${on?'In multi':'Add to multi'}</button>`:''}</div>`}).join('')+`</div><p class="od-foot">${src?'Fair price from '+esc(from(src.used))+', with the bookie margin taken out.'+second(ln,fr,o,label):'No fair price for this line.'}</p></div><div>
      <h3 class="od-h" ><span>Bookies</span></h3><div class="od-card od-rows">${hd}${(all?bk:bk.slice(0,8)).map(row).join('')||'<p class="od-mut">None of your chosen bookies price this.</p>'}${bk.length>8?`<button type="button" class="od-btn" style="margin-top:10px" data-act="all">${all?'Show fewer':'Show all '+bk.length}</button>`:''}</div>
      ${pro()?otherLines(g,lines,mk,id,t,ln):''}
      ${sharps.length||src?`<h3 class="od-h"><span>Sharp prices</span></h3><div class="od-card od-rows">${hd}${sharps.map(row).join('')}${src?`<div class="od-r fair${c2}"><span class="od-tile" style="background:var(--ev);color:#fff">F</span><span>Fair price</span>${o.map(i=>`<span class="od-num">${fr[i]?(1/fr[i].p).toFixed(2):'-'}</span>`).join('')}</div>`:''}</div>`:''}</div></div>`;
  }

  // the other bookies' own view, in words, when it is the one being used or when there is none
  function second(ln,fr,o,label){
    const f=fr.find(Boolean);if(f.rough)return'';if(!f.n)return' Too few other bookies price this to check it against.';
    const i=o.filter(j=>fr[j]&&fr[j].crowd<fr[j].sharp*.98).sort((a,b)=>fr[a].crowd/fr[a].sharp-fr[b].crowd/fr[b].sharp)[0];
    return i==null?' The other bookies agree.':` The other bookies disagree: on ${esc(label(ln.sides[i]))} it says ${(1/fr[i].sharp).toFixed(2)}, they say ${(1/fr[i].crowd).toFixed(2)}. We go halfway.`;
  }
  // Everyone who isn't on the line being looked at, so nobody is missed
  function otherLines(g,lines,mk,id,t,ln){
    if(mk==='h2h')return'';const m=lineMap(lines,{kind:mk,home:g.home,away:g.away,at:t,ok:okPrice}),nm=mk==='spreads'?[g.home,g.away]:['Over','Under'];
    const off=Object.keys(m.books).filter(b=>allowed(b)&&m.books[b].ln!==ln&&!ln.sides.some(y=>y.prices[b]&&okPrice(b,y.prices[b],t)));if(!off.length)return'';
    return`<h3 class="od-h"><span>${ln===m.most?'On a different line':'On other lines'}</span><small>${off.length}</small></h3><div class="od-card od-rows">${off.sort((a,b)=>m.books[a].ln.line-m.books[b].ln.line).map(b=>{const l=m.books[b].ln;return`<button type="button" class="od-r c2 od-off" data-act="step" data-k="${esc(id)}" data-v="${l.line}" aria-label="Show ${esc(bookName(b))}'s line">${tile(b)}<span>${esc(bookName(b))}</span>${nm.map(n=>{const y=l.sides.find(z=>z.name===n);return`<span class="od-num">${y.prices[b].p.toFixed(2)}<small>${mk==='spreads'?sg(y.own):(n==='Over'?'O ':'U ')+l.line}</small></span>`}).join('')}</button>`}).join('')}</div>`;
  }
  // ── Compare ── (Starter) Every bookie in one table: a row for each bet, a column for each bookie, each on its own line.
  const VIEWS=[['all','Every price'],['diff','Different lines'],['fair','Beats fair']];
  const cmpMk=()=>kinds().some(x=>x[0]===S.market)?S.market:'h2h';
  const okPrice=(b,x,t)=>!stale(x,t);
  // what is being compared right now: { g, mk, stat, player, kind, at, lines }
  function subjects(){
    const mk=cmpMk(),out=[],gs=upcoming().filter(g=>!S.cg||g.id===S.cg);
    if(mk==='players'){const has=Object.keys(PLAYERS).filter(k=>gs.some(g=>props[g.id]&&props[g.id].d&&props[g.id].d[k]));if(!has.includes(stat))stat=has[0]||'';
      for(const g of gs){const p=props[g.id],d=p&&p.d&&p.d[stat];if(d)for(const player in d)out.push({g,mk,stat,player,kind:'players',at:p.at,lines:d[player]})}
      return{list:out,has}}
    if(mk==='more'){const has=Object.keys(MORE).filter(k=>gs.some(g=>halves[g.id]&&halves[g.id].d&&halves[g.id].d[k]));if(!has.includes(part_))part_=has[0]||'';
      for(const g of gs){const h=halves[g.id],l=h&&h.d&&h.d[part_];if(l)out.push({g,mk,stat:part_,player:'',kind:MORE[part_][1],at:h.at,lines:l})}
      return{list:out,has}}
    for(const g of gs)if(g.markets[mk])out.push({g,mk,stat:'',player:'',kind:mk,at:data.at,lines:g.markets[mk]});
    return{list:out,has:[]};
  }
  const partName=k=>MORE[k][0].replace('Home team','Home').replace('Away team','Away')+(/team$/.test(MORE[k][0])?' total':' '+MARKETS[MORE[k][1]].toLowerCase());
  const mapOf=x=>x.map=x.map||lineMap(x.lines,{kind:x.kind,home:x.g.home,away:x.g.away,at:x.at,ok:okPrice});
  const names=x=>x.kind==='h2h'||x.kind==='spreads'?(x.lines[0]&&x.lines[0].sides.length>2?[x.g.home,'Draw',x.g.away]:VS.has(x.g.sport)?[x.g.home,x.g.away]:[x.g.away,x.g.home]):['Over','Under'];
  const lineOf=(x,sd,ln)=>x.kind==='spreads'?sg(sd.own):x.kind==='h2h'?'':(sd.name==='Over'?'O ':'U ')+ln.line;
  // the line every other bookie is measured against. Ladders (20+, 25+) have no usual line, so the best covered one is used.
  const usual=x=>mapOf(x).most||mainLine(x.lines,x.at);
  function compareRes(){
    if(!data)return waiting();
    const{list}=subjects(),mk=cmpMk();
    if(!list.length)return scan?bones():(mk==='players'||mk==='more')&&canPlayers()&&upcoming().some(g=>!freshProps(g.id))?playersCta(upcoming().filter(g=>!S.cg||g.id===S.cg).slice(0,6),'Get these prices'):empty('No prices for this yet','Bookies usually add them closer to the game.');
    return S.cv==='diff'?diffRes(list,mk):board(list);
  }
  function cols(list){
    const n={};for(const x of list)for(const l of x.lines)for(const sd of l.sides)for(const b in sd.prices)if(!SHARP[b]&&okPrice(b,sd.prices[b],x.at))n[b]=(n[b]||0)+1;
    const only=S.book==='mine',a=Object.keys(n).filter(b=>!S.off.includes(b)&&(!only||mine(b)));
    return a.sort((p,q)=>(q===S.book)-(p===S.book)||mine(q)-mine(p)||n[q]-n[p]||p.localeCompare(q));
  }
  function board(list){
    const soft_=cols(list),bk=soft_.length?[...soft_,...Object.keys(SHARP).filter(b=>list.some(x=>x.lines.some(l=>l.sides.some(y=>y.prices[b]&&okPrice(b,y.prices[b],x.at)))))]:[];let rows='',last='',shown_=0;if(!bk.length)return empty('None of your bookies price this','Choose All bookies to see everyone else.');
    for(const x of list){
      const u=usual(x),m=mapOf(x),nm=names(x),at_=(l,n)=>l.sides.find(y=>y.name===n);
      const cells=bk.map(b=>{const l=m.books[b]&&(m.books[b].diff||!m.most)?m.books[b].ln:u,got=nm.map(n=>{const sd=at_(l,n),q=sd&&sd.prices[b];return q&&okPrice(b,q,x.at)?{sd,q,i:l.sides.indexOf(sd)}:null});return{b,l,diff:!!(m.books[b]&&m.books[b].diff),got}});
      const fr=nm.map(n=>{const sd=at_(u,n);return sd?fairOf(u,u.sides.indexOf(sd),fo(),x.at):null});
      const top=nm.map((n,k)=>cells.filter(c=>c.l===u&&c.got[k]&&!SHARP[c.b]).reduce((a,c)=>c.got[k].q.p>a.p?{p:c.got[k].q.p,b:c.b}:a,{p:0}));
      // an edge is only claimed from a real sharp price, never the feed's guess
      let any=false;for(const c of cells)c.win=c.got.map(q=>{if(!q||SHARP[c.b])return false;const f=fairOf(c.l,q.i,fo(),x.at),w=!!f&&!f.rough&&ev(q.q.p,f.p)*100>=S.minEv;any=any||w;return w});
      if(S.cv==='fair'&&!any)continue;shown_++;
      if(x.g.id!==last){last=x.g.id;rows+=`<tr class="g"><th colspan="${bk.length+3}" scope="colgroup"><button type="button" data-act="cgame" data-v="${esc(x.g.id)}"><b>${esc(vsOf(x.g))}</b> ${short(x.g.start)}</button></th></tr>`}
      const key=x.g.id+'|'+(x.stat||'')+'|'+(x.player||'');
      rows+=`<tr><th scope="row">${x.player?`<b>${esc(x.player)}</b>`:''}${nm.map(n=>`<span>${esc(x.kind==='h2h'||x.kind==='spreads'?nick(n):n+' '+u.line)}</span>`).join('')}</th>
        <td class="top"><button type="button" data-act="cell" data-k="${esc(key)}" data-v="${u.line==null?'':u.line}" aria-label="Best price, ${esc(x.player||title(x.g))}">${x.player?'<b></b>':''}${nm.map((n,k)=>{const sd=at_(u,n);return`<span>${top[k].p?`<small>${esc(sd?lineOf(x,sd,u):'')}</small>${top[k].p.toFixed(2)}${tile(top[k].b).replace('od-tile','od-tile sm')}`:'-'}</span>`}).join('')}</button></td>
        <td class="fair">${x.player?'<b></b>':''}${fr.map(f=>`<span>${f?(f.rough?'~':'')+(1/f.p).toFixed(2):'-'}</span>`).join('')}</td>`+
        cells.map(c=>c.got.some(Boolean)?`<td class="${c.diff?'diff':SHARP[c.b]?'sharp':''}"><button type="button" data-act="cell" data-k="${esc(key)}" data-v="${c.l.line==null?'':c.l.line}" aria-label="${esc(bookName(c.b)+', '+(x.player||title(x.g))+', '+nm.map((n,k)=>c.got[k]?n+' '+lineOf(x,c.got[k].sd,c.l)+' '+c.got[k].q.p.toFixed(2):'').join(', ')+(c.diff?', different line':''))}">${x.player?'<b></b>':''}${c.got.map((q,k)=>q?`<span class="${c.win[k]?'win':c.l===u&&!SHARP[c.b]&&q.q.p===top[k].p?'best':''}"><small>${esc(lineOf(x,q.sd,c.l))}</small>${q.q.p.toFixed(2)}</span>`:'<span>-</span>').join('')}</button></td>`:'<td><span class="no">-</span></td>').join('')+'</tr>';
    }
    if(!shown_)return empty('Nothing beats fair by '+S.minEv+'% here','Try another market or sport, or lower the smallest edge in settings.');
    return`<div class="od-key"><span><i class="win"></i>Beats fair by ${S.minEv}%</span><span><i class="best"></i>Best price</span>${cmpMk()==='h2h'||cmpMk()==='more'&&MORE[part_]&&MORE[part_][1]==='h2h'?'':'<span><i class="diff"></i>Different line</span>'}</div>
      <div class="od-board" tabindex="0" role="region" aria-label="Every bookie's prices"><table><thead><tr><th scope="col">${shown_} ${shown_===1?'bet':'bets'}</th><th scope="col">Best</th><th scope="col" class="fair">Fair</th>${bk.map(b=>`<th scope="col">${tile(b)}<small>${esc(bookName(b))}</small></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
      <p class="od-foot">Best and Fair are for the line most bookies use. ~ means the fair price is a guess. The last columns are the sharp prices. Swipe sideways for more, tap a price to open that bet.</p>`;
  }
  const easierBy=(x,d)=>x.kind==='spreads'?nick(d.name,x.g.sport)+' get '+d.gap+' '+(d.gap===1?goals(x.g.sport).slice(0,-1):goals(x.g.sport))+' more start':d.name+' is '+d.gap+' easier';
  function diffRes(list,mk){
    const out=[];for(const x of list)for(const d of mapOf(x).diff)if(allowed(d.b)){const f=fairOf(d.ln,d.i,fo(),x.at);out.push({x,d,e:f?ev(d.p,f.p):null,rough:f&&f.rough})}
    if(!out.length)return empty(mk==='h2h'?'Win bets have no line':'Every bookie is on the same line',mk==='h2h'?'Choose Line, Total, Players or Halves above.':'Try another market, or All bookies.');
    // better line and a better price first, then by edge over fair, or by how little the easier line costs
    const worth=o=>o.e!=null?o.e:o.d.other?o.d.p/o.d.other.p-1:-1;out.sort((a,b)=>b.d.beats-a.d.beats||worth(b)-worth(a));
    const good=out.filter(o=>o.d.beats),rest=out.filter(o=>!o.d.beats);
    return(good.length?`<h2 class="od-h"><span>Easier line, same or better price</span><small>${good.length}</small></h2><div class="od-list wide">${good.slice(0,20).map(diffCard).join('')}</div>`:'')+
      (rest.length?`<h2 class="od-h"><span>Easier line, lower price</span><small>${rest.length}</small></h2><div class="od-list wide">${rest.slice(0,all?80:6).map(diffCard).join('')}</div>${rest.length>6?`<button type="button" class="od-btn" style="margin-top:12px" data-act="all">${all?'Show fewer':'Show all '+rest.length}</button>`:''}`:'');
  }
  const diffCard=({x,d,e,rough})=>{const sd=d.ln.sides[d.i],u=mapOf(x).most,us=u.sides.find(y=>y.name===d.name),leg={g:x.g,mk:x.mk,stat:x.stat,player:x.player,ln:d.ln,side:sd},ln=(s_,l)=>x.kind==='spreads'?sg(s_.own):String(l.line);
      return`<article class="od-card od-diff"><div class="od-top"><div class="od-val"><b>${esc(nameOf(leg))}</b><small>${esc(vsOf(x.g))}, ${short(x.g.start)}</small></div>${tile(d.b)}</div>
        <div class="od-vs"><div class="on"><small>${esc(bookName(d.b))}</small><span class="od-big">${esc(ln(sd,d.ln))}</span><b>${d.p.toFixed(2)}</b></div><div><small>Most bookies (${mapOf(x).n})</small><span class="od-big">${esc(ln(us,u))}</span><b>${d.other?d.other.p.toFixed(2)+' at '+esc(bookName(d.other.b)):'-'}</b></div></div>
        <div class="od-tags"><span class="od-tag ${d.beats?'g':''}">${esc(easierBy(x,d))}</span><span class="od-tag ${d.beats?'g':''}">${d.beats?d.p>d.other.p?'and pays more':'for the same price':d.other?'but pays '+(d.other.p-d.p).toFixed(2)+' less':''}</span>${e==null?'':`<span class="od-tag ${e>0?'g':''}">${pct(e)} against fair${rough?', rough':''}</span>`}</div>
        ${goBtn(d.b,sd.prices[d.b],' od-go')}<div class="od-cf"><button type="button" class="od-link" style="margin:0" data-act="cell" data-k="${esc(x.g.id+'|'+(x.stat||'')+'|'+(x.player||''))}" data-m="${x.mk}" data-v="${d.ln.line}">Every bookie</button>${page()==='find'?acts('lines',{g:x.g,x,d}):''}</div></article>`};
  // the sentence at the top that says what is on screen
  function looking(){
    const mk=cmpMk(),g=S.cg&&data&&data.events.find(x=>x.id===S.cg),what=mk==='players'?(stat?'Player '+(PLAYERS[stat]==='Pts + Reb + Ast'?'points + rebounds + assists':PLAYERS[stat].toLowerCase()):'Players'):mk==='more'?(part_?partName(part_):'Halves'):{h2h:'Who wins',spreads:'The line (head start)',totals:'Total '+goals()}[mk];
    return`<div class="od-look"><h2>${esc(what)}</h2><p>${esc(g?title(g):'Every '+sports.find(x=>x[0]===S.sport)[1]+' game')}, ${S.book==='mine'?'your bookies':S.book?esc(bookName(S.book))+' first, then everyone else':'all bookies'}. ${{all:'Each column is one bookie, showing its own line and price.',diff:'Bookies whose line is not the one most of them use.',fair:'Only bets where a bookie beats the fair price.'}[S.cv]}${S.off.length?` ${S.off.length} left out in Filters.`:''}</p></div>`;
  }
  function comparePage(){
    if(!VIEWS.some(v=>v[0]===S.cv))S.cv='all';if(S.cg&&data&&!upcoming().some(g=>g.id===S.cg))S.cg='';
    const mk=cmpMk(),{has}=data?subjects():{has:[]};
    return`<div class="od-pickers"><div class="od-p1">${seg('market',mk,kinds(),'Market')}${seg('view',S.cv,VIEWS,'Show')}</div>
      ${has.length?`<div class="od-chips" role="group" aria-label="${mk==='players'?'Stat':'Part of the game'}">${has.map(k=>mk==='players'?chip('stat',k,PLAYERS[k],k===stat):chip('part',k,esc(partName(k)),k===part_)).join('')}</div>`:''}
      <div class="od-p2"><select data-s="cg" aria-label="Game"><option value="">All games</option>${upcoming().map(g=>`<option value="${esc(g.id)}"${g.id===S.cg?' selected':''}>${esc(nick(g.away)+' at '+nick(g.home))}</option>`).join('')}</select><select data-s="book" aria-label="Bookies"><option value="">All bookies</option><option value="mine"${S.book==='mine'?' selected':''}>Only mine</option>${bookOpts(S.book)}</select></div></div><div id="od-res">${data?looking():''}${compareRes()}</div>`;
  }
  // ── Players ──
  function playersList(g){
    const p=props[g.id];if(scan&&!(p&&p.d))return bones();
    if(!p||!p.d)return(err?alert(esc(err)):'')+playersCta([g],'Get player prices');
    const has=Object.keys(PLAYERS).filter(k=>p.d[k]&&Object.values(p.d[k]).some(l=>l.some(count)));
    const again=`<div class="od-age"><span>Player prices from ${time(p.at)}</span>${host.fixed?'':`<button type="button" class="od-link" data-act="scan" data-v="${esc(g.id)}"${scan?' disabled':''}>${ic('fresh')}Refresh, ${pro()?'3 credits':'1 credit'}</button>`}</div>`;
    if(!has.length)return again+empty('No player prices yet','Bookies usually add them in the day before the game.');
    if(!has.includes(stat))stat=has[0];
    const over=x=>{const sd=x.ln.sides.find(y=>y.name==='Over');return sd&&best(sd,p.at).p||999};
    const list=Object.entries(p.d[stat]).map(([name,ls_])=>{const lines=ls_.filter(count);if(!lines.length)return null;
      let top=null;for(const l of lines)l.sides.forEach((x,i)=>{const f=fairOf(l,i,fo(),p.at),t=best(x,p.at);if(f&&t.p&&t.p<=S.maxOdds){const e=ev(t.p,f.p);if(!top||e>top.e)top={e,t:x.name+' '+l.line,r:f.rough}}});
      return{name,ln:mainLine(lines,p.at),top}}).filter(Boolean).sort((a,b)=>b.ln.line-a.ln.line||over(a)-over(b)||a.name.localeCompare(b.name));
    return'<div class="od-chips" role="group" aria-label="Stat">'+has.map(k=>chip('stat',k,PLAYERS[k],k===stat)).join('')+'</div>'+again+'<div class="od-list wide">'+list.map(x=>`<button type="button" class="od-card od-tap od-pl" data-act="player" data-v="${esc(x.name)}"><span class="od-val"><b style="font-size:15px">${esc(x.name)}</b><small>${x.ln.line} ${unit(stat)}</small>${x.top&&x.top.e*100>=S.minEv?`<span class="od-tags"><span class="od-tag g">${pct(x.top.e)} on ${x.top.t}${x.top.r?', rough':''}</span></span>`:''}</span>${['Over','Under'].map(n=>{const sd=x.ln.sides.find(y=>y.name===n),t=sd&&best(sd,p.at);return t&&t.p?`<span class="od-cell"><b>${t.p.toFixed(2)}</b><small>${n}</small></span>`:''}).join('')}</button>`).join('')+'</div>';
  }
  function playerPage(){
    const g=game(),p=props[detail.id],lines=p&&p.d&&p.d[detail.stat]&&p.d[detail.stat][detail.player];
    if(!g||!lines)return back()+empty('These prices are gone from the feed');
    return back()+`<h2 class="od-title" tabindex="-1">${esc(detail.player)}</h2><p class="od-sub">${PLAYERS[detail.stat]}, ${esc(title(g))}</p>`+lineView(g,lines.filter(l=>softs(l).length),'players',g.id+detail.stat+detail.player,p.at,l=>l.line+' '+unit(detail.stat),{stat:detail.stat,player:detail.player});
  }
  // Up to three games a call, one call after the other
  async function getPlayers(ids,sport=S.sport){
    if(scan||!ids.length)return;if(!await enough())return say(lowMsg());if(scan)return;const q=pulled[sport],mineP=q?q.props:props,mineH=q?q.halves:halves;scan={done:0,of:ids.length};err='';soft();
    // two lots at once on the paid plan, which is as many calls a second as the feed allows with room to spare
    let next=0;const lot=async()=>{while(next<ids.length&&!err){const some=ids.slice(next,next+=3);
      try{const full=pro(),hv=full?host.feed({sport,events:some,more:true}).then(api.oddsFromArbifold):null;if(hv)hv.catch(()=>{});const d=await(full?host.feed({sport,events:some,full:true}).then(api.oddsFromArbifold):host.players(sport,some));if(d.left!=null)left=d.left;for(const id of some){const e=d.events.find(x=>x.id===id);mineP[id]={d:e?e.players:{},at:d.at,t:Date.now(),full}}
        if(full){const h=await hv;if(h.left!=null)left=h.left;for(const id of some){const e=h.events.find(x=>x.id===id);mineH[id]={d:e?e.more:{},at:h.at,t:Date.now()}}}}
      catch(e){err=(e&&e.message)||'Could not get player prices.';break}
      ver++;scan.done+=some.length;if(S.sport===sport||wide())soft();
    }};
    await Promise.all(pro()&&!host.demo?[lot(),lot()]:[lot()]);
    scan=null;keep(sport);soft();
    if(S.sport!==sport&&!err&&!wideNow)fillUp();
  }
  // On Starter credits are plentiful, so player and half prices come in by themselves for the next AHEAD_N games.
  // It stops once credits run low, and never does this on the free plan.
  function fillUp(hand){
    if(wide())return loadWide(false,hand);
    if(!pro()||!data||scan||busy||!canPlayers()||left!=null&&left<300||!box.offsetParent)return;
    const need=upcoming().filter(g=>Date.parse(g.start)<=now()+S.hours*3600000).slice(0,AHEAD_N).filter(g=>!freshProps(g.id)||hand&&Date.now()-props[g.id].t>60000).map(g=>g.id);if(need.length)return getPlayers(need);
  }

  // ── Starter plan ── Everything here stays out of sight until the feed says the account is on Starter (or its free day).
  // The plan is read from the feed each time, never guessed, so it turns itself on and off.
  let plan=null,arm=false,boosts=null,picks=null,watch=null,placed=null,doing='';
  const pro=()=>!!plan&&Array.isArray(plan.categories)&&plan.categories.includes('alternate')&&!(plan.unlock&&Date.parse(plan.unlock.until)<=Date.now());
  // The feed starts the one-off free 24 hours by itself once the free credits run out, and only a coach may choose that.
  // So on the free plan nothing more is read once they are nearly gone. Asking how many are left is free.
  const LOW=40;
  async function enough(cost=0){
    if(host.demo||host.fixed||!host.feed)return true;
    if(pro()&&left>=LOW)return true;
    if(!(left>=150))try{const u=await host.feed({usage:true});if(u&&u.plan){plan=u;if(u.credits_remaining!=null)left=u.credits_remaining}}catch(e){}
    return pro()||left==null||left>=LOW+cost;
  }
  const lowMsg=()=>`Only ${left} free credits left this month. Using them up would start the one-off free 24 hours, so nothing more is read until they reset.`;
  const page=()=>pro()?(S.page==='bets'?'find':S.page):['find','promos','plan'].includes(S.page)?'multis':S.page;
  const pages=()=>pro()?[['find','Find'],['promos','Promos'],PAGES[0],['games','Compare'],['plan','Plan']]:PAGES;
  const kinds=()=>Object.entries(KINDS).filter(([k])=>k==='players'?canPlayers():k!=='more'||pro()&&canPlayers());
  async function getPlan(solo){
    if(!host.feed||host.fixed)return;
    const was=pro();
    try{const u=await host.feed({usage:true});if(u&&u.plan){plan=u;if(u.credits_remaining!=null)left=u.credits_remaining}}catch(e){return}
    if(!pro()&&!S.f.mk.some(k=>k!=='more'))S.f.mk=[...FIND.mk]; // a search left on halves only would find nothing now
    if(pro()!==was||S.page==='settings')soft();
    if(pro()&&!was){if(!placed)db.get('_placed').then(v=>{placed=Array.isArray(v)?v:[]});if(!solo)fillUp()}
  }
  async function act1(name,body,done){
    if(doing)return;doing=name;draw();
    try{await done(await host.feed(body))}catch(e){say((e&&e.message)||'That did not work. Try again.')}
    doing='';draw();
  }
  // ── Every sport at once ── Find and Promos can look through all the sports together.
  const canWide=()=>pro()&&sports.length>1&&['find','promos'].includes(page()),wide=()=>S.every&&canWide();
  const AHEAD_N=40; // how many games' player prices come in by themselves, soonest first, which is about as far as the bookies have players up
  const WIDE_MIN=15; // another sport's prices older than this are left out until they are read again
  const scopes=()=>wide()?sports.map(([v])=>pulled[v]).filter(q=>q&&(host.demo||Date.now()-q.t<WIDE_MIN*60000)).map(q=>({data:q.d,props:q.props,halves:q.halves||{}})):data?[{data,props,halves}]:[];
  const whereIs=id=>{for(const k in pulled){const q=pulled[k],g=q.d.events.find(e=>e.id===id);if(g)return{g,sport:k,p:q.props[id]}}return null};
  let wideNow='',ver=0; // ver goes up whenever any price changes
  // Asks for a sport's main prices before its turn comes, so the page isn't waiting on one sport at a time. early[v] holds the answer
  const ask_=async v=>host.load(v),early={},warm=list=>{if(!pro()||host.demo||left!=null&&left<2000)return;for(const v of list)if(!early[v]&&!asking[v]){const p=early[v]=ask_(v);p.catch(()=>{});setTimeout(()=>{if(early[v]===p)delete early[v]},45000)}};
  const loadOne=v=>{const p=asking[v]||(asking[v]=(early[v]||ask_(v)).finally(()=>{delete asking[v];delete early[v]}));return p};
  async function loadWide(force,hand){
    if(wideNow||scan||!wide()||!box.offsetParent)return;let got=0,bad='';const v0=ver;
    try{
      const due=v=>{const had=pulled[v];return!(had&&Date.now()-had.t<(hand?.25:force?1:5)*60000)};
      for(const[n_,[v,t]]of sports.entries()){
        if(!wide())return;const had=pulled[v];if(had&&Date.now()-had.t<(hand?.25:force?1:5)*60000){got++;continue}
        if(left!=null&&left<300&&!hand)break;
        wideNow=t;tried=Date.now();soft();const p=loadOne(v);warm(sports.slice(n_+1).map(x=>x[0]).filter(due).slice(0,2));
        try{take(v,await p);got++}catch(e){bad=(e&&e.message)||'Could not get odds. Try again.'}
      }
      err=got?'':bad;
      // player and half prices for the next few games, whichever sport they are in
      if(!(left!=null&&left<300)){
        const next=sports.filter(([v])=>HAS_PLAYERS.has(v)&&pulled[v]).flatMap(([v])=>wantPl(pulled[v],S.hours,AHEAD_N,hand).map(g=>({v,g}))).sort((a,b)=>Date.parse(a.g.start)-Date.parse(b.g.start)).slice(0,host.demo?99:AHEAD_N),by={};
        for(const{v,g}of next)if(g.need_)(by[v]=by[v]||[]).push(g.id);
        for(const v in by){if(!wide())return;wideNow=sports.find(x=>x[0]===v)[1]+' players';await getPlayers(by[v],v)}
      }
      if(host.demo){if(!boosts)await getBoosts();if(!picks)await getPicks()}
    }finally{wideNow='';if(ver!==v0||bad)soft()}
  }
  const items=(qs=scopes())=>{
    const t0=now(),out=[]; // every game still to come: two prices that fit together are good however far off it starts
    for(const q of qs)for(const g of q.data.events){if(!(Date.parse(g.start)>t0))continue;
      for(const mk in MARKETS)if(g.markets[mk])out.push({g,mk,kind:mk,at:q.data.at,lines:g.markets[mk]});
      const p=q.props[g.id],h=q.halves[g.id];
      if(p&&p.d)for(const stat in p.d)for(const player in p.d[stat])out.push({g,mk:'players',kind:'players',stat,player,at:p.at,lines:p.d[stat][player]});
      if(h&&h.d)for(const stat in h.d)out.push({g,mk:'more',kind:MORE[stat][1],stat,player:'',at:h.at,lines:h.d[stat]})}
    return out;
  };
  // two prices only work together if both are real right now
  const pairOk=(b,x)=>allowed(b)&&realAge(x)<=STALE_MIN;
  // the stakes to show, and what is left whichever side wins with exactly those stakes
  // How much on each arb, both sides together: what was typed, or a tenth of the bank. Balances only hold it back when that was asked for (S.lCash), because money can always be put in
  const arbWant=()=>S.arbT>0?S.arbT:Math.max(100,Math.floor(bank()*.1/50)*50),most=b=>Math.max(0,...funds().filter(x=>sameBook(x.name,b)).map(x=>+x.bal||0));
  function arbSize(c){
    const t=arbWant();if(S.arbT>0||!S.lCash||!hasFunds())return{t};
    const l=c.legs.map(l=>({b:l.b,have:fundAt(l.b),need:l.share*t})).sort((a,b)=>a.have/a.need-b.have/b.need)[0],fit=Math.floor(t*l.have/l.need/10)*10;
    return fit>=t?{t}:fit>=100?{t:fit,held:l}:{t,short:l};
  }
  const fundM=new Map();let fundT=-1e9;const fundAt=b=>{const t=performance.now();if(t-fundT>1000){fundT=t;fundM.clear()}if(!fundM.has(b))fundM.set(b,most(b));return fundM.get(b)};
  const sizeTag=c=>{const z=arbSize(c),x=z.held||z.short;return!x?'':z.held?`<span class="od-tag">Sized to your ${whole(Math.floor(x.have))} at ${esc(bookName(x.b))}</span>`:`<span class="od-tag w">Needs ${whole(Math.ceil(roundPair(c).st[c.legs.findIndex(l=>l.b===x.b)]))} at ${esc(bookName(x.b))}, you have ${whole(Math.floor(x.have))}</span>`};
  const pairAmt=c=>c.hit==null&&c.profit>0?arbSize(c).t:S.arbT||100;
  function roundPair(c,t=pairAmt(c)){const ex=c.legs.map(l=>l.share*t),w=ex.map(Math.round),worst=x=>Math.min(x[0]*c.legs[0].p,x[1]*c.legs[1].p)-x[0]-x[1],a=r2(ex[0]),e=[a,r2(t-a)];
    // on bigger amounts, round to $10, $5 or $1 when it gives up less than a tenth of the profit
    if(t>=200&&c.profit>0)for(const k of[10,5,1]){const y=ex.map(v=>Math.round(v/k)*k);if(y[0]&&y[1]&&worst(y)>=.9*worst(e))return{st:y,win:worst(y)}}
    return t>=40&&c.profit*t-worst(w)<.35&&(worst(w)>0||!(c.profit>0))?{st:w,win:worst(w)}:{st:e,win:worst(e)}}
  const pairLeg=(c,l)=>{const sd=l.ln.sides[l.i];return`<div class="od-leg"><span><b>${esc(nameOf({...c,ln:l.ln,side:sd}))}</b><small class="od-stk"><b>${stk(roundPair(c).st[c.legs.indexOf(l)])}</b> at ${esc(bookName(l.b))}</small></span><span class="od-acts">${goSmall(l.b,sd.prices[l.b])}<span class="od-px">${tile(l.b)}<strong>${l.p.toFixed(2)}</strong></span></span></div>`};
  const pairCard=(c,big,small,good_,tag,way)=>`<article class="od-card"><div class="od-top"><div class="od-val"><span class="od-big ${good_?'g':''}">${big}</span><small>${small}</small></div><small class="od-mut" style="text-align:right;flex:none;max-width:48%">${esc(vsOf(c.g))}<br>${short(c.g.start)}</small></div><div class="od-legs">${c.legs.map(l=>pairLeg(c,l)).join('')}</div>${tag||c.lines_?`<div class="od-tags" style="margin-top:8px">${tag}${linesTag(c)}</div>`:''}<div class="od-cf"><button type="button" class="od-link" style="margin:0" data-act="cell" data-m="${c.mk}" data-k="${keyOf(c)}" data-v="${c.legs[0].ln.line==null?'':c.legs[0].ln.line}">Every bookie</button>${acts(way,c)}</div></article>`;
  const oddPair=c=>c.profit>.08?`<span class="od-tag w">${ic('warn')}Too good? Check both prices</span>`:'';
  // ── Find ── Every way of making money from a price, in one list with one set of filters.
  // [id, name, what it is, what to expect]
  const WAYS=[
    ['arbs','Arbs','Bet both sides at two bookies and make money whoever wins, if both prices are still there.'],
    ['value','Value bets','One bookie pays more than it should. You win over lots of bets, not every bet.'],
    ['lines','Easier lines','A bookie on an easier line that still pays the same or more.'],
    ['boosts','Boosts','Multis a bookie has lifted the price on. Most small boosts are still bad bets.'],
    ['pickem',"Pick'em",'Pick 3 legs at Dabble. These should land more often than the payout needs.'],
    ['middles','Middles','Bet both sides with a gap between them. Usually a small loss, sometimes both win.'],
    ['turn','Turnover','Cheap ways to clear a deposit offer, both sides at 1.50 or more. Costs a little, makes nothing by itself.']];
  let sheet=false,openOff=false,openTop=false;
  const shut=()=>{sheet=false;draw();again('sheet')};
  // what can be filtered: [setting, its usual value, words for a filter that is on]
  const filters=()=>[['q','','\u201c'+S.q+'\u201d'],['book','',S.book==='mine'?'My bookies':bookName(S.book||'')],['betMk','',KINDS[S.betMk]],['hours',DEF.hours,span(S.hours).replace(/^./,c=>c.toUpperCase())],['minEv',DEF.minEv,S.minEv?S.minEv+'% edge or more':'Any edge'],['maxOdds',DEF.maxOdds,S.maxOdds>=50?'Any odds':'Odds up to '+S.maxOdds],['off','',S.off.length+' left out'],['agree',0,'2 sharp prices agree'],['sort','best',S.sort==='soon'?'Soonest first':'Likeliest first']];
  const filtersOn=()=>filters().filter(([k,d])=>k==='off'?S.off.length:(S[k]==null?'':S[k])!==d);
  const opts=(k,list)=>`<div class="od-seg" role="group">${list.map(([v,t])=>`<button type="button" data-act="set" data-k="${k}" data-v="${v}" aria-pressed="${(S[k]==null?'':S[k])===v}">${t}</button>`).join('')}</div>`;
  const own=(k,list,t)=>list.some(x=>x[0]===S[k])?list:[...list,[S[k],t]].sort((a,b)=>a[0]-b[0]); // a number typed in settings still shows here
  const filterForm=(top='')=>`<div class="od-filters">${top}<div><span>Team or player</span><input type="search" data-q value="${esc(S.q)}" placeholder="Any" aria-label="Team or player" autocomplete="off" enterkeyhint="search"></div>
      <div><span>Bookies</span><select data-s="book" aria-label="Bookies"><option value="">All bookies</option><option value="mine"${S.book==='mine'?' selected':''}>Only mine</option>${bookOpts(S.book)}</select>
        <details data-open2${openOff?' open':''}><summary>Leave some out${S.off.length?' ('+S.off.length+')':''}</summary><p class="od-mut" style="margin:2px 0 8px">Tap any bookie that limits you.</p><div class="od-wrap">${books().filter(b=>S.book!=='mine'||mine(b)).map(b=>`<button type="button" class="od-bkb" data-act="off" data-v="${esc(b)}" aria-pressed="${S.off.includes(b)}" aria-label="Leave out ${esc(bookName(b))}" title="${esc(bookName(b))}">${tile(b)}<small>${esc(bookName(b))}</small></button>`).join('')}</div></details></div>
      <div><span>Type of bet</span><div class="od-wrap" role="group" aria-label="Type of bet">${[['','All'],...Object.entries(KINDS)].map(([k,t])=>`<button type="button" class="od-chip" data-act="set" data-k="betMk" data-v="${k}" aria-pressed="${(S.betMk||'')===k}">${t}</button>`).join('')}</div></div>
      <div><span>Starts in the next</span>${opts('hours',own('hours',[[3,'3 hrs'],[24,'Day'],[72,'3 days'],[168,'Week'],[720,'All']],S.hours+' hrs'))}</div>
      <div><span>Smallest edge (not for arbs)</span>${opts('minEv',own('minEv',[[0,'Any'],[2,'2%'],[4,'4%'],[6,'6%']],S.minEv+'%'))}</div>
      <div><span>Longest odds</span>${opts('maxOdds',own('maxOdds',[[2.5,'2.50'],[4,'4.00'],[8,'8.00'],[50,'Any']],String(S.maxOdds)))}</div>
      <div><span>Fair price checked by</span>${opts('agree',[[0,'1 sharp price'],[2,'2 that agree']])}</div>
      <div><span>Total on each arb ($)</span><input type="number" inputmode="decimal" data-s="arbT" value="${S.arbT||''}" min="0" step="50" placeholder="${arbWant()}" aria-label="Total on each arb"><small class="od-mut">${S.arbT?'Clear it to go by your bank.':bank()>0?'A tenth of your bank, or less if a bookie is short.':''}</small></div></div>`;
  // which sharp prices, each on its own, say this side is worth more than the bookie pays for
  const sharpsFor=(ln,i,p,t)=>Object.keys(SHARP).filter(b=>{const q=ln.sides.map(x=>x.prices[b]);if(q.some(x=>!x||stale(x,t)||thin(b,x,weights())))return false;const f=fairProbs(q.map(x=>x.p));return!!f&&p*f[i]>1});
  // r: whose limits to use. Without it, the filters on the screen.
  function valueBets(its,r={ok:allowed,minEv:S.minEv,minOdds:0,maxOdds:S.maxOdds,agree:S.agree}){
    const top=new Map(),w=weights();
    for(const it of its)for(const ln of it.lines){const bm=benchmark(ln,w,it.at);if(!bm)continue;
      ln.sides.forEach((sd,i)=>{for(const b in sd.prices){const x=sd.prices[b];if(SHARP[b]||!r.ok(b)||stale(x,it.at)||realAge(x)>WARN_MIN||x.p>r.maxOdds||x.p<r.minOdds)continue;
        if(!(ev(x.p,bm.probs[i])*100>=Math.max(r.minEv,1e-9)))continue;const pr=careful(ln,bm,i,it.at),e=ev(x.p,pr);if(!(e>0)||e*100<r.minEv)continue;
        const id=legId(it.g,it.mk,ln,sd,it.stat,it.player),h=top.get(id);if(h){h.more++;if(h.e>=e)continue}
        const agree=sharpsFor(ln,i,x.p,it.at);if(agree.length<r.agree)continue;const few=!crowdOf(ln,it.at),money=moneyOf(bm.from||ln,bm.used),low=lowMoney(money,it.mk);
        const o2=Object.keys(sd.prices).filter(y=>y!==b&&!SHARP[y]&&!stale(sd.prices[y],it.at)).map(y=>sd.prices[y].p);
        top.set(id,{id,g:it.g,mk:it.mk,stat:it.stat,player:it.player,ln,side:sd,book:b,p:x.p,e,prob:pr,fair:1/pr,sharp:1/bm.probs[i],crowd:(crowdOf(ln,it.at)||{p:[]}).p[i]||0,few,low,money,from:bm.from?fromOf(bm.from.line,it.mk,it.g,sd):null,thin:few+low+ +!!bm.from,far:far(it.g),agree,odd:ev(x.p,bm.probs[i])>TOO_GOOD||o2.length>1&&x.p>1.15*Math.max(...o2),more:h?h.more:0})}})}
    return[...top.values()];
  }
  // everything worth showing right now, by way
  // what is already bet on: the game, the kind of bet and the player. None of it is offered again, here or in messages
  // The same keys for what is waiting on a result in the tracker, so a bet logged on another device, or through the bet form, counts too.
  // One logged from Bet now carries the feed's name for it. One from the form is read from its note, "LeBron James Over 25.5 points (Lakers at Suns)". A multi is its own bet, so its legs don't count.
  let onKey='',onKeys=[];
  const riders=()=>host.riding?host.riding():[],ridersKey=()=>{const l=riders();return l.length+'|'+l.reduce((t,x)=>t+x.st,0)};
  function trackerOn(){
    const l=riders(),k=JSON.stringify([ver,l]);if(k===onKey)return onKeys;onKey=k;const out=[],games=new Map();
    for(const q of Object.values(pulled))for(const g of q.d.events)games.set(vsOf(g),[...(games.get(vsOf(g))||[]),g]);
    for(const{ref:f,note}of l){
      if(f){if(!f.legs)out.push([f.e,f.k,f.k==='players'?String(f.m).replace(/_ou$/,''):f.k==='more'?f.m:'',f.k==='players'?String(f.x).split(/ (?:Over|Under) -?\d/)[0]:''].join('|'));continue}
      const m=/^(.+?) \(([^()]+)\)/.exec(note);if(!m)continue;const n=m[1],pl=/^(.+) (?:Over|Under) -?[\d.]+ (.+)$/.exec(n);
      const st=pl&&Object.keys(PLAYERS).find(x=>unit(x)===pl[2]),mk=st?'players':/^(Over|Under) /.test(n)?'totals':/ to win$|^Draw$/.test(n)?'h2h':/ [+-]?[\d.]+$/.test(n)?'spreads':'';if(!mk||/: /.test(n))continue;
      for(const g of games.get(m[2])||[])out.push([g.id,mk,st||'',st?pl[1]:''].join('|'));
    }
    return onKeys=[...new Set(out)];
  }
  let onN=0;const betOn=()=>new Set([...(placed||[]).filter(x=>Date.parse(x.start)>now()-6*3600000).map(x=>x.id.split('|').slice(0,4).join('|')),...trackerOn()]),thingOn=c=>[c.g.id,c.mk||c.x&&c.x.mk,c.stat||c.x&&c.x.stat||'',c.player||c.x&&c.x.player||''].join('|');
  function gather(){
    const end=now()+S.hours*3600000,want=plainName(S.q),hit=(...a)=>!want||a.some(t=>plainName(t).includes(want)),its=items().filter(x=>Date.parse(x.g.start)<=end&&(!S.betMk||x.mk===S.betMk)&&hit(x.g.home,x.g.away,x.player)),soonest=(a,b)=>Date.parse(a.g.start)-Date.parse(b.g.start);
    const by=(list,best,sure)=>list.sort(S.sort==='soon'?(a,b)=>soonest(a,b)||best(a,b):S.sort==='likely'&&sure?(a,b)=>sure(b)-sure(a)||best(a,b):best);
    const pairs=findArbs(its,{ok:pairOk,min:-.025}),lines=[];
    for(const x of its){if(x.kind==='h2h')continue;const m=lineMap(x.lines,{kind:x.kind,home:x.g.home,away:x.g.away,at:x.at,ok:okPrice});x.map=m;
      for(const d of m.diff)if(d.beats&&allowed(d.b)&&d.p<=S.maxOdds&&realAge(d.ln.sides[d.i].prices[d.b])<=WARN_MIN){const f=fairOf(d.ln,d.i,fo(),x.at),e=f?ev(d.p,f.p):null;
        // when there is a fair price it has to agree, or the easier line is only a bookie who sees the game differently
        if(e!=null&&e*100<S.minEv||S.agree&&sharpsFor(d.ln,d.i,d.p,x.at).length<S.agree)continue;lines.push({g:x.g,x,d,e,rough:f&&f.rough,prob:f?f.p:0})}}
    const up=boosts&&!S.betMk?boosts.list.filter(x=>x.was_price>1&&Date.parse(x.commence_time)>now()&&Date.parse(x.commence_time)<=end&&allowed(x.bookmaker)&&(wide()||x.sport===S.sport)&&hit(x.event_name,x.title,...(x.legs||[]))).map(x=>({...x,g:{start:x.commence_time},b:x.price/x.was_price-1})).filter(x=>x.b>=.1):[];
    const gone=new Set(S.hid.map(x=>x[0])),show_=(k,l)=>gone.size?l.filter(c=>!gone.has(groupKey(k,c))):l,out={
      value:by(valueBets(its),(a,b)=>a.odd-b.odd||rank(b)-rank(a),x=>x.prob),
      arbs:by(pairs.filter(c=>c.profit>0&&roundPair(c).win>0),(a,b)=>(a.profit>.08)-(b.profit>.08)||!!arbSize(a).short-!!arbSize(b).short||roundPair(b).win-roundPair(a).win),
      lines:by(lines,(a,b)=>!!a.rough-!!b.rough||(a.e>TOO_GOOD)-(b.e>TOO_GOOD)||(b.e==null?-1:b.e)-(a.e==null?-1:a.e),x=>x.prob),
      boosts:by(up,(a,b)=>b.b-a.b),
      pickem:S.book&&S.book!=='dabble'&&!(S.book==='mine'&&mine('dabble'))||S.betMk&&S.betMk!=='players'?[]:by(pickLegs().legs.filter(l=>l.score>0&&hit(l.g.home,l.g.away,l.player)&&Date.parse(l.g.start)<=end),(a,b)=>!!a.rough-!!b.rough||b.score-a.score,x=>x.prob),
      middles:by(findMiddles(its,{ok:pairOk,min:-.08,fair:(ln,i,t)=>fairOf(ln,i,{...fo(),raw:1},t)}).filter(c=>c.e>0),(a,b)=>!!a.rough-!!b.rough||(a.e>TOO_GOOD)-(b.e>TOO_GOOD)||b.e-a.e,x=>x.hit),
      turn:by(pairs.filter(c=>c.profit<=0&&c.legs.every(l=>l.p>=1.5)),(a,b)=>b.profit-a.profit)};
    for(const k in out)out[k]=show_(k,out[k]);
    {const on=betOn(),off=new Set();if(on.size)for(const k of['value','arbs','lines','middles','turn'])out[k]=out[k].filter(c=>{const t=thingOn(c);return!on.has(t)||(off.add(t),false)});onN=off.size} // counts bets, not every line of them
    for(const k of['arbs','value','middles','turn']){const first=new Map();for(const c of out[k]){const g=groupKey(k,c),h=first.get(g);if(h)h.lines_++;else{c.lines_=0;first.set(g,c)}}out[k]=[...first.values()]}
    return out;
  }
  const nameKey={value:b=>b.id,lines:o=>'l'+[o.g.id,o.x.stat,o.x.player,o.d.b,o.d.ln.line].join('|'),boosts:x=>x.id,pickem:l=>'p'+[l.g.id,l.stat,l.player,l.ln.line,l.side.name].join('|')},pairKey=c=>[c.g.id,c.stat,c.player,...c.legs.map(l=>l.b+l.ln.line+l.i)].join('|');
  const hideKey=(k,c)=>(nameKey[k]||pairKey)(c),groupKey=(k,c)=>['arbs','value','middles','turn'].includes(k)?k[0]+[c.g.id,c.mk,c.stat,c.player].join('|'):hideKey(k,c),linesTag=c=>c.lines_?`<span class="od-tag">${c.lines_} more line${c.lines_===1?'':'s'}</span>`:'';
  const hideBtn=(k,c)=>`<button type="button" class="od-link" data-act="hide" data-v="${esc(groupKey(k,c))}" data-t="${Date.parse(c.g.start)}">Hide</button>`;
  const inList=k=>S.list.some(x=>x.key===k),acts=(k,c)=>{const sv=['arbs','value','lines'].includes(k),on=sv&&inList(hideKey(k,c));return`<span class="od-cfb">${sv?`<button type="button" class="od-link" data-act="keep" data-w="${k}" data-v="${esc(hideKey(k,c))}" aria-pressed="${!!on}">${on?'Saved':'Save'}</button>`:''}${hideBtn(k,c)}</span>`};
  // kept on this device so the closing price can be checked later
  function recordBet(l,bk,o,stake=0){const b={stake:+stake||0,id:l.id,eid:l.g.id,sport:l.g.sport,start:l.g.start,book:bk,odds:+o.toFixed(2),name:nameOf(l),keys:[...new Set(l.ln.sides.map(x=>x.ref.market))]};
    db.get('_placed').then(v=>{placed=[b,...(Array.isArray(v)?v:[]).filter(x=>x.id!==b.id)].slice(0,300);kMemo=null;db.set('_placed',placed);tellSoon()})}
  const sent=id=>!!placed&&placed.some(b=>b.id===id);
  // How much to bet. The bank is the tracker's own adjusted bankroll unless a coach types one in. Only value bets with a proper fair price get a Kelly stake.
  let kMemo=null;
  const bank=()=>S.kOwn?+S.kBank||0:Math.max(0,host.bank?host.bank():0),frac=()=>+S.kFrac||(host.frac&&host.frac())||4,kellyOn=()=>!!S.kOn&&kNow().bank>0;
  function kNow(){
    if(kMemo)return kMemo;const per={},wait=S.list.filter(x=>x.w!=='arbs').flatMap(x=>x.legs).filter(l=>!l.ok),add=(g,v)=>{per[g]=(per[g]||0)+(+v||0)};
    for(const l of wait)add(l.id.split('|')[0],l.s);for(const b of placed||[])if(Date.parse(b.start)>now())add(b.eid,b.stake);
    return kMemo={bank:bank(),frac:frac(),cap:+S.kCap||2,open:(host.open?host.open():0)+wait.reduce((a,l)=>a+l.s,0),per};
  }
  const kelly=(odds,fair,game,thin,far)=>kellyStakes(kNow(),[{odds,fair,game,thin,far}])[0];
  const kSmall=(odds,fair,thin,far)=>kellyRound(kellyWant(kNow(),odds,fair,thin))?`You already have ${stk(kNow().open)} riding, so ${far&&kNow().open<bank()*KELLY_ALL*.9?'keep the rest for sooner games':'leave it'}`:'Too small an edge to bet';
  const whole=v=>'$'+Math.round(v).toLocaleString('en-AU');
  function howMuch(){
    const k=kNow(),b=host.bank?Math.max(0,host.bank()):0,pick_=(key,v,o)=>`<select data-s="${key}">${o.map(([x,t])=>`<option value="${x}"${x===v?' selected':''}>${t}</option>`).join('')}</select>`,F={1:'Full',2:'Half',4:'Quarter',8:'Eighth'};
    return`<div class="od-fl"><span>How much to bet</span><div class="od-seg" role="group" aria-label="How much to bet"><button type="button" data-act="set" data-k="kOn" data-v="1" aria-pressed="${!!S.kOn}">Kelly</button><button type="button" data-act="set" data-k="kOn" data-v="0" aria-pressed="${!S.kOn}">Same each time</button></div></div>`+
      (S.kOn?`<div class="od-grid"><label class="od-fl">Bank${pick_('kOwn',+S.kOwn,[[0,'From my tracker'+(b?', '+whole(b):'')],[1,'Type my own']])}</label>${S.kOwn?`<label class="od-fl">My bank ($)<input type="number" inputmode="decimal" data-s="kBank" value="${S.kBank||''}" min="0" step="100" placeholder="5000"></label>`:''}</div>
      <div class="od-grid"><label class="od-fl">How bold${pick_('kFrac',frac(),[...new Set([2,4,8,frac()])].sort((a,b)=>a-b).map(x=>[x,(F[x]||'1/'+x)+' Kelly']))}</label><label class="od-fl">Most on one bet${pick_('kCap',+S.kCap,[1,2,3,5].map(x=>[x,x+'% of bank']))}</label></div>
      <p class="od-mut" id="od-kt">${kText()}</p>`:`<label class="od-fl">Stake on each ($)<input type="number" inputmode="decimal" data-my="stake" value="${S.my.stake}" step="5" min="0"></label>`);
  }
  function kText(){const k=kNow();
    return!(k.bank>0)?(S.kOwn?'Type your bank to get Kelly stakes. ':'Your tracker has no bankroll yet. Set one in Settings > Kelly Stake, or type your own here. ')+`Until then, every bet shows ${stk(S.my.stake)}.`:
      `Bigger edge, bigger bet. From ${whole(k.bank)}, a 3% edge at 2.00 is ${stk(kellyStakes({...k,open:0,per:{}},[{odds:2,fair:2/1.03,game:''}])[0])}. Never more than ${whole(k.bank*k.cap/100)} on one bet, ${whole(k.bank*k.cap/50)} on one game or ${whole(k.bank*KELLY_ALL)} riding at once${k.open?` (${whole(k.open)} now)`:''}. Promos, bonus bets and arbs don't use it.`}
  // On 100,000 past soccer games, edges the other bookies also saw lasted about three times as well as ones only Pinnacle saw
  // (betting-research folder), so those go first. Order only: the edge and the stake already allow for it.
  const both=b=>b.crowd>0&&b.crowd*b.p>1,rank=b=>{const r=rankOf(b.e,b.g.start,now());return r>0&&b.crowd>0&&!both(b)?r*.75:r};
  const keyOf=c=>esc(c.g.id+'|'+(c.stat||'')+'|'+(c.player||''));
  // what the other bookies make of it, when they see it differently from the sharp price or there are too few to ask
  const cutWord=b=>kellyOn()&&b.thin?', '+['','half','quarter','eighth'][b.thin]+' stake':'';
  const crowdTag=b=>(b.from!=null?`<span class="od-tag">Fair price from ${typeof b.from==='number'||/\d/.test(b.from)?'the '+b.from+' line':'their '+b.from}${cutWord(b)}</span>`:'')+(both(b)&&!b.few&&!b.odd&&b.crowd>=1/b.sharp*.98?'<span class="od-tag g">Other bookies agree</span>':'')+(b.low?`<span class="od-tag">${b.money?'Only US'+whole(b.money)+' behind the fair price':'Money behind the fair price unknown'}${b.from==null?cutWord(b):''}</span>`:'')+(b.few?`<span class="od-tag">Too few bookies to check${b.from==null&&!b.low?cutWord(b):''}</span>`:b.crowd&&b.crowd<1/b.sharp*.98?`<span class="od-tag">Edge cut, other bookies less keen</span>`:'')+(settles(b.g)?`<span class="od-tag">${far(b.g)?'Money tied up until':'Settles'} about ${settles(b.g)}</span>`:far(b.g)?`<span class="od-tag">Money tied up for ${Math.round((Date.parse(b.g.start)-now())/864e5)} days</span>`:'');
  const agreeTag=b=>b.agree.length>1?`<span class="od-tag b">${ic('tick')}${b.agree.length+' sharp prices'} agree</span>`:b.agree.length?`<span class="od-tag">1 sharp price</span>`:'';
  // a boosted multi still has the bookie's usual 10 to 20% cut in it, so what is left is only ever a rough range
  const boostTag=x=>{const lo=Math.round(((1+x.b)/1.2-1)*100),hi=Math.round(((1+x.b)/1.1-1)*100),f=v=>(v>0?'+':'')+v+'%';return`<span class="od-tag ${x.b>=BOOST_OK?'g':''}">${lo+hi<=0?'Probably not worth it':lo<0?'Might be worth it':'Worth a look'}: a guess of ${f(lo)} to ${f(hi)}</span>`};
  const priced=(b,p)=>`<span class="od-px od-pxn"><span class="od-big">${(+p).toFixed(2)}</span><small>${tile(b)}${esc(bookName(b))}</small></span>`;
  const CARD={
    value:b=>{const k=kellyOn(),st=b.odd?0:k?kelly(b.p,b.fair,b.g.id,b.thin,b.far):+S.my.stake,at_=' at '+esc(bookName(b.book));return`<article class="od-card"><button type="button" class="od-in2 od-tap" data-act="bet" data-v="${esc(b.id)}" data-b="${esc(b.book)}"><span class="od-top"><span class="od-val"><span class="od-big g">${pct(b.e)}</span><small>better than the fair ${b.fair.toFixed(2)}</small></span>${priced(b.book,b.p)}</span><span class="od-legs">${legRow({...b,old:realAge(b.side.prices[b.book])},'')}</span><span class="od-actl">${st?`<b>Bet ${stk(st)}${at_}</b><span>about ${cash(b.e*st)} ahead on average</span>`:`<b>${b.odd?'Check this price is real first':kSmall(b.p,b.fair,b.thin,b.far)}</b>`}</span></button>${goBtn(b.book,b.side.prices[b.book],' od-go')}<div class="od-cf"><span class="od-tags">${agreeTag(b)}${crowdTag(b)}${b.more?`<span class="od-tag">${b.more} more bookie${b.more===1?'':'s'}</span>`:''}${linesTag(b)}${sent(b.id)?'<span class="od-tag g">Sent to log</span>':''}</span>${acts('value',b)}</div></article>`},
    arbs:c=>{const r=roundPair(c),t=r.st[0]+r.st[1];return pairCard(c,cash(r.win),'whoever wins, '+pct(r.win/t)+' of '+cash(t).replace('.00',''),true,oddPair(c)+sizeTag(c),'arbs')},
    turn:c=>pairCard(c,cash(roundPair(c).win),'to bet '+cash(S.arbT||100).replace('.00','')+' in total',false,'','turn'),
    lines:o=>diffCard(o),
    middles:c=>pairCard(c,pct(c.e),(r=>`Win ${cash(r.st[0]*(c.legs[0].p-1)+r.st[1]*(c.legs[1].p-1))} about ${(c.hit*100).toFixed(0)}% of the time, otherwise ${r.win<0?'lose '+cash(-r.win):'still win '+cash(r.win)}`)(roundPair(c)),true,c.rough?'<span class="od-tag">Fair price is a guess</span>':c.e>TOO_GOOD?`<span class="od-tag w">${ic('warn')}Too good? Check both prices</span>`:'','middles'),
    boosts:x=>`<article class="od-card"><div class="od-top"><div class="od-val"><span class="od-big">Pays ${(x.b*100).toFixed(0)}% more</span><small>was ${(+x.was_price).toFixed(2)}</small></div>${priced(x.bookmaker,x.price)}</div><div class="od-legs">${(x.legs&&x.legs.length?x.legs:[x.title]).map(l=>`<div class="od-leg"><span><b>${esc(l)}</b></span></div>`).join('')}</div><p class="od-mut" style="margin-top:10px">${esc(x.event_name||'')}, ${short(x.commence_time)}</p><div class="od-tags" style="margin-top:10px">${boostTag(x)}</div><button type="button" class="od-btn" style="margin-top:12px" data-act="logboost" data-v="${esc(x.id)}">Log this bet</button><div class="od-cf" style="margin-bottom:-10px"><span></span>${hideBtn('boosts',x)}</div></article>`,
    pickem:l=>`<article class="od-card"><div class="od-top"><div class="od-val"><span class="od-big g">${(l.prob*100).toFixed(1)}%</span><small>to land, needs ${(100/PICK_LEG/l.factor).toFixed(1)}%</small></div>${l.factor!==1?`<span class="od-tag">pays x${l.factor}</span>`:''}</div><div class="od-legs">${legRow({...l,odd:false},'')}</div><div class="od-cf"><span></span>${hideBtn('pickem',l)}</div></article>`};
  // the three best legs from three different games: one entry to put on at Dabble
  function pickSlip(l){const t=[],g=new Set();for(const x of l)if(!x.rough&&!g.has(x.g.id)&&t.length<3){g.add(x.g.id);t.push(x)}if(t.length<3)return'';
    const pr=t.reduce((a,x)=>a*x.prob,1),pay=t.reduce((a,x)=>a*x.factor*PICK_LEG,1);
    return`<div class="od-card od-hero" style="--glow:var(--up);margin-bottom:14px"><div class="od-top"><div class="od-val"><small>Best entry right now</small><span class="od-big" style="font-size:19px">These 3 legs together</span></div><span class="od-px od-pxn"><small>${tile('dabble')}Dabble</small></span></div><div class="od-legs">${t.map(x=>legRow({...x,odd:false},`<strong>${(x.prob*100).toFixed(0)}%</strong>`)).join('')}</div><span class="od-actl"><b>$20 pays about ${cash(20*pay).replace(/\.\d+$/,'')}</b><span>lands about ${(pr*100).toFixed(0)} times in 100, breaks even at ${(100/pay).toFixed(0)}</span></span></div>`}
  // lists that cost a few credits are only fetched when asked for
  const askFor=k=>k==='boosts'?`<div class="od-card od-cta row"><div><b>bet365 boosts</b><p class="od-mut" style="margin-top:3px">${boosts?'Checked '+time(boosts.t):'All sports, next 4 days'}. About 3 credits.</p></div><button type="button" class="od-btn main" data-act="boosts"${doing?' disabled':''}>${doing==='boosts'?'Getting…':boosts?'Refresh':'Get them'}</button></div>`:
    k==='pickem'?`<div class="od-card od-cta row"><div><b>Dabble Pick'em board</b><p class="od-mut" style="margin-top:3px">${picks?'Checked '+time(picks.t):'Next 4 days'}. 1 credit for every 10 lines.</p></div><button type="button" class="od-btn main" data-act="picks"${doing?' disabled':''}>${doing==='picks'?'Getting…':picks?'Refresh':'Get it'}</button></div>`:'';
  const FOOT={boosts:`Bookies often build 10 to 20% of margin into a multi, so a small boost only gets you back to fair. Green means it was boosted ${BOOST_OK*100}% or more.`,pickem:`Worked out for 3 legs paying ${(PICK_LEG**3).toFixed(1)} times. Check Dabble's payout before you enter.`,value:'Expect to keep about half of the edge shown. Prices move, and the fair price is an estimate. Kelly stakes count what you already have riding, and your list.',arbs:'Check both prices before you place either one. Put the harder one on first.',lines:'Check the bet is the same at both bookies, including overtime.'};
  let found=null,foundN=0;
  const waysNav=(g,phone)=>[['','Everything'],...WAYS].map(([k,t])=>{const l=k?g[k]:null,n=k?l.length:foundN;return phone?`<button type="button" class="od-chip" data-act="way" data-v="${k}" aria-pressed="${S.way===k}">${t} <i>${n}</i></button>`:`<button type="button" data-act="way" data-v="${k}" aria-pressed="${S.way===k}"><span>${t}</span><i>${n}</i></button>`}).join('');
  let lookKey='';
  // while players are still coming in, a few games at a time, the list is worked out again every few seconds at most
  let lookAt=0;
  function look(){const k_=JSON.stringify([arbWant(),S.q,S.sport,wide(),S.book,S.betMk,S.hours,S.minEv,S.maxOdds,S.agree,S.sort,S.preset,S.custom,S.fill,S.off,S.hid,placed&&placed.length,ridersKey(),Math.floor(now()/30000)]),k=ver+k_;if(found&&(k===lookKey||scan&&lookKey.endsWith(k_)&&performance.now()-lookAt<4000))return;lookKey=k;lookAt=performance.now();found=gather();foundN=WAYS.reduce((a,[k])=>a+(k==='turn'?0:found[k].length),0)}
  // bet365's regular sport free hits (Sydney days): one tap from Find to the multis for it
  const DAYHIT={1:['nfl','NFL'],2:['nba','NBA']};
  const hitCard=()=>{const d=DAYHIT[new Date(now()).getDay()],b=host.bookies();if(!d||host.demo||b.length&&!b.some(x=>sameBook(x,'bet365')))return'';
    return`<button type="button" class="od-card od-tap od-tip od-usual" data-act="offer" data-v="freehit"><span><b>${d[1]} free hit today</b><small>Same game multis for bet365, if the promo is up.</small></span>${ic('go')}</button>`};
  function findRes(){
    if(!scopes().length)return waiting();
    look();const g=found,w=WAYS.find(x=>x[0]===S.way),on=filtersOn();
    const nav=box.querySelector('.od-ways'),chips=box.querySelector('.od-find .od-chips');if(!drawing){if(nav)nav.innerHTML=waysNav(g);if(chips)chips.innerHTML=waysNav(g,true);const c=box.querySelector('.od-on');if(c)c.innerHTML=onChips(on)}
    const others=S.way?foundN:0,count=x=>S.way?x[S.way].length:WAYS.reduce((a,[k])=>a+(k==='turn'?0:x[k].length),0),drops=()=>on.map(([k,d,t])=>{const was=S[k];S[k]=k==='off'?[]:d;let n=0;try{n=count(gather())}finally{S[k]=was}return[k,t,n]}).filter(x=>x[2]).sort((a,b)=>b[2]-a[2]).slice(0,3);
    const bare=w&&!(w[0]==='boosts'&&!boosts||w[0]==='pickem'&&!picks)?!g[w[0]].length:!w&&!foundN,dr=bare&&on.length>1?drops():[],none=!bare?'':empty(on.length?'Nothing fits these filters':'Nothing here right now',on.length?dr.length?'Take one off to see more.':'Clear them, or look at every sport.':'Prices move all day, so refresh to look again.',on.length?`<div class="od-drop">${dr.map(([k,t,n])=>`<button type="button" class="od-btn" data-act="unset" data-v="${k}">Without “${esc(t)}” (${n})</button>`).join('')}<button type="button" class="od-btn${dr.length?'':' main'}" data-act="unset" data-v="">Clear every filter</button></div>`:others?`<button type="button" class="od-btn" data-act="way" data-v="">See the other ${others}</button>`:'');
    if(w){const l=g[w[0]],max=all?200:24;say2(l.length+' '+w[1]);
      return`<div class="od-look"><h2>${w[1]}</h2><p>${w[2]}</p></div>${askFor(w[0])}`+(l.length?`${w[0]==='pickem'?pickSlip(l):''}<div class="od-list wide">${l.slice(0,max).map(CARD[w[0]]).join('')}</div>${l.length>24?`<button type="button" class="od-btn" style="margin-top:12px" data-act="all">${all?'Show fewer':'Show all '+l.length}</button>`:''}`:(w[0]==='boosts'&&!boosts||w[0]==='pickem'&&!picks)?'':none)+(FOOT[w[0]]?`<p class="od-foot">${FOOT[w[0]]}</p>`:'')}
    say2(foundN+' found');
    const secs=WAYS.filter(([k])=>g[k].length&&k!=='turn').map(([k,t,d])=>`<section class="od-sec"><div class="od-sech"><div><h2>${t}</h2><p>${d}</p></div><button type="button" class="od-link" data-act="way" data-v="${k}" aria-label="See all ${esc(t)}">All ${g[k].length}${ic('go')}</button></div><div class="od-list wide od-few">${g[k].slice(0,6).map(CARD[k]).join('')}</div></section>`).join('');
    const todo=listLeft();return hitCard()+usualCard()+`<div class="od-tips"><button type="button" class="od-card od-tap od-tip" data-act="list"><span><b>${S.list.length?'My list':'Pick my bets for me'}</b><small>${S.list.length?todo.n?`${todo.n} to place, ${cash(todo.sum).replace('.00','')} in total`:'All placed':'Say how much, it does the rest.'}</small></span>${ic('go')}</button><button type="button" class="od-card od-tap od-tip" data-act="page" data-v="promos"><span><b>Use a promo</b><small>Do these first, they pay most.</small></span>${ic('go')}</button></div>`+(secs||(none&&'<div style="height:12px"></div>'+none))+(wideNow||scan?`<p class="od-foot">Still checking ${esc(wideNow||'players')}. More will show up.</p>`:'');
  }
  const onChips=on=>on.map(([k,,t])=>`<button type="button" data-act="unset" data-v="${k}" aria-label="Remove filter: ${esc(t)}">${esc(t)}${ic('x')}</button>`).join('');
  function findPage(){
    if(S.way&&!WAYS.some(x=>x[0]===S.way))S.way='';
    const res=findRes(),g=found||Object.fromEntries(WAYS.map(([k])=>[k,[]])),on=filtersOn(),big=!window.matchMedia||matchMedia('(min-width:900px)').matches;
    const clear=on.length?`<button type="button" class="od-link" data-act="unset" data-v="">Clear all</button>`:'';
    const SORTS=[['best','Best'],['soon','Soonest'],['likely','Likeliest']],sorts=`<select data-s="sort" aria-label="Sort by">${SORTS.map(([v,t])=>`<option value="${v}"${S.sort===v?' selected':''}>${t} first</option>`).join('')}</select>`;
    return`<div class="od-find">${big?`<aside class="od-stick"><div class="od-card" style="padding:8px"><div class="od-ways" role="group" aria-label="Ways to make money">${waysNav(g)}</div></div><div class="od-card"><h2 class="od-h" style="margin:0 0 12px!important"><span>Filters</span>${clear}</h2>${filterForm()}</div></aside>`:''}<div>
      <div class="od-chips od-phone" role="group" aria-label="Ways to make money">${waysNav(g,true)}</div>
      <div class="od-tools"><select class="od-phone" data-sport aria-label="Sport">${canWide()?`<option value="">All sports</option>`:''}${sports.map(([v,t])=>`<option value="${v}"${!wide()&&v===S.sport?' selected':''}>${t}</option>`).join('')}</select><button type="button" class="od-btn od-phone" data-act="sheet" aria-haspopup="dialog">${ic('set')}Filters${on.length?' ('+on.length+')':''}</button>${big?sorts:''}<button type="button" class="od-sq" data-act="refresh" aria-label="Refresh prices"${busy||wideNow?' disabled':''}>${ic('fresh')}</button></div>
      <div class="od-on">${onChips(on)}</div>
      <p class="od-mut od-when">${wideNow?'Checking '+esc(wideNow)+'…':busy||!data?'Getting odds…':ageText()}</p><div id="od-res">${res}</div>${S.hid.length?`<p class="od-foot">${S.hid.length} hidden. <button type="button" class="od-link" data-act="unhide">Bring back</button></p>`:''}${onN?`<p class="od-foot">${onN} left out, because you already have a bet on ${onN===1?'it':'them'}.</p>`:''}</div></div>`+
      (sheet&&!big?`<dialog class="od-sheet${sheet===true?' new':''}" aria-label="Filters"><div class="od-top" style="margin-bottom:14px"><h2>Filters</h2>${clear}</div>${filterForm(`<div><span>Order</span>${opts('sort',SORTS)}</div>`)}<div class="od-foot2"><button type="button" class="od-btn main" data-act="shut">Show ${S.way?g[S.way].length:foundN}</button></div></dialog>`:'')+((sheet=sheet&&'open'),'');
  }

  // ── Your usual bets ── One set of rules, and one screen with every bet that fits them. Logging or skipping a bet takes it off.
  let myEdit=false,myBusy='',myErr='',myKey='',myAll=[],linking=null;
  const myBooks=()=>S.my.who==='mine'?books().filter(mine):[],myGoneKeys=()=>new Set(S.myGone.map(x=>x[0]));
  // the next day is read every time, and the rest of the window once an hour
  const perHour=()=>Math.round(S.my.sports.reduce((a,v)=>{const pl=S.my.kinds.includes('players')&&HAS_PLAYERS.has(v);return a+((v==='soccer'||v==='tennis'?6:v==='ncaab'?15:3)+(pl?12:0))*60/S.my.every+(+S.my.hours>24?(v==='soccer'?36:v==='ncaab'?15:6)+(pl?25:0):0)},0));
  const onceCost=()=>S.my.sports.reduce((a,v)=>{const q=pulled[v];return a+(q&&Date.now()-q.t<(pro()?2:REUSE_MIN)*60000?0:v==='soccer'?30:v==='ncaab'?15:v==='tennis'?10:5)+(S.my.kinds.includes('players')&&HAS_PLAYERS.has(v)?(pro()?30:6):0)},0);
  function myList(){
    const m=S.my,k=JSON.stringify([ver,m,S.preset,S.custom,S.minMoney,S.myGone,placed&&placed.length,ridersKey(),host.bookies(),Math.floor(now()/30000)]);if(k===myKey)return myAll;myKey=k;
    const gone=myGoneKeys(),on=betOn(),end=now()+m.hours*3600000,qs=m.sports.map(v=>pulled[v]).filter(Boolean).map(q=>({data:q.d,props:q.props,halves:{}}));
    const l=valueBets(items(qs).filter(x=>m.kinds.includes(x.mk)&&Date.parse(x.g.start)<=end),{ok:b=>m.who!=='mine'||mine(b),minEv:m.minEv,minOdds:m.minOdds,maxOdds:m.maxOdds,agree:0}).filter(b=>!b.odd).sort((a,b)=>rank(b)-rank(a)),top=new Map();
    for(const b of l){const g=groupKey('value',b);if(!gone.has(g)&&!on.has(thingOn(b))&&!top.has(g))top.set(g,b)}
    return myAll=[...top.values()];
  }
  // the ones to place, best first, each with its stake. Those Kelly would leave alone are only counted
  // The stakes are handed out by edge, because only so much can be riding. What is left is shown by what each should make, and a bet
  // that should make less than the coach's minimum isn't worth the time it takes to place.
  const byWorth=l=>l.sort((a,b)=>rank(b)*b.st-rank(a)*a.st),worthIt=b=>b.e*b.st>=(+S.my.worth||0);
  function myBets(){const l=myList();if(!kellyOn()){const all_=l.map(b=>({...b,st:+S.my.stake}));const ok=all_.filter(worthIt);return{l:byWorth(ok),small:0,full:0,tiny:all_.length-ok.length}}
    const st=kellyStakes(kNow(),l.map(b=>({odds:b.p,fair:b.fair,game:b.g.id,thin:b.thin,far:b.far}))),all_=l.map((b,i)=>({...b,st:st[i]})),no=all_.filter(b=>!b.st),small=no.filter(b=>!kellyRound(kellyWant(kNow(),b.p,b.fair,b.thin))).length;
    const on=all_.filter(b=>b.st),ok=on.filter(worthIt);return{l:byWorth(ok),small,full:no.length-small,tiny:on.length-ok.length}}
  const usualCard=()=>{const n=!S.mySet?0:oneOn()?oneQueue().l.length+(S.now?1:0):myBets().l.length;return`<button type="button" class="od-card od-tap od-tip od-usual" data-act="usual"><span><b>${oneOn()?'Bet now':'Your usual bets'}</b><small>${!S.mySet?'Set what you always take, then just place what shows up.':n?`${n} fit${n===1?'s':''} right now`:'Tap to check for new ones.'}</small></span>${n?`<i>${n}</i>`:''}${ic('go')}</button>`};
  const mySport=v=>(sports.find(x=>x[0]===v)||[v,v])[1],hr=h=>(h%12||12)+(h<12?' am':' pm');
  const ruleText=()=>{const m=S.my,k=m.kinds.length===4?'any bet':m.kinds.map(x=>KINDS[x].toLowerCase()).join(', ');return`${m.sports.map(mySport).join(', ')}. ${k[0].toUpperCase()+k.slice(1)}, odds ${(+m.minOdds).toFixed(2)} to ${(+m.maxOdds).toFixed(2)}, ${m.minEv}% edge or more, ${span(+m.hours)}, ${m.who==='mine'?'your bookies':'any bookie'}. ${kellyOn()?({1:'Full',2:'Half',4:'Quarter',8:'Eighth'}[frac()]||'1/'+frac())+' Kelly from '+whole(bank()):stk(m.stake)+' each'}.`};
  function usualForm(){
    const m=S.my,num=(k,l,st)=>`<label class="od-fl">${l}<input type="number" inputmode="decimal" data-my="${k}" value="${m[k]}" step="${st}" min="0"></label>`,hrs=k=>`<select data-my="${k}" aria-label="${k==='from'?'Messages from':'Messages until'}">${[...Array(24).keys()].map(h=>`<option value="${h}"${h===+m[k]?' selected':''}>${hr(h)}</option>`).join('')}</select>`;
    return`<div class="od-card od-form"><div class="od-fl"><span>Sports</span><div class="od-wrap" role="group" aria-label="Sports">${sports.map(([v,t])=>chip('mysport',v,t,m.sports.includes(v))).join('')}</div></div>
      <div class="od-fl"><span>Kinds of bet</span><div class="od-wrap" role="group" aria-label="Kinds of bet">${['h2h','spreads','totals','players'].map(k=>chip('mykind',k,KINDS[k],m.kinds.includes(k))).join('')}</div></div>
      <div class="od-grid"><label class="od-fl">Bookies<select data-my="who"><option value="mine"${m.who==='mine'?' selected':''}>Only mine</option><option value="any"${m.who==='any'?' selected':''}>Any bookie</option></select></label>${num('minEv','Smallest edge (%)',.5)}</div>
      <div class="od-grid">${num('worth','Skip bets that should make under ($)',.5)}<div class="od-fl"><span>Odds</span><div class="od-range"><input type="number" inputmode="decimal" data-my="minOdds" value="${m.minOdds}" step=".1" min="1" aria-label="Lowest odds"><span>to</span><input type="number" inputmode="decimal" data-my="maxOdds" value="${m.maxOdds}" step=".1" min="1" aria-label="Highest odds"></div></div></div>
      ${howMuch()}
      <div class="od-grid od-wake"><label class="od-fl">Starts within<select data-my="hours">${[...new Set([3,6,12,24,72,168,336,720,+m.hours])].sort((a,b)=>a-b).map(h=>`<option value="${h}"${h===+m.hours?' selected':''}>${h>=720?'Any time':h>=48?h/24+' days':h+' hours'}</option>`).join('')}</select></label><div class="od-fl"><span>Message me between</span><div class="od-range">${hrs('from')}<span>and</span>${hrs('to')}</div></div></div>
      ${oneOn()?`<label class="od-set"><span>Arbs too<small>Both sides, one after the other.</small></span><input type="checkbox" data-chk="arbs"${m.arbs!==0?' checked':''}></label>`:''}
      <label class="od-set"><span>Open the Odds tab here<small>Skip straight to your bets each time.</small></span><input type="checkbox" data-chk="myFirst"${S.myFirst?' checked':''}></label>
      <button type="button" class="od-btn main" data-act="mysave"${doing?' disabled':''}>${doing==='mysave'?'Saving…':'Save my rules'}</button></div>`;
  }
  const usualBet=b=>{const at_=b.side.prices[b.book],link=at_.link,least=Math.ceil((1+S.my.minEv/100)*b.fair*100-1e-6)/100,k=esc(groupKey('value',b)),low=kellyOn()&&least<b.p-.005?Math.min(b.st,kellyRound(kellyWant(kNow(),least,b.fair,b.thin))):0;
    return`<article class="od-card od-ub"><div class="od-top"><div class="od-val"><small>Bet at ${esc(bookName(b.book))}</small><span class="od-big">${stk(b.st)}</span></div>${priced(b.book,b.p)}</div><div class="od-legs">${legRow({...b,old:realAge(b.side.prices[b.book])},'')}</div><p class="od-mut">Good down to <b>${least.toFixed(2)}</b>${low&&low<b.st?`, but only ${stk(low)} there`:''}. ${pct(b.e)} edge, about ${cash(b.e*b.st)} ahead on average.</p>${crowdTag(b)?`<div class="od-tags">${crowdTag(b)}</div>`:''}
      <div class="od-btns ${link?'three':'two'}">${goBtn(b.book,at_,' main')}<button type="button" class="od-btn${link?'':' main'}" data-act="mylog" data-v="${k}">Log it</button><button type="button" class="od-btn" data-act="myskip" data-v="${k}">Skip</button></div></article>`};
  function messageCard(){
    if(!watch)return'';
    const say_=(t,b)=>`<h2 class="od-h">Messages to your phone</h2><div class="od-card od-form"><p class="od-mut">${t}</p>${b}</div>`;
    if(!watch.connected){
      if(linking==='code')return say_('Your bot just sent you a 6 digit code in Telegram. Type it here.',`<label class="od-fl">Code<input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" data-code aria-label="Code from Telegram"></label><button type="button" class="od-btn main" data-act="mycode"${doing?' disabled':''}>Connect</button><button type="button" class="od-link" data-act="mylink">Send a new code</button>`);
      return say_('A Telegram message as soon as a bet fits your rules: what to bet, where, how much, and the lowest price worth taking.'+(linking!=null?' First send your bot any message, then press the button again.':''),(linking?`<a class="od-btn" href="${esc(linking)}" target="_blank" rel="noopener noreferrer">Open your bot in Telegram</a>`:'')+`<button type="button" class="od-btn main" data-act="mylink"${doing?' disabled':''}>${linking!=null?'I sent it a message':'Connect my Telegram'}</button>`);
    }
    if(!pro())return say_('Your Telegram is connected. Messages need the Starter plan, because checking all day takes far more than the free credits.','');
    return say_(watch.on?`On. You get a message when a bet fits, between ${hr(+S.my.from)} and ${hr(+S.my.to)}.`:'Off. Turn it on and you only need to open your phone when a bet fits.',`<label class="od-fl">Check every<select data-my="every">${[5,10,20,30].map(n=>`<option value="${n}"${n===+S.my.every?' selected':''}>${n} minutes</option>`).join('')}</select></label><p class="od-mut">Roughly ${perHour()} credits an hour${left==null?'':', with '+left+' left'}.</p><div class="od-btns two"><button type="button" class="od-btn${watch.on?'':' main'}" data-act="myon" data-v="${watch.on?'':'1'}"${doing?' disabled':''}>${watch.on?'Turn off':'Turn on'}</button><button type="button" class="od-btn" data-act="watchtest"${doing?' disabled':''}>Send a test</button></div>`)+(host.demo?`<h2 class="od-h">What the message looks like</h2><div class="od-card" style="white-space:pre-line;font-size:14px;line-height:1.5">${esc(host.demo.alert)}</div>`:'');
  }
  function usualPage(){
    if(!watch)getWatch();
    const edit=myEdit||!S.mySet,hd=back()+`<h2 class="od-title" tabindex="-1">Your usual bets</h2>`;
    if(edit)return hd+`<p class="od-sub">Set this once. After that, only bets that fit will show here.</p><div class="od-narrow">${usualForm()}</div>`;
    if(oneOn())return onePage(hd.replace('Your usual bets','Bet now'));
    const{l,small,full,tiny}=myBets(),ts=S.my.sports.map(v=>pulled[v]).filter(Boolean).map(q=>Date.parse(q.d.at)),old=ts.length?Math.round((now()-Math.min(...ts))/60000):-1,cost=onceCost(),busy_=myBusy||scan;say2(l.length+' bets fit');
    const go=`<button type="button" class="od-btn${l.length?'':' main'}" data-act="mygo"${busy_?' disabled':''}>${myBusy?'Checking '+esc(myBusy)+'…':scan?'Checking players…':'Check prices now'}</button>`;
    return hd+`<p class="od-sub">${esc(ruleText())} <button type="button" class="od-link" data-act="myedit">Change</button></p>${myErr?alert(esc(myErr)):''}
      <div class="od-usplit"><div><div class="od-top" style="margin-bottom:12px"><div class="od-val"><b>${l.length?`${l.length} to place`:busy_?'Looking…':'Nothing fits right now'}</b><small class="od-mut">${old<0?'Not checked yet':old<2?'Checked just now':'Oldest prices are '+mins(old)+' old'}${pro()||!cost?'':`. Checking uses about ${cost} of your ${left==null?'':left+' '}free credits`}</small></div><div style="flex:none">${go}</div></div>
      ${l.length?`<div class="od-list wide">${l.slice(0,all?200:30).map(usualBet).join('')}</div>${l.length>30&&!all?`<button type="button" class="od-btn" style="margin-top:12px" data-act="all">Show all ${l.length}</button>`:''}`:busy_?bones():empty('You\'re all caught up',`Good prices come and go all day. ${S.my.who==='mine'&&!host.bookies().length?'Add your bookies in the tracker first, or choose any bookie.':'A smaller edge, more sports or player bets will find more.'}`)}
      ${full?`<p class="od-foot">${full} more fit${full===1?'s':''}, but you'd have too much riding at once. ${full===1?'It comes':'They come'} back as bets settle.</p>`:''}${small?`<p class="od-foot">${small} more fit${small===1?'s':''}, but the Kelly stake is under $5.</p>`:''}${tiny?`<p class="od-foot">${tiny} more fit${tiny===1?'s':''}, but should make less than ${cash(+S.my.worth)}${tiny===1?'':' each'}.</p>`:''}${S.myGone.length?`<p class="od-foot">${S.myGone.length} logged or skipped. <button type="button" class="od-link" data-act="myundo">Bring back the last one</button></p>`:''}</div><div>${messageCard()}</div></div>`;
  }

  // ── One tap ── Only on the account it was made for (host.one). The best bet that fits is on top: one tap opens the bookie with the stake
  // copied, one more logs it, and the next comes up. Whoever is holding the phone places every bet themselves; nothing here can.
  // S.now is the bet being placed. It is kept on the device, because a phone often closes this page while the bookie's app is open.
  let oneAt=0,oneTop='',oneKey='',oneQ=null,grading=0,results_={};
  const ONE_OLD=3,BAD_RUN=.1,BOOK_BIG=.15; // minutes since the last look before a tap checks again. Down this much of the bank in a week asks for a breather. This much of it riding at one bookie gets a warning
  const oneOn=()=>!!host.one&&!!host.one()&&!!host.save;
  const isoDay=()=>new Date(now()).toLocaleDateString('en-CA');
  // every account at a bookie with what is free there: its balance, less stakes still riding
  const acM=new Map();let acT=-1e9,acF=[]; // reading the tracker's balances goes over every bet, so each answer is kept for a second
  const accts=b=>{const t=performance.now();if(t-acT>1000){acT=t;acM.clear();acF=funds()}if(!acM.has(b))acM.set(b,acF.filter(x=>sameBook(x.name,b)).map(x=>({id:x.id||x.name,name:x.label||x.name,free:(+x.bal||0)-(+x.wait||0)})).sort((a,z)=>z.free-a.free));return acM.get(b)};
  // the most this bookie has been taking: set when it last cut a stake, for two weeks. One place, so other evidence can feed it later
  // everything riding at one bookie, whatever kind of bet. Over BOOK_BIG of the bank the card says so: a warning only, never a cut
  const ridingAt=b=>riders().reduce((t,x)=>t+(x.st>0&&sameBook(x.book,b)?x.st:0),0);
  const bookBig=(b,add)=>{const on=ridingAt(b),all=on+add;return on>0&&bank()>0&&all>BOOK_BIG*bank()?`<p class="od-warn" style="margin:10px 0 0!important">${ic('warn')}<span>You have ${whole(on)} riding at ${esc(bookName(b))}. This makes it <b>${whole(all)}</b>, which is a lot at one bookie. You can still place it.</span></p>`:''};
  const limitAt=(b,mk)=>{const c=(host.cuts?host.cuts():[]).filter(x=>x.book===b&&(x.mk==='players')===(mk==='players')&&now()-x.at<14*864e5).sort((x,y)=>y.at-x.at)[0];return c?c.took:1e9};
  const downTo=v=>v>=200?Math.floor(v/25)*25:v>=100?Math.floor(v/10)*10:Math.floor(v/5)*5;
  const sideOf=(c,ln,i)=>({...c,ln,side:ln.sides[i]});
  function oneLeg(c,ln,i,b,p,s,more){const x=ln.sides[i].prices[b],a=accts(b)[0];
    return{id:legId(c.g,c.mk,ln,ln.sides[i],c.stat,c.player),b,p,s,n:nameOf(sideOf(c,ln,i)),v:vs(c)+', '+short(c.g.start),acc:a?a.id:'',ref:ln.sides[i].ref,...more}}
  // Bonus bets waiting in the tracker, each with the best straight bet for it at its own bookie. Under BON_MIN of its value it is kept for a race,
  // where long odds are easier to find at a fair price. none = the ones with nothing good enough here right now
  const BON_MIN=.75,BON_LO=3,BON_HI=13;
  const bonuses=()=>(host.bonuses?host.bonuses():[]).filter(b=>!b.used&&b.amt>=1);
  function oneBonuses(on,gone){
    const bl=bonuses().filter(b=>!S.bonNo[b.id]).map(b=>({...b,old:b.at&&now()-Date.parse(b.at)>30*864e5})).sort((a,b)=>!!a.old-!!b.old||String(a.at).localeCompare(String(b.at))),l=[],none=[],took=new Set();if(!bl.length||!pro())return{l,none};
    const m=S.my,end=now()+Math.min(m.hours,96)*3600000,its=items(m.sports.map(v=>pulled[v]).filter(Boolean).map(q=>({data:q.d,props:q.props,halves:{}}))).filter(x=>Date.parse(x.g.start)<=end&&Date.parse(x.g.start)>now()+5*60000);
    const all_=findBonus(its,{at:b=>bl.some(x=>sameBook(x.book,b)),ok:(b,x,at)=>!stale(x,at)&&realAge(x)<=STALE_MIN,lo:BON_LO,hi:BON_HI,weights:weights()}).sort((a,b)=>b.keep-.003*(Date.parse(b.g.start)-now())/864e5-a.keep+.003*(Date.parse(a.g.start)-now())/864e5);
    for(const b of bl){const c=all_.find(c=>{const t=[c.g.id,c.mk,c.stat||'',c.player||''].join('|');return c.keep>=BON_MIN&&sameBook(b.book,c.book)&&!took.has(t)&&!on.has(t)&&!gone.has('n'+b.id+'|'+t)});
      if(!c){none.push(b);continue}const t=[c.g.id,c.mk,c.stat||'',c.player||''].join('|');took.add(t);
      l.push({w:'bonus',ord:l.length,bid:b.id,old:b.old,key:'n'+b.id+'|'+t,t:c.g.start,gid:c.g.id,sp:c.g.sport,mk:c.mk,gain:c.keep*b.amt,e:c.keep,win:c.prob,acct:b.label,legs:[{...oneLeg(c,c.ln,c.i,c.book,c.p,b.amt,{least:Math.min(c.p,Math.ceil((1+BON_MIN/c.prob)*100-1e-6)/100),fair:c.fair}),acc:b.acc}]})}
    return{l,none};
  }
  // Free hits and "one leg fails": an offer is typed in once, and on its day the best multi for it comes up like any other bet.
  // An offer: {id, b bookie, acc account, kind, n legs, lo lowest odds, stake, sport, same one game, promo the tracker's promo type, day 0 to 6 or on one date, done the last date it was used}
  const HITK={lossback:'Free hit',oneleg:'One leg fails'},WEEK=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const dayIso=t=>new Date(t).toLocaleDateString('en-CA'),dayEnd=d=>new Date(d+'T23:59:59').getTime();
  // the date an offer can be bet for now: its own day, or the evening before
  const hitDay=o=>[0,1].map(i=>dayIso(now()+i*864e5)).find((d,i)=>o.done!==d&&(!i||new Date(now()).getHours()>=15)&&(o.day==null?o.on===d:new Date(d+'T12:00:00').getDay()===o.day));
  const hitSports=()=>S.offers.filter(hitDay).map(o=>o.sport);
  const hitVal=(k,o,p,f)=>o*p-1+(k==='oneleg'?f:1-p)*fc().worth;
  function oneOffers(gone){
    const out=[];if(!pro())return out;const used_=S.offers.length?riders():[];
    for(const o of S.offers){const d=hitDay(o);if(!d)continue;
      const from_=Math.max(now()+5*60000,new Date(d+'T00:00:00').getTime()),q=pulled[o.sport];if(!q)continue;
      // already used for that day, maybe on another device
      if(used_.some(x=>x.ref&&x.ref.off===o.kind&&(x.acc===o.acc||!o.acc)&&sameBook(x.book,o.b)&&(x.ref.legs||[]).length===o.n&&dayIso(x.ref.s)===d&&q.d.events.some(g=>g.id===x.ref.e)))continue;
      const day_={...q.d,events:q.d.events.filter(g=>Date.parse(g.start)>=from_&&Date.parse(g.start)<=dayEnd(d))},hk=c=>'o'+o.id+'|'+c.legs.map(l=>l.id).sort().join('~');
      const c=offerFind({...OFFER[o.kind==='oneleg'?'oneleg':'freehit'],promo:o.kind,book:o.b,n:o.n,lo:o.lo,hi:Math.max(OFFER[o.kind==='oneleg'?'oneleg':'freehit'].hi,o.lo*2),same:o.same,hours:60,stake:o.stake,worth:fc().worth,top:8},[{data:day_,props:q.props,halves:{}}]).list.find(c=>c.val>0&&!gone.has(hk(c)));if(!c)continue;
      const go=multiGo(c.legs,o.b,null),x=go.x&&go.x.link?{link:go.x.link,lt:go.x.lt}:null,ts=c.legs.map(l=>Date.parse(l.g.start)),names=c.legs.map(nameOf);
      out.push({w:'offer',oid:o.id,day:d,kind:o.kind,same:o.same,key:hk(c),t:new Date(Math.min(...ts)).toISOString(),gid:c.legs[0].g.id,gids:[...new Set(c.legs.map(l=>l.g.id))],sp:o.sport,mk:c.legs.some(l=>l.mk==='players')?'players':'h2h',gain:c.val*o.stake,e:c.val,win:c.p,fail:c.one||0,
        legs:[{id:c.legs[0].id,b:o.b,p:r2(c.guess),s:o.stake,acc:o.acc,promo:o.promo,n:names.join(' + '),v:o.n+' legs',least:Math.ceil(c.min*100-1e-6)/100,go:x,hint:go.hint||'',age:Math.max(...c.legs.map(l=>realAge(l.side.prices[o.b]))),
          parts:c.legs.map((l,i)=>({n:names[i],v:vs(l)+', '+short(l.g.start),p:l.p,s:l.g.start,e:l.g.id,ref:l.side.ref,link:go.each&&l.side.prices[o.b].link||''}))}]});
    }
    return out;
  }
  const hitParts=l=>`<div class="od-legs in">${l.parts.map(y=>`<div class="od-leg"><span><b>${esc(y.n)}</b><small class="od-mut">${esc(y.v)}</small></span><span class="od-acts">${y.link?goSmall(l.b,{link:y.link,lt:'bet_slip'}):''}<strong>${y.p.toFixed(2)}</strong></span></div>`).join('')}</div>`;
  const hitBack=k=>k==='oneleg'?'If exactly one leg loses, the stake comes back as a bonus bet.':'If it loses, the stake comes back as a bonus bet.';
  function offerBox(x){
    const l=x.legs[0],link=l.go&&l.go.link,short_=((accts(l.b).find(a=>a.id===l.acc)||{}).free||0),need=S.lCash||!hasFunds()?0:Math.ceil(l.s-Math.max(0,short_)),attrs='class="od-btn main od-1go" data-act="onego"';
    return`<article class="od-card od-one"><div class="od-top"><div class="od-val"><small>${HITK[x.kind]} at ${esc((accts(l.b).find(a=>a.id===l.acc)||{}).name||bookName(l.b))}</small><span class="od-big">${stk(l.s)}</span></div>${priced(l.b,l.p)}</div>
      <div class="od-1n">${hitParts(l)}</div>
      <p class="od-1f">Worth about <b class="g">${cash(x.gain)}</b> on average${x.same?` if it pays ${l.p.toFixed(2)}, which is a guess: ${esc(bookName(l.b))} sets its own price for one game`:''}. ${hitBack(x.kind)} Take it at <b>${l.least.toFixed(2)}</b> or better.</p>
      ${need>0?`<p class="od-mut od-1c">Going by your tracker, you'd need to deposit ${whole(need)} at ${esc(bookName(l.b))}.</p>`:''}
      ${l.age>WARN_MIN?`<p class="od-warn" style="margin:10px 0 0!important">${ic('warn')}<span>Some of these prices were read ${mins(Math.round(l.age))} ago. Check each leg.</span></p>`:''}
      ${link?`<a ${attrs} ${goTo(link)}>${ic('out')}${l.go.lt==='bet_slip'?'Place it at':'Open'} ${esc(bookName(l.b))}</a>`:`<button type="button" ${attrs}>I'm placing it now</button>`}
      <p class="od-mut od-1c">${l.hint?l.hint+' ':''}<b>Check the offer covers this bet</b>, and that the slip shows these same legs.</p>
      <div class="od-btns two"><button type="button" class="od-btn" data-act="oneskip">Another multi</button><button type="button" class="od-btn" data-act="hitnot">Not this time</button></div></article>`;
  }
  // the offers kept here, and the form for a new one
  let hitNew=null,hitOpen=false,hitFirst=''; // hitFirst: the offer just asked for, which goes over everything else
  const hitPromo=(k,n)=>{const l=host.promos?host.promos():[],sc=p=>{const t=p.name.toLowerCase();return(k==='lossback'?/free hit/.test(t)?4:0:/(1|one)[ -]*(leg)?[ -]*fail/.test(t)?4:0)+(new RegExp('\\b'+n+'\\+?[ -]*leg').test(t)?2:/\dx?\+?[ -]*leg/.test(t)?-1:0)-(t.length/1000)};const b=l.map(p=>[sc(p),p]).sort((a,z)=>z[0]-a[0])[0];return b&&b[0]>2?b[1].id:''};
  const hitBlank=x=>{const o={b:'bet365',kind:'lossback',n:2,lo:3,stake:30,sport:'nfl',same:true,rep:1,when:dayIso(now()),...x};const b=myBooks().includes(o.b)||!myBooks().length?o.b:myBooks()[0];return{...o,b,acc:(accts(b)[0]||{}).id||'',promo:hitPromo(o.kind,o.n)}};
  function hitList(){
    const when=o=>o.day==null?short(o.on+'T12:00:00').split(',')[0]:WEEK[o.day]+'s',w=weekDays_();
    const has=S.offers.map(o=>{const d=hitDay(o),p=(host.promos?host.promos():[]).find(y=>y.id===o.promo);return`<div class="od-r">${tile(o.b)}<span>${HITK[o.kind]}, ${o.n} legs, up to ${stk(o.stake)}<small>${esc(when(o))}, ${esc(mySport(o.sport))}${p?', logs as '+esc(p.name):''}${o.done&&o.done>=isoDay()?'. Done':d&&oneQueue().l.every(y=>y.oid!==o.id)&&!(S.now&&S.now.oid===o.id)?'. No good multi yet':''}</small></span><button type="button" class="od-ico" data-act="hitdel" data-v="${esc(o.id)}" aria-label="Remove this offer">${ic('x')}</button></div>`}).join('');
    const o=hitNew,al=o?accts(o.b):[],pr=host.promos?host.promos():[];
    const form=o?`<div class="od-form"><div class="od-fl"><span>What is it?</span>${seg('hitkind',o.kind,Object.entries(HITK),'Kind of offer')}<p class="od-mut">${hitBack(o.kind)}</p></div>
      <div class="od-grid"><label class="od-fl">Bookie<select data-hit="b">${bookOpts(o.b)}</select></label>${al.length>1?`<label class="od-fl">Account<select data-hit="acc">${al.map(a=>`<option value="${esc(a.id)}"${a.id===o.acc?' selected':''}>${esc(a.name)}</option>`).join('')}</select></label>`:`<label class="od-fl">Most it takes ($)<input type="number" inputmode="decimal" data-hit="stake" value="${o.stake}" min="1"></label>`}</div>
      <div class="od-fl"><span>Legs</span>${seg('hitn',o.n,[2,3].map(n=>[n,n]),'Legs')}</div>
      <div class="od-grid"><label class="od-fl">Lowest odds<input type="number" inputmode="decimal" step=".1" data-hit="lo" value="${o.lo}" min="1"></label>${al.length>1?`<label class="od-fl">Most it takes ($)<input type="number" inputmode="decimal" data-hit="stake" value="${o.stake}" min="1"></label>`:''}<label class="od-fl">Sport<select data-hit="sport">${sports.filter(y=>y[0]).map(([v,t])=>`<option value="${v}"${v===o.sport?' selected':''}>${esc(t)}</option>`).join('')}</select></label></div>
      <div class="od-grid"><label class="od-fl">Legs from<select data-hit="same"><option value="1"${o.same?' selected':''}>One game</option><option value=""${o.same?'':' selected'}>Different games</option></select></label><label class="od-fl">Games on<select data-hit="when">${w.map(([v,t])=>`<option value="${v}"${v===o.when?' selected':''}>${t}</option>`).join('')}</select></label></div>
      <label class="od-set" style="padding:0;border:0"><span>Every week<small>Comes back on the same day.</small></span><input type="checkbox" data-hit="rep"${o.rep?' checked':''}></label>
      <label class="od-fl">Log it as<select data-hit="promo"><option value="">Pick a promo type</option>${pr.map(y=>`<option value="${esc(y.id)}"${y.id===o.promo?' selected':''}>${esc(y.name)}</option>`).join('')}</select></label>
      <div class="od-btns two"><button type="button" class="od-btn main" data-act="hitsave">Save offer</button><button type="button" class="od-btn" data-act="hitnew" data-v="no">Cancel</button></div></div>`:`<div class="od-btns two"><button type="button" class="od-btn" data-act="hitnew" data-v="lossback">Add free hit</button><button type="button" class="od-btn" data-act="hitnew" data-v="oneleg">Add 1 leg fails</button></div>`;
    const hh=o?null:hitHint();
    return`${hh?`<button type="button" class="od-card od-tap od-tip od-usual" data-act="hitnew" data-v="day" style="margin-bottom:12px"><span><b>${hh.name} free hit ${hh.when}?</b><small>If bet365 has it up, set it up once and the best bet for it comes up here every week.</small></span>${ic('go')}</button>`:''}<details class="od-card od-1more" data-open5${hitOpen||o?' open':''}><summary>Free hits and multi offers${S.offers.length?', '+S.offers.length:''}</summary>${has?`<div class="od-rows">${has}</div>`:o?'':'<p class="od-mut">Save an offer once. On its day, the best multi for it comes up here, ready to place.</p>'}<p class="od-mut">Offers are kept on this device only. Logged bets show on all of them.</p>${form}</details>`;
  }
  // the free hit that is usually on today, or tomorrow when it's already evening, if it isn't saved yet
  const hitHint=()=>{if(host.bookies().length&&!mine('bet365'))return null;for(const i of[0,1]){const on=dayIso(now()+i*864e5),w=new Date(on+'T12:00:00').getDay(),d=DAYHIT[w];if(d&&(!i||new Date(now()).getHours()>=15)&&!S.offers.some(o=>o.b==='bet365'&&o.kind==='lossback'&&(o.day===w||o.on===on)))return{on,sport:d[0],name:d[1],when:i?'tomorrow':'today'}}return null};
  const weekDays_=()=>[0,1,2,3,4,5,6].map(i=>{const d=dayIso(now()+i*864e5);return[d,i?i===1?'Tomorrow':WEEK[new Date(d+'T12:00:00').getDay()]:'Today']});
  function hitAdd(o){const d=o.rep?new Date(o.when+'T12:00:00').getDay():null,x={id:Math.random().toString(36).slice(2,9),b:o.b,acc:o.acc,kind:o.kind,n:+o.n,lo:+o.lo,stake:+o.stake,sport:o.sport,same:!!o.same,promo:o.promo,day:d,on:o.rep?'':o.when};
    const like=S.offers.find(y=>['b','acc','kind','n','sport','day','on'].every(k=>y[k]===x[k]));if(like)Object.assign(like,x,{id:like.id});
    S.offers=[...S.offers.filter(y=>y.day!=null||y.on>=isoDay()),...(like?[]:[x])].slice(-30);save();loadMine(true);return like?like.id:x.id}
  function hitAct(a,v){
    if(a==='hitnew'){hitOpen=true;hitNew=v==='no'?null:hitBlank(v==='oneleg'?{kind:'oneleg',n:3,lo:2,sport:'nba'}:v==='day'&&hitHint()?{sport:hitHint().sport,when:hitHint().on}:{});return draw()}
    if(a==='hitkind'){hitNew.kind=v;hitNew.promo=hitPromo(v,hitNew.n);return draw()}
    if(a==='hitn'){hitNew.n=+v;hitNew.promo=hitPromo(hitNew.kind,+v);return draw()}
    if(a==='hitdel'){S.offers=S.offers.filter(x=>x.id!==v);save();draw();return say('Offer removed.')}
    if(a==='hitnot'){const x=oneNext(oneQueue()),o=x&&S.offers.find(y=>y.id===x.oid);if(!o)return;o.done=x.day;oneTop='';save();draw();return say(o.day==null?'Okay, left out.':'Okay, back next week.')}
    if(a==='hitsave'){const o=hitNew;if(!(o.stake>0)||!(o.lo>=1))return say('Type the lowest odds and the most it takes.');if(!o.promo)return say('Pick the promo type it should be logged as.');hitNew=null;hitFirst=hitAdd(o);oneTop='';draw();return say('Saved.')}
  }
  function hitType(k,t){if(!hitNew)return;hitNew[k]=t.type==='checkbox'?t.checked:t.type==='number'?parseFloat(t.value)||0:k==='same'?!!t.value:t.value;if(k==='b'){hitNew.acc=(accts(t.value)[0]||{}).id||'';draw()}}
  // everything that fits, best first by what it should really make: an arb's profit, or half a value bet's edge
  function oneQueue(){
    const k=JSON.stringify([ver,S.my,S.myGone,S.lCash,S.arbT,S.kFrac,S.kCap,S.kOn,S.kOwn,S.kBank,placed&&placed.length,funds(),host.open?host.open():0,bonuses(),ridersKey(),S.bonNo,S.offers,hitFirst,oneSolo,Math.floor(now()/15000)]);if(k===oneKey)return oneQ;
    const m=S.my,cashOnly=S.lCash&&hasFunds(),gone=myGoneKeys(),on=betOn(),thing=c=>[c.g.id,c.mk,c.stat||'',c.player||''].join('|'),out=[],poor={};let tied=0;
    acT=-1e9;const lack=(b,v)=>{poor[b]=Math.max(poor[b]||0,Math.ceil(v))},mb=myBets();
    for(const b of mb.l){
      if(on.has(thing(b))||Date.parse(b.g.start)<now()+3*60000)continue;
      let st=Math.min(b.st,limitAt(b.book,b.mk)),cut=st<b.st?'limit':'';const a=accts(b.book)[0],free=a?a.free:0;
      if(cashOnly&&free<st){const s2=downTo(free);if(s2<5||s2<st*.4){lack(b.book,st-Math.max(0,free));continue}st=s2;cut='money'}
      const least=Math.ceil((1+m.minEv/100)*b.fair*100-1e-6)/100;
      out.push({w:'value',key:groupKey('value',b),t:b.g.start,gid:b.g.id,sp:b.g.sport,mk:b.mk,gain:b.e*st/2,rk:rank(b)*st/2,e:b.e,few:b.few,low:b.low,far:b.far,back:settles(b.g),cut,legs:[oneLeg(b,b.ln,b.ln.sides.indexOf(b.side),b.book,b.p,st,{least,fair:b.fair})]});
    }
    if(m.arbs!==0&&pro()){
      const end=now()+m.hours*3600000,qs=m.sports.map(v=>pulled[v]).filter(Boolean).map(q=>({data:q.d,props:q.props,halves:{}})),ok=b=>m.who!=='mine'||mine(b);
      const its=items(qs).filter(x=>m.kinds.includes(x.mk)&&Date.parse(x.g.start)<=end&&Date.parse(x.g.start)>now()+5*60000),seen=new Set();
      for(const c of findArbs(its,{ok:(b,x)=>ok(b)&&realAge(x)<=STALE_MIN,min:.003})){
        const key=groupKey('arbs',c);if(c.profit>.08||seen.has(key)||gone.has(key)||on.has(thing(c)))continue;seen.add(key);
        const want=arbWant();let T=Math.min(want,Math.max(0,bank()-(host.tied?host.tied():0))),cut='';if(T<Math.min(want,100)){tied++;continue}
        for(const l of c.legs){const lim=limitAt(l.b,c.mk)/l.share;if(lim<T){T=lim;cut='limit'}if(cashOnly){const a=accts(l.b)[0],f=Math.max(0,a?a.free:0)/l.share;if(f<T){T=f;cut='money'}}}
        if(T<want)T=Math.floor(T/10)*10;
        if(T<Math.min(want,100)){if(cut==='money')for(const l of c.legs){const a=accts(l.b)[0],f=a?a.free:0;if(f<l.share*want)lack(l.b,l.share*want-Math.max(0,f))}continue}
        const r=roundPair(c,T);if(r.win<1)continue;
        // the older price goes first: if it has gone, nothing is on yet
        const order=[0,1].sort((x,y)=>{const A=c.legs[x],B=c.legs[y];return realAge(B.ln.sides[B.i].prices[B.b])-realAge(A.ln.sides[A.i].prices[A.b])});
        out.push({w:'arbs',key,t:c.g.start,gid:c.g.id,sp:c.g.sport,mk:c.mk,gain:r.win,profit:r.win/(r.st[0]+r.st[1]),cut,legs:order.map((i,n)=>{const l=c.legs[i],o=c.legs[1-i];return oneLeg(c,l.ln,l.i,l.b,l.p,r.st[i],{least:Math.ceil(100/(1-1/o.p)+1e-6)/100})})});
      }
    }
    // bonus bets come first: they run out, and nothing else here makes as much for each dollar
    const{l:bl,none}=oneBonuses(on,gone);out.push(...bl,...oneOffers(gone));
    // one bet on each game and market: an arb and a value bet there would lean on the same thing
    // an arb whose better side should make more by itself, even counting half its edge, can be bet as just that side. Only when asked for: it can lose
    for(const x of out)if(x.w==='arbs')x.solo=out.find(y=>y.w==='value'&&x.legs.some(l=>l.id===y.legs[0].id&&l.b===y.legs[0].b)&&y.gain>x.gain)||null;
    out.sort((a,b)=>onePrio(b)-onePrio(a)||(a.w==='bonus'?a.ord-b.ord:0)||(b.key===oneSolo)-(a.key===oneSolo)||(b.rk==null?b.gain:b.rk)-(a.rk==null?a.gain:a.rk));const th=new Set(),l=out.filter(x=>{if(x.w==='offer')return true;const k2=x.legs[0].id.split('|').slice(0,4).join('|');return!th.has(k2)&&th.add(k2)});
    oneKey=k;return oneQ={l,small:mb.small,full:mb.full,tiny:mb.tiny,poor,none,tied};
  }
  // the one on top stays there while it is still good, so it can't swap under a thumb. Only a bonus bet goes over it, unless it was picked by hand
  let oneHand='',oneSolo='';const oneNext=q=>{const x=q.l.find(x=>x.key===oneTop),y=q.l[0];return x&&(oneHand===x.key||onePrio(x)>=onePrio(y))?x:y};
  const onePrio=x=>x.oid&&x.oid===hitFirst?3:x.w==='bonus'?x.old?1.5:2:x.w==='offer'?1:0;
  // the link and price right now for a leg that was saved
  const legNow=l=>{const f=findLeg(l.id),x=f&&f.side.prices[l.b];return x&&!stale(x,f.at)?x:null};
  const oneGain=(n,i,p,s)=>{const o=n.legs[1-i];return Math.min(o.p*o.s,p*s)-o.s-s}; // what is left whoever wins, from the exact stakes
  // the second side's stake for what the first side really got, rounded to $10 or $5 when that gives up less than a tenth of the profit
  const pairStake=(n,p)=>{const o=n.legs[0],x=o.p*o.s/p,g=y=>Math.min(o.p*o.s,p*y)-o.s-y;if(x<200)return r2(x);for(const k of[10,5]){const y=Math.round(x/k)*k;if(g(x)>0&&g(y)>=.9*g(x))return y}return Math.round(x)};
  const ageOf=x=>{const q=pulled[x.sp];if(!q)return 99;const p=x.mk==='players'?q.props[x.gid]:null;return p?(Date.now()-p.t)/60000:x.mk==='players'?99:(Date.now()-q.t)/60000};
  const acctPick=(l,ch)=>{const a=accts(l.b);return a.length>1?`<label class="od-fl">Account<select data-one="acc">${a.map(x=>`<option value="${esc(x.id)}"${x.id===l.acc?' selected':''}>${esc(x.name)}, ${whole(Math.max(0,x.free))} free</option>`).join('')}</select></label>`:''};
  function oneOffer(x,i){
    if(x.w==='offer')return offerBox(x);
    const l=x.legs[i],cur=legNow(l)||{},arb=x.w==='arbs',second=arb&&i===1,win=arb?(second?oneGain(x,1,l.p,l.s):x.gain):0,age=cur.at?realAge(cur):0,link=cur.link,word=!link&&!host.demo?'I\'m placing it now':cur.lt==='bet_slip'||host.demo?'Place it at '+bookName(l.b):'Open '+bookName(l.b);
    const why=x.cut==='limit'?'Kept to what this bookie last let you have.':x.cut==='money'?'Kept to the money you have there.':x.low?'Not much money behind the fair price, so the stake is cut.':x.few?'Few bookies to compare it with, so the stake is halved.':'';
    const bon=x.w==='bonus',top=bon||S.lCash||!hasFunds()?[]:(arb&&!second?x.legs:[l]).filter(y=>((accts(y.b)[0]||{}).free||0)<y.s).map(y=>`${whole(Math.ceil(y.s-Math.max(0,(accts(y.b)[0]||{}).free||0)))} at ${esc(bookName(y.b))}`);
    const attrs=`class="od-btn main od-1go" data-act="onego"`;
    return`<article class="od-card od-one"><div class="od-top"><div class="od-val"><small>${arb?second?'Side 2 of 2':'Arb, side 1 of 2':bon?'Bonus bet':'Bet'} at ${esc(bon&&accts(l.b).length>1?x.acct:bookName(l.b))}</small><span class="od-big">${stk(l.s)}</span></div>${priced(l.b,l.p)}</div>
      <div class="od-1n"><b>${esc(l.n)}</b><small>${esc(l.v)}</small></div>
      <p class="od-1f">${second?(win>=0?`Locks in <b class="g">${cash(win)}</b> whoever wins. Don't go under <b>${l.least.toFixed(2)}</b>.`:`The price moved, so this now costs <b>${cash(-win)}</b> whoever wins. Without it you have one side on by itself.`):arb?`Makes <b class="g">${cash(win)}</b> whoever wins. Then ${stk(x.legs[1].s)} at ${esc(bookName(x.legs[1].b))}.`:bon?`Worth about <b class="g">${cash(x.gain)}</b> on average, ${(x.e*100).toFixed(0)}% of the bonus. Good down to <b>${l.least.toFixed(2)}</b>. It wins about 1 time in ${Math.max(2,Math.round(1/x.win))}, so most of these lose and that's normal.${x.old?` <b>This bonus is over 30 days old, so check it hasn't run out.</b>`:''}`:`Good down to <b>${l.least.toFixed(2)}</b>. ${pct(x.e)} edge.`}${why&&!second?' '+why:''}${x.far&&x.back&&!second?` Money tied up until about ${esc(x.back)}.`:''}</p>
      ${top.length?`<p class="od-mut od-1c">Going by your tracker, you'd need to deposit ${top.join(' and ')}${arb&&!second?' before you start':''}.</p>`:''}
      ${bon?'':(arb&&!second?x.legs:[l]).map(y=>bookBig(y.b,y.s)).join('')}
      ${age>5?`<p class="od-warn" style="margin:10px 0 0!important">${ic('warn')}<span>This price was read ${mins(age)} ago. Make sure the slip says ${l.least.toFixed(2)} or better.</span></p>`:''}
      ${link?`<a ${attrs} ${goTo(link)}>${ic('out')}${esc(word)}</a>`:`<button type="button" ${attrs}>${esc(word)}</button>`}
      <p class="od-mut od-1c">${link||host.demo?'':'No link for '+esc(bookName(l.b))+', so open it yourself. '}${bon?'<b>Turn on the bonus bet in the slip</b>, so it isn\'t your own cash. Then check it shows this same bet, line and price.':'Your stake is copied when you tap. Before you place it, check the slip shows this same bet, line and price.'}</p>
      ${second?oneSwaps(x):bon?`<div class="od-btns two"><button type="button" class="od-btn" data-act="oneskip">Another bet</button><button type="button" class="od-btn" data-act="onerace">Racing only</button></div>`:`${arb&&x.solo?`<button type="button" class="od-btn" data-act="onesolo">Just the ${esc(bookName(x.solo.legs[0].b))} side, ${stk(x.solo.legs[0].s)}</button><p class="od-mut od-1c">On average that should make about ${cash(x.solo.gain)}, more than both sides, but it can lose.</p>`:''}<button type="button" class="od-btn" data-act="oneskip">Skip</button>`}</article>`;
  }
  // other bookies for the second side, if the first choice has gone
  function oneSwaps(x){
    const l=x.legs[1],f=findLeg(l.id),o=f?Object.keys(f.side.prices).filter(b=>b!==l.b&&b!==x.legs[0].b&&!SHARP[b]&&(S.my.who!=='mine'||mine(b))&&!stale(f.side.prices[b],f.at)).map(b=>({b,p:f.side.prices[b].p})).sort((a,b)=>b.p-a.p).slice(0,3):[];
    return(o.length?`<div class="od-fl"><span>Gone? Use another bookie</span><div class="od-wrap">${o.map(y=>`<button type="button" class="od-chip" data-act="oneswap" data-v="${esc(y.b)}">${tile(y.b)}${y.p.toFixed(2)}, ${(g=>g>=0?'makes ':'costs ')(oneGain(x,1,y.p,pairStake(x,y.p)))}${cash(Math.abs(oneGain(x,1,y.p,pairStake(x,y.p))))}</button>`).join('')}</div></div>`:'')+`<button type="button" class="od-link" data-act="oneleave">I can't get this side on</button>`;
  }
  function oneNote(){
    const n=S.now,l=n.legs[n.i],arb=n.w==='arbs';if(!(l.p>1)||!(l.s>0))return n.w==='offer'?`Type the odds ${esc(bookName(l.b))} gave you. Worth it at <b>${l.least.toFixed(2)}</b> or better.`:'Type the odds and stake on your bet.';
    if(arb&&n.i===1){const g=oneGain(n,1,l.p,l.s);return g>=0?`Locks in <b class="g">${cash(g)}</b> whoever wins.`:`Costs <b>${cash(-g)}</b> at worst with these numbers.`}
    if(n.w==='bonus')return l.p<l.least-.001?`Under ${l.least.toFixed(2)}, so the bonus is worth more on something else.`:`Logs the ${stk(l.s)} bonus as used. Only say yes if the slip used the bonus, not your cash.`;
    if(n.w==='offer'){const v=hitVal(n.kind,l.p,n.win,n.fail);return`${v>0?`Worth about <b class="g">${cash(v*l.s)}</b> on average at these odds.`:'Not worth it at these odds.'}${l.p<l.least-.001?` Under ${l.least.toFixed(2)}, so look for another one unless it's already on.`:''}`}
    return l.p<l.least-.001?`Under ${l.least.toFixed(2)}, so skip it unless it's already on.`:arb?'The other side comes up as soon as you log this.':'';
  }
  function oneAsk(){
    const n=S.now,l=n.legs[n.i],off=n.w==='offer',cur=off?l.go:legNow(l),bon=n.w==='bonus',cut=!bon&&!off&&l.s>0&&l.s<l.ask*.9;
    return`<article class="od-card od-one od-form"><div class="od-val"><span class="od-big">${bon?'Did the bonus bet go on?':'Did it go on?'}</span><small>${esc(l.n)}, ${esc(bookName(l.b))}</small>${off&&l.hint?`<small>${l.hint}</small>`:''}</div>
      ${bon?`<label class="od-fl">Odds you got<input type="number" inputmode="decimal" step="0.01" data-one="p" value="${l.p||''}"></label>`:`<div class="od-grid"><label class="od-fl">Odds you got<input type="number" inputmode="decimal" step="0.01" data-one="p" value="${l.p||''}"></label><label class="od-fl">Stake<input type="number" inputmode="decimal" step="0.01" data-one="s" value="${l.s||''}"></label></div>${acctPick(l)}`}
      ${off&&l.parts.some(y=>y.link)?hitParts(l):''}<p class="od-1f" id="od-1note">${oneNote()}</p>
      <label class="od-set" id="od-1cut" style="padding:0;border:0"${cut?'':' hidden'}><span>${esc(bookName(l.b))} wouldn't take more<small>Keeps your next stakes there to this.</small></span><input type="checkbox" data-one="cut"${l.cut?' checked':''}></label>
      <button type="button" class="od-btn main" data-act="onelog"${doing?' disabled':''}>Yes, log it</button>
      <div class="od-btns two"><button type="button" class="od-btn" data-act="oneno">No, it didn't</button>${cur&&cur.link?`<a class="od-btn" ${goTo(cur.link)}>Open it again</a>`:`<button type="button" class="od-btn" data-act="oneback">Go back</button>`}</div></article>`;
  }
  // results the feed has worked out for bets logged from here, saved with one press
  const RES={won:'Win',lost:'Loss',push:'Void',void:'Void',back:'Bonus'};
  // a multi's result, from its legs. A refunded leg changes the odds or the offer's rules, so those are left to do by hand
  function multiRes(b){const r=b.ref.legs.map((_,i)=>(results_[b.id+'#'+i]||{}).result),n=x=>r.filter(y=>y===x).length,lost=n('lost'),won=n('won'),all_=r.length;
    if(b.ref.off==='lossback')return lost+won<all_?null:{result:lost?'back':'won'};
    return lost>1?{result:'lost'}:lost+won<all_?null:{result:lost?'back':'won'}}
  const byHand=()=>(host.waiting?host.waiting():[]).filter(b=>b.ref.legs&&!multiRes(b)&&b.ref.legs.every((_,i)=>results_[b.id+'#'+i])).length;
  const toSettle=()=>(host.waiting?host.waiting():[]).map(b=>({...b,r:b.ref.legs?multiRes(b):results_[b.id]})).filter(b=>b.r&&RES[b.r.result]);
  function oneResults(){
    const l=toSettle();if(!l.length)return'';const sum=l.reduce((a,b)=>a+(RES[b.r.result]==='Win'?(b.odds-1)*b.stake:RES[b.r.result]==='Bonus'||RES[b.r.result]==='Loss'&&!b.bonus?-b.stake:0),0);
    return`<article class="od-card od-form" style="margin-bottom:12px"><div class="od-top"><div class="od-val"><b>${l.length} result${l.length===1?' is':'s are'} in</b><small>${sum>=0?'Up':'Down'} ${cash(Math.abs(sum))} together</small></div><button type="button" class="od-btn main" style="width:auto" data-act="onesettle">Save ${l.length===1?'it':'all '+l.length}</button></div>
      <details><summary class="od-mut">Check them first</summary><div class="od-rows">${l.map(b=>`<div class="od-r">${tile(b.book)}<span>${esc(b.name)}<small>${b.bonus?'Bonus bet, ':''}${stk(b.stake)} at ${(+b.odds).toFixed(2)}</small></span><span class="od-num">${{Win:'Won',Loss:'Lost',Bonus:'Lost, bonus due',Void:b.bonus?'Bonus back':'Refunded'}[RES[b.r.result]]}</span></div>`).join('')}</div></details></article>`;
  }
  async function askResults(force){
    if(!host.waiting||!host.feed||grading&&!force&&Date.now()-grading<10*60000)return;
    const l=host.waiting().flatMap(b=>b.ref.legs?b.ref.legs.map((x,i)=>({id:b.id+'#'+i,start:x.s,ref:x})):[b]).filter(b=>Date.parse(b.start)<now()-2*3600000&&!results_[b.id]).slice(0,100);if(!l.length)return;grading=Date.now();
    try{const d=await host.feed({grade:l.map(b=>({id:b.id,event_id:b.ref.e,market:b.ref.m,label:b.ref.l,line:b.ref.n,price:b.odds}))});
      for(const r of d.graded||[])if(r.status==='graded')results_[r.id]={result:r.result,c:r.closing&&Number.isFinite(r.closing.clv_fair_pct)?r.closing.clv_fair_pct:null};soft()}catch(e){}
  }
  // is it working? Shown once there is enough to say
  function oneRecord(){const r=host.record?host.record():null;if(!r||r.n<20)return'';
    return`<p class="od-foot">Your last ${r.n} finished value bets beat the closing price by ${pct(r.c/100)} on average.${r.n>=50&&r.c<=0?' <b>That means the edge isn\'t real yet.</b> Raise your smallest edge or stop until it is checked.':''}</p>`}
  const badRun=()=>{const r=host.record?host.record():null;return r&&bank()>0&&r.week<-BAD_RUN*bank()&&S.okDay!==isoDay()?-r.week:0};
  function onePage(hd){
    const q=oneQueue(),n=S.now,x=n?n:oneNext(q),rest=n?q.l.filter(y=>y.key!==n.key):q.l.filter(y=>y!==x),busy_=myBusy||scan,bad=x&&onePrio(x)?0:badRun();
    const show_=(n?n.key+n.i+n.stage:x?x.key+x.legs[0].b+x.legs[0].p+x.legs[0].s:'');if(show_!==onePage.was){onePage.was=show_;oneAt=performance.now()}if(!n)oneTop=x?x.key:'';
    const old=x&&!n?Math.round(ageOf(x)):-1,poor=Object.entries(q.poor).sort((a,b)=>b[1]-a[1]).slice(0,4);
    say2(n?'Did it go on?':q.l.length+' bets ready');
    const main=n?(n.stage==='ask'?oneAsk():oneOffer(n,n.i)):bad?`<article class="od-card od-form"><b>You're down ${whole(bad)} on these this week</b><p class="od-mut">That's over a tenth of your bank. It can be plain bad luck, but have a look at your last few prices before you keep going.</p><button type="button" class="od-btn" data-act="oneok">Keep going today</button></article>`
      :x?oneOffer(x,0):busy_?bones():empty('Nothing worth betting right now',S.my.who==='mine'&&!host.bookies().length?'Add your bookies in the tracker first.':'This page keeps checking while it\'s open.');
    const last=S.last&&now()-S.last.at<10*60000?`<p class="od-foot" style="margin-top:0">${esc(S.last.t)} <button type="button" class="od-link" data-act="oneundo">Undo</button></p>`:'';
    const row=y=>`<button type="button" class="od-r od-1r" data-act="oneup" data-v="${esc(y.key)}">${tile(y.legs[0].b)}<span>${esc(y.legs[0].n)}<small>${y.w==='offer'?HITK[y.kind]+' at '+y.legs[0].p.toFixed(2)+', worth about '+cash(y.gain):y.w==='bonus'?stk(y.legs[0].s)+' bonus at '+y.legs[0].p.toFixed(2)+', worth about '+cash(y.gain):y.w==='arbs'?'Arb with '+esc(bookName(y.legs[1].b))+', makes '+cash(y.gain):stk(y.legs[0].s)+' at '+y.legs[0].p.toFixed(2)+', '+pct(y.e)+' edge'}</small></span>${ic('go')}</button>`;
    return hd+`<div class="od-usplit"><div>${n?'':oneResults()}<div class="od-top" style="margin-bottom:10px"><small class="od-mut">${n?'Finish this one first':busy_?'Checking prices…':old<0?'':old<1?'Checked just now':'Checked '+old+' min ago'}</small>${n?'':`<button type="button" class="od-link" data-act="mygo"${busy_?' disabled':''}>${ic('fresh')}Check now</button>`}</div>
      ${last&&!(n&&n.i)?last:''}${main}
      ${!n&&!bad&&rest.length?`<details class="od-card od-1more" data-open4${oneMore?' open':''}><summary>${rest.length} more after this</summary><div class="od-rows">${rest.slice(0,30).map(row).join('')}</div></details>`:''}
      ${n||bad?'':arbNeed(q.l)}
      ${!n&&poor.length?`<h3 class="od-h"><span>Short of money for these</span></h3><div class="od-money">${poor.map(([b,v])=>`<span>${tile(b)}<span><small>${esc(bookName(b))}</small><b>${whole(v)} more</b></span></span>`).join('')}</div><p class="od-foot">Good bets right now that these accounts can't cover. <button type="button" class="od-link" data-act="onecash">Show them anyway</button></p>`:!n&&!S.lCash&&hasFunds()?`<p class="od-foot">Stakes go by your bank, not your bookie balances. <button type="button" class="od-link" data-act="onecash">Only what I can cover</button></p>`:''}
      ${!n&&q.none&&q.none.length?`<p class="od-foot">${q.none.slice(0,3).map(b=>`${stk(b.amt)} bonus at ${esc(b.label)}`).join(', ')}${q.none.length>3?' and '+(q.none.length-3)+' more':''}: nothing here keeps ${BON_MIN*100}% of ${q.none.length===1?'it':'them'} right now, so a race at long odds is the better use.</p>`:''}
      ${!n&&bonuses().some(b=>S.bonNo[b.id])?`<p class="od-foot">${bonuses().filter(b=>S.bonNo[b.id]).length} bonus marked racing only. <button type="button" class="od-link" data-act="onerace" data-v="back">Undo</button></p>`:''}
      ${q.tied&&!n?`<p class="od-foot">${q.tied} arb${q.tied===1?'':'s'} left out, because your whole bank is already on bets. ${q.tied===1?'It comes':'They come'} back as bets settle.</p>`:''}${q.full&&!n?`<p class="od-foot">${q.full} more fit${q.full===1?'s':''}, but you'd have too much riding at once.</p>`:''}${!n&&byHand()?`<p class="od-foot">${byHand()} multi${byHand()===1?' has':'s have'} a refunded leg, so set the result in your tracker yourself.</p>`:''}${!n&&host.race&&host.race()?`<button type="button" class="od-card od-tap od-tip od-usual" data-act="onehorse" style="margin-bottom:12px"><span><b>Racing promo? Pick a horse</b><small>Tap in the prices you see. It picks the best one and logs it.</small></span>${ic('go')}</button>`:''}${!n&&pro()?hitList():''}${oneRecord()}
      ${!n&&skipped().length?`<p class="od-foot">${skipped().length} skipped. <button type="button" class="od-link" data-act="myundo">Bring back the last one</button></p>`:''}
      ${n?'':`<p class="od-foot">${esc(ruleText())} <button type="button" class="od-link" data-act="myedit">Change</button></p>`}</div><div>${n?'':messageCard()}</div></div>`;
  }
  // what placing every arb on the page would take, and where
  function arbNeed(l){const a=l.filter(x=>x.w==='arbs');if(a.length<2)return'';const by={};for(const x of a)for(const y of x.legs)by[y.b]=(by[y.b]||0)+y.s;
    const b=Object.entries(by).sort((p,q)=>q[1]-p[1]),all=b.reduce((t,x)=>t+x[1],0);
    return`<p class="od-foot">All ${a.length} arbs here would take <b>${whole(all)}</b>: ${b.slice(0,4).map(([k,v])=>whole(v)+' at '+esc(bookName(k))).join(', ')}${b.length>4?`, and ${whole(b.slice(4).reduce((t,x)=>t+x[1],0))} at ${b.length-4} other${b.length===5?'':'s'}`:''}.${all>bank()?' That\'s more than your bank, so the last ones drop off as you go.':''}</p>`}
  let oneMore=false;
  // while the page is open: prices again every 2 minutes, and the player on top just as often
  async function oneTick(){
    if(!S.mySet||S.now||!pro()||myBusy||scan||left!=null&&left<2000)return; // stops by itself well before the credits run out
    await loadMine();askResults();
    const x=S.now?null:oneNext(oneQueue());if(x&&x.mk==='players'&&ageOf(x)>=2&&!scan)await getPlayers(x.gids||[x.gid],x.sp);
  }
  const copyStake=s=>{try{navigator.clipboard&&navigator.clipboard.writeText(String(s)).catch(()=>{})}catch(e){}};
  const skipped=()=>S.myGone.filter(x=>!x[2]&&x[1]>Date.now()); // a third value marks what was logged: that never comes back by itself
  const oneEnd=(keys,logged)=>{S.myGone=[...S.myGone.filter(x=>x[1]>Date.now()),...keys.map(k=>[k,Date.parse(S.now.t),...(logged?[1]:[])])].slice(-300);S.now=null;oneTop='';kMemo=null;save();if(logged)tellSoon()};
  const bothKeys=k=>k[0]==='o'?[k]:k[0]==='n'?[k,'a'+k.slice(k.indexOf('|')+1),'v'+k.slice(k.indexOf('|')+1)]:['a'+k.slice(1),'v'+k.slice(1)];
  function oneAct(a,v,t,e){
    const n=S.now,l=n&&n.legs[n.i];
    if(a==='onego'){
      const x=n||oneNext(oneQueue()),stop_=m=>{e.preventDefault();say(m);draw()};if(!x){e.preventDefault();return draw()}
      if(performance.now()-oneAt<600){e.preventDefault();return say('That just changed. Check it, then tap again.')}
      if(Date.parse(x.t)<=now()){if(!n){ver++;return stop_('That game has started.')}}
      else if(!n&&!host.demo&&pro()&&ageOf(x)>ONE_OLD){stop_('Checking the price first.');x.mk==='players'?getPlayers(x.gids||[x.gid],x.sp):loadMine(true);return}
      // a bookie's own price for legs in one game can't be read, so that one starts empty and has to be typed
      const i=n?n.i:0;S.now={...JSON.parse(JSON.stringify(x)),solo:null,i,stage:'ask'};S.now.legs[i].ask=S.now.legs[i].s;if(x.w==='offer'&&x.same){S.now.legs[i].about=S.now.legs[i].p;S.now.legs[i].p=0}save();copyStake(x.legs[i].s);
      return void setTimeout(draw,t.tagName==='A'?400:0); // the link has to still be there for the browser to follow it
    }
    if(a==='onehorse')return void(host.race&&host.race(1));
    if(a==='oneskip'){const x=oneNext(oneQueue());if(!x)return;S.now={t:x.t};oneEnd([x.key]);draw();return say('Skipped.')}
    if(a==='onerace'){if(v==='back')S.bonNo={};else{const x=oneNext(oneQueue());if(!x||x.w!=='bonus')return;const live=new Set(bonuses().map(b=>b.id));S.bonNo={...Object.fromEntries(Object.entries(S.bonNo).filter(([k])=>live.has(k))),[x.bid]:1}}oneTop='';save();draw();return say(v==='back'?'Back in the list.':'Kept for a race.')}
    if(a==='oneup'){oneTop=oneHand=v;draw();window.scrollTo({top:0,behavior:'smooth'});return focusOn('.od-1go')}
    if(a==='onesolo'){const x=oneNext(oneQueue());if(!x||!x.solo)return draw();oneTop=oneHand=oneSolo=x.solo.key;draw();window.scrollTo({top:0,behavior:'smooth'});return say('One side only. This can lose, like any bet.')}
    if(a==='onecash'){S.lCash=S.lCash?0:1;save();return draw()}
    if(a==='oneok'){S.okDay=isoDay();save();return draw()}
    if(a==='oneundo'){const u=S.last;if(!u||doing)return;
      if(u.bonus&&!u.ok){doing='oneundo';t.disabled=true;return void Promise.resolve(host.bonusBack(u.ids)).catch(()=>false).then(k=>{doing='';if(k===false)return draw();if(S.last===u)u.ok=1;oneAct('oneundo','',t,e)})}
      if(!u.bonus&&host.unsave(u.ids)===false)return;if(u.oid){const o=S.offers.find(x=>x.id===u.oid);if(o)o.done=''}S.last=null;S.myGone=S.myGone.filter(x=>!u.keys.includes(x[0]));if(placed){placed=placed.filter(x=>!u.legs.includes(x.id));db.set('_placed',placed)}kMemo=null;save();draw();return say(u.bonus?'The bonus is back to unused in your tracker. If the bet is on at the bookie, it is still on.':'Taken out of your tracker. If it is on at the bookie, it is still on.')}
    if(a==='onesettle'){if(doing)return;const d=toSettle().map(b=>({id:b.id,result:RES[b.r.result],c:b.r.c}));doing='onesettle';t.disabled=true;return void Promise.resolve(host.settle(d)).catch(()=>false).then(k=>{doing='';kMemo=null;ver++;draw();if(k!==false)say(k+' result'+(k===1?'':'s')+' saved.')})}
    if(!n)return draw();
    if(a==='oneback'){n.stage='offer';if(!n.i)S.now=null;save();return draw()}
    if(a==='oneno'){if(n.i){n.stage='offer';n.legs[1].s=pairStake(n,n.legs[1].p);save();draw();return say('Your first side is still on. Get this one on, or pick another bookie.')}oneEnd([n.key]);draw();return say("Okay, it's not in your tracker.")}
    if(a==='oneleave'){const r=n.legs[0];S.last={ids:[r.saved],keys:bothKeys(n.key),legs:[r.id],t:`${stk(r.s)} at ${bookName(r.b)} is on by itself.`,at:now()};oneEnd(bothKeys(n.key),1);draw();return say('Left as one side. It can lose now, like any bet.')}
    if(a==='oneswap'){const f=findLeg(l.id),p=f&&f.side.prices[v];if(!p)return draw();const ac=accts(v)[0];Object.assign(l,{b:v,p:p.p,s:pairStake(n,p.p),acc:ac?ac.id:'',cut:0});save();return draw()}
    if(a==='onelog'){
      if(!(l.p>1)||!(l.s>0))return say('Type the odds and stake on your bet.');
      if(n.w==='offer'){
        const id=host.save({acc:l.acc,book:l.b,promo:l.promo,odds:r2(l.p),stake:r2(l.s),note:HITK[n.kind]+': '+l.n,ref:{e:n.gid,m:l.parts[0].ref.market,l:l.parts[0].ref.label,n:l.parts[0].ref.line,s:n.t,b:l.b,k:'multi',w:'offer',x:l.n,off:n.kind,legs:l.parts.map(y=>({e:y.e,m:y.ref.market,l:y.ref.label,n:y.ref.line,s:y.s}))}});
        if(!id)return;const o=S.offers.find(x=>x.id===n.oid);if(o)o.done=n.day;
        S.last={ids:[id],keys:[n.key],legs:[],oid:n.oid,t:`${HITK[n.kind]} logged at ${bookName(l.b)}.`,at:now()};oneEnd([n.key],1);draw();return window.scrollTo(0,0);
      }
      const arb=n.w==='arbs',bon=n.w==='bonus',o=arb?n.legs[1-n.i]:null;let fair=l.fair,note;
      // an arb's fair price is set so the two sides' EV adds up to the money it locks in
      if(arb){const w0=n.profit||0;if(!n.i)fair=l.p/(1+w0);else{const g=oneGain(n,1,l.p,l.s)-w0*o.s;fair=l.p/Math.max(.05,1+g/l.s)}fair=Math.max(1.01,fair);note=l.n+' ('+l.v.split(',')[0]+') · arb, other side '+bookName(o.b)+' '+o.p.toFixed(2)}
      else note=l.n+' ('+l.v.split(',')[0]+') · fair '+fair.toFixed(2);
      const ref_={e:n.gid,m:l.ref.market,l:l.ref.label,n:l.ref.line,s:n.t,b:l.b,k:n.mk,w:n.w,x:l.n};
      // a bonus is already in the tracker, so the other devices are checked first and it takes a moment
      if(bon&&!n.done){if(doing)return;doing='onelog';t.disabled=true;
        return void Promise.resolve(host.bonusUse({id:n.bid,odds:r2(l.p),fair:r2(fair),ref:ref_})).catch(()=>null).then(id=>{doing='';if(!id||S.now!==n)return draw();n.done=id;oneAct('onelog','',t,e)})}
      const id=bon?n.done:host.save({acc:l.acc,book:l.b,odds:r2(l.p),stake:r2(l.s),fair:arb?Math.round(fair*1000)/1000:r2(fair),note,ref:{...ref_,...(l.cut&&l.s<l.ask?{cut:1}:{})}});
      if(!id)return; // the tracker has said why, and the bet stays here
      l.saved=id;const f=findLeg(l.id);if(f&&!arb)recordBet(f,l.b,l.p,bon?0:l.s);
      if(arb&&!n.i){const s=n.legs[1],c=legNow(s);if(c)s.p=c.p;s.s=pairStake(n,s.p);s.least=Math.ceil(100/(1-1/l.p)+1e-6)/100;n.i=1;n.stage='offer';save();draw();window.scrollTo(0,0);return say('Side 1 logged. Now the other side.')}
      const keys=bothKeys(n.key),g=arb?oneGain(n,1,l.p,l.s):0;S.last={ids:n.legs.map(x=>x.saved).filter(Boolean),keys,...(bon?{bonus:1}:{}),legs:n.legs.map(x=>x.id),t:bon?`${stk(l.s)} bonus used at ${bookName(l.b)}.`:arb?`Arb logged, ${cash(g)} whoever wins.`:`Logged ${stk(l.s)} at ${bookName(l.b)}.`,at:now()};
      oneEnd(keys,1);draw();return window.scrollTo(0,0);
    }
  }
  function oneType(d,t){const n=S.now;if(!n)return;const l=n.legs[n.i];
    if(d==='acc'){l.acc=t.value;return save()}if(d==='cut'){l.cut=t.checked?1:0;return save()}
    l[d]=parseFloat(t.value)||0;
    if(d==='p'&&n.i===1&&!l.own&&l.p>1){l.s=pairStake(n,l.p);l.ask=l.s;const x=box.querySelector('[data-one=s]');if(x)x.value=l.s}
    if(d==='s')l.own=1;
    const q=box.querySelector('#od-1note'),c=box.querySelector('#od-1cut');if(q)q.innerHTML=oneNote();if(c){const less=n.w!=='offer'&&l.s>0&&l.s<l.ask*.9;c.hidden=!less;if(!less){l.cut=0;c.querySelector('input').checked=false}}save()}
  function getWatch(){if(getWatch.on||!host.feed)return;getWatch.on=true;host.feed({watch:{get:true}}).then(v=>{watch=v&&v.watch||{};
    if(watch.set&&!S.mySet){S.my={...MY,...Object.fromEntries(Object.keys(MY).filter(k=>watch[k]!=null).map(k=>[k,watch[k]]))};if(watch.kelly){S.kFrac=watch.kelly.frac;S.kCap=watch.kelly.cap}S.mySet=1;save();if(detail&&detail.kind==='usual')loadMine()}else tellBank();soft()}).catch(()=>{}).finally(()=>{getWatch.on=false})}
  // reads each of the chosen sports that isn't fresh, one at a time, and stops at the credit limit like everything else
  async function loadMine(hand){
    const extra=oneOn()?hitSports():[];
    if(myBusy||scan||host.fixed)return;myErr='';
    const stale_=v=>{const h=pulled[v];return!h||Date.now()-h.t>=(hand?.5:pro()?2:REUSE_MIN)*60000};
    const want_=[...new Set([...extra,...S.my.sports])];
    try{for(const[n_,v]of want_.entries()){
      if(!pulled[v]){const s=await db.get(v);if(s&&s.d&&Date.now()-s.t<KEEP_MIN*60000&&!pulled[v]){pulled[v]={d:s.d,t:s.t,props:s.props||{},halves:s.halves||{}};relink(v)}}
      const had=pulled[v];
      if(!had||Date.now()-had.t>=(hand?.5:pro()?2:REUSE_MIN)*60000){if(!hand&&!pro())continue; // on the free plan only a press spends credits
        myBusy=mySport(v);soft();if(!await enough()){myErr=lowMsg();break}
        const p=loadOne(v);warm(want_.slice(n_+1).filter(stale_).slice(0,2));try{take(v,await p)}catch(e){myErr=(e&&e.message)||'Could not get odds. Try again.';continue}}
      if((S.my.kinds.includes('players')||extra.includes(v))&&HAS_PLAYERS.has(v)&&pulled[v]&&(hand||pro())){
        const need=wantPl(pulled[v],S.my.hours,pro()?AHEAD_N:4,hand).filter(g=>g.need_).map(g=>g.id);
        if(need.length){myBusy=mySport(v)+' players';const was=err;await getPlayers(need,v);if(err){myErr=err;err=was}}}
    }}finally{myBusy='';ver++;soft()}
  }
  const sendRules=on=>({watch:{save:{...S.my,on,kelly:kellyOn()?{bank:Math.round(bank()),frac:frac(),cap:+S.kCap,open:Math.round(host.open?host.open():0)}:null,minMoney:+S.minMoney||0,weights:weights(),books:myBooks(),have:[...betOn()].slice(-100)}}});
  // the messages are worked out on the server, so it gets the bank again when it has moved
  function tellBank(){if(!watch||!watch.on||!host.feed||host.demo)return;const a=watch.kelly,n_=sendRules(true).watch.save,b=n_.kelly,more=n_.have.some(x=>!(watch.have||[]).includes(x)),far=(x,y)=>Math.abs(x-y)>Math.max(20,b.bank*.01);
    if(more||!a!==!b||a&&b&&(a.frac!==b.frac||a.cap!==b.cap||far(a.bank,b.bank)||far(a.open,b.open)))host.feed(sendRules(true)).then(takeWatch).catch(()=>{})}
  let telling=0;const tellSoon=()=>{clearTimeout(telling);telling=setTimeout(tellBank,1500)};
  const takeWatch=d=>{watch={...(watch||{}),...(d&&d.watch||{})}};

  // ── My list ── Bets picked out to place, grouped by bookie, with the price checked again each time it is drawn.
  const listLeft=()=>{const l=S.list.flatMap(x=>x.legs).filter(x=>!x.ok);return{n:l.length,sum:l.reduce((a,x)=>a+x.s,0),books:new Set(l.map(x=>x.b)).size}};
  const legOf=(c,ln,i,b,p,stake)=>({id:legId(c.g,c.mk,ln,ln.sides[i],c.stat,c.player),b,p,s:Math.round(stake*100)/100,n:nameOf({...c,ln,side:ln.sides[i]}),v:vs(c)+', '+short(c.g.start),ok:0});
  const flat=(g,p,prob,rough,thin,far)=>prob&&!rough&&kellyOn()?Math.max(5,kelly(p,1/prob,g,thin,far)):Math.round(bud()/10);
  // one list entry from a card
  function entry(k,c,T){
    const x={key:hideKey(k,c),w:k,t:Date.parse(c.g.start)};
    if(k==='arbs'){const r=roundPair(c,T);return{...x,e:r.win,legs:c.legs.map((l,i)=>legOf(c,l.ln,l.i,l.b,l.p,r.st[i]))}}
    if(k==='lines'){const{d}=c,st=c.prob?Math.min(flat(c.g.id,d.p,c.prob),T||1e9):Math.round(bud()/10);return{...x,e:c.e?c.e*st:0,legs:[legOf({...c.x,g:c.g},d.ln,d.i,d.b,d.p,st)]}}
    const st=Math.min(flat(c.g.id,c.p,c.prob,c.odd,c.thin,c.far),T||1e9);return{...x,e:c.e*st,legs:[legOf(c,c.ln,c.ln.sides.indexOf(c.side),c.book,c.p,st)]};
  }
  // what the tracker's Balances tab says is at each bookie, only ever read. null = no account there
  const bud=()=>S.lBud||Math.max(200,Math.floor(bank()*.2/50)*50);
  const funds=()=>host.money?host.money():[],moneyAt=b=>{const a=funds().filter(x=>sameBook(x.name,b));return a.length?Math.max(0,a.reduce((t,x)=>t+(+x.bal||0),0)):null},hasFunds=()=>funds().some(x=>x.bal>0);
  const setList=l=>{S.list=l.filter(x=>x.t>Date.now()-12*3600000||host.demo).slice(0,60);save()};
  // fills the money left with the best bets that don't lean on the same thing
  function fillList(){
    const was=S.book;let pool_;if(host.bookies().length)S.book=S.lBook;try{pool_=gather()}finally{S.book=was}let room=bud()-S.list.reduce((a,x)=>a+x.legs.reduce((b,l)=>b+l.s,0),0),n=0,put=0;const add=[],open=S.list.filter(x=>x.legs.some(l=>!l.ok)),per={},used=new Set();
    const thing=(g,mk,pl)=>g.id+'|'+(pl||mk),note=(gid,th)=>{per[gid]=(per[gid]||0)+1;used.add(th)};
    for(const x of S.list){const[g,mk,,pl]=x.legs[0].id.split('|');note(g,g+'|'+(pl||mk))}
    kMemo=null;const kOn_=kellyOn(),base=kNow(),perV={};let mine_=0;
    const soonest=now()+5*60000,fits=c=>Date.parse(c.g.start)>soonest&&!used.has(thing(c.g,c.mk,c.player))&&(per[c.g.id]||0)<2&&open.length+add.length<20;
    const cash_={},only=S.lCash&&hasFunds(),has=b=>{if(!only)return 1e9;if(cash_[b]==null)cash_[b]=(moneyAt(b)||0)-S.list.flatMap(x=>x.legs).filter(l=>l.b===b&&!l.ok).reduce((a,l)=>a+l.s,0);return cash_[b]};
    const take_=(k,c,T)=>{if(only){T=k==='arbs'?Math.min(T,...c.legs.map(l=>has(l.b)/l.share*.99)):Math.min(T,Math.floor(has(c.book)));if(T<(k==='arbs'?20:5))return}
      const e=entry(k,c,T),m=e.legs.reduce((a,l)=>a+l.s,0);if(m>room+.005||e.legs.some(l=>l.s>has(l.b)+.01))return;if(only)for(const l of e.legs)cash_[l.b]-=l.s;add.push(e);room-=m;put+=m;n+=e.legs.length;if(k!=='arbs'){mine_+=m;perV[c.g.id]=(perV[c.g.id]||0)+m}note(c.g.id,thing(c.g,c.mk,c.player))};
    if(S.lMix!=='value'){const keep_=S.lMix==='both'?room/2:0,half=S.lMix==='both'?room/2:room;for(const c of pool_.arbs){const T=Math.max(20,Math.min(arbWant(),half));if(c.profit>=.003&&c.profit<=.08&&fits(c)&&room-keep_>=T-.5)take_('arbs',c,T)}}
    if(S.lMix!=='arbs')for(const c of pool_.value.filter(x=>!x.odd&&x.e<=TOO_GOOD&&x.p>=1.3).sort((a,b)=>rank(b)*(b.agree.length>1?1.4:1)-rank(a)*(a.agree.length>1?1.4:1)))if(room>=5&&fits(c)&&(!kOn_||(kMemo={...base,open:base.open+mine_,per:{...base.per,[c.g.id]:(base.per[c.g.id]||0)+(perV[c.g.id]||0)}},kelly(c.p,1/c.prob,c.g.id,c.thin,c.far))))take_('value',c,kOn_?1e9:Math.max(5,Math.floor(Math.min(room,Math.max(bud()/5,5))))); // on Kelly the stake is never cut to suit the money left: a bet that doesn't fit is skipped
    kMemo=null;setList([...S.list,...add]);draw();say(n?`Added ${n} bet${n===1?'':'s'}, ${cash(put).replace('.00','')} in total.`:room<5?'That money is already on your list. Raise the amount for more.':S.lMix==='arbs'&&!pool_.arbs.some(c=>c.profit>=.003)?'No arbs worth doing between '+(S.lBook&&host.bookies().length?'your':'these')+' bookies right now.':only?'Nothing else fits the money in your accounts.':'Nothing else good enough fits. Try more money or looser filters.');again('lfill');
  }
  // what has happened to a saved price since
  function priceNow(x,l){
    if(l.ok)return'';if(x.t<=now())return'<span class="od-tag w">Started</span>';
    const f=findLeg(l.id);if(!f)return data?'<span class="od-tag">Price not loaded</span>':'';const q=f.side.prices[l.b];
    if(!q||stale(q,f.at))return'<span class="od-tag w">Not on offer now</span>';
    if(Math.abs(q.p-l.p)<.005)return'<span class="od-tag g">Still there</span>';
    return q.p>l.p?`<span class="od-tag g">Up to ${q.p.toFixed(2)}</span>`:`<span class="od-tag w">Down to ${q.p.toFixed(2)}${x.w!=='arbs'&&f.prob&&q.p*f.prob<=1?', skip it':', check it'}</span>`;
  }
  function listPage(){
    // one logged from Bet now since it was put here is done
    for(const x of S.list)for(const l of x.legs)if(!l.ok&&riders().some(y=>y.ref&&!y.ref.legs&&y.st>0&&y.ref.e===l.id.split('|')[0]&&y.ref.x===l.n&&y.ref.b===l.b)){l.ok=1;kMemo=null}
    const L=S.list,t=listLeft(),arbs=L.filter(x=>x.w==='arbs'),one=L.filter(x=>x.w!=='arbs'),sum=(l,f)=>l.reduce((a,x)=>a+f(x),0),by={};
    for(const x of one)(by[x.legs[0].b]=by[x.legs[0].b]||[]).push(x);
    const need={};for(const x of L)for(const l of x.legs)if(!l.ok)need[l.b]=(need[l.b]||0)+l.s;
    const row=(x,l,i)=>`<div class="od-do${l.ok?' done':''}"><button type="button" class="od-check" data-act="ldone" data-v="${esc(x.key)}" data-i="${i}" aria-pressed="${!!l.ok}" aria-label="Placed: ${esc(l.n)}"><i>${ic('tick')}</i></button><div><b>${esc(l.n)}</b><small>${x.w==='arbs'?esc(bookName(l.b)):esc(l.v)}</small></div><div class="amt"><strong>${stk(l.s)}</strong><small>at ${l.p.toFixed(2)}</small></div>${l.ok?'':`<div class="od-la">${priceNow(x,l)}${x.t>now()?goSmall(l.b,((findLeg(l.id)||{side:{prices:{}}}).side.prices)[l.b]):''}<button type="button" class="od-link" data-act="llog" data-v="${esc(x.key)}" data-i="${i}">Log</button>${x.w==='arbs'?'':`<button type="button" class="od-link" data-act="ldrop" data-v="${esc(x.key)}">Remove</button>`}</div>`}</div>`;
    const nums=L.length?`<div class="od-card od-hero" style="--glow:var(--up)"><div class="od-val"><small>${t.n?'Left to place':'Done'}</small><span class="od-big">${t.n?stk(t.sum):'All placed'}</span><small>${t.n?`${t.n} bet${t.n===1?'':'s'} at ${t.books} bookie${t.books===1?'':'s'}`:'Nice work.'}</small></div><div class="od-nums" style="margin:0">${arbs.length?`<div><b class="g">${cash(sum(arbs,x=>x.e))}</b><small>whoever wins, from arbs</small></div>`:''}${one.length?`<div><b>${cash(sum(one,x=>x.e)/2)}</b><small>likely profit on average${arbs.length?' from the rest':''}, counting half the edge</small></div>`:''}</div></div>`:'';
    const wrap_=x=>L.length?`<details class="od-card od-top2" data-open3${openTop?' open':''}><summary>Add more bets</summary><div class="od-form">${x}</div></details>`:`<div class="od-card od-form"><b style="font-size:16px;margin-bottom:-10px">Fill it for me</b>${x}</div>`;
    const form=wrap_(`<div><p class="od-mut">Takes the best bets that fit your filters, never more than 2 from a game.</p></div><label class="od-fl">Money to bet today ($)<input type="number" inputmode="decimal" data-s="lBud" value="${bud()}" min="10" step="10"></label>${host.bookies().length?`<label class="od-fl">Bookies<select data-s="lBook"><option value="mine"${S.lBook==='mine'?' selected':''}>Only mine</option><option value=""${S.lBook?'':' selected'}>All bookies</option></select></label>`:''}<div class="od-fl"><span>What to put in</span><div class="od-seg" role="group" aria-label="What to put in">${[['both','Both'],['arbs','Arbs only'],['value','Value bets']].map(([v,n])=>`<button type="button" data-act="set" data-k="lMix" data-v="${v}" aria-pressed="${S.lMix===v}">${n}</button>`).join('')}</div></div>${hasFunds()?`<label class="od-set" style="padding:0;border:0"><span>Only use money already there<small>From your Balances tab, so nothing needs a deposit.</small></span><input type="checkbox" data-chk="lCash"${S.lCash?' checked':''}></label>`:''}<button type="button" class="od-btn ${L.length?'':'main'}" data-act="lfill">${L.length?'Add them':'Fill my list'}</button>`);
    const money=Object.entries(need).sort((a,b)=>b[1]-a[1]);
    return back()+`<h2 class="od-title" tabindex="-1">My list</h2><p class="od-sub">${L.length?'Tick each bet as you place it. Prices are checked again here.':'Pick bets with Save, or let it choose.'}</p><div class="od-split"><div class="od-stick" style="display:grid;gap:14px">${nums}${form}</div><div>
      ${money.length?`<h3 class="od-h"><span>Money you need</span></h3><div class="od-money">${money.map(([b,v])=>`<span>${tile(b)}<span><small>${esc(bookName(b))}</small><b>${stk(v)}</b>${(h=>h==null||!hasFunds()?'':h+.01<v?`<small class="od-short">only $${Math.floor(h)}</small>`:'<small>covered</small>')(moneyAt(b))}</span></span>`).join('')}</div>`:''}
      ${arbs.length?`<h3 class="od-h"><span>Place both sides together</span></h3><div class="od-list">${arbs.map(x=>`<article class="od-card"><div class="od-bh"><small class="od-mut">${esc(x.legs[0].v)}</small><span class="g" style="color:var(--up)">makes ${cash(x.e)}</span></div>${x.legs.map((l,i)=>row(x,l,i)).join('')}${x.legs.every(l=>!l.ok)?`<button type="button" class="od-link" data-act="ldrop" data-v="${esc(x.key)}">Remove both</button>`:x.legs.some(l=>!l.ok)?alert('One side is on. Place the other one now.'):''}</article>`).join('')}</div>`:''}
      ${Object.keys(by).length?`<h3 class="od-h"><span>One bookie at a time</span></h3><p class="od-mut" style="margin:-4px 2px 12px">Any one of these can lose. Only arbs are locked in.</p><div class="od-list">${Object.entries(by).sort((a,b)=>b[1].length-a[1].length).map(([b,l])=>`<article class="od-card"><div class="od-bh">${tile(b)}<b>${esc(bookName(b))}</b><span>${stk(sum(l,x=>x.legs[0].s))}</span></div>${l.map(x=>row(x,x.legs[0],0)).join('')}</article>`).join('')}</div>`:''}
      ${L.length?`<div class="od-btns two" style="margin-top:16px"><button type="button" class="od-btn" data-act="lclear" data-v="done"${L.some(x=>x.legs.every(l=>l.ok))?'':' disabled'}>Clear placed</button><button type="button" class="od-btn" data-act="lclear" data-v="">Clear all</button></div><p class="od-foot">A tick only marks it here. Press Log to put a bet in your tracker.</p>`:empty('Nothing on it yet','Fill it on the form, or press Save on any bet.')}</div></div>`;
  }

  // ── Promos ── Turn an offer into cash whichever side wins.
  const PT={bonus:['Bonus bet',"A bonus bet, where the stake doesn't come back."],lossback:['Bonus back','Your stake back as a bonus bet if the bet loses.'],boost:['Boost','Your winnings go up by a set percentage.'],turn:['Turnover','A deposit offer that has to be bet through.']};
  const pc=()=>({worth:S.f.worth/100,boost:S.pBoost/100});
  const words=(k,amt)=>S.pT==='bonus'?[(k*100).toFixed(0)+'%','Keep '+cash(k*amt)+' of '+cash(amt).replace('.00','')]:k>=0?[cash(k*amt),S.pT==='lossback'?'ahead, once any bonus is used':'made, whoever wins']:[cash(k*amt),S.pT==='turn'?'to bet '+cash(amt).replace('.00','')+' through':'lost, whoever wins'];
  function promosRes(){
    if(!scopes().length)return waiting();
    const end=now()+S.pHrs*3600000,mad=c=>1/(1/c.pa+1/c.pb)-1>.06,heavy=c=>c.hedge>5,at_=b=>S.pBook==='mine'?mine(b)&&!S.off.includes(b):b===S.pBook,amt=S.pAmt,its=items().filter(x=>Date.parse(x.g.start)<=end),look_=ok=>findPromo(its,{type:S.pT,at:at_,with:b=>!S.off.includes(b)&&(!S.pMine||mine(b)),lo:Math.max(1.01,S.pLo),hi:20,...pc(),most:S.pMost/(S.pAmt||1),ok});let list=look_((b,x)=>realAge(x)<=STALE_MIN),dated=false;
    if(!list.length){list=look_((b,x)=>realAge(x)<=(at_(b)?OLD_OK:STALE_MIN));dated=!!list.length}
    const was_=c=>{const x=c.ln.sides[c.i].prices[c.a];return x?realAge(x):0};
    if(!list.length)return empty('No pair fits',`Try ${S.pHrs<72?'a longer time, ':''}lower odds${S.pMine?', or any bookie on the other side':''}${S.pMost?', or more of your own cash':''}.`);
    list.sort((a,b)=>mad(a)-mad(b)||heavy(a)-heavy(b)||b.keep-a.keep);say2(list.length+' pairs, best '+words(list[0].keep,amt)[1]);
    const card=c=>{const h=Math.round(c.hedge*amt),{win,lose}=promoLegs(S.pT,c.pa,pc()),left_=x=>Math.min(win*amt-x,x*(c.pb-1)+lose*amt),put=amt>=20&&c.keep*amt-left_(h)<1?h:r2(c.hedge*amt),[v,t]=words(left_(put)/amt,amt),
      nm=i=>nameOf({...c,side:c.ln.sides[i]});
      return`<article class="od-card"><div class="od-top"><div class="od-val"><span class="od-big ${c.keep>0?'g':''}">${v}</span><small>${t}</small></div><small class="od-mut" style="text-align:right">${esc(nick(c.g.away,c.g.sport)+' at '+nick(c.g.home,c.g.sport))}<br>${short(c.g.start)}</small></div>
        <div class="od-pair">${[[c.a,c.i,c.pa,amt,S.pT==='bonus'?'Bonus bet':'Your promo bet'],[c.b,1-c.i,c.pb,put,'Your own cash']].map(([b,i,p,m,w])=>`<div>${tile(b)}<span><small>${w} at ${esc(bookName(b))}</small><b>${esc(nm(i))}</b>${goSmall(b,c.ln.sides[i].prices[b])}</span><span><strong>${stk(m)}</strong><small>at ${p.toFixed(2)}</small></span></div>`).join('')}</div>
        ${S.pT==='lossback'?`<p class="od-mut" style="margin-top:10px">Promo bet wins: ${cash(win*amt-put)} up. Loses: ${cash(put*(c.pb-1)-amt)} for now, plus a ${stk(amt)} bonus bet worth about ${stk(amt*pc().worth)}.</p>`:''}
        ${mad(c)||heavy(c)?`<div class="od-tags" style="margin-top:10px">${mad(c)?`<span class="od-tag w">${ic('warn')}Too good? Check both prices</span>`:''}${heavy(c)?`<span class="od-tag w">Ties up ${stk(put)} of your own cash</span>`:''}</div>`:''}
        <div class="od-btns two" style="margin-top:12px"><button type="button" class="od-btn" data-act="plog" data-b="${esc(c.a)}" data-o="${c.pa.toFixed(2)}" data-s_="${amt}" data-n="${esc(nm(c.i)+' ('+vs(c)+') · other side '+stk(put)+' at '+bookName(c.b)+' '+c.pb.toFixed(2))}">${S.pT==='bonus'?'Use bonus':'Log promo bet'}</button><button type="button" class="od-btn" data-act="plog" data-x="1" data-b="${esc(c.b)}" data-o="${c.pb.toFixed(2)}" data-s_="${put}" data-n="${esc(nm(1-c.i)+' ('+vs(c)+') · other side of a '+bookName(c.a)+' promo')}">Log other side</button></div><div class="od-cf"><button type="button" class="od-link" style="margin:0" data-act="cell" data-m="${c.mk}" data-k="${keyOf(c)}" data-v="${c.ln.line==null?'':c.ln.line}">Every bookie</button></div></article>`};
    return(dated?alert(`${esc(bookName(list[0].a))}'s prices are ${mins(was_(list[0]))} old, so check each one there first.`):'')+`<h2 class="od-h"><span>${S.pT==='turn'?'Cheapest ways to bet it through':'Keeps the most, whoever wins'}</span><small>${list.length} checked</small></h2><p class="od-mut" style="margin:-4px 2px 12px">Place both bets now, then log both. ${S.pT==='lossback'?'If a bonus bet comes back, use it under Bonus bet.':S.pT==='turn'?'Whoever wins, the cost is about the same.':'Whoever wins, you end up about the same.'}</p><div class="od-list wide">${list.slice(0,all?60:8).map(card).join('')}</div>${list.length>8?`<button type="button" class="od-btn" style="margin-top:12px" data-act="all">${all?'Show fewer':'Show more'}</button>`:''}<p class="od-foot">Check both prices before you place either one, and read the offer's rules: some bookies leave certain bets out.</p>`;
  }
  let openBf=false,pMore=false;
  const layText=()=>{const c=S.cCom/100;if(!(S.cBack>1&&S.cLay>1&&S.cLay>c))return'Type both prices.';const h=hedgeLay(S.pT,S.cBack,S.cLay,c,pc()),[v,t]=words(h.keep,S.pAmt);return`<b class="od-big ${h.keep>0?'g':''}" style="font-size:20px">${v}</b><p class="od-mut">${t}. Lay ${stk(h.hedge*S.pAmt)}, and have ${stk(Math.ceil(h.risk*S.pAmt*100-1e-6)/100)} at Betfair to cover it.</p>`};
  function promosPage(){
    if(!PT[S.pT])S.pT='bonus';if(S.pBook==='mine'&&!host.bookies().length)S.pBook='bet365';
    const num=(k,l,step)=>`<label class="od-fl">${l}<input type="number" inputmode="decimal" data-s="${k}" value="${S[k]}" step="${step}" min="0"></label>`;
    return`<div class="od-promos"><div class="od-card od-form pf"><div class="od-fl"><span>What have you got?</span><div class="od-seg" role="group" aria-label="Kind of promo">${Object.entries(PT).map(([k,v])=>`<button type="button" data-act="set" data-k="pT" data-v="${k}" aria-pressed="${S.pT===k}">${v[0]}</button>`).join('')}</div><p class="od-mut">${PT[S.pT][1]}</p></div>
      <div class="od-grid"><label class="od-fl">Bookie it's at<select data-s="pBook">${host.bookies().length?`<option value="mine"${S.pBook==='mine'?' selected':''}>Any of mine</option>`:''}${bookOpts(S.pBook)}</select></label>${num('pAmt','Amount ($)',5)}</div>
      <button type="button" class="od-link od-pm" data-act="pmore" aria-expanded="${pMore}">${pMore?'Fewer options':`Next ${S.pHrs>24?S.pHrs/24+' days':S.pHrs+' hours'}, odds ${S.pLo} or more, ${S.pMine?'my bookies':'any bookie'}${S.pT==='boost'?', '+S.pBoost+'% boost':''}. Change`}</button><div class="od-grid od-pf2${pMore?'':' shut'}"><label class="od-fl">Starts in the next<select data-s="pHrs">${[[6,'6 hours'],[12,'12 hours'],[24,'24 hours'],[72,'3 days']].map(([v,t])=>`<option value="${v}"${S.pHrs===v?' selected':''}>${t}</option>`).join('')}</select></label><label class="od-fl">Most of my cash ($)<input type="number" inputmode="decimal" data-s="pMost" value="${S.pMost||''}" placeholder="Any" min="0" step="10"></label></div><div class="od-grid od-pf2${pMore?'':' shut'}">${num('pLo','Lowest odds',.1)}${S.pT==='boost'?num('pBoost','Boost (%)',5):`<label class="od-fl">Other side at<select data-s="pMine"><option value="0">Any bookie</option><option value="1"${S.pMine?' selected':''}>Only mine</option></select></label>`}</div>
      ${S.pT==='lossback'?`<p class="od-mut">Counts each $1 of bonus as ${S.f.worth}c.</p>`:''}<button type="button" class="od-btn od-pf2${pMore?'':' shut'}" data-act="tomulti">${S.pT==='turn'?'Build a multi instead':'Use it on a multi instead'}</button></div>
      <details class="od-card bf" data-open${openBf?' open':''}><summary style="cursor:pointer;min-height:28px;font-size:15px;font-weight:700">Check it against Betfair</summary><p class="od-mut" style="margin:6px 0 12px">The feed has no Betfair prices, and a lay there often keeps more. Type what you see.</p><div class="od-grid" style="grid-template-columns:1fr 1fr 1fr">${num('cBack','Back odds',.1)}${num('cLay','Lay odds',.1)}${num('cCom','Fee (%)',1)}</div><div id="od-calc" style="margin-top:12px">${layText()}</div></details><div id="od-res">${promosRes()}</div></div>`;
  }

  // Dabble's stat names against ours
  const pickStat=t=>{const n=String(t||'').toLowerCase().replace(/[^a-z0-9+ ]/g,' ').replace(/\s+/g,' ').trim();
    return{'points':'player_points','rebounds':'player_rebounds','total rebounds':'player_rebounds','assists':'player_assists','threes':'player_made_threes','threes made':'player_made_threes','made threes':'player_made_threes','3 pointers':'player_made_threes','3 pointers made':'player_made_threes','three pointers':'player_made_threes','three pointers made':'player_made_threes','points + rebounds + assists':'player_points_rebounds_assists','pts + reb + ast':'player_points_rebounds_assists','pra':'player_points_rebounds_assists','points + assists':'player_points_assists','points + rebounds':'player_points_rebounds','rebounds + assists':'player_rebounds_assists','steals':'player_steals','blocks':'player_blocks','passing yards':'player_passing_yards','rushing yards':'player_rushing_yards','receiving yards':'player_receiving_yards','receptions':'player_receptions','passing touchdowns':'player_passing_touchdowns','touchdowns':'player_touchdowns','shots on goal':'player_shots_on_goal','goals':'player_goals'}[n]||''};
  const plainName=n=>String(n||'').normalize('NFD').replace(/[^a-zA-Z ]/g,'').toLowerCase().trim();
  function pickLegs(){
    const out=[];let miss=0;
    if(picks)for(const x of picks.list){
      const at_=whereIs(x.event_id);if(!at_||!wide()&&at_.sport!==S.sport||Date.parse(at_.g.start)<=now())continue;
      const g=at_.g,p=at_.p,st=pickStat(x.stat),who=p&&p.d&&p.d[st]&&Object.keys(p.d[st]).find(n=>plainName(n)===plainName(x.player)),ln=who&&p.d[st][who].find(l=>l.line===+x.line);
      if(!ln){miss++;continue}
      for(const sd of x.sides||[]){const want=/over|more|higher/i.test(sd.label)?'Over':/under|less|lower/i.test(sd.label)?'Under':'',i=ln.sides.findIndex(y=>y.name===want);if(i<0)continue;
        const f=fairOf(ln,i,fo(),p.at),k=+sd.payout_factor>0?+sd.payout_factor:1;if(f)out.push({g,mk:'players',stat:st,player:who,ln,side:ln.sides[i],prob:f.p,rough:f.rough,factor:k,score:f.p*k*PICK_LEG-1,type:sd.type})}
    }
    return{legs:out.sort((a,b)=>b.score-a.score),miss};
  }
  async function getPicks(){
    if(doing)return;doing='picks';soft();
    const want=wide()?sports.map(x=>x[0]).filter(v=>HAS_PLAYERS.has(v)&&pulled[v]&&pulled[v].d.events.length):[S.sport],list=[];let ok=0;
    for(const v of want)try{const d=await host.feed({pickem:v});list.push(...(d.lines||[]));ok++;if(d.credits_left!=null)left=d.credits_left}catch(e){say((e&&e.message)||'That did not work. Try again.');break}
    if(ok)picks={list,t:Date.now()};ver++;doing='';soft();
  }
  const getBoosts=()=>act1('boosts',{promos:true},async d=>{boosts={list:d.promos||[],t:Date.now()};ver++;if(d.credits_left!=null)left=d.credits_left});
  function closingRes(){
    if(!placed){db.get('_placed').then(v=>{placed=Array.isArray(v)?v:[];soft()});return bones()}
    if(!placed.length)return empty('No bets to check yet','Single bets you send to the log from this tab show up here. After the game starts you can see if you beat the closing price.');
    const begun=placed.filter(b=>Date.parse(b.start)<=now()),due=[...new Set(begun.filter(b=>b.clv===undefined).map(b=>b.eid))],done=begun.filter(b=>typeof b.clv==='number'),avg=done.length?done.reduce((a,b)=>a+b.clv,0)/done.length:0;
    return(due.length?`<div class="od-card od-cta row"><div><b>${due.length} game${due.length===1?'':'s'} to check</b><p class="od-mut" style="margin-top:3px">About ${due.length} credit${due.length===1?'':'s'}.</p></div><button type="button" class="od-btn main" data-act="closing"${doing?' disabled':''}>${doing==='closing'?'Checking…':'Check'}</button></div>`:'')+
      (done.length?`<div class="od-card od-hero" style="margin-bottom:12px;--glow:${avg>0?'var(--up)':'var(--tx5)'}"><div class="od-val"><small>Average against the closing price</small><span class="od-big ${avg>0?'g':''}">${pct(avg)}</span><small>${done.filter(b=>b.clv>0).length} of ${done.length} bets beat it${done.length<50?'. Too few to judge yet':''}</small></div></div>`:'')+
      `<div class="od-card od-rows">${placed.slice(0,60).map(b=>`<div class="od-r">${tile(b.book)}<span>${esc(b.name)}<small>${(+b.odds).toFixed(2)}, ${short(b.start)}</small></span><span class="od-num ${b.clv>0?'best':''}">${typeof b.clv==='number'?pct(b.clv):b.clv===null?'No price':Date.parse(b.start)>now()?'Not started':'-'}</span></div>`).join('')}</div><p class="od-foot">Kept on this device only. It lists bets you sent to the log form, even if you didn't save them.</p>`;
  }
  async function checkClosing(){
    const due=[...new Set(placed.filter(b=>b.clv===undefined&&Date.parse(b.start)<=now()).map(b=>b.eid))].slice(0,10);
    let missed='';
    for(const eid of due){
      const bets=placed.filter(b=>b.eid===eid&&b.clv===undefined);let d;
      try{d=await host.feed({closing:{event:eid,sport:bets[0].sport,markets:[...new Set(bets.flatMap(b=>b.keys))]}})}catch(e){missed=(e&&e.message)||'Try again later.';continue} // a postponed game must not hold up the rest
      if(d.credits_left!=null)left=d.credits_left;
      const o=api.oddsFromArbifold(d),e=o.events[0];
      for(const b of bets){const[,mk,st,player,line,name]=b.id.split('|'),ls_=e&&(mk==='players'?(e.players[st]||{})[player]:mk==='more'?e.more[st]:e.markets[mk]),ln=(ls_||[]).find(l=>String(l.line==null?'':l.line)===line),i=ln?ln.sides.findIndex(x=>x.name===name):-1;
        // closing prices all stopped at the start, so how old they are doesn't matter here
        const f=i<0?null:fairOf(ln,i,{...fo(),raw:1},null);b.clv=f?ev(b.odds,f.p):null}
      db.set('_placed',placed);
    }
    if(missed)say('Could not check every game. '+missed);
  }
  // ── Plan ── What a month could look like, which ways hold up, and how your own bets are going.
  const GROW=[['Starting out',{gBets:3,gStake:25,gEdge:3,gHold:50,gOdds:2.2}],['Every day',{gBets:10,gStake:50,gEdge:3,gHold:50,gOdds:2.4}],['Flat out',{gBets:33,gStake:45,gEdge:3,gHold:50,gOdds:2.7}]];
  const SLIDE=[['gBets','Value bets a day',1,50,1,v=>v],['gStake','Stake on each',5,200,5,v=>'$'+v],['gEdge','Edge shown',1,15,.5,v=>v+'%'],['gHold','How much of it is real',25,100,5,v=>v+'%'],['gOdds','Usual odds',1.5,6,.1,v=>(+v).toFixed(2)]];
  const sliderText=k=>{const x=SLIDE.find(y=>y[0]===k);return x?String(x[5](S[k])):''};
  // [way to open, name, verdict, colour, what to expect]
  const TRUTH=[
    ['promos','Promos and bonus bets','Holds up best','g','You keep most of each bonus whoever wins. It slows down when bookies stop sending you offers.'],
    ['arbs','Arbs','Holds up','g','Usually 1 to 2% of both stakes. You need money sitting at lots of bookies, and they limit people who do it.'],
    ['value','Value bets and easier lines','Needs volume','g','Works over hundreds of bets. About half the edge shown is real, and losing months are normal.'],
    ['pickem',"Pick'em",'Can work','b','Most entries lose and a few pay big. Keep stakes tiny, around half a percent of your money.'],
    ['boosts','Boosts','Some of them','b','Only the big ones beat the margin in a multi, and bookies cap how much you can bet.'],
    ['middles','Middles','Only the green ones','b','Most miss and cost a little. Needs a lot of bets to show a profit.'],
    ['turn','Turnover','A cost, not a profit','','Only worth doing to clear a deposit offer.'],
    ['','Hot streaks and last 5 games','Not proven','w',"The bookie's line already knows about them, so they aren't in here."]];
  function planRes(){
    if(S.ptab==='mine')return closingRes();if(S.ptab==='when')return'';
    const o=outlook({bets:S.gBets,stake:S.gStake,edge:S.gEdge/100,hold:S.gHold/100,odds:S.gOdds}),c=v=>(v<0?'-':'')+'$'+Math.abs(Math.round(v)).toLocaleString('en-AU');
    return`<div class="od-card od-hero" style="--glow:var(--up)"><div class="od-val"><small>An average month of value bets</small><span class="od-big ${o.mean>0?'g':''}" style="font-size:32px">${c(o.mean)}</span><small>${o.n.toLocaleString('en-AU')} bets, ${c(o.turn)} bet in total</small></div>
      <div class="od-nums"><div><b>${c(o.lo)} to ${c(o.hi)}</b><small>8 months in 10 land in here</small></div><div><b>${Math.round(o.losing*100)<1?'Under 1%':Math.round(o.losing*100)+'%'}</b><small>chance a month loses money</small></div><div><b>${c(S.gStake*100)}</b><small>to start with, at 1% a bet</small></div><div><b>${c(o.mean/30)}</b><small>a day on average</small></div></div></div>
      <p class="od-foot">A guide, not a promise. It leaves out promos and arbs, and the day a bookie limits you. That is what stops most people, not the maths.</p>`;
  }
  function planPage(){
    if(!['mine','when'].includes(S.ptab))S.ptab='expect';const tabs=`<div style="max-width:420px;margin:6px 0 16px"><div class="od-seg" role="group" aria-label="Plan">${[['expect','What to expect'],['mine','My results'],['when','Best times']].map(([v,t])=>`<button type="button" data-act="set" data-k="ptab" data-v="${v}" aria-pressed="${S.ptab===v}">${t}</button>`).join('')}</div></div>`;
    if(S.ptab==='when')return tabs+whenView();
    if(S.ptab==='mine')return tabs+'<div class="od-look"><h2>Did you beat the closing price?</h2><p>Beating the last price before the game, over lots of bets, is the best sign your bets are good.</p></div><div id="od-res">'+planRes()+'</div>';
    return tabs+`<div class="od-plan"><div class="ps"><div class="od-card od-form"><div class="od-wrap" role="group" aria-label="Examples">${GROW.map(([t,x],i)=>chip('grow',i,t,Object.keys(x).every(k=>S[k]===x[k]))).join('')}</div>${SLIDE.map(([k,t,a,b,st])=>`<label class="od-slide"><span>${t}</span><b data-o="${k}">${sliderText(k)}</b><input type="range" data-s="${k}" min="${a}" max="${b}" step="${st}" value="${S[k]}">${k==='gHold'?'<small>Around half is normal once prices settle.</small>':''}</label>`).join('')}</div></div>
      <div id="od-res">${planRes()}</div><div class="pt"><h2 class="od-h"><span>Which ways hold up</span></h2><div class="od-card">${TRUTH.map(([k,t,v,c,d])=>`<${k?`button type="button" data-act="${k==='promos'?'page':'way'}" data-v="${k}"`:'div'} class="od-truth"><b>${t}</b><span class="od-tag ${c}">${v}</span><p>${d}</p></${k?'button':'div'}>`).join('')}</div></div></div>`;
  }
  // ── When bookies slip ── The server notes every price that beats fair, each time prices are read, and how many games it checked.
  // Rates are per 100 games checked, so a day that was looked at more often doesn't win just for that.
  let pats=null,patErr='';
  const DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],LONG=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'],AWAY=[[96,'4 days or more'],[48,'2 to 4 days'],[24,'1 to 2 days'],[12,'12 to 24 hours'],[3,'3 to 12 hours'],[0,'Last 3 hours']],FEW=30;
  const kindName=r=>r.kind==='players'?(PLAYERS[r.stat]||'Player').replace(/^./,c=>c.toLowerCase()).replace(/^pts\b/,'points').replace(/^reb\b/,'rebounds')+(PLAYERS[r.stat]?' (players)':' bets'):{h2h:'win bets',spreads:'lines',totals:'totals'}[r.kind];
  function whenView(){
    const top='<div class="od-look"><h2>When bookies slip</h2><p>Every time prices are read, each one that beats fair by 2% or more is noted. Over a few weeks it shows who makes the same mistake, and when to bet.</p></div>';
    if(!pats){if(!patErr)host.feed({patterns:true}).then(d=>{pats=d&&d.patterns||{};soft()}).catch(e=>{patErr=(e&&e.message)||'Could not read the record.';soft()});
      if(patErr){const e=patErr;patErr='';return top+empty('Could not read the record',esc(e),'<button type="button" class="od-btn" data-act="when">Try again</button>')}return top+bones()}
    if(pro()&&!watch)getWatch();
    const P=pats,trial=!!(plan&&plan.unlock&&plan.unlock.until)&&!host.demo,auto=`<h2 class="od-h">Keep the record going</h2><div class="od-card od-form">`+(pro()&&!trial&&watch?`<p class="od-mut">${watch.notes?'On. Every sport is read once an hour, day and night, and the whole week every third hour.':'Off. It only notes prices when one of you opens the tab, so it learns slowly.'} It costs roughly 85,000 of the 500,000 credits a month, and slows itself down if they are going too fast.</p><button type="button" class="od-btn${watch.notes?'':' main'}" data-act="notes"${doing?' disabled':''}>${watch.notes?'Stop checking by itself':'Check every hour by itself'}</button>`:`<p class="od-mut">For now it notes prices whenever you or the other coach loads odds. On the paid Starter plan it can check every hour by itself, which is what makes the times worth trusting.</p>`)+'</div>';
    if(!(P.days>0))return top+empty('Nothing noted yet','Open a few sports and it starts by itself.')+auto;
    const early=!(P.weeks>=3&&P.days>=14),T=(P.times||[]).filter(r=>(!S.wSport||r.sport===S.wSport)&&(!S.wKind||r.kind===S.wKind));
    const add=(rows,f)=>{const r=rows.filter(f),looks=r.reduce((a,x)=>a+x.looks,0);return{looks,rate:looks>=FEW?r.reduce((a,x)=>a+x.finds,0)/looks*100:null}};
    const bars=list=>{const m=Math.max(.01,...list.map(x=>x.rate||0)),b=Math.max(...list.map(x=>x.rate==null?-1:x.rate));return list.map(x=>`<div class="od-wb${x.rate!=null&&x.rate===b&&b>0?' on':''}"><span>${x.t}</span><i style="--w:${x.rate==null?0:Math.round(x.rate/m*100)}%"></i><b>${x.rate==null?'-':x.rate.toFixed(x.rate<10?1:0)}</b></div>`).join('')};
    const dow=DAYS.map((t,i)=>({t,n:LONG[i],...add(T,r=>r.dow===i+1)})),hrs=AWAY.map(([b,t])=>({t,n:t,...add(T,r=>r.bucket===b)})),best_=l=>l.filter(x=>x.rate>0).sort((a,b)=>b.rate-a.rate)[0],bd=best_(dow),bh=best_(hrs),full=dow.filter(x=>x.rate!=null).length>4&&hrs.filter(x=>x.rate!=null).length>2;
    const R_=(P.repeats||[]).filter(r=>(!S.wSport||r.sport===S.wSport)&&(!S.wKind||r.kind===S.wKind)).slice(0,20),nm=v=>(SPORTS.find(x=>x[0]===v)||[v,v])[1];
    const sel=(k,l,list)=>`<label class="od-fl">${l}<select data-s="${k}">${list.map(([v,t])=>`<option value="${v}"${(S[k]||'')===v?' selected':''}>${t}</option>`).join('')}</select></label>`;
    // what a bet found this far ahead was worth by the time the game started: the same price against the closing fair price
    const A=(P.ahead||[]).filter(r=>(!S.wSport||r.sport===S.wSport)&&(!S.wKind||r.kind===S.wKind)),held=AWAY.map(([b,t])=>{const r=A.filter(x=>+x.bucket===b),n=r.reduce((a,x)=>a+ +x.bets,0),g=r.reduce((a,x)=>a+ +x.games,0),q=k=>r.reduce((a,x)=>a+ +x[k],0)/n;return{t,n,g,seen:q('seen'),held:q('held')}}).filter(x=>x.n),hn=held.reduce((a,x)=>a+x.n,0);
    const heldCard=held.length?`<h2 class="od-h"><span>Did the edge last?</span><small>Found → at the start</small></h2><div class="od-card">${held.map(x=>`<div class="od-rep" style="display:flex"><span style="flex:1"><b>${x.t}</b><small>${x.n} bet${x.n===1?'':'s'}${x.g<20?', too few to say':''}</small></span><span class="od-num" style="white-space:nowrap">${pct(x.seen)} → <b${x.g>=20?` class="${x.held>0?'g':''}"`:''}>${pct(x.held)}</b></span></div>`).join('')}</div><p class="od-foot">The second number is the real one: the price you'd have got, against the fair price when the game started. Above 0% means betting that early pays.</p>`:hn?'':'<p class="od-foot">Once noted games start, this also shows whether an edge found days ahead was still there at the end.</p>';
    const BK=(P.books||[]).filter(r=>!S.wKind||r.kind===S.wKind),byB=[...new Set(BK.map(r=>r.book))].map(b=>{const r=BK.filter(x=>x.book===b),q=k=>r.reduce((a,x)=>a+ +x[k],0),n=q('bets');return{b,n,held:q('held')/n,beat:q('beat')/n}}).filter(x=>x.n>=20).sort((a,b)=>b.held-a.held),
      closeCard=byB.length?`<h2 class="od-h"><span>Whose prices hold up</span><small>7 in 10 is good</small></h2><div class="od-card">${byB.slice(0,12).map(x=>`<div class="od-rep">${tile(x.b)}<span><b>${esc(bookName(x.b))}</b><small>${x.n} bets, ${Math.round(x.beat*100)}% beat the closing price</small></span><span class="od-num"><b${x.held>0?' class="g"':''}>${pct(x.held)}</b></span></div>`).join('')}</div>`:'';
    return top+(early?alert(`Too early to trust. ${P.days} day${+P.days===1?'':'s'} noted so far. Give it at least 3 weeks before you plan around it.`):'')+
      `<div class="od-card od-form" style="margin-bottom:16px"><div class="od-grid">${sel('wSport','Sport',[['','All sports'],...sports])}${sel('wKind','Bet',[['','All bets'],['h2h','Win'],['spreads','Line'],['totals','Total'],['players','Players']])}</div>${bd&&bh&&full&&!early?`<p><b>Most good prices: ${bd.n}, and ${bh.n==='Last 3 hours'?'in the last 3 hours':bh.n+' before the start'}.</b></p>`:''}</div>
      <div class="od-split"><div><h2 class="od-h"><span>Same bookie, same mistake</span><small>Last 12 weeks</small></h2>${R_.length?`<div class="od-card">${R_.map(r=>`<div class="od-rep">${tile(r.book)}<span><b>${esc(bookName(r.book))}, ${esc(nm(r.sport))} ${esc(kindName(r))}</b><small>${r.bets} bets over ${r.weeks} week${+r.weeks===1?'':'s'}, ${pct(+r.edge)} on average${+r.mins>=20?', still there after about '+mins(+r.mins):''}</small></span>${r.weeks>=3?'<span class="od-tag g">Keeps happening</span>':'<span class="od-tag">Early</span>'}</div>`).join('')}</div>`:empty('No repeats yet','A bookie shows here after 3 good prices on the same kind of bet.')}</div>
      <div><h2 class="od-h"><span>Best day</span><small>Good prices per 100 games checked</small></h2><div class="od-card">${bars(dow)}</div><h2 class="od-h"><span>How long before the start</span></h2><div class="od-card">${bars(hrs)}</div>${heldCard}${closeCard}<p class="od-foot">A dash means fewer than ${FEW} checks, too few to say. Every bookie's price counts, so one game can have several.</p>${auto}</div></div>`;
  }
  // ── Preview ── The whole Starter version on made-up prices (odds-demo.js). It runs as its own copy with its own storage and
  // a made-up feed, so nothing in it can reach the server, the real settings or the student's data.
  let demo=null,step_=0,touring=false;
  function openDemo(){
    if(!root.oddsDemo){
      if(doing)return;doing='demo';draw();
      const s=document.createElement('script');s.src='odds-demo.js?v=14';
      s.onload=()=>{doing='';draw();openDemo()};s.onerror=()=>{s.remove();doing='';draw();say('Could not load the preview. Check your connection and try again.')};
      document.body.appendChild(s);return;
    }
    box.style.display='none';
    if(demo){demo.wrap.style.display='';demo.app.tour(0);return}
    const wrap=document.createElement('div');el.appendChild(wrap);
    demo={wrap,app:root.startOdds(wrap,root.oddsDemo({say,bookies:host.bookies,one:host.one,bank:host.bank,frac:host.frac,open:()=>0,worth:host.worth,close(){try{history.replaceState({od:0},'')}catch(e){}wrap.style.display='none';box.style.display='';draw(true);window.scrollTo(0,0);again('demo')}}))};
  }
  function tour(i){
    step_=i;slim=false;const t=host.demo.tour[i];trail.length=0;try{history.replaceState({od:0},'')}catch(e){} // so the next back swipe works
    detail=null;all=false;slip=[];sheet=false;
    const{f,part:pt,stat:st0,cg,...x}=t.set||{},sport=x.sport||S.sport,same=sport===S.sport&&data;
    Object.assign(S,x,{f:{...FIND,more:false,book:'bet365',...f}});if(pt)part_=pt;if(st0)stat=st0;S.cg='';
    const go_=()=>{if(step_!==i||S.sport!==sport)return;if(typeof cg==='number'&&upcoming()[cg])S.cg=upcoming()[cg].id;draw(true);window.scrollTo(0,0);for(const q of t.tap||[]){const b=box.querySelector(q);touring=true;if(b)b.click();touring=false}focusOn('#od-tour');if(wide())loadWide()};
    if(same)return go_();
    S.sport=sport;data=null;props={};halves={};draw();return load().then(go_);
  }
  let slim=false; // once someone wanders off by themselves, the tour shrinks to one line
  const tourBar=()=>{const T=host.demo.tour,t=T[step_],n=T.filter(x=>!x.extra).length,nm=i=>i<n?`${i+1} of ${n}: `:'';if(slim)return`<section class="od-tour slim" aria-label="Preview"><small>Made-up prices</small><button type="button" class="od-link" data-act="tourback">Tour</button><button type="button" class="od-link" data-act="demoend">${ic('x')}Close</button></section>`;
    const opt=(x,i)=>`<option value="${i}"${i===step_?' selected':''}>${nm(i)}${esc(x.name)}</option>`,last=step_===n-1||step_===T.length-1;
    return`<section class="od-tour" aria-label="Preview"><div class="od-top"><small>Preview, every price is made up</small><button type="button" class="od-link" data-act="demoend">${ic('x')}Close</button></div>
    <h2 id="od-tour" tabindex="-1">${esc(t.name)}</h2><p>${esc(t.text)}</p><div class="od-tnav"><button type="button" class="od-btn" data-act="tour" data-v="${step_-1}"${step_?'':' disabled'}>Back</button><select data-tour aria-label="Jump to a screen"><optgroup label="Tour">${T.slice(0,n).map(opt).join('')}</optgroup><optgroup label="More screens">${T.slice(n).map((x,i)=>opt(x,i+n)).join('')}</optgroup></select><button type="button" class="od-btn main" data-act="${last?'tourend':'tour'}" data-v="${step_+1}">${last?'Look around':'Next'}</button></div></section>`};
  function planCard(){
    if(!host.feed)return'';
    const until=plan&&plan.unlock&&plan.unlock.until;
    return`<h2 class="od-h">Starter plan</h2><div class="od-card od-form">`+(pro()?`<div class="od-top"><div class="od-val"><b>On${until?' until '+short(until).replace(/^To/,'to'):''}</b><small class="od-mut">${until?'This is the free 24 hours. It turns itself off after.':'Live prices, halves, arbs, middles, boosts and alerts.'}</small></div><span class="od-tag g">${ic('tick')}Starter</span></div>`:
      !plan?'<p class="od-mut">Could not check your plan just now. Reopen this page to try again.</p>':
      `<p class="od-mut">Adds live prices with no delay, every sport in one list, promo hedging, arbs, middles, bet365 boosts, Dabble Pick'em, halves, closing prices and phone alerts. Everything here turns itself on once the account is on Starter.</p>`+(plan.plan!=='free'?'':arm?`<div class="od-alert" style="margin:0">${ic('warn')}<span><b>You only get this once.</b> It runs for 24 hours from now, with 2,000 extra credits, and can't be paused. Best on a day with lots of games.</span></div><div class="od-btns two"><button type="button" class="od-btn main" data-act="trial"${doing?' disabled':''}>${doing==='trial'?'Starting…':'Start it now'}</button><button type="button" class="od-btn" data-act="disarm">Not yet</button></div>`:
      plan.can_start!==true?'':`<button type="button" class="od-btn" data-act="arm">Use the free 24 hours</button><p class="od-mut">This is the real thing, once only. It can't start by itself: reading stops when 40 free credits are left.</p>`))+(pro()||arm?'':`<button type="button" class="od-btn main" data-act="demo"${doing?' disabled':''}>${doing==='demo'?'Opening…':'See a preview first'}</button><p class="od-mut">Every screen with made-up prices. Costs nothing and doesn't start the 24 hours.</p>`)+'</div>'+(pro()?alertsCard():'');
  }
  const alertsCard=()=>`<h2 class="od-h">Messages to your phone</h2><div class="od-card od-cta row"><div><b>Your usual bets</b><p class="od-mut" style="margin-top:3px">Choose what you always take and get a Telegram message when one turns up.</p></div><button type="button" class="od-btn" data-act="usual">Open</button></div>`;

  // ── Settings ──
  function settingsPage(){
    const num=(k,t,h,step)=>`<label class="od-set"><span>${t}${h?`<small>${h}</small>`:''}</span><input type="number" data-s="${k}" value="${S[k]}" step="${step}" min="0" inputmode="decimal"></label>`;
    return '<div class="od-split"><div>'+goTry()+planCard()+'<h2 class="od-h">Fair price comes from</h2><div class="od-card">'+Object.entries(PRESETS).map(([k,v])=>`<label class="od-set"><span><b>${v[0]}</b><small>${v[1]}</small></span><input type="radio" name="od-preset" value="${k}"${k===S.preset?' checked':''}></label>`).join('')+
      (S.preset==='custom'?Object.keys(SHARP).filter(b=>b!=='betfair'&&(!host.sharps||host.sharps.includes(b))).map(b=>`<label class="od-set"><span>${SHARP[b]} <b data-w="${b}">${+S.custom[b]||0}</b></span><input type="range" data-wt="${b}" min="0" max="100" step="5" value="${+S.custom[b]||0}"></label>`).join(''):'')+
      `<label class="od-set"><span>Least money on offer (US$)<small>A Kalshi or Polymarket price only counts when at least this much can be bet at it. The same goes for the other exchanges. 0 counts everything.</small></span><input type="number" data-s="minMoney" value="${S.minMoney}" step="50" min="0" inputmode="numeric"></label><label class="od-set"><span>Fill the gaps<small>For multis and players, use the feed's own fair price where yours has none. Marked "rough". Best bets never uses it.</small></span><input type="checkbox" data-chk="fill"${S.fill?' checked':''}></label></div></div>`+
      `<div><h2 class="od-h">Stakes</h2><div class="od-card od-form">${howMuch()}</div><h2 class="od-h">Best bets</h2><div class="od-card">${num('minEv','Smallest edge (%)','',.5)}${num('maxOdds','Highest odds','',.5)}${num('hours','Starts within (hours)','',1)}</div>`+
      (pro()?'':`<h2 class="od-h">When bookies slip</h2><div class="od-card od-cta row"><div><b>The record so far</b><p class="od-mut" style="margin-top:3px">Which bookies repeat the same mistake, and the best time to bet.</p></div><button type="button" class="od-btn" data-act="when">Open</button></div>`)+`<h2 class="od-h">Odds feed</h2><div class="od-card"><div class="od-set"><span>Credits left this month<small>Most sports cost about 3, one game's players 1 or 2. Soccer and US college basketball have many more games, so 15 to 40 for a week.</small></span><b class="od-big" style="font-size:20px">${left==null?'-':left}</b></div>
       <label class="od-set"><span>Refresh by itself<small>While this tab is open. Every refresh costs credits.</small></span><select data-s="auto">${[[0,'Off'],...(pro()?[[1,'1 min']]:[]),[2,'2 min'],[5,'5 min'],[10,'10 min'],[30,'30 min']].map(([v,t])=>`<option value="${v}"${v===S.auto?' selected':''}>${t}</option>`).join('')}</select></label></div></div></div>`;
  }

  // ── Drawing ──
  const PAGE={multis:multisPage,bets:betsPage,games:()=>pro()?comparePage():gamesPage(),settings:settingsPage,find:findPage,promos:promosPage,plan:planPage},OPEN={combo:comboPage,game:gamePage,player:playerPage,list:listPage,when:()=>back()+whenView(),usual:usualPage};
  const bar=()=>page()==='find'&&pro()&&!detail&&listLeft().n?`<button type="button" class="od-bar" data-act="list"><span>My list, ${listLeft().n} to place</span><span style="display:flex;align-items:center;gap:8px">${cash(listLeft().sum).replace('.00','')}${ic('go')}</span></button>`:slip.length&&!(detail&&detail.slip)&&!(S.page==='settings'&&!detail)?`<button type="button" class="od-bar" data-act="slip"><span>My multi, ${slip.length} leg${slip.length===1?'':'s'}</span>${ic('go')}</button>`:'';
  let drawing=false; // taking away a box being typed in fires its change event; that must not start another draw
  function draw(enter){
    drawing=true;try{paint(enter)}finally{drawing=false}
  }
  const focusOn=q=>{const x=box.querySelector(q);if(x)x.focus({preventScroll:true})};
  // the numbers on a multi's page follow a typed price without touching the box or the buttons being pressed
  function renumber(){const n=document.createElement('div');n.innerHTML=comboPage();for(const q of['#od-nums','#od-dl']){const a=box.querySelector(q),b=n.querySelector(q);if(a&&b)a.innerHTML=b.innerHTML}
    const a=box.querySelector('#od-go'),b=n.querySelector('#od-go');if(a&&b&&a.children.length!==b.children.length)a.innerHTML=b.innerHTML}
  function paint(enter){
    kMemo=null;
    box.classList.toggle('od-full',['games','find'].includes(page())&&pro()&&!detail);
    const side=box.querySelector('.od-find>.od-stick'),sideY=side?side.scrollTop:0;const was=box.querySelector('.od-sheet'),sy=was?was.scrollTop:0;
    const keepX=[...box.querySelectorAll('.od-chips')].map(c=>c.scrollLeft);
    box.innerHTML=(host.demo?tourBar():'')+`<div${enter?' class="od-in-page"':''}>`+(detail?!data&&!detail.slip&&detail.kind!=='usual'?back()+waiting():OPEN[detail.kind]():head()+PAGE[page()]())+'</div>'+bar()+(host.note&&!detail?`<p class="od-foot">${esc(host.note)}</p>`:'');
    box.querySelectorAll('.od-chips').forEach((c,i)=>{if(!enter)c.scrollLeft=keepX[i]||0;const on=c.querySelector('[aria-pressed=true]');if(on&&(on.offsetLeft-c.offsetLeft<c.scrollLeft||on.offsetLeft-c.offsetLeft+on.offsetWidth>c.scrollLeft+c.clientWidth))c.scrollLeft=on.offsetLeft-c.offsetLeft-20});
    {const a=box.querySelector('.od-find>.od-stick');if(a)a.scrollTop=sideY}
    const d=box.querySelector('.od-sheet');if(d){d.showModal();d.scrollTop=sy;d.onclick=e=>{if(e.target===d){e.stopPropagation();shut()}};d.oncancel=e=>{e.preventDefault();shut()}}
  }
  // only the list under a form, so what is being typed in stays put
  const redo=()=>{kMemo=null;const r=box.querySelector('#od-res');if(r)r.innerHTML={multis:results,bets:betsRes,games:()=>pro()?looking()+compareRes():gamesRes(),find:findRes,promos:promosRes,plan:planRes}[page()]()};
  let soon=0;const later=()=>{clearTimeout(soon);soon=setTimeout(redo,250)};
  const again=(act,v)=>{const f=[...box.querySelectorAll(`[data-act="${act}"]`)].find(b=>v==null||b.dataset.v===String(v));if(f)f.focus({preventScroll:true})};
  const typing=()=>{const a=document.activeElement;return!!a&&box.contains(a)&&/INPUT|SELECT/.test(a.tagName)};
  // Each opened page is a step in the browser's history, so the phone's back swipe returns to the list
  function show(d,t){trail.push({d:detail,y:window.scrollY,act:t&&t.dataset.act,v:t&&t.dataset.v});detail=d;all=false;try{history.pushState({od:trail.length},'')}catch(e){}draw(true);window.scrollTo(0,0);focusOn('.od-title')}
  function stepBack(){const was=trail.pop();if(!was)return;detail=was.d;all=false;draw(true);if(!box.offsetParent)return;if(was.act)again(was.act,was.v);window.scrollTo(0,was.y)}
  function goBack(){if(history.state&&history.state.od===trail.length)history.back();else stepBack()}
  window.addEventListener('popstate',()=>{const n=(history.state&&history.state.od)||0;while(trail.length>n)stepBack()});
  const keep=sport=>{const p=pulled[sport];if(p&&!host.fixed)db.set(sport,{d:p.d,t:p.t,props:p.props,halves:p.halves})};
  const relink=v=>{const q=pulled[v];kinOf(q.d.events,v);for(const id in q.props)if(q.props[id].d)kinOf([{players:q.props[id].d}],v)};
  // a sport's new prices, keeping the player prices already paid for
  const take=(sport,d)=>{const had=pulled[sport];d.events.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));d.events.forEach(g=>{g.sport=sport});if(d.left!=null)left=d.left;pulled[sport]={d,t:Date.now(),props:had?had.props:{},halves:had&&had.halves||{}};keep(sport);ver++;if(sport===S.sport)use(sport)};
  const use=sport=>{const p=pulled[sport];for(const id in p.props)if(Date.now()-p.props[id].t>OLD_OK*60000)delete p.props[id];if(!p.halves)p.halves={};for(const id in p.halves)if(Date.now()-p.halves[id].t>OLD_OK*60000)delete p.halves[id];data=p.d;at=p.t;props=p.props;halves=p.halves};
  const asking={};let tried=0; // one paid call at a time for each sport, however often it is switched
  async function load(force,hand,solo){
    const sport=S.sport,n=++req;err='';
    if(!pulled[sport]&&!host.fixed){const s=await db.get(sport);if(n!==req)return;if(s&&s.d&&Date.now()-s.t<KEEP_MIN*60000){pulled[sport]={d:s.d,t:s.t,props:s.props||{},halves:s.halves||{}};relink(sport)}}
    const had=pulled[sport];if(had){use(sport);if(!force&&Date.now()-had.t<(pro()?2:REUSE_MIN)*60000){busy=false;draw();return solo?0:fillUp()}}
    busy=true;tried=Date.now();soft();
    if(!await enough()){if(n===req){busy=false;err=lowMsg();soft()}return}
    try{const d=await loadOne(sport);d.events.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));d.events.forEach(g=>{g.sport=sport});if(d.left!=null)left=d.left;pulled[sport]={d,t:Date.now(),props:had?had.props:{},halves:had?had.halves:{}};ver++;keep(sport);if(n!==req)return;use(sport)}
    catch(e){if(n!==req)return;err=(e&&e.message)||'Could not get odds. Try again.'}
    busy=false;
    soft();
    if(!err&&!solo)return fillUp(hand);
  }
  // for changes nobody asked for just now, such as a refresh by itself: leave what is being typed alone
  function soft(){if(!typing())return draw();redo();const a=box.querySelector('.od-age span'),n=box.querySelector('#od-note');if(a&&data)a.textContent=busy?'Getting odds…':ageText();if(n)n.innerHTML=err&&data?alert(esc(err)+' Showing the last prices.'):oldData()}
  const sameSearch=(a,b)=>a.name===b.name;
  function toggleLeg(id){
    const i=slip.indexOf(id);if(i>=0)return slip.splice(i,1);
    const l=findLeg(id);if(!l)return;
    const j=slip.findIndex(x=>{const y=findLeg(x);return y&&y.g.id===l.g.id&&y.group===l.group});
    if(j>=0){slip[j]=id;say('Swapped with the leg you already had for that.')}
    else if(slip.length<6)slip.push(id);else say('A multi can have 6 legs at most.');
  }
  el.onclick=e=>{
    const t=e.target.closest('[data-act]');if(!t||!box.contains(t))return;const a=t.dataset.act,v=t.dataset.v,f=S.f;
    if(a==='tourback')return tour(step_);
    if(host.demo&&!touring&&!slim&&!['tour','tourend','demoend','refresh'].includes(a)){const e=box.querySelector('.od-tour'),h=e?e.offsetHeight:0;slim=true;if(e){e.outerHTML=tourBar();if(window.scrollY>h)window.scrollBy(0,box.querySelector('.od-tour').offsetHeight-h)}}
    if(a.startsWith('one'))return oneAct(a,v,t,e);
    if(a.startsWith('hit'))return hitAct(a,v);
    if(a==='refresh')return wide()?loadWide(true,true):load(true,true); // on Starter this brings players and halves up to date too
    if(a==='demo')return openDemo();
    if(a==='demoend')return host.demo.close();
    if(a==='tour')return tour(+v);
    if(a==='tourend'){slim=true;draw();return window.scrollTo(0,0)}
    if(a==='page'){arm=false;if(v==='settings'&&!plan)getPlan();if(page()===v&&S.page===v)return window.scrollTo({top:0,behavior:'smooth'});S.page=v;all=false;sheet=false;save();draw(true);window.scrollTo(0,0);if(wide())loadWide();return again('page',v)}
    if(a==='every'){if(wide())return;S.every=true;save();draw();loadWide();return again(a)}
    if(a==='sport'){const w=wide();if(w)S.every=false;if(S.sport===v){if(w){save();draw();again('sport',v)}return}S.sport=v;f.game='';save();data=null;props={};halves={};load();return again('sport',v)}
    if(a==='back')return goBack();
    if(a==='legs'||a==='same'){if(a==='legs')f.n=+v;else{f.same=v==='1';f.game=''}save();draw();return again(a,v)}
    if(a==='mk'){f.mk=f.mk.includes(v)?f.mk.filter(x=>x!==v):[...f.mk,v];if(!f.mk.length)f.mk=[v];save();draw();return again(a,v)}
    if(a==='more'){f.more=!f.more;save();draw();return again(a)}
    if(a==='save'){const s={...f,game:'',more:false,name:searchName(f)};const i=S.saved.findIndex(x=>sameSearch(x,s));if(i>=0){S.saved.splice(i,1);say('Search removed.')}else{S.saved=[s,...S.saved].slice(0,8);say('Search saved. It is at the top of this form.')}save();draw();return again('save')}
    if(a==='load'){const{name,...x}=S.saved[+v];S.f={...FIND,...x,more:f.more};save();return draw()}
    if(a==='mine'){f.book='mine';save();return draw()}
    if(a==='view'){S.cv=v;if(v==='diff'&&S.market==='h2h')S.market='spreads';all=false;save();draw();return again(a,v)}
    if(a==='cgame'){S.cg=S.cg===v?'':v;save();return draw()}
    if(a==='cell'){const[id,st,player]=t.dataset.k.split('|'),mk=t.dataset.m||cmpMk(),w=whereIs(id);if(w&&w.sport!==S.sport){S.sport=w.sport;use(w.sport)}if(player){pick[id+st+player]=v;return show({kind:'player',id,stat:st,player},t)}
      pick[id+(st||mk)]=v;if(st)part_=st;S.market=mk;return show({kind:'game',id},t)}
    if(a==='way'){S.way=v;all=false;save();if(page()!=='find'){S.page='find';draw(true);window.scrollTo(0,0);if(wide())loadWide();return}draw();const top=box.querySelector('.od-find');if(top&&top.getBoundingClientRect().top<0)top.scrollIntoView();return again(a,v)}
    if(a==='hide'){S.hid=[...S.hid.filter(x=>x[1]>Date.now()),[v,+t.dataset.t]].slice(-300);save();draw();return say('Hidden. You can bring it back at the bottom of the list.')}
    if(a==='list')return show({kind:'list'},t);
    if(a==='when'){pats=null;return show({kind:'when'},t)}
    if(a==='notes')return act1('notes',{watch:{notes:!watch.notes}},async d=>{takeWatch(d);say(watch.notes?'It now checks every hour by itself.':'Stopped. It still notes what you look at.')});
    if(a==='keep'){if(inList(v))setList(S.list.filter(x=>x.key!==v));else{look();const c=found[t.dataset.w].find(x=>hideKey(t.dataset.w,x)===v);if(!c)return;setList([...S.list,entry(t.dataset.w,c,t.dataset.w==='arbs'?arbSize(c).t:0)])}draw();say2(inList(v)?'Saved to your list.':'Taken off your list.');return again(a,v)}
    if(a==='keepbet'){if(inList(v))setList(S.list.filter(x=>x.key!==v));else{const l=findLeg(v),b=detail.now,p=detail.price>1?detail.price:l&&l.side.prices[b]?l.side.prices[b].p:0;if(!(p>1))return;const st=flat(l.g.id,p,l.prob,l.rough);setList([...S.list,{key:v,w:'value',t:Date.parse(l.g.start),e:l.prob?(p*l.prob-1)*st:0,legs:[legOf(l,l.ln,l.ln.sides.indexOf(l.side),b,p,st)]}])}draw();say2(inList(v)?'Saved to your list.':'Taken off your list.');return again(a,v)}
    if(a==='lfill')return fillList();
    if(a==='ldrop'){setList(S.list.filter(x=>x.key!==v));return draw()}
    if(a==='lclear'){setList(v?S.list.filter(x=>x.legs.some(l=>!l.ok)):[]);draw();return focusOn('.od-title')}
    if(a==='ldone'||a==='llog'){const i=+t.dataset.i,x=S.list.find(y=>y.key===v),l=x&&x.legs[i];if(!l)return;const on=a==='llog'||!l.ok;setList(S.list.map(y=>y===x?{...x,legs:x.legs.map((z,j)=>j===i?{...z,ok:on?1:0}:z)}:y));draw();
      if(a==='ldone')return [...box.querySelectorAll('[data-act=ldone]')].filter(b=>b.dataset.v===v&&b.dataset.i===String(i)).forEach(b=>b.focus({preventScroll:true}));
      const f=findLeg(l.id);if(f&&x.w!=='arbs')recordBet(f,l.b,l.p,l.s);return host.log({book:l.b,odds:+l.p.toFixed(2),promo:false,stake:l.s,note:l.n+' ('+l.v.split(',')[0]+')'+(x.w==='arbs'?' · arb, other side '+x.legs.filter((z,j)=>j!==i).map(z=>bookName(z.b)+' '+z.p.toFixed(2)).join(''):'')})}
    if(a==='unhide'){S.hid=[];save();return draw()}
    if(a==='off'){S.off=S.off.includes(v)?S.off.filter(x=>x!==v):[...S.off,v];save();draw();return again(a,v)}
    if(a==='sheet'){sheet=true;return draw()}
    if(a==='shut')return shut();
    if(a==='set'){const k=t.dataset.k;S[k]=typeof DEF[k]==='number'?+v:v;save();if(k==='kOn')tellSoon();draw();return again(a,v)}
    if(a==='unset'){for(const[k,d]of filters())if(!v||k===v)S[k]=k==='off'?[]:d;save();draw();return focusOn('[data-act=sheet],.od-filters select')}
    if(a==='tomulti'){S.f={...S.f,book:S.pBook,promo:{bonus:'bonus',lossback:'lossback',boost:'boost',turn:'plain'}[S.pT],stake:S.pAmt,boost:S.pBoost,more:false};S.page='multis';save();draw(true);return window.scrollTo(0,0)}
    if(a==='pmore'){pMore=!pMore;draw();return again(a)}
    if(a==='grow'){Object.assign(S,GROW[+v][1]);save();draw();return again(a,v)}
    if(a==='plog'){const x=!!t.dataset.x;return host.log({bonus:!x&&S.pT==='bonus',book:t.dataset.b,odds:+t.dataset.o,promo:!x&&S.pT!=='bonus',stake:+t.dataset.s_,note:t.dataset.n})}
    if(a==='part'){part_=v;all=false;draw();return again(a,v)}
    if(a==='arm'||a==='disarm'){arm=a==='arm';return draw()}
    if(a==='trial')return act1('trial',{start:true},async u=>{plan=u;arm=false;if(u.credits_remaining!=null)left=u.credits_remaining;say(pro()?'Starter is on. Find, Promos and Plan are now at the top.':'The feed did not turn it on. It may have been used already.');if(pro())setTimeout(()=>load(true),1200)});
    if(a==='boosts')return getBoosts();
    if(a==='picks')return getPicks();
    if(a==='closing')return act1('closing',{usage:true},checkClosing);
    if(a==='usual'){myEdit=false;show({kind:'usual'},t);if(S.mySet)loadMine();if(oneOn())askResults();return}
    if(a==='myedit'){myEdit=true;draw();return focusOn('.od-title')}
    if(a==='mysport'||a==='mykind'){const k=a==='mysport'?'sports':'kinds',o=S.my[k],n=o.includes(v)?o.filter(x=>x!==v):[...o,v];if(!n.length)return say('Keep at least one.');S.my={...S.my,[k]:n};save();draw();return again(a,v)}
    if(a==='mysave'){const m=S.my;if(!(m.minOdds>=1&&m.maxOdds>m.minOdds))return say('The highest odds have to be above the lowest.');if(!S.kOn&&!(m.stake>0))return say('Type a stake.');if(S.kOn&&S.kOwn&&!(S.kBank>0))return say('Type your bank.');if(m.who==='mine'&&!host.bookies().length)return say('Add your bookies in the tracker first, or choose any bookie.');
      const done_=()=>{S.mySet=1;myEdit=false;save();window.scrollTo(0,0);loadMine()};
      return host.feed?act1('mysave',sendRules(!!(watch&&watch.on)),async d=>{takeWatch(d);done_()}):(done_(),draw())}
    if(a==='mygo')return loadMine(true);
    if(a==='mylog'||a==='myskip'){const b=myBets().l.find(x=>groupKey('value',x)===v);if(!b)return draw();
      S.myGone=[...S.myGone.filter(x=>x[1]>Date.now()),[v,Date.parse(b.g.start)]].slice(-300);save();draw();
      if(a==='myskip')return say('Skipped.');recordBet(b,b.book,b.p,b.st);
      return host.log({bonus:false,book:b.book,odds:+b.p.toFixed(2),promo:false,stake:b.st,note:listOf([b])+' · fair '+b.fair.toFixed(2)})}
    if(a==='myundo'){const u=oneOn()?skipped().pop():S.myGone[S.myGone.length-1];S.myGone=S.myGone.filter(x=>x!==u);save();return draw()}
    if(a==='myon')return act1('myon',sendRules(!!v),async d=>{takeWatch(d);say(watch.on?'On. You will get a message when a bet fits.':'Messages are off.')});
    if(a==='mylink')return act1('mylink',{watch:{link:true}},async d=>{linking=d.ok?'code':d.bot||''});
    if(a==='mycode'){const c=box.querySelector('[data-code]'),x=c?c.value.trim():'';if(!/^\d{6}$/.test(x))return say('Type the 6 numbers from the message.');return act1('mycode',{watch:{code:x}},async d=>{takeWatch(d);linking=null;say('Connected.')})}
    if(a==='watchtest')return act1('watchtest',{watch:{test:true}},async()=>say('Sent. Check Telegram.'));
    if(a==='logboost'){const x=boosts.list.find(y=>y.id===v);return x&&host.log({book:x.bookmaker,odds:+x.price,promo:true,note:(x.label||'Boost')+': '+(x.title||'')+' ('+(x.event_name||'')+')'})}
    if(a==='unskip'){skip.clear();return redo()}
    if(a==='scan')return getPlayers(v.split(','));
    if(a==='offer')return offPick(v);
    if(a==='ofmk'){const o=S.offr[S.of];o.mk=o.mk.includes(v)?o.mk.length>1?o.mk.filter(k=>k!==v):o.mk:[...o.mk,v];save();draw();return again(a,v)}
    if(a==='ofmore'){S.offr[S.of].more=!S.offr[S.of].more;save();draw();return again(a)}
    if(a==='ofcopy'||a==='oflog'){const o=offOpts(),c=offAll()[+v];if(!c)return;const q=typed[offId(c)]||c.guess,txt=c.legs.map(nameOf).join(' + ');
      if(a==='ofcopy'){try{navigator.clipboard.writeText(txt).then(()=>say('Legs copied.'),()=>say(txt))}catch(e){say(txt)}return}
      return host.log({bonus:false,book:o.book,odds:+q.toFixed(2),promo:true,stake:o.stake,note:PROMOS[o.promo].name+': '+txt+' ('+(o.same?title(c.legs[0].g):'multi')+') · fair '+c.fair.toFixed(2)})}
    if(a==='multi'){const c=shown[+v];return c&&show({kind:'combo',book:c.book,ids:c.legs.map(l=>l.id),promo:f.promo},t)}
    if(a==='bet')return show({kind:'combo',book:t.dataset.b,ids:[v],promo:'plain'},t);
    if(a==='betmk'){S.betMk=v;save();draw();return again(a,v)}
    if(a==='game'){if(t.dataset.m){S.market=t.dataset.m;save()}return show({kind:'game',id:v},t)}
    if(a==='player')return show({kind:'player',id:detail.id,stat,player:v},t);
    if(a==='stat'){stat=v;draw();return again(a,v)}
    if(a==='market'){if(S.market===v)return;S.market=v;all=false;save();draw();return again(a,v)}
    if(a==='step'){pick[t.dataset.k]=v;const l=t.getAttribute('aria-label');draw();const b=box.querySelector(`[aria-label="${l}"]`);if(b)b.focus({preventScroll:true});return}
    if(a==='all'){all=!all;draw();return again(a)}
    if(a==='leg'){toggleLeg(v);draw();return again(a,v)}
    if(a==='slip')return show({kind:'combo',slip:true},t);
    if(a==='unleg'){slip.splice(+v,1);detail.price=0;return draw()}
    if(a==='clear'){slip=[];return draw()}
    if(a==='edit'){slip=[...detail.ids];detail={kind:'combo',slip:true,promo:detail.promo,book:detail.now};draw(true);return window.scrollTo(0,0)}
    if(a==='swap')return swap(+v);
    if(a==='usebook'){detail.book=v;detail.price=0;draw();return window.scrollTo({top:0,behavior:'smooth'})}
    if(a==='quote')return getQuote();
    if(a==='copy'||a==='log'){
      const legs=comboLegs().filter(Boolean),bk=detail.now,q=quoteOf(legs),own=q.res&&q.res.quoted.find(x=>x.bookmaker===bk),pr=legs.map(l=>l.side.prices[bk]?l.side.prices[bk].p:0);
      const o=detail.price>1?detail.price:own?+own.price:multiply(pr);if(!(o>1))return;
      if(a==='copy'){const s=textOf(legs,bk,o);return navigator.clipboard&&navigator.clipboard.writeText(s).then(()=>say('Copied.'),()=>say('Could not copy.'))}
      const ps=legs.map(l=>l.prob),one=new Set(legs.map(l=>l.g.id)).size===legs.length,fair=one&&ps.every(Boolean)?1/multiply(ps):0;
      if(pro()&&legs.length===1&&(detail.promo||f.promo)==='plain')recordBet(legs[0],bk,o,detail.st);
      return host.log({bonus:(detail.promo||f.promo)==='bonus',book:bk,odds:+o.toFixed(2),promo:(detail.promo||f.promo)!=='plain',stake:detail.st||'',note:(legs.length>1?'Multi: ':'')+listOf(legs)+(fair?' · fair '+fair.toFixed(2):'')});
    }
  };
  el.addEventListener('toggle',e=>{if(e.target.matches&&e.target.matches('[data-open3]')&&box.contains(e.target))openTop=e.target.open;if(e.target.matches&&e.target.matches('[data-open4]')&&box.contains(e.target))oneMore=e.target.open;if(e.target.matches&&e.target.matches('[data-open5]')&&box.contains(e.target))hitOpen=e.target.open;if(e.target.matches&&e.target.matches('[data-open]')&&box.contains(e.target))openBf=e.target.open;if(e.target.matches&&e.target.matches('[data-open2]')&&box.contains(e.target))openOff=e.target.open},true);
  el.oninput=e=>{
    if(!box.contains(e.target))return; // the preview sits in here too
    const t=e.target,d=t.dataset,n=parseFloat(t.value);
    if(d.one){if(t.type==='number')oneType(d.one,t);return}
    if(d.hit){if(t.type==='number')hitType(d.hit,t);return}
    if(d.q!=null){S.q=t.value.trim();save();clearTimeout(soon);soon=setTimeout(()=>{redo();const b=box.querySelector('.od-sheet [data-act=shut]');if(b)b.textContent='Show '+(S.way?found[S.way].length:foundN)},200);return}
    if(d.my&&t.type==='number'){if(n>=0){S.my={...S.my,[d.my]:n};save()}return}
    if(d.s==='arbT'){S.arbT=n>0?n:0;save();return later()}
    if(d.s==='kBank'){S.kBank=n>0?n:0;kMemo=null;save();tellSoon();const x=box.querySelector('#od-kt');if(x)x.textContent=kText();return}
    if(d.ot!=null)return offType(+d.ot,n||0);
    if(d.of&&t.type==='number'){if(n>=0){S.offr[S.of][d.of]=n;save();later()}return}
    if(d.c==='price'){detail.price=n||0;return renumber()}
    if(d.f&&t.type==='number'){if(n>=0){S.f[d.f]=n;save();later()}}
    else if(d.s==='pMost'){S.pMost=n>0?n:0;save();later()}
    else if(d.s&&(t.type==='number'||t.type==='range')){if(n>=0&&(n>0||!['pAmt','lBud'].includes(d.s))){S[d.s]=n;save();if(t.type==='range'){const o=box.querySelector(`[data-o="${d.s}"]`);if(o)o.textContent=sliderText(d.s)}if(/^c[A-Z]/.test(d.s)){const c=box.querySelector('#od-calc');if(c)c.innerHTML=layText()}else if(/^(total$|[pg][A-Z])/.test(d.s))later()}}
    else if(d.wt){S.custom={...S.custom,[d.wt]:+t.value};box.querySelector(`[data-w="${d.wt}"]`).textContent=t.value;save()}
  };
  el.onchange=e=>{if(drawing||!box.contains(e.target))return;const t=e.target,d=t.dataset,back_=s=>{const x=box.querySelector(s);if(x)x.focus({preventScroll:true})};
    if(d.one){if(t.type!=='number')oneType(d.one,t);return}
    if(d.hit){if(t.type!=='number')hitType(d.hit,t);return}
    if(d.q!=null)return; // oninput has done it, and a redraw here would swallow a tap elsewhere
    if(d.of&&t.tagName==='SELECT'){const o=S.offr[S.of];o[d.of]=d.of==='same'?!!t.value:t.value;if(d.of==='same')o.game='';save();draw();return back_(`[data-of="${d.of}"]`)}
    if(d.f&&t.tagName==='SELECT'){S.f[d.f]=d.f==='scan'?+t.value:d.f==='same'?!!t.value:t.value;if(d.f==='same')S.f.game='';save();draw();back_(`[data-f="${d.f}"]`)}
    else if(d.s&&t.tagName==='SELECT'){if(/^k[A-Z]/.test(d.s))tellSoon();if(d.s==='kCap')S.kPick=1;S[d.s]=typeof DEF[d.s]==='string'?t.value:+t.value;save();draw();back_(`[data-s="${d.s}"]`)}
    else if(d.tour!=null)tour(+t.value);
    else if(d.my&&t.tagName==='SELECT'){S.my={...S.my,[d.my]:d.my==='who'?t.value:+t.value};save();if(d.my==='every'&&watch&&watch.on)act1('myon',sendRules(true),async d=>takeWatch(d));else draw();back_(`[data-my=${d.my}]`)}
    else if(d.c==='promo'){detail.promo=t.value;draw();back_('[data-c=promo]')}
    else if(d.sport!=null){if(t.value){S.every=false;if(S.sport!==t.value){S.sport=t.value;S.f.game='';data=null;props={};halves={};save();load()}else{save();draw();fillUp()}}else{S.every=true;save();draw();loadWide()}back_('[data-sport]')}
    else if(t.name==='od-preset'){S.preset=t.value;save();draw();back_('[name=od-preset]:checked')}
    else if(d.chk==='arbs'){S.my={...S.my,arbs:t.checked?1:0};save()}
    else if(d.chk){S[d.chk]=t.checked;save()}
    else if(d.line){pick[d.line]=t.value;draw();back_('[data-line]')}};
  // a page that was reloaded with a bet open still holds that step, and Back would land on it and do nothing
  if(!host.demo)try{if(history.state&&history.state.od)history.replaceState({od:0},'')}catch(e){}
  // the plan screen can open the multis for an offer: openOffer('freehit' or 'oneleg')
  const openOffer=k=>{if(!OFFER[k])return;trail.length=0;try{history.replaceState({od:0},'')}catch(e){}detail=null;all=false;sheet=false;S.page='multis';offPick(k);window.scrollTo(0,0)};
  const goTo_=!host.fixed&&host.goNow?host.goNow():false,first=!host.fixed&&(goTo_||S.myFirst&&S.mySet); // their own bets come first: open that page before reading every other sport
  (host.demo?getPlan().then(()=>tour(0)):first?load(false,false,true).then(()=>getPlan(true)).then(async()=>{if(OFFER[goTo_])return openOffer(goTo_);if(!detail&&!trail.length){show({kind:'usual'});if(oneOn())askResults();await loadMine()}fillUp()}):load().then(()=>getPlan()));setInterval(()=>{if(!document.hidden&&box.offsetParent)getPlan()},30*60000);
  setInterval(()=>{if(oneOn()&&!host.demo&&detail&&detail.kind==='usual'&&!document.hidden&&box.offsetParent&&!typing())oneTick()},15000);
  setInterval(()=>{const a=box.querySelector('.od-age span');if(a&&data&&!busy&&!document.hidden&&box.offsetParent)a.textContent=ageText();if(!S.auto||busy||host.fixed||document.hidden||!box.offsetParent||!data)return;if(Date.now()-Math.max(at,tried)>=(pro()?S.auto:Math.max(2,S.auto))*60000){if(wide())loadWide(true);else load(true)}},15000);
  if(window.matchMedia)matchMedia('(min-width:900px)').addEventListener('change',()=>{if(page()==='find'&&!detail&&box.offsetParent){sheet=false;draw()}});
  // back after a while: games may have started and prices aged
  let left0=0;document.addEventListener('visibilitychange',()=>{if(document.hidden)left0=Date.now();else if(left0&&Date.now()-left0>5*60000&&data&&!scan&&!typing())draw()});
  // for the plan screen: what Bet now has on top, read from prices already here. Draws nothing and asks the feed for nothing. null = not known yet
  if(!host.demo&&!host.fixed){
    root.startOdds.now=()=>{
      if(!oneOn()||!S.mySet||!Object.keys(pulled).length&&!S.now)return null;
      const q=oneQueue(),n=S.now,x=n||oneNext(q),res=toSettle(),l=x&&x.legs[n?n.i:0],kind=n?n.stage==='ask'?'confirm':'arb':res.length?'results':x?{arbs:'arb',value:'value',bonus:'bonus',offer:'offer'}[x.w]:null,legs=q.l.reduce((a,y)=>a+y.legs.length,0);
      const need=!x||x.w==='bonus'?[]:x.legs.slice(n?n.i:0).map(y=>({book:bookName(y.b),amount:Math.max(0,Math.ceil(y.s-Math.max(0,(accts(y.b)[0]||{}).free||0)))})).filter(y=>y.amount>0&&hasFunds());
      return{kind,count:q.l.length,results:res.length,mins:Math.round(legs*1.5+(res.length?1:0)),worth:{top:x?r2(x.gain||0):0,all:r2(q.l.reduce((a,y)=>a+(y.gain||0),0))},...(l?{title:l.n,game:l.v,book:bookName(l.b),account:x.w==='bonus'?x.acct:((accts(l.b)[0]||{}).name||bookName(l.b)),stake:l.s,odds:l.p,makes:r2(x.gain||0),starts:x.t}:{}),deposit:need,bonuses:{waiting:bonuses().length,forRaces:(q.none||[]).length+bonuses().filter(b=>S.bonNo[b.id]).length},checkedAt:x&&!n?Date.now()-ageOf(x)*60000:null};
    };
    // an offer known somewhere else in the app goes straight to its multi. o: {book, kind lossback or oneleg, legs, lo, stake, sport, same, when a date, weekly}
    root.startOdds.offer=o=>{if(!oneOn())return null;const x=hitBlank({b:o.book||'bet365',kind:o.kind==='oneleg'?'oneleg':'lossback',n:o.legs||2,lo:o.lo||(o.kind==='oneleg'?2:3),stake:o.stake||30,sport:o.sport||'nfl',same:o.same!==false,rep:o.weekly?1:0,when:o.when||dayIso(now())});
      if(!x.promo){hitNew=x;hitOpen=true;root.startOdds.openNow();soft();return null}const id=hitFirst=hitAdd(x);oneTop='';root.startOdds.openNow();soft();return id};
    root.startOdds.openOffer=openOffer;
    root.startOdds.openNow=()=>{if(detail&&detail.kind==='usual')return;myEdit=false;show({kind:'usual'});if(S.mySet)loadMine();if(oneOn())askResults()};
  }
  // the best multis for an offer, with no drawing, for the one-tap and plan pages. o: {book, kind:'freehit'|'oneleg', back:'lose'|'always', sport, lo, hi, legMin, stake, same, mk, top}
  const offersFor=({kind='freehit',sport,...o}={})=>{const base=OFFER[kind];if(!base)return[];const qs=(sport?[sport]:Object.keys(pulled)).filter(v=>pulled[v]&&HAS_PLAYERS.has(v)).map(v=>({data:pulled[v].d,props:pulled[v].props,halves:{}})),x={...base,...o,promo:kind,worth:S.f.worth/100};
    return offerFind(x,qs).list.map(c=>({legs:c.legs.map(l=>({id:l.id,g:l.g,ln:l.ln,side:l.side,p:l.p,fair:1/l.prob,name:nameOf(l),link:(l.side.prices[x.book]||{}).link||''})),odds:c.guess,fair:c.fair,least:c.min,prob:c.p,value:c.val*x.stake,rough:c.rough,link:(multiGo(c.legs,x.book).x||{}).link||''}))};
  if(!ROSTER.at)fetch('odds-teams.json?v=1').then(r=>r.ok?r.json():null).then(t=>{if(t){useTeams(t);if(S.page==='multis')soft()}}).catch(()=>{}); // without it, legs from two players just get a wider price range
  return{reload:()=>load(true),tour,offerMultis:offersFor};
};
Object.assign(root.startOdds,api);
})(typeof window!=='undefined'?window:globalThis);
