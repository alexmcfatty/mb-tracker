// SAVE EACH BET ON ITS OWN. Only for accounts that have been moved (tracker_accounts.mode). Everyone else saves as before.
// The device keeps its full copy exactly as before (mb_bets and so on). Beside it, mb_rows_state remembers what the server
// last had for every item, so a save sends only what changed here and a load fetches only what changed elsewhere.
// The server side is supabase/tracker_rows.sql.
(function(){
const STATE='mb_rows_state',MODE='mb_rows_mode';   // MODE: the account this device last knew to have moved
const LISTS=['bets','bonuses','bookies','promos','npt','adj','txns','bankAccounts','bankTxns'],FIELDS=['settings','balances','bankBals'],WHOLE=['btypes','agentProfile'];
const LOGGED=new Set(['bets','bonuses','txns','bankTxns']);   // things a student typed in, so a copy found only on this device is kept
const SOFT=new Set(['bets','bonuses']);                        // deleted by marking, so one that is simply missing here is fetched again
// A short fingerprint that doesn't depend on the order of the fields, because the database stores them in its own order
function canon(v){return v===null||typeof v!=='object'?JSON.stringify(v===undefined?null:v):Array.isArray(v)?'['+v.map(canon).join()+']':'{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join()+'}'}
function hash(v){const s=canon(v);let a=0xdeadbeef,b=0x41c6ce57;for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677)}a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909);b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909);return(4294967296*(2097151&b)+(a>>>0)).toString(36)}
const raw=k=>{const v=localStorage.getItem(K[k]);if(v===null)return null;try{return JSON.parse(v)}catch{return null}};
const fresh=id=>({user:id,since:0,full:false,m:{}});
function state(id){try{const s=JSON.parse(localStorage.getItem(STATE));if(s&&s.user===id)return s}catch{}return fresh(id)}
const put=s=>localStorage.setItem(STATE,JSON.stringify(s));
// Every kind as a Map of id to value, whatever shape the app keeps it in. null means the device has no copy at all
function open(k){const v=raw(k);if(v===null)return null;if(LISTS.includes(k))return new Map((Array.isArray(v)?v:[]).filter(x=>x&&x.id!=null).map(x=>[String(x.id),x]));if(FIELDS.includes(k))return new Map(Object.entries(v||{}));return new Map([['all',v]])}
function close(k,map){localStorage.setItem(K[k],JSON.stringify(LISTS.includes(k)?[...map.values()]:FIELDS.includes(k)?Object.fromEntries(map):map.get('all')))}
const at=x=>x&&x.updatedAt?new Date(x.updatedAt).getTime()||0:0;

// Puts rows from the server into this device's copy. Runs start to finish without waiting, so nothing typed can slip in between.
function apply(id,rows,{answer=false,first=false}={}){
  const s=state(id),by={};let changed=false;
  rows.forEach(r=>(by[r.kind]=by[r.kind]||[]).push(r));
  for(const k of Object.keys(by)){
    if(!K[k])continue;
    const map=open(k)||new Map(),m=s.m[k]=s.m[k]||{};let touched=false;
    if(LISTS.includes(k))by[k].sort((a,b)=>a.pos-b.pos);
    for(const r of by[k]){
      const known=m[r.id],here=map.get(r.id),hh=here===undefined?'':hash(here),hr=r.deleted?'':hash(r.data);
      if(!answer){
        if(known&&known[1]>=r.seq)continue;                         // an older answer arriving late
        if(known&&hh!==known[0]&&hh!==hr&&!(here===undefined&&SOFT.has(k)))continue;   // changed here and not sent yet: the server decides when it is sent
        // Never compared before (first load on a device that already had bets): the later change wins, as it always has
        if(!known&&here!==undefined&&hh!==hr&&LOGGED.has(k)&&at(here)>at(r.data)){m[r.id]=['?',r.seq,r.pos];continue}
      }else if(r.sent!==undefined&&hh!==r.sent){m[r.id]=[hr,r.seq,r.pos];continue}   // edited again while this was being sent
      if(hh!==hr){if(r.deleted)map.delete(r.id);else map.set(r.id,r.data);touched=true}
      m[r.id]=[hr,r.seq,r.pos];
    }
    if(touched){close(k,map);changed=true}
  }
  if(first){
    // Starting values made by the app on a new device give way to the account's own. Anything the student logged stays, to be sent
    for(const k of [...LISTS,...FIELDS,...WHOLE])if(!LOGGED.has(k)&&!_unsent.has(K[k])){
      const map=open(k),m=s.m[k]||{};if(!map||!Object.keys(m).length)continue;
      let cut=false;for(const i of [...map.keys()])if(!m[i]||m[i][0]===''){map.delete(i);cut=true}
      if(cut){close(k,map);changed=true}
    }
  }
  if(!answer)rows.forEach(r=>{if(r.seq>s.since)s.since=r.seq});
  if(first)s.full=true;
  put(s);return changed;
}

// What is different here from what the server last had
function pending(id){
  const s=state(id),out=[];let refetch=false;
  for(const k of [...LISTS,...FIELDS,...WHOLE]){
    const map=open(k),m=s.m[k]||{};
    if(!map){if(Object.values(m).some(x=>x[0]!==''))refetch=true;continue}   // this device lost its copy: fetch it, never treat it as deleted
    let top=0;for(const i in m)if(m[i][2]>top)top=m[i][2];
    for(const [i,v] of map){const h=hash(v),was=m[i];if(was&&was[0]===h)continue;out.push({kind:k,id:i,data:v,pos:was?was[2]:++top,deleted:false,base:was?was[1]:0,at:at(v)?new Date(at(v)).toISOString():new Date().toISOString(),h})}
    const gone=Object.keys(m).filter(i=>m[i][0]!==''&&!map.has(i));
    if(!gone.length)continue;
    // One or a few removed is a person tidying up. Most of a list vanishing is a fault, so it is fetched again instead
    if(SOFT.has(k)||(gone.length>5&&gone.length>map.size)){refetch=true;gone.forEach(i=>delete m[i]);continue}
    gone.forEach(i=>out.push({kind:k,id:i,data:null,pos:m[i][2],deleted:true,base:m[i][1],at:new Date().toISOString(),h:''}));
  }
  if(refetch){s.since=0;for(const k in s.m)if(!open(k))delete s.m[k];put(s)}
  return{out,refetch};
}
const fail=e=>{const x=new Error(e.message||'failed');x.code=e.code;throw x};
const still=id=>_syncUser&&_syncUser.id===id&&_deviceIs(id);
async function pull(id){
  let changed=false;const s0=state(id);
  if(!s0.full){
    // First time on this device: collect everything before touching anything, so a dropped connection leaves it as it was
    const all=[];let since=0;
    for(;;){const{data,error}=await supa.rpc('tracker_changes',{p_since:since});if(error)fail(error);if(!still(id))return false;all.push(...data);if(data.length<1000)break;since=data[data.length-1].seq}
    // Nothing at all could also be a sign-in that ran out, or an account that isn't on row saving. Make sure before going on
    if(!all.length){const{data,error}=await supa.from('tracker_accounts').select('seq').eq('user_id',id).maybeSingle();if(error)fail(error);if(!data)fail({message:'account not on row saving',code:'42501'});if(data.seq>0)fail({message:'nothing came back'});if(!still(id))return false}
    const saved={};all.forEach(r=>{if(!r.deleted&&LOGGED.has(r.kind))(saved[r.kind]=saved[r.kind]||[]).push(r.data)});
    if(all.length)returnOther(saved);
    if(!await settleUnsure(saved)){localStorage.removeItem(OWNER_KEY);localStorage.removeItem(UNSURE_KEY);_tooFull();return false}
    if(!still(id))return false;
    return apply(id,all,{first:true});
  }
  for(;;){const{data,error}=await supa.rpc('tracker_changes',{p_since:state(id).since});if(error)fail(error);if(!still(id))return changed;if(data.length&&apply(id,data))changed=true;if(data.length<1000)return changed}
}
const skip=new Set();   // items the server can't accept. They stay on this device, and stop nothing else from saving
async function send(id,rows){
  const{data,error}=await supa.rpc('tracker_save',{p_rows:rows.map(({h,...r})=>r)});
  if(!still(id))return false;
  if(error){
    if(!/^22|^23514/.test(error.code||''))fail(error);
    if(rows.length===1){skip.add(rows[0].kind+rows[0].id+rows[0].h);toast('One item could not be saved online. It is still on this device.','warn');return false}
    const n=rows.length>>1,a=await send(id,rows.slice(0,n));return await send(id,rows.slice(n))||a;
  }
  const h=new Map(rows.map(r=>[r.kind+'|'+r.id,r.h]));
  return apply(id,data.map(r=>({...r,sent:h.get(r.kind+'|'+r.id)})),{answer:true});
}
async function round(id){
  let changed=await pull(id);
  for(let i=0;i<20;i++){
    if(!still(id))return changed;
    const{out,refetch}=pending(id);
    if(refetch){if(await pull(id))changed=true;continue}
    const rows=out.filter(r=>!skip.has(r.kind+r.id+r.h)).slice(0,500);
    if(!rows.length)break;
    if(await send(id,rows))changed=true;
  }
  return changed;
}
// One at a time, across every tab open on this device
let running=null,again=false;
function sync(){
  if(!_syncUser||!on(_syncUser.id))return Promise.resolve();
  if(running){again=true;return running}
  const id=_syncUser.id,go=()=>still(id)?round(id):false;
  running=(async()=>{
    let ok=true,recheck=false;
    try{
      const sent=[..._unsent],changed=await(navigator.locks?navigator.locks.request('mb-rows',go):go());
      if(still(id)){sent.forEach(k=>_unsent.delete(k));_loadedFor=id;_isNew=false;_syncFails=0;localStorage.setItem(LOADED_KEY,id);if(changed)redraw()}
    }catch(e){ok=false;RowSync.last=e.message;if(e.code==='42501')recheck=true}
    running=null;
    if(!still(id))return;
    if(recheck&&!await check(id)){_loadedFor=null;return supaLoad()}   // moved back while this was open
    if(!ok)_retrySync();else if(again){again=false;scheduleSync()}
  })();
  return running;
}
function redraw(){
  const t=document.querySelector('.tab-pane.active')?.id?.replace('tab-','');
  if(t&&RENDERS[t]&&!document.activeElement?.matches?.('input,textarea,select'))RENDERS[t]();
}
function watch(){
  _realtimeCh=supa.channel('tracker-'+_syncUser.id).on('postgres_changes',{event:'UPDATE',schema:'public',table:'tracker_accounts',filter:'user_id=eq.'+_syncUser.id},p=>{
    if(_syncUser&&!(p&&p.new&&p.new.seq<=state(_syncUser.id).since))sync();
  }).subscribe();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&_syncUser&&_loadedFor)sync()});
window.addEventListener('online',()=>{if(_syncUser&&_loadedFor)sync()});
// Has this account moved? Asked each time the app loads its data. With no answer, what this device last knew stands. Either way
// is safe: the server refuses row saves for an account that hasn't moved, and folds in a full save for one that has.
const on=id=>localStorage.getItem(MODE)===id;
async function check(id){
  let data=null,error=null;
  try{({data,error}=await supa.from('tracker_accounts').select('mode').eq('user_id',id).maybeSingle())}catch(e){error=e}
  if(!_syncUser||_syncUser.id!==id)return false;
  // The table not being there at all means nobody has moved. Any other failure tells us nothing
  if(error&&!/^(PGRST205|42P01)$/.test(error.code||''))return on(id);
  // Nothing back can also mean the sign-in ran out, so a moved account is only believed to be back when it says so
  if(!error&&!data&&on(id))return true;
  const now=!!data&&(data.mode==='new'||data.mode==='test'),was=on(id);
  if(now&&!was)localStorage.setItem(MODE,id);
  if(!now&&was){localStorage.removeItem(MODE);localStorage.removeItem(STATE)}
  if(now!==was&&_realtimeCh)setupRealtimeSync();
  return now;
}
window.RowSync={sync,watch,hash,pending,state,on,check,last:''};
})();
