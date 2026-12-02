"use strict";
const assert=require("node:assert/strict"),{inspect}=require("../experiments/rust-diagnostic-location");
const ROM=0x08000000;
for(const [site,wrapper,sink,file,location] of [[0x202,0x406,0x520,0x617,0x660],[0x280,0x1ac,0x680,0x720,0x610]]){
    const b=Buffer.alloc(0xa00,0xff),message=file+128,pool=(site+0x28)&~3,
        text=Buffer.from("src/ñ-mod.rs","utf8"),detail=Buffer.from("value outside range","utf8"),
        put=(a,ops)=>ops.forEach((x,i)=>b.writeUInt16LE(x,a+2*i));
    const branchLink=(pc,target)=>{const d=target-(pc+4);return [0xf000|((d>>12)&2047),0xf800|((d>>1)&2047)];};
    const literal=(pc,r,slot)=>0x4800|(r<<8)|((slot-((pc+4)&~3))>>>2);
    put(site,[literal(site,0,pool),0x2100|detail.length,literal(site+4,2,pool+4),...branchLink(site+6,wrapper)]);
    put(wrapper,[0xb580,0xaf00,0xb088,0x2300,0x9304,0x2401,0x9401,0xac06,0x9400,0x9303,0x2304,0x9302,
        0x9107,0x9006,0x4668,0x0011,...branchLink(wrapper+32,sink)]);
    put(sink,[0xb580,0xaf00,0xb086,0xaa01,0x2301,0x8213,0x9104,0x9003]);
    b.writeUInt32LE(ROM+message,pool); b.writeUInt32LE(ROM+location,pool+4);
    for(const [i,v] of [ROM+file,text.length,31,6].entries())b.writeUInt32LE(v,location+4*i);
    text.copy(b,file); detail.copy(b,message);
    const expected={site:ROM+site,location:ROM+location,bytes:text.length,line:31,column:6};
    assert.deepEqual(inspect(b,site),expected);
    for(const [at,op] of [[site+4,0x4b00|(b.readUInt16LE(site+4)&255)],[site+6,0xe016],
        [wrapper+30,0x0019],[sink+12,0x9105]]){
        const invalid=Buffer.from(b);invalid.writeUInt16LE(op,at);assert.equal(inspect(invalid,site),null);
    }
    for(const [at,word] of [[pool+4,ROM+location+1],[location,ROM+site],[location+4,text.length+1],
        [location+4,text.length-1],[location+8,0],[location+12,0xffffffff],[location,ROM+message]]){
        const invalid=Buffer.from(b);invalid.writeUInt32LE(word,at);assert.equal(inspect(invalid,site),null);
    }
    const invalid=Buffer.from(b); invalid[file+4]=0xc0;assert.equal(inspect(invalid,site),null);
    const neighbor=Buffer.from(b); neighbor[file+text.length]=0x00;
    assert.deepEqual(inspect(neighbor,site),expected);
    assert.ok(!JSON.stringify(expected).includes("mod.rs"));
}
console.log("PASS two relocated length-delimited Rust diagnostic records; wrong metadata, ABI, UTF-8 and alias rejected");
