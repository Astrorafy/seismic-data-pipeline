import {svg} from "../tectonics/map.js";
export {svg};
export const node=(tag,value,attrs={})=>{
  const el=document.createElement(tag);
  if(value!==undefined)el.textContent=value;
  for(const [key,val] of Object.entries(attrs))el.setAttribute(key,val);
  return el;
};
export const number=(value,digits=2)=>Number.isFinite(value)?value.toLocaleString("en",{maximumFractionDigits:digits}):"Unavailable";
export const button=(label,run,attrs={})=>{
  const el=node("button",label,{type:"button",...attrs});el.onclick=run;return el;
};
export function field(host,label,{id,type="range",min,max,step,value,options},run){
  const item=node("label",undefined,{class:"field",for:id}),title=node("span",label);
  item.append(title);
  const input=node(options?"select":"input",undefined,{id});
  if(options)input.append(...options.map(([value,label])=>new Option(label,value)));
  else{
    input.type=type;
    for(const [k,v] of Object.entries({min,max,step}))if(v!==undefined)input[k]=v;
  }
  input.value=value;
  item.append(input);
  if(type==="range"&&!options){
    const measurement=node("strong",value);
    title.append(" · ",measurement);
    input.addEventListener("input",()=>{measurement.textContent=input.value;});
  }
  input.addEventListener(type==="range"&&!options?"input":"change",()=>run(input.value,input));
  host.append(item);return input;
}
export const plotPath=points=>points.map(([x,y],i)=>(i?"L":"M")+x+","+y).join("");
export function figure(host,label,width=640,height=360,id=""){
  const fig=node("figure",undefined,{class:"figure"});
  const chart=svg("svg",{viewBox:`0 0 ${width} ${height}`,class:"lab-chart",role:"img","aria-label":label});
  if(id)chart.id=id;
  const caption=node("figcaption");
  fig.append(chart,caption);host.append(fig);return {chart,caption};
}
export function axes(chart,{xMin=0,xMax,yMin=0,yMax,xTicks,yTicks,xLabel,yLabel,width=640,height=330}){
  const left=63,right=width-20,top=18,bottom=height-52;
  const x=v=>left+(v-xMin)/(xMax-xMin)*(right-left);
  const y=v=>bottom-(v-yMin)/(yMax-yMin)*(bottom-top);
  for(const tick of xTicks){
    const [v,label]=Array.isArray(tick)?tick:[tick,number(tick)];
    chart.append(svg("path",{d:`M${x(v)},${top}V${bottom}`,class:"gridline"}),
      svg("text",{x:x(v),y:bottom+17,"text-anchor":"middle"},label));
  }
  for(const tick of yTicks){
    const [v,label]=Array.isArray(tick)?tick:[tick,number(tick)];
    chart.append(svg("path",{d:`M${left},${y(v)}H${right}`,class:"gridline"}),
      svg("text",{x:left-7,y:y(v)+4,"text-anchor":"end"},label));
  }
  chart.append(svg("path",{d:`M${left},${top}V${bottom}H${right}`,class:"axis"}),
    svg("text",{x:(left+right)/2,y:height-10,"text-anchor":"middle"},xLabel),
    svg("text",{transform:`translate(15 ${(top+bottom)/2}) rotate(-90)`,"text-anchor":"middle"},yLabel));
  return {x,y,bottom,left,right,top};
}
export function lines(count,max,min=0){return Array.from({length:count+1},(_,i)=>min+(max-min)*i/count);}
