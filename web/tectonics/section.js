import {svg} from "./map.js";
import {depthColor} from "./geology.js";

const number = new Intl.NumberFormat("en", {maximumFractionDigits: 1});

export function drawSection(host, section, events, model, selected, onSelect) {
  host.replaceChildren();
  if (!section) return null;
  const width = Math.max(265, host.clientWidth), height = width < 440 ? 290 : 335;
  const left = width < 440 ? 49 : 60, right = 18, top = 20, bottom = height - 54;
  const horizontal = width-left-right, vertical = bottom-top;
  const minimum = Math.min(0, Math.floor(Math.min(0,...events.map(event=>event.depth_km),...model.map(point=>point.depth??0)) / 25)*25);
  const maxValue = Math.max(50,...events.map(event=>event.depth_km),...model.map(point=>point.depth??0));
  const step = maxValue > 350 ? 100 : maxValue > 150 ? 50 : 25;
  const maximum = Math.ceil(maxValue/step)*step;
  const x = distance=>left+distance/section.length*horizontal;
  const y = depth=>top+(depth-minimum)/(maximum-minimum)*vertical;
  const canvas=svg("svg",{viewBox:"0 0 "+width+" "+height,"aria-label":"Hypocenter cross-section. Arrow keys browse earthquakes, Enter opens event context.",role:"group"});
  for(let depth=Math.ceil(minimum/step)*step;depth<=maximum;depth+=step) {
    canvas.append(svg("path",{d:"M"+left+","+y(depth)+"H"+(width-right),class:depth===0?"section-axis":"section-grid"}),
      svg("text",{x:left-7,y:y(depth)+4,"text-anchor":"end"},String(depth)));
  }
  const divisions=width<440?3:5;
  for(let index=0;index<=divisions;index++) {
    const distance=section.length*index/divisions;
    canvas.append(svg("path",{d:"M"+x(distance)+","+top+"V"+bottom,class:"section-grid"}),
      svg("text",{x:x(distance),y:bottom+16,"text-anchor":"middle"},number.format(distance)));
  }
  canvas.append(svg("text",{x:left+horizontal/2,y:height-13,"text-anchor":"middle",class:"axis-title"},"Distance from A toward B (km)"),
    svg("text",{transform:"translate(13 "+(top+vertical/2)+") rotate(-90)","text-anchor":"middle",class:"axis-title"},"Depth (km, positive down)"));
  let d="", previous=false;
  for(const point of model) {
    if(point.depth==null){previous=false;continue;}
    d+=(previous?"L":"M")+x(point.distance)+","+y(point.depth);
    previous=true;
  }
  if(d) canvas.append(svg("path",{d,class:"section-slab"}));
  const marks=[];
  const ordered=[...events].sort((a,b)=>a.distance-b.distance);
  for(const [index,event] of ordered.entries()) {
    const description=(event.location??event.id)+" · M"+number.format(event.magnitude)+" · "+number.format(event.depth_km)+" km deep · "+number.format(event.distance)+" km from A";
    const mark=svg("circle",{cx:x(event.distance),cy:y(event.depth_km),r:Math.min(8,2.25+Math.max(0,event.magnitude-2.5)),
      fill:depthColor(event.depth_km),class:"section-event"+(event.id===selected?" selected":""),role:"button",
      tabindex:index===0?0:-1,"data-event":event.id,"aria-label":description});
    mark.append(svg("title",{},description));
    mark.addEventListener("click",()=>onSelect(event));
    mark.addEventListener("keydown",key=>{
      if(key.key==="Enter"||key.key===" "){key.preventDefault();onSelect(event,true);return;}
      const offsets={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1,Home:-index,End:ordered.length-1-index};
      if(!(key.key in offsets)) return;
      key.preventDefault();
      mark.tabIndex=-1;
      const next=marks[Math.max(0,Math.min(ordered.length-1,index+offsets[key.key]))];
      next.tabIndex=0;
      next.focus();
    });
    marks.push(mark);
    canvas.append(mark);
  }
  host.append(canvas);
  return vertical/(maximum-minimum)/(horizontal/section.length);
}
