// Bonus bet and matched bet maths. Everything runs on this page; nothing is sent or saved.
(function(){
  const r2=v=>Math.round((v+Number.EPSILON)*100)/100;
  // type: 'bonus' (stake not returned) or 'cash'. how: 'lay' (exchange) or 'hedge' (second bookmaker). c: commission as a fraction.
  function work({type,how,stake,back,other,c,whole}){
    const bonus=type==='bonus',lay=how==='lay';
    if(!(stake>0&&back>1&&other>1)||(lay&&!(c>=0&&c<1)))return null;
    const winPart=bonus?stake*(back-1):stake*back;         // what has to be covered
    let second=winPart/(lay?other-c:other);
    second=whole?Math.round(second):r2(second);
    const liability=lay?r2(second*(other-1)):second;
    const ifBack=r2(stake*(back-1)-liability);              // first bet wins, second loses
    const ifOther=r2((lay?second*(1-c):second*(other-1))-(bonus?0:stake));
    return{second,liability,ifBack,ifOther,worst:Math.min(ifBack,ifOther),pct:Math.min(ifBack,ifOther)/stake*100};
  }
  window.mbWork=work;
  const $=id=>document.getElementById(id);if(!$('calc'))return;
  const st={type:'bonus',how:'hedge'},m=v=>(v<0?'-$':'$')+Math.abs(v).toFixed(2);
  const q=new URLSearchParams(location.search);
  if(q.get('t')==='cash')st.type='cash';
  if(q.get('how')==='lay')st.how='lay';
  const num=(k,id)=>{const v=parseFloat(q.get(k));if(v>0&&v<1e6)$(id).value=v;};
  const EX={hedge:['2.80','1.48'],lay:['5.00','5.20']};
  $('back').value=EX[st.how][0];$('other').value=EX[st.how][1];
  num('s','stake');num('b','back');num('o','other');
  if([...$('comm').options].some(o=>o.value===q.get('c')))$('comm').value=q.get('c');
  let touched=q.has('b')||q.has('o');
  function draw(){
    const lay=st.how==='lay',bonus=st.type==='bonus';
    document.querySelectorAll('#calc .seg button').forEach(b=>b.setAttribute('aria-pressed',st[b.dataset.k]===b.dataset.v));
    $('l-stake').textContent=bonus?'Bonus bet amount ($)':'Your bet ($)';
    $('l-back').textContent=bonus?'Odds for the bonus bet':'Odds for your bet';
    $('l-other').textContent=lay?'Lay odds, same selection':'Odds for the other side';
    $('f-comm').style.display=lay?'':'none';
    $('note').textContent=lay?'Both bets are on the same team or runner: you back it at the bookie and lay it on the exchange.':'Only for two-way markets with no draw. The second bet goes on the opposite side, at a different bookie.';
    const r=work({type:st.type,how:st.how,stake:+$('stake').value,back:+$('back').value,other:+$('other').value,c:+$('comm').value/100,whole:$('whole').checked});
    $('out').style.display=r?'':'none';$('empty').style.display=r?'none':'';
    if(!r)return;
    $('do').textContent=lay?'Lay this much on the exchange':'Bet this much of your own money on the other side';
    $('second').textContent=m(r.second);
    $('liab').textContent=lay?`The exchange will hold ${m(r.liability)} (your liability) until the result.`:'';
    $('w1').textContent=lay?'Your selection wins':(bonus?'Bonus bet side wins':'Your first bet wins');
    $('w2').textContent=lay?'Your selection loses':'Other side wins';
    for(const [id,v] of [['v1',r.ifBack],['v2',r.ifOther]]){$(id).textContent=m(v);$(id).className=v<0?'neg':'pos';}
    let s='';
    if(r.worst>stakeCap(r))s='That looks too good to be true. Check for a mistyped price, like 15.2 instead of 1.52.';
    else if(bonus&&r.worst<=0)s='At these prices you would not come out ahead. Look for a closer pair of prices.';
    else if(bonus)s=`You keep at least ${r.pct.toFixed(1)}% of the bonus bet as cash.`;
    else s=r.worst<0?`This pair costs you up to ${m(-r.worst)}. That is normal for a bet you place only to unlock an offer. Check the offer is worth more than that.`:'Both sides come out level or ahead at these prices. That is rare, so check both prices are still live.';
    $('say').textContent=s;
  }
  // More than 95% of a bonus kept, or more than 5% on a cash pair, is nearly always a typing slip
  function stakeCap(){const s=+$('stake').value;return st.type==='bonus'?s*.95:s*.05;}
  document.querySelectorAll('#calc .seg button').forEach(b=>b.addEventListener('click',()=>{
    st[b.dataset.k]=b.dataset.v;
    if(b.dataset.k==='how'&&!touched){$('back').value=EX[st.how][0];$('other').value=EX[st.how][1];}
    draw();
  }));
  ['stake','back','other','comm','whole'].forEach(id=>$(id).addEventListener('input',()=>{if(id==='back'||id==='other')touched=true;draw();}));
  // Tapping a number box selects what's in it, so typing replaces it
  ['stake','back','other'].forEach(id=>$(id).addEventListener('focus',e=>setTimeout(()=>{try{e.target.select();}catch(x){}},0)));
  $('copy').addEventListener('click',async()=>{
    const p=new URLSearchParams({t:st.type,how:st.how,s:$('stake').value,b:$('back').value,o:$('other').value});
    if(st.how==='lay')p.set('c',$('comm').value);
    const url=location.origin+'/calculator/?'+p;
    try{
      if(navigator.share&&matchMedia('(pointer:coarse)').matches){await navigator.share({url});return;}
      await navigator.clipboard.writeText(url);$('copy').textContent='Link copied';
    }catch(e){if(e&&e.name==='AbortError')return;$('copy').textContent='Copy it from the address bar';history.replaceState(null,'',url);}
    setTimeout(()=>{$('copy').textContent='Share this calculation';},2500);
  });
  draw();
})();
