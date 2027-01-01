// The practice bookie and exchange on the Learn tab: a Walkthrough in short topics, and a Sim of made-up races.
// The page is course teaching and this repo is public, so it is here scrambled, as learn-practice.bin. Its key is in Supabase
// (practice_key.sql), readable by signed-in students. After changing the page, raise BIN below.
// Nothing here reads or changes a student's bets, bonuses, balances or settings. Ticks and scores stay on this device.
(function(){
  const $=id=>document.getElementById(id);
  // id, name (the AI coach uses these exact names), what you learn, checkpoint it opens at
  const TOPICS=[
    ['bonus','What a bonus bet is worth','Why it isn\'t cash yet, and what it pays',1],
    ['exch','How the exchange works','Blue and pink, moving prices, money matched',1],
    ['pick','Picking a horse with the calculator','Lay stake, liability and the 70% check',1],
    ['back','Placing the bonus bet','Bookie first, and what to check on the slip',1],
    ['lay','Laying it on the exchange','Typing the stake and getting it matched',1],
    ['match','When your bet doesn\'t match','What to do so you still have cover',1],
    ['money','Where the money goes','Run the race and see both results',1],
    ['log','Logging it in your tracker','What to type in once the race is over',1],
    ['promo','Money back offers','Bets you don\'t lay, and how to check the price',2]];
  const BIN='/learn-practice.bin?v=1';
  const LATER=['promo','match','log'];   // from checkpoint 2 the basics fold away behind "All topics"
  const SEEN=()=>'mb_prac_seen_'+(_syncUser?_syncUser.id:'');
  const done=()=>{try{return JSON.parse(localStorage.getItem('prac_done'+(_syncUser?'_'+_syncUser.id:'')))||{}}catch(e){return{}}};
  const seen=()=>!!localStorage.getItem(SEEN());
  const open=cp=>TOPICS.filter(t=>t[3]<=cp);

  // For To do (plan.js): the topics open at this student's checkpoint, in order, and which are ticked. Read only
  window.practiceTopics=()=>{const d=done();return open(_studentCp()).map(t=>({id:t[0],name:t[1],desc:t[2],done:!!d[t[0]],late:LATER.includes(t[0])}))};
  window.renderPractice=function(cp){
    const el=$('learn-pp');if(!el)return;
    const d=done(),mine=open(_studentCp()),show=cp>1?mine.filter(t=>LATER.includes(t[0])):mine.filter(t=>t[3]===1),n=mine.filter(t=>d[t[0]]).length;
    el.innerHTML=`<div class="pp-top"><div><b>Practice bookie and exchange${seen()?'':' <i>New</i>'}</b><span>Made-up money, made-up horses. Get the steps right here before you use real money.</span></div>
      <div class="pp-go"><button class="btn btn-p btn-sm" onclick="openPracticePage('tour')">Walkthrough</button><button class="btn btn-s btn-sm" onclick="openPracticePage('sim')">Sim</button></div></div>
      <div class="pp-list">${show.map(t=>`<button type="button" onclick="openPracticePage('${t[0]}')"><em class="${d[t[0]]?'y':''}">${d[t[0]]?'✓':''}</em><span><b>${t[1]}</b><small>${t[2]}</small></span></button>`).join('')}</div>
      <div class="pp-n">${cp>1?'The basics are in Walkthrough too. ':''}${n?`${n} of ${mine.length} topics done`:''}</div>`;
  };

  // First 12 bytes are the starting value, the rest is the page (AES-GCM)
  async function load(){
    try{
      const[k,file]=await Promise.all([supa.from('practice_key').select('key').eq('id','main').maybeSingle(),fetch(BIN)]);
      if(!k.data||!file.ok)return'';
      const buf=await file.arrayBuffer(),raw=Uint8Array.from(atob(k.data.key),c=>c.charCodeAt(0));
      const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
      return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:buf.slice(0,12)},key,buf.slice(12)));
    }catch(e){return''}
  }

  let html='',frame=null;
  window.openPracticePage=async function(what){
    if(frame)return;
    const ok=['tour','sim','all'].includes(what)||open(_studentCp()).some(t=>t[0]===what),from=document.activeElement;
    const box=document.createElement('div');frame=box;box.id='pp-box';box.setAttribute('role','dialog');box.setAttribute('aria-label','Practice');
    box.innerHTML='<div class="pp-wait"><p role="status">Opening practice…</p><button type="button" class="btn btn-s">Close</button></div>';
    const close=()=>{if(!frame)return;frame=null;box.remove();document.body.style.overflow='';document.removeEventListener('keydown',esc);renderPractice(_learnCp||_studentCp());if(from&&from.isConnected)from.focus({preventScroll:true})};
    const esc=e=>{if(e.key==='Escape')close()};
    box.querySelector('button').onclick=close;document.addEventListener('keydown',esc);
    document.body.appendChild(box);document.body.style.overflow='hidden';box.querySelector('button').focus();
    if(!html){
      const got=await load();
      if(frame!==box)return;
      if(!got){box.querySelector('p').textContent='Practice didn\'t load. Check your connection, close this and try again.';return}
      html=got;
    }
    const f=document.createElement('iframe');f.title='Practice bookie and exchange';
    window.__pracClose=close;
    const set=JSON.stringify({open:ok?what:'tour',cp:_studentCp(),u:_syncUser?_syncUser.id:''});
    f.srcdoc=html.replace('<head>',()=>'<head><script>window.__prac=Object.assign('+set+',{close:()=>parent.__pracClose()})<\/script>');
    f.onload=()=>{f.contentWindow.focus();f.contentDocument.addEventListener('keydown',esc)};
    box.replaceChildren(f);
    try{localStorage.setItem(SEEN(),'1')}catch(e){}
    newDot();
  };

  // The AI coach names a topic as "Practice: <name>". Each one becomes a button under its reply.
  const NAMES=[...TOPICS.map(t=>[t[0],t[1]]),['tour','Walkthrough'],['sim','Sim']];
  window.practiceLinks=function(text,bubble){
    const flat=String(text).replace(/[’]/g,"'").replace(/\*/g,'').toLowerCase(),cp=_studentCp();
    const hit=NAMES.filter(([id,n])=>flat.includes('practice: '+n.toLowerCase())&&(!TOPICS.some(t=>t[0]===id&&t[3]>cp))).slice(0,3);
    if(!hit.length)return;
    bubble.textContent=String(text).replace(/^[ \t*]*Practice: .*$/gmi,'').trim();   // the button says it instead
    const row=document.createElement('div');row.className='pp-links';
    hit.forEach(([id,n])=>{const b=document.createElement('button');b.type='button';b.className='btn btn-p btn-sm';b.textContent='Practise: '+n;b.onclick=()=>openPracticePage(id);row.appendChild(b)});
    bubble.appendChild(row);
  };

  // A line above pending bonuses, only until they have logged ten lays. Some students use bonuses and never log the lay.
  window.practiceNudge=function(bonuses){
    const el=$('bonus-practise');if(!el)return;
    const on=getBonusTurnoverMethod()==='lay'&&bonuses.some(b=>b.result==='Pending')&&bonuses.filter(b=>b.layStake>0&&b.result!=='Pending').length<10;
    el.style.display=on?'':'none';
    if(on&&!el.innerHTML)el.innerHTML='Not sure what to do with these? Practise <button type="button" onclick="openPracticePage(\'tour\')">turning one into cash</button> or <button type="button" onclick="openPracticePage(\'log\')">logging it here</button>.';
  };

  // A dot on the Learn tab, and on its Videos and practice button, until they have opened it once
  function newDot(){const on=!!_syncUser&&!COACHVIEW&&!seen();document.querySelectorAll('.nav-tab[data-tab="agent"],#learn-more-btn').forEach(t=>t.classList.toggle('pp-new',on))}
  window.practiceDot=newDot;
})();
