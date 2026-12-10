"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,output=process.argv[2];
const A=require("../gbfs-archive-lookup").classicGbfsLookup,M=require("../gbfs-member-lookup").classicGbfsMembers,
    C=require("../gbfs-effect-catalog").gbfsEffectCatalog;
const source=fs.readFileSync(output+"/gbfs-member-one.gba"),archive=0x2600,effect=archive+0x70,bank=archive+0x400;
for(const [id,base,marker] of [["one",0x1280,0x51],["two",0x14c0,0x6b]]){
    const src=Buffer.from(source),r=src,h=(p,v)=>r.writeUInt16LE(v,p),w=(p,v)=>r.writeUInt32LE(v>>>0,p);
    const p=base+40,imp=base+0x280,stub=base+0x400,refs=base+0x300;
    const seq=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,target)=>{const d=(target-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(p,reg,ref,value)=>{
        const d=ref-((p+4)&~3);assert.equal(d&3,0);assert.ok(d>=0&&d<=1020);
        h(p,0x4800|reg<<8|d>>>2);w(ref,value);
    };
    // Relocated independent producer with two version markers and package
    // members whose names differ from the authentic checkpoint.
    w(archive+16,0x498);w(archive+56,32);w(archive+60,0x70);
    w(archive+88,152);w(archive+92,0x400);
    [marker,2,2,0,1,1,1,0].forEach((v,i)=>w(effect+4*i,v));
    h(bank,3);h(bank+2,2);r.write("*maxmod*",bank+4);
    for(let i=0;i<5;i++){
        const off=32+24*i;w(bank+12+4*i,off);w(bank+off,16);
        r[bank+off+4]=i<3?1:0;r[bank+off+5]=24;
    }
    // The original archive finder still seeds the linked member leaf; a
    // separate fixture call gives the compiler verified reachable read PCs.
    bl(0x2a4,base-6);h(0x2a8,0xe7fe);h(stub,0x4770);
    const getter=0x500;
    lit(base-6,1,refs,ROM+0xd40);bl(base-4,getter);
    seq(base,0x1e04,0xd101,0,0,0x9e01,0x002a,0,0x0030,0,0,0x0030,0,0,
        0x9b03,0x619c,0,0,0,0,0);
    for(const q of [base+4,base+16,base+22,base+30])bl(q,stub);
    lit(base+12,1,refs+4,ROM+0xd40);lit(base+34,1,refs+8,ROM+0xd20);bl(base+36,getter);
    seq(p,0x6803,0x0006,0x2b00|marker,0xd101,0,0,0x9c01,0x002a,0x0020,0,0,0,0x0020,0,0,0xe7fe);
    bl(p+8,imp);lit(p+18,1,refs+12,ROM+0xd40);bl(p+20,stub);bl(p+26,stub);
    seq(imp,0x9c01,0x002a,0x0020,0,0,0,0x0020,0x0034,0,0,0x6873,0x3408,0x2b00,
        0xdd27,0x1e5a,0x2a08,0xd801,0,0,0x0022,0,0x4302,0x0752,0xd000,0xe0ad,
        0x360c,0x4286,0xd100,0xe0a9,0x085a,0x0007,0x4680,0x0026,0x2100,0x0010,0x469c,
        0xce0c,0x3101,0xc70c,0x4281,0xd1fa,0x4663,0x2601,0x0019,0x43b1,0x0089,0x4640,
        0x1862,0x4233,0xd001,0x6812,0x5042,0x009b,0x18e4,0xcc08,0xe7fe);
    lit(imp+6,1,refs+16,ROM+0xd40);lit(imp+40,0,refs+20,0x02000700);
    for(const q of [imp+8,imp+16,imp+34])bl(q,stub);
    const inspect=x=>C(x,M(x,A(x))),result=inspect(r);
    assert.deepEqual(result.plans,[{site:ROM+p,countSite:ROM+imp+20,marker,listCounts:[2,1,1],
        bankSamples:3,bankModules:2}]);
    for(const mutant of [
        x=>x.writeUInt16LE(0x6802,p),x=>x.writeUInt16LE(0x2b00|(marker+1),p+4),x=>x.writeUInt16LE(0x6872,imp+20),
        x=>x.writeUInt16LE(0xce08,imp+72),x=>x.writeUInt32LE(0xdeadbeef,effect+4),
        x=>x.writeUInt32LE(3,effect+8),x=>x.writeUInt32LE(2,effect+12),x=>x.writeUInt32LE(1,effect+28),
        x=>x.writeUInt32LE(2,effect+28),x=>x.writeUInt32LE(0x494e414d,bank+4),
        x=>x.writeUInt32LE(40,bank+12),x=>x.writeUInt32LE(0x1000,bank+32),
        x=>x.writeUInt8(0,bank+36),x=>x.writeUInt32LE(ROM+0xd20,refs),
    ]){
        const x=Buffer.from(r);mutant(x);assert.equal(inspect(x).plans.length,0);
    }
    const play=Buffer.from(r),setup=p+30,site=0x2100+(id==="two"?0x22:0),
        sourcePtr=0x03004180+(id==="two"?0x40:0),countPtr=sourcePtr+8;
    const ph=(p,v)=>play.writeUInt16LE(v,p),pw=(p,v)=>play.writeUInt32LE(v>>>0,p);
    const ps=(p,...ops)=>ops.forEach((op,i)=>ph(p+2*i,op));
    const pl=(p,reg,at,value)=>{ph(p,0x4800|reg<<8|((at-((p+4)&~3))/4));pw(at,value);};
    const pb=(p,target)=>{const d=(target-p-4)>>1;ps(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    ps(setup,0x2181,0x9e03,0x2001,0x0109,0x69b4,0,0,0x4b00,0x61f0,0x469b,0x2800,0xd100,
        0xe006,0x8822,0x9903,0x620c,0x624a,0x8862,0x628a,0x4a00,0x4693);
    pb(setup+10,stub);
    ps(site,0,0x6812,0x4294,0xd303,0x86a8,0xe010,0x46c0,0x46c0,0,
        0x6812,0x0016,0x8811,0x1864,0x2100,0x3403,0x00a4,0x58a2,0x3608,0x18b6);
    const wordsAt=(site+0x60)&~3;
    pl(site,2,wordsAt,countPtr);pl(site+16,2,wordsAt+4,sourcePtr);
    const proved=inspect(play),header=proved.sites.get(ROM+site+22),directory=proved.sites.get(ROM+site+32);
    assert.equal(proved.headerPlans.length,1);assert.ok(header&&directory);
    const evalSite=plan=>new Function('R','g','Program',
        `if(${plan.guard}){${plan.assignment};return true;}return false;`);
    const g={rw:a=>a===sourcePtr?ROM+bank:a===countPtr?2:0},P={NO_CARTRIDGE:true,ROM_LENGTH:r.length};
    for(let i=0;i<2;i++){
        const R=[];R[2]=R[6]=ROM+bank;R[4]=i;
        assert.ok(evalSite(header)(R,g,P));assert.equal(R[1],3);
        R[4]=4*(3+R[1]+i);
        assert.ok(evalSite(directory)(R,g,P));assert.equal(R[2],32+24*(3+i));
    }
    for(const x of [20,25,32,-1]){
        const R=[];R[2]=R[6]=ROM+bank;R[4]=x;
        assert.equal(evalSite(directory)(R,g,P),false);assert.equal(R[2],ROM+bank);
    }
    for(const [at,value,word] of [[site+6,0xd302,false],[site+32,0x58a3,false],
        [wordsAt,countPtr+4,true],[bank+12+3*4,0x10000,true]]){
        const bad=Buffer.from(play);
        if(word)bad.writeUInt32LE(value,at);else bad.writeUInt16LE(value,at);
        assert.ok(!inspect(bad).sites.has(ROM+site+32));
    }
    // Independent typed modules, deliberately different metadata and body addresses.
    const recordBytes=304,moduleOffsets=[104,416],bodyAt=moduleOffsets.map(x=>bank+x+8),
        entries=[[2,1,2,3,58,64,6,125],[3,2,1,2,16,128,5,144]],length=moduleOffsets[1]+8+recordBytes,
        meta=site+64,owner=0x02001000;
    pw(archive+16,0x400+length);pw(archive+88,length);
    for(const [i,off] of moduleOffsets.entries()){
        pw(bank+12+4*(3+i),off);pw(bank+off,recordBytes);
        play[bank+off+4]=0;play[bank+off+5]=24;
        entries[i].forEach((x,j)=>{play[bodyAt[i]+j]=x;});
        play[bodyAt[i]+76]=0;play[bodyAt[i]+77]=1;
        if(i)play[bodyAt[i]+78]=255;
    }
    pl(site,2,(site+0x180)&~3,countPtr);pl(site+16,2,(site+0x180&~3)+4,sourcePtr);
    ps(meta,0x616e,0,0,0x0032,0x7873,0x3215,0x32ff,0x78b1,0x60aa,0x001a,0x185b,
        0x3245,0x3345,0x0092,0x009b,0x18b2,0x18f3,0x2100,0x0028,0x60ea,0x612b,0,0,0x0028,
        0x79f1,0,0,0x2201,0x7973,0x712b,0x7933,0x762b,0x085b,0x4013,0x766b,0x79b3,0x716b);
    for(const off of [2,42,50])pb(meta+off,stub);
    const metadata=inspect(play);
    for(const [rel,fd,reg] of [[8,1,3],[14,2,1],[48,7,1],[56,5,3],[60,4,3],[70,6,3]]){
        const plan=metadata.sites.get(ROM+meta+rel);assert.ok(plan);
        for(let i=0;i<2;i++){
            const R=[];R[5]=owner;R[6]=ROM+bodyAt[i];
            const live={rw:a=>a===owner+20?R[6]:g.rw(a)};
            assert.ok(evalSite(plan)(R,live,P));assert.equal(R[reg],entries[i][fd]);
            assert.equal(evalSite(plan)(R,g,P),false);
            R[6]+=1;assert.equal(evalSite(plan)(R,live,P),false);
        }
    }
    for(const [at,val] of [[bodyAt[0],201],[bodyAt[0]+76,8],[bodyAt[0]+6,0]]){
        const bad=Buffer.from(play);bad[at]=val;
        const r=inspect(bad).sites.get(ROM+meta+8);
        assert.ok(r&&!r.assignment.includes((ROM+bodyAt[0]).toString(16))&&r.assignment.includes((ROM+bodyAt[1]).toString(16)));
    }
    const order=meta+0xd0,idx=(x)=>276+4*(x[1]+x[2]);
    ps(order,0xb570,0x0005,0x6942,0x352e,0x1853,0x334c,0x781b,0x060c,0x0e24,0x3101,0x2bfe,0xd0f7,
        0x2bff,0xd113,0x782b,0x2b01,0xd10e,0x7084,0,0,0x4b00,0x681b,0x2b00,0xd004,
        0x4a00,0x202b,0x7811,0,0,0xbc70,0xbc01,0x4700,0x7a11,0xe7e1,0x7084,0x6901,0x009b,
        0x5859,0x1853,0x5c52,0x70c2,0x2200,0x3301,0x8002,0x6243,0x6203,0x61c2,0xe7ec);
    pb(meta+42,order);pb(order+36,stub);pb(order+54,stub);
    for(const [i,a] of bodyAt.entries()){
        play.fill(255,a+76+entries[i][0],a+276);
        for(let j=0;j<entries[i][3];j++){pw(a+idx(entries[i])+4*j,300+j);play[a+300+j]=23+i+j;}
    }
    const ordered=inspect(play),asJS=plan=>evalSite({...plan,
        assignment:plan.assignment.replace(/\(int\)/g,'').replace(/charAt/g,'charCodeAt')});
    for(const i of [0,1]){
        const addr=ROM+bodyAt[i],R=[];R[0]=owner;R[2]=addr;R[1]=1;R[3]=addr+77;
        const live={rw:a=>a===owner+20?addr:g.rw(a)};
        assert.ok(asJS(ordered.sites.get(ROM+order+12))(R,live,P));assert.equal(R[3],1);
        R[1]=entries[i][0];R[3]=addr+76+R[1];
        assert.ok(asJS(ordered.sites.get(ROM+order+12))(R,live,P));assert.equal(R[3],255);
        R[1]++;R[3]++;
        assert.equal(asJS(ordered.sites.get(ROM+order+12))(R,live,P),false);
        R[1]=addr+idx(entries[i]);R[3]=4;
        assert.ok(asJS(ordered.sites.get(ROM+order+74))(R,live,P));assert.equal(R[1],301);
        R[3]=addr+301;
        assert.ok(asJS(ordered.sites.get(ROM+order+78))(R,live,P));assert.equal(R[2],24+i);
    }
    for(const [p2,badValue,wide] of [[bodyAt[0]+88,0,false],[bodyAt[0]+idx(entries[0]),0x42,true]]){
        const bad=Buffer.from(play);if(wide)bad.writeUInt32LE(badValue,p2);else bad[p2]=badValue;
        const r=inspect(bad).sites.get(ROM+order+12);
        assert.ok(r&&!r.guard.includes((ROM+bodyAt[0]).toString(16)));
    }
    const channel=meta+86;
    ps(channel,0x2b00,0xd018,0x4640,0x0033,0x0022,0x300c,0x330c,0x320f,0x1980,0x7819,
        0x3301,0x7011,0x3228,0x4298,0xd1f9,0x4641,0x0033,0x312c,0x332c,0x3402,0x1989,
        0x781a,0x3301,0x7022,0x3428,0x428b,0xd1f9);
    for(let m=0;m<2;m++)for(let ch=0;ch<32;ch++){
        play[bodyAt[m]+12+ch]=(m+1)*ch;
        play[bodyAt[m]+44+ch]=(m*32+2*ch)&255;
    }
    const channelPlan=inspect(play);
    for(const [rel,start,dst,stop] of [[18,12,1,0],[42,44,2,1]]){
        const plan=channelPlan.sites.get(ROM+channel+rel);
        assert.ok(plan);
        for(let m=0;m<2;m++)for(let ch=0;ch<32;ch++){
            const R=[];R[5]=owner;R[6]=ROM+bodyAt[m];R[8]=32;R[3]=R[6]+start+ch;
            R[4]=0x02005500;R[2]=R[4]+15+40*ch;R[stop]=R[6]+start+R[8];
            const live={rw:a=>a===owner+20?R[6]:g.rw(a)};
            assert.ok(asJS(plan)(R,live,P));assert.equal(R[dst],play[bodyAt[m]+start+ch]);
            R[8]=33;assert.equal(asJS(plan)(R,live,P),false);
            R[8]=32;R[3]=R[6]+start+32;assert.equal(asJS(plan)(R,live,P),false);
        }
    }
    // Split-block/late-call controls: changing the live bank, module owner,
    // loop extent or volume destination must not apply a typed source read.
    // Use the same guarded-memory composition that preserves the original
    // LDRB. The original STRB/ADC/CMP/conditional branch are not replaced.
    const guarded=require("../guarded-memory").createGuardedMemory();
    for(const [rel,start,dst,stop] of [[18,12,1,0],[42,44,2,1]]){
        const pc=ROM+channel+rel,plan=channelPlan.sites.get(pc),
            assignment=plan.assignment.replace(/\(int\)/g,"").replace(/charAt/g,"charCodeAt");
        const lowered=guarded.lower(`R[${dst}]=g.rb(R[3]);`,[["gbfs",[{...plan,assignment}]]],pc);
        const invoke=new Function("R","g","Program","CPSR",lowered+"return CPSR;");
        const registers=()=>{
            const R=Array(16).fill(0),ch=2;
            R[5]=owner;R[6]=ROM+bodyAt[0];R[8]=7;R[3]=R[6]+start+ch;
            R[4]=0x02005500;R[2]=R[4]+15+40*ch;R[stop]=R[6]+start+R[8];
            return R;
        };
        const baseline=(R)=>({[sourcePtr]:ROM+bank,[countPtr]:2,[owner+20]:R[6]});
        const cases=[
            ["wrong bank pointer",null,(m)=>{m[sourcePtr]+=4;}],
            ["wrong module count",null,(m)=>{m[countPtr]=1;}],
            ["another owner's module",null,(m)=>{m[owner+20]=ROM+bodyAt[1];}],
            ["unrecognized module body",(R)=>{R[6]+=4;R[3]+=4;R[stop]+=4;},null],
            ["non-WRAM object",(R)=>{R[5]=ROM+0xd00;},null],
            ["unaligned object",(R)=>{R[5]+=2;},null],
            ["wrong loop limit",(R)=>{R[stop]++;},null],
            ["negative source index",(R)=>{R[3]=R[6]+start-1;},null],
            ["disabled channel count",(R)=>{R[8]=0;},null],
            ["cartridge-backed mode",null,null,{...P,NO_CARTRIDGE:false}],
            ["wrong image length",null,null,{...P,ROM_LENGTH:P.ROM_LENGTH+1}],
        ];
        if(rel===18)cases.push(["wrong volume destination stride",(R)=>{R[2]+=40;},null]);
        for(const [label,regChange,ramChange,identity=P] of [["valid",null,null],...cases]){
            const R=registers();regChange?.(R);const mem=baseline(R);ramChange?.(mem);
            const reads=[],state=R.slice(),flags=0xa000003f;
            const live={rw:a=>mem[a]??0,rb:a=>{reads.push(a);return 251;}};
            assert.equal(invoke(R,live,identity,flags),flags,label+" touches flags");
            assert.deepEqual(reads,label==="valid"?[]:[state[3]],label+" original source address");
            state[dst]=label==="valid"?play[bodyAt[0]+start+2]:251;
            assert.deepEqual(R,state,label+" changed registers beyond LDRB destination");
        }
        const invalidBranch=Buffer.from(play);invalidBranch.writeUInt16LE(0xd118,channel+2);
        assert.ok(!inspect(invalidBranch).sites.has(pc),"mutated CC must not claim the channel loop");
    }
    const invalidChannel=Buffer.from(play);invalidChannel.writeUInt16LE(0x3227,channel+24);
    assert.ok(!inspect(invalidChannel).sites.has(ROM+channel+18));
    const invalidVolume=Buffer.from(play);invalidVolume[bodyAt[0]+12]=65;
    assert.ok(!inspect(invalidVolume).sites.get(ROM+channel+18).guard.includes((ROM+bodyAt[0]).toString(16)));
    const save=(id,reject)=>{
        fs.writeFileSync(`${output}/gbfs-effect-${id}.gba`,r);
        fs.writeFileSync(`${output}/gbfs-effect-${id}.expect`,[ROM+p,ROM+imp+20,ROM+effect,marker,2,reject].join(" ")+"\n");
    };
    save(id,0);
    if(id==="one"){w(effect+12,3);save("reject",1);}
}
console.log("PASS two relocations and markers; GBFS lists and Maxmod geometry, wrong IDs, malformed banks and code alternatives refused; two isolated module header/directory/metadata/order/channel consumers");
