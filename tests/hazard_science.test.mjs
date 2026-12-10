import {strict as assert} from "node:assert";
import {test} from "node:test";
import {sample, compareCommunities, colorIndex, scales} from "../web/hazards/science.js";

test("interpolation honors axis order, dateline, edges and masked neighbors", () => {
  const grid={axes:[[179,181,2],[-1,1,2]],values:[2,4,6,8]};
  assert.equal(sample(grid,-180,0),5);
  assert.equal(sample(grid,-179,1),8);
  assert.equal(sample(grid,0,0),null);
  assert.equal(sample({...grid,axes:[[181,179,2],[1,-1,2]]},-179,1),2);
  grid.values[0]=null;
  assert.equal(sample(grid,-180,0),null);
});
test("paired comparison weights each eligible cell equally and preserves zero difference", () => {
  const grid={axes:[[179,181,2],[-1,1,2]],values:[2,4,6,8]};
  const first={lon:-180,lat:0,cdi:4,responses:100};
  const second={lon:-180,lat:0,cdi:6,responses:1};
  const result=compareCommunities(grid,[first,second,{...first,suspect:true},{...second,lat:4}]);
  assert.equal(result.pairs.length,2);
  assert.equal(result.meanDifference,0);
  assert.equal(compareCommunities(grid,[]).meanDifference,null);
  assert.equal(colorIndex(9.5,scales.MMI),9);
});
