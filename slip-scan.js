// Scan slips: photos of placed bets in, one list to check, one press to save.
// A photo never saves anything by itself. Photos and what was read from them stay in memory only, never in localStorage.
// Uses the student app's own ls, ss, K, uid, now, today, esc, toast, badNumbers, applyBetPnlToBalance and betPnl.
(function(){
// The bookies whose slips we have tested. Add one here once its promo and bonus slips read correctly.
// has: letters and numbers that must be in the name. not: a different bookie with a similar name. short: what people call it for short.
const BOOKIES=[{name:'TAB',has:'tab',not:'tabtouch'},{name:'CrownBet',has:'crownbet',short:'crown'},{name:'Bet365',has:'bet365',short:'365'}];
const MAX=20,AT_ONCE=4,PICKS='mb_scan_picks';
const $=id=>document.getElementById(id);
const squash=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
// Whose account it is, when the name carries two capital letters at either end: "TAB - AM", "AM TAB" or "TAB AM"
const parts=name=>{const s=String(name||'').trim(),m=/^(.+?)[\s\-–(]+([A-Z]{2})\)?$/.exec(s);if(m)return{rest:m[1],who:m[2]};const f=/^([A-Z]{2})[\s\-–]+(.+)$/.exec(s);return f?{rest:f[2],who:f[1]}:{rest:s,who:''}};
const kindOf=name=>{const n=squash(name),r=squash(parts(name).rest);return BOOKIES.find(b=>(n.includes(b.has)||r===b.short)&&!(b.not&&n.includes(b.not)))||null};
const bname=b=>b.alias||b.name;
// Reading the bets takes a moment once there are thousands, and one redraw asks for them many times over.
// So each list is read once per press and forgotten straight after. Saving never uses these copies to write.
let memo=null;
const get=(k,f)=>{if(!memo){memo={};queueMicrotask(()=>{memo=null})}return k in memo?memo[k]:(memo[k]=ls(k,f))};
const and=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a[a.length-1];
const me=()=>_syncUser&&_syncUser.id;
const accounts=kind=>get(K.bookies,[]).filter(b=>b.active&&kind&&(kindOf(b.name)===kind||kindOf(b.alias)===kind));

// ── What kind of promo some words describe. The same reading is used on the slip and on the student's own promo names. ──
function promoKind(text){
  const t=' '+String(text||'').toLowerCase().replace(/[^a-z0-9%+\/$]+/g,' ')+' ';if(!t.trim())return null;
  const code=/\b(dogs?|greyhounds?|g)\b/.test(t)?'dogs':/\b(trots?|trotters|harness)\b/.test(t)?'trots':/\b(horses?|gallops|thoroughbreds?)\b/.test(t)?'horses':/\b(sports?|nba|nfl|afl|nrl|nbl|mlb|sgm)\b/.test(t)?'sport':null;
  const places=/(2nd|second)/.test(t)?(/(4th|fourth)/.test(t)?'234':/(3rd|third)|\b2\/3\b/.test(t)?'23':'2'):/\b(top 3)\b/.test(t)?'23':null;
  const legs=+(/(\d)\s?\+? ?(?:or more )?legs?/.exec(t)||[])[1]||null;
  const win=/you win|\btop [23] win\b|(2nd|3rd) win/.test(t);
  let k=null;
  if(/mega ?boost/.test(t))k='mega';
  else if(/(leg|legs|one|1) ?(fails?|lets you down|loses)|1 fail/.test(t))k='fail';
  else if(places)k=(win?'win':'back')+places;
  else if(/free (hit|swing)/.test(t))k=legs===2?'hit2':'hit';
  else if(/double (your )?win/.test(t))k='double';
  else if(/bonus boost|winnings boost|boosted winnings|% (more|extra) winnings/.test(t))k='winboost';
  else if(/boost/.test(t))k='boost';
  else if(/(stake|money|bet|cash) ?(back|return)/.test(t))k='stakeback';
  return k?{k,code,legs}:null;
}
// The student's own promo name for what the slip says. Only when one fits better than every other; otherwise they choose.
function pickPromo(b,promos){
  const want=promoKind(b.promo);if(!want)return'';
  if(want.k==='hit'&&b.legs===2&&promos.some(p=>(promoKind(p.name)||{}).k==='hit2'))want.k='hit2';
  const code=want.code||b.code;
  const fits=promos.map(p=>{const h=promoKind(p.name);if(!h||h.k!==want.k||(h.code&&code&&h.code!==code))return null;
    return{n:p.name,s:(h.code?(code?2:-1):0)+(h.legs&&want.legs?(h.legs===want.legs?1:-1):0)}}).filter(Boolean).sort((x,y)=>y.s-x.s);
  return fits.length&&(fits.length===1||fits[0].s>fits[1].s)?fits[0].n:'';
}
const TYPES={horses:/^(race )?horses?$|^gallops$/i,dogs:/^(dogs?|greyhounds?)$/i,trots:/^(trots?|trotters?|harness)$/i,sport:/^sports?$/i};
function pickType(b,names){
  if(b.country==='HK'){
    const own=typeof hkTypes==='function'?hkTypes().map(t=>t.name):[];
    const hk=own.length?own:names.filter(n=>/^(hk|hong ?kong)/i.test(n));
    if(hk.length===1)return hk[0];
    const side=b.market==='place'?/\bp(lace)?$/i:/\bw(in)?$/i,m=hk.filter(n=>side.test(n));
    if(hk.length)return m.length===1?m[0]:'';
  }else if(b.country&&!/^(AU|NZ)$/.test(b.country)){
    const far=names.filter(n=>/^(int|international|overseas)\b/i.test(n)&&(b.code==='dogs'?/dog|grey/i:/horse|race|racing/i).test(n));
    if(far.length===1)return far[0];
  }
  const f=b.code?names.filter(n=>TYPES[b.code].test(n)):[];
  return f.length===1?f[0]:'';
}
// What they chose last time for the same kind of bet
const pickKey=b=>[b.cat==='promo'?'p':'n',b.photo.kind?b.photo.kind.name:'',b.cat==='promo'?((promoKind(b.promo)||{}).k||squash(b.promo).slice(0,30)):(b.country||''),b.code||'',b.cat==='promo'?'':b.market||''].join('|');
// Many slips only say "stake back in bonus bets", which could be any of several promos, so those words are never learned
const vague=b=>{const k=(promoKind(b.promo)||{}).k;return!b.promo||k==='stakeback'||(!k&&/\bbonus (back|bets?|cash)\b|bet credits|refund|race saver/i.test(b.promo))};
// Does the promo the student said they are doing fit this slip? Words that clearly say another promo win over it.
function suits(b,name){
  const k=(promoKind(b.promo)||{}).k,h=promoKind(name)||{};
  if(h.code&&b.code&&h.code!==b.code)return false;
  return vague(b)?!(/^(back|win)2/.test(h.k||'')&&(b.legs>1||b.code==='sport')):k===h.k;
}
function guessType(b){
  const names=typeNames(b),said=b.photo.lot.promo;
  if(b.cat==='promo'&&said&&names.includes(said)&&suits(b,said))return said;
  const last=b.cat==='promo'&&vague(b)?'':get(PICKS,{})[pickKey(b)];
  if(last&&names.includes(last))return last;
  return b.cat==='promo'?pickPromo(b,names.map(name=>({name}))):b.cat==='non-promo'?pickType(b,names):'';
}

// ── Reading photos ──
let photos=[],bets=[],run=0,open=null,next=0,said={};
// Photos are made smaller one at a time, and only the small copies are kept: twenty full-size photos can crash an iPhone.
// A long scrolling screenshot is cut into overlapping parts, because shrunk whole its words are too small to read.
let line=Promise.resolve();
const shrink=file=>{const r=line.then(()=>shrinkNow(file));line=r.catch(()=>{});return r};
function copy(img,y,h,most){
  const w=img.naturalWidth,sc=Math.min(1,most/Math.max(w,h)),c=document.createElement('canvas');
  c.width=Math.round(w*sc);c.height=Math.round(h*sc);c.getContext('2d').drawImage(img,0,y,w,h,0,0,c.width,c.height);return c;
}
async function shrinkNow(file){
  const src=URL.createObjectURL(file),img=new Image();
  try{
    await new Promise((ok,no)=>{img.onload=ok;img.onerror=()=>no(new Error('bad_image'));img.src=src});
    const w=img.naturalWidth,h=img.naturalHeight,long=h>w*2.7,tall=long?w*2:h,n=long?Math.min(8,Math.ceil((h-tall)/(w*1.3))+1):1,out=[];
    for(let i=0;i<n;i++){
      const y=n>1?Math.round(i*(h-tall)/(n-1)):0,c=copy(img,y,tall,1568),t=copy(img,y,tall,160);
      const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.82));if(!blob)throw new Error('bad_image');
      const data=await new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result.split(',')[1]);f.onerror=no;f.readAsDataURL(blob)});
      out.push({thumb:t.toDataURL('image/jpeg',.7),url:URL.createObjectURL(blob),data});
      c.width=c.height=t.width=t.height=0;   // iPhones run out of canvas memory if these pile up
    }
    return out;
  }finally{URL.revokeObjectURL(src);img.src=''}
}
const WHY={unreadable:'No bets could be read in this photo. Try a clearer one.',daily_limit:'You have used today\'s scans. Log the rest by hand.',no_access:'Scanning isn\'t switched on for your account yet. Ask your coach.',not_logged_in:'Sign in again, then scan.',too_big:'This photo couldn\'t be used.',bad_image:'This photo couldn\'t be used.',too_many:'Too many bets in one photo to read. Take it in two.'};
const LATE=80000,LOST='This photo didn\'t go through.',OFF='No signal. This photo tries again by itself when you\'re back online.';
async function readOne(p,who,mine){
  p.state='reading';p.err='';draw();
  try{
    if(!p.data){
      const s=await shrink(p.file);if(mine!==run||me()!==who){s.forEach(x=>URL.revokeObjectURL(x.url));return}
      Object.assign(p,s[0]);p.file=null;
      if(s.length>1){p.parts=s.length;photos.splice(photos.indexOf(p)+1,0,...s.slice(1).map(x=>({...x,lot:p.lot,from:p,state:'wait',kind:null,acct:'',read:''})))}
    }
    if(!navigator.onLine){p.state='failed';p.err=OFF;p.again=true;return draw()}
    const names=get(K.bookies,[]).filter(b=>b.active).map(bname);
    let bell;const{data,error}=await Promise.race([supa.functions.invoke('read-betslip',{body:{image:p.data,media_type:'image/jpeg',bookies:names}}),new Promise((_,no)=>{bell=setTimeout(()=>no(new Error('late')),LATE)})]).finally(()=>clearTimeout(bell));
    let out=data;if(error){try{out=await error.context.json()}catch(e){out={error:'server'}}}
    if(mine!==run||me()!==who)return;   // closed, or someone else signed in, while it was reading
    if(!out||out.error||!Array.isArray(out.bets)){p.state='failed';p.err=WHY[out&&out.error]||(navigator.onLine?LOST:OFF);p.again=!WHY[out&&out.error]}
    else{p.state='done';p.data=null;p.left=+out.left_out||0;take(p,out.bets)}
  }catch(e){if(mine!==run)return;p.state='failed';p.err=e&&e.message==='bad_image'?WHY.bad_image:navigator.onLine?LOST:OFF;p.again=!!p.data}
  draw();
}
// What the photo showed, plus what the student said about this lot: with a promo picked, no promo showing means non-promo
function sortBet(b){
  if(b.byHand)return;
  b.cat=b.read.cat||(b.photo.lot.promo?(b.promo?'promo':'non-promo'):'');
  b.result=b.read.result==='Bonus'&&b.cat!=='promo'?'Pending':b.read.result;
  b.type=b.guess=guessType(b);
}
function take(p,list){
  p.read=(list.find(b=>b.bookie_read)||{}).bookie_read||'';
  // only the top of a long screenshot shows the bookie, and its parts can come back in any order
  const same=photos.filter(x=>(x.from||x)===(p.from||p)),seen=same.find(x=>x!==p&&x.kind);
  if(!p.read&&seen){setKind(p,seen.kind);if(seen.byHand){p.acct=seen.acct;p.byHand=true}}
  else{setKind(p,kindOf(p.read));if(p.kind)same.filter(x=>x.state==='done'&&!x.kind&&!x.read).forEach(x=>{setKind(x,p.kind);bets.filter(b=>b.photo===x).forEach(sortBet)})}
  list.forEach(r=>{
    const other=r.bookie_read&&kindOf(r.bookie_read)!==p.kind;
    const t=r.code!=='sport'&&window.slipTrack?slipTrack([r.track||r.event,r.race_no&&'R'+r.race_no].filter(Boolean).join(' '),{code:r.code,country:r.country}):null;
    const b={id:++next,photo:p,skip:other?r.bookie_read:'',sel:r.selection||'',no:r.runner_no||null,event:r.event||'',track:(t&&t.track)||r.track||'',race:r.race_no||null,
      code:r.code||(t&&t.code)||null,country:t?t.country:r.country||null,market:r.market||null,legs:r.legs||null,promo:r.promo||'',note:r.note||'',
      cat:r.bet_type||'',stake:r.stake,odds:r.odds,date:r.date||today(),noDate:!r.date,undated:!r.date,bsp:null,
      result:{win:'Win',loss:'Loss',bonus:'Bonus',void:'Void'}[r.result]||'Pending',unsure:(r.uncertain||[]).filter(x=>x==='result'?r.result&&r.result!=='pending':/^(odds|stake|date|bet_type)$/.test(x)),on:true,touched:false};
    // a race that has not run cannot have a result yet: whatever the photo reader said, it goes in as Pending
    if(r.date&&r.date>today()&&b.result!=='Pending'){b.result='Pending';b.unsure=b.unsure.filter(x=>x!=='result')}
    b.read={cat:b.cat,result:b.result};sortBet(b);bets.push(b);
  });
}
const whose=a=>parts(bname(a)).who;
const people=()=>[...new Set(BOOKIES.flatMap(k=>accounts(k).map(whose)).filter(Boolean))].sort();
function setKind(p,kind){p.kind=kind;p.byHand=false;pickAcct(p)}
// The only account, or the one with the initials picked for this lot of photos. Anything less certain is left for the student.
function pickAcct(p){
  if(p.byHand)return;
  const a=accounts(p.kind),w=p.lot.who,m=w?a.filter(x=>whose(x)===w):a;
  p.acct=m.length===1?m[0].id:w&&a.length===1&&!whose(a[0])?a[0].id:'';
}

// ── What a bet still needs ──
const skipped=b=>b.skip||!b.photo.kind;
const typeNames=b=>(b.cat==='promo'?get(K.promos,[]):get(K.npt,[])).map(x=>x.name).filter(Boolean);
// A promo, type or account can be renamed or removed on another device while the list is open, so each is looked up again
function needs(b){
  const n=[],typed=typeNames(b).includes(b.type);
  if(!accounts(b.photo.kind).some(a=>a.id===b.photo.acct))n.push('account');
  if(!b.cat)n.push('promo or not');
  if(b.cat==='promo'&&!typed)n.push('promo type');
  if(b.cat==='non-promo'&&!typed)n.push('type');
  if(!(b.stake>0))n.push('stake');
  if(!(b.odds>1))n.push('odds');
  if((!b.date||b.noDate)&&b.cat!=='bonus')n.push('date');
  return n.concat(b.unsure.filter(x=>!(x==='bet_type'?!b.cat:x==='odds'?!(b.odds>1):x==='stake'?!(b.stake>0):x==='date'&&n.includes('date'))).map(x=>'check '+x.replace('bet_type','promo or not')));
}
// The unused bonus a bonus bet is spending: same account, same amount, no odds on it yet. When several fit, the oldest
// (Alex's rule), and the next bonus bet in the list takes the next oldest. With none left, the bet is only labelled.
const unused=(b,x)=>!x.deleted&&x.result==='Pending'&&x.bookieId===b.photo.acct&&+x.bonusAmount===+b.stake&&!x.backOdds&&!x.fixedOdds;
function bonusFor(b){
  const ahead=bets.filter(x=>x.id<b.id&&x.cat==='bonus'&&!skipped(x)&&x.photo.acct===b.photo.acct&&+x.stake===+b.stake&&(x.touched?x.on:!twin(x))).length;
  return get(K.bonuses,[]).filter(x=>unused(b,x)).sort((x,y)=>Date.parse(x.createdAt)-Date.parse(y.createdAt))[ahead]||null;
}
// The same bonus bet photographed again: its odds are already on a bonus
const spent=b=>get(K.bonuses,[]).some(x=>!x.deleted&&x.bookieId===b.photo.acct&&+x.bonusAmount===+b.stake&&[+x.backOdds,+x.fixedOdds].includes(+b.odds)&&Math.abs(Date.now()-Date.parse(x.updatedAt||x.createdAt))<30*864e5);
function bonusName(x){
  const from=x.parentBetId&&get(K.bets,[]).find(t=>t.id===x.parentBetId),promo=from&&(get(K.promos,[]).find(p=>p.id===from.promoId)||{}).name;
  return['Got '+new Date(x.createdAt).toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short'}),x.sourceType==='deposit_match'?'Deposit match':promo,x.notes||(from&&from.notes)].filter(Boolean).join(' · ').slice(0,90);
}
const days=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))/864e5;
const alike=(a,b)=>+a.stake===+b.stake&&+a.odds===+b.odds;
// The same bet: same account, stake and odds, and the same runner. A name can be read two ways, so race and number count too.
const sameRun=(x,b)=>x.race&&b.race&&x.race!==b.race?false:squash(x.sel)===squash(b.sel)||!!(x.no&&x.race&&x.no===b.no&&squash(x.track)===squash(b.track));
// A note typed by hand may not name the runner, so only a note this scanner wrote can show that it was a different bet
const sameNote=(t,b)=>!t||!b.sel||!t.includes(' · ')||squash(t).includes(squash(b.sel))||!!(b.no&&b.race&&t.startsWith(b.no+'. ')&&squash(t).includes(squash(b.track+'R'+b.race)));
// Anything that looks like a repeat starts unticked. The student can still tick it.
const twinOf=b=>bets.find(x=>x.id<b.id&&!(x.touched&&!x.on)&&!skipped(x)&&x.photo.acct===b.photo.acct&&(x.cat==='bonus')===(b.cat==='bonus')&&alike(x,b)&&(x.undated||b.undated||x.date===b.date)&&sameRun(x,b));
function twin(b){
  if(!b.photo.acct)return'';
  const early=twinOf(b);
  if(early)return early.photo===b.photo?'In this photo twice':'Already in this list, from another photo';
  if(b.cat==='bonus')return spent(b)?'Looks already logged':'';
  const was=get(K.bets,[]).find(x=>!x.deleted&&x.bookieId===b.photo.acct&&+x.stake===+b.stake&&+x.fixedOdds===+b.odds&&days(x.date,b.date)<=1&&sameNote(x.notes,b));
  return was?'Looks already logged':'';
}
// A bonus bet with no unused bonus to go on is only labelled
const labelOnly=b=>b.cat==='bonus'&&!!b.photo.acct&&b.stake>0&&!bonusFor(b);
function wanted(b){return!skipped(b)&&!labelOnly(b)&&(b.touched?b.on:!twin(b))}
const ready=b=>wanted(b)&&!needs(b).length;
// The overlap between two parts of one long screenshot shows the same bets twice
const seam=b=>{if(b.touched||!b.photo.acct||!(b.photo.from||b.photo.parts))return false;const o=twinOf(b);return!!o&&o.photo!==b.photo&&(o.photo.from||o.photo)===(b.photo.from||b.photo)};
// Photos still waiting for the student to say which bookie they are
const asking=()=>photos.filter(p=>p.state==='done'&&!p.kind&&!p.read&&bets.some(b=>b.photo===p));
// Bets this list can't save, which would otherwise vanish without a word when it closes
const byHandOnly=()=>bets.filter(b=>!b.touched&&(labelOnly(b)&&!twin(b)||skipped(b)&&(b.skip||b.photo.read)));
// A non-promo result can't be settled without its BSP, so it waits in Pending Bets
// A picked Hong Kong type takes its BSP when it is settled, never here
const hkLater=b=>b.cat==='non-promo'&&typeof isHk==='function'&&!!isHk('non-promo',b.type);
const bspOf=b=>b.cat==='non-promo'&&!hkLater(b)&&b.bsp>1?+b.bsp:null;
const final=b=>b.cat==='non-promo'&&!bspOf(b)?'Pending':b.result;
// Read back later to find the race, so a single is always: number. runner · full track name and race · Place
const notes=b=>b.legs>1?[b.sel,'Multi'].filter(Boolean).join(' · '):[(b.no?b.no+'. ':'')+b.sel,b.track?[b.track,b.race&&'R'+b.race].filter(Boolean).join(' '):b.event,b.market==='place'?'Place':''].filter(Boolean).join(' · ');

// ── The list ──
const PLACE={HK:'Hong Kong',NZ:'New Zealand',SG:'Singapore',JP:'Japan',UK:'UK',IE:'Ireland',FR:'France',US:'USA',ZA:'South Africa',AE:'UAE',KR:'Korea',SE:'Sweden'};
const CODE={horses:'Horses',dogs:'Dogs',trots:'Trots',sport:'Sport'},CAT={promo:'Promo','non-promo':'Non-promo',bonus:'Bonus bet'};
const dayBefore=()=>{const d=new Date();d.setDate(d.getDate()-1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const setDay=(p,v)=>bets.filter(b=>b.photo===p&&b.undated).forEach(b=>{b.date=v;b.noDate=!v});
const opts=(list,v,blank)=>(blank&&!list.includes(v)?`<option value="">${blank}</option>`:'')+list.map(x=>`<option${x===v?' selected':''}>${esc(x)}</option>`).join('');
const nice=d=>{const[y,m,x]=d.split('-').map(Number);return new Date(y,m-1,x).toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short'})};
function typesFor(b){
  const names=typeNames(b);
  if(b.cat!=='promo')return names;
  const k=(promoKind(b.promo)||{}).k,hit=names.filter(n=>k&&(promoKind(n)||{}).k===k);return[...hit,...names.filter(n=>!hit.includes(n))];
}
function card(b){
  const need=needs(b),dup=twin(b),on=wanted(b),isOpen=open===b.id,tag=(t,c)=>`<span class="${c||''}">${esc(t)}</span>`;
  const tags=[b.cat?tag(CAT[b.cat],b.cat==='bonus'?'':'hi'):'',b.type?tag(b.type):'',b.country&&b.country!=='AU'?tag(PLACE[b.country]||b.country,'far'):'',b.code&&CODE[b.code].replace(/s$/,'').toLowerCase()!==String(b.type).replace(/s$/,'').toLowerCase()?tag(CODE[b.code]):'',b.noDate?'':tag(nice(b.date)),final(b)!=='Pending'?tag(final(b)==='Bonus'?'Bonus back':final(b),'hi'):''].join('');
  const say=dup?dup:labelOnly(b)?'No unused $'+b.stake+' bonus at this account':!on?'Left out':need.length?[['Needs ',need.filter(x=>!/^check /.test(x))],['Check ',need.filter(x=>/^check /.test(x)).map(x=>x.slice(6))]].filter(x=>x[1].length).map(x=>x[0]+and(x[1])).join('. '):'';
  const f=(label,html,bad)=>`<label class="sl-f${bad?' bad':''}"><span>${label}</span>${html}</label>`,bad=x=>need.some(n=>n===x||n==='check '+x);
  const seg=(k,list)=>`<div class="sl-seg" role="group">${list.map(([v,t])=>`<button type="button" data-set="${k}" data-v="${v}" aria-pressed="${b[k]===v}">${t}</button>`).join('')}</div>`;
  const mine=b.cat==='bonus'&&b.photo.acct&&bonusFor(b);
  const bonus=b.cat!=='bonus'?'':labelOnly(b)?'<p class="sl-p">Add the bonus in Bonuses first, then put these odds on it. If this was your own money, change it here.</p>'
    :mine?`<p class="sl-p">Saving puts these odds on your $${esc(b.stake)} bonus (${esc(bonusName(mine))}). Settle it in Bonuses.</p>`:'';
  return`<div class="sl-bet${on?'':' off'}${on&&need.length?' need':''}" data-id="${b.id}"><div class="sl-top">
    ${labelOnly(b)?'<span class="sl-gap"></span>':`<button type="button" class="sl-tick" role="checkbox" aria-checked="${on}" aria-label="Save ${esc(b.sel||'this bet')}" data-act="tick">${on?'✓':''}</button>`}
    <button type="button" class="sl-main" data-act="open" aria-expanded="${isOpen}"><b>${esc(b.sel||b.event||'Bet')}</b><em>${esc([b.track,b.race&&'R'+b.race].filter(Boolean).join(' ')||b.event)}</em><div class="sl-tags">${tags}</div>${say?`<i>${esc(say)}</i>`:''}</button>
    <div class="sl-num"><b>$${esc(b.stake==null?'?':b.stake)}</b>@ ${esc(b.odds==null?'?':b.odds)}</div></div>
    ${isOpen?`<div class="sl-edit">${b.promo?`<p class="sl-p">Slip says: ${esc(b.promo)}</p>`:''}${b.note?`<p class="sl-p">${esc(b.note)}</p>`:''}
      ${seg('cat',Object.entries(CAT))}
      ${b.cat&&b.cat!=='bonus'?f(b.cat==='promo'?'Promo type':'Type',`<select data-k="type">${opts(typesFor(b),b.type,'Choose')}</select>`,bad('promo type')||bad('type')):''}${bonus}
      <div class="sl-row">${f('Stake',`<input type="number" inputmode="decimal" step="0.01" data-k="stake" value="${esc(b.stake??'')}">`,bad('stake'))}${f('Odds',`<input type="number" inputmode="decimal" step="0.01" data-k="odds" value="${esc(b.odds??'')}">`,bad('odds'))}</div>
      <div class="sl-row">${f('Date',`<input type="date" data-k="date" value="${esc(b.date)}">`,bad('date'))}${b.cat==='non-promo'&&!hkLater(b)?f('BSP (optional)',`<input type="number" inputmode="decimal" step="0.01" data-k="bsp" value="${esc(b.bsp??'')}">`):''}</div>
      ${b.cat==='bonus'?'':seg('result',['Pending','Win','Loss',...(b.cat==='promo'?['Bonus']:[]),'Void'].map(x=>[x,x]))}
      ${b.cat==='non-promo'&&b.result!=='Pending'&&!bspOf(b)?'<p class="sl-p">This saves as Pending. Settle it once you have the BSP.</p>':''}
      ${b.unsure.length?'<button type="button" class="btn btn-s btn-sm" data-act="sure">I\'ve checked it</button>':''}</div>`:''}</div>`;
}
function group(p){
  const mine=bets.filter(b=>b.photo===p),acc=accounts(p.kind),n=photos.indexOf(p)+1;
  let head,body='';
  if(p.state==='wait'||p.state==='reading')head=`<b>Photo ${n}</b><em class="sl-busy">${p.state==='wait'?'Waiting':'Reading'}</em>`;
  else if(p.state==='failed')head=`<b>Photo ${n}</b><em>${esc(p.err)}</em>${p.again?'<button type="button" class="btn btn-s btn-xs" data-act="again">Try again</button>':''}`;
  else if(!p.kind){
    const list=BOOKIES.filter(k=>accounts(k).length);
    head=p.read?`<b>${esc(p.read)}</b><em>These slips aren't supported yet. Log ${mine.length===1?'it':'them'} by hand.</em>`
      :`<b>Which bookie is this?</b><select data-k="kind" aria-label="Bookie"><option value="">${p.other?'Another bookie':'Choose'}</option>${list.map(k=>`<option>${k.name}</option>`).join('')}</select>${p.other?'':'<em>The photo doesn\'t show it. Other bookies aren\'t supported yet.</em>'}`;
  }else{
    head=!acc.length?`<b>${p.kind.name}</b><em>You have no ${p.kind.name} account in the tracker. Add it in Settings first.</em>`
      :acc.length===1&&p.acct?`<b>${esc(bname(acc[0]))}</b>`:`<b>${p.kind.name}</b><select data-k="acct" aria-label="Account" class="${p.acct?'':'bad'}">${p.acct?'':'<option value="">Which account?</option>'}${acc.map(a=>`<option value="${esc(a.id)}"${a.id===p.acct?' selected':''}>${esc(bname(a))}</option>`).join('')}</select>${!p.acct&&p.lot.who&&!acc.some(a=>whose(a)===p.lot.who)?`<em>No ${p.kind.name} account has ${esc(p.lot.who)} in its name. Pick one, or add it in Settings.</em>`:''}`;
    if(p.parts)head+=`<em>Long screenshot, read in ${p.parts} parts. Check every bet is here.</em>`;
    else if(p.left&&!p.from)head+=`<em>${p.left===1?'1 more bet in this photo is':p.left+' more bets in this photo are'} cut off, closed up or too blurry, so ${p.left===1?'it isn\'t':'they aren\'t'} in this list.</em>`;
    const un=mine.filter(b=>b.undated&&!skipped(b));
    if(un.length){const d=un.every(b=>!b.noDate&&b.date===un[0].date)?un[0].date:'',dd=[[today(),'Today'],[dayBefore(),'Yesterday']];
      body=`<div class="sl-when"><span>The photo doesn't show the day. Which day ${un.length===1?'is this bet':'are these'} for?</span><div class="sl-seg" role="group">${dd.map(([v,t])=>`<button type="button" data-day="${v}" aria-pressed="${d===v}">${t}</button>`).join('')}</div><input type="date" data-k="day" aria-label="Another day" value="${esc(d)}"></div>`}
    const dup=mine.filter(seam);if(p.from&&dup.length&&dup.length===mine.length)return`<section class="sl-photo" data-p="${n-1}" hidden></section>`;
    if(dup.length)body+=`<p class="sl-p">${dup.length===1?'1 bet':dup.length+' bets'} here also in the next or last part of this screenshot, so shown once.</p>`;
    body+=mine.filter(b=>!dup.includes(b)).map(b=>b.skip?`<div class="sl-bet off"><p class="sl-p">${esc(b.sel)}: ${kindOf(b.skip)?'this one looks like '+esc(b.skip)+', so scan it in its own photo.':esc(b.skip)+' slips aren\'t supported yet. Log it by hand.'}</p></div>`:card(b)).join('');
  }
  return`<section class="sl-photo" data-p="${n-1}"><div class="sl-head">${p.url?`<button type="button" class="sl-pic" data-act="zoom" aria-label="See photo ${n}"><img src="${p.thumb}" alt=""></button>`:''}<div>${head}</div></div>${body}</section>`;
}
// Promo names, the ones used most in the last 60 days first
function promoNames(){
  const from=Date.now()-60*864e5,n={};get(K.bets,[]).forEach(b=>{if(!b.deleted&&b.promoId&&Date.parse(b.date)>from)n[b.promoId]=(n[b.promoId]||0)+1});
  return get(K.promos,[]).filter(p=>p.name).sort((a,b)=>(n[b.id]||0)-(n[a.id]||0)).map(p=>p.name);
}
// Two questions for a whole lot of photos: whose accounts (only for anyone with more than one set of initials) and which promo
function lotHead(lot,who,names){
  const n=photos.filter(p=>p.lot===lot&&!p.from).length,them=n===1?'this photo':'these '+n+' photos';if(who.length<2&&!names.length)return'';
  return `<div class="sl-who" data-lot="${lot.id}">${who.length<2?'':`<div><span>Whose accounts ${n===1?'is this photo':'are these '+n+' photos'} from?</span><div class="sl-seg" role="group" aria-label="Whose accounts">${who.map(w=>`<button type="button" data-who="${w}" aria-pressed="${lot.who===w}">${w}</button>`).join('')}</div></div>`}
    ${names.length?`<label><span>Which promo is in ${them}?</span><select data-k="lotpromo"><option value="">Work it out from each slip</option>${opts(names,lot.promo)}</select></label>${lot.promo?`<p class="sl-p">Slips that only say stake or bonus back count as ${esc(lot.promo)}. No promo on the slip counts as non-promo.</p>`:''}`:''}</div>`;
}
function draw(){
  const m=$('slip-modal');if(!m||!m.classList.contains('open'))return;
  const busy=photos.filter(p=>p.state==='wait'||p.state==='reading').length,good=bets.filter(ready).length,left=bets.filter(b=>wanted(b)&&needs(b).length).length;
  const box=$('sl-list'),top=box.scrollTop,at=document.activeElement,key=at&&box.contains(at)&&at.dataset.k?[at.closest('[data-id]')?.dataset.id,at.dataset.k]:null;
  // never redraw under someone's typing: a photo finishing in the background waits until they leave the box
  if(key&&!draw.now){draw.late=true}
  else{const who=people(),names=promoNames();box.innerHTML=photos.map((p,i)=>(i&&photos[i-1].lot===p.lot?'':lotHead(p.lot,who,names))+group(p)).join('');box.scrollTop=top;draw.late=false}
  const asks=asking().length,lost=photos.filter(p=>p.state==='failed'&&p.again).length;$('sl-next').hidden=!left&&!asks;
  $('sl-say').textContent=busy?'Reading photo '+(photos.length-busy+1>photos.length?photos.length:photos.length-busy+1)+' of '+photos.length:bets.length?(left?left+(left===1?' bet needs':' bets need')+' a look':asks?(asks===1?'1 photo needs':asks+' photos need')+(asks===1?' its bookie':' their bookie'):good?'All good. Have a quick look, then save.':byHandOnly().length?'Not saved. See why below, then log by hand.':'Nothing to save'):lost?'':'No bets found';
  if(lost&&!busy)$('sl-say').textContent=(lost===1?'1 photo':lost+' photos')+' didn\'t go through. '+$('sl-say').textContent;
  const s=$('sl-save');s.disabled=!good;s.textContent=good?'Save '+good+' bet'+(good===1?'':'s'):'Save';
}

// ── Saving: only ever from the Save button ──
function save(){
  if(!_syncUser){toast('Sign in to log bets','warn');openAuthModal();return}
  if(typeof COACHVIEW!=='undefined'&&COACHVIEW)return;
  if(!navigator.onLine){toast('No internet, nothing saved','warn');return}
  const go=bets.filter(ready);if(!go.length){redraw();toast('Something just changed. Check the list again','warn');return}
  for(const b of go){const bad=badNumbers(b.stake,b.odds,b.cat==='non-promo'&&!hkLater(b)&&b.bsp>0?b.bsp:null,true);if(bad){open=b.id;draw();toast((b.sel||'A bet')+': '+bad,'warn');return}}
  const spend=go.filter(b=>b.cat==='bonus').map(b=>[b,bonusFor(b).id]);
  const over=bets.filter(b=>seam(b)&&go.includes(twinOf(b)));
  const at=now(),promos=ls(K.promos,[]),picks=ls(PICKS,{}),made=[];
  // Everything from here to the last ss() runs in one go, so a bet arriving from another device can't be written over
  const list=ls(K.bets,[]);
  go.filter(b=>b.cat!=='bonus').forEach(b=>{
    const promo=b.cat==='promo';
    const bet={id:uid(),date:b.date,bookieId:b.photo.acct,promoId:promo?promos.find(p=>p.name===b.type).id:null,nonPromoType:promo?null:b.type,betCategory:b.cat,stake:+b.stake,fixedOdds:+b.odds,bsp:bspOf(b),result:final(b),notes:notes(b),createdAt:at,updatedAt:at};
    list.push(bet);made.push(bet);
    if(b.type!==b.guess&&(!promo||!vague(b)))picks[pickKey(b)]=b.type;
  });
  if(made.length)ss(K.bets,list);
  made.forEach(bet=>applyBetPnlToBalance(bet,1));
  const back=made.filter(bet=>bet.result==='Bonus');
  if(back.length||spend.length){
    const bonuses=ls(K.bonuses,[]);
    back.forEach(bet=>bonuses.push({id:uid(),parentBetId:bet.id,bookieId:bet.bookieId,bonusAmount:bet.stake,fixedOdds:null,bsp:null,result:'Pending',sourceType:'promo',bonusType:'Horses',createdAt:at,updatedAt:at}));
    // Odds already on a bonus are never written over
    const lay=getBonusTurnoverMethod()==='lay';
    spend.forEach(([b,id])=>{const x=bonuses.find(o=>o.id===id&&unused(b,o));if(!x)return;x[lay?'backOdds':'fixedOdds']=+b.odds;if(!x.notes)x.notes=notes(b);x.updatedAt=at});
    ss(K.bonuses,bonuses);
  }
  const keys=Object.keys(picks);if(keys.length>80)keys.slice(0,keys.length-80).forEach(k=>delete picks[k]);
  localStorage.setItem(PICKS,JSON.stringify(picks));
  bets=bets.filter(b=>!go.includes(b)&&!over.includes(b));open=null;
  photos=photos.filter(p=>p.state!=='done'||bets.some(b=>b.photo===p)||(URL.revokeObjectURL(p.url),false));
  memo=null;   // the list must see what was just saved
  renderTodayBets();renderPendingBets();(window.redrawHome||renderDashboard)();if(back.length||spend.length)renderBonuses();
  const left=bets.filter(b=>wanted(b)).length,busy=photos.some(p=>p.state!=='done');
  toast(go.length+' bet'+(go.length===1?'':'s')+' saved'+(left?'. '+left+' still to check':''));
  if(!left&&!busy&&!asking().length&&!byHandOnly().length)close();else{$('sl-list').scrollTop=0;draw()}
}

// ── Opening, closing and presses ──
function build(){
  document.head.insertAdjacentHTML('beforeend',`<style>
#slip-modal{z-index:190}#slip-modal .modal-box{display:flex;flex-direction:column;width:560px;height:min(860px,92vh);height:min(860px,92dvh);padding:0;overflow:hidden}
.sl-bar{display:flex;align-items:center;gap:10px;padding:20px 20px 12px}#sl-h{outline:0}.sl-bar h3{margin:0!important;flex:1}.sl-bar p{margin:4px 0 0;font-size:13px;color:var(--tx3)}
#sl-next{border:0;background:none;padding:12px 8px;margin:-12px 0;font:inherit;font-weight:700;color:var(--tx);text-decoration:underline;text-underline-offset:3px;cursor:pointer}#sl-next[hidden]{display:none}
#sl-list{flex:1;overflow-y:auto;padding:0 20px 16px;overscroll-behavior:contain}
.sl-foot{display:flex;gap:10px;padding:12px 20px calc(14px + env(safe-area-inset-bottom));border-top:1px solid var(--line)}.sl-foot .btn{min-height:48px;font-size:15px}#sl-save{flex:1}#sl-save:disabled{opacity:.45}
.sl-photo{margin-top:16px}.sl-head{display:flex;align-items:center;gap:12px;margin-bottom:8px}.sl-head>div{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}.sl-head b{font-size:15px;color:var(--tx)}.sl-head em{font-style:normal;font-size:13px;line-height:1.4;color:var(--tx3);flex-basis:100%}.sl-head select{flex:1;min-width:150px;font-size:16px;min-height:44px}
.sl-pic{flex:0 0 44px;width:44px;height:56px;padding:0;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--soft);cursor:pointer}.sl-pic img{width:100%;height:100%;object-fit:cover;display:block}
.sl-busy:before{content:'';display:inline-block;width:12px;height:12px;margin-right:8px;vertical-align:-1px;border:2px solid var(--line);border-top-color:var(--tx2);border-radius:50%;animation:sl-spin .8s linear infinite}@keyframes sl-spin{to{transform:rotate(1turn)}}
.sl-bet{margin-top:8px;border:1px solid var(--line);border-radius:16px;background:var(--soft)}.sl-bet.need{border-color:#f5a623aa}.sl-bet.off{opacity:.62}
.sl-top{display:flex;align-items:flex-start;gap:4px;padding:6px 14px 6px 4px}.sl-tick{flex:0 0 44px;height:44px;border:0;background:none;color:var(--on-main);font-weight:800;font-size:13px;cursor:pointer;display:grid;place-items:center;position:relative;z-index:0}.sl-tick:before{content:'';position:absolute;z-index:-1;width:22px;height:22px;border-radius:8px;border:1.5px solid var(--tx4)}.sl-tick[aria-checked=true]:before{background:var(--main);border-color:transparent}
.sl-gap{flex:0 0 12px}.sl-main{flex:1;min-width:0;text-align:left;border:0;background:none;padding:9px 0;font-family:inherit;color:var(--tx);cursor:pointer}.sl-main b{display:block;font-size:15px;overflow-wrap:anywhere}.sl-main em{display:block;font-style:normal;font-size:13px;color:var(--tx3);margin-top:2px}.sl-main i{display:block;font-style:normal;font-size:13px;font-weight:600;margin-top:7px;color:#f5a623}body.light .sl-main i{color:#8a5300}
.sl-tags{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}.sl-tags span{padding:3px 8px;border-radius:99px;background:var(--soft2);color:var(--tx2);font-size:12px;font-weight:600}.sl-tags .far{background:#2f86ff2e;color:var(--tx)}
.sl-num{padding-top:9px;text-align:right;font-size:13px;color:var(--tx3);white-space:nowrap}.sl-num b{display:block;font-size:16px;color:var(--tx)}
.sl-edit{padding:4px 14px 14px;display:grid;gap:12px}.sl-p{margin:0;font-size:13px;line-height:1.5;color:var(--tx3)}.sl-bet>.sl-p{padding:12px 14px}.sl-row{display:flex;gap:10px}.sl-f{flex:1;min-width:0;display:block}.sl-f span{display:block;font-size:12px;font-weight:600;color:var(--tx3);margin-bottom:5px}.sl-f :is(input,select){width:100%;min-width:0;font-size:16px;min-height:44px}.sl-f.bad :is(input,select),.sl-head select.bad{border-color:#f5a623}
.sl-when{display:grid;gap:8px;grid-template-columns:1.4fr 1fr;margin-top:8px;padding:12px 14px;border:1px solid #f5a623aa;border-radius:16px}.sl-when span{grid-column:1/-1;font-size:13px;color:var(--tx2)}.sl-when input{min-width:0;font-size:16px;min-height:44px}
.sl-seg{display:flex;gap:4px;padding:4px;border-radius:14px;background:var(--soft)}.sl-seg button{flex:1;min-width:0;min-height:40px;padding:0 2px;border:0;border-radius:11px;background:none;color:var(--tx3);font-family:inherit;font-size:13px;font-weight:700;cursor:pointer}.sl-seg button[aria-pressed=true]{background:var(--main);color:var(--on-main)}
#sl-zoom{position:fixed;inset:0;z-index:260;background:#000e;overflow:auto;padding:0;border:0;cursor:zoom-out}#sl-zoom img{display:block;width:min(100%,640px);margin:auto}
.sl-who{display:grid;gap:12px;margin-top:16px;padding:12px 14px;border:1px solid var(--line);border-radius:16px}.sl-who span{display:block;margin-bottom:8px;font-size:14px;font-weight:600;color:var(--tx)}.sl-who label{display:block}.sl-who select{width:100%;min-height:44px;font-size:16px}.sl-who .sl-seg{flex-wrap:wrap}.sl-who .sl-seg button{flex:1 0 52px;min-height:44px}
@media(max-width:680px){#slip-modal{align-items:flex-end}#slip-modal .modal-box{width:100%;max-width:100%;height:94vh;height:94dvh;border-radius:24px 24px 0 0!important}.sl-bar{padding:22px 16px 10px}#sl-list{padding:0 14px 16px}.sl-foot{padding-left:14px;padding-right:14px}}
@media(prefers-reduced-motion:reduce){.sl-busy:before{animation:none}}
</style>`);
  document.body.insertAdjacentHTML('beforeend',`<div class="modal" id="slip-modal" role="dialog" aria-modal="true" aria-labelledby="sl-h"><div class="modal-box"><div class="sl-bar"><div style="flex:1"><h3 id="sl-h" tabindex="-1">Check your bets</h3><p><span id="sl-say" role="status"></span> <button type="button" id="sl-next" data-act="next" hidden>Show me</button></p></div><button type="button" class="btn btn-s btn-sm" data-act="close">Close</button></div><div id="sl-list"></div><div class="sl-foot"><button type="button" class="btn btn-s" data-act="more">Add photos</button><button type="button" class="btn btn-p" id="sl-save" data-act="save">Save</button></div></div></div>`);
  const m=$('slip-modal');
  m.addEventListener('click',e=>{
    const t=e.target.closest('[data-act],[data-set],[data-day],[data-who]');if(!t)return;
    const b=bets.find(x=>x.id===+t.closest('[data-id]')?.dataset.id),p=photos[+t.closest('[data-p]')?.dataset.p],a=t.dataset.act;
    if(t.dataset.who){const lot=photos.map(x=>x.lot).find(x=>x.id===+t.closest('[data-lot]').dataset.lot);lot.who=lot.who===t.dataset.who?'':t.dataset.who;photos.filter(x=>x.lot===lot&&x.kind).forEach(pickAcct);return redraw()}
    if(t.dataset.day){setDay(p,t.dataset.day);return redraw()}
    if(t.dataset.set){b.byHand=true;b[t.dataset.set]=t.dataset.v;if(t.dataset.set==='cat'){if(b.cat!=='promo'&&b.result==='Bonus')b.result='Pending';b.unsure=b.unsure.filter(x=>x!=='bet_type');b.type=b.guess=guessType(b)}if(t.dataset.set==='result')b.unsure=b.unsure.filter(x=>x!=='result');return redraw()}
    if(a==='save')return save();if(a==='close')return tryClose();if(a==='more')return $('scan-file').click();
    if(a==='tick'){const was=wanted(b);b.touched=true;b.on=!was;return redraw()}
    if(a==='open'){open=open===b.id?null:b.id;return redraw()}
    if(a==='sure'){b.unsure=[];return redraw()}
    if(a==='again')return retry();
    if(a==='next')return showNext();
    if(a==='zoom'){const z=document.createElement('button');z.id='sl-zoom';z.type='button';z.setAttribute('aria-label','Close photo');z.innerHTML=`<img src="${p.url}" alt="Your photo">`;z.onclick=()=>z.remove();document.body.append(z);z.focus()}
  });
  m.addEventListener('change',e=>{
    const t=e.target,k=t.dataset.k;if(!k)return;
    if(k==='lotpromo'){const lot=photos.map(x=>x.lot).find(x=>x.id===+t.closest('[data-lot]').dataset.lot);lot.promo=t.value;said={name:t.value,day:today()};bets.filter(x=>x.photo.lot===lot).forEach(sortBet);return setTimeout(redraw,0)}
    const p=photos[+t.closest('[data-p]').dataset.p],b=bets.find(x=>x.id===+t.closest('[data-id]')?.dataset.id);
    if(k==='kind'){const kind=BOOKIES.find(x=>x.name===t.value)||null;photos.filter(x=>(x.from||x)===(p.from||p)&&x.state==='done'&&!x.kind&&!x.read).forEach(y=>{setKind(y,kind);bets.filter(x=>x.photo===y).forEach(sortBet)})}
    else if(k==='day')setDay(p,t.value);
    else if(k==='acct')photos.filter(x=>(x.from||x)===(p.from||p)&&x.kind===p.kind).forEach(x=>{x.acct=t.value;x.byHand=true})
    else if(k==='type'||k==='date'){b[k]=t.value;if(k==='type')b.byHand=true;if(k==='date')b.noDate=!t.value}
    else b[k]=parseFloat(t.value)||null;
    if(b)b.unsure=b.unsure.filter(x=>x!==k);
    setTimeout(redraw,0);   // after the focus has moved on to the next box
  });
  m.addEventListener('focusout',()=>setTimeout(()=>{if(draw.late)draw()},0));
  m.addEventListener('keydown',e=>{
    if(e.key==='Escape')return $('sl-zoom')?$('sl-zoom').remove():tryClose();
    if(e.key!=='Tab')return;const f=[...m.querySelectorAll('button,input,select')].filter(x=>!x.disabled&&x.offsetParent);
    if(e.shiftKey&&document.activeElement===f[0]){e.preventDefault();f[f.length-1].focus()}else if(!e.shiftKey&&document.activeElement===f[f.length-1]){e.preventDefault();f[0].focus()}
  });
}
// Redraw after a press and put the focus back where it was
function redraw(){
  const a=document.activeElement,c=a&&a.closest&&a.closest('#sl-list')?a:null;
  const find=c&&[c.closest('[data-id]')?`[data-id="${c.closest('[data-id]').dataset.id}"]`:c.closest('[data-p]')?`[data-p="${c.closest('[data-p]').dataset.p}"]`:c.closest('[data-lot]')?`[data-lot="${c.closest('[data-lot]').dataset.lot}"]`:'',c.dataset.who?`[data-who="${c.dataset.who}"]`:c.dataset.k?`[data-k="${c.dataset.k}"]`:c.dataset.day?`[data-day="${c.dataset.day}"]`:c.dataset.set?`[data-set="${c.dataset.set}"][data-v="${c.dataset.v}"]`:c.dataset.act?`[data-act="${c.dataset.act}"]`:''].join(' ');
  draw.now=true;draw();draw.now=false;
  if(find&&find.trim()){const n=$('sl-list').querySelector(find);if(n)n.focus({preventScroll:true})}
}
// Every photo that didn't go through is sent again. By itself (signal back, or back in the app) only a few times each.
function retry(auto){
  const list=photos.filter(p=>p.state==='failed'&&p.again&&(!auto||p.err===OFF||(p.tries||0)<2));if(!list.length)return;
  list.forEach(p=>{if(auto&&p.err!==OFF)p.tries=(p.tries||0)+1;p.state='wait'});pump();
}
addEventListener('online',()=>retry(true));
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&navigator.onLine)retry(true)});
// The next bet that needs something, after the one that is open
function showNext(){
  const list=bets.filter(b=>wanted(b)&&needs(b).length).sort((a,b)=>photos.indexOf(a.photo)-photos.indexOf(b.photo)||a.id-b.id),box=$('sl-list');
  const go=at=>{if(at)box.scrollTop+=at.getBoundingClientRect().top-box.getBoundingClientRect().top-12};
  if(!list.length)return asking()[0]&&go(box.querySelector(`[data-p="${photos.indexOf(asking()[0])}"]`));
  const b=list[list.findIndex(x=>x.id===open)+1]||list[0],need=needs(b);
  open=b.id;redraw();
  go(need[0]==='account'?box.querySelector(`[data-p="${photos.indexOf(b.photo)}"]`):box.querySelector(`[data-id="${b.id}"]`));
}
function pump(){
  const who=me(),mine=run;draw();
  const going=photos.filter(p=>p.state==='reading').length;
  photos.filter(p=>p.state==='wait').slice(0,Math.max(0,AT_ONCE-going)).forEach(p=>readOne(p,who,mine).then(()=>{if(mine===run&&photos.some(x=>x.state==='wait'))pump()}));
}
function tryClose(){
  const n=bets.filter(b=>wanted(b)||asking().includes(b.photo)).length;
  const busy=photos.some(p=>p.state==='wait'||p.state==='reading');
  if((n||busy)&&typeof sure==='function'){if(!sure((n?n+(n===1?' bet hasn\'t':' bets haven\'t')+' been saved.':'Your photos are still being read.')+' Close anyway?','Close',close))return}
  close();
}
function close(){const m=$('slip-modal');if(m)m.classList.remove('open');run++;photos.forEach(p=>p.url&&URL.revokeObjectURL(p.url));photos=[];bets=[];open=null;$('sl-zoom')?.remove();const b=$('scan-btn');if(b)b.focus()}
window.slipForget=()=>{said={};if(photos.length)close()};
window.scanSlip=inp=>{
  const files=[...(inp.files||[])];inp.value='';if(!files.length)return;
  if(!_syncUser){toast('Sign in to scan','warn');openAuthModal();return}
  if(!navigator.onLine){toast('No internet, can\'t scan','warn');return}
  const room=Math.max(0,MAX-photos.filter(p=>!p.from).length);if(files.length>room)toast('Up to '+MAX+' photos at a time. The rest were left out.','warn');
  if(!$('slip-modal'))build();
  // the promo carries over to the next photos that day, the initials never do
  const lot={id:++next,who:'',promo:said.day===today()?said.name:''};
  files.slice(0,room).forEach(file=>photos.push({file,lot,state:'wait',kind:null,acct:'',read:''}));
  const m=$('slip-modal');if(!m.classList.contains('open')){m.classList.add('open');$('sl-h').focus({preventScroll:true})}
  pump();
};
window.slipTest={parts,promoKind,pickPromo,pickType,kindOf};
const say=$('scan-ok');if(say)say.textContent=and(BOOKIES.map(b=>b.name));
})();
