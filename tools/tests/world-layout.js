"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{prepare,emit}=require("../world-layout"),R=0x08000000;
const out=process.argv[2];
for(const [selector,reader,headers,arity] of [[0x262,0x344,0x800,[2,3]],[0x330,0x412,0xa60,[3,2,2]]]){
    const b=Buffer.alloc(0x7900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v)),lit=(p,reg,q,v)=>{h(p,0x4800|reg<<8|(q-((p+4)&~3))/4);w(q,v);};
    const n=arity.reduce((a,d)=>a+d,0),rows=headers+n*28,table=rows+4*n,layout=0x5a0,
        pool=(selector+24)&~3,rpool=(reader+68)&~3;
    seq(selector,[0x0400,0x0409,0,0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770]);
    lit(selector+4,2,pool,R+table);
    seq(reader,[0xb570,0,0,0x6829,0x2004,0x5608,0x0400,0x0c00,0x7949,0x0609,0x1609,0x0409,0x0c09]);
    lit(reader+2,4,rpool,0x02002300);lit(reader+4,5,rpool+4,0x03002080);
    const d=selector-reader-30;seq(reader+26,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);
    seq(reader+30,[0x1c21,0xc84c,0xc14c,0xc84c,0xc14c,0x6800,0x6008,0x6829,0x8a60,0x8648]);
    let index=0;
    arity.forEach((count,k)=>{
        w(table+4*k,R+rows+4*index);
        for(let j=0;j<count;j++){
            const rec=headers+28*index;
            w(rows+4*index,R+rec);
            [R+layout,R+0x6c0,R+0x6e3,0,0x00010118,0x30a0001,9+j].forEach((v,i)=>w(rec+4*i,v));
            index++;
        }
    });
    w(table+4*arity.length,0);
    [4,6,R+0x5f0,R+0x600,R+0x640,R+0x660,0x0102].forEach((v,i)=>w(layout+4*i,v));
    const getter=reader+0x90,gpool=(getter+48)&~3,vector=headers-12,stageSlot=0x03002080;
    const newCall=getter-reader-54;seq(reader+50,[0xf000|(newCall>>12&2047),0xf800|(newCall>>1&2047)]);
    seq(getter,[0xb500,0,0x6800,0x8e41,0x2900,0xd103,0x2000,0xe006]);
    lit(getter+2,0,gpool,stageSlot);lit(getter+20,0,gpool+4,R+vector);
    seq(getter+22,[0x3901,0x0089,0x1809,0x6808,0xbc02,0x4708]);
    w(vector,R+layout);w(vector+4,0);w(vector+8,R+layout);
    const restore=0x6e00+0xc0*(arity.length-2),restorePool=restore+64;
    const restoreCall=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    seq(restore,[0xb530,0,0,0x6801,0x2004,0x5608,0x0400,0x0c00,0x7949,0x0609,0x1609,0x0409,0x0c09]);
    lit(restore+2,4,restorePool,0x02002300);lit(restore+4,0,restorePool+4,stageSlot);
    restoreCall(restore+26,selector);seq(restore+30,[0x1c21,0xc82c,0xc12c,0xc82c,0xc12c,0x6800,0x6008]);
    restoreCall(restore+44,getter);seq(restore+48,[0x6020,0xbc30,0xbc01,0x4700]);
    const collector=0x4ec0+0x52*(arity.length-2),epool=(collector+76)&~3,events=0x6c0;
    seq(collector,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb082,0x2000,0x4681,0x4680]);
    lit(collector+18,1,epool,0x02002300);seq(collector+20,[0x6848,0x7800,0x4581,0xd300,0xe085]);
    lit(collector+30,2,epool+4,stageSlot);h(collector+32,0x4692);lit(collector+34,3,epool,0x02002300);
    seq(collector+36,[0x6858,0x6841,0x464c,0x0060,0x4448,0x00c7,0x187a,0x7890]);
    seq(collector+52,[0x28ff,0xd159,0x7a14,0x7b15,0x9500,0x7b92,0x9201,0x1c10,0x1c29]);
    const objectBase=0x6180+(arity.length-2)*0x60;
    for(let i=0;i<3;i++)for(const [field,value] of [[2,i===1?0:255-i],[8,0x14+i],[12,0x31+i],[14,0x72+i]])
        b[objectBase+24*i+field]=value;
    const invoke=selector-collector-74;seq(collector+70,[0xf000|(invoke>>12&2047),0xf800|(invoke>>1&2047)]);
    const burst=collector+236,spawn=objectBase+24,destOffset=arity.length===2?0x08e0:0x0600;
    seq(burst,[0x4650,0x6801,0x4643,0x0058,0x4440,0x00c0,0x1809,0x2400|destOffset/16,0x0124,
        0x1909,0x1c10,0xc864,0xc164,0xc838,0xc138]);
    b[spawn]=5;b[spawn+1]=24;h(spawn+4,0xfff5);h(spawn+6,0x21);
    b[spawn+9]=6;b[spawn+10]=0xc7;
    w(spawn+16,R+0x733);h(spawn+20,0x291);
    w(events,0x02020103);w(events+4,R+objectBase);w(events+8,R+0x710);
    const displaced=(arity.length-2)*0x40,warpScan=0x4b20+displaced,warpAdapter=0x4c00+displaced,
        warpApply=0x4cf0+displaced,tWarp=0x4e40+displaced,warp=0x710;
    const wcall=(p,t)=>{const d=t-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    const wx=3-arity.length*5,wy=10+arity.length*2;
    w(warp,(wx&65535)|wy<<16);w(warp+4,0x81fe0204);
    seq(warpScan,[0xb570,0x0409,0x0c0e,0x0412,0x0c15,0x061b,0x0e1c,0x6840,0x6881,0x7843,0x2200,
        0x429a,0xda11,0x8808,0x42b0,0xd10a,0x8848,0x42a8,0xd107,0x7908,0x42a0,0xd001,0x2800,
        0xd102,0x0610,0x1600,0xe005,0x3201,0x3108,0x429a,0xdbed,0x2001,0x4240,0xbc70,0xbc02,0x4708]);
    seq(warpAdapter,[0xb500,0x1c0b,0x8819,0x3907,0x0409,0x0c09,0x885a,0x3a07,0x0412,0x0c12,0x791b]);
    wcall(warpAdapter+22,warpScan);seq(warpAdapter+26,[0x0600,0x1600,0xbc02,0x4708]);
    seq(warpApply,[0xb5f0,0x1c15,0,0x6840,0x0609,0x160f,0x00fe,0x6880,0x1984,0x79a0,0x287f,0xd105,0x7960]);
    lit(warpApply+4,0,(warpApply+104)&~3,0x02002300);
    wcall(warpApply+26,tWarp);h(warpApply+30,0xe027);h(tWarp,0x4770);
    seq(warpApply+36,[0x2007,0x5620,0x2106,0x5661,0x2205,0x56a2]);
    wcall(warpApply+48,tWarp);seq(warpApply+52,[0x2100,0x5e68,0x2202,0x5ea9]);wcall(warpApply+60,tWarp);
    seq(warpApply+64,[0x79e0,0x79a1]);wcall(warpApply+68,selector);
    seq(warpApply+72,[0x6841,0x7960,0x6889,0x00c0,0x1840,0x7980,0x287f,0xd10b,0x1870,0x7940]);
    const bg=0x5700+displaced,bScan=0x5100+displaced,bShort=0x5200+displaced,bLong=0x5370+displaced;
    w(events+16,R+bg);w(bg,0x000afff8);w(bg+4,0x0102);w(bg+8,R+0x733);
    w(bg+12,0x00070009);w(bg+16,0x0703);w(bg+20,0x81305280);
    seq(bScan,[0xb5f0,0x0409,0x0c0f,0x0412,0x0c16,0x061b,0x0e1d,0x6840,0x6904,0x78c3,0x2200,
        0x429a,0xd215,0x0050,0x1880,0x0080,0x1901,0x8808,0x42b8,0xd109,0x8848,0x42b0,0xd106,0x7908,
        0x42a8,0xd001,0x2800,0xd101,0x1c08,0xe005,0x1c50,0x0600,0x0e02,0x429a,0xd3e9,0x2000,0xbcf0,0xbc02,0x4708]);
    for(const q of [bShort,bLong]){
        lit(q-22,4,(q+248)&~3,0x02002300);
        seq(q-20,[0x8801,0x3907,0x0409,0x0c09,0x8842,0x3a07,0x0412,0x0c12,0x7903,0x1c20]);wcall(q,bScan);
    }
    seq(bShort+4,[0x2800,0xd103,0x2000,0xe005]);seq(bShort+16,[0x6880,0x2800,0xd100]);
    seq(bLong+4,[0x1c05,0x2d00,0xd02a,0x68a8,0x2800,0xd105]);
    seq(bLong+36,[0x0600,0x0e02,0x7968,0x2807,0xd852,0x0080]);
    for(const [i,d] of [118,134,146,158].entries())seq(bLong+d,[0x68a8,0x2100|[3,0,1,2][i]]);
    seq(bLong+224,[0x68a8,0xbcf0,0xbc02,0x4708]);
    const co=0x5f10+displaced,cScan=0x5800+displaced,cHandler=0x5980+displaced,
        cApply=0x5ae0+displaced,cGet=0x5b80+displaced;
    w(events+12,R+co);
    [0x0020fff4,0x41500003,0x43,R+0x733,0x00070004,0x00120001,0,0].forEach((v,i)=>w(co+4*i,v));
    seq(cScan,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x0409,0x0c09,0x468a,0x0412,0x0c12,0x4691,
        0x061b,0x0e1b,0x4698,0x6840,0x68c1,0x7887,0x2600,0x42be,0xda16,0x1c0d,0x1c2c,0x8820,
        0x4550,0xd10c,0x8860,0x4548,0xd109,0x7920,0x4540,0xd001,0x2800,0xd104,0x1c28]);
    wcall(cScan+68,cHandler);
    seq(cScan+72,[0x2800,0xd105,0x3410,0x3510,0x3601,0x42be,0xdbea,0x2000,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc02,0x4708]);
    seq(cHandler,[0xb510,0x1c04,0x2c00,0xd016,0x68e1,0x2900,0xd103,0x79a0]);
    wcall(cHandler+16,tWarp);seq(cHandler+20,[0xe00f,0x88e0,0x2800,0xd009,0x88e0]);wcall(cHandler+30,tWarp);
    seq(cHandler+34,[0x0400,0x0c00,0x7a21,0x4288,0xd104,0x68e0,0xe003,0x1c08]);wcall(cHandler+50,tWarp);
    seq(cHandler+54,[0x2000,0xbc10,0xbc02,0x4708]);
    for(const c of [cApply,cGet]){
        h(c-24,0xb510);lit(c-22,4,c+40,0x02002300);
        seq(c-20,[0x8801,0x3907,0x0409,0x0c09,0x8842,0x3a07,0x0412,0x0c12,0x7903,0x1c20]);wcall(c,cScan);
    }
    seq(cApply+4,[0x2800,0xd005]);wcall(cApply+8,tWarp);h(cApply+12,0x2001);
    seq(cGet+4,[0xbc10,0xbc02,0x4708]);
    const traced=0xc20+arity.length*0x20,tpool=traced+40;
    lit(traced,4,tpool,0x02002300);
    seq(traced+2,[0x6862,0x1c16,0x78f5,0x6931,0x2601,0x78f3,0x4770]);
    lit(traced+16,4,tpool,0x02002300);
    seq(traced+18,[0x6863,0x2b00,0xd002,0x1c1e,0xe001,0x46c0,0x1c1e,0x7832,0x4770]);
    const range=0x2700+(arity.length-2)*0x68,rangePool=(range+168)&~3,rangeBase=0x2a31+(arity.length-2)*0x25;
    seq(range,[0xb5f0,0x464f,0x4646,0xb4c0,0x2500]);
    lit(range+10,0,rangePool,R+rangeBase);
    seq(range+12,[0x4681,0x2002,0x4448,0x4680,0x2600,0x464c,0x0069,0x1948,0x4440,0x1c0f,0xe029]);
    seq(range+40,[0x194b,0x1918,0x7801]);lit(range+46,0,rangePool+4,stageSlot);
    seq(range+48,[0x6802,0x2004,0x5610,0x4281,0xd116,0x1c60,0x1818,0x7800,0x1980,0x2105,0x5651,0x4288,0xd10e]);
    seq(range+104,[0x1c70,0x0600,0x0e06]);lit(range+110,4,rangePool,R+rangeBase);
    seq(range+112,[0x1c39,0x1948,0x4440,0x7800,0x4286,0xd3d5,0x1c68,0x0600,0x0e05,0x2d00|arity.length-1,
        0xd9c6,0x2000,0xbc18,0x4698,0x46a1,0xbcf0,0xbc02,0x4708]);
    for(let j=0;j<arity.length;j++)b.set([j,0,arity[j]],rangeBase+3*j);
    const lookup=0xd20+(arity.length-2)*0x140,lpool=(lookup+146)&~3,keys=0x1070+(arity.length-2)*0x90;
    seq(lookup,[0xb570,0x2400]);lit(lookup+4,0,lpool,R+keys);
    seq(lookup+6,[0x7801,0x1c05,0x29ff,0xd038]);lit(lookup+14,6,lpool+4,0x100+arity.length);
    seq(lookup+16,[0x00a0,0x1900,0x0080,0x1943,0x7819]);lit(lookup+26,0,lpool+8,stageSlot);
    seq(lookup+28,[0x6802,0x2004,0x5610,0x4281,0xd122,0x7859,0x2005,0x5610,0x4281,0xd11d]);
    seq(lookup+108,[0x1c60,0x0400,0x0c04,0x00a0,0x1900,0x0080,0x1940,0x7800,0x28ff,0xd1c7]);
    lit(lookup+128,0,lpool+12,65535);seq(lookup+130,[0xbc70,0xbc02,0x4708]);
    w(keys,0x100);w(keys+4,R+0x6f0);w(keys+20,1);w(keys+28,R+0x710);w(keys+40,65535);
    const scriptPick=0xf00+(arity.length-2)*0x40,scriptPool=(scriptPick+64)&~3,labels=0x6e3;
    seq(scriptPick,[0xb500,0x0600,0x0e01]);lit(scriptPick+6,0,scriptPool,0x02002300);
    seq(scriptPick+8,[0x6882,0x2a00,0xd002,0x7810,0x2800,0xd103,0x2000,0xe010]);
    seq(scriptPick+28,[0x4288,0xd001,0x3205,0xe7f4,0x3201,0x7810,0x7851,0x0209,0x1840,0x7891,
        0x0409,0x1840,0x78d1,0x0609,0x1840,0xbc02,0x4708]);
    b[labels]=2;w(labels+1,R+0x733);b[labels+5]=arity.length+1;w(labels+6,R+0x746);b[labels+10]=0;
    const pred=0x2104+(arity.length-2)*0x20,vars=0x2200+(arity.length-2)*0x1c,launcher=0x2280+(arity.length-2)*0x30,
        predFrom=0x733,predN=arity.length-1,predTargets=new Set();
    const call=(p,t)=>{const x=t-p-4;seq(p,[0xf000|x>>12&2047,0xf800|x>>1&2047]);};
    seq(pred,[0xb570,0x0600,0x0e00]);call(pred+6,scriptPick);
    seq(pred+10,[0x1c06,0x2e00,0xd005,0x7831,0x7870,0x0200,0x4301,0x2900,0xd101,0x2000,0xe01c,
        0x3602,0x7835,0x7870,0x0200,0x4305,0x3602,0x1c08]);
    call(pred+46,vars);seq(pred+50,[0x1c04,0x1c28]);call(pred+54,vars);
    seq(pred+58,[0x0424,0x0400,0x4284,0xd001,0x3604,0xe7e4,0x7830,0x7871,0x0209,0x1840,
        0x78b1,0x0409,0x1840,0x78f1,0x0609,0x1840,0xbc70,0xbc02,0x4708]);
    seq(vars,[0xb510,0x0400,0x0c04,0x1c20]);
    seq(vars+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708]);
    seq(launcher,[0xb500,0x2002]);call(launcher+4,pred);seq(launcher+8,[0x2800,0xd001]);
    call(launcher+12,vars);seq(launcher+16,[0xbc01,0x4700]);
    for(let i=0;i<predN;i++){
        const target=R+0x2440+8*i;h(predFrom+8*i,0x4032+i);h(predFrom+8*i+2,7*i);
        w(predFrom+8*i+4,target);predTargets.add(target);
    }
    h(predFrom+8*predN,0);
    const route=0x2320+(arity.length-2)*0x78,routePool=(route+112)&~3,routeBase=0x2520+(arity.length-2)*0x44,
        routeSize=arity.length+1,routeStride=1<<arity.length;
    seq(route,[0xb570,0x2400]);lit(route+4,6,routePool,stageSlot);lit(route+6,5,routePool+4,R+routeBase);
    seq(route+8,[0x6833,0x2104,0x5659,0x0020|(arity.length<<6),0x1942,0x8810,0x4281,0xd11f,0x2005,0x5618,0x8852,0x4290,0xd11a]);
    seq(route+0x58,[0x1c60,0x0600,0x0e04,0x2c00|routeSize-1,0xd9d2,0xbc70,0xbc01,0x4700]);
    for(let i=0;i<routeSize;i++){
        h(routeBase+routeStride*i,i%arity.length);h(routeBase+routeStride*i+2,i%2);
        if(routeStride===8)w(routeBase+routeStride*i+4,0xfffffffe);
    }

    const positionReader=0x1460+(arity.length-2)*0x140,posPool=(positionReader+64)&~3,
        getPosition=positionReader+84,coordWriter=positionReader+0x90,posTable=0x17a0+(arity.length-2)*0x70;
    const invokeAt=(p,to)=>{const d=to-p-4;seq(p,[0xf000|d>>12&2047,0xf800|d>>1&2047]);};
    seq(positionReader,[0xb530,0xb082,0x0600,0x0e00]);invokeAt(positionReader+8,getPosition);
    seq(positionReader+12,[0x1c05,0x2d00,0xd010]);lit(positionReader+18,0,posPool,stageSlot);
    seq(positionReader+20,[0x6800,0x301c,0x2100,0x5669,0x2201,0x56aa,0x2301,0x425b,0x2402,
        0x572c,0x9400,0x2404,0x572c,0x9401]);
    invokeAt(positionReader+48,coordWriter);seq(positionReader+52,[0xb002,0xbc30,0xbc01,0x4700]);
    seq(getPosition,[0xb500,0x2800,0xd008,0x2800|arity.length,0xd806,0x00c0]);
    lit(getPosition+12,1,(getPosition+20)&~3,R+posTable);
    seq(getPosition+14,[0x1840,0xe003]);seq(getPosition+24,[0x2000,0xbc02,0x4708]);
    seq(coordWriter,[0xb530,0x9c03,0x9d04,0x7001,0x7042,0x7083,0x0624,0x1624,
        0x8084,0x062d,0x162d,0x80c5,0xbc30,0xbc01,0x4700]);
    for(let i=0;i<arity.length;i++){w(posTable+8+8*i,(1+i)*65536+i);w(posTable+12+8*i,4);}
    const canvasInit=0x1810+(arity.length-2)*0x1a0,canvasPool=(canvasInit+100)&~3,
        canvas=0x02004a00,geomState=0x03001210,copyGrid=canvasInit+0x80,copyPool=(copyGrid+92)&~3,
        swi=canvasInit+0x100,canvasCaller=canvasInit+0x140,callPool=(canvasCaller+28)&~3,matrix=0x600;
    seq(canvasInit,[0xb570,0xb081,0x1c06,0x6835]);
    lit(canvasInit+8,0,canvasPool,0x3ff03ff);h(canvasInit+10,0x9000);
    lit(canvasInit+12,4,canvasPool+4,canvas);lit(canvasInit+14,2,canvasPool+8,0x01001400);
    seq(canvasInit+16,[0x4668,0x1c21]);invokeAt(canvasInit+20,swi);
    lit(canvasInit+24,2,canvasPool+12,geomState);
    seq(canvasInit+26,[0x6094,0x6829,0x310f,0x6011,0x6868,0x300e,0x6050,0x4341,0x20a0,0x0180,0x4281,0xdd05]);
    seq(canvasInit+62,[0x68e8,0x8829,0x88aa]);invokeAt(canvasInit+68,copyGrid);
    h(canvasInit+72,0x1c30);seq(canvasInit+78,[0xb001,0xbc70,0xbc01,0x4700]);
    seq(copyGrid,[0xb5f0,0x464f,0x4646,0xb4c0,0x1c07,0x0409,0x0c09,0x4688,0x0412,0x0c12]);
    lit(copyGrid+20,0,copyPool,geomState);
    seq(copyGrid+22,[0x6884,0x6801,0x00c8,0x1a40,0x0040,0x300e,0x1824,0x2a00,0xd00f,0x4640,
        0x0046,0x1c15,0x201e,0x1980,0x4681,0x1c38,0x1c21,0x4642]);
    invokeAt(copyGrid+58,swi+4);
    seq(copyGrid+62,[0x444c,0x19bf,0x3d01,0x2d00,0xd1f5,0xbc18,0x4698,0x46a1,0xbcf0,0xbc01,0x4700]);
    seq(swi,[0xdf0c,0x4770,0xdf0b,0x4770]);lit(canvasCaller,0,callPool,0x02002300);invokeAt(canvasCaller+2,canvasInit);
    for(let i=0;i<24;i++)h(matrix+2*i,0x1400+(i>>1));
    const afterGet=canvasCaller+60;
    invokeAt(afterGet,selector);
    seq(afterGet+4,[0x1c02,0x7dd1,0x8a50,0x68d2,0x4770]);
    const wrapper=(0x5c70+displaced)&~3,wrapped=wrapper+0x54;
    h(wrapper,arity.length===2?0xb500:0xb540);
    lit(wrapper+2,1,wrapper+36,arity.length===2?0x02003014:0x03002b00);
    seq(wrapper+4,[0x2000,0x5608,0x0400,0x0c00,0x7849,0x0609,0x1609,0x0409,0x0c09]);
    wcall(wrapper+22,selector);
    seq(wrapper+26,arity.length===2?[0xbc02,0x4708]:[0xbc40,0xbc08,0x4718]);
    wcall(wrapped,wrapper);seq(wrapped+4,[0x1c04,0x7d20,0x7de1,0x4770]);
    const eventFlow=wrapper+0xd0;
    lit(eventFlow,4,eventFlow+60,0x02002300);
    seq(eventFlow+2,[0x6862,0x6892,0x00c9,0x1888,0x8843,0x4770]);
    lit(eventFlow+16,4,eventFlow+60,0x02002300);
    seq(eventFlow+18,[0x6862,0x68d2,0x320c,0x6810,0x4770]);
    lit(eventFlow+32,4,eventFlow+60,0x02002300);
    seq(eventFlow+34,[0x6862,0x6912,0x6890,0x4770]);
    const meta=0x1c00+(arity.length-2)*0x58,mp=(meta+88)&~3,metaCaller=0x1d00,
        primary=0x1d80,second=0x1da0,primaryTiles=0x1e00,secondTiles=0x1e80,
        limit=arity.length+1,limitAll=limit+3,primaryAttr=primaryTiles+16*limit,secondaryAttr=secondTiles+32;
    seq(meta,[0xb570,0x1c04,0x0409,0x0c0b,0x1c1d,0x0612,0x0e12,0x1c16]);
    lit(meta+16,0,mp,limit-1);
    seq(meta+18,[0x4283,0xd808,0x6920,0x6941,0x0098,0x1840,0x6800,0x1c11,0xe011]);
    lit(meta+40,0,mp+4,limitAll-1);seq(meta+42,[0x4283,0xd904,0x20ff,0xe00c]);
    seq(meta+56,[0x6960,0x6941,0x00a8,0x1840]);lit(meta+64,1,mp+8,(-4*limit)>>>0);
    seq(meta+66,[0x1840,0x6800,0x1c31]);invokeAt(meta+72,metaCaller+40);
    seq(meta+76,[0xbc70,0xbc02,0x4708]);h(metaCaller+40,0x4770);
    lit(metaCaller,0,metaCaller+16,0x02002300);seq(metaCaller+2,[0x6800,0x1c22]);invokeAt(metaCaller+6,meta);
    w(layout+16,R+primary);w(layout+20,R+second);
    for(const [t,foreign,tiles,attrs,n] of [[primary,0,primaryTiles,primaryAttr,limit],[second,1,secondTiles,secondaryAttr,2]]){
        [1|foreign*256,R+0x1f00,R+0x1f20,R+tiles,0,R+attrs].forEach((x,i)=>w(t+4*i,x));
        for(let j=0;j<n;j++)w(attrs+4*j,0x21e000+foreign*64+j);
        for(let j=0;j<8*n;j++)h(tiles+2*j,(foreign?0xc800:0x9400)|j);
    }
    const tw=0x2d20+(arity.length-2)*0x46,caller=0x2e20,cload=0x2ee0,cqueue=0x3020,cheap=0x3140,cswi=0x3280;
    const secondary=arity.length===3;
    seq(tw,[0xb500,secondary?0x6940:0x6900]);
    seq(tw+4,secondary?[0x21c0,0x0049,0x22a0,0x0092]:[0x21a0,0x0089,0x2200]);
    call(tw+(secondary?12:10),cload);seq(tw+(secondary?16:14),[0xbc01,0x4700]);
    lit(caller,0,caller+16,0x02002300);h(caller+2,0x6800);call(caller+4,tw);
    seq(cload,[0xb5f0,0xb081,0x1c03,0x0409,0x0c0c,0x1c26,0x0412,0x0c15,0x1c2f,
        0x2b00,0xd012,0x7818,0x2800,0xd107,0x6859,0x0562,0x0c12,0x2002,0x1c2b]);
    call(cload+38,cswi);seq(cload+42,[0xe007,0x6859,0x0172,0x2000,0x9000,0x2002,0x1c3b]);
    call(cload+56,cqueue);seq(cload+60,[0xb001,0xbcf0,0xbc01,0x4700]);
    if(secondary){
        seq(cqueue,[0xb5f0,0x4647,0xb480,0xb082,0x1c14,0x9a08,0x0600,0x0e07,0x041b,0x0c1b,0x4698,0x0612,0x0e16,0x1c08,0xa901]);
        call(cqueue+30,cheap);
    }else{
        seq(cqueue,[0xb5f0,0x464f,0x4646,0xb4c0,0xb082,0x1c0c,0x1c16,0x9909,0x0600,0x0e00,0x4680,0x041b,0x0c1b,0x4699,0x0609,0x0e0f]);
        seq(cqueue+40,[0x1c20,0xa901]);call(cqueue+44,cheap);
    }
    seq(cheap,[0xb530,0x1c05,0x7868,0x7008,0x78a8,0x7048,0x78e8,0x7088,0x2000,0x70c8,0x6808]);
    call(cheap+36,cswi);seq(cswi,[0xdf11,0x4770]);
    const pw=0x3300+(arity.length-2)*0x22,pcaller=0x3360,plink=0x33a0,pload=0x3400,pupload=0x3520;
    seq(pw,[0xb500,secondary?0x6940:0x6900]);
    seq(pw+4,secondary?[0x2170,0x22c0]:[0x2100,0x22e0]);
    call(pw+8,pload);seq(pw+12,[0xbc01,0x4700]);
    lit(pcaller,0,pcaller+16,0x02002300);h(pcaller+2,0x6800);call(pcaller+4,pw);
    seq(pload,[0xb5f0,0x4647,0xb480,0xb081,0x1c04,0x0409,0x0c0d,0x46a8,0x0416,0x0c37,0x1c3a,0x2100,
        0x4668,0x8001,0x2c00,0xd02e,0x7860,0x2800,0xd116,0x4668,0x1c29,0x2202]);
    call(pload+44,pupload);
    seq(pload+48,[0x68a0,0x3002,0x3501,0x042d,0x0c2d,0x1ebc,0x0422,0x0c12,0x1c29]);
    call(pload+66,pupload);seq(pload+84,[0x2801,0xd10a,0x68a0,0x30e0,0x1c29,0x1c3a]);call(pload+96,pupload);
    seq(pload+110,[0x68a0,0x4641]);seq(pload+126,[0xb001,0xbc08,0x4698,0xbcf0,0xbc01,0x4700]);
    seq(pupload,[0xb570,0x1c06,0x1c0c,0x1c15,0x0424,0x042d,0x0be4]);h(plink,0x4770);
    const borderRead=0x3620+(arity.length-2)*0x40,borderPool=(borderRead+32)&~3;
    lit(borderRead,0,borderPool,0x02002300);
    seq(borderRead+2,[0x6806,0x7e35,0x7e71,0x68b0,0x1884,0x8820,0x4770]);
    h(0x5f0,0x1122);h(0x5f2,0x3344);
    const gdraw=0x3820+(arity.length-2)*0x54,gpool2=(gdraw+112)&~3,
        raster=0x3970+(arity.length-2)*0x38;
    seq(gdraw,[0xb5f0,0x4647,0xb480,0x1c05,0x1c16,0x1c1f,0x0409,0x0c09,0x4688,0x1c30,0x1c39]);
    call(gdraw+22,cswi);seq(gdraw+26,[0x0400,0x0c04,0x2080,0x00c0,0x4284,0xd900,0x2400]);
    lit(gdraw+40,0,gpool2,limit-1);seq(gdraw+42,[0x4284,0xd804,0x6928,0x68c5,0xe007]);
    seq(gdraw+56,[0x6968,0x68c5]);lit(gdraw+60,1,gpool2+4,(-limit)>>>0);
    seq(gdraw+62,[0x1860,0x0400,0x0c04,0x0430,0x1400,0x0439,0x1409]);call(gdraw+76,cswi);
    seq(gdraw+80,[0x0600,0x0e00,0x0121,0x1869,0x4642]);call(gdraw+90,raster);
    seq(gdraw+94,[0xbc08,0x4698,0xbcf0,0xbc01,0x4700]);
    seq(raster,[0xb510,0x1c0c,0x0412,0x0c12,0x2801,0xd025,0x2801,0xdc02,0x2800,0xd051,0xe079,0x2802,0xd177]);
    seq(raster+0x11c,[0xbc10,0xbc01,0x4700]);
    for(const [start,mode,rd] of [[0x22,0,1],[0x60,0,1],[0x7c,4,1],[0xd8,0,1],[0xf4,4,0]])
        seq(raster+start,[0x8820|mode<<6|rd,0x8000|(rd?1:24),0x8860|mode<<6|rd,
            rd?0x8041:0x8058,rd?0x1c02:0x1c19,rd?0x3240:0x3140,
            0x88a0|mode<<6|rd,rd?0x8011:0x8008,rd?0x3042:0x3342,0x88e0|mode<<6|rd,rd?0x8001:0x8018]);
    const aw=0x3e20+(arity.length-2)*0x44,ap=(aw+50)&~3,th=0x4000+(arity.length-2)*0x16,animRoot=0x4100;
    const timer=0x03004100+(arity.length-2)*0x24;
    seq(aw,[0xb500,0,0x2100,0x8001,0,0x8001,0,0x2000,0x6008,0,0x6800,secondary?0x6940:0x6900,
        0x2800,0xd004,0x6900,0x2800,0xd001,0,0,0xbc01,0x4700]);
    lit(aw+2,0,ap,timer);lit(aw+8,0,ap+4,timer+2);lit(aw+12,1,ap+8,timer+8);lit(aw+18,0,ap+12,0x02002300);
    call(aw+34,th);h(th,0x4700);seq(animRoot,[0xb500,0x2000,0xbc01,0x4700]);
    w((secondary?second:primary)+16,R+animRoot+1);
    const section=0x4260+(arity.length-2)*0x40,sectionReader=0x4350,sectionPool=(sectionReader+76)&~3,
        keyPool=(section+24)&~3,sectionBase=0x4510+(arity.length-2)*0x70,sectionColors=0x4700,
        secGraphics=sectionColors+64,secMap=0x4800,secN=arity.length+1;
    seq(section,[0xb500,0x0600,0x0e03,0x2100]);lit(section+8,2,keyPool,R+sectionBase);
    seq(section+10,[0x7810,0x4298,0xd105,0x0608,0x0e00,0xe007]);seq(section+28,[0x3210,0x3101,0x2900|secN-1,
        0xd9f2,0x2000|secN,0xbc02,0x4708]);
    seq(sectionReader,[0xb530,0x0600,0x0e00,0x0609,0x0e0c,0x1c25]);call(sectionReader+12,section);
    seq(sectionReader+16,[0x0600,0x0e00,0x1c01,0x2900|secN,0xd010,0x2c02,0xd101,0x2001,0xe00d,0x2200]);
    lit(sectionReader+36,0,sectionPool,R+sectionBase);seq(sectionReader+38,[0x0109,0x1809,0x7848,0x42a8,
        0xd100,0x2201,0x1c10,0xe003]);seq(sectionReader+60,[0x2000,0xbc30,0xbc02,0x4708]);
    for(const [at,n] of [[secGraphics,64],[secMap,32]]){
        w(at,n<<8|0x10);
        for(let j=0,p=at+4;j<n;j++){if((j&7)===0)b[p++]=0;b[p++]=j^0x5a;}
    }
    for(let i=0;i<secN;i++){
        const at=sectionBase+16*i;w(at,(0x8a0+i)<<16|(i&1)<<8|i+12);
        w(at+4,R+secGraphics);w(at+8,R+secMap);w(at+12,R+sectionColors);
    }
    const left=0x6500+(arity.length-2)*0x42,right=0x6680+(arity.length-2)*0x68,
        leftPool=(left+112)&~3,rightPool=(right+88)&~3,pair=0x6a00+(arity.length-2)*0x44,
        pairCount=arity.length+2;
    seq(left,[0xb570,0x2400]);lit(left+4,6,leftPool,stageSlot);lit(left+6,5,leftPool+4,R+pair);
    seq(left+8,[0x6833,0x2104,0x5659,0x00e0,0x1942,0x8810,0x4281,0xd11f,0x2005,0x5618,0x8852,0x4290,0xd11a]);
    seq(left+88,[0x1c60,0x0600,0x0e04,0x2c00|pairCount-1,0xd9d2,0xbc70,0xbc01,0x4700]);
    seq(right,[0x683b,0x2204,0x569a]);lit(right+6,1,rightPool,R+pair);
    seq(right+8,[0x00e8,0x1841,0x8888,0x4282,0xd13e,0x2005,0x5618,0x88ca,0x4290,0xd139,0x8808,0x8849]);
    call(right+32,selector);h(right+36,0x7d01);h(right+144,0x4770);
    for(let i=0;i<=pairCount;i++){
        h(pair+8*i,i%arity.length);h(pair+8*i+2,i%2);
        h(pair+8*i+4,(i+1)%arity.length);h(pair+8*i+6,(i+1)%2);
    }
    const cs=0x7400+displaced,ca=cs-0x40,cp=cs+0x120,cd=cs+0x150,cr=cs+0x160;
    restoreCall(canvasInit+74,cs);
    w(headers+12,R+cd);
    w(cd,2);w(cd+4,R+cr);
    [1,-1234567,0x0101,4,0x1234567,1].forEach((v,i)=>w(cr+4*i,v));
    seq(cs,[0xb5f0,0x1c06,0,0,0x6800,0x6010,0x68f0,0x2800,0xd038,0x6801,0x6845,
        0x2900,0xdd34,0x1c14,0x1c0f,0x1c28]);
    lit(cs+4,2,cp,0x02002340);lit(cs+6,0,cp+4,R+layout);
    restoreCall(cs+32,ca);
    seq(cs+36,[0x1c01,0x686a,0x7828,0x2802,0xd013,0x2802,0xdc06,0x2801,0xd009,0xe021]);
    const cg=[cs+0x200,cs+0x270,cs+0x2e0,cs+0x350],rectangle=cs+0x410;
    seq(cs+64,[0x2803,0xd00e,0x2804,0xd012,0xe018]);
    for(const [j,a] of cg.entries()){
        const site=cs+76+12*j;
        h(site-2,0x1c30);restoreCall(site,a);seq(site+4,[0x7820,0x2100|(1<<j)]);
    }
    seq(cg[0],[0xb5f0,0xb083,0x1c03,0x1c0d,0x2d00,0xd026,0x6828,0x6804,0x3207,0x6818,0x6840,0x1dc7]);
    seq(cg[1],[0xb5f0,0xb083,0x1c0d,0x2d00,0xd024,0x6828,0x6804,0x6840,0x3207,0x1fc7]);
    seq(cg[2],[0xb5f0,0xb083,0x1c0d,0x2d00,0xd024,0x6828,0x6801,0x6844,0x3207,0x1fcf]);
    seq(cg[3],[0xb5f0,0xb083,0x1c03,0x1c0d,0x2d00,0xd025,0x6828,0x6844,0x6818,0x6800,0x1dc7]);
    for(const [j,[off,tail]] of [
        [86,[0x1c23,0x2000,0x9000,0x9301,0x2007,0x9002,0x1c10,0x1c39,0x1c2a,0x1c33]],
        [80,[0xda00,0x1c23,0x9700,0x9301,0x2007,0x9002,0x1c10,0x2100,0x1c2a,0x1c33]],
        [80,[0xda00,0x1c23,0x9600,0x2007,0x9001,0x9302,0x2000,0x1c11,0x1c2a,0x1c3b]],
        [84,[0xda00,0x1c23,0x9600,0x2008,0x9001,0x9302,0x1c38,0x1c11,0x1c2a,0x2300]]
    ].entries()){
        seq(cg[j]+off-20,tail);restoreCall(cg[j]+off,rectangle);
        seq(cg[j]+off+4,[0xb003,0xbcf0,0xbc01,0x4700]);
    }
    seq(rectangle,[0xb5f0,0x4647,0xb480,0x9d06,0x6814,0x6827,0x1c3a,0x436a,0x18d2,0x0052,0x68e3,0x189e]);
    lit(rectangle+24,3,rectangle+92,geomState);
    seq(rectangle+26,[0x681a,0x4351,0x1809,0x0049,0x6898,0x1845,0x9808,0x2800,0xdd12,0x1c04]);
    lit(rectangle+46,3,rectangle+96,0x1fffff);
    seq(rectangle+48,[0x4698,0x1c30,0x1c29,0x9a07,0x4643,0x401a]);
    restoreCall(rectangle+60,swi+4);
    lit(rectangle+64,0,rectangle+92,geomState);
    seq(rectangle+66,[0x6800,0x0040,0x182d,0x0078,0x1836,0x3c01,0x2c00,0xd1ef,0xbc08,0x4698,0xbcf0,0xbc01,0x4700]);

    seq(cs+120,[0x4308,0x7020,0x3f01,0x350c,0x2f00,0xd1cc,0xbcf0,0xbc01,0x4700]);
    seq(ca,[0xb500,0x7a02,0x7a41,0x1c10]);restoreCall(ca+8,selector);seq(ca+12,[0xbc02,0x4708]);
    const a=prepare(b);
    assert.deepEqual([...a.plans[0].connectionDescriptors],[[R+cd,[2,R+cr]]]);
    assert.deepEqual([...a.plans[0].connectionRows],[[R+cr,[1,(-1234567)>>>0,0x0101]],
        [R+cr+12,[4,0x1234567,1]]]);
    for(const p of [cs+18,cs+20,cs+38,cs+40,ca+2,ca+4]) assert.match(a.sites.get(R+p),/NativeWorldLayout.connection/);
    for(const [j,offs] of [[0,[12,14]],[1,[10,12,14]],[2,[10,12,14]],[3,[12,14]]])
        for(const off of offs)assert.match(a.sites.get(R+cg[j]+off),/NativeWorldLayout.connection(?:Layout|Geometry)/);
    assert.match(a.sites.get(R+cg[0]+20),/currentConnectionGeometry0\(g,R\[0\],4,R\[3\]==0x2002300\)/);
    assert.match(a.sites.get(R+cg[3]+18),/currentConnectionGeometry0\(g,R\[0\],0,R\[3\]==0x2002300\)/);
    assert.equal(a.sites.has(R+cg[0]+18),false); // preserve live current header's RAM read
    for(const [at,op] of [[canvasInit+74,0x4770],[canvasInit+72,0x1c38],[cs+74,0x1c38],[cg[0]+18,0x6810]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(op,at);
        assert.equal(prepare(bad).sites.has(R+cg[0]+20),false);
    }
    for(const [site,op] of [[cs+66,0xd00f],[cs+86,0x1c31],[cg[1]+6,0x2c00],[cg[1]+14,0x6880]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(op,site);
        assert.equal(prepare(bad).sites.has(R+cg[1]+10),false);
    }
    for(const off of [8,10,20])assert.match(a.sites.get(R+rectangle+off),/NativeWorldLayout.connection(?:Layout|Geometry)/);
    assert.equal(a.plans[0].neighborCopies.size,1);
    assert.equal(a.copies.get(R+swi+4).length,2); // exact old fallback and clipped mode share veneer
    assert.match(a.copies.get(R+swi+4)[1],/neighborGridRow0/);
    for(const [size,at,op] of [[2,rectangle+54,0x9a06],[2,rectangle+74,0x1835],[2,swi+4,0xdf0c],
        [4,rectangle+92,geomState+16],[4,rectangle+96,0x101fffff]]){
        const other=Buffer.from(b);other[size===2?"writeUInt16LE":"writeUInt32LE"](op,at);
        const z=prepare(other);
        assert.equal(z.plans[0].neighborCopies.size,0);
        assert.match(z.sites.get(R+rectangle+8),/connectionLayout/);
    }
    assert.equal(a.sites.has(R+rectangle+24),false);
    for(const [site,op] of [[cg[0]+82,0x1c22],[cg[2]+80,0x4770],[rectangle+20,0x68a3]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(op,site);const other=prepare(bad);
        assert.equal(other.sites.has(R+rectangle+8),false);
        assert.match(other.sites.get(R+cg[1]+10),/connectionLayout/);
    }
    const adjacent=Buffer.from(b),adjacentRows=table+4*arity.length;
    b.copy(adjacent,adjacentRows,cr,cr+24);
    adjacent.writeUInt32LE(R+adjacentRows,cd+4);
    const edge=prepare(adjacent);
    assert.deepEqual(edge.plans[0].connectionDescriptors.get(R+cd),[2,R+adjacentRows]);
    assert.deepEqual(edge.plans[0].connectionRows.get(R+adjacentRows),[1,(-1234567)>>>0,0x0101]);
    adjacent.writeUInt32LE(R+adjacentRows-4,cd+4);
    assert.equal(prepare(adjacent).plans[0].connectionDescriptors.size,0);
    for(const mutate of [
        x=>x.writeUInt16LE(0x3508,cs+126),x=>x.writeUInt16LE(0x7a81,ca+4),
        x=>x.writeUInt32LE(0,cd),x=>x.writeUInt32LE(33,cd),x=>x.writeUInt32LE(R+cr+1,cd+4),
        x=>x.writeUInt32LE(R+headers,cd+4),x=>x.writeUInt32LE(R+cs,cd+4),
        x=>x.writeUInt32LE(0x105,cr),x=>x.writeUInt32LE(0x8100,cr+8),
        x=>x.writeUInt32LE(0x10000,cr+8),x=>x.writeUInt32LE(0,headers+12)]){
        const bad=Buffer.from(b);mutate(bad);const z=prepare(bad);
        assert.equal(z.plans[0].connectionDescriptors.size,0);
        assert.equal(z.sites.has(R+cs+18),false);
    }

    const transition=a.plans[0].transitionPairs.get(R+pair);
    assert.equal(transition.outgoing.length,pairCount);
    assert.deepEqual(transition.incoming,Array.from({length:pairCount},(_,i)=>(i+1)%arity.length|(((i+1)%2)<<16)));
    for(const [off,rd,d] of [[12,0,4],[22,2,6],[28,0,0],[30,1,2]])
        assert.equal(a.sites.get(R+right+off),`R[${rd}]=R[7]==0x3002080?NativeWorldLayout.transitionPair0(g,R[1],0x${(R+pair).toString(16)},R[5],${d}):g.ldrh(R[1]+${d});`);
    for(const edit of [x=>x.writeUInt16LE(0xd9d3,left+96),x=>x.writeUInt16LE(arity.length,pair+4),
        x=>x.writeUInt16LE(24,pair+6),x=>x.writeUInt16LE(24,pair+2),
        x=>x.writeUInt16LE(0x88c8,right+12),x=>x.writeUInt16LE(0xd138,right+26),
        x=>x.writeUInt32LE(R+pair+8,rightPool),x=>x.writeUInt32LE(stageSlot+4,leftPool),x=>x.writeUInt16LE(0x4770,right+32),
        x=>x.writeUInt16LE(0x7d41,right+36)]){
        const bad=Buffer.from(b);edit(bad);
        const p=prepare(bad);
        assert.equal(p.plans[0].transitionPairs.has(R+pair),false);
        assert.equal(p.sites.has(R+right+12),false);
    }
    const ambiguousBound=Buffer.from(b),duplicate=left+0x400;
    b.copy(ambiguousBound,duplicate,left,left+124);
    ambiguousBound.writeUInt16LE(0x2c00|pairCount-2,duplicate+94);
    assert.equal(prepare(ambiguousBound).plans[0].transitionPairs.has(R+pair),false);
    assert.equal(a.plans[0].records.length,n);
    assert.equal(a.plans[0].groups.length,arity.length);
    assert.deepEqual(a.sites.get(R+selector+16),"R[0]=NativeWorldLayout.header0(g,R[1],R[0]);");
    assert.match(a.sites.get(R+reader+32),/R\[0\]\+=12/);
    const regs=new Int32Array(8),baseHeader=R+headers+28,reads=[];
    regs[0]=baseHeader;regs[6]=0x55aaa5;
    const typed={field0(_g,at){reads.push(at);return b.readUInt32LE(at-R);}};
    for(const off of [32,36,40]){
        const body=a.sites.get(R+restore+off);
        new Function("R","g","NativeWorldLayout",body)(regs,{},typed);
        if(off!==40)assert.equal(regs[0],baseHeader+(off===32?12:24));
    }
    assert.deepEqual(reads,Array.from({length:7},(_,i)=>baseHeader+4*i));
    assert.equal(regs[5],b.readUInt32LE(baseHeader-R+20));
    assert.equal(regs[0],b.readUInt32LE(baseHeader-R+24));
    assert.equal(regs[6],0x55aaa5);
    for(const edit of [x=>x.writeUInt32LE(0x02002304,restorePool),x=>x.writeUInt32LE(stageSlot+4,restorePool+4),
        x=>x.writeUInt16LE(0xc84c,restore+32),x=>x.writeUInt16LE(0xc14c,restore+38),
        x=>x.writeUInt16LE(0x4600,restore+44),x=>x.writeUInt16LE(0x6028,restore+48),
        x=>x.writeUInt32LE(R+layout+4,vector)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).sites.has(R+restore+32),false);
    }
    assert.deepEqual(a.plans[0].layoutVector.values,[R+layout,0,R+layout]);
    const mismatch=Buffer.from(b);mismatch.writeUInt32LE(R+layout+4,vector);
    assert.equal(prepare(mismatch).plans[0].layoutVector,null);
    assert.equal(prepare(mismatch).sites.has(R+getter+28),false);
    assert.deepEqual(a.plans[0].events.get(R+events),{counts:[3,1,2,2],pointers:[R+objectBase,R+0x710,R+co,R+bg]});
    assert.match(a.sites.get(R+collector+22),/NativeWorldLayout.eventCount/);
    assert.deepEqual([...a.plans[0].objectFields.keys()],[R+objectBase,R+objectBase+24,R+objectBase+48]);
    assert.match(a.sites.get(R+collector+50),/objectByte0.*R\[2\],2/);
    assert.match(a.sites.get(R+collector+62),/R\[2\].*objectByte0.*R\[2\],14/);
    assert.deepEqual([...a.plans[0].objectRows.keys()],[R+spawn]);
    assert.deepEqual(a.plans[0].objectRows.get(R+spawn),{localId:5,graphicsId:24,x:-11,y:33,
        elevation:0x15,movement:6,rangeX:7,rangeY:12,trainer:0x32,trainerRange:0x73,script:R+0x733,flag:0x291});
    assert.ok(a.copies.get(R+burst+22)?.[0].endsWith(`,${destOffset},false)`));
    assert.ok(a.copies.get(R+burst+26)?.[0].endsWith(`,${destOffset},true)`));
    assert.equal(a.copies.has(R+collector+108),false);
    for(const edit of [x=>x.writeUInt16LE(0xc165,burst+24),x=>x.writeUInt16LE(0xc86c,burst+22),
        x=>x.writeUInt16LE(0x0140,burst+16),x=>x.writeUInt8(1,spawn+11),x=>x.writeUInt8(255,spawn+2),
        x=>x.writeUInt32LE(0x02000000,spawn+16),x=>x.writeUInt16LE(1,spawn+22)]){
        const invalid=Buffer.from(b);edit(invalid);
        const p=prepare(invalid);
        assert.equal(p.copies.has(R+burst+22),false);
        assert.equal(p.copies.has(R+burst+26),false);
    }
    for(const edit of [x=>x.writeUInt32LE(R+bg,events+4),x=>x.writeUInt16LE(0x28fe,collector+52),
        x=>x.writeUInt32LE(R+x.length-4,events+4),x=>x.writeUInt16LE(0x7a54,collector+56)]){
        const invalid=Buffer.from(b);edit(invalid);
        assert.equal(prepare(invalid).plans[0].objectFields.size,0);
    }
    assert.deepEqual(a.plans[0].warps.get(R+warp),[(wx&65535)|wy<<16,0x81fe0204]);
    assert.match(a.sites.get(R+warpScan+16),/eventPointer0.*R\[0\],1/);
    assert.match(a.sites.get(R+warpApply+38),/\(byte\).*warp0.*R\[4\]\+7/);
    assert.match(a.sites.get(R+warpApply+82),/warp0.*R\[0\]\+6/);
    assert.deepEqual([...a.plans[0].backgrounds],[[R+bg,[0x000afff8,0x102,R+0x733]],
        [R+bg+12,[0x00070009,0x703,0x81305280]]]);
    assert.deepEqual([...a.plans[0].backgroundRoots],[R+0x733]);
    assert.match(a.sites.get(R+bScan+16),/eventPointer0.*R\[0\],3/);
    assert.match(a.sites.get(R+bShort+16),/background0.*R\[0\]\+8,4/);
    assert.match(a.sites.get(R+bLong+40),/background0.*R\[5\]\+5,1/);
    assert.deepEqual([...a.plans[0].coordinates],[[R+co,[0x0020fff4,0x41500003,0x43,R+0x733]],
        [R+co+16,[0x00070004,0x00120001,0,0]]]);
    assert.deepEqual([...a.plans[0].coordinateRoots],[R+0x733]);
    assert.match(a.sites.get(R+cScan+30),/eventPointer0.*R\[0\],2/);
    assert.match(a.sites.get(R+cHandler+38),/coordEvent0.*R\[4\]\+8,1/);
    // An empty coordinate column still needs its real descriptor reads.
    const empty=Buffer.from(b);
    empty.writeUInt8(0,events+2);empty.writeUInt32LE(0,events+12);
    const emptyPlan=prepare(empty);
    assert.equal(emptyPlan.plans[0].coordinates.size,0);
    assert.match(emptyPlan.sites.get(R+cScan+30),/eventPointer/);
    assert.equal(emptyPlan.sites.has(R+cHandler+38),false);
    for(const edit of [x=>x.writeUInt16LE(0x340c,cScan+76),x=>x.writeUInt32LE(0x41500103,co+4),
        x=>x.writeUInt32LE(0x81000000,co+12),x=>x.writeUInt16LE(0x6811,cHandler+8),
        x=>x.writeUInt32LE(0x02002304,cGet+40)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).plans[0].coordinates.size,0);
    }
    for(const edit of [x=>x.writeUInt16LE(0x2908,bLong+42),x=>x.writeUInt32LE(0x010102,bg+4),
        x=>x.writeUInt32LE(0x8113,bg+8),x=>x.writeUInt32LE(0x02002304,(bShort+248)&~3)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).plans[0].backgrounds.size,0);
    }
    for(const edit of [x=>x.writeUInt16LE(0x3104,warpScan+56),x=>x.writeUInt32LE(0x02002304,(warpApply+104)&~3),
        x=>x.writeUInt32LE(8192,warp),x=>x.writeUInt32LE(R+events,events+8)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).plans[0].warps.size,0);
    }
    const malformed=Buffer.from(b);malformed.writeUInt32LE(0,events+4);
    assert.equal(prepare(malformed).plans[0].events.size,0);
    assert.equal(prepare(malformed).sites.has(R+collector+22),false);
    assert.match(a.sites.get(R+traced+6),/R\[5\].*R\[6\],3/);
    assert.match(a.sites.get(R+traced+8),/R\[1\].*R\[6\],3/);
    assert.equal(a.sites.has(R+traced+12),false);
    assert.match(a.sites.get(R+traced+32),/R\[2\].*eventCount.*R\[6\],0/);
    const conflicting=Buffer.from(b);conflicting.writeUInt16LE(0x2600,traced+30);
    assert.equal(prepare(conflicting).sites.has(R+traced+32),false);
    const noAlias=Buffer.from(b);noAlias.writeUInt32LE(0x02002304,tpool);
    assert.equal(prepare(noAlias).sites.has(R+traced+6),false);
    const branch=Buffer.from(b);branch.writeUInt16LE(0xe000,traced+4);
    assert.equal(prepare(branch).sites.has(R+traced+6),false);
    assert.deepEqual(a.plans[0].mapResources.get(R+keys).keys,[0x100,1,65535]);
    assert.match(a.sites.get(R+lookup+38),/resourceKey.*R\[3\]\+1/);
    for(const edit of [x=>x.writeUInt8(arity.length,keys),x=>x.writeUInt32LE(R+keys+20,keys+4),
        x=>x.writeUInt16LE(0x29fe,lookup+10),x=>x.writeUInt8(0xfe,keys+41)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).plans[0].mapResources.size,0);
    }
    assert.equal(a.plans[0].triggers.size,3);
    assert.deepEqual(a.plans[0].triggers.get(R+labels),{addr:R+labels,tag:2,target:R+0x733});
    assert.deepEqual(a.plans[0].predicateRoots,predTargets);
    assert.equal(a.plans[0].predicates.size,predN+1);
    assert.equal(a.plans[0].sectionBanks.get(R+sectionBase).length,secN);
    assert.match(a.sites.get(R+sectionReader+42),/sectionField.*1/);
    for(const edit of [x=>x.writeUInt32LE(R+sectionBase+16,sectionPool),x=>{x[sectionBase+17]=2;},
        x=>x.writeUInt32LE(R+sectionColors-2,sectionBase+12),x=>{x[secMap]=0;}]) {
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).plans[0].sectionBanks.size,0);
    }
    assert.equal(a.plans[0].routePairs.get(R+routeBase).rows.length,routeSize);
    assert.equal(a.plans[0].borders.size,2);
    assert.match(a.sites.get(R+borderRead+4),/layoutInfo.*24/);
    assert.match(a.sites.get(R+borderRead+12),/border.*R\[4\]/);
    const borderWrong=Buffer.from(b);borderWrong.writeUInt16LE(0x68f0,borderRead+8);
    assert.equal(prepare(borderWrong).sites.has(R+borderRead+12),false);
    assert.deepEqual(a.plans[0].mapRanges.get(R+rangeBase),arity.map((n,i)=>i|(n<<16)));
    assert.match(a.sites.get(R+range+118),/mapRange/);
    for(const edit of [x=>x.writeUInt16LE(0xd3d4,range+122),x=>{x[rangeBase+2]=arity[0]+1;},
        x=>x.writeUInt32LE(stageSlot+4,rangePool+4),x=>x.writeUInt16LE(0x7900,range+62)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).plans[0].mapRanges.size,0);
    }
    assert.match(a.sites.get(R+route+28),/routePair.*true/);
    for(const edit of [x=>x.writeUInt16LE(0xd9d3,route+96),
        x=>x.writeUInt32LE(stageSlot+4,routePool),x=>x.writeUInt16LE(arity.length,routeBase+routeStride),
        x=>x.writeUInt16LE(12,routeBase+2)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).plans[0].routePairs.has(R+routeBase),false);
    }
    assert.match(a.sites.get(R+pred+16),/NativeWorldLayout.predicate/);
    for(const edit of [
        x=>x.writeUInt16LE(0x3608,pred+66),x=>x.writeUInt16LE(0x2007,launcher+2),
        x=>x.writeUInt32LE(R+predFrom+2,predFrom+4),x=>x.writeUInt16LE(0x1100,predFrom)
    ]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).plans[0].predicates.size,0);
    }

    assert.match(a.sites.get(R+scriptPick+52),/trigger.*R\[2\]\+3/);
    assert.equal(a.plans[0].positions.get(R+posTable+8).rows.length,arity.length);
    assert.match(a.sites.get(R+positionReader+44),/position.*R\[5\],4/);
    for(const edit of [x=>x.writeUInt16LE(4,posTable+10),x=>x.writeUInt16LE(1,posTable+14),
        x=>x.writeUInt16LE(0x2801,getPosition+6),x=>x.writeUInt16LE(0x8080,coordWriter+16)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).plans[0].positions.size,0);
    }
    assert.equal(a.plans[0].grids.get(R+matrix).runs.length,12);
    assert.deepEqual(a.plans[0].grids.get(R+matrix).rows,[0,2,4,6,8,10,12]);
    assert.match(a.sites.get(R+canvasInit+64),/geometry.*0,true/);
    assert.match(a.copies.get(R+swi+4)[0],/gridRow0/);
    for(const edit of [x=>x.writeUInt32LE(0x01001401,canvasPool+8),x=>x.writeUInt16LE(0xd1f4,copyGrid+70),
        x=>x.writeUInt32LE(0x02002304,callPool),x=>x.writeUInt32LE(geomState+4,copyPool)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).plans[0].grids.size,0);
    }
    for(const m of [x=>x.writeUInt8(2,labels+5),x=>x.writeUInt32LE(0x02000000,labels+1),
        x=>x.writeUInt16LE(0x3204,scriptPick+32)]){
        const bad=Buffer.from(b);m(bad);assert.equal(prepare(bad).plans[0].triggers.size,0);
    }
    assert.equal(a.plans[0].sets.size,2);
    assert.deepEqual(a.plans[0].sets.get(R+second),{attr:R+secondaryAttr,tiles:R+secondTiles,animate:secondary?R+animRoot+1:0,graphics:R+0x1f00,colors:R+0x1f20,compressed:1,kind:1,values:[0x21e040,0x21e041]});
    assert.deepEqual(a.tileSources,[{heap:cheap,source:R+0x1f00}]);
    assert.deepEqual(a.paletteSources,[{helper:R+pupload,source:R+0x1f20+(secondary?224:2),bytes:secondary?192:222}]);
    assert.match(a.sites.get(R+pload+88),/tilesetPalette.*true/);
    for(const edit of [x=>x.writeUInt16LE(0x30df,pload+90),x=>x.writeUInt32LE(0x02002304,pcaller+16),
        x=>x.writeUInt16LE(0x0422,pupload+12)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).paletteSources.length,0);
    }
    assert.match(a.sites.get(R+tw+2),new RegExp("tileset.*"+secondary));
    {
        const original=Buffer.from(b),paired=Buffer.from(b),paint=0x7080,maker=0x7100;
        seq(paint,[0xb530,0x1c05,0x2d00,0xd00c,0x6928,0x24a0,0x00a4,0x1c21,0x2200]);
        call(paint+18,cload);seq(paint+22,[0x6968,0x21c0,0x0049,0x1c22]);call(paint+30,cload);
        seq(paint+34,[0xbc30,0xbc01,0x4700]);h(maker,0xb510);call(maker+2,cload);
        lit(maker+6,4,maker+32,0x02002300);h(maker+8,0x6820);call(maker+10,paint);
        h(maker+14,0x6820);call(maker+16,plink);
        const generated=prepare(b);
        b.copy(paired);
        assert.match(generated.sites.get(R+paint+8),/R\[5\],false/);
        assert.match(generated.sites.get(R+paint+22),/R\[5\],true/);
        for(const [at,op] of [[paint+4,0x2800],[paint+22,0x6928],[paint+30,0x4600],[maker+8,0x6800],[maker+14,0x6800]]){
            h(at,op);assert.equal(prepare(b).sites.has(R+paint+8),false);paired.copy(b);
        }
        original.copy(b);
    }
    assert.equal(a.plans[0].metatileCells.get(R+primaryTiles).length,8*limit);
    assert.equal(a.plans[0].metatileCells.get(R+secondTiles).length,16);
    assert.match(a.sites.get(R+raster+0x106),/metatileCell.*14/);
    for(const edit of [x=>x.writeUInt16LE(0x1c04,raster+2),x=>x.writeUInt16LE(0x8941,raster+0x7c),
        x=>x.writeUInt32LE((-limit-1)>>>0,gpool2+4)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).plans[0].metatileCells.size,0);
    }
    assert.match(a.sites.get(R+cload+44),/tilesetGraphics.*true/);
    assert.match(a.sites.get(R+aw+28),/tilesetAnimation/);
    assert.deepEqual(a.targetsBySite.get(R+aw+28),new Set([R+animRoot+1]));
    for(const edit of [x=>x.writeUInt16LE(0x4708,th),x=>x.writeUInt32LE(timer+6,ap+4),x=>x.writeUInt16LE(0x6940,aw+28)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).targetsBySite.size,0);
    }
    for(const edit of [x=>x.writeUInt16LE(0xdf12,cswi),x=>x.writeUInt16LE(0x68d9,cload+44),
        x=>x.writeUInt32LE(0x02002304,caller+16),x=>x.writeUInt16LE(0x7008,cheap+8)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(prepare(bad).tileSources.length,0);
    }
    assert.match(a.sites.get(R+meta+68),/tileAttribute.*true/);
    for(const m of [x=>x.writeUInt32LE(R+secondaryAttr+4,second+20),x=>x.writeUInt32LE(1,second),
        x=>x.writeUInt32LE(4,mp+8),x=>x.writeUInt32LE(0x02002304,metaCaller+16)]){
        const bad=Buffer.from(b);m(bad);assert.equal(prepare(bad).plans[0].sets.size,0);
    }
    if(out){
        const d=`${out}/world-${arity.length}`;fs.mkdirSync(d);
        emit(d,a.plans);
        fs.writeFileSync(`${d}/expected.txt`,[R+table,R+rows,R+headers,n,arity[0],R+vector,R+layout,R+matrix,
            R+events,R+labels,R+0x733,R+keys,R+posTable+8,canvas,R+primary,R+second,R+primaryAttr,R+secondaryAttr,R+predFrom,predN,R+0x2440,R+routeBase,routeSize,arity.length,routeStride,R+rangeBase,...arity,(secondary?R+second:R+primary),R+animRoot+1,R+sectionBase,secN,R+secGraphics,R+pair,pairCount,R+warp,wx,wy,R+objectBase,R+bg,R+co,R+cd,R+cr,R+rectangle+65,geomState].join(" ")+"\n");
    }
    assert.match(a.sites.get(R+afterGet+6),/fieldByte.*R\[2\]\+23/);
    assert.match(a.sites.get(R+afterGet+8),/fieldHalf.*R\[2\]\+18/);
    assert.match(a.sites.get(R+afterGet+10),/field0.*R\[2\]\+12/);
    assert.match(a.sites.get(R+wrapped+6),/fieldByte.*R\[4\]\+20/);
    assert.match(a.sites.get(R+wrapped+8),/fieldByte.*R\[4\]\+23/);
    for(const edit of [x=>x.writeUInt16LE(0xd005,wrapper+16),
        x=>x.writeUInt16LE(0x4700,wrapper+30+(arity.length===2?-2:0)),
        x=>x.writeUInt16LE(0xbc01,wrapper+(arity.length===2?26:28))]){
        const bad=Buffer.from(b);edit(bad);
        assert.equal(prepare(bad).sites.has(R+wrapped+6),false);
    }
    assert.match(a.sites.get(R+eventFlow+10),/warp0.*R\[0\]\+2,2/);
    assert.match(a.sites.get(R+eventFlow+24),/coordEvent0.*R\[2\]\+0,4/);
    assert.match(a.sites.get(R+eventFlow+38),/background0.*R\[2\]\+8,4/);
    const overwritten=Buffer.from(b);overwritten.writeUInt16LE(0x2200,eventFlow+22);
    assert.equal(prepare(overwritten).sites.has(R+eventFlow+24),false);
    const truncated=Buffer.from(b);truncated.writeUInt16LE(0x2200,afterGet+4);
    assert.equal(prepare(truncated).sites.has(R+afterGet+6),false);
    for(const m of [x=>x.writeUInt32LE(R+headers+32,rows+4),
        x=>x.writeUInt32LE(0,layout+4),x=>x.writeUInt32LE(R+rows,table+4),
        x=>x.writeUInt16LE(0xc84d,reader+32),x=>x.writeUInt32LE(0x06000000,rpool)]){
        const fail=Buffer.from(b);m(fail);assert.equal(prepare(fail).plans.length,0);
    }
}
console.log("PASS relocated world groups, all header record widths and bounded layouts");
