"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,EWRAM=0x02000000,END=0x02040000;
const overlaps=(p,n,q,m)=>p<q+m&&q<p+n;
const hex=n=>"0x"+(n>>>0).toString(16);
function prepare(rom){
    const plans=[],sites=new Map(),engines=new Map(),callbackTargets=new Set(),
        b=p=>rom.readUInt8(p),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const room=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!room(HEADER,0x1aa))return {plans,sites};
    const shape=(p,a)=>!(p&1)&&room(p,2*a.length)&&a.every((v,i)=>{
        const mask=(v&0xf800)===0x4800?0xff00:v===0xf000||v===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===v;
    });
    const lit=p=>{
        const slot=((p+4)&~3)+4*(h(p)&255);
        return room(slot,4)?{slot,value:w(slot)}:null;
    };
    const call=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    // Establish the blank template independently: its first byte is a
    // sentinel, not a drawable overlay, and no other fields are initialized.
    for(const p of find(rom,0xffff,0x6843,HEADER+54,rom.length-379)){
        const start=p-54;
        if(!shape(start,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb082,0x1c05,0x2000,0x4680,0x4c00])||
            !shape(p-4,[0x4800,0x6802,0x6843,0x4900,0x2000,0x241f,0x46a0,0x600a,0x604b,0x6088,
                0x310c,0x2401,0x4264,0x44a0,0x4644,0x2c00,0xdaf5])||
            !shape(start+0x5c,[0x782f,0x2fff,0xd100,0xe09b,0x1c2e])||
            !shape(start+0x72,[0x78f1,0x7930,0x1c0a,0x4342])||
            !shape(start+0x10a,[0x78f1,0x7930,0x4348,0x0540,0x0c00])||
            !shape(start+0x14c,[0x4900,0x1c08,0x3008,0x9a01,0x1810,0x6004,0x1852,0x6830,0x6871,0x6010,0x6051])||
            !shape(start+0x170,[0x78f0,0x7931,0x1c02,0x434a])||
            !shape(start+0x182,[0x3608,0x9801,0x300c,0x9001,0x2101,0x4488,0x7837,0x2fff,0xd003,
                0x4642,0x2a1f,0xdc00,0xe766]))continue;
        const blank=lit(p-4),base=lit(p+2),again=lit(start+0x14c);
        if(!blank||!base||!again||base.value!==again.value||(base.value&3)||base.value<EWRAM||base.value+384>END)continue;
        const at=blank.value-ROM;
        if((at&3)||!room(at,8)||overlaps(at,8,start,0x1a0)||w(at)!==255||w(at+4)!==0)continue;
        engines.set(start,{start,blank:blank.value,dest:base.value,rows:new Map(),single:new Set(),indexed:new Map()});
    }
    if(!engines.size)return {plans,sites};
    let total=0;
    // Window callback executor: prove its 12-byte arena index and matching
    // high-register BX veneer before discovering any supplied callback.
    const executors=new Set();
    for(const p of find(rom,0xffff,0x4688,HEADER+8,rom.length-66)){
        const f=p-8;
        if(!shape(f,[0xb570,0x4646,0xb440,0xb082,0x4688,0x0600,0x0e00,0x4a00,0x0041,0x1809,0x0089,
            0x1889,0x680d,0x684e,0x7808,0x0a29,0x0609,0x0e09])||
            !shape(f+52,[0x0624,0x0e24,0x9401,0xf000,0xf800,0xb002,0xbc08,0x4698,0xbc70,0xbc01,0x4700])||
            !shape(call(f+58),[0x4740]))continue;
        const ptr=lit(f+14);
        if(ptr&&Array.from(engines.values()).some(e=>e.dest===ptr.value))executors.add(f);
    }
    if(executors.size)for(const p of find(rom,0xf800,0xf000,HEADER+4,rom.length-3)){
        if((h(p+2)&0xf800)!==0xf800||!executors.has(call(p)))continue;
        const mov=h(p-2),q=(mov&0xffc7)===0x1c00?p-4:p-2;
        if((h(q)&0xff00)!==0x4900)continue;
        const t=lit(q)?.value,f=t-ROM-1;
        if((t&1)&&room(f,4)&&((h(f)&0xff00)===0xb500||h(f)===0x4770))callbackTargets.add(t);
        if(callbackTargets.size>256){callbackTargets.clear();break;}
    }
    const adders=new Map();
    for(const p of find(rom,0xffff,0x7807,HEADER+0x36,rom.length-0x124)){
        const f=p-0x36;
        if(!shape(f,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x4680,0x2600,0x4900,0x7808,0x28ff,0xd00b])||
            !shape(f+0x34,[0x4640,0x7807,0x2100,0x4689,0x4800,0x6800,0x2801,0xd10e,0x4642,0x78d1,0x7910])||
            !shape(f+0xb2,[0x4642,0x78d1,0x7910,0x4348])||
            !shape(f+0x114,[0x188a,0x4643,0x6818,0x6859,0x6010,0x6051])||
            !shape(f+0x140,[0xb001,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc02,0x4708]))continue;
        const slot=lit(f+16),again=lit(f+0x104);
        const engine=[...engines.values()].find(e=>slot&&again&&slot.value===e.dest&&again.value===e.dest);
        if(engine)adders.set(f,engine);
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+14,rom.length-8)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const dest=call(p),e=adders.get(dest),q=p-14;
        if(!e||!shape(q,[0x4900,0x4c00,0x6820,0x8a40,0x0080,0x1840,0x6800])||
            !shape(p+4,[0x6821,0x2600,0x8288,0x0600,0x0e00]))continue;
        const book=lit(q),state=lit(q+2),base=book?.value-ROM;
        if(!book||!state||(state.value&3)||!(state.value>=0x02000000&&state.value<END||
            state.value>=0x03000000&&state.value<0x03008000)||!room(base,16)||base&3||
            overlaps(base,16,q,24)||e.indexed.size>=32)continue;
        const roots=[],rows=[];let prevEnd=-1;
        for(let i=0;i<17&&room(base+4*i,4);i++){
            const root=w(base+4*i),at=root-ROM;
            if(!room(at,16)||at&3||at>=base)break;
            if(prevEnd>=0&&prevEnd!==at)break;
            const group=[];let ended=false;
            for(let n=0;n<16&&at+n*8<base;n++){
                const r=at+n*8,kind=b(r),x=b(r+1),y=b(r+2),width=b(r+3),height=b(r+4),palette=b(r+5),tile=h(r+6);
                if(kind===255&&w(r)===255&&w(r+4)===0&&group.length){
                    group.push({src:ROM+r,kind,x,y,width,height,palette,tile});
                    prevEnd=r+8;ended=true;break;
                }
                if(kind>3||x>=32||y>=32||!width||!height||x+width>32||y+height>32||palette>15||tile+width*height>1024)break;
                group.push({src:ROM+r,kind,x,y,width,height,palette,tile});
            }
            if(!ended)break;
            roots.push(root);rows.push([root,group]);
        }
        // The last sentinel must finish exactly at the pointer table, whose
        // next word is not another ROM pointer. No arbitrary suffix reads.
        if(roots.length<2||roots.length>16||prevEnd!==base||!room(base+roots.length*4,4)||
            room(w(base+roots.length*4)-ROM,8)||total+rows.flatMap(x=>x[1]).length>2048)continue;
        e.indexed.set(book.value,roots);
        rows.forEach(([root,group])=>e.rows.set(root,group));
        total+=rows.flatMap(x=>x[1]).length;
        e.single.add(dest);
        e.indexSites??=new Set();e.indexSites.add(ROM+p-2);
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+16,rom.length-12)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const e=adders.get(call(p)),q=p-16;
        if(!e||!shape(q,[0x4900,0x6828,0x8a40,0x0080,0x1840,0x00f1,0x6800,0x1840])||
            !shape(p+4,[0x6829,0x0074,0x3114,0x1909,0x8008]))continue;
        if(e.indexed.has(lit(q)?.value))e.indexSites.add(ROM+p-4);
    }
    // An indexed initializer can construct each window in a counted
    // loop, then write its returned ID to a parallel workspace byte.
    for(const p of find(rom,0xf800,0xf000,HEADER+6,rom.length-27)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const dest=call(p),e=adders.get(dest),q=p-6;
        if(!e||!room(q,32)||(h(p-4)&0xff00)!==0x4900||!shape(p-2,[0x1840]))continue;
        const index=h(q)>>>3&7,work=h(p+4)>>>8&7;
        if(index<4||work<4||index===work||h(q)!==(0x00c0|(index<<3))||
            (h(p+4)&0xf800)!==0x4800||(h(p+8)&0xff00)!==0x4a00||
            !shape(p+6,[0x6801|(work<<3)])||
            !shape(p+10,[0x1889,0x1809|(index<<6),0x7008,0x1c40|(index<<3),0x0600,0x0e00|index])||
            (h(p+22)&0xff00)!==(0x2800|(index<<8))||(h(p+24)&0xff00)!==0xd900||
            p+28+((h(p+24)<<24)>>23)!==q)continue;
        const source=lit(p-4),workspace=lit(p+4)?.value,field=lit(p+8)?.value,
            count=(h(p+22)&255)+1,at=source?.value-ROM;
        if(!source||count<2||count>32||total+count>2048||!room(at,8*count)||(at&3)||
            !(workspace>=EWRAM&&workspace<=END-4||workspace>=0x03000000&&workspace<=0x03007ffc)||
            (workspace&3)||field>0x8000||overlaps(at,8*count,source.slot,4)||
            overlaps(at,8*count,q,32)||overlaps(at,8*count,dest,0x150))continue;
        const rows=[];
        for(let j=0;j<count;j++){
            const off=at+8*j,[kind,x,y,width,height,palette]=Array.from({length:6},(_,k)=>b(off+k)),tile=h(off+6);
            if(kind>3||!width||!height||x+width>32||y+height>32||palette>15||tile+width*height>1024)break;
            rows.push({src:ROM+off,kind,x,y,width,height,palette,tile});
        }
        if(rows.length!==count)continue;
        for(const r of rows)if(!e.rows.has(r.src))e.rows.set(r.src,[r]);
        e.single.add(dest);total+=count;
    }
    // A menu setup wrapper slots its other arguments into the frame but
    // forwards the live template in r0 to the independently proved adder.
    const forwarders=new Map();
    for(const p of find(rom,0xffff,0x4699,HEADER+16,rom.length-70)){
        const f=p-16,invoke=f+64;
        if(!shape(f,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb087,0x1c0e,0x4690,
            0x4699,0x9c0f,0x9d10,0x9911,0x468a,0x0636,0x0e36,0x4641,
            0x0609,0x0e09,0x4688,0x4649,0x0609,0x0e09,0x4689,0x0424,
            0x0c24,0x062d,0x0e2d,0x4651,0x0609,0x0e09,0x468a])||
            !shape(f+62,[0x4f00,0xf000,0xf800,0x7038,0x7838,0x2101,0x1c22,0x1c2b,0xf000,0xf800]))continue;
        const dest=call(invoke),slot=lit(f+62)?.value;
        if(!adders.has(dest)||!(slot>=EWRAM&&slot<END||slot>=0x03000000&&slot<0x03008000))continue;
        forwarders.set(f,dest);
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+2,rom.length-12)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const invoke=call(p),relay=forwarders.get(invoke),dest=relay??invoke,e=adders.get(dest);
        if(!e)continue;
        let q=p-(relay?18:2),sentinelPair=false;
        if(relay){
            // Another pair of adapters forwards the template in R0 and
            // differs only in its initial selection byte. Prove both
            // stores, exact callee, and common template literal.
            const selector=(pc,initial)=>shape(pc-26,[0xb500,0xb083,0x4800])&&
                room(pc-26,36)&&(h(pc-20)&0xff00)===0x2100&&
                shape(pc-18,[0x0089,0x9100])&&(h(pc-14)&0xff00)===0x2100&&
                shape(pc-12,[0x9101,0x2100|initial,0x9102,0x2102,0x2200,0x2302,0xf000,0xf800,0xb003,0xbc01,0x4700])&&
                call(pc)===invoke;
            for(const initial of [0,1]){
                const peer=p+(initial?-40:40);
                if(selector(p,initial)&&selector(peer,1-initial)&&
                    [p-20,p-14].every(at=>h(at)===h(at+peer-p))&&lit(p-22)?.value===lit(peer-22)?.value){
                    q=p-22;sentinelPair=true;break;
                }
            }
        }
        if(!shape(q,[relay&&!sentinelPair?0x4900:0x4800]))continue;
        if(relay&&!sentinelPair&&(!room(q,18)||!shape(q+2,[0x9000])||(h(q+4)&0xff00)!==0x2000||
            !shape(q+6,[0x9001,0x9402,0x1c08])||
            ![0x2100,0x2200,0x2300].every((v,i)=>(h(q+12+2*i)&0xff00)===v)))continue;
        const store=h(p+4),member=(store>>>6&31)*2,reg=store>>>3&7;
        const direct=!!relay||(store&0xf807)===0x8000&&reg>=4&&member>=8&&member<40&&
            shape(p+6,[0x0600,0x0e00,0xf000,0xf800]);
        let recorded=false;
        if(!direct&&shape(p+4,[0x4900])&&shape(p+16,[0x0600,0x0e00,0xf000,0xf800])&&room(p+6,20)){
            const scale=h(p+6),index=scale>>>3&7,row=scale&7,store=h(p+14),off=(store>>>6&31)*2,
                renderer=call(p+20),arena=lit(p+4)?.value;
            // The adder result is stored in a 40-byte state row and used
            // immediately by a renderer that reads the same window arena.
            recorded=row>=4&&row!==index&&off>=8&&off<40&&(arena&3)===0&&
                (arena>=EWRAM&&arena+640<=END||arena>=0x03000000&&arena+640<=0x03008000)&&
                shape(p+6,[0x0080|(index<<3)|row,0x1800|(index<<6)|(row<<3)|row,
                    0x00c0|(row<<3)|row])&&[0x1808|(row<<6)|row,0x1840|(row<<3)|row].includes(h(p+12))&&
                h(p+14)===(0x8000|((off/2)<<6)|(row<<3))&&
                (h(p+24)&0xfff8)===(0x8800|((off/2)<<6)|(row<<3))&&
                shape(renderer,[0xb510,0xb087,0x0600,0x0e00,0x4a00,0x0041,0x1809,0x0089,0xa804,0x1889,0xc91c,0xc01c])&&
                lit(renderer+8)?.value===e.dest;
        }
        // A lazy byte cache has its own sentinel setter. Match that
        // setter, the exact cache read/branch/write/reload/return, and
        // the RAM arena consumed by the called renderer before admitting
        // just the single template forwarded into the proved adder.
        let cached=false;
        const cache=p-12,reset=cache-12;
        if(!direct&&!recorded&&room(reset,44)&&(h(cache+2)&0xf800)===0x4800){
            const holder=h(cache+2)>>>8&7,rb=0x7800|(holder<<3),wb=0x7000|(holder<<3);
            const owner=lit(cache+2),invalid=lit(reset),renderer=call(p+8);
            const inRam=owner&&(owner.value>=EWRAM&&owner.value<END||owner.value>=0x03000000&&owner.value<0x03008000);
            if(holder>=4&&inRam&&!(owner.value>=e.dest&&owner.value<e.dest+384)&&
                shape(cache,[0xb500|(1<<holder),0x4800|(holder<<8),rb,0x28ff,0xd106,0x4800,0xf000,0xf800,
                    wb,rb,0xf000,0xf800,rb,0xbc00|(1<<holder),0xbc02,0x4708])&&
                shape(reset,[0x4900,0x20ff,0x7008,0x4770])&&invalid?.value===owner.value&&
                shape(renderer,[0xb510,0xb087,0x0600,0x0e00,0x4a00,0x0041,0x1809,0x0089,0xa804,0x1889,0xc91c,0xc01c])&&
                lit(renderer+8)?.value===e.dest)cached=true;
        }

        let published=false;
        // A direct byte-ID publisher can also own the record when two
        // independent painter calls both reload that very byte, and
        // the second one reaches the renderer of this exact arena.
        if(!relay&&!direct&&!recorded&&!cached&&room(p-14,44)&&shape(p-14,[0xb5f0,0x464f,0x4646,0xb4c0,0xb083,0x4d00])&&
            shape(p+4,[0x7028,0x7828,0x4c00,0x1c21])&&(h(p+12)&0xff00)===0x2200&&
            shape(p+14,[0xf000,0xf800,0x7828,0x2100,0x1c22])&&(h(p+24)&0xff00)===0x2300&&
            shape(p+26,[0xf000,0xf800])){
            const owner=lit(p-4)?.value,first=call(p+14),second=call(p+26),paint=room(second,42)?call(second+38):-1;
            if((owner>=EWRAM&&owner<END||owner>=0x03000000&&owner<0x03008000)&&
                !(owner>=e.dest&&owner<e.dest+384)&&
                shape(first,[0xb530,0x1c0c,0x1c15,0x0600,0x0e00,0x0424,0x0c24,0x062d,0x0e2d,0x2100,0xf000,0xf800])&&
                shape(call(first+20),[0xb500,0x0600,0x0e02,0x0609,0x0e08,0x2807,0xd866,0x0080])&&
                shape(second,[0xb530,0x1c0c,0x0600,0x0e05,0x0624,0x0e24,0x4800,0x8002,0x4800,0x7003,
                    0x4900,0x1c28,0xf000,0xf800,0x1c28,0x2111,0xf000,0xf800,0x1c28,0xf000,0xf800])&&
                shape(paint,[0xb510,0xb087,0x0600,0x0e00,0x4a00,0x0041,0x1809,0x0089,0xa804,0x1889,0xc91c,0xc01c])&&
                lit(paint+8)?.value===e.dest)published=true;
        }
        if(!direct&&!recorded&&!cached&&!published)continue;
        const source=lit(q),at=source?.value-ROM;
        if(!source||!room(at,8)||(at&3)||overlaps(at,8,source.slot,4)||overlaps(at,8,q,p+4-q)||
            overlaps(at,8,dest,0x150)||cached&&(overlaps(at,8,reset,44)||
                overlaps(at,8,lit(cache+2).slot,4)||overlaps(at,8,lit(reset).slot,4))||
            published&&(overlaps(at,8,p-14,44)||overlaps(at,8,lit(p-4).slot,4))||e.rows.has(source.value)||total>=2048)continue;
        const [kind,x,y,width,height,palette]=Array.from({length:6},(_,i)=>b(at+i)),tile=h(at+6);
        if(kind>3||!width||!height||x+width>32||y+height>32||palette>15||tile+width*height>1024)continue;
        e.rows.set(source.value,[{src:source.value,kind,x,y,width,height,palette,tile}]);
        e.single.add(dest);total++;
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+2,rom.length-3)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const engine=engines.get(call(p));
        if(!engine||(h(p-2)&0xff00)!==0x4800)continue;
        const ref=lit(p-2);
        if(!ref)continue;
        const base=ref.value-ROM;
        if((base&3)||!room(base,8)||engine.rows.has(ref.value))continue;
        let count=0;
        const rows=[];
        for(let off=0;off<33*8&&room(base+off,8);off+=8){
            const src=base+off,kind=b(src);
            if(overlaps(src,8,engine.start,0x1a0)||overlaps(src,8,p-2,6)||overlaps(src,8,ref.slot,4))break;
            if(kind===255){if(w(src)===255&&w(src+4)===0)count=rows.length+1;break;}
            const x=b(src+1),y=b(src+2),width=b(src+3),height=b(src+4),palette=b(src+5),tile=h(src+6);
            if(kind>3||x>=32||y>=32||width===0||height===0||width+x>32||height+y>32||palette>15||
                tile+width*height>1024)break;
            rows.push({src:ROM+src,kind,x,y,width,height,palette,tile});
        }
        if(!count)continue;
        rows.push({src:ref.value+8*(count-1),kind:255,x:0,y:0,width:0,height:0,palette:0,tile:0});
        engine.rows.set(ref.value,rows);
        if((total+=rows.length)>2048)return {plans:[],sites:new Map()};
    }
    // The caller copies one immutable window template to an owned
    // eight-byte frame, then changes only the high (width) byte on
    // two of three branches before passing the frame to a known adder.
    // Do not export this as a general ROM record or alter any RAM writes.
    for(const p of find(rom,0xffff,0x6841,HEADER+8,rom.length-84)){
        const f=p-8,invoke=f+88;
        if(!room(f,92))continue;
        const dest=call(invoke),engine=adders.get(dest),
            c=(at,op)=>(h(at)&0xff00)===op?at+4+((h(at)<<24)>>23):-1,
            jump=at=>(h(at)&0xf800)===0xe000?at+4+((h(at)<<21)>>20):-1;
        if(!engine||!shape(invoke,[0xf000,0xf800])||
           !shape(f,[0xb570,0xb082,0x1c04,0x4800,0x6841,0x6800,0x9000,0x9101])||
           (h(f+16)&0xff00)!==0x2600||!shape(f+18,[0x4800])||(h(f+20)&0xf83f)!==0x7800||
           !shape(f+22,[0x0600,0x1600,0x2800])||c(f+28,0xd000)!==f+86||
           (h(f+30)&0xff00)!==0x2800||!(h(f+30)&127)||(h(f+30)&128)||c(f+32,0xd000)!==f+68||
           !shape(f+34,[0x9a00,0x0e11])||!shape(f+68,[0x9a00,0x0e11])||
           ![f+38,f+72].every(at=>(h(at)&0xff00)===0x3100&&(h(at)&255)>0)||
           !shape(f+40,[0x0609,0x4800,0x4010,0x4308,0x9000])||
           !shape(f+74,[0x0609,0x4800,0x4010,0x4308,0x9000])||
           (h(f+50)&0xff00)!==0x2600||(h(f+84)&0xff00)!==0x2600||
           jump(f+52)!==f+86||!shape(f+86,[0x4668]))continue;
        const source=lit(f+6),state=lit(f+18),mask0=lit(f+42),mask1=lit(f+76),at=source?.value-ROM;
        if(!source||!state||!mask0||!mask1||mask0.value!==0xffffff||mask1.value!==mask0.value||
           !room(at,8)||(at&3)||overlaps(at,8,f,92)||overlaps(at,8,dest,0x150)||
           [source,state,mask0,mask1].some(x=>overlaps(at,8,x.slot,4)))continue;
        const stateAt=state.value+((h(f+20)>>>6)&31);
        if(!(state.value>=EWRAM&&stateAt<END||state.value>=0x03000000&&stateAt<0x03008000))continue;
        const [kind,x,y,width,height,palette]=Array.from({length:6},(_,i)=>b(at+i)),tile=h(at+6),
            widths=[width,width+(h(f+38)&255),width+(h(f+72)&255)];
        if(kind>3||!width||!height||y+height>32||palette>15||
           widths.some(n=>x+n>32||tile+n*height>1024))continue;
        for(const [off,d,delta] of [[8,1,4],[10,0,0]]){
            const address=`R[0]+${delta}`;
            sites.set(ROM+f+off,`R[${d}]=R[0]==${hex(source.value)}?g.readProvedCartWord(${address},${hex(w(at+delta))}):g.rw(${address});`);
        }
    }
    for(const e of engines.values()){
        const id=plans.push(e)-1;
        const patch=(off,rd,rn,offset,width)=>{
            const fallback=width===4?"rw":"rb";
            sites.set(ROM+e.start+off,`R[${rd}]=NativeWindowLayout.read${id}(g,R[${rn}],${offset},${width});`);
        };
        sites.set(ROM+e.start+52,`R[2]=R[0]==${hex(e.blank)}?255:g.rw(R[0]);`);
        sites.set(ROM+e.start+54,`R[3]=R[0]==${hex(e.blank)}?0:g.rw(R[0]+4);`);
        if(e.rows.size){
            for(const args of [[0x5c,7,5,0,1],[0x72,1,6,3,1],[0x74,0,6,4,1],[0x10a,1,6,3,1],
                [0x10c,0,6,4,1],[0x15a,0,6,0,4],[0x15c,1,6,4,4],[0x170,0,6,3,1],
                [0x172,1,6,4,1],[0x18e,7,6,0,1]])patch(...args);
        }
        for(const f of e.single)for(const [off,rd,rn,field,width] of [[0x36,7,0,0,1],[0x46,1,2,3,1],
            [0x48,0,2,4,1],[0xb4,1,2,3,1],[0xb6,0,2,4,1],[0x118,0,3,0,4],[0x11a,1,3,4,4]])
            sites.set(ROM+f+off,`R[${rd}]=NativeWindowLayout.read${id}(g,R[${rn}],${field},${width});`);
        for(const p of e.indexSites??[])sites.set(p,`R[0]=NativeWindowLayout.index${id}(g,R[0]);`);
        if(plans.length>=8)break;
    }
    if(plans.length)for(const p of find(rom,0xffff,0x6841,HEADER+46,rom.length-48)){
        const f=p-46;
        if(!shape(f,[0xb5f0,0x0600,0x0e06,0x4900,0x0070,0x1980,0x0080,0x1844,0x7823,0x1c1f])||
            !shape(p-2,[0x4800,0x6841,0x6800,0x6020,0x6061,0x1c38,0xf000,0xf800,0x0600,0x0e05])||
            !shape(f+116,[0xbcf0,0xbc01,0x4700]))continue;
        const dest=lit(f+6)?.value,blank=lit(p-2)?.value;
        if(!plans.some(e=>e.dest===dest&&e.blank===blank))continue;
        sites.set(ROM+p,`R[1]=R[0]==${hex(blank)}?0:g.rw(R[0]+4);`);
        sites.set(ROM+p+2,`R[0]=R[0]==${hex(blank)}?255:g.rw(R[0]);`);
    }
    return {plans,sites,callbackTargets};
}
// A standalone decorated window uses the same geometry as a list entry,
// but sends its border rectangle to the tilemap before enabling the layer.
function prepareDecorations(rom){
    const sites=new Map(),plans=[],consumers=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p);
    const good=(p,n)=>p>=HEADER&&p+n<=rom.length,shape=(p,ops)=>!(p&1)&&good(p,2*ops.length)&&ops.every((v,i)=>h(p+2*i)===v);
    const bl=p=>!good(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800?-1:p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    const stem=[0xb570,0xb083,0x1c06,0x7830,0x7871,0x1e4a,0x0612,0x0e12,0x78b4,0x1e63,0x061b,0x0e1b,0x78f5,
        0x1949,0x3101,0x0609,0x0e09,0x9100,0x7931,0x1864,0x3401,0x0624,0x0e24,0x9401,0x2102,0x9102,0x2100];
    if(!good(HEADER,72))return {sites,plans};
    for(const p of find(rom,0xffff,0xb083,HEADER+2,rom.length-68)){
        const start=p-2;
        if(!shape(start,stem)||!shape(start+58,[0x7830])||!shape(start+64,[0xb003,0xbc70,0xbc01,0x4700])||
            !shape(bl(start+54),[0xb570,0xb084,0x9c08,0x9d09,0x9e0a,0x0600,0x0e00])||
            !shape(bl(start+60),[0xb510,0xb081,0x0600,0x0e04,0x1c20]))continue;
        consumers.set(start,new Map());
    }
    // A second renderer walks one static geometry row in R5 and
    // issues a fixed series of border rectangles. Independently prove
    // both consecutive caller rows and every use before lowering.
    const paired=new Map(),rectCalls=[0x2a,0x4a,0x6a,0x88,0xa8,0xca,0xea,0x10e];
    const {preservesArgument}=require("./sprite-layout");
    for(const p of find(rom,0xffff,0x1c20,HEADER+2,rom.length-13)){
        if((h(p-2)&0xff00)!==0x4c00||!shape(p+6,[0x3408,0x1c20]))continue;
        const start=bl(p+2),same=bl(p+10);
        if(start!==same||!shape(start,[0xb570,0x4646,0xb440,0xb083,0x1c05,0x7828])||
            !shape(start+14,[0x786a,0x3a01,0x0612,0x0e12,0x78ab,0x3b01,0x061b,0x0e1b])||
            !shape(start+0x118,[0xb003,0xbc08,0x4698,0xbc70,0xbc01,0x4700]))continue;
        const rect=bl(start+rectCalls[0]),layer=bl(start+0x114);
        if(!rectCalls.every(off=>bl(start+off)===rect)||
            !shape(rect,[0xb570,0xb084,0x9c08,0x9d09,0x9e0a,0x0600,0x0e00])||
            !shape(layer,[0xb510,0xb081,0x0600,0x0e04,0x1c20]))continue;
        const proof=[];let retained=true;
        for(let off=10;off<0x118;off+=2){
            if(off===0x114||rectCalls.includes(off)){off+=2;continue;}
            const op=h(start+off),field=(op>>>6)&31;
            if(!preservesArgument(op,5)){retained=false;break;}
            if((op&0xf838)===0x7828){
                if(field>4){retained=false;break;}
                proof.push({off,rd:op&7,field});
            }
        }
        if(!retained||new Set(proof.map(x=>x.field)).size!==5)continue;
        const pool=(p&~3)+4*(h(p-2)&255);
        if(!good(pool,4))continue;
        const base=w(pool),at=base-ROM;
        if((base&3)||!good(at,16)||overlaps(at,16,p-2,16)||overlaps(at,16,pool,4)||
            overlaps(at,16,start,0x124))continue;
        const rows=[];
        for(let i=0;i<2;i++){
            const q=at+8*i,[bg,x,y,width,height,pal]=Array.from({length:6},(_,j)=>b(q+j)),tile=h(q+6);
            if(bg>3||x<1||y<1||width<1||height<1||x+width>=32||y+height>=32||pal>15||tile+width*height>1024)break;
            rows.push([bg,x,y,width,height,pal,tile]);
        }
        if(rows.length!==2)continue;
        if(!paired.has(start))paired.set(start,{proof,rows:new Map()});
        const entries=paired.get(start).rows;
        if(entries.size<120)rows.forEach((row,i)=>entries.set(base+8*i,row));
    }
    for(const [start,{proof,rows}] of paired)if(plans.length<8){
        const id=plans.push(rows)-1;
        for(const {off,rd,field} of proof)
            sites.set(ROM+start+off,`R[${rd}]=NativeWindowLayout.decor${id}(g,R[5],${field});`);
    }
    if(!consumers.size)return {sites,plans};
    for(const p of find(rom,0xf800,0xf000,HEADER+2,rom.length-3)){
        const rows=consumers.get(bl(p));
        if(!rows||(h(p-2)&0xff00)!==0x4800)continue;
        const pool=((p+2)&~3)+4*(h(p-2)&255);
        if(!good(pool,4))continue;
        const source=w(pool),q=source-ROM,consumer=bl(p);
        if((source&3)||!good(q,8)||overlaps(q,8,p-2,6)||overlaps(q,8,pool,4)||overlaps(q,8,consumer,72))continue;
        const [bg,x,y,width,height,pal]=Array.from({length:6},(_,j)=>b(q+j)),tile=h(q+6);
        if(bg>3||x<1||y<1||width<1||height<1||x+width>=32||y+height>=32||pal>15||tile+width*height>1024)continue;
        if(rows.size<128)rows.set(source,[bg,x,y,width,height,pal,tile]);
    }
    for(const [start,rows] of consumers)if(rows.size&&plans.length<16){
        const i=plans.push(rows)-1;
        for(const [at,rd,field] of [[6,0,0],[8,1,1],[16,4,2],[24,5,3],[36,1,4],[58,0,0]])
            sites.set(ROM+start+at,`R[${rd}]=NativeWindowLayout.decor${i}(g,R[6],${field});`);
    }
    return {sites,plans};
}

// A menu renderer copies a six-word configuration before updating its
// independently allocated backing slots. Bind both LDM arms and never
// materialize bytes from the option arrays merely because they are pointed at.
function prepareTemplates(rom){
    const sites=new Map(),targets=new Map(),plans=[],bases=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const good=(p,n)=>p>=HEADER&&p+n<=rom.length,shape=(p,ops)=>!(p&1)&&good(p,2*ops.length)&&ops.every((v,i)=>
        (h(p+2*i)&(v===0x4a00?0xff00:0xffff))===v);
    if(!good(HEADER,48))return {sites,targets,plans};
    for(const p of find(rom,0xf000,0xc000,HEADER+12,rom.length-36)){
        const op=h(p);
        if(op!==0xc8a4&&op!==0xc8c4)continue;
        const first=op===0xc8a4,ref=p-6;
        if(first?!shape(p-12,[0x0048,0x1840,0x00c0,0x4a00,0x6921,0x1880,0xc8a4,0xc1a4,0xc8a8,0xc1a8,0x6920,0x4682,0x6967,0x7861,0x428e]):
                 !shape(p-12,[0x006b,0x1958,0x00c0,0x4a00,0x1841,0x1880,0xc8c4,0xc1c4,0xc8c4,0xc1c4,0x2600,0x7862,0x6920,0x4682,0x4698,0x6967]))continue;
        const pool=((ref+4)&~3)+4*(h(ref)&255);
        if(!good(pool,4)||overlaps(pool,4,p-12,32))continue;
        const address=w(pool),base=address-ROM;
        if((base&3)||!good(base,48))continue;
        if(!bases.has(address)){
            const rows=[];
            for(let n=0;n<24;n++){
                const q=base+24*n;
                if(!good(q,24)||overlaps(q,24,p-12,32)||overlaps(q,24,pool,4))break;
                const [mask,style,zero,option,names,cb]=Array.from({length:6},(_,j)=>w(q+4*j));
                if(mask!==65535||zero!==0||(style&3)||(option&3)||(names&3)||
                    !good(style-ROM,8)||!good(option-ROM,8)||!good(names-ROM,8)||!(cb&1)||!good(cb-ROM-1,6))break;
                const bank=w(option-ROM),label=w(names-ROM),cal=h(cb-ROM-1);
                if((bank<0x02000000||bank>=0x02040000)&&!good(bank-ROM,8)||
                    (label&1)||!good(label-ROM,4)||![(cal&0xf800)===0x4800,(cal&0xff00)===0xb500,cal===0x4770].some(Boolean))break;
                rows.push({source:ROM+q,mask,style,option,names,cb});
            }
            if(rows.length<2||plans.length>=16)continue;
            bases.set(address,plans.push(rows)-1);
        }
        const id=bases.get(address),rows=plans[id];
        for(const [delta,regs] of [[0,first?[2,5,7]:[2,6,7]],[4,first?[3,5,7]:[2,6,7]]]){
            sites.set(ROM+p+delta,regs.map((r,j)=>
                `R[${r}]=NativeWindowLayout.template${id}(g,(R[0]+${4*j})&~3,${delta===0?j:j+3});`).join(" ")+" R[0]+=12;");
        }
        targets.set(ROM+p+4,rows.map(r=>r.cb));
    }
    for(const p of find(rom,0xffff,0x7800,HEADER+40,rom.length-8)){
        if(!shape(p-10,[0x6818,0x7d00,0x0740,0x0f40,0x1840,0x7800,0xbc02,0x4708])||
            (h(p-12)&0xff00)!==0x4900||(h(p-38)&0xff00)!==0x4b00||
            !shape(p-40,[0xb500])||
            !shape(p-36,[0x681a,0x7d11,0x0748,0x0f40,0x2802,0xd905,0x2008,0x4240,0x4008,0x2101,0x4308,0x7510]))continue;
        const slot=q=>((q+4)&~3)+4*(h(q)&255),palette=slot(p-12),workspace=slot(p-38);
        if(!good(palette,4)||!good(workspace,4))continue;
        const src=w(palette),b=src-ROM,ram=w(workspace);
        if((ram&3)||!(ram>=0x02000000&&ram<0x02040000||ram>=0x03000000&&ram<0x03008000)||
            !good(b,3)||![8,4,1].every((x,i)=>rom.readUInt8(b+i)===x))continue;
        sites.set(ROM+p,`R[0]=g.textSpeedIndex(R[0],${hex(src)});`);
    }
    return {sites,targets,plans};
}

function prepareFonts(rom){
    const sites=new Map(),targets=new Map(),plans=[],h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const good=(p,n)=>p>=HEADER&&p+n<=rom.length,shape=(p,ops)=>!(p&1)&&good(p,2*ops.length)&&ops.every((v,i)=>h(p+2*i)===v);
    if(!good(HEADER,48))return {sites,targets,plans};
    for(const p of find(rom,0xffff,0x6808,HEADER+14,rom.length-30)){
        const start=p-14,load=p-6;
        if(!shape(start,[0xb510,0x0600,0x0e04,0x2300])||(h(load)&0xff00)!==0x4800||
            !shape(p-4,[0x1d02,0x1c01,0x6808,0x4284,0xd103,0x6810,0xe007])||
            !shape(p+14,[0x3208,0x3108,0x3301])||!shape(p+22,[0xd9f3,0x2000,0xbc10,0xbc02,0x4708])||
            (h(p+20)&0xff00)!==0x2b00)continue;
        const count=(h(p+20)&255)+1,pool=((load+4)&~3)+4*(h(load)&255);
        if(count<2||count>32||!good(pool,4)||pool!==p+10)continue;
        const base=w(pool)-ROM,rows=[],seen=new Set();
        if((base&3)||!good(base,8*count)||overlaps(base,8*count,start,48))continue;
        for(let i=0;i<count;i++){
            const row=base+8*i,id=w(row),cb=w(row+4),dst=(cb&~1)-ROM;
            if(id>255||seen.has(id)||!(cb&1)||!good(dst,4)||overlaps(dst,4,base,8*count)||
               overlaps(dst,4,start,48)||((h(dst)&0xff00)!==0xb500&&((h(dst)&0xff00)!==0x2000||h(dst+2)!==0x4770)))break;
            seen.add(id);rows.push({p:ROM+row,id,cb});
        }
        if(rows.length!==count||plans.length>=16)continue;
        const i=plans.push(rows)-1;
        sites.set(ROM+p,`R[0]=NativeWindowLayout.font${i}(g,R[1],false);`);
        sites.set(ROM+p+6,`R[0]=NativeWindowLayout.font${i}(g,R[2],true);`);
        targets.set(ROM+p+6,rows.map(r=>r.cb));
    }
    return {sites,targets,plans};
}

function emit(dir,plans,decorations=[],templates=[],fonts=[]){
    const lines=["package com.gba2apk.game;","final class NativeWindowLayout {"];
    for(const [i,p] of plans.entries()){
        const entries=new Map();
        for(const arr of p.rows.values())for(const row of arr)entries.set(row.src,row);
        lines.push(`    static int read${i}(Game g,int ptr,int offset,int width){`,"        if(!((width==4&&(offset==0||offset==4))||(width==1&&(offset==0||offset==3||offset==4))))",
            "            return width==4?g.rw(ptr+offset):g.rb(ptr+offset);",
            "        switch(ptr){");
        for(const row of entries.values())
            lines.push(`        case ${hex(row.src)}:return field(${row.kind},${row.x},${row.y},${row.width},${row.height},${row.palette},${row.tile},offset,width);`);
        lines.push("        }","        return width==4?g.rw(ptr+offset):g.rb(ptr+offset);","    }");
        if(p.indexed?.size){
            lines.push(`    static int index${i}(Game g,int address){switch(address){`);
            for(const [base,roots] of p.indexed)for(const [index,root] of roots.entries())
                lines.push(`        case ${hex(base+4*index)}:return ${hex(root)};`);
            lines.push("        }return g.rw(address);","    }");
        }
    }
    for(const [i,rows] of decorations.entries()){
        lines.push(`    static int decor${i}(Game g,int p,int field){switch(p){`);
        for(const [addr,r] of rows)lines.push(`        case ${hex(addr)}:return ${r.slice(0,5).map((n,j)=>"field=="+j+"?"+n+":").join("")}g.rb(p+field);`);
        lines.push("        }return g.rb(p+field);","    }");
    }
    for(const [i,rows] of templates.entries()){
        lines.push(`    static int template${i}(Game g,int p,int field){`,
            "        int row=p-field*4;switch(row){");
        for(const r of rows)lines.push(`        case ${hex(r.source)}:switch(field){case 0:return ${r.mask};case 1:return ${hex(r.style)};`,
            `            case 2:return 0;case 3:return ${hex(r.option)};case 4:return ${hex(r.names)};case 5:return ${hex(r.cb)};}break;`);
        lines.push("        }return g.rw(p);","    }");
    }
    for(const [i,rows] of fonts.entries()){
        lines.push(`    static int font${i}(Game g,int p,boolean callback){switch(p){`);
        for(const r of rows)lines.push(`        case ${hex(r.p)}:if(!callback)return ${r.id};break;`,
            `        case ${hex(r.p+4)}:if(callback)return ${hex(r.cb)};break;`);
        lines.push("        }return g.rw(p);","    }");
    }
    lines.push("    private static int field(int kind,int x,int y,int w,int h,int pal,int tile,int off,int width){",
        "        if(width==4)return off==0?kind|(x<<8)|(y<<16)|(w<<24):h|(pal<<8)|(tile<<16);",
        "        return off==0?kind:off==3?w:h;","    }","}");
    fs.writeFileSync(path.join(dir,"NativeWindowLayout.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,prepareDecorations,prepareTemplates,prepareFonts,emit};
