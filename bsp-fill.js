// Fill BSPs: a Betfair starting price file in, one list to check, one press to save.
// Only shows on the one account it was made for. Files are read on the device and never stored or sent anywhere.
// Only blank BSPs are filled. Uses the student app's own ls, ss, K, now, esc, toast, fmtD, bkName, isHk and slipTrack.
(function(){
// A fingerprint of the account id, so the id itself isn't in this public file
const FOR='df9a23ff5c85eaf2d993b89957b2ec82df1e95a9ea7cd393a54147cea3d40bb5';
const LIST='https://promo.betfair.com/betfairsp/prices';
const $=id=>document.getElementById(id);
const squash=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
// "3. O'Fast Horse (IRE)" and "O Fast Horse" are the same runner
const runner=s=>squash(String(s||'').replace(/^\s*\d+\s*\.\s*/,'').replace(/\s*\([a-z]{2,3}\)\s*$/i,''));
const viewing=()=>(typeof COACHVIEW!=='undefined'&&!!COACHVIEW)||(typeof READONLY!=='undefined'&&!!READONLY);
let mine=null;                       // the account the button is showing for
let rows=[],files=[],list=[],who=null,saved=null,busy=false;

// ── Reading a file ──
function csv(text){
  const out=[];let row=[],v='',q=false;
  for(let i=0;i<text.length;i++){const c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){v+='"';i++}else q=false}else v+=c}
    else if(c==='"')q=true;
    else if(c===','){row.push(v);v=''}
    else if(c==='\n'||c==='\r'){if(v||row.length){row.push(v);out.push(row)}row=[];v=''}
    else v+=c}
  if(v||row.length){row.push(v);out.push(row)}
  return out;
}
const day=s=>{let m=/(\d{4})-(\d\d)-(\d\d)/.exec(s);if(m)return m[0];m=/(\d\d)[-\/](\d\d)[-\/](\d{4})/.exec(s);return m?m[3]+'-'+m[2]+'-'+m[1]:''};
const raceNo=s=>+(/\bR(?:ace )?(\d{1,2})\b/i.exec(s||'')||[])[1]||null;
// Gives {rows} or {err}. Win and place prices look the same inside, so the kind has to be clear from the name.
function read(name,text){
  const t=csv(text.replace(/^\ufeff/,'')),head=(t[0]||[]).map(h=>h.trim().toUpperCase().replace(/\s+/g,'_')),at=n=>head.indexOf(n);
  const c={sel:at('SELECTION_NAME'),bsp:at('BSP'),ev:at('EVENT_NAME'),menu:at('MENU_HINT'),dt:at('EVENT_DT'),eid:at('EVENT_ID')};
  if(c.sel<0||c.bsp<0||c.dt<0||c.menu<0||c.ev<0)return{err:"isn't a Betfair starting price file"};
  const n=name.toLowerCase(),win=/win/.test(n),place=/place/.test(n);
  if(win===place)return{err:"doesn't say win or place in its name. Keep the name Betfair gave it"};
  const out=[];
  t.slice(1).forEach(r=>{
    const bsp=Math.round(parseFloat(r[c.bsp])*100)/100,d=day(r[c.dt]||''),key=runner(r[c.sel]);if(!key||!d)return;
    out.push({kind:place?'place':'win',day:d,menu:r[c.menu]||'',race:raceNo(r[c.ev]),ev:(r[c.ev]||'').trim(),eid:r[c.eid]||'',
      name:(r[c.sel]||'').trim(),no:+(/^\s*(\d+)\s*\./.exec(r[c.sel])||[])[1]||null,key,bsp:bsp>1?bsp:null});
  });
  return out.length?{rows:out,kind:place?'place':'win'}:{err:'has no runners in it'};
}

// ── Which bets can be filled: blank BSP, one runner, and a note that names the race the way Scan slips writes it ──
function race(b){
  const p=String(b.notes||'').split('\n')[0].split(' · ').map(x=>x.trim());
  if(p.length<2||p.includes('Multi'))return null;
  const s=/^(?:(\d+)\.\s+)?(.+)$/.exec(p[0]),t=/^(?:(.*?)\s+)?R(\d{1,2})$/.exec(p[1]);
  const track=t?t[1]||'':p[1];
  if(!s||!(t||(window.slipTrack&&slipTrack(track,{}))))return null;
  return{no:+s[1]||null,name:s[2],key:runner(s[2]),track,race:t?+t[2]:null,kind:p.slice(2).includes('Place')?'place':'win'};
}
const blank=b=>!(+b.bsp>0);
const open=b=>!b.deleted&&b.result!=='Void'&&blank(b)&&!!b.date&&!isHk(b.betCategory,b.nonPromoType)&&!!race(b);
const apart=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))/864e5;
const courses=new Map();
const course=s=>{if(!courses.has(s)){const t=window.slipTrack&&slipTrack(s,{});courses.set(s,t?squash(t.track):'')}return courses.get(s)};
// The file's track is inside a longer line: "AUS / Sandown (AUS) 1st Jan"
const place=menu=>menu.split('/').pop().replace(/\([^)]*\)/g,' ').replace(/\b\d{1,2}(st|nd|rd|th)\b.*$/i,'').trim();
function sameTrack(r,menu){const a=squash(r.track),b=squash(place(menu));return!a||!b?null:a===b||(!!course(r.track)&&course(r.track)===course(place(menu)))}
function like(a,b){
  if(a===b)return 1;const m=a.length,n=b.length;if(!m||!n||Math.abs(m-n)>3)return 0;
  let p=Array.from({length:n+1},(_,i)=>i);
  for(let i=1;i<=m;i++){const c=[i];for(let j=1;j<=n;j++)c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1));p=c}
  return 1-p[n]/Math.max(m,n);
}
// The runner in the file for one bet, and the reason to look twice if there is one. Nothing is guessed: no clear runner, no price.
function find(b){
  const r=race(b),near=rows.filter(x=>x.kind===r.kind&&apart(x.day,b.date)<=1);if(!near.length)return null;
  let hit=near.filter(x=>x.key===r.key);
  if(!hit.length){
    // a letter or two misread: only looked for inside the same race, and only when one runner is clearly closest
    const s=near.filter(x=>sameTrack(r,x.menu)&&r.race&&x.race===r.race).map(x=>({x,s:like(x.key,r.key)})).sort((a,c)=>c.s-a.s);
    const two=s[0]&&s.find(y=>y.x.key!==s[0].x.key);
    if(!s[0]||s[0].s<.8||(two&&s[0].s-two.s<.1))return{b,r,why:'Not in '+(files.length>1?'these files':'this file')};
    hit=s.filter(y=>y.x.key===s[0].x.key).map(y=>y.x);
  }
  if(hit.length>1){const t=hit.filter(x=>sameTrack(r,x.menu)&&(!r.race||!x.race||x.race===r.race));if(t.length)hit=t}
  if(hit.length>1){const t=hit.filter(x=>x.day===b.date);if(t.length)hit=t}
  if(hit.length>1)return{b,r,why:'In more than one race. Type this one in'};
  const x=hit[0],t=sameTrack(r,x.menu);
  if(!x.bsp)return{b,r,x,why:'No BSP in the file'};
  const why=t===false?'Different track':r.race&&x.race&&r.race!==x.race?'Different race':t===null&&!(r.race&&x.race)?"Can't tell if it's the same race"
    :r.no&&x.no&&r.no!==x.no?'Different number, '+x.no+' in the file':b.fixedOdds>0&&(b.fixedOdds<x.bsp/2||b.fixedOdds>x.bsp*2)?'A long way from your odds':'';
  return{b,r,x,why,bsp:x.bsp};
}
function match(){
  const was=new Map(list.map(m=>[m.b.id,m]));
  list=ls(K.bets,[]).filter(open).map(find).filter(Boolean).map(m=>{const o=was.get(m.b.id);m.on=o&&o.touched&&o.bsp===m.bsp?o.on:!!m.bsp&&!m.why;m.touched=!!(o&&o.touched);return m});
  const rank=m=>m.bsp?(m.why?0:1):2;
  list.sort((a,c)=>rank(a)-rank(c)||(a.b.date<c.b.date?1:-1));
}

// ── The list ──
const count=(n,w)=>n+' '+w+(n===1?'':'s');
function card(m){
  const b=m.b,r=m.r,x=m.x,can=!!m.bsp,name=(r.no?r.no+'. ':'')+r.name;
  const where=x?[place(x.menu),x.race?'R'+x.race:x.ev].filter(Boolean).join(' '):'';
  return`<div class="bf-bet${can&&!m.on?' off':''}${m.why&&can?' look':''}" data-id="${esc(b.id)}">
    ${can?`<button type="button" class="bf-tick" role="checkbox" aria-checked="${m.on}" aria-label="Fill ${esc(r.name)}" data-act="tick">${m.on?'✓':''}</button>`:'<span class="bf-gap"></span>'}
    <div class="bf-main"><b>${esc(name)}</b><em>${esc([r.track,r.race&&'R'+r.race].filter(Boolean).join(' '))}${r.kind==='place'?' · Place':''} · ${esc(fmtD(b.date))}</em><em>${esc(bkName(b.bookieId))} · $${esc(b.stake)} @ ${esc(b.fixedOdds||'?')}</em>
    ${m.why?`<i>${esc(m.why)}</i>`:''}${can&&(m.why||x.key!==r.key)?`<em>File says: ${esc(x.name)}, ${esc(where)}, ${esc(fmtD(x.day))}</em>`:''}</div>
    ${can?`<div class="bf-num"><span>BSP</span><b>${m.bsp.toFixed(2)}</b></div>`:''}</div>`;
}
function waiting(){
  const d={};ls(K.bets,[]).filter(open).forEach(b=>{const k=race(b).kind;(d[b.date]=d[b.date]||{win:0,place:0})[k]++});
  const k=Object.keys(d).sort().reverse();
  return k.length?`<p class="bf-h">Scanned bets with no BSP yet</p><ul class="bf-days">${k.slice(0,7).map(x=>`<li><b>${esc(fmtD(x))}</b><span>${[d[x].win&&d[x].win+' win',d[x].place&&d[x].place+' place'].filter(Boolean).join(', ')}</span></li>`).join('')}</ul>${k.length>7?`<p class="bf-p">And ${count(k.length-7,'older day')}.</p>`:''}`
    :'<p class="bf-p">No scanned bets are waiting for a BSP. Bets logged before Scan slips don\'t say which horse they were, so those stay by hand.</p>';
}
function draw(){
  const good=list.filter(m=>m.on).length,can=list.filter(m=>m.bsp).length,look=list.filter(m=>m.bsp&&m.why).length;
  const at=document.activeElement,id=at&&at.closest&&at.closest('#bf-list [data-id]')?.dataset.id,top=$('bf-list').scrollTop;
  $('bf-list').innerHTML=saved?`<div class="bf-done"><b>${count(saved.ids.size,'BSP')} filled</b><p class="bf-p">${saved.text}</p></div>`
    :`<button type="button" class="bf-drop" data-act="pick"><b>${files.length?'Add another file':'Choose files'}</b><span>or drop them here</span></button>
    ${files.map(f=>`<p class="bf-file${f.err?' bad':''}"><b>${esc(f.name)}</b> ${f.err?esc(f.err):esc(f.kind==='place'?'Place':'Win')+' prices, '+count(f.n,'runner')}</p>`).join('')}
    ${files.some(f=>!f.err)?list.map(card).join('')||'<p class="bf-p">None of your blank bets are in '+(files.length>1?'these files':'this file')+'.</p>':`<p class="bf-p">Win bets need the win file, place bets need the place file. <a href="${LIST}" target="_blank" rel="noopener">Open Betfair's list</a></p>`+waiting()}`;
  $('bf-list').scrollTop=top;
  $('bf-say').textContent=saved?'':busy?'Reading':can?count(can,'BSP')+' found'+(look?', '+look+' to check':''):'';
  const s=$('bf-save');s.dataset.act=saved?'undo':'save';s.disabled=!saved&&!good;s.textContent=saved?'Undo':good?'Fill '+count(good,'BSP'):'Fill BSPs';s.className='btn '+(saved?'btn-s':'btn-p');
  if(id){const n=[...$('bf-list').querySelectorAll('[data-id]')].find(e=>e.dataset.id===id);n?.querySelector('.bf-tick')?.focus({preventScroll:true})}
}

// ── Saving: only ever from the button ──
const same=()=>!!_syncUser&&_syncUser.id===who&&mine===who&&!viewing();
function may(){
  if(!same()){close();return false}
  if(!navigator.onLine){toast('No internet, nothing saved','warn');return false}
  return true;
}
function show(){renderTodayBets();renderPendingBets();renderDashboard()}
// Fetch what other devices have saved first. Filling an old copy of a bet would put back its old result, without putting back the balance
let fetching=false;
async function fresh(){
  if(fetching)return false;fetching=true;$('bf-save').disabled=true;
  const acct=who,had=list;
  let ok=false;try{ok=await Promise.race([RowSync.sync().then(()=>!_syncFails),new Promise(r=>setTimeout(r,8000,false))])}catch(e){}finally{fetching=false}
  if(who!==acct||list!==had||!$('bsp-modal').classList.contains('open'))return false;
  $('bf-save').disabled=false;
  // no answer means this copy may be old, so nothing is written
  if(!ok)toast("Couldn't check your other devices, so nothing changed. Try again",'warn');
  return ok;
}
async function save(){
  if(saved||!may()||!await fresh()||!may())return;
  const go=new Map(list.filter(m=>m.on&&m.bsp).map(m=>[m.b.id,m]));if(!go.size)return;
  // From here to ss() runs in one go, so a bet arriving from another device can't be written over
  const bets=ls(K.bets,[]),at=now(),ids=new Map();
  bets.forEach(b=>{
    const m=go.get(b.id);
    // changed since the list was made, on this device or another: leave it alone
    if(!m||!open(b)||b.notes!==m.b.notes||b.date!==m.b.date||+b.fixedOdds!==+m.b.fixedOdds)return;
    b.bsp=m.bsp;b.updatedAt=at;ids.set(b.id,m.bsp);
  });
  if(!ids.size){match();draw();toast('Those bets just changed. Check the list again','warn');return}
  ss(K.bets,bets);show();
  const missed=go.size-ids.size;
  saved={ids,at,text:missed?count(missed,'bet')+' changed while this was open, so '+(missed===1?'it was':'they were')+' left alone.':'Win or loss is still yours to settle.'};
  draw();$('bf-save').focus();
}
async function undo(){
  if(!saved||!may()||!await fresh()||!saved||!may())return;
  const bets=ls(K.bets,[]),at=now();let n=0;
  // only what this filled, and only where nobody has touched the bet since
  bets.forEach(b=>{if(saved.ids.has(b.id)&&!b.deleted&&+b.bsp===saved.ids.get(b.id)&&b.updatedAt===saved.at){b.bsp=null;b.updatedAt=at;n++}});
  if(n){ss(K.bets,bets);show()}
  const kept=saved.ids.size-n;saved=null;match();draw();
  toast(kept?count(n,'BSP')+' taken off. '+kept+' changed since, so left':count(n,'BSP')+' taken off');
}

// ── Opening, closing and presses ──
async function take(fs){
  const acct=who;busy=true;draw();
  for(const f of fs){
    let got;try{got=f.size>3e7?{err:'is too big'}:read(f.name,await f.text())}catch(e){got={err:"couldn't be read"}}
    if(who!==acct||!$('bsp-modal').classList.contains('open'))return;
    files=files.filter(x=>x.name!==f.name);rows=rows.filter(x=>x.file!==f.name);
    files.push({name:f.name,err:got.err,kind:got.kind,n:got.rows?got.rows.length:0});
    // the same file twice under two names must not look like two races
    const have=new Set(rows.map(x=>[x.kind,x.eid,x.key,x.bsp].join('|')));
    (got.rows||[]).forEach(x=>{const k=[x.kind,x.eid,x.key,x.bsp].join('|');if(!have.has(k)){have.add(k);x.file=f.name;rows.push(x)}});
  }
  busy=false;match();draw();
}
function build(){
  document.head.insertAdjacentHTML('beforeend',`<style>
#bsp-modal{z-index:190}#bsp-modal .modal-box{display:flex;flex-direction:column;width:560px;max-height:min(860px,92dvh);padding:0;overflow:hidden}
.bf-bar{display:flex;align-items:center;gap:10px;padding:20px 20px 12px}.bf-bar>div{flex:1}.bf-bar h3{margin:0!important;outline:0}.bf-bar p{margin:4px 0 0;font-size:13px;color:var(--tx3)}
#bf-list{flex:1;overflow-y:auto;padding:0 20px 16px;overscroll-behavior:contain}
.bf-foot{padding:12px 20px calc(14px + env(safe-area-inset-bottom));border-top:1px solid var(--line)}.bf-foot .btn{width:100%;min-height:48px;font-size:15px}#bf-save:disabled{opacity:.45}
.bf-drop{width:100%;min-height:64px;padding:12px;border:1.5px dashed var(--tx4);border-radius:16px;background:var(--soft);color:var(--tx);font-family:inherit;cursor:pointer}.bf-drop b{display:block;font-size:15px}.bf-drop span{font-size:13px;color:var(--tx3)}.bf-over .bf-drop{border-color:var(--main);background:var(--soft2)}@media(hover:none){.bf-drop span{display:none}}
.bf-p{margin:12px 0 0;font-size:13px;line-height:1.5;color:var(--tx3)}.bf-p a{color:var(--tx);font-weight:600}.bf-h{margin:18px 0 6px;font-size:13px;font-weight:700;color:var(--tx)}
.bf-days{list-style:none;margin:0;padding:0}.bf-days li{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--line);font-size:14px;color:var(--tx)}.bf-days li:last-child{border:0}.bf-days span{color:var(--tx3)}
.bf-file{margin:10px 0 0;font-size:12px;line-height:1.5;color:var(--tx3);overflow-wrap:anywhere}.bf-file b{color:var(--tx2)}.bf-file.bad{color:#f5a623}body.light .bf-file.bad,body.light .bf-main i{color:#9a5b00}
.bf-bet{display:flex;align-items:flex-start;gap:4px;margin-top:8px;padding:6px 14px 10px 4px;border:1px solid var(--line);border-radius:16px;background:var(--soft)}.bf-bet.look{border-color:#f5a623aa}.bf-bet.off .bf-num,.bf-bet.off .bf-main>b{opacity:.6}
.bf-tick{flex:0 0 44px;height:44px;border:0;background:none;color:var(--on-main);font-weight:800;font-size:13px;cursor:pointer;display:grid;place-items:center;position:relative;z-index:0}.bf-tick:before{content:'';position:absolute;z-index:-1;width:22px;height:22px;border-radius:8px;border:1.5px solid var(--tx4)}.bf-tick[aria-checked=true]:before{background:var(--main);border-color:transparent}.bf-gap{flex:0 0 12px}
.bf-main{flex:1;min-width:0;padding-top:9px;color:var(--tx)}.bf-main b{display:block;font-size:15px;overflow-wrap:anywhere}.bf-main em{display:block;font-style:normal;font-size:13px;line-height:1.45;color:var(--tx3);margin-top:2px}.bf-main i{display:block;font-style:normal;font-size:13px;font-weight:600;margin-top:6px;color:#f5a623}
.bf-num{padding-top:9px;text-align:right}.bf-num span{display:block;font-size:12px;color:var(--tx3)}.bf-num b{font-size:18px;color:var(--tx)}
.bf-done{padding:28px 0 20px;text-align:center}.bf-done b{font-size:18px;color:var(--tx)}
@media(max-width:680px){#bsp-modal{align-items:flex-end}#bsp-modal .modal-box{width:100%;max-width:100%;max-height:94dvh;border-radius:24px 24px 0 0!important}.bf-bar{padding:22px 16px 10px}#bf-list{padding:0 14px 16px}.bf-foot{padding-left:14px;padding-right:14px}}
</style>`);
  document.body.insertAdjacentHTML('beforeend',`<div class="modal" id="bsp-modal" role="dialog" aria-modal="true" aria-labelledby="bf-h"><div class="modal-box"><div class="bf-bar"><div><h3 id="bf-h" tabindex="-1">Fill BSPs</h3><p id="bf-say" role="status"></p></div><button type="button" class="btn btn-s btn-sm" data-act="close">Close</button></div><div id="bf-list"></div><div class="bf-foot"><button type="button" class="btn btn-p" id="bf-save" data-act="save">Fill BSPs</button></div><input type="file" id="bf-file" multiple accept=".csv,text/csv,text/comma-separated-values,application/vnd.ms-excel" hidden></div></div>`);
  const m=$('bsp-modal');
  m.addEventListener('click',e=>{
    const t=e.target.closest('[data-act]'),a=t&&t.dataset.act;if(!a)return;
    if(a==='close')return close();if(a==='pick')return $('bf-file').click();if(a==='save')return save();if(a==='undo')return undo();
    if(a==='tick'){const x=list.find(y=>y.b.id===t.closest('[data-id]').dataset.id);x.on=!x.on;x.touched=true;draw()}
  });
  $('bf-file').addEventListener('change',e=>{const f=[...e.target.files];e.target.value='';if(f.length)take(f)});
  ['dragover','dragleave','drop'].forEach(ev=>m.addEventListener(ev,e=>{e.preventDefault();m.classList.toggle('bf-over',ev==='dragover');if(ev==='drop'&&!saved&&e.dataTransfer.files.length)take([...e.dataTransfer.files])}));
  m.addEventListener('keydown',e=>{
    if(e.key==='Escape')return close();
    if(e.key!=='Tab')return;const f=[...m.querySelectorAll('button,a[href]')].filter(x=>!x.disabled&&x.offsetParent);
    if(e.shiftKey&&(document.activeElement===f[0]||document.activeElement===$('bf-h'))){e.preventDefault();f[f.length-1].focus()}else if(!e.shiftKey&&document.activeElement===f[f.length-1]){e.preventDefault();f[0].focus()}
  });
}
function close(){const m=$('bsp-modal');if(m)m.classList.remove('open');rows=[];files=[];list=[];saved=null;who=null;busy=false;const b=$('bsp-fill-btn');if(b&&b.offsetParent)b.focus()}
window.bspFill=()=>{
  if(!_syncUser||mine!==_syncUser.id||viewing())return;
  if(!$('bsp-modal'))build();
  close();who=mine;draw();$('bsp-modal').classList.add('open');$('bf-h').focus({preventScroll:true});
};
// Called whenever someone signs in or out
window.bspFillShow=async()=>{
  const b=$('bsp-fill-btn'),id=_syncUser&&_syncUser.id;if(!b)return;
  if(mine!==id){mine=null;b.hidden=true;close()}
  if(!id||viewing()||!(window.crypto&&crypto.subtle))return;
  const h=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id)))].map(x=>x.toString(16).padStart(2,'0')).join('');
  if(h!==FOR||!_syncUser||_syncUser.id!==id||viewing())return;
  mine=id;b.hidden=false;
};
window.bspFillForget=()=>{mine=null;const b=$('bsp-fill-btn');if(b)b.hidden=true;close()};
window.bspTest={read,race,place};
bspFillShow();
})();
