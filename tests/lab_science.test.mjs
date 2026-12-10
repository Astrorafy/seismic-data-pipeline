import {strict as assert} from "node:assert";
import {test} from "node:test";
import {DAY,energy,energyRatio,travel,stationDistance,locate,ray,observedShadow,distanceKm,daily,
  omoriIntegral,fitOmori,magnitudeBins,gutenbergRichter} from "../web/lab/science.js";

const near=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<tolerance,`${a} versus ${b}`);
test("USGS empirical energy scale preserves ratios and reversal",()=>{
  near(Math.log10(energy(6)),13.88);
  near(energyRatio(6,7),27.542287033381662);
  near(energyRatio(7,6)*energyRatio(6,7),1);
  assert.equal(energyRatio(6,6),1);
});
test("arrival times and inferred distance are inverse, with physical speed checks",()=>{
  const result=travel(120,6,3);
  assert.deepEqual(result,{p:20,s:40,lag:20});
  near(stationDistance(result.lag,6,3),120);
  assert.equal(travel(20,3,3),null);
  assert.equal(stationDistance(-1,6,3),null);
});
test("trilateration recovers a known source and handles degenerate and noisy geometry",()=>{
  const stations=[[0,0],[30,0],[0,40]].map(([x,y])=>({x,y,distance:Math.hypot(x-12,y-16)}));
  const exact=locate(stations);
  near(exact.x,12);near(exact.y,16);near(exact.rms,0);
  stations[1].distance+=5;
  assert.ok(locate(stations).rms>0);
  assert.equal(locate([{x:0,y:0,distance:1},{x:3,y:0,distance:1},{x:9,y:0,distance:1}]),null);
});
test("radial P crosses inner core, S stops at outer core and observations have separate limits",()=>{
  near(ray("p",0).receiver,180);
  assert.equal(ray("p",0).deepest,"Solid inner core");
  assert.equal(ray("s",0).deepest,"Mantle");
  assert.equal(Math.min(...ray("s",0).points.map(point=>point.r)),3480);
  assert.equal(ray("p",65).deepest,"Crust");
  assert.deepEqual(observedShadow(120),{p:true,s:true});
  assert.deepEqual(observedShadow(160),{p:false,s:true});
  assert.equal(ray("invalid",0),null);
});
test("geographic and day bins handle the dateline and half-open windows",()=>{
  near(distanceKm({lat:0,lon:179},{lat:0,lon:-179}),222.389853,0.001);
  assert.deepEqual(daily([{time:-1},{time:0},{time:DAY-1},{time:DAY},{time:2*DAY}],0,2),[2,1]);
});
test("integrated Omori recovers known p and ignores omitted early counts",()=>{
  near(omoriIntegral(0,1,1,.1),Math.log(11));
  near(omoriIntegral(0,1,0,.1),1);
  const counts=Array.from({length:30},(_,i)=>Math.round(2000*omoriIntegral(i,i+1,1.22,.1)));
  counts[0]=0;
  const fit=fitOmori(counts);
  near(fit.p,1.22,.031);
  near(fit.predicted.reduce((a,b)=>a+b,0),counts.reduce((a,b)=>a+b,0));
  assert.equal(fitOmori([10,0,1,0,0,1,0,0]),null);
});
test("magnitude bins retain zero-count gaps and estimates reject short samples",()=>{
  const bins=magnitudeBins([2.5,2.69,2.71,3]);
  assert.deepEqual(bins.slice(0,3),[
    {m:2.5,count:1,cumulative:4},{m:2.6,count:0,cumulative:3},{m:2.7,count:2,cumulative:3}]);
  assert.equal(gutenbergRichter(bins,2.5).fit,null);
  const known=Array.from({length:30},(_,i)=>Array(Math.round(5000*(1-10**(-.1))*10**(-i*.1))).fill(3+i*.1)).flat();
  const result=gutenbergRichter(magnitudeBins(known),3);
  near(result.fit.b,1,.025);
  near(10**(result.fit.a-3*result.fit.b),result.n,1e-5);
  assert.equal(gutenbergRichter(magnitudeBins(known),7).fit,null);
});
