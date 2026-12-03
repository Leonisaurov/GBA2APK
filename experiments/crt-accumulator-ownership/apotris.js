"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const receipt=require("./receipt"),[checkout,input,generated]=process.argv.slice(2);
const {crtRegions,closedPlans}=require(path.resolve(checkout,"tools/crt-resource-audit.js"));
const rom=fs.readFileSync(input),key=0x08037e87,site=0x08037e88;
a.equal(crypto.createHash("sha256").update(rom).digest("hex"),
    "4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b");
const emittedKeys=new Set(),bodies=[];
for(const file of fs.readdirSync(generated))if(/^JavaBlock\d+\.java$/.test(file)){
    const text=fs.readFileSync(path.join(generated,file),"utf8");
    for(const match of text.matchAll(/^case 0x([0-9a-f]+): (f\d+)\(g\);/mg)){
        const k=parseInt(match[1],16);
        emittedKeys.add(k);
        if(k===key||k===0x08037e6f){
            const lo=text.indexOf("static void "+match[2]+"(Game g)");
            a.ok(lo>=0);
            const hi=text.indexOf("\nstatic void f",lo+10);
            bodies.push({key:k,text:text.slice(lo,hi>0?hi:text.length)});
        }
    }
}
a.equal(emittedKeys.size,12000,"expected the existing unflagged bounded Java emission");
const row=closedPlans(rom,true,true).flatMap(p=>p.rows).find(p=>p.partialData);
const proof=receipt(rom,{site,blockKey:key,emittedKeys,rows:crtRegions(rom)});
a.equal(proof?.kind,"mutable-additive-u32-cell");
a.equal(proof.rowOffset,44);
a.ok(!row.offsets.includes(proof.rowOffset));
a.ok(!(row.booleanBytes??[]).some(([k])=>proof.byteLanes.includes(k)));
const acc=bodies.find(b=>b.key===key).text, pred=bodies.find(b=>b.key===0x08037e6f).text;
const pointer=(row.destination+proof.rowOffset).toString(16);
const expected=["R[2] = 0x"+pointer+";","R[3] = g.rw(R[2] + 0);",
    "R[3] = R[3] + R[12];","g.ww(((R[2] + 0) & ~0x3), R[3]);"];
let last=-1;
for(const part of expected){const at=acc.indexOf(part);a.ok(at>last,part);last=at;}
a.ok(pred.includes("R[14] = 0x"+key.toString(16)+";"),
    "existing translated caller establishes potential return site (not observed runtime reach)");
console.log(JSON.stringify({...proof,currentlyUnowned:true,independentWidth:"ordinary JVM rw/ww in historical output",
    predecessor:"potential Thumb return address from already emitted BL; no execution claim"}));
