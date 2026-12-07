"use strict";
const assert = require("node:assert/strict");
const {createHash} = require("node:crypto");
const {compare} = require("../gba-frame-phase-witness");

const hash = x => createHash("sha256").update(String(x)).digest("hex");
const trace = (count, rasterOffset, stateOffset, keysAt) => ({
    schema: "gba-frame-witness/v1", anchor: "reset", lanes: ["objects", "tiles"],
    frames: Array.from({length: count}, (_, i) => ({
        frame: i+1, raster: hash(Math.max(0, i-rasterOffset)),
        state: {objects: hash(Math.max(0, i-stateOffset)), tiles: hash(Math.floor(Math.max(0,i-stateOffset)/2))},
        hostKeys: i >= keysAt ? 16 : 0,
    }))
});
const ref = trace(10,1,2,5), got = trace(8,0,0,3);
const mapped = {actualStart:1, rasterReferenceStart:2, stateReferenceStart:3, count:8};
const shifted = compare(ref, got, mapped);
assert.equal(shifted.status, "matched-observations");
assert(shifted.shiftedRaster && shifted.shiftedState);
assert.equal(shifted.state.matched, 8);
assert.equal(shifted.state.referenceTransitions, 7);
assert.equal(shifted.hostKeysAtStateMapping.matched, 8);
assert.deepEqual(compare(ref, got, {...mapped, rasterReferenceStart:1, stateReferenceStart:1})
    .state.firstDifference, {actualFrame:2, referenceFrame:2, fields:["objects"]});
const mutated = structuredClone(ref);
mutated.frames[2].hostKeys = 16;
assert.equal(compare(mutated, got, mapped).hostKeysAtStateMapping.firstDifference.actualFrame, 1);
mutated.frames[2].state.tiles = hash("bad");
assert.deepEqual(compare(mutated, got, mapped).state.firstDifference.fields, ["tiles"]);
assert.equal(compare(ref, got, {...mapped, count:9}).status, "incomplete");
assert.equal(compare(ref, got, {...mapped, count:9}).state.pairs, 8);
mutated.frames.pop(); mutated.frames[1].frame = 3;
assert.throws(() => compare(mutated, got, mapped), /missing completed frame 2/);
assert.throws(() => compare(ref, got, {...mapped, rasterReferenceStart:0}), /explicit mapping/);
assert.throws(() => compare(ref, {...got, lanes:["__proto__"]}, mapped), /frame trace/);
assert.throws(() => compare(ref, {...got, anchor:"resume"}, mapped), /frame trace/);
console.log("Explicit GBA frame phase witness: separate raster/state phase, independent host input, negative coverage passed.");
