"use strict";
// Original ARM/Thumb SWIs use a resident stream whose last word can be
// materialized RAM, translated-but-unreadable code, or an untyped RAM lane.
// This is the translator’s source-provenance contract, not a BIOS hardware claim.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
function run(cmd,args){
    const flags=cmd===java?["-XX:-UsePerfData",...args]:args;
    const r=spawnSync(cmd,flags,{cwd:root,timeout:45000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout.trim();
}
const src=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
const rom=Buffer.alloc(0x400,255), keys=[];
rom[0xb2]=0x96;
rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
for(const thumb of [false,true])for(const id of [0x16,0x17,0x18]){
    const offset=0x100+(thumb?0x100:0)+(id-0x16)*0x40;
    keys.push(0x08000000+offset+Number(thumb));
    if(thumb){
        [0xdf00|id,0x2779,0xdf03,0xe7fe].forEach((x,i)=>rom.writeUInt16LE(x,offset+i*2));
    }else{
        [0xef000000|(id<<16),0xe3a07079,0xef030000,0xeafffffe].forEach((x,i)=>rom.writeUInt32LE(x>>>0,offset+i*4));
    }
}
const probe=`
package com.gba2apk.game;
final class DeltaOwnership {
    static final int[] KEYS={${keys.join(",")}},
        DELTAS={0xf8,0x20,0x45,0x1f,0xf3,0x43,0x19,0x81};
    static final int GUARD=0x9183b629;
    static void check(boolean ok,String label){if(!ok)throw new AssertionError(label);}
    static void scenario(int iid,boolean internal,int kind) {
        final int id=0x16+iid%3,key=KEYS[iid],from=internal?0x03001000:0x02001000,
            dest=id==0x17?0x06001020:internal?0x02001080:0x03001080;
        final String label="SWI "+Integer.toHexString(id)+(iid>=3?" Thumb ":" ARM ")+
            (internal?"IWRAM ":"EWRAM ")+"kind="+kind;
        Game g=new Game(new byte[0]);
        g.ww(from,(DELTAS.length<<8)|(id==0x18?0x82:0x81));
        for(int i=0;i<DELTAS.length;i++)g.wb(from+4+i,DELTAS[i]);
        if(kind==1)g.installTypedRamBank(from+8,4,new int[]{0,4},new int[0],new int[0]);
        if(kind==2)g.installTypedRamBank(from+8,8,new int[]{4,8},new int[0],new int[0]);
        if(kind==3){
            g.R[0]=0x08000380;g.R[1]=from+8;g.R[2]=0x84000004;
            g.installTypedCrtForwarders(g.R[0],g.R[1],g.R[2],new int[]{KEYS[3]});
        }
        for(int i=-4;i<=8;i+=4)g.ww(dest+i,GUARD);
        g.R[0]=from;g.R[1]=dest;g.R[2]=0x51ad;g.R[7]=0;g.R[15]=key&~1;
        g.CPSR=0xdf|((key&1)<<5);
        try {
            g.stepLogicFrame(128);
            check(kind==0,label+" incorrectly admitted opaque input");
        }catch(IllegalStateException ex){
            if(kind==0)throw ex;
            String trap=kind==3?"lectura de opcode CRT traducido":"dato "+(internal?"IWRAM":"EWRAM")+" no convertido";
            check(ex.getMessage().contains(trap),label+" original ownership denial");
        }
        check(g.rw(dest-4)==GUARD&&g.rw(dest+8)==GUARD,label+" crossing canary");
        check(g.R[2]==0x51ad,label+" unrelated register");
        if(kind!=0){
            check(g.rw(dest)==GUARD&&g.rw(dest+4)==GUARD,label+" exposed prefix before refusing source");
            check(g.R[0]==from&&g.R[1]==dest&&g.R[7]==0,label+" mutated pointers or ran continuation");
            if(kind==3)g.requireTypedCrtCode(from+8,4);
            else g.requireStartupCode(from+(kind==1?8:12),4);
        }else{
            int sum=0;
            for(int i=0;i<DELTAS.length;i+=(id==0x18?2:1)){
                int v=id==0x18?DELTAS[i]+(DELTAS[i+1]<<8):DELTAS[i];
                sum=(sum+v)&(id==0x18?65535:255);
                check((id==0x18?g.rh(dest+i):g.rb(dest+i))==sum,label+" wrong delta result");
            }
            check(g.R[0]==from+12&&g.R[1]==dest+8&&g.R[7]==0x79,label+" positive continuation");
        }
    }
    public static void main(String[] argv) {
        check(Program.NO_CARTRIDGE,"detached output required");
        for(int i=0;i<KEYS.length;i++)for(boolean internal:new boolean[]{false,true})
            for(int kind=0;kind<(internal?4:3);kind++)scenario(i,internal,kind);
        System.out.println("PASS 12 resident delta streams and 30 atomic opaque-input refusals");
    }
}
`;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-delta-source-ownership-"));
try{
    const cart=path.join(tmp,"guest.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),
        profile=path.join(tmp,"profile.json"),file=path.join(tmp,"DeltaOwnership.java");
    fs.writeFileSync(cart,rom);fs.writeFileSync(file,probe);
    fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"90","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
    fs.unlinkSync(cart);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
    console.log(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DeltaOwnership"]));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
