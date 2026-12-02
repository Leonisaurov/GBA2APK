"use strict";
const assert=require("node:assert/strict"),{prepare}=require("../thumb-scene-methods");
const ROM=0x08000000;

function fixture(variant,compareCase=null){
    const S=variant?0x352:0x210,C=S+0xa2,T=S+0xfe,tail=C+0xa0,pool=S+0x1a0-(S&3);
    const check=variant?0x810:0x800,clear=check+0x30,mark=check+0x60,thunk=check+0x80,
        make=check+0xa0,alloc=check+0xf0,callee=check+0x140,method0=callee+0x30,method1=callee+0x90;
    const v=variant?0xe10:0xe00,state=v+0x40,type=v+0x80,parent=v+0x98,stateType=v+0xb0;
    const live=variant?0x03001c90:0x03001000;
    const rom=Buffer.alloc(compareCase===null?0x1400:0x1d00);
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
    let extra={};
    if(compareCase!==null){
        const join=S-0x58,grow=0x1100+variant*0x10,dispatch=grow+0x100,open=dispatch+0x80,
            transition=open+0x20,tick=open+0x40,call=0x1450+variant*0x42,pub=call+0x30,
            cmp=0x1640+variant*0x10,strcmp=cmp+0x60,sibling=0x1800+variant*0x10,siblingName=0x1900+variant*0x20;
        seq(C+0x36,0x6c31,0x6c73,0x6220,0x9406,0x4299);bc(C+0x40,C+0x80,0);
        seq(C+0x42,0xc110,0x6431,0x6b73,0x2b00);bc(C+0x4a,C+0x74,0);
        seq(C+0x4c,0x0030,0x9406,0x6bb3,0xa906,0x302c);bl(C+0x56,thunk);b(C+0x5a,join);
        seq(C+0x74,0x6823,0x0020,0x689b);bl(C+0x7a,thunk);b(C+0x7e,join);
        seq(C+0x80,0x0030,0xaa06,0x303c);bl(C+0x86,grow);b(C+0x8a,C+0x46);
        seq(grow,0xb5f0,0x4645,0x4657,0x464e,0x46de,0xb5e0,0x6806,0x6845,0x4688);
        seq(grow+0x76,0xb003,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc01,0x4700);
        seq(open,0xb5f0,0x46d6,0x464f,0x4646,0xb5c0,0x6a43,0x681b,0xb0a0);word(state+8,ROM+open+1);
        seq(C-22,0x0035,0x6bf2,0x6c33,0x6236,0x3520,0x429a);
        seq(join,0x24fa,0x00a4,0x0028,0x3c01);bl(join+8,dispatch);
        seq(dispatch,0xb5f0,0x46c6,0xb500,0x69c3,0x6a02,0x0004,0x2501,0xb088,0x429a,0xd100);
        b(dispatch+20,dispatch+0x48);seq(dispatch+22,0x00ae,0x199b,0x3b04,0x6819,0x680b,0xa802,0x691b);
        bl(dispatch+36,thunk);seq(dispatch+40,0x466b,0x7a1b,0x2b02);
        seq(transition,0x6a4b,0x681b,0xb570,0x0004,0x2b00);bc(transition+10,transition+18,0);
        word(state+16,ROM+transition+1);
        seq(join+12,0x2c00,0xd100);b(join+16,join+44);
        seq(join+18,0x2800);bc(join+20,join+4,1);seq(join+22,0x363c,0xce30,0x42ac);
        bc(join+28,join+44,0);seq(join+30,0xcc01,0x6803,0x695b);bl(join+36,thunk);
        seq(join+40,0x42a5);bc(join+42,join+30,1);seq(tick,0x4770);word(state+20,ROM+tick+1);

        const pubPool=(pub+0x30)&~3;
        lit(call-62,5,pubPool);word(pubPool,live);
        seq(call-60,0x002e,0x3640,0x0030);bl(call-54,check);
        seq(call-50,0x2800,0xd000);b(call-46,pub);
        seq(call-44,0x6be2,0x6c23,0x6c6e,0x2500,0x429a);bc(call-34,call-14,1);
        seq(call-30,0x6be2,0x6c23,0x3501,0x1a9b,0x109b,0x429d);
        seq(call-14,0x00ab,0x589b,0x69d8,0x2800,0xd100);
        b(call-4,call-30);seq(call-2,0x0031);bl(call,cmp);seq(call+4,0x2800);bc(call+6,call-30,0);
        lit(pub,3,pubPool+4);word(pubPool+4,ROM+sibling);seq(pub+2,0x0030,0x646b);
        bl(pub+6,mark);b(pub+10,call-44);
        seq(cmp,0x0003,0xb510,0x2001,0x4299,0xd00f,0x685a,0x7813,0x2000,0x2b2a,0xd00a,
            0x6849,0x780b,0x3b2a,0x4258,0x4143,0x0010,0x18c9);
        bl(cmp+34,strcmp);seq(cmp+38,0x4243,0x4158,0xbc10,0xbc02,0x4708);
        seq(strcmp,0x7802,0x780b,0x2a00,0xd003,0x3001,0x3101,0x429a,0xd0f7,0x1ad0,0x4770);
        word(sibling,ROM+0xc00);word(sibling+4,ROM+siblingName);word(sibling+8,ROM+parent);
        rom.write(compareCase+"\0",siblingName,"ascii");
        const call2=0x1b40+variant*0x42,setup2=call2-0xc4,pub2=call2+0x48,pool2=(pub2+0x40)&~3,
            init2=live+0x188;
        seq(setup2,0x9b12);lit(setup2+2,0,pool2);word(pool2,init2);
        seq(setup2+4,0x681d);bl(setup2+6,check);seq(setup2+10,0x2800,0xd000);b(setup2+14,pub2);
        seq(setup2+16,0x4653,0x6edb,0x6bea,0x469b,0x6c2b,0x2600,0x4293);bc(setup2+30,call2-16,1);
        seq(pub2,0x4652);lit(pub2+2,3,pool2+4);word(pool2+4,ROM+sibling);
        lit(pub2+4,0,pool2);seq(pub2+6,0x66d3);bl(pub2+8,mark);b(pub2+12,setup2+16);
        seq(call2-30,0x6bea,0x6c2b,0x3601,0x1a9b,0x109b,0x429e);
        bc(call2-18,pub2,2);seq(call2-16,0x00b3,0x589b,0x69d8,0x2800,0xd101);
        bl(call2-6,callee);seq(call2-2,0x4659);
        bl(call2,cmp);seq(call2+4,0x2800);bc(call2+6,call2-30,0);
        extra={call,cmp,strcmp,pub,pubPool,sibling,siblingName,call2,pub2,setup2,pool2,init2};
    }
    return {rom,S,C,T,pool,check,clear,mark,thunk,make,alloc,method0,method1,v,state,type,parent,stateType,stateName,live,...extra};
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

for(const variant of [0,1])for(const [name,left,diff] of [
    ["N4Game6ActiveE",0,0],["N4Game6DaringE",65,-3],["N4Game5AlphaE",54,1],
]){
    const f=fixture(variant,name),pc=ROM+f.call,
        plan=prepare(f.rom).sites.get(pc),next=pc+4,link=next|1,compare=ROM+f.cmp;
    assert(plan,`closed RTTI comparison missing in layout ${variant}`);
    assert.deepEqual([...plan.targets],[compare|1,link]);
    // Execute the emitted subset (Java declarations and dispatch label
    // translated mechanically). NEG/ADC use independent unsigned arithmetic
    // to check their exact flags and the order of the helper's effects.
    const execute=new Function("R","g","Program",plan.code.replace(/\bint /g,"let ").replace("goto gba_dispatch;","return;"));
    const owner=variant?0x03003000:0x02002800,row=0x02001800,
        vector=variant?0x03004000:0x02005000,sp=variant?0x03007800:0x02007800;
    const seed=()=>{
        const R=Array.from({length:16},(_,i)=>0x7f00+i);
        Object.assign(R,{0:ROM+f.stateType,1:ROM+f.sibling,3:row,4:owner,5:1,6:ROM+f.sibling,13:sp});
        const mem=new Map([[f.live+64,1],[f.live+68,R[1]],[owner+40,f.live+92],[f.live+92,ROM+f.v],
            [row,ROM+f.state],[row+28,R[0]],[row+32,ROM+f.stateName],[owner+60,vector],[owner+64,vector+8],
            [vector,0x02001a00],[vector+4,row]]);
        return {R,mem,Program:{NO_CARTRIDGE:true}};
    };
    function run(state){
        const {R,mem,Program}=state,writes=[],calls=[];
        let nzcv=0xb;
        const g={
            rw:q=>{assert(mem.has(q),`unexpected guarded read ${q.toString(16)}`);return mem.get(q);},
            ww:(q,v)=>{writes.push([q,v]);mem.set(q,v);},
            imm:(a,b)=>{assert.deepEqual([a,b],[0,0]);return 0;},
            shift:(reg,...rest)=>{assert.deepEqual(rest,[0,0,false]);return R[reg];},
            alu:(op,src,dst,rhs,...flags)=>{
                assert.deepEqual(flags,[true,false,false]);
                assert.equal(dst,op===3?3:0);
                const a=R[src]>>>0,b=rhs>>>0,cin=Boolean(nzcv&2);
                let wide,v;
                if(op===3){assert.equal(a,diff>>>0);wide=b-a;v=(b|0)-(a|0);}
                else{assert.equal(op,5);wide=a+b+cin;v=(a|0)+(b|0)+cin;}
                const result=wide|0;
                nzcv=(result<0?8:0)|(result===0?4:0)|((op===3?wide>=0:wide>0xffffffff)?2:0)|
                    ((v< -0x80000000||v>0x7fffffff)?1:0);
                R[dst]=result;
                calls.push([op,result,nzcv]);
            },
        };
        execute(R,g,Program);
        return {writes,calls,nzcv};
    }
    {
        const state=seed(),prior=state.R.slice(),{writes,calls,nzcv}=run(state),R=state.R;
        assert.deepEqual(writes,[[sp-8,owner],[sp-4,link]]);
        assert.deepEqual([R[0],R[1],R[2],R[14],R[15]],[diff===0?1:0,link,left,(compare+38)|1,next]);
        assert.equal(R[3],(-diff)|0);
        assert.deepEqual(R.slice(4,14),prior.slice(4,14));
        assert.deepEqual(calls.map(x=>x[0]),[3,5]);
        assert.equal(nzcv,diff===0?0:6);
    }
    for(const mutation of [
        ({R})=>{R[0]+=4;},({R})=>{R[1]+=4;},({R})=>{R[5]=2;},({R})=>{R[6]+=4;},({R})=>{R[13]+=2;},
        ({mem})=>mem.set(f.live+64,0),({mem})=>mem.set(f.live+68,ROM+f.sibling+4),
        ({mem})=>mem.set(owner+64,variant?0x03008004:0x03008000),({mem})=>mem.set(vector+4,row+4),
        ({mem})=>mem.set(row+32,ROM+f.stateName+1),({Program})=>{Program.NO_CARTRIDGE=false;},
    ]){
        const state=seed();mutation(state);
        const prior=state.R.slice();
        assert.deepEqual(run(state),{writes:[],calls:[],nzcv:0xb});
        prior[14]=link;prior[15]=compare;assert.deepEqual(state.R,prior,"guard must fall back to actual BL");
    }
    for(const mutate of [
        b=>b.writeUInt32LE(ROM+f.stateType,f.pubPool+4),
        b=>b.writeUInt32LE(f.live+4,f.pubPool),
        b=>b.writeUInt16LE(0x642b,f.pub+4),
        b=>b.writeUInt16LE(0x7812,f.strcmp),
        b=>b.writeUInt16LE(0x4159,f.cmp+40),
    ]){
        const b=Buffer.from(f.rom);mutate(b);assert(!prepare(b).sites.has(pc));
    }
}
console.log("PASS relocated RTTI comparison: equal and both mismatch directions, flags, saved words, BL fallback, 30 static and 66 runtime controls");

for(const variant of [0,1]){
    const f=fixture(variant,"N4Game6DaringE"),pc=ROM+f.call2,link=(pc+4)|1,compare=ROM+f.cmp;
    const plan=prepare(f.rom).sites.get(pc);
    assert.deepEqual([...(plan?.targets??[])],[compare|1,link]);
    const run=new Function("R","g","Program",plan.code.replace(/\bint /g,"let ").replace("goto gba_dispatch;","return;")),
        owner=0x02003200,frameOwner=0x03003200,vector=0x02006000,child=0x02002000,shadow=0x03004000,
        right=ROM+f.sibling,left=ROM+f.stateType,sp=variant?0x02007800:0x03007800;
    function sample(mutate){
        const writes=[],ops=[],R=Array(16).fill(0),P={NO_CARTRIDGE:true};
        Object.assign(R,{0:left,1:right,3:child,4:shadow,5:owner,6:1,10:f.live,11:right,13:sp});
        const M=new Map([[f.live+108,right],[f.init2,1],[sp+72,frameOwner],[frameOwner,owner],
            [owner+40,f.live+92],[f.live+92,ROM+f.v],[child,ROM+f.state],[child+28,left],[child+32,ROM+f.stateName],
            [owner+60,vector],[owner+64,vector+8],[vector+4,child]]);
        if(mutate)mutate(R,M,P);
        run(R,{rw:q=>M.get(q)??0,ww:(q,v)=>writes.push([q,v]),imm:()=>0,shift:r=>R[r],
            alu:(op,rs,rd,value)=>{ops.push(op);R[rd]=op===3?value-R[rs]:R[rs]+value;}},P);
        return {R,writes,ops};
    }
    const yes=sample();
    assert.deepEqual(yes.writes,[[sp-8,shadow],[sp-4,link]]);
    assert.deepEqual(yes.ops,[3,5]);
    assert.deepEqual([yes.R[0],yes.R[1],yes.R[2],yes.R[3],yes.R[14],yes.R[15]],[0,link,65,3,(compare+38)|1,pc+4]);
    for(const mutate of [
        R=>R[10]+=4,R=>R[11]+=4,R=>R[6]=2,R=>R[6]=-1,R=>R[5]+=4,R=>R[13]+=2,
        (_,M)=>M.set(f.live+108,right+4),(_,M)=>M.set(f.init2,0),(_,M)=>M.set(sp+72,frameOwner+4),
        (_,M)=>M.set(sp+72,0x04000000),(_,M)=>M.set(frameOwner,owner+4),
        (_,M)=>M.set(vector+4,child+4),(_,M)=>M.set(owner+40,f.live+96),
        (_,M,P)=>P.NO_CARTRIDGE=false,
    ]){
        const no=sample(mutate);
        assert.deepEqual([no.R[14],no.R[15],no.writes,no.ops],[link,compare,[],[]]);
    }
    for(const [address,op] of [[f.setup2,0x9b11],[f.setup2+18,0x6e9b],[f.pub2+6,0x66d2],
        [f.call2-2,0x4651],[f.call2-16,0x00ab]]){
        const bad=Buffer.from(f.rom);bad.writeUInt16LE(op,address);
        assert(!prepare(bad).sites.has(pc));
    }
}
console.log("PASS framed RTTI caller: two layouts, exact compare effects, 28 live fallbacks and 10 structural negatives");
