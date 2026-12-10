"use strict";
const assert=require("node:assert/strict"), {extract}=require("./extract");
function fragment({a=3,raw=2,h=0,b=4,tmp=5,io=0x04000130,addr=0x03002002,
    bits=10,not=15,increment=2}={}) {
    return [
        `R[${a}] = 0x${io.toString(16)};`,
        `R[${raw}] = g.ldrh((R[${a}] + 0));`,
        `g.alu(${not},${h},0,g.shift(${raw},0,0,false),true,false,false);`,
        `g.alu(13,${h},${h},g.shift(${h},0,${32-bits},false),true,false,false);`,
        `g.alu(13,${h},${h},g.shift(${h},1,${32-bits},false),true,false,false);`,
        `R[${b}] = 0x${addr.toString(16)};`,
        `R[${tmp}] = (int)g.rb((R[${b}] + 0));`,
        `g.wb((R[${b}] + ${increment}), (byte)R[${tmp}]);`,
    ].join("\n");
}
for (const variant of [{addr:0x03002002}, {a:6,raw:7,h:3,b:0,tmp:2,addr:0x03005faa}]) {
    const wanted={input:0x04000130,bits:10,polarity:"active-low",width:16,
        fieldRead:variant.addr,counterWrite:variant.addr+2,domain:"IWRAM"};
    assert.deepEqual(extract(fragment(variant)),wanted);
    for(const mutation of [
        {io:0x080000c4},{io:0x04000132},{bits:11},{not:13},{increment:1},
        {addr:variant.addr-2},{addr:0x02002002},
    ])assert.equal(extract(fragment({...variant,...mutation})),null);
    assert.equal(extract(fragment(variant)+"\ng.swi(5, 0);"),null);
}
console.log("PASS two emitted-form register/address layouts and 16 fail-closed controls");
