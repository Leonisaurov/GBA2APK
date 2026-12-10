"use strict";
const assert=require("node:assert/strict"),{inventory,ROLES}=require("../map-asset-admission-audit");
function fixture(){
    const p={groups:[0,1],records:[[0x08002000,0x08004000,0,0,0x10000],[0x08002000,0x08004100,0,0,0x10000]],
        headerBegin:0x08001000,layoutVector:{values:[0x08002000]},
        layouts:new Map([[0x08002000,{width:8,height:9,primary:0x08005000,secondary:0x08005100}]]),
        layoutTiles:new Map([[0x08002000,0x08003000]]),grids:new Map([[0x08003000,{}]]),
        canvasReaders:new Map([[0x08008000,{canvas:0x02001200}]]),
        sets:new Map([[0x08005000,{kind:0,compressed:1,graphics:0x08005200,colors:0x08005400,tiles:0x08005700,values:[1]}],
            [0x08005100,{kind:1,compressed:0,graphics:0x08005300,colors:0x08005500,tiles:0x08005800,values:[2]}]]),
        metatileCells:new Map([[0x08005700,[]],[0x08005800,[]]]),events:new Map([[0x08004000,{}]])};
    const sites=new Map(["group","header","field","layout","tileset","tilesetGraphics","tilesetPalette","metatileCell",
        "metatileBase","attributes","tileAttribute","eventPointer"].map((k,i)=>[i,"NativeWorldLayout."+k+"0(g,R[0]);"]));
    sites.set(22,"NativeWorldLayout.group1(g,R[0]);");
    return {plans:[p,p],sites,copies:new Map([[0x08009000,["R[14]==0x8009003&&NativeWorldLayout.gridRow0(g,0x2001200)"]]]),
        tileSources:[{source:0x08005200,heap:0x08005a00},{source:0x08005300,heap:0x08005a00}],
        paletteSources:[{source:0x08005402,bytes:222,helper:0x08007000},{source:0x080055e0,bytes:190,helper:0x08007000}]};
}
const f=fixture(),a=inventory(f,{plan:0,group:0,number:0});
assert.equal(a.kind,"offline-static-admission-only");
assert.equal(a.rows[0].header,"0x8001000");
assert.equal(a.rows[0].width,8);
assert.deepEqual(a.rows[0].notAdmitted,["secondaryCompressedSource","secondaryPaletteSource"]);
assert.deepEqual(a.rows[0].sources.primary.graphicsHelpers,["0x8005a00"]);
assert.equal(a.rows[0].sources.secondary.graphicsRoute,"raw-not-audited");
assert.equal(a.rows[0].bitmap,"0x3ebf");
assert.equal(inventory(f,{group:1,number:0,plan:0}).rows[0].header,"0x800101c");
assert.ok(inventory(f,{group:1,number:0,plan:0}).rows[0].notAdmitted.includes("eventDescriptor"));
assert.deepEqual(inventory(f,{group:0,number:0,plan:1}).rows[0].notAdmitted,ROLES);
assert.equal(inventory(f,{group:0,number:1}).rows.length,0);
assert.throws(()=>inventory(f,{group:0}),/specified together/);
assert.throws(()=>inventory(f,{plan:-1}),/invalid plan/);
f.copies.set(0x08009000,["R[14]==0x8009003&&NativeWorldLayout.gridRow0(g,0x2001204)"]);
assert.ok(inventory(f,{plan:0}).rows.every(r=>r.notAdmitted.includes("gridRow")));
console.log("PASS WorldLayout map audit scope, palette tuple, raw-vs-compressed, row guard and selection");
