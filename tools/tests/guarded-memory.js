"use strict";
const assert=require("node:assert/strict");
const {createGuardedMemory}=require("../guarded-memory");
const g=createGuardedMemory(),fallback="state.push('original');";
const a={guard:"x===1",assignment:"state.push('a');"},b={guard:"x===2",assignment:"state.push('b');"};
const execute=(code,x)=>{const state=[];new Function("x","state",code)(x,state);return state;};
const compiled=g.lower(fallback,[["first",a],["second",[a,b]],["absent",null]],"thumb:8");
assert.deepEqual(execute(compiled,1),["a"]);
assert.deepEqual(execute(compiled,2),["b"]);
assert.deepEqual(execute(compiled,3),["original"]);
assert.equal(compiled.match(/x===1/g).length,1);
assert.equal(compiled.match(/original/g).length,1);
const conflict=g.lower(fallback,[["first",a],["disagrees",{...a,assignment:"state.push('wrong');"}],["second",b]],"ram-arm:8");
assert.deepEqual(execute(conflict,1),["original"]);
assert.deepEqual(execute(conflict,2),["b"]);
const overlap={guard:"x>=1",assignment:"state.push('overlap');"};
const blocked=g.lower(fallback,[["wider",overlap],["first",a],
    ["disagrees",{...a,assignment:"state.push('wrong');"}]]);
assert.deepEqual(execute(blocked,1),["original"]);
assert.deepEqual(execute(blocked,2),["overlap"]);
assert.equal(blocked.match(/original/g).length,1);
g.lower(fallback,[["first",a]],"thumb:8");
assert.deepEqual(g.audit(),{scope:"Emitted guarded memory sites only; not runtime coverage or proof of guard disjointness",
    sites:2,multipleSites:1,conflictSites:1,byOwner:{first:1,second:2},conflictExamples:["ram-arm:8"]});
assert.equal(g.lower(null,[["first",a]]),null);
assert.equal(g.lower(fallback,[]),fallback);
assert.throws(()=>g.lower(fallback,[["bad",{guard:"",assignment:"bad"}]]),/Prueba de memoria inválida/);
console.log("PASS independent guarded readers compose, preserve fallback, and reject an exact conflict");
