import {test} from "node:test";
import assert from "node:assert/strict";
import {corridorEvents, slabDepth, transect} from "../web/tectonics/geology.js";

test("great-circle corridor crosses the date line and clips its finite ends", () => {
  const section = transect({lat:0,lon:179},{lat:0,lon:-179});
  assert.ok(Math.abs(section.length-222.39)<.01);
  const rows = [{latitude:0,longitude:180,id:"within"},
    {latitude:1,longitude:180,id:"outside-width"},{latitude:0,longitude:178,id:"behind"}];
  assert.deepEqual(corridorEvents(rows,section,200).map(event=>event.id),["within"]);
});

test("slab interpolation preserves unavailable grid cells", () => {
  const grid={west:179,south:0,step:1,rows:2,columns:2,depth_km:[10,20,30,40]};
  assert.equal(slabDepth(grid,{lon:179.5,lat:.5}),25);
  assert.equal(slabDepth({...grid,depth_km:[10,null,30,40]},{lon:179.5,lat:.5}),null);
});
