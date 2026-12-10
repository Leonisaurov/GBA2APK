"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),api=require("../menu-text-lowering"),ROM=0x08000000;
const dir=process.argv[2];
for(const [id,fn,button,start,src,met] of [[0,0x880,0x430,0x310,0xd10,0xe08],[1,0x960,0x490,0x350,0xe20,0xe90]]){
    const b=Buffer.alloc(0x11000),w=(a,v)=>b.writeUInt32LE(v>>>0,a),h=(a,v)=>b.writeUInt16LE(v,a),
        seq=(p,ops)=>ops.forEach((v,n)=>h(p+2*n,v));
    const lit=(p,r,a)=>h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));
    const bl=(p,d)=>{const x=d-p-4;seq(p,[0xf000|((x>>12)&2047),0xf800|(x>>1&2047)]);};
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+fn+0x22a+1);
    seq(fn,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb083,0x1c0c,0x0600,0x0e00,0x9000,0x0412,0x0c15]);
    seq(fn+0x58,[0x7821,0x1c08,0x38f7,0x2807,0xd900,0xe0d3]);
    seq(fn+0x22a,[0x7820,0x28ff,0xd000,0xe712]);seq(fn+0x248,[0xbcf0,0xbc02,0x4708]);
    seq(button,[0xb5f0,0x4647,0xb480,0xb086,0x4680,0x1c0d,0x980c,0x0612,0x0e12,0x0600,0x0e07]);
    seq(button+0x4e,[0x2d00,0xd015,0x2000,0x1c29,0x2200]);bl(button+0x58,fn);
    lit(start,0,start+0x18);lit(start+2,1,start+0x1c);w(start+0x18,ROM+src);w(start+0x1c,ROM+src+0x18);
    seq(start+4,[0x2501,0x9500,0x2200,0x2300]);bl(start+12,button);
    const bytes=[0xf8,2+id,0,0xbc+id,0xfc,1,3,0xfe,0xce,0xff],second=[0xca,0xf9,7,0xff];
    b.set(bytes,src);b.set(second,src+0x18);
    const rows=[];
    for(let j=0;j<13;j++)rows.push([j*2,0,8*(1+j%3),12]);
    b.set(rows.flat(),met);
    for(const [i,field] of [0x7800,0x7880,0x78c0].entries()){
        const p=0x700+i*0x18;
        seq(p,[0x0600,0x4902,0x0d80,0x1840,field,0x4770]);w(p+12,ROM+met);
    }
    const fns=0xc20,ft=0xca0,cb=0xf40,glyphs=0x3000+0x240*id,stride=id?64:32,attr=glyphs+512*stride;
    seq(fns,[0xb510,0x0600,0x0e04,0x2300,0x4803,0x1d02,0x1c01,0x6808,0x4284,0xd103,0x6810,0xe007,0,0,
        0x3208,0x3108,0x3301,0x2b01,0xd9f3,0x2000,0xbc10,0xbc02,0x4708]);
    w(fns+24,ROM+ft);w(ft,0);w(ft+4,ROM+cb+1);w(ft+8,1);w(ft+12,ROM+cb+0x42+1);
    seq(cb,[0xb500,0x0400,0x0c02,0x2901,0xd006,0x4802,0x1810,0x7800,0xe003,0,0,0,0x2008,0xbc02,0x4708]);
    w(cb+20,ROM+attr);seq(cb+0x42,[0x2010,0x4770]);
    for(let j=0;j<512;j++)b[attr+j]=1+(j+id)%15;
    const getter=0x1280,table=0x12a0,fonts=0x1600+0x80*id,selector=0x03001000+4*id,run=0x14a0;
    seq(getter,[0xb500,0x0600,0x0e02,0x0609,0x0e09,0x2000,0x2907,0xd85f,0x0088,0x4902,0x1840,0x6800,0x4687]);
    w(table-4,ROM+table);
    seq(0x1350,[0xbc02,0x4708]);
    for(const [i,field] of [4,5,6,7,8,8,9,9].entries()){
        const q=0x12c0+16*i,reg=i<4?0:1;
        w(table+i*4,ROM+q);lit(q,1-reg,q+12);
        seq(q+2,i<4?[0x0050,0x1880,0x0080,0x1840]:[0x0051,0x1889,0x0089,0x1809]);
        h(q+10,0x7800|(field<<6)|(reg<<3));w(q+12,ROM+fonts);
        w(fonts+i*12,i===7?0:ROM+cb+1);
        b.set([8+i,8+id,i%3,0,i,2,0,0],fonts+i*12+4);
    }
    seq(0x1430,[0x4901,0x6008,0x4770,0]);w(0x1438,selector);
    seq(0x1440,[0xb500,0x4802,0,0,0xbc01,0x4700]);w(0x144c,ROM+fonts);bl(0x1444,0x1430);
    seq(run,[0xb510,0x1c04,0x7961,0x4808,0x6802,0x0048,0x1840,0x0080,0x1880,0x6801,
        0x1c20,0,0,0x0400,0x0c00,0x2802,0xd0f0,0xbc10,0xbc02,0x4708]);
    h(0x1510,0x4708);bl(run+22,0x1510);w(run+40,selector);
    const line=run+0x4c;
    seq(line,[0x7971,0,0x6802,0x0048,0x1840,0x0080,0x1880,0x7af1,0x7940,0x1809]);
    lit(line+2,0,line+28);w(line+28,selector);
    const draw=0x1700+id*0x60,wrap=0x1800+id*0xb0,leaf=0x1980+id*0x1c0,atlas=0x2100+id*0x80;
    seq(draw,[0xb530,0xb086,0x0600,0x0e00,0x0609,0x0412,0x0c12,0x041b,0x0c1b,0,
        0x0d89,0x1909,0x880d,0x016d,0,0x192d,0x2480,0x9400,0x9401,0x9202,0x9303,0x788c,0x9404,0x78c9,0x9105,0x1c29,0x2200,0x2300,
        0,0,0x1c20,0xb006,0xbc30,0xbc02,0x4708]);
    lit(draw+18,4,draw+72);w(draw+72,ROM+met);lit(draw+28,4,draw+76);w(draw+76,ROM+atlas);
    seq(wrap,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb089,0x9c11,0x9d12,0x9e13,0x46b0,0x9e14,0x46b1,0x9e15,0x46b2,0x9e16,0x46b4]);
    seq(wrap+136,[0x4640,0x9000,0x464e,0x9601,0x4650,0x9002,0x4666,0x9603,0x2000,0x9004,0xa805]);
    seq(leaf,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb08b,0x9000,0x9101,0x9813,0x9914]);
    seq(leaf+238,[0x7812,0x1c28,0x2101,0x4008,0x0080]);seq(leaf+404,[0x7812,0x1c28,0x4018,0x0080,0x4102]);
    bl(draw+56,wrap);bl(wrap+158,leaf);
    for(let i=0;i<1400;i++)b[atlas+i]=(i*5^(i>>>4)^0x5a^id*17)&255;
    const fontCall=0x2740+id*0x60,consumer=0x2860+id*0x60,colors=0x2a00+id*0x100,r=id?4:5,s=id?5:4;
    seq(consumer,[0xb530,0x1c02,0x2300,0,0,0x07d8,0x2800,0xd007,0x7810,0x3202,0xe006]);
    lit(consumer+6,5,consumer+24);w(consumer+24,0x03000600);
    lit(consumer+8,4,consumer+28);w(consumer+28,ROM+colors);
    seq(consumer+32,[0x8810,0x0a00,0x1900,0x7800,0x0040,0x1940,0x8800,0x8008,0x3102,0x3301,0x2b0f,
        0xdde8,0xbc30,0xbc01,0x4700]);
    for(let i=0;i<256;i++)b[colors+i]=[6,4,2,0].reduce((n,s)=>3*n+((i>>>s)&3)%3,0);
    seq(fontCall-12,[id?0x01b1:0x0171,0,0x1808|r,0,0x1c00|(r<<3),0x1c01|(s<<3)]);
    lit(fontCall-10,0,fontCall+52);w(fontCall+52,ROM+glyphs);
    lit(fontCall-6,s,fontCall+56);w(fontCall+56,0x03003000+id*0x100);
    for(let i=0;i<stride/16;i++){
        const q=fontCall+12*i;
        bl(q,consumer);
        if(i+1<stride/16)seq(q+4,[0x1c00|(r<<3),0x3010+i*16,0x1c01|(s<<3),id?0x3120+i*32:0x3140]);
    }
    const readWidth=fontCall+(id?40:16);
    lit(readWidth,0,fontCall+60);w(fontCall+60,ROM+attr);seq(readWidth+2,[0x1830,0x7801]);
    const alternate=fontCall+74;
    seq(alternate-6,[0x0102,0x4302,0,0x7804,0x2081,0x18c0,0x4684,0x1c1e,0x3680,0x250e,0x18c8,0x7002,0x7034,0x4660,
        0x7005,0x3101,0x297f,0xddf7]);
    lit(alternate-2,0,fontCall+112);w(fontCall+112,ROM+attr);
    for(let i=0;i<stride;i++)b[glyphs+(0xbc+id)*stride+i]=(i*11^0x39^id*13)&255;
    const printerCall=0x2c40+id*0x80,printer=0x2d40+id*0x90,init=0x2f00+id*0x40,
        phrase=0x2f80+id*0x30,style=phrase+0x10;
    seq(printerCall,[0x9500,0x9501,0,0x9102,0x9603,0,0x9104,0x2102,0x2202,0x2300]);
    lit(printerCall+4,1,printerCall+32);w(printerCall+32,ROM+style);
    lit(printerCall+10,1,printerCall+36);w(printerCall+36,ROM+phrase);bl(printerCall+20,printer);
    seq(printer,[0xb570,0x464e,0x4645,0xb460,0xb084,0x1c0d,0x990a,0x4688,0x990b,0x4689,0x9e0c]);
    seq(printer+74,[0x466b,0x7870,0x0100,0x250f,0x7318,0x7833,0x1c28,0x4018]);
    seq(printer+98,[0x466b,0x78b0,0x0100,0x402a,0x4302,0x735a]);
    seq(init,[0xb5f0,0x1c06,0x4694,0x0609,0x0e0d]);bl(printer+118,init);
    b.set([0xd1,0xfc,1,8,0xd2,0xff],phrase);
    b.set([id,9+id,14-id],style);
    const helper=0xb580+0x40*id,labelCall=0xb660+0x30*id,indexed=0xb740+0x80*id,
        matrix=0xb880+0x40*id,first=0xb940+0x30*id,label=0xba30+0x20*id;
    seq(helper,[0xb570,0xb083,0x1c05,0x0612,0x0e16]);
    seq(helper+30,[0x2000,0x1c29,0x2200]);bl(helper+36,fn);
    seq(helper+40,[0x7821,0x2314,0x425b,0x1c1a,0x1a12,0x0612,0x0e12]);
    seq(helper+86,[0xb003,0xbc70,0xbc01,0x4700]);
    const secondary=0xbc40+0xc0*id,helpStyle=label+8;
    lit(helper+54,0,helper+0x74);w(helper+0x74,ROM+helpStyle);
    seq(helper+56,[0x9000,0x2000,0x9001,0x9502,0x1c08,0x2100,0x2301]);bl(helper+70,secondary);
    seq(secondary,[0xb570,0xb084,0x1c0c,0x9e08,0x9d09,0x990a]);
    seq(secondary+82,[0x466a,0x7870,0x0100,0x240f,0x7310,0x7832,0x1c20]);
    seq(secondary+106,[0x466a,0x78b0,0x0100,0x4021,0x4301,0x7351]);bl(secondary+124,init);
    b.set([2+id,5,8],helpStyle);
    lit(labelCall,0,labelCall+20);w(labelCall+20,ROM+label);seq(labelCall+2,[0x2100,0x2201]);bl(labelCall+6,helper);
    b.set([0x29,0x32,0x11,0xff],label);
    seq(indexed,[0x2101,0x9100,0x9101,0,0x9102,0x2100,0x9103,0,0x464b,0x19d9,0x1871,0x0089,0x1889,
        0x6809,0x9104,0x2102,0x2206,0x2300]);
    lit(indexed+6,1,indexed+80);w(indexed+80,ROM+style);
    lit(indexed+14,2,indexed+84);w(indexed+84,ROM+matrix);bl(indexed+36,printer);
    seq(indexed+54,[0x1c70,0x0600,0x0e06,0x2e02,0xd9c1]);
    for(let i=0;i<6;i++){
        w(matrix+4*i,ROM+first+8*i);
        b.set([0x40+i,1,2,3,4,5,6,255],first+8*i);
    }
    const fontPlans=require("../window-layout").prepareFonts(b).plans;
    assert.equal(fontPlans.length,1);
    assert.equal(api.prepare(b,fontPlans).glyphWidths.has(ROM+attr),true);
    assert.equal(api.prepare(b,fontPlans).glyphTiles.get(ROM+glyphs).images.get(0xbc+id).length,stride*4);
    assert.equal(api.prepare(b,fontPlans).sites.has(ROM+alternate),id===1);
    const wrongColors=Buffer.from(b);wrongColors[colors+28]=13;
    assert.equal(api.prepare(wrongColors,fontPlans).glyphTiles.size,0);
    const tooWide=Buffer.from(b);tooWide[attr+2]=17;
    assert.equal(api.prepare(tooWide,fontPlans).glyphWidths.has(ROM+attr),false);
    const result=api.prepare(b);
    assert.equal(result.rootCount,10);assert.equal(result.exports.size,bytes.length+second.length+6+52);assert.equal(result.icons.size,1);
    assert.deepEqual(result.colors.get(ROM+style),[id,9+id,14-id]);
    assert.deepEqual(result.colors.get(ROM+helpStyle),[2+id,5,8]);
    assert.equal(result.sites.has(ROM+secondary+84),true);
    assert.equal(result.exports.get(ROM+phrase).expr,0xd1);
    assert.deepEqual(result.pages.get(ROM+matrix),Array.from({length:6},(_,i)=>ROM+first+i*8));
    assert.equal(result.exports.get(ROM+label).expr,0x29);
    const badMatrix=Buffer.from(b);badMatrix.writeUInt32LE(ROM+first+12,matrix+4);
    assert.equal(api.prepare(badMatrix).pages.has(ROM+matrix),false);
    const badStyle=Buffer.from(b);badStyle[style+2]=16;
    assert.equal(api.prepare(badStyle).exports.has(ROM+phrase),false);
    assert.deepEqual(api.decode(b,ROM+src).map(t=>t.kind),["button","glyph","glyph","directive","break","glyph","end"]);
    assert.equal(result.sites.has(ROM+fn+0x22a),true);
    assert.equal(result.attributes.has(ROM+fonts),true);
    assert.deepEqual(result.targets.get(ROM+run+18),[ROM+cb+1]);
    assert.equal(result.sites.has(ROM+line+16),true);
    const wrongSlot=Buffer.from(b);wrongSlot.writeUInt32LE(selector+4,run+40);
    assert.equal(api.prepare(wrongSlot).sites.has(ROM+run+18),false);
    const corruptRow=Buffer.from(b);corruptRow[fonts+6]=8;
    assert.equal(api.prepare(corruptRow).attributes.has(ROM+fonts),false);
    const area=result.icons.get(ROM+met).area;
    assert.equal(area.get(0),0x5a^id*17);
    assert.equal(area.get(512),(512*5^32^0x5a^id*17)&255);
    assert.equal(area.has(32),false);
    for(const change of [x=>x.writeUInt16LE(0x247f,draw+32),x=>x.writeUInt16LE(0x7813,leaf+404),
                         x=>x.writeUInt32LE(ROM+b.length-128,draw+76)]){
        const changed=Buffer.from(b);change(changed);assert.equal(api.prepare(changed).icons.get(ROM+met).area,undefined);
    }
    for(const edit of [
        b=>b.writeUInt16LE(0x4629,button+0x54),b=>b.writeUInt16LE(0x2201,start+8),
        b=>b[src+1]=13,b=>b[src+5]=127,b=>b[src+bytes.length-1]=0
    ]){
        const x=Buffer.from(b);edit(x);
        assert.equal(api.prepare(x).exports.has(ROM+src),false);
    }
    const one=0xbe00,choose=0xbe40,desc=0xbed0,list=0xbeb0,copy=0xbf20,state=0x02002400+4*id;
    seq(one,[0x2101,0x9100,0x9601,0,0x9102,0x9603,0,0x6809,0x9104,0x2102,0x2203,0x2305]);
    lit(one+6,1,one+32);w(one+32,ROM+desc);lit(one+12,1,one+36);w(one+36,ROM+list);bl(one+24,printer);
    seq(choose,[0x2101,0x9100,0x2200,0x9201,0,0x9102,0x9203,0,0,0x6821,0x8a49,0x0089,0x1889,
        0x6809,0x9104,0x2102,0x2203,0x2305]);
    lit(choose+8,1,choose+44);w(choose+44,ROM+desc);
    lit(choose+14,2,choose+48);w(choose+48,ROM+list);
    lit(choose+16,4,choose+52);w(choose+52,state);bl(choose+36,printer);
    b.set([2,3+id,5],desc);
    for(let i=0;i<3;i++){
        w(list+4*i,ROM+copy+8*i);
        b.set([0x40+i,1,2,3,4,5,6,255],copy+8*i);
    }
    const opening=api.prepare(b);
    assert.deepEqual(opening.pages.get(ROM+list),Array.from({length:3},(_,i)=>ROM+copy+8*i));
    assert.deepEqual(opening.colors.get(ROM+desc),[2,3+id,5]);
    assert.equal(opening.sites.has(ROM+one+14),true);
    assert.equal(opening.sites.has(ROM+choose+26),true);
    for(const alter of [x=>x.writeUInt32LE(0x04000100,choose+52),x=>x.writeUInt16LE(0x8a09,choose+20)]){
        const x=Buffer.from(b);alter(x);
        assert.equal(api.prepare(x).sites.has(ROM+choose+26),false);
    }
    const wrongStory=Buffer.from(b);wrongStory[list+4]++;
    assert.equal(api.prepare(wrongStory).pages.has(ROM+list),false);
    const expander=0xc080+4*id,caller=0xc220+4*id,dialog=0xc300+16*id;
    seq(expander,[0xb530,0x1c04,0x1c0d,0x782a,0x3501,0x1c10,0x38fa,0x2805]);
    bl(expander+0x44,expander);
    seq(expander+0x4c,[0x7022,0x3401,0x782a,0x3501,0x7022]);
    seq(expander+0xe0,[0x20ff,0x7020,0x1c20,0xbc30,0xbc02,0x4708]);
    const bufReg=4+id;
    lit(caller,2,caller+28);lit(caller+2,bufReg,caller+32);w(caller+28,ROM+dialog);w(caller+32,0x02007300);
    seq(caller+4,[0x4282|bufReg<<3,0xd004,0x1c00|bufReg<<3,0x1c11]);bl(caller+12,expander);
    b.set([0xb4+id,0xfd,1,0xfe,0xca,0xff],dialog);
    assert.equal(api.prepare(b).exports.get(ROM+dialog)?.expr,0xb4+id);
    for(const [pos,value] of [[expander+6,0x782b],[caller+6,0xd001],[caller+10,0x1c01]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(value,pos);
        assert.equal(api.prepare(bad).exports.has(ROM+dialog),false);
    }
    const expandWithSaved=0xc2a0+id*0x20,spare=0xc355+id*0x10;
    lit(expandWithSaved+(id?2:0),bufReg,expandWithSaved+12);w(expandWithSaved+12,0x02007200+id*8);
    lit(expandWithSaved+(id?0:2),1,expandWithSaved+16);w(expandWithSaved+16,ROM+spare);
    h(expandWithSaved+4,0x1c00|bufReg<<3);bl(expandWithSaved+6,expander);b.set([0xbd+id,0xfd,1,0xff],spare);
    const savedText=rom=>api.prepare(rom).exports.get(ROM+spare)?.expr;
    assert.equal(savedText(b),0xbd+id);
    for(const edit of [x=>x.writeUInt16LE(0x1c00|((bufReg+1)<<3),expandWithSaved+4),
        x=>x.writeUInt32LE(0x05000000,expandWithSaved+12),
        x=>x.writeUInt16LE(0x4628,expandWithSaved+6)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(savedText(bad),undefined);
    }
    const arrow=0xc020+0x10*id,timings=arrow+48,arrowAtlas=0xc480+id*0x20,otherAtlas=arrowAtlas+0x400;
    seq(arrow,[0x7928,0,0x6831,0x0449,0x0f89,0x1889,0x780a,0x2180,0x9100,0x2110,0x9101,
        0x7a29,0x9102,0x7a69,0x9103,0x210a,0x9104,0x210c,0x9105,0x1c19,0x2300]);
    lit(arrow+2,2,timings+4);w(timings+4,ROM+timings);w(timings,0x10201000+8*id);bl(arrow+42,wrap);
    lit(arrow-12,3,timings+8);h(arrow-10,0xe003);w(timings+8,ROM+arrowAtlas);
    lit(arrow-2,3,timings+12);w(timings+12,ROM+otherAtlas);
    for(let i=0;i<800;i++){b[arrowAtlas+i]=(i*7+43+id)&255;b[otherAtlas+i]=(i*7+68+id)&255;}
    const probe=ROM+arrowAtlas+64,proof=api.prepare(b).cursorAtlases;
    assert.equal(proof.get(ROM+arrowAtlas).get(64),(64*7+43+id)&255);
    assert.equal(proof.get(ROM+arrowAtlas).has(113),false);
    assert.equal(api.prepare(b).exports.get(ROM+timings+2)?.expr,32);
    const badArrow=Buffer.from(b);badArrow.writeUInt8(127,timings+2);
    assert.equal(api.prepare(badArrow).exports.has(ROM+timings),false);
    const legacy=0xcd00+id*0x26,headline=0xce80+id*0x52,short=0xcff2+id*7;
    seq(legacy,[0xb570,0xb084,0x1c0c,0x9e08,0x9d09,0x990a]);
    seq(legacy+20,[0x9100,0x4669,0x7108,0x4668,0x7144,0x7182,0x71c3]);
    seq(legacy+82,[0x466a,0x7870,0x0100,0x240f,0x7310,0x7832,0x1c20]);
    seq(legacy+106,[0x466a,0x78b0,0x0100,0x4021,0x4301,0x7351]);
    seq(legacy+118,[0x4668,0x1c29,0x2200]);bl(legacy+124,init);
    seq(headline,[0x6821,0x311c,0x9100,0x9701-id*256,0,0x9102,0x2102+id,0x2208+id,0x2301+id*8]);
    const shortSlot=(headline+28)&~3;lit(headline+8,1,shortSlot);w(shortSlot,ROM+short);bl(headline+18,legacy);
    b.set([0xb1+id,0xba,0x91,0xff],short);
    assert.equal(api.prepare(b).exports.get(ROM+short)?.expr,0xb1+id);
    for(const change of [x=>x.writeUInt16LE(0x9103,headline+10),x=>x.writeUInt16LE(0x9909,legacy+10),
        x=>x.writeUInt16LE(0x2811,legacy+122),x=>x.writeUInt32LE(0x02006990,shortSlot),
        x=>{x[short+3]=0xfc;x[short+4]=0xfe;} ]){
        const bad=Buffer.from(b);change(bad);assert.equal(api.prepare(bad).exports.has(ROM+short),false);
    }
    const sizing=0xcf40+id*0x24,sizingSite=0xcfc0+id*0x10,base=fonts+96;
    seq(sizing,[0x0600,0x0609,0x0e09,0,0x0dc0,0x1809,0x1889,0x7808,0x4770]);
    const loc=(sizing+24)&~3;lit(sizing+6,2,loc);w(loc,ROM+base);
    seq(sizingSite,[0x2002+id,0x2100+id]);bl(sizingSite+4,sizing);
    const sizes=Array.from({length:8},(_,i)=>i===7?[0,0]:[5+i%3,8+id]).flat();b.set(sizes,base);
    const rulers=api.prepare(b);
    assert.deepEqual(rulers.fontMetrics.get(ROM+base),sizes);
    assert.match(rulers.sites.get(ROM+sizing+14),/NativeMenuText\.metric/);
    for(const change of [x=>x.writeUInt32LE(ROM+base+2,loc),x=>x.writeUInt16LE(0x0d80,sizing+8),
        x=>x[base+1]=17,x=>x[base+14]=1,x=>x.writeUInt16LE(0x2102,sizingSite+2)]){
        const bad=Buffer.from(b);change(bad);assert.equal(api.prepare(bad).fontMetrics.size,0);
    }
    const initDefault=0xd100+id*0x22,sel=(initDefault+168)&~3;
    seq(initDefault,[0xb5f0,0x4647,0xb480,0xb084,0x9c0a,0x9d0b,0x9f0c,0x0609,0x0e09,0x061b,0x0e1b]);
    seq(initDefault+38,[0x4668,0x7141,0x7183,0x71c4,0x7203,0x7244]);
    lit(initDefault+50,0,sel);w(sel,selector);
    seq(initDefault+52,[0x6800,0x004b,0x185b,0x009b,0x181b,0x7998,0x7290,0x4669,0x79d8,0x72c8,0x466d,0x7a19]);
    seq(initDefault+92,[0x4308,0x7328,0x466c,0x7a19,0x0909,0x0109,0x4030,0x4308,0x7320,0x7a58]);
    seq(initDefault+124,[0x430a,0x7362,0x4669,0x7a58,0x0900,0x0100,0x4032,0x4302,0x734a,0x4668,0x4641,0x1c3a]);
    bl(initDefault+148,init);
    const defaults=rom=>{const sites=api.prepare(rom).sites;return [62,68,74,98,110,130].map(off=>sites.get(ROM+initDefault+off));};
    assert(defaults(b).every(x=>x&&x.includes(`g.rw(0x${selector.toString(16)})`)));
    for(const change of [x=>x.writeUInt32LE(selector+4,sel),x=>x.writeUInt16LE(0x185a,initDefault+56),
        x=>x.writeUInt16LE(0x7a18,initDefault+98),x=>x.writeUInt16LE(0x8708,initDefault+124),x=>x.writeUInt16LE(0x46c0,initDefault+148)]){
        const bad=Buffer.from(b);change(bad);assert(defaults(bad).every(x=>x===undefined));
    }
    const cursorCall=0xd290+id*0x28,cursorWord=(cursorCall+28)&~3,cursor=0xd340+id*9;
    lit(cursorCall,2,cursorWord);w(cursorWord,ROM+cursor);
    seq(cursorCall+2,[0x782b,0x2004,0x9000,0x2100,0x9101,0x9102,0x2102,0x2303]);
    bl(cursorCall+18,initDefault);b.set([0xc6+id,0xff],cursor);
    assert.equal(api.prepare(b).exports.get(ROM+cursor)?.expr,0xc6+id);
    for(const change of [x=>x.writeUInt16LE(0x2201,cursorCall+4),
        x=>x.writeUInt16LE(0xd001,cursorCall+4),x=>x.writeUInt16LE(0x9103,cursorCall+12),
        x=>x.writeUInt16LE(0x46c0,initDefault+148)]){
        const bad=Buffer.from(b);change(bad);assert.equal(api.prepare(bad).exports.has(ROM+cursor),false);
    }
    const preset=0xd520+id*0x32,bankSlot=(preset+0xa8)&~3,mod=0xd800+id*0x54,bank=0xda00+id*0x3c,
        choices=3+id,lexicon=0xd940+id*0x30;
    seq(preset,[0xb510,0x0600,0x0609,0x0e0a,0x2800,0xd11f,0x4800,0x6800,0x7a00,0x2800,0xd106,0,0xe005]);
    lit(preset+22,4,bankSlot);w(bankSlot,ROM+bank);
    lit(preset+0x24,4,bankSlot+4);w(bankSlot+4,ROM+bank+4*choices);
    bl(preset+0x26,init);
    seq(preset+0x2a,[0x0400,0x0c00,0x2100|choices]);bl(preset+48,mod);
    seq(preset+0x34,[0x0400,0x0b80,0x1900,0x6803,0x4800,0x6804,0xe00c]);
    lit(preset+0x4c,1,bankSlot+8);w(bankSlot+8,ROM+bank+8*choices);
    seq(preset+0x4e,[0x0090,0x1840,0x6803,0x4800,0x6800,0x4900,0x1844,0x2200,0x7818,0x28ff,
        0xd00c,0x18a1,0x1898,0x7800,0x7008,0x1c50,0x0600,0x0e02,0x2a06,0xd803,0x1898,0x7800,0x28ff,
        0xd1f2,0x2a07,0xd807,0x21ff,0x18a0,0x7001,0x1c50,0x0600,0x0e02,0x2a07,0xd9f8,0xbc10,0xbc01,0x4700]);
    seq(mod,[0x2900,0xd058,0x2301,0x4288,0xd200,0x46f7,0xb410,0x2401]);
    seq(mod+48,[0x2200,0x4288,0xd300,0x1a40,0x084c,0x42a0,0xd305,0x1b00]);
    for(let j=0;j<2*choices+3;j++){
        w(bank+4*j,ROM+lexicon+4*j);b.set([0xa1+j+id,0xbb,0xc2,0xff],lexicon+4*j);
    }
    const getPresets=rom=>api.prepare(rom).pages.get(ROM+bank);
    assert.deepEqual(getPresets(b),Array.from({length:choices},(_,i)=>ROM+lexicon+4*i));
    assert.equal(api.prepare(b).pages.get(ROM+bank+8*choices).length,3);
    assert.equal(api.prepare(b).exports.get(ROM+lexicon)?.expr,0xa1+id);
    for(const change of [x=>x.writeUInt16LE(0x2101,preset+46),x=>x.writeUInt16LE(0x2a05,preset+0x72),
        x=>x.writeUInt16LE(0xdf06,mod),x=>x[lexicon]=0xfc,x=>x.writeUInt32LE(ROM+lexicon,bank+8*choices+12)]){
        const bad=Buffer.from(b);change(bad);
        // A fourth valid row in the explicit bank is allowed if its own
        // non-pointer endpoint still follows; an unterminated name is not.
        if(bad.readUInt32LE(bank+8*choices+12)===ROM+lexicon)assert.equal(api.prepare(bad).pages.get(ROM+bank+8*choices).length,4);
        else assert.equal(getPresets(bad),undefined);
    }
    const keyboard=0xdf00+id*0x20,pick=keyboard+70,fieldsAt=(keyboard+0xd0)&~3,
        descs=0xdc60+id*0x38,heading=0xdd84+id*0x1c,live=0x02009920+4*id,rel=0x164+4*id;
    h(keyboard,0xb570);lit(keyboard+2,4,fieldsAt);w(fieldsAt,live);
    lit(pick-46,6,fieldsAt+4);w(fieldsAt+4,rel-14);
    seq(pick-6,[0x6821,0,0x194b,0,0x360e,0x1988,0x7800,0x0080,0x1880,0x6800,0x6018,0x7900]);
    lit(pick-4,5,fieldsAt+8);w(fieldsAt+8,rel);lit(pick,2,fieldsAt+12);w(fieldsAt+12,ROM+descs);
    seq(pick+24,[0x6822,0x1950,0x6800,0x7841,0x00c9,0x20f0,0x1a40,0x1040,0x3006]);
    bl(pick+70,init);seq(pick+74,[0x6821,0x194d,0x6828,0x7800,0x2800]);
    for(let j=0;j<3;j++){
        const row=descs-12*(3-j),text=heading+j*8;
        w(row,((4+j)<<8)|(j<<16));w(row+4,1);w(row+8,ROM+text);
        w(descs+4*j,ROM+row);b.set([0xd1+j,0xba,0x91+id,0xff],text);
    }
    w(descs+12,ROM+descs-12);
    const use=keyboard+0xa0;
    lit(use,2,fieldsAt+16);w(fieldsAt+16,rel);
    seq(use+2,[0x1889,0x6809,0x688a]);
    const k=api.prepare(b);
    assert.equal(k.keyboards.size,3);assert.equal(k.pages.get(ROM+descs).length,4);
    assert.match(k.sites.get(ROM+use+6),/keyboard.*8,true/);
    assert.match(k.sites.get(ROM+pick+80),/keyboard.*0,false/);
    assert.equal(k.exports.get(ROM+heading)?.expr,0xd1);
    for(const change of [x=>x.writeUInt32LE(0x05000000,fieldsAt),x=>x.writeUInt32LE(rel+2,fieldsAt+8),
        x=>x.writeUInt32LE(ROM+descs-8,descs),x=>x[descs-35]=33,x=>x.writeUInt16LE(0x6808,pick+12)]){
        const bad=Buffer.from(b);change(bad);assert.equal(api.prepare(bad).keyboards.size,0);
    }
    const stateCount=3+id,permEnd=0xe0b0,perm=permEnd-2*stateCount,pickPage=0xde20+id*0x18,prevPage=pickPage+0x38;
    const shifts=[Array.from({length:stateCount},(_,j)=>(j+1)%stateCount),Array.from({length:stateCount},(_,j)=>(j+stateCount-1)%stateCount)];
    for(const [i,fn] of [pickPage,prevPage].entries()){
        const pool=(fn+24)&~3;
        lit(fn,1,pool);w(pool,ROM+perm+i*stateCount);lit(fn+2,0,pool+4);w(pool+4,live);
        h(fn+4,0x6800);lit(fn+6,2,pool+8);w(pool+8,rel-8);
        seq(fn+8,[0x1880,0x7800,0x1840,0x7800,0x4770]);
        b.set(shifts[i],perm+i*stateCount);
    }
    w(permEnd,ROM+init+1);
    const pagesMatch=rom=>api.prepare(rom).sites.get(ROM+prevPage+14);
    assert.match(pagesMatch(b),/NativeMenuText.read/);
    const stateExports=api.prepare(b).exports;
    assert.deepEqual(shifts.flat().map((_,i)=>stateExports.get(ROM+perm+i)?.expr),shifts.flat());
    for(const change of [x=>x[perm]=8,x=>x.writeUInt32LE(ROM+init,permEnd),
        x=>x.writeUInt32LE(rel-9,((prevPage+24)&~3)+8),x=>x.writeUInt16LE(0x7801,pickPage+10)]){
        const bad=Buffer.from(b);change(bad);assert.equal(pagesMatch(bad),undefined);
    }
    const directPage=pickPage-32,directPool=(directPage+16)&~3,firstPages=perm-stateCount;
    seq(directPage,[0x0600,0x0e00,0,0x1840,0x7800,0x4770]);lit(directPage+4,1,directPool);w(directPool,ROM+firstPages);
    b.set(Array.from({length:stateCount},(_,j)=>stateCount-1-j),firstPages);
    const direct=rom=>api.prepare(rom).sites.get(ROM+directPage+8);
    assert.match(direct(b),/NativeMenuText.read/);
    for(const edit of [x=>x[firstPages]=stateCount,x=>x.writeUInt32LE(ROM+perm,directPool),
        x=>x.writeUInt16LE(0x4900,directPage+6)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(direct(bad),undefined);
    }
    const movement=0xe020+id*0x38,tbl=0xee00+id*0x40,coords=tbl+stateCount,geomPool=(movement+40)&~3;
    lit(movement,4,geomPool);w(geomPool,ROM+tbl);bl(movement+2,prevPage);
    seq(movement+6,[0x0600,0x0e00,0x1900,0x7800,0x4286,0xda13]);bl(movement+18,prevPage);
    lit(movement+22,1,geomPool+4);w(geomPool+4,ROM+coords);
    seq(movement+24,[0x0600,0x0d40,0x1830,0x1840,0x7800,0x3026]);
    for(let i=0;i<stateCount;i++){
        b[tbl+i]=3+i;
        for(let j=0;j<3+i;j++)b[coords+8*i+j]=3+12*j+i;
    }
    const geometry=api.prepare(b);
    assert.equal(geometry.exports.get(ROM+coords+8)?.expr,4);
    assert.equal(geometry.exports.has(ROM+coords+3),false);
    assert.match(geometry.sites.get(ROM+movement+32),/NativeMenuText.read/);
    for(const change of [x=>x.writeUInt16LE(0x0d80,movement+26),x=>x[tbl]=9,
        x=>x[coords+1]=3,x=>x.writeUInt32LE(ROM+coords+2,geomPool+4)]){
        const bad=Buffer.from(b);change(bad);assert.equal(api.prepare(bad).exports.has(ROM+coords),false);
    }
    const keysAt=tbl-32*stateCount,readCell=0xec10+id*0x48,cellPool=(readCell+48)&~3;
    seq(readCell,[0xb570,0x1c04,0x1c0d,0x0424,0x0c24,0x042d,0x0c2d]);
    lit(readCell+14,6,cellPool);w(cellPool,ROM+keysAt);bl(readCell+16,prevPage);
    seq(readCell+20,[0x0424,0x1424,0x042d,0x136d,0x1964,0x0600,0x0cc0,0x1824,0x19a4,0x7820,0xbc70,0xbc02,0x4708]);
    for(let i=0;i<32*stateCount;i++)b[keysAt+i]=0x80+(i+id)%96;
    const proveCells=rom=>api.prepare(rom);
    const fixed=proveCells(b);
    assert.match(fixed.sites.get(ROM+readCell+38),/NativeMenuText.keyCell/);
    assert.equal(fixed.exports.get(ROM+keysAt+32+24+2)?.kind,"keyboard-cell");
    assert.equal(fixed.exports.has(ROM+keysAt+4),false);
    for(const change of [x=>x.writeUInt16LE(0x0d00,readCell+32),
        x=>x.writeUInt32LE(ROM+keysAt-8,cellPool),x=>{x[keysAt+32+24+2]=0xfc;},
        x=>x.writeUInt16LE(0x7801,prevPage+10)]){
        const bad=Buffer.from(b);change(bad);assert.equal(proveCells(bad).sites.has(ROM+readCell+38),false);
    }
    const ctrl=0xee80+id*0xc0,ctrlPool=(ctrl+48)&~3,rowLookup=ctrl+0x58,lookupPool=(rowLookup+32)&~3,
        countLookup=ctrl+0x80,countPool=(countLookup+24)&~3,mover=ctrl+0xc0,moverPool=(mover+40)&~3,
        action=0xf160+id*0x24,handlerA=action+0x90,handlerB=handlerA+8,actionVeneer=handlerA+16;
    seq(ctrl,[0xb530,0xb081,0x466d,0x3502,0x4668,0x1c29]);bl(ctrl+12,rowLookup);
    seq(ctrl+16,[0x4668,0x2100,0x5e44]);bl(ctrl+22,countLookup);
    seq(ctrl+26,[0x0600,0x0e00,0x4284,0xdb08]);lit(ctrl+34,0,ctrlPool);w(ctrlPool,ROM+action);
    seq(ctrl+36,[0x2200,0x5ea9,0x1809,0x7808,0xe003]);
    seq(ctrl+52,[0x2000,0xb001,0xbc30,0xbc02,0x4708]);
    lit(rowLookup,2,lookupPool);w(lookupPool,live);h(rowLookup+2,0x6812);
    lit(rowLookup+4,3,lookupPool+4);w(lookupPool+4,rel-5);
    seq(rowLookup+6,[0x18d2,0x7813,0x011a,0x18d2,0x0092]);
    lit(rowLookup+16,3,lookupPool+8);w(lookupPool+8,0x02001020);
    seq(rowLookup+18,[0x18d2,0x8dd3,0x8003,0x8e10,0x8008,0x4770]);
    h(countLookup,0xb510);lit(countLookup+2,4,countPool);w(countPool,ROM+tbl);bl(countLookup+4,prevPage);
    seq(countLookup+8,[0x0600,0x0e00,0x1900,0x7800,0xbc10,0xbc02,0x4708]);
    seq(mover,[0xb530,0x1c04,0,0x2120,0x5e60,0x0080,0x1940,0x6801,0x1c20]);
    lit(mover+4,5,moverPool);w(moverPool,ROM+action+4);bl(mover+18,actionVeneer);
    seq(mover+22,[0x0600,0x2800,0xd1f4,0xbc30,0xbc01,0x4700]);h(actionVeneer,0x4708);
    seq(handlerA,[0xb510,0x2000,0xbd10]);seq(handlerB,[0xb510,0x2001,0xbd10]);
    b.set([2+id,1,3-id,0],action);w(action+4,ROM+handlerA+1);w(action+8,ROM+handlerB+1);
    const proveAction=rom=>api.prepare(rom).sites.get(ROM+ctrl+42);
    assert.match(proveAction(b),/NativeMenuText.read/);
    assert.equal(api.prepare(b).exports.get(ROM+action+2)?.expr,3-id);
    for(const change of [x=>x.writeUInt16LE(0x8e18,rowLookup+24),x=>x[action+2]=1,
        x=>x.writeUInt16LE(0xd1f6,mover+26),x=>x.writeUInt32LE(ROM+action+8,moverPool)]){
        const bad=Buffer.from(b);change(bad);assert.equal(proveAction(bad),undefined);
    }
    const closing=0xf300+id*0x50,closePool=(closing+108)&~3;
    seq(closing,[0xb530,0x2200,0,0x6808,0,0x1900,0x6800,0x1c0d,0xe026]);
    lit(closing+4,1,closePool);w(closePool,live);
    lit(closing+8,4,closePool+4);w(closePool+4,rel);
    seq(closing+28,[0x6809,0x20c0,0x0140,0x180b,0x1898,0x7800,0x2800,0xd011,0x28ff,0xd00f]);
    lit(closing+48,2,closePool+8);w(closePool+8,rel+8);
    seq(closing+50,[0x1888,0x6800,0x1909,0x6809,0x784a,0x3201,0x0612,0x0e12]);
    seq(closing+80,[0x1c50,0x0600,0x0e02,0x1c29,0x6808]);
    lit(closing+90,4,closePool+4);
    seq(closing+92,[0x1900,0x6800,0x7840,0x4282,0xd3da,0xbc30,0xbc01,0x4700]);
    const closeSites=rom=>[58,96].map(n=>api.prepare(rom).sites.get(ROM+closing+n));
    assert(closeSites(b).every(x=>x&&x.includes("NativeMenuText.keyboard")));
    for(const change of [x=>x.writeUInt16LE(0x2801,closing+40),
        x=>x.writeUInt16LE(0x6808,closing+56),x=>x.writeUInt32LE(rel+8,closePool+4)]){
        const bad=Buffer.from(b);change(bad);assert.equal(closeSites(bad)[0],undefined);
    }
    const descriptor=0xf500+id*0x160,doc=0xfa00+id*0x30,
        prop=0xf900+id*0x50,scalar=0xf860+id*0x28,descPool=(descriptor+0x114)&~3;
    seq(descriptor,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb087,0x1c0e,0x4690,0x4699]);
    lit(descriptor+82,0,descPool);w(descPool,ROM+doc);
    seq(descriptor+84,[0x9003,0xa903,0x7838,0x7108,0x1c08,0x7146]);
    bl(descriptor+0x64,scalar);bl(descriptor+0x84,prop);
    seq(descriptor+0x90,[0xab03,0x7318,0x7298]);
    seq(descriptor+0xf2,[0xa903,0x72c8,0x1c08,0x21ff,0x2200]);bl(descriptor+0xfc,init);
    seq(scalar,[0x0600,0x0609,0x0e09,0x4a03,0x0dc0,0x1809,0x1889,0x7808,0x4770]);
    seq(prop,[0xb500,0x0600,0x0e02,0x0609,0x0e09,0x2000,0x2902,0xd815,0x0088,0,0x1840,0x6800,0x4687]);
    const dispatchTable=(prop+32)&~3,propLeaf=dispatchTable+12;
    lit(prop+18,1,dispatchTable-4);w(dispatchTable-4,ROM+dispatchTable);
    // The compiler's first case starts immediately after the three addresses.
    for(let i=0;i<3;i++){w(dispatchTable+4*i,ROM+propLeaf+4*i);seq(propLeaf+4*i,[0x2004+i,0xe005-2*i]);}
    seq(prop+60,[0xbc02,0x4708]);
    const textFor=rom=>api.prepare(rom).exports.get(ROM+doc)?.expr;
    b.set([0xbb+id,0xbc,0xff],doc);
    assert.equal(textFor(b),0xbb+id);
    for(const edit of [x=>x.writeUInt16LE(0x7018,descriptor+0x92),
        x=>x.writeUInt16LE(0x7048,propLeaf+4),x=>x.writeUInt16LE(0xa904,descriptor+0xf2),
        x=>x.writeUInt16LE(0x9002,descriptor+84)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(textFor(bad),undefined);
    }
    const picker=0xfb50+id*0x30,choiceRead=picker+60,choicePool=(picker+0x80)&~3,
        choicePrinter=0xfd00+id*0xc0,choicesAt=0xff20+id*0x20,listRows=3+id,answers=0x10000+id*0x80;
    seq(picker,[0x4640,0x2800,0xd114,0,0x6800,0x7a00,0,0x2800,0xd10f,0,0xe00d]);
    lit(picker+6,0,choicePool);w(choicePool,live);
    for(const [j,k] of [12,18,48].entries()){
        const start=choicesAt+4*listRows*j;
        lit(picker+k,6,choicePool+4+4*j);w(choicePool+4+4*j,ROM+start);
        for(let r=0;r<listRows;r++){
            const text=answers+4*(r+j*listRows);w(start+4*r,ROM+text);b.set([0xbb+j,0xbd+r,0xff],text);
        }
    }
    seq(choiceRead-10,[0x2400,0x2500,0x7eb8,0x00a1,0x1989,0x680a,0x3401,0x0121,0x3101,
        0x0609,0x0e09,0x9100,0x9501,0x9502,0x2102,0x2308]);
    bl(choiceRead+22,choicePrinter);seq(choiceRead+26,[0x0624,0x0e24,0x2c00|listRows-1,0xd9eb]);
    seq(choicePrinter,[0xb5f0,0x4647,0xb480,0xb084,0x9c0a,0x9d0b,0x9f0c,0x0609,0x0e09,0x061b,0x0e1b]);
    seq(choicePrinter+32,[0x9200,0x466a,0x7110,0x4668,0x7141,0x7183,0x71c4]);
    seq(choicePrinter+0x8e,[0x4668,0x4641,0x1c3a]);bl(choicePrinter+0x94,init);
    const choiceList=rom=>api.prepare(rom);
    const lowered=choiceList(b);
    assert.match(lowered.sites.get(ROM+choiceRead),/R\[2\]=.*NativeMenuText.page/);
    assert.equal(lowered.pages.get(ROM+choicesAt+4*listRows).length,listRows);
    for(const change of [x=>x.writeUInt16LE(0xd9ec,choiceRead+32),x=>x.writeUInt16LE(0x7100,choicePrinter+36),
        x=>x.writeUInt32LE(0x02000000,choicesAt),x=>x.writeUInt32LE(ROM+choicesAt+4,choicePool+8)]){
        const bad=Buffer.from(b);change(bad);assert.equal(choiceList(bad).sites.has(ROM+choiceRead),false);
    }
    const copier=0x10200+id*0x40,copyCaller=copier+40,recordProvider=0x10300+id*0x40,
        mallocSlot=(recordProvider+32)&~3,copyLabel=0x10400+id*0x18,copyLit=(copyCaller+20)&~3;
    seq(copier,[0xb500,0x1c03,0xe002,0x701a,0x3301,0x3101,0x780a,0x1c10,0x28ff,0xd1f8,
        0x20ff,0x7018,0x1c18,0xbc02,0x4708]);
    seq(recordProvider,[0xb500,0x0600,0x0e02,0x2a0b+id,0xd901,0x2000,0xe006,0,
        0x00d1,0x1889,0,0x1889,0x6800,0x1840,0xbc02,0x4708]);
    lit(recordProvider+14,0,mallocSlot);w(mallocSlot,live);lit(recordProvider+20,2,mallocSlot+4);w(mallocSlot+4,rel*4);
    bl(copyCaller,recordProvider);lit(copyCaller+4,1,copyLit);w(copyLit,ROM+copyLabel);bl(copyCaller+6,copier);
    b.set([0xbb+id,0xc8,0xff],copyLabel);
    const copyStream=rom=>api.prepare(rom).exports.get(ROM+copyLabel)?.expr;
    assert.equal(copyStream(b),0xbb+id);
    assert.match(api.prepare(b).sites.get(ROM+copier+12),/NativeMenuText.read/);
    for(const edit of [x=>x.writeUInt16LE(0x7808,copier+12),
        x=>x.writeUInt32LE(0x04000000,mallocSlot),x=>x.writeUInt16LE(0x2a00,recordProvider+6),
        x=>x.writeUInt16LE(0x4901,copyCaller+2)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(copyStream(bad),undefined);
    }
    const decimal=0x10510+id*0x130,numberPool=(decimal+160)&~3,digits=0x10800+id*0x50,
        divisor=digits+16,divide=0x107c0+id*0x10;
    seq(decimal,[0xb5f0,0x4647,0xb480,0x1c04,0x1c0e,0x061b,0,0x0d9b,0x3b04,0x181b,0x6818]);
    lit(decimal+12,0,numberPool);w(numberPool,ROM+divisor);
    lit(decimal+42,0,numberPool+4);w(numberPool+4,ROM+digits);
    seq(decimal+44,[0x4680,0x1c30,0x1c29]);bl(decimal+50,divide);
    seq(decimal+102,[0x2a09,0xd803,0x4646,0x1990,0x7800,0xe000,0x20ac,0x7018]);
    seq(decimal+130,[0x1c28,0x210a]);bl(decimal+134,divide);
    seq(decimal+138,[0x1c05,0x2d00,0xdcce,0x20ff,0x7020]);h(divide,0x4770);
    for(let j=0;j<10;j++){b[digits+j]=0xa1+id*16+j;w(divisor+4*j,10**j);}
    const numberSites=rom=>api.prepare(rom).sites;
    assert.match(numberSites(b).get(ROM+decimal+20),/1000000000/);
    assert.match(numberSites(b).get(ROM+decimal+110),/R\[2\]<10/);
    for(const edit of [x=>x.writeUInt32LE(99,divisor+8),x=>x[digits+3]=0xf8,
        x=>x.writeUInt16LE(0x2a08,decimal+102),x=>x.writeUInt16LE(0x2109,decimal+132)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(numberSites(bad).has(ROM+decimal+20),false);
    }
    const def=0x10920+id*0xa0,defPool=(def+96)&~3,recordsAt=0x10b00+id*0xb0,
        offset=0x120+id*28,position=recordsAt+56+56*id,descA=position+32,descB=descA+8;
    h(def,0xb530);lit(def+2,2,defPool);w(defPool,live);h(def+4,0x6811);
    lit(def+6,0,defPool+4);w(defPool+4,ROM+recordsAt);
    lit(def+8,3,defPool+8);w(defPool+8,offset);
    seq(def+10,[0x18c9,0x2400|(position-recordsAt)/8,0x00e4,0x1900,0xc838,0xc138,0xc838,0xc138,
        0x6800,0x6008,0x2100,0x1c14,0x1c25]);
    lit(def+36,3,defPool+12);w(defPool+12,offset+28);
    seq(def+38,[0x2200,0x6828,0x18c0,0x1840,0x7002,0x3101,0x2911,0xddf8]);
    b.set([0xb1,0xb2,0xb3,0xb4,0xb5,0xb6,0xff,2,8,0,3,1],position);
    w(position+12,ROM+descA);w(position+16,ROM+descB);b.set([24,5,4,3,2,1,2,0],position+20);
    b.set([0xbb,0xbe,0xff],descA);b.set([0xbc,0xc1,0xff],descB);
    const named=rom=>api.prepare(rom).sites;
    assert.match(named(b).get(ROM+def+18),/R\[0\]\+=12/);
    assert.match(named(b).get(ROM+def+26),/0x2010203|g.rw/);
    for(const m of [x=>x.writeUInt32LE(offset+24,defPool+12),x=>x.writeUInt16LE(0xc830,def+18),
        x=>x.writeUInt32LE(0x03000504,position+16),x=>{x[position+27]=1;},x=>{x[position+11]=4;}]){
        const bad=Buffer.from(b);m(bad);assert.equal(named(bad).has(ROM+def+18),false);
    }
    const copierBatch=0x10d00+id*0x9c,batchPool=(copierBatch+76)&~3,
        fieldTexts=0x10f00+id*0x24,fieldCount=3+id,fieldStride=12+id*8;
    h(copierBatch,0xb510);lit(copierBatch+2,4,batchPool);w(batchPool,live);
    const fixedFields=[];
    for(let j=0;j<fieldCount;j++){
        const q=copierBatch+4+12*j,field=batchPool+4+8*j,text=fieldTexts+4*j;
        seq(q,[0x6820,0,0x1840]);lit(q+2,1,field);w(field,rel+j*fieldStride);
        lit(q+6,1,field+4);w(field+4,ROM+text);
        bl(q+8,copier);b.set([0xba,0xc2+id+j,0xb3,0xff],text);fixedFields.push(text);
    }
    seq(copierBatch+4+12*fieldCount,[0xbc10,0xbc01,0x4700]);
    const initials=rom=>api.prepare(rom).exports;
    assert(fixedFields.every(t=>initials(b).has(ROM+t)));
    for(const edit of [x=>x.writeUInt32LE(rel+fieldStride+1,batchPool+12),
        x=>x.writeUInt32LE(0x06000000,batchPool),x=>x.writeUInt32LE(ROM+fieldTexts+5,batchPool+16),
        x=>x.writeUInt16LE(0x4600,copierBatch+4+12*fieldCount)]){
        const bad=Buffer.from(b);edit(bad);assert(fixedFields.every(t=>!initials(bad).has(ROM+t)));
    }
    const dispatch=0xe120+id*0x30,dPool=(dispatch+36)&~3,funcs=0xe240+id*0x20,bridge=0xe200,
        out=0xe280+id*0x30,callRoots=[ROM+out+1,ROM+out+9,ROM+out+17];
    h(dispatch,0xb500);lit(dispatch+2,1,dPool);w(dPool,ROM+funcs);
    lit(dispatch+4,0,dPool+4);w(dPool+4,live);h(dispatch+6,0x6800);
    lit(dispatch+8,2,dPool+8);w(dPool+8,rel);
    seq(dispatch+10,[0x1880,0x6800,0x7880,0x0080,0x1840,0x6800]);
    bl(dispatch+22,bridge);seq(dispatch+26,[0xbc01,0x4700]);h(bridge,0x4700);
    callRoots.forEach((v,i)=>{w(funcs+4*i,v);h(out+8*i,i?0xb510:0x4770);});
    assert.deepEqual(api.prepare(b).targets.get(ROM+dispatch+20),callRoots);
    for(const change of [x=>x.writeUInt16LE(0x4708,bridge),x=>x.writeUInt32LE(rel+4,dPool+8),
        x=>x.writeUInt16LE(0x7840,dispatch+14),x=>x.writeUInt32LE(ROM+out+16,funcs+8),
        x=>x.writeUInt32LE(ROM+out+1,funcs+12)]){
        const bad=Buffer.from(b);change(bad);assert.equal(api.prepare(bad).targets.has(ROM+dispatch+20),false);
    }
    const comp=dispatch-40,cp=(comp+28)&~3,cw=4+id,prior=funcs-4*cw;
    h(comp,0xb500);lit(comp+2,1,cp);w(cp,ROM+prior);lit(comp+4,0,cp+4);w(cp+4,live);h(comp+6,0x6800);
    lit(comp+8,2,cp+8);w(cp+8,rel+4);seq(comp+10,[0x1880,0x7800,0x0080,0x1840,0x6800]);
    bl(comp+20,bridge);seq(comp+24,[0xbc01,0x4700]);
    const siblings=Array.from({length:cw},(_,i)=>callRoots[i%callRoots.length]);
    siblings.forEach((v,i)=>w(prior+4*i,v));
    const both=api.prepare(b);
    assert.deepEqual(both.targets.get(ROM+comp+18),siblings);
    assert.match(both.sites.get(ROM+comp+18),new RegExp(`callback.*,${cw}\\)`));
    for(const edit of [x=>x.writeUInt32LE(rel,cp+8),x=>x.writeUInt32LE(live+4,cp+4),
        x=>x.writeUInt32LE(ROM+out,prior),x=>x.writeUInt16LE(0x4770,bridge)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(api.prepare(bad).targets.has(ROM+comp+18),false);
    }
    const queryPage=0xe730+id*0x28,queryPool=(queryPage+24)&~3;
    h(queryPage,0xb510);lit(queryPage+2,4,queryPool);w(queryPool,ROM+tbl);bl(queryPage+4,prevPage);
    seq(queryPage+8,[0x0600,0x0e00,0x1900,0x7800,0xbc10,0xbc02,0x4708]);
    assert.match(api.prepare(b).sites.get(ROM+queryPage+14),/NativeMenuText.read/);
    for(const edit of [x=>x.writeUInt32LE(ROM+tbl+1,queryPool),
        x=>x.writeUInt16LE(0x18c0,queryPage+12),x=>x.writeUInt16LE(0x4770,queryPage+4)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(api.prepare(bad).sites.has(ROM+queryPage+14),false);
    }
    const cross=0xe438+id*0x50,reader=cross+24,dense=0xe640+id*0x20,twocol=dense-2*(4+id);
    seq(cross,[0xb500,0x0600,0x0e00,0x0609,0x0e09]);bl(cross+10,reader);
    seq(cross+14,[0x0600,0x0e00,0xbc02,0x4708]);
    seq(reader,[0x0600,0x0609,0x0e09,0,0x0dc0,0x1809,0x1889,0x7808,0x4770]);
    const crossRefs=(reader+22)&~3;lit(reader+6,2,crossRefs);w(crossRefs,ROM+twocol);
    seq(reader+24,[0x0600,0x0e00,0,0x1840,0x7800,0x4770]);
    lit(reader+28,1,crossRefs+20);w(crossRefs+20,ROM+dense);
    for(let i=0;i<4+id;i++)b.set([i,7+i],twocol+2*i);
    for(let i=0;i<16;i++)b[dense+i]=(i+id)%7;
    w(dense+16,ROM+init+1);
    const crosswalk=rom=>api.prepare(rom).sites.get(ROM+reader+14);
    assert.match(crosswalk(b),/NativeMenuText.read/);
    assert.equal(api.prepare(b).exports.get(ROM+twocol+1)?.expr,7);
    for(const change of [x=>x.writeUInt16LE(0x0d80,reader+8),x=>x[twocol+3]=2,
        x=>x.writeUInt32LE(ROM+init,dense+16),x=>x[dense+15]=19]){
        const bad=Buffer.from(b);change(bad);assert.equal(crosswalk(bad),undefined);
    }
    const many=0xe830+id*0x64,ink=0xe970+id*0x18,textPool=(many+100)&~3,
        baseFill=0xea00+id*0x24,baseStyle=baseFill+4,grid=0xeb00,
        columns=2+id,lines=3+id;
    seq(ink,[0xb530,0xb081,0x0600,0x0e00,0x0609,0x0e09]);
    seq(many,[0xb5f0,0x4647,0xb480,0xb083,0x0600,0x0e06,0x0609,0x0e0d]);
    lit(many+16,0,textPool);w(textPool,ROM+baseFill);seq(many+18,[0x1828,0x7801,0x1c30]);bl(many+24,ink);
    h(many+28,0x2400);lit(many+30,1,textPool+4);w(textPool+4,ROM+baseStyle);
    seq(many+32,[0x00a8,0x1840,0x6807]);lit(many+38,0,textPool+8);w(textPool+8,ROM+grid);
    seq(many+40,[0x4680,0x0123,0x3301,0x061b,0x0e1b,0x9700,0x2000,0x9001,0x00a0,
        0x0129,0x1840,0x4440,0x6800,0x9002,0x1c30,0x2101,0x2200]);bl(many+74,legacy);
    seq(many+78,[0x1c60,0x0600,0x0e04,0x2c00|(lines-1),0xd9e8]);
    for(let j=0;j<columns;j++){
        const sty=baseFill-4*(j+1);w(baseStyle+4*j,ROM+sty);b.set([j+1,3+j,id+6,0],sty);b[baseFill+j]=0xdd+j;
    }
    for(let j=0;j<columns*lines;j++){
        w(grid+4*j,ROM+grid+0x60+4*j);b.set([0xcd+id,0xcc,0xc8,0xff],grid+0x60+4*j);
    }
    const gridSet=rom=>api.prepare(rom).pages.get(ROM+grid);
    assert.equal(gridSet(b).length,columns*lines);
    assert.equal(api.prepare(b).colors.get(ROM+baseFill-4)[2],id+6);
    for(const change of [x=>x.writeUInt16LE(0xd9e9,many+86),x=>x[baseFill-1]=18,
        x=>x.writeUInt32LE(ROM+grid+0x62,grid+4),x=>x.writeUInt16LE(0x6900,legacy+10),
        x=>x.writeUInt16LE(0x4441,many+62)]){
        const bad=Buffer.from(b);change(bad);assert.equal(gridSet(bad),undefined);
    }
    const measure=0xce00+id*0x18,measurePool=(measure+24)&~3,labelBytes=0xeba0+id*8,
        fromReg=id?3:0,kept=8+id;
    lit(measure,fromReg,measurePool);w(measurePool,ROM+labelBytes);
    seq(measure+2,[0x4600|((kept&8)<<4)|(kept&7)|(fromReg<<3),0x2000|id,
        0x4601|(kept<<3),0x2200]);bl(measure+10,fn);
    b.set([0xc1+id,0xbf,0xff],labelBytes);
    const measured=rom=>api.prepare(rom).exports.get(ROM+labelBytes);
    assert.equal(measured(b)?.expr,0xc1+id);
    for(const m of [x=>x.writeUInt16LE(0x4601|((kept+1)<<3),measure+6),
        x=>x.writeUInt16LE(0x2300,measure+8),x=>x.writeUInt32LE(0x02004000,measurePool)]){
        const bad=Buffer.from(b);m(bad);assert.equal(measured(bad),undefined);
    }
    const regPrinter=0xf200+id*0x98,regConsumer=0xf500+id*0x92,regCaller=0xf800+id*0x26,
        regPool=(regCaller+33)&~3,regLabel=0xfc00+id*0x20;
    seq(regPrinter,[0xb5f0,0x4647,0xb480,0xb084,0x9c0a,0x9d0b,0x9f0c]);
    seq(regPrinter+30,[0x46a8,0x9200,0x466a,0x7110,0x4668,0x7141,0x7183,0x71c4,0x7203,0x7244]);
    for(let q=50;q<142;q+=2)h(regPrinter+q,0x46c0);
    seq(regPrinter+50,[0x7250,0x4669,0x7288]);
    seq(regPrinter+142,[0x4668,0x4641,0x1c3a]);bl(regPrinter+148,regConsumer);
    seq(regPrinter+152,[0x0400,0x0c00,0xb004,0xbc08,0x4698,0xbcf0,0xbc02,0x4708]);
    seq(regConsumer,[0xb5f0,0x1c06,0x4694,0x0609,0x0e0d]);
    seq(regConsumer+0x3c,[0x1c21,0x1c30,0xc88c,0xc18c,0x6800,0x6008,0x4660,0x6120]);
    lit(regCaller,2,regPool);w(regPool,ROM+regLabel);
    seq(regCaller+2,[0x4600|(id<<3),0x9000,0x9101,0x9302,0x2000|id,0x2102]);
    bl(regCaller+14,regPrinter);
    b.set([0xb9+id,0xff,0xd8,0xc1,0xff],regLabel);
    const regText=rom=>api.prepare(rom).exports;
    assert.equal(regText(b).get(ROM+regLabel)?.expr,0xb9+id);
    assert.equal(regText(b).get(ROM+regLabel+1)?.expr,255);
    assert.equal(regText(b).has(ROM+regLabel+2),false);
    for(const edit of [x=>x.writeUInt16LE(0x2200,regCaller+2),x=>x.writeUInt16LE(0x9303,regCaller+8),
        x=>x.writeUInt16LE(0x7010,regPrinter+50),x=>x.writeUInt16LE(0x6808,regConsumer+0x44),
        x=>x.writeUInt16LE(0x9100,regPrinter+32)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(regText(bad).has(ROM+regLabel),false);
    }
    {
    const nameFn=0x10000+0x280*id,gate=nameFn+0x100,copy=gate+0x20,bank=0x10700+0x240*id,
        readName=nameFn+50,names=4+id,bias=nameFn+0x80,special=nameFn+0x84,tableLit=nameFn+0x88,
        firstName=bank+0x60,altName=bank+0xe0;
    seq(nameFn,[0xb570,0x1c06,0x0409,0x0412,0x0c14,0x0c08]);
    lit(nameFn+12,2,bias);w(bias,(0xffa8-id)<<16);
    seq(nameFn+14,[0x1889,0x0c0d,0x2d00|(names-1),0xd816]);bl(nameFn+22,gate);
    seq(nameFn+26,[0x2801,0xd106]);lit(nameFn+30,1,special);w(special,ROM+altName);
    h(nameFn+32,0xe008);lit(readName-6,0,tableLit);w(tableLit,ROM+bank);
    seq(readName-4,[0x00a9,0x1809,0x6809,0x1c30]);bl(readName+4,copy);
    seq(readName+8,[0x1c01,0xe00b]);seq(nameFn+68,[0x2c00,0xd100,0x2412,0x1c30,0x2100,0x1c22]);
    seq(nameFn+86,[0x2c00,0xd00e,0x1b88,0x0400,0x0c00,0x42a0,0xd207]);
    seq(nameFn+122,[0xbc70,0xbc02,0x4708]);seq(gate,[0xb500,0x0400,0x0c01]);
    seq(copy,[0xb500,0x1c03,0xe002,0x701a,0x3301,0x3101,0x780a,0x1c10,0x28ff,0xd1f8,
        0x20ff,0x7018,0x1c18,0xbc02,0x4708]);
    for(let i=0;i<=names;i++){
        const text=firstName+12*i; w(bank+4*i,ROM+text);
        b.set([0xa1,0xb0+i,0xff,0xce],text);
    }
    b.set([0xa1,0xba,0xff],altName);
    const area=r=>api.prepare(r);
    const nameProof=area(b),namePtrs=Array.from({length:names},(_,i)=>ROM+firstName+12*i);
    assert.deepEqual(nameProof.pages.get(ROM+bank),namePtrs);
    assert.equal(nameProof.sites.has(ROM+readName),true);
    assert.equal(nameProof.sites.get(ROM+copy+12),"R[2]=NativeMenuText.read(g,R[1]);");
    assert.equal(nameProof.exports.get(ROM+firstName+2)?.expr,255);
    assert.equal(nameProof.exports.has(ROM+firstName+3),false);
    assert.equal(nameProof.exports.has(ROM+firstName+12*names),false);
    for(const edit of [x=>x.writeUInt16LE(0xd916,nameFn+20),x=>x.writeUInt32LE(0xffa80002,bias),
        x=>x.writeUInt16LE(0x6849,readName),x=>x.writeUInt16LE(0x2801,nameFn+18),
        x=>x.writeUInt16LE(0x7809,copy+12),x=>x.writeUInt32LE(ROM+bank,bank+4),
        x=>x.fill(0xfc,firstName+12,firstName+24),x=>x.writeUInt32LE(ROM+bank+8,special)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(area(bad).pages.has(ROM+bank),false);
    }
    }
    {
    const printer=0x10440+0x100*id,downstream=printer+0x90,caller=0x10d00+0x100*id,
        simple=caller+14,second=caller+0x40+20,third=caller+0x80+18,fourth=caller+0xa0+18,bank=caller+0xc0,source=bank+16,other=source+8;
    seq(printer,[0xb570,0xb084,0x1c0c,0x9e08,0x9d09,0x990a]);
    seq(printer+82,[0x466a,0x7870,0x0100,0x240f,0x7310,0x7832,0x1c20]);
    seq(printer+106,[0x466a,0x78b0,0x0100,0x4021,0x4301,0x7351]);
    bl(printer+124,downstream);seq(downstream,[0xb5f0,0x1c06,0x4694,0x0609,0x0e0d]);
    h(simple-14,0x7828);lit(simple-12,1,simple+6);w(simple+6,ROM+bank);
    seq(simple-10,[0x9100,0x9601,0x9402,0x2102,0x2300]);bl(simple,printer);
    h(second-20,0x7828);lit(second-18,1,second+8);w(second+8,ROM+bank+4);
    seq(second-16,[0x4689,0x9100,0x9601]);lit(second-10,1,second+12);w(second+12,ROM+source);
    seq(second-8,[0x9102,0x2100,0x2202,0x230e]);bl(second,printer);
    h(third-18,0x7830);lit(third-16,1,third+6);w(third+6,ROM+bank+8);
    seq(third-14,[0x4688,0x9100,0x9601,0x9402,0x2100,0x223c,0x231c]);bl(third,printer);
    seq(fourth-18,[0x7830,0x4649,0x9100,0x9601]);
    lit(fourth-10,1,fourth+6);w(fourth+6,ROM+other);
    seq(fourth-8,[0x9102,0x2100,0x2202,id?0x1c3b:0x230e]);bl(fourth,printer);
    b.set([1,2,3,16,4,5,6,16,7,8,9,16],bank);b.set([0xa2,0xa3,0xff],source);b.set([0xa4,0xa5,0xff],other);
    const pair=0x10600+id*0x70,firstPair=pair+22,pairStyle=pair+0x48,firstText=pair+0x54,secondText=pair+0x5c;
    lit(pair,5,pair+0x3c);w(pair+0x3c,ROM+pairStyle);
    seq(pair+2,[0x9500,0x2401,0x4264,0x9401]);lit(pair+10,0,pair+0x40);w(pair+0x40,ROM+firstText);
    seq(pair+12,[0x9002,0x2001,0x2102,0x2202,0x2302]);bl(firstPair,printer);
    seq(firstPair+4,[0x9500,0x9401]);lit(firstPair+8,0,pair+0x44);w(pair+0x44,ROM+secondText);
    seq(firstPair+10,[0x9002,0x2002,0x2102,0x2202,0x2302]);bl(firstPair+20,printer);
    b.set([10,11,12,16],pairStyle);b.set([0xb1,0xb2,0xff],firstText);b.set([0xc1,0xc2,0xff],secondText);
    const alternate=pair+0x60,altStyle=alternate+0x30,altText=alternate+0x34,
        appendCaller=pair+0xa0,append=0x10550+id*0xa0,copier=append+0x20,empty=appendCaller+0x30;
    lit(alternate,6,alternate+0x20);w(alternate+0x20,ROM+altStyle);
    seq(alternate+2,[0x9600,0x2501,0x426d,0x9501]);lit(alternate+10,0,alternate+0x24);w(alternate+0x24,ROM+altText);
    seq(alternate+12,[0x9002,0x2001,0x2102,0x2202,0x2312]);bl(alternate+22,printer);
    b.set([10,1,12,16],altStyle);b.set([0xc4,0xc5,0xff],altText);
    lit(appendCaller,1,appendCaller+0x20);w(appendCaller+0x20,ROM+empty);bl(appendCaller+2,append);
    seq(appendCaller+6,[0x9500,0x9401,0xa803,0x9002,0x2001,0x2102,0x223e,0x2332]);bl(appendCaller+22,printer);
    seq(append,[0xb500,0x1c02,0xe000,0x3201,0x7810,0x28ff,0xd1fb,0x1c10]);bl(append+16,copier);
    seq(append+20,[0xbc02,0x4708]);seq(copier,[0xb500,0x1c03,0xe002,0x701a,0x3301,0x3101,0x780a,0x1c10,
        0x28ff,0xd1f8,0x20ff,0x7018,0x1c18,0xbc02,0x4708]);
    b.set([0xff,0xee,0xed],empty);

    const got=api.prepare(b);
    assert.deepEqual(got.colors.get(ROM+pairStyle),[10,11,12]);
    assert.equal(got.exports.get(ROM+firstText)?.expr,0xb1);
    assert.equal(got.exports.get(ROM+secondText)?.expr,0xc1);
    assert.deepEqual(got.colors.get(ROM+altStyle),[10,1,12]);
    assert.equal(got.exports.get(ROM+altText)?.expr,0xc4);
    assert.equal(got.exports.get(ROM+empty)?.expr,255);
    assert.equal(got.exports.has(ROM+empty+1),false);
    for(const [addr,op] of [[alternate+2,0x9700],[alternate+6,0x4276],[alternate+12,0x9000]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(op,addr);
        assert.equal(api.prepare(bad).colors.has(ROM+altStyle),false);
    }
    for(const [addr,op] of [[append+4,0x3201],[copier+12,0x880a],[appendCaller+10,0xa804],[appendCaller+12,0x9003]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(op,addr);
        assert.equal(api.prepare(bad).exports.has(ROM+empty),false);
    }
    for(const addr of [pair+2,pair+8,firstPair+4,firstPair+10,firstPair+18,firstPair+20,pairStyle]){
        const bad=Buffer.from(b);
        if(addr===pairStyle)bad[addr]=16;else bad[addr]^=1;
        const proved=api.prepare(bad);
        if(addr>firstPair&&addr<pairStyle){
            assert.equal(proved.exports.has(ROM+secondText),false);
            assert.equal(proved.exports.has(ROM+firstText),true);
        }else assert.equal(proved.colors.has(ROM+pairStyle),false);
    }
    for(let i=0;i<3;i++)assert.deepEqual(got.colors.get(ROM+bank+4*i),[1+3*i,2+3*i,3+3*i]);
    assert.equal(got.colors.has(ROM+bank+3),false);
    assert.equal(got.exports.get(ROM+source)?.expr,0xa2);
    assert.equal(got.exports.get(ROM+other)?.expr,0xa4);
    for(const [at,op] of [[fourth-16,0x4661],[fourth-8,0x9101],[fourth-6,0x2104]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(op,at);
        assert.equal(api.prepare(bad).exports.has(ROM+other),false);
    }
    assert.equal(got.sites.get(ROM+printer+84),"R[0]=NativeMenuText.color(g,R[6],1);");
    for(const [style,mutate] of [[0,r=>r.writeUInt16LE(0x7a28,simple-14)],[0,r=>r.writeUInt16LE(0x9101,simple-10)],
        [0,r=>r[bank]=16],[1,r=>r.writeUInt16LE(0x4680,second-16)],[1,r=>r.writeUInt16LE(0x9202,second-8)],
        [2,r=>r.writeUInt16LE(0x9521,third-10)],[2,r=>r[bank+10]=16],[2,r=>r.writeUInt16LE(0x78f0,printer+108)]]){
        const bad=Buffer.from(b);mutate(bad);
        assert.equal(api.prepare(bad).colors.has(ROM+bank+4*style),false);
    }
    }
    fs.writeFileSync(`${dir}/menu-text-${id}.gba`,b);
    fs.writeFileSync(`${dir}/menu-text-${id}.expect`,[ROM+fn+0x22a,ROM+src,ROM+met,ROM+attr,id,ROM+fonts,ROM+cb+1,ROM+atlas,ROM+glyphs,ROM+colors,ROM+style,ROM+phrase,ROM+matrix,ROM+first,...bytes,ROM+dialog,ROM+timings,probe].join(" ")+"\n");
}
console.log("PASS typed labels, controls, geometry, bounded name tables (2 relocations and 16 rejections)");
for(const [root,n,base,dest] of [[0x230,3,0,4],[0x282,6,1,5]]){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        p=root+22,pool=(p+7)&~3,table=pool+4,first=table+4*n+4,fallback=first+12*n+4;
    [0x6830,0x7803,0x3001,0x6030,0x1e58,0x2800|(n-1),0xd900,
        0xe000|((fallback-root-18)/2),0x0080,0x4900|((pool-(p&~3))/4),0x1840,0x6800,0x4687]
        .forEach((v,i)=>h(root+2*i,v));
    w(pool,ROM+table);
    for(let i=0;i<n;i++){
        const at=first+12*i;w(table+4*i,ROM+at);
        h(at,0x6830|base);h(at+2,0x1c43|(base<<3));h(at+4,0x7800|(3<<3)|dest);
        h(at+6,0xe7fe);h(at+8,0x7800|(3<<3)|dest);
    }
    h(fallback,0x4770);
    const proof=api.directiveReads(b,root);
    assert.equal(proof.size,n);assert.match(proof.get(ROM+first+4),/NativeMenuText.read\(g,R\[3\]/);
    assert.equal(proof.has(ROM+first+8),false);
    const unrelated=Buffer.from(b);unrelated.writeUInt16LE(0x6810|base,first);
    assert.equal(api.directiveReads(unrelated,root).size,n-1);
    const bad=Buffer.from(b);bad.writeUInt16LE(0x3802,root+8);
    assert.equal(api.directiveReads(bad,root).size,0);
}
