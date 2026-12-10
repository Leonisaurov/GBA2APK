"use strict";
const fs=require("fs"),assert=require("assert/strict"),path=require("path"),out=process.argv[2],phase=process.argv[3];
const ROM=0x08000000,PRAM=0x05000000,
    crt=require("../../tools/crt-resource-audit"),
    model=require("../../tools/bgr555-partial-palette").partialBgr555;
for(const [id,count,dest] of [[0,64,PRAM+0x1c0],[1,96,PRAM+0x200],[2,128,PRAM+0x380]]){
    const layout=id&1,pc=0x1d80+layout*0x10, pool=pc+16,src=0x2240+id*0x102;
    const raw=fs.readFileSync(path.join(out,`bg-palette-${layout}.gba`)),b=Buffer.alloc(Math.max(raw.length,0x2600));raw.copy(b);
    const word=(at,v)=>b.writeUInt32LE(v>>>0,at), half=(at,v)=>b.writeUInt16LE(v,at);
    half(pc,0x2200|count);word(pool,ROM+src);word(pool+4,dest);
    const colors=[];
    for(let i=0;i<count/2;i++){const x=i%16===0?0:((i*131+id*37+7)^((i*53)<<5))&0x7fff;colors.push(x);half(src+2*i,x);}
    const banks=x=>crt.closedPlans(x,true).flatMap(g=>g.rows.flatMap(r=>r.bank?[r.bank]:[])),
        plan=x=>model(x,banks(x)),
        own=x=>plan(x).plans.find(v=>v.caller===ROM+pc&&v.source===ROM+src);
    if(phase==="before")assert.equal(own(b),undefined,"baseline has no multi-slot plan");
    else{
        const a=own(b);assert.equal(a?.destination,dest);assert.equal(a?.rows,count/32);
        const {guard,assignment}=plan(b).armSites.get(a.arm);
        const run=new Function("g","R","Program",`if(${guard}){${assignment.replace("String _bpm","let _bpm").replace("int _bpo","let _bpo").replaceAll(".charAt(", ".charCodeAt(")};return true;}return false;`);
        const initial=off=>{const r=Array(16).fill(0);r[0]=dest+off;r[1]=ROM+src+off;
            r[2]=count-2-off;r[14]=(ROM+pc+10)|1;return r;};
        const ctx={NO_CARTRIDGE:true,ROM_LENGTH:b.length};
        for(let i=0;i<count/2;i++){const r=initial(2*i);assert.ok(run({cond:c=>c===10},r,ctx));assert.equal(r[3],colors[i]);assert.equal(r[1],ROM+src+2*i+2);}
        for(const [reg,fn] of [[0,r=>r+2],[0,r=>r+32],[1,r=>r+1],[1,r=>r+count],[2,r=>r+2],[14,r=>r+2]]){
            const r=initial(0);r[reg]=fn(r[reg]);const old=r.slice();
            assert.equal(run({cond:()=>true},r,ctx),false);assert.deepEqual(r,old);
        }
        assert.equal(run({cond:()=>false},initial(0),ctx),false);
        for(const mutate of [
            x=>x.writeUInt16LE(0x2200|count-2,pc),
            x=>x.writeUInt32LE(PRAM+0x1e0,pool+4), // BG→OBJ ownership crossing
            x=>x.writeUInt32LE(PRAM+0x3e0,pool+4), // crosses end of physical PRAM
            x=>x.writeUInt32LE(dest+2,pool+4), // partial slot, not resource ownership
            x=>x.writeUInt16LE(0x8000,src+count-2), // not a strict RGB555 row
            x=>x.writeUInt32LE(ROM+pool,pool), // source intersects the literal owner
            x=>x.writeUInt32LE(ROM+x.length-count+2,pool), // source extent OOB
        ]){
            const bad=Buffer.from(b);mutate(bad);
            assert.equal(plan(bad).plans.some(p=>p.caller===ROM+pc&&p.rows===count/32),false);
        }
    }
    fs.writeFileSync(path.join(out,`multi-${id}.gba`),b);
    const ref=Buffer.from(b);ref.writeUInt32LE(ROM+(layout===0?0xb00:0xc00),(layout===0?0x740:0x860)+8);
    fs.writeFileSync(path.join(out,`multi-${id}.ref`),ref);
    fs.writeFileSync(path.join(out,`multi-${id}.expect`),[ROM+pc+10,dest,ROM+src,count,...colors].join(" ")+"\n");
}
console.log(phase==="before"?"PASS reproduced absent multi-slot plan on unmodified translator":
    "PASS 3 bounded fixtures, 144 materialized loads, 21 ROM mutations and 21 guard denials");
