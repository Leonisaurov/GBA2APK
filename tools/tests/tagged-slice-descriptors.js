"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2],
    proof=require("../bounded-scalar-fields"),prove=proof.taggedSliceDescriptors,ROM=0x08000000;
const tiles=process.argv[3]==="--tiles",extended=tiles&&process.argv[4]==="--extended";
for(const [id,entry,callee,smallTable,smallPayload,smallLength,baseTag,smallAttrs,smallCount,delta,fp,desc,tr,pb,r0,r1,mask,smallSlot] of [
    [0,0x240,0x400,0x840,0x7f8,0x40,5,0x690,4,8,7,6,4,0,2,3,0xf0,8],
    [1,0x302,0x4a2,0x9b0,0x928,0x80,7,0x734,7,16,5,7,4,3,0,2,0xb0,13]
]){
    const tag=tiles?5+id:baseTag,count=extended?(id?780:1020):smallCount,length=extended?count*(1<<tag):smallLength,
        payload=extended?0x1800+id*0x540:smallPayload,attrs=extended?payload-2*count:smallAttrs,
        table=extended?payload+length+8:smallTable,slot=extended?8+4*id:smallSlot;
    const b=Buffer.alloc(Math.max(0xc00,table+(extended?0x3d00:32))),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const put=(p,values)=>values.forEach((v,i)=>h(p+2*i,v));
    const call=(p,t)=>{const d=t-p-4;put(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);};
    const lit=(p,r,pool)=>h(p,0x4800|r<<8|(pool-((p+4)&~3))/4);
    const ram=0x02000940,alternate=entry+(extended?0xc0:0x40),pool=0x5c0,producer=entry+6,spill=3,loadPair=callee+22;
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+entry+1);
    put(entry,[0xb090,0x2800,0xd100|((alternate-(entry+8))/2)]);
    w(pool,ROM+table-delta);w(pool+4,ram);lit(producer,0,pool);
    put(producer+2,[0x3000|delta,0x9000|slot]);
    const hand=producer+(extended?36:6);
    if(extended){
        const ghost=(producer+27)&~3,q=producer+6;
        lit(q,2,ghost);w(ghost,ROM+(0x9000|slot)); // low halfword looks like STR to the live slot
        put(q+2,[0x3208,0x9200|slot+1,0xe000|((hand-(q+10))/2)]);
    }
    const indexRegister=id?7:6,basePool=0x5d4,maskPool=0x5d8;
    let firstRead=0,secondRead=0,registerRead=0,stackRead=0,stackSpill=0,stackDirect=0,dynamicRead=0;
    if(extended){
        lit(hand,indexRegister,basePool);w(basePool,ROM+attrs);
        firstRead=hand+2;secondRead=hand+18;
        function draw(at,index){
            put(at,[0x8800|index<<6|indexRegister<<3|2,0x9800|slot,0x9000,0x9201,0x2100|tag]);
            call(at+10,callee);
        }
        draw(firstRead,1);h(secondRead-2,0x300c|indexRegister<<8);draw(secondRead,1);
        const tail=secondRead+14;
        put(tail,[0x9800|slot,0x9000,id?0x46c0:0x2207,id?0x220e:0x0052]);lit(tail+8,indexRegister,basePool);
        registerRead=tail+10;
        put(registerRead,[0x5a00|(2<<6)|(indexRegister<<3)|2,0x9201,0x2100|tag]);
        call(registerRead+6,callee);
        const calc=registerRead+10,save=slot+2;
        h(calc,0x220c);lit(calc+2,indexRegister,basePool);
        put(calc+4,[0x1800|2<<6|indexRegister<<3|2,0x9200|save]);
        stackSpill=calc+6;
        function fromInterior(p,base){
            put(p,[0x8842|base<<3,0x9800|slot,0x9000,0x9201,0x2100|tag]);
            call(p+10,callee);
        }
        stackDirect=calc+8;fromInterior(stackDirect,2);
        stackRead=stackDirect+16;
        const restore=id?indexRegister:2;h(stackRead-2,0x9800|restore<<8|save);
        fromInterior(stackRead,restore);
        const moving=stackRead+14;
        put(moving,[0x4652,0x0092]);lit(moving+4,indexRegister,basePool);
        h(moving+6,0x1800|2<<6|indexRegister<<3|2);
        dynamicRead=moving+8;fromInterior(dynamicRead,2);h(dynamicRead+14,0xe7fe);
    }else{
        put(hand,[0x9800|slot,0x9000,0x2100|tag]);call(hand+6,callee);h(hand+10,0xe7fe);
    }
    lit(alternate,0,pool+4);
    put(alternate+2,[0x9000,0x2109]);call(alternate+6,callee);h(alternate+10,0xe7fe);
    let saved=4;
    for(let m=mask;m;m&=m-1)saved+=4;
    const frame=8,multi=(1<<r0)|(1<<r1);
    put(callee,[0xb500|mask,0xa800|fp<<8|frame/4,0xb088,
        0x6800|(saved-frame)<<4|fp<<3|desc,0x7a00|desc<<3|tr,
        0x4280|(1<<3)|tr,0xd000,0x46c0,0x9000|tr<<8,
        0x9000|desc<<8|spill,0x9800|pb<<8|spill,0xc800|pb<<8|multi,
        0x9001|r0<<8,0x9002|r1<<8,0x9800,0x9901,0x9a02,0xb008,0xbd00|mask]);
    for(let i=0;i<count;i++)h(attrs+2*i,extended?i|(i%7===0?(id?0x1000:0x2000):0):(id?0x4300:0x2000)+i);
    b.fill(0xa6,payload,payload+length);
    const vram=0x06002340+0x100*id,decodedStart=callee+28,
        tileStart=decodedStart+(extended?12:0),packed=tileStart+8,
        short=packed+12,long=short+14;
    if(tiles){
        const destPool=0x5d0,rows=id?0x9c:0x3c;
        if(extended){
            put(decodedStart,[0x6800|(saved-frame+4)<<4|fp<<3,0x0003]);
            lit(decodedStart+4,1,maskPool);w(maskPool,1023);
            put(decodedStart+6,[0x400b,0x4684,0x9306]);
        }
        lit(tileStart,6,destPool);w(destPool,vram);
        put(tileStart+2,[0x9605,0x465c,0x9d01]);
        put(packed,[0x0020,0x9900,0x4088,0x1828,0x2905,0xd106]);
        function path(at,num){
            put(at,[0x9e05,0x0031]);
            for(let n=0;n<num;n++)put(at+4+4*n,[0xc800|rows,0xc100|rows]);
        }
        path(short,2);h(short+12,0xe009);path(long,4);
        const done=long+20;
        if(extended)h(done,0x9b06);
        put(done+(extended?2:0),[0x9800,0x9901,0x9a02,0xb008,0xbd00|mask]);
        for(let i=0;i<length;i++)b[payload+i]=(227+7*i+31*id)&255;
    }
    w(table-8,ROM+attrs);w(table-4,count);w(table,ROM+payload);w(table+4,length);w(table+8,tag);
    const r=prove(b);
    assert.equal(r.count,1);
    assert.deepEqual([...r.sites.keys()],[ROM+callee+8,ROM+loadPair]);
    for(const change of [
        x=>x.writeUInt16LE(0x9000,producer+4), // lost caller slot
        x=>x.writeUInt16LE(0x46c0,callee+12), // no tested tag
        x=>x.writeUInt16LE(0x2000|r1<<8,loadPair+4), // clobbered length before its spill
        x=>x.writeUInt32LE(ROM+0xc00,table), // out of bounds
        x=>x.writeUInt16LE(0x9010,attrs+2), // ordinal discontinuity
        x=>x.writeUInt32LE(tag+0x100,table+8) // high flags not proved
    ]){
        const altered=Buffer.from(b);change(altered);
        assert.equal(prove(altered).count,0);
    }
    if(extended){
        const ordinals=proof.taggedAtlasIndexLoads(b,r.plans);
        assert.deepEqual([...ordinals.sites.keys()].sort((a,b)=>a-b),
            [ROM+firstRead,ROM+secondRead,ROM+registerRead,ROM+stackDirect,ROM+stackRead,ROM+dynamicRead]);
        const overwritten=Buffer.from(b);overwritten.writeUInt16LE(0x9300|(slot+2),stackSpill);
        assert.equal(proof.taggedAtlasIndexLoads(overwritten,prove(overwritten).plans).sites.has(ROM+stackRead),false);
        assert.match(ordinals.sites.get(ROM+secondRead)[0].assignment,/NativeSliceTiles.index0/);
        assert.match(ordinals.sites.get(ROM+dynamicRead)[0].guard,/>>>1/);
        const unaligned=Buffer.from(b);
        unaligned.writeUInt16LE(0x0012,dynamicRead-6); // unproved offset instead of a proven aligned shift
        assert.equal(proof.taggedAtlasIndexLoads(unaligned,prove(unaligned).plans).sites.has(ROM+dynamicRead),false);
        const unprovedCall=Buffer.from(b);unprovedCall.writeUInt16LE(0x46c0,stackDirect+10);
        assert.equal(proof.taggedAtlasIndexLoads(unprovedCall,prove(unprovedCall).plans).sites.has(ROM+stackRead),false);
        assert.equal(ordinals.banks[0][7],(id?0x1000:0x2000)|7);
        const brokenMask=Buffer.from(b);brokenMask.writeUInt32LE(127,maskPool);
        assert.equal(proof.taggedAtlasIndexLoads(brokenMask,prove(brokenMask).plans).sites.size,0);
        const unreferenced=Buffer.from(b);unreferenced.writeUInt16LE(0x46c0,producer+6);
        assert.equal(prove(unreferenced).count,0);
    }
    if(tiles){
        const copied=proof.taggedSliceTileCopies(b,r.plans);
        assert.equal(copied.count,1);assert.equal(copied.sites.size,2<<id);
        for(const mutate of [
            x=>x.writeUInt16LE(0x9800,tileStart+6),
            x=>x.writeUInt16LE(0x46c0,short+4),
            x=>x.writeUInt16LE(0xe000,short+12),
            x=>x.writeUInt32LE(length-4,table+4)
        ]){
            const altered=Buffer.from(b);mutate(altered);
            assert.equal(proof.taggedSliceTileCopies(altered,prove(altered).plans).count,0);
        }
    }
    const compact=0x650+id*0x50,compactData=table+16,compactPool=(compact+44)&~3,compactAt=compact+20;
    let farRecord=0,farData=0,wideRecord=0,wideData=0;
    const wideCount=34+id*4;
    if(extended){
        const flags=id?0x9800:0x7000;
        // Add a separate resolved selector, not a field of the existing atlas.
        put(compactAt-14,[0x9810,0x9a09,0x1c54,0x9926,0x9100,0x0040]);
        lit(compactAt-2,1,compactPool);w(compactPool,ROM+compactData);
        put(compactAt,[0x5a08,0x9001,0xa9ff,0x3108,0x9887,0x9b8c]);call(compactAt+12,callee);
        put(compactAt+64,[0x1c48,0x2803,0xd901,0x2000,0xe7fe,0x46c0]);
        const back=compactAt+76,to=compactAt-12;
        h(back,0xe000|(((to-back-4)/2)&2047));
        put(compactData,[0,flags|1,flags|2,flags|3]);
        w(0x210,ROM+compactAt-13);
        const inspect=x=>proof.taggedAtlasIndexLoads(x,prove(x).plans);
        const ok=inspect(b);
        assert.equal(ok.sites.has(ROM+compactAt),true);
        assert.deepEqual(ok.banks.at(-1),[0,flags|1,flags|2,flags|3]);
        for(const [at,op] of [[compactAt+66,0x2804],[back-2,0x2003],[compactData+4,flags|4],
            [compactAt+12,0x46c0],[compactAt+2,0x9002]]){
            const bad=Buffer.from(b);bad.writeUInt16LE(op,at);
            assert.equal(inspect(bad).sites.has(ROM+compactAt),false);
        }
        const head=table+0x70,far=table+0x2800+id*0x180,ref=(head+44)&~3,descriptorRef=ref+4;
        farData=(far+0x680)&~3;farRecord=farData+4*(1<<tag)+8;
        const spill=0x76+id;
        put(head,[0xb5f0,0xaf03,0,0x44b5,0,0x3008,0x9000|spill]);
        lit(head+4,6,ref);w(ref,(-0x800-id*4)>>>0);
        lit(head+8,0,descriptorRef);w(descriptorRef,ROM+farRecord-8);
        const farPool=(far+0x34)&~3,at=far+20,farBack=at+76;
        put(at-14,[0x9810,0x9a09,0x1c54,0x9900|spill,0x9100,0x0040]);
        lit(at-2,1,farPool);w(farPool,ROM+compactData);
        put(at,[0x5a08,0x9001,0xa9ff,0x3108,0x9887,0x9b8c]);call(at+12,callee);
        put(at+64,[0x1c48,0x2803,0xd901,0x2000,0xe7fe,0x46c0]);
        h(farBack,0xe000|(((at-12-farBack-4)/2)&2047));
        for(let i=0;i<4*(1<<tag);i++)b[farData+i]=(19+17*i+id)&255;
        w(farRecord-8,ROM+compactData);w(farRecord-4,4);
        w(farRecord,ROM+farData);w(farRecord+4,4*(1<<tag));w(farRecord+8,tag);
        w(0x214,ROM+callee+1);
        const farProof=x=>prove(x).plans.find(row=>row.base===ROM+farRecord);
        assert.equal(farProof(b)?.calls[0].call,at+12);
        for(const edit of [x=>x.writeUInt32LE(0xfffffff0,ref),x=>x.writeUInt16LE(0x46c0,head+6),
            x=>x.writeUInt16LE(0x9100|spill,head+12),x=>x.writeUInt16LE(0x2804,at+66),
            x=>x.writeUInt32LE(ROM+attrs,farPool),x=>x.writeUInt32LE(3,farRecord-4)]){
            const bad=Buffer.from(b);edit(bad);assert.equal(farProof(bad),undefined);
        }
        const wide=far+0x550,wideLead=wide+0x24,widePool=(wide+0x65)&~3,wideIndex=(wide+0x3c8)&~3,
            wideLength=wideCount*(1<<tag),wideSlot=spill+3,wideRef=descriptorRef+4,wideCall=wideLead+(id?12:14);
        wideData=wideIndex+2*wideCount;assert.equal(wideData&3,0);
        wideRecord=wideData+wideLength+8;
        lit(head+14,0,wideRef);w(wideRef,ROM+wideRecord-8);
        put(head+16,[0x3008,0x9000|wideSlot]);
        put(wideLead-8,[0x9800|(id?0:0x100)|wideSlot,id?0x9000:0x9100,id?0x0048:0x0040,0,
            0x5a08,0x9001,0xa987,0x3108,0x9873,0x0022]);
        lit(wideLead-2,1,widePool);w(widePool,ROM+wideIndex);
        if(!id)h(wideLead+12,0x0033);
        call(wideCall,callee);
        for(let j=0;j<wideCount;j++)h(wideIndex+2*j,((j%8)<<12)|j);
        for(let j=0;j<wideLength;j++)b[wideData+j]=(137+23*j+id)&255;
        w(wideRecord-8,ROM+wideIndex);w(wideRecord-4,wideCount);
        w(wideRecord,ROM+wideData);w(wideRecord+4,wideLength);w(wideRecord+8,tag);
        const wideProof=x=>prove(x).plans.find(v=>v.base===ROM+wideRecord);
        assert.equal(wideProof(b)?.calls[0].call,wideCall);
        assert.equal(inspect(b).sites.has(ROM+wideLead),true);
        if(id){
            const alternateArg=Buffer.from(b);alternateArg.writeUInt16LE(0x002b,wideLead+10);
            assert.equal(wideProof(alternateArg)?.calls[0].call,wideCall);
            b.writeUInt16LE(0x002b,wideLead+10);
        }
        const diamond=(wideRecord+16)&~3,right=diamond+(id?0x20:0x18),join=right+2,
            lhs=id?5:4,rhs=id?7:6,spilled=wideSlot+4,offsets=id?[64,120]:[38,110];
        const uj=(at,to)=>0xe000|(((to-at-4)/2)&2047);
        put(diamond,[0x2a00,0xd000|(((right-diamond-6)/2)&255),0x2000|rhs<<8|offsets[0],
            uj(diamond+6,join)]);
        h(right,0x2000|rhs<<8|offsets[1]);
        const atlasRef=(diamond+0x60)&~3;
        lit(join,lhs,atlasRef);w(atlasRef,ROM+attrs);
        call(join+2,callee);
        put(join+6,[0x1800|rhs<<6|lhs<<3|2,0x9200|spilled]);
        const select=join+10;
        put(select,[0x8852,0x9201,0x2100|tag]);call(select+6,callee);
        put(select+10,[0x9b00|spilled,0x889a,0x9201,0x2100|tag]);call(select+18,callee);
        const guards=inspect(b).sites;
        for(const site of [select,select+12]){
            const bound=guards.get(ROM+site)[0];
            for(const offset of offsets)assert.ok(bound.guard.includes("0x"+(ROM+attrs+offset).toString(16)));
            assert.match(bound.assignment,/NativeSliceTiles.index/);
        }
        for(const [edited,value] of [[diamond+2,0xd000],[diamond+6,uj(diamond+6,join+2)],
            [diamond,0x46c0],[diamond+4,0x2000|rhs<<8|(offsets[0]+1)]]){
            const altered=Buffer.from(b);altered.writeUInt16LE(value,edited);
            const admits=inspect(altered).sites.get(ROM+select)?.[0];
            assert.ok(!admits?.guard.includes("0x"+(ROM+attrs+offsets[0]).toString(16)));
            assert.ok(admits?.guard.includes("0x"+(ROM+attrs+offsets[1]).toString(16)));
        }
        for(const edit of [x=>x.writeUInt16LE(0x00c0,wideLead-4),x=>x.writeUInt32LE(ROM+attrs,widePool),
            x=>x.writeUInt16LE(0x8001,wideIndex+2),x=>x.writeUInt32LE(wideLength-32,wideRecord+4),
            x=>x.writeUInt32LE(ROM+wideData+4,wideRecord),x=>x.writeUInt16LE(0x9500,wideLead-6),
            x=>x.writeUInt16LE(0x0030,wideLead+10)]){
            const bad=Buffer.from(b);edit(bad);assert.equal(wideProof(bad),undefined);
        }
    }
    const label=(extended?"extended-slice-":tiles?"packed-slice-":"tagged-slice-")+id;
    fs.writeFileSync(dir+"/"+label+".gba",b);
    const fields=tiles?[tag,ROM+payload,length,vram,id,ROM+attrs,...(extended?[ROM+compactAt-13,ROM+compactData,ROM+callee+1,ROM+farRecord,ROM+farData,ROM+wideRecord,ROM+wideData,wideCount]:[])]:[tag,ROM+payload,length,table+ROM,ram];
    fs.writeFileSync(dir+"/"+label+".expected",fields.join(" ")+"\n");
}
console.log(extended?"PASS extended ordinal atlases (1020 and 780 tiles); out-of-domain flags and broken coupling rejected":tiles?"PASS packed 32- and 64-byte tiles; 20 unproved alternatives rejected":"PASS two independent tagged slice layouts; 12 unproved alternatives rejected");
