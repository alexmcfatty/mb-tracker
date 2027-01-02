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
  nrl:{total:42,sm:13,st:12,games:[['Penrith Panthers','Melbourne Storm',2],['Brisbane Broncos','Sydney Roosters',-3],['Parramatta Eels','Canterbury Bulldogs',5]]},
  soccer:{total:2.8,sm:1.7,st:1.65,lg:'epl',games:[['Arsenal','Liverpool',.3],['Chelsea','Manchester City',.6],['Everton','Aston Villa',.5],['Melbourne Victory','Sydney FC',.2]]},
  tennis:{sm:10,win:1,games:[['Alex de Minaur','Taylor Fritz',.8],['Casper Ruud','Jack Draper',3],['Daria Kasatkina','Coco Gauff',7]]},
  cricket:{sm:10,win:1,games:[['Melbourne Stars','Sydney Sixers',2],['Perth Scorchers','Brisbane Heat',-1]]},
  ncaab:{total:148,sm:11,st:14,games:[['Duke','North Carolina',1.5],['Kansas','Houston',4]]}};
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
for(const sp in SPORT)GAMES[sp]=SPORT[sp].games.map(([away,home,mu],i)=>({id:'demo'+sp+i,away,home,mu,total:Math.round((SPORT[sp].total*(1+gauss()*.03))*2)/2,start:Math.ceil((now()+(1.4+i*2.3+(sp==='nfl'?20:0))*3600000)/1800000)*1800000,
  players:[0,1,2,3,4,5,6,7,8,9].map(n=>({name:FIRST[(i*5+n*3+sp.length)%16]+' '+LAST[(i*7+n*5+sp.charCodeAt(1))%16],k:[1.1,.95,.8,1.05,.9,.7,.62,.55,.84,.48][n]}))}));

const prices=(ps,o)=>{
  const out=ps.map(()=>[]),add=(b,vig,sd,t)=>{const sh=gauss()*sd,slow=!SHARP.includes(b)&&rnd()<.0022?.033*(rnd()<.5?1:-1):0;
    const off=o.off&&o.off[b]===o.i,pull=off?.006+.048*o.slip[b]:0;ps.forEach((p0,i)=>{const p=p0+Math.sign(.5-p0)*Math.min(pull,Math.abs(.5-p0)),q=Math.min(.97,Math.max(.02,p+(i?-1:1)*(sh+slow)*Math.sqrt(p*(1-p))*1.6))*(1+vig),pr=tick(1/q);if(pr>1.01)out[i].push({bookmaker:b,price:pr,read_at:iso(now()-t*1000),liquidity:{stake:Math.round(300+rnd()*4000)}})})};
  for(const b of SOFT)if(o.has?o.has[b]:rnd()<.94)add(b,b==='bet365'?.045:.045+rnd()*.025,.0035,10+rnd()*80);
  for(const b of SHARP)if(rnd()<(b==='pinnacle'?.97:o.thin?.3:.8))add(b,b==='pinnacle'?.022:.015,.004,5+rnd()*20);
  return out};
const market=(key,category,sides,ps,o={})=>{const pr=prices(ps,o);return sides.map((x,i)=>({...x,label:(x.player?x.player+' ':'')+x.name,prices:pr[i]}))};
const two=(key,category,rows)=>({key,category,outcomes:rows.flat()});
// Most bookies hang the usual line (row mid of n), some also offer the next one, and about one in nine is on a different line.
// That bookie's prices lean back towards even, as they do in real life.
const hang=(n,mid,thin)=>{const rows=[...Array(n)].map(()=>({}));for(const b of SOFT){if(rnd()>(thin?.66:.95))continue;const off=rnd()<.11,i=off?Math.min(n-1,Math.max(0,mid+(rnd()<.5?-1:1))):mid;rows[i][b]=1;if(!off&&rnd()<.16)rows[Math.min(n-1,Math.max(0,mid+(rnd()<.5?-1:1)))][b]=1;if(off){(rows.off=rows.off||{})[b]=i;(rows.slip=rows.slip||{})[b]=Math.pow(rnd(),2)}}return rows};
const wins=(g,key,mu,sm,cat)=>two(key,cat,[market(key,cat,[{name:g.home},{name:g.away}],[cdf(mu/sm),1-cdf(mu/sm)])]);
const spreads=(g,key,mu,sm,cat,n)=>{const c=-(Math.round(mu)+.5*(Math.round(mu)===0?-1:Math.sign(mu-Math.round(mu))||1));const h=hang(n,(n-1)>>1);return two(key,cat,[...Array(n)].map((_,i)=>{const L=c+(i-((n-1)>>1))*(sm>20?3:1),p=cdf((mu+L)/sm);return market(key,cat,[{name:g.home,line:L},{name:g.away,line:-L}],[p,1-p],{has:h[i],off:h.off,slip:h.slip,i})}))};
const totals=(key,T,st,cat,n)=>{const c=Math.floor(T)+.5;const h=hang(n,(n-1)>>1);return two(key,cat,[...Array(n)].map((_,i)=>{const L=c+(i-((n-1)>>1)),p=1-cdf((L-T)/st);return market(key,cat,[{name:'Over',line:L},{name:'Under',line:L}],[p,1-p],{has:h[i],off:h.off,slip:h.slip,i})}))};

const wrap=(sp,fn,ids)=>({meta:{snapshot_at:iso(now())},delay_minutes:0,credits_left:left,data:GAMES[sp].filter(g=>!ids||ids.includes(g.id)).map(g=>({id:g.id,sport:SPORT[sp].lg||sp,home:g.home,away:g.away,commence_time:iso(g.start),markets:note_(g.id,fn(g))}))});
let left=2460;const SEEN={},note_=(id,ms)=>{for(const m of ms)for(const o of m.outcomes)(SEEN[id]=SEEN[id]||{})[[m.key,o.label,o.line==null?'':o.line].join('|')]=o;return ms};const spend=n=>{left=Math.max(400,left-n)};
const pc=cdf,mainOf=(sp,g)=>{const s=SPORT[sp];if(s.win)return[wins(g,'h2h',g.mu,s.sm,'main')];
  if(sp==='soccer'){const d=.26,h=(1-d)*pc(g.mu/1.1),hd=(1-d)*pc((g.mu-1.5)/1.1)*.75;return[two('result_match_3w','main',[market('result_match_3w','main',[{name:g.home},{name:'Draw'},{name:g.away}],[h,d,1-d-h])]),two('spreads','main',[market('spreads','main',[{name:g.home,line:-1.5},{name:g.away,line:1.5}],[hd,1-hd])]),totals('total_goals_ou',g.total,s.st,'main',3)]}
  return[wins(g,'h2h',g.mu,s.sm,'main'),spreads(g,'spreads',g.mu,s.sm,'main',3),totals(sp==='nhl'?'total_goals_ou':'total_points_ou',g.total,s.st,'main',3)]};
const moreOf=(sp,g)=>{const s=SPORT[sp],h=Math.SQRT1_2,A='alternate',tt=(k,t)=>({...totals(k,t,s.st*.62,A,2),participant:k.includes('home')?g.home:g.away});
  if(sp==='nhl')return[wins(g,'1st_period_money_line',g.mu/3,s.sm*.58,A),totals('1st_period_total_goals_ou',g.total/3,s.st*.58,A,2),tt('team_totals_home_goals',(g.total+g.mu)/2),tt('team_totals_away_goals',(g.total-g.mu)/2)];
  return[wins(g,'result_1st_half_2w',g.mu*.52,s.sm*h,A),spreads(g,'spreads_1h',g.mu*.52,s.sm*h,A,2),totals('1st_half_total_points_ou',g.total*.5,s.st*h,A,2),wins(g,'result_1st_quarter_2w',g.mu*.27,s.sm*.5,A),spreads(g,'spreads_q1',g.mu*.27,s.sm*.5,A,2),totals('1st_quarter_total_points_ou',g.total*.25,s.st*.5,A,2),tt('team_totals_home',(g.total+g.mu)/2),tt('team_totals_away',(g.total-g.mu)/2)]};
const meanOf=(sp,g,p,st)=>STATS[sp][st][0]*p.k*(1+((g.id.charCodeAt(g.id.length-1)*7+p.name.length*3)%9-4)*.02);
function playersOf(sp,g){
  return Object.keys(STATS[sp]||{}).map(st=>two(st+'_ou','player',g.players.flatMap((p,n)=>{
    // one thrower, two runners and three catchers a side is close enough for the NFL
    if(sp==='nfl'&&(/passing/.test(st)?n%3!==0:/rushing/.test(st)?n%3!==1:n%3===0))return[];
    const m=meanOf(sp,g,p,st),sd=Math.max(.7,m*STATS[sp][st][1]),c=Math.max(.5,Math.floor(m)+.5),gap=m>100?5:m>40?3:1;
    const Ls=[c-gap,c,c+gap].filter(L=>L>0),h=hang(Ls.length,Ls.indexOf(c),true);return Ls.map((L,i)=>{const q=Math.min(.95,Math.max(.05,1-cdf((L-m)/sd)));return market(st,'player',[{name:'Over',line:L,player:p.name},{name:'Under',line:L,player:p.name}],[q,1-q],{thin:true,has:h[i],off:h.off,slip:h.slip,i})})})));
}
// a made-up two months of notes for the Best times page
const PAT={since:'2026-11-09',ahead:[[96,64,22,.041,.027],[48,88,31,.036,.021],[24,120,44,.034,.024],[3,190,60,.031,.019],[0,140,70,.029,.022]].map(([bucket,bets,games,seen,held])=>({sport:'nfl',kind:'players',bucket,bets,games,seen:seen*bets,held:held*bets,beat:Math.round(bets*.66)})),books:[['sportsbet',84,.031,58],['tab',112,.026,74],['pointsbet',61,.022,39],['ladbrokes',47,.009,25],['unibet',52,-.004,24]].map(([book,bets,held,beat])=>({book,kind:'players',bets,held:held*bets,beat})),days:54,weeks:8,bets:612,repeats:[['sportsbet','nfl','players','player_receptions',31,7,.036,55],['tab','nba','players','player_rebounds',44,6,.031,40],['pointsbet','nba','players','player_made_threes',27,6,.042,25],['ladbrokes','soccer','h2h','',18,5,.029,180],['unibet','tennis','h2h','',22,5,.033,70],['betr','nbl','totals','',9,3,.027,35],['bet365','nhl','players','player_shots_on_goal',7,2,.038,15]].map(([book,sport,kind,stat,bets,weeks,edge,mins])=>({book,sport,kind,stat,bets,weeks,edge,mins})),
  times:['nba','nfl','soccer','tennis'].flatMap((sport,a)=>['h2h','spreads','totals','players'].flatMap((kind,k)=>[1,2,3,4,5,6,7].flatMap((dow,d)=>[0,3,12,24,48].map((bucket,b)=>({sport,kind,dow,bucket,looks:60,finds:Math.round((k===3?9:2)*[1,1.7,1.4,1,.8,.6,.7][d]*[.5,.9,1.5,1.2,.8][b]*(1+a*.1))})))))};
const name=g=>g.away+' at '+g.home;
function promos(){
  const out=[],add=(sp,g,book,label,legs,price,was)=>out.push({id:'pr'+out.length,bookmaker:book,type:was?'bet_boost':'special',label,title:legs.join(' / '),legs,price,was_price:was,sport:sp,event_id:g.id,event_name:name(g),home:g.home,away:g.away,commence_time:iso(g.start)});
  GAMES.nbl.forEach((g,i)=>{const[a,b,c]=g.players;add('nbl',g,'bet365','Bet Boost',[a.name+' 20+ points',b.name+' 6+ rebounds',g.home+' to win'],[6.5,5,7.5][i],[5,4.4,6.5][i]);if(i<2)add('nbl',g,'bet365','Bet Boost',[c.name+' 15+ points',g.away+' to win'],[4.2,3.6][i],[3.75,3.5][i])});
  GAMES.nba.slice(0,2).forEach((g,i)=>add('nba',g,'bet365','Bet Boost',[g.players[0].name+' 25+ points',g.players[1].name+' 8+ assists'],[5.5,4][i],[4.33,3.75][i]));
  GAMES.nba.slice(0,4).forEach((g,i)=>add('nba',g,'dabble','Dabble Special',[g.players[i].name+' and '+g.players[i+1].name+' 20+ points each'],[3.4,2.9,4.5,3.1][i],null));
  return out}
function pickem(sp){
  const out=[];for(const g of GAMES[sp]||[])for(const p of g.players)for(const st of Object.keys(STATS[sp]||{}).filter(k=>WORDS[k])){
    const m=meanOf(sp,g,p,st),L=Math.max(.5,Math.floor(m)+.5),boost=rnd(),over=1-cdf((L-m)/Math.max(.7,m*STATS[sp][st][1]));if(Math.abs(over-.5)>.05)continue;
    out.push({id:'pk'+out.length,bookmaker:'dabble',sport:sp,event_id:g.id,event_name:name(g),home:g.home,away:g.away,commence_time:iso(g.start),player:p.name,team:'',stat:WORDS[st],line:L,sides:[{label:'More',price:null,payout_factor:boost>.9?1.05:1,type:boost>.9?'boosted':'standard'},{label:'Less',price:null,payout_factor:boost<.1?.85:1,type:boost<.1?'shielded':'standard'}]})}
  return out}
// bets "logged" over the last few weeks, some still waiting for a closing price
function placed(){
  const out=[];for(let i=0;i<64;i++){const sp=pickOf(['nba','nba','nbl','nfl']),g=pickOf(GAMES[sp]),p=pickOf(g.players),wait=i<4,done=i>6,st=pickOf(['Over 24.5 points','Under 6.5 assists','Over 8.5 rebounds','Over 2.5 threes']),win=!done||sp==='nfl'||rnd()<.4,o=tick(1.7+rnd()*1.3);
    out.push({id:(done?'old'+i:g.id+(wait?'':'x'))+'|h2h||||'+g.home,eid:g.id+(wait?'':'x'),sport:sp,start:iso(wait?g.start:now()-(i-3)*7*3600000),book:pickOf(['bet365','sportsbet','tab','ladbrokes','dabble','pointsbet']),odds:win&&!done?tick(1/cdf(g.mu/SPORT[sp].sm)):o,name:win?g.home+' to win':p.name+' '+st,keys:['h2h'],...(done?{clv:.014+gauss()*.035}:{})})}
  return out.filter((x,i,a)=>a.findIndex(y=>y.id===x.id)===i)}

const TOUR=[ // the short tour first. The ones marked extra are only in its menu
  {name:'Everything worth a look',text:'Each card says what to bet, where, and what it makes. Tap Arbs or Value bets to see just those. A real day is quieter than this.',set:{page:'find',every:true,way:'',book:'',betMk:'',hours:24,minEv:2,maxOdds:4,agree:0,sort:'best',total:100}},
  {name:"Today's list",text:'Say how much you want to bet today. It picks the best ones, splits the money, and groups them by bookie so you place them in one go.',set:{page:'find',every:true,way:'',list:[],lBud:400,lMix:'both',lBook:'',lCash:0},tap:['[data-act=list]','[data-act=lfill]']},
  {name:'Value bets',text:'Every price that beats fair. A blue tag means two sharp prices both say so. Tap one for the stake and every other bookie.',set:{page:'find',every:true,way:'value'}},
  {name:'Arbs',text:'Both sides at two bookies, with the stake for each, so you win whoever wins. Change the total stake in Filters.',set:{page:'find',every:true,way:'arbs'}},
  {name:'Cash in a bonus bet',text:'Say what you have and where. It finds the pair of bets that keeps the most of it, whoever wins.',set:{page:'promos',every:true,pT:'bonus',pBook:'bet365',pAmt:50,pLo:2,pMine:0}},
  {name:'Every bookie on one screen',text:'One row for each game, one column for each bookie. Green beats fair. Amber is a different line. Swipe the table for more.',set:{page:'games',sport:'nba',market:'spreads',cv:'all',cg:'',book:''}},
  {name:'One player up close',text:'The best price each side, every bookie on this line, and anyone on a different line underneath.',set:{page:'games',sport:'nba',market:'players',stat:'player_points',cv:'all',cg:0,book:''},tap:['.od-board td.diff button,.od-board td button']},
  {name:'Find a 2 leg multi at bet365',text:'The finder you have now, with live prices, halves and team totals added.',set:{page:'multis',sport:'nba',f:{n:2,lo:2,hi:4}}},
  {name:'What could this make?',text:'Move the sliders for an average month, a bad month, and the chance of losing. Under it is which ways really hold up.',set:{page:'plan',ptab:'expect',gBets:10,gStake:50,gEdge:3,gHold:50,gOdds:2.4}},
  {name:'Your usual bets',text:'Set what you always take once. Then this screen is only bets that fit, ready to place, and your phone gets a message when a new one turns up.',set:{page:'find',every:true,way:'',book:'',mySet:1,my:{sports:['nba','nfl','nbl','soccer'],kinds:['h2h','spreads','totals','players'],who:'any',minEv:2,minOdds:1.5,maxOdds:4,hours:48,stake:50,from:7,to:23,every:10}},tap:['[data-act=usual]']},
  {extra:1,name:'Easier lines',text:'Most bookies have 26.5 and one has 24.5 at the same price. This finds them and says which side it helps.',set:{page:'find',every:true,way:'lines'}},
  {extra:1,name:'Boosts',text:'How much each price went up, and a rough guess at what is left after the bookie takes its cut.',set:{page:'find',every:true,way:'boosts'}},
  {extra:1,name:"Dabble Pick'em",text:'The best 3 legs to enter together at Dabble, then every other good one.',set:{page:'find',every:true,way:'pickem'}},
  {extra:1,name:'Middles',text:'Two lines with a gap between them. Most cost a little, and both bets win when it lands in the gap.',set:{page:'find',every:true,way:'middles'}},
  {extra:1,name:'Bonus back if it loses',text:'The same for the other kinds of offer: bonus back, odds boosts, and deposit turnover.',set:{page:'promos',every:true,pT:'lossback',pBook:'sportsbet',pAmt:50,pLo:1.8,pMine:0}},
  {extra:1,name:'Every player, every bookie',text:'Pick a stat, then a game. Tap any price to open that player.',set:{page:'games',sport:'nba',market:'players',stat:'player_points',cv:'all',cg:0,book:''}},
  {extra:1,name:'Same game multi with a bonus bet',text:'Three legs from one game, 5 to 9 odds, ranked by how much of the bonus you keep.',set:{page:'multis',sport:'nba',f:{n:3,lo:5,hi:9,same:true,promo:'bonus',mk:['h2h','spreads','totals','players','more']}}},
  {extra:1,name:'Inside one multi',text:'Swap a leg, or type the price bet365 really gives you. Log it fills your bet form.',set:{page:'multis',sport:'nba',f:{n:2,lo:2,hi:4}},tap:['#od-res [data-act=multi]']},
  {extra:1,name:'Best times to bet',text:'Which bookies make the same mistake week after week, and which day good prices turn up. Made-up numbers here. The real one fills in over time.',set:{page:'plan',ptab:'when',wSport:'',wKind:''}},
  {extra:1,name:'Are your bets any good?',text:'Fills up by itself from bets you send to the log.',set:{page:'plan',ptab:'mine'}}];

root.oddsDemo=h=>{
  const old=[['sportsbet','Brown Over 24.5 points',110,2.1,'won'],['tab','Celtics to win',85,1.9,'lost'],['unibet','Green Under 7.5 rebounds',60,2.05,'won']].map(([book,name,stake,odds,result],i)=>({id:'o'+i,book,name,stake,odds,start:iso(now()-9*3600000),ref:{e:'x',m:'h2h',l:name,n:null},result}));
  const bons=[['sportsbet',50],['tab',25]].map(([book,amt],i)=>({id:'bn'+i,acc:'',book,label:root.startOdds.bookName(book),amt,at:iso(now()-(3-i)*864e5),used:false}));
  const mine=[],mem={_placed:placed()};let watch={on:false,connected:true,notes:false};const A=root.startOdds.oddsFromArbifold,wait=x=>new Promise(ok=>setTimeout(()=>ok(x),120));
  const g=GAMES.nba[1],p=g.players[0];
  return{key:'',say:h.say,bank:()=>(h.bank&&h.bank())||5000,frac:h.frac,open:h.open,worth:h.worth,bookies:h.bookies,money:()=>SOFT.map((name,i)=>({name,bal:[180,95,60,140,110,75,0,45,0,90,55,0,30][i]*(h.one&&h.one()?6:1),wait:mine.filter(b=>b.book===name&&!b.gone).reduce((a,b)=>a+b.stake,0)})),
    // the one tap screen, with bets kept only until the page closes
    one:h.one,save:b=>{const id='d'+mine.length;mine.push({...b,id});return id},unsave:ids=>{ids.forEach(i=>{const b=mine.find(x=>x.id===i);if(b)b.gone=1});return true},
    promos:()=>[{id:'p1',name:'Free Hit'},{id:'p2',name:'3 Leg 1 Fail'}],bonuses:()=>h.one&&h.one()?bons:[],bonusUse:x=>{const b=bons.find(y=>y.id===x.id);if(b)b.used=true;return x.id},bonusBack:ids=>{bons.forEach(b=>{if(ids.includes(b.id))b.used=false});return true},
    settle:l=>{l.forEach(r=>{const b=old.find(x=>x.id===r.id);if(b)b.done=1});return l.length},waiting:()=>h.one?old.filter(b=>!b.done):[],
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
      if(b.grade)return wait({graded:b.grade.map(x=>({id:x.id,status:'graded',result:old.find(o=>o.id===x.id).result}))});
      if(b.patterns)return wait({patterns:PAT});
      if(b.watch){if(b.watch.save)watch={...watch,...b.watch.save};if(typeof b.watch.notes==='boolean')watch.notes=b.watch.notes;return wait(b.watch.test?{ok:true}:{watch})}
      throw new Error('Not part of the preview.')},
    demo:{close:h.close,tour:TOUR,alert:`This bet fits what you normally take\n\nBet $50 at Sportsbet\n${p.name} Over 26.5 points\n2.10, still good down to 2.04 (+5.0%)\n${g.away} at ${g.home}, Sat 2:00 pm\n\nCheck the price first. Skip it if it has dropped below the "good down to" price.`}};
};
})(window);
