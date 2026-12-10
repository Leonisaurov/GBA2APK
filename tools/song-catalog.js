"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0;
const hex=n=>"0x"+(n>>>0).toString(16);
const overlaps=(p,n,q,m)=>p<q+m&&q<p+n;

function prepare(rom,descriptors){
    const plans=[],sites=new Map(),starts=new Map(),h=q=>rom.readUInt16LE(q),b=q=>rom.readUInt8(q),w=q=>rom.readUInt32LE(q);
    const range=(q,n)=>q>=HEADER&&q+n<=rom.length;
    if(!descriptors.length||!range(HEADER,256))return {plans,sites};
    const shape=(p,ops)=>!(p&1)&&range(p,2*ops.length)&&ops.every((v,i)=>{
        const mask=(v&0xf800)===0x4800?0xff00:v===0xf000||v===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===v;
    });
    const lit=p=>{
        const a=((p+4)&~3)+4*(h(p)&255);
        return range(a,4)?{a,word:w(a)}:null;
    };
    const bl=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    const pre=[0xb500,0x0400,0x4a00,0x4900,0x0b40,0x1840,0x8883,0x0059,0x18c9,0x0089,0x1889];
    function validStart(s){
        return shape(s,[0xb5f0,0x4647,0xb480,0x1c05,0x1c0f,0x6b69,0x4800,0x4281,0xd161,0x7ae8,0x78ba])&&
            shape(s+0x38,[0x78b8,0x1c02,0x7a68,0x4290,0xd849])&&
            shape(s+0x4e,[0x6878,0x6328,0x726a,0x60e9])&&shape(s+0x66,[0x6aec,0x7839,0x428e,0xda19])&&
            shape(s+0x86,[0x00b1,0x1c38,0x3008,0x1840,0x6800,0x6420,0x3601,0x3450,0x7838])&&
            shape(s+0xc2,[0x2080,0x78f9,0x4008,0x2800,0xd002,0x78f8,0xf000,0xf800]);
    }
    for(const call of find(rom,0xffff,0x8883,HEADER+12,rom.length-29)){
        const start=call-12;
        if(!shape(start,pre))continue;
        const table=lit(start+6),player=lit(start+4);
        if(!table||!player)continue;
        const base=table.word,ps=descriptors.find(d=>d.base===player.word&&d.base+12*d.rows.length===base);
        if(!ps)continue;
        const directly=shape(start+22,[0x680a,0x6801,0x1c10,0xf000,0xf800,0xbc01,0x4700]),
            conditional=shape(start+22,[0x6809,0x680b,0x6802,0x4293,0xd009,0x1c08,0x1c11,0xf000,0xf800]);
        const driver=directly?bl(start+28):conditional?bl(start+36):null;
        if(driver===null||!validStart(driver))continue;
        let record=starts.get(driver);
        if(!record){
            const rows=[],headers=new Map(),at=base-ROM;
            for(let i=0;i<768&&range(at+8*i,8);i++){
                const q=at+8*i,addr=w(q),slot=h(q+4),shadow=h(q+6),src=addr-ROM;
                if(!range(src,8)||(src&3)||slot!==shadow||slot>=ps.rows.length)break;
                const count=b(src),blocks=b(src+1),voice=w(src+4);
                if(count>ps.rows[slot].number||count>16||blocks!==0||!range(src,8+4*count)||
                    (voice&3)||!range(voice-ROM,12))break;
                const streams=[];
                for(let n=0;n<count;n++){
                    const flow=w(src+8+4*n);
                    if(!range(flow-ROM,2)||overlaps(flow-ROM,2,src,8+4*count))break;
                    streams.push(flow);
                }
                if(streams.length!==count)break;
                headers.set(addr,{addr,count,voice,streams,priority:b(src+2),reverb:b(src+3)});
                rows.push({addr,slot});
            }
            if(!rows.length)continue;
            // A track can share another track's bytes, and rows may name
            // the same header. Distinct headers, however, must not reinterpret
            // each other's fields or supply executable stream operands.
            const intervals=[...headers.values()].sort((a,b)=>a.addr-b.addr)
                .map(r=>[r.addr,r.addr+8+4*r.count]);
            if(intervals.some(([start],i)=>i>0&&start<intervals[i-1][1]))continue;
            const headerBytes=(p,n)=>{
                let lo=0,hi=intervals.length;
                while(lo<hi){
                    const mid=(lo+hi)>>>1;
                    if(intervals[mid][1]<=p)lo=mid+1;else hi=mid;
                }
                return lo<intervals.length&&intervals[lo][0]<p+n;
            };
            if([...headers.values()].some(r=>r.streams.some(p=>headerBytes(p,2))))continue;
            const codePieces=[[driver,0xc2+16],[start,conditional?40:36],[at,8*rows.length],
                [player.a,4],[table.a,4],[player.word-ROM,12*ps.rows.length]];
            if([...headers.values()].some(r=>codePieces.some(([q,n])=>overlaps(q,n,r.addr-ROM,8+4*r.count))||
                r.streams.some(k=>codePieces.some(([q,n])=>overlaps(q,n,k-ROM,2)))))continue;
            const id=plans.push({rows,headers,ps,base,driver})-1;
            if(plans.length>4)return {plans:[],sites:new Map()};
            record={id,base,ps};
            starts.set(driver,record);
        }
        if(record.base!==base||record.ps.base!==ps.base)continue;
        const {id}=record;
        const patch=(at,expr)=>sites.set(ROM+at,expr);
        patch(start+12,`R[3]=NativeSongCatalog.playerIndex${id}(g,R[0]);`);
        patch(start+22,`R[${directly?2:1}]=NativeSongCatalog.player${id}(g,R[1],R[3]);`);
        patch(start+(directly?24:26),`R[${directly?1:2}]=NativeSongCatalog.song${id}(g,R[0]);`);
        for(const [offset,reg,field] of [[0x14,2,2],[0x38,0,2],[0x4e,0,4],[0x68,1,0],[0x96,0,0],[0xc4,1,3],[0xcc,0,3]])
            patch(driver+offset,`R[${reg}]=NativeSongCatalog.header${id}(g,R[7],${field});`);
        patch(driver+0x8e,`R[0]=NativeSongCatalog.track${id}(g,R[7],R[6],R[0]);`);
    }
    return {plans,sites};
}
function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeSongCatalog {"];
    for(const [i,p] of plans.entries()){
        const arr=(name,v)=>lines.push(`    private static final int[] ${name}${i}={${v.join(",")}};`);
        arr("S",p.rows.map(r=>hex(r.addr)));arr("I",p.rows.map(r=>r.slot));arr("P",p.ps.rows.map(r=>hex(r.player)));
        lines.push(`    static int song${i}(Game g,int pointer){int d=pointer-${hex(p.base)};`,
            `        return (d&7)==0&&(d>>>3)<S${i}.length?S${i}[d>>>3]:g.rw(pointer);}`,
            `    static int playerIndex${i}(Game g,int pointer){int d=pointer-${hex(p.base)};`,
            `        return (d&7)==0&&(d>>>3)<I${i}.length?I${i}[d>>>3]:g.ldrh(pointer+4);}`,
            `    static int player${i}(Game g,int p,int id){`,
            `        return id>=0&&id<P${i}.length&&p==${hex(p.ps.base)}+12*id?P${i}[id]:g.rw(p);}`,
            `    static int header${i}(Game g,int p,int field){`);
        const sorted=[...p.headers.values()].sort((a,b)=>a.addr-b.addr),grouped=[];
        for(let x=0;x<sorted.length;x+=48)grouped.push(sorted.slice(x,x+48));
        for(const [j,group] of grouped.entries()){
            const low=hex(group[0].addr),high=hex(group[group.length-1].addr);
            lines.push(`        if(p>=${low}&&p<=${high})return header${i}_${j}(g,p,field);`);
        }
        lines.push("        return field==4?g.rw(p+4):g.rb(p+field);","    }",
            `    static int track${i}(Game g,int p,int index,int addr){`,
            "        if(addr==p+8+4*index&&index>=0&&index<16){");
        for(const [j,group] of grouped.entries()){
            const low=hex(group[0].addr),high=hex(group[group.length-1].addr);
            lines.push(`            if(p>=${low}&&p<=${high})return track${i}_${j}(g,p,index,addr);`);
        }
        lines.push("        } return g.rw(addr);","    }");
        for(const [j,group] of grouped.entries()){
            lines.push(`    private static int header${i}_${j}(Game g,int p,int field){`,"        switch(p){");
            for(const r of group)lines.push(`            case ${hex(r.addr)}:return field==0?${r.count}:field==2?${r.priority}:field==3?${r.reverb}:field==4?${hex(r.voice)}:g.rb(p+field);`);
            lines.push("        } return field==4?g.rw(p+4):g.rb(p+field);","    }",
                `    private static int track${i}_${j}(Game g,int p,int index,int addr){`,"        switch(p){");
            for(const r of group)if(r.streams.length){
                lines.push(`            case ${hex(r.addr)}:switch(index){`);
                r.streams.forEach((v,k)=>lines.push(`                case ${k}:return ${hex(v)};`));
                lines.push("            } break;");
            }
            lines.push("        } return g.rw(addr);","    }");
        }
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeSongCatalog.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
