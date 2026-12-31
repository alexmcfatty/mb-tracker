// Practice round with pretend money. Nothing is sent or saved.
(function(){
  const $=id=>document.getElementById(id),r2=v=>Math.round((v+Number.EPSILON)*100)/100;
  const m=v=>(v<0?'-$':'$')+Math.abs(v).toFixed(2),cls=v=>v<0?'neg':'pos';
  const ROUND={
    1:{stake:50,back:2.5,other:1.54,bonus:false,a:'Reds',b:'Blues',max:150},
    2:{stake:50,back:2.8,other:1.48,bonus:true,a:'Hawks',b:'Lions',max:150}
  };
  // What each result pays when `x` goes on the other side. a = the other side wins, b = your first bet wins.
  function sums(r,x){return{b:r2(r.stake*(r.back-1)-x),a:r2(x*(r.other-1)-(r.bonus?0:r.stake))};}
  window.mbPractice={sums,ROUND};
  const box=$('practice');if(!box)return;
  const steps=6;let total=0,log=[],lucky=false;
  const show=(n,html)=>{
    box.innerHTML=`<p class="muted" style="margin:0 0 10px">Step ${n} of ${steps}. Pretend money${log.length?', so far '+m(total):''}.</p>`+html;
    const h=box.querySelector('h2');
    if(n>1){h.tabIndex=-1;h.focus({preventScroll:true});const t=box.getBoundingClientRect().top;if(t<0||t>innerHeight*.4)scrollTo({top:scrollY+t-12});}
  };
  const next=(label,fn)=>{const b=document.createElement('button');b.type='button';b.className='cta';b.textContent=label;b.style.marginTop='8px';b.addEventListener('click',fn);box.appendChild(b);return b;};

  function offer(){
    show(1,`<h2>The offer</h2><p>A made-up bookie, Bookie One, has a deal: <b>bet $50 of your own money and get a $50 bonus bet</b>.</p><p>You don't care who wins. You want the bonus bet, and you want it to cost you as little as possible. So you will bet on both sides, one at each of two bookies.</p>`);
    next('Pick a match',pick);
  }
  function pick(){
    const O=[
      ['Soccer','Bookie One: City to win at 2.50<br>Bookie Two: United to win at 2.60','They can draw. If that happens, both of your bets lose. You need a match with exactly two possible results.'],
      ['Tennis','Bookie One: Lee to win at 2.50<br>Bookie Two: Park to win at 1.35','Only two results, which is good. But these two prices are far apart, so covering both sides would cost you about $18.'],
      ['Basketball','Bookie One: Blues to win at 2.50<br>Bookie Two: Reds to win at 1.54','']];
    show(2,'<h2>Which match would you use?</h2><p>You need two bets that cover every result, at prices that are close together.</p><div class="opts"></div><div id="fb" role="status"></div>');
    const w=box.querySelector('.opts');
    O.forEach(([t,d,why])=>{const b=document.createElement('button');b.type='button';b.innerHTML=`<b>${t}</b><span>${d}</span>`;
      b.addEventListener('click',()=>{
        w.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x===b));
        const old=box.querySelector('.cta');if(old)old.remove();
        $('fb').innerHTML=why?`<div class="risk"><p>${why} Try another one.</p></div>`:'<div class="key"><p><b>That one works.</b> There are two possible results, and covering both costs you about $6.</p></div>';
        const end=why?$('fb'):next('Work out the second bet',()=>slide(1));
        end.scrollIntoView({block:'nearest',behavior:'smooth'});
      });w.appendChild(b);});
  }
  function slide(n){
    const r=ROUND[n];
    show(n===1?3:5,`<h2>${n===1?'Cover the other side':'Now use the bonus bet'}</h2>
      <p>${n===1?`You put <b>$50 cash on the ${r.b}</b> at ${r.back.toFixed(2)} with Bookie One.`:`New match. You put the <b>$50 bonus bet on the ${r.b}</b> at ${r.back.toFixed(2)} with Bookie One. If it loses, it costs you nothing. If it wins, you keep the winnings but not the $50.`} Slide until it <b>doesn't matter who wins</b>.</p>
      <label for="sl" class="sl">Your cash on the ${r.a} at ${r.other.toFixed(2)}, Bookie Two<output id="amt"></output></label>
      <div class="nudge"><button type="button" data-n="-1" aria-label="$1 less">−</button><input type="range" id="sl" min="0" max="${r.max}" step="1" value="20"><button type="button" data-n="1" aria-label="$1 more">+</button></div>
      <table><tbody><tr><td>If the ${r.b} win</td><td id="vb"></td></tr><tr><td>If the ${r.a} win</td><td id="va"></td></tr></tbody></table>
      <p id="hint" role="status" class="muted" style="min-height:3.4em;margin:12px 0 0"></p>`);
    const go=next('Play the match',()=>play(n,+$('sl').value));
    const draw=()=>{const x=+$('sl').value,s=sums(r,x),gap=s.a-s.b;
      $('amt').textContent='$'+x;$('sl').setAttribute('aria-valuetext','$'+x);
      for(const k of ['a','b']){$('v'+k).textContent=m(s[k]);$('v'+k).className=cls(s[k]);}
      const even=Math.abs(gap)<=3;
      $('hint').textContent=even?(n===1?'Level. You lose about $6 either way, and that is the price of the bonus bet.':'Level. You come out about $29 ahead either way.')
        :gap<0?`You are hoping for the ${r.b}. Put more on the ${r.a}.`:`You are hoping for the ${r.a}. Put less on them.`;
      go.className=even?'cta':'cta alt';go.textContent=even?'Play the match':'Play it uneven anyway';};
    $('sl').addEventListener('input',draw);draw();
    box.querySelectorAll('.nudge button').forEach(b=>b.addEventListener('click',()=>{$('sl').value=+$('sl').value+ +b.dataset.n;draw();}));
  }
  function play(n,x){
    const r=ROUND[n],s=sums(r,x),bWins=Math.random()<.5,got=bWins?s.b:s.a,other=bWins?s.a:s.b,even=Math.abs(s.a-s.b)<=3;
    log.push(got);if(!even)lucky=true;total=r2(total+got);
    show(n===1?4:6,`<h2>The ${bWins?r.b:r.a} won</h2>
      <p>Your result: <b class="${cls(got)}">${m(got)}</b>. If the ${bWins?r.a:r.b} had won it would have been ${m(other)}.</p>
      ${even?'':'<div class="risk"><p><b>The two sides weren\'t level, so luck decided that one.</b> With real money, that is the mistake to avoid.</p></div>'}
      ${n===1?'<p>You have done what the offer asked, so Bookie One gives you the $50 bonus bet. Time to turn it into cash.</p>'
      :`<div class="total"><span>Both rounds together</span><b class="${cls(total)}">${m(total)}</b></div>
       <p style="margin-top:18px">${lucky?'You left at least one match to luck, so this total is a gamble and not matched betting. Have another go, and get both sides level each time.':total>0?'That is matched betting. You didn\'t pick a winner, you covered both sides and kept part of the bonus.':''}</p>
       <p class="muted">Pretend prices and pretend money. Real prices move, real offers have terms, and a mistake costs real money. Profit is not guaranteed.</p>`}`);
    if(n===1)next('Use the bonus bet',()=>slide(2));
    else{
      const a=document.createElement('a');a.className='cta';a.href=$('go-join').getAttribute('href');a.textContent='Do it with a real offer, with help';box.appendChild(a);
      const b=next('Start again',()=>{total=0;log=[];lucky=false;offer();scrollTo({top:scrollY+box.getBoundingClientRect().top-12});});b.className='cta alt';b.style.marginLeft='0';
    }
  }
  offer();
})();
