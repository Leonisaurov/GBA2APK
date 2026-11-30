"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),players=require("../audio-player-descriptors"),
    catalog=require("../song-catalog"),api=require("../mp2k-driver-lowering"),voices=require("../mp2k-voices"),ROM=0x08000000;
const dir=process.argv[2];
for(const [id,fn,track] of [[0,0x1d00,0x2114],[1,0x1f20,0x2252]]){
    const b=Buffer.alloc(0x4000);fs.readFileSync(`${dir}/mp2k-driver-${id}.gba`).copy(b);
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,d)=>{const x=d-p-4;seq(p,[0xf000|((x>>12)&2047),0xf800|((x>>1)&2047)]);};
    const lit=(p,r,a)=>h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));
    const loader=0x2500+id*0x20,validator=0x2540+id*0x20,common=0x2580+id*0x20,
        handler=0x2600+id*0x40,table=0x2800+id*0x100,zone=0x2a00+id*0x80,
        wave=0x2d00+id*0x40,group=0x3100+id*0x100,slot=2+id,tone=group+12*slot;
    const pool1=loader+0x18,pool2=validator+0x18,mod=common+0x10,modA=zone+0x10,modB=zone+0x20;
    seq(mod,[0x6c0a,0x1c53,0x640b,0x7813,0x4770]);
    seq(modA,[0x46f4,0,0,0x764b,0x2b00]);bl(modA+2,mod);
    seq(modB,[0x46f4,0,0,0x75cb,0x2b00]);bl(modB+2,mod);
    seq(loader,[0x46f4,0x2124,0,0x6813,0,0,0xc008,0x3204,0x3901,0xdcf8,0x4760]);
    lit(loader+4,2,pool1);w(pool1,ROM+table);bl(loader+8,validator);
    seq(validator,[0xb401,0x0e50,0xd105,0,0x4282,0xd301,0x0b90,0xd000,0x2300,0xbc01,0x4770]);
    lit(validator+6,0,pool2);w(pool2,ROM+table);
    seq(common,[0x6c0a,0x1c53,0x640b,0x7813,0xe7ed]);
    seq(zone,[0x46f4,0,0,0x4760]);bl(zone+2,common);
    seq(zone+8,[0x4770,0x46c0]);
    for(let i=0;i<36;i++)w(table+4*i,ROM+1+(i===12?handler:i===17?modA:i===19?modB:[9,10,11,13,14,15,16,18,20,23].includes(i)?zone:zone+8));
    seq(handler,[0x46f4,0x6c0a,0x7813,0x3201,0x640a,0x005a,0x18d2,0x0092,0x6b03,0x18d2,0x6813,
        0,0,0x624b,0x6853,0,0,0x628b,0x6893,0,0,0x62cb,0x4760]);
    for(const n of [22,30,38])bl(handler+n,validator);
    const pitch=0x2f80+id*0x80,note=0x3640+id*0x100,coeff=note+180,pool=pitch+0xc0,mul=pitch+0xe0;
    seq(pitch,[0xb5f0,0x4684,0x0609,0x0e0e,0x0617,0x2eb2,0xd902,0x26b2,0x27ff,0x063f,0,0x18f0,0x7805,0,
        0x220f,0x1c28,0x4010,0x0080,0x1900,0x0929,0x6805,0x40cd,0x1c70,0x18c0,0x7801,
        0x1c08,0x4010,0x0080,0x1900,0x0909,0x6800,0x40c8,0x4661,0x684c,0x1b40,0x1c39,
        0,0,0x1c01,0x1869,0x1c20,0,0,0xbcf0,0xbc02,0x4708]);
    lit(pitch+20,3,pool);lit(pitch+26,4,pool+4);w(pool,ROM+note);w(pool+4,ROM+coeff);
    bl(pitch+72,mul);bl(pitch+82,mul);seq(mul,[0xa200,0x4710]);
    for(let j=0;j<180;j++)b[note+j]=(14-Math.floor(j/12))*16+j%12;
    for(let j=0;j<12;j++)w(coeff+4*j,Math.round(Math.pow(2,31+j/12)));
    const writer=0x3200+id*0x100,shape=0x34a0+id*0x80;
    seq(writer,[0x6a61,0x6aa0,0x4281,0xd00f,0x9a02,0x7013,0,0x6a62,
        0x6810,0x6008,0x3104,0x6850,0x6008,0x3104,0x6890,0x6008,0x3104,0x68d0,0x6008,0x62a2,0x9802,0x7005]);
    lit(writer+12,1,writer+60);w(writer+60,0x04000090);
    for(let n=0;n<16;n++)b[shape+n]=(n*73+n*n*11+id*33)&255;
    const volume=writer+0x70,levelTable=shape+0x24;
    seq(volume,[0x2e03,0xd11a,0,0x7a61,0x1808,0x7800,0x9a03,0x7010,0x2180,0x1c08,0x7ea2,0x4010]);
    lit(volume+4,0,volume+0x50);w(volume+0x50,ROM+levelTable);
    b.set([0,0,96,96,96,96,64,64,64,64,128,128,128,128,32,32],levelTable);
    const extCmd=0x23c0+id*0x40,extPool=extCmd+40,extTab=0x28c0+id*0x100,extBX=extCmd+0x30,
        extTarget=[extCmd+0x38,extCmd+0x3c];
    seq(extCmd,[0xb500,0x6c0a,0x7813,0x3201,0x640a,0,0x009b,0x189b,0x681a,0,0,0xbc01,0x4700]);
    lit(extCmd+10,2,extPool);w(extPool,ROM+extTab);bl(extCmd+18,extBX);h(extBX,0x4710);
    h(extTarget[0],0x4770);seq(extTarget[1],[0x6c08,0x4770]);
    extTarget.forEach((v,j)=>w(extTab+4*j,ROM+v+1));
    const clip=0x3d00+id*0x100,clipConsumer=clip-0x20,clipWave=clip+0xa0,clipTone=clip+0x60;
    seq(clip,[0x0048,0x1840,0x0080,0,0x1840,0,0,0,0x6008,0xb001]);
    lit(clip+6,1,clip+0x30);w(clip+0x30,ROM+clipTone);
    bl(clip+10,clipConsumer);lit(clip+14,1,clip+0x34);
    w(clipTone,0x3c20);w(clipTone+4,ROM+clipWave);w(clipTone+8,0xff00ff);
    w(clipWave,1);w(clipWave+4,0x00123400);w(clipWave+8,0);w(clipWave+12,64);
    const inspect=(x,mutable=[])=>api.prepare(x,catalog.prepare(x,players.prepare(x).plans).plans,mutable);
    const proveClip=x=>inspect(x,[{toneConsumer:ROM+clipConsumer,config:{instrument:0}}]);
    const plan=catalog.prepare(b,players.prepare(b).plans).plans[0],
        found=[...plan.headers.values()].find(p=>p.streams.includes(ROM+track));
    w(found.addr-ROM+4,ROM+group);
    b.set([0xbd,slot,0xbd,slot+1,0xbd,slot+2,0xb1],track);
    w(tone+24,0x003c03);w(tone+28,ROM+shape);w(tone+32,0x020f0301);
    const selector=0x3810+id*0x100,direct=0x3a40+id*0x80;
    w(tone+12,64);w(tone+16,ROM+direct);w(tone+20,ROM+selector);
    // Only keys that map to a validated simple tone are available at runtime.
    b.fill(255,selector,selector+128);
    b[selector+61]=0;b[selector+62]=1;b[selector+64]=6;
    w(direct,0x00643c00);w(direct+4,ROM+wave);w(direct+8,0xdb94a313);
    w(direct+12,0x80003d01);w(direct+16,3);w(direct+20,0x00010602);
    w(tone,0x00643c00);w(tone+4,ROM+wave);w(tone+8,0xdb94a313);
    w(wave,0x40000000);w(wave+4,0x001d3100);w(wave+8,2);w(wave+12,8);
    b.set([0,4,12,24,0x80,0xcb,0x44,0],wave+16);
    const bank=new Map([[ROM+group,new Set([slot])]]);
    const out=voices.prepare(b,bank);
    assert.equal(out.rows.size,1);assert.equal(out.samples.get(ROM+wave).frequency,0x1d3100);
    const repeated=Buffer.from(b);repeated[wave+24]=12;
    assert.equal(out.samples.get(ROM+wave).guard,-1);
    assert.equal(voices.prepare(repeated,bank).samples.get(ROM+wave).guard,12);
    assert.equal(inspect(b).banks.get(0).voices.samples.has(ROM+clipWave),false);
    const compressed=proveClip(b).banks.get(0).voices.samples.get(ROM+clipWave);
    assert.deepEqual([compressed.format,compressed.used,compressed.span],[1,34,66]);
    const wrongSource=Buffer.from(b);wrongSource.writeUInt16LE(0x1841,clip+8);
    assert.equal(proveClip(wrongSource).banks.get(0).voices.samples.has(ROM+clipWave),false);
    assert.deepEqual(inspect(b).targets.get(ROM+extCmd+16),extTarget.map(v=>ROM+v+1));
    const full=inspect(b),bankVoices=full.banks.get(0).voices;
    const lookup=bankVoices.splits.get(ROM+selector).get(ROM+direct);
    assert.deepEqual([lookup[60],lookup[61],lookup[62],lookup[64]],[-1,0,1,-1]);
    assert.equal(bankVoices.rows.get(ROM+direct+12).key,61);
    const sites=full.sites;
    assert.match(sites.get(ROM+mod+6),/NativeMp2kTrack.read0/);
    for(const delta of [20,28,36])assert.match(sites.get(ROM+handler+delta),/voice0/);
    for(const [delta,helper] of [[24,"pcmNote"],[40,"pcmStep"],[48,"pcmNote"],[60,"pcmStep"],[66,"frequency0"]])
        assert.match(sites.get(ROM+pitch+delta),new RegExp(helper));
    for(let row=0;row<4;row++)assert.match(sites.get(ROM+writer+16+6*row),/psgWave/);
    assert.match(sites.get(ROM+volume+10),/psgLevel/);
    const wrongLevel=Buffer.from(b);wrongLevel[levelTable+9]=71;
    assert.equal(inspect(wrongLevel).sites.has(ROM+volume+10),false);
    const wrongIO=Buffer.from(b);wrongIO.writeUInt32LE(0x04000080,writer+60);
    assert.equal(inspect(wrongIO).sites.has(ROM+writer+16),false);
    const incompatible=Buffer.from(b);incompatible[coeff+12]^=1;
    assert.equal(inspect(incompatible).sites.has(ROM+pitch+24),false);
    for(const put of [
        x=>x.writeUInt32LE(0x40000001,wave),x=>x.writeUInt32LE(0,wave+4),
        x=>x.writeUInt32LE(8,wave+8),x=>x.writeUInt32LE(0x200001,wave+12),
        x=>x.writeUInt8(128,tone+1),x=>x.writeUInt32LE(ROM+wave+2,tone+4)
    ]){const x=Buffer.from(b);put(x);assert.equal(voices.prepare(x,bank).rows.size,0);}
    const mutated=Buffer.from(b);mutated.writeUInt16LE(0x684b,handler+28);
    assert.equal(inspect(mutated).sites.has(ROM+handler+20),false);
    fs.writeFileSync(`${dir}/mp2k-voice-${id}.gba`,b);
    fs.writeFileSync(`${dir}/mp2k-voice-${id}.expect`,[ROM+handler,ROM+track,ROM+group,ROM+wave,ROM+fn,slot,ROM+note,ROM+coeff,ROM+selector,ROM+direct,ROM+shape,id,ROM+levelTable,ROM+extTab,...extTarget.map(v=>ROM+v+1)].join(" ")+"\n");
}
console.log("PASS two tone bank and consumer proofs, typed PCM header, frequency tables, PSG wave RAM and 18 rejecting mutations");
