"use strict";
const a=require("node:assert/strict"),{deriveClosedFixture}=require("./algebra");
const m=(kind,n)=>({kind,n}),check={kind:"semantic-check",law:"end-of-row"};
// The local source's endpoint law is a known geometry, independent of
// memory bytes: 16 cells, 8 rows, 4 units per cell.
const geometry=Object.freeze({cells:16n,rows:8n,units:4n});
const laws=new Map([["end-of-row",geometry.cells*geometry.rows*geometry.units]]);
const domain=new Set(["normal","alternate"]);
const normal={name:"normal",ops:[m("multiply",3n),m("add",7n),check]};
const alternate={name:"alternate",ops:[m("add",7n),m("multiply",3n),m("add",-14n),check]};
const base={paths:[normal,alternate],domain,localLaws:laws};
const seed=deriveClosedFixture(base);
a.equal(seed,0xaaaaab53n);
const mask=0xffffffffn;
// Independent verification of the equation of both original alternatives.
a.equal((3n*seed+7n)&mask,512n);
a.equal((3n*(seed+7n)-14n)&mask,512n);
const replace=ops=>({...base,paths:[normal,{...alternate,ops}]});
a.equal(deriveClosedFixture(replace([m("multiply",2n),check])),null);  // two modulo roots.
a.equal(((256n*2n)&mask),512n);a.equal(((0x80000100n*2n)&mask),512n);
a.equal(deriveClosedFixture(replace([m("overwrite",1n),m("add",511n),check])),null);
a.equal(deriveClosedFixture(replace([m("multiply",3n),m("add",8n),check])),null);
a.equal(deriveClosedFixture(replace([m("multiply",3n),{kind:"observed-value",value:512n}])),null);
a.equal(deriveClosedFixture({...base,paths:[normal]}),null);
a.equal(deriveClosedFixture({...base,localLaws:new Map()}),null);
a.equal(deriveClosedFixture(replace([{kind:"unproved-alias"},...alternate.ops])),null);
console.log("PASS independent geometry derives one modular seed; reject even ambiguity, overwrite, contradictory/missing paths, observation, absent law and alias");
