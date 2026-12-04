"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0;

function prepare(rom,world=[]){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const candidates=new Map(),sites=new Map(),tables=new Map(),memberships=new Map(),flagSets=new Map(),bitBanks=new Map(),recordBanks=new Map();
    for(const p of find(rom,0xfe00,0x5800,HEADER+8,rom.length-8)){
        const load=h(p),dst=load&7,base=load>>>3&7,index=load>>>6&7,
            literal=h(p-2),right=h(p-4),left=h(p-6),add=h(p-8);
        if(base===index||(literal&0xff00)!==(0x4800|(base<<8))||
            (right&0xf83f)!==(0x0800|(index<<3)|index)||(left&0xf83f)!==((index<<3)|index)||
            (add&0xfe07)!==(0x1c00|index))continue;
        const bits=32-(left>>>6&31),count=1<<bits;
        if(bits<1||bits>4||(right>>>6&31)!==30-bits)continue;
        const op=h(p+2),lhs=op&7,rhs=op>>>3&7;
        const compare=(op&0xffc0)===0x4280&&lhs!==rhs&&(lhs===dst||rhs===dst)
            &&(h(p+4)&0xf000)===0xd000&&(h(p+4)&0x0f00)<0x0e00;
        const store=(op&0xf800)===0x6000&&lhs===dst&&rhs!==dst&&(op>>>6&31)>0;
        if(!compare&&!store)continue;
        const pool=((p+2)&~3)+4*(literal&255);
        if(!ok(pool,4)||pool+4>p-8&&pool<p+6)continue;
        const source=w(pool),at=source-ROM,end=at+4*count;
        if((at&3)||!ok(at,4*count)||(end>p-8&&at<p+6)||(end>pool&&at<pool+4))continue;
        const group=candidates.get(source)||{count,reads:[],conflict:false};
        group.conflict||=group.count!==count;
        group.reads.push({p,dst,base,index,compare,store});
        candidates.set(source,group);
        if(candidates.size>128)return {sites:new Map(),tables:new Map(),memberships:new Map(),flagSets:new Map(),bitBanks:new Map(),recordBanks:new Map()};
    }
    for(const [source,{count,reads,conflict}] of candidates){
        if(conflict||!reads.some(r=>r.compare)||!reads.some(r=>r.store)||reads.length>16)continue;
        const values=Array.from({length:count},(_,i)=>w(source-ROM+4*i));
        if(values.some(x=>x>=count)||new Set(values).size<2)continue;
        const hex="0x"+source.toString(16);
        tables.set(source,values);
        for(const {p,dst,base,index} of reads){
            const b=`R[${base}]`,i=`R[${index}]`,addr=`(${b}+${i})`;
            const direct=values.reduceRight((s,v,j)=>`${i}==${4*j}?${v}:${s}`,`g.rw(${addr})`);
            sites.set(ROM+p,`R[${dst}]=${b}==${hex}?( ${direct} ):g.rw(${addr});`);
        }
    }
    // The two signed input bytes form a composite ID, compared against a
    // halfword list. Both the first test and loop termination must depend
    // on the same explicitly loaded sentinel; preserve every original step.
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const source=p=>{
        const q=((p+4)&~3)+4*(h(p)&255);
        return ok(q,4)?w(q):null;
    };
    for(const p of find(rom,0xffff,0x8810,HEADER+24,rom.length-54)){
        const f=p-24;
        if(!eq(f,[0xb510])||(h(f+2)&0xff00)!==0x4800||
            !eq(f+4,[0x2100,0x5641,0x0209,0x7840,0x0600,0x1600,0x1840,0x0400,0x0c03])||
            (h(p-2)&0xff00)!==0x4a00||(h(p+2)&0xff00)!==0x4900||
            !eq(p+4,[0x4288,0xd012,0x1c0c,0x1c11,0x8810,0x4298,0xd108,0x2001,0xe00c])||
            !eq(f+60,[0x3102,0x3202,0x8808,0x42a0,0xd1ee,0x2000,0xbc10,0xbc02,0x4708]))continue;
        const slot=source(f+2),base=source(p-2),at=base-ROM;
        if(!(slot>=0x02000000&&slot+2<=0x02040000||slot>=0x03000000&&slot+2<=0x03008000)||
            (at&1)||!ok(at,6)||source(p+2)!==65535||memberships.size>=32)continue;
        const values=[];
        let complete=false;
        for(let j=0;j<=64&&ok(at+2*j,2);j++){
            const v=h(at+2*j);
            if(v===65535){values.push(v);complete=j>=2;break;}
            if(j===64||(v&0x8080)||values.includes(v))break;
            values.push(v);
        }
        if(!complete||at<f+78&&at+2*values.length>f)continue;
        memberships.set(base,values);
        for(const [off,reg] of [[24,2],[36,2],[64,1]])
            sites.set(ROM+f+off,`R[0]=NativeThumbEnumTables.member(g,R[${reg}],0x${base.toString(16)});`);
    }
    // A fixed-width pair list is type-checked by an independent record
    // comparator. Follow the limit from that comparator, use the pair
    // sentinel, and scope the halfword reads to this original caller.
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    for(const p of find(rom,0xffff,0x8848,HEADER+16,rom.length-62)){
        const f=p-16,test=bl(f+36);
        if(!eq(f,[0xb570,0x2400])||!ok(bl(f+4),2)||(h(f+8)&0xff00)!==0x4900||
            !eq(f+10,[0x8808,0x2800,0xd01b,0x8848,0x2800,0xd018,0x1c0d,0x1cae,0x00a1,
                0x1948,0x8800,0x1989,0x8809])||
            !eq(f+40,[0x0600,0x0e00,0x2801,0xd10b,0x1c60,0x0600,0x0e04,0x00a1,0x1948,0x8800,
                0x2800,0xd003,0x1988,0x8800,0x2800,0xd1e8,0xbc70,0xbc01,0x4700])||
            !ok(test,56)||!eq(test,[0xb5f0,0x0400,0x0c04,0x0409,0x0c0d,0x2300])||
            (h(test+12)&0xff00)!==0x4e00||!eq(test+14,[0x6832,0x0099,0x1850,0x27a6,0x00bf,0x19c0,0x8800,0x42a0,0xd111])||
            !eq(test+44,[0x0400,0x0c00,0x1941])||(h(test+50)&0xff00)!==0x4800||
            !eq(test+52,[0x4281,0xdd21]))continue;
        const max=source(test+50),base=source(f+8),at=base-ROM,values=[];
        if(max===null||max<16||max>9999||(at&1)||!ok(at,8)||memberships.has(base)||memberships.size>=32)continue;
        let ended=false;
        for(let j=0;j<=32&&ok(at+4*j,4);j++){
            const k=h(at+4*j),v=h(at+4*j+2);
            if(k===0&&v===0){values.push(k,v);ended=j>=1;break;}
            if(j===32||k===0||k>max||v===0||v>max)break;
            values.push(k,v);
        }
        if(!ended||at<f+80&&at+2*values.length>f||at<test+56&&at+2*values.length>test)continue;
        memberships.set(base,values);
        for(const [off,dst,src] of [[10,0,"R[1]"],[16,0,"R[1]+2"],[30,0,"R[0]"],[34,1,"R[1]"],
            [58,0,"R[0]"],[66,0,"R[0]"]])
            sites.set(ROM+f+off,`R[${dst}]=NativeThumbEnumTables.member(g,${src},0x${base.toString(16)});`);
    }
    // The same composite-ID query may take its source as an argument
    // rather than a literal inside the loop. Verify each literal wrapper
    // before exporting that list, including explicitly empty vectors.
    for(const p of find(rom,0xffff,0x8810,HEADER+26,rom.length-44)){
        const f=p-26;
        if(!ok(f,72)||!eq(f,[0xb510,0x1c02])||(h(f+4)&0xff00)!==0x4800||
            !eq(f+6,[0x6800,0x2104,0x5641,0x0209,0x7940,0x0600,0x1600,0x1840,0x0400,0x0c03,0x8810])||
            (h(f+28)&0xff00)!==0x4900||
            !eq(f+30,[0x4288,0xd00e,0x1c0c,0x1c11,0x8808,0x4298,0xd105,0x2001,0xe008])||
            !eq(f+56,[0x3102,0x8808,0x42a0,0xd1f2,0x2000,0xbc10,0xbc02,0x4708])||
            source(f+28)!==65535)continue;
        const slot=source(f+4);
        if(slot===null||(slot&3)||!(slot>=0x02000000&&slot<=0x0203fffc||slot>=0x03000000&&slot<=0x03007ffc))continue;
        const lists=[];
        for(const a of find(rom,0xff00,0x4800,HEADER+2,rom.length-9)){
            if(!eq(a-2,[0xb500])||bl(a+2)!==f||!eq(a+6,[0xbc02,0x4708]))continue;
            const base=source(a),at=base-ROM,values=[];
            if(base===null||(at&1)||!ok(at,2)||at<f+72&&at+2>f||memberships.has(base)||
                memberships.size+lists.length>=32||lists.includes(base))continue;
            let ended=false;
            for(let j=0;j<=96&&ok(at+2*j,2);j++){
                const v=h(at+2*j);
                if(v===65535){values.push(v);ended=true;break;}
                if(j===96||(v&0x8080)||values.includes(v))break;
                values.push(v);
            }
            if(!ended||at<f+72&&at+2*values.length>f)continue;
            lists.push(base);memberships.set(base,values);
        }
        if(!lists.length)continue;
        for(const [off,reg] of [[26,2],[38,1],[58,1]]){
            const r=`R[${reg}]`,expr=lists.reduceRight((z,base)=>
                `${r}>=0x${base.toString(16)}&&${r}<0x${(base+memberships.get(base).length*2).toString(16)}?
                NativeThumbEnumTables.member(g,${r},0x${base.toString(16)}):${z}`,`g.ldrh(${r})`);
            sites.set(ROM+f+off,`R[0]=${expr};`.replace(/\s+/g," "));
        }
    }
    // A pair of adjacent counted halfword initializers writes fields in
    // the same live arena. The independent adjoining fill proves the
    // limits of the destination members as well as the original copies.
    function initialCopy(f){
        if(!ok(f,30)||(h(f)&0xff00)!==0x4d00||(h(f+2)&0xff00)!==0x4b00||(h(f+4)&0xff00)!==0x4a00||
            !eq(f+6,[0x6829,0x0060,0x18c9,0x1809,0x1880,0x8800,0x8008,0x1c60,0x0400,0x0c04])||
            (h(f+26)&0xff00)!==0x2c00||h(f+28)!==0xd9f3)return null;
        return {at:f+16,arena:source(f),offset:source(f+2),base:source(f+4),count:(h(f+26)&255)+1};
    }
    for(const p of find(rom,0xffff,0x8800,HEADER+20,rom.length-90)){
        const f=p-16;
        if(!eq(f-4,[0xb5f0,0x2400])||!eq(f+30,[0x2400]))continue;
        const a=initialCopy(f),b=initialCopy(f+32),fill=f+64;
        if(!a||!b||!ok(fill,48)||!eq(fill-2,[0x2400])||
            (h(fill)&0xff00)!==0x4800||!eq(fill+2,[0x4684])||
            (h(fill+4)&0xff00)!==0x4f00||(h(fill+6)&0xff00)!==0x4800||(h(fill+10)&0xff00)!==0x4e00||
            !eq(fill+8,[0x1c05])||!eq(fill+12,[0x4660,0x6802,0x0063,0x19d1,0x18c9,0x8808,0x4328,0x8008,
                0x1992,0x18d2,0x8810,0x4328,0x8010,0x1c60,0x0400,0x0c04])||
            (h(fill+44)&0xff00)!==0x2c00||h(fill+46)!==0xd9ed)continue;
        const start=source(fill+4),next=source(fill+10),limit=(h(fill+44)&255)+1;
        if(a.arena===null||a.arena!==b.arena||a.arena!==source(fill)||(a.arena&3)||
            !(a.arena>=0x02000000&&a.arena<=0x0203fffc||a.arena>=0x03000000&&a.arena<=0x03007ffc)||
            source(fill+6)!==65535||a.base===null||b.base!==a.base+2*a.count||
            a.count<2||a.count>32||b.count<2||b.count>32||limit!==b.count||
            b.offset===null||a.offset===null||a.offset<2||a.offset+2*a.count>b.offset||
            start!==b.offset+2*b.count||next!==start+2*limit||next>0x8000||
            [a.offset,b.offset,start,next].some(x=>x&1)||(a.base&1)||
            !ok(a.base-ROM,2*(a.count+b.count))||a.base-ROM<f+112&&b.base-ROM+2*b.count>f-4||
            memberships.has(a.base)||memberships.has(b.base)||memberships.size>30)continue;
        for(const q of [a,b]){
            const values=Array.from({length:q.count},(_,i)=>h(q.base-ROM+2*i));
            memberships.set(q.base,values);
            sites.set(ROM+q.at,`R[0]=NativeThumbEnumTables.member(g,R[0],0x${q.base.toString(16)});`);
        }
    }
    // A fixed row carries three same-width flag vectors and trailing
    // unrelated fields. Prove all six reads, the row/column bounds and
    // the consuming bit setter. Never export the unused row tail.
    for(const p of find(rom,0xffff,0x1901,HEADER+52,rom.length-82)){
        const f=p-52;
        if(!ok(f,134)||!eq(f,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x2200])||
            (h(f+12)&0xff00)!==0x4800||(h(f+16)&0xff00)!==0x2100||
            !eq(f+14,[0x4682])||!eq(f+18,[0x0089,0x1c0d,0x00d0,0x1a80,0x0080,0x1c01,0x4451,
                0x4688,0x4651,0x3108,0x1847])||(h(f+40)&0xff00)!==0x4900||
            !eq(f+42,[0x1846,0x2400,0x3201,0x4691,0x4640,0x1901,0x7808,0x28ff,0xd003,0x7809,0x1868])||
            !eq(f+68,[0x1939,0x7808,0x28ff,0xd003,0x7809,0x1868])||
            !eq(f+84,[0x1931,0x7808,0x28ff,0xd003,0x7809,0x1868])||
            !eq(f+100,[0x1c60,0x0600,0x0e04,0x2c07,0xd9e1,0x4649,0x0608,0x0e02])||
            (h(f+116)&0xff00)!==0x2a00||!eq(f+118,[0xd9ce,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700]))continue;
        const setter=bl(f+64),base=source(f+12),n=(h(f+116)&255)+1,at=base-ROM;
        if(setter!==bl(f+80)||setter!==bl(f+96)||!eq(setter,[0xb510,0x0400,0x0c04,0x1c20])||
            !ok(bl(setter+8),2)||!eq(setter+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,
                0x7810,0x4301,0x7011,0x2000,0xbc10,0xbc02,0x4708])||
            base===null||source(f+40)!==base+16||!ok(at,28*n)||n<2||n>32||
            at<f+134&&at+28*n>f||flagSets.size>=16)continue;
        const IDs=[];
        for(let i=0;i<n;i++)for(let j=0;j<24;j++)IDs.push(rom.readUInt8(at+28*i+j));
        if(!IDs.includes(255)||IDs.every(x=>x===255))continue;
        flagSets.set(base,IDs);
        for(const [off,dst] of [[54,0],[60,1],[70,0],[76,1],[86,0],[92,1]])
            sites.set(ROM+f+off,`R[${dst}]=NativeThumbEnumTables.flagId(g,R[1],0x${base.toString(16)});`);
    }
    // The optional router consumes the two selector bytes directly
    // ahead of each proved flag vector. Verify their map identities
    // independently; unrelated two-byte fields remain inaccessible.
    if(world.length&&flagSets.size)for(const p of find(rom,0xffff,0x5608,HEADER+26,rom.length-76)){
        const f=p-26,worker=bl(f+86);
        if(!ok(f,100)||!eq(f,[0xb570,0x24ff,0x2200])||(h(f+6)&0xff00)!==0x4e00||
            (h(f+8)&0xff00)!==0x4800||!eq(f+10,[0x6803,0x2504,0x575d,0x00d0,0x1a80,0x0080,0x1981,0x2000,
                0x5608,0x42a8,0xd107,0x7849,0x0609,0x1609,0x2005,0x5618,0x4281,0xd100,0x1c14,
                0x1c50,0x0600,0x0e02])||(h(f+54)&0xff00)!==0x2a00||
            !eq(f+56,[0xd9ea,0x2cff,0xd00f])||!eq(f+94,[0xbc70,0xbc01,0x4700])||
            !ok(worker,42))continue;
        const n=(h(f+54)&255)+1,base=source(f+6),slot=source(f+8),flags=flagSets.get(base+4),at=base-ROM;
        if(base===null||!flags||flags.length!==24*n||!ok(at,28*n)||
            (h(worker+12)&0xff00)!==0x4800||source(worker+12)!==base+4||slot===null||
            !(slot>=0x02000000&&slot<=0x0203fffc||slot>=0x03000000&&slot<=0x03007ffc))continue;
        const reads=[[],[]];
        for(let i=0;i<n;i++){
            const row=at+28*i,g=rom.readUInt8(row),m=rom.readUInt8(row+1);
            if(!world.some(p=>g<p.groups.length&&m<(p.groups[g+1]??p.records.length)-p.groups[g]))break;
            reads[0].push(g);reads[1].push(m);
        }
        if(reads[0].length!==n)continue;
        for(const [i,off,reg] of [[0,26,0],[1,32,1]]){
            const from=`R[1]${i?"+1":""}`,suffix=i?`g.rb(${from})`:`(byte)g.rb(${from})`;
            const typed=reads[i].reduceRight((z,x,j)=>`R[1]==0x${(base+28*j).toString(16)}?${x}:${z}`,suffix);
            sites.set(ROM+f+off,`R[${reg}]=${typed};`);
        }
    }
    // The initializer reloads the SAME zero record every iteration.
    // Its neighboring ROM words do not belong to this copy. Establish
    // the destination count and stride from an independent occupied-slot scan.
    for(const p of find(rom,0xffff,0xc8e0,HEADER+12,rom.length-18)){
        const f=p-12;
        if(!ok(f,32)||!eq(f,[0xb5f0])||(h(f+2)&0xff00)!==0x4c00||(h(f+4)&0xff00)!==0x4b00||
            (h(f+6)&0xff00)!==0x2200||
            !eq(f+8,[0x1c19,0x1c20,0xc8e0,0xc1e0,0x330c,0x3a01,0x2a00,0xdaf7,
                0x2000,0xbcf0,0xbc02,0x4708]))continue;
        const count=(h(f+6)&255)+1,src=source(f+2),dest=source(f+4),at=src-ROM;
        if(count<2||count>64||src===null||(at&3)||!ok(at,12)||w(at)||w(at+4)||w(at+8)||
            dest===null||(dest&3)||!(dest>=0x02000000&&dest+12*count<=0x02040000||
                dest>=0x03000000&&dest+12*count<=0x03008000))continue;
        let reader=false;
        for(const q of find(rom,0xffff,0x7ac8,HEADER+2,rom.length-33)){
            if((h(q-2)&0xff00)!==0x4900||source(q-2)!==dest||
                !eq(q+2,[0x2800,0xd00b,0x1c60,0x0600,0x0e04,0x2c00|(count-1),0xd806,
                    0x0060,0x1900,0x0080,0x1840,0x7ac0,0x2800,0xd1f3]))continue;
            reader=true;break;
        }
        if(!reader)continue;
        const code=[5,6,7].map((r,i)=>
            `R[${r}]=R[0]==0x${src.toString(16)}?0:g.rw((R[0]&~3)+${4*i});`);
        sites.set(ROM+p,code.join("")+"R[0]+=12;");
    }
    // Two mode-selectors use the same bank: one copies a fixed row,
    // while the other reads a single member. Derive the exact row count
    // from the layout and prove the copy consumer's original word stride.
    for(const p of find(rom,0xffff,0x7811,HEADER+2,rom.length-82)){
        const f=p-2,g=f+28;
        if(!ok(f,84)||(h(f)&0xff00)!==0x4800||
            !eq(f+2,[0x7811,0x0089,0x1809,0x6808,0x2100])||(h(f+12)&0xff00)!==0x2200||
            !eq(f+18,[0xbc10,0xbc01,0x4700])||!eq(g,[0xb570,0x0600,0x0e02])||(h(g+6)&0xff00)!==0x2a00||
            !eq(g+8,[0xd818])||(h(g+10)&0xff00)!==0x4900||(h(g+12)&0xff00)!==0x4800||
            !eq(g+14,[0x7800,0x0080,0x1840,0x6801,0x0050,0xe00a])||
            !eq(g+36,[0x1d21,0x1851])||(h(g+40)&0xff00)!==0x4800||
            !eq(g+42,[0x7800,0x6809,0x0040,0x1840,0x8800]))continue;
        const copy=bl(f+14),len=h(f+12)&255,base=source(f),at=base-ROM;
        if(len<2||len>32||(h(g+6)&255)!==len-1||base===null||source(g+10)!==base||(at&3)||!ok(at,8)||
            source(g+12)!==source(g+40)||
            !eq(copy,[0xb570,0x1c05,0x0609,0x0e0c,0x0612,0x0e16,0x42b4,0xd209,0x8828,0x1c21])||
            !ok(bl(copy+20),2)||!eq(copy+24,[0x3502,0x1c60,0x0600,0x0e04,0x42b4,0xd3f5,0xbc70,0xbc01,0x4700]))continue;
        const slot=source(g+12),first=w(at),n=(base-first)/(2*len);
        if(!Number.isInteger(n)||n<2||n>8||!ok(first-ROM,2*n*len)||memberships.size+n>32||
            !(slot>=0x02000000&&slot<0x02040000||slot>=0x03000000&&slot<0x03008000))continue;
        const sources=Array.from({length:n},(_,i)=>w(at+4*i));
        if(sources.some((v,i)=>v!==first+2*len*i||memberships.has(v)))continue;
        for(const from of sources){
            const words=Array.from({length:len},(_,i)=>h(from-ROM+2*i));
            memberships.set(from,words);
        }
        for(const [off,dst,src] of [[8,0,1],[48,1,0]]){
            const r=`R[${src}]`,tree=sources.reduceRight((z,x,i)=>
                `${r}==0x${(base+4*i).toString(16)}?0x${x.toString(16)}:${z}`,`g.rw(${r})`);
            sites.set(ROM+f+off,`R[${dst}]=${tree};`);
        }
        for(const [where,r] of [[copy+16,5],[g+50,0]]){
            const reg=`R[${r}]`,tree=sources.reduceRight((z,x)=>
                `${reg}>=0x${x.toString(16)}&&${reg}<0x${(x+2*len).toString(16)}?NativeThumbEnumTables.member(g,${reg},0x${x.toString(16)}):${z}`,`g.ldrh(${reg})`);
            sites.set(ROM+where,`R[0]=${tree};`);
        }
    }
    // A packed-record reader pairs masks with right shifts. Recognize
    // the entire non-overlapping bit partition, not an opaque word bank.
    for(const p of find(rom,0xffff,0x4002,HEADER+20,rom.length-17)){
        const f=p-20;
        if(!ok(f,36)||!eq(f,[0xb500,0x1c02,0x0609,0x0e0b])||(h(f+8)&0xff00)!==0x2b00||
            !eq(f+10,[0xd808])||(h(f+12)&0xff00)!==0x4900||!eq(f+14,[0x0098,0x1840,0x6800,0x4002])||
            (h(f+22)&0xff00)!==0x4800||!eq(f+24,[0x1818,0x7800,0x40c2,0x1c10,0xbc02,0x4708]))continue;
        const masks=source(f+12),shifts=source(f+22),at=masks-ROM,count=(h(f+8)&255)+1;
        if(count<2||count>16||masks===null||(at&3)||shifts!==masks+count*4||!ok(at,5*count)||
            at<f+36&&at+5*count>f)continue;
        let offset=0;
        const pairs=[];
        for(let i=0;i<count;i++){
            const v=w(at+4*i),s=rom.readUInt8(shifts-ROM+i),trim=v>>>s,width=32-Math.clz32(trim);
            if(s!==offset||offset>=32||!trim||((trim&(trim+1))>>>0)!==0||(v>>>s<<s)>>>0!==v)break;
            pairs.push({v,s});offset+=width;
        }
        if(pairs.length!==count||offset!==32)continue;
        const literal=v=>"0x"+(v>>>0).toString(16);
        const m=pairs.reduceRight((z,r,i)=>`R[0]==${literal(masks+4*i)}?${literal(r.v)}:${z}`,"g.rw(R[0])");
        const right=pairs.reduceRight((z,r,i)=>`R[0]==${literal(shifts+i)}?${r.s}:${z}`,"g.rb(R[0])");
        sites.set(ROM+f+18,`R[0]=${m};`);sites.set(ROM+f+26,`R[0]=${right};`);
    }
    // The packed high nibble selected by the caller indexes a compact
    // correction for a signed position before storing its low byte.
    const nibbleReaders=new Map();
    for(const p of find(rom,0xffff,0x7800,HEADER+48,rom.length-16)){
        const f=p-48;
        if(!eq(f,[0xb530,0x0600,0x0e00,0x0612,0x0e12,0x1c0b,0x3329,0x2500,0x575d,0x8c4c])||
            (h(f+20)&0xff00)!==0x4b00||
            !eq(f+22,[0x1b64,0x881b,0x18e4,0x3408,0x23ff,0x401c,0x0924,0x2310,0x1b1b,0x045b])||
            (h(p-6)&0xff00)!==0x4c00||
            !eq(p-4,[0x1900,0x0c1b,0x7800,0x181b,0x18d2,0x3143,0x700a,0xbc30,0xbc01,0x4700]))continue;
        const base=source(p-6),state=source(f+20),at=base-ROM;
        if(state===null||state<0x02000000||state>0x0203fffe||state&1||
            base===null||!ok(at,16)||at<f+64&&at+16>f)continue;
        const cells=Array.from({length:16},(_,i)=>rom.readUInt8(at+i));
        if(new Set(cells).size<2)continue;
        nibbleReaders.set(f,{p,base,cells});
    }
    if(nibbleReaders.size)for(const q of find(rom,0xf800,0xf000,HEADER+8,rom.length-3)){
        if((h(q+2)&0xf800)!==0xf800||!eq(q-6,[0x0900,0x1c21,0x2201])||(h(q-8)&0xffc7)!==0x7ac0)continue;
        const target=q+4+((h(q)<<21)>>9)+2*(h(q+2)&2047),r=nibbleReaders.get(target);
        if(!r)continue;
        const read=r.cells.reduceRight((body,v,i)=>`(R[0]==0x${(r.base+i).toString(16)}?${v}:${body})`,"g.rb(R[0])");
        sites.set(ROM+r.p,`R[0]=${read};`);
    }
    // Packed actor state uses a nibble to select two parallel flag
    // columns. Bound both columns by the live register shifts, then
    // lower the other readers of those same proven spans.
    const flagColumns=new Map();
    for(const p of find(rom,0xffff,0x7811,HEADER+40,rom.length-20)){
        if(!eq(p-6,[0x0f12,0x1812,0x2003])||(h(p-8)&0xff00)!==0x4800||
            !eq(p+2,[0x4001,0x0089,0x796a,0x200d,0x4240,0x4010,0x4308,0x7168,0xbc30,0xbc01,0x4700])||
            (h(p-40)&0xff00)!==0x4900||!eq(p-38,[0x7ae2,0x0612,0x0f10,0x1840,0x7800,0x1c2c,0x3442,
                0x213f,0x4001,0x7823,0x2040,0x4240,0x4018,0x4308,0x7020]))continue;
        const low=source(p-8),high=source(p-40),at=low-ROM;
        if(low===null||high!==low+16||!ok(at,32)||at<p+24&&at+32>p-40||flagColumns.size>=16)continue;
        const l=Array.from({length:16},(_,i)=>rom.readUInt8(at+i)),
            r=Array.from({length:16},(_,i)=>rom.readUInt8(at+16+i));
        if(l.some(v=>v>3)||r.some(v=>v>63)||new Set(l).size<2||new Set(r).size<2)continue;
        flagColumns.set(low,{values:l,low:true});flagColumns.set(high,{values:r,low:false});
        const read=(base,reg)=>flagColumns.get(base).values.reduceRight((body,v,i)=>
            `(R[${reg}]==0x${(base+i).toString(16)}?${v}:${body})`,`g.rb(R[${reg}])`);
        sites.set(ROM+p,`R[1]=${read(low,2)};`);
        sites.set(ROM+p-30,`R[0]=${read(high,0)};`);
    }
    if(flagColumns.size)for(const p of find(rom,0xf800,0x4800,HEADER,rom.length-14)){
        const base=source(p),bank=flagColumns.get(base);if(!bank)continue;
        const op=h(p)&0xff00;
        let at=-1,src=0,dest=0;
        if(bank.low&&op===0x4900&&eq(p+2,[0x1840,0x7800,0x4770]))at=p+4;
        if(bank.low&&op===0x4a00&&eq(p+2,[0x1889,0x2303,0x780a,0x401a,0x0092,0x7943])){
            at=p+6;src=1;dest=2;
        }
        if(!bank.low&&op===0x4a00&&eq(p+2,[0x188a,0x7812,0x2342,0x181b,0x469c,0x233f])){
            at=p+4;src=2;dest=2;
        }
        if(at<0)continue;
        const code=bank.values.reduceRight((body,v,i)=>
            `(R[${src}]==0x${(base+i).toString(16)}?${v}:${body})`,`g.rb(R[${src}])`);
        sites.set(ROM+at,`R[${dest}]=${code};`);
    }
    // Two positional outcomes select one independent flag word from a
    // local stack pair. Prove the bounded classifier and one-based index
    // before reconstructing either of the ROM-to-stack reads.
    for(const p of find(rom,0xffff,0x6841,HEADER+10,rom.length-56)){
        const f=p-10;
        if(!eq(f,[0xb530,0xb082,0x1c04,0x1c0d])||(h(f+8)&0xff00)!==0x4800||
            !eq(f+10,[0x6841,0x6800,0x9000,0x9101,0x1c20])||!ok(f+20,4)||
            (h(f+20)&0xf800)!==0xf000||(h(f+22)&0xf800)!==0xf800||
            !eq(f+24,[0x0600,0x0e02,0x2a00,0xd013,0x78a1,0x0788,0x2800,0xdb14,0x2003,
                0x4240,0x4008,0x2102,0x4308,0x70a0,0x1e50,0x0080,0x4468,0x6829,0x6800,0x4301,0x6029]))continue;
        const scan=f+24+((h(f+20)<<21)>>9)+2*(h(f+22)&2047),call=scan+0x32;
        if(!eq(scan,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c05,0x7968])||
            !ok(call,4)||(h(call)&0xf800)!==0xf000||(h(call+2)&0xf800)!==0xf800||
            !eq(scan+0x130,[0x2000,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc02,0x4708]))continue;
        const bound=call+4+((h(call)<<21)>>9)+2*(h(call+2)&2047);
        if(!eq(bound,[0xb510,0x0600,0x0e04,0x1c20])||
            !eq(bound+12,[0x0600,0x2800,0xd001,0x2001,0xe008,0x1c20])||
            !eq(bound+28,[0x0600,0x2800,0xd101,0x2000,0xe000,0x2002,0xbc10,0xbc02,0x4708]))continue;
        const base=source(f+8),at=base-ROM;
        if(base===null||base&3||!ok(at,8)||at<f+66&&at+8>f)continue;
        const a=w(at),b=w(at+4);
        if(a===b||![a,b].every(v=>v>0&&v<=128&&(v&(v-1))===0))continue;
        const addr="0x"+base.toString(16);
        sites.set(ROM+p,`R[1]=R[0]==${addr}?${b}:g.rw(R[0]+4);`);
        sites.set(ROM+p+2,`R[0]=R[0]==${addr}?${a}:g.rw(R[0]);`);
    }
    // Coordinate updates consume a complete signed direction grid.
    // Require independent consumers (plain and scaled additions), then
    // lower all proved aliases, including signed tests and object writes.
    // The byte index can exceed the proved grid; preserve the normal read
    // in that case instead of clamping or treating adjacent bytes as data.
    const grids=new Map(),gridReaders=[];
    for(const p of find(rom,0xf800,0x4800,HEADER+4,rom.length-44)){
        const base=source(p),at=base-ROM;
        if(base===null||(at&3)||!ok(at,36)||at<p+44&&at+36>p-4)continue;
        const op=h(p)&0xff00,reads=[];let kind=-1;
        if(op===0x4b00&&eq(p-4,[0xb510,0x0600])&&eq(p+2,[0x0d80,0x18c0,0x8803])){
            const a=p+8,shift=(h(a)&0xfe3f)===0x001b?(h(a)>>>6&7):0,q=a+(shift?2:0);
            if(!eq(q,[0x880c,0x191b,0x800b,0x8840])||
                shift&&h(q+8)!==(shift<<6)||
                !eq(q+8+(shift?2:0),[0x8811,0x1840,0x8010,0xbc10,0xbc01,0x4700]))continue;
            reads.push([p+6,3,"R[0]"],[q+6,0,"R[0]+2"]);kind=shift?1:0;
        }else if(op===0x4900&&eq(p+2,[0x0d80,0x1845,0x2000,0x5e29,0x2900,0xdd04])&&
            eq(p+38,[0x2002,0x5e29,0x2900,0xdd04])){
            reads.push([p+8,1,"R[5]+R[0]",true],[p+40,1,"R[5]+R[0]",true]);
        }else if(op===0x4a00&&eq(p-2,[0x0609])&&eq(p+2,[0x0d89,0x1889,0x880a])){
            // Same delta pair updates two adjacent object halfwords.
            const tails=[
                [0x8c03,0x18d2,0x8402,0x8849,0x8c42,0x1889,0x8441,0x4770],
                ...[1,2,3].map(n=>[0x0012|n<<6,0x8c03,0x18d2,0x8402,0x8849,0x0009|n<<6,0x8c42,0x1889,0x8441,0x4770]),
                [0x0053,0x18d2,0x8c03,0x18d2,0x8402,0x8849,0x004a,0x1889,0x8c42,0x1889,0x8441,0x4770]];
            const tail=tails.find(a=>eq(p+8,a));if(!tail)continue;
            reads.push([p+6,2,"R[1]"],[p+8+2*tail.indexOf(0x8849),1,"R[1]+2"]);
        }else continue;
        if(!grids.has(base)){
            const values=Array.from({length:18},(_,j)=>h(at+2*j)),pairs=new Set();
            if(grids.size>=16||values[0]!==0||values[1]!==0||values.some(v=>![0,1,65535].includes(v)))continue;
            for(let j=0;j<18;j+=2)pairs.add(values[j]+65536*values[j+1]);
            if(pairs.size!==9)continue;
            grids.set(base,{values,kinds:new Set()});
        }
        if(kind>=0)grids.get(base).kinds.add(kind);
        gridReaders.push({base,reads});
    }
    for(const {base,reads} of gridReaders){
        const {values,kinds}=grids.get(base);
        if(kinds.size!==2)continue;
        memberships.set(base,values);
        for(const [p,dst,src,signed] of reads)
            sites.set(ROM+p,`R[${dst}]=NativeThumbEnumTables.member(g,${src},0x${base.toString(16)}${signed?",true":""});`);
    }
    // Some map queries use 32-bit signed coordinate pairs instead of
    // actor halfwords. Verify both independent reads and their use as
    // x/y arguments to a spatial bounds-checking function.
    for(const p of find(rom,0xffff,0x6809,HEADER+16,rom.length-32)){
        const f=p-16;
        if(!eq(f,[0xb530])||(h(f+2)&0xff00)!==0x4900||
            !eq(f+4,[0x680c,0x2100,0x5e63])||(h(f+10)&0xff00)!==0x4a00||
            !eq(f+12,[0x00c0,0x1881,0x6809,0x3107,0x185b,0x2502,0x5f61,0x3204,0x1880,0x6800,0x3007,0x1809,0x1c18])||
            !eq(f+42,[0x2101,0x4249,0x4288,0xd006,0x2001,0xe005]))continue;
        const test=bl(f+38),receiver=source(f+2),base=source(f+10),at=base-ROM;
        if(!eq(test,[0xb5f0,0x4647,0xb480,0x1c07,0x4688,0x2f00,0xdb18])||(h(test+14)&0xff00)!==0x4900||
            !eq(test+16,[0x680a,0x4297,0xda14,0x4640,0x2800,0xdb11,0x6848])||
            receiver===null||(receiver&3)||!(receiver>=0x02000000&&receiver<0x02040000||
            receiver>=0x03000000&&receiver<0x03008000)||base===null||(base&3)||!ok(at,72)||at<f+54&&at+72>f)continue;
        const words=Array.from({length:18},(_,i)=>w(at+4*i)|0),pairs=new Set();
        if(words[0]||words[1]||words.some(v=>v<-1||v>1))continue;
        for(let j=0;j<18;j+=2)pairs.add(3*words[j]+words[j+1]);
        if(pairs.size!==9)continue;
        for(const [point,reg,col] of [[p,1,0],[p+14,0,1]]){
            const addr=`R[${reg}]`,body=Array.from({length:9},(_,i)=>i).reduceRight((tail,i)=>
                `${addr}==0x${(base+8*i+4*col).toString(16)}?${words[2*i+col]}:${tail}`,`g.rw(${addr})`);
            sites.set(ROM+point,`${addr}=${body};`);
        }
    }
    // This unsigned-byte classifier addresses the entire 256-entry
    // domain. Represent each semantic flag as a bitset and reject banks
    // that cannot be proved to hold the bounded one-hot categories.
    for(const p of find(rom,0xffff,0x7801,HEADER+10,rom.length-20)){
        const f=p-10;
        if(!ok(f,34)||!eq(f,[0xb500,0x0600,0x0e00])||(h(f+6)&0xff00)!==0x4900||
            !eq(f+8,[0x1840,0x7801])||(h(f+12)&0xff00)!==0x2000||
            !eq(f+14,[0x4008,0x2800,0xd103,0x2000,0xe002])||
            !eq(f+28,[0x2001,0xbc02,0x4708]))continue;
        const mask=h(f+12)&255,base=source(f+6),at=base-ROM;
        if(![1,2,4,8].includes(mask)||base===null||!ok(at,256)||
            at<f+34&&at+256>f||(!bitBanks.has(base)&&bitBanks.size>=16))continue;
        const bitsets=Array.from({length:4},()=>Array(8).fill(0));
        let entries=0,valid=true;
        for(let j=0;j<256;j++){
            const v=rom.readUInt8(at+j);
            if(v===0)continue;
            if(v>8||(v&(v-1))!==0){valid=false;break;}
            bitsets[31-Math.clz32(v)][j>>>5]|=1<<(j&31);entries++;
        }
        if(!valid||entries<2||entries>=128||!bitsets[31-Math.clz32(mask)].some(Boolean))continue;
        bitBanks.set(base,bitsets);
        sites.set(ROM+p,`R[1]=NativeThumbEnumTables.bitByte(g,R[0],0x${base.toString(16)});`);
    }
    // Relocated coordinates consist of three signed selector bytes
    // with a pad, then two signed halfwords. Prove the empty template
    // from its initializer and the separate writer's width/placement.
    for(const p of find(rom,0xffff,0x6841,HEADER+28,rom.length-56)){
        const f=p-28;
        if(!ok(f,44)||![0,2,14,24,26,36].every((d,j)=>
            (h(f+d)&0xff00)===[0x4b00,0x4800,0x4800,0x4a00,0x4800,0x4a00][j])||
            !eq(f+4,[0x6802,0x6850,0x6891,0x6018,0x6059])||
            !eq(f+16,[0x6841,0x6800,0x6050,0x6091])||
            !eq(f+28,[0x6841,0x6800,0x6010,0x6051])||
            !eq(f+38,[0x6010,0x6051,0x4770]))continue;
        const origin=source(f),slot=source(f+2),base=source(f+26),at=base-ROM;
        if(origin===null||(origin&3)||!(origin>=0x02000000&&origin+32<=0x02040000||
            origin>=0x03000000&&origin+32<=0x03008000)||slot===null||(slot&3)||
            !(slot>=0x02000000&&slot+4<=0x02040000||slot>=0x03000000&&slot+4<=0x03008000)||
            source(f+14)!==origin+8||source(f+24)!==origin+16||source(f+36)!==origin+24||
            (at&3)||!ok(at,8)||at<f+44&&at+8>f||w(at)!==0xffffff||w(at+4)!==0xffffffff)continue;
        let writer=false;
        for(let q=f+44;q<=f+92&&ok(q,30);q+=2){
            if(eq(q,[0xb530,0x9c03,0x9d04,0x7001,0x7042,0x7083,0x0624,0x1624,0x8084,
                0x062d,0x162d,0x80c5,0xbc30,0xbc01,0x4700])){writer=true;break;}
        }
        if(!writer)continue;
        const ref="0x"+base.toString(16);
        sites.set(ROM+p,`R[1]=R[0]==${ref}?0xffffffff:g.rw(R[0]+4);`);
        sites.set(ROM+p+2,`R[0]=R[0]==${ref}?0x00ffffff:g.rw(R[0]);`);
    }
    // A spilled ordinal is encoded as an ordered halfword attribute
    // column and passed in a stack descriptor to a width-aware renderer.
    // Accept only a closed sequence, and retain ordinary reads outside it.
    for(const p of find(rom,0xffff,0x5a08,HEADER+12,rom.length-20)){
        if((h(p-12)&0xff00)!==0x9800||(h(p-10)&0xffc7)!==0x1c44||
            (h(p-8)&0xff00)!==0x9900||(h(p-6)&0xff00)!==0x9100||h(p-4)!==0x0040||(h(p-2)&0xff00)!==0x4900||
            (h(p+2)&0xff00)!==0x9000||(h(p+4)&0xff00)!==0xa800||(h(p+6)&0xff00)!==0x3000||
            (h(p+8)&0xff00)!==0x4900||h(p+10)!==0x4469||(h(p+12)&0xff00)!==0x9b00)continue;
        const call=bl(p+14),frame=source(p+8),base=source(p-2),at=base-ROM;
        if(!eq(call,[0xb5f0,0xaf03])||(h(call+4)&0xff80)!==0xb080||
            !eq(call+6,[0x9110,0x0005,0x68be,0x7a34,0xa81d,0x7004,0x7ca9,0xa81e,0x7001,0x940c,0x428c,0xd000])||
            !eq(call+32,[0x201f,0x4010])||frame===null||(frame&3)||frame<1024||frame>32768||
            base===null||(at&1)||!ok(at,8)||memberships.has(base))continue;
        const mask=h(at),entries=[];
        if(![0x2000,0x4000,0x8000].includes(mask))continue;
        let closed=false;
        for(let i=0;i<=16&&ok(at+2*i,2);i++){
            const v=h(at+2*i);
            if(v!==mask+i){closed=i===4||i===8||i===16;break;}
            if(i===16)break;
            entries.push(v);
        }
        if(!closed||overlapsRecord(at,entries.length*2,p-12,30)||overlapsRecord(at,entries.length*2,call,38))continue;
        memberships.set(base,entries);
        sites.set(ROM+p,`R[0]=NativeThumbEnumTables.member(g,R[1]+R[0],${base});`);
    }
    // A bounded index normalizer, independent row-address getter and
    // several width-specific readers jointly prove a strided catalog.
    // Emit only accessed fields, never unused text/padding/graphics.
    const atlas=new Map(),anchors=new Set();
    const limit=f=>{
        if(!eq(f,[0xb500,0x0400,0x0c01])||(h(f+6)&0xff00)!==0x2000||
            (h(f+8)&0xf83f)!==0||!eq(f+10,[0x4281,0xd801,0x1c08,0xe000,0x2000,0xbc02,0x4708]))return 0;
        const shift=h(f+8)>>>6&31,n=shift<=4?((h(f+6)&255)<<shift)+1:0;
        return n>=3&&n<=1024?n:0;
    };
    for(const p of find(rom,0xffff,0x4348,HEADER+18,rom.length-20)){
        if((h(p-2)&0xff00)!==0x2100)continue;
        const stride=h(p-2)&255;if(stride<16||stride>96||(stride&3))continue;
        if(eq(p-16,[0xb500,0x0400,0x0c00])&&eq(p-6,[0x0400,0x0c00])&&(h(p+2)&0xff00)===0x4900&&
            eq(p+4,[0x1840,0xbc02,0x4708])){
            const fn=bl(p-10),base=source(p+2);
            if(base!==null&&(base&3)===0&&limit(fn))anchors.add([base,fn,stride].join(":"));
            continue;
        }
        const f=p-18;
        if(!eq(f,[0xb510,0x0400,0x0c00])||(h(f+6)&0xff00)!==0x4c00||!eq(f+12,[0x0400,0x0c00]))continue;
        const fn=bl(f+8),base=source(f+6);
        if(base===null||(base&3))continue;
        let k=p+2,pad=0;
        if((h(k)&0xff00)===0x3400){pad=h(k)&255;k+=2;}
        if(!eq(k,[0x1900]))continue;k+=2;
        if((h(k)&0xff00)===0x3000){pad+=h(k)&255;k+=2;}
        const op=h(k),form=op&0xf800,width=form===0x7800?1:form===0x8800?2:form===0x6800?4:0,
            off=pad+(op>>>6&31)*width,n=limit(fn);
        if(!width||(op&63)!==0||!n||(off&(width-1))||off+width>stride||
            !eq(k+2,[0xbc10,0xbc02,0x4708])||!ok(base-ROM,stride*n)||overlapsRecord(base-ROM,stride*n,f,k-f+8))continue;
        const key=[base,fn,stride].join(":"),group=atlas.get(key)||{base,stride,n,views:[]};
        if(group.views.length<64)group.views.push({k,off,width});
        atlas.set(key,group);
        if(atlas.size>=32)break;
    }
    function overlapsRecord(a,n,b,m){return a<b+m&&b<a+n;}
    for(const [key,{base,stride,n,views}] of atlas){
        const kinds=new Set(views.map(v=>v.width));
        if(!anchors.has(key)||kinds.size!==3||views.length<5||views.length>=64||recordBanks.has(base))continue;
        const values=new Map(),bytes=new Set();let valid=true;
        for(const {off,width} of views){
            if(values.get(off)?.width===width)continue;
            if(Array.from({length:width},(_,i)=>off+i).some(k=>bytes.has(k))){valid=false;break;}
            const column=[];
            for(let i=0;i<n;i++){
                const at=base-ROM+i*stride+off,v=width===4?w(at):width===2?h(at):rom.readUInt8(at);
                if(width===4&&v!==0&&!ok(v-ROM,1)){valid=false;break;}
                column.push(v);
            }
            if(!valid)break;
            for(let i=0;i<width;i++)bytes.add(off+i);
            values.set(off,{width,column});
        }
        if(!valid||values.size<5)continue;
        recordBanks.set(base,{stride,n,values});
        for(const {k,off,width} of views)sites.set(ROM+k,`R[0]=NativeThumbEnumTables.record(g,R[0]+${(h(k)>>>6&31)*width},${base},${off},${width});`);
    }
    // Small delay-scale selector: accept the table only behind the
    // unsigned 0..2 branch, exact address arithmetic and counter consumer.
    const delayTables=new Map();
    for(const p of find(rom,0xffff,0x6913,HEADER+92,rom.length-12)){
        const l=h(p-8),limit=h(p-74);
        if(!eq(p-10,[0x20b0,l,0x009b,0x18d2,0x0080,0x6913,0x5809])||(l&0xff00)!==0x4a00||
           h(p-76)!==0x2b02||(limit&0xff00)!==0xd900||p-70+2*(limit&255)!==p-10||
           !eq(p-84,[0x6819,0x23af,0x009b,0x58cb,0x2b02])||
           !eq(p-48,[0x011a,0x1ad2,h(p-44),0x0113,0x1a9b,0x6b22,0x3201,0x6322,0x011b])||
           (h(p-44)&0xff00)!==0x4c00||sites.has(ROM+p))continue;
        const base=source(p-8),off=(base??0)-ROM+16;
        if((off&3)||!ok(off,12)||(off<p+12&&off+12>p-92))continue;
        const values=[w(off),w(off+4),w(off+8)];
        if(values.some(x=>x>32)||new Set(values).size!==3)continue;
        delayTables.set(base+16,values);
        const lit="0x"+base.toString(16);
        sites.set(ROM+p,`R[3] = R[2]==${lit} ? g.readProvedCartWord(R[2]+16,${values[0]}) : R[2]==${lit}+4 ? g.readProvedCartWord(R[2]+16,${values[1]}) : `+
            `R[2]==${lit}+8 ? g.readProvedCartWord(R[2]+16,${values[2]}) : g.rw(R[2]+16);`);
    }
    // A second consumer enters via nonzero/unsigned flags, then passes
    // the selected delay by register to the common constructor path.
    for(const p of find(rom,0xffff,0x5899,HEADER+132,rom.length-4)){
        const limit=h(p-112),exit=h(p+2);
        if(!eq(p-132,[0x681a,0x23af,0xb570,0x009b,0x58d3,0x0004,0xb088,0x2b00,0xd029,0x2b02])||
           (limit&0xff00)!==0xd900||p-108+2*(limit&255)!==p-4||(h(p-4)&0xff00)!==0x4a00||
           h(p-2)!==0x009b||(exit&0xf800)!==0xe000||sites.has(ROM+p))continue;
        const constructor=p+6+((exit<<21)>>20);
        if(constructor!==p-104||!ok(constructor,6)||h(constructor)!==0xa802||bl(constructor+2)<0)continue;
        const base=source(p-4),values=delayTables.get(base);
        if(!values)continue;
        const key="0x"+base.toString(16);
        sites.set(ROM+p,`R[1] = R[2]==${key}&&R[3]==4 ? g.readProvedCartWord(R[2]+R[3],${values[1]}) : `+
            `R[2]==${key}&&R[3]==8 ? g.readProvedCartWord(R[2]+R[3],${values[2]}) : g.rw(R[2]+R[3]);`);
    }
    return {sites,tables,memberships,flagSets,bitBanks,recordBanks};
}

function emit(dir,memberships,flagSets,bitBanks,recordBanks){
    const lines=["package com.gba2apk.game;","final class NativeThumbEnumTables {"];
    for(const [base,values] of memberships)lines.push(`private static final int[] M${base}={${values.join(",")}};`);
    lines.push("static int member(Game g,int p,int base){return member(g,p,base,false);}",
        "static int member(Game g,int p,int base,boolean signed){int d=p-base;if(d>=0&&(d&1)==0)switch(base){");
    for(const [base,values] of memberships)lines.push(`case ${base}:if(d<${values.length*2}){int v=M${base}[d>>>1];return signed?(short)v:v;}break;`);
    lines.push("}return signed?g.ldrsh(p):g.ldrh(p);}");
    for(const [base,IDs] of flagSets)lines.push(`private static final int[] F${base}={${IDs.join(",")}};`);
    lines.push("static int flagId(Game g,int p,int base){int d=p-base;if(d>=0&&d%28<24)switch(base){");
    for(const [base,IDs] of flagSets)lines.push(`case ${base}:if(d<${IDs.length*28/24})return F${base}[d/28*24+d%28];break;`);
    lines.push("}return g.rb(p);}");
    for(const [base,bits] of bitBanks??[])
        lines.push(`private static final int[] B${base}={${bits.flat().map(v=>"0x"+(v>>>0).toString(16)).join(",")}};`);
    lines.push("static int bitByte(Game g,int p,int base){int d=p-base;if(d>=0&&d<256)switch(base){");
    for(const [base] of bitBanks??[])lines.push(`case ${base}:{int k=d>>>5,b=d&31,v=0;for(int f=0;f<4;f++)v|=((B${base}[8*f+k]>>>b)&1)<<f;return v;}`);
    lines.push("}return g.rb(p);}");
    if(recordBanks?.size){
        for(const [base,{values}] of recordBanks)for(const [off,{column}] of values){
            const parts=[];
            for(let j=0;j<column.length;j+=128)parts.push(column.slice(j,j+128));
            for(const [j,a] of parts.entries())lines.push(`private static int[] C${base}_${off}_${j}(){return new int[]{${a.join(",")}};}`);
            lines.push(`private static final int[][] C${base}_${off}={${parts.map((_,j)=>`C${base}_${off}_${j}()`).join(",")}};`);
        }
        lines.push("static int record(Game g,int p,int b,int off,int n){int d=p-b-off;if(d>=0)switch(b){");
        for(const [base,{stride,n,values}] of recordBanks){
            lines.push(`case ${base}:if(d<${stride*n}&&d%${stride}==0){int i=d/${stride};switch(off){`);
            for(const [off,{width}] of values)lines.push(`case ${off}:if(n==${width})return C${base}_${off}[i>>>7][i&127];break;`);
            lines.push("}}break;");
        }
        lines.push("}return n==4?g.rw(p):n==2?g.ldrh(p):g.rb(p);}");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeThumbEnumTables.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
