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
import java.util.Arrays;
final class DeltaOwnership {
    static final int[] KEYS={${keys.join(",")}},
        DELTAS={0xf8,0x20,0x45,0x1f,0xf3,0x43,0x19,0x81};
    static final int GUARD=0x9183b629;
    static void check(boolean ok,String label){if(!ok)throw new AssertionError(label);}
    static void scenario(int iid,boolean internal,int kind,boolean mirror) {
        final int id=0x16+iid%3,key=KEYS[iid],canonical=internal?0x03001000:0x02001000,
            from=canonical+(mirror?internal?5*0x8000:5*0x40000:0),
            dest=id==0x17?0x06001020:internal?0x02001080+(mirror?7*0x40000:0):
                0x03001080+(mirror?7*0x8000:0);
        final String label="SWI "+Integer.toHexString(id)+(iid>=3?" Thumb ":" ARM ")+
            (internal?"IWRAM ":"EWRAM ")+"mirror="+mirror+" kind="+kind;
        Game g=new Game(new byte[0]);
        g.ww(from,(DELTAS.length<<8)|(id==0x18?0x82:0x81));
        for(int i=0;i<DELTAS.length;i++)g.wb(from+4+i,DELTAS[i]);
        if(kind==1)g.installTypedRamBank(canonical+8,4,new int[]{0,4},new int[0],new int[0]);
        if(kind==2)g.installTypedRamBank(canonical+8,8,new int[]{4,8},new int[0],new int[0]);
        if(kind==3){
            g.R[0]=0x08000380;g.R[1]=canonical+8;g.R[2]=0x84000004;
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
            if(kind==3)g.requireTypedCrtCode(canonical+8,4);
            else g.requireStartupCode(canonical+(kind==1?8:12),4);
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
    static void refusedSpan(int iid,int kind) {
        final int key=KEYS[iid],id=0x16+iid%3;
        if(id==0x17&&kind>=3)return;
        final int from=kind==0?0x0217fffc:kind==1?0x0304fdfc:kind==2?0x0304fe00:0x02141100,
            to=id==0x17?0x06001020:kind==3?0x0223fffc:kind==4?0x0304fdfc:
                kind==5?0x0304fe00:0x03031020;
        Game g=new Game(new byte[0]);
        g.ww(from,0x800|(id==0x18?0x82:0x81));g.ww(from+4,0xc3b5189f);g.ww(from+8,0xbfe5620a);
        byte[] beforeE=g.ewram.clone(),beforeI=g.iwram.clone(),beforeV=g.vram.clone();
        final String label="SWI "+Integer.toHexString(id)+" key="+key+" span="+kind;
        final String trap=kind==2||kind==5?"búfer BIOS fuera de memoria de recursos":
            "cabecera o tamaño de filtro BIOS";
        g.R[0]=from;g.R[1]=to;g.R[2]=0x51ad;g.R[7]=0;g.R[15]=key&~1;
        g.CPSR=0xdf|((key&1)<<5);
        try {g.stepLogicFrame(128);throw new AssertionError(label+" accepted span");}
        catch(IllegalStateException ex){check(ex.getMessage().contains(trap),label+" "+ex.getMessage());}
        check(Arrays.equals(beforeE,g.ewram)&&Arrays.equals(beforeI,g.iwram)&&Arrays.equals(beforeV,g.vram),
            label+" modified guest memory");
        check(g.R[0]==from&&g.R[1]==to&&g.R[2]==0x51ad&&g.R[7]==0,label+" mutated pointers or continued");
    }
    static void refusedLockedDest(int iid, boolean mirror) {
        final int key=KEYS[iid],id=0x16+iid%3;
        if(id==0x17)return; // Only targets VRAM; cannot hit an IWRAM code lock.
        final int from=0x02001420,to=0x03001520+(mirror?9*0x8000:0),lock=0x03001524;
        Game g=new Game(new byte[0]);
        g.ww(from,0x800|(id==0x18?0x82:0x81));g.ww(from+4,0xc3b5189f);g.ww(from+8,0xbfe5620a);
        g.ww(to,GUARD);
        g.R[0]=0x08000380;g.R[1]=lock;g.R[2]=0x84000004;
        g.installTypedCrtForwarders(g.R[0],g.R[1],g.R[2],new int[]{KEYS[3]});
        byte[] before=g.iwram.clone();
        g.R[0]=from;g.R[1]=to;g.R[2]=0x51ad;g.R[7]=0;
        g.R[15]=key&~1;g.CPSR=0xdf|((key&1)<<5);
        try {g.stepLogicFrame(128);throw new AssertionError("accepted output crossing code lock");}
        catch(IllegalStateException ex){check(ex.getMessage().contains("reescritura de puente CRT traducido"),ex.getMessage());}
        check(Arrays.equals(before,g.iwram)&&g.R[0]==from&&g.R[1]==to&&g.R[2]==0x51ad&&g.R[7]==0,
            "locked output changed guest memory or registers");
        g.requireTypedCrtCode(lock,4);
    }
    public static void main(String[] argv) {
        check(Program.NO_CARTRIDGE,"detached output required");
        for(int i=0;i<KEYS.length;i++){
            for(boolean mirror:new boolean[]{false,true})for(boolean internal:new boolean[]{false,true})
                for(int kind=0;kind<(internal?4:3);kind++)scenario(i,internal,kind,mirror);
            for(int kind=0;kind<6;kind++)refusedSpan(i,kind);
            for(boolean mirror:new boolean[]{false,true})refusedLockedDest(i,mirror);
        }
        System.out.println("PASS 24 resident delta streams, 60 atomic opaque-input and 30 atomic invalid-span and 8 atomic destination-lock refusals");
    }
}
`;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-delta-source-ownership-"));
try{
    const cart=path.join(tmp,"guest.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),
        profile=path.join(tmp,"profile.json"),file=path.join(tmp,"DeltaOwnership.java");
    fs.writeFileSync(cart,rom);fs.writeFileSync(file,probe);
    fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"90","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"audit.json")]);
    fs.unlinkSync(cart);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),file]);
    console.log(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DeltaOwnership"]));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
