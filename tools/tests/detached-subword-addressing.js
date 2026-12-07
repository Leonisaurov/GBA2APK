"use strict";
// Physical byte-array reference: no decoder or Game memory helper is used
// for expected values. Catalog names specify the addressing and bus operation.
const fs=require("node:fs"), os=require("node:os"), path=require("node:path");
const {execFileSync}=require("node:child_process");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-subword-addr-"));
const root=path.resolve(__dirname,"../.."), ROM=0x08000000;
const java=process.env.JAVA||"java";
const input=[0x01,0xff,0x40,0x80,0x3c,0x97,0x53,0x76,0x91,0x00,0x7f,0xfa,0x08,0xfb,0xc3,0x63];
const catalog=[
 // name, destination/data register, base register, offset register, pre,
 // add, explicit writeback, kind, size, encoding
 ["arm LDRSH post add alias Rd/Rm",2,0,2,false,true,false,"signed",2,0xe09020f2],
 ["arm LDRSH pre subtract WB alias Rd/Rm",2,0,2,true,false,true,"signed",2,0xe13020f2],
 ["arm LDRSB pre add WB alias Rd/Rm",2,0,2,true,true,true,"signed",1,0xe1b020d2],
 ["arm LDRH post subtract alias Rd/Rm",2,0,2,false,false,false,"unsigned",2,0xe01020b2],
 ["arm STRH pre add WB alias Rd/Rn",0,0,3,true,true,true,"store",2,0xe1a000b3],
 ["arm STRH post subtract alias Rd/Rn",0,0,3,false,false,false,"store",2,0xe00000b3],
 ["arm EQ LDRSH post subtract",2,0,2,false,false,false,"signed",2,0x001020f2],
 ["arm EQ STRH pre add WB",0,0,3,true,true,true,"store",2,0x01a000b3],
 ["thumb LDRSH alias Rd/Rm",3,0,3,true,true,false,"signed",2,0x5ec3],
 ["thumb LDRSB alias Rd/Rn",0,0,3,true,true,false,"signed",1,0x56c0],
 ["thumb LDRH alias Rd/Rn",0,0,3,true,true,false,"unsigned",2,0x5ac0],
 ["thumb STRH alias Rd/Rn",0,0,3,true,true,false,"store",2,0x52c0],
];
function expected(row,window,base,offset,taken){
    const [name,rd,rn,rm,pre,add,wb,kind,len]=row;
    const r=[0xabcabcab,0x96a802ff,0x77665544,0x42381099];
    r[rn]=base;r[rm]=offset;
    const mem=input.slice();
    if(taken){
        const shifted=(base+(add?offset:-offset))>>>0;
        const ea=pre?shifted:base;
        const byte=ea-window;
        const physical=len===2?byte&~1:byte;
        if(kind==="store"){
            const src=r[rd];
            for(let j=0;j<len;j++)mem[physical+j]=src>>>(8*j)&255;
        }else if(kind==="signed"){
            const n=len===1||(byte&1)?1:2;
            const u=n===1?mem[byte]:mem[physical]+256*mem[physical+1];
            r[rd]=(u<2**(8*n-1)?u:u-2**(8*n))>>>0;
        }else{
            const u=mem[physical]+256*mem[physical+1];
            r[rd]=(byte&1)?((u>>>8)|(u<<24))>>>0:u;
        }
        if(wb||!pre)r[rn]=shifted;
    }
    const packed=Array.from({length:4},(_,i)=>mem.slice(i*4,i*4+4).reduce((a,b,j)=>a+b*256**j,0));
    return [...r,...packed];
}
try{
    const rom=Buffer.alloc(0x1000),seeds=[],vectors=[];
    rom.writeUInt32LE(0xea00006e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xeafffffe,0x1c0);
    for(const [slot,layout] of [[0,0x280],[1,0x680]])for(let i=0;i<catalog.length;i++){
        const row=catalog[i],name=row[0],thumb=name.startsWith("thumb");
        const at=layout+16*i+(thumb&&slot?2:0),key=ROM+at+Number(thumb),op=row[9];
        if(thumb){rom.writeUInt16LE(op,at);rom.writeUInt16LE(0xe7fe,at+2);}
        else{rom.writeUInt32LE(op>>>0,at);rom.writeUInt32LE(0xeafffffe,at+4);}
        seeds.push("0x"+key.toString(16));
        // Canonical physical window at the final 16 bytes of each bank,
        // observed through a successive higher mirror; post-index crosses it.
        for(const [canonical,mirror] of [[0x0203fff0,0x0207fff0],[0x03007ff0,0x0300fff0]])
           for(const displacement of [5,6,14,15])for(const delta of [1,4]){
            if(row[4]&&row[5]&&displacement+delta>=16)continue;
            if(row[4]&&!row[5]&&displacement<delta)continue;
            for(const taken of name.startsWith("arm EQ")?[false,true]:[true]){
                const mode=thumb?0x3f:0x1f,flags=mode+(taken?0xa0000000:0x90000000)
                    +(name.startsWith("arm EQ")&&taken?0x40000000:0);
                vectors.push([key,canonical,mirror+displacement,delta,row[3],flags,
                    ...expected(row,mirror,mirror+displacement,delta,taken)]);
            }
        }
    }
    const cart=path.join(tmp,"synthetic.gba"), profile=path.join(tmp,"profile.json"),
          gen=path.join(tmp,"generated"),classes=path.join(tmp,"classes"),cases=path.join(tmp,"cases.txt"),
          driver=path.join(tmp,"CheckSubwordAddressing.java");
    fs.writeFileSync(cart,rom);fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"256","--java-dir",gen,
        "--profile",profile,"--no-cartridge"],{cwd:tmp,stdio:"pipe"});
    fs.unlinkSync(cart);
    fs.writeFileSync(cases,vectors.map(r=>r.map(x=>x.toString(16)).join(" ")).join("\n"));
    fs.writeFileSync(driver,`
package com.gba2apk.game;
import java.nio.file.*;
final class CheckSubwordAddressing {
    public static void main(String[] args) throws Exception {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("not detached");
        Game g=new Game(new byte[0]); int count=0;
        for(String line:Files.readAllLines(Paths.get(args[0]))) {
            String[] words=line.split(" "); int[] v=new int[words.length];
            for(int i=0;i<v.length;i++) v[i]=Integer.parseUnsignedInt(words[i],16);
            int base=v[1];
            g.ww(base,0x8040ff01);g.ww(base+4,0x7653973c);
            g.ww(base+8,0xfa7f0091);g.ww(base+12,0x63c3fb08);
            g.R[0]=v[2];g.R[1]=0x96a802ff;g.R[2]=0x77665544;g.R[3]=0x42381099;
            g.R[v[4]]=v[3];g.CPSR=v[5];
            if(Program.run(g,v[0])==0||g.CPSR!=v[5])
                throw new AssertionError("missing block or flags changed "+line);
            for(int i=0;i<4;i++) if(g.R[i]!=v[6+i]||g.rw(base+4*i)!=v[10+i])
                throw new AssertionError("register/bus mismatch r"+i+" case "+line+
                    " observed "+Integer.toHexString(g.R[i])+" "+Integer.toHexString(g.rw(base+4*i)));
            count++;
        }
        System.out.println("PASS "+count+" detached pre/post-index, alias, predicate and subword WRAM mirror vectors");
    }
}`);
    const src=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
    execFileSync(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),driver],{stdio:"inherit"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CheckSubwordAddressing",cases],{cwd:tmp,stdio:"inherit"});
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
