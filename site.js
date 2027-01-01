// Public pages: light/dark, passing on where someone came from, the "pick a winner" example, and one anonymous count per visit.
(function(){
  const root=document.querySelector('.site');if(!root)return;
  const home=root.id==='front';
  if(home&&!document.documentElement.classList.contains('front'))return; // the tracker is showing: leave it alone
  if(!home)try{if(localStorage.getItem('mb_theme')==='light')document.body.classList.add('light');}catch(e){}
  // Where they came from goes along in the link, so the sign-up page can record it. No cookies.
  const q=new URLSearchParams(location.search),ua=navigator.userAgent||'';
  let ref='';try{ref=new URL(document.referrer).hostname;}catch(e){}
  const host=n=>new RegExp('(^|\\.)'+n+'\\.','i').test(ref);
  const from=(q.get('src')||'').replace(/[^a-z0-9 _-]/gi,'').slice(0,40)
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
  // One anonymous count per visit to the site: which link and which page. No name, email or ID, and nothing stored but a marker
  // in this tab so moving between pages isn't counted again.
  try{
    if(!navigator.webdriver&&!sessionStorage.getItem('pl_land')){
      sessionStorage.setItem('pl_land','1');
      const k='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5jcWR4b3Zoemp2ZG9ydW9vb2tqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc2NzY4ODUsImV4cCI6MjEwMzI1Mjg4NX0.nNL_8zCFoYCZv1lrkFLY4jAF5k1mcx-1ji8_CJ94JWI';
      fetch('https://ncqdxovhzjvdoruoookj.supabase.co/functions/v1/free-signup',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json',apikey:k,Authorization:'Bearer '+k},body:JSON.stringify({event:'land',source:from,page})}).catch(()=>{});
    }
  }catch(e){}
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
