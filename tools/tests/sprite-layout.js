"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../sprite-layout");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,entry,f,builder,tpl] of [[0,0x240,0x320,0x570,0xa00],[1,0x278,0x370,0x680,0xb40]]){
    const b=Buffer.alloc(0x6500),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const branch=(p,d)=>h(p,0xe000|(((d-p-4)>>1)&2047));
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const dest=0x02003000+id*0x4000,pool=builder+0x18c,cb=tpl+0x70,anim=tpl+0x30,affine=tpl+0x38,oam=tpl+0x20;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);
    const normalization=id?[0x0409,0x1409,0x0052,0x0852]:[];
    lit(entry,0,entry+0x30,ROM+tpl);
    seq(entry+2,[0x2128+id,0x2214+id,0x2300,...normalization,0,0,0x2776,0xe7fe]);
    bl(entry+8+2*normalization.length,f);
    seq(f,[0xb5f0,0xb081,0x1c07,0x061b,0x0e1c,0x2300,0,0x4684,0x040d,0x0416,0x0118,0x18c0,
        0x0080,0x4460,0x303e,0x7800,0x07c0,0x2800,0xd10c,0x9400,0x1c18,0x1c39,0x142a,0x1433,0,0,
        0xb001,0xbcf0,0xbc02,0x4708]);
    lit(f+12,0,f+0x70,dest);bl(f+0x30,builder);
    seq(builder,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x4688,0x1c15,0x1c1e,0x9c08,0]);
    lit(builder+18,7,pool,dest);branch(builder+20,builder+0x5e);
    seq(builder+0x5e,[0x4641,0x6848,0x6841,0x6800,0x6038,0x6079,0x4641,0x6888,0x60b8,0x6908,
        0x6138,0x6179,0x6948,0x61f8,0x843d,0x847e,0]);
    branch(builder+0x7e,builder+0xfc);
    seq(builder+0x90,[0x4640,0x8801,0x4c00,0x0c20,0x4281,0xd12f,0x4641,0x68c8,0x60f8,0x8880]);
    seq(builder+0xfc,[0x4641,0x8808,0,0,0x1c39,0x3140,0x8008,0]);
    bl(builder+0x100,builder+0x170);branch(builder+0x10a,builder+0x124);
    seq(builder+0x124,[0x4640,0x8841,0,0x4281,0xd009,0x4641,0x8848,0,0]);
    lit(builder+0x128,0,pool+4,65535);
    bl(builder+0x132,builder+0x170);
    seq(builder+0x136,[0x1c39,0x3142,0x8008,0x69fb,0,0,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc02,0x4708]);
    bl(builder+0x13e,builder+0x174);
    seq(builder+0x170,[0x4770,0,0x4718]);
    seq(cb,[0xb410,0x2050+id,0xbc10,0x4770]);
    const words=[3+id+((7+id)<<16),ROM+oam,ROM+anim,0,ROM+affine,ROM+cb+1],
        a=0x41310040+id,q=0x20c08211+id;
    words.forEach((v,i)=>w(tpl+4*i,v));w(oam,a);w(oam+4,q);
    w(anim,ROM+tpl+0x40);w(affine,ROM+tpl+0x44);w(tpl+0x40,65535);w(tpl+0x44,32767);
    const app=api.prepare(b);
    assert.equal(app.plans.length,1);assert.equal(app.sites.size,11);
    const saved=Buffer.from(b),r=4+id*2, savedPool=entry+0x30;
    const s=(p,v)=>saved.writeUInt16LE(v,p);
    s(entry,0xb500|(1<<r));s(entry+2,0x4800|(r<<8)|((savedPool-((entry+6)&~3))/4));
    s(entry+4,0x1c00|(r<<3));s(entry+6,0x2106);s(entry+8,0x2224);s(entry+10,0x2302);
    const delta=f-entry-16;
    s(entry+12,0xf000|((delta>>12)&2047));s(entry+14,0xf800|((delta>>1)&2047));
    s(entry+16,0xe7fe);
    assert.equal(api.prepare(saved).plans[0]?.rows.get(ROM+tpl)?.oam,ROM+oam);
    for(const edit of [
        x=>x.writeUInt16LE(0xb500,entry),x=>x.writeUInt16LE(0x1c00,entry+4),
        x=>x.writeUInt16LE(0x2007,entry+6),x=>x.writeUInt16LE(0xd000,entry+8),
        x=>x.writeUInt16LE(0xf800|(((delta+2)>>1)&2047),entry+14),
        x=>x.writeUInt32LE(0x04000000,tpl+4),
    ]){
        const other=Buffer.from(saved);edit(other);
        assert.ok(!api.prepare(other).plans.some(p=>p.rows.has(ROM+tpl)));
    }
    for(const m of [
        x=>x.writeUInt32LE(ROM+tpl+1,entry+0x30),x=>x.writeUInt16LE(0x68c8,builder+0x60),
        x=>x.writeUInt32LE(0x04000000,tpl+4),x=>x.writeUInt32LE(0x080000d0,tpl+12),
        x=>x.writeUInt32LE(ROM+tpl,anim),x=>x.writeUInt16LE(0x4700,cb),
        x=>x.writeUInt16LE(0xc000,oam),x=>x.writeUInt32LE(0x0203ffc0,f+0x70)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(api.prepare(bad).plans.length,0);}
    if(id)for(const op of [0x2000,0xd000,0x4687,0x6810]){
        const bad=Buffer.from(b);bad.writeUInt16LE(op,entry+10);
        assert.equal(api.prepare(bad).plans.length,0);
    }
    const count=4+4*id,bank=0x2980+id*0x70,taskBase=bank-count*4,
        effectA=0x2700+id*0x70,effectB=effectA+0x80,gateA=effectA+34,gateB=effectB+40;
    for(const fx of [effectA,effectB])seq(fx,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0]);
    seq(gateA-8,[0x9c00,0x0060,0x1900,0x00c0]);lit(gateA,4,(gateA+28)&~3,ROM+bank);
    h(gateA+2,0x1900);bl(gateA+4,f);
    seq(gateB-12,[0x469a,0x4641,0x0048,0x4440,0x00c0,0x9004]);lit(gateB,0,(gateB+28)&~3,ROM+bank);
    seq(gateB+2,[0x9a04,0x1810,0x9900,0x9a01,0x9b03]);bl(gateB+12,f);
    for(let i=0;i<count;i++){
        w(taskBase+4*i,ROM+(i%2?effectA:effectB)+1);
        words.forEach((v,j)=>w(bank+24*i+4*j,j===0?v+i*65537:v));
    }
    const fadeBank=bank+count*24,fadeData=Array.from({length:count},(_,i)=>3000+100*i);
    seq(fadeBank,fadeData);
    const task=new Map([[ROM+0xa0,{base:ROM+taskBase,
        targets:Array.from({length:count},(_,i)=>ROM+(i%2?effectA:effectB)+1)}]]);
    const fadePlans=[{base:ROM+fadeBank,data:fadeData}];
    const owned=(rom,ts=task,pals=fadePlans)=>[...api.prepare(rom,ts,pals).plans[0].rows.keys()].filter(x=>x>=ROM+bank);
    assert.deepEqual(owned(b),Array.from({length:count},(_,i)=>ROM+bank+24*i));
    assert.equal(owned(b,task,[{base:ROM+fadeBank+2,data:fadeData}]).length,0);
    assert.equal(owned(b,task,[{base:ROM+fadeBank,data:fadeData.slice(1)}]).length,0);
    assert.equal(owned(b,new Map()).length,0);
    for(const change of [x=>x.writeUInt16LE(0x0080,gateA-8),x=>x.writeUInt16LE(0x9905,gateB+6),
        x=>x.writeUInt16LE(0x4770,effectB)]){
        const faulty=Buffer.from(b);change(faulty);assert.equal(owned(faulty).length,0);
    }
    const selectorBase=taskBase-count,anims=selectorBase-16,assign=0x2ce0+id*0x20,
        aUse=effectA+72,bUse=effectB+76,selectorVals=Array.from({length:count},(_,i)=>(i+id)&3);
    for(let i=0;i<4;i++)w(anims+i*4,ROM+anims-4*(4-i));
    selectorVals.forEach((v,i)=>b[selectorBase+i]=v);
    for(let i=0;i<count;i++)w(bank+24*i+8,ROM+anims);
    seq(assign,[0x1c02,0x322a,0x7011,0x303f,0x7801,0x2204,0x4311,0x2211,0x4252,0x4011,0x7001,0x4770]);
    lit(aUse,0,(aUse+24)&~3,ROM+selectorBase);
    seq(aUse+2,[0x9900,0x1808,0x7801,0x1c38]);bl(aUse+10,assign);
    lit(bUse,id,(bUse+32)&~3,ROM+selectorBase);
    seq(bUse+2,id?[0x1840,0x4682]:[0x1809,0x468a]);
    seq(bUse+12,[0x4653,0x7819,0x1c28]);bl(bUse+18,assign);
    const findSelectors=rom=>api.prepare(rom,task,fadePlans);
    const lowering=findSelectors(b);
    assert.deepEqual(lowering.effectSelectors,[{base:ROM+selectorBase,selectors:selectorVals}]);
    assert.match(lowering.sites.get(ROM+aUse+6),/effectSelector0\(g,R\[0\]/);
    assert.match(lowering.sites.get(ROM+bUse+14),/effectSelector0\(g,R\[3\]/);
    for(const change of [x=>x.writeUInt8(4,selectorBase),x=>x.writeUInt16LE(0x4682,bUse+8),
        x=>x.writeUInt16LE(0x4770,assign+4),x=>x.writeUInt32LE(ROM+anims,anims+4)]){
        const bad=Buffer.from(b);change(bad);assert.equal(findSelectors(bad).effectSelectors.length,0);
    }
    const runner=0xd00+0x140*id,put=runner+0x100,next=runner+0x200,thunk=runner+0x80;
    seq(runner,[0xb5f0,0x2600,0x2701,0x0130,0x1980,0x0080]);
    lit(runner+12,1,runner+76,dest);
    seq(runner+14,[0x1844,0x1c25,0x353e,0x7829,0x1c38,0x4008,0x2800,0xd00b,0x69e1,0x1c20]);
    bl(runner+34,thunk);
    seq(runner+54,[0x1c70,0x0600,0x0e06,0x2e3f,0xd9e2,0xbcf0,0xbc01,0x4700]);h(thunk,0x4708);
    seq(put,[0x0600,0x0e00,0x0104,0x1824,0x00a4]);
    lit(put+10,5,put+40,dest);seq(put+12,[0x1967,0x1c38,0x2101]);bl(put+18,thunk);
    seq(put+22,[0x351c,0x1964]);lit(put+26,0,put+44,ROM+next+1);h(put+28,0x6020);
    seq(next,[0xb500,0x2796+id,0xbd00]);
    assert.deepEqual([...api.registeredCallbacks(b)],[ROM+next+1]);
    for(const change of [
        x=>x.writeUInt32LE(dest+68,put+40),x=>x.writeUInt16LE(0x3518,put+22),x=>x.writeUInt16LE(0x2e3e,runner+60)
    ]){const altered=Buffer.from(b);change(altered);assert.equal(api.registeredCallbacks(altered).size,0);}
    const guarded=put+0x60,guardedTarget=next+0x20;
    bl(guarded,thunk);
    seq(guarded+4,[0x0600,0x0e01,0x1c0c,0x2940,0xd00c]);
    lit(guarded+14,3,guarded+48,dest);
    seq(guarded+16,[0x0108,0x1840,0x0080,0x1c19,0x311c,0x1841]);
    lit(guarded+28,2,guarded+52,ROM+guardedTarget+1);h(guarded+30,0x600a);
    seq(guarded+32,[0x18c0,0x2187,0x0089,0x8601,0x1c20]);
    seq(guardedTarget,[0xb500,0x279b+id,0xbd00]);
    assert.deepEqual([...api.registeredCallbacks(b)],[ROM+next+1,ROM+guardedTarget+1]);
    const noGuard=Buffer.from(b);noGuard.writeUInt16LE(0x2941,guarded+10);
    assert.equal(api.registeredCallbacks(noGuard).has(ROM+guardedTarget+1),false);
    const extended=put+0xa0,extendedTarget=next+0x40;
    bl(extended,thunk);
    seq(extended+4,[0x0600,0x0e01,0x2940,0xd029]);
    lit(extended+12,0,extended+84,dest);
    seq(extended+14,[0x4684,0x0108,0x1840,0x0086,0x4661,0x1872]);
    seq(extended+62,[0x8710,0x4669,0x8b09,0x8751,0x4660,0x301c,0x1830]);
    lit(extended+76,1,extended+88,ROM+extendedTarget+1);
    seq(extended+78,[0x6001,0x2001,0xe006]);seq(extendedTarget,[0xb500,0x27af+id,0xbd00]);
    assert.deepEqual([...api.registeredCallbacks(b)],[ROM+next+1,ROM+guardedTarget+1,ROM+extendedTarget+1]);
    const wrongStride=Buffer.from(b);wrongStride.writeUInt16LE(0x00c6,extended+20);
    assert.equal(api.registeredCallbacks(wrongStride).has(ROM+extendedTarget+1),false);
    const supply=0x2000+id*0x40,wrapper=0x2200,lookup=0x2280,consumer=0x2400,
        list=0x2700+id*0x80,palette=0x2800+id*0x30,image0=0x2900,image1=0x2980,fields=consumer+0x70,
        dim=0x2a00,loop=0x2b00;
    lit(supply,0,supply+24,0x10+4*id);h(supply+2,0x4468);
    lit(supply+4,1,supply+28,ROM+list);bl(supply+6,wrapper);
    seq(wrapper,[0xb5f0,0xaf03,0xb091,0x0004,0x3020]);bl(wrapper+10,lookup);
    seq(lookup,[0xb5f0,0xaf03,0xb097,0,0x910b,0x434a,0x0c11,0x4051]);
    seq(lookup+0x50,[0xa811,0x9d08,0x0029,0x9a0b]);bl(lookup+0x58,consumer);
    seq(consumer,[0xb5f0,0xaf03,0xb097,0x9006,0x9204,0x6812]);
    for(const [i,v] of [0x9e3779b9,0x7feb352d,0x846ca68b].entries()){
        lit(lookup+6+[0,10,18][i],2,lookup+0xa0+4*i,v);
        lit(consumer+12+[0,10,18][i],0,consumer+0xc0+4*i,v);
    }
    seq(fields,[0x9b04,0x7b18,0x9010,0x0080,0,0x580a,0x685e,0x689c,0,0x2108,0x0028]);
    lit(fields+8,1,consumer+0xec,ROM+dim);bl(fields+22,wrapper);w(dim,32);w(dim+4,128);
    [ROM+palette,ROM+image0,32,0,ROM+palette,ROM+image1,128,1].forEach((v,i)=>w(list+4*i,v));
    for(let j=0;j<16;j++)h(palette+2*j,(j*337+id*19)&32767);
    for(let j=0;j<128;j++)b[image1+j]=(j*7+id*53)&255;
    for(let j=0;j<32;j++)b[image0+j]=(j*9+id*17)&255;
    const a32=[0xe92d07f0,0xe2522020,0xa8b107f8,0xa8a007f8,0xcafffffb,0xe8bd07f0,0x12fff1e];
    a32.forEach((v,i)=>w(loop+4*i,v));
    const indexed=api.prepareIndexedDescriptors(b);
    assert.equal(indexed.rows.size,2);assert.equal(indexed.sites.size,5);assert.equal(indexed.assets.size,3);
    assert.equal(api.indexedCopyLoop(b,{source:ROM+loop,bytes:28},8),true);
    for(const mutation of [x=>x.writeUInt16LE(0x4008,lookup+14),x=>x.writeUInt32LE(64,list+24),
        x=>x.writeUInt16LE(0x8000,palette+6),x=>x.writeUInt32LE(ROM+list,list+20)]){
        const altered=Buffer.from(b);mutation(altered);assert.equal(api.prepareIndexedDescriptors(altered).rows.size,0);
    }
    const badSize=Buffer.from(b);badSize.writeUInt32LE(96,dim+4);
    assert.equal(api.prepareIndexedDescriptors(badSize).sites.size,1);
    const alteredStore=Buffer.from(b);alteredStore.writeUInt32LE(0xa8a007f0,loop+12);
    assert.equal(api.indexedCopyLoop(alteredStore,{source:ROM+loop,bytes:28},8),false);
    const triple=0x2c00,table=0x2e00;
    lit(triple,0,triple+0x80,ROM+table);seq(triple+2,[0x4680,0x2110,0x2211,0x2302]);bl(triple+10,f);
    seq(triple+0x20,[0x4640,0x3018,0x2110,0x2209,0x2303]);bl(triple+0x2a,f);
    seq(triple+0x40,[0x2030,0x4480,0x4640,0x2118,0x220d,0x2301]);bl(triple+0x4c,f);
    for(let i=0;i<3;i++)words.forEach((v,j)=>w(table+24*i+4*j,j===0?v+i:v));
    const complete=api.prepare(b);
    assert.equal(complete.plans[0].rows.size,4);
    const badThird=Buffer.from(b);badThird.writeUInt16LE(0x2034,triple+0x40);
    assert.equal(api.prepare(badThird).plans[0].rows.size,2);
    const keyLoop=0x2f00,nameList=0x3140,text=0x3100,cmp=keyLoop+20,n=4,suffix=cmp+6*n+8;
    lit(keyLoop-4,0,keyLoop+0x80,ROM+nameList);h(keyLoop-2,0xe005);
    seq(keyLoop,[0x3014,0x1c76,0x2e02,0xd101]);bl(keyLoop+8,wrapper);
    seq(keyLoop+12,[0x6842,0x2a04,0xd1f6,0x6805]);
    for(let i=0;i<n;i++){
        const at=cmp+6*i;seq(at,[0x782a+(i<<6),0x2a00|("Test".charCodeAt(i)),0xd100|(((keyLoop-at-8)/2)&255)]);
    }
    lit(suffix,0,keyLoop+0x80,ROM+nameList);
    seq(suffix+2,[0x1980,0x68c1,0x2900,0xd101]);bl(suffix+10,wrapper);
    seq(suffix+14,[0x001d,0x3008,0x6801]);
    b.write("TestCase",text,"ascii");
    [ROM+text,4,ROM+list,2,0,ROM+text+4,4,ROM+list+16,1,0].forEach((v,i)=>w(nameList+4*i,v));
    const names=api.prepareIndexedDescriptors(b);
    assert.equal(names.names.size,2);assert.equal(names.sites.size,13);
    const badName=Buffer.from(b);badName.writeUInt32LE(3,nameList+12);
    assert.equal(api.prepareIndexedDescriptors(badName).names.size,0);
    const badGuard=Buffer.from(b);badGuard.writeUInt16LE(0xd200,cmp+4);
    assert.equal(api.prepareIndexedDescriptors(badGuard).names.size,0);
    b.write("test",text+4,"ascii");
    const clone=0x6200+id*0x100,end=clone+20+6*n;
    lit(clone-4,0,clone+0x80,ROM+nameList);h(clone-2,0xe005);
    seq(clone,[0x3014,0x1c6d,0x2d02,0xd101]);bl(clone+8,wrapper);
    seq(clone+12,[0x6841,0x2904,0xd1f6,0x6801]);
    for(let i=0;i<n;i++){
        const at=clone+20+6*i,reg=i+1===n?1:2;
        seq(at,[0x7808|(i<<6)|reg,0x2800|(reg<<8)|"test".charCodeAt(i),0xd100|(((clone-at-8)/2)&255)]);
    }
    seq(end,[0x9863,0x4345]);lit(end+4,0,clone+0x80,ROM+nameList);
    seq(end+6,[0x1940,0x68c2,0x9d62,0x69e9,0x428a,0xd801]);bl(end+18,wrapper);
    seq(end+22,[0x3008,0x0109,0x6800,0x1841,0x9847]);bl(end+32,consumer);
    const alternate=api.prepareIndexedDescriptors(b);
    assert.equal(alternate.sites.size,21);assert.equal(alternate.names.size,2);
    assert.equal(alternate.sites.get(ROM+clone+12),"R[1]=NativeSpriteLayout.indexedNameField(g,R[0]+0,4);");
    assert.equal(alternate.sites.get(ROM+end-6),"R[1]=NativeSpriteLayout.indexedNameByte(g,R[1],3);");
    for(const [off,value] of [[clone+4,0x2d03],[clone+28,0x2a45],[clone+20,0x7809],
            [end+16,0xd901],[end+24,0x00c9],[end+26,0x6801]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(value,off);
        assert.equal(api.prepareIndexedDescriptors(bad).sites.size,13);
    }
    const directory=dir+"/directory-"+id;
    fs.mkdirSync(directory,{recursive:true});api.emit(directory,[],alternate);
    const build=(name,lengthAt,nameAt,bytes,len,dst)=>{
        const out=["static int "+name+"(Game g,String key){int[] R=g.R;",
            "for(int row=0;row<2;row++){R[0]="+(ROM+nameList)+"+20*row;",
            alternate.sites.get(ROM+lengthAt),"if(R["+len+"]!=key.length())continue;",
            alternate.sites.get(ROM+nameAt)];
        for(let i=0;i<n;i++)out.push(alternate.sites.get(ROM+bytes+6*i),
            "if(R["+dst(i)+"]!=key.charAt("+i+"))continue;");
        return out.concat("return row;}return -1;}").join("\n");
    };
    fs.writeFileSync(directory+"/QueryProbe.java",[
        "package com.gba2apk.game;",
        'final class Game { int[] R=new int[16]; int fallback; int last; int rb(int a){last=a;fallback++;if(a>=0x08000000)throw new IllegalStateException("ROM absent");return 55;} int rw(int a){return rb(a);} }',
        "public final class QueryProbe {",
        build("legacy",keyLoop+12,keyLoop+18,cmp,2,()=>2),
        build("alternate",clone+12,clone+18,clone+20,1,i=>i+1===n?1:2),
        'static void deny(Runnable fn){try{fn.run();throw new AssertionError("ROM access unexpectedly admitted");}catch(IllegalStateException e){if(!e.getMessage().equals("ROM absent"))throw e;}}',
        "public static void main(String[] ignored){Game g=new Game();",
        'if(legacy(g,"Test")!=0||alternate(g,"test")!=1||legacy(g,"tEst")!=-1||alternate(g,"TEST")!=-1||g.fallback!=0)throw new AssertionError("counted case-sensitive directory");',
        "int table="+(ROM+nameList)+",first="+(ROM+text)+",last=first+4; ",
        "if(NativeSpriteLayout.indexedNameField(g,table,8)!="+(ROM+list)+"||NativeSpriteLayout.indexedNameField(g,table+20,12)!=1)throw new AssertionError();",
        "deny(()->NativeSpriteLayout.indexedNameByte(g,first,4)); if(g.last!=last)throw new AssertionError();",
        "deny(()->NativeSpriteLayout.indexedNameByte(g,last,-1)); deny(()->NativeSpriteLayout.indexedNameByte(g,first+1,0));",
        "deny(()->NativeSpriteLayout.indexedNameField(g,table+4,0)); deny(()->NativeSpriteLayout.indexedNameField(g,table+40,4));",
        "deny(()->NativeSpriteLayout.indexedNameField(g,table,16)); deny(()->g.rb(first));",
        "if(NativeSpriteLayout.indexedNameByte(g,0x02000000,4)!=55||g.last!=0x02000004||g.fallback!=8)throw new AssertionError();",
        'System.out.println("PASS both counted query variants, exact case, 7 denied raw/overbound operations and ordinary RAM fallback");}}'
    ].join("\n"));
    const bReg=0x3220,write=bReg+70,leaf=0x32a0;
    lit(bReg,6,bReg+116,dest);seq(bReg+2,[0x0139,0x19c9,0x0089,0x1989]);
    seq(write-36,[0x0600,0x0e07,0x0139,0x19c9,0x0089,0x198a]);
    seq(write-12,[0x221c,0x1992,0x4692,0x4451]);lit(write-4,3,bReg+120,ROM+leaf+1);
    seq(write-2,[0x4699,0x600b]);
    lit(leaf,3,leaf+24,dest);
    seq(leaf+2,[0x212e,0x5e42,0x0111,0x1889,0x0089,0x18c9,0x312b,0x7809,0x84c1,0x4770]);
    assert.equal(api.registeredCallbacks(b).has(ROM+leaf+1),true);
    const wrongArena=Buffer.from(b);wrongArena.writeUInt32LE(dest+68,leaf+24);
    assert.equal(api.registeredCallbacks(wrongArena).has(ROM+leaf+1),false);
    const create=0x3440+id*0x100,donor=create+64,shadow=0x02020100+id*0x48;
    seq(create,[0x2c03,0xd900,0x2400,0,0,0x0060,0x1900,0x00c0,0x1c19,0x1880,
        0xc854,0xc154,0xc854,0xc154,0x805d,0,0x6098,0x4770]);
    lit(create+6,3,create+40,shadow);lit(create+8,2,create+44,ROM+donor);
    const shadowAnim=create+56;
    lit(create+30,0,create+48,ROM+shadowAnim);w(shadowAnim,ROM+tpl+0x40);
    for(let n=0;n<4;n++)words.forEach((v,i)=>w(donor+24*n+4*i,i===0?v+n:v));
    const shadowMatch=x=>api.prepare(x).plans[0]?.shadowOam.get(shadow);
    assert.equal(shadowMatch(b)?.size,4);
    assert.equal(require("../sprite-animations").prepare(b,api.prepare(b).plans).pointers.get(ROM+shadowAnim),ROM+tpl+0x40);
    for(const [offset,value] of [[create+2,0xd901],[create+20,0xc814],[donor+20,0x0200]]){
        const faulty=Buffer.from(b);faulty.writeUInt16LE(value,offset);
        assert.equal(shadowMatch(faulty),undefined);
    }
    const walk=0x3700+id*0x80,walkTable=0x3820+id*0x60;
    seq(walk,[0x0060,0x1900,0x00c0,0,0x1840,0x2114,0x2218,0x2301]);lit(walk+6,1,walk+60,ROM+walkTable);
    bl(walk+16,f);seq(walk+20,[0x1c60,0x0600,0x0e04,0x2c01,0xd9f0]);
    for(let n=0;n<2;n++)words.forEach((v,i)=>w(walkTable+24*n+4*i,v));
    const reached=x=>api.prepare(x).plans[0]?.rows.has(ROM+walkTable+24);
    assert.equal(reached(b),true);
    const wrongBackEdge=Buffer.from(b);wrongBackEdge.writeUInt16LE(0xd9f1,walk+28);
    assert.equal(reached(wrongBackEdge),false);
    const high=0x3a00+0x50*id,highCb=0x3b40+0x14*id,store=high+28;
    seq(high,[0x0600,0x0e00,0,0x4698,0x0104,0x1824,0x00a4,0x18e1,0x85cd,0x2200]);
    lit(high+4,3,high+44,dest);
    seq(store-8,[0x201c,0x4480,0x4444,0,0x6020]);lit(store-2,0,high+48,ROM+highCb+1);
    seq(highCb,[0xb500,0x2740,0xbd00]);
    assert.equal(api.registeredCallbacks(b).has(ROM+highCb+1),true);
    for(const [at,value] of [[high+16,0x4688],[high+18,0x2400],[store-6,0x4481]]){
        const damaged=Buffer.from(b);damaged.writeUInt16LE(value,at);
        assert.equal(api.registeredCallbacks(damaged).has(ROM+highCb+1),false);
    }
    const f1=0x3ba0+id*4,f2=0x3be0+id*4,tail=highCb+48,src=4+id;
    seq(highCb,[0xb570,0x1c00|src,0x2800,0xd000|((tail-highCb-10)/2)]);
    bl(highCb+8,thunk);
    lit(highCb+12,1,(highCb+56)&~3,ROM+f1+1);h(highCb+14,0x61c1|(src<<3));
    seq(highCb+16,[0xbc70,0xbc01,0x4700]);
    seq(tail,[0x8010,0xbc70,0xbc01,0x4700]);
    seq(f1,[0xb510,0x1c04]);lit(f1+4,0,f1+20,ROM+f2+1);
    seq(f1+6,[0x61e0,0xbc10,0xbc01,0x4700]);
    seq(f2,[0xb500,0x2030,0xbd00]);
    const followups=x=>{const ts=api.registeredCallbacks(x);return [ts.has(ROM+f1+1),ts.has(ROM+f2+1)];};
    assert.deepEqual(followups(b),[true,true]);
    for(const edit of [x=>x.writeUInt16LE(0x1c08|src,highCb+2),
        x=>x.writeUInt16LE(0x6201|(src<<3),highCb+14),x=>x.writeUInt16LE(0x4708,tail+6),
        x=>x.writeUInt16LE(0x2101,highCb+12)]){
        const bad=Buffer.from(b);edit(bad);assert.deepEqual(followups(bad),[false,false]);
    }
    const wrongSecond=Buffer.from(b);wrongSecond.writeUInt16LE(0x61e8,f1+6);
    assert.deepEqual(followups(wrongSecond),[true,false]);
    const allocation=0x3600+id*0x38,afterAllocate=0x3690+id*0x20,allocPool=(allocation+64)&~3;
    seq(f+0x34,[0x0600,0x0e00,0xe008]);
    seq(f+0x40,[0x1c58,0x0600,0x0e03,0x2b3f,0xd9e4,0x2040,0xb001,0xbcf0,0xbc02,0x4708]);
    h(allocation,0xb5f0);bl(allocation+2,f);seq(allocation+6,[0x0600,0x0e00,0x4682,0x2840,0xd00d]);
    seq(allocation+16,[0x0104,0x4454,0x00a4,0]);lit(allocation+22,5,allocPool,dest);
    seq(allocation+24,[0x351c,0x1964]);lit(allocation+28,0,allocPool+4,ROM+afterAllocate+1);
    seq(allocation+30,[0x6020,0xbcf0,0xbc01,0x4700]);
    seq(allocation+40,[0x2000,0xbcf0,0xbc01,0x4700]);
    seq(afterAllocate,[0xb500,0x2771,0xbd00]);
    const allocated=(rom,roots=[ROM+allocation+1])=>api.registeredCallbacks(rom,api.prepare(rom).plans,roots).has(ROM+afterAllocate+1);
    assert.equal(allocated(b),true);
    assert.equal(allocated(b,[]),true);
    for(const edit of [x=>x.writeUInt16LE(0x010c,allocation+16),x=>x.writeUInt16LE(0x3518,allocation+24),
        x=>x.writeUInt16LE(0x1c00,f+0x34),x=>x.writeUInt32LE(dest+68,allocPool)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(allocated(bad),false);
    }
    const indirect=0x5600+id*0x20,holder=0x5700+id*0x40,setter=0x5900+id*0x80,
        installed=0x5b00+id*0x18,owner=5+id,ownMove=0x1c00|(owner<<3);
    seq(indirect,[ownMove,0,0,0x6980|(owner<<3),0x2100,0x2207,0x230b,0,0]);
    bl(indirect+2,holder);bl(indirect+14,setter);
    seq(holder,[0xb510,0x1c04,0,0x2100,0x2200,0x2309,0,0,0x0600,0x0e00,
        0x0101,0x1809,0x0089,0,0x1809,0x61a1,0xbc10,0xbc01,0x4700]);
    lit(holder+4,0,holder+40,ROM+tpl);bl(holder+12,f);lit(holder+26,0,holder+44,dest);
    seq(setter,[0xb570,0x464e,0x4645,0xb460,0x1c04,0x1c10,0x1c1d,0x0409,0x0400,
        0x042d,0x0c2d,0x0c0a,0x4691,0x1409,0x010a,0x2300,0x4698,0x85e2,0x0c06,0x1400,
        0x1a40,0x0100,0x1c29,0,0,0x8620,0x8665,0x86a6,0x4640,0x86e0,0x464a,0x8422,
        0x2064,0x8460,0,0x61e0,0xbc18,0x4698,0x46a1,0xbc70,0xbc01,0x4700]);
    bl(setter+46,thunk);lit(setter+68,0,setter+84,ROM+installed+1);
    seq(installed,[0xb510,0x2001,0xbc10,0xbc02,0x4708]);
    const installedByOwner=x=>api.registeredCallbacks(x,api.prepare(x).plans).has(ROM+installed+1);
    assert.equal(installedByOwner(b),true);
    for(const edit of [
        x=>x.writeUInt16LE(ownMove^8,indirect),
        x=>x.writeUInt16LE(0x69c0|(owner<<3),indirect+6),
        x=>x.writeUInt16LE(0x0088,holder+24),
        x=>x.writeUInt32LE(dest+68,holder+44),
        x=>x.writeUInt32LE(ROM+installed,setter+84),
        x=>x.writeUInt16LE(0x61a0,setter+70),
        x=>x.writeUInt16LE(0x1c0c,setter+8),
        x=>x.writeUInt16LE(0x1c00,f+0x34)
    ]){const bad=Buffer.from(b);edit(bad);assert.equal(installedByOwner(bad),false);}
    // Checked allocation keeps the row base in R0 and encodes +28
    // directly in STR. The returned byte may normalize into another register.
    const fieldAlloc=0x5d00+id*0x60,fieldTarget=0x5e00+id*0x20,result=1+id,
        ownerStore=0x6220+((id+1)<<6);
    seq(fieldAlloc,[0xb510,0x1c04,0,0,0x0600,0x0e00|result,0x2840|(result<<8),0xd00e,
        0x0100|(result<<3),0x1800|(result<<6),0x0080,0,0x1840,ownerStore,0,0x61c1,0xe007,
        0,0,0,0,0,0,0x2000,ownerStore,0xbc10,0xbc01,0x4700]);
    bl(fieldAlloc+4,f);lit(fieldAlloc+22,1,fieldAlloc+36,dest);
    lit(fieldAlloc+28,1,fieldAlloc+40,ROM+fieldTarget+1);
    seq(fieldTarget,[0xb510,0x2001,0xbc10,0xbc02,0x4708]);
    const installedAtField=x=>api.registeredCallbacks(x,api.prepare(x).plans).has(ROM+fieldTarget+1);
    assert.equal(installedAtField(b),true);
    for(const edit of [
        x=>x.writeUInt16LE(0x2841|(result<<8),fieldAlloc+12), // wrong sentinel
        x=>x.writeUInt16LE(0xd10e,fieldAlloc+14), // opposite branch
        x=>x.writeUInt16LE(0xd006,fieldAlloc+14), // guard path can rejoin at store
        x=>x.writeUInt16LE(0x4600,fieldAlloc+12), // compare no longer dominates
        x=>x.writeUInt16LE(0x00c0,fieldAlloc+20), // wrong stride
        x=>x.writeUInt16LE(0x6181,fieldAlloc+30), // wrong field
        x=>x.writeUInt32LE(dest+68,fieldAlloc+36), // wrong arena
        x=>x.writeUInt16LE(0x1c00,f+0x34) // unproved allocator
    ]){const bad=Buffer.from(b);edit(bad);assert.equal(installedAtField(bad),false);}
    const drop=0x3000+id*0xc,tiles=0x3030+id*8,palDrop=0x3060+id*8,
        freeTiles=0x3090+id*4,freePal=0x30c0+id*4;
    seq(drop,[0xb510,0x1c04,0,0,0x1c20,0,0,0x1c20,0,0,0x1c20,0,0,0xbc10,0xbc01,0x4700]);
    bl(drop+4,tiles);bl(drop+10,palDrop);bl(drop+16,thunk);bl(drop+22,thunk);
    seq(tiles,[0xb500,0x6942,0x8811,0,0x4281,0xd002,0x1c08,0,0,0xbc01,0x4700]);
    const voidTag=(tiles+30)&~3;lit(tiles+6,0,voidTag,65535);bl(tiles+14,freeTiles);
    seq(palDrop,[0xb500,0x6940,0x8840,0,0,0xbc01,0x4700]);bl(palDrop+6,freePal);
    seq(freeTiles,[0xb5f0,0x4647,0xb480,0x0400,0x0c00,0,0,0x0600,0x0e04,0x2cff]);bl(freeTiles+10,thunk);
    seq(freePal,[0xb500,0x0400,0x0c00,0,0,0x0600,0x0e01,0x29ff,0xd004]);bl(freePal+6,thunk);
    assert.equal(api.prepare(b).tagReads.size,2);
    for(const edit of [x=>x.writeUInt16LE(0x8841,tiles+4),x=>x.writeUInt32LE(0xfffe,voidTag),
        x=>x.writeUInt16LE(0x8844,palDrop+4),x=>x.writeUInt16LE(0x29fe,freePal+14),
        x=>x.writeUInt16LE(0x1c28,drop+8)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(api.prepare(bad).tagReads.size,0);
    }
    const compose=0x3ce0+id*0x38,choose=0x3de0+id*0x44,actorList=0x3ed0+id*0x40,
        registry=0x3f80+id*0x80,art=0x40b0,limit=3+id;
    seq(compose,[0xb5f0,0x1c0e,0x1c14,0x1c1f,0x0600,0x0e00]);bl(compose+12,choose);
    seq(compose+16,[0x1c05,0x8828,0x8020,0x8868,0x8060,0x6928,0x6060,0x69a8,0x60a0,
        0x69e8,0x60e0,0x6a28,0x6120]);seq(compose+78,[0x6968,0x6038]);
    seq(choose,[0xb500,0x0600,0x0e01,0x29ef,0xd906,0x1c08,0x3010,0x0600,0x0e00]);bl(choose+18,thunk);
    seq(choose+22,[0x1c01,0x2900|(limit-1),0xd900,0x2100|id,0,0x0089,0x1809,0x6808,0xbc02,0x4708]);
    lit(choose+30,0,(choose+48)&~3,ROM+actorList);
    for(let j=0;j<limit;j++){
        const at=registry+36*j;w(actorList+4*j,ROM+at);w(at,0x1100ffff+j*65536);h(at+6,128);
        h(at+8,16);h(at+10,32);
        [art,art+8,art+0x60,art+24,art+0x80].forEach((ref,k)=>w(at+16+4*k,ROM+ref));
    }
    w(art,0x40080000);w(art+4,0x1000);
    w(art+0x60,ROM+art+0x30);w(art+0x30,0x00020001);w(art+0x34,65535);
    w(art+24,ROM+art+0x100);w(art+28,32);w(art+32,ROM+art+0x120);w(art+36,32);
    seq(builder+0xa4,[0x0940,0x0600,0x0e00]);
    w(art+0x80,ROM+art+0x50);w(art+0x50,0x7fff);
    const actorReads=0x4cb0+id*0x38;
    bl(actorReads,choose);
    seq(actorReads+4,[0x1c07,0x88fb,0x7b7c,0x6879,0x693a,0x2100]);
    bl(actorReads+16,thunk);
    seq(actorReads+20,[0x887a,0x8802,0x2a00,0xd001,0x887c,0xe000,0x887d,0x2700,0xbc08,0x4718]);
    bl(actorReads+40,choose);
    h(actorReads+44,0x1c05);branch(actorReads+46,actorReads+286);
    seq(actorReads+286,[0x892b,0x692a,0x7854,0x8853,0x6851,0x6890,0x69eb,0x681a,0x8898,0x88d9,0x4770]);
    const stackField=0x5000+id*0x66,actorStub=0x4e80+id*0x2c,actorWrapper=0x4f10+id*0x36,
        sizeMask=(stackField+48)&~3;
    seq(stackField-24,[0x2000,0x9008,0x4649,0x7848]);
    bl(stackField-16,choose);
    seq(stackField-12,[0x1c07,0xaa08,0x4648,0xa902]);bl(stackField-4,actorStub);
    h(stackField,0x88fb);lit(stackField+2,2,sizeMask,0xffff0000);
    seq(stackField+4,[0xa909,0x6848,0x4010,0x4318,0x6048,0x9105,0x0424,0x1424,0x9400,
        0x042d,0x142d,0x9501,0x4648,0xa902,0x1c32,0x4643]);bl(stackField+36,builder);
    seq(actorStub,[0xb530,0x1c04,0x1c0d,0x1c13,0x7860,0x7a61,0x1c2a]);
    bl(actorStub+14,actorWrapper);seq(actorStub+18,[0xbc30,0xbc01,0x4700]);
    seq(actorWrapper,[0xb510,0x0400,0x0c00,0x0409,0x4c09,0x0b89,0x1909,0x6809]);bl(actorWrapper+16,compose);
    const adjacent=0x5410+id*0x40,adjacentPool=(adjacent+96)&~3,spriteCreate=0x5500+id*0x80,createCore=0x5660+id*0x50;
    seq(adjacent-12,[0x2000,0x9008,0x7970]);bl(adjacent-6,choose);
    seq(adjacent-2,[0x1c05,0x88ea]);lit(adjacent+2,1,adjacentPool,0xffff0000);
    seq(adjacent+4,[0xac06,0x6860,0x4008,0x4310,0x6060,0x7970,0x79b1,0xab08,0x466a]);bl(adjacent+22,actorWrapper);
    seq(adjacent+26,[0x9403,0x4668]);seq(adjacent+74,[0x4668,0x8044,0x2100,0x2200,0x2300]);bl(adjacent+84,spriteCreate);
    seq(spriteCreate,[0xb5f0,0xb081,0x1c07]);seq(spriteCreate+38,[0x9400,0x1c18,0x1c39,0x142a,0x1433]);
    bl(spriteCreate+48,createCore);seq(createCore,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x4688]);
    const forward=0x5900+id*0x80,inverse=forward+64,apply=inverse+68,ownership=0x5c00+id*0x80,
        classifier=0x5e00+id*0x80,pairs=0x6000+id*0x80,state=0x02003600+id*32;
    seq(forward,[0xb570,0x0600,0x0e05,0x0609,0x0e09,0x2200]);lit(forward+12,3,forward+40,ROM+pairs);
    seq(forward+14,[0x0048,0x1840,0x0044,0x1c5e,0x0050,0x1901,0x18c8,0x7800,0x42a8,0xd104,0x1988,0x7800,0xe007]);
    seq(forward+44,[0x1c50,0x0600,0x0e02,0x2a02,0xd9ef,0x2001,0xbc70,0xbc02,0x4708]);
    h(inverse,0xb570);lit(inverse+2,0,inverse+40,state);seq(inverse+4,[0x7805,0x2200]);
    lit(inverse+8,3,inverse+44,ROM+pairs);
    seq(inverse+10,[0x79c1,0x0048,0x1840,0x0044,0x1c5e,0x0050,0x1901,0x1988,0x7800,0x4028,0x2800,
        0xd006,0x18c8,0x7800,0xe009]);
    seq(inverse+48,[0x1c50,0x0600,0x0e02,0x2a02,0xd9ec,0x2000,0xbc70,0xbc02,0x4708]);
    seq(apply,[0xb530,0x1c0c,0x0600,0x0e00,0x0624,0x0e24]);
    lit(apply+12,5,apply+44,state);h(apply+14,0x79e9);bl(apply+16,forward);seq(apply+20,[0x0600,0x0e00,0x4320,0x7869,0x4308,0x7068]);
    lit(ownership,5,ownership+40,state);seq(ownership+2,[0x7168,0x7129]);lit(ownership+6,1,ownership+44,0x02003110);
    seq(ownership+8,[0x00c4,0x1824,0x00a4,0x1864,0x7960]);bl(ownership+18,classifier);
    seq(ownership+22,[0x71e8,0x7960,0x2120]);bl(ownership+28,apply);
    seq(classifier,[0xb500,0x0600,0x0e00,0x280b,0xdc03,0x2807,0xdb01,0x2001,0xe000,0x2000,0xbc02,0x4708]);
    const pairBytes=[id,1,id+2,4,id+4,16,id+9,1,id+10,4,id+11,16];
    b.set([...pairBytes,88,99],pairs);
    const avatars=api.prepareActors(b);
    assert.equal(avatars.records.size,limit);assert.equal(avatars.sites.size,26);
    assert.equal(avatars.frameSites.get(ROM+actorReads+300),"R[2]=NativeSpriteLayout.actorImage(g,R[3],false);");
    assert.equal(avatars.frameSites.get(ROM+actorReads+302),"R[0]=NativeSpriteLayout.actorImage(g,R[3],true);");
    assert.equal(avatars.frameSites.has(ROM+actorReads+304),false);
    assert.equal(avatars.sites.get(ROM+actorReads+290),"R[4]=NativeSpriteLayout.actorOamField(g,R[2],1,1);");
    assert.equal(avatars.sites.get(ROM+actorReads+292),"R[3]=NativeSpriteLayout.actorOamField(g,R[2],2,2);");
    assert.equal(avatars.sites.get(ROM+actorReads+294),"R[1]=NativeSpriteLayout.actorOamField(g,R[2],4,4);");
    assert.equal(avatars.sites.has(ROM+actorReads+296),false);
    assert.equal(avatars.sites.get(ROM+actorReads+286),"R[3]=NativeSpriteLayout.actorField(g,R[5],8,2);");
    assert.equal(avatars.stackImageTemplate,true);
    for(const [pc,field] of [[forward+28,0],[forward+36,1],[inverse+26,1],[inverse+36,0]]){
        const rc=new Int32Array(16),g={rb(v){assert.equal(v,rc[0]);return 255;}};
        const read=new Function("R","g",avatars.sites.get(ROM+pc));
        for(let i=0;i<6;i++){rc[0]=ROM+pairs+2*i+field;read(rc,g);assert.equal(rc[0],pairBytes[2*i+field]);}
        for(const bad of [1-field,-2,12+field,14+field]){rc[0]=ROM+pairs+bad;read(rc,g);assert.equal(rc[0],255);}
    }
    for(const [at,v] of [[forward+50,0x2a03],[inverse+56,0xd9eb],[apply+26,0x7829],[ownership+22,0x71e9],
        [classifier+14,0x2002],[pairs+2,0x0300],[pairs+7,0x0200]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(v,at);
        assert.equal(api.prepareActors(bad).sites.has(ROM+forward+28),false,at.toString(16));
    }
    assert.equal(avatars.stackAdjacentImageTemplate,true);
    for(const edit of [x=>x.writeUInt16LE(0xac07,adjacent+4),x=>x.writeUInt16LE(0x6041,adjacent+12),
        x=>x.writeUInt16LE(0x9402,adjacent+26),x=>x.writeUInt16LE(0x4669,adjacent+74),
        x=>x.writeUInt16LE(0x4600,adjacent+84),x=>x.writeUInt16LE(0x4680,createCore+10)]){
        const bad=Buffer.from(b);edit(bad);
        const out=api.prepareActors(bad);
        assert.equal(out.stackAdjacentImageTemplate,false);
        assert.equal(out.stackImageTemplate,true);
    }
    for(const edit of [x=>x.writeUInt16LE(0x9106,stackField+14),x=>x.writeUInt32LE(0x00ff0000,sizeMask),
        x=>x.writeUInt16LE(0x7a21,actorStub+10),x=>x.writeUInt16LE(0x6808,actorWrapper+14)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(api.prepareActors(bad).stackImageTemplate,false);
    }
    for(const [off,rd,field,width] of [[6,3,6,2],[8,4,13,1],[12,2,16,4],[20,2,2,2],[28,4,2,2],[32,5,2,2]])
        assert.equal(avatars.sites.get(ROM+actorReads+off),`R[${rd}]=NativeSpriteLayout.actorField(g,R[7],${field},${width});`);
    for(const off of [10,22,26,30])assert.equal(avatars.sites.has(ROM+actorReads+off),false);
    const ambiguous=Buffer.from(b);
    ambiguous.writeUInt16LE(0x2700,actorReads+28); // Only one incoming arm kills the alias.
    ambiguous.writeUInt16LE(0x8879,actorReads+34);
    assert.equal(api.prepareActors(ambiguous).sites.has(ROM+actorReads+34),false);
    const wrongOwner=Buffer.from(b);wrongOwner.writeUInt16LE(0x1c0f,actorReads+4);
    assert.equal(api.prepareActors(wrongOwner).sites.has(ROM+actorReads+6),false);
    assert.deepEqual(avatars.tables.get(ROM+actorList),Array.from({length:limit},(_,j)=>ROM+registry+36*j));
    const actorAnims=require("../sprite-animations").prepare(b,[],avatars.records);
    assert.equal(actorAnims.pointers.get(ROM+art+0x60),ROM+art+0x30);
    assert.equal(actorAnims.affinePointers.get(ROM+art+0x80),ROM+art+0x50);
    const resize=0x5110+id*0x20;
    seq(resize,[0x68e0,0x8880,0x0940,0x0600,0x0e00,0x4682,0x1c27,0x373f,0x7839,0x2240,
        0x4691,0x4648,0x4008,0x2800,0xd102,0x1c20]);
    const releaseImage=0x5160+id*0x40;
    seq(releaseImage,[0x68d8,0x8882,0x0952,0x8898,0x0580,0x0d81,0x1854,0x1c0b,0x42a3,0xda0e]);
    const images=api.prepareActorImages(b,avatars.records,actorAnims,api.prepare(b).plans);
    assert.equal(images.entries.size,2);assert.equal(images.entries.get(ROM+art+32)?.from,ROM+art+0x120);
    assert.match(images.sites.get(ROM+builder+0xa2),/actorImage/);
    assert.match(images.sites.get(ROM+resize+2),/actorImage.*true/);
    assert.equal(images.sites.get(ROM+releaseImage+2),"R[2]=NativeSpriteLayout.actorImage(g,R[0],true);");
    const wrongShift=Buffer.from(b);wrongShift.writeUInt16LE(0x0980,resize+4);
    assert.equal(api.prepareActorImages(wrongShift,avatars.records,actorAnims,api.prepare(b).plans).sites.has(ROM+resize+2),false);
    const badImage=Buffer.from(b);badImage.writeUInt16LE(160,art+36);
    assert.equal(api.prepareActorImages(badImage,avatars.records,actorAnims,api.prepare(badImage).plans).entries.size,1);
    const addFrame=0x4310+id*0x44,drawFrame=0x44a0+id*0x64,cartCopy=0x4670,
        queueRam=0x02018544+id*0x600,addPool=(addFrame+92)&~3,drawPool=(drawFrame+88)&~3;
    seq(addFrame,[0xb570,0x1c15,0x0400,0x0c02,0x0409,0x0c0e,0,0x7820,0x283f,0xd81d,0,
        0x1c01,0x0048,0x1840,0x0080,0x18c0,0x00d2,0x1952,0x6811,0x6001,0x7820,0x0041,0x1809,
        0x0089,0x1d18,0x1809,0x0170,0,0x1940,0x6008,0x7821,0x0048,0x1840,0x0080,0x18c0,
        0x8891,0x8101,0x7820,0x3001,0x7020,0xbc70,0xbc01,0x4700]);
    lit(addFrame+12,4,addPool,queueRam-3);lit(addFrame+20,3,addPool+4,queueRam);lit(addFrame+54,5,addPool+8,0x06010000);
    seq(drawFrame,[0xb5f0,0,0x7800,0x2800,0xd01e,0x2400,0,0x7808,0x2800,0xd016,0,0x1d37,
        0x1c0d,0x0061,0x1909,0x0089,0x198a,0x6810,0x19c9,0x6809,0x8912,0x0852,0,0,
        0x7829,0x3901,0x7029,0x1c60,0x0600,0x0e04,0x0609,0x2900,0xd1eb]);
    lit(drawFrame+2,0,drawPool,queueRam-4);lit(drawFrame+12,1,drawPool+4,queueRam-3);lit(drawFrame+20,6,drawPool+8,queueRam);
    bl(drawFrame+44,cartCopy);seq(cartCopy,[0xdf0b,0x4770]);b[art+0x100]=0x7b;
    const frameQueue=rom=>api.prepareActorImages(rom,avatars.records,actorAnims,api.prepare(rom).plans);
    const upload=frameQueue(b);
    assert.deepEqual(upload.copies.get(ROM+drawFrame+44),{link:ROM+drawFrame+49,base:queueRam});
    assert.match(upload.sites.get(ROM+addFrame+36),/actorImage.*false/);
    assert.equal(upload.art.get((ROM+art+0x100)+":32").tiles[0].slice(0,2),"b7");
    avatars.images=upload;
    for(const edit of [x=>x.writeUInt16LE(0x8910,drawFrame+40),x=>x.writeUInt32LE(queueRam+12,addPool+4),
        x=>x.writeUInt16LE(0xdf0c,cartCopy),x=>x.writeUInt16LE(0x6088,addFrame+58)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(frameQueue(bad).art.size,0);
    }
    const targetDir=require("node:path").join(dir,`actor-template-${id}`);
    fs.mkdirSync(targetDir,{recursive:true});api.emit(targetDir,api.prepare(b).plans,null,[],new Map(),avatars);
    const java=fs.readFileSync(require("node:path").join(targetDir,"NativeSpriteLayout.java"),"utf8");
    assert.match(java,/return actorOam\(g,src,ptr,hi\)/);
    assert.match(java,/\(image==src\+28\|\|image==src\+24\)&&src>=g.R\[13\]&&src-g.R\[13\]<=512/);
    assert.match(java,/bytes==128.*return hi/);
    fs.writeFileSync(require("node:path").join(targetDir,"expected"),[
        (id?0x03000c80:0x02000b00),ROM+art,ROM+art+0x60,ROM+art+24,ROM+art+0x80,128,0x40080000,0x1000
    ].join(" ")+"\n");
    assert.match(java,/int anim=g.rw\(src\+8\),image=g.rw\(src\+12\),affine=g.rw\(src\+16\)/);
    for(const m of [x=>x.writeUInt16LE(0xd800,choose+26),x=>x.writeUInt16LE(0x2100|limit,choose+28),
        x=>x.writeUInt16LE(0x69e0,compose+34),x=>x.writeUInt16LE(9,registry+8),
        x=>x.writeUInt32LE(0x05000200,registry+24)]){
        const bad=Buffer.from(b);m(bad);assert.equal(api.prepareActors(bad).records.size,0);
    }
    const drawer=0x4700+id*0x30,ownerDraw=0x46a0+id*0xc,setupSub=0x46d0,subData=0x4900+id*0x20,
        subCount=2+id,subTable=subData+4*subCount;
    seq(setupSub,[0x6181,0x3042,0x2140,0x7001,0x4770]);
    lit(ownerDraw,1,(ownerDraw+24)&~3,ROM+subTable);h(ownerDraw+2,0x1c28);bl(ownerDraw+4,setupSub);
    seq(drawer,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb087,0x1c03,0x9100,0x4690]);
    seq(drawer+36,[0x1c18,0x3042,0x7801,0x0689,0x0dc9,0x699a,0x1857,0x469c,0x9006,0x2f00,0xd002,
        0x6878,0x2800,0xd10a]);
    seq(drawer+96,[0x7838,0x9003,0x78d0]);
    seq(drawer+198,[0x6878,0x464a,0x0096,0x1832,0x2000,0x5610,0x0400,0x0c04,0x2001,0x5610]);
    seq(drawer+400,[0x687a,0x889a,0x785a]);
    seq(drawer+416,[0xb007,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc02,0x4708]);
    for(let j=0;j<subCount;j++)w(subData+4*j,0x40abd8a1+j*0x102);
    w(subTable,subCount);w(subTable+4,ROM+subData);
    const positions=api.prepareSubsprites(b,avatars.records);
    assert.deepEqual(positions.groups.get(ROM+subTable),[{where:ROM+subTable,count:subCount,child:ROM+subData}]);
    assert.equal(positions.cells.get(ROM+subData+4),0x40abd9a3);
    assert.match(positions.sites.get(ROM+drawer+208),/byte.*subByte/);
    assert.match(positions.sites.get(ROM+drawer+400),/subWord.*R\[7\]/);
    assert.match(positions.sites.get(ROM+drawer+402),/subHalf.*R\[3\]/);
    assert.match(positions.sites.get(ROM+drawer+404),/subByte.*R\[3\]/);
    const badTail=Buffer.from(b);badTail.writeUInt16LE(0x4780,drawer+430);
    assert.equal(api.prepareSubsprites(badTail,avatars.records).sites.has(ROM+drawer+400),false);
    const hw=Buffer.concat([b,Buffer.alloc(0x1000)]),dims=0x5a00+id*0x54,xdraw=drawer+244,yDraw=drawer+300,dimsPool=(drawer+368)&~3;
    const shape=[0x6810,0x0301,0x0f89,0x0089,0x0380,0x0f80,0x0100,0x1809],
        dimensions=[0x0808,0x1010,0x2020,0x4040,0x0810,0x0820,0x1020,0x2040,0x1008,0x2008,0x2010,0x4020];
    for(const [d,r,q,suffix] of [[xdraw,0,dimsPool,[0x1809,0x7809,0x0609,0x1609]],[yDraw,2,dimsPool+4,[0x1889,0x7849,0x0609,0x1609]]]){
        [...shape,0x4800|r<<8|((q-((d+4)&~3))/4),...suffix].forEach((v,i)=>hw.writeUInt16LE(v,d-16+2*i));
        hw.writeUInt32LE(ROM+dims,q);
    }
    dimensions.forEach((v,i)=>hw.writeUInt32LE(v,dims+4*i));
    const dimensionProof=x=>api.prepareSubsprites(x,avatars.records),axis=dimensionProof(hw);
    assert.deepEqual(dimensions.map((_,i)=>axis.cells.get(ROM+dims+4*i)),dimensions);
    assert.match(axis.sites.get(ROM+yDraw+4),/subByte\(g,R\[1\]\+1\)/);
    assert.equal(axis.cells.has(ROM+dims+48),false);
    for(const edit of [x=>x.writeUInt16LE(0x7809,yDraw+4),x=>x.writeUInt32LE(0x3020,dims+44),
        x=>x.writeUInt32LE(ROM+dims+4,dimsPool+4),x=>x.writeUInt16LE(0x0fc9,xdraw-4)]){
        const bad=Buffer.from(hw);edit(bad);assert.equal(dimensionProof(bad).cells.has(ROM+dims),false);
    }
    for(const edit of [x=>x.writeUInt16LE(0x6101,setupSub),x=>x.writeUInt16LE(0x695a,drawer+46),
        x=>x.writeUInt32LE(ROM+subData+2,subTable+4),x=>x.writeUInt32LE(65,subTable)]){
        const bad=Buffer.from(b);edit(bad);assert.equal(api.prepareSubsprites(bad,avatars.records).groups.size,0);
    }
    const stand=Buffer.from(b),aRows=new Map(avatars.records),firstActor=aRows.values().next().value;
    aRows.set(firstActor.addr,{...firstActor,refs:[firstActor.refs[0],ROM+subTable,...firstActor.refs.slice(2)]});
    stand.writeUInt32LE(0,subTable);stand.writeUInt32LE(0,subTable+4);
    stand.writeUInt32LE(subCount,subTable+8);stand.writeUInt32LE(ROM+subData,subTable+12);
    const hybrid=api.prepareSubsprites(stand,aRows).groups.get(ROM+subTable);
    assert.equal(hybrid.length,2);assert.equal(hybrid[0].child,0);assert.equal(hybrid[1].count,subCount);
    assert.equal(api.prepareSubsprites(stand,avatars.records).groups.has(ROM+subTable),false);
    const malformed=Buffer.from(stand);malformed.writeUInt32LE(ROM+subData,subTable+4);
    assert.equal(api.prepareSubsprites(malformed,aRows).groups.has(ROM+subTable),false);
    const reverse=0x4a00+id*0x82,creation=0x4c00+id*0x60,createPool=(creation+48)&~3,selector=0x4d00+16*id,
        atRead=creation+(id?4:2),reversePool=(reverse+112)&~3;
    seq(reverse,[0xb5f0,0x4647,0xb480,0xb081,0x1c07,0x061b,0x0e1e,0x233f,0,0x4680,
        0x2001,0x4240,0x4684,0x040c,0x0415,0x0418,0x1401,0x0108,0x1840,0x0080,0x4440,0x303e,
        0x7800,0x07c0,0x2800,0xd10d,0x0618,0x0e00,0x9600,0x1c39,0x1422,0x142b,0,0,0x0600,0x0e00,0xe009]);
    lit(reverse+16,0,reversePool,dest);bl(reverse+64,builder);
    seq(reverse+80,[0x1e48,0x0400,0x0c03,0x1400,0x4560,0xdce0,0x2040,0xb001,0xbc08,0x4698,0xbcf0,0xbc02,0x4708]);
    lit(creation,0,createPool,ROM+selector);
    if(id)h(creation+2,0x3008);
    h(atRead,id?0x6800:0x6840);seq(atRead+2,[0x2124,0x2212,0x2301]);bl(atRead+8,reverse);
    w(selector+(id?8:4),ROM+tpl);
    const backwards=api.prepare(b);
    assert(backwards.plans[0].creators.has(reverse));
    assert.match(backwards.sites.get(ROM+atRead),/R\[0\].*g.rw/);
    for(const change of [x=>x.writeUInt32LE(0x02000000,selector+(id?8:4)),x=>x.writeUInt16LE(0x233e,reverse+14),
        x=>x.writeUInt16LE(0x3001,atRead+4),x=>x.writeUInt16LE(0xdce1,reverse+90)]){
        const bad=Buffer.from(b);change(bad);assert.equal(api.prepare(bad).sites.has(ROM+atRead),false);
    }
    const withFrames=Buffer.from(b),imageAt=0x5210+id*8,pixels=0x5250+id*32;
    withFrames.writeUInt32LE(ROM+imageAt,tpl+12);
    withFrames.writeUInt32LE(ROM+pixels,imageAt);
    withFrames.writeUInt32LE(32,imageAt+4);withFrames[pixels]=0xe2;
    const imageLayouts=api.prepare(withFrames).plans;
    const img=imageLayouts.flatMap(x=>[...x.rows.values()]).find(x=>x.template===ROM+tpl);
    assert.equal(img?.images,ROM+imageAt);
    const staticImages=api.prepareActorImages(withFrames,new Map(),null,imageLayouts);
    assert.deepEqual(staticImages.entries.get(ROM+imageAt),{addr:ROM+imageAt,from:ROM+pixels,bytes:32});
    const noStatic=Buffer.from(withFrames);noStatic.writeUInt16LE(img.capacity+32,imageAt+4);
    assert.ok(!api.prepare(noStatic).plans.some(x=>x.rows.has(ROM+tpl)));
    const badPtr=Buffer.from(withFrames);badPtr.writeUInt32LE(ROM+tpl,imageAt);
    assert.ok(!api.prepare(badPtr).plans.some(x=>x.rows.has(ROM+tpl)));
    fs.writeFileSync(`${dir}/sprite-layout-${id}.gba`,b);
    fs.writeFileSync(`${dir}/sprite-layout-${id}.expect`,[dest,ROM+tpl,a,q,ROM+anim,ROM+affine,ROM+cb+1,3+id,7+id,0x50+id,
        ROM+next+1,0x96+id,ROM+list,ROM+palette,ROM+image0,ROM+image1,ROM+dim,id,ROM+nameList,ROM+text,shadow,ROM+oam].join(" ")+"\n");
}
console.log("PASS two typed sprite layouts, OAM bounds, callbacks, independent argument work and 20 mutations");
