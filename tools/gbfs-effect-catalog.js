"use strict";

const ROM=0x08000000, ANY=0xffff,H=0xfffe;
const CATALOG_BRANCH=[
    0x6803,0x0006,H,0xd101,ANY,ANY,0x9c01,0x002a,0x0020,H,ANY,ANY,0x0020,ANY,ANY,
];
const IMPORT_PREFIX=[
    0x9c01,0x002a,0x0020,H,ANY,ANY,0x0020,0x0034,ANY,ANY,0x6873,0x3408,0x2b00,
    0xdd27,0x1e5a,0x2a08,0xd801,ANY,ANY,0x0022,H,0x4302,0x0752,0xd000,0xe0ad,
    0x360c,0x4286,0xd100,0xe0a9,0x085a,0x0007,0x4680,0x0026,0x2100,0x0010,0x469c,
    0xce0c,0x3101,0xc70c,0x4281,0xd1fa,0x4663,0x2601,0x0019,0x43b1,0x0089,
    0x4640,0x1862,0x4233,0xd001,0x6812,0x5042,0x009b,0x18e4,0xcc08,
];
// Companion bank pointer flows from the already proved GBFS query to a
// retained WRAM field, then into this two-count initialization corridor.
const BANK_SETUP=[
    0x2181,0x9e03,0x2001,0x0109,0x69b4,ANY,ANY,0x14b00,
    0x61f0,0x469b,0x2800,0xd100,0x1e000,0x8822,0x9903,0x620c,
    0x624a,0x8862,0x628a,0x14a00,0x4693,
];
const BANK_FIRST=[
    0x1e04,0xd101,ANY,ANY,0x9e01,0x002a,H,0x0030,ANY,ANY,0x0030,ANY,ANY,
    0x9b03,0x619c,ANY,ANY,H,ANY,ANY,
];
// Same importer, starting immediately after the second group's count load.
const GROUP_LISTS=[
    0xa814,0x0019,0x4698,ANY,ANY,0x14b00,0xa814,0x0019,0x4699,ANY,
    ANY,0x0001,0x0028,ANY,ANY,0x14900,0x0028,ANY,ANY,0x9e01,
    0x0001,0x0030,ANY,ANY,0x0030,ANY,ANY,0x0028,ANY,ANY,
    0xa814,ANY,ANY,0x4643,0x2b00,0xdd1b,0x2348,0x4453,0x0027,0x9404,
    0x2600,0x469b,0x4654,0xcf08,0x469a,0x200c,ANY,ANY,0x4653,0x4659,
    0x6083,ANY,ANY,0x6d23,0x3601,0x3301,0x6523,0x45b0,0xd1ef,0x4643,
    0x46a2,0x9c04,0x009b,0x18e4,0xcc08,0xa814,0x0019,0x4698,ANY,ANY,
    0x4649,0xa814,ANY,ANY,0x0001,0x0028,ANY,ANY,0x14900,0x0028,
    ANY,ANY,0x9e01,0x0001,0x0030,ANY,ANY,0x0030,ANY,ANY,
    0x0028,ANY,ANY,0xa814,ANY,ANY,0x2354,0x4453,0x4699,0x2600,
    0x4643,0x42b3,0xdc01,ANY,ANY,0x4657,0xcc08,0x469a,0x200c,ANY,
    ANY,0x4653,0x4649,0x6083,ANY,ANY,0x6dfb,0x3601,0x3301,0x65fb,
    0x45b0,0xd1ef,0x46ba,ANY,ANY,
];
const COMMON_CALLS=[
    [116,246],[128,254],[136,154,262,280],[144,270],[160,166,172,286,292,298],
    [202,328],[212,338],[316,356],
];
const SCALAR_COPY=[0x2200,0x0011,0x58a6,0x3101,0x5086,0x3204,0x428b,0xd1f9,0xe763];
const isAsciiBank=(a,w)=>w(a+4)===0x78616d2a&&w(a+8)===0x2a646f6d;
const hex=x=>"0x"+(x>>>0).toString(16);

function gbfsEffectCatalog(rom,member,crtBanks=[]){
    const plans=[],sites=new Map(),armSites=new Map(),headerPlans=[],eventBankOwners=[],result={plans,sites,armSites,headerPlans,eventBankOwners};
    const bindings=member?.bindings||[];
    if(bindings.length<2)return result;
    const size=rom.length,fit=(p,n)=>p>=0&&p<=size-n,h=p=>rom.readUInt16LE(p),
        b=p=>rom.readUInt8(p),w=p=>rom.readUInt32LE(p);
    const call=p=>{
        if(!fit(p,4))return -1;
        const hi=h(p),lo=h(p+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return -1;
        return p+4+(((((hi&2047)<<11)|(lo&2047))<<10)>>9);
    };
    const match=(p,pattern,literals)=>fit(p,2*pattern.length)&&pattern.every((x,i)=>x===ANY||
        (x===0x1e000?(h(p+2*i)&0xf800)===0xe000:x>0xffff?(h(p+2*i)&0xff00)===(x&0xffff):
            x===H?(h(p+2*i)&0xff00)===literals[i]:h(p+2*i)===x));
    // Check the bank container/index without importing any samples or modules.
    // https://github.com/devkitPro/maxmod/blob/master/include/mm_msl.h
    // https://github.com/devkitPro/maxmod/blob/master/include/mm_mas.h
    function bank(binding){
        const a=binding.payload-ROM,n=binding.size;
        if((a&3)||!fit(a,n)||n<24||!isAsciiBank(a,w))return null;
        const samples=h(a),modules=h(a+2),count=samples+modules;
        if(!samples||!modules||count>1024||12+4*count>n)return null;
        let prev=0;
        const moduleOffsets=[],moduleRecords=[],sampleOffsets=[];
        for(let i=0;i<count;i++){
            const off=w(a+12+i*4),end=i+1<count?w(a+16+i*4):n;
            if((off&3)||off<12+4*count||off<=prev||off>n-20||end>n||end-off<20)return null;
            const bytes=w(a+off);
            if(b(a+off+4)!==(i<samples?1:0)||b(a+off+5)!==24||bytes<12||bytes>end-off-8||end-off-8-bytes>3)
                return null;
            if(i>=samples){moduleOffsets.push(off);moduleRecords.push({body:a+off+8,bytes});}
            else sampleOffsets.push(off);
            prev=off;
        }
        return {samples,modules,moduleOffsets,moduleRecords,sampleOffsets};
    }
    const encodedBytes=(values,index)=>{
        const chars=values.map(n=>"\\u"+(n+0x400).toString(16).padStart(4,"0")).join("");
        return `(((int)"${chars}".charAt(${index}))-0x400)`;
    };
    function moduleOrders(p,rows,owner){
        const flow=[0xb570,0x0005,0x6942,0x352e,0x1853,0x334c,0x781b,0x060c,0x0e24,0x3101,0x2bfe,
            0xd0f7,0x2bff,0xd113,0x782b,0x2b01,0xd10e,0x7084,ANY,ANY,0x14b00,0x681b,0x2b00,0xd004,
            0x14a00,0x202b,0x7811,ANY,ANY,0xbc70,0xbc01,0x4700,0x7a11,0xe7e1,0x7084,0x6901,0x009b,
            0x5859,0x1853,0x5c52,0x70c2,0x2200,0x3301,0x8002,0x6243,0x6203,0x61c2,0xe7ec];
        if(p<0xc0||!match(p,flow,{})||[36,54].some(off=>!fit(call(p+off),2)||call(p+off)<0xc0))return;
        const modules=[];
        for(const {body:a,bytes} of rows){
            const n=b(a),iCount=b(a+1),sCount=b(a+2),pCount=b(a+3),repeat=b(a+8),dir=276+4*(iCount+sCount);
            if(pCount>64||repeat>=n||!Array.from({length:200-n},(_,i)=>b(a+76+n+i)).every(v=>v===255))continue;
            const orders=Array.from({length:Math.min(n+1,200)},(_,i)=>b(a+76+i));
            const offsets=Array.from({length:pCount},(_,i)=>w(a+dir+4*i));
            if(offsets.some((v,i)=>v<dir+4*pCount||v>=bytes||v>65535||(i&&offsets[i-1]>=v)))continue;
            modules.push({address:ROM+a,orders,repeat,dir,offsets,counts:offsets.map(v=>b(a+v))});
        }
        if(!modules.length||modules.reduce((n,x)=>n+x.offsets.length,0)>512)return;
        const base=x=>`${owner}&&R[2]==${hex(x.address)}`,
            bounded=(r,n)=>`R[${r}]>=0&&R[${r}]<${n}`,
            exactDir=x=>`R[1]==R[2]+${x.dir}&&${bounded(3,4*x.offsets.length)}&&(R[3]&3)==0`;
        function emit(rel,dst,valid,value){
            if(sites.has(ROM+p+rel))return;
            const cases=modules.map(x=>({guard:`${base(x)}&&${valid(x)}`,address:x.address,value:value(x)}));
            sites.set(ROM+p+rel,{guard:cases.map(x=>`(${x.guard})`).join("||"),
                assignment:`R[${dst}]=${cases.reduceRight((s,x)=>`(R[2]==${hex(x.address)}?${x.value}:${s})`,"0")};`});
        }
        emit(12,3,x=>`${bounded(1,x.orders.length)}&&R[3]==R[2]+76+R[1]`,x=>encodedBytes(x.orders,"R[1]"));
        emit(64,1,()=>"true",x=>x.repeat);
        emit(74,1,exactDir,x=>`(${encodedBytes(x.offsets.map(v=>v&255),"R[3]>>>2")}+`+
            `(${encodedBytes(x.offsets.map(v=>v>>>8),"R[3]>>>2")}<<8))`);
        emit(78,2,x=>`R[3]==R[2]+R[1]&&(${x.offsets.map(v=>`R[1]==${v}`).join("||")})`,
            x=>x.offsets.reduceRight((s,v,i)=>`(R[1]==${v}?${x.counts[i]}:${s})`,"0"));
    }
    function moduleChannels(p,rows,owner){
        const loops=[0x2b00,0xd018,0x4640,0x0033,0x0022,0x300c,0x330c,0x320f,0x1980,
            0x7819,0x3301,0x7011,0x3228,0x4298,0xd1f9,0x4641,0x0033,0x312c,0x332c,
            0x3402,0x1989,0x781a,0x3301,0x7022,0x3428,0x428b,0xd1f9];
        if(!match(p,loops,{}))return;
        const valid=rows.filter(x=>Array.from({length:32},(_,i)=>b(x.body+12+i)).every(v=>v<=64));
        if(!valid.length)return;
        const bodies=valid.map(x=>`R[6]==${hex(ROM+x.body)}`).join("||");
        for(const [where,start,dst,stop] of [[18,12,1,0],[42,44,2,1]]){
            const idx=`(R[3]-R[6]-${start})`;
            const values=x=>encodedBytes(Array.from({length:32},(_,i)=>b(x.body+start+i)),idx);
            const selected=valid.reduceRight((tail,x)=>`(R[6]==${hex(ROM+x.body)}?${values(x)}:${tail})`,"0");
            const live=`R[8]>0&&R[8]<=32&&${idx}>=0&&${idx}<R[8]&&R[${stop}]==R[6]+${start}+R[8]`;
            const writeback=where===18?`&&R[2]==R[4]+15+40*${idx}`:"";
            if(!sites.has(ROM+p+where))sites.set(ROM+p+where,{
                guard:`${owner}&&(${bodies})&&${live}${writeback}`,assignment:`R[${dst}]=${selected};`});
        }
    }
    // Exact installed ARM corridor: function entry, context load, instrument
    // count read, and continuation. No RAM bytes are decoded at runtime.
    const playerShape=[
        0xe92d4ff0,0xe3a07001,0xe3a0e000,0xe3a08028,0xe5903014,0xe5d34001,
        0xe59f310c,0xe5901024,0xe5936000,0xe59f3104,0xe5d0c018,0xe5831004,
    ];
    const playerSites=new Set();
    for(const bank of crtBanks){
        const p=bank.source-ROM;
        if((bank.dest&3)||(p&3)||bank.dest<0x03000000||bank.dest+bank.bytes>0x03008000||
            !fit(p,bank.bytes))continue;
        const arm=new Set((bank.instructions||[]).filter(x=>x.width===4&&!x.thumb).map(x=>x.offset));
        for(const off of arm){
            if((off&3)||off<0||off+4*playerShape.length>bank.bytes)continue;
            if(playerShape.every((x,j)=>arm.has(off+4*j)&&w(p+off+4*j)===x))
                playerSites.add(bank.dest+off+20);
        }
    }
    function modulePlayer(rows,binding,m,immutable,ptr,bound){
        const head=rows.map(x=>`R[3]==${hex(ROM+x.body)}`).join("||");
        const owner=`${immutable}&&(R[0]&3)==0&&`+
            '((R[0]>=0x02000000&&R[0]<=0x0203ffe8)||(R[0]>=0x03000000&&R[0]<=0x03007fe8))&&g.rw(R[0]+20)==R[3]'+
            `&&g.rw(${hex(ptr)})==${hex(binding.payload)}&&g.rw(${hex(bound)})==${m.modules}`;
        const selected=rows.reduceRight((rest,x)=>`(R[3]==${hex(ROM+x.body)}?${b(x.body+1)}:${rest})`,"0");
        for(const site of playerSites){
            const guard=`${owner}&&(${head})`,assignment=`R[4]=${selected};`, prior=armSites.get(site);
            armSites.set(site,prior?{guard:`(${prior.guard})||(${guard})`,
                assignment:`if(${prior.guard}){${prior.assignment}}else{${assignment}}`}:{guard,assignment});
        }
    }
    // Authorize only actually consumed module header fields after the
    // matched player initialization. Never expose module/stream bytes.
    function moduleMetadata(p,binding,m,immutable,ptr,bound){
        const body=[
            0x616e,ANY,ANY,0x0032,0x7873,0x3215,0x32ff,0x78b1,0x60aa,0x001a,
            0x185b,0x3245,0x3345,0x0092,0x009b,0x18b2,0x18f3,0x2100,0x0028,
            0x60ea,0x612b,ANY,ANY,0x0028,0x79f1,ANY,ANY,0x2201,0x7973,0x712b,
            0x7933,0x762b,0x085b,0x4013,0x766b,0x79b3,0x716b,
        ];
        if(!match(p,body,{})||[2,42,50].some(off=>!fit(call(p+off),2)||call(p+off)<0xc0))return;
        const rows=m.moduleRecords.filter(({body:a,bytes})=>{
            if(bytes<276||!fit(a,bytes))return false;
            const [orders,instruments,samples,patterns]=[b(a),b(a+1),b(a+2),b(a+3)];
            if(!orders||orders>200||!patterns||!b(a+6)||!b(a+7)||
               276+4*(instruments+samples+patterns)>bytes)return false;
            return Array.from({length:orders},(_,i)=>b(a+76+i)).every(v=>v<patterns||v===254||v===255);
        });
        if(!rows.length)return;
        // Only ownership and source bounds are exported; the event compiler must
        // prove the typed representation of each stream independently.
        if(!eventBankOwners.some(x=>x.bankSlot===ptr&&x.bankCountSlot===bound&&x.bankAddress===binding.payload))
            eventBankOwners.push({bankSlot:ptr,bankCountSlot:bound,bankAddress:binding.payload,moduleCount:m.modules,
                bankBytes:binding.size,sampleOffsets:m.sampleOffsets,
                modules:rows.map(({body,bytes})=>({address:ROM+body,bytes}))});
        modulePlayer(rows,binding,m,immutable,ptr,bound);
        const owned=`${immutable}&&g.rw(${hex(ptr)})==${hex(binding.payload)}&&g.rw(${hex(bound)})==${m.modules}&&`+
            '(R[5]&3)==0&&((R[5]>=0x02000000&&R[5]<=0x0203ffe8)||(R[5]>=0x03000000&&R[5]<=0x03007fe8))&&g.rw(R[5]+20)==R[6]';
        const belongs=rows.map(x=>`R[6]==${hex(ROM+x.body)}`).join("||");
        const loadOwner=`${immutable}&&(R[0]&3)==0&&((R[0]>=0x02000000&&R[0]<=0x0203ffe8)||`+
            '(R[0]>=0x03000000&&R[0]<=0x03007fe8))&&g.rw(R[0]+20)==R[2]'+
            `&&g.rw(${hex(ptr)})==${hex(binding.payload)}&&g.rw(${hex(bound)})==${m.modules}`;
        moduleOrders(call(p+42),rows,loadOwner);
        moduleChannels(p+86,rows,owned);

        for(const [rel,field,reg] of [[8,1,3],[14,2,1],[48,7,1],[56,5,3],[60,4,3],[70,6,3]]){
            const select=rows.reduceRight((rest,x)=>`(R[6]==${hex(ROM+x.body)}?${b(x.body+field)}:${rest})`,"0");
            if(!sites.has(ROM+p+rel))sites.set(ROM+p+rel,{guard:`${owned}&&(${belongs})`,assignment:`R[${reg}]=${select};`});
        }
    }
    function moduleDirectory(binding,m,immutable){
        if(m.modules>64)return; // bound the emitted selector expression
        const slots=(p)=>{
            const at=((p+4)&~3)+4*(h(p)&255);
            return (h(p)&0xff00)===0x4a00&&fit(at,4)?w(at):null;
        };
        const anchors=rom.matchHalfwords?rom.matchHalfwords(0xffff,0x8811,0xc0,size-1):
            (function*(){for(let p=0xc0;p+2<=size;p+=2)if(h(p)===0x8811)yield p;})();
        for(const load of anchors){
            const p=load-22;
            // Bound the module before loading header + reading the slot
            // (samples + module + 3, i.e. byte offset 12 plus index*4).
            if(!fit(p,38)||![0x6812,0x4294,0xd303,0x86a8].every((op,i)=>h(p+2+2*i)===op)||
               (h(p+10)&0xf800)!==0xe000||
               ![0x6812,0x0016,0x8811,0x1864,0x2100,0x3403,0x00a4,0x58a2,0x3608,0x18b6]
                    .every((op,i)=>h(p+18+2*i)===op))continue;
            const fallback=p+14+((h(p+10)<<21)>>20);
            const ptr=slots(p+16),bound=slots(p);
            if(!fit(fallback,2)||fallback>=p&&fallback<p+38||ptr===null||bound!==ptr+8||(ptr&3)||
               ptr<0x03000000||bound+4>0x03007ffc)continue;
            const base=hex(binding.payload), owner=`${immutable}&&R[2]==${base}&&R[6]==R[2]&&g.rw(${hex(ptr)})==R[2]&&g.rw(${hex(bound)})==${m.modules}`;
            const first=4*(3+m.samples),delta=`(R[4]-${first})`;
            const selector=m.moduleOffsets.reduceRight((rest,n,i)=>`(${delta}==${4*i}?${n}:${rest})`,"0");
            if(!sites.has(ROM+load)&&!sites.has(ROM+load+10)){
                sites.set(ROM+load,{guard:`${owner}&&R[4]>=0&&R[4]<${m.modules}`,assignment:`R[1]=${m.samples};`});
                sites.set(ROM+load+10,{guard:`${owner}&&${delta}>=0&&${delta}<${4*m.modules}&&(${delta}&3)==0`,assignment:`R[2]=${selector};`});
                moduleMetadata(load+42,binding,m,immutable,ptr,bound);
            }
        }
    }
    function ids(binding,marker,m){
        const a=binding.payload-ROM,len=binding.size;
        if((a&3)||(len&3)||len<16||len>4096||!fit(a,len)||w(a)!==marker)return null;
        let p=4;
        const seen=[new Set(),new Set()],list=[];
        for(let i=0;i<3;i++){
            if(p>len-4)return null;
            const count=w(a+p),type=i===0?0:1; p+=4;
            if(!count||count>(len-p)/4)return null;
            const max=i===0?m.samples:m.modules;
            const group=[];
            for(let j=0;j<count;j++,p+=4){
                const id=w(a+p);
                if(id>=max||seen[type].has(id))return null;
                seen[type].add(id);group.push(id);
            }
            list.push(group);
        }
        return p===len&&seen[1].size===m.modules?list:null;
    }
    for(const entry of bindings){
        const p=(entry.ret&~1)-ROM,old=p-40,code=call(p+8);
        if(!match(p,CATALOG_BRANCH,{2:0x2b00,9:0x4900})||
           !match(old,BANK_FIRST,{6:0x4900,17:0x4900})||
           !match(code,IMPORT_PREFIX,{3:0x4900,20:0x4800})||
           [old+4,old+16,old+22,old+30,old+36,p+20,p+26,code+8,code+16,code+34].some(q=>!fit(call(q),2)))
            continue;
        const sibling=bindings.find(o=>o.ret===(ROM+old+1)&&o.archive===entry.archive&&
                o.getter===entry.getter&&o.payload!==entry.payload);
        if(!sibling)continue;
        const m=bank(sibling),marker=h(p+4)&255;
        if(!m||!marker)continue;
        const lists=ids(entry,marker,m);
        if(!lists||sites.has(ROM+p)||sites.has(ROM+code+20))continue;
        const sizes=lists.map(x=>x.length);
        const immutable=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}`;
        sites.set(ROM+p,{guard:`${immutable}&&R[0]==${hex(entry.payload)}&&R[1]==${hex(entry.ret)}`,
            assignment:`R[3]=${marker};`});
        sites.set(ROM+code+20,{guard:`${immutable}&&R[6]==${hex(entry.payload)}&&R[4]==R[6]`,
            assignment:`R[3]=${sizes[0]};`});
        // The first list is copied into the original live destination. Later
        // groups keep their original allocator and list-append calls. Their
        // only specialization is an exact element load at proved addresses.
        // Match every local branch and each mirrored call relationship;
        // no load access is extended to another call site or to audio bytes.
        const data=entry.payload+8,aCount=sizes[0],pairs=aCount>>>1;
        const second=data+4*aCount,third=second+4+4*sizes[1];
        const section=(rel,guard,assignment)=>sites.set(ROM+code+rel,{
            guard:`${immutable}&&(${guard})`,assignment,
        });
        const encoded=(values,index)=>{
            // IDs <=1023 are encoded as source-safe fixed Java code units
            // U+0400..U+07FF; no raw audio or unrelated ROM data is retained.
            const chars=values.map(n=>"\\u"+(n+0x400).toString(16).padStart(4,"0")).join("");
            return `(((int)"${chars}".charAt(${index}))-0x400)`;
        };
        const known=(n,k)=>`R[${n}]>=0&&R[${n}]<${k}`;
        const bulk=[72,100,108],scalar=match(code+398,SCALAR_COPY,{});
        const groups=match(code+110,GROUP_LISTS,{})&&COMMON_CALLS.every(offsets=>{
            const first=call(code+offsets[0]);
            return fit(first,2)&&offsets.every(off=>call(code+off)===first);
        });
        if(bulk.every(rel=>!sites.has(ROM+code+rel))){
            const source=`R[4]==${hex(data)}`;
            if(pairs)section(72,`${source}&&R[12]==${aCount}&&R[0]==${pairs}&&${known(1,pairs)}&&R[6]==R[4]+8*R[1]&&R[7]==R[8]+8*R[1]`,
                `R[2]=${encoded(lists[0],"2*R[1]")};R[3]=${encoded(lists[0],"2*R[1]+1")};R[6]+=8;`);
            if(aCount&1)section(100,`${source}&&R[3]==${aCount}&&R[1]==${(aCount-1)*4}&&R[2]==R[4]+R[1]&&R[0]==R[8]`,
                `R[2]=${lists[0][aCount-1]};`);
            section(108,`R[4]==${hex(second)}&&R[3]==${aCount*4}`,`R[3]=${sizes[1]};R[4]+=4;`);
            if(scalar&&!sites.has(ROM+code+402))
                section(402,`${source}&&R[3]==${aCount}&&${known(1,aCount)}&&R[2]==4*R[1]`,
                    `R[6]=${encoded(lists[0],"R[1]")};`);
        }
        if(groups&&[196,238,322].every(rel=>!sites.has(ROM+code+rel))){
            section(196,`R[8]==${sizes[1]}&&${known(6,sizes[1])}&&R[7]==${hex(second+4)}+4*R[6]`,
                `R[3]=${encoded(lists[1],"R[6]")};R[7]+=4;`);
            section(238,`R[4]==${hex(third)}&&R[3]==${sizes[1]*4}`,
                `R[3]=${sizes[2]};R[4]+=4;`);
            section(322,`R[8]==${sizes[2]}&&${known(6,sizes[2])}&&R[4]==${hex(third+4)}+4*R[6]`,
                `R[3]=${encoded(lists[2],"R[6]")};R[4]+=4;`);
        }
        const setup=p+30,header=setup+26;
        if(match(setup,BANK_SETUP,{})&&fit(call(setup+10),2)&&
            (h(setup+24)&0x400)===0&&fit(setup+28+2*(h(setup+24)&0x7ff),2)&&
            setup+28+2*(h(setup+24)&0x7ff)>=header+12&&
            !sites.has(ROM+header)&&!sites.has(ROM+header+8)){
            const privateRam=(e,width)=>`(${e}&3)==0&&((${e}>=0x02000000&&${e}<=${hex(0x02040000-width)})||(${e}>=0x03000000&&${e}<=${hex(0x03008000-width)}))`;
            const guard=`${immutable}&&R[4]==${hex(sibling.payload)}&&${privateRam("R[13]",16)}&&${privateRam("R[6]",44)}&&R[6]==g.rw(R[13]+12)&&g.rw(R[6]+24)==R[4]&&${privateRam("R[0]",4)}&&g.rw(R[6]+28)==R[0]`;
            sites.set(ROM+header,{guard,assignment:`R[2]=${m.samples};`});
            sites.set(ROM+header+8,{guard:`${guard}&&R[1]==R[6]&&g.rw(R[1]+32)==R[4]&&g.rw(R[1]+36)==${m.samples}`,
                assignment:`R[2]=${m.modules};`});
            headerPlans.push({address:sibling.payload,sampleSite:ROM+header,moduleSite:ROM+header+8,samples:m.samples,modules:m.modules});
            moduleDirectory(sibling,m,immutable);
        }
        plans.push({site:ROM+p,countSite:ROM+code+20,marker,listCounts:sizes,
            bankSamples:m.samples,bankModules:m.modules});
    }
    return result;
}
module.exports={gbfsEffectCatalog};
