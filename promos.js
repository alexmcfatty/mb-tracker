// The bookie list and the promos each bookie normally runs, used by both apps. Supabase: bookies.sql and promo_routine.sql.
// Students: Balances > All bookies, with Today's promos inside. Coaches: dashboard > Stats > Bookie list.
// Nothing here reads or changes a student's bets, balances or settings.
(function(){
const DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],FULL=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const COLS='id,bookie,promo,days,sport,app_only,max_stake,ev,from_month,to_month,note,live';
const BCOLS='id,name,general,stars,status,website,app_only,has,why,signup,care,expiry,min_runners,owner,checked_at,live,top_line';
const e=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
// Shown above the whole list unless a coach has written their own
const TOP='Our most recent info. Bookies change things, so it\'s all subject to change.';
const $=id=>document.getElementById(id);
const todayNo=()=>new Date().getDay()||7;
const inSeason=(p,m)=>!p.from_month||(p.from_month<=p.to_month?m>=p.from_month&&m<=p.to_month:m>=p.from_month||m<=p.to_month);
const and=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a[a.length-1];
function dayText(d){
  if(!d.length)return'Day changes';
  if(d.length===7)return'Every day';
  const run=d.length>2&&d.every((x,i)=>!i||x===d[i-1]+1);
  return run?DAYS[d[0]-1]+' to '+DAYS[d[d.length-1]-1]:d.length===1?FULL[d[0]-1]:and(d.map(x=>DAYS[x-1]));
}
const seasonText=p=>p.from_month?MON[p.from_month-1]+' to '+MON[p.to_month-1]:'';
const byEv=(a,b)=>(b.ev||0)-(a.ev||0)||a.bookie.localeCompare(b.bookie)||a.promo.localeCompare(b.promo);
function groups(list){const g={};list.forEach(p=>(g[p.bookie]=g[p.bookie]||[]).push(p));return Object.keys(g).sort((a,b)=>a.localeCompare(b)).map(k=>[k,g[k].sort(byEv)])}
function row(p,o){
  const tags=[o.days&&dayText(p.days),p.sport,p.app_only&&'App only',p.max_stake&&'Max $'+p.max_stake,o.days&&seasonText(p)].filter(Boolean);
  return`<div class="pr-row"><div class="pr-main">${o.bookie?`<span class="pr-bk">${e(p.bookie)}</span>`:''}<b>${e(p.promo)}</b>${tags.length?`<div class="pr-tags">${tags.map(t=>`<span>${e(t)}</span>`).join('')}</div>`:''}${p.note?`<div class="pr-note">${e(p.note)}</div>`:''}${o.extra?o.extra(p):''}</div>${p.ev?`<div class="pr-ev"><b>${+p.ev}%</b>EV</div>`:''}</div>`;
}
document.head.insertAdjacentHTML('beforeend',`<style>
.pr-row{display:flex;gap:14px;align-items:flex-start;padding:13px 0;border-bottom:1px solid var(--line)}.pr-row:last-child{border-bottom:0}
.pr-main{flex:1;min-width:0;font-size:15px;color:var(--tx);overflow-wrap:anywhere}.pr-bk{display:block;font-size:13px;font-weight:700;color:var(--tx3);margin-bottom:2px}
.pr-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}.pr-tags span{padding:3px 9px;border-radius:99px;background:var(--soft2);color:var(--tx2);font-size:12px;font-weight:600}
.pr-note{margin-top:7px;font-size:13px;line-height:1.5;color:var(--tx3)}.pr-ev{text-align:right;font-size:12px;color:var(--tx4);flex-shrink:0}.pr-ev b{display:block;font-size:17px;color:#22b866}body.light .pr-ev b{color:#12783f}
.pr-h{margin:18px 0 0;font-size:14px;font-weight:800;color:var(--tx)}.pr-empty{padding:20px 0;font-size:14px;line-height:1.5;color:var(--tx3)}
.pr-seg{display:flex;gap:4px;padding:4px;border-radius:15px;background:var(--soft);margin:12px 0}.pr-seg button,.pr-days button{flex:1;min-width:0;border:0;background:none;color:var(--tx3);font-family:inherit;font-weight:700;font-size:13px;min-height:40px;padding:0;border-radius:12px;cursor:pointer}
.pr-days{display:flex;gap:4px;margin-bottom:4px}.pr-days button{background:var(--soft)}.pr-seg button[aria-pressed=true],.pr-days button[aria-pressed=true]{background:var(--main);color:var(--on-main)}.pr-days .now:not([aria-pressed=true]){box-shadow:inset 0 0 0 1.5px var(--tx4)}
#promos-modal .modal-box{display:flex;flex-direction:column;max-height:86vh}#pr-body{overflow-y:auto;flex:1;min-height:180px}#promos-modal h3{margin:0;font-size:19px}@media(min-width:681px){#promos-modal .modal-box{width:500px}}
.pr-off{display:inline-block;margin-top:9px;font-size:12px;color:var(--tx4)}.pr-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:11px}
.pr-card{margin-top:12px;padding:4px 16px;border:1px solid var(--line);border-radius:18px;background:var(--card)}.pr-card>.pr-h{margin-top:12px}
.pd-row{display:flex;gap:12px;align-items:center;padding:13px 0;border-top:1px solid var(--line)}.pd-row.all .pr-main{opacity:.55}
.pd-acts{display:flex;align-items:center;gap:8px;flex-shrink:0;font-size:14px;font-weight:700;color:var(--tx)}.pd-acts button:not(.btn){min-width:44px;height:44px;padding:0;border:1.5px solid var(--line);border-radius:14px;background:var(--soft);color:var(--tx);font-family:inherit;font-size:19px;cursor:pointer}.pd-acts button:disabled{opacity:.35;cursor:default}
.pd-acts button[aria-pressed=true]{background:var(--main)!important;color:var(--on-main)!important;border-color:transparent!important}.pd-acts button[aria-pressed=false]{color:transparent!important}.pd-n{min-width:44px;text-align:center}
#tab-balances.bk-on>.content,#bk-seg[hidden],#bk-page[hidden],#today-promos[hidden],#pr-find[hidden]{display:none!important}#bk-today{width:100%;min-height:50px;font-size:15px}@media(min-width:700px){#bk-today{width:auto;padding-left:24px;padding-right:24px}}#today-promos{margin-top:12px}
.bk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:9px;margin-top:12px}.bk-tile{display:flex;flex-direction:column;justify-content:space-between;gap:7px;min-width:0;min-height:72px;padding:12px 13px;border:1px solid var(--line);border-radius:16px;background:var(--card);color:var(--tx);font-family:inherit;text-align:left;cursor:pointer}.bk-tile b{font-size:15px;line-height:1.25;overflow-wrap:anywhere}.bk-tile>span{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 6px;font-size:12px;color:var(--tx4)}.bk-tile .bk-stars{font-size:14px}.bk-tile em{font-style:normal;font-weight:700;color:var(--tx3)}.bk-tile.wide{width:100%;min-height:0;margin-top:12px}.bk-tile:hover{border-color:var(--tx4)}
.bk-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding-bottom:4px}.bk-head .bk-stars{font-size:19px}.pd-top{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}.pd-top h3{margin:0;font-size:17px}.pd-top span{font-size:13px;color:var(--tx3)}
button.pr-bk{border:0;background:none;padding:0;font-family:inherit;text-align:left;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.bk-stars{color:#e0a100;letter-spacing:1px;white-space:nowrap}.bk-stars i{font-style:normal;color:var(--tx4);opacity:.45}.id-grid{border-collapse:collapse;width:100%;font-size:13px}.id-grid th,.id-grid td{padding:7px 4px;text-align:center;border-top:1px solid var(--line)}.id-grid thead th{border:0}.id-grid tbody th{text-align:left;font-weight:600;white-space:nowrap}.id-grid td span{color:var(--tx4)}
.bk-row{border-bottom:1px solid var(--line)}.bk-row>summary{display:flex;align-items:center;gap:10px;min-height:56px;padding:10px 0;cursor:pointer;list-style:none;font-size:15px}.bk-row>summary::-webkit-details-marker{display:none}.bk-row>summary>div{flex:1;min-width:0;overflow-wrap:anywhere}
.bk-in{padding:0 0 14px}.bk-in h4{margin:14px 0 4px;font-size:13px;font-weight:800;color:var(--tx)}.bk-in p{margin:0;font-size:14px;line-height:1.55;color:var(--tx2);white-space:pre-line;overflow-wrap:anywhere}.bk-tag{display:inline-block;margin:3px 6px 0 0;padding:2px 8px;border-radius:99px;background:var(--soft2);color:var(--tx2);font-size:11.5px;font-weight:600}.bk-tag.todo{background:#e0a10026;color:var(--tx)}
#pr-find{font-size:16px;margin-top:2px}.bk-rate.sug button.on{color:transparent;-webkit-text-stroke:1.4px #e0a100}.bk-start .bk-item{align-items:center;flex-wrap:nowrap}.bk-start .bk-open{flex:1 1 90px;display:flex;align-items:center;cursor:default}.bk-start .bk-found p{margin-top:6px}.bk-start [data-ok=live]{flex:1 1 240px;min-height:46px}@media(max-width:430px){.bk-start .bk-rate button{width:33px}}@media(min-width:700px){.bk-start [data-ok=live]{flex:0 1 300px}}.bk-no{display:inline-block!important;min-width:26px;color:var(--tx4);font-weight:700}
.bk-item{display:flex;align-items:center;gap:6px 12px;flex-wrap:wrap;padding:10px 0;border-bottom:1px solid var(--line)}.bk-open{flex:1 1 150px;min-width:0;min-height:44px;padding:0;border:0;background:none;text-align:left;font-family:inherit;font-size:15px;font-weight:700;color:var(--tx);cursor:pointer;overflow-wrap:anywhere}.bk-open>span{display:block}
.bk-rate{display:flex;flex-shrink:0}.bk-rate button{width:36px;height:44px;padding:0;border:0;background:none;color:var(--tx4);opacity:.45;font-size:23px;line-height:1;cursor:pointer}.bk-rate button.on{color:#e0a100;opacity:1}
.bk-filt{display:flex;gap:7px;overflow-x:auto;padding:12px 0 6px;scrollbar-width:none}.bk-filt button{flex-shrink:0;min-height:40px;padding:0 14px;border:1px solid var(--line);border-radius:99px;background:none;color:var(--tx3);font-family:inherit;font-size:13px;font-weight:700;cursor:pointer}.bk-filt button[aria-pressed=true]{background:var(--main);color:var(--on-main);border-color:transparent}
#bk-words,#bf-words,#bk-find,#bk-form .lform textarea,#bk-form textarea,#bk-form input[type=text],#bk-form select{width:100%;font-family:inherit;font-size:16px}#bk-words,#bf-words{min-height:92px;resize:vertical}#bk-form textarea{min-height:84px;resize:vertical}#bk-form .new{box-shadow:0 0 0 2px #22b866}
#bk-form .mbox{max-width:620px}#bk-form .bk-rate button{width:48px;font-size:32px}.bk-found{margin:14px 0;padding:12px 14px;border-radius:14px;background:var(--soft);font-size:14px;line-height:1.5;color:var(--tx2)}.bk-found summary{cursor:pointer;font-weight:700;color:var(--tx);min-height:28px}.bk-found p{margin:8px 0 0;white-space:pre-line;overflow-wrap:anywhere}.bk-found a{color:inherit}
.bk-foot{position:sticky;bottom:-16px;z-index:2;display:flex;flex-wrap:wrap;gap:8px;margin:16px -4px 0;padding:12px 4px 28px;background:var(--surf);border-top:1px solid var(--line)}@media(max-width:680px){.bk-foot{bottom:0;padding-bottom:calc(env(safe-area-inset-bottom) + 12px)}}.bk-foot .btn{flex:1;padding:12px 10px}.bk-foot label{flex:1 0 100%;display:flex!important;align-items:center;gap:10px;margin:0!important;font-size:14px!important;color:var(--tx)!important}.bk-foot input{width:22px;height:22px}
#pr-words{width:100%;min-height:92px;font-family:inherit;font-size:16px;resize:vertical}#pr-form .pr-days{margin-bottom:12px}
</style>`);

// ── Plain words into a promo ─────────────────────────────────────────────────
const BOOKIES=[['Bet365',/\bbet\s?365\b|\b365\b/i],['TABtouch',/\btab\s?touch\b/i],['TAB',/\btab\b/i],['Sportsbet',/\bsports\s?bet\b/i],['Ladbrokes',/\bladbrokes?\b|\bladdies\b/i],['Neds',/\bned'?s\b/i],['Unibet',/\bunibet\b/i],['PointsBet',/\bpoints\s?bet\b/i],['Betr',/\bbetr\b/i],['Dabble',/\bdabble\b/i],['Nextbet',/\bnext\s?bet\b/i],['Swiftbet',/\bswift\s?bet\b/i],['Booki.com',/\bbooki(\.com)?\b/i],['BetRight',/\bbet\s?right\b/i],['Picklebet',/\bpickle\s?bet\b/i],['PalmerBet',/\bpalmer\s?bet\b/i],['BoomBet',/\bboom\s?bet\b/i],['BlueBet',/\bblue\s?bet\b/i],['CrownBet',/\bcrown\s?bet\b/i],['BetDeluxe',/\bbet\s?deluxe\b/i],['TopSport',/\btop\s?sport\b/i],['EliteBet',/\belite\s?bet\b/i],['Betfair',/\bbetfair\b/i]];
const SPORTS=[['NFL',/\bnfl\b/i,9,2],['NRL',/\bnrl\b/i,3,10],['AFL',/\bafl\b/i,3,9],['NBA',/\bnba\b/i,10,6],['NBL',/\bnbl\b/i],['MLB',/\bmlb\b|\bbaseball\b/i],['NHL',/\bnhl\b/i],['EPL',/\bepl\b|\bpremier league\b/i],['A-League',/\ba-?league\b/i],['BBL',/\bbbl\b|\bbig bash\b/i],['Soccer',/\bsoccer\b/i],['Cricket',/\bcricket\b/i],['Tennis',/\btennis\b/i],['UFC',/\bufc\b/i],['Golf',/\bgolf\b/i],['Horses',/\bhorses?\b|\bhorse racing\b|\bthoroughbreds?\b/i],['Dogs',/\bdogs?\b|\bgreyhounds?\b/i],['Trots',/\btrots?\b|\bharness\b/i],['Racing',/\bracing\b/i],['Any sport',/\b(all|any) sports?\b/i]];
const D='(mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?s?';
const dayNo=s=>['mon','tue','wed','thu','fri','sat','sun'].indexOf(s.toLowerCase().slice(0,3))+1;
const KINDS=[[/\b(free hit|stake back|bonus back win or lose)s?\b/i,'free hit',60],[/\b(one|1)[- ]?(leg )?(to )?fails?\b|\bmulti insurance\b|\binsurance multis?\b/i,'1 fail',30],
  [/\bcash ?back (for |on )?(2nd|second)( ?(or|and|\/|,|&)? ?)(3rd|third)\b/i,'cash back 2nd or 3rd',22],[/\b(money ?backs? (for |on )?)?(2nd|second)( ?(or|and|\/|,|&)? ?)(3rd|third)( money ?backs?| back)?\b/i,'money back 2nd or 3rd',15],
  [/\bmoney ?backs? (for |on )?(2nd|second)\b|\b(2nd|second) (money )?back\b/i,'money back 2nd',6],[/\bmega ?boosts?\b/i,'Megaboost',35],[/\b25 ?%( bonus| winnings)? boosts?\b/i,'25% bonus boost',5],[/\bdeposit match(es)?\b/i,'deposit match',null],[/\b(odds |price |profit |bonus |winnings )?boosts?\b/i,'boost',null]];
function parse(line){
  const typed=line.trim().replace(/\s+/g,' ');
  let t=' '+typed+' ';
  const p={bookie:'',promo:'',days:[],sport:null,app_only:false,max_stake:null,ev:null,from_month:null,to_month:null,note:null};
  const take=(re,f)=>{const m=t.match(re);if(!m)return false;t=t.replace(m[0],' ');f&&f(m);return true};
  for(const[n,re]of BOOKIES)if(take(re)){p.bookie=n;break}
  if(!p.bookie)take(/^\s*([\w.']+)/,m=>p.bookie=m[1][0].toUpperCase()+m[1].slice(1));
  take(/\b(max(imum)?( stake| bet)?( of)?|up to) ?\$(\d+(\.\d+)?)|\$(\d+(\.\d+)?) max(imum)?\b/i,m=>p.max_stake=+(m[5]||m[7]));
  if(!take(/\b(app (or|and) (web)?site|(web)?site (or|and) app)\b/i))take(/\b(only )?(in |on )?(the |their )?app( only)?\b/i,()=>p.app_only=true);
  const days=new Set();
  if(take(/\b(every ?day|daily|each day|any day|all week|7 days)\b/i))for(let i=1;i<8;i++)days.add(i);
  while(take(new RegExp('\\b'+D+' ?(?:to|till|until|through|-|–) ?'+D+'\\b','i'),m=>{for(let i=dayNo(m[1]),n=0;n<7;n++,i=i%7+1){days.add(i);if(i===dayNo(m[2]))break}}));
  if(take(/\bweekdays?\b/i))[1,2,3,4,5].forEach(i=>days.add(i));
  if(take(/\bweekends?\b/i))[6,7].forEach(i=>days.add(i));
  while(take(new RegExp('\\b(?:(?:on|every|each) )?(?:an? )?'+D+'\\b','i'),m=>days.add(dayNo(m[1]))));
  p.days=[...days].sort();
  const sp=[];SPORTS.forEach(([n,re,a,b])=>{if(n==='Racing'&&sp.length)return;if(take(re))sp.push([n,a,b])});
  if(sp.length){p.sport=sp.map(x=>x[0]).join(', ');
    // Season only when every sport named has one. Overlapping seasons are joined: NRL and AFL is March to October
    if(sp.every(x=>x[1])){if(sp.length===1){p.from_month=sp[0][1];p.to_month=sp[0][2]}else if(sp.every(x=>x[1]===3)){p.from_month=3;p.to_month=Math.max(...sp.map(x=>x[2]))}}}
  let legs='',n='';
  take(/\b(\d|two|three|four|five)[- ]?(?:\+ ?)?legs?( multis?)?\b/i,m=>legs=({two:2,three:3,four:4,five:5}[m[1].toLowerCase()]||m[1])+'-leg');
  take(/\b(\d+) ?[x×]/i,m=>n=m[1]+' x');
  for(const[re,name,ev]of KINDS)if(take(re)){p.promo=[n,legs,name].filter(Boolean).join(' ');p.ev=ev;break}
  // Words it couldn't place are kept as a note, without the joining words left at either end
  const J='(?:normally|usually|generally|often|typically|always|have|has|had|do|does|runs?|offers?|gives?|there\'?s|an?|the|on|for|in|of|and|or|with|get|you|they|weekly|most|nights?|promos?|is|are)';
  const rest=t.replace(/\s+/g,' ').replace(new RegExp('^(?:[\\s,;:.–-]|\\b'+J+'\\b)+','i'),'').replace(new RegExp('(?:[\\s,;:.–-]|\\b'+J+'\\b)+$','i'),'').replace(/ ([,.])/g,'$1');
  if(!p.promo)p.promo=[n,legs,rest.replace(/\b(normally|usually|an?|the|on|and|in|for)\b/gi,' ').replace(/\s+/g,' ').trim()].filter(Boolean).join(' ').slice(0,80);
  else if(rest)p.note=(rest[0].toUpperCase()+rest.slice(1)).slice(0,400);
  p.promo=p.promo&&p.promo[0].toUpperCase()+p.promo.slice(1);
  return p;
}

// ── Plain words into a bookie ────────────────────────────────────────────────
const canon=n=>(BOOKIES.find(([,re])=>re.test(n))||[String(n||'').trim()])[0].toLowerCase().replace(/\.com(\.au)?$/,'').replace(/[^a-z0-9]/g,'');
const NUM={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,fourteen:14,thirty:30},N='(\\d+|'+Object.keys(NUM).join('|')+')',num=x=>NUM[x.toLowerCase()]||+x;
// A name as it might be typed or heard: BetRight, bet right
const nameRe=n=>n.trim().split(/\s+|(?<=[a-z])(?=[A-Z])|(?<=[A-Z]{2})(?=[a-z])|(?<=\D)(?=\d)/).map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s?');
// Which bookie the words are about: the first one named, and the longest name where two start together (TABtouch, not TAB)
function named(text,names){
  let best=null;
  const see=(i,len,name)=>{if(i>-1&&(!best||i<best.i||i===best.i&&len>best.len))best={i,len,name}};
  names.forEach(n=>{const re=new RegExp('(^|[^a-z0-9])('+nameRe(n)+')(?![a-z0-9])','i'),m=re.exec(text);if(m)see(m.index+m[1].length,m[2].length,n)});
  BOOKIES.forEach(([n,re])=>{const m=re.exec(text);if(m)see(m.index,m[0].length,names.find(x=>canon(x)===canon(n))||n)});
  return best;
}
// Sorts what a coach typed or said into the parts of a bookie. Every word is kept: a sentence it can't place stays with the one before it.
function sortWords(text,name){
  const out={text:{},promos:[]},F=out.text;let t=' '+text.replace(/[ \t]+/g,' ').trim()+' ',m;
  const GAP='\u0001',take=(re,f)=>{if(m=t.match(re)){t=t.replace(m[0],' '+GAP+' ');f(m)}};   // GAP marks where something was lifted out
  take(new RegExp('\\b(?:i\'?d )?(?:give (?:it|them) |rate (?:it|them) |it\'?s |they\'?re |is )?(?:an? )?'+N+'(?: and a half|\\.5)?(?: ?(?:out of|/) ?(?:5|five))?[ -]?stars?\\b(?: (?:out of|/) ?(?:5|five))?[.,]?','i'),m=>out.stars=num(m[1]));
  if(!out.stars)take(new RegExp('\\b(?:it\'?s |is )?(?:an? )?'+N+' ?(?:out of|/) ?(?:5|five)\\b[.,]?','i'),m=>out.stars=num(m[1]));
  if(out.stars)out.stars=Math.max(1,Math.min(5,out.stars));
  take(/\b(?:(?:the |their )?(?:web)?site(?: is|:)? )?(?:https?:\/\/)?((?:www\.)?[a-z0-9-]+\.(?:com\.au|com|au|bet))(?:\/\S*)?(?=[\s,]|\.\s)/i,m=>{if(!/^(www\.)?booki\.com$/i.test(m[1])||/http|www/i.test(m[0]))out.website='https://'+m[1].toLowerCase();else t=m[0]+t});
  if(/\b(is|are|has|have|they'?ve|it'?s|now) (now |been )?(closed|shut)( down)?\b(?! (my|your|the|an?|accounts?))|\bno longer (open|running|operating)\b/i.test(t))out.status='closed';
  if(/\b(app[- ]only|only (in|on|has|have) (the |an )?app)\b/i.test(t))out.app_only=true;
  take(/\b(?:bookie is |they(?:'re| are) |it(?:'s| is) |is )?(?:owned by|same (?:company|owner)s? as|part of)(?: the)? ([^.;\n]{2,60}?)(?=[.;\n]| and (?:they|it|the|you)\b|\s*$)[.;]?/i,m=>out.owner=m[1].trim());
  take(new RegExp('\\b(?:their |the )?(?:bonus(?:es)?(?: ?bets?| cash)?)(?: only)?(?: last| expires?| are (?:valid|good) for| run out)s?(?: for| in| after)?(?: about| around)? '+N+' (days?|hours?|weeks?)[.,]?','i'),m=>out.expiry=num(m[1])+' '+m[2].toLowerCase());
  take(new RegExp('\\b(?:(?:they |you |it )?(?:needs?|has|have) )?(?:(?:a )?min(?:imum)?(?: of)?|at least) '+N+'\\+? (?:runners|horses)[.,]?','i'),m=>out.min_runners=num(m[1])+' runners');
  const CUE="(?:why (?:you should |to |people should |should )?(?:sign ?up|join)|(?:when|how|before|after) (?:to |you(?:'re)? |they(?:'re)? |should )*(?:sign|join)|(?:you should |people should )?sign ?up (?:because|with|using|by)|to (?:look after|protect|keep)|look after|protect (?:it|the|your)|best (?:for|thing))";
  t=t.replace(new RegExp('([^.!?;:,\\n ]) (?=(?:and |then |but )?'+CUE+'\\b)','gi'),(x,c,i,all)=>/\b(to|should|you|and|then|but|can|must)$/i.test(all.slice(0,i+1))?x:c+'\n');
  // The bookie's own name at the front is already known
  const lead=name?new RegExp('^(?:'+nameRe(name)+")(?:\\s*[:,.–\u0001-]+\\s*|[\\s.!]*$|\\s+(?=(?:because|why|sign|look|protect|how)\\b))",'i'):null;
  const bare=c=>name?c.replace(new RegExp('^'+nameRe(name)+'(?![a-z0-9])','i'),''):c;
  const KEY=[['why',/^(why(?: (?:you should |to |people should )?(?:sign up|join))?|reasons?)\s*[:–-]\s*/i],['signup',/^((?:how to )?(?:sign(?:ing)? ?up|join(?:ing)?)|approach)\s*[:–-]\s*/i],['care',/^((?:how to )?(?:look(?:ing)? after(?: it| the account)?|protect(?:ing)?(?: it| the account)?)|account care)\s*[:–-]\s*/i],['has',/^(what (?:it has|they have)|promos?|has|offers?)\s*[:–-]\s*/i]];
  const RULE=[['signup',/^(?:and |then |but |so )*(?:when|how|before|after|once|if|to) (?:\w+(?:'re)? ){0,3}(?:sign|join)/i],['care',/^(?:and |then |but |so )*(?:to |you should |make sure (?:you|to) |always )?(?:look after|protect|keep (?:it|the account|your account|them))\b/i],
    ['why',/\bwhy\b|\breasons?\b|\b(sign ?up|join|join them|join it|worth it|good) because\b|^(?:and )?because\b|\bworth (it|joining|having|signing|getting|keeping)\b|\b(best|good|great|handy) (for|because)\b|\bone of the best\b/i],
    ['care',/\bprotect|\blook(ing)? after\b|\blimit(s|ed|ing)?\b|\bban(s|ned)?\b|\bgub|\bmug\b|\bclosed (my|your|the|an?) account|\bnon[- ]?promos?\b|\brestrict|\blast(s)? (longer|ages|a long)|\bkeep the account\b|\bcareful\b|\bwithdraw/i],
    ['signup',/\bsign(ing)? ?up\b|\bjoin(ing)?\b|\bverif|\bID\b|\bfirst deposit\b|\bbefore you deposit\b|\bwelcome\b|\blive chat\b|\bopen(ing)? (an|the) account\b/],
    ['has',/\bdeposit match|\bpromos?\b|\bfree hits?\b|\b(money|cash|bet|stake) ?backs?\b|\bboosts?|\bbonus|\boffers?\b|\btokens?\b|\bmultis?\b|\bspecials?\b|\b(has|have|gives?|runs?|do|does)\b/i]];
  let last='';
  t.split(/(?<=[.!?;])\s+(?=\S)|\n+/).forEach(c=>{
    c=c.trim();if(lead)c=c.replace(lead,'');
    let to='';for(const[k,re]of KEY)if(re.test(c)){to=k;c=c.replace(re,'');break}
    c=c.replace(/^(?:[\s,;:.–\u0001-]|(?:and|then|so|um+|uh+|yeah|also)\b)+/i,'').replace(/\s*\u0001\s*(?=[.,;!?])/g,'').replace(/\u0001/g,' ').replace(/\s+/g,' ').replace(/[\s,;:–-]+$/,'');
    if(!bare(c).replace(/\b(is|are|it|it'?s|they'?re|they|has|have|a|an|and|the|with|their|gets?|i|give|rate|app|only)\b/gi,'').replace(/[^a-z0-9]/gi,'')){if(to)last=to;return}
    if(!to)for(const[k,re]of RULE)if(re.test(c)){to=k;break}
    to=to||last||'why';last=to;
    // A promo with a day in it belongs in the weekly list, where students see it on the day
    if(to==='has'){const p=parse((name||'X')+' '+bare(c));if(p.days.length&&p.promo&&KINDS.some(([re])=>re.test(c))){p.bookie=name||'';out.promos.push(p);return}}
    c=c[0].toUpperCase()+c.slice(1);if(!/[.!?]$/.test(c))c+='.';
    F[to]=F[to]?F[to]+' '+c:c;
  });
  return out;
}
window.PromoRoutine={parse,dayText,inSeason,sortWords,named};

// ── Student app ──────────────────────────────────────────────────────────────
const starText=n=>n?`<span class="bk-stars" role="img" aria-label="${n} out of 5 stars">${'★'.repeat(n)}<i>${'★'.repeat(5-n)}</i></span>`:'';
const byStars=(a,b)=>(b.stars||0)-(a.stars||0)||a.name.localeCompare(b.name);
const tile=(b,key,tag)=>`<button type="button" class="bk-tile" data-bk="${e(key)}"><b>${e(b.name)}</b><span>${starText(b.stars)||'Not rated yet'}${tag?`<em>${tag}</em>`:''}</span></button>`;
function student(){
  let list=[],books=[],day=todayNo(),user='',showing=false;
  const pane=$('tab-balances');
  // The bookies page is the other half of Balances: one tap to see every bookie at once, with the day's promos behind one button
  pane.insertAdjacentHTML('afterbegin',`<div class="pr-seg" id="bk-seg" style="max-width:420px;margin-top:0" hidden><button type="button" data-side="mine" aria-pressed="true">My balances</button><button type="button" data-side="all" aria-pressed="false">All bookies</button></div>
    <div id="bk-page" hidden><button type="button" class="btn btn-p" id="bk-today" aria-expanded="false" aria-controls="today-promos"></button><div class="card" id="today-promos" hidden></div>
    <div class="pr-note" id="pr-top" style="margin:12px 0"></div><input type="search" id="pr-find" placeholder="Find a bookie" aria-label="Find a bookie" autocomplete="off"><div id="bk-all"></div></div>`);
  document.body.insertAdjacentHTML('beforeend','<div class="modal" id="promos-modal"><div class="modal-box" role="dialog" aria-labelledby="pr-title"><div class="bk-head"><h3 id="pr-title"></h3><span id="pr-stars"></span></div><div id="pr-body"></div><button type="button" class="btn btn-s" id="pr-close" style="margin-top:12px">Close</button></div></div>');
  const seg=$('bk-seg'),page=$('bk-page'),modal=$('promos-modal'),find=$('pr-find'),tp=$('today-promos'),tb=$('bk-today');
  // The student's own bookies, only ever read
  const mine=()=>new Set(ls(K.bookies,[]).filter(b=>b.active&&!b.deleted).map(b=>canon(b.name||b.alias)));
  const topLine=()=>(books.find(b=>b.general)||{}).top_line||TOP,month=()=>new Date().getMonth()+1;
  const para=(t,x)=>x?`<h4>${t}</h4><p>${e(x)}</p>`:'';
  function all(){
    // A bookie with promos but no entry of its own yet still shows. One marked closed drops off by itself
    const known=new Set(books.map(b=>canon(b.name))),extra=groups(list.filter(p=>inSeason(p,month()))).filter(([k])=>!known.has(canon(k))).map(([k])=>({name:k}));
    return[...books.filter(b=>!b.general&&b.status!=='closed'),...extra].sort(byStars);
  }
  function details(b){
    const ps=list.filter(p=>!b.general&&canon(p.bookie)===canon(b.name)&&inSeason(p,month())).sort(byEv);
    const facts=[mine().has(canon(b.name))&&'In your bookies',b.app_only&&'Only in the app',b.expiry&&'Bonus bets last: '+b.expiry,b.min_runners&&'Minimum runners: '+b.min_runners,b.owner&&'Same company as: '+b.owner].filter(Boolean).join('\n');
    return(b.general?(b.why?`<p>${e(b.why)}</p>`:''):para('Why join',b.why))+para('What it has',b.has)+(ps.length?'<h4>Its usual promos</h4>'+ps.map(p=>row(p,{days:1})).join(''):'')+para('How to sign up',b.signup)+para('How to look after the account',b.care)+para('Good to know',facts)+(/^https:\/\//.test(b.website||'')?`<h4>Website</h4><p><a href="${e(b.website)}" target="_blank" rel="noopener">${e(b.website.replace(/^https:\/\/(www\.)?|\/$/g,''))}</a></p>`:'');
  }
  function draw(){
    const every=all(),g=books.find(b=>b.general),q=canon(find.value),typed=find.value.trim().toLowerCase(),hit=typed?every.filter(b=>q&&canon(b.name).includes(q)||b.name.toLowerCase().includes(typed)):every,have=mine();
    $('pr-top').textContent=topLine();find.hidden=every.length<13;
    $('bk-all').innerHTML=(g&&!typed&&(g.why||g.signup||g.care)?'<button type="button" class="bk-tile wide" data-bk="general"><b>Read this first</b><span>Signing up and looking after any account</span></button>':'')+
      (hit.length?`<div class="bk-grid">${hit.map(b=>tile(b,canon(b.name),have.has(canon(b.name))?'Yours':'')).join('')}</div>`:`<div class="pr-empty">${typed?'No bookie by that name in the list.':'Nothing here yet.'}</div>`);
  }
  async function load(){
    const u=user,[p,b]=await Promise.all([supa.from('promo_routine').select(COLS).eq('live',true).order('bookie'),supa.from('bookies').select(BCOLS).eq('live',true).order('name')]);
    if(u!==user)return;
    if(!p.error)list=p.data||[];if(!b.error)books=b.data||[];
    const shut=new Set(books.filter(x=>x.status==='closed').map(x=>canon(x.name)));list=list.filter(x=>!shut.has(canon(x.bookie)));   // no signal: keep what is showing
    seg.hidden=!list.length&&!all().length;if(seg.hidden)side(false);
    draw();drawToday();if(typeof queueNext==='function')queueNext();
  }
  // ── Today's promos ── What they tick stays on this device for the day, apart from their saved bets and settings.
  const TEACH=[3,6],dateKey=()=>{const d=new Date();return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate()};
  const times=p=>{const m=p.promo.match(/^(\d+) ?x /i);return m?Math.max(1,Math.min(99,+m[1])):1};
  const ticks=()=>{try{const t=JSON.parse(localStorage.getItem('mb_today_'+user));if(t&&t.d===dateKey())return t.n}catch(er){}return{}};
  // What runs on a day: the month is the one that day falls in, since a day still to come this week can be next month
  const runs=d=>{const on=new Date();on.setDate(on.getDate()+(d-todayNo()+7)%7);const m=on.getMonth()+1;return list.filter(p=>p.days.includes(d)&&inSeason(p,m)).sort(byEv)};
  function drawToday(){
    const now=todayNo(),here=user?runs(day):[],n=ticks(),have=mine(),got=p=>Math.min(times(p),n[p.id]||0),today=day===now,names=new Set(all().map(b=>canon(b.name)));
    tb.textContent=tp.hidden?"Today's promos"+(user&&runs(now).length?' ('+runs(now).length+')':''):"Hide today's promos";tb.setAttribute('aria-expanded',!tp.hidden);
    const line=p=>{const t=today?times(p):1,g=got(p),name=e(p.bookie+' '+p.promo),tags=[p.sport,p.app_only&&'App only',p.max_stake&&'Max $'+p.max_stake].filter(Boolean);
      return`<div class="pd-row${today&&g>=t?' all':''}"><div class="pr-main">${names.has(canon(p.bookie))?`<button type="button" class="pr-bk" data-bk="${e(canon(p.bookie))}">${e(p.bookie)}</button>`:`<span class="pr-bk">${e(p.bookie)}</span>`}<b>${e(t>1?p.promo.replace(/^\d+ ?x /i,'').replace(/^./,c=>c.toUpperCase()):p.promo)}</b>${tags.length?`<div class="pr-tags">${tags.map(x=>`<span>${e(x)}</span>`).join('')}</div>`:''}${p.note?`<div class="pr-note">${e(p.note)}</div>`:''}</div>${today?`<div class="pd-acts">${t>1
        ?`<button type="button" data-t="${e(p.id)}" data-by="-1" aria-label="One less: ${name}"${g?'':' disabled'}>−</button><span class="pd-n" aria-live="polite">${g} of ${t}</span><button type="button" data-t="${e(p.id)}" data-by="1" aria-label="Used one: ${name}"${g<t?'':' disabled'}>+</button>`
        :`<button type="button" data-t="${e(p.id)}" data-by="${g?-1:1}" aria-pressed="${!!g}" aria-label="Done: ${name}">✓</button>`}</div>`:''}</div>`};
    const yours=here.filter(p=>have.has(canon(p.bookie))),rest=here.filter(p=>!have.has(canon(p.bookie)));
    // The count is out of what they can use today: their own bookies, or the lot if they haven't added any of these
    const main=yours.length?yours:rest,other=yours.length?rest:[],done=main.filter(p=>got(p)>=times(p)).length,wasOpen=!!tp.querySelector('details[open]');
    const any=user?list.filter(p=>!p.days.length&&inSeason(p,month())).sort(byEv):[];
    tp.innerHTML=`<div class="pr-days">${DAYS.map((d,i)=>`<button type="button" data-d="${i+1}" class="${i+1===now?'now':''}" aria-label="${FULL[i]}${i+1===now?', today':''}" aria-pressed="${i+1===day}">${d}</button>`).join('')}</div>`+
      `<div class="pd-top" style="margin-top:14px"><h3>${today?'Today, ':''}${FULL[day-1]}</h3>${today&&main.length?`<span>${done===main.length?'All done':done+' of '+main.length+' done'}</span>`:''}</div>`+(main.map(line).join('')||`<div class="pr-empty" style="padding:0 0 8px">Nothing listed for ${FULL[day-1]}.</div>`)+
      (other.length?`<details class="bk-row"${wasOpen?' open':''} style="border-top:1px solid var(--line)"><summary><div>${other.length} more at bookies you haven't added</div></summary>${other.map(line).join('')}</details>`:'')+
      (any.length?'<div class="pr-h">Most weeks, but the day changes</div>'+any.map(p=>row(p,{bookie:1})).join(''):'');
  }
  function side(on){
    showing=!!on;pane.classList.toggle('bk-on',showing);page.hidden=!showing;
    seg.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',(b.dataset.side==='all')===showing));
  }
  const today=on=>{tp.hidden=!on;day=todayNo();drawToday()};
  function info(k){
    const b=k==='general'?books.find(x=>x.general):all().find(x=>canon(x.name)===k);if(!b)return;
    $('pr-title').textContent=b.general?'Every bookie':b.name;$('pr-stars').innerHTML=b.general?'':starText(b.stars);
    $('pr-body').innerHTML='<div class="bk-in">'+(details(b)||'<p>More on this one soon.</p>')+'</div>';
    back=document.activeElement;modal.classList.add('open');$('pr-body').scrollTop=0;$('pr-close').focus({preventScroll:true});
  }
  let back=null;
  const close=()=>{modal.classList.remove('open');if(back&&back.isConnected)back.focus({preventScroll:true})};
  seg.onclick=ev=>{const b=ev.target.closest('button');if(!b)return;side(b.dataset.side==='all');if(showing){find.value='';draw();today(false);load()}};
  // The Balances tab always opens on their own balances, which is what the rest of the app sends people there for
  document.querySelector('.nav-tab[data-tab="balances"]').addEventListener('click',()=>side(false));
  tb.onclick=()=>today(tp.hidden);
  $('bk-all').onclick=ev=>{const b=ev.target.closest('[data-bk]');if(b)info(b.dataset.bk)};
  tp.onclick=ev=>{
    const b=ev.target.closest('button');if(!b)return;
    if(b.dataset.bk)return info(b.dataset.bk);
    if(b.dataset.d){day=+b.dataset.d;drawToday();return tp.querySelector(`[data-d="${day}"]`).focus({preventScroll:true})}
    const p=list.find(x=>x.id===b.dataset.t);if(!p)return;
    const n=ticks(),by=+b.dataset.by;n[p.id]=Math.max(0,Math.min(times(p),(n[p.id]||0)+by));
    try{localStorage.setItem('mb_today_'+user,JSON.stringify({d:dateKey(),n}))}catch(er){return toast('No room on this device to keep your ticks','warn')}
    drawToday();if(typeof queueNext==='function')queueNext();
    const same=[...tp.querySelectorAll(`[data-t="${p.id}"]`)];(same.find(x=>!x.disabled&&(same.length<2||+x.dataset.by===by))||same.find(x=>!x.disabled)).focus({preventScroll:true});
  };
  // Read by plan.js for To do. An everyday promo isn't news on a quiet day, so then only ones for particular days count
  PromoRoutine.day=off=>{const now=(todayNo()-1+(off||0))%7+1,full=TEACH.includes(now),have=mine(),n=off?{}:ticks();
    const here=user?runs(now).filter(p=>full||p.days.length<6):[];
    return{full,yours:here.filter(p=>have.has(canon(p.bookie))).map(p=>({bookie:p.bookie,promo:p.promo,ev:p.ev,left:Math.max(0,times(p)-(n[p.id]||0))})),rest:here.filter(p=>!have.has(canon(p.bookie))).length}};
  PromoRoutine.expiry=name=>{const b=books.find(x=>!x.general&&canon(x.name)===canon(name));return b&&b.expiry||''};
  PromoRoutine.canon=canon;
  // Opens the page from anywhere in the app, on today's promos if asked
  PromoRoutine.open=v=>{showTab('balances');if(seg.hidden)return;side(true);find.value='';draw();today(v==='today');window.scrollTo(0,0)};
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){day=todayNo();drawToday()}});   // left open overnight
  find.oninput=draw;
  modal.onclick=ev=>{const b=ev.target.closest('button');if(ev.target===modal||b&&b.id==='pr-close')close()};
  modal.onkeydown=ev=>{if(ev.key==='Escape')close()};
  supa.auth.onAuthStateChange((_,session)=>setTimeout(()=>{
    const u=session&&session.user,ok=u&&!READONLY&&!COACHVIEW&&!(u.app_metadata&&u.app_metadata.plan==='free');
    if(!ok){user='';list=[];books=[];seg.hidden=true;side(false);today(false);draw();modal.classList.remove('open');return}
    if(u.id!==user){user=u.id;load()}
  },0));
}

// ── Coach dashboard ──────────────────────────────────────────────────────────
function coach(){
  let list=[],form=null,was='',books=[],found={},tab='bookies',filt='start',pick={},bf=null;
  const body=()=>$('pr-coach');
  const fail=er=>toast('Not saved: '+er.message,'err');
  async function who(){const{data}=await supa.auth.getSession();return data.session&&data.session.user.email||null}
  async function load(){
    if(!body().firstChild){body().innerHTML=`<div class="pr-seg" style="max-width:480px;margin-top:0"><button data-tab="bookies">Bookie list</button><button data-tab="ideas">To decide</button><button data-tab="promos">Weekly promos</button></div>
      <div id="id-pane"></div>
      <div id="bk-pane"><label for="bk-words" style="display:block;font-weight:700;margin-bottom:8px">Type or say anything about a bookie</label>
      <textarea id="bk-words" placeholder="Bet365 is 5 stars. Sign up because they have free hits every week. When you join, verify your ID first. Look after it with a few normal bets each week."></textarea>
      <button class="btn btn-p" id="bk-sort" style="margin-top:10px">Sort it for me</button><div class="msub" style="margin-top:10px">Start with the bookie's name. You see where everything went before it saves.</div>
      <div class="bk-filt" id="bk-filt"></div><input type="text" id="bk-find" placeholder="Find a bookie" aria-label="Find a bookie" autocomplete="off"><div id="bk-list"></div></div>
      <div id="pr-pane"><label for="pr-words" style="display:block;font-weight:700;margin-bottom:8px">Type or say what a bookie normally runs, one promo per line</label>
      <textarea id="pr-words" placeholder="Bet365 app normally has a 2 leg free hit on a Monday on NFL"></textarea>
      <button class="btn btn-p" id="pr-add" style="margin-top:10px">Add to the list</button>
      <div class="msub" style="margin-top:10px">New ones stay hidden until you show them to students.</div><div id="pr-list"></div></div>`;$('bk-find').oninput=drawBooks;showTab()}
    const[{data,error},b,r]=await Promise.all([supa.from('promo_routine').select(COLS+',source').order('bookie'),supa.from('bookies').select(BCOLS+',sort').order('sort').order('name'),supa.from('bookie_research').select('*')]);
    loadIdeas();
    if(b.error)$('bk-list').innerHTML=`<div class="pr-empty">The list didn't load. Check your signal, then open this tab again.</div>`;
    else{books=b.data||[];found={};(r.data||[]).forEach(x=>found[x.bookie_id]=x)}
    if(error){$('pr-list').innerHTML=`<div class="pr-empty">The list didn't load. Check your signal, then open this tab again.</div>`;return}
    list=data||[];draw();drawIdeas();if(!b.error)drawBooks();
  }
  const showTab=()=>{body().querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tab===tab));$('bk-pane').style.display=tab==='bookies'?'':'none';$('pr-pane').style.display=tab==='promos'?'':'none';$('id-pane').style.display=tab==='ideas'?'':'none'};
  function draw(){
    const off=list.filter(p=>!p.live).length,all=list.filter(p=>!p.live&&!nos.has('p:'+p.id)).length;
    $('pr-list').innerHTML=(list.length?`<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:20px"><b style="flex:1">${list.length-off} shown to students, ${off} hidden</b>${all?`<button class="btn btn-s btn-sm" data-all="1">Show all ${all} to students</button>`:''}</div>`:'<div class="pr-empty">Nothing here yet.</div>')+
      groups(list).map(([k,ps])=>`<div class="pr-card"><div class="pr-h">${e(k)}</div>${ps.map(p=>row(p,{days:1,extra:p=>(p.source?`<div class="pr-off">${e(p.source)}</div>`:'')+`<div class="pr-acts"><button class="btn ${p.live?'btn-s':'btn-p'} btn-sm" style="flex-grow:0" data-live="${p.id}">${p.live?'Hide from students':'Show to students'}</button><button class="btn btn-s btn-sm" data-edit="${p.id}">Edit</button></div>`})).join('')}</div>`).join('');
  }
  // ── To decide: promos waiting for a yes or no ──
  // Two sources: promos already written down but still hidden, and ones worked out from what students have logged. Anything a coach
  // has put in for that bookie and day wins, so it's never suggested over, changed or questioned.
  let ideas=null,nos=new Set(),ideaErr='';
  const kindOf=t=>/free hit/i.test(t)?'Free hit':/mega ?boost/i.test(t)?'Megaboost':/fail|rebound/i.test(t)?'Multi, 1 leg fails':/cash ?back/i.test(t)?'Cash back 2nd or 3rd':/2nd.*4th/i.test(t)?'Money back 2nd, 3rd or 4th':/2nd.*3rd/i.test(t)?'Money back 2nd or 3rd':/back.*2nd|2nd.*back/i.test(t)?'Money back 2nd':/bonus boost/i.test(t)?'25% bonus boost':/double/i.test(t)?'Double winnings':/boost/i.test(t)?'Boosted odds':'';
  const EV={'Free hit':60,'Megaboost':35,'Multi, 1 leg fails':30,'Cash back 2nd or 3rd':22,'Money back 2nd or 3rd':15,'25% bonus boost':5};
  const keyOf=(r,d)=>[canon(r.bookie),r.kind,r.sport||'',d].join('|');
  async function loadIdeas(){
    const[a,b]=await Promise.all([supa.rpc('promo_suggestions'),supa.from('promo_no').select('key')]);
    ideaErr=a.error||b.error?(a.error||b.error).message:'';
    ideas=a.data||[];nos=new Set((b.data||[]).map(x=>x.key));draw();drawIdeas();
  }
  function cards(){
    const out=list.filter(p=>!p.live).map(p=>({keys:['p:'+p.id],p,why:p.source})),g={};
    (ideas||[]).filter(r=>r.enough&&!list.some(p=>canon(p.bookie)===canon(r.bookie)&&kindOf(p.promo)===r.kind&&(!p.sport||!r.sport||p.sport===r.sport)&&p.days.includes(r.day))).forEach(r=>{const k=canon(r.bookie)+'|'+r.kind+'|'+(r.sport||'');(g[k]=g[k]||[]).push(r)});
    // The ones most accounts logged come first
    Object.values(g).sort((a,b)=>Math.max(...b.map(r=>r.accounts))-Math.max(...a.map(r=>r.accounts))).forEach(all=>{
      // A big day gets its own card. What's left is simply always there if it's on most days, otherwise it's one card for each number
      const rs=all.filter(r=>r.usual<5),by=x=>Object.values(x.reduce((m,r)=>((m[r.usual]=m[r.usual]||[]).push(r),m),{})),sets=[...by(all.filter(r=>r.usual>4)),...(rs.length>4?[rs]:by(rs))];
      sets.forEach(x=>{const most=x===rs,n=most?1:x[0].usual,r=x[0],low=r.kind.replace(/^[A-Z](?=[a-z])/,c=>c.toLowerCase()),s=f=>x.reduce((t,y)=>t+y[f],0);
        out.push({keys:x.map(y=>keyOf(y,y.day)),p:{bookie:r.bookie,promo:n>1?n+' x '+low:r.kind,days:x.map(y=>y.day).sort(),sport:r.sport,app_only:false,max_stake:null,ev:EV[r.kind]||null,from_month:null,to_month:null,note:null},
          why:`Logged on ${s('dates')} different days in 12 weeks, by ${Math.max(...x.map(y=>y.accounts))} account${Math.max(...x.map(y=>y.accounts))>1?'s':''}.`+(most?' Usual number: '+x.map(y=>DAYS[y.day-1]+' '+y.usual).join(', ')+'.':x.every(y=>y.steady)?(n>1?` ${n} came up again and again.`:''):` The number moves around: the best days were ${x[0].top.join(', ')}.`)})})});
    return out;
  }
  let shown=[];
  function drawIdeas(){
    const box=$('id-pane');if(!box)return;
    const all=cards(),no=all.filter(c=>c.keys.every(k=>nos.has(k)));shown=all.filter(c=>!no.includes(c));
    const was=[...box.querySelectorAll('details')].map(d=>d.open);
    const tabBtn=body().querySelector('[data-tab=ideas]');tabBtn.textContent='To decide'+(shown.length?' '+shown.length:'');
    const card=(c,i)=>`<div class="pr-card"><div class="pr-h">${e(c.p.bookie)}</div>${row(c.p,{days:1,extra:()=>`<div class="pr-off">${e(c.why)}</div><div class="pr-acts"><button class="btn btn-p btn-sm" data-yes="${i}">Yes, show it</button><button class="btn btn-s btn-sm" data-no="${i}">No</button><button class="btn btn-s btn-sm" data-chg="${i}">Change</button></div>`})}</div>`;
    const by={};(ideas||[]).forEach(r=>{const b=by[r.bookie]=by[r.bookie]||{};(b[r.day]=b[r.day]||[]).push(r)});
    const logged=Object.keys(by).sort((a,b)=>a.localeCompare(b)),none=books.filter(b=>!b.general&&b.status!=='closed'&&!by[b.name]).map(b=>b.name).sort((a,b)=>a.localeCompare(b));
    const cell=rs=>{const ok=(rs||[]).filter(r=>r.enough);return ok.length?ok.reduce((t,r)=>t+r.usual,0):rs?'<span title="Not enough logged yet">?</span>':''};
    box.innerHTML=(ideaErr?`<div class="pr-empty">Could not work out the suggestions: ${e(ideaErr)}</div>`:'')+`<div class="msub" style="margin:16px 0 0">Yes puts it in the list for students. Out of season ones wait for their season. Only you and Lenny see this page.</div>`+
      (shown.map(card).join('')||`<div class="pr-empty">${ideas?'Nothing to decide.':'Working it out...'}</div>`)+
      (no.length?`<details class="bk-found" style="margin-top:16px"><summary>Ones you said no to (${no.length})</summary>${no.map(c=>`<div style="display:flex;align-items:center;gap:10px;padding:8px 0"><span style="flex:1">${e(c.p.bookie+' '+c.p.promo+', '+dayText(c.p.days))}</span><button class="btn btn-s btn-sm" data-back="${e(JSON.stringify(c.keys))}">Bring back</button></div>`).join('')}</details>`:'')+
      (ideas&&logged.length?`<details class="bk-found" style="margin-top:12px"><summary>Every bookie, every day</summary><p>How many promos one account usually uses in a day. ? means not enough logged yet, and blank means none logged in 12 weeks. Students don't always use them all, so treat it as a minimum.</p><div style="overflow-x:auto"><table class="id-grid"><thead><tr><th></th>${DAYS.map(d=>`<th>${d}</th>`).join('')}</tr></thead><tbody>${logged.map(k=>`<tr><th>${e(k)}</th>${DAYS.map((_,i)=>`<td>${cell(by[k][i+1])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${none.length?`<p><b>Not enough logged yet on any day:</b> ${e(none.join(', '))}</p>`:''}</details>`:'');
    box.querySelectorAll('details').forEach((d,i)=>d.open=!!was[i]);
  }
  async function answer(b){
    if(b.dataset.back){const ks=JSON.parse(b.dataset.back);b.disabled=true;const{error}=await supa.from('promo_no').delete().in('key',ks);b.disabled=false;if(error)return fail(error);ks.forEach(k=>nos.delete(k));draw();return drawIdeas()}
    const c=shown[b.dataset.yes||b.dataset.no||b.dataset.chg],src='From what students logged. Said yes '+new Date().toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'});
    if(b.dataset.chg)return edit(c.p.id?{...c.p,idea:1,source:c.p.source}:{...c.p,idea:1,source:src});
    const acts=b.parentElement.querySelectorAll('button');acts.forEach(x=>x.disabled=true);
    if(b.dataset.yes){if(await save(c.p.id?{live:true}:{...c.p,live:true,source:src},c.p.id))toast('Added. Students can see it');else acts.forEach(x=>x.disabled=false);return}
    const by=await who(),{error}=await supa.from('promo_no').insert(c.keys.filter(k=>!nos.has(k)).map(key=>({key,by})));
    if(error){acts.forEach(x=>x.disabled=false);return fail(error)}
    c.keys.forEach(k=>nos.add(k));draw();drawIdeas();toast('Left out');
  }
  async function save(row,id){
    row.updated_at=new Date().toISOString();row.updated_by=await who();
    const q=id?supa.from('promo_routine').update(row).eq('id',id):supa.from('promo_routine').insert(row);
    const{data,error}=await q.select('id');
    if(error||!data||!data.length){fail(error||{message:'it may have been deleted'});return false}
    await load();if(bf)drawFormPromos();return true;
  }
  async function add(b){
    const lines=$('pr-words').value.split('\n').map(s=>s.trim()).filter(Boolean);if(!lines.length)return $('pr-words').focus();
    const rows=lines.map(parse),bad=rows.findIndex(r=>!r.bookie||!r.promo);
    if(bad>-1)return toast('Say the bookie and the promo in: '+lines[bad].slice(0,60),'err');
    b.disabled=true;const by=await who();
    const{data,error}=await supa.from('promo_routine').insert(rows.map(r=>({...r,updated_by:by}))).select('id');
    b.disabled=false;
    if(error||!data)return fail(error||{message:'try again'});
    $('pr-words').value='';await load();toast(data.length===1?'Added. Check it, then show it to students':data.length+' added. Check them, then show them to students');
  }
  const pval=()=>{const v=id=>$(id).value.trim()||null,num=id=>v(id)===null?null:+v(id);
    return{bookie:v('pf-bookie')||'',promo:v('pf-promo')||'',days:[...document.querySelectorAll('#pr-form [data-d][aria-pressed=true]')].map(x=>+x.dataset.d),sport:v('pf-sport'),max_stake:num('pf-max'),ev:num('pf-ev'),from_month:num('pf-from'),to_month:num('pf-to'),app_only:$('pf-app').checked,note:v('pf-note')}};
  function edit(p){
    form=p;
    if(!$('pr-form'))document.body.insertAdjacentHTML('beforeend','<div class="modal" id="pr-form"></div>');
    const m=$('pr-form');document.body.append(m);   // on top of an open bookie
    const f=(id,l,x,t='text')=>`<div><label for="${id}">${l}</label><input type="${t}" id="${id}" autocomplete="off" value="${e(x)}"${t==='number'?' inputmode="decimal" min="0" step="any"':''}></div>`;
    const mon=(id,l,x)=>`<div><label for="${id}">${l}</label><select id="${id}"><option value="">All year</option>${MON.map((n,i)=>`<option value="${i+1}"${x===i+1?' selected':''}>${n}</option>`).join('')}</select></div>`;
    m.innerHTML=`<div class="mbox lform" style="max-width:520px" role="dialog" aria-labelledby="pf-t"><button class="mclose" data-close="1" aria-label="Close">✕</button><div class="mtitle" id="pf-t" style="margin-bottom:14px">${p.id?'Edit promo':'Change it, then save'}</div>
      <div class="lgrid2">${f('pf-bookie','Bookie',p.bookie)}${f('pf-promo','Promo',p.promo)}</div>
      <label>Days (none picked means the day changes)</label><div class="pr-days">${DAYS.map((d,i)=>`<button type="button" data-d="${i+1}" aria-pressed="${p.days.includes(i+1)}">${d}</button>`).join('')}</div>
      <div class="lgrid2">${f('pf-sport','Sport',p.sport)}${f('pf-max','Max stake ($)',p.max_stake,'number')}${mon('pf-from','Runs from',p.from_month)}${mon('pf-to','Runs to',p.to_month)}${f('pf-ev','Usual EV (%)',p.ev,'number')}</div>
      <label style="display:flex;align-items:center;gap:10px;margin:4px 0 14px;font-size:14px"><input type="checkbox" id="pf-app"${p.app_only?' checked':''}>Only in the app</label>
      <label for="pf-note">Note for students</label><textarea id="pf-note" maxlength="400">${e(p.note)}</textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-p" data-save="1" style="flex:1 1 100%;padding:10px">Save</button>${p.id?'<button class="btn btn-s" data-del="1" style="padding:10px;color:var(--r)">Delete</button>':''}</div></div>`;
    m.classList.add('open');was=JSON.stringify(pval());
    m.onclick=async ev=>{
      const b=ev.target.closest('button');
      if(ev.target===m||b&&b.dataset.close){if(JSON.stringify(pval())===was||await ask('Close without saving your changes?','Close without saving'))m.classList.remove('open');return}
      if(!b)return;
      if(b.dataset.d)b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');
      if(b.dataset.save){
        const r=pval();if(form.idea)Object.assign(r,{live:true,source:form.source});
        if(!r.bookie||!r.promo)return toast('It needs a bookie and a promo','err');
        if(!r.from_month!==!r.to_month)return toast('Pick both months, or All year for both','err');
        b.disabled=true;if(await save(r,form.id)){m.classList.remove('open');toast(form.idea?'Added. Students can see it':'Saved')}b.disabled=false;
      }
      if(b.dataset.del&&await ask('Delete '+form.bookie+' '+form.promo+'? This can\'t be undone.','Delete')){
        const{error}=await supa.from('promo_routine').delete().eq('id',form.id);if(error)return toast('Not deleted: '+error.message,'err');
        m.classList.remove('open');await load();if(bf)drawFormPromos();toast('Deleted');
      }
    };
  }
  // ── The bookie list ──
  const TXT=['why','has','signup','care'],LBL={why:'Why join',has:'What it has: deposit matches, bonus offers',signup:'How to sign up',care:'How to look after the account'};
  const rate=(b,big)=>`<div class="bk-rate" role="group" aria-label="Stars for ${e(b.name)}">${[1,2,3,4,5].map(n=>`<button type="button" ${big?'data-star':`data-rate="${b.id}" data-n`}="${n}" class="${n<=(b.stars||0)?'on':''}" aria-label="${n} star${n>1?'s':''}" aria-pressed="${n===b.stars}">★</button>`).join('')}</div>`;
  // Start here: the few bookies most of the promo value comes from, each with a suggested rating to say yes to or change.
  // The suggestion is ours and only coaches see it. Once a coach has set the stars or saved the bookie, theirs stands.
  const top=b=>(found[b.id]||{}).rank>0,starting=b=>top(b)&&!b.checked_at&&b.status!=='closed';
  const FILT=[['start','Start here',starting],['todo','To fill in',b=>!b.checked_at&&b.status!=='closed'],['done','Filled in',b=>!!b.checked_at],['live','Students see',b=>b.live],['closed','Closed',b=>b.status==='closed'],['all','All',()=>true]];
  const inFilt=()=>books.filter(FILT.find(f=>f[0]===filt)[2]);
  function startCard(b){
    const r=found[b.id],mine=b.stars,n=pick[b.id]||mine||r.sug_stars,st=`${n} star${n>1?'s':''}`,t=[['Why join',b.why],['What it has',b.has],['How to sign up',b.signup],['How to look after the account',b.care]].filter(x=>x[1]);
    return`<div class="pr-card bk-start" data-card="${b.id}"><div class="bk-item" style="border:0;padding:8px 0 0"><div class="bk-open"><span class="bk-no">${r.rank}</span>${e(b.name)}</div><div class="bk-rate${mine||pick[b.id]?'':' sug'}" role="group" aria-label="Stars for ${e(b.name)}">${[1,2,3,4,5].map(i=>`<button type="button" data-pick="${i}" class="${i<=n?'on':''}" aria-label="${i} star${i>1?'s':''}" aria-pressed="${i===n}">★</button>`).join('')}</div></div>
      <div class="pr-note" style="margin:2px 0 0">${mine?`<b>A coach gave it ${mine} star${mine>1?'s':''}.</b>`:`<b>Suggested: ${r.sug_stars} star${r.sug_stars>1?'s':''}.</b> ${e(r.sug_why)}`}</div><div class="pr-off" style="display:block">${e(r.worth)}</div>
      ${t.length?`<details class="bk-found" open style="margin:10px 0 0"><summary>What students would read (draft)</summary>${t.map(([h,x])=>`<p><b>${h}</b>\n${e(x)}</p>`).join('')}</details>`:''}
      <div class="pr-acts" style="margin-bottom:14px"><button class="btn btn-p btn-sm" data-ok="live" >Yes, ${st}. Show students</button><button class="btn btn-s btn-sm" data-ok="hide">Yes, keep hidden</button><button class="btn btn-s btn-sm" data-words="1">Change the words</button></div></div>`;
  }
  async function startTap(b){
    const id=b.closest('[data-card]').dataset.card,x=books.find(y=>y.id===id);
    if(b.dataset.pick){pick[id]=+b.dataset.pick;const c=b.closest('[data-card]'),o=c.querySelector('details').open;c.outerHTML=startCard(x);const d=document.querySelector(`[data-card="${id}"]`);d.querySelector('details').open=o;return d.querySelector(`[data-pick="${b.dataset.pick}"]`).focus({preventScroll:true})}
    const n=pick[id]||x.stars||found[id].sug_stars;
    if(b.dataset.words)return openBookie({...x,stars:n});
    const row={stars:n,live:b.dataset.ok==='live',checked_at:new Date().toISOString()},all=b.parentElement.querySelectorAll('button');all.forEach(y=>y.disabled=true);
    if(!await patch(row,id))return all.forEach(y=>y.disabled=false);
    Object.assign(x,row);delete pick[id];drawBooks();toast(row.live?x.name+' saved. Students can see it':x.name+' saved. Students can\'t see it yet');
  }
  function drawBooks(){
    if(filt==='start'&&!books.some(starting))filt='todo';
    const at=$('bk-filt').scrollLeft;
    $('bk-filt').innerHTML=FILT.filter(([k,,f])=>k!=='start'||books.some(f)).map(([k,l,f])=>`<button data-filt="${k}" aria-pressed="${k===filt}">${l} ${books.filter(f).length}</button>`).join('');$('bk-filt').scrollLeft=at;
    const typed=$('bk-find').value.trim(),q=canon(typed),hit=typed?books.filter(b=>b.name.toLowerCase().includes(typed.toLowerCase())||q&&canon(b.name).includes(q)):inFilt();
    if(filt==='start'&&!typed){
      const tops=books.filter(top),left=hit.length;
      $('bk-list').innerHTML=`<div class="msub" style="margin:12px 0 0">These ${tops.length} bookies are where most of the promo value your students logged in 2026 came from, biggest first. ${left} to go. The rest can wait.</div>`+hit.sort((a,b)=>found[a.id].rank-found[b.id].rank).map(startCard).join('');return}
    $('bk-list').innerHTML=hit.map(b=>{
      const tags=[b.live&&'Students see it',b.status==='closed'&&'Closed',b.status==='unsure'&&'Not sure it\'s open'].filter(Boolean).map(t=>`<span class="bk-tag">${t}</span>`).join('')+(b.checked_at?'':'<span class="bk-tag todo">Not checked</span>');
      return`<div class="bk-item"><button class="bk-open" data-bk="${b.id}">${e(b.name)}<span>${tags}</span></button>${b.general?'':rate(b)}</div>`}).join('')||`<div class="pr-empty">${typed?'No bookie by that name.':filt==='todo'&&books.length?'All filled in.':'None here.'}</div>`;
    if(typed&&!books.some(b=>canon(b.name)===q))$('bk-list').insertAdjacentHTML('beforeend',`<button class="btn btn-s" data-new="1" style="margin-top:12px">Add ${e(typed.slice(0,40))}</button>`);
  }
  const bval=()=>{const v=id=>$(id).value.trim()||null;
    return{name:v('bf-name')||'',stars:bf.stars||null,why:v('bf-why'),has:v('bf-has'),signup:v('bf-signup'),care:v('bf-care'),expiry:v('bf-expiry'),min_runners:v('bf-min'),owner:v('bf-owner'),website:v('bf-web'),...(bf.general?{top_line:v('bf-top')}:{}),status:$('bf-status').value,app_only:$('bf-app').checked,live:$('bf-live').checked}};
  const state=()=>JSON.stringify([bval(),bf.add,$('bf-words').value]);
  function drawFormPromos(){
    const box=$('bf-promos');if(!box)return;
    const name=canon($('bf-name').value),ps=list.filter(p=>canon(p.bookie)===name).sort(byEv);
    box.innerHTML=(bf.add.length?bf.add.map((p,i)=>`<div class="new" style="border-radius:12px;padding:0 12px;margin:8px 0">${row(p,{days:1,extra:()=>`<div class="pr-acts"><button class="btn btn-s btn-sm" style="flex-grow:0" data-drop="${i}">Leave this out</button></div>`})}</div>`).join(''):'')+
      (ps.map(p=>row(p,{days:1,extra:p=>`<div class="pr-acts"><button class="btn ${p.live?'btn-s':'btn-p'} btn-sm" style="flex-grow:0" data-live="${p.id}">${p.live?'Hide from students':'Show to students'}</button><button class="btn btn-s btn-sm" data-edit="${p.id}">Edit</button></div>`})).join('')||(bf.add.length?'':'<div class="msub" style="margin:0">None yet. Say one above with its day, such as "money back 2nd or 3rd on Saturdays".</div>'));
  }
  function openBookie(b){
    bf={id:b.id||null,name:b.name,stars:b.stars||null,stale:!b.checked_at,add:[],was:null,general:b.general};
    if(!$('bk-form'))document.body.insertAdjacentHTML('beforeend','<div class="modal" id="bk-form"></div>');
    const m=$('bk-form'),r=found[b.id],f=(id,l,x,ph='')=>`<div><label for="${id}">${l}</label><input type="text" id="${id}" autocomplete="off" placeholder="${ph}" value="${e(x)}"></div>`,hide=b.general?' style="display:none"':'';
    m.innerHTML=`<div class="mbox lform" role="dialog" aria-labelledby="bf-t"><button class="mclose" data-close="1" aria-label="Close">✕</button><div class="mtitle" id="bf-t">${e(b.name||'New bookie')}</div>
      <div class="msub">${b.general?'Shown at the top of the list. Say it once here and you don\'t need to repeat it for each bookie.':b.checked_at?'Last saved '+new Date(b.checked_at).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'}):b.id?'Not checked yet. What\'s here is a starting point, so change anything.':'New'}</div>
      <div${hide}><div id="bf-stars">${rate(b,1)}</div></div>
      <label for="bf-words" style="margin-top:12px">Type or say anything, then press Sort it</label><textarea id="bf-words" placeholder="Four stars. Sign up because... When you join... Look after it by... Bonus bets last 7 days."></textarea>
      <button class="btn btn-p" data-sort="1" style="margin:0 0 14px">Sort it</button>
      ${r?`<details class="bk-found"><summary>What the research found (not checked)</summary><p>${e(r.found)}</p>${r.sources.length?`<p>${r.sources.filter(x=>/^https?:\/\//.test(x)).map(x=>`<a href="${e(x)}" target="_blank" rel="noopener">${e(x.replace(/^https?:\/\/(www\.)?/,'').split('/')[0])}</a>`).join(', ')}</p>`:''}</details>`:''}
      ${b.general?`<label for="bf-top">The line above the whole list</label><textarea id="bf-top" maxlength="300" placeholder="${e(TOP)}" style="min-height:64px">${e(b.top_line)}</textarea>`:''}
      ${TXT.map(k=>`<div${b.general&&k==='has'?hide:''}><label for="bf-${k}">${b.general&&k==='why'?'Anything to say first':LBL[k]}</label><textarea id="bf-${k}" maxlength="2000">${e(b[k])}</textarea></div>`).join('')}
      <div${hide}><label>Its usual promos</label><div id="bf-promos" style="margin-bottom:14px"></div>
      <div class="lgrid2">${f('bf-expiry','Bonus bets last',b.expiry,'7 days')}${f('bf-min','Minimum runners',b.min_runners,'8 runners')}${f('bf-owner','Same company as',b.owner)}${f('bf-web','Website',b.website)}${f('bf-name','Name',b.name)}<div><label for="bf-status">Is it open?</label><select id="bf-status">${[['open','Open'],['unsure','Not sure'],['closed','Closed']].map(([v,l])=>`<option value="${v}"${(b.status||'open')===v?' selected':''}>${l}</option>`).join('')}</select></div></div>
      <label style="display:flex;align-items:center;gap:10px;margin:4px 0 0;font-size:14px"><input type="checkbox" id="bf-app"${b.app_only?' checked':''}>Only in the app</label></div>
      <div class="bk-foot"><label><input type="checkbox" id="bf-live"${b.live?' checked':''}>Students can see it</label><button class="btn btn-s" data-save="1">Save</button><button class="btn btn-p" data-save="next">Save, next bookie</button></div>
      ${b.id&&!b.general?'<button class="btn btn-s btn-sm" data-del="1" style="color:var(--r);margin-top:6px">Delete this bookie</button>':''}</div>`;
    drawFormPromos();m.classList.add('open');m.scrollTop=0;bf.was=state();
  }
  const stars=n=>{bf.stars=n;$('bf-stars').innerHTML=rate({name:bf.name,stars:n},1)};
  function sortIn(text){
    const r=sortWords(text,bf.general?'':bf.name||$('bf-name').value),put=(id,v)=>{$(id).value=v;$(id).classList.add('new')};
    TXT.forEach(k=>{if(!r.text[k])return;let to=bf.general&&k==='has'?'care':k,x=$('bf-'+to);
      // Your words replace a draft nobody has checked, and go on the end of anything you've already written
      const keep=bf.stale&&!x.classList.contains('new')?'':x.value.trim();put('bf-'+to,(keep?keep+' ':'')+r.text[k])});
    if(!bf.general){
      if(r.stars)stars(r.stars);
      if(r.expiry)put('bf-expiry',r.expiry);if(r.min_runners)put('bf-min',r.min_runners);if(r.owner)put('bf-owner',r.owner);if(r.website)put('bf-web',r.website);
      if(r.status){$('bf-status').value=r.status;$('bf-status').classList.add('new')}if(r.app_only)$('bf-app').checked=true;
      const same=(a,b)=>canon(a.bookie)===canon(b.bookie)&&a.promo.toLowerCase()===b.promo.toLowerCase()&&a.days+''===b.days+''&&(a.sport||'')===(b.sport||'');
      r.promos.forEach(p=>{p.bookie=bf.name;if(!list.some(x=>same(x,p))&&!bf.add.some(x=>same(x,p)))bf.add.push(p)});drawFormPromos();
    }
    $('bf-words').value='';
    // offsetTop, because the sheet may still be sliding up
    const x=document.querySelector('#bk-form .new')||$('bf-stars');$('bk-form').scrollTo({top:x.offsetTop+$('bk-form').firstChild.offsetTop-190,behavior:'smooth'});
  }
  function fromWords(){
    const t=$('bk-words').value.trim();if(!t)return $('bk-words').focus();
    const all=/\b(every|all|any) bookies?\b/i.exec(t),hit=named(t,books.filter(b=>!b.general).map(b=>b.name));
    let b;
    if(all&&(!hit||all.index<hit.i))b=books.find(x=>x.general);
    if(!b&&hit)b=books.find(x=>canon(x.name)===canon(hit.name))||{name:hit.name};
    if(!b){const m=/^\W*([a-z0-9][\w.']*(?: (?!is\b|has\b|have\b|are\b|gets?\b|you\b|sign\b|because\b|\d|one\b|two\b|three\b|four\b|five\b)[\w.']+)?)(?=\s*[:,.-]|\s+(?:is|has|have|are|gets?)\b)/i.exec(t);
      if(!m)return toast('Start with the bookie\'s name','err');b={name:m[1].replace(/\b[a-z]/g,c=>c.toUpperCase()).slice(0,40)}}
    openBookie(b);sortIn(t);
  }
  async function patch(row,id){
    row.updated_at=new Date().toISOString();
    const{data,error}=await(id?supa.from('bookies').update(row).eq('id',id):supa.from('bookies').insert(row)).select('id');
    if(error||!data||!data.length){fail(error&&/bookies_name/.test(error.message)?{message:'there is already a bookie with that name'}:error&&/website/.test(error.message)?{message:'check the website'}:error||{message:'it may have been deleted'});return null}
    return data[0].id;
  }
  async function saveBookie(b){
    if($('bf-words').value.trim())sortIn($('bf-words').value);   // words still in the box count
    const v=bval(),old=books.find(x=>x.id===bf.id)||{};
    if(!v.name)return toast('It needs a name','err');
    if(v.website&&!/^https:\/\//.test(v.website))v.website='https://'+v.website.replace(/^http:\/\//,'');
    const row={checked_at:new Date().toISOString()};
    for(const k in v)if((v[k]==null?null:v[k])!==(old[k]==null?null:old[k]))row[k]=v[k];   // only what changed, so two coaches don't undo each other
    document.querySelectorAll('#bk-form [data-save]').forEach(x=>x.disabled=true);
    const id=await patch(row,bf.id);let ok=!!id;
    if(ok){
      bf.id=id;bf.stale=false;const by=await who();
      if(bf.add.length){const{error}=await supa.from('promo_routine').insert(bf.add.map(p=>({...p,bookie:v.name,live:v.live,updated_by:by}))).select('id');if(error){ok=false;fail({message:'the bookie saved, but not its promos. '+error.message})}else bf.add=[]}
      const todo=b.dataset.save==='next'?books.filter(FILT[1][2]):[],at=todo.findIndex(x=>x.id===id),next=ok&&todo.filter(x=>x.id!==id)[Math.max(0,at)%Math.max(1,todo.length-(at>-1))];
      await load();
      if(ok){bf=null;$('bk-words').value='';if(next){openBookie(books.find(x=>x.id===next.id)||next);toast('Saved. Next: '+next.name)}else{$('bk-form').classList.remove('open');toast(v.live?'Saved. Students can see it':'Saved. Students can\'t see it yet')}return}
    }
    document.querySelectorAll('#bk-form [data-save]').forEach(x=>x.disabled=false);
  }
  document.addEventListener('click',async ev=>{
    const m=$('bk-form');if(!m||!bf||!m.contains(ev.target))return;
    const b=ev.target.closest('button');
    if(ev.target===m||b&&b.dataset.close){if(state()===bf.was||await ask('Close without saving your changes?','Close without saving')){bf=null;m.classList.remove('open')}return}
    if(!b)return;
    if(b.dataset.star)return stars(+b.dataset.star===bf.stars?null:+b.dataset.star);
    if(b.dataset.sort)return $('bf-words').value.trim()?sortIn($('bf-words').value):$('bf-words').focus();
    if(b.dataset.drop){bf.add.splice(+b.dataset.drop,1);return drawFormPromos()}
    if(b.dataset.save)return saveBookie(b);
    if(b.dataset.del&&await ask('Delete '+bf.name+' from the list? This can\'t be undone.','Delete')){
      const{error}=await supa.from('bookies').delete().eq('id',bf.id);if(error)return toast('Not deleted: '+error.message,'err');
      bf=null;m.classList.remove('open');await load();toast('Deleted');
    }
  });
  document.addEventListener('click',async ev=>{
    const b=ev.target.closest('#pr-coach button,#bf-promos button');if(!b||b.dataset.drop)return;
    if(b.dataset.tab){tab=b.dataset.tab;return showTab()}
    if(b.dataset.yes||b.dataset.no||b.dataset.chg||b.dataset.back)return answer(b);
    if(b.closest('[data-card]'))return startTap(b);
    if(b.dataset.filt){filt=b.dataset.filt;$('bk-find').value='';return drawBooks()}
    if(b.id==='bk-sort')return fromWords();
    if(b.dataset.new)return openBookie({name:$('bk-find').value.trim().slice(0,40)});
    if(b.dataset.bk)return openBookie(books.find(x=>x.id===b.dataset.bk));
    if(b.dataset.rate){const x=books.find(y=>y.id===b.dataset.rate),n=+b.dataset.n===x.stars?null:+b.dataset.n;if(await patch({stars:n},x.id)){x.stars=n;const g=b.parentElement;if(g.isConnected)g.outerHTML=rate(x)}return}
    if(b.id==='pr-add')return add(b);
    const p=list.find(x=>x.id===(b.dataset.live||b.dataset.edit));
    if(b.dataset.edit&&p)return edit(p);
    if(b.dataset.live&&p){b.disabled=true;if(await save({live:!p.live},p.id))toast(p.live?'Hidden from students':'Students can see it now');else b.disabled=false}
    if(b.dataset.all){
      // Only the ones on this screen, never one the other coach has just added
      const ids=list.filter(x=>!x.live&&!nos.has('p:'+x.id)).map(x=>x.id);if(!await ask('Show all '+ids.length+' hidden promos to students?','Show them'))return;
      const{error}=await supa.from('promo_routine').update({live:true,updated_at:new Date().toISOString(),updated_by:await who()}).in('id',ids);
      if(error)return fail(error);await load();toast('Students can see them now');
    }
  });
  window.loadRoutine=load;
}
if($('next-btn'))student();else if($('pr-coach'))coach();
})();
