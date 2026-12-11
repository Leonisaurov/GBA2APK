"use strict";
// Real translated ARM/Thumb BIOS reset SWIs invalidating previously installed fragmented WRAM code.
// Locked compiler-owned veneers aren't physical BIOS/mGBA memory states.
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
const sources=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
const services=[0,1], fixture=Buffer.alloc(0x580,255);
fixture[0xb2]=0x96;fixture.writeUInt32LE(0xea00002e,0);
fixture.writeUInt32LE(0xef030000,0xc0);fixture.writeUInt32LE(0xeafffffe,0xc4);
const seeds=[];
for(const [i,service] of services.entries()){
    const a=0x170+0x40*i,t=0x306+0x66*i;
    [0xef000000|(service<<16),0xeaffffff,0xef030000,0xeafffffe]
        .forEach((w,j)=>fixture.writeUInt32LE(w>>>0,a+4*j));
    [0xdf00|service,0xe7ff,0xdf03,0xe7fe].forEach((w,j)=>fixture.writeUInt16LE(w,t+2*j));
    seeds.push(0x08000000+a,0x08000001+t);
}
const probe=`
package com.gba2apk.game;
import java.security.MessageDigest;
final class ResetFragmentedCode {
    static final int[] TARGETS={${seeds.join(",")}};
    static final int E=0x02000000,I=0x03000000;
    static final String ID="0000000000000000000000000000000000000000000000000000000000000000";
    static void check(boolean fine,String why){if(!fine)throw new AssertionError(why);}
    static final class Boundary extends RuntimeException {}
    static String sha(int half)throws Exception{
        byte[] hash=MessageDigest.getInstance("SHA-256").digest(new byte[]{(byte)half,(byte)(half>>>8)});
        StringBuilder out=new StringBuilder();
        for(byte b:hash)out.append(String.format("%02x",b&255));
        return out.toString();
    }
    static void certify(Game g,FragmentedThumbCode code,int address,int i,int value){
        int source=0x02003c00+2*i,site=0x08000480+4*i;
        FragmentedThumbCode.Ticket ticket=code.begin(site,3,source,address,0x8000,1,true);
        check(ticket!=null,"synthetic DMA receipt did not start");
        // Test adapter supplies the two store observations and the same
        // actual bytes. The reset under test is real recompiled ARM/Thumb.
        byte[] bytes=(address>>>24)==2?g.ewram:g.iwram;
        int index=address&((address>>>24)==2?0x3ffff:0x7fff);
        bytes[index]=(byte)value;bytes[index+1]=(byte)(value>>>8);
        code.invalidate(address,1,ticket);code.invalidate(address+1,1,ticket);
        check(code.beat(ticket,source,address,value)&&code.finish(ticket,source+2,address+2,0,
            value|(value<<16),true,true),"synthetic DMA receipt did not complete");
    }
    static void test(int base,boolean thumb,int service,int mask)throws Exception{
        int[] half={0x2091,0x4770};
        FragmentedThumbCode.Signature[] signatures=new FragmentedThumbCode.Signature[2];
        for(int i=0;i<2;i++)signatures[i]=new FragmentedThumbCode.Signature(0x08000480+4*i,
            0x02003c00+2*i,base+2*i,1,half[i]|(half[i]<<16),sha(half[i]));
        Game g=new Game(new byte[0]);
        FragmentedThumbCode code=new FragmentedThumbCode(ID,base,4,base,new int[]{base,2,base+2,2},signatures);
        g.installExperimentalFragmentedThumbCode(code);
        for(int i=0;i<2;i++){certify(g,code,base+2*i,i,half[i]);check(code.check(ID,base+2*i,2),"not installed");}
        int key=TARGETS[service*2+(thumb?1:0)];
        g.CPSR=0xdf|(thumb?32:0);g.R[0]=mask;g.R[15]=key&~1;
        boolean[] seen={false};
        g.blockObserver=pc->{
            if(pc==key||seen[0])return;
            seen[0]=true;
            // Frame exit clears every receipt, so observe a new block in
            // this same frame rather than mistaking cleanup for the fix.
            verify(g,code,base,thumb,service,mask,half);
            // Stop before attempting the destination. This gate isolates
            // reset memory/provenance, not SoftReset return-to-entry flow.
            throw new Boundary();
        };
        try {g.stepLogicFrame(128);}
        catch(Boundary expected) {check(seen[0],"sentinel outside block observation");}
        check(seen[0],"reset did not reach a second block in its live frame");
    }
    static void verify(Game g,FragmentedThumbCode code,int base,boolean thumb,int service,int mask,int[] half){
        for(int i=0;i<2;i++){
            int addr=base+2*i;
            boolean ext=(addr>>>24)==2;
            boolean clears=service==0?!ext&&(addr&0x7fff)>=0x7e00:
                ext?(mask&1)!=0:(mask&2)!=0&&(addr&0x7fff)<0x7e00;
            String why=(thumb?"Thumb":"ARM")+" SWI="+service+" mask="+mask+" addr="+Integer.toHexString(addr);
            check(g.rh(addr)==(clears?0:half[i]),why+" physical reset extent");
            check(code.check(ID,addr,2)==!clears,why+" stale or overly broad receipt");
        }
    }
    public static void main(String[] args)throws Exception{
        check(Program.NO_CARTRIDGE,"must be detached");
        for(boolean thumb:new boolean[]{false,true})for(int base:new int[]{E+0x16c0,I+0x2380,I+0x7dfe,I+0x7e40}){
            test(base,thumb,0,0);
            for(int mask:new int[]{0,1,2,3,4})test(base,thumb,1,mask);
        }
        System.out.println("PASS 48 ARM/Thumb BIOS resets preserve or revoke exact fragmented WRAM lanes");
    }
}
`;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-fragmented-reset-"));
try{
    const cart=path.join(tmp,"guest.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),
        profile=path.join(tmp,"profile.json"),file=path.join(tmp,"ResetFragmentedCode.java");
    fs.writeFileSync(cart,fixture);fs.writeFileSync(file,probe);
    fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"160","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
    fs.unlinkSync(cart);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),file]);
    console.log(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.ResetFragmentedCode"]));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
