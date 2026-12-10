"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,hex=n=>"0x"+(n>>>0).toString(16);
// Consecutive direction getters return one byte to the verified animation
// setter. The spacing of their independent literals gives the actual
// number of direction slots (which may be smaller than the packed field).
function directions(rom,actorCallbacks=new Map()){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,a)=>ok(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const getters=new Map(),anchored=new Set(),sites=new Map(),rows=new Map();
    for(const f of find(rom,0xffff,0x0600,HEADER,rom.length-16)){
        if(!shape(f,[0x0600,0x0e00,0x4901,0x1840,0x7800,0x4770])||!ok(f+12,4))continue;
        const src=w(f+12);
        if(ok(src-ROM,4))getters.set(f,src);
    }
    if(getters.size)for(const p of find(rom,0xf800,0xf000,HEADER+6,rom.length-15)){
        const f=bl(p);
        if(!getters.has(f)||!shape(p-4,[0x0700,0x0f00])||(h(p-6)&0xffc7)!==0x7e00||
            !shape(p+4,[0x1c01,0x0609,0x0e09])||(h(p+10)&0xffc7)!==0x1c00)continue;
        const to=bl(p+12);
        if(shape(to,[0x1c02,0x322a,0x7011,0x303f,0x7801,0x2204,0x4311,0x2211,0x4252,0x4011,0x7001,0x4770])||
            actorCallbacks.has(ROM+to+44)&&shape(to,[0xb510,0x4684,0x0609,0x0e09,0x2300,0x7181]))
            anchored.add(f);
    }
    const valid=(src,n)=>{
        if(!ok(src-ROM,n))return null;
        const r=Array.from({length:n},(_,i)=>rom.readUInt8(src-ROM+i));
        return r[0]===r[1]&&new Set(r).size>=3&&Math.max(...r)<128&&Math.max(...r)-Math.min(...r)<=7?r:null;
    };
    for(const [f,base] of getters){
        if(getters.has(f-16)||!getters.has(f+16))continue;
        const n=getters.get(f+16)-base;
        if(n<4||n>16)continue;
        const bank=[];
        let complete=true;
        for(let p=f;getters.has(p)&&bank.length<=32;p+=16){
            const src=getters.get(p),r=valid(src,n);
            if(src!==base+bank.length*n||!r||src-ROM<f+16&&src-ROM+n>f){complete=false;break;}
            bank.push({p,src,r});
        }
        if(!complete||bank.length<3||bank.length>32||bank.filter(({p})=>anchored.has(p)).length<2||rows.size>=128)continue;
        // The adjacent prefix of the same direction bank is sometimes
        // reached through a noncontiguous accessor; require its own caller.
        for(const [p,src] of getters){
            if(src!==base+bank.length*n||!anchored.has(p)||bank.some(x=>x.p===p))continue;
            const r=valid(src,n);if(r){bank.push({p,src,r});break;}
        }
        const end=base+bank.length*n;
        if(base-ROM<f+16*bank.length&&end-ROM>f)continue;
        for(const {p,src,r} of bank){
            rows.set(src,r);sites.set(ROM+p+8,`R[0]=NativeSpriteAnimations.direction(g,R[0],${src});`);
        }
    }
    return {sites,rows};
}
function prepare(rom,sprites,actors=new Map(),actorCallbacks=new Map(),stackPairs=[]){
    const sites=new Map(),pointers=new Map(),frames=new Map(),affinePointers=new Map(),affineFrames=new Map(),protectedRanges=[],
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),valid=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,a)=>!(p&1)&&valid(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const affineDispatch=[],dispatchSeeds=new Map();
    const direction=directions(rom,actorCallbacks);
    for(const [p,body] of direction.sites)sites.set(p,body);
    const families=new Map();
    const result={sites,pointers,frames,affinePointers,affineFrames,affineDispatch,dispatchSeeds,directions:direction.rows,families};
    if(!sprites.length&&!actors.size||!valid(HEADER,72))return result;
    const tables=new Set(),affineTables=new Set();
    for(const p of sprites)for(const t of p.rows.values()){
        tables.add(t.anims);
        affineTables.add(t.affines);
        protectedRanges.push([t.template-ROM,24],[t.affines-ROM,4],[t.oam-ROM,8]);
        if(t.images)protectedRanges.push([t.images-ROM,8]);
    }
    for(const [addr,row] of actors){
        const [oam,subsprites,anims,images,affines]=row.refs;
        tables.add(anims);affineTables.add(affines);
        protectedRanges.push([addr-ROM,36],[oam-ROM,8],[subsprites-ROM,8],[images-ROM,8],[affines-ROM,4]);
    }
    for(const p of sprites)for(const t of p.shadowAnimations??[])tables.add(t);
    for(const p of sprites)for(const a of p.shadowOam?.values()??[])for(const r of a.values())affineTables.add(r.affines);
    const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
    const blocked=(at,n)=>protectedRanges.some(([p,k])=>overlaps(at,n,p,k));
    function decode(addr,table){
        const src=addr-ROM,end=table-ROM,commands=[];
        if((addr&3)||addr>=table||!valid(src,4))return null;
        for(let p=src;p<end&&commands.length<128&&valid(p,4)&&!blocked(p,4);p+=4){
            const image=h(p),o=h(p+2);
            if(image===65535){
                if(o!==0)return null;
                commands.push({offset:ROM+p,type:3,v:0,flags:0});return commands;
            }
            if(image===65534){
                if(o>=commands.length)return null;
                commands.push({offset:ROM+p,type:2,v:o,flags:0});return commands;
            }
            if(image===65533){
                if(o<1||o>255)return null;
                commands.push({offset:ROM+p,type:1,v:o,flags:0});
            }else{
                if(image>1023||o>255)return null;
                commands.push({offset:ROM+p,type:0,v:image,flags:o});
            }
        }
        return null;
    }
    // Independently selected sprite metadata maps four animation IDs.
    // Prove both the pointer-equality scan and the consumer's byte fields.
    // A key not among the known sprite tables is accepted only after all
    // the animation streams referenced by that record decode successfully.
    const atlas=new Set(tables),finders=new Map();
    for(const p of find(rom,0xffff,0x6808,HEADER+12,rom.length-14)){
        const f=p-12;
        if(!shape(f,[0xb500,0x1c02,0x4900,0xe007])||
            !shape(p,[0x6808,0x4290,0xd101,0x1c08,0xe004,0x3108,0x6808,0x2800,0xd1f6,0x2000,0xbc02,0x4708]))continue;
        const pool=((f+8)&~3),base=w(pool);
        if((base&3)||!valid(base-ROM,24)||blocked(base-ROM,24))continue;
        finders.set(f,{p,base});
        if(finders.size>32){finders.clear();break;}
    }
    const requests=new Map();
    if(finders.size)for(const c of find(rom,0xf800,0xf000,HEADER+4,rom.length-36)){
        if((h(c+2)&0xf800)!==0xf800)continue;
        const f=c+4+((h(c)<<21)>>9)+2*(h(c+2)&2047),root=finders.get(f);
        if(!root||!shape(c-8,[0x1c20,0x302a,0x7002,0x68a0]))continue;
        let reads;
        if(shape(c+4,[0x1c21,0x312b,0x2800,0xd00a,0x780a,0x7903,0x429a,0xd101,0x79c0,
            0xe003,0x7943,0x429a,0xd101,0x7980,0x7008]))
            reads=[[14,3,0,4],[20,0,0,7],[24,3,0,5],[30,0,0,6]];
        else if(shape(c+4,[0x1c02,0x2a00,0xd00a,0x7951,0x1c20,0x302b,0x7800,0x7913,0x4298,0xd800,0x7911,0x1c20]))
            reads=[[10,1,2,5],[18,3,2,4],[24,1,2,4]];
        else continue;
        const list=requests.get(f)||[];
        if(list.length<16)list.push({c,reads});requests.set(f,list);
    }
    for(const [f,calls] of requests){
        if(calls.length===16||families.size>=16)continue;
        const {p,base}=finders.get(f),at=base-ROM,known=new Set(),keys=new Set(),rows=[];
        let complete=false;
        for(let i=0;i<=24&&valid(at+8*i,8)&&!blocked(at+8*i,8);i++){
            const row=at+8*i,key=w(row),table=key-ROM;
            if(key===0){complete=i>=2&&known.size>=2&&w(row+4)===0;break;}
            if(i===24||(key&3)||!valid(table,16)||keys.has(key)||Math.abs(table-at)>0x20000)break;
            const fields=Array.from({length:4},(_,j)=>rom.readUInt8(row+4+j)),max=Math.max(...fields);
            if(new Set(fields).size!==4||max>=16||!valid(table,4*(max+1))||
                !Array.from({length:max+1},(_,j)=>decode(w(table+4*j),key)).every(Boolean))break;
            keys.add(key);if(atlas.has(key))known.add(key);rows.push({key,fields});
        }
        if(!complete||overlaps(at,8*(rows.length+1),f,36)||
            rows.some(({key})=>overlaps(at,8*(rows.length+1),key-ROM,4)))continue;
        families.set(base,rows);
        for(const key of keys)tables.add(key);
        for(const q of [p,p+12])sites.set(ROM+q,`R[0]=NativeSpriteAnimations.familyKey(g,R[1],${base});`);
        for(const {c,reads} of calls)for(const [off,reg,ptr,byte] of reads)
            sites.set(ROM+c+off,`R[${reg}]=NativeSpriteAnimations.familyByte(g,R[${ptr}]+${byte},${base});`);
    }
    // A proved stack template can carry a single animation pointer cell
    // immediately before two separately bounded graphic descriptors.
    // Check its real allocator and parse the command stream normally;
    // the following descriptor is never an animation pointer entry.
    for(const pair of stackPairs){
        if(!Number.isInteger(pair.animation)||pair.animation!==pair.desc-4||
            !sprites.some(p=>p.creators.has(pair.creator)))continue;
        const t=pair.animation,at=t-ROM;
        if((at&3)||!valid(at,20)||blocked(at,4)||pointers.has(t))continue;
        const seq=decode(w(at),t);
        if(!seq)continue;
        pointers.set(t,w(at));
        for(const v of seq)frames.set(v.offset,v);
        protectedRanges.push([at+4,16]);
    }
    for(const t of tables){
        const base=t-ROM;
        for(let i=0;i<32;i++){
            const at=base+4*i;
            if(!valid(at,4)||blocked(at,4)||at!==base&&tables.has(ROM+at))break;
            const source=w(at),sequence=decode(source,t);
            if(!sequence)break;
            pointers.set(ROM+at,source);
            for(const r of sequence)frames.set(r.offset,r);
            if(pointers.size>1024||frames.size>8000)return {sites:new Map(),pointers:new Map(),frames:new Map(),
                affinePointers:new Map(),affineFrames:new Map()};
        }
    }
    function add(at,expr){sites.set(ROM+at,expr);}
    for(const table of affineTables){
        const base=table-ROM;
        for(let i=0;i<24;i++){
            const at=base+4*i;
            if(!valid(at,4)||at!==base&&affineTables.has(ROM+at))break;
            const src=w(at)-ROM,seq=[];
            for(let q=src,k=0;k<64&&(q&3)===0&&q<base&&valid(q,8)&&!blocked(q,8);q+=8,k++){
                const x=h(q),y=h(q+2),time=h(q+4),padding=h(q+6);
                if(padding!==0)break;
                if(x===0x7fff||x===0x7ffe){
                    if(time!==0||(x===0x7ffe?y>k:y>1))break;
                    seq.push([q,x,y,time]);affinePointers.set(ROM+at,ROM+src);
                    for(const [p,x,y,t] of seq)affineFrames.set(ROM+p,{x,y,t});
                    break;
                }
                if(x===0x7ffd?(y<1||y>255||time!==0):
                    (Math.abs((x<<16)>>16)>0x800||Math.abs((y<<16)>>16)>0x800))break;
                seq.push([q,x,y,time]);
            }
            if(!affinePointers.has(ROM+at))break;
            if(affinePointers.size>1024||affineFrames.size>4000){affinePointers.clear();affineFrames.clear();break;}
        }
    }
    if(affinePointers.size){
        const link=(q,rd,base)=>add(q,`R[${rd}]=NativeSpriteAnimations.affinePointer(g,R[${base}]);`);
        const cmd=(q,rd,base,field,width,signed=false)=>{
            const part=`NativeSpriteAnimations.affinePart(g,R[${base}],${field},${width})`;
            add(q,`R[${rd}]=${signed?`(R[${base}]&1)==0?(short)${part}:g.ldrsh(R[${base}]+${field})`:part};`);
        };
        for(const p of find(rom,0xffff,0x6930,HEADER,rom.length-10)){
            if(!shape(p,[0x6930,0x6800,0x2200,0x5e81]))continue;
            link(p+2,0,0);cmd(p+6,1,0,0,2,true);
        }
        for(const p of find(rom,0xffff,0x6921,HEADER,rom.length-22)){
            if(shape(p,[0x6921,0x0080,0x1840,0x7859,0x6800,0x00c9,0x1809,0x2203,0x2000,0x5e09])){
                link(p+8,0,0);cmd(p+18,1,1,0,2,true);
            }
            if(shape(p,[0x6921,0x0092,0x1852,0x7859,0x6812,0x00c9,0x1889,0x8849])){
                link(p+8,2,2);cmd(p+14,1,1,2,2);
            }
        }
        for(const p of find(rom,0xffff,0x6908,HEADER,rom.length-18)){
            if(shape(p,[0x6908,0x009b,0x181b,0x7860,0x681b,0x00c0,0x18c0])){
                const load=h(p+14),field=load===0x8800?0:load===0x8840?2:load===0x7900?4:-1;
                if(field!==-1){link(p+8,3,3);cmd(p+14,0,0,field,field===4?1:2);}
            }else if(shape(p,[0x6908,0x009b,0x181b,0x7860,0x6819,0x00c0,0x1840,0x7940])){
                link(p+8,1,3);cmd(p+14,0,0,5,1);
            }else if(shape(p,[0x6908,0x0092,0x1812,0x7860,0x6812,0x00c0,0x1880,0x8840])){
                link(p+8,2,2);cmd(p+14,0,0,2,2);
            }
        }
        for(const p of find(rom,0xffff,0x6911,HEADER,rom.length-22)){
            if(!shape(p,[0x6911,0x0080,0x1840,0x785a,0x6801,0x00d0,0x1840,0x3808,0x2700,0x5fc1]))continue;
            link(p+8,1,0);cmd(p+18,1,0,0,2,true);
        }
        const constant=p=>{
            const at=((p+4)&~3)+4*(h(p)&255);return valid(at,4)?w(at):null;
        };
        for(const p of find(rom,0xffff,0x680a,HEADER+28,rom.length-9)){
            if(!shape(p-28,[0x2203,0x2000,0x5e09])||(h(p-22)&0xff00)!==0x4800||
                constant(p-22)!==0x7ffc||!shape(p-20,[0x4281,0xdd03])||
                (h(p-16)&0xff00)!==0x4a00||constant(p-16)!==0xffff8003||
                !shape(p-14,[0x1888,0x0400,0x0c02])||(h(p-8)&0xff00)!==0x4800||
                !shape(p-6,[0x0411,0x1389,0x1809,0x680a,0x1c28,0x1c21])||
                (h(p+6)&0xf800)!==0xf000||(h(p+8)&0xf800)!==0xf800)continue;
            const bx=p+10+((h(p+6)<<21)>>9)+2*(h(p+8)&2047),base=constant(p-8),at=base-ROM;
            if(!shape(bx,[0x4710])||(at&3)||!valid(at,16)||overlaps(at,16,p-28,38))continue;
            const targets=Array.from({length:4},(_,i)=>w(at+4*i));
            if(new Set(targets).size!==4||targets.some(t=>!(t&1)||!valid(t-ROM-1,4)||
                overlaps(at,16,t-ROM-1,4)||(h(t-ROM-1)&0xfe00)!==0xb400))continue;
            const i=affineDispatch.push({base,targets})-1;
            add(p,`R[2]=NativeSpriteAnimations.affineDispatch${i}(g,R[1]);`);
            dispatchSeeds.set(ROM+p,targets);
            if(affineDispatch.length>=16)break;
        }
    }
    if(!pointers.size)return result;
    const ptr=r=>`R[${r}]=NativeSpriteAnimations.pointer(g,R[${r}]);`;
    const read=(dst,src,n)=>`R[${dst}]=NativeSpriteAnimations.word(g,R[${src}],${n});`;
    for(const p of find(rom,0xffff,0x6809,HEADER+34,rom.length-62)){
        const fast=p-34;
        if(shape(fast,[0xb500,0x1c03,0x303f,0x7801,0x2040,0x4008,0x2800,0xd01d,0x1c18,0x302a,0x7801,0x6898,
            0x0089,0x1809,0x1c18,0x302b,0x7800,0x6809,0x0080,0x1840,0x8802,0x2100,0x5e40,0x2800])){
            add(p,"R[1]=NativeSpriteAnimations.pointer(g,R[1]);");
            add(p+6,"R[2]=NativeSpriteAnimations.word(g,R[0],2);");
            add(p+10,"R[0]=(R[0]&1)==0?(short)NativeSpriteAnimations.word(g,R[0],2):g.ldrsh(R[0]);");
        }
        if(shape(p-18,[0x1c04,0x302a,0x7801,0x68a0,0x0089,0x1809,0x1c20,0x302b,0x7800,0x6809,0x0080,
            0x1840,0x8807,0x46b8,0x6800])){
            add(p,"R[1]=NativeSpriteAnimations.pointer(g,R[1]);");
            add(p+6,"R[7]=NativeSpriteAnimations.word(g,R[0],2);");
            add(p+10,"R[0]=NativeSpriteAnimations.word(g,R[0],4);");
        }
    }
    // An animation can be started/restarted, advanced, drawn, or queried
    // for the command following a repeated frame; each form rebuilds the
    // same two-level table address from the sprite's group and frame bytes.
    for(const p of find(rom,0xffff,0x6809,HEADER+16,rom.length-20)){
        if(shape(p-14,[0x1c22,0x322a,0x7811,0x68a0,0x0089,0x1809,0x7818,0x6809,0x0080,0x1840,
            0x8800,0x4681,0x0400,0x4680,0x1401])){
            add(p,ptr(1));add(p+6,read(0,0,2));
        }
        if(shape(p-18,[0x7829,0x3804,0x4008,0x7028,0x7811,0x68a0,0x0089,0x1809,0x7818,0x6809,0x0080,
            0x1840,0x6800,0x0281,0x0e8b,0x0241,0x0fcf])){
            add(p,ptr(1));add(p+6,read(0,0,4));
        }
        if(shape(p-18,[0x1c20,0x302a,0x7801,0x68a0,0x0089,0x1809,0x1c20,0x302b,0x7800,0x6809,
            0x0080,0x1840,0x6800,0x0241,0x0fcb,0x0200,0x0fc2])){
            add(p,ptr(1));add(p+6,read(0,0,4));
        }
        if(shape(p-18,[0x1c23,0x332a,0x7819,0x68a0,0x0089,0x1809,0x1c22,0x322b,0x7810,0x6809,
            0x0080,0x1840,0x6800,0x0280,0x0e80,0x7010,0x7818,0x68a1,0x0080])){
            add(p,ptr(1));add(p+6,read(0,0,4));
        }
    }
    for(const p of find(rom,0xffff,0x6800,HEADER+14,rom.length-20)){
        if(shape(p-14,[0x1c20,0x302a,0x7800,0x68a1,0x0080,0x1840,0x7811,0x6800,0x0089,0x1809,
            0x2203,0x2300,0x5ec8,0x2800])){
            add(p,ptr(0));add(p+10,"R[0]=(R[1]&1)==0?(short)NativeSpriteAnimations.word(g,R[1],2):g.ldrsh(R[1]);");
        }
        if(shape(p-10,[0x7818,0x68a1,0x0080,0x1840,0x7811,0x6800,0x0089,0x1809,0x880f,0x46b8])){
            add(p,ptr(0));add(p+6,read(7,1,2));
            if(shape(p+10,[0x6808,0x0281,0x0e8b]))add(p+10,read(0,1,4));
        }
    }
    return result;
}
function emit(dir,p){
    const lines=["package com.gba2apk.game;","final class NativeSpriteAnimations {"];
    function make(name,entries,type,emit,fallbackOverride=null){
        const ordered=[...entries].sort((a,b)=>a[0]-b[0]),groups=[];
        for(let i=0;i<ordered.length;i+=48)groups.push(ordered.slice(i,i+48));
        const signature=type?"Game g,int p,int width":"Game g,int p",args=type?"g,p,width":"g,p",
            fallback=fallbackOverride??(type?"width==2?g.ldrh(p):g.rw(p)":"g.rw(p)");
        lines.push(`    static int ${name}(${signature}){`);
        for(const [i,rows] of groups.entries())lines.push(
            `        if(p>=${hex(rows[0][0])}&&p<=${hex(rows[rows.length-1][0])})return ${name}${i}(${args});`);
        lines.push(`        return ${fallback};`,"    }");
        for(const [i,rows] of groups.entries()){
            lines.push(`    private static int ${name}${i}(${signature}){switch(p){`);
            for(const [a,v] of rows)lines.push(`        case ${hex(a)}:return ${emit(v)};`);
            lines.push(`        } return ${fallback};}`);
        }
    }
    if(p.directions?.size){
        lines.push("    static int direction(Game g,int p,int base){int i=p-base;switch(base){");
        for(const [base,a] of p.directions)lines.push(`        case ${hex(base)}:if(i>=0&&i<${a.length})return DIR${base}[i];break;`);
        lines.push("        }return g.rb(p);","    }");
        for(const [base,a] of p.directions)lines.push(`    private static final int[] DIR${base}={${a.join(",")}};`);
    }
    if(p.families?.size){
        lines.push("    static int familyKey(Game g,int p,int base){int d=p-base;if(d>=0&&(d&7)==0)switch(base){");
        for(const [base,rows] of p.families)
            lines.push(`        case ${base}:if(d<=${8*rows.length})return K${base}[d>>>3];break;`);
        lines.push("        }return g.rw(p);","    }",
            "    static int familyByte(Game g,int p,int base){int d=p-base;if(d>=0&&(d&4)!=0)switch(base){");
        for(const [base,rows] of p.families)
            lines.push(`        case ${base}:if(d<${8*rows.length})return (F${base}[d>>>3]>>>((d&3)*8))&255;break;`);
        lines.push("        }return g.rb(p);","    }");
        for(const [base,rows] of p.families){
            lines.push(`    private static final int[] K${base}={${[...rows.map(r=>hex(r.key)),0].join(",")}};`,
                `    private static final int[] F${base}={${rows.map(r=>hex(r.fields.reduce((v,b,i)=>v|(b<<(8*i)),0))).join(",")}};`);
        }
    }
    make("pointer",p.pointers,false,v=>hex(v));
    make("affinePointer",p.affinePointers??[],false,v=>hex(v));
    const affine=new Map();
    for(const [at,r] of p.affineFrames??[]){
        affine.set(at,[r.x,2]);affine.set(at+2,[r.y,2]);affine.set(at+4,[r.t&255,1]);affine.set(at+5,[r.t>>>8,1]);
    }
    const affineFallback="width==1?g.rb(p):g.ldrh(p)";
    make("affineValue",affine,true,([v,width])=>`width==${width}?${v}:(${affineFallback})`,affineFallback);
    lines.push("    static int affinePart(Game g,int p,int offset,int bytes){return affineValue(g,p+offset,bytes);}");
    for(const [i,dispatch] of (p.affineDispatch??[]).entries()){
        lines.push(`    static int affineDispatch${i}(Game g,int p){switch(p-${hex(dispatch.base)}){`);
        for(const [j,t] of dispatch.targets.entries())lines.push(`        case ${j*4}:return ${hex(t)};`);
        lines.push("        }return g.rw(p);","    }");
    }
    make("word",p.frames,true,r=>{
        if(r.type===0)return `${r.v}|(width==4?${r.flags}<<16:0)`;
        const op=[0,65533,65534,65535][r.type];
        return `${op}|(width==4?${r.v}<<16:0)`;
    });
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeSpriteAnimations.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit,directions};
