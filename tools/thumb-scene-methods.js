"use strict";
const find=require("./halfword-candidates");
const {translateThumb}=require("./arm.js");
const {proveOwnedReturn,proveOwnedInitialization}=require("./thumb-owned-return");
const {proveEmptySliceInit}=require("./thumb-empty-slice-init");
const {proveOwnedClearVeneer}=require("./thumb-owned-clear-veneer");
const ROM=0x08000000,HEADER=0xc0,hex=x=>"0x"+x.toString(16);

// C++ address points are not raw tables. Prove a typed object producer,
// then emit only the methods accessed by proved lifecycle corridors.
function prepare(rom,crtBanks=[]){
    const sites=new Map(),copied=new Map(),copiedCalls=new Map(),tables=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fit=(p,n)=>Number.isInteger(p)&&p>=HEADER&&p+n<=rom.length;
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((x,i)=>h(p+i*2)===x);
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?w(q):null;
    };
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const b=p=>fit(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    const first=(ptr,impl=false)=>{
        if(!(ptr&1))return false;
        const p=ptr-ROM-1;
        if(!fit(p,4))return false;
        const op=h(p);
        return ((op&0xfe00)===0xb400||(op&0xf800)===0x4800||!impl&&(op===0x4770||(op&0xf800)===0x2000))&&
            translateThumb(op,ptr-1,h(p+2))!==null;
    };
    function name(ptr){
        const p=ptr-ROM;
        if(!fit(p,3))return false;
        let n=0,i=0;
        while(i<3&&fit(p+i,1)&&rom.readUInt8(p+i)>=48&&rom.readUInt8(p+i)<=57){
            n=n*10+rom.readUInt8(p+i++)-48;
        }
        if(!i||!n||n>96||!fit(p+i,n+1)||rom.readUInt8(p+i+n)!==0)return false;
        for(let j=0;j<n;j++){
            const v=rom.readUInt8(p+i+j);
            if(!(v>=65&&v<=90||v>=97&&v<=122||v===95||j>0&&v>=48&&v<=57))return false;
        }
        return true;
    }
    function vtable(v,allowAbstract=false){
        const p=v-ROM;
        if((p&3)||!fit(p-8,52)||w(p-8)!==0)return null;
        const type=w(p-4)-ROM;
        if((type&3)||!fit(type,12)||type>=p-8&&type<p+44||!fit(w(type)-ROM,4)||!name(w(type+4)))return null;
        const parent=w(type+8)-ROM;
        if((parent&3)||!fit(parent,8)||parent===type||parent>=p-8&&parent<p+44||
            !fit(w(parent)-ROM,4)||!name(w(parent+4))||w(parent+4)===w(type+4))return null;
        for(let i=0;i<11;i++){
            const t=w(p+4*i),off=(t&~1)-ROM;
            if(allowAbstract&&i>=9&&w(p+36)===0&&w(p+40)===0)continue;
            if(!first(t,i===3||i===10)||off>=p-8&&off<p+44)return null;
        }
        return {irq:w(p),replace:w(p+12),release:w(p+40),
            update:first(w(p+4),true)?w(p+4):null,type,parent};
    }
    let scanned=0;
    for(const p of find(rom,0xffff,0x6023,HEADER+20,rom.length-21)){
        if(++scanned>65536)return {tables:new Map(),sites,copied};
        // Allocated object r4: publish offset-zero vptr, initialize +4 to
        // own interior +12, then zero a run of shared bool member fields.
        if(!eq(p+2,0x0023,0x330c,0x2500,0x6063,0x232c,0x0021,0x7325,0x54e5,0x331c,0x54e5)||
            !eq(p-20,0xb5c0,0x0028)||!eq(p-12,0x0004,0x002a,0x2100))continue;
        // R0 is the allocator result copied to callee-saved R4 before the
        // clearing veneer. Check the allocator wrapper and the veneer, not
        // just that two BL encodings happen to point inside the image.
        const allocation=bl(p-16),clear=bl(p-6);
        if(!eq(allocation,0xb510,0x1e04,0xd100,0x3401,0x0020)||
            !fit(bl(allocation+10),2)||!eq(allocation+14,0x2800,0xd002,0xbc10,0xbc02,0x4708)||
            !eq(clear,0x4778,0xe7fd)||!fit(clear+4,4)||w(clear+4)!==0xe51ff004)continue;
        const base=lit(p-2,3);
        if(base===null||tables.has(base))continue;
        const proof=vtable(base);
        if(proof)tables.set(base,proof);
        if(tables.size>12)return {sites,tables:new Map(),copied};
    }
    // Derived list objects install their base address point while
    // initializing two subobjects, then publish a different address
    // point on the SAME allocator-owned receiver before returning it.
    for(const p of find(rom,0xffff,0x6022,HEADER+0x86,rom.length-36)){
        if(!eq(p-0x86,0xb570,0x2586,0x006d,0x0028)||!eq(p-0x7a,0x0004,0x002a,0x2100)||
            !eq(p-0x6e,0x6023,0x230c,0x6063,0x3b09,0x6123,0x0023,0x0020)||
            !eq(p-6,0x3204,0x50a5)||!eq(p,0x6022,0x22ec,0x0021,0x52a3,0x0023,0x31f8,0x33f0,0x3204,
                0x50a1,0x605d,0x23f8,0x54e5,0x3310,0x0020,0x54e5,0xbc70,0xbc02,0x4708))continue;
        const alloc=bl(p-0x7e),clear=bl(p-0x74),sub=bl(p-0x4c);
        if(!eq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020)||!fit(bl(alloc+10),2)||
            !eq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708)||!eq(clear,0x4778,0xe7fd)||
            !fit(clear+4,4)||w(clear+4)!==0xe51ff004||!fit(sub,2)||bl(p-0x38)!==sub)continue;
        const base=lit(p-2,2),superPoint=lit(p-0x70,3);
        if(base===null||superPoint===null||base===superPoint||tables.has(base))continue;
        const proof=vtable(base),superClass=vtable(superPoint);
        if(!proof||!superClass||proof.parent!==superClass.type)continue;
        proof.superPoint=superPoint;
        proof.superReplace=superClass.replace;
        const update=w(base-ROM+4)-ROM-1;
        // Derived update uses a genuine Thumb framed entry after loading
        // a byte-field index (not a veneer or a data pointer).
        if(eq(update,0x23ed,0xb5f0,0x5cc3,0x0004,0xb087,0x2b00,0xd103))
            proof.update=ROM+update+1;
        tables.set(base,proof);
        if(tables.size>12)return {sites,tables:new Map(),copied};
    }
    // Compact derived layout: same base initialization/ownership,
    // but an immediate allocation and a different final vptr register.
    for(const p of find(rom,0xffff,0x6023,HEADER+0x88,rom.length-10)){
        if(!eq(p-0x88,0xb570,0x20f0)||!eq(p-0x80,0x0004,0x22f0,0x2100)||
            !eq(p-0x74,0x6023,0x230c,0x6063,0x3b09,0x6123,0x0023,0x0020)||
            !eq(p-14,0x50a1,0x3204,0x50a5,0x3204,0x54a3)||
            !eq(p-2,0x0020,0x6023,0xbc70,0xbc02,0x4708))continue;
        const alloc=bl(p-0x84),clear=bl(p-0x7a),sub=bl(p-0x52);
        if(!eq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020)||!fit(bl(alloc+10),2)||
            !eq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708)||!eq(clear,0x4778,0xe7fd)||
            !fit(clear+4,4)||w(clear+4)!==0xe51ff004||!fit(sub,2)||bl(p-0x3e)!==sub)continue;
        const base=lit(p-4,3),superPoint=lit(p-0x76,3);
        if(base===null||superPoint===null||base===superPoint||tables.has(base))continue;
        const proof=vtable(base),superClass=vtable(superPoint);
        if(!proof||!superClass||proof.parent!==superClass.type)continue;
        proof.superPoint=superPoint;proof.superReplace=superClass.replace;
        tables.set(base,proof);
        if(tables.size>12)return {sites,tables:new Map(),copied};
    }
    // Nested option lists have a further address point. Recover the
    // precise zero-offset publications, not names or game-specific IDs.
    for(const p of find(rom,0xffff,0x6023,HEADER+0x2ae,rom.length-20)){
        if(!eq(p-0x2ae,0xb5f0,0x25bc,0x46c6,0x006d,0xb500,0x0028)||
            !eq(p-0x29e,0x0004,0x002a,0x2100)||
            !eq(p-0x292,0x6023,0x230c,0x6063,0x3b09,0x6123,0x0023,0x0020)||
            !eq(p-0xae,0x6023,0x23bc,0x2200,0x005b,0x50e5,0x3304,0x50e5,0x3304,0x50e5)||
            !eq(p-14,0x605d,0x2387,0x4642,0x009b,0x54e2)||
            !eq(p-2,0x0020,0x6023,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf8,0xbc02,0x4708))continue;
        const alloc=bl(p-0x2a2),clear=bl(p-0x298);
        if(!eq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020)||!fit(bl(alloc+10),2)||
            !eq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708)||
            !eq(clear,0x4778,0xe7fd)||!fit(clear+4,4)||w(clear+4)!==0xe51ff004)continue;
        const base=lit(p-4,3),superPoint=lit(p-0xb0,3),ancestor=lit(p-0x294,3);
        if(base===null||superPoint===null||ancestor===null||new Set([base,superPoint,ancestor]).size!==3||
            tables.has(base)||lit(p-0x182,3)!==ancestor)continue;
        const proof=vtable(base),superClass=vtable(superPoint,true),grand=vtable(ancestor,true);
        if(!proof||!superClass||!grand||proof.parent!==superClass.type||superClass.parent!==grand.type)continue;
        proof.superPoint=superPoint;proof.superReplace=superClass.replace;proof.optionAncestor=ancestor;
        const update=w(base-ROM+4)-ROM-1;
        if(eq(update,0x22c4,0xb5f0,0x0052,0x5883,0x0004,0xb087,0x2b00,0xdd12))
            proof.update=ROM+update+1;
        tables.set(base,proof);
        if(tables.size>12)return {sites,tables:new Map(),copied};
    }
    const largeScenes=new Map();
    for(const p of find(rom,0xffff,0xc608,HEADER+26,rom.length-29)){
        const ctor=p-26,alloc=bl(p-8),v=lit(p-2,3),proof=v===null?null:vtable(v);
        if(!proof||largeScenes.has(v)||
            !eq(ctor,0xb5f0,0x46de,0x4657,0x464e,0x4645,0x20cc,0xb5e0,0x00c0,0xb083)||
            !eq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020)||!fit(bl(alloc+10),2)||
            !eq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708)||!eq(p-4,0x0006)||
            !eq(p+2,0x23a4,0x005b,0x469b)||lit(p+8,3)===null||
            !eq(p+10,0x4698,0x2328,0x469a,0x331c,0x0005,0x2400,0x4699)||
            lit(p+24,7)===null||!eq(p+26,0x4483,0x0033,0x3308,0x0030,0x6033))continue;
        const method=proof.replace-ROM-1;
        if(!eq(method,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0)||lit(method+12,4)===null||
            !eq(method+14,0x44a5,0x0004)||!fit(bl(method+18),2)||
            lit(method+22,3)===null||!eq(method+24,0x781b,0x2b00,0xd000)||!fit(b(method+30),2))continue;
        const irq=proof.irq-ROM-1;
        const draw=eq(irq,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0)&&
            lit(irq+12,4)!==null&&eq(irq+14,0x6803,0x44a5,0x689b,0x4683)&&fit(bl(irq+22),2)&&
            eq(irq+26,0x2800,0xd106)?proof.irq:null;
        const u=proof.update===null?-1:proof.update-ROM-1,clock=lit(u,2),settings=lit(u+12,2);
        const slot=a=>a!==null&&a>=0x03000000&&a<=0x03007ffc&&!(a&3);
        const update=slot(clock)&&slot(settings)&&clock!==settings&&
            eq(u+2,0x6d53,0x3301,0xb510,0x6553,0x2330)&&
            eq(u+14,0x5cd1,0x0004,0x2900,0xd10a,0x23a4,0x005b,0x5ce3,0x0020,0x2b00,0xd011)&&
            fit(bl(u+34),2)?proof.update:null;
        // A deleting destructor republishes this exact address point
        // before cleaning owned members and releases the same allocator
        // object's full immediate size (large scene constructor above).
        const d=proof.release-ROM-1,cleanup=bl(d+10),deallocate=bl(d+0x52);
        const release=eq(d,0xb570,0x0006,0x0035)&&lit(d+6,3)===v&&eq(d+8,0x6003)&&
            proof.release!==proof.replace&&cleanup===w(v-ROM+16)-ROM-1&&fit(cleanup,2)&&
            fit(deallocate,2)&&bl(d+0x24)===deallocate&&bl(d+0x44)===deallocate&&
            eq(d+0x4c,0x21cc,0x0030,0x00c9)&&eq(d+0x56,0x0030,0xbc70,0xbc02,0x4708)
            ?proof.release:null;
        largeScenes.set(v,{replace:proof.replace,irq:draw,update,release});
        if(largeScenes.size>16){largeScenes.clear();break;}
    }
    // An independently allocated derived scene may initialize a bounded
    // set of empty owned subobjects before its final vptr publication.
    // Keep the original writes/BLs. Add only the dispatch +12 candidate
    // below, and still require the live receiver and its owned field.
    let inspected=0;
    const constructors=new Map(), ambiguous=new Set();
    for(const entry of find(rom,0xffff,0xb5f0,HEADER,rom.length-32)){
        if(++inspected>8192){constructors.clear();break;}
        if(!fit(entry,32)||(h(entry+2)&0xff00)!==0x2500||
            !eq(entry+4,0x46c6,0x006d,0xb500,0x0028)||
            !eq(entry+16,0x0004,0x002a,0x2100)||!eq(entry+28,0x6023))continue;
        const bytes=(h(entry+2)&255) << ((h(entry+6)>>6)&31),alloc=bl(entry+12),parentPoint=lit(entry+26,3);
        if(bytes<32||parentPoint===null||!eq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020)||
            !fit(bl(alloc+10),2)||!eq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708))continue;
        const parent=vtable(parentPoint,true);
        if(!parent)continue;
        const limit=Math.min(rom.length-16,entry+514);
        for(let tail=entry+30;tail<=limit;tail+=2){
            if(!eq(tail+2,0x0020,0x6023,0xbc80,0x46b8,0xbcf0,0xbc02,0x4708))continue;
            const point=lit(tail,3),proof=point===null?null:vtable(point);
            if(!proof||point===parentPoint||proof.parent!==parent.type||
                tables.has(point)||largeScenes.has(point)||ambiguous.has(point))continue;
            const end=tail+16;
            const own=proveOwnedReturn(rom,tail,end,{
                ownerReg:4,stack:["saved","saved","saved","saved","saved","return"],
                allowAddressPoint:v=>v===point,
            });
            if(!own)continue;
            const accepted=proveOwnedInitialization(rom,entry+18,tail,{
                ownerReg:4,bytes,ownerInR0:true,sizeReg:5,
                allowCall:({site,target,args,wordAt})=>{
                    if(site===entry+22)
                        return proveOwnedClearVeneer(rom,target,crtBanks,{
                            receiver:args[0],fill:args[1],bytes:args[2],extent:bytes});
                    const receiver=args[0]?.ownedOffset;
                    if(!Number.isInteger(receiver)||receiver<12)return false;
                    return proveEmptySliceInit(rom,target,{bytes,receiver,
                        pointer:wordAt(receiver)?.ownedOffset,begin:args[1],end:args[2],extra:args[3]});
                },
            });
            if(!accepted||accepted.calls.length<2||accepted.calls.length>8||
                accepted.calls[0].site!==entry+22||
                accepted.stores[0]?.site!==entry+28||
                accepted.stores[0]?.offset!==0||accepted.stores[0]?.width!==4||
                accepted.stores.slice(1).some(store=>store.offset<4))continue;
            // Duplicate independent producers make the structural
            // authority ambiguous. Drop just this new family rather
            // than disturbing the earlier exact proven corridors.
            if(constructors.has(point)){
                constructors.delete(point);
                ambiguous.add(point);
            }else constructors.set(point,{
                replace:proof.replace,irq:null,update:null,release:null,ownedBytes:bytes,
                parentPoint,allocator:alloc,
            });
            break;
        }
        if(constructors.size+ambiguous.size>12){
            constructors.clear();
            break;
        }
    }
    for(const [point,proof] of constructors)largeScenes.set(point,proof);
    const hsmFactories=stateFactoryLifecycle(rom,{fit,eq,lit,bl,b,first,w,h});
    if(!tables.size&&!largeScenes.size){
        const p=selectorRows(rom);
        for(const [at,plan] of hsmFactories)if(!p.has(at))p.set(at,plan);
        return {sites:p,tables,copied};
    }
    const ram=(r,n)=>`(R[${r}]&3)==0&&((R[${r}]>=0x02000000&&R[${r}]<=${hex(0x02040000-n)})||`+
        `(R[${r}]>=0x03000000&&R[${r}]<=${hex(0x03008000-n)}))`;
    for(const [base,proof] of largeScenes){
        if(proof.irq===null)continue;
        const draw=proof.irq-ROM-1,at=draw+18,target=w(base-ROM+8),leaf=target-ROM-1;
        if(!(target&1)||!eq(bl(at+4),0x4718)||
            !eq(leaf,0xb5f0,0x4645,0x46de,0x4657,0x464e,0x2360,0xb5e0)||
            lit(leaf+14,5)===null||!eq(leaf+16,0x5ceb,0x0004,0xb08d,0x2b00,0xd000)||!fit(b(leaf+26),2))continue;
        const prior=sites.get(ROM+at),group=prior?.inheritedOptions??[];
        if(prior&&!prior.inheritedOptions)continue;
        const check=`R[3]==${hex(base)}&&${ram(0,4)}&&g.rw(R[0])==R[3]`;
        group.push({base,check,target});
        sites.set(ROM+at,{code:`R[3]=${group.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+8);`,
            targets:new Set(group.map(x=>x.target)),inheritedOptions:group});
    }
    for(const p of find(rom,0xffff,0x68db,HEADER+40,rom.length-6)){
        // Saved publication owner, same +24 field loaded for the old
        // receiver (null-checked) and stored for the new receiver.
        if(!eq(p-40,0x465b,0x6998,0x2800,0xd003,0x6803,0x6a9b)||
            !eq(p-16,0x0020,0x69e3,0x3010)||!eq(p-24,0x69a3,0x2b00,0xd100)||!eq(p-6,0x465b,0x6198,0x6803))continue;
        // CBZ-shaped compare/BNE followed by B must bypass both the
        // virtual call and publication, into a separate bounded tail.
        const skip=b(p-18);
        if(skip<p+6||skip-p>2048||!fit(bl(skip),2)||!eq(skip+4,0x2107)||!fit(bl(skip+6),2))continue;
        const resume=b(skip+10);
        if(resume<=p+6||resume>=skip||skip-resume>128||!fit(resume,2))continue;
        const old=p-30,thunk=bl(p+2);
        if(!eq(thunk,0x4718)||bl(old+2)!==thunk||bl(p-6-4)!==thunk)continue;
        for(const [at,offset,field] of [[p,12,"replace"],[old,40,"release"]]){
            const natural=`g.rw(R[3]+${offset})`,targets=new Set(),terms=[];
            for(const [base,proof] of tables){terms.push(`R[3]==${hex(base)}?${hex(proof[field])}:`);targets.add(proof[field]);}
            for(const [base,scene] of largeScenes){
                const target=scene[field];
                if(target===null)continue;
                terms.push(`(R[3]==${hex(base)}&&${ram(11,28)}&&${ram(0,scene.ownedBytes??4)}&&g.rw(R[11]+24)==R[0]&&g.rw(R[0])==R[3])?${hex(target)}:`);
                targets.add(target);
            }
            if(terms.length)sites.set(ROM+at,{code:`R[3]=${terms.join("")}${natural};`,targets});
        }
        if(sites.size>64)return {sites:new Map(),tables,copied};
    }
    // Separate update corridor: the same published child is loaded from
    // owner's +24 and slot +4 is fetched before the exact BX r3 thunk.
    // Prove a local predecessor which checks the scheduler field and
    // branches into this corridor, not just a coincidental LDR +4 pattern.
    for(const p of find(rom,0xffff,0x685b,HEADER+6,rom.length-15)){
        if(!eq(p-6,0x465b,0x6998,0x6803,0x685b)||!eq(bl(p+2),0x4718)||
            (h(p+6)&0xff00)!==0x4b00||!eq(p+8,0x881e,0x464b))continue;
        let predecessors=0;
        for(let q=p+22;q+2<=Math.min(rom.length,p+512);q+=2){
            if(b(q)===p-6&&eq(q-6,0x6e6a,0x2a00,0xd100)&&fit(bl(q-10),2))predecessors++;
        }
        if(predecessors!==1)continue;
        const terms=[],targets=new Set(),live=`${ram(11,28)}&&${ram(0,4)}&&g.rw(R[11]+24)==R[0]&&g.rw(R[0])==R[3]`;
        for(const [base,proof] of [...tables,...largeScenes]){
            if(proof.update===null)continue;
            terms.push(`R[3]==${hex(base)}?${hex(proof.update)}:`);targets.add(proof.update);
        }
        if(terms.length)sites.set(ROM+p,{code:`R[3]=(${live})?(${terms.join("")}g.rw(R[3]+4)):g.rw(R[3]+4);`,targets});
        if(sites.size>64)return {sites:new Map(),tables,copied};
    }
    // A concrete update may compare a slot to a direct implementation,
    // retaining the indirect call for a different live receiver. Prove
    // the entry, exact operand and both sides of the devirtualization.
    for(const [base,proof] of tables){
        if(proof.update===null)continue;
        const p=proof.update-ROM-1,at=p+20,t=w(base-ROM+8);
        if(!eq(p,0xb570,0x0004,0x2501)||lit(p+6,3)===null||
            !eq(p+8,0xb09a,0x701d)||!fit(bl(p+12),2)||!eq(at-4,0x6823)||
            lit(at-2,2)!==t||!eq(at,0x689b,0x4293)||!fit(at+4,2))continue;
        const op=h(at+4),slow=at+8+((op<<24)>>23);
        if((op&0xff00)!==0xd100||slow<=at+8||!eq(slow,0x0020)||
            !eq(bl(slow+2),0x4718)||!eq(slow+6,0x2800)||
            !fit(slow+8,2)||(h(slow+8)&0xff00)!==0xd000)continue;
        const yes=slow+12+((h(slow+8)<<24)>>23),no=b(slow+10);
        if(yes<=at+6||yes>=slow||no<=at+6||no>=slow||yes===no)continue;
        // A shared implementation may have more than one independently
        // proved address point, but must agree on the comparison target.
        const prior=sites.get(ROM+at);
        const exact=`R[3]==${hex(base)}&&R[2]==${hex(t)}&&${ram(4,4)}&&g.rw(R[4])==R[3]`;
        const terms=prior&&prior.receiverTerms?[...prior.receiverTerms,exact]:[exact];
        if(prior&&!prior.receiverTerms)continue;
        sites.set(ROM+at,{code:`R[3]=(${terms.map(x=>"("+x+")").join("||")})?${hex(t)}:g.rw(R[3]+8);`,
            receiverTerms:terms,targets:new Set([t])});
    }
    // A derived scene delegates its replacement to the base, whose
    // method invokes the identical inherited stack-builder at slot +44.
    // Do not treat the rest of the address point as a readable table.
    for(const [base,proof] of tables){
        if(proof.superPoint===undefined||!fit(base-ROM,48)||!fit(proof.superPoint-ROM,48))continue;
        const current=proof.replace-ROM-1,parent=proof.superReplace-ROM-1,at=parent+0x64,
            target=w(base-ROM+44),superTarget=w(proof.superPoint-ROM+44);
        const builder=fn=>eq(fn-ROM-1,0xb5f8,0x4657,0x464e,0x2300,0x46de,0x4645,0xb5e0,0x6000,0x6083);
        if(!first(target,true)||!(target===superTarget||current===parent&&builder(target)&&builder(superTarget))||
            !(current===parent||eq(current+0x66,0x23ed,0x2200,0x54fa,0x0038)&&bl(current+0x6e)===parent)||
            !eq(parent,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0xb09f,0x0004)||
            !eq(at-10,0xab18,0x469a,0x6823,0x0021,0x4650,0x6adb)||
            !eq(at+6,0x2324,0x4698,0x44a0,0x4640)||!eq(bl(at+2),0x4718)||bl(at-14)!==bl(at+2))continue;
        const check=`R[3]==${hex(base)}&&R[1]==R[4]&&R[0]==R[13]+96&&${ram(13,112)}&&${ram(4,4)}&&g.rw(R[4])==R[3]`;
        const prior=sites.get(ROM+at),options=prior?.inheritedOptions??[];
        if(prior&&!prior.inheritedOptions)continue;
        options.push({base,check,target});
        sites.set(ROM+at,{code:`R[3]=${options.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+44);`,
            targets:new Set(options.map(x=>x.target)),inheritedOptions:options});
    }
    // After object construction and uploads, the same base method
    // passes that exact stack area to a second inherited finalizer.
    for(const [base,proof] of tables){
        if(proof.superPoint===undefined||!fit(base-ROM,52)||!fit(proof.superPoint-ROM,52))continue;
        const parent=proof.superReplace-ROM-1,build=parent+0x64,at=parent+0x33e,target=w(base-ROM+48),
            leaf=target-ROM-1;
        if(!sites.get(ROM+build)?.inheritedOptions?.some(o=>o.base===base)||
            !(target&1)||!eq(leaf,0x0003,0xb510,0x0004)||!eq(leaf+8,0x3308,0x6003)||
            !(w(proof.superPoint-ROM+48)===target&&lit(leaf+6,1)!==null||
                proof.replace===proof.superReplace&&lit(leaf+6,2)!==null)||
            !eq(at-6,0x801a,0x6823,0x4650,0x6b1b,0x0021)||bl(at+4)!==bl(build+2)||
            !eq(at+8,0x4653,0x9818,0x685d,0xab1a,0x4298,0xd004))continue;
        const emit=(at,assignmentOrder)=>{
            const check=`R[3]==${hex(base)}&&R[10]==R[13]+96&&${assignmentOrder}&&${ram(13,112)}&&${ram(4,4)}&&g.rw(R[4])==R[3]`;
            const prior=sites.get(ROM+at),options=prior?.inheritedOptions??[];
            if(prior&&!prior.inheritedOptions)return;
            options.push({base,check,target});
            sites.set(ROM+at,{code:`R[3]=${options.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+48);`,
                targets:new Set(options.map(x=>x.target)),inheritedOptions:options});
        };
        emit(at,"R[0]==R[10]");
        const alternative=parent+0x442;
        if(eq(alternative-4,0x6823,0x0021,0x6b1b,0x4650)&&bl(alternative+4)===bl(build+2)&&
            eq(alternative+8,0x2020)&&fit(bl(alternative+10),2)&&
            eq(alternative+14,0x0005,0x4651,0x3008)&&fit(bl(alternative+20),2))
            emit(alternative,"R[1]==R[4]");
    }
    // An IRQ wrapper delegates to the base and the renderer can
    // override one of its virtual operations. Match the owned byte
    // selector and unchanged this, not a uniform run of vtable slots.
    for(const [base,proof] of tables){
        if(proof.superPoint===undefined||!fit(base-ROM,64)||!fit(proof.superPoint-ROM,64))continue;
        const parent=w(proof.superPoint-ROM)-ROM-1,wrapped=proof.irq-ROM-1,
            target=w(base-ROM+60),leaf=target-ROM-1;
        const same=wrapped===parent&&target===w(proof.superPoint-ROM+60);
        if(!(same||eq(wrapped,0xb510)&&bl(wrapped+2)===parent&&eq(wrapped+6,0xbc10,0xbc01,0x4700))||
            !eq(parent,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0xb095,0x4683)||
            !first(w(proof.superPoint-ROM+60),true)||!(target&1)||
            !(same||eq(leaf,0xb5f0,0x46d6,0x464f,0x4646,0x23ed,0xb5c0,0x5ccb,0x0004,0xb086,0x2b00,0xd110)))continue;
        const reads=[];
        for(let at=parent+24;at+24<Math.min(rom.length,parent+0x400);at+=2){
            if(eq(at-14,0x23ec,0x465a,0x5cd3,0x2b00,0xd035,0x6813,0x4659,0x6bdb,0xa808)&&
                eq(bl(at+4),0x4718)&&eq(at+8,0x465b,0x9a09,0x6cdb,0x429a))reads.push(at);
        }
        if(reads.length!==1)continue;
        const at=reads[0],prior=sites.get(ROM+at),options=prior?.inheritedOptions??[];
        if(prior&&!prior.inheritedOptions)continue;
        const check=`R[3]==${hex(base)}&&R[1]==R[11]&&R[2]==R[11]&&${ram(11,237)}&&g.rw(R[11])==R[3]&&g.rb(R[11]+236)!=0`;
        options.push({base,check,target});
        sites.set(ROM+at,{code:`R[3]=${options.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+60);`,
            targets:new Set(options.map(x=>x.target)),inheritedOptions:options});
    }
    // A derived update uses the same base menu update, but overrides
    // the bounded extent used by the active list cursor.
    for(const [base,proof] of tables){
        if(proof.superPoint===undefined||proof.update===null||!fit(base-ROM,56)||!fit(proof.superPoint-ROM,56))continue;
        const parent=w(proof.superPoint-ROM+4)-ROM-1,wrapped=proof.update-ROM-1,
            target=w(base-ROM+52),leaf=target-ROM-1,baseExtent=w(proof.superPoint-ROM+52);
        const same=wrapped===parent&&target===baseExtent;
        if(!(same||eq(wrapped+22,0x0020)&&bl(wrapped+24)===parent)||
            !eq(parent,0xb5f0,0x46de,0x4657,0x464e,0x4645,0x2201,0xb5e0)||
            !(target&1)||!(baseExtent&1)||!eq(baseExtent-ROM-1,0x2098,0x4770)||
            !(same||eq(leaf,0x23ed,0x5cc3,0x425a,0x4153,0x2094,0x425b,0x4018,0x3004,0x4770)))continue;
        const reads=[];
        for(let at=parent+24;at+18<Math.min(rom.length,parent+0x300);at+=2){
            if(eq(at-16,0x0059,0x18c9,0x0089,0x18c9,0x9b00,0x18cd,0x683b,0x0038,0x6b5b)&&
                eq(bl(at+2),0x4718)&&eq(at+6,0x2107,0x9b01,0x681b,0x6e22,0x9303,0x599b))reads.push(at);
        }
        if(reads.length!==1)continue;
        const at=reads[0],prior=sites.get(ROM+at),options=prior?.inheritedOptions??[];
        if(prior&&!prior.inheritedOptions)continue;
        const check=`R[3]==${hex(base)}&&R[0]==R[7]&&${ram(7,238)}&&g.rw(R[7])==R[3]`;
        options.push({base,check,target});
        sites.set(ROM+at,{code:`R[3]=${options.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+52);`,
            targets:new Set(options.map(x=>x.target)),inheritedOptions:options});

        // Independently prove the exit hook of the same update method.
        const finish=w(base-ROM+8),finishLeaf=finish-ROM-1,finishReads=[];
        if(!(finish&1)||!first(w(proof.superPoint-ROM+8),true)||
            !(same&&finish===w(proof.superPoint-ROM+8)||eq(finishLeaf,0x23ed,0xb510,0x5cc4,0xb084,0x2c00,0xd006)))continue;
        for(let end=at+12;end+24<Math.min(rom.length,parent+0x400);end+=2){
            if(eq(end-4,0x683b,0x0038,0x689b)&&bl(end+2)===bl(at+2)&&
                eq(end+6,0xb011,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc01,0x4700))
                finishReads.push(end);
        }
        if(finishReads.length!==1)continue;
        const end=finishReads[0],endPrior=sites.get(ROM+end),endOptions=endPrior?.inheritedOptions??[];
        if(endPrior&&!endPrior.inheritedOptions)continue;
        endOptions.push({base,check,target:finish});
        sites.set(ROM+end,{code:`R[3]=${endOptions.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+8);`,
            targets:new Set(endOptions.map(x=>x.target)),inheritedOptions:endOptions});
    }
    // A concrete option list fills the inherited abstract builder,
    // invoked on the same receiver and a smaller stack output struct.
    for(const [base,proof] of tables){
        const ancestor=proof.optionAncestor;
        if(ancestor===undefined||!fit(base-ROM,48)||!fit(ancestor-ROM,48)||!fit(proof.superPoint-ROM,48)||
            w(ancestor-ROM+44)!==0||w(proof.superPoint-ROM+44)!==0)continue;
        const p=w(ancestor-ROM+12)-ROM-1,q=proof.replace-ROM-1,at=p+0x78,target=w(base-ROM+44),leaf=target-ROM-1;
        if(!(target&1)||!eq(q,0xb570,0x2220,0x0004)||
            !eq(q+0x7a,0x0020,0x5359)||bl(q+0x7e)!==p||
            !eq(p,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0x2260,0xb08b)||!eq(p+18,0x0006)||
            !eq(at-12,0xab04,0x469b,0x0037,0x6833,0x0031,0x4658,0x6adb)||
            !eq(at+6,0x6a74,0x3724,0x42bc,0xd006)||!eq(bl(at+2),0x4718)||bl(at-16)!==bl(at+2)||
            !eq(leaf,0xb5f0,0x464e,0x46de,0x4657,0x4645,0xb5e0,0x4680,0xb0b9,0x2030))continue;
        const check=`R[3]==${hex(base)}&&R[1]==R[6]&&R[11]==R[13]+16&&R[0]==R[11]&&${ram(13,32)}&&${ram(6,4)}&&g.rw(R[6])==R[3]`;
        const prior=sites.get(ROM+at),options=prior?.inheritedOptions??[];
        if(prior&&!prior.inheritedOptions)continue;
        options.push({base,check,target});
        sites.set(ROM+at,{code:`R[3]=${options.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+44);`,
            targets:new Set(options.map(x=>x.target)),inheritedOptions:options});
    }
    // Another compiler layout inherits the replacement itself from its
    // abstract base, and returns a three-word vector through that base's
    // stack variable. Only translate the table load; the builder still
    // executes its original allocations, stores, calls, and return.
    for(const [base,proof] of constructors){
        const parentPoint=proof.parentPoint,parent=proof.replace-ROM-1,
            at=parent+0x78;
        if(!fit(base-ROM,48)||!fit(parentPoint-ROM,48)||
            w(parentPoint-ROM+12)!==proof.replace||w(parentPoint-ROM+44)!==0)continue;
        const target=w(base-ROM+44),leaf=target-ROM-1;
        if(target===proof.replace||!first(target,true)||
            leaf>=base-ROM-8&&leaf<base-ROM+48||
            leaf>=parentPoint-ROM-8&&leaf<parentPoint-ROM+48||
            !eq(parent,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0x2260,0xb08b)||
            !eq(parent+18,0x0006)||
            !eq(at-12,0xab04,0x469b,0x0037,0x6833,0x0031,0x4658,0x6adb)||
            !eq(at+6,0x6a74,0x3724,0x42bc,0xd006)||
            !eq(bl(at+2),0x4718)||bl(at-16)!==bl(at+2)||
            !eq(leaf,0xb570,0x0005,0xb090,0x2008)||bl(leaf+8)!==proof.allocator)continue;
        let finalizers=0;
        for(let q=leaf+12;q+54<=Math.min(rom.length,leaf+0x200);q+=2){
            if(!eq(q,0x60ac,0x6044,0x466c,0x3664,0x6006,0x900f,0x606d,0x602d,0x200c)||
                bl(q+18)!==proof.allocator||
                !eq(q+22,0xcc08,0x0029,0x6083)||!fit(bl(q+28),2)||
                !eq(q+32,0x68ab,0x3301,0x60ab,0xab10,0x429c,0xd1f1,0x0028,0xb010,0xbc70,0xbc02,0x4708))continue;
            finalizers++;
        }
        if(finalizers!==1)continue;
        const check=`R[3]==${hex(base)}&&R[1]==R[6]&&R[11]==R[13]+16&&R[0]==R[11]&&${ram(13,44)}&&${ram(6,proof.ownedBytes)}&&`+
            `(R[6]+${proof.ownedBytes}<=R[13]||R[13]+44<=R[6])&&g.rw(R[6])==R[3]`;
        const prior=sites.get(ROM+at),options=prior?.inheritedOptions??[];
        if(prior&&!prior.inheritedOptions)continue;
        options.push({base,check,target});
        sites.set(ROM+at,{code:`R[3]=${options.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+44);`,
            targets:new Set(options.map(x=>x.target)),inheritedOptions:options});
    }
    // An option list may own widgets from either builder. Collect only
    // sibling address points published by the verified small constructor.
    const siblingWidgets=[];
    for(const p of find(rom,0xffff,0x6003,HEADER+10,rom.length-12)){
        const owner=lit(p-4,3),q=owner===null?-1:owner-ROM;
        if(!eq(p-10,0x2010)||!eq(p-2,0x2400)||!eq(p+2,0x2314,0x6084,0x60c3,0x6044,0x9002,0x2030)||
            !fit(q-8,44)||(q&3)||w(q-8)!==0||bl(p-8)!==bl(p+14))continue;
        const alloc=bl(p-8),type=w(q-4)-ROM,f=w(q+20)-ROM-1;
        if(!eq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020)||!fit(bl(alloc+10),2)||
            !eq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708)||!fit(type,12)||(type&3)||!name(w(type+4))||
            !eq(f,0xb510,0x0004,0x6849)||!fit(bl(f+6),2)||!eq(f+10,0x0020,0xbc10,0xbc02,0x4708))continue;
        if(Array.from({length:9},(_,i)=>w(q+4*i)).some(t=>{
            const k=t-ROM-1;
            return !(t&1)||!fit(k,4)||k>=q-8&&k<q+36||translateThumb(h(k),t-1,h(k+2))===null;
        }))continue;
        const show=w(q)-ROM-1;
        const display=eq(show,0x0003,0xb510,0x0004)&&lit(show+6,2)!==null&&
            eq(show+8,0x3308,0x6003,0x1f51,0x2300)&&fit(bl(show+16),2)&&
            eq(show+20,0x0020,0xbc10,0xbc02,0x4708)?w(q):null;
        siblingWidgets.push({base:owner,meta:w(type),parent:w(type+8),method:w(q+20),display});
    }
    for(const p of find(rom,0xffff,0x6039,HEADER+4,rom.length-26)){
        const owner=lit(p-2,1),off=owner===null?-1:owner-ROM;
        if(!fit(off-8,44)||(off&3)||w(off-8)!==0||
            !eq(p+2,0x0039,0x2200,0x61b8,0x2020,0x310c,0x607a,0x6139,0x60f9,0x617a,0x61fa,0x543a,0x9800,0x9c03))continue;
        const type=w(off-4)-ROM,f=w(off+20)-ROM-1,d=w(off)-ROM-1;
        if(!fit(type,12)||(type&3)||!name(w(type+4))||
            !eq(f,0xb510,0x694b,0x0004,0x6848,0x4298,0xdc1c,0x68cb)||
            Array.from({length:9},(_,i)=>w(off+4*i)).some(t=>{
                const k=t-ROM-1;
                return !(t&1)||!fit(k,4)||k>=off-8&&k<off+36||translateThumb(h(k),t-1,h(k+2))===null;
            }))continue;
        const display=eq(d,0x0002,0x000b,0xb510,0x0004,0x3208,0x6002,0x3318,0xcb06,0x2300,0x188a)&&
            fit(bl(d+20),2)&&eq(d+24,0x0020,0xbc10,0xbc02,0x4708)?w(off):null;
        if(!siblingWidgets.some(x=>x.base===owner))
            siblingWidgets.push({base:owner,meta:w(type),parent:w(type+8),method:w(off+20),display});
    }
    // A nested options builder publishes a widget with its own RTTI
    // and virtual ABI. The list walker can query exactly its boolean
    // member while visiting a live node, never arbitrary widget slots.
    for(const [base,proof] of tables){
        const ancestor=proof.optionAncestor;
        if(ancestor===undefined||!fit(base-ROM,48)||!fit(ancestor-ROM,48))continue;
        const p=w(ancestor-ROM+12)-ROM-1,at=p+0x122,
            b=w(base-ROM+44)-ROM-1,alloc=bl(b+18),root=lit(b+0x2c,3);
        if(!sites.get(ROM+p+0x78)?.inheritedOptions?.some(o=>o.base===base)||root===null||
            !eq(b+16,0x2030)||!eq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020)||
            !fit(bl(alloc+10),2)||!eq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708)||
            !eq(b+0x20,0x0005,0x9310,0x4650,0x2300)||!eq(b+0x46,0x9501)||
            !eq(b+0x30,0x4699,0x3350)||!eq(b+0x8c,0x464b,0x9d01,0x3368,0x602b)||
            !eq(at-4,0x68a0,0x6803,0x699b)||bl(at+2)!==bl(p+0x7a)||
            !eq(at+6,0x2800,0xd0f1,0x4643,0x681a))continue;
        const v=root+104,off=v-ROM;
        if(!fit(off-8,44)||(off&3)||w(off-8)!==0)continue;
        const type=w(off-4)-ROM;
        if(!fit(type,12)||(type&3)||!fit(w(type)-ROM,4)||!name(w(type+4)))continue;
        const parent=w(type+8)-ROM;
        if(!fit(parent,8)||(parent&3)||parent===type||!fit(w(parent)-ROM,4)||!name(w(parent+4))||
            w(type+4)===w(parent+4))continue;
        if(Array.from({length:9},(_,i)=>w(off+4*i)).some(t=>{
            const k=t-ROM-1;
            return !(t&1)||!fit(k,4)||k>=off-8&&k<off+36||translateThumb(h(k),t-1,h(k+2))===null;
        }))continue;
        const target=w(off+24),f=target-ROM-1;
        if(!eq(f,0x2001,0x4770))continue;
        const check=`R[3]==${hex(v)}&&${ram(4,12)}&&${ram(0,4)}&&g.rw(R[4]+8)==R[0]&&g.rw(R[0])==R[3]`;
        const prior=sites.get(ROM+at),options=prior?.inheritedOptions??[];
        if(prior&&!prior.inheritedOptions)continue;
        options.push({base:v,check,target});
        sites.set(ROM+at,{code:`R[3]=${options.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+24);`,
            targets:new Set(options.map(x=>x.target)),inheritedOptions:options});

        // The separately linked renderer uses two other ABI schedules
        // on its owned node. Distinguish the local string output from
        // the boolean query, still using the same proved object.
        const irq=proof.irq-ROM-1,render=irq+0x2e4,label=w(off+20),labelLeaf=label-ROM-1,
            thunk=bl(render+2);
        if(!eq(irq,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0xb0a9,0x0004)||
            !eq(render-6,0x68b9,0x680b,0xa816,0x695b)||!eq(thunk,0x4718)||
            !eq(render+6,0x23b6,0x005b,0x58e0,0x3304)||
            !(label&1)||!eq(labelLeaf,0xb510,0x694b,0x0004,0x6848,0x4298,0xdc1c,0x68cb))continue;
        const redrawLabel=irq+0xb06;
        const labelAgain=eq(redrawLabel-84,0xad22)&&eq(redrawLabel-18,0x4643,0x009c,0x23ac,0x444c,0x58e3,0x469a)&&
            eq(redrawLabel-6,0x68b9,0x680b,0x0028,0x695b)&&bl(redrawLabel+2)===thunk&&
            eq(redrawLabel+6,0x4650,0x0029)&&fit(bl(redrawLabel+10),2)&&eq(redrawLabel+14,0x6828,0x9b03,0x4298,0xd003);
        for(const [s,offset,method,receiver,stack] of [
            [render,20,label,1,true],
            [irq+0x368,24,target,0,false],
            [irq+0x640,24,target,0,false],
            ...(labelAgain?[[redrawLabel,20,label,1,true]]:[]),
        ]){
            if(!stack&&(!eq(s-8,0x4543,0xd108,0x68b8,0x6803,0x699b)||bl(s+2)!==thunk||
                !(eq(s+6,0x2301,0x4058)||eq(s+6,0x2800,0xd001))))continue;
            const live=`R[3]==${hex(v)}&&${ram(7,12)}&&${ram(receiver,4)}&&g.rw(R[7]+8)==R[${receiver}]&&g.rw(R[${receiver}])==R[3]`+
                (s===redrawLabel?`&&R[0]==R[5]&&R[5]==R[13]+136&&${ram(13,152)}`:
                    stack?`&&R[0]==R[13]+88&&${ram(13,104)}`:"");
            const already=sites.get(ROM+s),rows=already?.inheritedOptions??[];
            if(already&&!already.inheritedOptions)continue;
            // Several option scenes can own the same widget class.
            if(!rows.some(x=>x.base===v))rows.push({base:v,check:live,target:method});
            if(stack)for(const sibling of siblingWidgets){
                if(sibling.base===v||sibling.meta!==w(type)||sibling.parent!==ROM+parent||
                    rows.some(x=>x.base===sibling.base))continue;
                rows.push({base:sibling.base,check:live.replace(`R[3]==${hex(v)}&&`,`R[3]==${hex(sibling.base)}&&`),target:sibling.method});
            }
            sites.set(ROM+s,{code:`R[3]=${rows.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+${offset});`,
                targets:new Set(rows.map(x=>x.target)),inheritedOptions:rows});
        }
        // The last boolean branch calls a local emitter. It saves the
        // exact widget from its node and dispatches the slot after a
        // helper call. Match both stack slots and the eventual BX.
        const last=irq+0x640,emit=bl(last+10),load=emit+18,action=w(off+4),actionLeaf=action-ROM-1;
        if(!sites.get(ROM+last)?.inheritedOptions?.some(o=>o.base===v)||!(action&1)||
            !eq(actionLeaf,0x2300,0xb5f0,0x0007,0x6043,0x7203,0x684b,0x3708,0x0004)||
            !eq(emit,0x0033,0x3324,0x009b,0x18e3,0x685b,0x9304,0x68bb,0x9305,0x681b,0x685a,0x9207)||
            !eq(emit+22,0xaa24,0x9916,0x9222,0x4691,0x9a17,0xad22,0x0028,0x188a,0x2300)||
            !fit(bl(emit+40),2)||!eq(emit+44,0x002a,0x9b07,0x9905,0xa81c)||bl(emit+52)!==thunk)continue;
        const live=`R[3]==${hex(v)}&&${ram(7,12)}&&${ram(13,32)}&&g.rw(R[7]+8)==g.rw(R[13]+20)&&`+
            `((g.rw(R[13]+20)&3)==0)&&(g.rw(R[13]+20)>=0x02000000&&g.rw(R[13]+20)<=0x0203fffc||`+
            `g.rw(R[13]+20)>=0x03000000&&g.rw(R[13]+20)<=0x03007ffc)&&g.rw(g.rw(R[13]+20))==R[3]`;
        const already=sites.get(ROM+load),rows=already?.inheritedOptions??[];
        if(already&&!already.inheritedOptions)continue;
        if(!rows.some(x=>x.base===v))rows.push({base:v,check:live,target:action});
        sites.set(ROM+load,{code:`R[2]=${rows.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+4);`,
            targets:new Set(rows.map(x=>x.target)),inheritedOptions:rows});
        // The emitter follows its owned action with a conditional widget
        // presentation. Track the same receiver and preserve the branch.
        const show=bl(emit+76),showLoad=show+30,display=w(off),displayLeaf=display-ROM-1;
        if(!eq(emit+56,0x9804,0xa91c)||!fit(bl(emit+60),2)||
            !eq(emit+64,0xa81c)||!fit(bl(emit+66),2)||!eq(emit+70,0x0028)||bl(emit+72)!==bl(emit+66)||
            !(display&1)||!eq(displayLeaf,0x0002,0x000b,0xb510,0x0004,0x3208,0x6002,0x3318,0xcb06,0x2300,0x188a)||
            !fit(bl(displayLeaf+20),2)||!eq(displayLeaf+24,0x0020,0xbc10,0xbc02,0x4708)||
            !eq(show,0x23b4,0x005b,0x5ce3,0x2b00,0xd100)||((h(show+10)&0xf800)!==0xe000)||
            !eq(show+12,0x0033,0x3330,0x009b,0x18e3,0x68b9,0x685b,0x9304,0x680b,0x0028,0x681b)||
            bl(show+32)!==thunk||!eq(show+36,0x9804,0x0029)||!fit(bl(show+40),2))continue;
        const showLive=`R[3]==${hex(v)}&&${ram(7,12)}&&${ram(1,4)}&&R[0]==R[5]&&g.rw(R[7]+8)==R[1]&&g.rw(R[1])==R[3]`;
        const other=show+0x34,loads=[showLoad];
        if(eq(other,0x2386,0x33ff,0x5ce6,0x2e00,0xd000)&&((h(other+10)&0xf800)===0xe000)&&
            eq(other+12,0x0020,0xa916,0x3030)&&fit(bl(other+18),2)&&
            eq(other+22,0x68b9,0x680b,0x0028,0x681b)&&bl(other+30)===thunk&&
            eq(other+34,0x2385,0x009b,0x0029,0x18e0)&&fit(bl(other+42),2))loads.push(other+28);
        const panel=irq+0xc86;
        if(eq(panel,0x23b4,0x005b,0x5ce3,0x2b00,0xd105,0x236a,0x33ff,0x5ce3,0x2b00,0xd100)&&
            ((h(panel+20)&0xf800)===0xe000)&&eq(panel+22,0x6a67,0xab24,0x469a,0xad22,0x455f,0xd03f)&&
            eq(panel+48,0x465c,0x68b9,0x680b,0x0028,0x681b)&&bl(panel+58)===thunk&&
            eq(panel+62,0x68bb,0x685b,0x469b,0x686b,0x682e))loads.push(panel+56);
        const redraw=irq+0xb44;
        if(eq(redraw-12,0x2301,0x469c,0x44e0,0x683f,0x45bb,0xd033)&&
            eq(redraw,0x68b9,0x680b,0x0030,0x681b)&&bl(redraw+8)===thunk&&
            eq(redraw+12,0x6873,0x6834,0x2b05,0xd1c5))loads.push(redraw+6);
        for(const at of loads){
            const present=sites.get(ROM+at),displays=present?.inheritedOptions??[];
            if(present&&!present.inheritedOptions)continue;
            const liveShow=at===redraw+6?showLive.replace("R[0]==R[5]","R[0]==R[6]"):showLive;
            if(!displays.some(x=>x.base===v))displays.push({base:v,check:liveShow,target:display});
            for(const sibling of siblingWidgets){
                if(!sibling.display||sibling.base===v||sibling.meta!==w(type)||sibling.parent!==ROM+parent||
                    displays.some(x=>x.base===sibling.base))continue;
                displays.push({base:sibling.base,check:liveShow.replace(`R[3]==${hex(v)}&&`,`R[3]==${hex(sibling.base)}&&`),target:sibling.display});
            }
            sites.set(ROM+at,{code:`R[3]=${displays.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]);`,
                targets:new Set(displays.map(x=>x.target)),inheritedOptions:displays});
        }
        const enter=fit(base-ROM,72)?w(base-ROM+68)-ROM-1:-1;
        if(!eq(enter,0xb5f0,0x2324,0x4657,0x4682,0x46de,0x464e,0x4645,0x4453,0x469b,0x2300,
            0xb5e0,0x6a46,0xb0a7,0x9311,0x930f,0x930e,0x9310,0xac12,0xad18,0x455e,0xd100)||
            !eq(enter+0x2c,0xab1a,0x4699)||lit(enter+0x30,3)===null||
            !eq(enter+0x32,0x930d,0x68b1,0x680b,0x0020,0x681b)||!eq(bl(enter+0x3c),0x4718)||
            !eq(enter+0x40,0x68b0,0x6803,0x691b)||bl(enter+0x46)!==bl(enter+0x3c)||
            !eq(enter+0x4a,0x464b,0x6821,0x6862,0x900c,0x602b,0x0028))continue;
        const variants=[{base:v,display,method16:w(off+16)},...siblingWidgets.filter(s=>s.base!==v&&s.meta===w(type)&&s.parent===ROM+parent)
            .map(s=>({...s,method16:w(s.base-ROM+16)}))];
        for(const [s,slot,receiver] of [[enter+0x3a,0,1],[enter+0x44,16,0]]){
            const existing=sites.get(ROM+s),rows=existing?.inheritedOptions??[];
            if(existing&&!existing.inheritedOptions)continue;
            for(const option of variants){
                const target=slot===0?option.display:option.method16,body=target-ROM-1;
                if(!target||rows.some(x=>x.base===option.base)||slot===16&&
                    !eq(body,0x6840,0x4770)&&!eq(body,0x0003,0x6840,0x695a,0x4290,0xdc07,0x68db))continue;
                const check=`R[3]==${hex(option.base)}&&${ram(6,12)}&&${ram(receiver,4)}&&g.rw(R[6]+8)==R[${receiver}]&&g.rw(R[${receiver}])==R[3]`+
                    (slot===0?`&&R[0]==R[4]&&R[4]==R[13]+72&&${ram(13,88)}`:"");
                rows.push({base:option.base,check,target});
            }
            if(rows.length)sites.set(ROM+s,{code:`R[3]=${rows.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+${slot});`,
                targets:new Set(rows.map(x=>x.target)),inheritedOptions:rows});
        }
        const cleanup=w(base-ROM+16)-ROM-1,release=cleanup+0xc2,global=lit(cleanup+4,1);
        if(global===null||global<0x03000000||global>0x03007ffc||(global&3)||
            !eq(cleanup,0xb5f0,0x46c6)||!eq(cleanup+6,0x4680,0xb500,0x074b,0xd000)||
            !eq(release-20,0x4643,0x4645,0x6a5c,0x3524,0x42ac,0xd009,0x68a0,0x2800,0xd04f,0x6803,0x6a1b)||
            !eq(bl(release+2),0x4718)||!eq(release+6,0x6824,0x42ac,0xd1f5,0x4646,0x4644))continue;
        function longDelete(t,owner){
            const size=fit(t+0x52,2)?h(t+0x52):0;
            return (size===0x2120||size===0x2124)&&eq(t+0x38,size,0x0020)&&bl(t+0x3c)===bl(t+22)&&eq(t,0xb5f8,0x0006)&&lit(t+4,3)===owner&&
                eq(t+6,0x6003,0x0033,0x6980,0x3320,0x4298,0xd003,0x6a31,0x3101)&&fit(bl(t+22),2)&&
                eq(t+26,0x0037,0x68f4,0x370c,0x42bc,0xd01c,0x0023,0x68a0)&&
                eq(t+0x4e,0x4298,0xd1ee,size,0x0020)&&bl(t+0x56)===bl(t+22)&&
                eq(t+0x5a,0x42bd,0xd1f2,0x0030,0x2130)&&bl(t+0x62)===bl(t+22)&&
                eq(t+0x66,0x0030,0xbcf8,0xbc02,0x4708);
        }
        const mainDelete=w(off+32)-ROM-1;
        if(!longDelete(mainDelete,v))continue;
        const wrapper=cleanup+0x1b4,links=[];
        const afterRelease=[0x23e0,0x58e8,0x002b,0x002a,0x33e8,0x32e0,0x4298,0xd003];
        if(fit(ancestor-ROM,20)&&w(ancestor-ROM+16)===ROM+cleanup+1){
            if(lit(wrapper,3)===ancestor&&eq(wrapper+2,0xb570,0x6003,0x0005)&&
                bl(wrapper+8)===cleanup&&eq(wrapper+12,...afterRelease))links.push(ROM+wrapper+13);
            for(const q of find(rom,0xffff,0x602b,HEADER+16,rom.length-27)){
                if(!eq(q-2,0x0028)||lit(q-4,3)!==ancestor||bl(q+2)!==cleanup||
                    !eq(q-18,0x33ff,0x4298,0xd003,0x6819,0x3101)||bl(q-8)!==bl(mainDelete+22)||
                    !eq(q+6,...afterRelease))continue;
                links.push(ROM+q+7);
                if(links.length>64){links.length=0;break;}
            }
        }
        const rootGuard=links.length?`(g.rw(R[8])==${hex(base)}||g.rw(R[8])==${hex(ancestor)}&&${ram(13,24)}&&(${links.map(l=>`g.rw(R[13]+20)==${hex(l)}`).join("||")}))`:
            `g.rw(R[8])==${hex(base)}`;
        const free=bl(mainDelete+22),current=sites.get(ROM+release),destructors=current?.inheritedOptions??[];
        if(current&&!current.inheritedOptions)continue;
        for(const candidate of variants){
            const target=w(candidate.base-ROM+32),t=target-ROM-1;
            if(!(target&1)||
                !longDelete(t,candidate.base)&&
                    !(eq(t,0xb510,0x0004,0x2110)&&bl(t+6)===free&&eq(t+10,0x0020,0xbc10,0xbc02,0x4708)))continue;
            const check=`R[3]==${hex(candidate.base)}&&${ram(8,4)}&&${ram(4,12)}&&${ram(0,4)}&&${rootGuard}&&g.rw(R[4]+8)==R[0]&&g.rw(R[0])==R[3]`;
            if(!destructors.some(r=>r.check===check))destructors.push({base:candidate.base,check,target});
        }
        if(destructors.length)sites.set(ROM+release,{code:`R[3]=${destructors.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+32);`,
            targets:new Set(destructors.map(x=>x.target)),inheritedOptions:destructors});
    }
    // Once built, concrete option entries can be finalized by three
    // routes through the same bounded ancestor method, preserving the
    // actual Thumb call, ABI and independently checked receiver.
    for(const [base,proof] of tables){
        const ancestor=proof.optionAncestor;
        if(ancestor===undefined||!fit(base-ROM,52)||!fit(ancestor-ROM,52)||!fit(proof.superPoint-ROM,52)||
            w(ancestor-ROM+48)!==0||w(proof.superPoint-ROM+48)!==0)continue;
        const parent=w(ancestor-ROM+12)-ROM-1,build=parent+0x78,target=w(base-ROM+48),leaf=target-ROM-1;
        if(!sites.get(ROM+build)?.inheritedOptions?.some(o=>o.base===base)||!(target&1)||
            !eq(leaf+2,0x0003,0x0011,0xb510,0x0004,0x3308,0x6003,0x3908,0x2300)||
            lit(leaf,2)===null||!fit(bl(leaf+18),2)||!eq(leaf+22,0x0020,0xbc10,0xbc02,0x4708))continue;
        const irq=proof.irq-ROM-1,panel=irq+0xc86,at=irq+0xd2c;
        if(eq(panel+22,0x6a67,0xab24,0x469a,0xad22)&&
            eq(at-18,0x3101)&&fit(bl(at-16),2)&&eq(at-12,0x683f,0x42bc,0xd1c8,0x464c,0x6823,0x0021,0x6b1b,0x0028)&&
            eq(bl(at+4),0x4718)&&eq(at+8,0x2385,0x0027,0x009b,0x18e6,0x686b)){
            const check=`R[3]==${hex(base)}&&R[1]==R[4]&&R[4]==R[9]&&R[5]==R[13]+136&&${ram(4,4)}&&${ram(13,140)}&&g.rw(R[4])==R[3]`;
            const prior=sites.get(ROM+at),rows=prior?.inheritedOptions??[];
            if(!prior||prior.inheritedOptions){
                rows.push({base,check,target});
                sites.set(ROM+at,{code:`R[3]=${rows.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+48);`,
                    targets:new Set(rows.map(x=>x.target)),inheritedOptions:rows});
            }
        }
        const redraw=irq+0xb6c;
        if(eq(redraw-20,0x2205,0x0020,0x9904)&&fit(bl(redraw-14),2)&&
            eq(redraw-10,0x2800,0xd1be,0x464b,0x681b,0x4649,0x6b1b,0x0028)&&eq(bl(redraw+4),0x4718)){
            const check=`R[3]==${hex(base)}&&R[1]==R[9]&&${ram(1,4)}&&g.rw(R[1])==R[3]`;
            const prior=sites.get(ROM+redraw),rows=prior?.inheritedOptions??[];
            if(!prior||prior.inheritedOptions){
                rows.push({base,check,target});
                sites.set(ROM+redraw,{code:`R[3]=${rows.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+48);`,
                    targets:new Set(rows.map(x=>x.target)),inheritedOptions:rows});
            }
        }
        for(const [delta,order,before,after] of [
            [0x3de,"R[0]==R[11]",[0x801a,0x6833,0x4658,0x6b1b,0x0031],[0x465b,0x9804,0xaf06,0x685c]],
            [0x484,"R[1]==R[6]",[0xd021,0x6833,0x0031,0x6b1b,0x4658],[0x465b,0x68e2]],
            [0x4ca,"R[1]==R[6]",[0x4645,0x6833,0x0031,0x6b1b,0x4658],[0x2020]],
        ]){
            const at=parent+delta;
            if(!eq(at-6,...before)||bl(at+4)!==bl(build+2)||!eq(at+8,...after))continue;
            const check=`R[3]==${hex(base)}&&R[11]==R[13]+16&&${order}&&${ram(13,32)}&&${ram(6,4)}&&g.rw(R[6])==R[3]`;
            const prior=sites.get(ROM+at),options=prior?.inheritedOptions??[];
            if(prior&&!prior.inheritedOptions)continue;
            options.push({base,check,target});
            sites.set(ROM+at,{code:`R[3]=${options.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+48);`,
                targets:new Set(options.map(x=>x.target)),inheritedOptions:options});
        }
    }
    // The final ordered stage calls the just-built option scene's
    // main method. This is the same concrete address point that may
    // run in VBlank, but a separate direct Thumb use.
    for(const [base,proof] of tables){
        const ancestor=proof.optionAncestor;
        if(ancestor===undefined||!fit(ancestor-ROM,16))continue;
        const parent=w(ancestor-ROM+12)-ROM-1,at=parent+0x502,target=proof.irq,
            builder=parent+0x78,final=parent+0x4ca;
        if(!sites.get(ROM+final)?.inheritedOptions?.some(o=>o.base===base)||
            !first(target,true)||!eq(at-6,0x6833,0x0030,0x2590,0x681b,0x46b0)||
            bl(at+4)!==bl(builder+2)||!eq(at+8,0x2400,0x4656,0x006d,0x0021,0x230f,0x2298))continue;
        const check=`R[3]==${hex(base)}&&R[0]==R[6]&&${ram(6,4)}&&g.rw(R[6])==R[3]`;
        const prior=sites.get(ROM+at),options=prior?.inheritedOptions??[];
        if(prior&&!prior.inheritedOptions)continue;
        options.push({base,check,target});
        sites.set(ROM+at,{code:`R[3]=${options.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]);`,
            targets:new Set(options.map(x=>x.target)),inheritedOptions:options});
    }
    // The concrete display method consumes a pointer helper and then
    // a boolean helper. Claim two precise methods/register schedules,
    // not the entries between them or elsewhere in the address point.
    for(const [base,proof] of tables){
        const ancestor=proof.optionAncestor;
        if(ancestor===undefined||!fit(base-ROM,76)||!fit(ancestor-ROM,16))continue;
        const parent=w(ancestor-ROM+12)-ROM-1,p=proof.irq-ROM-1,lookup=w(base-ROM+72),flag=w(base-ROM+64),
            leaf=lookup-ROM-1,slot=lit(leaf,3);
        if(!sites.get(ROM+parent+0x502)?.inheritedOptions?.some(o=>o.base===base)||
            !(lookup&1)||!(flag&1)||slot===null||(slot&3)||slot<0x03000000||slot>0x03007ffc||
            !eq(leaf+2,0x6818,0x0093,0x189b,0x011b,0x2900,0xd008,0x2902,0xd010,0x2903,0xd009)||
            !eq(flag-ROM-1,0x2001,0x4770)||!eq(p+0x7e,0x23be,0x005b,0x58e2,0x3b04,0x58e1,0x6823,0x0020,0x6c9b)||
            !eq(bl(p+0x8e),0x4718)||!eq(p+0x92,0x6823,0x9008,0x6c1b,0x0020)||
            bl(p+0x9a)!==bl(p+0x8e)||!eq(p+0x9e,0x0005,0x280d,0xd100))continue;
        const lookupLive=`R[0]==R[4]&&${ram(4,384)}&&R[1]==g.rw(R[4]+376)&&R[2]==g.rw(R[4]+380)`;
        const accesses=[
            [p+0x8c,72,lookup,lookupLive],
            [p+0x96,64,flag,`${ram(4,4)}&&${ram(13,36)}&&R[0]==g.rw(R[13]+32)`],
        ];
        const again=p+0xc3e;
        if(eq(again-10,0x2270,0x805a,0x2d00,0xd000)&&b(again-2)>=p&&b(again-2)<again&&
            eq(again,0x23be,0x005b,0x58e2,0x3b04,0x58e1,0x6823,0x0020,0x6c9b)&&
            bl(again+16)===bl(p+0x8e)&&eq(again+20,0x2800,0xd100)&&
            b(again+24)>=p&&b(again+24)<again)accesses.push([again+14,72,lookup,lookupLive]);
        const empty=w(base-ROM+60),tail=p+0x22a;
        if(eq(empty-ROM-1,0x2000,0x4770)&&eq(tail-22,0x9b06,0x9a0a,0x0030,0x6033,0x0011,0x2300)&&
            fit(bl(tail-10),2)&&eq(tail-6,0x4643,0x681b,0x4640,0x6bdb)&&bl(tail+2)===bl(p+0x8e)&&
            eq(tail+6,0x2800,0xd00e,0x68e3,0x2b00,0xdd0b))
            accesses.push([tail,60,empty,`R[0]==R[8]&&${ram(8,4)}`,8]);
        const flagReceiver=`R[0]==R[8]&&${ram(8,4)}`,other=w(base-ROM+56),after=p+0x258;
        if(eq(other-ROM-1,0x2000,0x4770)&&fit(bl(after-10),2)&&eq(after-6,0x4643,0x681b,0x4640,0x6b9b)&&
            bl(after+2)===bl(p+0x8e)&&eq(after+6,0x68e1,0x2800,0xd000)&&fit(b(after+12),2))
            accesses.push([after,56,other,flagReceiver,8]);
        const row=p+0x856;
        if(eq(empty-ROM-1,0x2000,0x4770)&&eq(other-ROM-1,0x2000,0x4770)&&
            eq(row-18,0x0011,0x0030,0x6033,0x2300)&&fit(bl(row-10),2)&&
            eq(row-6,0x4643,0x681b,0x4640,0x6bdb)&&bl(row+2)===bl(p+0x8e)&&
            eq(row+6,0x4643,0x681b,0x4640,0x6b9b)&&bl(row+14)===bl(p+0x8e)&&eq(row+18,0x68f9,0x2800,0xd001)){
            accesses.push([row,60,empty,flagReceiver,8],[row+12,56,other,flagReceiver,8]);
        }
        for(const [at,offset,target,live,receiver=4] of accesses){
            const check=`R[3]==${hex(base)}&&${live}&&g.rw(R[${receiver}])==R[3]`;
            const prior=sites.get(ROM+at),options=prior?.inheritedOptions??[];
            if(prior&&!prior.inheritedOptions)continue;
            options.push({base,check,target});
            sites.set(ROM+at,{code:`R[3]=${options.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+${offset});`,
                targets:new Set(options.map(x=>x.target)),inheritedOptions:options});
        }
    }
    // The concrete update can tail-dispatch another exact virtual method
    // after a bounded transition. Follow the directly called overlay and
    // require its saved receiver, not a nearby or merely valid vptr.
    for(const [base,proof] of tables){
        if(proof.optionAncestor===undefined||!proof.update||!fit(base-ROM,12))continue;
        const u=proof.update-ROM-1,overlay=bl(u+56),at=overlay+0x262,target=w(base-ROM+8),body=target-ROM-1;
        if(!eq(u+0x22,0x21b6,0x0049,0x5843,0x3301,0x5043,0x39e0,0x5841,0x3901,0x428b,0xda06,0x0020)||
            !eq(u+60,0xb007,0xbcf0,0xbc01,0x4700)||
            !eq(overlay,0xb5f0,0x46de,0x4645,0x4657,0x464e,0x2201,0xb5e0)||
            !eq(overlay+16,0xb093,0x701a,0x4680)||!fit(bl(overlay+22),2)||
            !eq(overlay+0x92,0x2300,0x9302,0x4643,0x9304,0x4653,0x681c)||
            !eq(at-8,0x9b04,0x4698,0x681b,0x4640,0x689b)||!eq(bl(at+2),0x4718)||
            !eq(at+6,0xb013,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc01,0x4700)||
            !(target&1)||!eq(body,0xb5f0,0x4657,0x464e,0x46de,0x4645,0x229e)||
            lit(body+12,3)===null||!eq(body+14,0xb5e0,0x469a,0x681b,0x0052,0x589f,0x3204,0x589a,0xb095))continue;
        const check=`R[3]==${hex(base)}&&R[0]==R[8]&&${ram(0,4)}&&${ram(13,20)}&&g.rw(R[13]+16)==R[0]&&g.rw(R[0])==R[3]`;
        const previous=sites.get(ROM+at),options=previous?.inheritedOptions??[];
        if(previous&&!previous.inheritedOptions)continue;
        options.push({base,check,target});
        sites.set(ROM+at,{code:`R[3]=${options.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+8);`,
            targets:new Set(options.map(x=>x.target)),inheritedOptions:options});
        const pick=body+0x6a,kind=fit(base-ROM,68)?w(base-ROM+64):0;
        if(!eq(kind-ROM-1,0x2001,0x4770)||
            !eq(pick-22,0x22b2,0x0052,0x589d,0x23c2,0x005b,0x5cc3,0x0004,0x2b00,0xd000)||
            !fit(b(pick-4),2)||!eq(pick-2,0x6803,0x6c1b)||!eq(bl(pick+2),0x4718)||
            !eq(pick+6,0x280c,0xd100)||!fit(b(pick+10),2))continue;
        const saved=sites.get(ROM+pick),kinds=saved?.inheritedOptions??[];
        if(saved&&!saved.inheritedOptions)continue;
        const owned=`R[3]==${hex(base)}&&R[0]==R[4]&&${ram(4,4)}&&g.rw(R[4])==R[3]`;
        kinds.push({base,check:owned,target:kind});
        sites.set(ROM+pick,{code:`R[3]=${kinds.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+64);`,
            targets:new Set(kinds.map(x=>x.target)),inheritedOptions:kinds});
        const next=body+0x28e,lookup=fit(base-ROM,76)?w(base-ROM+72):0,leaf=lookup-ROM-1,key=lit(leaf,3);
        if(!key||(key&3)||key<0x03000000||key>0x03007ffc||
            !eq(leaf+2,0x6818,0x0093,0x189b,0x011b,0x2900,0xd008,0x2902,0xd010,0x2903,0xd009)||
            !eq(next-26,0x23c2,0x005b,0x5ce3,0x2b00,0xd000)||!fit(b(next-16),2)||
            !eq(next-14,0x23be,0x005b,0x58e2,0x3b04,0x58e1,0x6823,0x0020,0x6c9b)||
            !eq(bl(next+2),0x4718)||!eq(next+6,0x2800,0xd100)||!fit(b(next+10),2)||
            !eq(next+12,0x23c4,0x2201,0x005b))continue;
        const prev=sites.get(ROM+next),lookups=prev?.inheritedOptions??[];
        if(prev&&!prev.inheritedOptions)continue;
        const args=`R[3]==${hex(base)}&&R[0]==R[4]&&${ram(4,384)}&&R[1]==g.rw(R[4]+376)&&R[2]==g.rw(R[4]+380)&&g.rw(R[4])==R[3]`;
        lookups.push({base,check:args,target:lookup});
        sites.set(ROM+next,{code:`R[3]=${lookups.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+72);`,
            targets:new Set(lookups.map(x=>x.target)),inheritedOptions:lookups});
        const start=body+0x5da,begin=w(base-ROM+68),handler=begin-ROM-1;
        if(!(begin&1)||!eq(handler,0xb5f0,0x2324,0x4657,0x4682,0x46de,0x464e,0x4645,0x4453,0x469b,0x2300,
            0xb5e0,0x6a46,0xb0a7,0x9311,0x930f,0x930e,0x9310,0xac12,0xad18,0x455e,0xd100)||
            !fit(b(handler+42),2)||!eq(start-16,0x2386,0x33ff,0x5ce2,0x2a00,0xd100)||
            !fit(b(start-6),2)||!eq(start-4,0x6823,0x0020,0x6c5b)||
            !eq(bl(start+2),0x4718)||!fit(b(start+6),2)||!eq(start+8,0x2200,0x60e2))continue;
        const existing=sites.get(ROM+start),starters=existing?.inheritedOptions??[];
        if(existing&&!existing.inheritedOptions)continue;
        const state=`R[3]==${hex(base)}&&R[0]==R[4]&&${ram(4,390)}&&g.rb(R[4]+389)!=0&&g.rw(R[4])==R[3]`;
        starters.push({base,check:state,target:begin});
        sites.set(ROM+start,{code:`R[3]=${starters.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+68);`,
            targets:new Set(starters.map(x=>x.target)),inheritedOptions:starters});
        const profile=handler+0x166;
        if(!eq(profile-16,0x2238)||lit(profile-14,1)===null||!eq(profile-12,0x0028)||!fit(bl(profile-10),2)||
            !eq(profile-6,0x4653,0x681b,0x4650,0x6c1b)||bl(profile+2)!==bl(start+2)||
            !eq(profile+6,0x0006,0x2806,0xd100)||!fit(b(profile+12),2)||
            !eq(profile+14,0x2809,0xd000)||!fit(b(profile+18),2))continue;
        const prior=sites.get(ROM+profile),flags=prior?.inheritedOptions??[];
        if(prior&&!prior.inheritedOptions)continue;
        const matched=`R[3]==${hex(base)}&&R[0]==R[10]&&${ram(0,4)}&&g.rw(R[0])==R[3]`;
        flags.push({base,check:matched,target:kind});
        sites.set(ROM+profile,{code:`R[3]=${flags.map(({check:t,target:v})=>`(${t})?${hex(v)}:`).join("")}g.rw(R[3]+64);`,
            targets:new Set(flags.map(x=>x.target)),inheritedOptions:flags});
    }
    // IRQ consumes the same constructor-proved child, via a copied
    // Thumb address point (slot zero). Match proven source and install
    // bank together with the exact child member and local call veneer.
    for(const bank of crtBanks){
        const origin=bank.source-ROM;
        if(!fit(origin,bank.bytes)||((bank.source^bank.dest)&3))continue;
        const ins=new Map(bank.instructions.filter(i=>i.thumb).map(i=>[i.offset,i.width]));
        for(const entry of bank.entryPoints){
            if(!(entry&1))continue;
            const start=(entry&~1)-bank.dest,p=origin+start;
            if(start<0||start+20>bank.bytes)continue;
            if(!eq(p,0xb5f8,0x46de,0x4657,0x464e,0x4645)||!eq(p+12,0x7a23,0xb5e0,0x2b00,0xd00e))continue;
            const baseOwner=lit(p+10,4);
            if(baseOwner===null||(baseOwner&3)||baseOwner<0x03000000||baseOwner>0x03007fe4)continue;
            const lp=((p+14)&~3)+4*(h(p+10)&255);
            if(lp<origin||lp+4>origin+bank.bytes)continue;
            for(let off=start+20;off+8<=Math.min(start+512,bank.bytes);off+=2){
                const at=origin+off,thunk=bl(at+2);
                if(!eq(at-14,0x781a,0x2a00,0xd006,0x2200,0x69a0,0x701a,0x6803,0x681b)||
                    !eq(thunk,0x4718)||ins.get(thunk-origin)!==2||ins.get(off+2)!==4||
                    ![0,2,4,6,8,10,12,14].every(i=>ins.get(off-i)===2))continue;
                const terms=[], targets=new Set(),extra=[];
                const owner=`R[4]==${hex(baseOwner)}&&${ram(0,4)}&&g.rw(R[4]+24)==R[0]`;
                for(const [base,proof] of [...tables,...largeScenes]){
                    if(proof.irq===null)continue;
                    terms.push(`R[3]==${hex(base)}?${hex(proof.irq)}:`);
                    targets.add(proof.irq);
                    if(largeScenes.get(base)===proof)extra.push(`R[3]==${hex(proof.irq)}&&${owner}&&g.rw(R[0])==${hex(base)}`);
                }
                if(terms.length)copied.set(`${bank.source}:${bank.dest}:${off}`,{
                    code:`R[3]=(R[4]==${hex(baseOwner)}&&${ram(0,4)}&&g.rw(R[4]+24)==R[0]&&g.rw(R[0])==R[3])?(${terms.join("")}g.rw(R[3])):g.rw(R[3]);`,
                    targets});
                if(extra.length){
                    const key=`${bank.source}:${bank.dest}:${thunk-origin}`,pending=copiedCalls.get(key)??new Map();
                    pending.set(bank.dest+off+7,extra);
                    copiedCalls.set(key,pending);
                }
            }
        }
    }
    for(const [at,plan] of selectorRows(rom))if(!sites.has(at))sites.set(at,plan);
    for(const [at,plan] of hsmFactories)if(!sites.has(at))sites.set(at,plan);
    return {sites,tables,copied,copiedCalls};
}
// Scene-choice records refer to mutable RAM lists, not embedded menu
// content or executable pointers. The descending, adjacent lists stop
// exactly behind the active selector and exclude the reserved IDs.
// A secondary state-machine owner publishes the storage of a concrete
// factory in its +40 field. Verify the publisher and the complete three
// virtual consumers, not an arbitrary C++ address point or RTTI name.
function stateFactoryLifecycle(rom,{fit,eq,lit,bl,b,first,w,h}){
    const sites=new Map();
    function typeName(ptr){
        const off=ptr-ROM;
        if(!fit(off,4))return null;
        let out="";
        for(let i=0;i<=96&&fit(off+i,1);i++){
            const c=rom.readUInt8(off+i);
            if(c===0)return out;
            if(!(c>=48&&c<=57||c>=65&&c<=90||c>=97&&c<=122||c===95))break;
            out+=String.fromCharCode(c);
        }
        return null;
    }
    function component(name,start){
        const n=/^([1-9][0-9]?)/.exec(name.slice(start));
        if(!n)return null;
        const j=start+n[0].length,end=j+Number(n[0]),id=name.slice(j,end);
        return end<=name.length&&/^[A-Za-z_][A-Za-z_0-9]*$/.test(id)?{id,end}:null;
    }
    function classParts(name){
        if(!name||name[0]!=="N")return null;
        const ns=component(name,1),id=ns&&component(name,ns.end);
        return id?{ns:ns.id,id:id.id,tail:name.slice(id.end)}:null;
    }
    function rtti(ptr,bytes){
        const p=ptr-ROM;
        if((p&3)||!fit(p,bytes)||!fit(w(p)-ROM,4))return null;
        return typeName(w(p+4));
    }
    const cond=(p,c)=>fit(p,2)&&(h(p)&0xff00)===(0xd000|c<<8)?p+4+((h(p)<<24)>>23):-1;
    const mark=(f)=>eq(f,0x2301,0x6003,0x4770);
    const isInit=(f)=>eq(f,0x2301,0x6802,0x421a,0xd106,0x7842,0x2a00,0xd000,0xdeff,0x7043,0x0018,0x4770,0x2000,0xe7fc);
    const ram=(r,bytes)=>`(R[${r}]&3)==0&&((R[${r}]>=0x02000000&&R[${r}]<=${hex(0x02040000-bytes)})||(R[${r}]>=0x03000000&&R[${r}]<=${hex(0x03008000-bytes)}))`;
    let scanned=0;
    for(const p of find(rom,0xffff,0x689b,HEADER+0xaa,rom.length-44)){
        if(++scanned>65536||sites.size>24)return new Map();
        const s=p-0xaa,c=p-8,branch=cond(s+22,1),owner=lit(s,4);
        if(owner===null||(owner&3)||owner<0x03000000||owner>0x03007fa0||branch<=c+0x36||
            !eq(s+2,0x0003,0x0025,0x2202,0x33e0,0x3558,0x0028,0x701a)||
            !eq(s+20,0x2800)||!eq(s+24,0x2500,0xab06,0x4698,0x701d,0x345c,0x220c,0x2100,0xa808,0x9407)||
            !eq(s+46,0x4643,0x615d,0x2324,0x466f,0x54f5,0x62b4)||
            !eq(branch+2,0x0028,0x65e3)||b(branch+10)!==s+24||!mark(bl(branch+6)))continue;
        const flag=bl(s+16),clear=bl(s+42);
        if(!isInit(flag)||!eq(clear,0x4778,0xe7fd)||!fit(clear+4,8)||w(clear+4)!==0xe51ff004||
            (w(clear+8)&3)||w(clear+8)<0x03000000||w(clear+8)>0x03007ffc)continue;
        const thunk=bl(c+10),skip=cond(c+4,0);
        if(skip<=c+0x34||skip!==cond(c+20,0)||!fit(skip,2)||!eq(thunk,0x4718)||
            !eq(c,0x6ab0,0x2800)||!eq(c+6,0x6803,0x689b)||!eq(c+14,0x6ab7,0x0004,0x2f00)||
            !eq(c+22,0x6045,0x6a33,0x6083,0x2300,0x60c3,0x683b,0x0038,0x681b)||
            bl(c+38)!==thunk||!eq(c+42,0x683b,0x61e0,0x0038,0x685b)||bl(c+50)!==thunk)continue;
        const point=lit(branch,3),q=point-ROM;
        if(point===null||(q&3)||!fit(q-8,24)||w(q-8)!==0||w(q+12)!==0)continue;
        const type=w(q-4),t=type-ROM;
        const derived=classParts(rtti(type,12));
        if(!derived||!derived.tail.startsWith("I")||!derived.tail.endsWith("EE"))continue;
        const childName=derived.tail.slice(1,-2),child=classParts(childName),parent=w(t+8);
        const base=classParts(rtti(parent,8));
        if(!child||child.tail!=="E"||!base||base.tail!=="E"||base.ns!==derived.ns||base.id===derived.id||
            parent===type||w(t)===w(parent-ROM))continue;
        const targets=[w(q),w(q+4),w(q+8)];
        if(new Set(targets).size!==3||!targets.every(target=>first(target,true)))continue;
        const create=targets[2]-ROM-1,alloc=bl(create+4),state=lit(create+30,3),r=state-ROM;
        if(!eq(create,0xb510,0x2028)||!eq(create+8,0x2300,0x6043,0x60c3,0x6103,0x6183,0x6143,0x61c3,0x6203,
            0x0003,0x3308,0x6243)||!eq(create+32,0x6003,0xbc10,0xbc02,0x4708)||
            !eq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020)||!fit(bl(alloc+10),2)||
            !eq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708)||
            state===null||(r&3)||!fit(r-8,12)||w(r-8)!==0||rtti(w(r-4),12)!==childName||
            !first(w(r)))continue;
        if(sites.has(ROM+c+8)||sites.has(ROM+c+36)||sites.has(ROM+c+48))continue;
        for(const [at,lane] of [[c+8,2],[c+36,0],[c+48,1]]){
            const receiver=hex(owner+92),target=targets[lane];
            const live=`Program.NO_CARTRIDGE&&R[3]==${hex(point)}&&R[0]==${receiver}&&${ram(6,44)}&&g.rw(R[6]+40)==R[0]&&g.rw(R[0])==R[3]`;
            sites.set(ROM+at,{code:`R[3]=(${live})?${hex(target)}:g.rw(R[3]+${4*lane});`,targets:new Set([target])});
        }

        // The other two factory slots lazily publish the same descriptor
        // returned by the created state's address point. Prove both
        // publishers, then admit just the C++ type_info::name() pointer
        // and its leading-marker read, not the rest of the name bytes.
        const stateType=w(r-4),namePointer=w(stateType-ROM+4),f=targets[1]-ROM-1,id=targets[0]-ROM-1;
        const nameInit=cond(f+16,1),idInit=cond(id+16,1),stamp=bl(branch+6);
        const initPath=(from,to)=>{
            return lit(from,3)===stateType&&eq(from+2,0x0028,0x64e3)&&
                bl(from+6)===stamp&&b(from+10)===to;
        };
        const getter=(f)=>eq(f,0xb570)&&lit(f+2,4)===owner&&eq(f+4,0x0025,0x3548,0x0028)&&
            bl(f+10)===flag&&eq(f+14,0x2800);
        if(!getter(f)||!getter(id)||nameInit!==f+38||idInit!==id+26||
            !initPath(nameInit,f+18)||!initPath(idInit,id+18)||
            !eq(id+18,0x6ce0,0xbc70,0xbc02,0x4708)||
            !eq(f+18,0x6ce3,0x6858,0x7803,0x3b2a,0x425a,0x4153,0x18c0,0xbc70,0xbc02,0x4708)||
            sites.has(ROM+f+20)||sites.has(ROM+f+22))continue;
        const live=`Program.NO_CARTRIDGE&&R[4]==${hex(owner)}&&R[5]==${hex(owner+72)}&&R[3]==${hex(stateType)}&&`+
            `(g.rw(R[5])&1)!=0&&g.rw(R[4]+76)==R[3]`;
        const site=(at,code)=>sites.set(ROM+at,{code,targets:new Set()});
        site(f+20,`R[0]=(${live})?${hex(namePointer)}:g.rw(R[3]+4);`);
        // The length-prefixed nested descriptor grammar above starts
        // with N, so its first character is not the optional '*' marker.
        site(f+22,`R[3]=(${live}&&R[0]==${hex(namePointer)})?78:g.rb(R[0]);`);

        // Open the state returned by create(), not the factory. Its
        // pointer stays in callee-saved R4 through the two proved RTTI
        // getters and the optional list growth call. Verify that both
        // edges of the growth check converge before the virtual open.
        if(!fit(r,12))continue;
        const grow=bl(c+0x86),open=c+0x78,entry=w(r+8),body=entry-ROM-1;
        if(!first(entry,true)||
            !eq(body,0xb5f0,0x46d6,0x464f,0x4646,0xb5c0,0x6a43,0x681b,0xb0a0)||
            !eq(c+0x36,0x6c31,0x6c73,0x6220,0x9406,0x4299)||cond(c+0x40,0)!==c+0x80||
            !eq(c+0x42,0xc110,0x6431,0x6b73,0x2b00)||cond(c+0x4a,0)!==c+0x74||
            !eq(c+0x4c,0x0030,0x9406,0x6bb3,0xa906,0x302c)||bl(c+0x56)!==thunk||
            !eq(c+0x74,0x6823,0x0020,0x689b)||bl(c+0x7a)!==thunk||b(c+0x7e)!==b(c+0x5a)||
            b(c+0x5a)<c-256||b(c+0x5a)>=s||
            !eq(c+0x80,0x0030,0xaa06,0x303c)||b(c+0x8a)!==c+0x46||
            !eq(grow,0xb5f0,0x4645,0x4657,0x464e,0x46de,0xb5e0,0x6806,0x6845,0x4688)||
            !eq(grow+0x76,0xb003,0xbcf0,0x46bb,0x46b2,0x46a9,0x46a0,0xbcf0,0xbc01,0x4700)||
            sites.has(ROM+open))continue;
        const created=`Program.NO_CARTRIDGE&&R[3]==${hex(state)}&&R[0]==R[4]&&${ram(4,36)}&&${ram(6,44)}&&`+
            `g.rw(R[6]+40)==${hex(owner+92)}&&g.rw(${hex(owner+92)})==${hex(point)}&&g.rw(R[4])==R[3]&&`+
            `g.rw(R[4]+28)==${hex(stateType)}&&g.rw(R[4]+32)==${hex(namePointer)}`;
        sites.set(ROM+open,{code:`R[3]=(${created})?${hex(entry)}:g.rw(R[3]+8);`,targets:new Set([entry])});

        // The common continuation sends the same owner's embedded state
        // vector to its transition routine. Its first iteration takes
        // the last live state and passes a stack result to one virtual
        // hook. Other virtual offsets require their own receiver proof.
        const join=b(c+0x7e),dispatch=bl(join+8),step=dispatch+34;
        if(!fit(r,20)||!eq(c-22,0x0035,0x6bf2,0x6c33,0x6236,0x3520,0x429a)||
            !eq(join,0x24fa,0x00a4,0x0028,0x3c01)||
            !eq(dispatch,0xb5f0,0x46c6,0xb500,0x69c3,0x6a02,0x0004,0x2501,0xb088,0x429a,0xd100)||
            !fit(b(dispatch+20),2)||
            !eq(dispatch+22,0x00ae,0x199b,0x3b04,0x6819,0x680b,0xa802,0x691b)||bl(step+2)!==thunk||
            !eq(step+6,0x466b,0x7a1b,0x2b02)||sites.has(ROM+step))continue;
        const transition=w(r+16),impl=transition-ROM-1;
        if(!(transition&1)||!eq(impl,0x6a4b,0x681b,0xb570,0x0004,0x2b00)||
            cond(impl+10,0)<=impl+10||!fit(cond(impl+10,0),2))continue;
        const frame=`Program.NO_CARTRIDGE&&R[3]==${hex(state)}&&${ram(4,36)}&&${ram(1,36)}&&${ram(13,56)}&&`+
            `R[0]==R[13]+8&&g.rw(R[13]+52)==${hex((ROM+join+12)|1)}&&g.rw(R[4]+8)==${hex(owner+92)}&&`+
            `g.rw(${hex(owner+92)})==${hex(point)}&&g.rw(R[1])==R[3]&&g.rw(R[1]+28)==${hex(stateType)}&&`+
            `g.rw(R[1]+32)==${hex(namePointer)}&&R[5]==1&&R[6]==4`;
        const inside=`int firstState=g.rw(R[4]+28),endStates=g.rw(R[4]+32);`+
            `if((firstState&3)==0&&(endStates&3)==0&&firstState<endStates&&`+
            `((firstState>=0x02000000&&endStates<=0x02040000)||(firstState>=0x03000000&&endStates<=0x03008000))&&`+
            `g.rw(endStates-4)==R[1]){R[3]=${hex(transition)};}else{R[3]=g.rw(R[3]+16);}`;
        sites.set(ROM+step,{code:`if(${frame}){${inside}}else{R[3]=g.rw(R[3]+16);}`,targets:new Set([transition])});

        // Once the transition settles, the same owner's vector is
        // traversed forwards. Here R6 has writeback (+68 from owner)
        // and R4 is the post-incremented cursor, not the state itself.
        const tick=join+0x22;
        if(!fit(r,24)||!eq(join+12,0x2c00,0xd100)||!fit(b(join+16),2)||
            !eq(join+18,0x2800)||cond(join+20,1)!==join+4||
            !eq(join+22,0x363c,0xce30,0x42ac)||cond(join+28,0)!==join+44||
            !eq(join+30,0xcc01,0x6803,0x695b)||bl(join+36)!==thunk||
            !eq(join+40,0x42a5)||cond(join+42,1)!==join+30||sites.has(ROM+tick))continue;
        const update=w(r+20);
        if(!(update&1)||!eq(update-ROM-1,0x4770))continue;
        const frameTick=`Program.NO_CARTRIDGE&&R[3]==${hex(state)}&&${ram(0,36)}&&(R[6]&3)==0&&`+
            `((R[6]>=0x02000044&&R[6]<=0x02040000)||(R[6]>=0x03000044&&R[6]<=0x03008000))&&`+
            `g.rw(R[6]-28)==${hex(owner+92)}&&g.rw(${hex(owner+92)})==${hex(point)}&&g.rw(R[0])==R[3]&&`+
            `g.rw(R[0]+28)==${hex(stateType)}&&g.rw(R[0]+32)==${hex(namePointer)}`;
        const insideTick=`int firstState=g.rw(R[6]-8),endStates=g.rw(R[6]-4);`+
            `if((firstState&3)==0&&(endStates&3)==0&&firstState<R[4]&&R[4]<=endStates&&R[5]==endStates&&`+
            `(R[4]&3)==0&&((firstState>=0x02000000&&endStates<=0x02040000)||(firstState>=0x03000000&&endStates<=0x03008000))&&`+
            `g.rw(R[4]-4)==R[0]){R[3]=${hex(update)};}else{R[3]=g.rw(R[3]+20);}`;
        sites.set(ROM+tick,{code:`if(${frameTick}){${insideTick}}else{R[3]=g.rw(R[3]+20);}`,targets:new Set([update])});

        // Only the verified type_info helper and exact unsigned strcmp
        // body can use an AOT comparison of two proved RTTI identities.
        function closedComparator(compare){
            return eq(compare,0x0003,0xb510,0x2001,0x4299,0xd00f,0x685a,0x7813,0x2000,0x2b2a,0xd00a,
                0x6849,0x780b,0x3b2a,0x4258,0x4143,0x0010,0x18c9)&&
                eq(bl(compare+34),0x7802,0x780b,0x2a00,0xd003,0x3001,0x3101,0x429a,0xd0f7,0x1ad0,0x4770)&&
                eq(compare+38,0x4243,0x4158,0xbc10,0xbc02,0x4708);
        }
        function closedComparison(call,sibling,vector,index,proof){
            const compare=bl(call),sr=sibling-ROM,siblingName=rtti(sibling,12),sp=classParts(siblingName);
            if(!sp||sp.tail!=="E"||sp.ns!==child.ns||sibling===stateType||!closedComparator(compare)||
                w(sr)!==w(stateType-ROM)||w(sr+8)!==w(stateType-ROM+8)||sites.has(ROM+call))return;
            // The verified grammar excludes '*' on both names. Evaluate
            // the exact terminal comparison; never emit a name or a prefix.
            let k=0;
            while(k<childName.length&&k<siblingName.length&&childName.charCodeAt(k)===siblingName.charCodeAt(k))k++;
            const left=k<childName.length?childName.charCodeAt(k):0,
                right=k<siblingName.length?siblingName.charCodeAt(k):0;
            const link=hex((ROM+call+4)|1),after=hex(ROM+call+4);
            // Preserve the original helper's two stack writes and
            // exact terminal register/NEG/ADC behavior, including flags.
            const guard=`Program.NO_CARTRIDGE&&R[0]==${hex(stateType)}&&R[1]==${hex(sibling)}&&R[${index}]>=0&&`+
                `${ram(3,36)}&&${ram(vector,68)}&&(R[13]&3)==0&&`+
                `((R[13]>=0x02000008&&R[13]<=0x02040000)||(R[13]>=0x03000008&&R[13]<=0x03008000))&&`+
                `${proof}&&g.rw(R[${vector}]+40)==${hex(owner+92)}&&`+
                `g.rw(${hex(owner+92)})==${hex(point)}&&g.rw(R[3])==${hex(state)}&&g.rw(R[3]+28)==R[0]&&`+
                `g.rw(R[3]+32)==${hex(namePointer)}`;
            const cursor=`int firstState=g.rw(R[${vector}]+60),endStates=g.rw(R[${vector}]+64);`+
                `if((firstState&3)==0&&(endStates&3)==0&&firstState<endStates&&`+
                `((firstState>=0x02000000&&endStates<=0x02040000)||(firstState>=0x03000000&&endStates<=0x03008000))&&`+
                `R[${index}]<((endStates-firstState)>>2)&&g.rw(firstState+(R[${index}]<<2))==R[3]){`+
                `g.ww(R[13]-8,R[4]);g.ww(R[13]-4,${link});R[1]=${link};R[2]=${left};R[0]=${left-right};`+
                `g.alu(3,0,3,g.imm(0,0),true,false,false);g.alu(5,0,0,g.shift(3,0,0,false),true,false,false);`+
                `R[14]=${hex((ROM+compare+38)|1)};R[15]=${after};}`;
            sites.set(ROM+call,{code:`R[14]=${link};R[15]=${hex(ROM+compare)};if(${guard}){${cursor}}goto gba_dispatch;`,
                targets:new Set([(ROM+compare)|1,(ROM+call+4)|1])});
        }
        // First owner loop: the sibling is lazy-published in the
        // factory singleton itself. No global strcmp reader is added.
        let compares=0;
        for(const mov of find(rom,0xffff,0x0031,HEADER+64,rom.length-8)){
            if(++compares>65536||sites.size>24)break;
            const call=mov+2,pub=b(call-46);
            if(lit(call-62,5)!==owner||!eq(call-60,0x002e,0x3640,0x0030)||bl(call-54)!==flag||
                !eq(call-50,0x2800,0xd000)||!eq(call-44,0x6be2,0x6c23,0x6c6e,0x2500,0x429a)||
                cond(call-34,1)!==call-14||!eq(call-14,0x00ab,0x589b,0x69d8,0x2800,0xd100)||
                !fit(b(call-4),2)||!eq(call+4,0x2800)||cond(call+6,0)!==call-30||
                !eq(call-30,0x6be2,0x6c23,0x3501,0x1a9b,0x109b,0x429d)||
                !eq(pub+2,0x0030,0x646b)||bl(pub+6)!==stamp||b(pub+10)!==call-44)continue;
            closedComparison(call,lit(pub,3),4,5,
                `R[6]==R[1]&&(g.rw(${hex(owner+64)})&1)!=0&&g.rw(${hex(owner+68)})==R[1]`);
        }
        // Second owner loop: the framed receiver publishes its owner
        // through [SP+72], but gets the right descriptor through a
        // different lazy singleton field [R10+108]; R11 keeps it live.
        compares=0;
        for(const mov of find(rom,0xffff,0x4659,HEADER+0xc4,rom.length-8)){
            if(++compares>65536||sites.size>24)break;
            const call=mov+2,setup=call-0xc4,pub=b(setup+14),init=lit(setup+2,0);
            if(init===null||(init&3)||init<0x03000000||init>0x03007ffc||
                !eq(setup,0x9b12)||!eq(setup+4,0x681d)||bl(setup+6)!==flag||!eq(setup+10,0x2800,0xd000)||
                !eq(setup+16,0x4653,0x6edb,0x6bea,0x469b,0x6c2b,0x2600,0x4293)||cond(setup+30,1)!==call-16||
                !eq(pub,0x4652)||lit(pub+4,0)!==init||!eq(pub+6,0x66d3)||bl(pub+8)!==stamp||b(pub+12)!==setup+16||
                !eq(call-30,0x6bea,0x6c2b,0x3601,0x1a9b,0x109b,0x429e)||(h(call-18)&0xff00)!==0xd200||
                !eq(call-16,0x00b3,0x589b,0x69d8,0x2800,0xd101)||!fit(bl(call-6),2)||
                !eq(call+4,0x2800)||cond(call+6,0)!==call-30)continue;
            const frameOwner="g.rw(R[13]+72)";
            const frameSlot=`(${frameOwner}&3)==0&&((${frameOwner}>=0x02000000&&${frameOwner}<=0x0203fffc)||`+
                `(${frameOwner}>=0x03000000&&${frameOwner}<=0x03007ffc))&&g.rw(${frameOwner})==R[5]`;
            closedComparison(call,lit(pub+2,3),5,6,
                `R[11]==R[1]&&${ram(10,112)}&&g.rw(R[10]+108)==R[1]&&(g.rw(${hex(init)})&1)!=0&&${ram(13,76)}&&${frameSlot}`);
        }
    }
    return sites;
}

function selectorRows(rom){
    const sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fit=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,...ops)=>fit(p,2*ops.length)&&ops.every((op,i)=>h(p+2*i)===op);
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)>>>8)!==(0x48|r))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?w(q):null;
    };
    const ram=(p,n)=>p!==null&&(p&3)===0&&p>=0x03000000&&p<=0x03008000-n;
    for(const p of find(rom,0xffff,0x58ca,HEADER+24,rom.length-40)){
        const end=h(p-8)&255,n=end-1,base=lit(p-4,3),off=base-ROM,
            requested=lit(p-22,6),active=lit(p-20,5),relocBase=lit(p+6,3),work=lit(p+14,3);
        if((h(p-8)>>>8)!==0x2c||n<3||n>64||!ram(requested,4)||!ram(active,4)||
            !ram(relocBase,4)||!ram(work,28)||new Set([requested,active,relocBase,work]).size!==4||
            base===null||(off&3)||!fit(off,8*n+8)||
            off<p+36&&p-24<off+8*n+8||
            !eq(p-24,0xb5f8)||!eq(p-18,0x6834,0x682b,0x429c,0xd100,0xe087)||
            !eq(p-6,0xd067)||!eq(p-2,0x00e1,0x58ca,0x185b,0x685f)||!eq(p+8,0x6811,0x681b,0x18c9)||
            !eq(p+16,0x7910,0x601a,0x2200,0x605f,0x609a,0x7318,0x6119,0x615a,0x761a,0x602c))continue;
        const roots=[],counts=[];
        for(let i=0;i<n;i++){
            const address=w(off+8*i),count=w(off+8*i+4);
            if(count<1||count>64||!ram(address,count*8)||i&&address+8*count!==roots[i-1])break;
            roots.push(address);counts.push(count);
        }
        if(roots.length!==n||roots[n-1]!==active+4||ram(w(off+8*n),8)||requested>=roots[n-1]||
            (work>=roots[n-1]&&work<roots[0]+8*counts[0]))continue;
        const live=`R[4]>=0&&R[4]<${n}&&R[6]==${hex(requested)}&&R[5]==${hex(active)}&&g.rw(R[6])==R[4]&&g.rw(R[5])!=R[4]`;
        for(const [at,values,reg,operand,extra] of [
            [p,roots,2,"R[1]+R[3]",`R[3]==${hex(base)}&&R[1]==8*R[4]`],
            [p+4,counts,7,"R[3]+4",`R[3]==${hex(base)}+8*R[4]`],
        ]){
            const statements=values.map((val,key)=>`case ${key}: R[${reg}]=${hex(val)};break;`).join("");
            const fallback=`R[${reg}]=g.rw(${operand});`;
            sites.set(ROM+at,{code:`if(${live}&&${extra}){switch(R[4]){${statements}default:${fallback}}}else{${fallback}}`,
                targets:new Set()});
        }
        if(sites.size>16)return new Map();
    }
    return sites;
}
module.exports={prepare};
