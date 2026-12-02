"use strict";
const assert=require("node:assert/strict"),{prepare}=require("../thumb-scene-methods");
const ROM=0x08000000;

function fixture(variant){
    const S=variant?0x352:0x210,C=S+0xa2,T=S+0xf0,tail=C+0x60,pool=S+0x1a0-(S&3);
    const check=variant?0x810:0x800,clear=check+0x30,mark=check+0x60,thunk=check+0x80,
        make=check+0xa0,alloc=check+0xf0,callee=check+0x140,method0=callee+0x30,method1=callee+0x90;
    const v=variant?0xe10:0xe00,state=v+0x40,type=v+0x80,parent=v+0x98,stateType=v+0xb0;
    const live=variant?0x03001c90:0x03001000;
    const rom=Buffer.alloc(0x1400);
    const seq=(p,...ops)=>ops.forEach((x,i)=>rom.writeUInt16LE(x,p+2*i));
    const word=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const bl=(p,t)=>{
        const delta=(t-p-4)>>1;
        seq(p,0xf000|((delta>>11)&2047),0xf800|(delta&2047));
    };
    const b=(p,t)=>seq(p,0xe000|(((t-p-4)>>1)&2047));
    const bc=(p,t,cond)=>{
        const d=(t-p-4)/2;
        assert(Number.isInteger(d)&&d>=-128&&d<=127);
        seq(p,0xd000|cond<<8|(d&255));
    };
    const lit=(p,r,q)=>{
        const d=(q-((p+4)&~3))/4;
        assert(Number.isInteger(d)&&d>=0&&d<=255);
        seq(p,0x4800|r<<8|d);
    };
    lit(S,4,pool);word(pool,live);
    seq(S+2,0x0003,0x0025,0x2202,0x33e0,0x3558,0x0028,0x701a);bl(S+0x10,check);
    seq(S+0x14,0x2800);bc(S+0x16,T,1);
    seq(S+0x18,0x2500,0xab06,0x4698,0x701d,0x345c,0x220c,0x2100,0xa808,0x9407);bl(S+0x2a,clear);
    seq(S+0x2e,0x4643,0x615d,0x2324,0x466f,0x54f5,0x62b4);
    lit(T,3,pool+4);word(pool+4,ROM+v);seq(T+2,0x0028,0x65e3);bl(T+6,mark);b(T+10,S+0x18);
    seq(check,0x2301,0x6802,0x421a,0xd106,0x7842,0x2a00,0xd000,0xdeff,0x7043,0x0018,0x4770,0x2000,0xe7fc);
    seq(clear,0x4778,0xe7fd);word(clear+4,0xe51ff004);word(clear+8,0x03000200);
    seq(mark,0x2301,0x6003,0x4770);
    seq(C,0x6ab0,0x2800);bc(C+4,tail,0);
    seq(C+6,0x6803,0x689b);bl(C+0xa,thunk);
    seq(C+0xe,0x6ab7,0x0004,0x2f00);bc(C+0x14,tail,0);
    seq(C+0x16,0x6045,0x6a33,0x6083,0x2300,0x60c3,0x683b,0x0038,0x681b);bl(C+0x26,thunk);
    seq(C+0x2a,0x683b,0x61e0,0x0038,0x685b);bl(C+0x32,thunk);
    seq(thunk,0x4718,0x46c0);seq(tail,0x4770);
    seq(make,0xb510,0x2028);bl(make+4,alloc);
    seq(make+8,0x2300,0x6043,0x60c3,0x6103,0x6183,0x6143,0x61c3,0x6203,0x0003,0x3308,0x6243);
    lit(make+0x1e,3,make+0x48);word(make+0x48,ROM+state);
    seq(make+0x20,0x6003,0xbc10,0xbc02,0x4708);
    seq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020);bl(alloc+10,callee);
    seq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708);
    seq(callee,0x4770,0x46c0);
    function getter(entry,readName){
        const init=entry+(readName?38:26);
        seq(entry,0xb570);lit(entry+2,4,entry+0x40);word(entry+0x40,live);
        seq(entry+4,0x0025,0x3548,0x0028);bl(entry+10,check);
        seq(entry+14,0x2800);bc(entry+16,init,1);
        if(readName)seq(entry+18,0x6ce3,0x6858,0x7803,0x3b2a,0x425a,0x4153,0x18c0,0xbc70,0xbc02,0x4708);
        else seq(entry+18,0x6ce0,0xbc70,0xbc02,0x4708);
        lit(init,3,entry+0x44);word(entry+0x44,ROM+stateType);
        seq(init+2,0x0028,0x64e3);bl(init+6,mark);b(init+10,entry+18);
    }
    getter(method0,false);getter(method1,true);
    for(const [point,t] of [[v,type],[state,stateType]]){
        word(point-8,0);word(point-4,ROM+t);
        word(point,ROM+method0+1);word(point+4,ROM+method1+1);word(point+8,ROM+make+1);
    }
    const stateName=0x1040;
    for(const [t,cls,superclass,name] of [[type,"N4Test7FactoryIN4Game6ActiveEEE",parent,0x1000],
        [stateType,"N4Game6ActiveE",parent,stateName],[parent,"N4Test4BaseE",0,0x1080]]){
        word(t,ROM+(superclass?0xc00:0xc20));word(t+4,ROM+name);
        if(superclass)word(t+8,ROM+superclass);
        rom.write(cls+"\0",name,"ascii");
    }
    return {rom,S,C,T,pool,check,clear,mark,thunk,make,alloc,method0,method1,v,state,type,parent,stateType,stateName,live};
}

const slots=[[0x08,"make"],[0x24,"method0"],[0x30,"method1"]];
for(const variant of [0,1]){
    const f=fixture(variant),pc=offset=>ROM+f.C+offset;
    const admitted=prepare(f.rom).sites;
    for(const [i,[offset,method]] of slots.entries()){
        const plan=admitted.get(pc(offset)),destination=ROM+f[method]+1;
        assert.deepEqual([...(plan?.targets??[])],[destination],`positive layout ${variant} at +${offset.toString(16)}`);
        const apply=new Function("R","g","Program",plan.code),point=ROM+f.v,receiver=f.live+92,
            owner=variant?0x03004000:0x02001800,displacement=[8,0,4][i];
        const controls=[
            ({R})=>{R[3]+=4;},({R})=>{R[0]+=4;},({R})=>{R[6]+=2;},
            ({R})=>{R[6]=0x03007fd8;},({mem})=>mem.set(owner+40,receiver+4),
            ({mem})=>mem.set(receiver,point+4),({Program})=>{Program.NO_CARTRIDGE=false;},
        ];
        for(const mutate of [null,...controls]){
            const R=[receiver,0,0,point,0,0,owner],mem=new Map([[owner+40,receiver],[receiver,point]]),
                Program={NO_CARTRIDGE:true};
            if(mutate)mutate({R,mem,Program});
            const fallback=R[3]+displacement;
            let raw=0;
            apply(R,{rw:a=>{
                if(mem.has(a))return mem.get(a);
                assert(mutate,"positive typed match must not use raw bus");
                assert.equal(a,fallback);
                raw++;
                return 0x5a5a5a5a;
            }},Program);
            assert.equal(R[3],mutate?0x5a5a5a5a:destination);
            assert.equal(raw,mutate?1:0);
        }
    }
    const h=(b,at,x)=>b.writeUInt16LE(x,at),w=(b,at,x)=>b.writeUInt32LE(x>>>0,at);
    for(const [label,mutate] of [
        ["wrong singleton bank",b=>w(b,f.pool,0x05001000)],
        ["wrong receiver field",b=>h(b,f.S+0x38,0x6274)],
        ["wrong receiver adjustment",b=>h(b,f.S+0x20,0x3458)],
        ["wrong publication field",b=>h(b,f.T+4,0x65a3)],
        ["wrong branch after marker",b=>h(b,f.T+10,0xe000)],
        ["marker not same value",b=>h(b,f.mark,0x2302)],
        ["non-Thumb target",b=>w(b,f.v+8,ROM+f.make)],
        ["nonzero vtable offset-to-top",b=>w(b,f.v-8,4)],
        ["nonempty vtable suffix",b=>w(b,f.v+12,ROM+f.method1+1)],
        ["cyclic RTTI parent",b=>w(b,f.type+8,ROM+f.type)],
        ["wrong factory allocation size",b=>h(b,f.make+2,0x202c)],
        ["vptr not at object offset zero",b=>h(b,f.make+0x20,0x6043)],
        ["factory state RTTI different from template argument",b=>b.write("N4Game6UnusedE\0",f.stateName,"ascii")],
        ["closure uses a different BX register",b=>h(b,f.thunk,0x4708)],
        ["null paths do not join",b=>h(b,f.C+0x14,b.readUInt16LE(f.C+0x14)+1)],
    ]){
        const altered=Buffer.from(f.rom);
        mutate(altered);
        const bad=prepare(altered).sites;
        for(const [offset] of slots) assert(!bad.has(pc(offset)),`${label}; layout=${variant} +${offset.toString(16)}`);
    }
}
console.log("PASS two relocated HSM factory dispatch corridors 30 rejected shape adversaries and 42 live guard controls");


for(const variant of [0,1]){
    const f=fixture(variant),pointerPC=ROM+f.method1+20,markerPC=pointerPC+2,
        plans=prepare(f.rom).sites,descriptor=ROM+f.stateType,name=ROM+f.stateName;
    assert(plans.has(pointerPC)&&plans.has(markerPC),`RTTI name reads, layout ${variant}`);
    assert(!plans.has(markerPC+2),"do not translate additional name bytes");
    for(const pc of [pointerPC,markerPC])assert.equal(plans.get(pc).targets.size,0,"RTTI data is not a control root");
    const load=new Function("R","g","Program",plans.get(pointerPC).code),
        head=new Function("R","g","Program",plans.get(markerPC).code);
    function live(){
        return {R:[name,0,0,descriptor,f.live,f.live+72],Program:{NO_CARTRIDGE:true},
            mem:new Map([[f.live+72,3],[f.live+76,descriptor]])};
    }
    {
        const {R,mem,Program}=live(),g={
            rw:a=>{assert(mem.has(a),"positive must not read raw descriptor");return mem.get(a);},
            rb:()=>assert.fail("positive must not read raw name bytes"),
        };
        R[0]=0;load(R,g,Program);assert.equal(R[0],name);
        head(R,g,Program);assert.equal(R[3],0x4e);
    }
    for(const mutation of [
        ({R})=>{R[3]+=4;},({R})=>{R[4]+=4;},({R})=>{R[5]+=4;},
        ({mem})=>mem.set(f.live+72,2),({mem})=>mem.set(f.live+76,descriptor+4),
        ({Program})=>{Program.NO_CARTRIDGE=false;},
    ]){
        {
            const state=live(),{R,mem,Program}=state;mutation(state);
            const raw=R[3]+4;
            load(R,{rw:a=>{if(mem.has(a))return mem.get(a);assert.equal(a,raw);return 0x1234;}},Program);
            assert.equal(R[0],0x1234);
        }
        {
            const state=live(),{R,mem,Program}=state;mutation(state);
            head(R,{rw:a=>{assert(mem.has(a));return mem.get(a);},rb:a=>{assert.equal(a,name);return 0x2a;}},Program);
            assert.equal(R[3],0x2a);
        }
    }
    {
        const {R,mem,Program}=live();
        R[0]+=1;
        head(R,{rw:a=>{assert(mem.has(a));return mem.get(a);},rb:a=>{assert.equal(a,name+1);return 0x2a;}},Program);
        assert.equal(R[3],0x2a,"name pointer mismatch must not manufacture N");
    }
    const h=(b,p,v)=>b.writeUInt16LE(v,p),w=(b,p,v)=>b.writeUInt32LE(v,p);
    for(const [label,alter] of [
        ["identity getter publishes a different type",b=>w(b,f.method0+0x44,ROM+f.type)],
        ["name getter publishes a different type",b=>w(b,f.method1+0x44,ROM+f.type)],
        ["identity getter publishes to a different field",b=>h(b,f.method0+30,0x64a3)],
        ["name getter publishes to a different field",b=>h(b,f.method1+42,0x64a3)],
        ["getter checks another singleton",b=>w(b,f.method1+0x40,f.live+4)],
        ["publisher loop returns to wrong instruction",b=>h(b,f.method0+36,0xe000)],
        ["marker uses different destination register",b=>h(b,f.method1+22,0x7802)],
    ]){
        const b=Buffer.from(f.rom);alter(b);const bad=prepare(b).sites;
        assert(!bad.has(pointerPC)&&!bad.has(markerPC),label);
        for(const [o,m] of slots)assert.deepEqual([...bad.get(ROM+f.C+o).targets],[ROM+f[m]+1],label);
    }
}
console.log("PASS two relocated RTTI pointer/marker pairs, 14 rejected shapes and 26 live guard controls");
