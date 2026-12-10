#!/usr/bin/env node
"use strict";

// Compare reset-cold completed-frame telemetry using independently specified
// capture coordinates. A raster token is the visible frame; a state token is
// sampled after stepping, and may belong to a different guest phase. Never
// search for a best offset or treat a shifted comparison as same-frame parity.
const fs = require("node:fs");
const VERSION = "gba-frame-witness/v1";
const MAX = 16384;
const NAT = n => Number.isSafeInteger(n) && n > 0;
const SHA = s => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const SOURCE = s => typeof s === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(s) &&
    !Object.hasOwn(Object.prototype, s);
const keysAre = (o, keys) => o && typeof o === "object" && !Array.isArray(o) &&
    Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));

function parse(trace) {
    if (!keysAre(trace, ["schema", "anchor", "lanes", "frames"]) || trace.schema !== VERSION ||
        trace.anchor !== "reset" || !Array.isArray(trace.frames) ||
        !trace.frames.length || trace.frames.length > MAX || !Array.isArray(trace.lanes) ||
        !trace.lanes.length || trace.lanes.length > 16 || !trace.lanes.every(SOURCE) ||
        new Set(trace.lanes).size !== trace.lanes.length)
        throw Error("invalid reset-cold frame trace");
    for (let i = 0; i < trace.frames.length; i++) {
        const f = trace.frames[i];
        if (!keysAre(f, ["frame", "raster", "state", "hostKeys"]) || f.frame !== i + 1 || !SHA(f.raster) ||
            !keysAre(f.state, trace.lanes) || !trace.lanes.every(l => SHA(f.state[l])) ||
            !Number.isInteger(f.hostKeys) || f.hostKeys < 0 || f.hostKeys > 1023)
            throw Error(`invalid or missing completed frame ${i+1}`);
    }
}

function compare(reference, actual, mapping) {
    parse(reference);
    parse(actual);
    const {lanes} = reference;
    if (lanes.length !== actual.lanes.length || !lanes.every(l => actual.lanes.includes(l)))
        throw Error("incompatible state lanes");
    if (!keysAre(mapping, ["actualStart", "rasterReferenceStart", "stateReferenceStart", "count"]) ||
        !Object.values(mapping).every(NAT) || mapping.count > MAX)
        throw Error("invalid explicit mapping");
    const {actualStart, rasterReferenceStart, stateReferenceStart, count} = mapping;
    const ras = compareChannel("raster", rasterReferenceStart, []);
    const state = compareChannel("state", stateReferenceStart, lanes);
    const input = compareChannel("hostKeys", stateReferenceStart, []);
    return {schema: VERSION, mapping, shiftedRaster: rasterReferenceStart !== actualStart,
        shiftedState: stateReferenceStart !== actualStart, raster: ras, state, hostKeysAtStateMapping: input,
        status: [ras, state, input].some(c => c.firstMissing) ? "incomplete" :
            [ras, state, input].some(c => c.firstDifference) ? "different" : "matched-observations"};

    function compareChannel(kind, refStart, stateLanes) {
        const result = {pairs: 0, matched: 0, referenceTransitions: 0, firstDifference: null, firstMissing: null};
        let prev = null;
        for (let i = 0; i < count; i++) {
            const actualFrame = actualStart + i, referenceFrame = refStart + i;
            const a = actual.frames[actualFrame - 1], r = reference.frames[referenceFrame - 1];
            if (!a || !r) {
                result.firstMissing = {actualFrame, referenceFrame, actualMissing: !a, referenceMissing: !r};
                break;
            }
            result.pairs++;
            if (prev && different(prev, r).length) result.referenceTransitions++;
            const differingFields = different(a, r);
            if (!differingFields.length) result.matched++;
            else if (!result.firstDifference) result.firstDifference = {actualFrame, referenceFrame, fields: differingFields};
            prev = r;
        }
        return result;
        function different(a, r) {
            if (kind !== "state") return a[kind] === r[kind] ? [] : [kind];
            return stateLanes.filter(l => a.state[l] !== r.state[l]);
        }
    }
}

if (require.main === module) {
    try {
        const [reference, actual, actualStart, rasterReferenceStart, stateReferenceStart, count, extra] = process.argv.slice(2);
        const inputs = [actualStart, rasterReferenceStart, stateReferenceStart, count];
        if (!reference || !actual || extra || !inputs.every(x => /^[1-9][0-9]*$/.test(x ?? "")))
            throw Error("usage: gba-frame-phase-witness.js REFERENCE.json ACTUAL.json ACT_START REF_RASTER_START REF_STATE_START COUNT");
        const [a,r,s,n] = inputs.map(Number);
        const load = p => JSON.parse(fs.readFileSync(p, "utf8"));
        const report = compare(load(reference), load(actual),
            {actualStart:a, rasterReferenceStart:r, stateReferenceStart:s, count:n});
        console.log(JSON.stringify(report, null, 2));
        process.exitCode = report.status === "matched-observations" ? 0 : 1;
    } catch (e) { console.error(e.message); process.exitCode = 2; }
}
module.exports = {compare};
