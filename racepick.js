// Pick a horse: the quickest way from a racing promo to the right horse. The prices are read off the bookie's and Betfair's own apps by
// the person holding the phone and tapped in here, one app at a time. Nothing is fetched, and no bet is placed from here.
// Whether a price is good enough, and what it's worth, is worked out by DayPlan.price, the same sum as the check on Home, with the
// figures that come with the day's plan. So it only opens for the account that has a plan.
(function(){
const KEY='mb_racepick',e=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),$=i=>document.getElementById(i);
const KINDS=[['mb','2nd or 3rd'],['mb2','2nd only'],['cash','Cash back'],['boost','Boost'],['bonus','Bonus bet']],TYPE={mb:/3rd|2\/3/i,mb2:/2nd(?!.*3rd)/i,cash:/cash/i,boost:/boost/i};
const BANDS=[[7,'7 or less',7],[8,'8 or 9',9],[10,'10 or 11',11],[12,'12 or 13',13],[14,'14 or more',24]],FRESH=12*6e4; // prices older than this are thrown away
const rules=()=>{try{return window.DayPlan&&DayPlan.rules?DayPlan.rules():null}catch(x){return null}};
// Kept on this device only, so going to the other app and back can't lose it. set: what is remembered for next time
let S={kind:'mb',acc:'',set:{},race:'',n:0,rows:[],at:0},c={r:0,f:'n'},buf='',setup=false,last=null;
try{const o=JSON.parse(localStorage.getItem(KEY)||'null');if(o&&Array.isArray(o.rows))S={...S,...o}}catch(x){}
const keep=()=>{S.at=Date.now();try{localStorage.setItem(KEY,JSON.stringify(S))}catch(x){}};
const field=()=>S.kind!=='boost'&&S.kind!=='bonus',books=()=>peek(K.bookies,[]).filter(b=>b.active),name=b=>b.alias||b.name,money=n=>'$'+(Math.round(n*100)/100).toFixed(2).replace(/\.00$/,'');
// The promo type and stake: what was picked here last for this account, or what was logged there last, or the closest name
function usual(){
  const k=S.acc+'|'+S.kind,o=S.set[k];if(o&&(S.kind==='bonus'||peek(K.promos,[]).some(p=>p.id===o.promo)))return o;
  const fit=peek(K.promos,[]).filter(p=>TYPE[S.kind]&&TYPE[S.kind].test(p.name)),ids=new Set(fit.map(p=>p.id)),l=peek(K.bets,[]).filter(b=>!b.deleted&&ids.has(b.promoId)&&b.bookieId===S.acc),b=l[l.length-1];
  return{promo:b?b.promoId:fit.length?fit[0].id:'',stake:b&&b.stake>0?Math.min(b.stake,S.kind==='boost'?100:50):50};
}
const put=o=>{S.set[S.acc+'|'+S.kind]={...usual(),...o};keep()};
// 360 is 3.60. A long price needs its dot, or OK after two numbers: 12 is 12.00. Bonus bets want long ones, so there 120 is 12.00
function val(b){if(!b)return 0;if(b.includes('.'))return parseFloat(b)||0;const n=+b;return b.length>2?(S.kind==='bonus'&&b[0]==='1'?n/10:n/100):b.length===2&&n>26?n/10:n}
const full=b=>b.includes('.')?/\.\d\d$/.test(b):b.length===3;
const judge=x=>x.o>1&&x.b>1?DayPlan.price(S.kind,x.o,x.b,S.n||8,usual().stake||50,rules()):null;
// The best of the ones good enough. $2 to $5 goes first on money backs, and $6 to $16 on bonus bets: those are the prices that held up
function best(){const out=x=>S.kind==='bonus'?x.o<6||x.o>16:x.v.long;return S.rows.map(x=>({...x,v:judge(x)})).filter(x=>x.v&&x.v.ok).sort((a,b)=>out(a)-out(b)||b.v.ev-a.v.ev)[0]||null}
const todo=f=>S.rows.findIndex(x=>!(x[f]>1));
function first(){buf='';const i=todo('b');c=field()&&!S.n?{f:'n'}:!S.rows.length?{r:0,f:'no'}:i<0?{f:''}:S.rows.some(x=>x.b>1)?{r:i,f:'b'}:todo('o')>=0?{r:todo('o'),f:'o'}:{r:S.rows.length,f:'no'}}
function set(v){
  const x=S.rows[c.r];if(!x||!(v>1)){toast('That price is too short. Try again.','warn');buf='';return draw()}
  x[c.f]=v;buf='';keep();
  // down one app's prices first, then the other's, so each app is opened once
  if(c.f==='o'){const again=S.rows.some(y=>y.b>1);c=again?{r:todo('b'),f:todo('b')<0?'':'b'}:{r:S.rows.length,f:S.rows.length<6?'no':'b'};if(c.f==='b'&&!again)c.r=0}
  else{const i=todo('b');c=i<0?{f:''}:{r:i,f:'b'}}
  draw();
}
const cell=(x,i,f)=>{const on=c.r===i&&c.f===f,t=on&&buf?val(buf).toFixed(2):x[f]>1?x[f].toFixed(2):'';return`<button type="button" class="rp-c${on?' on':''}" data-cell="${i}|${f}" aria-label="${f==='o'?'Bookie':'Betfair'} price for number ${x.no}${t?', '+t:''}">${t||(on?'_':'')}</button>`};
function table(){
  if(!S.rows.length)return'';const top=best();
  return`<div class="rp-t"><div class="rp-h"><span>No.</span><span>${S.kind==='boost'?'Boosted':'Bookie'}</span><span>Betfair</span><span>Worth</span></div>${S.rows.map((x,i)=>{const v=judge(x);
    return`<div class="rp-r${top&&top.no===x.no?' top':''}"><button type="button" class="rp-no" data-drop="${i}" aria-label="Take number ${x.no} out">${x.no}</button>${cell(x,i,'o')}${cell(x,i,'b')}<span class="${v?v.ok?'g':'q':''}">${v?v.ok?money(v.ev):'Skip':''}</span></div>`}).join('')}</div>`;
}
const key=(t,a,k='')=>`<button type="button" class="${k}" data-key="${a}">${t}</button>`;
function pad(){
  if(c.f==='n')return`<p class="rp-q">How many runners, after scratchings?</p><div class="rp-b">${BANDS.map(b=>`<button type="button" data-n="${b[0]}">${b[1]}</button>`).join('')}</div>`;
  if(c.f==='no'){const max=field()?BANDS.find(b=>b[0]===S.n)[2]:24,ready=S.rows.length&&todo('o')<0;
    return`<p class="rp-q">${ready?'Next horse’s number, or:':S.kind==='bonus'?'In the bookie’s app: tap a horse’s number between $6 and $16':S.kind==='boost'?'Tap the boosted horse’s number':'In the bookie’s app: tap a horse’s number between $2 and $5'}</p>${ready?'<button type="button" class="btn btn-p rp-go" data-next="1">Now the Betfair prices</button>':''}<div class="rp-g">${Array.from({length:max},(_,i)=>i+1).filter(n=>!S.rows.some(x=>x.no===n)).map(n=>`<button type="button" data-no="${n}">${n}</button>`).join('')}</div>`}
  if(c.f==='o'||c.f==='b'){const x=S.rows[c.r];
    return`<p class="rp-q">${c.f==='o'?(S.kind==='boost'?'Boosted price':'Bookie’s price'):'Betfair’s lay price, the pink one,'} for <b>number ${x.no}</b></p><div class="rp-k">${[1,2,3,4,5,6,7,8,9].map(n=>key(n,n)).join('')}${key('.','.')}${key(0,0)}${buf?key('OK','ok','ok'):key('⌫','del')}</div><p class="rp-s">3, 6, 0 is $3.60. For $12 or more, tap 1, 2, OK.${buf?' <button type="button" data-key="clear">Clear</button>':''}</p>`}
  return'';
}
function verdict(){
  if(c.f!==''||!S.rows.length)return'';const t=best(),o=usual(),b=books().find(y=>y.id===S.acc);
  if(!t){const near=S.rows.map(x=>({...x,v:judge(x)})).filter(x=>x.v).sort((a,z)=>a.v.low/a.o-z.v.low/z.o)[0];
    return`<div class="rp-v no"><b>Skip this race</b><p>${near?`Closest is number ${near.no}, which needs $${near.v.low.toFixed(2)} or more.`:''}</p></div><div class="rp-a"><button type="button" class="btn btn-p" data-clear="1">Next race</button><button type="button" class="btn btn-s" data-more="1">Add a horse</button></div>`}
  const odd=S.kind==='bonus'?t.o<6||t.o>16:t.v.long,again=S.race&&S.acc&&peek(K.bets,[]).some(y=>!y.deleted&&y.bookieId===S.acc&&y.date===today()&&String(y.notes||'').includes('· '+S.race+' ·'));
  return`<div class="rp-v yes"><b>Number ${t.no} at $${t.o.toFixed(2)}</b><p>${money(o.stake)}${S.kind==='bonus'?' bonus bet':''} to win${b&&S.kind!=='bonus'?' with '+e(name(b)):''}. Worth about <b class="g">${money(t.v.ev)}</b> on average.</p>${t.v.small?'<p>With under 8 runners I only counted 2nd, so check the offer pays 3rd.</p>':''}${odd?`<p>${S.kind==='bonus'?'Outside $6 to $16, which is what was tested.':'Over $5 has been up and down, so a shorter one is better if there is one.'}</p>`:''}${S.kind==='bonus'?'<p>It loses most of the time.</p>':''}${again?`<p><b>You already logged one on ${e(S.race)} here today.</b> Most offers only count one bet a race.</p>`:''}</div>
  <div class="rp-a">${S.kind==='bonus'?'<button type="button" class="btn btn-p" data-bon="1">Open Bonuses</button>':`<button type="button" class="btn btn-p" data-log="1">It’s on, log it</button>`}<button type="button" class="btn btn-s" data-clear="1">Next race</button><button type="button" class="btn btn-s" data-more="1">Add a horse</button></div>`;
}
function settings(){
  const o=usual(),b=books().find(y=>y.id===S.acc),p=peek(K.promos,[]).find(y=>y.id===o.promo),bon=S.kind==='bonus',lack=!bon&&(!b||!p);
  if(!setup&&!lack)return`<button type="button" class="rp-set" data-setup="1"><span>${bon?'':e(name(b))+', '+e(p.name)+', '}${money(o.stake)}${S.race?', '+e(S.race):''}</span><i>Change</i></button>`;
  return`<div class="rp-f">${bon?'':`<label>Bookie<select data-in="acc"><option value="">Pick one</option>${books().map(y=>`<option value="${e(y.id)}"${y.id===S.acc?' selected':''}>${e(name(y))}</option>`).join('')}</select></label><label>Log it as<select data-in="promo"><option value="">Pick a promo type</option>${peek(K.promos,[]).map(y=>`<option value="${e(y.id)}"${y.id===o.promo?' selected':''}>${e(y.name)}</option>`).join('')}</select></label>`}<label>${bon?'Bonus $':'Stake $'}<input inputmode="decimal" autocomplete="off" data-in="stake" value="${o.stake}"></label><label>Race, if you like<input autocomplete="off" data-in="race" value="${e(S.race)}" placeholder="Randwick R4"></label>${lack?'':'<button type="button" class="btn btn-s" data-setup="">Done</button>'}</div>`;
}
function draw(){
  const box=$('rp');if(!box)return;
  box.firstChild.innerHTML=`<div class="rp-top"><h2>Pick a horse</h2><button type="button" data-shut="1" aria-label="Close">✕</button></div>
  <div class="rp-n">${KINDS.map(k=>`<button type="button" data-kind="${k[0]}" aria-pressed="${k[0]===S.kind}">${k[1]}</button>`).join('')}</div>${settings()}
  ${last?`<p class="rp-l">${e(last.t)} <button type="button" data-undo="1">Undo</button></p>`:''}${field()&&S.n?`<button type="button" class="rp-set" data-runners="1"><span>${BANDS.find(b=>b[0]===S.n)[1]} runners</span><i>Change</i></button>`:''}${table()}${verdict()}${pad()}`;
}
function clear(next){S.rows=[];S.n=0;if(next)S.race=S.race.replace(/(\d+)\s*$/,n=>+n+1);keep();first()}
function log(){
  const t=best(),o=usual(),b=books().find(y=>y.id===S.acc);if(!t)return draw();
  if(!b||!o.promo){setup=true;return draw()}if(!(o.stake>0)){setup=true;toast('Put the stake in first','warn');return draw()}
  // a second quick tap finds the prices already cleared, so it can't log twice
  const id=oneSave({acc:b.id,book:b.name,promo:o.promo,odds:t.o,stake:o.stake,note:`${t.no}. Horse ${t.no} · ${S.race?S.race+' · ':''}Betfair ${t.b.toFixed(2)}`});
  if(!id)return; // the tracker has said why, and everything here stays put
  put({});last={id,t:`Logged ${money(o.stake)} on number ${t.no} at ${name(b)}.`};clear(true);draw();
}
function press(ev){
  const b=ev.target.closest('button');if(!b){if(ev.target.id==='rp')shut();return}const D=b.dataset;
  if(D.shut)return shut();
  if(D.kind){S.kind=D.kind;buf='';setup=false;if(!field())S.n=0;keep();first();return draw()}
  if('setup'in D){setup=!!D.setup;return draw()}
  if(D.undo){if(last&&oneUnsave([last.id])!==false){last=null;toast('Taken out of your tracker. If it is on at the bookie, it is still on.','info')}return draw()}
  if(D.runners){c={f:'n'};buf='';return draw()}
  if(D.n){S.n=+D.n;keep();first();return draw()}
  if(D.no){S.rows.push({no:+D.no});c={r:S.rows.length-1,f:'o'};buf='';keep();return draw()}
  if(D.next){c={r:Math.max(0,todo('b')),f:'b'};buf='';return draw()}
  if(D.more){c={r:S.rows.length,f:'no'};return draw()}
  if(D.drop){S.rows.splice(+D.drop,1);keep();first();return draw()}
  if(D.cell){const[i,f]=D.cell.split('|');c={r:+i,f};buf='';return draw()}
  if(D.clear){last=null;clear(true);return draw()}
  if(D.bon){shut();showTab('bonuses');return}
  if(D.log)return log();
  if(D.key)return tap(D.key);
}
function tap(k){
  if(c.f!=='o'&&c.f!=='b')return;
  if(k==='ok')return buf&&set(val(buf));if(k==='clear'){buf='';return draw()}if(k==='del'){buf=buf.slice(0,-1);if(!buf)S.rows[c.r][c.f]=0;return draw()}
  if(k==='.'&&(buf.includes('.')||!buf))return;buf+=k;if(full(buf))return set(val(buf));draw();
}
function change(ev){
  const k=ev.target.dataset.in,v=ev.target.value;if(!k)return;
  if(k==='race'){S.race=v.trim();keep();return}if(k==='stake'){put({stake:parseFloat(v.replace(',','.'))||0});return}
  if(k==='acc'){S.acc=v;keep();setup=true;return draw()}if(k==='promo'){put({promo:v});setup=true;return draw()}
}
function keys(ev){
  if(!$('rp'))return;if(ev.key==='Escape')return shut();if(/INPUT|SELECT/.test(ev.target.tagName))return;
  const k=/^[\d.]$/.test(ev.key)?ev.key:ev.key==='Backspace'?'del':ev.key==='Enter'&&buf?'ok':'';if(k&&(c.f==='o'||c.f==='b')){ev.preventDefault();tap(k)}
}
let from=null;
function shut(){const b=$('rp');if(!b)return;b.remove();document.body.style.overflow='';document.removeEventListener('keydown',keys);if(from&&from.isConnected)from.focus()}
function open(o={}){
  if(!rules()){toast('Today’s plan hasn’t come through yet, and the racing figures come with it. Try again in a minute.','warn');return}
  if(Date.now()-S.at>FRESH){S.rows=[];S.n=0}last=null;setup=false;
  if(o.kind&&o.kind!==S.kind||o.acc&&o.acc!==S.acc){if(o.kind)S.kind=o.kind;if(o.acc)S.acc=o.acc}
  if(!books().some(b=>b.id===S.acc))S.acc='';keep();first();shut();from=document.activeElement;
  const d=document.createElement('div');d.id='rp';d.innerHTML='<div role="dialog" aria-modal="true" aria-label="Pick a horse"></div>';document.body.appendChild(d);document.body.style.overflow='hidden';
  d.addEventListener('click',press);d.addEventListener('change',change);document.addEventListener('keydown',keys);draw();d.querySelector('[data-shut]').focus({preventScroll:true});
}
document.head.insertAdjacentHTML('beforeend',`<style>
#rp{position:fixed;inset:0;z-index:900;background:#0009;display:flex;justify-content:center;align-items:flex-start;overflow:auto;overscroll-behavior:contain}#rp>div{width:100%;max-width:520px;min-height:100%;padding:calc(14px + env(safe-area-inset-top)) 18px calc(22px + env(safe-area-inset-bottom));background:var(--bg);color:var(--tx)}
@media(min-width:700px){#rp{padding:40px 0}#rp>div{min-height:0;border-radius:24px;background:var(--surf);padding:24px}}
#rp button{font-family:inherit;cursor:pointer;touch-action:manipulation}.rp-top{display:flex;justify-content:space-between;align-items:center}.rp-top h2{margin:0;font-size:24px}.rp-top button{width:44px;height:44px;border:0;border-radius:50%;background:var(--soft2);color:var(--tx);font-size:16px}
.rp-n{display:flex;gap:6px;overflow-x:auto;margin:10px -18px 10px;padding:0 18px;scrollbar-width:none}.rp-n::-webkit-scrollbar{display:none}.rp-n button{flex:none;min-height:44px;padding:0 14px;border:0;border-radius:99px;background:var(--soft2);color:var(--tx2);font-size:14px;font-weight:600}.rp-n [aria-pressed=true]{background:var(--main);color:var(--on-main)}
.rp-set{display:flex;justify-content:space-between;align-items:center;gap:12px;width:100%;min-height:44px;padding:0;border:0;border-top:1px solid var(--line);background:none;color:var(--tx2);font-size:14px;text-align:left}.rp-set i{font-style:normal;font-weight:700;color:var(--tx)}
.rp-f{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:10px 0;border-top:1px solid var(--line)}.rp-f label{min-width:0;font-size:13px;font-weight:600;color:var(--tx3)}.rp-f select,.rp-f input{width:100%;min-height:48px;margin-top:4px;font-size:16px}.rp-f .btn{grid-column:1/-1;min-height:44px}
.rp-h,.rp-r{display:grid;grid-template-columns:48px 1fr 1fr 74px;gap:8px;align-items:center}.rp-h{padding:8px 0 4px;border-top:1px solid var(--line);font-size:13px;font-weight:600;color:var(--tx3)}.rp-h span:first-child{text-align:center}.rp-h span:last-child,.rp-r>span{text-align:right}.rp-r{margin-bottom:6px;font-size:16px;font-weight:700}
.rp-no{height:44px;border:0;border-radius:12px;background:var(--soft2);color:var(--tx);font-size:17px;font-weight:800}.rp-c{height:44px;border:0;border-radius:12px;background:var(--soft);color:var(--tx);font-size:18px;font-weight:700;font-variant-numeric:tabular-nums}.rp-c.on{box-shadow:inset 0 0 0 2px var(--tx)}.rp-r.top .rp-no{background:#22b866;color:#04210f}
#rp .g{color:#22b866}body.light #rp .g{color:#12783f}#rp .q{color:var(--tx3)}
.rp-q{margin:12px 0 10px;font-size:16px;line-height:1.4;color:var(--tx)}.rp-b,.rp-g,.rp-k{display:grid;gap:8px}.rp-b{grid-template-columns:1fr 1fr}.rp-g{grid-template-columns:repeat(6,1fr)}.rp-k{grid-template-columns:repeat(3,1fr)}.rp-b button,.rp-g button,.rp-k button{min-height:54px;border:0;border-radius:14px;background:var(--soft2);color:var(--tx);font-size:20px;font-weight:700}.rp-b button{font-size:16px}.rp-g button{min-height:48px;font-size:18px}.rp-k .ok{background:var(--main);color:var(--on-main)}
#rp .btn{font-size:16px}.rp-go{width:100%;min-height:52px;margin-bottom:10px}.rp-s{margin:10px 0 0;font-size:13.5px;color:var(--tx3)}.rp-s button,.rp-l button{min-height:44px;padding:0 6px;border:0;background:none;color:var(--tx);font-size:14px;font-weight:700;text-decoration:underline}.rp-l{margin:0;padding:4px 0;border-top:1px solid var(--line);font-size:14px;color:var(--tx2)}
.rp-v{margin:12px 0;padding:14px 16px;border-radius:16px}.rp-v.yes{background:#22b86626}.rp-v.no{background:#e0a10026}.rp-v>b{display:block;font-size:22px;color:var(--tx)}.rp-v p{margin:4px 0 0;font-size:15px;line-height:1.5;color:var(--tx2)}.rp-a{display:flex;flex-wrap:wrap;gap:8px}.rp-a .btn{flex:1 1 auto;width:auto;min-height:50px;border-radius:99px}.rp-a .btn-p{flex-basis:100%}
</style>`);
window.racePick=open;window.racePickOn=()=>!!rules()&&typeof _oneTap!=='undefined'&&_oneTap;
})();
