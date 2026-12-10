import {svg} from "../tectonics/map.js";
import {colorIndex, sample, scales, wrapTo} from "./science.js";

const ns="http://www.w3.org/2000/svg";
const fmt=new Intl.NumberFormat("en",{maximumFractionDigits:3});
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));

export function drawCoast(host,land,center) {
  if(!land)return;
  const offset=Math.round(center/360)*360;
  for(const shift of [offset-360,offset,offset+360])host.append(svg("path",{d:land,transform:"translate("+(shift-180)+" -90) scale(.4)",
    fill:"none",stroke:"#162d47","stroke-width":1.15,"vector-effect":"non-scaling-stroke","pointer-events":"none"}));
}

function raster(grid,scale){
  const [[a,b,nx],[c,d,ny]]=grid.axes;
  const canvas=document.createElement("canvas");
  canvas.width=nx;canvas.height=ny;
  const ctx=canvas.getContext("2d"), image=ctx.createImageData(nx,ny);
  const colors=scale.colors.map(rgb);
  for(const [i,value] of grid.values.entries()){
    if(value==null)continue;
    let x=i%nx,y=Math.floor(i/nx);
    if(a>b)x=nx-1-x;
    if(c<d)y=ny-1-y;
    const k=(y*nx+x)*4;
    image.data.set([...colors[colorIndex(value,scale)],255],k);
  }
  ctx.putImageData(image,0,0);
  const dx=Math.abs(b-a)/(nx-1),dy=Math.abs(d-c)/(ny-1);
  return svg("image",{x:Math.min(a,b)-dx/2,y:-Math.max(c,d)-dy/2,width:Math.abs(b-a)+dx,height:Math.abs(d-c)+dy,
    preserveAspectRatio:"none",href:canvas.toDataURL(),"image-rendering":"pixelated"});
}

export function createMap(host,readout) {
  let state, view, cursor, initial, start;
  const viewport=svg("g");
  host.append(viewport);
  const wrap=lon=>wrapTo(lon,(initial[0]+initial[2]/2));
  function update(message=true){
    host.setAttribute("viewBox",view.join(" "));
    let marker=host.querySelector("#sample-marker");
    marker.setAttribute("cx",cursor[0]); marker.setAttribute("cy",-cursor[1]);
    marker.setAttribute("r",5*view[2]/Math.max(250,host.clientWidth));
    if(message){
      const value=sample(state.grid,...cursor);
      readout.textContent=fmt.format(wrapTo(cursor[0],0))+"° longitude, "+fmt.format(cursor[1])+"° latitude · "+
        (value===null?"No valid model sample":fmt.format(value)+" "+state.grid.units+" modeled");
    }
  }
  function plot(){
    const {grid,metric,event,cells,land}=state;
    const center=initial[0]+initial[2]/2;
    const clip=svg("clipPath",{id:"shake-extent"});
    clip.append(svg("rect",{x:initial[0],y:initial[1],width:initial[2],height:initial[3]}));
    const base=svg("g",{"clip-path":"url(#shake-extent)"});
    base.append(raster(grid,scales[metric]));
    drawCoast(base,land,center);
    const markerSize=initial[2]/235;
    for(const cell of cells){
      const lon=wrap(cell.lon);
      if(cell.suspect||sample(grid,lon,cell.lat)===null)continue;
      const point=svg("circle",{cx:lon,cy:-cell.lat,r:markerSize,fill:"#0b2037","fill-opacity":.35,stroke:"#fff", "stroke-width":1.1,
        "vector-effect":"non-scaling-stroke","data-dyfi":cell.cdi});
      point.append(svg("title",{},cell.name+" · CDI "+cell.cdi+" · "+cell.responses+" reports"));
      point.addEventListener("click",e=>{
        e.stopPropagation();
        cursor=[lon,cell.lat];update();
        readout.textContent=cell.name+" · CDI "+cell.cdi+" ("+cell.responses+" reports) · "+readout.textContent;
      });
      base.append(point);
    }
    const lon=wrap(event.lon),lat=-event.lat,r=markerSize*2.2;
    const epicenter=svg("path",{d:`M${lon-r},${lat}h${2*r}M${lon},${lat-r}v${2*r}`,stroke:"#141425",
      "stroke-width":2.5,"vector-effect":"non-scaling-stroke","pointer-events":"none"});
    epicenter.append(svg("title",{},"Reported epicenter"));
    base.append(epicenter,svg("circle",{id:"sample-marker",fill:"none",stroke:"#fff","stroke-width":1.6,
      "vector-effect":"non-scaling-stroke","pointer-events":"none"}));
    viewport.replaceChildren(clip,base);
    update();
  }
  function set(next){
    const changed=next.grid!==state?.grid;
    state=next;
    if(changed){
      const [[w,e],[s,n]]=next.grid.axes;
      initial=[Math.min(w,e),-Math.max(s,n),Math.abs(e-w),Math.abs(n-s)];
      view=[...initial];
      const longitude=wrap(next.event.lon);
      cursor=sample(next.grid,longitude,next.event.lat)===null?[initial[0]+initial[2]/2,-initial[1]-initial[3]/2]:[longitude,next.event.lat];
    }
    plot();
  }
  function constrain(){
    view[0]=Math.max(initial[0],Math.min(view[0],initial[0]+initial[2]-view[2]));
    view[1]=Math.max(initial[1],Math.min(view[1],initial[1]+initial[3]-view[3]));
  }
  function coordinate(e){
    return new DOMPoint(e.clientX,e.clientY).matrixTransform(host.getScreenCTM().inverse());
  }
  host.addEventListener("pointerdown",e=>{if(view&&e.button===0) start={x:e.clientX,y:e.clientY,view:[...view],moved:false};});
  host.addEventListener("pointermove",e=>{
    if(!start)return;
    const dx=e.clientX-start.x,dy=e.clientY-start.y;
    if(!start.moved&&Math.hypot(dx,dy)<7)return;
    start.moved=true;host.setPointerCapture(e.pointerId);
    const scale=host.getScreenCTM().a;
    view[0]=start.view[0]-dx/scale;view[1]=start.view[1]-dy/scale;constrain();update(false);
  });
  host.addEventListener("pointercancel",()=>{start=null;});
  host.addEventListener("pointerup",e=>{
    if(!start)return;
    const moved=start.moved;start=null;
    if(moved||e.target.hasAttribute("data-dyfi"))return;
    const point=coordinate(e);
    cursor=[point.x,-point.y];update();
  });
  host.addEventListener("keydown",e=>{
    const moves={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]};
    if(!view||!moves[e.key])return;
    e.preventDefault();
    const [x,y]=moves[e.key];
    cursor=[Math.max(view[0],Math.min(view[0]+view[2],cursor[0]+x*view[2]/25)),
      Math.max(-view[1]-view[3],Math.min(-view[1],cursor[1]+y*view[3]/25))];update();
  });
  return {
    set, clear(){state=view=start=null;viewport.replaceChildren();readout.textContent="";},
    zoom(factor){
      if(!view)return;
      const ratio=Math.max(.12,Math.min(1,view[2]*factor/initial[2]));
      const w=ratio*initial[2],h=ratio*initial[3];
      view=[view[0]+(view[2]-w)/2,view[1]+(view[3]-h)/2,w,h];constrain();update(false);
    },
    reset(){if(initial&&view){view=[...initial];update(false);}},
  };
}

export function groundImage(model,land){
  const [west,east,south,north]=model.extent??[];
  if(![west,east,south,north].every(Number.isFinite)||east<=west||north<=south)return null;
  const graphic=document.createElementNS(ns,"svg");
  graphic.setAttribute("viewBox",[west,-north,east-west,north-south].join(" "));
  graphic.setAttribute("role","img");
  graphic.setAttribute("aria-label", model.title+" ground failure model");
  drawCoast(graphic,land,(west+east)/2);
  graphic.append(svg("image",{href:model.image,x:west,y:-north,width:east-west,height:north-south,preserveAspectRatio:"none"}));
  return graphic;
}
