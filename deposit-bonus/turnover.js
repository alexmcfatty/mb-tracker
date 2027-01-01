// What a deposit bonus really asks for. Runs on this page only.
(function(){
  const m=v=>(v<0?'-$':'$')+Math.abs(v).toLocaleString('en-AU',{minimumFractionDigits:2,maximumFractionDigits:2});
  // base: what has to be bet through: 'deposit', 'bonus' or 'both'. cost: share lost each time $1 is covered on both sides.
  function work({deposit,match,cap,times,base,cost}){
    const bonus=Math.min(deposit*match,cap>0?cap:Infinity);
    const turnover=times*(base==='both'?deposit+bonus:base==='deposit'?deposit:bonus);
    return{bonus,turnover,cost:turnover*cost,useful:cap>0?cap/match:null};
  }
  window.mbTurnover=work;
  const $=id=>document.getElementById(id);if(!$('tcalc'))return;
  function draw(){
    const v=id=>parseFloat($(id).value),d=v('dep'),pc=v('pct'),t=v('times');
    const ok=d>0&&pc>0&&t>=0;
    $('tout').style.display=ok?'':'none';$('tempty').style.display=ok?'none':'';if(!ok)return;
    const r=work({deposit:d,match:pc/100,cap:v('cap')||0,times:t,base:$('base').value,cost:.1});
    $('tb').textContent=m(r.bonus);$('tt').textContent=m(r.turnover);$('tc').textContent='about '+m(r.cost);
    $('tnote').textContent=r.useful&&d>r.useful+.004?`You only need to deposit ${m(r.useful)} to get the full bonus. The rest earns nothing extra.`:'';
  }
  ['dep','pct','cap','times','base'].forEach(i=>$(i).addEventListener('input',draw));draw();
})();
