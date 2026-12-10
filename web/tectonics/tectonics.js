import {showFreshness} from "../freshness.js";
import {dateKey, summarize} from "../analytics.js";
import {investigationUrl} from "../event-link.js";
import {createPanels} from "../explorer/panels.js";
import {prepareCatalog, partialDays} from "../analysis/model.js";
import {corridorEvents, plateContains, preparePlates, slabProfile, TONGA, transect} from "./geology.js";
import {mapView} from "./map.js";
import {drawSection} from "./section.js";

const byId=id=>document.getElementById(id);
const text=(id,value)=>{byId(id).textContent=value;};
const number=new Intl.NumberFormat("en",{maximumFractionDigits:1});
const utc=new Intl.DateTimeFormat("en-GB",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"});
const panels=createPanels();
let catalog, plates=[], map, slab, slabError=false;
let endpoints=[TONGA.a,TONGA.b], section=transect(...endpoints), picking=false, guided=true;
let plateId="", selected=null, visible=[], width=TONGA.width, projected=[], model=[], currentPage=0;
const pageSize=8;

function dl(id, rows) {
  byId(id).replaceChildren(...rows.map(([label,value])=>{
    const item=document.createElement("div"), term=document.createElement("dt"), definition=document.createElement("dd");
    term.textContent=label; definition.textContent=value; item.append(term,definition); return item;
  }));
}
const fixed=value=>value==null?"Not reported":number.format(value)+" km";
const formatPoint=point=>point.lat.toFixed(2)+"°, "+point.lon.toFixed(2)+"°";
const value=(id, fallback)=>byId(id).value==="" ? fallback : byId(id).valueAsNumber;
const modelAvailable=()=>model.some(point=>point.depth!=null);

function showSelection(event, keyboard=false) {
  selected=event;
  byId("selected").hidden=!event;
  if(event) {
    text("event-title",event.location??event.id);
    dl("event-metrics",[
      ["Preferred magnitude","M"+number.format(event.magnitude)],["Reported depth",fixed(event.depth_km)],
      ["Origin (UTC)",utc.format(new Date(event.timestamp))],["Horizontal error",fixed(event.horizontal_error_km)],
      ["Depth error",fixed(event.depth_error_km)],
      ...(event.distance!=null?[["Along transect",fixed(event.distance)],["From centerline",fixed(Math.abs(event.offset))]]:[]),
    ]);
    byId("event-link").href=investigationUrl(event.id);
    panels.open("insights");
    if(keyboard) byId("event-link").focus({preventScroll:true});
  }
  paintMap();
  for(const mark of byId("section-host").querySelectorAll(".section-event")) {
    mark.classList.toggle("selected",mark.dataset.event===event?.id);
  }
}

function drawPlot() {
  const exaggeration=drawSection(byId("section-host"),section,projected,model,selected?.id,showSelection);
  text("scale-note",exaggeration===null?"Choose endpoints to compare distance along the transect with depth."
    :"Vertical exaggeration "+exaggeration.toFixed(2)+"× at this display size. Both axes are in kilometers.");
}

function paintMap() {
  map?.render({plate:plateId,boundaries:byId("boundaries").checked,quakes:byId("quakes").checked,
    events:visible, selected:selected?.id, section,width,endpoints});
}

function context() {
  const plate=plates.find(item=>item.id===plateId);
  const events=plate?visible.filter(event=>plateContains(plate,event.longitude,event.latitude)):visible;
  const {maximum,median,strong}=summarize(events);
  text("plate-name",plate?plate.name+" plate":"Global plate system");
  text("plate-detail",plate
    ?"PB2002 mapped plate area. Counts use surface epicenters, and do not assign a rupture to a specific plate or fault."
    :"Explore mapped plate polygons. Subduction segments are labeled in the source; the remaining boundaries are grouped together.");
  dl("plate-stats",[
    [plate?"Events inside polygon":"Global filtered events",number.format(events.length)],
    ["Strongest",maximum?"M"+number.format(maximum.magnitude):"No events"],
    ["Median depth",fixed(median)],["M5 and above",number.format(strong)],
  ]);
  byId("study").hidden=!guided;
}

function showRecords() {
  const pages=Math.max(1,Math.ceil(projected.length/pageSize));
  currentPage=Math.max(0,Math.min(pages-1,currentPage));
  text("record-count","· "+number.format(projected.length));
  byId("record-list").replaceChildren(...projected.slice(currentPage*pageSize,(currentPage+1)*pageSize).map(event=>{
    const li=document.createElement("li"), link=document.createElement("a");
    link.href=investigationUrl(event.id);
    link.textContent="M"+number.format(event.magnitude)+" · "+(event.location??event.id)+" · "+fixed(event.depth_km);
    li.append(link);return li;
  }));
  text("page",(currentPage+1)+" / "+pages);
  byId("prev").disabled=currentPage===0;
  byId("next").disabled=currentPage>=pages-1;
}

function render() {
  if(!catalog||!map) return;
  const from=byId("from").value,to=byId("to").value;
  const minMag=value("min-mag",-Infinity),maxMag=value("max-mag",Infinity);
  const minDepth=value("min-depth",-Infinity),maxDepth=value("max-depth",Infinity);
  const maxH=value("max-horizontal",Infinity),maxV=value("max-vertical",Infinity);
  const nextWidth=value("width",NaN);
  if(!byId("filters").checkValidity()||!byId("width").checkValidity()||from>to||from<catalog.start||to>catalog.end
    ||!(minMag<=maxMag)||!(minDepth<=maxDepth)||!(nextWidth>=20&&nextWidth<=1000)){
    text("section-status","Check dates, ordered limits and corridor width. The last valid view is shown.");
    return;
  }
  width=nextWidth;
  const require=byId("reported").checked;
  visible=catalog.events.filter(event=>event.day>=from&&event.day<=to
    &&event.magnitude>=minMag&&event.magnitude<=maxMag&&event.depth_km>=minDepth&&event.depth_km<=maxDepth
    &&(event.horizontal_error_km==null?(!require&&maxH===Infinity):event.horizontal_error_km<=maxH)
    &&(event.depth_error_km==null?(!require&&maxV===Infinity):event.depth_error_km<=maxV));
  const partial=partialDays(catalog,from,to);
  showFreshness(byId("catalog-freshness"),catalog.endTime);
  text("catalog-status","Selected UTC dates · "+from+" to "+to+" UTC"+(partial.length?" · Partial UTC observation dates: "+partial.join(", ")+" (incomplete calendar days)":""));
  projected=section?corridorEvents(visible,section,width):[];
  model=section&&slab&&byId("slab").checked?slabProfile(slab,section):[];
  byId("model-legend").hidden=!modelAvailable();
  text("model-note",!section||!byId("slab").checked?"":slabError?"Slab2 file unavailable."
    :!slab?"Loading Slab2 model…":modelAvailable()
      ?"Modeled slab top sampled along A–B. Gaps indicate missing model coverage. The line is independent of earthquake filters."
      :"This centerline has no valid coverage in the bundled Tonga/Kermadec Slab2 subset.");
  text("section-status",section
    ?number.format(projected.length)+" hypocenters · "+fixed(section.length)+" along A–B · "+fixed(width)+" total width"
    :picking?"Pick endpoints A and B on the map.":"No valid transect selected.");
  if(selected)showSelection(projected.find(event=>event.id===selected.id)??visible.find(event=>event.id===selected.id)??null);
  paintMap();drawPlot();context();showRecords();
}

function syncEndpoints() {
  for(const [index,key] of ["a","b"].entries()){
    const point=endpoints[index];
    byId(key+"-lat").value=point?point.lat.toFixed(5):"";
    byId(key+"-lon").value=point?point.lon.toFixed(5):"";
  }
}

function setTransect(next, study=false) {
  endpoints=next;
  section=transect(...next);
  guided=study;
  picking=false;
  currentPage=0;
  byId("draw").setAttribute("aria-pressed","false");
  syncEndpoints();
  text("pick-status",section?"A "+formatPoint(next[0])+" · B "+formatPoint(next[1])
    :"Choose valid coordinates 1 km or more apart, with a separation of at most 170°.");
  render();
}

function mapClick(point,target) {
  if(picking){
    if(!endpoints.length){
      endpoints=[point];
      syncEndpoints();
      text("pick-status","A "+formatPoint(point)+" · select endpoint B.");
      paintMap();
    } else setTransect([endpoints[0],point]);
    return;
  }
  if(target.event){
    const event=projected.find(item=>item.id===target.event)??visible.find(item=>item.id===target.event);
    if(event)showSelection(event);
  } else if(target.plate){
    plateId=target.plate;
    byId("plate").value=plateId;
    paintMap();context();panels.open("insights");
  }
}

byId("plate").onchange=()=>{plateId=byId("plate").value;paintMap();context();};
for(const id of ["width","slab","boundaries","quakes"])byId(id).onchange=render;
byId("filters").onchange=render;
byId("filters").onsubmit=event=>event.preventDefault();
byId("draw").onclick=()=>{
  if(!map)return;
  picking=!picking;
  byId("draw").setAttribute("aria-pressed",String(picking));
  if(picking){
    endpoints=[]; section=null;guided=false;panels.dismissDrawer();syncEndpoints();text("pick-status","Select endpoint A on the map.");
  }else{text("pick-status","Pick mode ended. Enter coordinates or start a new selection.");}
  render();
};
byId("apply-section").onclick=()=>{
  setTransect(["a","b"].map(key=>({lat:value(key+"-lat",NaN),lon:value(key+"-lon",NaN)})));
  panels.dismissDrawer();
};
byId("tonga").onclick=()=>{
  if(!map)return;
  panels.dismissDrawer();byId("width").value=TONGA.width;byId("slab").checked=true;
  setTransect([TONGA.a,TONGA.b],true);
  map.tonga();
};
byId("world").onclick=()=>map?.world();
byId("zoom-in").onclick=()=>map?.zoom(.72);
byId("zoom-out").onclick=()=>map?.zoom(1/.72);
byId("prev").onclick=()=>{currentPage--;showRecords();};
byId("next").onclick=()=>{currentPage++;showRecords();};
document.addEventListener("keydown",event=>{if(event.key==="Escape")panels.dismissDrawer();});
let plotWidth;
new ResizeObserver(()=>{const width=byId("section-host").clientWidth;if(plotWidth!==width){plotWidth=width;drawPlot();}}).observe(byId("section-host"));

async function json(url) {
  const response=await fetch(url,{signal:AbortSignal.timeout(12000)});
  if(!response.ok) throw new Error("Unable to load "+url);
  return response.json();
}
async function start(){
  json("./assets/tonga-slab.json").then(grid=>{
    if(grid.model!=="USGS Slab2 Kermadec 02.24.18" || grid.depth_km?.length!==grid.rows*grid.columns) throw new Error("Invalid Slab2 grid");
    slab=grid;render();
  }).catch(error=>{console.warn(error);slabError=true;render();});
  try {
    const [raw,land,plateData,boundaries]=await Promise.all([
      json("../analysis/catalog.json"),json("../land.json"),json("./assets/plates.json"),json("../explorer/assets/plate-boundaries.json"),
    ]);
    catalog=prepareCatalog(raw);plates=preparePlates(plateData);
    byId("plate").append(...plates.map(plate=>new Option(plate.name,plate.id)));
    for(const id of ["from","to"]){byId(id).min=catalog.start;byId(id).max=catalog.end;}
    byId("from").value=catalog.start;byId("to").value=catalog.end;
    map=mapView(byId("tectonic-map"),{land,plates,boundaries,click:mapClick});
    syncEndpoints();
    render();
  }catch(error){console.warn(error);text("catalog-status","Map or catalog unavailable. Run python analysis_export.py and reload.");}
}
start();
