// The booking page. Free times, bookings and messages all come from the book-call function (supabase/functions/book-call).
// Opened plain it takes a booking. Opened from an email (#t=...) it shows that person's call, to confirm, move or cancel.
{
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const api=window.BOOK_API||(async body=>{ // the preview page swaps in a pretend one
  let r;try{r=await fetch('https://ncqdxovhzjvdoruoookj.supabase.co/functions/v1/book-call',{method:'POST',headers:{'Content-Type':'application/json',apikey:KEY,Authorization:'Bearer '+KEY},body:JSON.stringify(body)});}
  catch(e){return{error:'No connection. Check your internet and try again.'};}
  return r.json().catch(()=>({error:'Something went wrong. Try again in a minute.'}));
});
const I=(p,w=20)=>`<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ic={clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',phone:'<path d="M5 4h4l2 5-2.500 1.500a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z"/>',video:'<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 11 6-3v8l-6-3"/>',cal:'<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M4 10h16M8 3v4M16 3v4"/>',back:'<path d="m14 6-6 6 6 6"/>',globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',tick:'<path d="m5 12.500 5 5 9-11"/>',free:'<path d="M20 12 12 20 4 12V4h8z"/><circle cx="8.500" cy="8.500" r="1"/>'};
const keep=(k,v)=>{try{if(v===undefined)return JSON.parse(sessionStorage.getItem('bk_'+k));v===null?sessionStorage.removeItem('bk_'+k):sessionStorage.setItem('bk_'+k,JSON.stringify(v));}catch(e){return null;}};

const ZONES={'Australia/Sydney':'Sydney, Melbourne, Canberra, Hobart','Australia/Brisbane':'Brisbane','Australia/Adelaide':'Adelaide','Australia/Darwin':'Darwin','Australia/Perth':'Perth'};
const SAME={'Australia/Melbourne':1,'Australia/Canberra':1,'Australia/Hobart':1,'Australia/ACT':1,'Australia/NSW':1};
let tz='Australia/Sydney';try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||tz;}catch(e){}
if(SAME[tz])tz='Australia/Sydney';
if(!/\//.test(tz))tz='Australia/Sydney';
const zoneName=z=>ZONES[z]||z.split('/').pop().replace(/_/g,' ');
const shortZone=z=>zoneName(z).split(',')[0]+' time';
const f=(t,o)=>new Date(t).toLocaleString('en-AU',{timeZone:tz,...o});
const time=t=>f(t,{hour:'numeric',minute:'2-digit',hour12:true}).replace(/\s/g,'\u00a0').toLowerCase();
const day=t=>f(t,{weekday:'long',day:'numeric',month:'long'});
const key=t=>new Date(t).toLocaleDateString('en-CA',{timeZone:tz});

const src=(()=>{const s=(new URLSearchParams(location.search).get('src')||'').replace(/[^a-z0-9 _-]/gi,'').slice(0,40);if(s)return s;const u=navigator.userAgent;return /Instagram/i.test(u)?'instagram':/TikTok|musical_ly/i.test(u)?'tiktok':'';})();
let D=null,loaded=0,who='',date='',start=null,mine=null,moving=false,msg='';
// Someone signed in to the tracker on this device doesn't type their name and email again
const me=keep('me')||(()=>{try{const u=JSON.parse(localStorage.getItem('sb-ncqdxovhzjvdoruoookj-auth-token')).user;return{name:u.user_metadata.display_name||'',email:u.email||''};}catch(e){return{};}})();

const names=()=>D&&D.coaches?D.coaches.map(c=>c.name):['Alex','Lenny'];
const either=()=>who?D.coaches.find(c=>c.id===who).name:names().join(' or ');
const face=(id,n)=>`<span class="av ${esc(id)}" aria-hidden="true">${esc(n[0])}</span>`;
function side(){
  const n=names(),phone=!D||D.method!=='video';
  $('side').innerHTML=`<div class="who"><div style="display:flex">${n.map(x=>face(x.toLowerCase(),x)).join('')}</div><span>${n.map(esc).join(' and ')}</span></div>
    <h1>${moving?'Pick a new time':mine?'Your free call':'Book a free call'}</h1><p>${moving?'Your old time stays yours until you choose a new one.':'A quick chat about how you\'re going and whether coaching suits you.'}</p>
    <div class="facts"><span>${I(ic.clock)}${D&&D.length||20} minutes</span><span>${I(phone?ic.phone:ic.video)}${phone?'We call you':'Video call'}</span><span>${I(ic.free)}Free</span></div>
    ${moving?'':`<ol class="more"><li><b>You tell us where you're at</b>What you've tried and what you want out of it.</li><li><b>We explain the coaching</b>How it works, what it costs and the catches.</li><li><b>You decide in your own time</b>Think it over after the call. There's no rush.</li></ol>`}`;
}
function show(html,step){
  document.body.classList.toggle('step2',!!step);
  $('main').innerHTML=`<div class="in">${html}</div>`;
  if(step!==undefined){const h=$('main').querySelector('h1,h2');if(h){h.tabIndex=-1;h.focus({preventScroll:true});}window.scrollTo(0,0);}
}
const on=(sel,fn)=>$('main').querySelectorAll(sel).forEach(b=>b.onclick=()=>fn(b.dataset.v,b));

// ── 1. Pick a time ──
const open=()=>D.times.filter(t=>!who||t[1].includes(who));
async function load(quiet){
  if(!quiet)show('<div class="load"><i></i><i></i><i></i></div>');
  const r=await api({action:'slots',...(moving?{token:mine.token}:{})});
  if(r.error)return show(`<div class="none"><h2>We couldn't load the times</h2><p>${esc(r.error)}</p><button class="go" id="re">Try again</button></div>`),$('re').onclick=()=>load();
  D=r;loaded=Date.now();side();
  if(!r.open)return show(`<div class="none"><h2>Bookings are closed right now</h2><p>We're not taking calls at the moment. Please check back soon.</p></div>`);
  if(who&&!r.coaches.some(c=>c.id===who))who='';
  times();
}
function times(focus){
  const list=open(),by={};list.forEach(t=>(by[key(t[0])]=by[key(t[0])]||[]).push(t[0]));
  const days=Object.keys(by);if(!by[date])date=days[0]||'';
  let cal='';
  if(days.length){
    // Whole weeks, Monday first, from today to the last day with a free time
    const d0=new Date(key(Date.now())+'T12:00Z'),last=new Date(days[days.length-1]+'T12:00Z'),d=new Date(+d0-((d0.getUTCDay()+6)%7)*864e5);
    const m=x=>x.toLocaleDateString('en-AU',{timeZone:'UTC',month:'long'}),a=m(d0),b=m(last);
    cal=`<div class="mon"><span>${a===b?a:a+' and '+b}</span></div><div class="cal">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x=>`<i>${x}</i>`).join('')}`;
    for(let n=0;n<70&&(d<=last||d.getUTCDay()!==1);n++,d.setUTCDate(d.getUTCDate()+1)){
      const k=d.toISOString().slice(0,10),num=d.getUTCDate();
      cal+=by[k]?`<button data-v="${k}" class="dy" aria-pressed="${k===date}" aria-label="${d.toLocaleDateString('en-AU',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'})}, ${by[k].length} free">${num}</button>`:`<span aria-hidden="true">${num}</span>`;
    }
    cal+='</div>';
  }
  const hour=t=>+f(t,{hour:'2-digit',hourCycle:'h23'}).slice(0,2),T=(by[date]||[]);
  const parts=[['Morning',T.filter(t=>hour(t)<12)],['Afternoon',T.filter(t=>hour(t)>=12&&hour(t)<17)],['Evening',T.filter(t=>hour(t)>=17)]].filter(p=>p[1].length);
  show(`${moving?`<button class="link" id="stay">${I(ic.back,18)}Keep my current time</button>`:''}<h2>${moving?'When suits you better?':'When suits you?'}</h2>${msg?`<p class="note" role="alert">${esc(msg)}</p>`:''}
    ${D.coaches.length>1?`<div class="seg" role="group" aria-label="Who with">${[{id:'',name:'Either'},...D.coaches].map(c=>`<button class="co" data-v="${esc(c.id)}" aria-pressed="${c.id===who}">${esc(c.name)}</button>`).join('')}</div>`:''}
    ${days.length?`${cal}${parts.map((p,i)=>`<h3>${i?'':esc(f(T[0],{weekday:'long',day:'numeric',month:'long'}))+', '}${i?p[0]:p[0].toLowerCase()}</h3><div class="times">${p[1].map(t=>`<button class="tm" data-v="${t}">${time(t)}</button>`).join('')}</div>`).join('')}
    <div class="zone">${I(ic.globe,18)}<select id="tz" aria-label="Time zone">${[...new Set([tz,...Object.keys(ZONES)])].map(z=>`<option value="${esc(z)}"${z===tz?' selected':''}>${esc(zoneName(z))} time</option>`).join('')}</select></div>`
    :`<div class="none"><h2>No free times right now</h2><p>${who?`${esc(either())} is booked out for now. Try the other one of us, or check back in a day or two.`:'We\'re booked out for now. New times open every day, so check back soon.'}</p></div>`}`);
  msg='';
  on('.co',v=>{who=v;times();});on('.dy',v=>{date=v;times(v);});
  on('.tm',v=>{start=+v;moving?review():details();});
  if($('tz'))$('tz').onchange=e=>{tz=e.target.value;date='';times();};
  if($('stay'))$('stay').onclick=()=>{moving=false;start=null;side();call();};
  if(focus)$('main').querySelector(`[data-v="${focus}"]`)?.focus({preventScroll:true});
}
const picked=()=>`<div class="pick">${I(ic.cal,24)}<div><b>${esc(day(start))}, ${time(start)}</b><span>${esc(shortZone(tz))}, ${D.length} minutes with ${esc(either())}</span></div></div>`;

// ── 2. Your details ──
const STAGES=[['new','New to this'],['course','Doing the free course'],['finished','Finished the free course'],['own','Already doing it myself']];
function details(err){
  const phone=D.method!=='video',fl=(id,l,x)=>`<label for="${id}">${l}</label><input id="${id}" ${x} value="${esc(me[id]||'')}" aria-describedby="${id}-e"><div class="er" id="${id}-e"></div>`;
  show(`<button class="link" id="bk">${I(ic.back,18)}Change the time</button><h2>Your details</h2>${picked()}
    <form id="fm" novalidate>${fl('name','Name','autocomplete="name" autocapitalize="words" maxlength="80"')}
    ${fl('email','Email','type="email" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="200"')}
    ${phone?fl('phone','Mobile <em>so we can call you</em>','type="tel" autocomplete="tel" maxlength="30"'):''}
    <label id="sl">Where are you up to?</label><div class="chips" role="radiogroup" aria-labelledby="sl">${STAGES.map(([v,l])=>`<label><input type="radio" name="stage" value="${v}"${me.stage===v?' checked':''}><span>${l}</span></label>`).join('')}</div>
    <label for="note">Anything you want to ask? <em>optional</em></label><textarea id="note" maxlength="500">${esc(me.note||'')}</textarea>
    <input class="hp" id="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <label class="ck"><input type="checkbox" id="over18"${me.over18?' checked':''}>I am 18 or over</label><div class="er" id="over18-e"></div>
    <div class="er" id="err" role="alert" style="margin-top:12px">${esc(err||'')}</div>
    <button class="go" id="sub">Book my call</button>
    <p class="tiny">You're asking us to ${phone?'call you':'meet you online'} about the free course and our coaching. We'll email you the details and two reminders. See our <a href="/privacy/">Privacy Policy</a>.</p></form>`,2);
  const save=()=>{['name','email','phone','note'].forEach(k=>{if($(k))me[k]=$(k).value.trim();});me.stage=($('fm').querySelector('[name=stage]:checked')||{}).value||'';me.over18=$('over18').checked;keep('me',me);};
  $('fm').oninput=e=>{save();const x=$(e.target.id+'-e');if(x){x.textContent='';e.target.removeAttribute('aria-invalid');}};
  $('bk').onclick=()=>{start=null;document.body.classList.remove('step2');Date.now()-loaded>12e4?load():times();};
  $('fm').onsubmit=async e=>{
    e.preventDefault();save();
    const bad={name:!me.name&&'What should we call you?',email:!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(me.email)&&'That email doesn\'t look right',phone:phone&&!/^\+?\d{8,15}$/.test(me.phone.replace(/[\s().-]/g,''))&&'Enter a number we can call, like 0412 345 678',over18:!me.over18&&'You need to be 18 or over to book'};
    let first;for(const k in bad){const x=$(k+'-e');if(!x)continue;x.textContent=bad[k]||'';bad[k]?$(k).setAttribute('aria-invalid','true'):$(k).removeAttribute('aria-invalid');if(bad[k]&&!first)first=$(k);}
    if(first)return first.focus();
    const b=$('sub');b.disabled=true;b.textContent='Booking…';$('err').textContent='';
    const r=await api({action:'book',start:new Date(start).toISOString(),coach:who,tz,source:src,website:$('website').value,...me});
    if(r.code==='taken'){msg=r.error;start=null;await load();return;}
    if(r.error||!r.booking){b.disabled=false;b.textContent='Book my call';$('err').textContent=r.error||'Something went wrong. Try again.';return;}
    mine=r.booking;side();keep('me',null);history.replaceState(null,'','#t='+mine.token);call(r.emailed?'new':'nomail');
  };
}

// ── 3. The call: just booked, or opened from an email ──
function review(){
  show(`<button class="link" id="bk">${I(ic.back,18)}Pick another time</button><h2>Move your call to this time?</h2>${picked()}<p class="tiny">It was ${esc(day(mine.start))}, ${time(mine.start)}.</p><div class="er" id="err" role="alert"></div><button class="go" id="mv">Yes, move it</button>`,2);
  $('bk').onclick=()=>times();
  $('mv').onclick=async e=>{
    const b=e.currentTarget;b.disabled=true;b.textContent='Moving…';
    const r=await api({action:'move',token:mine.token,start:new Date(start).toISOString(),coach:who,tz});
    if(r.code==='taken'){msg=r.error;return load();}
    if(r.error){b.disabled=false;b.textContent='Yes, move it';$('err').textContent=r.error;return;}
    mine=r.booking;moving=false;side();call('moved');
  };
}
const away=t=>{const d=Math.round((new Date(key(t))-new Date(key(Date.now())))/864e5);return d<=0?'today':d===1?'tomorrow':`in ${d} days`;};
const stamp=t=>new Date(t).toISOString().replace(/[-:]|\.\d{3}/g,'');
function call(just){
  const b=mine,phone=b.method!=='video',s=b.status,live=s==='booked',title=`Call with ${b.coachName}, ProfitLab`;
  const where=phone?`${b.coachName} will call you on ${b.phone}`:b.link||'We\'ll send you the link',link=`https://matchedbtracker.com/book/#t=${b.token}`;
  const g='https://calendar.google.com/calendar/render?'+new URLSearchParams({action:'TEMPLATE',text:title,dates:stamp(b.start)+'/'+stamp(b.end),details:'Move or cancel: '+link,location:where});
  const head={new:"You're booked in",nomail:"You're booked in",moved:'Your call has moved',yes:`See you ${away(b.start)}`}[just]||(live?'Your call':s==='cancelled'?'This call is cancelled':s==='no_show'?'Sorry we missed you':'This call has finished');
  const hr=Date.parse(b.start)-Date.now();
  show(`${just&&live?`<div class="tick">${I(ic.tick,34)}</div>`:''}<h2>${head}</h2>
    ${just==='new'?`<p style="margin-top:8px">We've emailed you the details${b.name!=='there'?', '+esc(b.name):''}. Talk ${away(b.start)}.</p>`:just==='nomail'?'<p class="note">Your call is booked, but the email didn\'t send. Save it to your calendar below, and keep this page.</p>':''}
    <div class="call${s==='cancelled'?' off':''}"><div class="d">${esc(day(b.start))}</div><div class="t">${time(b.start)} to ${time(b.end)}</div><div class="z">${esc(shortZone(tz))}</div><hr>
      <div class="r">${face(b.coach,b.coachName)}<span>${esc(b.coachName)}</span></div><div class="r">${I(phone?ic.phone:ic.video)}<span>${!phone&&b.link&&/^https:/.test(b.link)?`<a href="${esc(b.link)}">${esc(b.link)}</a>`:esc(where)}</span></div></div>
    <div class="er" id="err" role="alert" style="margin-top:12px"></div>
    ${live?`${just?'':b.confirmed?'<p class="tiny">You told us you\'ll be there. Thanks!</p>':'<button class="go" id="yes">I\'ll be there</button>'}
      <h3>Save it to your calendar</h3><div class="two"><a class="go alt" style="margin:0" href="${esc(g)}" target="_blank" rel="noopener">Google</a><button class="go alt" style="margin:0" id="ics">Apple or Outlook</button></div>
      ${just==='new'||just==='moved'?`<h3>What happens next</h3><ul class="next"><li><b>Now</b><span>An email with the details. Can't see it? Check spam.</span></li>${hr>30*36e5?'<li><b>Day before</b><span>A reminder, with one tap to say you\'ll be there.</span></li>':''}${hr>2*36e5?'<li><b>1 hour before</b><span>One last reminder.</span></li>':''}<li><b>${time(b.start)}</b><span>${phone?`${esc(b.coachName)} calls you. You may not know the number, so please pick up.`:'Open the link and join.'}</span></li></ul>`:''}
      <h3>Plans changed?</h3><div class="two"><button class="go alt" style="margin:0" id="mv">Move it</button><button class="go alt" style="margin:0" id="cx">Cancel it</button></div>`
    :`<button class="go" id="again">${s==='cancelled'||s==='no_show'?'Pick another time':'Book another call'}</button>`}`,2);
  if($('yes'))$('yes').onclick=async()=>{$('yes').disabled=true;const r=await api({action:'confirm',token:b.token});if(r.error){$('yes').disabled=false;$('err').textContent=r.error;return;}mine=r.booking;call('yes');};
  if($('ics'))$('ics').onclick=()=>{
    const t=x=>String(x).replace(/([\\;,])/g,'\\$1'),a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//ProfitLab//Calls//EN','BEGIN:VEVENT','UID:'+b.token.slice(0,24)+'@matchedbtracker.com','DTSTAMP:'+stamp(Date.now()),'DTSTART:'+stamp(b.start),'DTEND:'+stamp(b.end),'SUMMARY:'+t(title),'LOCATION:'+t(where),'DESCRIPTION:'+t('Move or cancel: '+link),'BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:'+t(title),'TRIGGER:-PT15M','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n')],{type:'text/calendar'}));
    a.download='profitlab-call.ics';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),9e3);};
  if($('mv'))$('mv').onclick=()=>{moving=true;who=b.coach;date='';document.body.classList.remove('step2');window.scrollTo(0,0);load();};
  if($('cx'))$('cx').onclick=()=>{
    show(`<h2>Cancel your call?</h2><p style="margin-top:8px">${esc(day(b.start))}, ${time(b.start)} with ${esc(b.coachName)}. If it's just the time, you can move it instead.</p><div class="er" id="err" role="alert"></div><button class="go" id="mv2">Move it instead</button><button class="go alt" id="cy">Yes, cancel it</button><button class="link" id="no">${I(ic.back,18)}Keep my call</button>`,2);
    $('no').onclick=()=>call();$('mv2').onclick=()=>{moving=true;who=b.coach;date='';load();};
    $('cy').onclick=async()=>{$('cy').disabled=true;const r=await api({action:'cancel',token:b.token});if(r.error){$('cy').disabled=false;$('err').textContent=r.error;return;}mine=r.booking;call();};
  };
  if($('again'))$('again').onclick=()=>{mine=null;start=null;moving=false;date='';history.replaceState(null,'',location.pathname+location.search);side();load();};
}
async function begin(){
  const h=new URLSearchParams(location.hash.slice(1)),t=h.get('t');side();
  if(!t)return load();
  const r=await api({action:'get',token:t});
  if(r.error)return show(`<div class="none"><h2>We can't open that call</h2><p>${esc(r.error)}</p><button class="go" id="re">Book a new call</button></div>`),$('re').onclick=()=>{history.replaceState(null,'',location.pathname);load();};
  mine=r.booking;D=D||{coaches:[{id:mine.coach,name:mine.coachName}],method:mine.method,length:Math.round((Date.parse(mine.end)-Date.parse(mine.start))/6e4)};
  if(h.get('yes')&&mine.status==='booked'&&!mine.confirmed){const c=await api({action:'confirm',token:t});if(!c.error){mine=c.booking;side();return call('yes');}}
  side();call();
}
window.addEventListener('hashchange',()=>{const t=new URLSearchParams(location.hash.slice(1)).get('t');if(t&&(!mine||mine.token!==t))begin();});
// Left open for a while: get fresh times before they pick one
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&D&&D.times&&!document.body.classList.contains('step2')&&Date.now()-loaded>3e5)load(true);});
begin();
// Anonymous count for the Leads page, the same one the other public pages send
try{if(!window.BOOK_API&&!navigator.webdriver&&!location.hash&&!sessionStorage.getItem('pl_land')){sessionStorage.setItem('pl_land','1');fetch('https://ncqdxovhzjvdoruoookj.supabase.co/functions/v1/free-signup',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json',apikey:KEY,Authorization:'Bearer '+KEY},body:JSON.stringify({event:'land',source:src,page:'book'})}).catch(()=>{});}}catch(e){}
}
