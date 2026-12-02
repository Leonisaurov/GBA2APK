"use strict";
const assert=require("node:assert/strict"),{prepare}=require("../thumb-scene-methods");
const ROM=0x08000000;

function fixture(variant){
    const S=variant?0x352:0x210,C=S+0xa2,T=S+0xf0,tail=C+0x60,pool=S+0x1a0-(S&3);
    const check=variant?0x810:0x800,clear=check+0x30,mark=check+0x60,thunk=check+0x80,
        make=check+0xa0,alloc=check+0xf0,callee=check+0x140,method0=callee+0x10,method1=callee+0x20;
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
    seq(callee,0x4770,0x46c0);seq(method0,0xb570,0x4770);seq(method1,0xb570,0x4770);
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
