import {test} from "node:test";
import assert from "node:assert/strict";
import {utcPartialDays, partialDayNote} from "../web/observation-window.js";
import {verifyEventId} from "../web/hazards/event-lookup.js";

test("partial UTC dates respect exact boundaries, offsets and active date filters", () => {
  const start="2025-01-01T19:00:00-05:00", end="2025-01-04T12:00:00Z";
  assert.deepEqual(utcPartialDays(start,end),["2025-01-04"]);
  assert.deepEqual(utcPartialDays("2025-01-01T10:00:00Z",end,"2025-01-02","2025-01-03"),[]);
  assert.deepEqual(utcPartialDays("2025-01-04T01:00:00Z",end),["2025-01-04"]);
  assert.deepEqual(utcPartialDays("2025-01-04T00:00:00Z","2025-01-04T23:59:59.999Z"),[]);
  assert.match(partialDayNote(["2025-01-04"]),/Partial UTC observation day/);
});
test("USGS lookup confirms returned canonical identifiers and exact aliases only", async () => {
  const record=(id,aliases,type="earthquake")=>({type:"Feature",id,properties:{type,ids:aliases,title:"Catalog event"}});
  const result=await verifyEventId("alias", async url=>{
    assert.equal(url.origin,"https://earthquake.usgs.gov");
    assert.equal(url.searchParams.get("eventid"),"alias");
    return Response.json(record("canonical",",alias,canonical,"));
  });
  assert.deepEqual(result,{state:"verified",id:"canonical",title:"Catalog event"});
  assert.equal((await verifyEventId("alias",async()=>Response.json(record("canonical",",different-alias,")))).state,"unverified");
  assert.equal((await verifyEventId("alias",async()=>Response.json(record("canonical",",alias,","quarry blast")))).state,"unverified");
});
test("USGS lookup distinguishes invalid input, absence and upstream failure", async () => {
  assert.equal((await verifyEventId("../../bad",()=>assert.fail("Unexpected request"))).state,"invalid");
  assert.equal((await verifyEventId(null,()=>assert.fail("Unexpected request"))).state,"invalid");
  assert.equal((await verifyEventId("alias",async()=>new Response(null,{status:404}))).state,"not-found");
  assert.equal((await verifyEventId("alias",async()=>new Response(null,{status:503}))).state,"unverified");
  assert.equal((await verifyEventId("alias",async()=>{throw new Error("offline");})).state,"unverified");
});
