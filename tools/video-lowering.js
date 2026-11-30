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
function classify(dest,len,mode,cfg){
    if(dest>=0x05000000&&dest+len<=0x05000400)return "palette";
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
exports.prepare=function(rom,observations){
    const entries=new Set(exports.loaders(rom)),sites=new Map(),records=new Map(), conflicted=new Set();
    for(const row of observations.trim().split(/\r?\n/)){
        if(!/^(?:[\da-f]{8} ){3}(?:[\da-f]{4} ){4}[\da-f]{4}(?: [\da-f]{8})?$/.test(row))throw Error("Observación de vídeo inválida: "+row);
        const fields=row.split(" ").map(n=>parseInt(n,16));
        const entry=fields[0],src=fields[1],dest=fields[2],mode=fields[3],cfg=fields.slice(4),off=src-base;
        const staged=cfg.length===5?cfg.pop():0;
        if(!entries.has(entry)||off<0xc0||(off&3)||(dest&3)||off+4>rom.length||rom.readUInt16LE(off)!==0)continue;
        const count=rom.readUInt16LE(off+2), len=count*4;
        if(!count||off+4+len>rom.length)continue;
        const actual=staged && dest>=0x03000000 && dest+len<=0x03008000
            ? classify(staged,len,mode,cfg) : null;
        const kind=staged ? actual==="map"?"map":null : classify(dest,len,mode,cfg), key=src+":"+dest;
        if(!kind||(records.has(key)&&records.get(key).kind!==kind))conflicted.add(key);
        if(kind&&!conflicted.has(key))records.set(key,{src,dest,off,count,kind});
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
        for(const p of candidateOffsets(rom,0xffff,0x0080,0xc0,rom.length-37)
            .concat(candidateOffsets(rom,0xff00,0x4c00,0xc0,rom.length-37))){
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
    for(const p of maps.size?candidateOffsets(rom,0xfe00,0x5800,0xc4,rom.length-1):[]){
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
        "private static int asset(int src,int dest){"]; 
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
            }else{
                for(let k=0;k<4;k++){
                    const b=rom.readUInt8(start+i+k);
                    words.push(r.kind==="tiles8"?b.toString(16).padStart(2,"0"):(b&15).toString(16)+(b>>>4).toString(16));
                }
            }
        }
        r.id=emitted++;
        j.push(`if(src==${hex(r.src)}&&dest==${hex(r.dest)})return ${r.id};`);
        r.letters=words.join("");
    }
    const active=records.filter(r=>r.id!==undefined);
    j.push("return -1;}",
        "static int header(Game g,int src,int dest,int offset){ int id=asset(src,dest); if(id<0)return g.ldrh(src+offset); if(offset==0)return 0; switch(id){");
    for(const r of active)j.push(`case ${r.id}:return ${r.count};`);
    j.push("default:throw new AssertionError();}}",
        "static int word(Game g,int src,int dest,int offset){int id=asset(src-4,dest); if(id<0)return g.rw(src+offset); if(offset<0||(offset&3)!=0)throw new IllegalStateException(\"Offset gráfico inválido\"); switch(id){");
    for(const r of active){
        const width=r.kind==="palette"?12:r.kind==="map"?10:8, step=width*256;
        j.push(`case ${r.id}: if(offset/4>=${r.count})break; return decode(D${r.id}[offset/1024],(offset%1024)/4*${width},${["palette","map","tiles4","tiles8"].indexOf(r.kind)});`);
        r.segments=[];for(let i=0;i<r.letters.length;i+=step)r.segments.push(r.letters.slice(i,i+step));
    }
    j.push("default:break;} throw new IllegalStateException(\"Rango gráfico inválido\");}",
      "private static int hex(String s,int p,int len){int v=0;for(int i=0;i<len;i++)v=v*16+Character.digit(s.charAt(p+i),16);return v;}",
      "private static int palette(int rgb){return ((rgb>>>19)&31)|((rgb>>>11)&31)<<5|((rgb>>>3)&31)<<10;}",
      "private static int map(String s,int p){return hex(s,p,3)|hex(s,p+3,1)<<10|hex(s,p+4,1)<<12;}",
      "private static int decode(String s,int p,int kind){if(kind==0)return palette(hex(s,p,6))|palette(hex(s,p+6,6))<<16; if(kind==1)return map(s,p)|map(s,p+5)<<16; int v=0; for(int i=0;i<4;i++){int b=hex(s,p+2*i,2); if(kind==2)b=(b>>>4)|(b<<4)&255; v|=b<<(8*i);}return v;}");
    for(const r of active)j.push(`private static final String[] D${r.id}={${r.segments.map(v=>JSON.stringify(v)).join(",")}};`);
    j.push("}");fs.writeFileSync(path.join(dir,"NativeVideo.java"),j.join("\n"),{flag:"wx"});
    console.error(`[sin-cartucho] ${active.length} recursos de vídeo tipados`);
};
if(require.main===module){
    if(process.argv.length!==3)throw Error("Uso: node tools/video-lowering.js juego.gba");
    for(const entry of exports.loaders(fs.readFileSync(process.argv[2])))console.log(entry.toString(16));
}
