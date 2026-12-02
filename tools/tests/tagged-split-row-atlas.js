"use strict";
const A=require("node:assert/strict"),dispatch=require("../bounded-scalar-fields").taggedAtlasIndexLoads;
const ROM=0x08000000;
for(const [prior,cols,first,rows] of [[0x240,6,5,4],[0x410,9,8,7]]){
    const b=Buffer.alloc(0x1900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const put=(p,...words)=>words.forEach((v,j)=>h(p+2*j,v));
    const load=(p,r,q)=>h(p,0x4800|(r<<8)|((q-((p+4)&~3))>>>2));
    const p=prior+0x54,q=prior-0x30,pool=prior+0x180,entry=0x900,old=0xa00,next=0xc00,slot=0x6a,stride=2*cols;
    const consumer={entry,tagSite:entry,pairSite:entry,savedMask:240};
    const plans=[{consumer,indexes:ROM+old,indexCount:first*cols,calls:[]},
                 {consumer,indexes:ROM+next,indexCount:rows*cols,calls:[]}];
    const n=(entry-(prior+12)-4)>>1;
    put(prior+12,0xf000|(n>>11&2047),0xf800|(n&2047));
    w(pool,ROM+old);w(pool+4,-first*stride);w(pool+8,ROM+next);
    load(prior-18,6,pool);
    h(prior-16,0x9c00|slot);
    put(prior-8,0x9890,0x9000,0x2000|stride,0x4348,0x5a30,0x9001);
    h(prior+10,0x002a);
    put(prior+16,0x1c6d,0x1cb6,0x1ca4,0x2d00|cols);
    put(prior+52,0x2900|(first-1),0xd9df);
    put(p-8,0x988f,0x9000,0x2000|stride,0x4348,0x5a20,0x9001,0x4900,0x4469,0x9891,0xe7d4);
    load(q-6,0,pool+4);load(q-4,1,pool+8);put(q-2,0x1808,0x9000|slot);
    for(let j=0;j<rows*cols;j++)h(next+2*j,(j*3)|((j%3)<<12));
    const res=dispatch(b,plans),spec=res.sites.get(ROM+p);
    A.equal(spec.length,1);
    const idx=Number(spec[0].assignment.match(/index(\d+)/)[1]);
    const fields=spec[0].guard.replace(/u\b/g,"");
    const evaluate=new Function("R","return "+fields);
    const run=new Function("R","table",spec[0].assignment.replace(/u\b/g,"").replace(/NativeSliceTiles\.index\d+\(/,"table("));
    const base=ROM+next-first*stride;
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
        const r=[(y+first)*stride,y+first,0,0,base+2*x];
        A(evaluate(r));
        run(r,i=>res.banks[idx][i]);
        A.equal(r[0],b.readUInt16LE(next+2*(y*cols+x)));
    }
    for(const [row,col,offset] of [[first-1,0,(first-1)*stride],[first+rows,0,(first+rows)*stride],
        [first,1,first*stride],[first,stride,first*stride],[first,0,first*stride+2],[first,-2,first*stride]])
        A(!evaluate([offset,row,0,0,base+col]));
    for(const [at,mutated] of [[prior-16,0x9c00|slot+1],[prior+20,0x1ca5],[p-4,0x2000|stride+2],
        [p+2,0x9002],[p+6,0x446a],[p+10,0xe7d3],[q-2,0x1809],[prior+54,0xd9de]]){
        const old=b.readUInt16LE(at);h(at,mutated);
        A(!dispatch(b,plans).sites.has(ROM+p));h(at,old);
    }
    w(pool+4,-first*stride+2);A(!dispatch(b,plans).sites.has(ROM+p));w(pool+4,-first*stride);
    A(!dispatch(b,plans.slice(0,1)).sites.has(ROM+p));
    A(!dispatch(b,plans.slice(1)).sites.has(ROM+p));
}
console.log("PASS split row atlases: 2 geometries, 87 exact flagged indices, 22 static and 12 runtime negatives");
