import {partialDayNote, utcPartialDays} from "../observation-window.js";
import {showFreshness} from "../freshness.js";
import {dictionary,stages,relationInfo,sources,methods} from "./content.js";

const $=id=>document.getElementById(id);
const panel=$("panel");
const groups=[["catalog","Data Catalog"],["engineering","Data Engineering"],["quality","Data Quality"],
  ["science","Scientific Methodology"],["sources","Sources & Licensing"]];
const fmt=new Intl.NumberFormat("en"), pct=new Intl.NumberFormat("en",{style:"percent",maximumFractionDigits:2});
let metadata,current;
function el(tag,value,attrs={}){
  const node=document.createElement(tag);
  if(value!==undefined)node.textContent=value;
  for(const [key,val] of Object.entries(attrs))node.setAttribute(key,val);
  return node;
}
const link=(name,href)=>el("a",name,{href});
const code=value=>el("code",value);
const note=value=>el("p",value,{class:"section-note"});
const count=n=>Number.isFinite(n)?fmt.format(n):"Unavailable";
const date=str=>str?new Date(str).toISOString().slice(0,16).replace("T"," ")+" UTC":"Unavailable";
const dateRange=(a,b)=>a&&b?date(a)+" – "+date(b):"Unavailable";
const size=n=>Number.isFinite(n)?count(n)+" bytes":"Unavailable";
const rule=(value,pass,fail)=>value==null?"Unavailable":value?pass:fail;
function rows(host,head,body,className="",label=""){
  const wrap=el("div",undefined,{class:"table-wrap",tabindex:"0",role:"region","aria-label":label||head.join(", ")});
  const table=el("table",undefined,{class:className}), header=el("thead"), tr=el("tr"), tbody=el("tbody");
  for(const value of head)tr.append(el("th",value,{scope:"col"}));
  header.append(tr);table.append(header,tbody);wrap.append(table);host.append(wrap);
  const update=data=>{
    tbody.replaceChildren(...data.map(parts=>{
      const row=el("tr");
      for(const [i,value] of parts.entries()){
        const cell=i===0?el("th",undefined,{scope:"row"}):el("td");
        cell.append(value instanceof Node?value:document.createTextNode(value??"—"));row.append(cell);
      }
      return row;
    }));
  };
  update(body);
  return update;
}
function facts(host,entries){
  const dl=el("dl");
  for(const [term,definition] of entries){
    const item=el("div",undefined,{class:"stat"});item.append(el("dt",term),el("dd",definition));dl.append(item);
  }
  host.append(dl);
}
function detail(host,title){
  const box=el("details");
  const body=el("div");
  box.append(el("summary",title),body);host.append(box);return body;
}
function catalog(){
  panel.append(el("h2","Catalog inventory"),note("Coverage dates describe the selected source window. Actual event dates can be narrower."));
  const d=metadata?.datasets;
  if(metadata){
    panel.append(note("First to last cataloged event · "+dateRange(...metadata.observed)+"."));
    const partial=partialDayNote(utcPartialDays(...metadata.scope));
    if(partial)panel.append(note(partial));
  }
  const payload=(key)=>d?.[key];
  rows(panel,["Dataset","Available records / assets","Coverage","Refresh"],[
    ["ComCat rolling warehouse",count(metadata?.total)+" M2.5+ events",dateRange(...(metadata?.scope??[])),"Configured Pages build every 3 hours, at minute 23 UTC, when explicitly enabled"],
    ["Seismic Monitor and Earth Explorer",count(payload("dashboard")?.rows)+" events",dateRange(payload("dashboard")?.start,payload("dashboard")?.end),"Written by rolling pipeline; open dashboard checks the export every 10 minutes"],
    ["Seismic Analysis export",count(payload("analysis")?.rows)+" rows",dateRange(payload("analysis")?.start,payload("analysis")?.end),"Written by rolling pipeline"],
    ["Daily SQLite warehouse",count(payload("daily")?.rows)+" stored events",dateRange(payload("daily")?.start,payload("daily")?.end),"Past-day feed when invoked; dates are observed min/max"],
    ["Event investigation dossiers",count(payload("dossiers")?.rows)+" files","Current records and retained revision history","Written by rolling pipeline; one file loaded per event"],
    ["Impact & Hazards",count(d?.hazards.length)+" event packages","See event inventory below","Event-specific ingest when invoked"],
    ["Historical sequences",count(d?.sequences.length)+" windows","See sequence inventory below","Historical export when invoked"],
    ["Plate polygons / boundary features",count(d?.static.plates.rows)+" / "+count(d?.static.boundaries.rows),"PB2002 model; global coverage","Bundled release"],
    ["Tonga/Kermadec Slab2",count(d?.static.slab.rows)+" finite grid nodes","175–190° E, 28–14° S","Bundled subset of 2018 release"],
    ["Natural Earth and Blue Marble",(d?.static.land.bytes&&d?.static.imagery.bytes)?"Two local basemap assets":"Unavailable","Global land geometry and imagery","Bundled assets"],
  ],"datasets","Dataset inventory");
  const sub=detail(panel,"Inspect event-product and historical sequence coverage");
  if(d){
    rows(sub,["Event package","Origin","Advertised products","Normalized grids"],d.hazards.map(e=>[
      link(e.title,"../hazards/?id="+encodeURIComponent(e.id)),date(e.time),e.products.join(", "),e.layers.join(", ")]));
    rows(sub,["Historical window","Mainshock origin","Catalog records","Duration"],d.sequences.map(e=>[
      link(e.name,e.source),date(e.origin),count(e.rows),e.days+" days after origin"]));
  }else sub.append(note("Generate metadata to see local coverage."));
  panel.append(el("h2","Search the scientific field dictionary"),
    note("Coverage counts non-null values among current rolling catalog events. Related fields count events with at least one qualifying related record. Zero is a supplied value."));
  const filters=el("div",undefined,{class:"filters"});
  const input=el("input",undefined,{id:"field-search",type:"search",placeholder:"Search names, units or definitions"});
  const label=el("label","Search fields",{for:input.id});label.append(input);
  const select=el("select",undefined,{id:"field-group"});
  const category=el("label","Field group",{for:select.id});category.append(select);
  select.append(new Option("All groups",""),...[...new Set(dictionary.map(f=>f.group))].map(g=>new Option(g,g)));
  filters.append(label,category);panel.append(filters);
  const status=el("p",undefined,{role:"status",class:"section-note",id:"field-results"});panel.append(status);
  const update=rows(panel,["Field","Type / unit","Definition and USGS field","Measured coverage"],[],"dictionary","Scientific field dictionary");
  const currentFields=new Map(metadata?.relations.find(r=>r.name==="current_event_details")?.fields.map(f=>[f.name,f.type]));
  function render(){
    const queries=input.value.toLocaleLowerCase().trim().split(/\s+/);
    const visible=dictionary.filter(f=>(!select.value||f.group===select.value)&&queries.every(q=>Object.values(f).join(" ").toLocaleLowerCase().includes(q)));
    update(visible.map(f=>{
      const source=el("div",f.definition);
      const credit=f.source==="Observatory"?el("small","Observatory derived field"):link("USGS · "+f.source,"https://earthquake.usgs.gov/data/comcat/data-eventterms.php/");
      source.append(el("br"),credit);
      const c=metadata?.fields[f.name], total=metadata?.total;
      const cell=el("div",c===undefined?"Unavailable":count(c)+" / "+count(total)+(total?" · "+pct.format(c/total):""),{class:"coverage"});
      if(total&&c!==undefined){
        const bar=el("span",undefined,{class:"meter","aria-hidden":"true"});
        bar.append(el("span",undefined,{class:"fill",style:"width:"+100*c/total+"%"}));cell.append(bar);
      }
      return [code(f.name),(currentFields.get(f.name)??(f.name.includes(".")?"TEXT":"—"))+(f.unit?" · "+f.unit:""),source,cell];
    }));
    status.textContent=visible.length+" matching "+(visible.length===1?"field":"fields")+".";
  }
  input.oninput=select.onchange=render;render();
}
function engineering(){
  panel.append(el("h2","Architecture and data flow"),note("Choose a stage to inspect the code and design decisions behind each handoff."));
  const flow=el("ol",undefined,{class:"flow","aria-label":"Pipeline stages"}), output=el("section",undefined,{class:"readout","aria-live":"polite"});
  const buttons=stages.map(([index,name],i)=>{
    const li=el("li"),btn=el("button",undefined,{type:"button","aria-pressed":"false"});
    btn.append(el("small",index),el("span",name));li.append(btn);
    if(i<stages.length-1)li.append(el("span","→",{class:"arrow","aria-hidden":"true"}));
    flow.append(li);btn.onclick=()=>selectStage(i);return btn;
  });
  function selectStage(index){
    for(const [i,button] of buttons.entries())button.setAttribute("aria-pressed",String(i===index));
    const [,title,file,description]=stages[index];
    output.replaceChildren(el("h3",title),code(file),note(description));
  }
  panel.append(flow,output);selectStage(0);
  panel.append(el("h2","SQLite relationships"),note("Select a node to inspect its declared keys and follow foreign-key relationships. Logical joins are annotated separately."));
  if(!metadata){panel.append(note("Generate local metadata to inspect the schema."));return;}
  const schema=el("div",undefined,{class:"schema"}),list=el("div",undefined,{class:"relation-list"}),content=el("section");
  const relations=metadata.relations;
  const relationButton=(name,run)=>{const b=el("button",name,{type:"button"});b.onclick=run;return b;};
  const entries=relations.map(rel=>{
    const b=relationButton(rel.name,()=>selectRelation(rel.name));list.append(b);return b;
  });
  function selectRelation(name, focus=false){
    const item=relations.find(r=>r.name===name);
    if(!item)return;
    for(const b of entries)b.setAttribute("aria-pressed",String(b.textContent===name));
    content.replaceChildren(el("h3",item.name),note(item.kind+" · "+count(item.rows)+" rows. "+(relationInfo[name]??"")));
    const arrows=el("div",undefined,{class:"relationships"});
    const targets=[];
    for(const edge of item.foreignKeys)targets.push(["→",edge.target,edge.from.join(" + ")+" → "+edge.to.join(" + ")]);
    for(const source of relations)for(const edge of source.foreignKeys){
      if(edge.target===name)targets.push(["←",source.name,edge.from.join(" + ")+" → "+edge.to.join(" + ")]);
    }
    if(name==="current_event_details")for(const target of ["earthquakes","event_revisions","origin_solutions","magnitude_solutions"])
      targets.push(["←",target,"Logical source of the view"]);
    for(const [arrow,target,description] of targets){
      const button=relationButton(target,()=>selectRelation(target,true));button.title=description;
      arrows.append(el("span",arrow),button,el("small",description));
    }
    content.append(arrows);
    rows(content,["Column","Type","Constraints"],item.fields.map(f=>[code(f.name),f.type??"Derived",
      [f.pk?"PK "+f.pk:"",f.required?"NOT NULL":""].filter(Boolean).join(" · ")||"—"]));
    if(focus)entries.find(b=>b.textContent===name)?.focus();
  }
  schema.append(list,content);panel.append(schema);selectRelation("event_revisions");
  panel.append(el("h2","Incremental refresh and revisions"));
  const plan=metadata.refresh;
  facts(panel,[["Rolling lookback",plan.coverageDays+" days of M2.5+ catalog events"],
    ["Overlap",plan.overlapDays+" days before the last successful through timestamp"],
    ["Full reconciliation","Runs on the next successful refresh at least "+plan.reconcileDays+" days after the previous reconciliation"],
    ["Last full reconciliation",date(metadata.reconciled)],
    ["Revision history","Normalized fingerprint changes append a revision. Identical consecutive records keep the existing revision. A later observed reversion creates a new revision."],
    ["Retention","Rolling rows can expire or be replaced. Historical scientific revisions and exact source bodies stay in the warehouse."],
    ["Product ingestion","Hazard products are downloaded and versioned separately. Product version rows in SQLite are reserved for later integration."]]);
}
function quality(){
  panel.append(el("h2","Validation evidence"),
    note("These checks were run on the build warehouse and generated files at the measurement time shown above. The Pages export includes the results below. It does not include the SQLite database, original archived response bodies, or runner logs."));
  const c=metadata?.checks;
  if(!c){panel.append(note("Measured validation evidence is unavailable."));return;}
  facts(panel,[["Rows validated",count(metadata.total)],["Batch validation",c.validationIssue??"Passed"],
    ["Duplicate preferred event IDs",count(c.duplicateIds)],
    ["SQLite integrity check",c.integrity.join(", ")],["Foreign-key violations",count(c.foreignKeyIssues)],
    ["Retained source archive verification",count(c.archiveBodies)+" gzip bodies checked against original byte lengths and SHA-256 · "+count(c.archiveIssues)+" failures"],
    ["Monitor export parity",rule(c.dashboardParity,"Matches committed catalog","Mismatch")],
    ["Analysis export parity",rule(c.analysisParity,"Matches committed catalog","Mismatch")],
    ["SQLite database size",size(metadata.bytes)],["Raw source bodies",size(c.rawBytes)],
    ["Compressed source bodies",size(c.archiveBytes)]]);
  const related=detail(panel,"CSV reconciliation states");
  facts(related,Object.entries(metadata.reconciliation).map(([state,n])=>[state,count(n)]));
  const missing=detail(panel,"Most frequently missing fields");
  rows(missing,["Field","Missing rows","Share missing"],Object.entries(metadata.fields).map(([field,n])=>[field,metadata.total-n])
    .filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1]).map(([field,n])=>[code(field),count(n),pct.format(n/metadata.total)]));
  panel.append(el("h2","Automated test coverage"),
    note("This is test-case coverage. Line and branch coverage were not measured."));
  const t=metadata.tests;
  if(t){
    const py=t.python,js=t.javascript;
    facts(panel,[["Test execution time",date(t.measuredAt)],
      ["Python",count(py.executed)+" executed · "+count(py.failures)+" failures · "+count(py.errors)+" errors · "+count(py.skipped)+" skipped"+(py.ok?" · Passed":" · Failed")],
      ["JavaScript",!js?"Not executed in this report":js.unparsed?"Runner failed or report format could not be read":
        count(js.tests)+" executed · "+count(js.pass)+" passed · "+count(js.fail)+" failed · "+count(js.skipped)+" skipped"]]);
    const names=detail(panel,"Inspect executed test cases");
    names.append(...[...py.names,...js?.names??[]].map(name=>el("p",name,{class:"section-note"})));
  }else panel.append(note("No test run was recorded with this export."));
  panel.append(el("h2","Which evidence is retrievable"),
    note("Visitors can retrieve the site JSON exports and follow links to the upstream USGS records. USGS query links may return current revisions. The exact input bytes retained at ingestion and the portable checkpoint are operational records outside Pages."),
    el("h2","What these checks measure"),
    note("A populated field can still have scientific uncertainty. Horizontal and depth error depend on the agency and method. The M2.5 selection floor is a query constraint; detection completeness varies by network, geography, and time."),
    note("Missing values reflect optional fields, unverified source reconciliation, or products that were not generated. A zero remains a value. Preferred IDs can change upstream, and alias relationships preserve those claims without proving two records are duplicates."));
}
function science(){
  panel.append(el("h2","Scientific methods across the Observatory"),
    note("Each entry explains what the visualization measures and where interpretation requires care."));
  const list=el("div",undefined,{class:"method-list"});
  for(const [page,route,calculation,limitation] of methods){
    const part=detail(list,page);
    part.append(el("h3","Calculation and encoding"),el("p",calculation),el("h3","Interpretation"),note(limitation));
    if(page==="Earthquake Investigation")
      part.append(link("Browse Seismic Monitor records to open an investigation ↗","../monitor/#records"));
    else part.append(link("Open "+page+" ↗",route));
  }
  list.firstElementChild.open=true;panel.append(list);
}
function licensing(){
  panel.append(el("h2","Source inventory and reuse"),
    note("Dataset terms apply independently of the project's software license. Event-specific manifests carry the contributor, product version, source URL and checksum for downloaded inputs."));
  for(const [name,credit,terms,refs] of sources){
    const entry=detail(panel,name);
    entry.append(el("h3",credit),note(terms));
    const links=el("div",undefined,{class:"links"});
    links.append(...refs.map(([title,url])=>link(title+" ↗",url)));entry.append(links);
  }
  panel.querySelector("details").open=true;
}
const renderers={catalog,engineering,quality,science,sources:licensing};
const tabs=groups.map(([key,name])=>{
  const button=el("button",name,{id:"tab-"+key,type:"button",role:"tab","aria-controls":"panel",tabindex:"-1","aria-selected":"false"});
  button.onclick=()=>open(key);$("tabs").append(button);return button;
});
function open(key,focus=false){
  current=key;
  const index=groups.findIndex(([id])=>id===key);
  for(const [i,button] of tabs.entries()){
    button.setAttribute("aria-selected",String(index===i));button.tabIndex=index===i?0:-1;
  }
  panel.setAttribute("aria-labelledby",tabs[index].id);panel.replaceChildren();renderers[key]();
  const url=new URL(location.href);url.searchParams.set("tab",key);history.replaceState(null,"",url);
  if(focus)tabs[index].focus();
}
$("tabs").onkeydown=e=>{
  if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
  e.preventDefault();
  const index=groups.findIndex(([id])=>id===current);
  const next=e.key==="Home"?0:e.key==="End"?groups.length-1:
    (index+(e.key==="ArrowRight"?1:-1)+groups.length)%groups.length;
  open(groups[next][0],true);
};
const requested=new URLSearchParams(location.search).get("tab");
const initial=groups.some(([id])=>id===requested)?requested:"catalog";
async function start(){
  try{
    const response=await fetch("metadata.json",{cache:"no-cache",signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw new Error("Metadata unavailable");
    metadata=await response.json();
    $("measured").textContent="Evidence measured "+date(metadata.measuredAt)+" · SQLite schema v"+metadata.version;
    showFreshness($("catalog-freshness"),metadata.scope[1]);
  }catch{
    $("measured").textContent="Measured metadata unavailable. Generate it with python methodology_export.py --with-tests.";
  }
  open(initial);
}
start();
