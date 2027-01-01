// Payments for the coach dashboard: invoices, money in, refunds and referral thank yous. Loaded after the main script in
// coach/index.html and uses its helpers (supa, toast, escL, _leads, _pipe). Tables: supabase/payments.sql.
// It records money, it never moves any. No card numbers are typed or stored here.
let _pays=[],_payEv=[],_payCfg={},_payReady=false,_payErr='',_payId=null,_payEvKind=null;
const PAY_METHODS=['Bank transfer','PayID','Card','Cash','Other'];
const payC=n=>Math.round((Number(n)||0)*100);           // whole cents, so sums never drift
const payM=c=>'$'+(c/100).toLocaleString('en-AU',{minimumFractionDigits:c%100?2:0,maximumFractionDigits:2});
const payNo=p=>'INV-'+p.number;
const payLink=p=>'https://matchedbtracker.com/pay/?i='+p.token;
const payEvs=p=>_payEv.filter(e=>e.payment_id===p.id);
const paySum=(list,k)=>list.filter(e=>e.kind===k).reduce((a,e)=>a+payC(e.amount),0);
function payState(p){
  const ev=payEvs(p),paid=paySum(ev,'paid'),back=paySum(ev,'refund'),amt=payC(p.amount),owing=p.cancelled?0:Math.max(0,amt-paid);
  const s=(label,c)=>({label,c,paid,back,owing,net:paid-back});
  if(back&&back>=paid)return s('Refunded','tx4');
  if(p.cancelled)return s('Cancelled','tx4');
  if(paid>=amt)return back?s('Part refunded','am'):s('Paid','g');
  if(p.due_on&&p.due_on<todayISO())return s('Overdue','r');
  return paid?s('Part paid','am'):s('Waiting','bl');
}
const payChip=st=>`<span class="pay-chip" style="color:var(--${st.c})">${st.label}</span>`;

async function loadPayments(){
  const[a,b,c]=await Promise.all([supa.from('payments').select('*').order('number',{ascending:false}),
    supa.from('payment_events').select('*').order('happened_on',{ascending:false}).order('created_at',{ascending:false}),
    supa.from('coach_settings').select('key,value')]);
  const err=a.error||b.error||c.error;
  if(err){_payErr=err.message;if(!_payReady)renderPayments();else toast('Could not refresh payments: '+err.message,'err');return false;}
  _pays=a.data||[];_payEv=b.data||[];_payCfg=((c.data||[]).find(r=>r.key==='payments')||{}).value||{};
  _payReady=true;_payErr='';renderPayments();renderToday();return true;
}
// People marked paid in the Pipeline before this page existed, or ticked there by hand
const payMissing=()=>_pipe.filter(x=>x.paid&&Number(x.paid_amount)>0&&!_pays.some(p=>p.pipeline_id===x.id||(p.lead_id&&p.lead_id===x.lead_id)));

function renderPayments(){
  const el=document.getElementById('pay-main');if(!el)return;
  if(!_payReady){el.innerHTML=`<div class="empty"${_payErr?' style="color:var(--r)"':''}>${_payErr?'Could not load payments: '+escL(_payErr)+'. If this is the first time, run supabase/payments.sql in Supabase.':'Loading…'}</div>`;return;}
  const ym=todayISO().slice(0,7),inn=_payEv.filter(e=>e.kind==='paid'),st=new Map(_pays.map(p=>[p.id,payState(p)]));
  const month=_payEv.filter(e=>e.happened_on.slice(0,7)===ym),overdue=_pays.filter(p=>st.get(p.id).label==='Overdue');
  const owing=_pays.reduce((a,p)=>a+st.get(p.id).owing,0),back=paySum(_payEv,'refund'),out=paySum(_payEv,'payout');
  const tile=(v,l,c)=>`<div class="lstat"><div class="lstat-v ${c||''}">${v}</div><div class="lstat-l">${l}</div></div>`;
  let h=`<div class="lstats">${tile(payM(paySum(month,'paid')-paySum(month,'refund')),'In this month','g')}${tile(payM(paySum(inn,'paid')-back),'In, all time','g')}${tile(payM(owing),'Still owed',owing?'bl':'')}${tile(overdue.length,'Overdue',overdue.length?'r':'')}${tile(payM(back),'Refunded')}${tile(payM(out),'Paid to referrers')}</div>`;
  const setup=[!_payCfg.name&&'your business name',!(_payCfg.payid||(_payCfg.bsb&&_payCfg.account))&&'where people pay you'].filter(Boolean);
  if(setup.length)h+=`<div class="pay-note">Invoices still need ${setup.join(' and ')}. <a onclick="openPaySet()">Add it</a></div>`;
  const miss=payMissing();
  if(miss.length)h+=`<div class="pay-note">${miss.length} ${miss.length===1?'person is':'people are'} marked paid in the Pipeline but not here. <a onclick="importPaid()">Bring ${miss.length===1?'it':'them'} in</a></div>`;
  // Money in, last 6 months, after refunds
  const now=new Date(),ms=[];
  for(let i=5;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1),k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'),e=_payEv.filter(x=>x.happened_on.slice(0,7)===k);ms.push({l:d.toLocaleDateString('en-AU',{month:'short'}),v:paySum(e,'paid')-paySum(e,'refund')});}
  const max=Math.max(1,...ms.map(m=>m.v));
  h+=`<div class="pay-bars" role="img" aria-label="Money in, last 6 months">${ms.map(m=>`<div><b>${m.v?payM(m.v):''}</b><i style="height:${Math.max(2,Math.round(Math.max(0,m.v)/max*76))}px"></i><span>${m.l}</span></div>`).join('')}</div>`;
  const q=(document.getElementById('paysearch').value||'').toLowerCase().trim(),f=document.getElementById('payfilter').value;
  const rows=_pays.filter(p=>{const s=st.get(p.id);
    if(q&&![p.name,p.email,p.description,payNo(p)].some(x=>(x||'').toLowerCase().includes(q)))return false;
    return !f||(f==='owed'?s.owing>0:f==='overdue'?s.label==='Overdue':f==='paid'?/^Paid|Part refunded/.test(s.label):/efunded|Cancelled/.test(s.label));});
  h+=`<div class="pay-list">${rows.length?rows.map(p=>{const s=st.get(p.id);return`<button class="pay-row" onclick="openPay('${p.id}')"><span class="who">${av(p.name)}<span class="pay-who"><b>${escL(p.name)}</b><small>${escL(payNo(p))}${p.description?' · '+escL(p.description):''}</small></span></span><span class="pay-amt"><b>${payM(payC(p.amount))}</b>${payChip(s)}<small>${s.owing?(s.paid?payM(s.owing)+' to go':p.due_on?'due '+fmtLD(p.due_on):''):''}</small></span></button>`;}).join(''):`<div class="empty">${_pays.length?'Nothing matches.':'No invoices yet. Press + New invoice.'}</div>`}</div>`;
  const outs=_payEv.filter(e=>e.kind==='payout');
  if(outs.length&&!q&&!f)h+=`<div class="stitle">Referral thank yous</div><div class="pay-list">${outs.map(e=>{const l=_leads.find(x=>x.id===e.lead_id);return`<div class="pay-row"><span class="pay-who"><b>${escL(e.payee||'Student')}</b><small>${l?'for sending '+escL(l.name)+' · ':''}${fmtLD(e.happened_on)}</small></span><span class="pay-amt"><b>-${payM(payC(e.amount))}</b></span></div>`;}).join('')}</div>`;
  el.innerHTML=h;
}

// ── New invoice ──
function payPeople(){
  const out=_pipe.map(x=>({k:'p:'+x.id,name:x.name,email:x.email,lead_id:x.lead_id||null,pipeline_id:x.id}));
  _leads.filter(l=>l.status!=='Not interested'&&!out.some(o=>o.lead_id===l.id||(o.email&&_em(o.email)===_em(l.email)))).forEach(l=>out.push({k:'l:'+l.id,name:l.name,email:l.email,lead_id:l.id,pipeline_id:null}));
  return out.sort((a,b)=>a.name.localeCompare(b.name));
}
const payV=(id,v)=>{const e=document.getElementById(id);if(v!==undefined)e.value=v==null?'':v;return e.value.trim();};
function dayPlus(n){const d=new Date();d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function openNewPay(leadId){
  if(!_payReady){toast('Payments have not loaded yet','err');return;}
  const people=payPeople();
  document.getElementById('np-who').innerHTML='<option value="">Someone else</option>'+people.map(p=>`<option value="${p.k}">${escL(p.name)}</option>`).join('');
  const pick=leadId&&people.find(p=>p.lead_id===leadId);
  payV('np-who',pick?pick.k:'');payV('np-amount',_payCfg.price||'');payV('np-desc',_payCfg.item||'One-on-one matched betting coaching');payV('np-due',dayPlus(7));payV('np-card','');
  payPicked();document.getElementById('np-err').textContent='';document.getElementById('np-save').disabled=false;
  document.getElementById('newpaymodal').classList.add('open');formOpened('newpaymodal');
}
function payPicked(){const p=payPeople().find(x=>x.k===payV('np-who'));payV('np-name',p?p.name:'');payV('np-email',p?p.email||'':'');}
function closeNewPay(){document.getElementById('newpaymodal').classList.remove('open');}
function leaveNewPay(){if(formLeaveOk('newpaymodal'))closeNewPay();}
const payAmount=s=>{const n=Number(String(s).replace(/[$,\s]/g,''));return s!==''&&isFinite(n)&&n>0&&n<1e7&&Math.abs(n*100-Math.round(n*100))<1e-6?Math.round(n*100)/100:null;};
async function saveNewPay(){
  const err=document.getElementById('np-err'),no=m=>{err.textContent=m;};no('');
  const p=payPeople().find(x=>x.k===payV('np-who')),amount=payAmount(payV('np-amount')),card=payV('np-card'),email=payV('np-email').toLowerCase();
  const rec={name:payV('np-name'),email:email||null,description:payV('np-desc'),amount,issued_on:todayISO(),due_on:payV('np-due')||null,card_link:card||null,
    lead_id:p?p.lead_id:null,pipeline_id:p?p.pipeline_id:null,created_by:_user?.email||null};
  if(!rec.name)return no('Enter a name.');
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return no('That email does not look right.');
  if(!rec.description)return no('Say what it is for.');
  if(!amount)return no('Enter the amount in dollars, more than 0.');
  if(card&&!/^https:\/\/\S+$/.test(card))return no('The card link needs to start with https://');
  // Otherwise the new invoice would replace what the Pipeline already says they paid
  if(p&&payMissing().some(x=>x.id===p.pipeline_id))return no('Their earlier payment is only in the Pipeline. Bring it in first, from the note at the top of Payments.');
  const btn=document.getElementById('np-save');btn.disabled=true;
  const{data,error}=await supa.from('payments').insert(rec).select('id').single();
  btn.disabled=false;
  if(error)return no('Could not save: '+error.message);
  closeNewPay();toast('Invoice made. Nothing has been sent yet','ok');
  if(await loadPayments()&&data)openPay(data.id);
}

// ── One invoice ──
function openPay(id){
  const p=_pays.find(x=>x.id===id);if(!p)return;_payId=id;_payEvKind=null;
  renderPay();document.getElementById('paymodal').classList.add('open');
}
function closePay(){document.getElementById('paymodal').classList.remove('open');_payId=null;}
function renderPay(){
  const p=_pays.find(x=>x.id===_payId);if(!p)return;
  const s=payState(p),ev=payEvs(p),b=(l,f,main)=>`<button class="btn ${main?'btn-p':'btn-s'}" onclick="${f}">${l}</button>`;
  const line=(t,d,x)=>`<div class="pay-ev"><i></i><div><b>${t}</b><small>${d}</small></div>${x||''}</div>`;
  const by=e=>[fmtLD(e.happened_on),e.method,e.note].filter(Boolean).map(escL).join(' · ');
  document.getElementById('pay-body').innerHTML=`<div class="mtitle">${escL(p.name)}</div><div class="msub">${escL(payNo(p))} · ${escL(p.description)}</div>
    <div class="pay-big">${payM(payC(p.amount))} ${payChip(s)}</div>
    <div class="msub">${[s.owing?payM(s.owing)+' still owed':'',s.owing&&p.due_on?'due '+fmtLD(p.due_on):'',s.back?payM(s.back)+' refunded':'',p.email?escL(p.email):''].filter(Boolean).join(' · ')}</div>
    <div class="pay-acts">${s.owing?b('Record money in',"payForm('paid')",1):''}${p.cancelled?'':b('Copy message',`payCopy('msg')`,!s.owing)}${b('Copy link',`payCopy('link')`)}${b('See '+(s.label==='Paid'?'receipt':'invoice'),`window.open('${payLink(p)}','_blank','noopener')`)}${s.net>0?b('Record a refund',"payForm('refund')"):''}${!s.paid&&!p.cancelled?b('Cancel invoice','payCancel()'):''}</div>
    <div id="pay-form"></div>
    <div class="stitle">What has happened</div>
    ${ev.map(e=>line((e.kind==='paid'?'Paid ':'Refunded ')+payM(payC(e.amount)),by(e),`<button class="btn btn-s btn-xs" onclick="payUndo('${e.id}')">Remove</button>`)).join('')}
    ${p.cancelled?line('Cancelled',fmtLD(p.updated_at)):''}${line('Invoice made',fmtLD(p.issued_on))}`;
}
function payForm(kind){
  const p=_pays.find(x=>x.id===_payId);if(!p)return;const s=payState(p);_payEvKind=kind;
  document.getElementById('pay-form').innerHTML=`<div class="pay-box"><div class="lgrid2"><div><label>${kind==='paid'?'Amount that came in, $':'Amount sent back, $'}</label><input type="text" inputmode="decimal" id="pe-amount" value="${(kind==='paid'?s.owing:s.net)/100}"></div>
    <div><label>Date</label><input type="date" id="pe-date" value="${todayISO()}"></div></div>
    <label>How</label><select id="pe-method">${PAY_METHODS.map(m=>`<option>${m}</option>`).join('')}</select>
    <label>Private note</label><input type="text" id="pe-note" maxlength="200" autocomplete="off">
    ${kind==='refund'?'<div class="msub">This only records it. Send the money back from your bank first.</div>':''}
    <button class="btn btn-p" id="pe-save" style="width:100%;padding:10px" onclick="savePayEv()">Save</button><div class="auth-err" id="pe-err"></div></div>`;
}
async function savePayEv(){
  const p=_pays.find(x=>x.id===_payId),kind=_payEvKind;if(!p||!kind)return;
  const s=payState(p),amount=payAmount(payV('pe-amount')),err=document.getElementById('pe-err'),date=payV('pe-date');err.textContent='';
  if(!amount){err.textContent='Enter the amount in dollars, more than 0.';return;}
  if(!date||date>todayISO()){err.textContent='Pick a date that is not in the future.';return;}
  if(kind==='refund'&&payC(amount)>s.net){err.textContent='You can only refund up to '+payM(s.net)+'.';return;}
  if(kind==='paid'&&payC(amount)>s.owing){err.textContent='Only '+payM(s.owing)+' is still owed on this invoice.';return;}
  const btn=document.getElementById('pe-save');btn.disabled=true;
  const{error}=await supa.from('payment_events').insert({payment_id:p.id,kind,amount,method:payV('pe-method'),happened_on:date,note:payV('pe-note')||null,created_by:_user?.email||null});
  if(error){err.textContent='Could not save: '+error.message;btn.disabled=false;return;}
  await loadPayments();await payToPipeline(p.id);
  toast(kind==='paid'?'Payment recorded':'Refund recorded','ok');
  if(kind==='paid'&&payC(amount)===s.owing)celebrate([{name:p.name,text:'has paid in full'}]);
  if(_payId===p.id)renderPay();
}
async function payUndo(id){
  const e=_payEv.find(x=>x.id===id);if(!e||!confirm('Remove this '+payM(payC(e.amount))+' '+(e.kind==='paid'?'payment':'refund')+' from the record? Only do this if it was a mistake.'))return;
  if(e.kind==='paid'&&payC(e.amount)>payState(_pays.find(p=>p.id===e.payment_id)).net){toast('Remove the refund first','err');return;}
  const{error}=await supa.from('payment_events').delete().eq('id',id);
  if(error){toast('Could not remove it: '+error.message,'err');return;}
  await loadPayments();await payToPipeline(e.payment_id);renderPay();
}
async function payCancel(){
  const p=_pays.find(x=>x.id===_payId);if(!p||!confirm('Cancel '+payNo(p)+'? Their link will say it is cancelled and show no payment details.'))return;
  const{error}=await supa.from('payments').update({cancelled:true,updated_at:new Date().toISOString()}).eq('id',p.id);
  if(error){toast('Could not cancel: '+error.message,'err');return;}
  await loadPayments();renderPay();
}
async function payCopy(what,id){
  const p=_pays.find(x=>x.id===(id||_payId));if(!p)return;const s=payState(p),n=String(p.name).trim().split(' ')[0];
  const text=what==='link'?payLink(p):s.owing
    ?(what==='late'?`Hey ${n}, just a nudge on ${payNo(p)}, there's ${payM(s.owing)} still to go. Everything you need to pay is here: ${payLink(p)}\n\nIf you've already sent it, let me know and I'll check.`
      :`Hey ${n}, here's your invoice for ${payM(s.owing)}: ${payLink(p)}\n\nIt has everything you need to pay. Put ${payNo(p)} as the reference so I can match it up.`)
    :`Hey ${n}, ${s.label==='Paid'?'all paid, cheers. Here\'s your receipt':'here\'s your payment record'}: ${payLink(p)}`;
  try{await navigator.clipboard.writeText(text);toast('Copied','ok');}catch(e){prompt('Copy this:',text);}
}
// Keeps the Pipeline (and so revenue, and who is owed a referral thank you) in step with what was recorded here
async function payToPipeline(id){
  const p=_pays.find(x=>x.id===id);if(!p)return;
  const s=payState(p),done=s.paid>=payC(p.amount)&&s.net>0,now=new Date().toISOString();
  let row=_pipe.find(x=>x.id===p.pipeline_id)||_pipe.find(x=>(p.lead_id&&x.lead_id===p.lead_id)||(p.email&&_em(x.email)===_em(p.email)));
  const fail=e=>toast('Saved, but the Pipeline did not update: '+e.message,'err');
  if(!row){
    if(!done||!p.lead_id)return; // someone typed in by hand stays only in Payments
    const l=_leads.find(x=>x.id===p.lead_id);
    const r=await supa.from('leads').update({status:'Joined',date_joined:(l&&l.date_joined)||todayISO(),sales_call:true,updated_at:now}).eq('id',p.lead_id);
    if(r.error)return fail(r.error);
    if(l){l.status='Joined';l.date_joined=l.date_joined||todayISO();l.sales_call=true;}
    const ins=await supa.from('pipeline').insert({lead_id:p.lead_id,name:p.name,email:p.email?_em(p.email):null,joined_date:todayISO(),created_by:_user?.email||null}).select('*').single();
    if(ins.error)return fail(ins.error);
    row=ins.data;_pipe.push(row);
  }
  // Someone can have more than one invoice, so add up all of theirs
  const mine=_pays.filter(x=>x.id===p.id||x.pipeline_id===row.id||(row.lead_id&&x.lead_id===row.lead_id)),sts=mine.map(x=>[x,payState(x)]);
  const net=sts.reduce((a,x)=>a+x[1].net,0),paid=sts.some(([x,t])=>t.paid>=payC(x.amount)&&t.net>0);
  const last=mine.flatMap(payEvs).filter(e=>e.kind==='paid').map(e=>e.happened_on).sort().pop();
  const rec={paid,paid_amount:net/100,paid_date:paid?last:null,updated_at:now};
  const{error}=await supa.from('pipeline').update(rec).eq('id',row.id);
  if(error)return fail(error);
  Object.assign(row,rec);
  if(!p.pipeline_id){const r=await supa.from('payments').update({pipeline_id:row.id}).eq('id',p.id);if(!r.error)p.pipeline_id=row.id;}
  renderToday();
}
async function importPaid(){
  const miss=payMissing();if(!miss.length||!confirm('Make a paid record here for '+miss.map(x=>x.name+' ('+fmtMoney(x.paid_amount)+')').join(', ')+'?'))return;
  for(const x of miss){
    const on=x.paid_date||x.joined_date||todayISO();
    const{data,error}=await supa.from('payments').insert({pipeline_id:x.id,lead_id:x.lead_id||null,name:x.name,email:x.email,description:_payCfg.item||'One-on-one matched betting coaching',amount:x.paid_amount,issued_on:on,created_by:_user?.email||null}).select('id').single();
    const r=error?{error}:await supa.from('payment_events').insert({payment_id:data.id,kind:'paid',amount:x.paid_amount,happened_on:on,note:'Brought in from the Pipeline',created_by:_user?.email||null});
    if(r.error){toast('Stopped at '+x.name+': '+r.error.message,'err');break;}
  }
  loadPayments();
}
// Called when a coach ticks a referral thank you as sent
async function payThanked(l,s,amount){
  const{error}=await supa.from('payment_events').insert({kind:'payout',amount,lead_id:l.id,payee:s.displayName,method:'Bank transfer',happened_on:todayISO(),created_by:_user?.email||null});
  if(error&&!/duplicate|unique/i.test(error.message))toast('Marked as sent, but not added to Payments: '+error.message,'err');
  loadPayments();
}
function payToday(add,b){
  if(!_payReady)return;
  _pays.forEach(p=>{const s=payState(p);if(s.label!=='Overdue')return;const d=_daysOld(p.due_on);
    add(2.5,'pay:'+p.id+':'+p.due_on,p.name,`${payM(s.owing)} was due ${_quiet(Math.max(1,d))} (${payNo(p)}).`,[b('Copy reminder',`payCopy('late','${p.id}')`,1),b('Open',`openPay('${p.id}')`)]);});
}

// ── Details shown on invoices ──
const PAY_FIELDS=['name','abn','email','account_name','bsb','account','payid','price','item'];
function openPaySet(){
  if(!_payReady){toast('Payments have not loaded yet','err');return;}
  PAY_FIELDS.forEach(k=>payV('ps-'+k,_payCfg[k]));document.getElementById('ps-gst').value=_payCfg.gst?'1':'0';
  document.getElementById('ps-err').textContent='';document.getElementById('paysetmodal').classList.add('open');formOpened('paysetmodal');
}
function closePaySet(){document.getElementById('paysetmodal').classList.remove('open');}
function leavePaySet(){if(formLeaveOk('paysetmodal'))closePaySet();}
// The ABN check sum, so a typo is caught before it is on an invoice
function abnOk(s){const d=s.replace(/\D/g,'');return d.length===11&&[10,1,3,5,7,9,11,13,15,17,19].reduce((a,w,i)=>a+w*(Number(d[i])-(i?0:1)),0)%89===0;}
async function savePaySet(){
  const err=document.getElementById('ps-err'),v={gst:payV('ps-gst')==='1'};PAY_FIELDS.forEach(k=>{const x=payV('ps-'+k);if(x)v[k]=x;});err.textContent='';
  const no=m=>{err.textContent=m;};
  if(v.abn&&!abnOk(v.abn))return no('That ABN does not check out. Look for a typo.');
  if(v.gst&&!v.abn)return no('A tax invoice needs your ABN.');
  if(v.bsb&&v.bsb.replace(/\D/g,'').length!==6)return no('A BSB has 6 digits.');
  if(!!v.bsb!==!!v.account)return no('Bank transfer needs both the BSB and the account number.');
  if(v.price){v.price=payAmount(v.price);if(!v.price)return no('Enter the usual price in dollars.');}
  const btn=document.getElementById('ps-save');btn.disabled=true;const ok=await saveEmpire('payments',v);btn.disabled=false;
  if(ok){_payCfg=v;closePaySet();renderPayments();toast('Saved','ok');}
}
function payCsv(){
  if(!_payReady)return;
  const c=v=>{let s=String(v==null?'':v);if(/^[=+\-@\t\r]/.test(s)&&!/^-?\d+(\.\d+)?$/.test(s))s="'"+s;return'"'+s.replace(/"/g,'""')+'"';};
  const rows=[['Date','Invoice','Name','What','Type','Amount','How','Note']];
  _payEv.slice().sort((a,b)=>a.happened_on.localeCompare(b.happened_on)).forEach(e=>{const p=_pays.find(x=>x.id===e.payment_id);
    rows.push([e.happened_on,p?payNo(p):'',p?p.name:e.payee,p?p.description:'Referral thank you',{paid:'Money in',refund:'Refund',payout:'Referral thank you'}[e.kind],(e.kind==='paid'?1:-1)*Number(e.amount),e.method,e.note]);});
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(c).join(',')).join('\r\n')],{type:'text/csv'}));a.download='payments-'+todayISO()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
