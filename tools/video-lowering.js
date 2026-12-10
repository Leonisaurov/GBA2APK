"use strict";
const candidateOffsets=require("./halfword-candidates");
const fs=require("node:fs"),path=require("node:path");
const base=0x08000000, hex=n=>"0x"+(n>>>0).toString(16);
const op=[0xb500,0xb430,0x1c04,0x1c0d,0x8820,0x2800,0xd109,0x8860,0x0080,0x2100,0x3404,
    0x4288,0xd004,0x5862,0x506a,0x3104,0xe7f9,0xe7ff,0xbc30,0xbc01,0x4700];
exports.loaders=function(rom){
    const out=[];
    for(const off of candidateOffsets(rom,0xffff,0xb500,0xc0,rom.length-op.length*2+1))
        if(op.every((v,i)=>rom.readUInt16LE(off+i*2)===v))out.push((base+off)|1);
    return out;
};
const BITMAP4_BYTES=240*160,BITMAP5_BYTES=160*128*2,BITMAP_MODE_MASK=0x0497;
const isPackedBitmap=kind=>kind==="bitmap4"||kind==="bitmap5";
function classify(dest,len,mode,cfg){
    if(dest>=0x05000000&&dest+len<=0x05000400)return "palette";
    // Modes 4 and 5 use the same physical page origins, not the same
    // asset type. Mode 4 has indexed pixels and trailing storage; Mode
    // 5 has direct halfwords filling the entire hidden 0xa000-byte page.
    if((mode&0x0400)!==0&&dest===(mode&0x10?0x06000000:0x0600a000)){
        if((mode&7)===4&&len===BITMAP4_BYTES)return "bitmap4";
        if((mode&7)===5&&len===BITMAP5_BYTES)return "bitmap5";
    }
    if((mode&7)!==0||dest<0x06000000||dest+len>0x06010000)return null;
    const off=dest-0x06000000,bgs=cfg.filter((_,i)=>mode&(0x100<<i));
    const maps=bgs.map(v=>((v>>>8)&31)*2048);
    if(maps.some(s=>off>=s&&off+len<=s+2048))return "map";
    if(maps.some(s=>off<s+2048&&off+len>s))return null;
    const charBases=bgs.map(v=>({addr:((v>>>2)&3)*16384,depth:v&128?8:4}))
        .filter(v=>v.addr<=off).sort((a,b)=>b.addr-a.addr);
    const chosen=charBases[0];
    if(!chosen||charBases.some(v=>v.addr===chosen.addr&&v.depth!==chosen.depth))return null;
    const size=chosen.depth*8;
    if((off-chosen.addr)%size||len%size)return null;
    return "tiles"+chosen.depth;
}
// Recover a packed-video call only when code supplies its source and target
// and LCD setup independently witnesses how its destination is interpreted.
// The emitted guard also checks the live configuration: binary matches are
// not a dominance proof and a game may reconfigure layers after startup.
exports.discover=function(rom,sourceSites=null,layoutModes=null){
    const entries=new Set(exports.loaders(rom));
    if(!entries.size)return "";
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const mapped=(p,n)=>p>=0xc0&&p+n<=rom.length;
    const slot=(p)=>((p+4)&~3)+4*(h(p)&255);
    const load=(p,r)=>mapped(p,2)&&(h(p)&0xff00)===(0x4800|(r<<8))&&mapped(slot(p),4)?w(slot(p)):null;
    const form=(p,ops)=>mapped(p,ops.length*2)&&ops.every((op,i)=>{
        const kind=op&0xf800;
        const mask=(op&255)===0&&(kind===0x4800||kind===0x2000)?0xff00:0xffff;
        return (h(p+2*i)&mask)===op;
    });
    const low=[0x4800,0x2100,0x7041,0x2100,0x7201,0x4800,0x2100,0x7281,0x7301,0x7381];
    const high=[0x4800,0x4900,0x4a00,0x5242,0x3102,0x2200,0x5242,0x3102,0x2200,0x3102,0x5242,
        0x2100,0x7241,0x2100,0x72c1,0x2100,0x7341,0x2100,0x73c1];
    const lowSetup=new Set(),highSetup=new Set();
    for(const p of candidateOffsets(rom,0xff00,0x4800,0xc0,rom.length-1)){
        if(load(p,0)!==0x04000000)continue;
        if(form(p,low)&&load(p+10,0)===0x04000000){
            const mode=(h(p+2)&255)<<8;
            if(mode!==0&&(mode&0xf0ff)===0)lowSetup.add([mode,h(p+6)&255,h(p+12)&255].join(":"));
        }
        if(form(p,high)){
            const highBytes=[22,26,30,34].map(off=>h(p+off)&255);
            // This plan models only one screen block per BG.
            if(highBytes.every(b=>b<32)&&new Set(highBytes).size===4)highSetup.add(highBytes.join(":"));
        }
    }
    const layout=lowSetup.size===1&&highSetup.size===1;
    const [mode,bg0,bgn]=layout?[...lowSetup][0].split(":").map(Number):[0,0,0];
    const cfg=layout?[...highSetup][0].split(":").map((v,i)=>(Number(v)<<8)|(i===0?bg0:bgn)):[0,0,0,0];
    if(layout&&layoutModes){
        layoutModes.add(mode);
        layoutModes.config=cfg.join(":");
        const toggle=[0x4900,0x2200,0x784b,0x4013,0x2b00,0xd001,0x2200,0xe000,0x2200,0x704a];
        for(const p of candidateOffsets(rom,0xff00,0x4900,0xc0,rom.length-19)){
            if(!mapped(p,20)||load(p,1)!==0x04000000)continue;
            if(!toggle.every((v,i)=>(h(p+2*i)&([0,1,4,6,8].includes(i)?0xff00:0xffff))===v))continue;
            const bit=h(p+2)&255,x=h(p+12)&255,y=h(p+16)&255;
            if(bit!==1&&bit!==2&&bit!==4&&bit!==8||(h(p+8)&255)!==bit||
                (x^y)!==bit||(x&bit)===0||x!==(mode>>>8)||y===0)continue;
            layoutModes.add(y<<8);
        }
    }
    const overlap=(a,n,b,m)=>a<b+m&&b<a+n, rows=new Set(), proven=new Map();
    const stagingCopies=new Map(), stagingModes=new Set();
    if(layout){
        const stagedSetup=[0x4800,0x7800,0x2100,0x4008,0x2800,0xd100,0x4800,0x2100,0x7041,
            0x4800,0x4b00,0x469e,0xf800];
        for(const at of candidateOffsets(rom,0xffff,0x7041,0xd0,rom.length-9)){
            const p=at-16;
            if(!mapped(p,26)||load(p,0)!==0x04000130||load(at-4,0)!==0x04000000||
                !stagedSetup.every((v,i)=>(h(p+2*i)&([0,2,5,6,7,9,10].includes(i)?0xff00:0xffff))===v))continue;
            const button=h(p+4)&255,mask=h(at-2)&255;
            if(!button||(button&(button-1))||!mask||mask===(mode>>>8)||(mask&~(mode>>>8))!==0)continue;
            stagingModes.add(mask<<8);
        }
        const copy=[0xb4f0,0x2700,0x4c00,0x4d00,0x1c3e,0x00b6,0x2200,0x4b00,0x4800,0x3010,
            0x5dc0,0x2800,0xd00b,0x59a0,0x2800,0xd008,0x59a9,0x2900,0xd005,0x5886,0x508e,
            0x3204,0x429a,0xd000,0xe7f9,0x3701,0x2f04,0xd000,0xe7e6,0xbcf0,0x4770];
        for(const p of candidateOffsets(rom,0xffff,0xb4f0,0xc0,rom.length-61)){
            if(!form(p,copy))continue;
            const from=load(p+4,4),to=load(p+6,5),size=load(p+14,3),dirty=load(p+16,0);
            if(from===null||to===null||size===null||dirty===null||
                !size||(size&3)||size>2048||dirty<0x02000000||dirty+20>0x02040000)continue;
            const s=from-base,d=to-base;
            if((s&3)||(d&3)||!mapped(s,16)||!mapped(d,16)||overlap(s,16,d,16)||
                overlap(s,16,p,62)||overlap(d,16,p,62)||
                [p+4,p+6,p+14,p+16].map(slot).some(q=>overlap(q,4,s,16)||overlap(q,4,d,16)))continue;
            const ram=Array.from({length:4},(_,i)=>w(s+4*i)),screen=cfg.map(v=>0x06000000+((v>>>8)&31)*2048);
            if(ram.some((address,i)=>address<0x03000000||address+size>0x03008000||(address&0x7ff)!==0||
                screen[i]!==w(d+4*i))||new Set(ram).size!==4)continue;
            const candidate={ram,screen,size,d};
            if(stagingCopies.has(s)&&JSON.stringify(stagingCopies.get(s))!==JSON.stringify(candidate))
                stagingCopies.set(s,null);
            else stagingCopies.set(s,candidate);
        }
    }
    const f=(v,n)=>v.toString(16).padStart(n,"0");
    const calls=candidateOffsets(rom,0xffff,0xf800,0xc8,rom.length-1);
    const recordKey=(target,src,dest)=>target+":"+src+":"+dest;
    function add(target,src,dest,len,kind,predecessor=null,atMode=mode,staged=0,config=cfg){
        const key=recordKey(target,src,dest);
        if(config===cfg&&!proven.has(key))proven.set(key,{len,kind,predecessor});
        rows.add([f(target|1,8),f(src,8),f(dest,8),f(atMode,4),...config.map(v=>f(v,4)),...(staged?[f(staged,8)]:[])].join(" "));
        return rows.size<=64;
    }
    // A new, fully written BG byte-layout applies only to the immediate
    // chain of scoped loader calls following this straight-line setup.
    const localOnly=new Set(), rewrite=[0x4800,0x2100,0x7041,0x2100,0x7201,0x2100,0x7281,0x2100,0x7301,
        0x2100,0x7381,0x4900,0x83c1,0x2100,0x8301];
    if(layout)for(const setup of candidateOffsets(rom,0xff00,0x4800,0xc0,rom.length-29)){
        if(!form(setup,rewrite)||load(setup,0)!==0x04000000||(h(setup+26)&255)!==0)continue;
        const atMode=(h(setup+2)&255)<<8,scroll=load(setup+22,1);
        if(atMode!==mode||scroll===null||scroll>>>16!==0&&scroll>>>16!==0xffff)continue;
        const config=[6,10,14,18].map((at,i)=>(cfg[i]&0xff00)|(h(setup+at)&255));
        if(config.every((x,i)=>x===cfg[i]))continue;
        const prior=new Map();
        let start=setup+30;
        for(let step=0;step<4;step++){
            if(!mapped(start,10))break;
            let src=load(start,0),dest=load(start+2,1),at=start+8,pointers=[start,start+2];
            let firstKey=null;
            if(src===null)break;
            if(dest===null){
                if(!mapped(start,18)||h(start+2)!==0x8840||h(start+4)!==0x0080||h(start+8)!==0x1809)break;
                const origin=load(start+6,1),r=prior.get(src+":"+origin);
                if(origin===null||!r||r.root!==null||!r.kind.startsWith("tiles"))break;
                firstKey=src+":"+origin;dest=origin+r.len;at=start+16;
                pointers=[start,start+6,start+10];
                if(mapped(start,26)&&h(start+12)===0x8840&&h(start+14)===0x0080&&h(start+16)===0x1809){
                    const second=load(start+10,0),p=prior.get(second+":"+dest);
                    if(second===null||!p||p.root!==firstKey||p.kind!==r.kind)break;
                    dest+=p.len;at=start+24;pointers.push(start+18);
                }
                src=load(at-6,0);
                if(src===null)break;
            }
            const target=load(at-4,3),off=src-base,span=at+2-start;
            if(target===null||!entries.has(target|1)||(target&1)||h(at-2)!==0x469e||h(at)!==0xf800||
                (off&3)||(dest&3)||!mapped(off,4)||h(off)!==0)break;
            const len=h(off+2)*4,kind=classify(dest,len,atMode,config);
            if(!len||!kind||!mapped(off,4+len)||overlap(off,4+len,setup,at+2-setup)||
                overlap(off,4+len,target-base,op.length*2)||[...pointers,at-4].map(slot).some(q=>
                    overlap(q,4,start,span)||overlap(q,4,off,4+len)))break;
            if(firstKey&&prior.get(firstKey).kind!==kind)break;
            const key=src+":"+dest;
            prior.set(key,{len,kind,root:firstKey});
            if(kind!=="palette"){
                localOnly.add(at);
                if(!add(target,src,dest,len,kind,null,atMode,0,config))return "";
            }
            start=at+2;
        }
    }
    const bitmapFrames=new Set();
    for(const at of calls){
        if(localOnly.has(at)||h(at-2)!==0x469e)continue;
        const offsetMap=layout&&at>=0xca&&h(at-6)===0x1889&&(h(at-10)&0xf83f)===0x6809;
        const indexed=offsetMap||layout&&(h(at-6)&0xf83f)===0x6809;
        const start=at-(offsetMap?14:indexed?10:8),src=load(start,0),destArg=load(start+2,1),target=load(at-4,3);
        const delta=offsetMap?load(at-8,2):0;
        if(delta===null||(delta&3)||delta>=2048)continue;
        if(src===null||destArg===null||target===null||!entries.has(target|1)||target&1)continue;
        const off=src-base,ncode=at+2-start;
        const pools=[slot(start),slot(start+2),slot(at-4),...(offsetMap?[slot(at-8)]:[])];
        if(new Set(pools).size!==pools.length||pools.some(q=>overlap(q,4,start,ncode))||
            (off&3)||(destArg&3)||!mapped(off,4)||h(off)!==0)continue;
        const len=h(off+2)*4;
        if(!len||!mapped(off,4+len)||overlap(off,4+len,start,ncode)||
            overlap(off,4+len,target-base,op.length*2)||pools.some(q=>overlap(off,4+len,q,4)))continue;
        let dest=destArg;
        // A direct packed bitmap upload has a local display ownership
        // witness, independent of any global text-layer setup: write a
        // literal DISPCNT immediately before the exact original call.
        if(!indexed&&(len===BITMAP4_BYTES||len===BITMAP5_BYTES)&&h(start-2)===0x8013&&load(start-6,2)===0x04000000){
            const display=load(start-4,3);
            const bitmap=display!==null&&display<=0xffff?classify(dest,len,display,[]):null;
            const setup=[start-6,start-4].map(slot),all=[...pools,...setup],startSetup=start-6,span=ncode+6;
            if(isPackedBitmap(bitmap)&&
                new Set(all).size===all.length&&all.every(q=>!overlap(q,4,startSetup,span)&&
                    !overlap(q,4,off,4+len)&&!overlap(q,4,target-base,op.length*2))&&
                !overlap(off,4+len,startSetup,span)&&!overlap(startSetup,span,target-base,op.length*2)){
                const bitmapMode=display&BITMAP_MODE_MASK,key=recordKey(target,src,dest);
                if(bitmapFrames.has(key)||bitmapFrames.size<8){
                    bitmapFrames.add(key);
                    if(!add(target,src,dest,len,bitmap,null,bitmapMode,0,[0,0,0,0]))return "";
                }
                continue;
            }
        }
        if(indexed){
            const table=destArg-base,index=(h(start+4)>>>6)&31;
            if(index>=4||!mapped(table,16)||overlap(table,16,off,4+len)||overlap(table,16,start,ncode)||
                pools.some(q=>overlap(table,16,q,4))||overlap(table,16,target-base,op.length*2))continue;
            const screen=cfg.map(v=>0x06000000+((v>>>8)&31)*2048);
            const copied=stagingCopies.get(table);
            if(copied&&!offsetMap&&stagingModes.size===1&&len<=copied.size&&
                !overlap(copied.d,16,off,4+len)&&!overlap(copied.d,16,start,ncode)&&
                !pools.some(q=>overlap(copied.d,16,q,4))&&classify(copied.screen[index],len,mode,cfg)==="map"){
                if(!add(target,src,copied.ram[index],len,"map",null,[...stagingModes][0],copied.screen[index]))return "";
                continue;
            }
            if(screen.some((address,i)=>w(table+4*i)!==address)||(mode&(0x100<<index))===0)continue;
            if(delta+len>2048)continue;
            dest=screen[index]+delta;
            if(classify(dest,len,mode,cfg)!=="map")continue;
        }else if(!classify(dest,len,mode,cfg))continue;
        if(!add(target,src,dest,len,classify(dest,len,mode,cfg)))return "";
    }
    // The entire source table is proved by four consecutive equal-sized
    // packed maps, and the consumer forwards the exact selected map to
    // one screen block. A neighboring word is not part of the table.
    if(layout)for(const at of calls){
        const start=at-18,codeSize=20;
        if(!mapped(start,codeSize)||h(start+2)!==0x0080||h(start+4)!==0x5808||
            (h(at-10)&0xf83f)!==0x6809||h(at-6)!==0x1889||h(at-2)!==0x469e)continue;
        const sourceTable=load(start,1),destTable=load(start+6,1),delta=load(at-8,2),target=load(at-4,3);
        if(sourceTable===null||destTable===null||delta===null||target===null||
            !entries.has(target|1)||(target&1)||(delta&3)||delta>=2048)continue;
        const so=sourceTable-base,d=destTable-base,index=(h(at-10)>>>6)&31;
        const pools=[start,start+6,at-8,at-4].map(slot);
        const protectedRanges=[[start,codeSize],[target-base,op.length*2],...pools.map(p=>[p,4])];
        const blocked=(p,n)=>protectedRanges.some(([a,m])=>overlap(a,m,p,n));
        if((so&3)||(d&3)||index>=4||!mapped(so,16)||!mapped(d,16)||overlap(so,16,d,16)||
            blocked(so,16)||blocked(d,16)||pools.some(p=>overlap(p,4,start,codeSize))||
            (mode&(0x100<<index))===0)continue;
        const screen=cfg.map(v=>0x06000000+((v>>>8)&31)*2048);
        if(screen.some((address,i)=>w(d+4*i)!==address))continue;
        const dest=screen[index]+delta, src=w(so),off=src-base;
        if((off&3)||!mapped(off,4)||h(off)!==0)continue;
        const len=h(off+2)*4,stride=4+len;
        if(!len||delta+len>2048||classify(dest,len,mode,cfg)!=="map"||!mapped(off,4*stride)||
            blocked(off,4*stride)||overlap(off,4*stride,so,16)||overlap(off,4*stride,d,16))continue;
        const group=Array.from({length:4},(_,i)=>off+i*stride);
        if(group.some((p,i)=>w(so+4*i)!==base+p||h(p)!==0||h(p+2)*4!==len))continue;
        for(const p of group)if(!add(target,base+p,dest,len,"map"))return "";
        if(sourceSites)sourceSites.set(base+start+4,
            `R[0] = `+group.map((p,i)=>`R[1]==${hex(sourceTable)} && R[0]==${i*4} ? g.readProvedCartWord(R[1]+R[0],${hex(base+p)}) : `).join("")+
            "g.rw(R[1]+R[0]);");
    }
    // Frame selector which restarts on a zero pointer, then forwards a
    // non-null frame to the same proved packed loader and tile destination.
    const animation=[0xb500,0xb4f0,0x4c00,0x7c25,0x7c66,0x1c28,0x0080,0x4f00,0x583f,0x2f00,
        0xd102,0x2000,0x6120,0xe7f3,0x2e00,0xd104,0x1c38,0x4900,0x4b00,0x469e,0xf800];
    if(layout)for(const at of calls){
        const start=at-40,codeSize=42;
        if(!form(start,animation))continue;
        const counter=load(start+4,4),sourceTable=load(start+14,7),dest=load(at-6,1),target=load(at-4,3);
        if(counter===null||sourceTable===null||dest===null||target===null||!entries.has(target|1)||
            (target&1)||(counter&3)||(dest&3)||counter<0x02000000||counter+20>0x02040000)continue;
        const table=sourceTable-base;
        const pools=[start+4,start+14,at-6,at-4].map(slot);
        const protectedRanges=[[start,codeSize],[target-base,op.length*2],...pools.map(p=>[p,4])];
        const blocked=(p,n)=>protectedRanges.some(([a,m])=>overlap(a,m,p,n));
        if((table&3)||!mapped(table,24)||blocked(table,24)||w(table+20)!==0||
            pools.some(p=>overlap(p,4,start,codeSize)))continue;
        const src=w(table),off=src-base;
        if((off&3)||!mapped(off,4)||h(off)!==0)continue;
        const len=h(off+2)*4,stride=4+len,kind=classify(dest,len,mode,cfg);
        if(!len||kind!=="tiles4"&&kind!=="tiles8"||!mapped(off,5*stride)||
            blocked(off,5*stride)||overlap(off,5*stride,table,24))continue;
        const group=Array.from({length:5},(_,i)=>off+i*stride);
        if(group.some((p,i)=>w(table+4*i)!==base+p||h(p)!==0||h(p+2)*4!==len))continue;
        for(const p of group)if(!add(target,base+p,dest,len,kind))return "";
        if(sourceSites)sourceSites.set(base+start+16,
            `R[7] = `+[...group.map(p=>base+p),0].map((ptr,i)=>
                `R[7]==${hex(sourceTable)} && R[0]==${i*4} ? g.readProvedCartWord(R[7]+R[0],${hex(ptr)}) : `).join("")+"g.rw(R[7]+R[0]);");
    }
    // Appending up to two already witnessed packed tile ranges may advance
    // the destination. Require the exact owned records, not just plausible
    // words at source addresses, and do not feed newly proved rows as roots.
    if(layout)for(const prefixes of [1,2])for(const at of calls){
        if(localOnly.has(at))continue;
        const start=at-(prefixes===1?16:24);
        const codeSize=at+2-start;
        if(!mapped(start,codeSize)||h(at-2)!==0x469e||
            h(start+2)!==0x8840||h(start+4)!==0x0080||h(start+8)!==0x1809)continue;
        if(prefixes===2&&(h(start+12)!==0x8840||h(start+14)!==0x0080||h(start+16)!==0x1809))continue;
        const first=load(start,0), origin=load(start+6,1), src=load(at-6,0),target=load(at-4,3);
        const second=prefixes===2?load(start+10,0):null;
        if(first===null||origin===null||src===null||target===null||!entries.has(target|1)||target&1||
            prefixes===2&&second===null)continue;
        const rootKey=recordKey(target,first,origin),root=proven.get(rootKey);
        if(!root||root.predecessor!==null||root.kind!=="tiles4"&&root.kind!=="tiles8")continue;
        let dest=origin+root.len,prior=null;
        if(prefixes===2){
            prior=proven.get(recordKey(target,second,dest));
            if(!prior||prior.predecessor!==rootKey||prior.kind!==root.kind)continue;
            dest+=prior.len;
        }
        const off=src-base;
        if(dest<origin||dest>=0x06010000||(off&3)||!mapped(off,4)||h(off)!==0)continue;
        const len=h(off+2)*4;
        const pools=[start,start+6,at-6,at-4,...(prefixes===2?[start+10]:[])].map(slot);
        if(!len||!mapped(off,4+len)||classify(dest,len,mode,cfg)!==root.kind||
            overlap(off,4+len,start,codeSize)||overlap(off,4+len,target-base,op.length*2)||
            pools.some(p=>overlap(p,4,start,codeSize)||overlap(p,4,off,4+len))||
            overlap(off,4+len,first-base,4+root.len))continue;
        if(prior&&overlap(off,4+len,second-base,4+prior.len))continue;
        if(!add(target,src,dest,len,root.kind,rootKey))return "";
    }
    // A branch selects either a proved tile asset or the record directly
    // after a proved packed map. The preceding record's word count and its
    // header are both included; the two arms must target the same tileset.
    if(layout)for(const at of calls){
        const start=at-16,span=34,begin=start-4;
        if(localOnly.has(at)||!mapped(begin,span)||h(begin)!==0x2900||h(start-2)!==0xd109||
            h(start+2)!==0x8842||h(start+4)!==0x3201||h(start+6)!==0x0092||h(start+8)!==0x1880||
            h(at-2)!==0x469e||h(at+2)!==0xe004||h(at+10)!==0x469e||h(at+12)!==0xf800)continue;
        const previous=load(start,0),dest=load(start+10,1),target=load(at-4,3);
        const other=load(at+4,0),otherDest=load(at+6,1),otherTarget=load(at+8,3);
        if(previous===null||dest===null||target===null||(target&1)||!entries.has(target|1)||
            other===null||otherDest!==dest||otherTarget!==target)continue;
        const otherKey=recordKey(target,other,dest),root=proven.get(otherKey);
        if(!root||root.predecessor!==null||!root.kind.startsWith("tiles"))continue;
        const prefix=target+":"+previous+":";
        const maps=[...proven.entries()].filter(([key,v])=>key.startsWith(prefix)&&v.kind==="map"&&v.predecessor===null);
        if(!maps.length||maps.some(([,map])=>map.len!==maps[0][1].len))continue;
        const off=previous-base+4+maps[0][1].len,src=base+off;
        const pools=[start,start+10,at-4,at+4,at+6,at+8].map(slot);
        if(!mapped(off,4)||h(off)!==0||pools.some(p=>overlap(p,4,begin,span)))continue;
        const len=h(off+2)*4;
        if(len!==root.len||!mapped(off,4+len)||classify(dest,len,mode,cfg)!==root.kind||
            overlap(off,4+len,begin,span)||overlap(off,4+len,target-base,op.length*2)||
            pools.some(p=>overlap(p,4,off,4+len)))continue;
        if(!add(target,src,dest,len,root.kind,otherKey))return "";
    }
    return Array.from(rows).sort().join("\n");
};

exports.prepare=function(rom,observations,{verifyLayout=false}={}){
    const entries=new Set(exports.loaders(rom)),sites=new Map(),records=new Map(), conflicted=new Set();
    const sourceSites=new Map(),layoutModes=new Set();
    let proved=null,ownedRows=null;
    function verifyRows(){
        if(ownedRows===null){
            proved=exports.discover(rom,sourceSites,layoutModes);
            ownedRows=new Set(proved.split("\n"));
        }
        return ownedRows;
    }
    for(const row of observations.trim().split(/\r?\n/)){
        if(!/^(?:[\da-f]{8} ){3}(?:[\da-f]{4} ){4}[\da-f]{4}(?: [\da-f]{8})?$/.test(row))throw Error("Observación de vídeo inválida: "+row);
        const fields=row.split(" ").map(n=>parseInt(n,16));
        const entry=fields[0],src=fields[1],dest=fields[2],mode=fields[3],cfg=fields.slice(4),off=src-base;
        const staged=cfg.length===5?cfg.pop():0;
        if(!entries.has(entry)||off<0xc0||(off&3)||(dest&3)||off+4>rom.length||rom.readUInt16LE(off)!==0)continue;
        const count=rom.readUInt16LE(off+2), len=count*4;
        if(!count||off+4+len>rom.length)continue;
        const actual=staged && dest>=0x03000000 && dest+len<=0x03008000
            ? classify(staged,len,verifyLayout?mode|0x0f00:mode,cfg) : null;
        const kind=staged ? actual==="map"?"map":null : classify(dest,len,mode,cfg), key=src+":"+dest;
        if(!kind||isPackedBitmap(kind)&&(!verifyLayout||!verifyRows().has(row))||
            (records.has(key)&&records.get(key).kind!==kind))conflicted.add(key);
        if(kind&&!conflicted.has(key)){
            const prior=records.get(key);
            if(isPackedBitmap(kind)&&prior){
                const alternatives=new Set([...(prior.layout.alternatives||[]),mode&BITMAP_MODE_MASK]);
                alternatives.delete(prior.layout.mode);
                if(alternatives.size)prior.layout.alternatives=[...alternatives];
            }else records.set(key,{src,dest,off,count,kind,...(verifyLayout&&kind!=="palette"?{layout:{mode,cfg}}:{})});
        }
    }
    for(const key of conflicted)records.delete(key);
    if(records.size){
        const u16=p=>rom.readUInt16LE(p);
        const literal=(p,ins)=>{
            const at=((p+4)&~3)+4*(ins&255);
            return at+4<=rom.length?rom.readUInt32LE(at):0;
        };
        function layerTable(address,area){
            const p=address-base;
            if(p<0xc0||(p&3)||p+16>rom.length)return null;
            const values=[0,4,8,12].map(i=>rom.readUInt32LE(p+i));
            return new Set(values).size===4&&values.every(v=>v>=area&&v<area+0x8000&&(v&0x7ff)===0)?values:null;
        }
        function indexed(at,baseReg,indexReg,rd,table,values){
            const guards=values.map((v,i)=>`(R[${baseReg}]==${hex(table)} && R[${indexReg}]==${i*4}) ? ${hex(v)} : `).join("");
            sites.set(base+at,`R[${rd}] = `+guards+`g.rw(R[${baseReg}]+R[${indexReg}]);`);
        }
        // The Factory bridge provides restartable paged iterables, not
        // arrays. Keep the original scan order without flattening pages.
        for(const [mask,match] of [[0xffff,0x0080],[0xff00,0x4c00]])for(const p of candidateOffsets(rom,mask,match,0xc0,rom.length-37)){
            // Pinta una casilla: dirección de capa, x * 2 + y * 64, STRH.
            if(u16(p)===0x0080&&(u16(p+2)&0xff00)===0x4a00&&
                [0x1880,0x6800,0x0064,0x1900,0x01ad,0x1940,0x8001].every((v,i)=>u16(p+4+2*i)===v)){
                const addr=literal(p+2,u16(p+2)), table=layerTable(addr,0x03000000);
                if(table){
                    const choices=table.map((v,i)=>`R[0]==${hex(addr+4*i)} ? ${hex(v)} : `).join("");
                    sites.set(base+p+6,`R[0] = `+choices+"g.rw(R[0]);");
                }
            }
            // Redibuja capas: una tabla fuente IWRAM y otra destino VRAM,
            // ambas prueban cuatro bases de pantalla, no son datos opacos.
            if((u16(p)&0xff00)!==0x4c00||(u16(p+2)&0xff00)!==0x4d00||
                ![0x1c3e,0x00b6,0x2200].every((v,i)=>u16(p+4+2*i)===v)||
                ![0x59a0,0x2800,0xd008,0x59a9,0x2900,0xd005,0x5886,0x508e].every((v,i)=>u16(p+22+2*i)===v))
                continue;
            const ram=literal(p,u16(p)),vram=literal(p+2,u16(p+2));
            const from=layerTable(ram,0x03000000),to=layerTable(vram,0x06008000);
            if(from&&to){
                indexed(p+22,4,6,0,ram,from);
                indexed(p+28,5,6,1,vram,to);
            }
        }
    }
    // Índices observados en pequeñas tablas de punteros a mapas. Otras
    // entradas deben seguir fallando, no se copia la tabla completa.
    const maps=new Set(Array.from(records.values()).map(r=>r.src));
    if(verifyLayout&&maps.size){
        verifyRows();
        if(proved===observations){
            for(const [site,java] of sourceSites)sites.set(site,java);
            for(const record of records.values())if(record.layout){
                if(isPackedBitmap(record.kind))continue;
                const {mode,cfg}=record.layout;
                const alternatives=(cfg.join(":")===layoutModes.config?[...layoutModes]:[]).filter(other=>other!==mode&&
                    classify(record.dest,record.count*4,other,cfg)===record.kind);
                if(alternatives.length)record.layout.alternatives=alternatives;
            }
        }
    }
    for(const p of !verifyLayout&&maps.size?candidateOffsets(rom,0xfe00,0x5800,0xc4,rom.length-1):[]){
        const i=rom.readUInt16LE(p), prev=rom.readUInt16LE(p-2), before=rom.readUInt16LE(p-4);
        const reverse=(prev&0xf800)===0x4800;
        const shift=reverse?before:prev, ldr=reverse?prev:before;
        if((i&0xfe00)!==0x5800||(shift&0xffc0)!==0x0080||(ldr&0xf800)!==0x4800)continue;
        const idx=(i>>>6)&7,rn=(i>>>3)&7,rd=i&7;
        if((shift&7)!==idx||idx===rn||rn!==((ldr>>>8)&7))continue;
        const lit=((p+(reverse?2:0))&~3)+4*(ldr&255);
        if(lit+4>rom.length)continue;
        const table=rom.readUInt32LE(lit), off=table-base;
        if(off<0xc0||(off&3))continue;
        let code="";
        for(let k=0;k<8&&off+4*k+4<=rom.length;k++){
            const address=rom.readUInt32LE(off+4*k), q=address-base;
            if(address===0){
                if(code)code+=`R[${rn}]==${hex(table)} && R[${idx}]==${k*4} ? 0 : `;
                break;
            }
            if(q<0xc0||(q&3)||q+4>rom.length||rom.readUInt16LE(q)!==0)break;
            if(!maps.has(address))continue;
            code+=`R[${rn}]==${hex(table)} && R[${idx}]==${k*4} ? ${hex(address)} : `;
        }
        if(code)sites.set(base+p,`R[${rd}] = `+code+`g.rw(R[${rn}]+R[${idx}]);`);
    }
    if(records.size)for(const entry of entries){
        const addr=entry&~1;
        sites.set(addr+8,"R[0] = NativeVideo.header(g,R[4],R[5],0);");
        sites.set(addr+14,"R[0] = NativeVideo.header(g,R[4],R[5],2);");
        sites.set(addr+26,"R[2] = NativeVideo.word(g,R[4],R[5],R[1]);");
    }
    return {sites,records:Array.from(records.values())};
};
exports.emit=function(dir,rom,records){
    const j=["package com.gba2apk.game;","final class NativeVideo {",
        "private static int asset(Game g,int src,int dest){"];
    let emitted=0;
    for(const r of records){
        const start=r.off+4,length=r.count*4, words=[];
        if(r.kind==="palette"){
            let usable=true;
            for(let i=0;i<length;i+=2)if(rom.readUInt16LE(start+i)&0x8000){usable=false;break;}
            if(!usable)continue;
        }
        for(let i=0;i<length;i+=4){
            if(r.kind==="palette"){
                for(let k=0;k<4;k+=2){
                    const b=rom.readUInt16LE(start+i+k),rgb=shift=>{const v=(b>>>shift)&31;return (v<<3)|(v>>>2);};
                    words.push(((rgb(0)<<16)|(rgb(5)<<8)|rgb(10)).toString(16).padStart(6,"0"));
                }
            }else if(r.kind==="map"){
                for(let k=0;k<4;k+=2){
                    const b=rom.readUInt16LE(start+i+k);
                    words.push((b&1023).toString(16).padStart(3,"0")+((b>>>10)&3).toString(16)+(b>>>12).toString(16));
                }
            }else if(r.kind==="bitmap5"){
                // Preserve the guest's complete RGB555 halfwords, including
                // unused display bit 15 (which is observable in VRAM reads).
                for(let k=0;k<4;k+=2)words.push(rom.readUInt16LE(start+i+k).toString(16).padStart(4,"0"));
            }else{
                for(let k=0;k<4;k++){
                    const b=rom.readUInt8(start+i+k);
                    words.push(r.kind==="tiles8"||r.kind==="bitmap4"?b.toString(16).padStart(2,"0"):(b&15).toString(16)+(b>>>4).toString(16));
                }
            }
        }
        r.id=emitted++;
        const guard=isPackedBitmap(r.kind)?
            `&&(${[r.layout.mode,...(r.layout.alternatives||[])].map(m=>
                `(g.rh(0x04000000)&${hex(BITMAP_MODE_MASK)})==${hex(m&BITMAP_MODE_MASK)}`).join("||")})`:
            r.layout?[
            r.layout.alternatives?`(${[r.layout.mode,...r.layout.alternatives].map(
                mode=>`(g.rh(0x04000000)&0x0f07)==${hex(mode&0x0f07)}`).join("||")})`:
                `(g.rh(0x04000000)&0x0f07)==${hex(r.layout.mode&0x0f07)}`,
            ...r.layout.cfg.map((v,i)=>`(g.rh(${hex(0x04000008+2*i)})&0xdf8c)==${hex(v&0xdf8c)}`)].map(v=>`&&${v}`).join(""):"";
        j.push(`if(src==${hex(r.src)}&&dest==${hex(r.dest)}${guard})return ${r.id};`);
        r.letters=words.join("");
    }
    const active=records.filter(r=>r.id!==undefined);
    j.push("return -1;}",
        "static int header(Game g,int src,int dest,int offset){ int id=asset(g,src,dest); if(id<0)return g.ldrh(src+offset); if(offset==0)return 0; switch(id){");
    for(const r of active)j.push(`case ${r.id}:return ${r.count};`);
    j.push("default:throw new AssertionError();}}",
        "static int word(Game g,int src,int dest,int offset){int id=asset(g,src-4,dest); if(id<0)return g.rw(src+offset); if(offset<0||(offset&3)!=0)throw new IllegalStateException(\"Offset gráfico inválido\"); switch(id){");
    for(const r of active){
        const width=r.kind==="palette"?12:r.kind==="map"?10:8, step=width*256;
        j.push(`case ${r.id}: if(offset/4>=${r.count})break; return decode(D${r.id}[offset/1024],(offset%1024)/4*${width},${["palette","map","tiles4","tiles8","bitmap4","bitmap5"].indexOf(r.kind)});`);
        r.segments=[];for(let i=0;i<r.letters.length;i+=step)r.segments.push(r.letters.slice(i,i+step));
    }
    j.push("default:break;} throw new IllegalStateException(\"Rango gráfico inválido\");}",
      "private static int hex(String s,int p,int len){int v=0;for(int i=0;i<len;i++)v=v*16+Character.digit(s.charAt(p+i),16);return v;}",
      "private static int palette(int rgb){return ((rgb>>>19)&31)|((rgb>>>11)&31)<<5|((rgb>>>3)&31)<<10;}",
      "private static int map(String s,int p){return hex(s,p,3)|hex(s,p+3,1)<<10|hex(s,p+4,1)<<12;}",
      "private static int decode(String s,int p,int kind){if(kind==0)return palette(hex(s,p,6))|palette(hex(s,p+6,6))<<16; if(kind==1)return map(s,p)|map(s,p+5)<<16; if(kind==5)return hex(s,p,4)|hex(s,p+4,4)<<16; int v=0; for(int i=0;i<4;i++){int b=hex(s,p+2*i,2); if(kind==2)b=(b>>>4)|(b<<4)&255; v|=b<<(8*i);}return v;}");
    for(const r of active)j.push(`private static final String[] D${r.id}={${r.segments.map(v=>JSON.stringify(v)).join(",")}};`);
    j.push("}");fs.writeFileSync(path.join(dir,"NativeVideo.java"),j.join("\n"),{flag:"wx"});
    console.error(`[sin-cartucho] ${active.length} recursos de vídeo tipados`);
};
if(require.main===module){
    if(process.argv.length!==3)throw Error("Uso: node tools/video-lowering.js juego.gba");
    for(const entry of exports.loaders(fs.readFileSync(process.argv[2])))console.log(entry.toString(16));
}
