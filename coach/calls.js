// Calls for the coach dashboard, under Leads: who has booked, how each call went, and the booking page's settings.
// Loaded after the main script in coach/index.html and uses its helpers (supa, toast, ask, escL, saveEmpire, _user).
// Table: supabase/call_booking.sql. Anything that emails someone goes through the book-call function.
let _calls=[],_callsReady=false,_callSet=null,_callFeeds=[],_callTg=[],_callTexts=null,_bs=null;
const CALL_STAGE={new:'New to matched betting',course:'Doing the free course',finished:'Finished the free course',own:'Already doing it'};
const callF=(t,o)=>new Date(t).toLocaleString('en-AU',{timeZone:'Australia/Sydney',...o});
const callTime=t=>callF(t,{hour:'numeric',minute:'2-digit',hour12:true}).toLowerCase();
const callKey=t=>new Date(t).toLocaleDateString('en-CA',{timeZone:'Australia/Sydney'});
function callDay(t){
  const n=Math.round((new Date(callKey(t))-new Date(callKey(Date.now())))/864e5);
  return n===0?'Today':n===1?'Tomorrow':n===-1?'Yesterday':callF(t,{weekday:'short',day:'numeric',month:'short'});
}
async function bookCall(body){
  const{data,error}=await supa.functions.invoke('book-call',{body});
  if(!error)return data&&data.error?{error:data.error}:data||{};
  let m=error.message;try{m=(await error.context.json()).error||m;}catch(e){}
  return{error:m};
}
async function loadCalls(){
  const[a,b]=await Promise.all([supa.from('call_bookings').select('*').gte('starts_at',new Date(Date.now()-60*864e5).toISOString()).order('starts_at'),
    supa.from('coach_settings').select('value').eq('key','booking').maybeSingle()]);
  if(a.error||b.error){document.getElementById('calls').innerHTML=`<div class="empty">${loadFailText('The calls',(a.error||b.error).message)}</div>`;return;}
  _calls=a.data||[];_callSet=b.data&&b.data.value||null;_callsReady=true;renderCalls();
}
const callName=b=>((_callSet&&_callSet.coaches||[]).find(c=>c.id===b.coach)||{name:b.coach}).name;
function callRow(b,kind){
  const tel=String(b.phone||'').replace(/[^\d+]/g,''),chip=b.status==='cancelled'?'<span class="cl-c">Cancelled</span>':b.status==='no_show'?'<span class="cl-c r">No-show</span>':b.status==='done'?'<span class="cl-c g">Done</span>':b.confirmed?'<span class="cl-c g">Will be there</span>':'';
  return `<div class="cl-r"><div class="cl-t"><b>${callTime(b.starts_at)}</b><span>${callDay(b.starts_at)}</span></div>
    <div class="cl-i"><b>${escL(b.name)}</b>${chip}<br>${tel?`<a href="tel:${escL(tel)}">${escL(b.phone)}</a> · `:''}<a href="mailto:${escL(b.email)}">${escL(b.email)}</a><br><small>${[(_callSet&&_callSet.coaches||[]).filter(c=>c.on).length>1?'With '+escL(callName(b)):'',CALL_STAGE[b.stage]].filter(Boolean).join(' · ')}</small>${b.note?`<p>“${escL(b.note)}”</p>`:''}</div>
    <div class="cl-b">${kind==='after'?`<button class="btn btn-p btn-sm" onclick="callOutcome('${b.id}','done')">Done</button><button class="btn btn-s btn-sm" onclick="callOutcome('${b.id}','no_show')">No-show</button>`:kind==='next'?`<button class="btn btn-s btn-sm" onclick="callCancel('${b.id}')">Cancel</button>`:''}</div></div>`;
}
function renderCalls(){
  const el=document.getElementById('calls'),now=Date.now(),end=b=>new Date(b.ends_at).getTime();
  const next=_calls.filter(b=>b.status==='booked'&&end(b)>=now),after=_calls.filter(b=>b.status==='booked'&&end(b)<now),old=_calls.filter(b=>b.status!=='booked').reverse();
  const list=(t,a,k)=>a.length?`<div class="cl-h">${t}</div><div class="cl">${a.map(b=>callRow(b,k)).join('')}</div>`:'';
  document.getElementById('callcount').textContent=next.length?next.length+' coming up':'';
  el.innerHTML=(_callSet&&_callSet.on?'':`<div class="cl-off"><span>${_callSet?'Your booking page is off, so nobody can book.':'Set the hours you take calls, then switch your booking page on.'}</span><button class="btn btn-p btn-sm" onclick="openBookSet()">${_callSet?'Open settings':'Set it up'}</button></div>`)
    +list('How did it go?',after,'after')+list('Coming up',next,'next')+(!next.length&&_callSet&&_callSet.on?'<div class="cl"><div class="empty">No calls coming up. Share your booking link to get some.</div></div>':'')
    +(old.length?`<div class="folds"><details class="fold"><summary>Past and cancelled<span class="fold-v">${old.length} in 60 days</span></summary>${old.slice(0,60).map(b=>callRow(b)).join('')}</details></div>`:'');
}
async function copyBookLink(){
  const l='https://matchedbtracker.com/book/';
  try{await navigator.clipboard.writeText(l);toast('Booking link copied','ok');}catch(e){ask('Your booking link','Copy','copy',l);}
}
async function callOutcome(id,status){
  const b=_calls.find(x=>x.id===id);if(!b)return;
  let email=false;
  if(status==='no_show'){if(!await ask('Mark '+b.name+' as a no-show? They get one short email saying sorry we missed you, with a link to pick a new time.','Mark and email'))return;email=true;}
  const r=await bookCall({action:'coach_outcome',id,status,email});
  if(r.error){toast(r.error,'err');return;}
  toast(status==='done'?'Marked done':r.emailed?'Marked, and they have been emailed':'Marked, but the email did not send',status==='done'||r.emailed?'ok':'err');
  loadCalls();
}
async function callCancel(id){
  const b=_calls.find(x=>x.id===id);if(!b)return;
  const why=await ask('Cancel the call with '+b.name+'? They get an email with a link to pick another time. You can add a reason here, or leave it empty.','Cancel the call','input');
  if(why===null)return;
  const r=await bookCall({action:'coach_cancel',id,reason:why});
  if(r.error){toast(r.error,'err');return;}
  toast(r.emailed?'Cancelled, and they have been emailed':'Cancelled, but the email did not send. Tell them yourself.',r.emailed?'ok':'err');loadCalls();
}

// ── Settings ──
const BS_DAYS=[['1','Mon'],['2','Tue'],['3','Wed'],['4','Thu'],['5','Fri'],['6','Sat'],['0','Sun']];
const BS_TIMES=Array.from({length:35},(_,i)=>{const m=360+i*30,h=Math.floor(m/60);return[String(h).padStart(2,'0')+':'+(m%60?'30':'00'),(h%12||12)+(m%60?':30':'')+(h<12?' am':' pm')];});
const bsTimes=v=>BS_TIMES.map(([k,l])=>`<option value="${k}"${k===v?' selected':''}>${l}</option>`).join('');
async function openBookSet(){
  const d={on:false,length:20,every:30,gap:10,notice:4,ahead:14,perDay:6,method:'phone',texts:false,coaches:[{id:'alex',name:'Alex',email:_user&&_user.email||'',on:false,hours:{},off:[]},{id:'lenny',name:'Lenny',email:'',on:true,hours:{},off:[]}]};
  _bs=JSON.parse(JSON.stringify({...d,...(_callSet||{})}));
  _callFeeds=[];drawBookSet();document.getElementById('bookmodal').classList.add('open');formOpened('bookmodal');
  const r=await bookCall({action:'coach_status'});if(!r.error&&_bs){_callFeeds=r.feeds||[];_callTg=r.telegram||[];_callTexts=!!r.texts;_bs.coaches.forEach((c,i)=>{drawFeed(i);drawTg(i);});drawTexts();}
}
async function leaveBookSet(){if(await formLeaveOk('bookmodal')){document.getElementById('bookmodal').classList.remove('open');_bs=null;}}
function drawFeed(i){
  const c=_bs.coaches[i],f=_callFeeds.find(x=>x.coach===c.id),el=document.getElementById('bs-feed-'+i);if(!el)return;
  el.innerHTML=f?`<div class="cl-i" style="margin-bottom:8px">${f.error?`<span class="cl-c r">Can't read it</span> ${escL(f.error)}. The last copy still blocks times.`:`<span class="cl-c g">Connected</span> Anything in ${escL(c.name)}'s calendar blocks that time.`}</div><button class="btn btn-s btn-sm" onclick="saveFeed(${i},true)">Disconnect</button>`
    :`<div class="cl-i" style="margin-bottom:8px">So nobody books over the top of something else. In Google Calendar on a computer: Settings, pick your calendar, Integrate calendar, then copy "Secret address in iCal format". Only busy times are kept, never what they're for.</div><div class="bs-add"><input type="text" id="bs-url-${i}" placeholder="Paste the secret address" autocomplete="off" aria-label="Secret calendar address"><button class="btn btn-s btn-sm" onclick="saveFeed(${i})">Connect</button></div>`;
}
function drawOffs(i){const c=_bs.coaches[i];document.getElementById('bs-offs-'+i).innerHTML=(c.off||[]).filter(d=>d>=todayISO()).sort().map(d=>`<button onclick="bsOff(${i},'${d}')" aria-label="Remove ${d}">${new Date(d+'T12:00Z').toLocaleDateString('en-AU',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'})} ✕</button>`).join('');}
function bsOff(i,d){const c=_bs.coaches[i],v=d||document.getElementById('bs-off-'+i).value;if(!v)return;c.off=(c.off||[]).includes(v)?c.off.filter(x=>x!==v):[...(c.off||[]),v];drawOffs(i);_formWas.bookmodal='';toast('Press Save to keep this','ok');}
function bsDay(i,d){const on=document.getElementById(`bs-${i}-${d}`).checked;document.getElementById(`bs-r-${i}-${d}`).innerHTML=bsRange(i,d,on?['17:00','20:00']:null);}
const bsRange=(i,d,h)=>h?`<select id="bs-a-${i}-${d}" aria-label="From">${bsTimes(h[0])}</select><i>to</i><select id="bs-b-${i}-${d}" aria-label="Until">${bsTimes(h[1])}</select>`:'<em>No calls</em>';
function drawBookSet(){
  const s=_bs,sel=(id,l,v,o)=>`<div><label for="bs-${id}">${l}</label><select id="bs-${id}">${o.map(([k,t])=>`<option value="${k}"${String(k)===String(v)?' selected':''}>${t}</option>`).join('')}</select></div>`;
  document.getElementById('bs-body').innerHTML=`<label class="bs-on" style="margin-bottom:16px!important"><input type="checkbox" id="bs-live" ${s.on?'checked':''}> Booking page is on</label>
    ${s.coaches.map((c,i)=>`<div class="bs-c"><label class="bs-on"><input type="checkbox" id="bs-on-${i}" ${c.on?'checked':''}> ${escL(c.name)} takes calls</label><div class="bs-in">
      <div class="lgrid2"><div><label for="bs-em-${i}">Email for bookings</label><input type="email" id="bs-em-${i}" value="${escL(c.email)}"></div><div class="bs-v"><label for="bs-li-${i}">Video call link</label><input type="url" id="bs-li-${i}" value="${escL(c.link||'')}" placeholder="https://meet.google.com/..."></div></div>
      <div class="bs-sub">Hours, Sydney time</div>${BS_DAYS.map(([d,l])=>{const h=(c.hours[d]||[])[0];return `<div class="bs-d"><label><input type="checkbox" id="bs-${i}-${d}" ${h?'checked':''} onchange="bsDay(${i},'${d}')"> ${l}</label><div id="bs-r-${i}-${d}" style="display:contents">${bsRange(i,d,h)}</div></div>`;}).join('')}
      <div class="bs-sub">Days off</div><div class="bs-offs" id="bs-offs-${i}"></div><div class="bs-add"><input type="date" id="bs-off-${i}" min="${todayISO()}" aria-label="Day off"><button class="btn btn-s btn-sm" onclick="bsOff(${i})">Add</button></div>
      <div class="bs-sub">${escL(c.name)}'s own calendar</div><div id="bs-feed-${i}"></div>
      <div class="bs-sub">${escL(c.name)}'s Telegram</div><div id="bs-tg-${i}"></div></div></div>`).join('')}
    <div class="lgrid2">${sel('method','How you talk',s.method,[['phone','We call them'],['video','Video call']])}${sel('length','Call length',s.length,[15,20,30,45,60].map(n=>[n,n+' minutes']))}${sel('gap','Break between calls',s.gap,[0,5,10,15,30].map(n=>[n,n?n+' minutes':'None']))}${sel('every','Times start every',s.every,[15,20,30,60].map(n=>[n,n+' minutes']))}${sel('notice','Least notice',s.notice,[1,2,4,12,24,48].map(n=>[n,n+(n>1?' hours':' hour')]))}${sel('ahead','How far ahead',s.ahead,[[7,'1 week'],[14,'2 weeks'],[21,'3 weeks'],[28,'4 weeks']])}${sel('perDay','Most calls a day',s.perDay,[1,2,3,4,5,6,8,10].map(n=>[n,n]))}${sel('texts','Reminders go by',s.texts?'1':'',[['','Email'],['1','Email and text']])}</div><div class="cl-i" id="bs-texts-n" style="margin-top:8px"></div>`;
  s.coaches.forEach((c,i)=>{drawOffs(i);drawFeed(i);drawTg(i);});document.getElementById('bs-texts').onchange=drawTexts;drawTexts();
  const m=document.getElementById('bs-method'),v=()=>document.querySelectorAll('.bs-v').forEach(e=>e.style.display=m.value==='video'?'':'none');m.onchange=v;v();
}
function readBookSet(){
  const $=id=>document.getElementById(id),s={..._bs,on:$('bs-live').checked,method:$('bs-method').value,texts:$('bs-texts').value==='1'};
  ['length','gap','every','notice','ahead','perDay'].forEach(k=>s[k]=Number($('bs-'+k).value));
  s.coaches=_bs.coaches.map((c,i)=>{
    const hours={};for(const[d,l]of BS_DAYS)if($(`bs-${i}-${d}`).checked){const a=$(`bs-a-${i}-${d}`).value,b=$(`bs-b-${i}-${d}`).value;if(a>=b)throw new Error(`${c.name}, ${l}: the finish needs to be after the start`);hours[d]=[[a,b],...(c.hours[d]||[]).slice(1)];}
    return{...c,on:$('bs-on-'+i).checked,email:$('bs-em-'+i).value.trim().toLowerCase(),link:$('bs-li-'+i).value.trim(),hours,off:(c.off||[]).filter(d=>d>=todayISO())};
  });
  for(const c of s.coaches.filter(c=>c.on)){
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email))throw new Error('Add an email for '+c.name);
    if(s.on&&!Object.keys(c.hours).length)throw new Error('Tick at least one day for '+c.name);
    if(s.on&&s.method==='video'&&!/^https:\/\//.test(c.link))throw new Error('Add a video call link for '+c.name);
  }
  if(s.on&&!s.coaches.some(c=>c.on))throw new Error('Someone needs to take the calls');
  return s;
}
async function saveBookSet(quiet){
  const err=document.getElementById('bs-err');err.textContent='';
  let s;try{s=readBookSet();}catch(e){err.textContent=e.message;return false;}
  if(!await saveEmpire('booking',s))return false;
  _callSet=s;_bs=JSON.parse(JSON.stringify(s));renderCalls();formOpened('bookmodal');
  if(quiet!==true){document.getElementById('bookmodal').classList.remove('open');toast(s.on?'Saved. Your booking page is on.':'Saved. Your booking page is off.','ok');}
  return true;
}
function drawTexts(){
  const on=document.getElementById('bs-texts').value==='1';
  document.getElementById('bs-texts-n').textContent=!on?'':_callTexts===false?"Texts aren't connected yet, so reminders still go by email only.":'About 8 cents a text, two for each call, to Australian mobiles.';
}
function drawTg(i,link){
  const c=_bs.coaches[i],el=document.getElementById('bs-tg-'+i);if(!el)return;
  el.innerHTML=_callTg.includes(c.id)?`<div class="cl-i" style="margin-bottom:8px"><span class="cl-c g">Connected</span> ${escL(c.name)} gets call alerts.</div><button class="btn btn-s btn-sm" onclick="tgStep(${i},'off')">Disconnect</button>`
    :link?`<div class="cl-i" style="margin-bottom:8px">Send this link to ${escL(c.name)}. They open it on their phone and press <b style="margin:0">Start</b>. Then press Check.</div><div class="bs-add"><input type="text" readonly value="${escL(link)}" onclick="this.select()" aria-label="Link for ${escL(c.name)}"><button class="btn btn-s btn-sm" onclick="navigator.clipboard.writeText(this.previousElementSibling.value).then(()=>toast('Link copied','ok'))">Copy</button><button class="btn btn-p btn-sm" onclick="tgStep(${i},'check')">Check</button></div>`
    :`<div class="cl-i" style="margin-bottom:8px">New bookings, changes and a nudge 15 minutes before each call.</div><button class="btn btn-s btn-sm" onclick="tgStep(${i},'link')">Connect ${escL(c.name)}</button>`;
}
async function tgStep(i,step){
  if(step==='link'&&!await saveBookSet(true))return;
  const id=_bs.coaches[i].id,r=await bookCall({action:'coach_tg',coach:id,step});
  if(r.error){toast(r.error,'err');return;}
  if(step==='check'){_callTg.push(id);toast('Connected','ok');}
  if(step==='off')_callTg=_callTg.filter(x=>x!==id);
  drawTg(i,r.link);formOpened('bookmodal');
}
async function saveFeed(i,off){
  const url=off?'':document.getElementById('bs-url-'+i).value.trim();if(!off&&!url){toast('Paste the address first','err');return;}
  if(!await saveBookSet(true))return;
  const r=await bookCall({action:'coach_feed',coach:_bs.coaches[i].id,url});
  if(r.error){toast(r.error,'err');return;}
  _callFeeds=_callFeeds.filter(f=>f.coach!==_bs.coaches[i].id);if(!off)_callFeeds.push({coach:_bs.coaches[i].id});
  drawFeed(i);formOpened('bookmodal');toast(off?'Disconnected':'Connected. Busy times are blocked from now on.','ok');
}
async function bookSamples(){
  if(!await ask('Email yourself every message? You get 7 samples at '+(_user&&_user.email)+'. Nobody else gets anything.','Send them'))return;
  const r=await bookCall({action:'coach_samples'});toast(r.error?r.error:'Sent. Check your inbox.',r.error?'err':'ok');
}
document.getElementById('bookmodal').addEventListener('click',function(e){if(e.target===this)leaveBookSet();});
