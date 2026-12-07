"use strict";
const assert=require("node:assert/strict"),{inspectTrace}=require("../thumb-counted-ingress-trace");
const ROM=0x08000000;
function fixture(width,thumb){
    const rom=Buffer.alloc(0x900),p=thumb?0x186:0x250,source=thumb?0x488:0x582,
        src=source&~3,dst=thumb?0x02003084:0x03002880,entry=ROM+p+1,landing=thumb?0x700:0x800;
    const [s,d,n,v]=thumb?[5,7,4,1]:[1,2,6,3];
    const h=(a,b)=>rom.writeUInt16LE(b,a),w=(a,b)=>rom.writeUInt32LE(b>>>0,a);
    const lit=(a,b,r)=>0x4800+r*256+((b-((a+4)&~3))>>2);
    const data=Buffer.from([0x12,0x20,0x09,0x30,0x48,0x40,0x70,0x47]);
    data.copy(rom,src);
    h(p,lit(p,0x380,s)); h(p+2,lit(p+2,0x384,d));
    w(0x380,ROM+src);w(0x384,dst);
    const kind={1:0x7800,2:0x8800,4:0x6800}[width],count=8/width;
    [0x2000+n*256+count,kind+s*8+v,kind-0x800+d*8+v,0x3000+s*256+width,0x3000+d*256+width,
        0x3801+n*256,0xd1f9,0x4770].forEach((op,i)=>h(p+4+i*2,op));
    const step=thumb?2:4,tag=thumb?1:0,continuation=ROM+landing+tag;
    if(thumb){
        h(landing,lit(landing,landing+8,3));h(landing+2,0x4718);w(landing+8,dst+1);
    }else{
        w(landing,0xe51f900c);w(landing+4,0xe12fff19);w(landing-4,dst+1);
    }
    const none=[];
    const retired=[entry,entry+2,entry+4].map(key=>({key,writes:none}));
    for(let i=0;i<8;i+=width){
        const bus={actor:"cpu",address:dst+i,width,value:data.readUIntLE(i,width)};
        for(let j=0;j<6;j++)retired.push({key:entry+6+2*j,writes:j===1?[bus]:none});
    }
    retired.push({key:entry+18,link:continuation,writes:none},
        {key:continuation,loaded:dst+1,writes:none},{key:continuation+step,target:dst+1,writes:none});
    const events=retired.map((x,i)=>({...x,seq:105+i,next:retired[i+1]?.key??dst+1}));
    return {rom,dst,entry,events,claims:{romClaims:[{start:ROM+src,bytes:8,kind:"copy-code-owner"}],
        ramClaims:[]},read:a=>data.readUInt32LE(a-dst)};
}
for(const width of [1,2,4])for(const thumb of [true,false]){
    const f=fixture(width,thumb),go=(events=f.events,read=f.read,rom=f.rom)=>inspectTrace(rom,f.entry,f.claims,events,read),
        positive=go();
    assert.equal(positive.status,"observed-completed-ingress-candidate");assert.equal(positive.admission,false);
    assert.equal(positive.stores,8/width);
    function edit(i,data){const copy=structuredClone(f.events);copy.at(i)&&Object.assign(copy.at(i),data);return copy;}
    assert.equal(go(f.events.slice(0,-1)).reason,"retirement-count");
    assert.equal(go(edit(5,{seq:1000})).reason,"retirement-sequence");
    assert.equal(go(edit(4,{writes:[]})).reason,"missing-store");
    assert.equal(go(edit(4,{writes:[{...f.events[4].writes[0],value:0}]})).reason,"producer-store");
    assert.equal(go(edit(-3,{link:f.events.at(-3).link+4})).reason,"live-transfer");
    assert.equal(go(edit(-2,{loaded:f.dst+3})).reason,"ingress-literal-value");
    assert.equal(go(edit(-1,{target:f.dst+3})).reason,"live-transfer");
    const forged=Buffer.from(f.rom), jumpPc=(f.events.at(-1).key&~1)-ROM;
    if(thumb)forged.writeUInt16LE(0x4710,jumpPc);else forged.writeUInt32LE(0xe12fff18,jumpPc);
    assert.equal(go(f.events,f.read,forged).reason,"ingress-bx");
    const mirror=f.dst+(thumb?0x40000:0x8000);
    // The final bytes match; same-byte DMA between completion and ingress
    // still invalidates this chronology receipt.
    const same={actor:"dma",address:mirror+7,width:1,value:0x47};
    assert.equal(go(edit(-2,{writes:[same]})).reason,"interfering-write");
    assert.equal(go(edit(0,{writes:[same]})).reason,"interfering-write");
    assert.equal(go(edit(-1,{writes:[{...same,address:mirror+8}]})).status,positive.status);
    assert.equal(go(edit(-1,{writes:[{...same,actor:"unclassified"}]})).reason,"writer-inventory");
    assert.equal(go(f.events,()=>-1).reason,"live-image");
}
console.log("PASS six counted Thumb ingress traces with ARM/Thumb launchers and chronology negatives");
