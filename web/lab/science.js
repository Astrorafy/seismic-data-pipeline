export const DAY=86400000;
export const EARTH=6371;
const rad=Math.PI/180;
export const energy=m=>10**(5.24+1.44*m);
export const energyRatio=(a,b)=>10**(1.44*(b-a));
export function travel(distance,vp,vs){
  if(![distance,vp,vs].every(Number.isFinite)||distance<0||vs<=0||vp<=vs)return null;
  return {p:distance/vp,s:distance/vs,lag:distance*(1/vs-1/vp)};
}
export function stationDistance(lag,vp,vs){
  const unit=travel(1,vp,vs);
  return unit&&Number.isFinite(lag)&&lag>=0?lag/unit.lag:null;
}
function solve(xx,xy,yy,x,y){
  const det=xx*yy-xy*xy;
  return det>1e-7*(xx+yy)**2?[(yy*x-xy*y)/det,(xx*y-xy*x)/det]:null;
}
export function locate(stations){
  if(stations.length<3||stations.some(s=>![s.x,s.y,s.distance].every(Number.isFinite)||s.distance<0))return null;
  const first=stations[0];
  let xx=0,xy=0,yy=0,bx=0,by=0;
  for(const s of stations.slice(1)){
    const x=2*(s.x-first.x),y=2*(s.y-first.y);
    const b=first.distance**2-s.distance**2+s.x**2+s.y**2-first.x**2-first.y**2;
    xx+=x*x;xy+=x*y;yy+=y*y;bx+=x*b;by+=y*b;
  }
  const initial=solve(xx,xy,yy,bx,by);
  if(!initial)return null;
  let [x,y]=initial;
  const cost=(a,b)=>stations.reduce((sum,s)=>sum+(Math.hypot(a-s.x,b-s.y)-s.distance)**2,0);
  for(let iteration=0;iteration<30;iteration++){
    xx=xy=yy=bx=by=0;
    for(const s of stations){
      const dx=x-s.x,dy=y-s.y,d=Math.hypot(dx,dy);
      if(!d)continue;
      const a=dx/d,b=dy/d,r=s.distance-d;
      xx+=a*a;xy+=a*b;yy+=b*b;bx+=a*r;by+=b*r;
    }
    const change=solve(xx,xy,yy,bx,by);
    if(!change||Math.hypot(...change)<1e-7)break;
    const previous=cost(x,y);
    for(let fraction=1;fraction>=1/128;fraction/=2){
      const a=x+fraction*change[0],b=y+fraction*change[1];
      if(cost(a,b)<previous){x=a;y=b;break;}
    }
  }
  return {x,y,rms:Math.sqrt(cost(x,y)/stations.length)};
}

export const layers=[
  {name:"Crust",outer:6371,inner:6336,p:6.5,s:3.6,color:"#899a9e"},
  {name:"Mantle",outer:6336,inner:3480,p:10,s:5.5,color:"#af684e"},
  {name:"Liquid outer core",outer:3480,inner:1221,p:8,s:0,color:"#c79551"},
  {name:"Solid inner core",outer:1221,inner:0,p:11,s:3.5,color:"#edd390"},
];
export function ray(phase,takeoff){
  if(!["p","s"].includes(phase)||takeoff<0||takeoff>=90||!Number.isFinite(takeoff))return null;
  const p=EARTH*Math.sin(takeoff*rad)/layers[0][phase];
  let angle=0, stop="turns within model", deepest="Crust";
  const inward=[{r:EARTH,angle:0}];
  for(const [i,layer] of layers.entries()){
    const b=p*layer[phase];
    const bottom=Math.max(b,layer.inner);
    if(!layer[phase]||b>layer.outer){stop=!layer[phase]?"S blocked by liquid · reflected path":"Critical reflection at "+layer.name;break;}
    deepest=layer.name;
    angle+=Math.acos(Math.min(1,b/layer.outer))-
      (bottom===0?0:Math.acos(Math.min(1,b/bottom)));
    inward.push({r:bottom,angle});
    if(b>=layer.inner||i===layers.length-1)break;
  }
  const points=[...inward,...inward.slice(0,-1).reverse().map(point=>({r:point.r,angle:2*angle-point.angle}))];
  const receiver=Math.acos(Math.max(-1,Math.min(1,Math.cos(2*angle))))/rad;
  return {points,receiver,deepest,stop};
}
export function observedShadow(degrees){
  return {p:degrees>=103&&degrees<=142,s:degrees>=103};
}
export function distanceKm(a,b){
  const lat=(b.lat-a.lat)*rad,lon=(b.lon-a.lon)*rad;
  const h=Math.sin(lat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(lon/2)**2;
  return 2*EARTH*Math.asin(Math.min(1,Math.sqrt(h)));
}
export function daily(events,origin,days){
  const counts=Array(days).fill(0);
  for(const event of events){
    const i=Math.floor((event.time-origin)/DAY);
    if(i>=0&&i<days)counts[i]++;
  }
  return counts;
}
export function omoriIntegral(start,end,p,c){
  if(start<0||end<=start||c<=0||!Number.isFinite(p))return NaN;
  const q=1-p;
  return Math.abs(q)<1e-8?Math.log((end+c)/(start+c)):((end+c)**q-(start+c)**q)/q;
}
export function fitOmori(counts,skip=1,c=.1){
  const total=counts.slice(skip).reduce((sum,n)=>sum+n,0);
  if(total<30||counts.length-skip<7||counts.slice(skip).filter(n=>n>0).length<3)return null;
  let best=null;
  for(let index=0;index<=200;index++){
    const p=index/100;
    const weights=counts.slice(skip).map((_,i)=>omoriIntegral(i+skip,i+skip+1,p,c));
    const sum=weights.reduce((acc,w)=>acc+w,0);
    const k=total/sum;
    const predicted=weights.map(w=>w*k);
    const score=predicted.reduce((acc,n,i)=>acc+(counts[i+skip]?counts[i+skip]*Math.log(n):0),0);
    if(!best||score>best.score)best={p,k,c,predicted,score,total,boundary:index===0||index===200};
  }
  return best;
}
export function magnitudeBins(values){
  const counts=new Map();
  for(const mag of values.filter(Number.isFinite)){
    const tick=Math.floor(mag*10+.5+1e-8);
    counts.set(tick,(counts.get(tick)??0)+1);
  }
  if(!counts.size)return [];
  const ticks=[...counts.keys()].sort((a,b)=>a-b);
  let cumulative=values.filter(Number.isFinite).length;
  return Array.from({length:ticks.at(-1)-ticks[0]+1},(_,i)=>{
    const tick=ticks[0]+i,count=counts.get(tick)??0;
    const row={m:tick/10,count,cumulative};cumulative-=count;return row;
  });
}
export function gutenbergRichter(bins,mc){
  const tail=bins.filter(row=>row.m>=mc-1e-9);
  const n=tail[0]?.cumulative??0;
  const occupied=tail.filter(row=>row.count);
  if(n<50||occupied.length<5||occupied.at(-1).m-occupied[0].m<.4999)return {n,fit:null};
  const mean=tail.reduce((sum,row)=>sum+row.m*row.count,0)/n;
  const delta=mean-mc;
  const b=Math.log10(1+.1/delta)/.1;
  return {n,fit:{a:Math.log10(n)+b*mc,b}};
}
