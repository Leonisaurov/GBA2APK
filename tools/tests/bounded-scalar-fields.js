"use strict";
const fs=require("node:fs"),a=require("node:assert/strict"),dir=process.argv[2],
    proof=require("../bounded-scalar-fields"),ROM=0x08000000;
for(const [i,thumb,code,data] of [[0,false,0x220,0x420],[1,true,0x282,0x514],[2,false,0x240,0x450],[3,false,0x260,0x480]]){
    const b=Buffer.alloc(0x620),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const pool=0x320,value=-117+i,hw=0x9fc6+i,word=0xf061+i;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+code+Number(thumb));
    w(pool,ROM+data);
    const spilled=i>=2,alternate=ROM+code+(thumb?14:spilled?24:12)+Number(thumb);
    if(spilled){w(0x208,ROM+code-4);w(code-4,0xe24dd040);}
    w(pool-4,alternate); // the same load reached from a second block
    b.writeInt8(value,data+13);h(data+14,hw);w(data+16,word);
    w(data+20,0xfedcba98);
    const ops=thumb?
        [0x4900|((pool-((code+4)&~3))/4),0x000a,0x320c,0x9201,0x2200,0x9a01,0x2301,0x56d5,0x8856,0x6857,0xe7fe]:
        spilled?[0xe59f1000|pool-code-8,0xe281100c,i===2?0xe58d1018:0xe50d1010,0xe3a01000,
            0xe1a00000,i===2?0xe59d2018:0xe51d2010,0xe1d250d1,0xe1d260b2,0xe5927004,0xeafffffe]:
        [0xe59f1000|pool-code-8,0xe1a02001,0xe282200c,0xe1d250d1,0xe1d260b2,0xe5927004,0xeafffffe];
    const stride=thumb?2:4;
    ops.forEach((op,i)=>(thumb?h:w)(code+i*stride,op));
    const run=(ops,buf=b)=>{
        const p=proof(buf)()[thumb?"thumb":"arm"];
        return ops.map((op,i)=>p(code+i*stride,op)).filter(Boolean);
    };
    const fields=run(ops);
    a.deepEqual(fields.map(x=>[x.address,x.width]),[[ROM+data+13,1],[ROM+data+14,2],[ROM+data+16,4]]);
    a.ok(fields[0].assignment.includes((value>>>0).toString(16)));
    a.ok(fields[0].guard.includes(thumb?"&&R[3]":"R[2]"));
    // Unknown base, condition or arithmetic discards proof. In neither
    // ISA does a copy of arbitrary cartridge words become an export.
    const killed=ops.slice();killed[2]=thumb?0x405a:0x1282200c;
    a.equal(run(killed).length,0);
    if(thumb){
        const movedSp=ops.slice();movedSp[4]=0x4685;
        a.equal(run(movedSp).length,0);
    }
    if(spilled){
        for(const [at,op] of [[4,0xe24dd004],[4,i===2?0xe58d0018:0xe50d0010],[5,i===2?0xe59d201c:0xe51d2014],
            [2,0xe58d1019],[2,0xe5ad1018],[4,0xeafffffe]]){
            const bad=ops.slice();bad[at]=op;
            a.equal(run(bad).length,0);
        }
        const untouched=ops.slice();untouched[4]=i===2?0xe58d001c:0xe50d0014;
        a.equal(run(untouched).length,3);
    }
    const opaque=ops.slice();opaque[opaque.length-1]=thumb?0x6890:0xe5928008;
    a.equal(run(opaque).length,3);
    const truncated=Buffer.from(b);truncated.writeUInt32LE(ROM+b.length-12,pool);
    a.equal(run(ops,truncated).length,0);
    // The same bytes at a separate entry do not inherit prior registers.
    a.equal(proof(b)()[thumb?"thumb":"arm"](code+4*stride,thumb?0x8856:0xe1d260b2),null);
    const compiled=Buffer.concat([b,Buffer.alloc(0x10000,255)]);
    compiled.writeUInt32LE(ROM+0x4221,0x2f0);
    fs.writeFileSync(dir+"/bounded-scalar-"+i+".gba",compiled);
    fs.writeFileSync(dir+"/bounded-scalar-"+i+".expected",[value,hw,word,alternate].join(" ")+"\n");
}
console.log("PASS finite scalar field propagation and fail-closed mutations in ARM and Thumb");
