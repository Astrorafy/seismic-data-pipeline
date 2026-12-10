import {verifyEventId} from "./event-lookup.js";
import {createPanels} from "../explorer/panels.js";
import {eventDataFilename, investigationUrl, loadCoverage} from "../event-link.js";
import {svg} from "../tectonics/map.js";
import {compareCommunities, scales} from "./science.js";
import {createMap, groundImage} from "./map.js";

const $=id=>document.getElementById(id);
const format=new Intl.NumberFormat("en",{maximumFractionDigits:3});
const fmt=value=>Number.isFinite(value)?format.format(value):"Missing";
const date=value=>Number.isFinite(value)?new Date(value).toISOString().slice(0,16).replace("T"," ")+" UTC":"Unknown date";
const cases=["ci38457511","us6000qw60"];
const products={"shakemap":"ShakeMap","dyfi":"DYFI","losspager":"PAGER","ground-failure":"Ground Failure","tsunami":"Tsunami product"};
const sourcePages={"shakemap":"shakemap","dyfi":"dyfi","losspager":"pager","ground-failure":"ground-failure","tsunami":"executive"};
const views=["shaking","impact","ground"];
const guides={
  shaking:["Intensity and ground motion","MMI describes shaking at a location on a I–XII scale. ShakeMap estimates the spatial pattern using ground-motion models and available inputs. PGA is acceleration relative to standard gravity. PGV is velocity in centimeters per second. DYFI summarizes what people reported experiencing in geographic cells."],
  impact:["Exposure and vulnerability","Magnitude measures the size of the source. Actual effects depend on local shaking, who and what is exposed, and building vulnerability. PAGER probabilities describe modeled ranges for this event."],
  ground:["Potential ground failure","Landslide models assess shaking and terrain. Liquefaction models assess where shaking can cause susceptible soils to lose strength. The map colors come from the published model overlays. The preferred USGS legends describe modeled areal coverage."],
};
const panels=createPanels();
const map=createMap($("shaking-map"),$("location"));
let active=null,eventId,view="shaking",generation=0,mapGeneration=0;
const cache=new Map();
const link=(url,label)=>element("a",label,{href:url});
function element(tag,text,attrs={}){
  const e=document.createElement(tag);
  if(text!==undefined)e.textContent=text;
  for(const [key,value] of Object.entries(attrs))e.setAttribute(key,value);
  return e;
}
function json(url){
  if(!cache.has(url)){
    cache.set(url,fetch(url,{signal:AbortSignal.timeout(12000)}).then(response=>{
      if(!response.ok)throw new Error("HTTP "+response.status);
      return response.json();
    }).catch(err=>{cache.delete(url);throw err;}));
  }
  return cache.get(url);
}
const filename=id=>eventDataFilename(id);
const official=id=>"https://earthquake.usgs.gov/earthquakes/eventpage/"+encodeURIComponent(id);
const manifest=id=>json("data/"+filename(id));
const land=()=>json("../land.json").catch(()=>null);
const layer=(event,metric)=>event.layers[metric]?json("data/"+event.layers[metric]):Promise.resolve(null);
const communities=event=>event.communities?json("data/"+event.communities):Promise.resolve([]);
function facts(host,rows){
  host.replaceChildren(...rows.map(([key,value])=>{
    const row=element("div");row.append(element("dt",key),element("dd",value));return row;
  }));
}
function updateUrl(){
  const url=new URL(location.href);
  url.searchParams.set("id",eventId); url.searchParams.set("view",view);
  history.replaceState(null,"",url);
}
function setView(next){
  view=next;
  updateUrl();
  for(const button of document.querySelectorAll("[data-view]"))button.setAttribute("aria-pressed",String(button.dataset.view===view));
  for(const name of views)$(name).hidden=!active||name!==view;
  $("guide-title").textContent=guides[view][0];$("guide").textContent=guides[view][1];
  ++mapGeneration;
  if(!active)return;
  if(view==="shaking")renderMap();
  if(view==="impact")renderImpact();
  if(view==="ground")renderGround();
}
function renderCoverage(){
  $("coverage").replaceChildren(...Object.entries(products).map(([key,name])=>{
    const product=active?.coverage[key], li=element("li");
    if(product){
      li.append(link(official(active.canonicalId)+"/"+sourcePages[key],name),
        document.createTextNode(" · "+(product.source??"Unknown contributor")+" · "+date(product.updateTime)));
      for(const issue of product.issues)li.append(element("p",issue));
    }else li.textContent=name+" · "+(active?"No product listed":"Local availability unknown");
    return li;
  }));
  $("timestamp").textContent=active?"Detail retrieved "+date(Date.parse(active.retrieved)):"";
}
function eventLinks(id, hasInvestigation) {
  $("official-fallback").href=official(id);
  $("official-fallback").hidden=false;
  $("investigation").href=hasInvestigation?investigationUrl(id):official(id);
  $("investigation").textContent=hasInvestigation?"Observatory earthquake investigation ↗":"Official USGS earthquake record ↗";
  $("investigation").hidden=false;
  $("official").href=official(id);
  $("official").hidden=!hasInvestigation;
}

function lookupProblem(title, message, status=""){
  $("unavailable").hidden=false;
  $("lookup-title").textContent=title;
  $("lookup-message").textContent=message;
  $("event-title").textContent="Earthquake product lookup";
  $("status").textContent=status||title;
}

async function selectEvent(id){
  id=id.trim();
  eventId=id; const token=++generation;
  active=null;
  $("event-id").value=id;
  $("event-list").value=id;
  $("event-title").textContent="Loading event…";
  $("event-meta").textContent=id;
  $("status").textContent="";
  $("unavailable").hidden=true;
  for(const name of ["paired","case-comparison","comparison-chart","ground-models"])$(name).replaceChildren();
  for(const name of ["official", "official-fallback", "investigation"]){
    $(name).hidden=true;
    $(name).removeAttribute("href");
  }
  for(const button of document.querySelectorAll("[data-event]"))button.setAttribute("aria-pressed",String(id===button.dataset.event));
  setView(view);renderCoverage();map.clear();
  if(!filename(id)){
    lookupProblem("Invalid event identifier","Enter a USGS ComCat event ID using letters, digits, underscores or hyphens.","Check the submitted identifier.");
    return;
  }
  const index=await loadCoverage();
  if(token!==generation)return;
  const hasInvestigation=index?.investigations?.includes(id);
  const packageListed=index?.hazards?.includes(id);
  if(!index || packageListed){
    try {
      const result=await manifest(id);
      if(result.id!==id || !filename(result.canonicalId??""))throw new Error("Mismatched product manifest");
      if(token!==generation)return;
      active=result;
      eventLinks(hasInvestigation?id:result.canonicalId,hasInvestigation);
      $("event-title").textContent=result.title||id;
      $("event-meta").textContent=date(result.time)+" · "+result.canonicalId;
      $("metric").replaceChildren(...Object.keys(result.layers).map(key=>new Option(
        ({MMI:"Modified Mercalli intensity",PGA:"Peak acceleration",PGV:"Peak velocity"})[key],key)));
      $("reports").checked=false;
      $("reports").disabled=!result.communities;
      renderCoverage();setView(view);
      return;
    }catch{if(token!==generation)return;}
  }
  if(hasInvestigation){
    eventLinks(id,true);
    lookupProblem("Observatory hazard products unavailable",packageListed
      ?"This event has a catalog dossier, but its listed hazard package could not be loaded."
      :"This event has a catalog dossier, but no hazard package is included in this Observatory snapshot.");
    return;
  }
  $("status").textContent="Checking the identifier with USGS ComCat…";
  const result=await verifyEventId(id);
  if(token!==generation)return;
  if(result.state==="verified"){
    if(result.id!==id && index?.hazards?.includes(result.id)){selectEvent(result.id);return;}
    eventLinks(result.id,index?.investigations?.includes(result.id));
    lookupProblem("Observatory hazard products unavailable",
      packageListed?"USGS confirmed this event. Its listed package could not be loaded."
        :"USGS confirmed this event. No corresponding hazard package is included in this Observatory snapshot.");
    if(result.title)$("event-title").textContent=result.title;
    return;
  }
  if(result.state==="not-found"){
    lookupProblem("Event ID not found","USGS ComCat returned no event for this identifier. Check the ID or choose a case study.","USGS returned no event for "+id+".");
  }else{
    lookupProblem("Event ID could not be verified","The USGS lookup failed or returned a different record. Retry the lookup or search ComCat directly.","The identifier is unverified.");
  }
}
async function renderMap(){
  const token=++mapGeneration, event=active, metric=$("metric").value;
  $("compare").disabled=!(event.layers.MMI&&event.communities);
  if(!metric){
    $("shaking-map").hidden=true;$("scale").replaceChildren();
    $("map-note").textContent="No compatible ShakeMap grid was ingested for this event.";
    return;
  }
  $("shaking-map").hidden=false;
  $("map-note").textContent="Loading the selected ShakeMap layer…";
  try{
    const [grid,coast,reported]=await Promise.all([layer(event,metric),land(),
      $("reports").checked?communities(event):Promise.resolve([])]);
    if(token!==mapGeneration)return;
    map.set({grid,metric,event,cells:reported,land:coast});
    const scale=scales[metric];
    $("scale").replaceChildren(...scale.colors.map((color,i)=>{
      const label=scale.labels?.[i]??(i===0?"<"+scale.limits[0]:i===scale.limits.length?"≥"+scale.limits[i-1]:
        scale.limits[i-1]+"–<"+scale.limits[i]);
      const entry=element("span",undefined,{title:label});
      entry.append(element("i",undefined,{style:"background:"+color}),document.createTextNode(label));return entry;
    }),...(metric==="MMI"?[]:[element("span",grid.units)]));
    $("map-note").textContent="USGS ShakeMap low-resolution grid · Natural Earth coast · Cross marks the reported epicenter. "+
      ($("reports").checked?"White outlines mark eligible DYFI cells within this layer. ":"")+
      "Select the map to sample the model. Drag after zooming to pan.";
  }catch{
    if(token!==mapGeneration)return;
    map.clear();$("scale").replaceChildren();$("map-note").textContent="The selected map layer could not be loaded.";
  }
}
function renderImpact(){
  const event=active;
  facts($("impact-values"),[["Preferred magnitude",fmt(event.mag)],["ShakeMap peak MMI · modeled",fmt(event.mmi)],
    ["DYFI peak CDI · reported",fmt(event.cdi)],["DYFI submissions · reported",fmt(event.felt)],
    ["PAGER historical alert · modeled",event.pagerAlert??event.alert??"Missing"]]);
  const host=$("distributions");host.replaceChildren();
  for(const [key,title,unit] of [["fatality","Estimated fatalities","fatalities"],["economic","Estimated economic loss","million USD"]]){
    const distribution=event.pager?.[key];
    const section=element("section",undefined,{class:"distribution"});
    section.append(element("h4",title+" · "+unit));
    if(distribution){
      section.append(element("p","Historical PAGER level · "+(distribution.level??"Missing"),{class:"section-note"}));
      for(const {min,max,probability} of distribution.bins){
        const row=element("div",undefined,{class:"bin"}), track=element("div",undefined,{class:"track","aria-hidden":"true"});
        track.append(element("div",undefined,{class:"bar",style:"width:"+(probability*100)+"%"}));
        row.append(element("span",min===0?"<"+fmt(max):fmt(min)+"–<"+fmt(max)),track,
          element("span",probability>0&&probability<.0001?"<0.01%":(probability*100).toFixed(2)+"%"));
        section.append(row);
      }
    }else section.append(element("p","Distribution unavailable.",{class:"section-note"}));
    host.append(section);
  }
  if(event.pagerReport)host.append(link(event.pagerReport,"Official USGS PAGER report ↗"));
}
async function renderGround(){
  const event=active,token=generation;
  const host=$("ground-models");host.replaceChildren();
  const coast=await land();
  if(token!==generation||view!=="ground")return;
  if(event.pointSource)host.append(element("p","USGS flagged a point-source approximation for the Ground Failure model. Mapped extent may change with a finite rupture model.",{class:"section-note"}));
  for(const key of ["Landslides","Liquefaction"]){
    const section=element("section",undefined,{class:"analysis-block ground-model"});
    const model=event.hazards[key];
    section.append(element("h4",key+" · modeled ground failure"));
    if(model){
      section.append(element("p",model.title,{class:"section-note"}));
      const hazard=model.hazard_alert;
      if(Number.isFinite(hazard?.value)&&typeof hazard.units==="string")
        section.append(element("p",hazard.parameter+" · "+fmt(hazard.value)+" "+hazard.units,{class:"section-note"}));
      if(typeof model.units==="string")section.append(element("p","Mapped quantity · "+model.units,{class:"section-note"}));
      if(model.image||model.local){
        const graphic=groundImage({...model,image:model.local?"data/"+model.local:model.image},coast);
        if(graphic){
          section.append(graphic);
          const legends={
            jessee_2018:["ls","Landslide","0.2"],
            zhu_2017_general:["liq","Liquefaction","0.5"],
          };
          const legend=legends[model.id];
          if(legend){
            const [suffix,label,low]=legend;
            const figure=element("figure",undefined,{class:"ground-legend"});
            figure.append(element("img",undefined,{
              src:"assets/fig5-legend-"+suffix+".gif",width:"600",height:"112",
              alt:label+" legend. Less than "+low+"%, "+low+"–1%, 1–2%, 2–5%, 5–10%, 10–20%, and greater than 20%.",
            }),element("figcaption","USGS Figure 5 · modeled proportion of each grid cell affected. The lightest range is masked on the map."));
            figure.querySelector("figcaption").append(" ",link("Legend source ↗","https://earthquake.usgs.gov/data/ground-failure/background.php#product-overview"));
            section.append(figure);
          }else section.append(element("p","A matching original legend is not available for this overlay.",{class:"section-note"}));
        }
      }
      const product=event.coverage["ground-failure"];
      if(product)section.append(element("p","USGS product · "+product.source+" · "+date(product.updateTime),{class:"section-note"}));
      section.append(link(official(event.canonicalId)+"/ground-failure/about","Official Ground Failure product and legend ↗"));
    }else section.append(element("p","No compatible USGS model was ingested.",{class:"section-note"}));
    host.append(section);
  }
  $("tsunami").textContent=event.tsunami===1?"USGS ComCat set a tsunami flag for this earthquake. The flag indicates potential relevance. See NOAA for independent verification and observations.":
    event.tsunami===0?"USGS ComCat did not set a tsunami flag. Consult the historical record for independent confirmation.":"USGS ComCat tsunami flag is missing.";
  $("tsunami-case").hidden=event.canonicalId!=="us6000qw60";
  $("tsunami-case").href="https://nctr.pmel.noaa.gov/kamchatka20250729/";
}
function pairedChart(pairs){
  const chart=svg("svg",{viewBox:"0 0 330 285",role:"img","aria-label":"Paired community intensity versus modeled intensity, with equal-intensity diagonal"});
  const x=n=>43+n*20,y=n=>245-n*18;
  chart.append(svg("path",{d:`M${x(0)},${y(12)}V${y(0)}H${x(12)} M${x(0)},${y(0)}L${x(12)},${y(12)}`,stroke:"#7793a5",fill:"none"}));
  for(const n of [0,3,6,9,12]){
    chart.append(svg("text",{x:x(n),y:262,"text-anchor":"middle",fill:"#b8c9d8","font-size":10},n),
      svg("text",{x:35,y:y(n)+3,"text-anchor":"end",fill:"#b8c9d8","font-size":10},n));
  }
  chart.append(svg("text",{x:163,y:281,"text-anchor":"middle",fill:"#e4eff6","font-size":11},"ShakeMap MMI · modeled"),
    svg("text",{transform:"translate(13 136) rotate(-90)","text-anchor":"middle",fill:"#e4eff6","font-size":11},"DYFI CDI · reported"));
  for(const pair of pairs){
    const circle=svg("circle",{cx:x(pair.mmi),cy:y(pair.cdi),r:2.4,fill:"#96e5d9","fill-opacity":.3});
    circle.append(svg("title",{},pair.name+" · MMI "+fmt(pair.mmi)+" · CDI "+fmt(pair.cdi)));chart.append(circle);
  }
  return chart;
}
$("compare").onclick=async()=>{
  const token=generation,event=active;
  $("paired").textContent="Loading MMI and DYFI data…";
  $("comparison-chart").replaceChildren();
  try{
    const [grid,cells]=await Promise.all([layer(event,"MMI"),communities(event)]);
    if(token!==generation)return;
    const {pairs,meanDifference}=compareCommunities(grid,cells);
    $("paired").textContent=pairs.length?fmt(pairs.length)+" of "+fmt(cells.length)+" cells paired · Mean CDI minus MMI "+fmt(meanDifference)+" intensity points.":
      "No eligible overlap among "+fmt(cells.length)+" DYFI cells.";
    if(pairs.length)$("comparison-chart").append(pairedChart(pairs));
  }catch{if(token===generation)$("paired").textContent="The paired comparison could not be loaded.";}
};
$("compare-cases").onclick=async()=>{
  const token=generation;
  $("case-comparison").textContent="Loading case study summaries…";
  const list=await Promise.allSettled(cases.map(manifest));
  if(token!==generation)return;
  const table=element("table"),head=element("thead"),title=element("tr"),body=element("tbody");
  for(const label of ["Historical event","Magnitude","Max MMI · modeled","Max CDI · reported","DYFI submissions","PAGER level"])
    title.append(element("th",label,{scope:"col"}));
  head.append(title);table.append(head,body);
  for(const [i,result] of list.entries()){
    const row=element("tr"),event=result.value;
    const heading=element("th",undefined,{scope:"row"}),button=element("button",event?.title??cases[i]);
    button.onclick=()=>selectEvent(cases[i]);heading.append(button);row.append(heading);
    for(const value of [event?.mag,event?.mmi,event?.cdi,event?.felt])row.append(element("td",fmt(value)));
    row.append(element("td",event?.pagerAlert??"Missing"));body.append(row);
  }
  $("case-comparison").replaceChildren(table);
};
for(const button of document.querySelectorAll("[data-view]"))button.onclick=()=>setView(button.dataset.view);
for(const button of document.querySelectorAll("[data-event]"))button.onclick=()=>{panels.dismissDrawer();selectEvent(button.dataset.event);};
$("event-form").onsubmit=e=>{e.preventDefault();panels.dismissDrawer();selectEvent($("event-id").value);};
$("metric").onchange=renderMap;$("reports").onchange=renderMap;
$("zoom-in").onclick=()=>map.zoom(.72);$("zoom-out").onclick=()=>map.zoom(1/.72);$("reset-map").onclick=map.reset;
document.addEventListener("keydown",e=>{if(e.key==="Escape")panels.dismissDrawer();});
const params=new URLSearchParams(location.search);
view=views.includes(params.get("view"))?params.get("view"):"shaking";
const id=params.get("id");
selectEvent(id===null?cases[0]:id);

$("event-list").onchange=()=>{
  if(!$("event-list").value)return;
  panels.dismissDrawer();
  selectEvent($("event-list").value);
};
json("data/index.json").then(events=>{
  if(!events.length)return;
  $("event-list").append(...events.map(event=>new Option(event.title??event.id,event.id)));
  $("event-list").value=eventId;
  $("available-events").hidden=false;
}).catch(()=>{});
