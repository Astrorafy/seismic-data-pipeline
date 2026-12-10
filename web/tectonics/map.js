import {depthColor, plateLabel, unwrapLongitude, wrapLongitude} from "./geology.js";

export function svg(tag, attrs = {}, value) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, field] of Object.entries(attrs)) node.setAttribute(key, field);
  if (value !== undefined) node.textContent = value;
  return node;
}

const world = [-180,-90,360,180];
const tonga = [171, 12, 23, 17];
const shape = points => points.map(([lon,lat], index) => (index ? "L" : "M") + lon + "," + -lat).join("");
const tiles = [-360,0,360];

export function mapView(canvas, {land, plates, boundaries, click, pan}) {
  const layers = ["grid","land","plates","boundaries","events","section","labels"].map(() => svg("g"));
  canvas.append(...layers);
  const [grid, coast, polygons, lines, markers, track, labels] = layers;
  const anchors = plates.map(plate => [plate, plateLabel(plate, 0)]);
  coast.replaceChildren(...tiles.map(shift=>svg("path",{d:land,class:"coast",transform:"translate("+(shift-180)+" -90) scale(.4)","fill-rule":"evenodd"})));
  const plateNodes = tiles.flatMap(shift=>plates.map(plate=>svg("path",{
    d:plate.polygons.map(poly=>poly.map(ring=>shape(ring)+"Z").join("")).join(""),
    "data-plate":plate.id,class:"plate",transform:"translate("+shift+" 0)","fill-rule":"evenodd",
  })));
  polygons.append(...plateNodes);
  lines.replaceChildren(...tiles.flatMap(shift=>boundaries.features.map(feature=>svg("path",{
    d:shape(feature.geometry.coordinates),class:feature.properties.Type==="subduction"?"boundary subduction":"boundary",
    transform:"translate("+shift+" 0)",
  }))));
  let view = [...world], state, start;
  const refresh = () => {
    canvas.setAttribute("viewBox", view.join(" "));
    if (!state) return;
    const [x,y,w,h] = view;
    const center = x+w/2;
    const pixel = w / Math.max(260, canvas.clientWidth);
    const step = w > 100 ? 30 : w > 34 ? 10 : 5;
    const paths = [];
    for (let at=Math.ceil(x/step)*step;at<=x+w;at+=step) paths.push("M"+at+","+y+"v"+h);
    for (let at=Math.ceil(y/step)*step;at<=y+h;at+=step) paths.push("M"+x+","+at+"h"+w);
    grid.replaceChildren(svg("path",{d:paths.join(""),class:"map-grid"}));
    for (const node of plateNodes) node.classList.toggle("active",node.dataset.plate===state.plate);
    lines.style.display=state.boundaries?"":"none";
    markers.replaceChildren(...(state.quakes ? state.events.flatMap(event=>{
      const lon=unwrapLongitude(event.longitude,center), lat=-event.latitude;
      if(lon<x||lon>x+w||lat<y||lat>y+h) return [];
      return [svg("circle",{cx:lon,cy:lat,r:pixel*(event.id===state.selected?5:2.0),fill:depthColor(event.depth_km),
        class:"quake"+(event.id===state.selected?" selected":""),"data-event":event.id})];
    }) : []));
    const overlays=[];
    if(state.section) {
      const count=64, middle=state.section.point(state.section.length/2).lon;
      const sectionPoints=offset=>Array.from({length:count+1},(_,i)=>{
        const point=state.section.point(state.section.length*i/count,offset);
        return [unwrapLongitude(point.lon,middle),point.lat];
      });
      const middleLine=sectionPoints(0);
      const sides=[...sectionPoints(state.width/2),...sectionPoints(-state.width/2).reverse()];
      for(const shift of tiles) {
        const transform="translate("+shift+" 0)";
        overlays.push(svg("path",{d:shape(sides)+"Z",class:"corridor",transform}),svg("path",{d:shape(middleLine),class:"transect",transform}));
      }
    }
    for(const [index, point] of state.endpoints.entries()) {
      if(!point) continue;
      const longitude=unwrapLongitude(point.lon,center);
      overlays.push(svg("circle",{cx:longitude,cy:-point.lat,r:4*pixel,class:"endpoint"}),
        svg("text",{x:longitude+6*pixel,y:-point.lat+3*pixel,"font-size":11*pixel,class:"map-label"},index?"B":"A"));
    }
    track.replaceChildren(...overlays);
    const positions=[];
    labels.replaceChildren(...anchors.flatMap(([plate, choices])=>{
      const visible=choices.map(candidate=>({...candidate,lon:unwrapLongitude(candidate.lon,center)}))
        .find(({lon,lat,area})=>lon>x && lon<x+w && -lat>y && -lat<y+h
          && (plate.id===state.plate || area>w*h*.009));
      if(!visible) return [];
      if(plate.id!==state.plate && positions.some(([lon,lat])=>Math.abs(lon-visible.lon)<pixel*55 && Math.abs(lat-visible.lat)<pixel*16)) return [];
      positions.push([visible.lon,visible.lat]);
      return [svg("text",{x:visible.lon,y:-visible.lat,"font-size":11*pixel,"text-anchor":"middle",class:"map-label"},
        w>100 && visible.area<950 ? plate.id : plate.name)];
    }));
  };
  function updateView(next) {
    view=next;
    view[0]=wrapLongitude(view[0]+view[2]/2)-view[2]/2;
    view[1]=Math.max(-90,Math.min(90-view[3],view[1]));
    refresh();
  }
  const coords=event=>new DOMPoint(event.clientX,event.clientY).matrixTransform(canvas.getScreenCTM().inverse());
  canvas.addEventListener("pointerdown",event=>{
    if(event.button!==0) return;
    start={x:event.clientX,y:event.clientY,view:[...view], moved:false};
  });
  canvas.addEventListener("pointermove",event=>{
    if(!start) return;
    const dx=event.clientX-start.x,dy=event.clientY-start.y;
    if(!start.moved && Math.hypot(dx,dy)<6) return;
    start.moved=true;
    canvas.setPointerCapture(event.pointerId);
    const scale=canvas.getScreenCTM().a;
    updateView([start.view[0]-dx/scale,start.view[1]-dy/scale,start.view[2],start.view[3]]);
  });
  canvas.addEventListener("pointercancel",()=>{start=null;});
  canvas.addEventListener("pointerup",event=>{
    const moved=start?.moved;
    start=null;
    if(moved || event.button!==0) return;
    const point=coords(event);
    if(point.x<view[0]||point.y<view[1]||point.x>view[0]+view[2]||point.y>view[1]+view[3]) return;
    click({lat:-point.y,lon:wrapLongitude(point.x)},event.target.dataset);
  });
  canvas.addEventListener("keydown",event=>{
    const offsets={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if(!offsets[event.key]) return;
    event.preventDefault();
    const [dx,dy]=offsets[event.key];
    updateView([view[0]+dx*view[2]*.1,view[1]+dy*view[3]*.1,view[2],view[3]]);
    pan?.();
  });
  new ResizeObserver(refresh).observe(canvas);
  return {
    render(next){state=next;refresh();},
    world(){updateView([...world]);},
    tonga(){updateView([...tonga]);},
    zoom(factor){
      const w=Math.min(360,Math.max(8,view[2]*factor)),h=Math.min(180,view[3]*w/view[2]);
      updateView([view[0]+(view[2]-w)/2,view[1]+(view[3]-h)/2,w,h]);
    },
  };
}
