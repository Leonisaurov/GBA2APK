"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const {inspect}=require("./unsigned-walker");
const [path,low,high]=process.argv.slice(2),rom=fs.readFileSync(path);
const from=Number(low)-0x08000000,to=Number(high)-0x08000000;
const plans=inspect(rom,from,to);
assert.equal(plans.length,2);
for(const p of plans){
    assert.equal(p.rows.length,2);
    for(const [location,edit] of [
        [p.compare-0x08000000+(p.cur===5?4:2),x=>x^0x0100],
        [p.returnAt-0x08000000,x=>x^1],
        [(p.rows[0]&~1)-0x08000000+10,_=>0x4700]
    ]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(edit(bad.readUInt16LE(location)),location);
        assert.ok(!inspect(bad,from,to).some(a=>a.site===p.site));
    }
}
console.log("PASS two bounded pointer loops and six branch/return negatives");
