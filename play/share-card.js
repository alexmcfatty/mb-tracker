// The picture people can share after they beat the bookie: 1080 x 1350, drawn in code in the same look as the game.
// window.PLShareCard.draw(canvas, {w1, w2, games}) draws it now; .blob({...}) waits for the fonts and gives back a PNG.
// The character drawing is a copy of the one in play.js, so this file works on its own.
(function(){
'use strict';
const INK='#16161a',RED='#d8352a',WHITE='#fffefa',PAPER='#f4f1ea',GRN='#1f6b43',MINT='#c3e4cb',YEL='#f2c230',BLUE='#1f5fbf',GOLD='#e0a11b';
const {sin,cos,abs,PI,min,max,floor}=Math;
const CW=1080,CH=1350;
let X=null,G=1010,T=.4;
function ln(p,w,c){X.beginPath();X.moveTo(p[0][0],p[0][1]);for(let i=1;i<p.length;i++)X.lineTo(p[i][0],p[i][1]);X.lineWidth=w;X.strokeStyle=c||INK;X.stroke()}
function qd(a,k,b,w,c){X.beginPath();X.moveTo(a[0],a[1]);X.quadraticCurveTo(k[0],k[1],b[0],b[1]);X.lineWidth=w;X.strokeStyle=c||INK;X.stroke()}
function oval(x,y,rx,ry,f,w,c){X.beginPath();X.ellipse(x,y,max(.1,rx),max(.1,ry),0,0,PI*2);if(f){X.fillStyle=f;X.fill()}if(w){X.lineWidth=w;X.strokeStyle=c||INK;X.stroke()}}
function box(x,y,w,h,r){X.beginPath();if(X.roundRect)X.roundRect(x,y,w,h,r);else{X.moveTo(x+r,y);X.arcTo(x+w,y,x+w,y+h,r);X.arcTo(x+w,y+h,x,y+h,r);X.arcTo(x,y+h,x,y,r);X.arcTo(x,y,x+w,y,r);X.closePath()}}
function rr(x,y,w,h,r,f,lw,c){box(x,y,w,h,r);if(f){X.fillStyle=f;X.fill()}if(lw){X.lineWidth=lw;X.strokeStyle=c||INK;X.stroke()}}
function poly(p,f,w){X.beginPath();X.moveTo(p[0][0],p[0][1]);for(let i=1;i<p.length;i++)X.lineTo(p[i][0],p[i][1]);X.closePath();if(f){X.fillStyle=f;X.fill()}if(w){X.lineWidth=w;X.strokeStyle=INK;X.stroke()}}
function txt(s,x,y,sz,c,o){o=o||{};X.font=(o.m?'800 ':'400 ')+sz+'px '+(o.m?'Manrope,system-ui,sans-serif':'Anton,Impact,"Arial Narrow",sans-serif');X.textAlign=o.al||'center';X.textBaseline='middle';X.fillStyle=c||INK;
  s=o.m?String(s):String(s).toUpperCase();if(o.max){const w=X.measureText(s).width;if(w>o.max){X.save();X.translate(x,y);X.scale(o.max/w,1);X.fillText(s,0,0);X.restore();return}}X.fillText(s,x,y)}
function at(x,y,sc,rot,fn){X.save();X.translate(x,y);if(rot)X.rotate(rot);X.scale(sc,sc);fn();X.restore()}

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
function hat(){X.beginPath();X.ellipse(0,0,112,16,0,0,PI*2);X.fillStyle=INK;X.fill();X.beginPath();X.moveTo(-64,-1);X.lineTo(-58,-92);X.quadraticCurveTo(-26,-108,0,-92);X.quadraticCurveTo(26,-108,58,-92);X.lineTo(64,-1);X.closePath();X.fill();X.fillStyle=RED;X.fillRect(-63,-32,126,18);X.fillStyle='rgba(255,255,255,.16)';X.fillRect(-46,-86,10,50)}
function burst(label,x,y,sc,rot,fill,tc,sz){if(sc<=0)return;at(x,y,sc,rot||0,()=>{const p=[];for(let i=0;i<24;i++){const a=i/24*PI*2,r=i%2?104:138;p.push([cos(a)*r*1.18,sin(a)*r*.8])}poly(p,fill||YEL,9);txt(label,0,4,sz||70,tc||INK,{max:210})})}

function rays(x,y,c){X.save();X.translate(x,y);X.rotate(.18);X.fillStyle=c;for(let i=0;i<12;i++){X.rotate(PI/6);X.beginPath();X.moveTo(0,0);X.lineTo(-150,-1700);X.lineTo(150,-1700);X.closePath();X.fill()}X.restore()}
function confetti(){const cs=[RED,YEL,GRN,BLUE,INK];for(let i=0;i<70;i++){const x=(i*211+37)%CW,y=300+((i*389)%700);if(y<470&&x<720)continue;at(x,y,1,i*1.7,()=>{X.fillStyle=cs[i%5];X.fillRect(-14,-7,28,14)})}}
function logo(x,y,sz){
  // the flask mark and the name, as on the site
  X.save();X.translate(x,y);const k=sz/72;rr(0,-sz/2,sz,sz,sz*.28,'#0b0d10');X.save();X.translate(sz*.09,-sz/2+sz*.09);X.scale(k*.82,k*.82);X.translate(-15,-14);
  X.lineJoin='round';X.lineCap='round';X.strokeStyle='#fff';X.lineWidth=7;X.stroke(new Path2D('M43 23V43L25.5 72Q23 77 29 77H71Q77 77 74.5 72L57 43V23'));X.stroke(new Path2D('M36.5 23H63.5'));
  X.strokeStyle='#0b0d10';X.lineWidth=12;X.stroke(new Path2D('M56 58.5L72 40.3'));X.strokeStyle='#ff4a3d';X.lineWidth=6;X.stroke(new Path2D('M37.5 65.5L43 60L49 66.5L74 38'));X.fillStyle='#ff4a3d';X.fill(new Path2D('M64 36L82 29L78 48Z'));X.restore();
  X.font='800 '+sz*.78+'px Manrope,system-ui,sans-serif';X.textAlign='left';X.textBaseline='middle';X.fillStyle=INK;const a='Profit';X.fillText(a,sz*1.3,2);const w=X.measureText(a).width;X.fillStyle='#ff4a3d';X.fillText('Lab',sz*1.3+w,2);X.restore();
}
const nice=t=>t==='Underdog'||t==='Favourite'?'the '+t:t;
function draw(canvas,o){
  o=o||{};const w1=o.w1||'Red',w2=o.w2||'Favourite',n=(o.games&&o.games.length)||1;
  canvas.width=CW;canvas.height=CH;X=canvas.getContext('2d');X.setTransform(1,0,0,1,0,0);X.lineCap='round';X.lineJoin='round';
  X.fillStyle=PAPER;X.fillRect(0,0,CW,CH);
  rays(640,640,'rgba(242,194,48,.26)');
  X.fillStyle='rgba(60,50,30,.05)';for(let i=0;i<260;i++)X.fillRect((i*397)%CW,(i*733)%CH,4,4);
  // a faint street behind
  for(const[x,w,h]of[[-20,170,430],[150,130,560],[330,150,360],[790,140,520],[930,170,400]]){X.fillStyle='#e6dfd1';X.fillRect(x,G-h,w,h);X.fillStyle='#d3cbba';for(let r=0;r<floor(h/84)-1;r++)for(let c=0;c<floor(w/56);c++)X.fillRect(x+20+c*54,G-h+30+r*82,26,38)}
  confetti();
  logo(64,92,64);
  txt('I beat',64,236,150,INK,{al:'left'});txt('the bookie',64,392,150,RED,{al:'left'});
  ln([[40,G+8],[360,G+4],[720,G+9],[1040,G+4]],14);
  // the bookie, flat on his back with his hat off
  person({who:'bookie',x:1000,s:1.02,jump:104,look:-1,mood:'dizzy',rot:-1.42,nohat:1,legs:[[-40,-30],[60,-40]],l:[-120,-470],r:[130,-450]});
  at(395,G-46,.9,-2.75,hat);
  for(let i=0;i<3;i++){const a=i*2.1+.4;at(600+cos(a)*80,G-330+sin(a)*26,.6+i*.1,a,()=>{const p=[];for(let k=0;k<10;k++){const q=k/10*PI*2,r=k%2?14:32;p.push([cos(q)*r,sin(q)*r])}poly(p,YEL,6)})}
  // you, mid jump
  person({x:200,s:.84,look:1,mood:'happy',jump:56,l:[-120,-480],r:[120,-480]});
  // the number
  burst('+$47',740,566,1.3,-.07,YEL,INK,92);
  at(740,706,.86,-.03,()=>{rr(-190,-36,380,72,36,INK);txt('whoever won',0,4,44,'#fff')});
  // what happened, and where to play
  at(CW/2,1100,1,0,()=>{rr(-476,-52,952,104,22,WHITE,8);txt((n>1?'Game '+n+': ':'')+w1+' won, then '+nice(w2),0,4,54,INK,{max:900})});
  txt('Pretend money, real sums. It took about a minute.',CW/2,1186,30,'#55514a',{m:1});
  X.fillStyle=INK;X.fillRect(0,1222,CW,CH-1222);
  txt('Play it:',64,1272,46,'#fff',{al:'left'});X.font='400 46px Anton,Impact,sans-serif';const pw=X.measureText('PLAY IT: ').width;
  txt('matchedbtracker.com/play',64+pw+6,1272,46,'#ff6a5e',{al:'left'});
  txt('18+. Profit is not guaranteed. Gambling Help: 1800 858 858.',64,1322,22,'#d9d5cc',{m:1,al:'left'});
  return canvas;
}
// Waits for the two fonts (they are already on the game page), then draws and hands back a PNG.
function fonts(){try{return Promise.all([document.fonts.load('400 100px Anton'),document.fonts.load('800 30px Manrope'),document.fonts.ready]).catch(()=>{})}catch(e){return Promise.resolve()}}
function blob(o){return fonts().then(()=>new Promise((ok,no)=>{const c=draw(document.createElement('canvas'),o);c.toBlob(b=>b?ok(b):no(new Error('no picture')),'image/png')}))}
window.PLShareCard={draw,blob,fonts,width:CW,height:CH};
})();
