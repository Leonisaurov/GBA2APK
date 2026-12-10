"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const BASE=0x08000000,HEADER=0xc0,MAX_PLANS=32;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const span=(src,n,region,bytes)=>src>=region&&src+n<=region+bytes;
const inRam=(src,n)=>span(src,n,0x02000000,0x40000)||span(src,n,0x03000000,0x8000);

function inspect(rom,read){
    const pos=read-0x0e;
    const mapped=(p,n)=>Number.isInteger(p)&&p>=HEADER&&p+n<=rom.length;
    if(!mapped(pos,42)||(pos&1))return null;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const shaped=(p,ops)=>mapped(p,2*ops.length)&&ops.every((op,i)=>{
        const mask=(op&0xf800)===0x4800?0xff00:op===0xf000||op===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===op;
    });
    const shape=[0x2800,0xd00f,0x4e00,0x1c05,0x6834,0x6871,0x7a32,0x1c20,
        0xf000,0xf800,0x8970,0x72e0,0x4800,0x61a0,0x360c,0x3d01,0x2d00,0xd1f1];
    if(!shaped(pos+6,shape))return null;
    const call=pos+0x16;
    const open=call+4+((h(call)<<21)>>9)+2*(h(call+2)&2047);
    const init=[0xb5f0,0x1c07,0x1c0e,0x0612,0x0e14,0x2c00,0xd02a,0x2c10,0xd900,0x2410];
    // Independent callee proof identifies a bounded GBA audio-player initializer;
    // its tail writes at most one track header per 80-byte stride.
    if(!shaped(open,init)||!mapped(open,0x6a)||overlaps(open,0x6a,pos,42)||
        !shaped(open+0x64,[0xbcf0,0xbc01,0x4700])||
        !shaped(open+0x34,[0x2c00,0xd007,0x2100,0x7031,0x1e60,0x0600,0x0e04,0x3650,0x2c00,0xd1f8]))return null;
    const slot=p=>((p+4)&~3)+(h(p)&255)*4;
    const validRef=r=>mapped(r,4)&&!overlaps(r,4,pos,42)&&!overlaps(r,4,open,0x6a);
    const baseRef=slot(pos+0x0a),workspaceRef=slot(pos+0x1e),refs=[baseRef,workspaceRef];
    // Prove the value tested by CMP, not a particular load encoding.
    // Register aliases and 16-bit normalization may precede the loop.
    const regs=new Array(4).fill(null);
    for(let p=pos;p<pos+6;p+=2){
        const op=h(p),kind=op&0xf800,rd=op>>>8&7,low=op&7,src=op>>>3&7;
        if(op===0x46c0)continue; // NOP
        if(kind===0x4800&&rd<4){
            const ref=slot(p);
            if(!validRef(ref))return null;
            refs.push(ref);regs[rd]=w(ref);
        }else if(kind===0x2000&&rd<4)regs[rd]=op&255;
        else if((op&0xffc0)===0x1c00&&low<4&&src<4)regs[low]=regs[src];
        else if((kind===0||kind===0x0800)&&low<4&&src<4&&regs[src]!==null){
            const shift=op>>>6&31;
            regs[low]=kind===0?(regs[src]<<shift)>>>0:shift?regs[src]>>>shift:0;
        }else return null;
    }
    if(refs.some(r=>!validRef(r))||regs[0]===null)return null;
    const count=regs[0],base=w(baseRef)-BASE,workspace=w(workspaceRef);
    if(count<1||count>32||!mapped(base,12*count)||(base&3)||(workspace&3)||!inRam(workspace,4)||
        overlaps(base,12*count,pos,42)||overlaps(base,12*count,open,0x6a)||
        refs.some(r=>overlaps(base,12*count,r,4)))return null;
    const rows=[],buffers=[];
    for(let i=0;i<count;i++){
        const p=base+12*i,player=w(p),track=w(p+4),tail=w(p+8),number=tail&255,priority=tail>>>16;
        if((player|track)&3||!inRam(player,64)||!inRam(track,number*80)||
            number<1||number>16||(tail&0xff00)||priority>255)return null;
        const newRanges=[[player,64],[track,number*80]];
        if(overlaps(player,64,track,number*80)||newRanges.some(([ptr,len])=>
            overlaps(ptr,len,workspace,4)||buffers.some(([prev,n])=>overlaps(ptr,len,prev,n))))return null;
        buffers.push(...newRanges);
        rows.push({player,track,number,priority});
    }
    return {read:BASE+read,base:BASE+base,workspace,rows};
}
// Alternate native consumer of the already proved player catalog. Only
// row +0 is read here; Stop and its RAM effects remain entirely native.
function inspectStop(rom,read,plans){
    const p=read-16,ok=(a,n)=>Number.isInteger(a)&&a>=HEADER&&a+n<=rom.length,
        h=a=>rom.readUInt16LE(a),w=a=>rom.readUInt32LE(a);
    const eq=(a,v)=>!(a&1)&&ok(a,2*v.length)&&v.every((x,i)=>h(a+2*i)===x);
    const bl=a=>ok(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    const lit=(a,r)=>{
        if(!ok(a,2)||(h(a)&0xff00)!==(0x4800|r<<8))return null;
        const at=((a+4)&~3)+4*(h(a)&255);
        return ok(at,4)?{at,v:w(at)}:null;
    };
    const count=lit(p+2,0),base=lit(p+12,5),tail=lit(p+30,5),stop=bl(p+18),token=lit(stop+6,0);
    if(!Array.isArray(plans)||!eq(p,[0xb530])||!count||count.v<1||count.v>32||!base||(base.v&3)||
        !tail||(tail.v&3)||!inRam(tail.v,64)||!eq(p+4,[0x0400,0x0c00,0x2800,0xd008])||
        !eq(p+14,[0x1c04,0x6828])||!eq(p+22,[0x350c,0x3c01,0x2c00,0xd1f8])||
        !eq(p+32,[0x2401,0x1c28])||bl(p+36)!==stop||
        !eq(p+40,[0x3540,0x3c01,0x2c00,0xdaf8,0xbc30,0xbc01,0x4700])||
        !eq(stop,[0xb570,0x1c06,0x6b71])||!token||
        !eq(stop+8,[0x4281,0xd114,0x1c48,0x6370,0x6870,0x2180,0x0609,0x4308,0x6070,0x7a34,0x6af5,0x2c00,0xdd07]))return null;
    const donor=base.v-BASE,width=12*count.v;
    if(!ok(donor,width)||[[p,54],[stop,38],...([count,base,tail,token].map(x=>[x.at,4]))]
        .some(([a,n])=>overlaps(donor,width,a,n)))return null;
    const matches=plans.filter(x=>x.base===base.v&&x.rows.length===count.v&&x.stopToken===token.v);
    return matches.length===1?matches[0]:null;
}

const fields=[
    {name:"player",pc:0,reg:4,field:0,fallback:"rw"},
    {name:"track",pc:2,reg:1,field:4,fallback:"rw"},
    {name:"number",pc:4,reg:2,field:8,fallback:"rb"},
    {name:"priority",pc:12,reg:0,field:10,fallback:"ldrh"}
];
function prepare(rom){
    const sites=new Map(),plans=[],callbackTargets=new Set(),mixerTokens=new Set();
    if(rom.length<HEADER+42)return {plans,sites,callbackTargets};
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,ops)=>ok(p,ops.length*2)&&ops.every((op,i)=>h(p+2*i)===op);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const matching=rom.matchHalfwords?rom.matchHalfwords(0xffff,0x6834,HEADER+14,rom.length-27):null;
    function* candidates(){
        if(matching){yield* matching;return;}
        for(let read=HEADER+14;read+28<=rom.length;read+=2)
            if(rom.readUInt16LE(read)===0x6834)yield read;
    }
    for(const read of candidates()){
        const plan=inspect(rom,read);
        if(!plan)continue;
        if(fields.some(f=>sites.has(plan.read+f.pc)))throw Error("Lecturas de reproductor solapadas");
        const id=plans.push(plan)-1;
        for(const f of fields)
            sites.set(plan.read+f.pc,`R[${f.reg}]=NativeAudioPlayerDescriptors.${f.name}${id}(g,R[6],R[5]);`);
        // The initializer publishes a Thumb callback to the mixer state.
        // The callee checks the same signature written to the player.
        const call=read+8,open=call+4+((h(call)<<21)>>9)+2*(h(call+2)&2047);
        if(shape(open+0x5c,[0x6228])&&shape(open+0x60,[0x6028,0x6378,0xbcf0,0xbc01,0x4700])){
            const target=lit(open+0x5a,0),off=target-BASE-1,token=lit(open+0x1a,0);
            if((target&1)&&ok(off,16)&&shape(off+2,[0x6b43,0x429a,0xd000,0x4770,0x3301,0x6343,0xb501])&&
                token!==null&&token===lit(off,2)&&token===lit(open+0x5e,0)){
                callbackTargets.add(target);mixerTokens.add(token);plan.stopToken=token;
            }
        }
        if(plans.length===MAX_PLANS)break;
    }
    if(plans.some(p=>p.stopToken!==undefined))for(const read of find(rom,0xffff,0x6828,HEADER+16,rom.length-37)){
        const plan=inspectStop(rom,read,plans),site=BASE+read;
        if(!plan||sites.has(site))continue;
        sites.set(site,`R[0]=NativeAudioPlayerDescriptors.stopPlayer${plans.indexOf(plan)}(g,R[5],R[4]);`);
        plan.stopRead=true;
    }
    if(mixerTokens.size)for(const p of find(rom,0xffff,0x61e5,HEADER+60,rom.length-16)){
        const f=p-60;
        if(!shape(f+2,[0x6804,0x6826])||!mixerTokens.has(lit(f+6,0))||
            !shape(f+8,[0x4286,0xd13e,0x1c70,0x6020])||
            !shape(p-16,[0x67c8,0x1c0a,0x3280])||!shape(p-8,[0x6010,0x3184])||
            !shape(p-2,[0x6008,0x61e5])||!shape(p+12,[0x6320]))continue;
        const data=lit(f,0),channels=lit(f+16,1);
        if(!inRam(data,4)||!inRam(channels,136)||(data|channels)&3)continue;
        const stores=[[18,0x6208],[22,0x6448],[26,0x64c8],[30,0x6708],[34,0x6748],[38,0x6788],
            [42,0x67c8],[50,0x6010],[56,0x6008],[62,0x62a0],[66,0x62e0],[70,0x6320]];
        const found=[];let last=null;
        for(const [off,store] of stores){
            const at=f+off;
            if(!shape(at+2,[store]))break;
            const slot=((at+4)&~3)+4*(h(at)&255),t=lit(at,0),q=t-BASE-1;
            if(last!==null&&slot!==last+4||!(t&1)||!ok(q,4)||Math.abs(q-f)>0x8000)break;
            const first=h(q);
            if((first&0xff00)!==0xb500&&(first&0xff00)!==0xb400&&first!==0x46f4&&
                !shape(q,[0x0600,0x0e00]))break;
            found.push(t);last=slot;
        }
        if(found.length===stores.length&&ok(last+4,4)&&w(last+4)===0)
            for(const t of found)callbackTargets.add(t);
    }
    // The compact mixer publishes note/control handlers directly rather
    // than walking a catalog. Link the same audio state and signature,
    // and seed both function pointers before following event streams.
    if(mixerTokens.size)for(const p of find(rom,0xffff,0x63a8,HEADER+24,rom.length-44)){
        const state=lit(p-26,0),a=lit(p-2,0),z=lit(p+2,0),token=lit(p+30,0);
        if(!inRam(state,4)||!mixerTokens.has(token)||!shape(p-24,[0x6005,0x9300])||
            !shape(p-10,[0x2008,0x71a8,0x200f,0x71e8])||
            !shape(p+4,[0x62a8,0x62e8,0x6328,0x63e8])||
            !shape(p+20,[0x636c,0x2080,0x02c0])||
            !shape(p+32,[0x6028,0xb001,0xbc30,0xbc01,0x4700]))continue;
        const x=a-BASE-1,y=z-BASE-1;
        if(!(a&z&1)||!shape(x,[0xb5f0,0x4644,0x464d,0x4656,0x465f,0xb4f0])||
            !ok(y,2)||!((h(y)&0xff00)===0xb500||h(y)===0x4770))continue;
        callbackTargets.add(a);callbackTargets.add(z);
    }
    return {plans,sites,callbackTargets};
}

function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeAudioPlayerDescriptors {"];
    for(const [id,p] of plans.entries()){
        const n=p.rows.length;
        for(const f of fields){
            lines.push(`    private static final int[] ${f.name.toUpperCase()}${id}={${p.rows.map(r=>r[f.name]).join(",")}};`,
                `    static int ${f.name}${id}(Game g,int cursor,int remaining){`,
                `        int row=${n}-remaining;`,
                `        if(row<0||row>=${n}||cursor!=0x${p.base.toString(16)}+row*12)return g.${f.fallback}(cursor+${f.field});`,
                `        return ${f.name.toUpperCase()}${id}[row];`,"    }");
        }
        if(p.stopRead)lines.push(`    static int stopPlayer${id}(Game g,int cursor,int remaining){`,
            `        int row=${n}-remaining;`,
            `        if(row<0||row>=${n}||cursor!=0x${p.base.toString(16)}+row*12)return g.rw(cursor);`,
            `        return g.readProvedCartWord(cursor,PLAYER${id}[row]);`,"    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeAudioPlayerDescriptors.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={inspect,inspectStop,prepare,emit};
