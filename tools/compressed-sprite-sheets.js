"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates"),
    {decodeLz77}=require("./bios-visual-lowering");
const ROM=0x08000000,HEADER=0xc0,EWRAM=0x02000000,END=0x02040000,hex=n=>"0x"+(n>>>0).toString(16);
const overlaps=(x,n,y,m)=>x<y+m&&y<x+n;
function prepare(rom){
    const plans=[],reads=new Map(),swis=new Map(),assets=new Map(),loaders=new Map(),pairedCounts=new Map(),pairedLayouts=new Map(),
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const good=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!good(HEADER,64))return {plans,reads,swis,assets,pairedCounts};
    const shape=(p,a)=>!(p&1)&&good(p,2*a.length)&&a.every((n,i)=>{
        const mask=(n&0xf800)===0x4800?0xff00:n===0xf000||n===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===n;
    });
    const bl=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    const lit=p=>{
        const place=((p+4)&~3)+4*(h(p)&255);
        return good(place,4)?{place,value:w(place)}:null;
    };
    for(const p of find(rom,0xffff,0xb530,HEADER,rom.length-47)){
        const allocation=[0xb530,0xb082,0x1c04,0x6820,0x6800,0x0a00,0xf000,0xf800,0x1c05,0x2d00];
        if(shape(p,allocation)&&shape(p+20,[0xd011,0x6820,0x1c29,0xf000,0xf800,
            0x9500,0x88e1,0x0409,0x88a0,0x4308,0x9001,0x4668,0xf000,0xf800,0x1c28,0xf000,0xf800])){
            const swi=bl(p+26);
            if(shape(swi,[0xdf11,0x4770])&&good(bl(p+12),2)&&good(bl(p+44),2)&&good(bl(p+50),2)){
                loaders.set(p,{start:p,after:p+30,swi,scratch:0,rows:new Map(),allocated:true});continue;
            }
        }
        // Compressed palettes use an 8-byte descriptor too, but its
        // second word is a tag. Allocation takes the length from LZ77.
        if(shape(p,[0xb530,0xb082,0x1c04,0x6820,0x6800,0x0a00,0xf000,0xf800,0x1c05,0x2d00,
            0xd014,0x6820,0x1c29,0xf000,0xf800,0x9500,0x88a2,0x4900,0x9801,0x4008,0x4310,
            0x9001,0x4668,0xf000,0xf800])){
            const alloc=bl(p+12),swi=bl(p+26),apply=bl(p+46),mask=lit(p+34);
            if(good(alloc,2)&&good(apply,2)&&shape(swi,[0xdf11,0x4770])&&mask?.value===0xffff0000){
                loaders.set(p,{start:p,after:p+30,swi,scratch:0,rows:new Map(),palette:true});continue;
            }
        }
        // A split loader accepts a descriptor plus a caller-provided work
        // buffer and tag. Its other branch uses a different table; scope
        // this plan to the exact descriptor read and the decompression
        // call in the first branch.
        if(shape(p,[0xb530,0x1c03,0x1c0c,0x1c15])&&
            shape(p+14,[0xdd07])&&shape(p+32,[0x6818,0x1c21,0xf000,0xf800,0x1c20,0x1c29,0xf000,0xf800])){
            const swi=bl(p+36);
            if(shape(swi,[0xdf11,0x4770])&&good(bl(p+44),2))
                loaders.set(p,{start:p,after:p+40,swi,scratch:0,rows:new Map(),split:true});
        }
        if(!shape(p,[0xb530,0xb082,0x1c04]))continue;
        const fixed=shape(p+6,[0x6820,0x4d00,0x1c29,0xf000,0xf800]),
            dynamic=shape(p+6,[0x1c0d,0x6820,0xf000,0xf800]);
        if(!fixed&&!dynamic)continue;
        const after=p+(fixed?16:14),copy=after-4;
        if(!shape(after,[0x9500,0x88e1,0x0409,0x88a0,0x4308,0x9001,0x4668,0xf000,0xf800]))continue;
        const swi=bl(copy);
        if(!shape(swi,[0xdf11,0x4770])||!good(bl(after+14),2))continue;
        const scratch=fixed?lit(p+8):null;
        if(fixed&&(!scratch||scratch.value<EWRAM||scratch.value>END-32||(scratch.value&3)))continue;
        loaders.set(p,{start:p,after,swi,scratch:scratch?scratch.value:0,rows:new Map()});
    }
    if(!loaders.size)return {plans,reads,swis,assets,pairedCounts};
    const paired=new Map(),tagReaders=[];
    for(const f of find(rom,0xffff,0xb530,HEADER,rom.length-44)){
        if(!shape(f,[0xb530,0x0600,0x4900,0x0d45,0x186c,0x88e0,0xf000,0xf800,0x0400,0x4900,
            0x4288,0xd106,0x1c20,0xf000,0xf800,0x4800,0x1828,0xf000,0xf800,0xbc30,0xbc01,0x4700]))continue;
        const sheets=loaders.get(bl(f+26)),palettes=loaders.get(bl(f+34)),a=lit(f+4),b=lit(f+30),sentinel=lit(f+18);
        if(!sheets?.allocated||!palettes?.palette||!a||!b||sentinel?.value!==0xffff0000||!good(bl(f+12),2))continue;
        const count=(b.value-a.value)/8,s=a.value-ROM,p=b.value-ROM;
        if(!Number.isInteger(count)||count<2||count>32||
            !good(s,16*count)||(s&3)||overlaps(s,16*count,f,44)||
            [a,b,sentinel].some(r=>overlaps(s,16*count,r.place,4))||
            overlaps(s,16*count,sheets.start,54)||overlaps(s,16*count,palettes.start,50))continue;
        let valid=true;
        for(let i=0;i<count;i++){
            const tag=h(s+i*8+6),bytes=h(s+i*8+4),obj=w(s+i*8),pal=w(p+i*8);
            if(tag!==h(p+i*8+4)||h(p+i*8+6)||tag===65535||
                bytes<32||bytes>32768||(bytes&31)||obj<ROM||pal<ROM){valid=false;break;}
            const d=decodeLz77(rom,obj),v=decodeLz77(rom,pal);
            if(!d||!v||d.size!==bytes||v.size!==32||v.data.some((x,i)=>(i&1)&&(x&128))||
                overlaps(s,16*count,obj-ROM,d.end-(obj-ROM))||
                overlaps(s,16*count,pal-ROM,v.end-(pal-ROM))||
                [sheets.swi,palettes.swi].some(swi=>
                    overlaps(swi,4,obj-ROM,d.end-(obj-ROM))||
                    overlaps(swi,4,pal-ROM,v.end-(pal-ROM)))){valid=false;break;}
        }
        if(!valid)continue;
        pairedCounts.set(f,count);
        pairedLayouts.set(a.value,{base:a.value,count,tiles:sheets.rows,palettes:palettes.rows,paletteBase:b.value});
        paired.set(f+26,{ref:a,count});paired.set(f+34,{ref:b,count});
        tagReaders.push({f,sheets,palettes,first:a.value,palette:b.value,count});
        if(paired.size>=32)break;
    }
    let totalBytes=0;
    for(const p of find(rom,0xf800,0xf000,HEADER+6,rom.length-11)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const loader=loaders.get(bl(p));
        if(!loader)continue;
        let ref=null,count=0,tagArg=null;
        if(paired.has(p))({ref,count}=paired.get(p));
        else if(loader.split){
            if(shape(p-14,[0x4c00,0x2000,0xf000,0xf800,0x1c01,0x1c20])&&
                (h(p-2)&0xff00)===0x2200&&good(bl(p-10),2)){
                ref=lit(p-14);count=1;tagArg=h(p-2)&255;
            }
        }else if((h(p-2)&0xff00)===0x4800){ref=lit(p-2);count=1;}
        else if(shape(p-6,[0x2500,0x4c00,0x1c20,0xf000,0xf800,0x3408,0x3501])&&
            (h(p+8)&0xff00)===0x2d00&&h(p+10)===0xd9f8){ref=lit(p-4);count=1+(h(p+8)&255);}
        else if(shape(p-4,[0x4c00,0x1c20,0xf000,0xf800,0x1c20,0x3008,0xf000,0xf800,
            0x3410,0x1c20,0xf000,0xf800])&&bl(p+8)===loader.start&&bl(p+16)===loader.start){
            // One validated loader, three adjacent descriptors: the caller
            // keeps the catalog base in r4, which the loader preserves.
            ref=lit(p-4);count=3;
        }
        if(!ref||count>32)continue;
        const base=ref.value-ROM,end=base+count*8;
        const loaderBytes=loader.allocated?54:loader.palette?50:loader.split?48:46;
        if((base&3)||!good(base,count*8)||overlaps(base,count*8,p-(loader.split?14:6),loader.split?18:24)||
            overlaps(base,count*8,ref.place,4)||overlaps(base,count*8,loader.start,loaderBytes))continue;
        const proposed=[];
        for(let at=base;at<end;at+=8){
            const data=w(at),bytes=loader.palette?32:h(at+4),tag=h(at+(loader.palette?4:6));
            if(bytes<32||bytes>32768||(bytes&31)||tag===65535||
                // A fixed EWRAM destination must fit every row in this
                // caller's list; dynamic destinations keep the runtime guard.
                (loader.scratch!==0&&loader.scratch>END-bytes)||
                tagArg!==null&&tag!==tagArg||loader.palette&&h(at+6)!==0||(data&3)||!good(data-ROM,6))break;
            const image=decodeLz77(rom,data);
            // The consumed LZ stream must not embed the loader's actual
            // SWI/return instructions or the caller's descriptor literal.
            if(!image||image.size!==bytes||overlaps(base,count*8,data-ROM,image.end-(data-ROM))||
                overlaps(loader.start,loaderBytes,data-ROM,image.end-(data-ROM))||
                overlaps(loader.swi,4,data-ROM,image.end-(data-ROM))||
                overlaps(ref.place,4,data-ROM,image.end-(data-ROM))||
                loader.palette&&image.data.some((v,i)=>(i&1)&&(v&128)))break;
            proposed.push({ptr:ROM+at,data,bytes,tag,image});
        }
        if(proposed.length!==count)continue;
        for(const entry of proposed){
            if(!assets.has(entry.data)){
                totalBytes+=entry.bytes;
                if(totalBytes>0x120000||assets.size>=256)return {plans:[],reads:new Map(),swis:new Map(),assets:new Map()};
                assets.set(entry.data,{image:entry.image,index:assets.size});
            }
            loader.rows.set(entry.ptr,entry);
        }
    }
    for(const p of loaders.values())if(p.rows.size){
        const index=plans.push(p)-1,addr=ROM+p.swi;
        const fields=p.palette?[[p.start+6,0,0],[p.start+22,0,0],[p.start+32,2,6]]:
            p.allocated?[[p.start+6,0,0],[p.start+22,0,0],[p.start+32,1,6],[p.start+36,0,4]]:
            p.split?[[p.start+32,0,0]]:[[p.start+(p.scratch?6:8),0,0],[p.after+2,1,6],[p.after+6,0,4]];
        for(const [q,r,off] of fields)
            reads.set(ROM+q,`R[${r}]=NativeCompressedSpriteSheets.field${index}(g,R[${p.split?3:4}],${off});`);
        if(p.palette||p.allocated)reads.set(ROM+p.start+8,`R[0]=NativeCompressedSpriteSheets.header${index}(g,R[4],R[0]);`);
        for(const r of tagReaders)if(r.sheets===p&&Array.from({length:r.count},(_,j)=>
            p.rows.has(r.first+8*j)&&r.palettes.rows.has(r.palette+8*j)).every(Boolean))
            reads.set(ROM+r.f+10,`R[0]=NativeCompressedSpriteSheets.field${index}(g,R[4],6);`);
        if(!swis.has(addr))swis.set(addr,[]);
        swis.get(addr).push(index);
        if(plans.length>=16)break;
    }
    return {plans,reads,swis,assets,pairedCounts,pairedLayouts};
}
// A frame copies a sheet and a palette descriptor into separate stack
// records, then passes the exact complete records to their loaders.
function stackDescriptorPairs(rom){
    const out=[],h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const call=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if((h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    for(const p of find(rom,0xffff,0xb08b,HEADER+2,rom.length-68)){
        const f=p-2;
        if(!eq(f,[0xb510,0xb08b,null,0x6841,0x6800,0x9007,0x9108,null,0x6841,0x6800,0x9009,0x910a,
            null,0xab06,0x2000,0x466a,null,null,0x466a,0xa807,0x88c1,0x8011,0xac09,0x88a1,0x8051,
            null,0x9102,null,null,0x1c20,null,null,0x4668]))continue;
        const first=lit(f+4,0),second=lit(f+14,0),setup=call(f+32),sheet=call(f+54),palette=call(f+60);
        if(!first||!second||!fit(setup,2)||!fit(sheet,16)||!fit(palette,16)||sheet===palette||
            !eq(sheet,[0xb570,0x1c05,0x88a8,0x0940])||!eq(palette,[0xb530,0x1c05,0x88a8])||
            (first.value&3)||second.value!==first.value+8)continue;
        const a=first.value-ROM,b=second.value-ROM;
        if(!fit(a,16)||overlaps(a,16,f,66)||[first.at,second.at].some(q=>overlaps(a,16,q,4)))continue;
        const pixels=w(a),colors=w(b),bytes=h(a+4),tag=h(a+6),paletteTag=h(b+4);
        if((pixels&3)||(colors&1)||bytes<32||bytes>4096||(bytes&31)||tag!==paletteTag||tag===65535||h(b+6)||
            !fit(pixels-ROM,bytes)||!fit(colors-ROM,32)||
            [pixels-ROM,colors-ROM].some((q,i)=>{
                const len=i?32:bytes;
                return [[a,16],[f,66],[first.at,4],[second.at,4],[sheet,68],[palette,76]].some(([x,n])=>overlaps(q,len,x,n));
            })||overlaps(pixels-ROM,bytes,colors-ROM,32)||
            Array.from({length:16},(_,i)=>h(colors-ROM+2*i)).some(v=>v&0x8000))continue;
        const anim=lit(f+50,1),creator=call(f+72),localAnim=fit(f+64,12)&&anim&&anim.value===first.value-4&&
            fit(anim.value-ROM,4)&&(h(f+66)&0xff00)===0x2100&&(h(f+68)&0xff00)===0x2200&&
            (h(f+70)&0xff00)===0x2300&&fit(creator,2);
        out.push({sheet,palette,desc:first.value,paletteDesc:second.value,pixels,colors,bytes,tag,
            sheetRead:ROM+f+8,paletteRead:ROM+f+18,
            ...(localAnim?{animation:anim.value,creator}:{})});
        if(out.length>16)return [];
    }
    return out;
}

function prepareRaw(rom,stackPairs=stackDescriptorPairs(rom)){
    const sites=new Map(),rawPlans=[],h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const good=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,a)=>!(p&1)&&good(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=p=>{
        const q=((p+4)&~3)+4*(h(p)&255);
        return good(q,4)?w(q):null;
    };
    const bl=p=>good(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const loaders=new Map(),check=(p,r)=>(h(p)&0xff00)===(0x4800|(r<<8));
    if(!good(HEADER,68))return {sites,rawPlans};
    for(const p of find(rom,0xffff,0x88a8,HEADER+4,rom.length-64)){
        const f=p-4;
        if(!shape(f,[0xb570,0x1c05,0x88a8,0x0940])||
            !shape(f+12,[0x0404,0x1426,0x2e00,0xdb13,0x88e8,0x0c24,0x88aa,0x0952,0x1c21])||
            !shape(f+34,[0x6828,0x0171])||!check(f+38,2)||lit(f+38)!==0x06010000||
            !shape(f+40,[0x1889,0x88aa,0x0852])||!shape(bl(f+46),[0xdf0b,0x4770])||
            !shape(f+50,[0x1c20,0xe003])||!shape(f+60,[0x2000,0xbc70,0xbc02,0x4708])||
            !good(bl(f+8),2)||!good(bl(f+30),2))continue;
        loaders.set(f,new Map());
    }
    if(!loaders.size)return {sites,rawPlans};
    const lists=new Map(),enabled=new Map();
    for(const q of find(rom,0xffff,0x6828,HEADER+6,rom.length-36)){
        const f=q-6,loader=bl(f+16);
        if(!loaders.has(loader)||!shape(f,[0xb530,0x1c05,0x2400,0x6828,0x2800,0xd00b,0x00e0,0x1828])||
            !shape(f+20,[0x1c60,0x0600,0x0e04,0x00e0,0x1940,0x6800,0x2800,0xd1f3,0xbc30,0xbc01,0x4700]))continue;
        lists.set(f,loader);
    }
    const encodeArt=(start,bytes)=>{
        const chunks=[];
        for(let j=0;j<bytes;j+=1024){
            let pixels="";
            for(let k=j;k<Math.min(bytes,j+1024);k++){
                const packed=rom.readUInt8(start+k);
                pixels+=(packed&15).toString(16)+(packed>>>4).toString(16);
            }
            chunks.push(pixels);
        }
        return chunks;
    };
    if(lists.size)for(const p of find(rom,0xf800,0xf000,HEADER+2,rom.length-5)){
        const list=bl(p),loader=lists.get(list);
        if(loader===undefined||!check(p-2,0))continue;
        const base=lit(p-2)-ROM,rows=loaders.get(loader),limit=64-rows.size;
        if((base&3)||limit<3||!good(base,24))continue;
        const entries=[],tags=new Set();let sent=-1,total=0;
        for(let i=0;i<limit&&good(base+8*i,8);i++){
            const q=base+8*i,data=w(q),bytes=h(q+4),tag=h(q+6),start=data-ROM;
            if(!data&&!bytes&&!tag){sent=q;break;}
            if((data&3)||bytes<32||bytes>0x8000||(bytes&31)||tag===65535||tags.has(tag)||
                !good(start,bytes)||overlaps(start,bytes,p-2,6)||overlaps(start,bytes,list,42)||
                overlaps(start,bytes,loader,68)||(total+=bytes)>0x10000)break;
            tags.add(tag);entries.push({desc:ROM+q,data,bytes,tag,chunks:encodeArt(start,bytes)});
        }
        const ref=((p+2)&~3)+4*(h(p-2)&255);
        if(sent<0||entries.length<2||overlaps(base,sent+8-base,p-2,6)||
            overlaps(base,sent+8-base,list,42)||overlaps(base,sent+8-base,loader,68)||
            overlaps(base,sent+8-base,ref,4)||
            entries.some(e=>overlaps(e.data-ROM,e.bytes,base,sent+8-base)||overlaps(e.data-ROM,e.bytes,ref,4)))continue;
        for(const e of entries)rows.set(e.desc,e);
        rows.set(ROM+sent,{desc:ROM+sent,data:0,bytes:0,tag:0,chunks:[]});
        enabled.set(list,loader);
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+10,rom.length-5)){
        const rows=loaders.get(bl(p));
        if(!rows||!shape(p-10,[0x2101,0x4008,0x00c0])||!check(p-4,1)||!shape(p-2,[0x1840]))continue;
        const base=lit(p-4)-ROM;
        if(base&3||!good(base,24)||w(base+16)!==0||w(base+20)!==0||rows.size>=63)continue;
        const entries=[];
        for(let i=0;i<2;i++){
            const q=base+8*i,data=w(q),bytes=h(q+4),tag=h(q+6),start=data-ROM;
            if((data&3)||bytes<32||bytes>1024||(bytes&31)||tag===65535||!good(start,bytes)||
                overlaps(start,bytes,base,24)||overlaps(start,bytes,p-10,14))break;
            entries.push({desc:ROM+q,data,bytes,tag,chunks:encodeArt(start,bytes)});
        }
        if(entries.length===2&&entries[0].tag===entries[1].tag&&entries[0].bytes===entries[1].bytes)
            for(const e of entries)rows.set(e.desc,e);
    }
    const acceptedStackPairs=[];
    for(const row of stackPairs){
        const owned=loaders.get(row.sheet);if(!owned)continue;
        const {desc,pixels,bytes,tag}=row;
        const prior=owned.get(desc);
        if(prior&&(prior.data!==pixels||prior.bytes!==bytes||prior.tag!==tag))continue;
        owned.set(desc,{desc,data:pixels,bytes,tag,chunks:encodeArt(pixels-ROM,bytes),stackOffset:44});
        for(const [site,address,source] of [[row.sheetRead,desc,pixels],[row.paletteRead,row.paletteDesc,row.colors]])
            sites.set(site,{replace:'R[0]=R[0]=='+hex(address)+'?g.readProvedCartWord(R[0],'+hex(source)+'):g.rw(R[0]);'});
        acceptedStackPairs.push(row);
    }
    for(const [f,rows] of loaders)if(rows.size&&rawPlans.length<8){
        const i=rawPlans.push(rows)-1;
        for(const [off,r,field] of [[4,0,4],[20,0,6],[24,2,4],[34,0,0],[42,2,4]])
            sites.set(ROM+f+off,{replace:`R[${r}]=NativeCompressedSpriteSheets.raw${i}(g,R[5],${field});`});
        sites.set(ROM+f+46,{before:`NativeCompressedSpriteSheets.copyRaw${i}(g,${hex(ROM+f+51)});`});
        for(const [list,loader] of enabled)if(loader===f){
            sites.set(ROM+list+6,{replace:`R[0]=NativeCompressedSpriteSheets.raw${i}(g,R[5],0);`});
            sites.set(ROM+list+30,{replace:`R[0]=NativeCompressedSpriteSheets.raw${i}(g,R[0],0);`});
        }
    }
    return {sites,rawPlans,stackPairs:acceptedStackPairs};
}
function emit(dir,prepared){
    const lines=["package com.gba2apk.game;","final class NativeCompressedSpriteSheets {"];
    for(const a of prepared.assets.values()){
        lines.push(`    private static final String[] DATA${a.index}=data${a.index}();`,
            `    private static String[] data${a.index}(){return new String[]{`);
        for(let off=0;off<a.image.data.length;off+=512){
            let hexes="";
            for(let i=off;i<Math.min(off+512,a.image.data.length);i++)hexes+=("0"+a.image.data[i].toString(16)).slice(-2);
            lines.push(JSON.stringify(hexes)+",");
        }
        lines.push("    };}");
    }
    for(const [i,p] of prepared.plans.entries()){
        if(p.palette||p.allocated){
            lines.push(`    static int header${i}(Game g,int pointer,int source){switch(pointer){`);
            for(const r of p.rows.values())lines.push(`        case ${hex(r.ptr)}:if(source==${hex(r.data)})return ${(r.bytes<<8)|16};break;`);
            lines.push("        }return g.rw(source);","    }");
        }
        lines.push(`    static int field${i}(Game g,int pointer,int offset){`,"        switch(pointer){");
        for(const r of p.rows.values())lines.push(
            `            case ${hex(r.ptr)}:return offset==0?${hex(r.data)}:offset==4?${r.bytes}:offset==6?${r.tag}:g.ldrh(pointer+offset);`);
        lines.push("        } return offset==0?g.rw(pointer):g.ldrh(pointer+offset);","    }",
            `    static boolean unpack${i}(Game g){`,
            "        int[] r=g.R;int d=r[1];",
            `        if(r[14]!=${hex(ROM+p.after+1)}||d!=r[${p.split?4:5}]||d<0x02000000||(d&3)!=0${p.scratch?`||d!=${hex(p.scratch)}`:""})return false;`,
            `        switch(r[${p.split?3:4}]){`);
        for(const r of p.rows.values()){
            const a=prepared.assets.get(r.data);
            lines.push(`            case ${hex(r.ptr)}:if(r[0]!=${hex(r.data)}||d>${hex(END-r.bytes)}${p.split?`||r[5]!=${r.tag}`:""})return false;`,
                `                g.installBiosDecoded(${hex(r.data)},d,0,${hex(ROM+a.image.end)},d+${r.bytes},d+${r.bytes},false,false,true,DATA${a.index});`,
                "                return true;");
        }
        lines.push("        } return false;","    }");
    }
    for(const [i,rows] of (prepared.raw?.rawPlans??[]).entries()){
        lines.push(`    static int raw${i}(Game g,int p,int field){switch(p){`);
        for(const r of rows.values())
            lines.push(`        case ${hex(r.desc)}:return field==0?${hex(r.data)}:field==4?${r.bytes}:${r.tag};`);
        lines.push("        }return field==0?g.rw(p):g.ldrh(p+field);","    }");
        lines.push(`    static void copyRaw${i}(Game g,int link){int[] r=g.R;`);
        for(const r of rows.values())if(r.stackOffset!==undefined){
            lines.push(`        if(r[5]==r[13]+${r.stackOffset}&&r[0]==${hex(r.data)}&&r[2]==${r.bytes/2}&&`,
                `            ((r[5]>=0x02000000&&r[5]<=0x0203fff8)||(r[5]>=0x03000000&&r[5]<=0x03007ff8))&&(r[5]&3)==0&&`,
                `            r[1]>=0x06010000&&r[1]<=${hex(0x06018000-r.bytes)}&&(r[1]&31)==0&&g.rw(r[5])==r[0]&&`,
                `            g.rh(r[5]+4)==${r.bytes}&&g.rh(r[5]+6)==${r.tag}){`,
                `            g.beginIndexedTileCopy(r[0],link,${r.bytes},new String[]{${r.chunks.map(s=>JSON.stringify(s)).join(",")}});return;}`);
        }
        lines.push("        switch(r[5]){");
        for(const r of rows.values()){
            lines.push(`        case ${hex(r.desc)}:if(r[0]==${hex(r.data)}&&r[2]==${r.bytes/2}&&r[1]>=0x06010000&&r[1]<=${hex(0x06018000-r.bytes)}&&(r[1]&31)==0)`,
                `            g.beginIndexedTileCopy(r[0],link,${r.bytes},new String[]{${r.chunks.map(s=>JSON.stringify(s)).join(",")}});return;`);
        }
        lines.push("        }","    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeCompressedSpriteSheets.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,prepareRaw,stackDescriptorPairs,emit};
