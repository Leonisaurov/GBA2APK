"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../thumb-callback-catalog"),ROM=0x08000000,dir=process.argv[2];
for(const [i,f,table,code,thunk,n] of [[0,0x304,0xa30,0x680,0x560,0],[1,0x382,0xa84,0x710,0x5e0,2]]){
    const b=Buffer.alloc(0xc00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v)),pool=(f+96)&~3;
    const literal=(p,r,s,v)=>{h(p,0x4800|r<<8|((s-((p+4)&~3))/4));w(s,v);};
    const bl=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    const dest=0x020028a0+64*i,all=3+n;
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+f+1);
    h(f,0xb570);literal(f+2,3,pool,ROM+table+n*4);literal(f+4,5,pool+4,ROM+table);
    seq(f+6,[0x1b5e,0xb082,0x10b6,0x42ab,0xd006,0x2400,0xcd08,0x3401]);
    bl(f+22,thunk);seq(f+26,[0x42a6,0xd8f9]);h(thunk,0x4718);
    literal(f+30,3,pool+8,ROM+table+4*all);literal(f+32,5,pool+12,ROM+table+4*n);
    seq(f+34,[0x1b5e,0x10b6,0x42ab,0xd006,0x2400,0xcd08,0x3401]);
    bl(f+48,thunk);seq(f+52,[0x42a6,0xd8f9,0x2208,0x2100,0x4668]);bl(f+62,thunk+4);
    seq(f+66,[0x2000,0x4669,0xaa01]);bl(f+72,thunk+4);bl(f+76,thunk+4);
    h(f+80,0xe7fe);h(thunk+4,0x4770);
    const targets=[],values=[];
    for(let j=0;j<all;j++){
        const a=code+48*j,v=32+5*j+i,addr=dest+4*j;
        if(j%2===1){
            [0xe92d4000,0xe59f0010,0xe3a01000|v,0xe5801000,0xe8bd4000,0xe12fff1e,0,addr].forEach((x,k)=>w(a+4*k,x));
            targets.push(ROM+a);
        }else{
            seq(a,[0xb500,0,0x2000|v,0x6008,0xbc02,0x4708]);
            literal(a+2,1,(a+16)&~3,addr);targets.push(ROM+a+1);
        }
        values.push(v);w(table+4*j,targets[j]);
    }
    const inspect=x=>api.initArrayCallbacks(x),proof=inspect(b);
    if(n>0)assert.deepEqual(proof.banks.get(ROM+table),targets.slice(0,n));
    assert.deepEqual(proof.banks.get(ROM+table+4*n),targets.slice(n));
    assert.deepEqual([...proof.targets],targets);assert.equal(proof.sites.size,n?2:1);
    for(const edit of [x=>x.writeUInt16LE(0xd9f9,f+54),x=>x.writeUInt16LE(0x4708,thunk),
        x=>x.writeUInt32LE(ROM+f+1,table+4*n),x=>x.writeUInt32LE(ROM+table+4*(all+70),pool+8),
        x=>x.writeUInt32LE(targets[1]|2,table+4)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(inspect(bad).sites.size,0);
    }
    fs.writeFileSync(dir+"/init-"+i+".gba",b);
    fs.writeFileSync(dir+"/init-"+i+".expected",[dest,...values].join(" ")+"\n");
}
console.log("PASS empty and nonempty startup constructor arrays with distinct ranges and ARM/Thumb targets");
