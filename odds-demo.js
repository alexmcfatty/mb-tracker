// A made-up odds feed for the Odds tab's preview. It answers in the real feed's own shape, so the preview runs the real code.
// Teams are real, every player and every price is invented, and nothing here talks to the internet or saves anything.
(function(root){
'use strict';
let seed=20270101;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647},gauss=()=>Math.sqrt(-2*Math.log(rnd()||1e-9))*Math.cos(6.28318*rnd()),pickOf=a=>a[Math.floor(rnd()*a.length)];
const cdf=z=>{const t=1/(1+.2316419*Math.abs(z)),d=.3989423*Math.exp(-z*z/2),p=d*t*(.3193815+t*(-.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return z>0?1-p:p};
const SOFT=['bet365','sportsbet','tab','ladbrokes','neds','unibet','pointsbet','betr','betright','dabble','palmerbet','tabtouch','swiftbet'],SHARP=['pinnacle','kalshi','polymarket'];
// name, usual total, spread of the final margin, spread of the total, games: [away, home, home's expected margin]
const SPORT={
  nba:{total:228,sm:12,st:18,games:[['Boston Celtics','New York Knicks',-2.4],['Los Angeles Lakers','Denver Nuggets',5.2],['Golden State Warriors','Phoenix Suns',1.1],['Milwaukee Bucks','Miami Heat',-1.6],['Dallas Mavericks','Oklahoma City Thunder',8.3],['Philadelphia 76ers','Cleveland Cavaliers',6.1],['Chicago Bulls','Atlanta Hawks',2.7]]},
  nbl:{total:182,sm:11,st:15,games:[['Perth Wildcats','Sydney Kings',3.2],['Melbourne United','Adelaide 36ers',-2.8],['Tasmania JackJumpers','Illawarra Hawks',4.4]]},
  nfl:{total:45,sm:12.5,st:13,games:[['Kansas City Chiefs','Buffalo Bills',1.4],['Green Bay Packers','Detroit Lions',4.1],['San Francisco 49ers','Seattle Seahawks',-1.8],['Dallas Cowboys','Philadelphia Eagles',6.2]]},
  nhl:{total:6,sm:2.3,st:2.3,games:[['Toronto Maple Leafs','Boston Bruins',.2],['Edmonton Oilers','Vegas Golden Knights',.3],['New York Rangers','Florida Panthers',.6]]},
  afl:{total:168,sm:34,st:28,games:[['Collingwood','Carlton',3],['Geelong','Brisbane Lions',9],['Sydney Swans','Melbourne',-12]]},
  nrl:{total:42,sm:13,st:12,games:[['Penrith Panthers','Melbourne Storm',2],['Brisbane Broncos','Sydney Roosters',-3],['Parramatta Eels','Canterbury Bulldogs',5]]}};
const FIRST=['Jalen','Marcus','Tyrese','Devin','Andre','Cam','Isaiah','Malik','Jordan','Trey','Noah','Eli','Dre','Kobe','Xavier','Miles'],LAST=['Carter','Whitlock','Bennett','Okafor','Hayes','Mercer','Dalton','Rhodes','Ellison','Vaughn','Pryor','Sutton','Langley','Boone','Archer','Tate'];
// stat: [average for a star, spread as a share of the average]
const STATS={nba:{player_points:[24,.3],player_rebounds:[8,.38],player_assists:[6.5,.4],player_made_threes:[2.8,.55],player_points_rebounds_assists:[36,.25],player_points_assists:[30,.27],player_points_rebounds:[31,.27],player_steals:[1.3,.8],player_blocks:[1.1,.8]},
  nfl:{player_passing_yards:[248,.27],player_rushing_yards:[66,.45],player_receiving_yards:[62,.5],player_receptions:[5.2,.4],player_passing_touchdowns:[1.7,.6]},
  nhl:{player_shots_on_goal:[3.1,.5],player_points:[.9,.9]}};
STATS.nbl=Object.fromEntries(Object.entries(STATS.nba).map(([k,[m,s]])=>[k,[m*.8,s]]));
const WORDS={player_points:'Points',player_rebounds:'Rebounds',player_assists:'Assists',player_made_threes:'Threes',player_points_rebounds_assists:'Points + Rebounds + Assists',player_passing_yards:'Passing Yards',player_rushing_yards:'Rushing Yards',player_receiving_yards:'Receiving Yards',player_receptions:'Receptions',player_shots_on_goal:'Shots On Goal'};
const now=()=>Date.now(),iso=t=>new Date(t).toISOString(),tick=o=>o<5?Math.round(o*100)/100:o<10?Math.round(o*20)/20:Math.round(o*2)/2;

// every game gets a fixed story (who is better, who plays), and each look at it gets slightly moved prices
const GAMES={};
for(const sp in SPORT)GAMES[sp]=SPORT[sp].games.map(([away,home,mu],i)=>({id:'demo'+sp+i,away,home,mu,total:Math.round((SPORT[sp].total*(1+gauss()*.03))*2)/2,start:now()+(1.4+i*2.3+(sp==='nfl'?20:0))*3600000,
  players:[0,1,2,3,4,5,6,7,8,9].map(n=>({name:FIRST[(i*5+n*3+sp.length)%16]+' '+LAST[(i*7+n*5+sp.charCodeAt(1))%16],k:[1.1,.95,.8,1.05,.9,.7,.62,.55,.84,.48][n]}))}));

const prices=(ps,o)=>{
  const out=ps.map(()=>[]),add=(b,vig,sd,t)=>{const sh=gauss()*sd,slow=!SHARP.includes(b)&&rnd()<.007?.045*(rnd()<.5?1:-1):0;
    const lean=o.off&&o.off[b]===o.i?(b.length%3?.4:1):0;ps.forEach((p0,i)=>{const p=p0*(1-lean)+.5*lean,q=Math.min(.97,Math.max(.02,p+(i?-1:1)*(sh+slow)*Math.sqrt(p*(1-p))*1.6))*(1+vig),pr=tick(1/q);if(pr>1.01)out[i].push({bookmaker:b,price:pr,read_at:iso(now()-t*1000)})})};
  for(const b of SOFT)if(o.has?o.has[b]:rnd()<.94)add(b,b==='bet365'?.045:.045+rnd()*.025,.0065,10+rnd()*80);
  for(const b of SHARP)if(rnd()<(b==='pinnacle'?.97:o.thin?.3:.8))add(b,b==='pinnacle'?.022:.015,.004,5+rnd()*20);
  return out};
const market=(key,category,sides,ps,o={})=>{const pr=prices(ps,o);return sides.map((x,i)=>({...x,label:(x.player?x.player+' ':'')+x.name,prices:pr[i]}))};
const two=(key,category,rows)=>({key,category,outcomes:rows.flat()});
// Most bookies hang the usual line (row mid of n), some also offer the next one, and about one in nine is on a different line.
// That bookie's prices lean back towards even, as they do in real life.
const hang=(n,mid,thin)=>{const rows=[...Array(n)].map(()=>({}));for(const b of SOFT){if(rnd()>(thin?.66:.95))continue;const off=rnd()<.11,i=off?Math.min(n-1,Math.max(0,mid+(rnd()<.5?-1:1))):mid;rows[i][b]=1;if(!off&&rnd()<.16)rows[Math.min(n-1,Math.max(0,mid+(rnd()<.5?-1:1)))][b]=1;if(off)(rows.off=rows.off||{})[b]=i}return rows};
const wins=(g,key,mu,sm,cat)=>two(key,cat,[market(key,cat,[{name:g.home},{name:g.away}],[cdf(mu/sm),1-cdf(mu/sm)])]);
const spreads=(g,key,mu,sm,cat,n)=>{const c=-(Math.round(mu)+.5*(Math.round(mu)===0?-1:Math.sign(mu-Math.round(mu))||1));const h=hang(n,(n-1)>>1);return two(key,cat,[...Array(n)].map((_,i)=>{const L=c+(i-((n-1)>>1))*(sm>20?3:1),p=cdf((mu+L)/sm);return market(key,cat,[{name:g.home,line:L},{name:g.away,line:-L}],[p,1-p],{has:h[i],off:h.off,i})}))};
const totals=(key,T,st,cat,n)=>{const c=Math.floor(T)+.5;const h=hang(n,(n-1)>>1);return two(key,cat,[...Array(n)].map((_,i)=>{const L=c+(i-((n-1)>>1)),p=1-cdf((L-T)/st);return market(key,cat,[{name:'Over',line:L},{name:'Under',line:L}],[p,1-p],{has:h[i],off:h.off,i})}))};

const wrap=(sp,fn,ids)=>({meta:{snapshot_at:iso(now())},delay_minutes:0,credits_left:left,data:GAMES[sp].filter(g=>!ids||ids.includes(g.id)).map(g=>({id:g.id,home:g.home,away:g.away,commence_time:iso(g.start),markets:note_(g.id,fn(g))}))});
let left=2460;const SEEN={},note_=(id,ms)=>{for(const m of ms)for(const o of m.outcomes)(SEEN[id]=SEEN[id]||{})[[m.key,o.label,o.line==null?'':o.line].join('|')]=o;return ms};const spend=n=>{left=Math.max(400,left-n)};
const mainOf=(sp,g)=>{const s=SPORT[sp];return[wins(g,'h2h',g.mu,s.sm,'main'),spreads(g,'spreads',g.mu,s.sm,'main',3),totals(sp==='nhl'?'total_goals_ou':'total_points_ou',g.total,s.st,'main',3)]};
const moreOf=(sp,g)=>{const s=SPORT[sp],h=Math.SQRT1_2,A='alternate',tt=(k,t)=>({...totals(k,t,s.st*.62,A,2),participant:k.includes('home')?g.home:g.away});
  if(sp==='nhl')return[wins(g,'1st_period_money_line',g.mu/3,s.sm*.58,A),totals('1st_period_total_goals_ou',g.total/3,s.st*.58,A,2),tt('team_totals_home_goals',(g.total+g.mu)/2),tt('team_totals_away_goals',(g.total-g.mu)/2)];
  return[wins(g,'result_1st_half_2w',g.mu*.52,s.sm*h,A),spreads(g,'spreads_1h',g.mu*.52,s.sm*h,A,2),totals('1st_half_total_points_ou',g.total*.5,s.st*h,A,2),wins(g,'result_1st_quarter_2w',g.mu*.27,s.sm*.5,A),spreads(g,'spreads_q1',g.mu*.27,s.sm*.5,A,2),totals('1st_quarter_total_points_ou',g.total*.25,s.st*.5,A,2),tt('team_totals_home',(g.total+g.mu)/2),tt('team_totals_away',(g.total-g.mu)/2)]};
const meanOf=(sp,g,p,st)=>STATS[sp][st][0]*p.k*(1+((g.id.charCodeAt(g.id.length-1)*7+p.name.length*3)%9-4)*.02);
function playersOf(sp,g){
  return Object.keys(STATS[sp]||{}).map(st=>two(st+'_ou','player',g.players.flatMap((p,n)=>{
    // one thrower, two runners and three catchers a side is close enough for the NFL
    if(sp==='nfl'&&(/passing/.test(st)?n%3!==0:/rushing/.test(st)?n%3!==1:n%3===0))return[];
    const m=meanOf(sp,g,p,st),sd=Math.max(.7,m*STATS[sp][st][1]),c=Math.max(.5,Math.floor(m)+.5),gap=m>100?5:m>40?3:1;
    const Ls=[c-gap,c,c+gap].filter(L=>L>0),h=hang(Ls.length,Ls.indexOf(c),true);return Ls.map((L,i)=>{const q=Math.min(.95,Math.max(.05,1-cdf((L-m)/sd)));return market(st,'player',[{name:'Over',line:L,player:p.name},{name:'Under',line:L,player:p.name}],[q,1-q],{thin:true,has:h[i],off:h.off,i})})})));
}
const name=g=>g.away+' at '+g.home;
function promos(){
  const out=[],add=(sp,g,book,label,legs,price,was)=>out.push({id:'pr'+out.length,bookmaker:book,type:was?'bet_boost':'special',label,title:legs.join(' / '),legs,price,was_price:was,sport:sp,event_id:g.id,event_name:name(g),home:g.home,away:g.away,commence_time:iso(g.start)});
  GAMES.nbl.forEach((g,i)=>{const[a,b,c]=g.players;add('nbl',g,'bet365','Bet Boost',[a.name+' 20+ points',b.name+' 6+ rebounds',g.home+' to win'],[6.5,5,7.5][i],[5,4.4,6.5][i]);if(i<2)add('nbl',g,'bet365','Bet Boost',[c.name+' 15+ points',g.away+' to win'],[4.2,3.6][i],[3.75,3.5][i])});
  GAMES.nba.slice(0,2).forEach((g,i)=>add('nba',g,'bet365','Bet Boost',[g.players[0].name+' 25+ points',g.players[1].name+' 8+ assists'],[5.5,4][i],[4.33,3.75][i]));
  GAMES.nba.slice(0,4).forEach((g,i)=>add('nba',g,'dabble','Dabble Special',[g.players[i].name+' and '+g.players[i+1].name+' 20+ points each'],[3.4,2.9,4.5,3.1][i],null));
  return out}
function pickem(sp){
  const out=[];for(const g of GAMES[sp]||[])for(const p of g.players)for(const st of Object.keys(STATS[sp]||{}).filter(k=>WORDS[k])){
    const m=meanOf(sp,g,p,st),L=Math.max(.5,Math.floor(m)+.5),boost=rnd(),over=1-cdf((L-m)/Math.max(.7,m*STATS[sp][st][1]));if(Math.abs(over-.5)>.07)continue;
    out.push({id:'pk'+out.length,bookmaker:'dabble',sport:sp,event_id:g.id,event_name:name(g),home:g.home,away:g.away,commence_time:iso(g.start),player:p.name,team:'',stat:WORDS[st],line:L,sides:[{label:'More',price:null,payout_factor:boost>.9?1.15:1,type:boost>.9?'boosted':'standard'},{label:'Less',price:null,payout_factor:boost<.1?.85:1,type:boost<.1?'shielded':'standard'}]})}
  return out}
// bets "logged" over the last few weeks, some still waiting for a closing price
function placed(){
  const out=[];for(let i=0;i<64;i++){const sp=pickOf(['nba','nba','nbl','nfl']),g=pickOf(GAMES[sp]),p=pickOf(g.players),wait=i<4,done=i>6,st=pickOf(['Over 24.5 points','Under 6.5 assists','Over 8.5 rebounds','Over 2.5 threes']),win=!done||sp==='nfl'||rnd()<.4,o=tick(1.7+rnd()*1.3);
    out.push({id:(done?'old'+i:g.id+(wait?'':'x'))+'|h2h||||'+g.home,eid:g.id+(wait?'':'x'),sport:sp,start:iso(wait?g.start:now()-(i-3)*7*3600000),book:pickOf(['bet365','sportsbet','tab','ladbrokes','dabble','pointsbet']),odds:win&&!done?tick(1/cdf(g.mu/SPORT[sp].sm)):o,name:win?g.home+' to win':p.name+' '+st,keys:['h2h'],...(done?{clv:.014+gauss()*.035}:{})})}
  return out.filter((x,i,a)=>a.findIndex(y=>y.id===x.id)===i)}

const TOUR=[
  {name:'Every bookie on one screen',text:'One row for each game, one column for each bookie. Green means the price beats fair. Amber means that bookie is on a different line. Swipe the table sideways for more bookies.',set:{page:'games',sport:'nba',market:'spreads',cv:'all',cg:'',book:''}},
  {name:'A bookie with a different line',text:'Say most bookies have 26.5 points and one has 24.5. This finds every one of those, says which side it helps, and puts the ones that also pay the same or more at the top.',set:{page:'games',sport:'nba',market:'players',stat:'player_points',cv:'diff',cg:'',book:''}},
  {name:'Every player, every bookie',text:'Pick a stat, then a game. Every player is a row, with each bookie\'s own line and both prices. Tap any price to open that player.',set:{page:'games',sport:'nba',market:'players',stat:'player_points',cv:'all',cg:0,book:''}},
  {name:'Find a 2 leg multi at bet365',text:'The same finder you have now, but prices have no delay and it also knows halves, quarters and team totals. Tap any multi to see why it is good.',set:{page:'multis',sport:'nba',f:{n:2,lo:2,hi:4}}},
  {name:'Same game multi with a bonus bet',text:'Three legs from one game, 5 to 9 odds, ranked by how much of the bonus you keep.',set:{page:'multis',sport:'nba',f:{n:3,lo:5,hi:9,same:true,promo:'bonus',mk:['h2h','spreads','totals','players','more']}}},
  {name:'Inside one multi',text:'Swap a leg, type the price bet365 really gives you, and see the edge and a suggested stake. Log it fills your bet form.',set:{page:'multis',sport:'nba',f:{n:2,lo:2,hi:4}},tap:['#od-res [data-act=multi]']},
  {name:'Best bets',text:'Every single bet that beats the fair price, players and halves included. This is the part closest to Bet Sniper\'s benchmark EV.',set:{page:'bets',sport:'nba',book:'',betMk:'',minEv:2,maxOdds:4,hours:24}},
  {name:'Halves, quarters and team totals',text:'The same table for the first half, first quarter or one team\'s points. The free version leaves these out.',set:{page:'games',sport:'nba',market:'more',part:'spreads_1h',cv:'all',cg:'',book:''}},
  {name:'One player up close',text:'The best price on each side, every bookie on this line, and anyone on a different line underneath. Tap one of those to jump to its line.',set:{page:'games',sport:'nba',market:'players',stat:'player_points',cv:'all',cg:0,book:''},tap:['.od-board td.diff button,.od-board td button']},
  {name:'Arbs and low holds',text:'Back both sides at two bookies and lock in a profit. Low holds are the cheapest way to turn money over. Change the total stake and both stakes follow.',set:{page:'extras',sport:'nba',tool:'arbs',total:100,book:''}},
  {name:'Middles',text:'Two different lines with a gap between them. You lose a little most of the time and win both bets when it lands in the gap.',set:{page:'extras',sport:'nba',tool:'middles',book:''}},
  {name:'bet365 boosts',text:'Every bet365 boost with how much it was really boosted by, plus Dabble specials. Mostly NBL games.',set:{page:'extras',sport:'nbl',tool:'boosts'},tap:['[data-act=boosts]']},
  {name:"Dabble Pick'em",text:'The best legs on the board, checked against the other bookies.',set:{page:'extras',sport:'nba',tool:'pickem'},tap:['[data-act=picks]']},
  {name:'Did you beat the closing price?',text:'Beating the last price before the game, over lots of bets, is the best sign your bets are good. This fills up from bets you send to the log.',set:{page:'extras',sport:'nba',tool:'closing'}},
  {name:'Phone alerts',text:'A Telegram message when a good bet turns up, so you do not have to sit here refreshing. Try the switch, it does nothing in the preview.',set:{page:'settings',sport:'nba',minEv:2,maxOdds:4}}];

root.oddsDemo=h=>{
  const mem={_placed:placed()};let watch={on:false,sports:['nba','nfl'],every:10};const A=root.startOdds.oddsFromArbifold,wait=x=>new Promise(ok=>setTimeout(()=>ok(x),120));
  const g=GAMES.nba[1],p=g.players[0];
  return{key:'',say:h.say,kelly:h.kelly,worth:h.worth,bookies:h.bookies,
    store:{get:async k=>mem[k]||null,set:async(k,v)=>{if(k==='_placed')mem[k]=v}},
    log:b=>h.say('In the real tab this fills in your bet form: '+root.startOdds.bookName(b.book)+' at '+b.odds+'.'),
    load:sp=>{spend(3);return wait(A(wrap(sp,x=>mainOf(sp,x))))},
    players:(sp,ids)=>wait(A(wrap(sp,x=>playersOf(sp,x),ids))),
    quote:async(id,legs)=>wait({quoted:['sportsbet','tab','ladbrokes','pointsbet'].map((b,i)=>({bookmaker:b,price:tick(legs.reduce((a,l)=>{const o=(SEEN[id]||{})[[l.market,l.label,l.line==null?'':l.line].join('|')],x=o&&(o.prices.find(y=>y.bookmaker===b)||o.prices[0]);return a*(x?x.price:1.9)},1)*(.86+i*.035))})),refused:[{bookmaker:'betr',reason:'timeout'}]}),
    feed:async b=>{
      if(b.usage)return{plan:'starter',categories:['main','player','alternate'],delay_s:0,credits_remaining:left,unlock:{plan:'starter',base_plan:'free',until:iso(now()+23.9*3600000)}};
      if(b.promos){spend(3);return wait({promos:promos(),credits_left:left})}
      if(b.pickem){spend(8);return wait({lines:pickem(b.pickem),credits_left:left})}
      if(b.more){spend(4);return wait(wrap(b.sport,x=>moreOf(b.sport,x),b.events))}
      if(b.full){spend(4);return wait(wrap(b.sport,x=>playersOf(b.sport,x),b.events))}
      if(b.closing){spend(1);const id=b.closing.event.replace(/x$/,''),r=wrap(b.closing.sport,x=>mainOf(b.closing.sport,x),[id]);r.data.forEach(e=>{e.id=b.closing.event});return wait(r)}
      if(b.watch){if(b.watch.save)watch={...watch,...b.watch.save};return wait(b.watch.test?{ok:true}:{watch})}
      throw new Error('Not part of the preview.')},
    demo:{close:h.close,tour:TOUR,alert:`2 bets above fair price\n\n+5.2%  ${p.name} Over 26.5 points\n2.10 at sportsbet (fair 2.00)\n${g.away} at ${g.home}, Sat 2:00 pm\n\n+3.4%  ${g.home} -4.5\n1.97 at tab (fair 1.91)\n${g.away} at ${g.home}, Sat 2:00 pm\n\nCheck the price is still there before you bet.`}};
};
})(window);
