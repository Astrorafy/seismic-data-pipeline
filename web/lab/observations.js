import {showFreshness} from "../freshness.js";
import {prepareCatalog,partialDays,regions} from "../analysis/model.js";
import {DAY,distanceKm,daily,fitOmori,magnitudeBins,gutenbergRichter} from "./science.js";
import {svg,node,number,field,figure,axes,plotPath,lines} from "./ui.js";

const teal="#86e1d8", amber="#ead295";
const fetches=new Map();
function json(path){
  if(!fetches.has(path))fetches.set(path,fetch(path,{signal:AbortSignal.timeout(12000)}).then(response=>{
    if(!response.ok)throw new Error("Could not load "+path);
    return response.json();
  }).catch(error=>{fetches.delete(path);throw error;}));
  return fetches.get(path);
}
const pointColor=depth=>depth<70?"#F0E7CE":depth<300?"#B3C96B":"#B7794B";

export function aftershockExperiment({controls,visuals,report,method}){
  let data,caseName="ridgecrest",min=3,radius=60,days=30,skip=1,version=0;
  const wrap=node("div",undefined,{class:"figure-grid"});visuals.append(wrap);
  const time=figure(wrap,"Daily catalog counts and retrospective Omori curve",640,330,"aftershock-time");
  const mag=figure(wrap,"Magnitude distribution of catalog events",640,330,"aftershock-mag");
  const space=figure(wrap,"Aftershock locations relative to the mainshock",480,440,"aftershock-space");
  const list=node("div");wrap.append(list);
  const refs=node("div");method.append(refs);
  field(controls,"Historical sequence",{id:"sequence",value:caseName,
    options:[["ridgecrest","Ridgecrest · July 2019"],["anchorage","Anchorage · November 2018"]]},v=>{caseName=v;load();});
  field(controls,"Minimum catalog magnitude",{id:"aftershock-min",min:2.5,max:5,step:.1,value:min},v=>{min=+v;render();});
  field(controls,"Epicentral radius (km)",{id:"aftershock-radius",min:10,max:100,step:5,value:radius},v=>{radius=+v;render();});
  field(controls,"Window after mainshock (days)",{id:"aftershock-days",min:7,max:30,step:1,value:days},v=>{days=+v;render();});
  field(controls,"Exclude initial days from fit",{id:"aftershock-skip",min:0,max:7,step:1,value:skip},v=>{skip=+v;render();});
  async function load(){
    const token=++version;data=null;
    for(const {chart,caption} of [time,mag,space]){chart.replaceChildren();caption.textContent="";}
    list.replaceChildren();refs.replaceChildren();report("Loading historical ComCat observations…");
    try{
      const result=await json("data/"+caseName+".json");
      if(token!==version)return;
      data=result;render();
    }catch{if(token===version)report("Historical windows are unavailable. Generate them with python lab_export.py.");}
  }
  function render(){
    if(!data)return;
    const main=data.main;
    const events=data.events.filter(e=>e.mag>=min&&e.time-main.time<days*DAY&&distanceKm(main,e)<=radius);
    const counts=daily(events,main.time,days);
    const fit=fitOmori(counts,skip);
    const timeMax=Math.max(4,...counts,...fit?.predicted??[]);
    const maxCount=Math.ceil(timeMax/4)*4;
    time.chart.replaceChildren();
    const t=axes(time.chart,{xMax:days,yMax:maxCount,xTicks:lines(days<=10?days:5,days),yTicks:lines(4,maxCount),
      xLabel:"Days since mainshock",yLabel:"Earthquakes per day"});
    if(skip)time.chart.append(svg("rect",{x:t.x(0),y:t.top,width:t.x(Math.min(skip,days))-t.x(0),
      height:t.bottom-t.top,fill:"#d2aa71","fill-opacity":.13}));
    for(const [i,count] of counts.entries()){
      const bar=svg("rect",{x:t.x(i)+1,y:t.y(count),width:Math.max(1,t.x(i+1)-t.x(i)-2),height:t.bottom-t.y(count),fill:teal,"fill-opacity":.76});
      bar.append(svg("title",{},"Day "+i+"–"+(i+1)+" · "+count+" events"));time.chart.append(bar);
    }
    if(fit)time.chart.append(svg("path",{d:plotPath(fit.predicted.map((n,i)=>[t.x(i+skip+.5),t.y(n)])),class:"model"}));
    time.caption.textContent="Teal bars are 24-hour intervals anchored to the mainshock origin time. Shading marks days excluded from the fit. The dashed line shows fitted in-window daily totals.";
    const bins=magnitudeBins(events.map(e=>e.mag));
    mag.chart.replaceChildren();
    const lo=bins[0]?.m??min,hi=bins.at(-1)?.m??lo;
    const peak=Math.ceil(Math.max(4,...bins.map(b=>b.count))/4)*4;
    const m=axes(mag.chart,{xMin:lo-.05,xMax:hi+.05,yMax:peak,xTicks:hi===lo?[lo]:lines(4,hi,lo).map(v=>[v,number(v,1)]),
      yTicks:lines(4,peak),xLabel:"Preferred magnitude (0.1 bins)",yLabel:"Earthquakes per bin"});
    for(const bin of bins)mag.chart.append(svg("rect",{x:m.x(bin.m-.05)+1,y:m.y(bin.count),
      width:Math.max(1,m.x(bin.m+.05)-m.x(bin.m-.05)-2),height:m.bottom-m.y(bin.count),fill:teal}));
    mag.caption.textContent="Preferred magnitudes may mix methods. Counts reflect the selected window and catalog detection.";
    space.chart.replaceChildren();
    space.chart.setAttribute("role","group");
    const x=km=>244+km*163/radius,y=km=>205-km*163/radius;
    for(const fraction of [.5,1]){
      space.chart.append(svg("circle",{cx:x(0),cy:y(0),r:fraction*163,class:"gridline"}),
        svg("text",{x:x(0)+5,y:y(radius*fraction)+14},number(radius*fraction)+" km"));
    }
    space.chart.append(svg("path",{d:`M${x(-radius)},${y(0)}H${x(radius)} M${x(0)},${y(-radius)}V${y(radius)}`,class:"axis"}),
      svg("text",{x:245,y:23,"text-anchor":"middle"},"N"),svg("text",{x:424,y:209},"E"));
    const show=event=>{
      const official=node("a","Official USGS observation ↗",{href:"https://earthquake.usgs.gov/earthquakes/eventpage/"+encodeURIComponent(event.id)});
      details.replaceChildren(node("p",event.title),node("p",new Date(event.time).toISOString()+" · depth "+number(event.depth)+" km"),official);
    };
    for(const e of events){
      const north=(e.lat-main.lat)*Math.PI/180,east=((e.lon-main.lon+540)%360-180)*Math.cos(main.lat*Math.PI/180)*Math.PI/180;
      const d=distanceKm(main,e),bearing=Math.atan2(east,north);
      const mark=svg("circle",{cx:x(Math.sin(bearing)*d),cy:y(Math.cos(bearing)*d),r:Math.min(5,1+e.mag*.5),
        fill:pointColor(e.depth),"fill-opacity":.62,class:"chart-event"});
      mark.append(svg("title",{},e.title));mark.addEventListener("click",()=>show(e));space.chart.append(mark);
    }
    const cross=svg("path",{d:"M235 205H253M244 196V214",stroke:"#fff","stroke-width":2.2,"pointer-events":"none"});
    space.chart.append(cross);
    space.caption.textContent="Mainshock at center. Distance is great-circle; local bearing is approximated. Dot size encodes magnitude. Depth uses limestone <70 km, olivine 70–<300 km, copper ≥300 km.";
    list.replaceChildren(node("h3","Inspect a catalog event"));
    const details=node("div",undefined,{class:"event-detail"});list.append(details);
    const ordered=[...events].sort((a,b)=>b.mag-a.mag);
    if(ordered.length){
      const sample=ordered.slice(0,40);
      field(list,"Strongest events in this window",{id:"sequence-event",value:sample[0].id,
        options:sample.map(e=>[e.id,e.title])},id=>show(sample.find(e=>e.id===id)));
      show(sample[0]);
    }else details.append(node("p","No events in the selected window."));
    refs.replaceChildren(node("a","Mainshock source ↗",{href:data.originSource}),node("a","ComCat sequence query ↗",{href:data.source}));
    const estimate=!fit?"The fit needs at least 30 events, seven fitted days and events on three of those days.":
      "Retrospective Omori fit · p = "+number(fit.p)+" · K = "+number(fit.k)+" · c = "+fit.c+
      " days · "+number(fit.total,0)+" fitted events."+ (fit.boundary?" The estimate hits the search boundary.":"");
    report(main.title+" · "+number(events.length,0)+" nearby catalog events in "+days+" days.",
      estimate+" Nearby events may include background seismicity. This fit describes the selected period.");
  }
  load();return ()=>{version++;};
}

export function frequencyExperiment({controls,visuals,report,method}){
  let alive=true;
  const {chart,caption}=figure(visuals,"Cumulative magnitude-frequency distribution",640,330,"gr-chart");
  report("Loading the USGS analytical catalog…");
  json("../analysis/catalog.json").then(prepareCatalog).then(catalog=>{
    if(!alive)return;
    let from=catalog.start,to=catalog.end,region="",type="",mc=3,depth=800;
    const counts=new Map();
    for(const e of catalog.events)if(e.magnitude_type)counts.set(e.magnitude_type,(counts.get(e.magnitude_type)??0)+1);
    const methods=[...counts.keys()].sort((a,b)=>counts.get(b)-counts.get(a));
    type=methods[0]??"";
    const badge=node("p",undefined,{class:"section-note"});
    showFreshness(badge,catalog.endTime);
    method.append(badge);
    const row=method.appendChild(node("p","Catalog window "+catalog.start+" to "+catalog.end+" UTC.",{class:"section-note"}));
    row.id="gr-coverage";
    const change=(key,v)=>{if(key==="from")from=v;if(key==="to")to=v;render();};
    field(controls,"From (UTC)",{id:"gr-from",type:"date",min:catalog.start,max:catalog.end,value:from},v=>change("from",v));
    field(controls,"Through (UTC)",{id:"gr-to",type:"date",min:catalog.start,max:catalog.end,value:to},v=>change("to",v));
    field(controls,"Geographic sector",{id:"gr-region",value:region,options:[["","All sectors"],...Object.entries(regions)]},v=>{region=v;render();});
    field(controls,"Magnitude method",{id:"gr-type",value:type,options:[...methods.map(m=>[m,m]),["","All · counts only"]]},v=>{type=v;render();});
    field(controls,"Maximum depth (km)",{id:"gr-depth",min:25,max:800,step:25,value:depth},v=>{depth=+v;render();});
    field(controls,"Assumed completeness Mc",{id:"mc",min:2.5,max:7,step:.1,value:mc},v=>{mc=+v;render();});
    function render(){
      chart.replaceChildren();
      if(!from||!to||from>to||from<catalog.start||to>catalog.end){
        report("Choose an ordered date window inside the catalog coverage.");return;
      }
      const events=catalog.events.filter(e=>e.day>=from&&e.day<=to&&(!region||e.region===region)&&
        (!type||e.magnitude_type===type)&&Number.isFinite(e.depth_km)&&e.depth_km<=depth);
      const bins=magnitudeBins(events.map(e=>e.magnitude));
      const partial=partialDays(catalog,from,to);
      const {n,fit}=gutenbergRichter(bins,mc);
      if(!bins.length){caption.textContent="";report("No eligible observations in the selected window.");return;}
      const lo=Math.min(bins[0].m,mc),hi=Math.max(bins.at(-1).m,mc);
      const yMax=Math.max(1,Math.ceil(Math.log10(bins[0].cumulative)));
      const axis=axes(chart,{xMin:lo-.12,xMax:hi+.12,yMax,xTicks:hi===lo?[lo]:lines(5,hi,lo).map(v=>[v,number(v,1)]),
        yTicks:Array.from({length:yMax+1},(_,i)=>[i,number(10**i,0)]),
        xLabel:"Preferred magnitude (rounded to 0.1)",yLabel:"Cumulative count N(≥ M), log scale"});
      chart.append(svg("path",{d:`M${axis.x(mc)},${axis.top}V${axis.bottom}`,stroke:amber,"stroke-dasharray":"3 3"}));
      const points=bins.map(bin=>[axis.x(bin.m),axis.y(Math.log10(bin.cumulative))]);
      chart.append(svg("path",{d:plotPath(points),stroke:teal,"stroke-width":2,fill:"none"}));
      for(const [i,bin] of bins.entries()){
        const mark=svg("circle",{cx:points[i][0],cy:points[i][1],r:2.8,fill:teal});
        mark.append(svg("title",{},"M ≥ "+bin.m+" · "+bin.cumulative+" events"));chart.append(mark);
      }
      if(type&&fit){
        const end=Math.min(hi,fit.a/fit.b);
        if(end>mc)chart.append(svg("path",{d:plotPath([mc,end].map(v=>[axis.x(v),axis.y(fit.a-fit.b*v)])),class:"model"}));
      }
      caption.textContent="Teal · ComCat counts. Vertical reference · chosen Mc."+(type&&fit?" Dashed slope · fitted tail within the chart's observed magnitude range.":"");
      report(number(events.length,0)+" catalog events · "+number(n,0)+" at or above Mc "+number(mc,1)+". "+
        (partial.length?"Partial UTC days in selection: "+partial.join(", ")+".":"All selected UTC days are fully covered by the export window."),
        !type?"Choose one magnitude method for an estimate.":!fit?"Fit withheld. Requires ≥50 events above Mc, at least five occupied bins and a magnitude span ≥0.5.":
        "Conditional maximum-likelihood fit · b = "+number(fit.b)+" · a = "+number(fit.a)+
        ". Compare nearby Mc settings. Sample size does not establish catalog completeness.");
    }
    render();
  }).catch(()=>{if(alive)report("USGS analytical catalog unavailable. Run python analysis_export.py and reload.");});
  return ()=>{alive=false;};
}
