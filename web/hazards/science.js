export const wrapTo = (longitude, center) => center + ((longitude-center+180)%360+360)%360-180;

export function sample(grid, lon, lat) {
  const [[west,east,nx],[south,north,ny]]=grid.axes;
  const x=(wrapTo(lon,(west+east)/2)-west)/(east-west)*(nx-1);
  const y=(lat-south)/(north-south)*(ny-1);
  if(x < -1e-8 || y < -1e-8 || x > nx-1+1e-8 || y > ny-1+1e-8) return null;
  const i=Math.max(0,Math.min(nx-2,Math.floor(x))), j=Math.max(0,Math.min(ny-2,Math.floor(y)));
  const dx=Math.max(0,Math.min(1,x-i)),dy=Math.max(0,Math.min(1,y-j));
  const a=j*nx+i;
  const corners=[a,a+1,a+nx,a+nx+1].map(k=>grid.values[k]);
  if(!corners.every(Number.isFinite))return null;
  return corners[0]*(1-dx)*(1-dy)+corners[1]*dx*(1-dy)+corners[2]*(1-dx)*dy+corners[3]*dx*dy;
}

export function compareCommunities(grid,cells) {
  const pairs=[];
  for(const cell of cells) {
    if(cell.suspect)continue;
    const mmi=sample(grid,cell.lon,cell.lat);
    if(mmi!==null)pairs.push({...cell,mmi,difference:cell.cdi-mmi});
  }
  return {pairs,meanDifference:pairs.length?pairs.reduce((sum,p)=>sum+p.difference,0)/pairs.length:null};
}

const mmiColors=["#293f60","#49689a","#77a4c4","#a7d6dd","#94cb93","#dfd978","#edb363","#dd8a54","#bd6151","#983f48"];
const motionColors=["#293f60","#46678f","#64a0b4","#8fc5bb","#ddcf84","#e4a45f","#d77954","#ad4f53","#833c51"];
export const scales={
  MMI:{limits:[1.5,2.5,3.5,4.5,5.5,6.5,7.5,8.5,9.5],colors:mmiColors,
    labels:["I · Not felt","II · Weak","III · Weak","IV · Light","V · Moderate","VI · Strong","VII · Very strong","VIII · Severe","IX · Violent","X–XII · Extreme"]},
  PGA:{limits:[.1,.3,1,3,10,20,40,80],colors:motionColors},
  PGV:{limits:[.03,.1,.3,1,3,10,30,100],colors:motionColors},
};
export function colorIndex(value,scale){
  const i=scale.limits.findIndex(limit=>value<limit);
  return i<0?scale.limits.length:i;
}
