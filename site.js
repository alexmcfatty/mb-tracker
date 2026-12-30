// Public pages: light/dark, passing on where someone came from, and the "pick a winner" example. Saves nothing.
(function(){
  const root=document.querySelector('.site');if(!root)return;
  const home=root.id==='front';
  if(home&&!document.documentElement.classList.contains('front'))return; // the tracker is showing: leave it alone
  if(!home)try{if(localStorage.getItem('mb_theme')==='light')document.body.classList.add('light');}catch(e){}
  // Where they came from goes along in the link, so the sign-up page can record it. No cookies, nothing stored.
  const q=new URLSearchParams(location.search),ua=navigator.userAgent||'';
  let ref='';try{ref=new URL(document.referrer).hostname;}catch(e){}
  const host=n=>new RegExp('(^|\\.)'+n+'\\.','i').test(ref);
  const from=(q.get('src')||'').replace(/[^a-z0-9 _-]/gi,'').slice(0,20)
    ||(/Instagram/i.test(ua)||host('instagram')?'instagram':/musical_ly|Bytedance|TikTok/i.test(ua)||host('tiktok')?'tiktok':/FBAN|FBAV/.test(ua)||host('facebook')?'facebook'
    :host('google')?'google':host('bing')?'bing':host('youtube')?'youtube':host('reddit')?'reddit':host('chatgpt')?'chatgpt':'');
  const page=root.dataset.page||'site';
  root.querySelectorAll('a[href^="/"]').forEach(a=>{
    const h=a.getAttribute('href');if(h.includes('?signin'))return;
    const u=new URL(h,location.origin);
    if(u.pathname==='/join/')u.searchParams.set('src',from?from+' via '+page:page);
    else if(from)u.searchParams.set('src',from);
    a.setAttribute('href',u.pathname+u.search+u.hash);
  });
  const d=root.querySelector('.demo');
  if(d){
    const set=w=>{
      d.querySelectorAll('.pick button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.w===w));
      const a=w==='a';
      d.querySelector('.r1').innerHTML=a?'<span class="neg">Loses. Costs you $0</span>':'<span class="pos">Wins $180.00</span>';
      d.querySelector('.r2').innerHTML=a?'<span class="pos">Wins $58.38</span>':'<span class="neg">Loses $121.62</span>';
      d.querySelector('.who').textContent=a?'Team A won. You keep':'Team B won. You keep';
    };
    d.querySelectorAll('.pick button').forEach(b=>b.addEventListener('click',()=>set(b.dataset.w)));
    set('b');
  }
})();
