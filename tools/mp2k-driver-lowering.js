"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates"),
    graph=require("./mp2k-track"),callbacks=require("./thumb-callback-catalog"),voicesModule=require("./mp2k-voices");
const ROM=0x08000000,HEADER=0xc0,hex=n=>"0x"+n.toString(16);
const EVENT=1,ARG=2,LINK=4;
const psgLevel=i=>i<2?0:i<6?0x60:i<10?0x40:i<14?0x80:0x20;
const CLOCK=[...Array.from({length:25},(_,i)=>i),28,30,32,36,40,42,44,48,52,54,56,
    60,64,66,68,72,76,78,80,84,88,90,92,96];
function prepare(rom,songs,mutableScores=[]){
    const sites=new Map(),banks=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fit=(p,n)=>p>=HEADER&&p+n<=rom.length,shape=(p,ops)=>!(p&1)&&fit(p,2*ops.length)&&ops.every((o,i)=>h(p+2*i)===o);
    const bl=p=>{
        if(!fit(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return -1;
        return p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    };
    const sig=[0x6c2a,0x7811,0x2980,0xd201,0x79e9,0xe004,0x3201,0x642a,
        0x29bd,0xd300,0x71e9,0x29cf,0xd308,0x4640,0x6b83,0x1c08,0x38cf,0x1c39,0x1c2a];
    if(!songs.length||!fit(HEADER,64))return {sites,banks};
    const engine=[];
    for(const p of find(rom,0xffff,0x6c2a,HEADER,rom.length-80+1)){
        if(!shape(p,sig)||!shape(p+42,[0xe015,0x29b0,0xd90e,0x1c08,0x38b1,0x72b8,0x4643,0x6b5b,0x0080,0x581b,
            0x1c38,0x1c29])||!shape(p+70,[0x7828,0x2800,0xd033,0xe004]))continue;
        const trunk=bl(p+38);
        if(trunk!==bl(p+66)||!shape(trunk,[0x4718]))continue;
        const linked=songs.filter(plan=>Math.abs(plan.driver-p)<=0x8000);
        if(!linked.length)continue;
        engine.push({p,linked});
    }
    if(!engine.length||engine.length>4)return {sites,banks};
    const sections=[];
    for(const p of songs){
        sections.push([p.base-ROM,p.rows.length*8],[p.driver,0xd0]);
        if(p.ps)sections.push([p.ps.base-ROM,12*p.ps.rows.length]);
        for(const r of p.headers.values())sections.push([r.addr-ROM,8+4*r.count],[r.voice-ROM,12]);
    }
    const consumers=new Set(mutableScores.filter(p=>p.toneConsumer!==null&&p.config.instrument===0).map(p=>p.toneConsumer-ROM));
    const clips=new Set();
    if(consumers.size)for(const at of find(rom,0xffff,0x1840,HEADER+10,rom.length-12)){
        if(!consumers.has(bl(at+2))||(h(at+6)&0xff00)!==0x4900||h(at+8)!==0x6008||
            h(at+10)!==0xb001)continue;
        for(let q=Math.max(HEADER,at-0xc0);q<at;q+=2){
            if(!shape(q-6,[0x0048,0x1840,0x0080])||(h(q)&0xff00)!==0x4900)continue;
            if(q!==at-2&&((h(q+2)&0xf800)!==0xe000||q+6+((h(q+2)<<21)>>20)!==at))continue;
            const ptr=((q+4)&~3)+4*(h(q)&255);
            if(!fit(ptr,4))continue;
            const base=w(ptr);
            if(fit(base-ROM,24)&&!(base&3))clips.add(base);
        }
        if(clips.size>16){clips.clear();break;}
    }
    const result={sites,banks,targets:new Map(),roots:0,accepted:0,conflicts:0};
    for(const e of engine){
        const {p,linked}=e;
        const setters=new Set(),tables=[];
        // The jump table must be initialized by the independently validated
        // loader; controls must then converge on the same cursor helper.
        for(let q=Math.max(HEADER,p-0x1000);q+22<Math.min(p+0x1000,rom.length);q+=2){
            if(h(q)!==0x6813)continue;
            const tab=callbacks.inspect(rom,q);
            if(!tab||tab.targets.length!==36)continue;
            const starts=tab.targets.map(x=>(x&~1)-ROM),common=[9,10,11,13,14,15,16,18,20,23].map(i=>bl(starts[i]+2));
            if(common.some(x=>x!==common[0])||!shape(common[0],[0x6c0a,0x1c53,0x640b,0x7813,0xe7ed]))continue;
            const lfoSpeed=starts[17],lfoDepth=starts[19],mod=bl(lfoSpeed+2);
            if(shape(lfoSpeed,[0x46f4])&&shape(lfoDepth,[0x46f4])&&
                shape(lfoSpeed+6,[0x764b,0x2b00])&&shape(lfoDepth+6,[0x75cb,0x2b00])&&
                mod===bl(lfoDepth+2)&&shape(mod,[0x6c0a,0x1c53,0x640b,0x7813,0x4770]))
                setters.add(mod+6);
            setters.add(common[0]+6);tables.push({tab,starts});
            sections.push([tab.base-ROM,144]);
        }
        const intervals=graph.intervals([...sections,[p,80]]),roots=new Map(),instrumentBanks=new Map();
        for(const plan of linked)for(const r of plan.headers.values())for(const x of r.streams){
            if(!roots.has(x))roots.set(x,new Set());
            roots.get(x).add(r.voice);
        }
        result.roots+=roots.size;
        const bytes=new Map(),bad=new Set();
        function insert(a,value,role){
            const prev=bytes.get(a);
            if(bad.has(a))return;
            if(prev&&prev.value!==value){bad.add(a);bytes.delete(a);return;}
            bytes.set(a,{value,role:(prev?prev.role:0)|role});
        }
        const scores=new Map();
        for(const root of roots.keys()){
            const out=graph.parse(rom,root,intervals);
            if(!out.failure)scores.set(root,out);
        }
        const {conflicts,excluded}=graph.reconcile(scores);
        for(const [root,out] of scores){
            if(excluded.has(root))continue;
            const groups=roots.get(root);
            result.accepted++;
            for(const r of out.commands){
                const first=r.explicit?r.opcode:r.operands[0]?.value;
                if(first!==undefined)insert(r.address,first,EVENT);
                for(const o of r.operands){
                    if(o.kind==="track"){
                        for(let i=0;i<4;i++)insert(o.address+i,o.value>>>(i*8)&255,LINK);
                    }else{
                        insert(o.address,o.value,ARG);
                        if(o.kind==="instrument")for(const owner of groups){
                            if(!instrumentBanks.has(owner))instrumentBanks.set(owner,new Set());
                            instrumentBanks.get(owner).add(o.value);
                        }
                    }
                }
            }
        }
        result.conflicts+=bad.size+conflicts.size;
        if(!bytes.size)continue;
        const i=banks.size,voices=voicesModule.prepare(rom,instrumentBanks,clips),extensions=[];banks.set(i,{bytes,voices,extensions});
        const put=(pc,dst,src,delta,mask)=>sites.set(ROM+pc,
            `R[${dst}]=NativeMp2kTrack.read${i}(g,R[${src}]+${delta},${mask});`);
        put(p+2,1,2,0,EVENT);
        function literal(at,reg){
            if(!fit(at,2)||(h(at)&0xff00)!==(0x4800|(reg<<8)))return null;
            const table=((at+4)&~3)+4*(h(at)&255);
            return fit(table,4)?w(table):null;
        }
        const c=p+78,clock=literal(c,0),base=clock-ROM;
        if(clock!==null&&shape(c+2,[0x3980,0x1809,0x7808,0x7068,0x7868,0x2800])&&
            fit(base,CLOCK.length)&&CLOCK.every((x,j)=>rom.readUInt8(base+j)===x)){
            const clockByte=(site,dst,src)=>sites.set(ROM+site,
                `R[${dst}]=NativeMp2kTrack.clock(g,R[${src}],${hex(clock)});`);
            clockByte(c+6,0,1);
            const note=[0x1840,0x7800,0x7128,0x6c2b,0x7818,0x2880,0xd20e,0x7168,0x3301,0x7818,0x2880,
                0xd208,0x71a8,0x3301,0x7818,0x2880,0xd203,0x7929,0x1809];
            for(const x of find(rom,0xffff,0x1840,p,Math.min(rom.length-2,p+0x2000))){
                if(literal(x-2,1)!==clock||!shape(x,note)||
                    !shape(x-26,[0xb5f0,0x4644,0x464d,0x4656,0x465f,0xb4f0,0xb086,0x9100,0x1c15]))continue;
                clockByte(x+2,0,0);
                for(const d of [8,18,28])put(x+d,0,3,0,EVENT|ARG);
                if(voices.splits.size&&shape(x+0x44,[0x6ae9,0x18c9,0x7808,0xe000,0x1c18,0x0041,0x1809,0x0089,0x6aa8,0x1809])){
                    sites.set(ROM+x+0x48,`R[0]=NativeMp2kTrack.split${i}(g,R[1],R[3],g.rw(R[5]+40));`);
                }
                if(voices.rows.size){
                    for(const [offset,ops] of [
                        [0x58,[0x4689,0x464e,0x7831,0x20c0,0x4208]],
                        [0x68,[0x4210,0xd00a,0x78f1,0x2080,0x4208]],
                        [0x76,[0x0049,0x9105,0x7873,0xe001,0x46a1]],
                        [0x92,[0x9004,0x464e,0x7830,0x2607,0x4006]],
                        [0x162,[0x7520,0x464e,0x7830,0x7060,0x6877,0x6267,0x68b0,0x6060]],
                        [0x18a,[0xd013,0x464e,0x78b0,0x77a0,0x78f1,0x2080,0x4208]]]){
                        if(!shape(x+offset,ops))continue;
                        for(let n=2;n<ops.length;n++){
                            const h=ops[n],dst=h&7;
                            if((h&0xf838)===0x7830)sites.set(ROM+x+offset+2*n,
                                `R[${dst}]=NativeMp2kTrack.voiceByte${i}(g,R[6],${(h>>>6)&31});`);
                            else if((h&0xf838)===0x6830)sites.set(ROM+x+offset+2*n,
                                `R[${dst}]=NativeMp2kTrack.voice${i}(g,R[6],${(h>>>6)&31});`);
                        }
                    }
                }
            }
        }
        for(const q of find(rom,0xffff,0xb5f0,p,Math.min(p+0x2000,rom.length-92))){
            const left=[0xb5f0,0x4684,0x0609,0x0e0e,0x0617,0x2eb2,0xd902,0x26b2,0x27ff,0x063f],
                body=[0x220f,0x1c28,0x4010,0x0080,0x1900,0x0929,0x6805,0x40cd,0x1c70,0x18c0,0x7801,
                    0x1c08,0x4010,0x0080,0x1900,0x0909,0x6800,0x40c8,0x4661,0x684c,0x1b40,0x1c39];
            if(!shape(q,left)||!shape(q+22,[0x18f0,0x7805])||!shape(q+28,body)||
                !shape(q+76,[0x1c01,0x1869,0x1c20])||!shape(q+86,[0xbcf0,0xbc02,0x4708]))continue;
            const mul=bl(q+72),notes=literal(q+20,3),steps=literal(q+26,4);
            if(mul!==bl(q+82)||!fit(mul,4)||(h(mul)&0xff00)!==0xa200||h(mul+2)!==0x4710||
                notes===null||steps===null||steps!==notes+180||!fit(notes-ROM,228)||(steps&3))continue;
            let exact=true;
            for(let j=0;j<180;j++)if(rom.readUInt8(notes-ROM+j)!==((14-Math.floor(j/12))*16+j%12)){exact=false;break;}
            for(let j=0;j<12;j++)if(w(steps-ROM+4*j)!==Math.round(Math.pow(2,31+j/12))){exact=false;break;}
            if(!exact)continue;
            for(const [off,dst,src] of [[24,5,0],[48,1,0]])
                sites.set(ROM+q+off,`R[${dst}]=NativeMp2kTrack.pcmNote(g,R[${src}],${hex(notes)});`);
            for(const [off,dst,src] of [[40,5,0],[60,0,0]])
                sites.set(ROM+q+off,`R[${dst}]=NativeMp2kTrack.pcmStep(g,R[${src}],${hex(steps)});`);
            if(voices.samples.size)sites.set(ROM+q+66,`R[4]=NativeMp2kTrack.frequency${i}(g,R[1]);`);
        }
        if(voices.waves.size)for(const q of find(rom,0xffff,0x6a61,p,Math.min(p+0x5000,rom.length-44))){
            if(!shape(q,[0x6a61,0x6aa0,0x4281,0xd00f,0x9a02,0x7013])||
                literal(q+12,1)!==0x04000090||!shape(q+14,[0x6a62,0x6810,0x6008,0x3104,0x6850,0x6008,0x3104,
                    0x6890,0x6008,0x3104,0x68d0,0x6008,0x62a2,0x9802,0x7005]))continue;
            for(let row=0;row<4;row++)sites.set(ROM+q+16+6*row,
                `R[0]=NativeMp2kTrack.psgWave${i}(g,R[2],R[1],${row});`);
        }
        for(const q of find(rom,0xffff,0x2e03,p,Math.min(p+0x5000,rom.length-24))){
            const level=literal(q+4,0),v=level-ROM;
            if(!shape(q,[0x2e03,0xd11a])||!shape(q+6,[0x7a61,0x1808,0x7800,0x9a03,0x7010,0x2180,0x1c08,
                0x7ea2,0x4010])||level===null||!fit(v,16))continue;
            if(!Array.from({length:16},(_,j)=>rom.readUInt8(v+j)===psgLevel(j)).every(Boolean))continue;
            sites.set(ROM+q+10,`R[0]=NativeMp2kTrack.psgLevel(g,R[0],${hex(level)});`);
        }
        for(const q of find(rom,0xffff,0x681a,p,Math.min(p+0x5000,rom.length-12))){
            const base=literal(q-6,2),offset=base-ROM,thunk=bl(q+2);
            if(base===null||(base&3)||!fit(offset,12)||!shape(thunk,[0x4710])||
                !shape(q-16,[0xb500,0x6c0a,0x7813,0x3201,0x640a])||
                !shape(q-4,[0x009b,0x189b,0x681a])||!shape(q+6,[0xbc01,0x4700]))continue;
            const ext=[];
            for(let k=0;k<=24&&fit(offset+4*k,4);k++){
                const ptr=w(offset+4*k),next=(ptr&~1)-ROM;
                if(!(ptr&1)){
                    if(k<2)ext.length=0;
                    break;
                }
                if(k===24||!fit(next,4)||Math.abs(next-q)>0x2000||
                    !(h(next)===0x4770||(h(next)&0xff00)===0xb500||h(next)===0x6c0a||h(next)===0x6c08)){
                    ext.length=0;break;
                }
                ext.push(ptr);
            }
            if(ext.length<2)continue;
            const id=extensions.push({base,ext})-1;
            sites.set(ROM+q,`R[2]=NativeMp2kTrack.extension${i}_${id}(g,R[3]);`);
            result.targets.set(ROM+q,ext);
            put(q-12,3,2,0,ARG);
            // Extension setters consume exactly one semantic argument and
            // advance the verified stream cursor by one. Lower only leaves
            // admitted by this independently validated dispatch table.
            for(const t of new Set(ext)){
                const f=(t&~1)-ROM;
                if(shape(f,[0x6c08,0x7802])&&fit(f+4,2)&&
                    (h(f+4)&0xf83f)===0x700a&&((h(f+4)>>>6)&31)>=24&&
                    shape(f+6,[0x3001,0x6408,0x4770]))put(f+2,2,0,0,ARG);
                if(shape(f,[0x6c08,0x7802,0x1c08])&&fit(f+6,2)&&
                    (h(f+6)&0xff00)===0x3000&&(h(f+6)&255)>=32&&(h(f+6)&255)<64&&
                    shape(f+8,[0x7002,0x6c08,0x3001,0x6408,0x4770]))put(f+2,2,0,0,ARG);
                if(shape(f,[0x6c08,0x7800,0x1c0a])&&fit(f+6,2)&&
                    (h(f+6)&0xff00)===0x3200&&(h(f+6)&255)>=32&&(h(f+6)&255)<64&&
                    shape(f+8,[0x7010,0x6c08,0x3001,0x6408,0x4770]))put(f+2,0,0,0,ARG);
            }
        }
        for(const q of setters)put(q,3,2,0,ARG);
        for(const {starts} of tables){
            const v=starts[12],j=starts[1],r=starts[4],u=starts[29];
            if(shape(v,[0x46f4,0x6c0a,0x7813,0x3201,0x640a,0x005a,0x18d2,0x0092]))put(v+4,3,2,0,ARG);
            if(voices.rows.size&&shape(v+16,[0x6b03,0x18d2,0x6813])&&
               shape(v+26,[0x624b,0x6853])&&shape(v+34,[0x628b,0x6893])&&shape(v+42,[0x62cb,0x4760])&&
               bl(v+22)===bl(v+30)&&bl(v+22)===bl(v+38)&&shape(bl(v+22),[0xb401,0x0e50,0xd105])){
                for(const [delta,field] of [[20,0],[28,1],[36,2]])
                    sites.set(ROM+v+delta,`R[3]=NativeMp2kTrack.voice${i}(g,R[2],${field});`);
            }
            if(shape(j,[0xb500,0x6c0a,0x78d0,0x0200,0x7893,0x4318,0x0200,0x7853,0x4318,0x0200])&&
                shape(bl(j+20),[0x7813,0xb401,0x0e50,0xd105])){
                put(j+4,0,2,3,LINK);put(j+8,3,2,2,LINK);put(j+14,3,2,1,LINK);
                put(bl(j+20),3,2,0,LINK);
            }
            if(shape(r,[0xb500,0x6c0a,0x7813,0x2b00,0xd102,0x3201,0x640a]))put(r+4,3,2,0,ARG);
            if(shape(u,[0xb430,0x6c0a,0x7813,0x2b80,0xd203,0x714b,0x3201,0x640a]))put(u+4,3,2,0,EVENT|ARG);
        }
    }
    return result;
}
// Attach sample loads only to the independently proved mixed-mode mixer bank.
// The decoder keeps ARM's original condition/address/writeback at every site.
function mixer(rom,installed,banks){
    const out=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),songBanks=[...banks].filter(([,p])=>p.voices.samples.size);
    if(songBanks.length!==1)return out;
    const [id]=songBanks[0];
    for(const bank of installed){
        const start=bank.source-ROM,indices=new Map(bank.instructions.map(i=>[i.offset,i]));
        const sig=[0x1c18,0x3010,0x69a1,0x1840,0x62a0,0x68d8,0x1a40,0x61a0,0x2500,0x7265,0x61e5,0x78da,0x20c0,0x4210],
            tail=[0x4030,0x9004,0xd007,0x1c18,0x3010,0x6899,0x1840,0x9003,0x68d8,0x1a40,0x9004,0x9d02,
                0x69a2,0x6aa3,0xa000,0x4700];
        const form=(pos,ops)=>ops.every((op,j)=>indices.get(pos+2*j)?.thumb&&h(start+pos+2*j)===op);
        const first=bank.instructions.find(i=>i.thumb&&i.offset+28<=bank.bytes&&form(i.offset,sig)),
            second=bank.instructions.find(i=>i.thumb&&i.offset+32<=bank.bytes&&form(i.offset,tail));
        if(!first||!second||first.offset>=second.offset||second.offset-first.offset>0x140)continue;
        const arm=second.offset+32;
        if((arm&3)||!indices.has(arm)||indices.get(arm).thumb||w(start+arm)!==0xe58d8000)continue;
        const loads=new Set([0xe0d300d1,0xe1d300d0,0xe1f310d1,0x11b300de,0xe17300d1,0xe15310d1,0xe13300de]);
        const sampleOps=bank.instructions.filter(i=>!i.thumb&&i.offset>=arm&&loads.has(w(start+i.offset)));
        if(sampleOps.length<4)continue;
        const put=(i,f)=>out.set(bank.dest+i,f);
        put(first.offset+10,{code:`R[0]=NativeMp2kTrack.waveHeader${id}(g,R[3],12);`});
        put(first.offset+22,{code:`R[2]=NativeMp2kTrack.waveFlags${id}(g,R[3]);`});
        put(second.offset+10,{code:`R[1]=NativeMp2kTrack.waveHeader${id}(g,R[3],8);`});
        put(second.offset+16,{code:`R[0]=NativeMp2kTrack.waveHeader${id}(g,R[3],12);`});
        for(const site of sampleOps)put(site.offset,{sample:id,
            lookahead:w(start+site.offset)===0xe1f310d1});
        if([...songBanks[0][1].voices.samples.values()].some(s=>s.format===1)){
            const init=[0xe596100c,0xe0811086,0xe2811020,0xe0413003,0xe5843028,0xe1d600b0,0xe3500000,0x0a000002,
                0xe0433006,0xe2433010,0xe5843028];
            for(const ins of bank.instructions){
                const q=ins.offset;
                if(ins.thumb||q+4*init.length>bank.bytes||
                    init.some((op,j)=>indices.get(q+4*j)?.thumb!==false||w(start+q+4*j)!==op))continue;
                put(q,{code:`R[1]=NativeMp2kTrack.waveHeader${id}(g,R[6],12);`});
                put(q+20,{code:`R[0]=NativeMp2kTrack.waveFormat${id}(g,R[6]);`});
            }
            const resample=[0xe1d600b0,0xe3500000,0x0a000061,0xe3a004ff,0xe584003c,0xe5d40001,0xe3100010];
            for(const ins of bank.instructions){
                const q=ins.offset;
                if(ins.thumb||q+4*resample.length>bank.bytes||
                    resample.some((op,j)=>indices.get(q+4*j)?.thumb!==false||w(start+q+4*j)!==op))continue;
                put(q,{code:`R[0]=NativeMp2kTrack.waveFormat${id}(g,R[6]);`});
            }
            const dpcm=[
                0xe92d40e5,0xe1a00323,0xe594103c,0xe1500001,0x0a000017,0xe584003c,0xe3a01021,
                0xe0020091,0xe5941024,0xe0822001,0xe2822010,0xe59f5050,0xe59f6050,0xe3a07040,
                0xe4d2e001,0xe4c5e001,0xe4d21001,0xea000004,0xe4d21001,0xe1a00221,0xe19600d0,
                0xe08ee000,0xe4c5e001,0xe201000f,0xe19600d0,0xe08ee000,0xe4c5e001,0xe2577002,
                0xcafffff4,0xe59f5008,0xe203003f,0xe19510d0,0xe8bd80e5];
            for(const ins of bank.instructions){
                const q=ins.offset;
                if(ins.thumb||q+140>bank.bytes||
                    dpcm.some((op,j)=>indices.get(q+4*j)?.thumb!==false||w(start+q+4*j)!==op))continue;
                const scratch=w(start+q+132),lookup=w(start+q+136),off=lookup-ROM;
                if(scratch<0x03000000||scratch+64>0x03008000||(scratch&3)||off<HEADER||off+16>rom.length)continue;
                // The exact decoder assumes its own instructions and two
                // PC-relative literals survive the 64-byte scratch write.
                // A self-overlapping placement is not a typed DPCM helper.
                const code=bank.dest+q;
                if(scratch<code+140&&code<scratch+64)continue;
                const delta=i=>{const n=i<8?i:i-16;return (n<0?-n*n:n*n)&255;};
                if(!Array.from({length:16},(_,j)=>rom.readUInt8(off+j)===delta(j)).every(Boolean))continue;
                for(const d of [56,64,72])put(q+d,{dpcm:id});
                for(const d of [80,96])put(q+d,{code:`R[0]=NativeMp2kTrack.dpcmDelta(g,R[6]+R[0],${hex(lookup)});`});
            }
        }
    }
    return out;
}
function emit(dir,banks,rom,mixerSites){
    const lines=["package com.gba2apk.game;","final class NativeMp2kTrack {",
        `    private static final int[] CLOCK_TAIL={${CLOCK.slice(25).join(",")}};`,
        "    static int clock(Game g,int p,int codeBase){int d=p-codeBase;",
        "        return d<0||d>=49?g.rb(p):d<25?d:CLOCK_TAIL[d-25];}",

        "    static int psgLevel(Game g,int p,int base){int i=p-base;",
        "        return i<0||i>=16?g.rb(p):i<2?0:i<6?96:i<10?64:i<14?128:32;}",
        "    static int dpcmDelta(Game g,int p,int base){int i=p-base;",
        "        if(i<0||i>=16)return (byte)g.rb(p);int n=i<8?i:i-16;return n<0?-n*n:n*n;}",
        "    static int pcmNote(Game g,int p,int base){int d=p-base;",
        "        return d<0||d>=180?g.rb(p):(14-d/12)*16+d%12;}",
        "    private static final int[] SEMITONES=semitones();",
        "    private static int[] semitones(){int[] out=new int[12];",
        "        for(int i=0;i<12;i++)out[i]=(int)StrictMath.round(StrictMath.pow(2,31+i/12.0));return out;}",
        "    static int pcmStep(Game g,int p,int base){int d=p-base;",
        "        return d<0||d>=48||(d&3)!=0?g.rw(p):SEMITONES[d/4];}",
        "    private static int hex(String s,int at){return Character.digit(s.charAt(at),16);}",
        "    private static int pair(String s,int at){return 16*hex(s,at)+hex(s,at+1);}",
        "    private static int waveWord(String s,int row){int p=row*8,v=0;",
        "        for(int i=0;i<4;i++)v|=pair(s,p+2*i)<<(8*i);return v;}",
        "    private static int lookup(String s,int off,int role){int l=0,r=s.length()/5;",
        "        while(l<r){int m=(l+r)>>>1,c=pair(s,m*5);if(c<off)l=m+1;else r=m;}",
        "        int p=l*5;return p<s.length()&&pair(s,p)==off&&(hex(s,p+2)&role)!=0?pair(s,p+3):-1;}",
    ];
    const pair=x=>(x<16?"0":"")+x.toString(16);
    for(const [id,{bytes:entries,voices,extensions=[]}] of banks){
        for(const [j,{base,ext}] of extensions.entries()){
            lines.push(`    private static final int[] EXT${id}_${j}={${ext.map(hex).join(",")}};`,
                `    static int extension${id}_${j}(Game g,int p){int d=p-${hex(base)};`,
                `        return d<0||(d&3)!=0||(d>>>2)>=EXT${id}_${j}.length?g.rw(p):EXT${id}_${j}[d>>>2];}`);
        }
        const pages=new Map(),groups=new Map();
        for(const [a,x] of [...entries].sort((x,y)=>x[0]-y[0])){
            const p=a>>>8,grp=p>>>6;
            if(!pages.has(p)){
                if(!groups.has(grp))groups.set(grp,[]);
                groups.get(grp).push(p);pages.set(p,[]);
            }
            pages.get(p).push(pair(a&255)+x.role.toString(16)+pair(x.value));
        }
        lines.push(`    static int read${id}(Game g,int p,int role){int value;switch(p>>>14){`);
        for(const [n] of groups)lines.push(`        case ${n}:value=bank${id}_${n}(p,role);break;`);
        lines.push("        default:return g.rb(p);","        }return value<0?g.rb(p):value;","    }");
        for(const [n,ids] of groups){
            lines.push(`    private static int bank${id}_${n}(int p,int role){switch(p>>>8){`);
            for(const i of ids)lines.push(`        case ${i}:return lookup("${pages.get(i).join("")}",p&255,role);`);
            lines.push("        default:return -1;}","    }");
        }
        if(voices.samples.size){
            lines.push(`    static int frequency${id}(Game g,int p){switch(p){`);
            for(const [addr,sample] of [...voices.samples].sort((a,b)=>a[0]-b[0]))
                lines.push(`        case ${hex(addr)}:return ${hex(sample.frequency)};`);
            lines.push("        default:return g.rw(p+4);}","    }");
        }
        if(voices.waves.size){
            lines.push(`    static int psgWave${id}(Game g,int p,int io,int row){`,
                "        if(row>=0&&row<4&&io==0x04000090+4*row)switch(p){");
            for(const a of [...voices.waves].sort((a,b)=>a-b)){
                const levels=Array.from({length:16},(_,x)=>pair(rom.readUInt8(a-ROM+x))).join("");
                lines.push(`        case ${hex(a)}:return waveWord("${levels}",row);`);
            }
            lines.push("        }return g.rw(p+4*row);","    }");
        }
        if(voices.splits.size){
            lines.push(`    static int split${id}(Game g,int p,int key,int group){`,
                "        if(key>=0&&key<128)switch(p-key){");
            for(const [addr,groups] of [...voices.splits].sort((a,b)=>a[0]-b[0])){
                lines.push(`        case ${hex(addr)}:`);
                for(const [origin,ids] of groups){
                    const chars=ids.map(v=>v<0?"ff":pair(v)).join("");
                    lines.push(`            if(group==${hex(origin)}){int i=pair("${chars}",2*key);if(i<128)return i;}`);
                }
                lines.push("            break;");
            }
            lines.push("        }return g.rb(p);","    }");
        }
        if(mixerSites&&mixerSites.size&&voices.samples.size){
            const whole=[...voices.samples].sort((a,b)=>a[0]-b[0]),
                samples=whole.filter(([,v])=>v.format===0),compressed=whole.filter(([,v])=>v.format===1);
            lines.push(`    static int waveHeader${id}(Game g,int p,int field){switch(p){`);
            for(const [a,v] of whole)lines.push(`        case ${hex(a)}:return field==8?${v.start}:field==12?${v.size}:g.rw(p+field);`);
            lines.push("        default:return g.rw(p+field);}","    }",
                `    static int waveFlags${id}(Game g,int p){switch(p){`);
            for(const [a,v] of whole)lines.push(`        case ${hex(a)}:return ${v.flags>>>8};`);
            lines.push("        default:return g.rb(p+3);}","    }");
            lines.push(`    static int waveFormat${id}(Game g,int p){switch(p){`);
            for(const [a,v] of whole)lines.push(`        case ${hex(a)}:return ${v.format};`);
            lines.push("        default:return g.ldrh(p);}","    }");
            // Delta blocks are independently seeded to support arbitrary sample
            // access for pitch interpolation without decoding unrelated voices.
            lines.push(`    private static final int[] WAVE_START${id}={${samples.map(([a])=>hex(a+16)).join(",")}};`,
                `    private static final int[] WAVE_SIZE${id}={${samples.map(([,v])=>v.size).join(",")}};`,
                `    private static final int[] WAVE_TAIL${id}={${samples.map(([,v])=>v.guard??-1).join(",")}};`,
                `    private static final java.util.concurrent.atomic.AtomicReferenceArray<byte[]> WAVE${id}=`,
                `        new java.util.concurrent.atomic.AtomicReferenceArray<byte[]>(WAVE_START${id}.length);`,
                `    static int pcmByte${id}(Game g,int p,boolean lookahead){int i=java.util.Arrays.binarySearch(WAVE_START${id},p);`,
                "        if(i<0)i=-i-2;",
                "        if(i<0)return g.rb(p);",
                `        int offset=p-WAVE_START${id}[i];`,
                `        if(lookahead&&offset==WAVE_SIZE${id}[i]&&WAVE_TAIL${id}[i]>=0)return WAVE_TAIL${id}[i];`,
                `        if(offset>=WAVE_SIZE${id}[i])return g.rb(p);`,
                `        byte[] data=WAVE${id}.get(i);if(data==null){`,
                `            data=new byte[WAVE_SIZE${id}[i]];int value=0;`,
                "            for(int q=0;q<data.length;q+=2048){",
                `                String block=waveSelect${id}(i,q);int end=Math.min(2048,data.length-q);`,
                "                for(int j=0;j<end;j++){if((j&31)==0)value=0;value+=pair(block,2*j);data[q+j]=(byte)value;}",
                "            }",
                `            WAVE${id}.compareAndSet(i,null,data);`,
                "        }",
                `        return data[p-WAVE_START${id}[i]]&255;}`,
                `    private static String waveSelect${id}(int i,int q){switch(i){`);
            for(const [j] of samples.entries())lines.push(`        case ${j}:return wave${id}_${j}(q);`);
            lines.push('        default:throw new AssertionError("invalid PCM bank");}',"    }");
            for(const [j,[a,v]] of samples.entries()){
                const split=[];
                for(let p=0;p<v.size;p+=2048){
                    let scan="";
                    for(let k=p;k<Math.min(v.size,p+2048);k++){
                        const x=rom.readUInt8(a-ROM+16+k),prev=k%32===0?0:rom.readUInt8(a-ROM+15+k);
                        scan+=pair((x-prev)&255);
                    }
                    split.push(scan);
                }
                lines.push(`    private static String wave${id}_${j}(int n){switch(n>>>11){`);
                for(const [x,s] of split.entries())lines.push(`        case ${x}:return "${s}";`);
                lines.push('        default:throw new AssertionError("invalid PCM index");}',"    }");
            }
            if(compressed.length){
                lines.push(`    static int dpcmByte${id}(Game g,int wave,int p){`);
                for(const [j,[a,v]] of compressed.entries())lines.push(
                    `        if(wave==${hex(a)}&&p>=${hex(a+16)}&&p<${hex(a+16+v.span)})return compressed${id}_${j}(p-${hex(a+16)});`);
                lines.push("        return g.rb(p);","    }");
                for(const [j,[a,v]] of compressed.entries()){
                    lines.push(`    private static int compressed${id}_${j}(int q){`,
                        `        if(q>=${v.used})return 0; // unused cells of the final 64-sample cache line`,
                        "        String block;switch(q/1056){");
                    for(let begin=0;begin<v.used;begin+=1056){
                        let block="";
                        for(let k=begin;k<Math.min(v.used,begin+1056);k++)
                            block+=pair(rom.readUInt8(a-ROM+16+k));
                        lines.push(`        case ${begin/1056}:block="${block}";break;`);
                    }
                    lines.push("        default:throw new AssertionError();}","        return pair(block,2*(q%1056));","    }");
                }
            }
        }
        const voice=[...voices.rows].sort((a,b)=>a[0]-b[0]),voicePages=[];
        for(let j=0;j<voice.length;j+=64)voicePages.push(voice.slice(j,j+64));
        if(voicePages.length){
            lines.push(`    static int voiceByte${id}(Game g,int p,int field){`);
            for(const [j,rows] of voicePages.entries())
                lines.push(`        if(p>=${hex(rows[0][0])}&&p<=${hex(rows[rows.length-1][0])}){`,
                    `            int v=voice${id}_byte${j}(p,field);if(v>=0)return v;}`);
            lines.push("        return g.rb(p+field);","    }");
            for(const [j,rows] of voicePages.entries()){
                lines.push(`    private static int voice${id}_byte${j}(int p,int field){switch(p){`);
                for(const [addr,r] of rows){
                    const values=[r.type,r.key,r.length,r.pan];
                    lines.push(`        case ${hex(addr)}:return ${values.map((x,i)=>"field=="+i+"?"+x+":").join("")}-1;`);
                }
                lines.push("        }return -1;","    }");
            }
            lines.push(`    static int voice${id}(Game g,int p,int field){`);
            for(const [j,rows] of voicePages.entries())
                lines.push(`        if(p>=${hex(rows[0][0])}&&p<=${hex(rows[rows.length-1][0])})return voice${id}_${j}(g,p,field);`);
            lines.push("        return g.rw(p+4*field);","    }");
            for(const [j,rows] of voicePages.entries()){
                lines.push(`    private static int voice${id}_${j}(Game g,int p,int field){switch(p){`);
                for(const [addr,r] of rows){
                    const branch=r.group!==undefined,
                        vec=branch?[r.group,r.selector]:[r.wave,r.env.reduce((v,x,k)=>v|(x<<(8*k)),0)>>>0],
                        head=(r.type|r.key<<8|r.length<<16|r.pan<<24)>>>0;
                    lines.push(`        case ${hex(addr)}:return field==0?${hex(head)}:field==1?${hex(vec[0])}:field==2?${hex(vec[1])}:g.rw(p+4*field);`);
                }
                lines.push("        }return g.rw(p+4*field);","    }");
            }
        }
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeMp2kTrack.java"),lines.join("\n")+"\n",{flag:"wx"});
}
// Census only: counted records are per bank, not unique ROM bytes or
// evidence that any copy routine was reached or audio was heard.
function audit(banks,mixerSites){
    const summary={banks:banks.size,pcm8:{waveRefs:0,sampleElements:0,verifiedTailRefs:0},
        dpcm:{waveRefs:0,decodedSampleElements:0,verifiedEncodedBytes:0,partialFinalBlockRefs:0,unverifiedCacheFillBytes:0},
        ramMixer:{fieldSites:0,pcm8ReadSites:0,verifiedLookaheadSites:0,dpcmReadSites:0}};
    for(const bank of banks.values())for(const r of bank.voices.samples.values()){
        if(r.format===0){
            summary.pcm8.waveRefs++;
            summary.pcm8.sampleElements+=r.size;
            if(r.guard>=0)summary.pcm8.verifiedTailRefs++;
        }else if(r.format===1){
            summary.dpcm.waveRefs++;
            summary.dpcm.decodedSampleElements+=r.size;
            summary.dpcm.verifiedEncodedBytes+=r.used;
            if(r.span>r.used){
                summary.dpcm.partialFinalBlockRefs++;
                summary.dpcm.unverifiedCacheFillBytes+=r.span-r.used;
            }
        }
    }
    for(const site of mixerSites?.values()??[]){
        if(site.sample!==undefined){
            summary.ramMixer.pcm8ReadSites++;
            if(site.lookahead)summary.ramMixer.verifiedLookaheadSites++;
        }else if(site.dpcm!==undefined)summary.ramMixer.dpcmReadSites++;
        else if(site.code!==undefined)summary.ramMixer.fieldSites++;
    }
    return summary;
}
module.exports={prepare,mixer,emit,audit};
