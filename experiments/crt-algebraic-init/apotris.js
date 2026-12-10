"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),crypto=require("node:crypto"),path=require("node:path");
const [input,narrow,broad]=process.argv.slice(2),b=fs.readFileSync(input),ROM=0x08000000;
a.equal(crypto.createHash("sha256").update(b).digest("hex"),
    "4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b");
const row=0x0806ad48-ROM,target=b.readUInt32LE(row+4)+44;
a.equal(target,0x030024e4);
const backing=b.readUInt32LE(row)-ROM+44;
function check(p,n){
    a.ok(p+n<=backing||p>=backing+4,"must not inspect initial word");
}
const h=p=>{check(p,2);return b.readUInt16LE(p);};
const w=p=>{check(p,4);return b.readUInt32LE(p);};
function lit(p){
    const op=h(p);a.equal(op&0xf800,0x4800);
    return w(((p+4)&~3)+4*(op&255));
}
function body(dir,entry){
    for(const file of fs.readdirSync(dir))if(/^JavaBlock\d+\.java$/.test(file)){
        const text=fs.readFileSync(path.join(dir,file),"utf8"),n=entry.toString(16);
        const label=new RegExp("^case 0x"+n+": (f\\d+)\\(g\\);","m").exec(text);
        if(!label)continue;
        const i=text.indexOf("static void "+label[1]+"(Game g)"),end=text.indexOf("\nstatic void f",i+10);
        a.ok(i>=0);
        return text.slice(i,end<0?undefined:end);
    }
    throw Error("missing historical dispatch key");
}
function wordsWithin(text,parts){
    let at=-1;
    for(const p of parts){const next=text.indexOf(p,at+1);a.ok(next>at,p);at=next;}
}
a.equal(lit(0x37e30),target);a.equal(h(0x37e32),0x588a);a.equal(h(0x37e34),0x681b);
wordsWithin(body(narrow,0x08037e2b),["R[3] = 0x30024e4;","R[3] = g.rw(R[3] + 0);"]);
a.equal(lit(0x37e88),target);
a.deepEqual([h(0x37e8a),h(0x37e8c),h(0x37e8e)],[0x6813,0x4463,0x6013]);
wordsWithin(body(narrow,0x08037e87),["R[2] = 0x30024e4;","R[3] = g.rw(R[2] + 0);",
    "R[3] = R[3] + R[12];","g.ww(((R[2] + 0) & ~0x3), R[3]);"]);

// Check sequential source-register constancy from the actual MOV #1;
// allow only the known transparent intervening operations. This does not
// prove that other stores cannot alias the cell, or that the block runs first.
a.equal(h(0x1749c),0x2301);
let r3=1, r2=null;
for(let p=0x1749e;p<0x174bc;p+=2){
    const op=h(p),group=op&0xf800;
    if(group===0x4800){
        const d=op>>>8&7;if(d===2)r2=lit(p);if(d===3)r3=lit(p);
    }else if(group===0||group===0x2000||group===0x3000||group===0xa800){
        const d=group===0?op&7:op>>>8&7;
        if(d===2)r2=null;if(d===3)r3=null;
    }else a.ok((op&0xfe00)===0x5000||group===0x6000,"unexpected control/state change");
}
a.equal(r3,1);a.equal(r2+28,target);a.equal(h(0x174bc),0x61d3);
wordsWithin(body(broad,0x08017497),["g.alu(13,3,3,g.imm(1,0),true,false,false);",
    "R[2] = 0x30024c8;","g.ww(((R[2] + 28) & ~0x3), R[3]);"]);
console.log(JSON.stringify({scope:"two prior emitted artifacts; lower bounds only, no runtime ordering",
    rowOffset:44,readSites:["08037e34","08037e8a"],writeSites:["08037e8e","080174bc"],
    standaloneWriterConstant:1,initialWordRead:false,initializationProven:false}));
