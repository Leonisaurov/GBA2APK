"use strict";
const candidateOffsets=require("./halfword-candidates");
const fs=require("node:fs"),path=require("node:path");
const findPcmLoaders=require("./find-pcm-loaders");
const MAX_AUTO_DESCRIPTORS=64, MAX_AUTO_SAMPLES=32*1024*1024;
const hex=n=>"0x"+(n>>>0).toString(16), BASE=0x08000000;

// Derive an initial descriptor from an exact Thumb outgoing call. The
// complete callee shape is already verified by findPcmLoaders. Only project
// its typed metadata and WAV; never expose the ROM range on the guest bus.
exports.discover=function(rom){
    const loaders=new Map(findPcmLoaders(rom).map(loader=>[loader.entry&~1,loader.channel]));
    if(!loaders.size)return "";
    const tags=new Set(), h=p=>rom.readUInt16LE(p), w=p=>rom.readUInt32LE(p);
    const mapped=(p,n)=>p>=0xc0&&p+n<=rom.length;
    const overlap=([a,n],[b,m])=>a<b+m&&b<a+n;
    const literal=p=>((p+4)&~3)+4*(h(p)&255);
    let samples=0;
    for(const call of candidateOffsets(rom,0xffff,0xf800,0xc6,rom.length-1)){
        const start=call-6;
        if (!mapped(start,8)||h(call-2)!==0x469e||(h(start)&0xff00)!==0x4800||
            (h(start+2)&0xff00)!==0x4b00)continue;
        const descriptorSlot=literal(start),targetSlot=literal(start+2);
        const code=[start,8],pools=[[descriptorSlot,4],[targetSlot,4]];
        if(descriptorSlot===targetSlot||pools.some(([p,n])=>!mapped(p,n)||overlap([p,n],code)))continue;
        const target=w(targetSlot);
        const channel=loaders.get(target);
        if(channel===undefined)continue;
        const reserved=[code,...pools,[target-BASE,60]], seen=new Set(),rows=[];
        let current=w(descriptorSlot);
        while(current!==0&&!seen.has(current)&&rows.length<32){
            const off=current-BASE;
            if((off&3)||!mapped(off,16))break;
            const freq=rom.readInt32LE(off),count=w(off+4),src=w(off+8)-BASE,next=w(off+12);
            const header=[off,16],payload=[src,count];
            if(freq>=0||freq< -65535||count===0||(count&3)||(src&3)||!mapped(src,count)||
                overlap(header,payload)||reserved.some(r=>overlap(r,header)||overlap(r,payload)))break;
            rows.push({off,count});seen.add(current);reserved.push(header,payload);current=next;
        }
        if(!rows.length||current!==0&&!seen.has(current))continue;
        for(const {off,count} of rows){
            const key=channel+" "+off.toString(16).padStart(8,"0");
            if(tags.has(key))continue;
            // Refuse the whole automatic plan rather than emit an incomplete
            // plan dependent on candidate order. Mirror Factory's sample cap.
            if(tags.size>=MAX_AUTO_DESCRIPTORS||samples+count>MAX_AUTO_SAMPLES)return "";
            tags.add(key);samples+=count;
        }
    }
    return Array.from(tags).sort().join("\n");
};

exports.prepare=function(rom,observations){
    const records=[], sites=new Map(), seen=new Set();
    const loaders=findPcmLoaders(rom);
    const literal=(p,ins)=>{const target=((p+4)&~3)+(ins&255)*4;return target+4<=rom.length?rom.readUInt32LE(target):null;};
    for(const row of observations.trim().split(/\r?\n/)){
        if(!/^[01] [0-9a-f]{8}$/.test(row))throw Error("Observación PCM inválida");
        const channel=Number(row[0]), off=parseInt(row.slice(2),16);
        const reload=off+12<=rom.length?rom.readInt32LE(off):0;
        if(off<0xc0||(off&3)||reload>=0||reload<-65535||!loaders.some(x=>x.channel===channel)||seen.has(row))
            throw Error("Descriptor PCM no verificable: "+row);
        const count=rom.readUInt32LE(off+4), src=rom.readUInt32LE(off+8), start=src-BASE;
        if(off+16>rom.length)throw Error("Enlace PCM ausente");
        const next=rom.readUInt32LE(off+12);
        if((src&3)||start<0xc0||count===0||start+count>rom.length)throw Error("Rango PCM inválido: "+row);
        seen.add(row);records.push({channel,descriptor:BASE+off,reload,count,src,start,next});
    }
    for(const {entry,channel,counters} of loaders){
        if(!records.some(x=>x.channel===channel))continue;
        const base=entry&~1;
        for(const [delta,field] of [[18,2],[26,1],[38,0]])
            sites.set(base+delta,`R[1] = NativePcm.field(g,${channel},R[3],${field});`);
        const countOffset=channel?8:0, activeOffset=channel?12:4;
        sites.set(base+50,`R[2] = R[0] == ${hex(counters.address)} ? ${hex(counters.count)} : g.rw(R[0]+${countOffset});`);
        sites.set(base+54,`R[2] = R[0] == ${hex(counters.address)} ? ${hex(counters.active)} : g.rw(R[0]+${activeOffset});`);
        // IRQ: conservar la cuenta y el destino de encadenamiento. Solo
        // permite esta lectura tipada en el manejador probado por sus opcodes
        // y por sus referencias a los mismos contadores, timer y cargador.
        const sig=[0xb500,0xb402,0x4800,channel?0x6882:0x6802,0x6811,0x3101,0x6011,
            channel?0x68c2:0x6842,0x6812,0x6852,0x4291,0xd313,0x4800,0x2100,0x8141,
            0x4800,0x2100,channel?0x80c1:0x8041,0x4900,channel?0x68c8:0x6848,0x6800,0x68c0,
            0x2200,channel?0x688b:0x680b,0x601a,channel?0x68cb:0x684b,0x601a,0x2800,
            0xd002,0x4b00,0x469e,0xf800];
        const args=[counters.address,0x040000bc+12*channel,0x04000100,counters.address,base];
        for(const off of candidateOffsets(rom,0xffff,0xb500,0xc0,rom.length-sig.length*2+1)){
            if(rom.readUInt32LE(off)!==0xb402b500)continue;
            let arg=0;
            if(!sig.every((v,i)=>{
                const p=off+2*i, ins=rom.readUInt16LE(p);
                return (v&0xf800)===0x4800?(ins&0xff00)===v&&literal(p,ins)===args[arg++]:ins===v;
            }))continue;
            const irq=BASE+off;
            for(const [n,rd,rn,index] of [[3,2,0,0],[7,2,0,1],[19,0,1,1],[23,3,1,0],[25,3,1,1]]){
                const mem=index?counters.active:counters.count,delta=index?activeOffset:countOffset;
                sites.set(irq+n*2,`R[${rd}] = R[${rn}] == ${hex(counters.address)} ? ${hex(mem)} : g.rw(R[${rn}]+${delta});`);
            }
            sites.set(irq+18,`R[2] = NativePcm.field(g,${channel},R[2],1);`);
            sites.set(irq+42,`R[0] = NativePcm.field(g,${channel},R[0],3);`);
        }
    }
    return {sites,records};
};

exports.emit=function(dir,rom,records){
    const src=["package com.gba2apk.game;","final class NativePcm {",
        "static int field(Game g,int channel,int descriptor,int field){"]; 
    for(const {channel,descriptor,reload,count,src:address,start,next} of records){
        const rate=Math.floor(16777216/-reload);
        const id=descriptor.toString(16).padStart(8,"0")+"-"+channel, file="pcm-"+id+".wav";
        if(typeof rom.writePcmWav==="function")rom.writePcmWav(file,start,count,rate);
        else {
            const wav=Buffer.alloc(44+count*2);
            wav.write("RIFF",0);wav.writeUInt32LE(wav.length-8,4);wav.write("WAVEfmt ",8);
            wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
            wav.writeUInt32LE(rate,24);wav.writeUInt32LE(2*rate,28);
            wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
            wav.write("data",36);wav.writeUInt32LE(count*2,40);
            for(let i=0;i<count;i++)wav.writeInt16LE(rom.readInt8(start+i)*128,44+2*i);
            fs.writeFileSync(path.join(dir,file),wav,{flag:"wx"});
        }
        src.push(`if(channel==${channel}&&descriptor==${hex(descriptor)}){`,
            `if(field==0)return ${reload};if(field==1)return ${count};if(field==3)return ${hex(next)};`,
            `g.selectPcm(channel,${hex(address)},${count},${rate},"/pcm-${id}.wav"); return ${hex(address)};}`);
    }
    src.push('if(descriptor>=0 && descriptor<0x08000000)return g.rw(descriptor+4*field); g.unsupported("descriptor PCM no traducido: 0x"+Integer.toHexString(descriptor));return 0;}}');
    fs.writeFileSync(path.join(dir,"NativePcm.java"),src.join("\n"),{flag:"wx"});
};
