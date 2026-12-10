import {EARTH,energy,energyRatio,travel,stationDistance,locate,layers,ray,observedShadow} from "./science.js";
import {svg,node,number,button,field,figure,axes,plotPath,lines} from "./ui.js";

const teal="#86e1d8",amber="#e8b27e",pale="#cbdbe8";
export function energyExperiment({controls,visuals,report}){
  const {chart,caption}=figure(visuals,"Estimated radiated energy versus moment magnitude",640,330,"energy-chart");
  let a=5,b=7,mode="log";
  const scientific=v=>v.toExponential(2);
  function render(){
    chart.replaceChildren();
    const logarithmic=mode==="log", max=logarithmic?19:energy(9);
    const measure=m=>logarithmic?Math.log10(energy(m)):energy(m);
    const yTicks=logarithmic?[5,8,11,14,17,19].map(v=>[v,"10^"+v]):lines(4,max).map(v=>[v,v?scientific(v):"0"]);
    const {x,y,bottom}=axes(chart,{xMax:9,yMin:logarithmic?5:0,yMax:max,xTicks:[0,1,2,3,4,5,6,7,8,9],yTicks,
      xLabel:"Moment magnitude (Mw)",yLabel:"Radiated energy (J)"});
    chart.append(svg("path",{d:plotPath(lines(90,9).map(m=>[x(m),y(measure(m))])),stroke:teal,"stroke-width":2.2,fill:"none"}));
    for(const [tag,m,color,shift] of [["A",a,teal,-11],["B",b,amber,10]]){
      chart.append(svg("path",{d:`M${x(m)},${bottom}V${y(measure(m))}`,stroke:color,"stroke-dasharray":"4 4"}),
        svg("circle",{cx:x(m),cy:y(measure(m)),r:6,fill:color}),
        svg("text",{x:x(m)+shift,y:y(measure(m))-10,"text-anchor":"middle"},tag));
    }
    caption.textContent=logarithmic?"Equal vertical steps represent powers of ten. Switch to linear joules to see how larger earthquakes dominate the scale.":"On the linear scale, most of the curve lies near zero relative to the energy of the largest magnitudes shown.";
    report("Mw "+a+" ≈ "+scientific(energy(a))+" J · Mw "+b+" ≈ "+scientific(energy(b))+" J",
      "Energy of B ÷ A ≈ "+(energyRatio(a,b)>=.001&&energyRatio(a,b)<100000?number(energyRatio(a,b),3):scientific(energyRatio(a,b)))+"×.");
  }
  field(controls,"Magnitude A (Mw)",{id:"mag-a",min:0,max:9,step:.1,value:a},v=>{a=+v;render();});
  field(controls,"Magnitude B (Mw)",{id:"mag-b",min:0,max:9,step:.1,value:b},v=>{b=+v;render();});
  field(controls,"Energy axis",{id:"energy-axis",value:mode,options:[["log","Logarithmic"],["linear","Linear"]]},v=>{mode=v;render();});
  render();
}

export function waveExperiment({controls,visuals,report}){
  let distance=120,vp=6,vs=3.5,elapsed=0,animation,last;
  const {chart,caption}=figure(visuals,"Two wavefronts and particle motion in a solid",640,270,"wave-chart");
  caption.textContent="The vertical receiver line is at the selected distance. Dots illustrate local particle motion and the dashed line tracks each wavefront.";
  const actions=node("div",undefined,{class:"sim-actions"});
  const play=button("Play",()=>{if(animation){pause();return;}const t=travel(distance,vp,vs);if(!t)return;
    if(elapsed>=t.s*1.12)elapsed=0;
    play.textContent="Pause";last=undefined;animation=requestAnimationFrame(tick);},{id:"play"});
  const scrub=node("input",undefined,{type:"range",id:"elapsed","aria-label":"Elapsed time in seconds",min:"0",step:".05"});
  const timer=node("output",undefined,{for:"elapsed"});
  actions.append(play,button("Reset",()=>{pause();elapsed=0;render();}),scrub,timer);visuals.append(actions);
  function pause(){if(animation)cancelAnimationFrame(animation);animation=0;play.textContent="Play";}
  function tick(now){
    const solution=travel(distance,vp,vs);
    if(last!==undefined)elapsed=Math.min(solution.s*1.12,elapsed+(now-last)*solution.s/6500);
    last=now;render(false);
    if(elapsed>=solution.s*1.12)pause();else animation=requestAnimationFrame(tick);
  }
  function render(updateReport=true){
    const solution=travel(distance,vp,vs);
    chart.replaceChildren();
    play.disabled=scrub.disabled=!solution;
    if(!solution){timer.textContent="";report("Choose a P-wave speed greater than the S-wave speed.");return;}
    scrub.max=solution.s*1.12;scrub.value=elapsed;timer.textContent=number(elapsed,1)+" s";
    const x=km=>65+km/distance*490;
    for(const [phase,v,y,color] of [["P",vp,86,teal],["S",vs,190,amber]]){
      chart.append(svg("text",{x:19,y:y-32},phase+(phase==="P"?" · compression":" · shear")),
        svg("path",{d:`M65,${y}H555`,class:"axis"}));
      for(const km of lines(34,distance)){
        const age=elapsed-km/v;
        const motion=age>=0?Math.sin(age*1.8)*Math.exp(-age/6)*11:0;
        chart.append(svg("circle",{cx:x(km)+(phase==="P"?motion:0),cy:y+(phase==="S"?motion:0),r:3.9,fill:color}));
      }
      if(elapsed*v<=distance){
        const front=x(elapsed*v);
        chart.append(svg("path",{d:`M${front},${y-23}V${y+23}`,stroke:color,"stroke-dasharray":"4 4","stroke-width":2}));
      }
    }
    chart.append(svg("path",{d:"M555,52V220",stroke:pale,"stroke-width":1.5}),
      svg("text",{x:65,y:245,"text-anchor":"middle"},"Source"),
      svg("text",{x:555,y:245,"text-anchor":"middle"},number(distance)+" km"));
    if(updateReport)report("P arrival "+number(solution.p)+" s · S arrival "+number(solution.s)+" s",
      "S − P lag "+number(solution.lag)+" s. Playback compresses simulated time.");
  }
  scrub.oninput=()=>{pause();elapsed=+scrub.value;render(false);};
  for(const [id,label,min,max,step,value,update] of [
    ["wave-distance","Distance (km)",10,500,5,distance,v=>distance=v],
    ["vp","P velocity (km/s)",2,12,.1,vp,v=>vp=v],
    ["vs","S velocity (km/s)",1,8,.1,vs,v=>vs=v],
  ])field(controls,label,{id,min,max,step,value},v=>{pause();elapsed=0;update(+v);render();});
  render();return pause;
}

export function stationExperiment({controls,visuals,report}){
  const target={x:146,y:112};
  const initial=[{x:42,y:42},{x:254,y:60},{x:87,y:203}];
  const stations=initial.map(point=>({...point}));
  const colors=[teal,amber,"#b5a9f1"];
  let index=0,noise=0,reveal=false,modelVp=6;
  const {chart,caption}=figure(visuals,"Station circles on a local kilometer grid",480,385,"station-map");
  chart.setAttribute("role","group");
  caption.textContent="Choose a station, then click the grid or enter east and north coordinates. The white diamond is the estimated epicenter.";
  const x=km=>48+km*1.3,y=km=>339-km*1.3;
  field(controls,"Station to move",{id:"station",value:"0",options:[["0","Station A"],["1","Station B"],["2","Station C"]]},
    value=>{index=+value;sync();render();});
  const coordinates=node("div",undefined,{class:"station-inputs"});controls.append(coordinates);
  const east=field(coordinates,"East (km)",{id:"station-x",type:"number",min:0,max:310,step:1,value:42},(v,input)=>{
    if(v===""||!input.checkValidity()){sync();return;}stations[index].x=+v;render();
  });
  const north=field(coordinates,"North (km)",{id:"station-y",type:"number",min:0,max:240,step:1,value:42},(v,input)=>{
    if(v===""||!input.checkValidity()){sync();return;}stations[index].y=+v;render();
  });
  function sync(){east.value=stations[index].x;north.value=stations[index].y;}
  field(controls,"Simulated timing error (s)",{id:"timing-error",min:0,max:6,step:.25,value:0},v=>{noise=+v;render();});
  field(controls,"Assumed P velocity (km/s)",{id:"station-vp",min:4,max:9,step:.1,value:6},v=>{modelVp=+v;render();});
  const key=button("Reveal simulated source",()=>{reveal=!reveal;key.setAttribute("aria-pressed",String(reveal));render();},
    {id:"reveal","aria-pressed":"false"});
  controls.append(key);
  const table=node("table",undefined,{class:"station-table"});visuals.append(table);
  chart.addEventListener("click",event=>{
    const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(chart.getScreenCTM().inverse());
    const px=Math.round((point.x-48)/1.3),py=Math.round((339-point.y)/1.3);
    if(px<0||px>310||py<0||py>240)return;
    stations[index]={x:px,y:py};sync();render();
  });
  function render(){
    chart.replaceChildren();
    const clip=svg("clipPath",{id:"station-extent"});
    clip.append(svg("rect",{x:x(0),y:y(240),width:310*1.3,height:240*1.3}));
    chart.append(clip);
    for(const km of [0,50,100,150,200,250,300]){
      chart.append(svg("path",{d:`M${x(km)},${y(0)}V${y(240)}`,class:"gridline"}),
        svg("text",{x:x(km),y:358,"text-anchor":"middle"},km));
    }
    for(const km of [0,50,100,150,200]){
      chart.append(svg("path",{d:`M${x(0)},${y(km)}H${x(310)}`,class:"gridline"}),
        svg("text",{x:40,y:y(km)+3,"text-anchor":"end"},km));
    }
    chart.append(svg("text",{x:250,y:380,"text-anchor":"middle"},"East (km)"),
      svg("text",{transform:"translate(13 173) rotate(-90)","text-anchor":"middle"},"North (km)"));
    const group=svg("g",{"clip-path":"url(#station-extent)"});
    const measured=stations.map((station,i)=>{
      const lag=Math.max(0,travel(Math.hypot(station.x-target.x,station.y-target.y),6,3.5).lag+noise*[1,-.8,.45][i]);
      const distance=stationDistance(lag,modelVp,3.5);
      group.append(svg("circle",{cx:x(station.x),cy:y(station.y),r:distance*1.3,stroke:colors[i],
        "stroke-width":i===index?2.4:1.3,"stroke-dasharray":i===index?"none":"5 3",fill:"none"}));
      return {...station,distance,lag};
    });
    for(const [i,s] of stations.entries())group.append(svg("circle",{cx:x(s.x),cy:y(s.y),r:5,fill:colors[i]}),
      svg("text",{x:x(s.x)+8,y:y(s.y)-6,style:"fill:"+colors[i]},"ABC"[i]));
    const result=locate(measured);
    if(result)group.append(svg("rect",{x:x(result.x)-4,y:y(result.y)-4,width:8,height:8,fill:"#fff",
      transform:`rotate(45 ${x(result.x)} ${y(result.y)})`}));
    if(reveal)group.append(svg("circle",{cx:x(target.x),cy:y(target.y),r:9,fill:"none",stroke:"#fff","stroke-width":2}));
    chart.append(group);
    const tr=node("tr"),thead=node("thead"),tbody=node("tbody");
    for(const title of ["Station","S − P (s)","Inferred distance (km)"])tr.append(node("th",title,{scope:"col"}));
    thead.append(tr);
    for(const [i,s] of measured.entries()){
      const row=node("tr");row.append(node("th","ABC"[i],{scope:"row"}),node("td",number(s.lag)),node("td",number(s.distance)));tbody.append(row);
    }
    table.replaceChildren(thead,tbody);
    report(result?"Estimated epicenter "+number(result.x,1)+" km E, "+number(result.y,1)+" km N · RMS circle residual "+number(result.rms)+" km.":
      "Station geometry is degenerate. Use three separated stations that do not lie on a line.",
      reveal&&result?"Distance from the simulated source "+number(Math.hypot(target.x-result.x,target.y-result.y))+" km.":null);
  }
  render();
}

export function interiorExperiment({controls,visuals,report}){
  let phase="p",takeoff=18,receiver=120;
  const {chart,caption}=figure(visuals,"Idealized Earth cross-section and seismic ray",520,440,"interior-chart");
  caption.textContent="Dashed ray · constant-velocity spherical shells. Thick surface arc · approximate observed shadow zone for the selected phase. Hollow surface marker · chosen receiver.";
  field(controls,"Wave phase",{id:"phase",value:phase,options:[["p","P · compressional"],["s","S · shear"]]},v=>{phase=v;render();});
  field(controls,"Takeoff angle from downward vertical (°)",{id:"takeoff",min:0,max:75,step:.5,value:takeoff},v=>{takeoff=+v;render();});
  field(controls,"Receiver distance from source (°)",{id:"receiver",min:0,max:180,step:1,value:receiver},v=>{receiver=+v;render();});
  function render(){
    chart.replaceChildren();
    const model=ray(phase,takeoff),color=phase==="p"?teal:"#d8b6fc";
    const pt=(r,a)=>[248+174*r/EARTH*Math.sin(a),207-174*r/EARTH*Math.cos(a)];
    for(const layer of layers)chart.append(svg("circle",{cx:248,cy:207,r:174*layer.outer/EARTH,fill:layer.color,"fill-opacity":.8,stroke:"#122034"}));
    const [start,end]=phase==="p"?[103,142]:[103,180];
    const radians=degrees=>degrees*Math.PI/180;
    for(const sign of [-1,1]){
      const points=lines(60,end,start).map(angle=>pt(EARTH,radians(angle*sign)));
      chart.append(svg("path",{d:plotPath(points),stroke:"#7e9fba","stroke-width":9,fill:"none"}));
    }
    chart.append(svg("path",{d:plotPath(model.points.map(p=>pt(p.r,p.angle))),fill:"none",stroke:"#162438","stroke-width":5}),
      svg("path",{d:plotPath(model.points.map(p=>pt(p.r,p.angle))),fill:"none",stroke:color,"stroke-width":2.7,"stroke-dasharray":"6 3"}));
    const [rx,ry]=pt(EARTH,radians(receiver));
    chart.append(svg("circle",{cx:rx,cy:ry,r:7,stroke:"#fff","stroke-width":2,fill:"#122235"}),
      svg("circle",{cx:248,cy:33,r:5.5,fill:"#fff"}),
      svg("text",{x:248,y:19,"text-anchor":"middle"},"Surface source"));
    for(const [i,l] of layers.entries()){
      const offset=28+i*126;
      chart.append(svg("rect",{x:offset-10,y:409,width:8,height:9,fill:l.color}),
        svg("text",{x:offset+3,y:418},l.name));
    }
    const shadow=observedShadow(receiver)[phase];
    report("Modeled ray exits "+number(model.receiver,1)+"° from source · deepest layer "+model.deepest+".",
      (model.stop==="turns within model"?"":model.stop+". ")+
      "The chosen receiver at "+receiver+"° is "+(shadow?"inside":"outside")+" the approximate observed "+phase.toUpperCase()+" shadow zone.");
  }
  render();
}
