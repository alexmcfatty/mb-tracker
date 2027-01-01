// Beat the bookie: a one minute game with pretend money. Nothing is saved or sent from here.
// The sums are the site's one example: $100 each on two teams at $1.90 costs $10, then a $100 bonus bet
// at $3.00 with $143 of your own at $1.40 keeps about $57, so about $47 ahead whoever wins.
(function(){
'use strict';
const $=id=>document.getElementById(id);
const cv=$('cv'),X=cv.getContext('2d'),panel=$('panel');
const INK='#16161a',RED='#d8352a',WHITE='#fffefa',PAPER='#f4f1ea',GRN='#1f6b43',MINT='#c3e4cb',PINK='#f3c9c3',YEL='#f2c230',BLUE='#1f5fbf',GOLD='#e0a11b';
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const {sin,cos,abs,PI,min,max,round,floor,random}=Math;
const cl=(v,a=0,b=1)=>max(a,min(b,v)),mix=(a,b,t)=>a+(b-a)*t;
const ease=t=>{t=cl(t);return t*t*(3-2*t)};
const back=t=>{t=cl(t);return 1+2.9*Math.pow(t-1,3)+1.9*Math.pow(t-1,2)};
const hop=(u,h=40,sp=9)=>calm?0:abs(sin(u*sp))*h;
const TEAM={Red:{c:RED,t:'#fff'},Black:{c:INK,t:'#fff'},Underdog:{c:GOLD,t:INK},Favourite:{c:BLUE,t:'#fff'}};
const BONUS=100,STAKE=143,PAY1=1.9,PAYU=3,PAYF=1.4;
const YOU=84,BK=636,C=360,W=720;   // where the two people stand

// ---------- the game's state ----------
const S={step:'',t0:0,wallet:400,shown:400,first:'Red',w1:'Red',w2:'Favourite',x:50,level:false,choose:false,games:[],hat:null};
let T=0,timers=[];
const other=t=>t==='Red'?'Black':'Red';
const after=(sec,fn)=>{const id=setTimeout(fn,sec*1000*(calm?.4:1));timers.push(id);return id};
const und=x=>BONUS*(PAYU-1)-x,fav=x=>round(x*PAYF)-x;   // what you keep if the Underdog or the Favourite wins

// ---------- sound: tiny beeps made on the spot, only after a tap ----------
let AC=null,quiet=false;
try{quiet=sessionStorage.getItem('pl_quiet')==='1'}catch(e){}
function audio(){if(AC||quiet)return;try{AC=new (window.AudioContext||window.webkitAudioContext)()}catch(e){}}
function tone(f,at,dur,type,vol,to){if(!AC||quiet)return;try{const o=AC.createOscillator(),g=AC.createGain(),t=AC.currentTime+at;o.type=type||'sine';o.frequency.setValueAtTime(f,t);if(to)o.frequency.exponentialRampToValueAtTime(to,t+dur);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(vol||.12,t+.012);g.gain.exponentialRampToValueAtTime(.0008,t+dur);o.connect(g).connect(AC.destination);o.start(t);o.stop(t+dur+.03)}catch(e){}}
const SND={
  pop(){tone(430,0,.09,'triangle',.14,760)},
  coin(){tone(988,0,.09,'square',.05);tone(1319,.08,.28,'square',.05)},
  ding(){tone(1568,0,.5,'sine',.12);tone(2093,.07,.5,'sine',.07)},
  tick(){tone(620,0,.03,'triangle',.05)},
  whistle(){tone(2250,0,.16,'square',.035,2350);tone(2250,.22,.42,'square',.035,2100)},
  goal(){tone(523,0,.1,'triangle',.1);tone(784,.09,.2,'triangle',.1)},
  boo(){tone(220,0,.4,'sawtooth',.05,95)},
  boing(){tone(180,0,.3,'sine',.14,520)},
  win(){[523,659,784,1047].forEach((f,i)=>tone(f,i*.11,.32,'triangle',.11));tone(1319,.48,.6,'triangle',.1)}
};
const snd=n=>{if(AC&&AC.state==='suspended')AC.resume().catch(()=>{});SND[n]&&SND[n]()};

// ---------- drawing basics ----------
let cw=0,chh=0,dpr=1,K=1,ox=0,Hl=620,G=584,Y0=0;
function size(){
  const r=$('stage').getBoundingClientRect();if(!r.width||!r.height)return;
  cw=r.width;chh=r.height;dpr=min(2,window.devicePixelRatio||1);   // 2 is plenty for flat cartoon shapes and a third fewer pixels to fill than 3
  cv.width=round(cw*dpr);cv.height=round(chh*dpr);
  K=min(cw/W,chh/620);const Wl=cw/K;Hl=chh/K;ox=(Wl-W)/2;
  G=min(Hl-36,(Hl+620)/2-36);Y0=G-584;
}
function ln(p,w,c){X.beginPath();X.moveTo(p[0][0],p[0][1]);for(let i=1;i<p.length;i++)X.lineTo(p[i][0],p[i][1]);X.lineWidth=w;X.strokeStyle=c||INK;X.stroke()}
function qd(a,k,b,w,c){X.beginPath();X.moveTo(a[0],a[1]);X.quadraticCurveTo(k[0],k[1],b[0],b[1]);X.lineWidth=w;X.strokeStyle=c||INK;X.stroke()}
function oval(x,y,rx,ry,f,w,c){X.beginPath();X.ellipse(x,y,max(.1,rx),max(.1,ry),0,0,PI*2);if(f){X.fillStyle=f;X.fill()}if(w){X.lineWidth=w;X.strokeStyle=c||INK;X.stroke()}}
function box(x,y,w,h,r){X.beginPath();if(X.roundRect)X.roundRect(x,y,w,h,r);else{X.moveTo(x+r,y);X.arcTo(x+w,y,x+w,y+h,r);X.arcTo(x+w,y+h,x,y+h,r);X.arcTo(x,y+h,x,y,r);X.arcTo(x,y,x+w,y,r);X.closePath()}}
function rr(x,y,w,h,r,f,lw,c){box(x,y,w,h,r);if(f){X.fillStyle=f;X.fill()}if(lw){X.lineWidth=lw;X.strokeStyle=c||INK;X.stroke()}}
function poly(p,f,w){X.beginPath();X.moveTo(p[0][0],p[0][1]);for(let i=1;i<p.length;i++)X.lineTo(p[i][0],p[i][1]);X.closePath();if(f){X.fillStyle=f;X.fill()}if(w){X.lineWidth=w;X.strokeStyle=INK;X.stroke()}}
function txt(s,x,y,sz,c,o){o=o||{};X.font=(o.m?'800 ':'400 ')+sz+'px '+(o.m?'Manrope,system-ui,sans-serif':'Anton,Impact,"Arial Narrow",sans-serif');X.textAlign=o.al||'center';X.textBaseline='middle';X.fillStyle=c||INK;
  s=o.m?String(s):String(s).toUpperCase();if(o.max){const w=X.measureText(s).width;if(w>o.max){X.save();X.translate(x,y);X.scale(o.max/w,1);X.fillText(s,0,0);X.restore();return}}X.fillText(s,x,y)}
function at(x,y,sc,rot,fn){X.save();X.translate(x,y);if(rot)X.rotate(rot);X.scale(sc,sc);fn();X.restore()}

// ---------- the people: full cartoon characters, drawn in code so the page stays light ----------
// Sizes are in "figure units"; s scales them. l and r are where the hands reach for, measured from the feet.
const SKIN='#f6c9a0',SKINB='#f2b78f',SUIT='#2b2b33',JEANS='#33415f',SHADE='rgba(22,22,26,.13)';
function limb(a,k,b,w,c){qd(a,k,b,w+13,INK);qd(a,k,b,w,c)}
function person(o){
  const bookie=o.who==='bookie',s=o.s||.62,b=sin(T*2.6+o.x)*3,lk=o.look||0,mood=o.mood||'ok',lean=o.lean||0,jy=o.jump||0;
  if(!o.rot)oval(o.x,G+5,(bookie?96:70)*s*(1-min(.5,jy/260)),9*s,SHADE);
  X.save();X.translate(o.x,G-jy);X.scale(s,s);if(o.rot)X.rotate(o.rot);
  X.lineCap='round';X.lineJoin='round';
  const hipY=bookie?-128:-150,shY=(bookie?-292:-300)+b,hx=lean*1.3,hy=(bookie?-384:-396)+b*1.3,shW=bookie?100:60;
  // legs and shoes
  for(const i of[0,1]){const sg=i?1:-1,hipX=sg*(bookie?44:26),f=o.legs?o.legs[i]:jy>12?[sg*(bookie?70:58),-22]:[sg*(bookie?50:36),-8];
    limb([hipX,hipY],[(hipX+f[0])/2+(jy>12?sg*18:sg*4),(hipY+f[1])/2],f,bookie?34:28,bookie?SUIT:JEANS);
    const d=lk<0?-1:1;X.save();X.translate(f[0]+d*12,f[1]+4);X.beginPath();X.ellipse(0,0,bookie?34:31,bookie?15:16,0,0,PI*2);X.fillStyle=bookie?INK:WHITE;X.fill();X.lineWidth=7;X.strokeStyle=INK;X.stroke();
    if(bookie)oval(-d*6,-3,9,6,WHITE);else{X.fillStyle=RED;X.fillRect(-6,-10,12,8)}X.restore()}
  // body
  if(bookie){
    X.beginPath();X.ellipse(lean*.5,-214+b*.5,116,122,0,0,PI*2);X.fillStyle=SUIT;X.fill();X.lineWidth=9;X.strokeStyle=INK;X.stroke();
    poly([[lean-34,shY+10],[lean+34,shY+10],[lean*.6+20,-150],[lean*.6-20,-150]],WHITE,6);
    poly([[lean-10,shY+14],[lean+10,shY+14],[lean*.8+17,-216],[lean*.7,-190],[lean*.8-17,-216]],RED,5);
    qd([lean*.5+34,-196],[lean*.5+66,-150],[lean*.5+96,-188],5,GOLD);oval(lean*.5+34,-196,6,6,GOLD,3);
    for(const y of[-140,-112])oval(lean*.4,y+b*.3,6,6,GOLD,3);
    qd([lean-36,shY+6],[lean-62,-250],[lean*.6-22,-150],6,'#4a4a55');qd([lean+36,shY+6],[lean+62,-250],[lean*.6+22,-150],6,'#4a4a55');
  }else{
    X.beginPath();X.moveTo(lean-60,shY+6);X.quadraticCurveTo(lean,shY-16,lean+60,shY+6);X.quadraticCurveTo(lean*.5+74,-210,58,hipY+8);X.quadraticCurveTo(0,hipY+26,-58,hipY+8);X.quadraticCurveTo(lean*.5-74,-210,lean-60,shY+6);X.closePath();X.fillStyle=RED;X.fill();X.lineWidth=9;X.strokeStyle=INK;X.stroke();
    X.beginPath();X.moveTo(-30,hipY-34);X.quadraticCurveTo(0,hipY-50,30,hipY-34);X.lineTo(34,hipY-6);X.lineTo(-34,hipY-6);X.closePath();X.lineWidth=5;X.strokeStyle='#a3221a';X.stroke();
    ln([[lean*.8-12,shY+26],[lean*.8-14,shY+62]],5,WHITE);ln([[lean*.8+12,shY+26],[lean*.8+14,shY+58]],5,WHITE);
  }
  // arms and hands
  const hands=[];
  for(const i of[0,1]){const sg=i?1:-1,ax=lean+sg*(shW-4),ay=shY+(bookie?46:26),g=i?o.r:o.l,t=g?[g[0],g[1]+78]:[sg*(shW+(bookie?34:22)+sin(T*2.2+i)*3),shY+(bookie?178:160)],
      d=Math.hypot(t[0]-ax,t[1]-ay)||1,k=min(1,(bookie?168:176)/d),e=[ax+(t[0]-ax)*k,ay+(t[1]-ay)*k],up=t[1]<ay;
    limb([ax,ay],[(ax+e[0])/2+sg*(up?40:22),(ay+e[1])/2+(up?30:16)],e,bookie?32:28,bookie?SUIT:RED);
    if(bookie){const q=.86,c=[ax+(e[0]-ax)*q,ay+(e[1]-ay)*q];oval(c[0],c[1],17,17,WHITE,6)}
    oval(e[0],e[1],19,19,bookie?SKINB:SKIN,7);hands.push(e)}
  // head
  const fx=hx+lk*20,angry=mood==='angry',shock=mood==='shock';
  X.save();X.translate(hx,hy);X.rotate(o.tilt||0);X.translate(-hx,-hy);
  if(bookie){
    for(const sg of[-1,1])oval(hx+sg*84,hy+6,13,18,angry?'#ea8068':SKINB,7);
    oval(hx,hy,86,78,angry?'#ee8a70':shock?'#f8dcc6':SKINB,9);
    X.globalAlpha=.5;oval(fx-44,hy+26,15,10,'#e98d78');oval(fx+44,hy+26,15,10,'#e98d78');X.globalAlpha=1;
  }else{
    for(const sg of[-1,1])oval(hx+sg*76,hy+8,11,15,SKIN,7);
    oval(hx,hy,78,76,SKIN,9);
    X.globalAlpha=.55;oval(fx-44,hy+24,14,9,'#f09a86');oval(fx+44,hy+24,14,9,'#f09a86');X.globalAlpha=1;
  }
  const ey=hy-10,er=bookie?[13,15]:[17,21],gap=bookie?27:27,bl=(T*.31+o.x*.01)%1>.965?.12:1;
  for(const i of[-1,1]){const ex=fx+i*gap;
    if(mood==='dizzy'){ln([[ex-11,ey-11],[ex+11,ey+11]],7);ln([[ex+11,ey-11],[ex-11,ey+11]],7)}
    else{const big=shock?1.28:1;oval(ex,ey,er[0]*big,er[1]*big*bl,WHITE,5.5);if(bl>.5)oval(ex+lk*5,ey+(mood==='sad'||mood==='worry'?3:0),shock?4.5:7.5,shock?5:8.5,INK)}
    const q={sad:-9,angry:13,smug:i>0?-7:5,shock:-4,worry:-9,happy:-2}[mood],by=ey-(shock?40:bookie?28:33);
    ln([[ex+i*15,by+(mood==='happy'?-4:0)],[ex-i*13,by+(q||0)]],bookie?10:7.5)}
  if(bookie){X.beginPath();X.arc(fx+gap,ey,23,0,PI*2);X.lineWidth=5.5;X.strokeStyle=GOLD;X.stroke();qd([fx+gap+19,ey+13],[fx+gap+46,ey+60],[hx+58,hy+64],3.5,GOLD)}
  const tk=o.talk||0,my=hy+(bookie?44:34);
  if(bookie)oval(fx,hy+12,17,14,angry?'#e57158':'#eaa27e',6);
  if(tk>.14){oval(fx,my+2,13+tk*4,3+tk*15,INK);if(tk>.5)oval(fx,my+8+tk*6,7,4,'#e0685a')}
  else if(shock)oval(fx,my+4,11,16,INK);
  else if(mood==='happy'){X.beginPath();X.moveTo(fx-27,my-8);X.quadraticCurveTo(fx,my+36,fx+27,my-8);X.closePath();X.fillStyle=INK;X.fill();rr(fx-19,my-7,38,9,3,WHITE);oval(fx,my+14,9,5,'#e0685a')}
  else{const q={ok:7,sad:-16,angry:-12,smug:14,dizzy:-8,worry:-11}[mood]||7,y=my+(q<0?8:-3);X.beginPath();X.moveTo(fx-21,y);X.quadraticCurveTo(fx,y+q,fx+21,y-(mood==='smug'?8:0));X.lineWidth=8;X.strokeStyle=INK;X.stroke()}
  if(bookie){
    // a proper handlebar moustache, and the top hat
    for(const i of[-1,1]){X.beginPath();X.moveTo(fx,hy+22);X.quadraticCurveTo(fx+i*26,hy+14,fx+i*48,hy+30);X.quadraticCurveTo(fx+i*66,hy+40,fx+i*70,hy+16);X.quadraticCurveTo(fx+i*60,hy+52,fx+i*34,hy+44);X.quadraticCurveTo(fx+i*14,hy+40,fx,hy+34);X.closePath();X.fillStyle=INK;X.fill()}
    if(!o.nohat){const h=o.hat||{};X.save();X.translate(hx+(h.x||0),hy-58+(h.y||0));X.rotate((h.r||0)-.06*lk);hat();X.restore()}
  }else{
    const q=1.2;poly([[-64,-14],[-82,-58],[-52,-54],[-46,-98],[-16,-70],[6,-108],[22,-70],[54,-92],[52,-52],[80,-52],[64,-14],[40,-40],[-36,-42]].map(p=>[hx+p[0]*q,hy-6+p[1]*q]),INK,4);
  }
  if(o.sweat)for(let i=0;i<3;i++){const p=(T*1.3+i*.37)%1,dx=(lk<0?-1:1)*(70+i*22),dy=-70+i*26+p*80;X.globalAlpha=1-p;X.beginPath();X.moveTo(hx+dx,hy+dy-14);X.quadraticCurveTo(hx+dx+12,hy+dy+7,hx+dx,hy+dy+10);X.quadraticCurveTo(hx+dx-12,hy+dy+7,hx+dx,hy+dy-14);X.fillStyle='#8fc3ea';X.fill();X.lineWidth=4.5;X.strokeStyle=INK;X.stroke();X.globalAlpha=1}
  if(o.steam)for(let i=0;i<4;i++){const p=(T*1.1+i*.25)%1,sg=i%2?1:-1;X.globalAlpha=(1-p)*.95;oval(hx+sg*(100+p*30),hy-30-p*100,12+p*14,10+p*12,WHITE,5.5);X.globalAlpha=1}
  if(o.tear){const p=(T*.9)%1;X.globalAlpha=1-p;oval(fx-gap,hy+14+p*50,6,10,'#8fc3ea',4);X.globalAlpha=1}
  X.restore();X.restore();
  const w=e=>[o.x+e[0]*s,G-jy+e[1]*s];
  return{l:w(hands[0]),r:w(hands[1]),head:w([hx,hy])};
}
const guy=person;
function hat(){X.beginPath();X.ellipse(0,0,112,16,0,0,PI*2);X.fillStyle=INK;X.fill();X.beginPath();X.moveTo(-64,-1);X.lineTo(-58,-92);X.quadraticCurveTo(-26,-108,0,-92);X.quadraticCurveTo(26,-108,58,-92);X.lineTo(64,-1);X.closePath();X.fill();X.fillStyle=RED;X.fillRect(-63,-32,126,18);X.fillStyle='rgba(255,255,255,.16)';X.fillRect(-46,-86,10,50)}

// ---------- scenery: sunburst, a street with the bookie's shop sign, and a little stadium for the matches ----------
function rays(x,y,c,sp){X.save();X.translate(x,y);X.rotate(calm?.3:T*(sp||.12));X.fillStyle=c||'rgba(216,53,42,.07)';for(let i=0;i<12;i++){X.rotate(PI/6);X.beginPath();X.moveTo(0,0);X.lineTo(-90,-900);X.lineTo(90,-900);X.closePath();X.fill()}X.restore()}
function cloud(x,y,k){X.fillStyle='#fffefa';X.globalAlpha=.85;for(const[dx,dy,r]of[[0,0,26],[30,-10,32],[64,0,24],[32,8,26]])oval(x+dx*k,y+dy*k,r*k,r*k*.72,'#fffefa');X.globalAlpha=1}
function star(x,y,r,rot,c){at(x,y,1,rot,()=>{const p=[];for(let i=0;i<10;i++){const a=i/10*PI*2-PI/2,q=i%2?r*.45:r;p.push([cos(a)*q,sin(a)*q])}poly(p,c||YEL,r>9?4:0)})}
// sign: the bookie's shop front behind him. rival (0 to 1): the other bookie's sign popping up behind you.
function street(sign,rival){
  const f='#e6dfd1',e='#d3cbba',L=-ox,R=W+ox,span=R-L+200;
  for(let i=0;i<3;i++)cloud(L-100+((T*(7+i*3)+i*span/3)%span),Y0+70+i*58+(Hl>700?-60:0),.8+i*.15);
  for(const[x,w,h]of[[L-10,120,300],[L+96,90,380],[250,110,250],[370,90,330],[R-150,90,360],[R-70,90,280]]){X.fillStyle=f;X.fillRect(x,G-h,w,h);X.fillStyle=e;for(let r=0;r<floor(h/60)-1;r++)for(let c=0;c<floor(w/40);c++)X.fillRect(x+14+c*38,G-h+22+r*58,18,26)}
  if(sign){
    // shop wall, window with an odds board, striped awning, and the sign with its bulbs
    const x0=548,y0=G-318;X.fillStyle='#efe8da';X.fillRect(x0,y0,R-x0+4,318);ln([[x0,y0],[x0,G]],6,'#cfc7b6');
    rr(x0+18,G-230,R-x0-30,120,8,'#dfe7ea',5,'#cfc7b6');for(let i=0;i<3;i++)ln([[x0+32,G-206+i*30],[x0+70+((i*37)%40),G-206+i*30]],8,'#c3ccd1');
    const n=6,w=(R-x0+4)/n;for(let i=0;i<n;i++){X.beginPath();X.moveTo(x0+i*w,y0-4);X.lineTo(x0+(i+1)*w,y0-4);X.lineTo(x0+(i+1)*w,y0+34);X.quadraticCurveTo(x0+(i+.5)*w,y0+56,x0+i*w,y0+34);X.closePath();X.fillStyle=i%2?'#fffefa':'#eba79f';X.fill();X.lineWidth=4;X.strokeStyle='#cfc7b6';X.stroke()}
    const x=BK-6,y=G-436;ln([[x+78,y+20],[x+78,y0]],10,'#cfc7b6');at(x+14,y+sin(T*1.5)*2,.8,sin(T*1.5)*.012,()=>{rr(-92,-34,184,68,12,RED,8);txt('Bookie',0,3,46,'#fff');for(let i=0;i<9;i++){const on=floor(T*3+i)%3===0;oval(-80+i*20,-34,5.5,5.5,on?YEL:WHITE,3)}})}
  if(rival>0){const q=back(rival);ln([[56,G-430],[56,G-300]],9,'#cfc7b6');at(56,G-458,q*.88,sin(T*1.7)*.02,()=>{rr(-62,-27,124,54,10,BLUE,7);txt('Bookie 2',0,3,32,'#fff');star(-62,-27,10,T*2);star(62,-27,10,-T*2)})}
}
function goal(x,dir,bulge){const w=30,h=62,y=G-44;X.lineCap='round';
  for(let i=0;i<4;i++)ln([[x+dir*i*w/3,y-h],[x+dir*(i*w/3+bulge*(i/3)*16),y]],2.5,'rgba(255,254,250,.9)');
  for(let i=1;i<4;i++)ln([[x,y-h*i/4],[x+dir*(w+bulge*16*(i<3?1:.4)),y-h*i/4]],2.5,'rgba(255,254,250,.9)');
  ln([[x,y],[x,y-h],[x+dir*w,y-h]],7,'#fffefa')}
function stadium(cheer){
  const L=-ox,R=W+ox,c=cheer||0;
  // floodlights
  for(const sg of[-1,1]){const x=sg<0?L+26:R-26,y=G-330;ln([[x,G-200],[x,y]],8,'#d3cbba');rr(x-30,y-26,60,30,6,'#d3cbba');for(let i=0;i<3;i++)oval(x-18+i*18,y-11,6,6,'#fff7cf');X.globalAlpha=.16;poly([[x-26,y],[x+26,y],[x-sg*190,G-118],[x-sg*20,G-118]],'#fff3b0');X.globalAlpha=1}
  // the crowd: three rows of heads that bob, do a slow wave, and jump when someone scores
  for(let r=0;r<3;r++){const y=G-206+r*30;for(let i=0;i<34;i++){const x=L+((i*47+r*19)%(R-L+40))-20,col=['#e2dacb','#d9d0bf','#ead9d3','#d5dbe6'][(i+r)%4],wave=max(0,sin(x*.012-T*2.2))**6*14,j=abs(sin(T*(2+((i*7)%5)*.3)+i))*(4+c*16)+wave;oval(x,y-j,15,15,col);if(c>.2&&i%5===0){ln([[x-9,y-j-6],[x-14,y-j-30]],5,col);ln([[x+9,y-j-6],[x+14,y-j-30]],5,col)}}}
  // streamers thrown when it matters
  if(c>.05&&!calm)for(let i=0;i<9;i++){const x=L+40+i*(R-L-80)/8,h=c*(60+(i*37)%50),col=[RED,YEL,BLUE,GRN][i%4];X.globalAlpha=min(1,c*1.6);X.beginPath();X.moveTo(x,G-150);X.bezierCurveTo(x+18,G-150-h*.4,x-18,G-150-h*.7,x+sin(T*6+i)*10,G-150-h);X.lineWidth=5;X.strokeStyle=col;X.stroke();X.globalAlpha=1}
  X.fillStyle='#cfe3c4';X.fillRect(L-2,G-118,R-L+4,124);
  X.fillStyle='#c3dbb8';for(let i=0;i<9;i++)if(i%2)X.fillRect(L+i*(R-L)/9,G-118,(R-L)/9,124);
  ln([[L,G-118],[R,G-118]],6,'#fffefa');ln([[C,G-118],[C,G+4]],5,'#fffefa');X.beginPath();X.ellipse(C,G-56,70,36,0,0,PI*2);X.lineWidth=5;X.strokeStyle='#fffefa';X.stroke();
  // boards along the fence
  for(let i=0;i<5;i++){const x=L+i*((R-L)/5);X.fillStyle=i%2?'#efe9dc':'#f6e7e4';X.fillRect(x,G-140,(R-L)/5-6,22)}
}
function player(x,y,c,face,run){const k=sin(run)*9;X.lineCap='round';ln([[x-5,y-14],[x-5-k,y]],7);ln([[x+5,y-14],[x+5+k,y]],7);rr(x-13,y-40,26,28,9,c,5);oval(x+face*2,y-50,11,11,SKIN,5)}
// little sparks of life on top of everything: coins that fly out of a winning slip, and a shake when it matters
let fx=[],shake=0;
function coins(x,y,n){for(let i=0;i<(calm?0:n);i++)fx.push({x,y,vx:(random()-.5)*520,vy:-420-random()*420,t:T,life:.9+random()*.5,r:random()*6})}
function sparks(){fx=fx.filter(p=>T-p.t<p.life);for(const p of fx){const u=T-p.t,x=p.x+p.vx*u,y=p.y+p.vy*u+900*u*u;X.globalAlpha=cl((p.life-u)*3);at(x,y,1,0,()=>{X.beginPath();X.ellipse(0,0,13*abs(cos(u*9+p.r))+2,13,0,0,PI*2);X.fillStyle=YEL;X.fill();X.lineWidth=5;X.strokeStyle=INK;X.stroke();txt('$',0,1,15,INK)});X.globalAlpha=1}}

// ---------- the things in the middle ----------
function paper(){
  X.fillStyle=PAPER;X.fillRect(-ox-2,-2,W+ox*2+4,Hl+4);
  X.fillStyle='rgba(60,50,30,.05)';for(let i=0;i<140;i++)X.fillRect((i*397)%(W+ox*2)-ox,(i*733)%Hl,3,3);
  }
function ground(){X.lineCap='round';ln([[-ox+14,G+6],[220,G+3],[500,G+7],[W+ox-14,G+3]],10)}
function note(label,x,y,sc,rot,fill){at(x,y,sc,rot,()=>{rr(-78,-44,156,88,10,fill||MINT,8);rr(-64,-30,128,60,6,null,3,'rgba(22,22,26,.35)');txt(label,0,3,52,INK)})}
function gift(x,y,sc,rot){at(x,y,sc,rot,()=>{rr(-98,-62,196,124,14,RED,8);X.setLineDash([10,9]);rr(-84,-48,168,96,8,null,3,'rgba(255,255,255,.7)');X.setLineDash([]);txt('Bonus bet',0,-22,32,'#fff');txt('$100',0,20,54,'#fff')})}
function burst(label,x,y,sc,rot,fill,tc,sz){if(sc<=0)return;at(x,y,sc,rot||0,()=>{const p=[];for(let i=0;i<24;i++){const a=i/24*PI*2,r=i%2?104:138;p.push([cos(a)*r*1.18,sin(a)*r*.8])}poly(p,fill||YEL,9);txt(label,0,4,sz||70,tc||INK,{max:210})})}
function board(a,b,sa,sb,subA,subB,note2){
  const y=Y0+8;rr(128,y,464,168,18,WHITE,9);
  for(const[t,x,sc,sub]of[[a,244,sa,subA],[b,476,sb,subB]]){rr(x-100,y+16,200,58,10,TEAM[t].c,0);txt(t,x,y+47,38,TEAM[t].t,{max:180});
    if(sc!=null)txt(sc,x,y+121,74,INK);else if(sub)txt(sub,x,y+118,36,INK,{max:196})}
  txt(sa!=null?'-':'v',C,y+(sa!=null?118:46),sa!=null?60:34,INK);
  if(note2)at(C,y+168,1,0,()=>{rr(-130,-22,260,44,22,INK,0);txt(note2,0,2,27,'#fff',{max:236})});
}
// A bet slip. o: team, top (amount line), bot (price line), st ('' | 'won' | 'lost'), pay, pop
function slip(x,y,o){
  const won=o.st==='won',lost=o.st==='lost',pp=o.st?back((T-S.t0)/.35):0;
  at(x,y+(lost?pp*12:0),(o.sc||.86)*(won?1+pp*.07:1),lost?pp*.05*(x<C?-1:1):0,()=>{
    rr(-115,-84,230,168,14,won?MINT:lost?PINK:WHITE,8);
    X.save();box(-111,-80,222,50,10);X.clip();X.fillStyle=TEAM[o.team].c;X.fillRect(-115,-84,230,52);X.restore();ln([[-111,-31],[111,-31]],5);
    txt(o.team,0,-55,33,TEAM[o.team].t,{max:200});
    txt(o.top,0,4,o.top.length>5?44:56,INK,{max:206});
    if(o.st)at(0,52,1,0,()=>{rr(-96,-23,192,46,8,won?GRN:WHITE,won?0:5,'#a3221a');txt('Pays '+o.pay,0,3,34,won?'#fff':'#a3221a')});
    else txt(o.bot,0,52,34,'#55514a',{max:206});
  });
}
function ball(x,y,r){oval(x,y,r,r,WHITE,6);oval(x,y,r*.34,r*.34,INK);for(let i=0;i<5;i++){const a=i/5*PI*2+T*4;ln([[x+cos(a)*r*.34,y+sin(a)*r*.34],[x+cos(a)*r*.8,y+sin(a)*r*.8]],3.5)}}
function confetti(u){const cs=[RED,YEL,GRN,BLUE,INK];for(let i=0;i<(calm?0:46);i++){const x=(i*211)%W,sp=220+(i*53)%200,y=((u*sp+i*97)%(Hl+80))-40;at(x+sin(u*3+i)*24,y,1,i%7===3?sin(u*3+i)*.6:u*4+i,()=>{if(i%7===3){rr(-24,-13,48,26,4,MINT,4);txt('$',0,1,18,GRN)}else{X.fillStyle=cs[i%5];X.fillRect(-9,-5,18,10)}})}}

// ---------- who is talking (mouths move for a moment after a line appears) ----------
let talkB=[0,0],talkY=[0,0];
const mouth=w=>{const t=w==='b'?talkB:talkY;return T>t[0]&&T<t[1]?abs(sin(T*15))*.9+.15:0};

// ---------- the scenes, one per step. u is seconds since the step began ----------
const MATCH=calm?1.2:3.7;
function matchScene(u,a,b,win,slips){
  const p=cl(u/MATCH),L=win===a,g=[.3,.55,.85];
  const sa=L?(p>g[1])+(p>g[2]):+(p>g[0]),sb=L?+(p>g[0]):(p>g[1])+(p>g[2]);
  const since=min(...g.map(t=>p>t?(p-t)*MATCH:9));stadium(since<.8?1-since/.8:0);board(a,b,sa,sb);slips();
  let bx=C+sin(p*PI*5)*150,by=G-26-abs(sin(p*PI*10))*70*(1-p*.25),netL=0,netR=0;
  // each goal: the ball is pulled into the net of the side that let it in, the net bulges, then play restarts
  g.forEach((t,i)=>{const left=L?i>0:i===0,d=(p-t)*MATCH,k=d<0?ease((d+.4)/.34):1-ease((d-.12)/.3);if(k>0){bx=mix(bx,left?552:168,k);by=mix(by,G-62,k);const n=d>0?max(0,1-d/.35)*(1+sin(d*40)*.3):0;if(left)netR=n;else netL=n}});
  goal(150,-1,netL);goal(570,1,netR);
  const lk=cl((bx-C)/120,-1,1);
  guy({x:YOU,look:1,mood:'ok',tilt:lk*.05,l:[-70,-250],r:[80,-300]});
  guy({who:'bookie',x:BK,look:-1,mood:p>g[2]-.05?'worry':'smug',tilt:lk*.05});
  for(let i=0;i<4;i++){const left=i<2,hx=C+(left?-1:1)*(40+(i%2)*90),px=mix(hx,bx,.55-(i%2)*.2)+sin(T*3+i*2)*10;player(px,G-30+(i%2)*22-abs(sin(T*9+i))*5,TEAM[left?a:b].c,bx>px?1:-1,T*13+i)}
  ball(bx,by,17);
  g.forEach((t,i)=>{const left=L?i>0:i===0,q=(p-t)*MATCH;if(q>0&&q<.75)burst('Goal!',left?C-80:C+80,G-158,back(q/.18)*(1-ease((q-.55)/.2))*.56,left?-.12:.12)});
}
const slips1=st=>()=>{const f=S.first,o=other(f),L=f==='Red'?f:o,R=f==='Red'?o:f;
  for(const[t,x]of[[L,262],[R,458]]){if(st==='first'&&t!==f)continue;slip(x,Y0+284,{team:t,top:'$100',bot:'at $1.90',st:st==='done'?(t===S.w1?'won':'lost'):'',pay:t===S.w1?'$190':'$0'})}};
const slips2=st=>()=>{slip(262,Y0+284,{team:'Underdog',top:'Bonus $100',bot:'at $3.00',st:st?(S.w2==='Underdog'?'won':'lost'):'',pay:S.w2==='Underdog'?'$200':'$0'});
  slip(458,Y0+284,{team:'Favourite',top:'$'+STAKE,bot:'at $1.40',st:st?(S.w2==='Favourite'?'won':'lost'):'',pay:S.w2==='Favourite'?'$200':'$0'})};

const SCN={
  title(u){
    rays(C,Y0+250);street(0);ground();
    at(C,Y0+250,1+sin(T*2)*.02,0,()=>{burst('VS',0,0,.92,-.08,RED,'#fff',96)});
    guy({x:YOU+30,s:.7,look:1,mood:'happy',r:[120,-470+sin(T*6)*26]});
    guy({who:'bookie',x:BK-30,s:.7,look:-1,mood:'smug',l:[-96,-300],r:[60,-330],tilt:sin(T*1.4)*.04});
    txt('You',YOU+30,G-436,40,INK);txt('The bookie',BK-46,G-486,40,INK);
  },
  deal(u){
    street(1);ground();
    at(C-14,Y0+160,back(u/.4)*.9,-.03,()=>{rr(-200,-128,400,256,18,WHITE,9);txt("The bookie's deal",0,-84,36,INK);txt('$100',0,-8,104,RED);txt('bonus bet',0,62,50,RED);txt('when you deposit $100',0,103,26,'#55514a',{m:1})});
    guy({x:YOU,look:1,mood:'ok',talk:mouth('y')});
    guy({who:'bookie',x:BK,look:-1,mood:'smug',talk:mouth('b'),l:[-150,-440]});
  },
  deal2(u){
    const f=ease(u/.8);street(0);ground();
    board('Red','Black',null,null,'pays $1.90','pays $1.90','Even match. No draws.');
    const y=guy({x:YOU,look:1,mood:'ok',talk:mouth('y'),r:f<1?[150,-330]:null});
    const b=guy({who:'bookie',x:BK,look:-1,mood:f<1?'smug':'happy',talk:mouth('b'),l:f>.5?[-140,-330]:null,jump:f>=1?hop(u-.8,14,7)*(u<2.2?1:0):0});
    if(f<1)note('$100',mix(y.r[0]+40,b.l[0]-50,f),mix(y.r[1]-30,b.l[1]-20,f)-sin(f*PI)*110,.8,f*6.28);
  },
  pick2(u){
    street(0,cl((u-1.9)/.35));ground();
    board('Red','Black',null,null,'pays $1.90','pays $1.90','Even match. No draws.');
    at(0,(1-back(u/.3))*-40,1,0,slips1('first'));
    guy({x:YOU,look:u>1.6?0:1,mood:'ok',talk:mouth('y'),tilt:u>1.6?-.07:0,r:u>1.6?[40,-470]:null});
    guy({who:'bookie',x:BK,look:-1,mood:'happy',talk:mouth('b'),l:[-70,-300],r:[70,-300]});
    if(u>1.6){const q=back((u-1.6)/.3);oval(YOU+52,G-386,8*q,8*q,WHITE,5);oval(YOU+76,G-420,12*q,12*q,WHITE,5)}
  },
  ready(u){
    stadium();
    board('Red','Black',null,null,'pays $1.90','pays $1.90','Even match. No draws.');slips1('both')();
    guy({x:YOU,look:1,mood:'smug',talk:mouth('y')});
    guy({who:'bookie',x:BK,look:-1,mood:'worry',talk:mouth('b'),tilt:.06,r:[40,-470]});
  },
  match1(u){matchScene(u,'Red','Black',S.w1,slips1('both'))},
  res1(u){
    stadium(u<1.2?1:0);
    board('Red','Black',S.w1==='Red'?2:1,S.w1==='Red'?1:2,null,null,'Full time');slips1('done')();
    guy({x:YOU,look:1,mood:'ok',talk:mouth('y')});
    guy({who:'bookie',x:BK,look:-1,mood:'happy',talk:mouth('b'),jump:hop(u,22,8)*(u<1.6?1:0),l:[-120,-470],r:[120,-470]});
    burst('-$10',C,G-92,back((u-.5)/.3)*.72,-.06,PINK,'#a3221a',78);
  },
  bonus(u){
    const f=ease((u-.3)/.9);street(1);ground();
    const b=guy({who:'bookie',x:BK,look:-1,mood:'angry',talk:mouth('b'),steam:u>1.2,l:f<1?[-150,-330]:[-60,-250],r:[66,-236]});
    const y=guy({x:YOU,look:1,mood:f<1?'ok':'happy',talk:mouth('y'),r:[150,-380],jump:f>=1?hop(u-1.2,20,8)*(u<2.6?1:0):0});
    const gx=q=>mix(b.l[0]-90,y.r[0]+100,q),gy=q=>mix(b.l[1]-30,y.r[1]-40,q)-sin(q*PI)*120;
    if(!calm&&f>0&&f<1)for(let i=1;i<7;i++){const q=f-i*.05;if(q>0)star(gx(q)+sin(i*5)*26,gy(q)+cos(i*7)*22,15-i*1.6,T*3+i,i%2?YEL:WHITE)}
    if(!calm&&f>=1)for(let i=0;i<4;i++){const ph=(T*.9+i*.25)%1;star(gx(1)+cos(i*2.1)*86,gy(1)+sin(i*2.1)*62-ph*18,12*sin(ph*PI),T*2+i,YEL)}
    gift(gx(f),gy(f),mix(.8,1,f),sin(f*PI)*-.3+(f>=1?sin(T*3)*.04:0));
    at(C-24,Y0+96,back((u-1.3)/.4)*.9,0,()=>{rr(-200,-62,400,124,16,WHITE,8);txt('A bonus bet is',0,-26,30,'#55514a',{m:1});txt('Like a gift card',0,22,48,INK)});
  },
  slide(u){
    const x=S.x,pu=und(x),pf=fav(x),lv=S.level;
    if(lv)rays(C,G-150,'rgba(31,107,67,.08)',.2);street(0);ground();
    board('Underdog','Favourite',null,null,'pays $3.00','pays $1.40');
    const pop=1+max(0,.12-(T-S.xt))*1.2;
    at(244,Y0+236,.6,-.04,()=>gift(0,0,1,0));
    note('$'+x,476,Y0+236,.86*pop,.04);
    const near=abs(pf-pu);
    guy({x:YOU-22,look:1,mood:lv?'happy':'ok',jump:lv?hop(T-S.lt,26,8)*(T-S.lt<1.5?1:0):0,l:lv?[-110,-480]:null});
    guy({who:'bookie',x:BK+18,look:-1,mood:lv?'shock':near<60?'worry':'smug',sweat:lv||near<60,tilt:lv?.05:0});
    const tilt=lv?sin(T*2)*.006:cl((pf-pu)/230,-1,1)*.17,py=G-104;
    poly([[C,py+6],[C+48,G+2],[C-48,G+2]],lv?MINT:WHITE,9);
    X.save();X.translate(C,py);X.rotate(tilt);
    rr(-226,-12,452,24,12,lv?GRN:INK,0);
    for(const[sx,t,v]of[[-114,'Underdog',pu],[114,'Favourite',pf]]){X.save();X.translate(sx,-12);X.rotate(-tilt);
      rr(-105,-146,210,140,14,lv?MINT:WHITE,8);X.save();box(-101,-142,202,44,10);X.clip();X.fillStyle=TEAM[t].c;X.fillRect(-105,-146,210,48);X.restore();ln([[-101,-99],[101,-99]],5);
      txt('If '+t+' wins',0,-120,27,TEAM[t].t,{max:188});txt((v<0?'-$':'+$')+abs(v),0,-50,68,v<0?'#a3221a':lv?GRN:INK);X.restore()}
    X.restore();
    if(lv)burst('Level!',C,py-196,back((T-S.lt)/.3)*(1-ease((T-S.lt-1.3)/.3))*.5,-.08);
  },
  ready2(u){
    stadium();
    board('Underdog','Favourite',null,null,'pays $3.00','pays $1.40');slips2('')();
    guy({x:YOU,look:1,mood:'smug',talk:mouth('y')});
    guy({who:'bookie',x:BK,look:-1,mood:'worry',sweat:1,talk:mouth('b')});
  },
  match2(u){matchScene(u,'Underdog','Favourite',S.w2,slips2(''))},
  res2(u){
    const U=S.w2==='Underdog';stadium(u<1.6?1:0);
    board('Underdog','Favourite',U?2:1,U?1:2,null,null,'Full time');slips2('done')();
    guy({x:YOU,look:1,mood:'happy',talk:mouth('y'),jump:hop(u,30,8),l:[-120,-470],r:[120,-470]});
    const h=cl(u/.5),up=sin(h*PI)*150;
    guy({who:'bookie',x:BK,look:-1,mood:u<1.3?'shock':'angry',steam:u>1.3,talk:mouth('b'),hat:{y:-up,r:h<1?h*6.28:0},lean:u<1.3?14:-10,l:u>1.3?[-110,-470]:null,r:u>1.3?[110,-470]:null});
    burst('+$57',C,G-92,back((u-.5)/.3)*.72,.06,MINT,GRN,78);
  },
  end(u){
    rays(C+40,Y0+140,'rgba(242,194,48,.22)',.25);street(0);ground();confetti(u);
    const f=ease(u/.5);
    guy({who:'bookie',x:BK+24,look:-1,mood:'dizzy',rot:-1.42*f,nohat:f>.3,legs:f>.2?[[-40,-30],[60,-40]]:null,l:[-120,-470],r:[130,-450]});
    if(f>.3)at(mix(BK,250,f),G-14-sin(f*PI)*90,.62,mix(0,-2.6,f),hat);
    {const d=calm?0:sin(u*7);guy({x:YOU+16+d*10,look:d>0?1:-1,mood:'happy',jump:hop(u,44,7),tilt:d*.1,lean:d*14,l:[-120,-420-d*70],r:[120,-420+d*70]})}
    burst('+$47',C+40,Y0+140+sin(T*3)*8,back((u-.2)/.4)*1.12,-.07,YEL,INK,92);
    at(C+40,Y0+272,back((u-.5)/.3),0,()=>{rr(-150,-26,300,52,26,INK,0);txt('whoever wins',0,3,32,'#fff')});
  }
};
// Nothing is drawn while the picture is scrolled off the screen (the results page) or the tab is in the background.
let seen=true;
if(window.IntersectionObserver)new IntersectionObserver(es=>{seen=es[es.length-1].isIntersecting}).observe(cv);
function frame(ms){
  T=ms/1000;
  if(cw&&seen){
    X.setTransform(dpr*K,0,0,dpr*K,ox*dpr*K,0);X.lineCap='round';X.lineJoin='round';
    paper();if(shake>.3&&!calm){X.translate((random()-.5)*shake,(random()-.5)*shake);shake*=.86}const f=SCN[S.step];if(f)f(T-S.t0);sparks();
  }
  // the wallet counts up and down to its new amount
  if(S.shown!==S.wallet){const d=S.wallet-S.shown;S.shown+=abs(d)<2?d:d*.16;if(abs(S.wallet-S.shown)<1)S.shown=S.wallet;$('cash').textContent='$'+round(S.shown)}
  requestAnimationFrame(frame);
}

// ---------- the words and buttons under the picture ----------
const bk=t=>'<div class="say bk"><small>The bookie</small>'+t+'</div>';
const you=t=>'<div class="say you"><small>You</small>'+t+'</div>';
const tell=t=>'<p class="tell">'+t+'</p>';
const btn=(a,t,c)=>'<button type="button" class="cta '+(c||'')+'" data-a="'+a+'">'+t+'</button>';
const grow='<div class="grow"></div>';
const cls=t=>({Red:'',Black:'dark',Underdog:'gold',Favourite:'blue'})[t];
const plural=t=>t==='Red'||t==='Black'?t+' win.':'The '+t+' wins.';
const pick=a=>a[floor(random()*a.length)];
const PANEL={
  title:()=>'<h1>Beat the <em>bookie</em></h1>'+tell("He reckons you can't win. Play him with pretend money and find out. It takes about a minute.")+grow+btn('start','Play')+'<p class="fine">18+. Pretend money, real sums. Gambling Help: 1800 858 858.</p>',
  deal:()=>bk(S.choose?pick([
      "Oh no. Not you again. Fine. Deposit $100, get a <b>$100 bonus bet</b>.",
      "You're back? Same deal, sadly. Deposit $100, get a <b>$100 bonus bet</b>.",
      "Head office says I have to. Deposit $100 for a <b>$100 bonus bet</b>."])
    :pick([
      "G'day champ. Deposit $100 and I'll match it with a <b>$100 bonus bet</b>.",
      "Fresh face! Love it. Deposit $100 and I'll chuck in a <b>$100 bonus bet</b>.",
      "Welcome, champ. Deposit $100 and a <b>$100 bonus bet</b> is yours. My shout."]))
    +tell("A bonus bet is like a gift card. You can't cash it out, you can only bet with it.")+grow+btn('deposit','Deposit $100'),
  deal2:()=>bk(pick([
      "Lovely. Bet your $100 and the bonus is yours. Go on, <b>pick a winner</b>.",
      "Beautiful. Bet that $100 and the bonus unlocks. Now <b>pick a winner</b>, champ.",
      "Ta very much. Bet your $100 first, then the bonus is yours. <b>Pick a winner</b>."]))
    +tell('Red play Black. It\'s an even match, so both pay <b>$1.90</b> for every $1 you bet.')+grow+'<div class="two">'+btn('pick:Red','$100 on Red')+btn('pick:Black','$100 on Black','dark')+'</div>',
  pick2:()=>bk(pick([
      S.first+", eh? It's fifty-fifty, champ. I like my chances.",
      S.first+"? Bold. It's a coin toss, and I own the coin.",
      S.first+". Sure. Half my customers said that too."]))
    +you(pick([
      'Hmm. What if I put $100 on '+other(S.first)+" too, at a different bookie? Then whoever wins, I get paid.",
      'What if '+other(S.first)+' gets $100 too, at a different bookie? Then one of them has to pay me.',
      "I don't like coin tosses. $100 on "+other(S.first)+' too, at a different bookie.']))
    +grow+btn('cover','$100 on '+other(S.first)+' at another bookie',cls(other(S.first))),
  ready:()=>bk(pick([
      'Both teams? What are you playing at?',
      "Both teams? That's not how you're meant to do it.",
      "Hang on. You can't back both. Can you?"]))
    +tell('One of them has to win. Whoever it is pays you <b>$190</b>.')+grow+(S.choose?'<p class="tell"><b>You pick who wins:</b></p><div class="two">'+btn('kick1:Red','Red win')+btn('kick1:Black','Black win','dark')+'</div>':btn('kick1','Kick off')),
  match1:()=>'<p class="res">Red v Black</p><p class="tell" id="com">'+pick(["And they're away.","Kick off. The bookie's grinning.","Here we go. You don't care who wins."])+'</p>'+grow+'<button type="button" class="link" data-a="skip">Skip to full time</button>',
  res1:()=>'<p class="res">'+plural(S.w1)+'</p>'+tell('Your '+S.w1+' bet pays $100 x $1.90 = <b>$190</b>. '+other(S.w1)+' pays nothing. You put in $200, so that cost you <b class="neg">$10</b>. That $10 is the price of the bonus. Watch what it turns into.')
    +bk(pick(['Ha! Down ten bucks already.','Ha! Ten bucks gone. Easy game, this.','Ha! Ten bucks. Drinks are on you.']))+grow+btn('bonus','Hand over my bonus bet'),
  bonus:()=>bk(pick([
      "Fine. One $100 bonus bet. Don't spend it all at once.",
      "Here. $100 bonus bet. It'll be back in my till by full time.",
      "One $100 bonus bet. Go on, pick a winner this time, like a normal person."]))
    +tell('Same trick again. <b>His bonus goes on one team and your own cash goes on the other.</b>')+grow+btn('slide','Bet the bonus'),
  slide:()=>tell('His <b>$100 bonus</b> is on the Underdog. It pays winnings only, so $200 at $3.00. <b>Slide your own cash onto the Favourite until both sides match.</b>')
    +'<div class="amt" id="amt" aria-live="off"><span id="amt-t">Your cash on the Favourite</span><b id="amt-v">$50</b></div>'
    +'<input type="range" id="rng" min="0" max="250" step="1" value="50" aria-label="Your cash on the Favourite, in dollars">'
    +'<button type="button" class="cta" id="lock" data-a="lock" disabled>Slide to level it</button>'+'<button type="button" class="link" data-a="auto">Do it for me</button>',
  ready2:()=>bk(pick([
      "You've done this before, haven't you.",
      "I've seen this one. I didn't like how it ended.",
      "Pick whoever you like. See if I care. (I care.)"]))
    +tell('His $100 bonus is on the Underdog. Your $143 is on the Favourite.')+grow+'<p class="tell"><b>You pick who wins:</b></p><div class="two">'+btn('kick2:Underdog','Underdog','gold')+btn('kick2:Favourite','Favourite','blue')+'</div>',
  match2:()=>'<p class="res">Underdog v Favourite</p><p class="tell" id="com">'+pick(['Second match. Here we go.',"Second match. The bookie can't watch.",'Off again. Still no idea who you want to win.'])+'</p>'+grow+'<button type="button" class="link" data-a="skip">Skip to full time</button>',
  res2:()=>'<p class="res">'+plural(S.w2)+'</p>'+tell(S.w2==='Favourite'
      ?'Your $143 x $1.40 = <b>$200</b> back. Take off the $143 you put in and you keep <b class="pos">$57</b>. The bonus lost, and it wasn\'t your money.'
      :'His $100 bonus at $3.00 pays you <b>$200</b> (the winnings, not the $100 itself). Take off the $143 you lost on the Favourite and you keep <b class="pos">$57</b>.')
    +bk(pick(['You were on BOTH teams? AGAIN?!','BOTH teams?! Who taught you that?!','That was MY bonus! You used my own bonus!']))+grow+btn('end','Add it up')
};
const DOT={title:-1,deal:0,deal2:1,pick2:1,ready:1,match1:1,res1:1,bonus:2,slide:3,ready2:3,match2:3,res2:3,end:4};
function go(step){
  timers.forEach(clearTimeout);timers=[];fx=[];
  S.step=step;S.t0=T;
  cv.setAttribute('aria-label',{title:'You and a bookie in a top hat, facing off',slide:'A seesaw showing what you keep if each team wins',end:'You celebrating, plus $47, and the bookie flat on his back'}[step]||'You and the bookie at the match, with your bet slips');
  const d=DOT[step];[...$('dots').children].forEach((e,i)=>e.classList.toggle('on',i<=d));
  if(PANEL[step]){
    const lost=panel.contains(document.activeElement);panel.innerHTML=PANEL[step]();if(lost){const f=panel.querySelector('.cta:not([disabled]),#rng,[data-a]');if(f)try{f.focus({preventScroll:true})}catch(e){}}
    const hasB=panel.querySelector('.say.bk'),hasY=panel.querySelector('.say.you');
    talkB=hasB?[T+.1,T+1.5]:[0,0];talkY=hasY?[T+(hasB?1.7:.1),T+(hasB?3:1.4)]:[0,0];
  }
  if(step==='slide')slider();
}
function wallet(v){const w=$('wallet');w.classList.remove('up','down');w.classList.add(v>S.wallet?'up':'down');S.wallet=v;setTimeout(()=>w.classList.remove('up','down'),900)}
function say(t){const c=$('com');if(c)c.textContent=t}
function kick(n,a,b,win){
  snd('whistle');go('match'+n);
  const lose=win===a?b:a,the=t=>(n===2?'The ':'')+t,s=n===2?'s':'';
  after(MATCH*.3,()=>{say(pick([the(lose)+' score'+s+' first!',the(lose)+' score'+s+'! The bookie perks up.','Goal to '+the(lose).replace(/^T/,'t')+'. You shrug.']));snd('goal');shake=14});
  after(MATCH*.55,()=>{say(pick([the(win)+' hit'+s+' back. One all.','One all! '+the(win)+' level'+s+' it.',the(win)+' equalise'+s+'. You still don\'t mind.']));snd('goal');shake=14});
  after(MATCH*.85,()=>{say(pick([the(win)+' win'+s+' it at the death!',the(win)+' snatch'+(n===2?'es':'')+' it late! Not that it matters.','Late winner to '+the(win).replace(/^T/,'t')+'! The crowd goes off.']));snd('goal');shake=14});
  after(MATCH+.35,()=>full(n));
}
function full(n){
  if(S.step!=='match'+n)return;
  snd('whistle');
  shake=16;
  if(n===1){wallet(S.wallet+190);go('res1');after(.25,()=>{coins(S.w1==='Red'?262:458,Y0+284,10);snd('coin')});after(.7,()=>snd('boo'))}
  else{wallet(S.wallet+200);go('res2');after(.1,()=>snd('boing'));after(.3,()=>{coins(S.w2==='Underdog'?262:458,Y0+284,16);snd('coin')})}
}
function slider(){
  const r=$('rng'),lock=$('lock');S.x=50;S.level=false;S.xt=0;
  const set=(v,quietly)=>{
    v=+v;if(abs(v-STAKE)<=5)v=STAKE;
    if(v!==S.x){S.xt=T;if(!quietly)snd('tick')}
    S.x=v;r.value=v;r.style.setProperty('--p',(v/250*100)+'%');r.setAttribute('aria-valuetext','$'+v+(v===STAKE?', level, you keep about $57 either way':', keep $'+und(v)+' if the Underdog wins, $'+fav(v)+' if the Favourite wins'));
    const lv=v===STAKE;
    if(lv&&!S.level){S.lt=T;snd('ding')}
    S.level=lv;r.classList.toggle('ok',lv);$('amt').classList.toggle('ok',lv);
    $('amt-v').textContent='$'+v;
    $('amt-t').textContent=lv?"Level. You're up about $57 either way":v<STAKE?'Your cash on the Favourite':'Too much. Ease it back';
    lock.disabled=!lv;lock.textContent=lv?'Lock it in':'Slide to level it';
  };
  r.addEventListener('input',()=>set(r.value));
  S.auto=()=>{const from=S.x,t0=performance.now();(function step(now){if(S.step!=='slide'||!$('amt'))return;const p=cl((now-t0)/700);set(round(mix(from,STAKE,ease(p))),p<1);if(p<1&&S.step==='slide')requestAnimationFrame(step)})(t0)};
  set(50,true);
}
const ACT={
  start(){audio();snd('pop');go('deal')},
  deposit(){snd('coin');wallet(S.wallet-100);go('deal2')},
  pick(t){snd('pop');S.first=t;go('pick2')},
  cover(){snd('coin');wallet(S.wallet-100);go('ready')},
  kick1(t){S.w1=t||(random()<.5?'Red':'Black');kick(1,'Red','Black',S.w1)},
  skip(){timers.forEach(clearTimeout);timers=[];full(S.step==='match1'?1:2)},
  bonus(){snd('pop');go('bonus');after(1.2,()=>snd('coin'))},
  slide(){snd('pop');go('slide')},
  auto(){S.auto&&S.auto()},
  lock(){if(!S.level)return;snd('coin');wallet(S.wallet-STAKE);if(S.choose)go('ready2');else ACT.kick2()},
  kick2(t){S.w2=t||(random()<.68?'Favourite':'Underdog');kick(2,'Underdog','Favourite',S.w2)},
  end(){
    if(document.body.classList.contains('done'))return;
    S.games.push([S.w1,S.w2]);
    $('games').innerHTML=S.games.map((g,i)=>'<div><span>'+(S.games.length>1?'Game '+(i+1)+': ':'')+g[0]+' won, then the '+g[1]+'</span><b>+$47</b></div>').slice(-3).join('');$('pic').style.display='none';
    const again=S.games.length>1,same=again&&S.games.some((g,i)=>i<S.games.length-1&&g[0]===S.w1&&g[1]===S.w2);
    $('end-h').innerHTML=again&&!same?'Different winners. <em>Same $47.</em>':again?'Same again: <em>about $47</em>':'You beat him by <em>about $47</em>';
    $('luck').textContent=again?"You picked the winners yourself and still finished $47 ahead.":'Think that was luck? Play again and pick the winners yourself.';
    $('again').textContent=again?'Play again':'Play again, you pick who wins';
    document.body.classList.add('done');go('end');size();snd('win');reachedEnd();setTimeout(stick,600);after(.3,()=>coins(BK-200,G-60,14));
    window.scrollTo(0,0);
  }
};
panel.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b||b.disabled)return;const[a,arg]=b.dataset.a.split(':');ACT[a]&&ACT[a](arg)});
$('again').addEventListener('click',()=>{audio();snd('pop');S.choose=true;S.wallet=S.shown=400;$('cash').textContent='$400';document.body.classList.remove('done');$('stick').classList.remove('on');size();go('deal');window.scrollTo(0,0)});
$('mute').addEventListener('click',()=>{quiet=!quiet;$('mute').setAttribute('aria-pressed',quiet);try{sessionStorage.setItem('pl_quiet',quiet?'1':'')}catch(e){}if(!quiet){audio();snd('pop')}});
$('mute').setAttribute('aria-pressed',quiet);
// Send it to a mate: the phone's own share sheet where there is one, otherwise copy the link.
function toast(t){const e=$('toast');e.textContent=t;e.classList.add('on');setTimeout(()=>e.classList.remove('on'),2200)}
$('share').addEventListener('click',async()=>{
  const url='https://matchedbtracker.com/play/?src=shared-game',text='Reckon you can beat the bookie? Takes a minute.';
  const copy=()=>{try{navigator.clipboard.writeText(url).then(()=>toast('Link copied'),()=>toast('matchedbtracker.com/play'))}catch(e){toast('matchedbtracker.com/play')}};
  let file=null;
  try{if(window.PLShareCard){const b=await PLShareCard.blob({w1:S.w1,w2:S.w2,games:S.games});file=new File([b],'i-beat-the-bookie.png',{type:'image/png'});
    const im=$('pic-img');if(im.src)URL.revokeObjectURL(im.src);im.src=URL.createObjectURL(b);$('pic').style.display='block'}}catch(e){}
  try{
    if(file&&navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:'Beat the bookie',text:text+' '+url});return}
    if(navigator.share){await navigator.share({title:'Beat the bookie',text,url});return}
    copy();
  }catch(e){if(e&&e.name!=='AbortError')copy()}
});

// ---------- sign up for the free course without leaving the page (the same sign-up as /join/) ----------
const API='https://ncqdxovhzjvdoruoookj.supabase.co/functions/v1/free-signup',KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5jcWR4b3Zoemp2ZG9ydW9vb2tqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc2NzY4ODUsImV4cCI6MjEwMzI1Mjg4NX0.nNL_8zCFoYCZv1lrkFLY4jAF5k1mcx-1ji8_CJ94JWI';
const PREVIEW=!!window.PL_PREVIEW;
// site.js has already written where they came from into the /join/ link, so read it from there
function heard(){try{return new URL($('join').href,location.href).searchParams.get('src')||'play'}catch(e){return 'play'}}
const post=body=>fetch(API,{method:'POST',keepalive:true,headers:{'Content-Type':'application/json',apikey:KEY,Authorization:'Bearer '+KEY},body:JSON.stringify(body)});
let instant=false,seenEnd=false,typed=false,joined=false;
function letIn(){instant=true;$('how-long').textContent='We email you a link and you can start in about a minute.';$('done-h').innerHTML='Check your <em>email</em>';
  $('done-p').innerHTML='We just sent a link to <b class="sent-to"></b>. Tap it, choose a password, and you\'re in. The link works for one hour.'}
// Anonymous counts, the same ones the sign-up page sends: reached the sign-up form, and started typing. No name, email or ID.
function ping(event){if(PREVIEW||navigator.webdriver)return;try{post({event,source:heard(),page:'play'}).then(r=>r.json()).then(j=>{if(j&&j.instant)letIn()}).catch(()=>{})}catch(e){}}
function reachedEnd(){if(!seenEnd){seenEnd=true;ping('view')}}
$('f').addEventListener('input',()=>{if(!typed){typed=true;ping('start')}});
$('f').addEventListener('submit',async e=>{
  e.preventDefault();
  const body={name:$('name').value.trim(),email:$('email').value.trim(),heard:heard(),website:$('website').value,over18:$('over18').checked},err=$('err');err.textContent='';
  if(!body.name||!body.email){err.textContent='Pop in your name and email.';return}
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)){err.textContent='That email doesn\'t look right. Check it and try again.';return}
  if(!body.over18){err.textContent='Tick the box to say you\'re 18 or over.';return}
  if(PREVIEW){err.textContent='This is the private preview, so nothing was sent. On the live page this signs them up and sends the email.';return}
  $('btn').disabled=true;$('btn').textContent='Sending…';
  try{
    const r=await post(body),j=await r.json().catch(()=>({}));
    if(!r.ok||!j.ok)throw new Error(j.error||'Could not send. Try again.');
    if(j.instant)letIn();joined=true;
    document.querySelectorAll('.sent-to').forEach(x=>x.textContent=body.email);
    $('form-view').style.display='none';$('done-view').style.display='block';stick();try{$('done-view').focus({preventScroll:true})}catch(e){}
    $('signup').scrollIntoView({block:'start',behavior:calm?'auto':'smooth'});snd('win');
  }catch(ex){
    err.textContent=ex instanceof TypeError?'Could not send. Check your connection and try again.':ex.message;
    $('btn').disabled=false;$('btn').textContent='Send me the free course';
  }
});
// The button at the bottom shows on the results page whenever the sign-up box is off the screen.
$('stick-b').addEventListener('click',()=>{$('signup').scrollIntoView({block:'start',behavior:calm?'auto':'smooth'});setTimeout(()=>{try{$('name').focus({preventScroll:true})}catch(e){}},calm?0:450)});
let boxSeen=false;
function stick(){$('stick').classList.toggle('on',!boxSeen&&!joined&&document.body.classList.contains('done'))}
if(window.IntersectionObserver)new IntersectionObserver(es=>{boxSeen=es[0].isIntersecting;stick()},{threshold:.15}).observe($('signup'));

// ---------- start ----------
size();
if(window.ResizeObserver)new ResizeObserver(size).observe($('stage'));
addEventListener('resize',size);addEventListener('orientationchange',()=>setTimeout(size,200));
go('title');
requestAnimationFrame(frame);
})();
