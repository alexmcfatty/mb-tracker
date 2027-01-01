// The promos each bookie normally runs, day by day. One list in Supabase (promo_routine.sql), used by both apps:
// students read it from the Promos button, coaches write it in the dashboard under Stats > Weekly promos.
// Nothing here reads or changes a student's bets, balances or settings.
(function(){
const DAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],FULL=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const COLS='id,bookie,promo,days,sport,app_only,max_stake,ev,from_month,to_month,note,live';
const e=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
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
#promos-btn{margin-left:auto;flex-shrink:0}#promos-btn[hidden],.nav-tabs:has(.locked)~#promos-btn{display:none}#promos-btn:not([hidden])~#next-btn{margin-left:8px}#promos-btn:not([hidden])~#auth-nav{margin-left:8px!important}
@media(max-width:430px){.nav:has(#promos-btn:not([hidden])) :is(#promos-btn,#next-btn,#auth-nav .btn){padding-left:10px;padding-right:10px}#promos-btn:not([hidden])~#next-btn{margin-left:6px}#promos-btn:not([hidden])~#auth-nav{margin-left:2px!important}}
@media(max-width:389px){.nav:has(#promos-btn:not([hidden])) .nav-brand{font-size:0!important}.nav:has(#promos-btn:not([hidden])) .nav-brand b{display:none}}
.pr-off{display:inline-block;margin-top:9px;font-size:12px;color:var(--tx4)}.pr-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:11px}
.pr-card{margin-top:12px;padding:4px 16px;border:1px solid var(--line);border-radius:18px;background:var(--card)}.pr-card>.pr-h{margin-top:12px}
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
  const J='(?:normally|usually|generally|often|typically|always|have|has|had|do|does|runs?|offers?|gives?|there\'?s|an?|the|on|for|in|of|and|or|with|get|you|they|weekly|nights?|promos?|is|are)';
  const rest=t.replace(/\s+/g,' ').replace(new RegExp('^(?:[\\s,;:.–-]|\\b'+J+'\\b)+','i'),'').replace(new RegExp('(?:[\\s,;:.–-]|\\b'+J+'\\b)+$','i'),'').replace(/ ([,.])/g,'$1');
  if(!p.promo)p.promo=[n,legs,rest.replace(/\b(normally|usually|an?|the|on|and|in|for)\b/gi,' ').replace(/\s+/g,' ').trim()].filter(Boolean).join(' ').slice(0,80);
  else if(rest)p.note=(rest[0].toUpperCase()+rest.slice(1)).slice(0,400);
  p.promo=p.promo&&p.promo[0].toUpperCase()+p.promo.slice(1);
  return p;
}
window.PromoRoutine={parse,dayText,inSeason};

// ── Student app ──────────────────────────────────────────────────────────────
function student(){
  let list=[],view='day',day=todayNo(),user='';
  const nav=$('next-btn');
  nav.insertAdjacentHTML('beforebegin','<button type="button" class="btn btn-s btn-xs" id="promos-btn" hidden>Promos</button>');
  document.body.insertAdjacentHTML('beforeend',`<div class="modal" id="promos-modal"><div class="modal-box" role="dialog" aria-labelledby="pr-title"><h3 id="pr-title">What each bookie normally runs</h3>
    <div class="pr-seg"><button type="button" data-v="day">By day</button><button type="button" data-v="bookie">By bookie</button></div><div class="pr-days" id="pr-days"></div><div id="pr-body"></div>
    <div class="pr-note">Bookies change these and some accounts miss out, so check the promo and its terms in your own account before you bet.</div><button type="button" class="btn btn-s" id="pr-close" style="margin-top:12px">Close</button></div></div>`);
  const btn=$('promos-btn'),modal=$('promos-modal');
  function draw(){
    modal.querySelectorAll('[data-v]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===view));
    const now=todayNo(),m=new Date().getMonth()+1,box=$('pr-days');
    box.style.display=view==='day'?'':'none';
    box.innerHTML=DAYS.map((d,i)=>`<button type="button" data-d="${i+1}" class="${i+1===now?'now':''}" aria-label="${FULL[i]}${i+1===now?', today':''}" aria-pressed="${i+1===day}">${d}</button>`).join('');
    let h='';
    if(view==='day'){
      // A day still to come this week can fall in next month
      const on=new Date();on.setDate(on.getDate()+(day-now+7)%7);const mm=on.getMonth()+1;
      const here=list.filter(p=>p.days.includes(day)&&inSeason(p,mm)).sort(byEv),any=list.filter(p=>!p.days.length&&inSeason(p,mm)).sort(byEv);
      h=`<div class="pr-h">${day===now?'Today, '+FULL[day-1]:FULL[day-1]}</div>`+(here.map(p=>row(p,{bookie:1})).join('')||'<div class="pr-empty">Nothing regular on this day.</div>');
      if(any.length)h+='<div class="pr-h">Most weeks, but the day changes</div>'+any.map(p=>row(p,{bookie:1})).join('');
    }else h=groups(list).map(([k,ps])=>`<div class="pr-h">${e(k)}</div>`+ps.map(p=>row(p,{days:1})).join('')).join('');
    $('pr-body').innerHTML=h;
  }
  async function load(){
    const{data,error}=await supa.from('promo_routine').select(COLS).eq('live',true).order('bookie');
    if(error)return; // no signal or no table: keep what is showing
    list=data||[];btn.hidden=!list.length;if(modal.classList.contains('open'))draw();
  }
  const close=()=>{modal.classList.remove('open');btn.focus()};
  btn.onclick=()=>{view='day';day=todayNo();draw();modal.classList.add('open');$('pr-body').scrollTop=0;$('pr-close').focus();load()};
  modal.onclick=ev=>{const b=ev.target.closest('button');
    if(ev.target===modal||b&&b.id==='pr-close')return close();
    if(b&&b.dataset.v)view=b.dataset.v;else if(b&&b.dataset.d)day=+b.dataset.d;else return;
    const d=b.dataset.d;draw();$('pr-body').scrollTop=0;if(d)modal.querySelector(`[data-d="${d}"]`).focus()};
  modal.onkeydown=ev=>{if(ev.key==='Escape')close()};
  supa.auth.onAuthStateChange((_,session)=>setTimeout(()=>{
    const u=session&&session.user,ok=u&&!READONLY&&!COACHVIEW&&!(u.app_metadata&&u.app_metadata.plan==='free');
    if(!ok){user='';list=[];btn.hidden=true;modal.classList.remove('open');return}
    if(u.id!==user){user=u.id;load()}
  },0));
}

// ── Coach dashboard ──────────────────────────────────────────────────────────
function coach(){
  let list=[],form=null,was='';
  const body=()=>$('pr-coach');
  const fail=er=>toast('Not saved: '+er.message,'err');
  async function who(){const{data}=await supa.auth.getSession();return data.session&&data.session.user.email||null}
  async function load(){
    if(!body().firstChild)body().innerHTML=`<label for="pr-words" style="display:block;font-weight:700;margin-bottom:8px">Type or say what a bookie normally runs, one promo per line</label>
      <textarea id="pr-words" placeholder="Bet365 app normally has a 2 leg free hit on a Monday on NFL"></textarea>
      <button class="btn btn-p" id="pr-add" style="margin-top:10px">Add to the list</button>
      <div class="msub" style="margin-top:10px">New ones stay hidden until you show them to students.</div><div id="pr-list"></div>`;
    const{data,error}=await supa.from('promo_routine').select(COLS+',source').order('bookie');
    if(error){$('pr-list').innerHTML=`<div class="pr-empty">Could not load the list: ${e(error.message)}</div>`;return}
    list=data||[];draw();
  }
  function draw(){
    const off=list.filter(p=>!p.live).length;
    $('pr-list').innerHTML=(list.length?`<div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:20px"><b style="flex:1">${list.length-off} shown to students, ${off} hidden</b>${off?`<button class="btn btn-s btn-sm" data-all="1">Show all ${off} to students</button>`:''}</div>`:'<div class="pr-empty">Nothing here yet.</div>')+
      groups(list).map(([k,ps])=>`<div class="pr-card"><div class="pr-h">${e(k)}</div>${ps.map(p=>row(p,{days:1,extra:p=>(p.source?`<div class="pr-off">${e(p.source)}</div>`:'')+`<div class="pr-acts"><button class="btn ${p.live?'btn-s':'btn-p'} btn-sm" style="flex-grow:0" data-live="${p.id}">${p.live?'Hide from students':'Show to students'}</button><button class="btn btn-s btn-sm" data-edit="${p.id}">Edit</button></div>`})).join('')}</div>`).join('');
  }
  async function save(row,id){
    row.updated_at=new Date().toISOString();row.updated_by=await who();
    const q=id?supa.from('promo_routine').update(row).eq('id',id):supa.from('promo_routine').insert(row);
    const{data,error}=await q.select('id');
    if(error||!data||!data.length){fail(error||{message:'it may have been deleted'});return false}
    await load();return true;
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
  const val=()=>{const v=id=>$(id).value.trim()||null,num=id=>v(id)===null?null:+v(id);
    return{bookie:v('pf-bookie')||'',promo:v('pf-promo')||'',days:[...document.querySelectorAll('#pr-form [data-d][aria-pressed=true]')].map(x=>+x.dataset.d),sport:v('pf-sport'),max_stake:num('pf-max'),ev:num('pf-ev'),from_month:num('pf-from'),to_month:num('pf-to'),app_only:$('pf-app').checked,note:v('pf-note')}};
  function edit(p){
    form=p;
    if(!$('pr-form'))document.body.insertAdjacentHTML('beforeend','<div class="modal" id="pr-form"></div>');
    const m=$('pr-form'),f=(id,l,x,t='text')=>`<div><label for="${id}">${l}</label><input type="${t}" id="${id}" autocomplete="off" value="${e(x)}"${t==='number'?' inputmode="decimal" min="0" step="any"':''}></div>`;
    const mon=(id,l,x)=>`<div><label for="${id}">${l}</label><select id="${id}"><option value="">All year</option>${MON.map((n,i)=>`<option value="${i+1}"${x===i+1?' selected':''}>${n}</option>`).join('')}</select></div>`;
    m.innerHTML=`<div class="mbox lform" style="max-width:520px" role="dialog" aria-labelledby="pf-t"><button class="mclose" data-close="1" aria-label="Close">✕</button><div class="mtitle" id="pf-t" style="margin-bottom:14px">Edit promo</div>
      <div class="lgrid2">${f('pf-bookie','Bookie',p.bookie)}${f('pf-promo','Promo',p.promo)}</div>
      <label>Days (none picked means the day changes)</label><div class="pr-days">${DAYS.map((d,i)=>`<button type="button" data-d="${i+1}" aria-pressed="${p.days.includes(i+1)}">${d}</button>`).join('')}</div>
      <div class="lgrid2">${f('pf-sport','Sport',p.sport)}${f('pf-max','Max stake ($)',p.max_stake,'number')}${mon('pf-from','Runs from',p.from_month)}${mon('pf-to','Runs to',p.to_month)}${f('pf-ev','Usual EV (%)',p.ev,'number')}</div>
      <label style="display:flex;align-items:center;gap:10px;margin:4px 0 14px;font-size:14px"><input type="checkbox" id="pf-app"${p.app_only?' checked':''}>Only in the app</label>
      <label for="pf-note">Note for students</label><textarea id="pf-note" maxlength="400">${e(p.note)}</textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-p" data-save="1" style="flex:1 1 100%;padding:10px">Save</button><button class="btn btn-s" data-del="1" style="padding:10px;color:var(--r)">Delete</button></div></div>`;
    m.classList.add('open');was=JSON.stringify(val());
    m.onclick=async ev=>{
      const b=ev.target.closest('button');
      if(ev.target===m||b&&b.dataset.close){if(JSON.stringify(val())===was||confirm('Close without saving your changes?'))m.classList.remove('open');return}
      if(!b)return;
      if(b.dataset.d)b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');
      if(b.dataset.save){
        const r=val();
        if(!r.bookie||!r.promo)return toast('It needs a bookie and a promo','err');
        if(!r.from_month!==!r.to_month)return toast('Pick both months, or All year for both','err');
        b.disabled=true;if(await save(r,form.id)){m.classList.remove('open');toast('Saved')}b.disabled=false;
      }
      if(b.dataset.del&&confirm('Delete '+form.bookie+' '+form.promo+'? This can\'t be undone.')){
        const{error}=await supa.from('promo_routine').delete().eq('id',form.id);if(error)return toast('Not deleted: '+error.message,'err');
        m.classList.remove('open');await load();toast('Deleted');
      }
    };
  }
  document.addEventListener('click',async ev=>{
    const b=ev.target.closest('#pr-coach button');if(!b)return;
    if(b.id==='pr-add')return add(b);
    const p=list.find(x=>x.id===(b.dataset.live||b.dataset.edit));
    if(b.dataset.edit&&p)return edit(p);
    if(b.dataset.live&&p){b.disabled=true;if(await save({live:!p.live},p.id))toast(p.live?'Hidden from students':'Students can see it now');else b.disabled=false}
    if(b.dataset.all){
      // Only the ones on this screen, never one the other coach has just added
      const ids=list.filter(x=>!x.live).map(x=>x.id);if(!confirm('Show all '+ids.length+' hidden promos to students?'))return;
      const{error}=await supa.from('promo_routine').update({live:true,updated_at:new Date().toISOString(),updated_by:await who()}).in('id',ids);
      if(error)return fail(error);await load();toast('Students can see them now');
    }
  });
  window.loadRoutine=load;
}
if($('next-btn'))student();else if($('pr-coach'))coach();
})();
