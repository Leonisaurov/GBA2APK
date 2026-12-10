"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../window-layout");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,entry,start,src,blank] of [[0,0x240,0x350,0x720,0x700],[1,0x280,0x410,0x860,0x800]]){
    const b=Buffer.alloc(0x3200),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const branch=(p,d)=>h(p,0xe000|(((d-p-4)>>1)&2047));
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const dest=0x02006800+id*0x800,pool=start+0x1c0,tail=start+0x182;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);
    lit(entry,0,entry+0x14,ROM+src);bl(entry+2,start);h(entry+6,0x276c);h(entry+8,0xe7fe);
    seq(start,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb082,0x1c05,0x2000,0x4680,0]);
    // Early literal's address must remain within Thumb PC range.
    lit(start+18,4,pool,0x03005c00+id*0x200);branch(start+20,start+52-2);
    seq(start+50,[0,0x6802,0x6843,0,0x2000,0x241f,0x46a0,0x600a,0x604b,0x6088,0x310c,0x2401,
        0x4264,0x44a0,0x4644,0x2c00,0xdaf5,0x2000,0x4680,0x2100,0x9100]);
    lit(start+50,0,pool+4,ROM+blank);lit(start+56,1,pool+8,dest);
    seq(start+0x5c,[0x782f,0x2fff,0xd100,0xe09b,0x1c2e,0x2000,0x9001,0x2400,0]);
    branch(start+0x6c,start+0x14c);
    seq(start+0x72,[0x78f1,0x7930,0x1c0a,0x4342]);
    seq(start+0x10a,[0x78f1,0x7930,0x4348,0x0540,0x0c00]);
    seq(start+0x14c,[0,0x1c08,0x3008,0x9a01,0x1810,0x6004,0x1852,0x6830,0x6871,0x6010,0x6051,0]);
    lit(start+0x14c,1,pool+12,dest);branch(start+0x162,start+0x170);
    seq(start+0x170,[0x78f0,0x7931,0x1c02,0x434a,0]);
    branch(start+0x178,tail);
    seq(tail,[0x3608,0x9801,0x300c,0x9001,0x2101,0x4488,0x7837,0x2fff,0xd003,0x4642,0x2a1f,0xdc00,0xe766,
        0x2001,0xb002,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700]);
    w(blank,255);
    const fields=Array.from({length:2+id},(_,i)=>[i,2+i,3+i,5+i,4,2+i,32+i*160]);
    fields.forEach(([kind,x,y,width,height,palette,tile],i)=>{
        w(src+8*i,kind|(x<<8)|(y<<16)|(width<<24));w(src+8*i+4,height|(palette<<8)|(tile<<16));
    });
    w(src+8*fields.length,255);
    const app=api.prepare(b);
    assert.equal(app.plans.length,1);assert.equal(app.sites.size,12);assert.equal(app.plans[0].rows.size,1);
    for(const change of [
        x=>x.writeUInt32LE(0xfe,blank),x=>x.writeUInt32LE(1,blank+4),
        x=>x.writeUInt16LE(0xbc10,start),x=>x.writeUInt16LE(0x6800,start+0x15a),
        x=>x.writeUInt16LE(0x2a1e,start+0x196)
    ]){const bad=Buffer.from(b);change(bad);assert.equal(api.prepare(bad).plans.length,0);}
    for(const change of [
        x=>x.writeUInt8(4,src),x=>x.writeUInt8(0,src+3),x=>x.writeUInt16LE(1024,src+6),
        x=>x.writeUInt8(1,src+fields.length*8+1)
    ]){const bad=Buffer.from(b);change(bad);assert.equal(api.prepare(bad).plans[0].rows.size,0);}
    const adder=0xa00+0x40*id,setup=0xd00+0x60*id,geometry=0xe80+0x50*id,book=geometry+0x30;
    seq(adder,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x4680,0x2600,0,0x7808,0x28ff,0xd00b]);
    lit(adder+16,1,adder+0x154,dest);lit(adder+0x104,2,adder+0x158,dest);
    seq(adder+0x34,[0x4640,0x7807,0x2100,0x4689,0x4800,0x6800,0x2801,0xd10e,0x4642,0x78d1,0x7910]);
    seq(adder+0xb2,[0x4642,0x78d1,0x7910,0x4348]);
    seq(adder+0x114,[0x188a,0x4643,0x6818,0x6859,0x6010,0x6051]);
    seq(adder+0x140,[0xb001,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc02,0x4708]);
    seq(setup,[0,0,0x6820,0x8a40,0x0080,0x1840,0x6800,0,0,0x6821,0x2600,0x8288,0x0600,0x0e00]);
    lit(setup,1,setup+32,ROM+book);lit(setup+2,4,setup+36,0x03005e00+id*0x100);
    bl(setup+14,adder);
    const expected=[[0x05040300,0x00300504],[0x08070601,0x00400505],[0x01000000,0x00000101]];
    w(geometry,0x04000100|id);w(geometry+4,0x2100503);
    w(geometry+8,255);
    for(let i=0;i<3;i++){w(geometry+16+8*i,expected[i][0]);w(geometry+20+8*i,expected[i][1]);}
    // Groups are immediately adjacent; the second has two additional rows.
    w(geometry+40,255);
    w(book,ROM+geometry);w(book+4,ROM+geometry+16);w(book+8,0x100);
    const selected=api.prepare(b);
    assert.deepEqual(selected.plans[0].indexed.get(ROM+book),[ROM+geometry,ROM+geometry+16]);
    assert.equal(selected.sites.has(ROM+setup+12),true);
    for(const mutation of [
        x=>x.writeUInt32LE(dest+12,adder+0x158),x=>x.writeUInt32LE(ROM+geometry+24,book+4),
        x=>x.writeUInt32LE(ROM+geometry,book+8),x=>x.writeUInt16LE(0x0400,setup+8),
        x=>x.writeUInt16LE(1023,geometry+22)
    ]){const bad=Buffer.from(b);mutation(bad);assert.equal(api.prepare(bad).plans[0].indexed.size,0);}
    const member=setup+0x60;
    seq(member,[0,0x6828,0x8a40,0x0080,0x1840,0x00f1,0x6800,0x1840,0,0,0x6829,0x0074,0x3114,0x1909,0x8008]);
    lit(member,1,member+36,ROM+book);bl(member+16,adder);
    assert.equal(api.prepare(b).sites.has(ROM+member+12),true);
    const unknownIndex=Buffer.from(b);unknownIndex.writeUInt32LE(ROM+book+4,member+36);
    assert.equal(api.prepare(unknownIndex).sites.has(ROM+member+12),false);
    const lone=setup+0xb0,template=book+0x10;
    lit(lone,0,lone+20,ROM+template);bl(lone+2,adder);
    seq(lone+6,[id?0x8378:0x83a8,0x0600,0x0e00,0xf000,0xf800]);
    w(template,0x0c010401);w(template+4,0x002f0307);
    assert.equal(api.prepare(b).plans[0].rows.has(ROM+template),true);
    const oversized=Buffer.from(b);oversized[template+3]=30;
    assert.equal(api.prepare(oversized).plans[0].rows.has(ROM+template),false);
    const drop=0x1000+0x80*id;
    seq(drop,[0xb5f0,0x0600,0x0e06,0,0x0070,0x1980,0x0080,0x1844,0x7823,0x1c1f]);
    lit(drop+6,1,drop+128,dest);
    seq(drop+44,[0,0x6841,0x6800,0x6020,0x6061,0x1c38,0xf000,0xf800,0x0600,0x0e05]);
    lit(drop+44,0,drop+132,ROM+blank);
    seq(drop+116,[0xbcf0,0xbc01,0x4700]);
    const cleared=api.prepare(b);
    assert.match(cleared.sites.get(ROM+drop+46),/R\[1\]=R\[0\]==0x[0-9a-f]+\?0:/);
    assert.match(cleared.sites.get(ROM+drop+48),/R\[0\]=R\[0\]==0x[0-9a-f]+\?255:/);
    const wrongPointer=Buffer.from(b);wrongPointer.writeUInt32LE(ROM+blank+4,drop+132);
    assert.equal(api.prepare(wrongPointer).sites.has(ROM+drop+46),false);
    const execute=0x1160+id*0x80,veneer=execute+0x50,callSite=0x1280+0x30*id,callback=0x1320+id*0x40;
    seq(execute,[0xb570,0x4646,0xb440,0xb082,0x4688,0x0600,0x0e00,0,0x0041,0x1809,0x0089,
        0x1889,0x680d,0x684e,0x7808,0x0a29,0x0609,0x0e09]);
    lit(execute+14,2,execute+0x54,dest);
    seq(execute+52,[0x0624,0x0e24,0x9401,0,0,0xb002,0xbc08,0x4698,0xbc70,0xbc01,0x4700]);
    bl(execute+58,veneer);h(veneer,0x4740);
    lit(callSite,1,callSite+0x20,ROM+callback+1);
    if(id)h(callSite+2,0x1c28);
    bl(callSite+(id?4:2),execute);seq(callback,[0xb500,0x279e+id,0xbd00]);
    assert.deepEqual([...api.prepare(b).callbackTargets],[ROM+callback+1]);
    const wrongVeneer=Buffer.from(b);wrongVeneer.writeUInt16LE(0x4710,veneer);
    assert.equal(api.prepare(wrongVeneer).callbackTargets.size,0);
    const flow=0x1580+id*0x40,layout=0x1710+id*0x20,renderer=0x1810+id*0x38,
        row=5+id,index=id?7:4,field=id?14:34,slot=(field/2)<<6,arena=id?0x0201a000:0x03002c00;
    lit(flow,0,flow+40,ROM+layout);bl(flow+2,adder);lit(flow+6,1,flow+44,arena);
    seq(flow+8,[0x0080|(index<<3)|row,0x1800|(index<<6)|(row<<3)|row,0x00c0|(row<<3)|row,
        id?0x1808|(row<<6)|row:0x1840|(row<<3)|row,0x8000|slot|(row<<3),0x0600,0x0e00]);
    bl(flow+22,renderer);h(flow+26,0x8800|slot|(row<<3)|index);
    seq(renderer,[0xb510,0xb087,0x0600,0x0e00,0,0x0041,0x1809,0x0089,0xa804,0x1889,0xc91c,0xc01c]);
    lit(renderer+8,2,renderer+36,dest);
    w(layout,0x0c010401);w(layout+4,0x002f0307);
    const registered=rom=>api.prepare(rom).plans[0].rows.has(ROM+layout);
    assert.equal(registered(b),true);
    for(const mutate of [x=>x.writeUInt16LE(0x00d8,flow+12),x=>x.writeUInt16LE(0x8000,flow+16),
        x=>x.writeUInt16LE(0x8844,flow+26),x=>x.writeUInt32LE(dest+12,renderer+36),x=>x.writeUInt32LE(0x05000000,flow+44),
        x=>x.writeUInt16LE(0x4687,renderer+16),x=>x.writeUInt8(0,layout+4)]){
        const bad=Buffer.from(b);mutate(bad);assert.equal(registered(bad),false);
    }
    const batch=0x1970+id*0x50,bank=0x1ad0+id*0x40,number=3+id,
        ix=4+id,owner=6+id,atBL=batch+6,storeBase=0x02024850+id*0x200;
    seq(batch,[0x00c0|(ix<<3),0,0x1840]);lit(batch+2,1,batch+48,ROM+bank);
    bl(atBL,adder);lit(atBL+4,owner,batch+52,storeBase);h(atBL+6,0x6801|(owner<<3));
    lit(atBL+8,2,batch+56,14+id);
    seq(atBL+10,[0x1889,0x1809|(ix<<6),0x7008,0x1c40|(ix<<3),0x0600,0x0e00|ix,
        0x2800|(ix<<8)|(number-1),0xd900|(((batch-atBL-28)/2)&255)]);
    for(let j=0;j<number;j++){w(bank+8*j,0x04020300|j);w(bank+8*j+4,0x00200304+256*j);}
    const batchRows=rom=>api.prepare(rom).plans[0].rows;
    assert.equal(Array.from({length:number},(_,j)=>batchRows(b).has(ROM+bank+8*j)).every(Boolean),true);
    for(const m of [x=>x.writeUInt16LE(0xd900,atBL+24),x=>x.writeUInt16LE(0x7808,atBL+14),
        x=>x.writeUInt16LE(0x1c40|(owner<<3),atBL+16),x=>x[bank+11]=31,x=>x.writeUInt32LE(0x03008000,batch+52)]){
        const bad=Buffer.from(b);m(bad);assert.equal(batchRows(bad).has(ROM+bank),false);
    }
    const wrapped=0x2100+id*0x74,relay=0x1ee0+id*0x78,wrSlot=(relay+100)&~3,
        wrClient=0x2200+id*0x34,wrPool=(wrClient+28)&~3;
    seq(relay,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb087,0x1c0e,0x4690,
        0x4699,0x9c0f,0x9d10,0x9911,0x468a,0x0636,0x0e36,0x4641,
        0x0609,0x0e09,0x4688,0x4649,0x0609,0x0e09,0x4689,0x0424,
        0x0c24,0x062d,0x0e2d,0x4651,0x0609,0x0e09,0x468a]);
    lit(relay+62,7,wrSlot,dest+131);bl(relay+64,adder);
    seq(relay+68,[0x7038,0x7838,0x2101,0x1c22,0x1c2b]);bl(relay+78,adder);
    lit(wrClient,1,wrPool,ROM+wrapped);
    seq(wrClient+2,[0x9000,0x2005+id,0x9001,0x9402,0x1c08,0x2102,0x2200,0x2302]);bl(wrClient+18,relay);
    seq(wrapped,[0x0200,0x0504+id,0x0f02,0x0101+id]);
    const forwarded=rom=>api.prepare(rom).plans[0]?.rows.get(ROM+wrapped);
    assert.equal(forwarded(b)?.[0].width,5);
    for(const m of [x=>x.writeUInt16LE(0x4600,relay+14),
        x=>x.writeUInt16LE(0x1c18,wrClient+10),x=>x.writeUInt16LE(0x0fff,wrapped+6),
        x=>x.writeUInt16LE(0x2200,wrClient+4),x=>x.writeUInt32LE(0x04000000,wrSlot)]){
        const bad=Buffer.from(b);m(bad);assert.equal(forwarded(bad),undefined);
    }
    const lazy=0x2390+id*0x20,reset=lazy-12,lazyPainter=0x2500+id*0x40,lazyTemplate=0x2470+id*0x20,
        cachedReg=4+id,cachedByte=id?0x03004321:0x02003657,
        getByte=0x7800|(cachedReg<<3),putByte=0x7000|(cachedReg<<3);
    lit(reset,1,reset+8,cachedByte);seq(reset+2,[0x20ff,0x7008,0x4770]);
    h(lazy,0xb500|(1<<cachedReg));lit(lazy+2,cachedReg,lazy+32,cachedByte);
    seq(lazy+4,[getByte,0x28ff,0xd106]);lit(lazy+10,0,lazy+36,ROM+lazyTemplate);
    bl(lazy+12,adder);seq(lazy+16,[putByte,getByte]);bl(lazy+20,lazyPainter);
    seq(lazy+24,[getByte,0xbc00|(1<<cachedReg),0xbc02,0x4708]);
    seq(lazyPainter,[0xb510,0xb087,0x0600,0x0e00,0,0x0041,0x1809,0x0089,0xa804,0x1889,0xc91c,0xc01c]);
    lit(lazyPainter+8,2,lazyPainter+32,dest);
    w(lazyTemplate,0x0e1a0201);w(lazyTemplate+4,0x00930b06);
    w(lazyTemplate+8,0x07010300);w(lazyTemplate+12,0x00ab0f05);
    const lazyRows=rom=>api.prepare(rom).plans[0].rows;
    assert.deepEqual(lazyRows(b).get(ROM+lazyTemplate),[
        {src:ROM+lazyTemplate,kind:1,x:2,y:26,width:14,height:6,palette:11,tile:147}]);
    assert.equal(lazyRows(b).has(ROM+lazyTemplate+8),false);
    for(const mutation of [
        x=>x.writeUInt16LE(0x20fe,reset+2),x=>x.writeUInt16LE(0x7048,reset+4),
        x=>x.writeUInt32LE(cachedByte+1,reset+8),x=>x.writeUInt32LE(0x05000000,lazy+32),
        x=>x.writeUInt16LE(0x28fe,lazy+6),x=>x.writeUInt16LE(0xd105,lazy+8),
        x=>x.writeUInt16LE(putByte|1,lazy+16),x=>x.writeUInt16LE(getByte^8,lazy+18),
        x=>x.writeUInt16LE(getByte^1,lazy+24),x=>x.writeUInt16LE(0xc80f,lazyPainter+20),
        x=>x.writeUInt32LE(dest+12,lazyPainter+32),x=>x.writeUInt8(7,lazyTemplate+4),
        x=>x.writeUInt32LE(ROM+lazyTemplate+1,lazy+36)
    ]){const bad=Buffer.from(b);mutation(bad);assert.equal(lazyRows(bad).has(ROM+lazyTemplate),false);}
    const publisher=0x2610+0x40*id,publishCall=publisher+14,pubResource=0x2750+0x20*id,
        paletteUser=0x2900+0x80*id,borderUser=paletteUser+0x40,
        byteId=id?0x03004a01:0x02003901;
    seq(publisher,[0xb5f0,0x464f,0x4646,0xb4c0,0xb083]);
    lit(publishCall-4,5,publisher+48,byteId);lit(publishCall-2,0,publisher+52,ROM+pubResource);
    bl(publishCall,adder);seq(publishCall+4,[0x7028,0x7828]);
    lit(publishCall+8,4,publisher+56,0x21d);
    seq(publishCall+10,[0x1c21,0x22d0]);bl(publishCall+14,paletteUser);
    seq(publishCall+18,[0x7828,0x2100,0x1c22,0x230d]);bl(publishCall+26,borderUser);
    seq(paletteUser,[0xb530,0x1c0c,0x1c15,0x0600,0x0e00,0x0424,0x0c24,0x062d,0x0e2d,0x2100]);
    const property=0x2b00+0x40*id;
    bl(paletteUser+20,property);seq(property,[0xb500,0x0600,0x0e02,0x0609,0x0e08,0x2807,0xd866,0x0080]);
    seq(borderUser,[0xb530,0x1c0c,0x0600,0x0e05,0x0624,0x0e24,0x4800,0x8002,0x4800,0x7003,
        0x4900,0x1c28,0xf000,0xf800,0x1c28,0x2111,0xf000,0xf800,0x1c28]);
    bl(borderUser+38,lazyPainter);
    w(pubResource,0x08010300);w(pubResource+4,0x01040f0c);
    w(pubResource+8,0x04050400);w(pubResource+12,0x01030f0c);
    assert.deepEqual(lazyRows(b).get(ROM+pubResource),[
        {src:ROM+pubResource,kind:0,x:3,y:1,width:8,height:12,palette:15,tile:260}]);
    assert.equal(lazyRows(b).has(ROM+pubResource+8),false);
    for(const address of [publisher,publishCall-4,publishCall+4,publishCall+6,publishCall+14,publishCall+18,
        publishCall+26,paletteUser+4,property+10,borderUser+22,borderUser+38,lazyPainter+32,publisher+52,pubResource+3]){
        const bad=Buffer.from(b);bad[address]^=1;
        if(address===pubResource+3)bad[address]=31;
        assert.equal(lazyRows(bad).has(ROM+pubResource),false,address.toString(16));
    }
    const paired=0x2c00+id*0x80,confirmTemplate=0x2df0+id*0x20;
    for(let i=0;i<2;i++){
        const f=paired+40*i;
        seq(f,[0xb500,0xb083]);lit(f+4,0,f+36,ROM+confirmTemplate);
        seq(f+6,[0x2183+id,0x0089,0x9100,0x210a+id,0x9101,0x2100|i,0x9102,0x2102,0x2200,0x2302]);
        bl(f+26,relay);seq(f+30,[0xb003,0xbc01,0x4700]);
    }
    w(confirmTemplate,0x060a1200);w(confirmTemplate+4,0x00a50c04);
    w(confirmTemplate+8,0x070c1300);w(confirmTemplate+12,0x00b70c04);
    assert.deepEqual(lazyRows(b).get(ROM+confirmTemplate),[
        {src:ROM+confirmTemplate,kind:0,x:18,y:10,width:6,height:4,palette:12,tile:165}]);
    assert.equal(lazyRows(b).has(ROM+confirmTemplate+8),false);
    for(const address of [paired+6,paired+12,paired+16,paired+22,paired+26,paired+34,paired+36,
        paired+40+4,paired+40+18,paired+40+32,paired+40+36,confirmTemplate+1]){
        const bad=Buffer.from(b);bad[address]^=1;
        if(address===confirmTemplate+1)bad[address]=29;
        assert.equal(lazyRows(bad).has(ROM+confirmTemplate),false,address.toString(16));
    }
    fs.writeFileSync(`${dir}/window-layout-${id}.gba`,b);
    fs.writeFileSync(`${dir}/window-layout-${id}.expect`,[dest,ROM+src,fields.length,
        ...fields.flatMap((_,i)=>[b.readInt32LE(src+8*i),b.readInt32LE(src+8*i+4)]),ROM+book,ROM+geometry,
        b.readUInt32LE(geometry),b.readUInt32LE(geometry+4),expected[0][0],expected[0][1],ROM+callback+1,0x9e+id].join(" ")+"\n");
}
console.log("PASS bounded creation, indexed groups, clearing and 2 lazy cache and 2 window publisher, and 2 paired confirmation relocations with 78 rejecting mutations");
