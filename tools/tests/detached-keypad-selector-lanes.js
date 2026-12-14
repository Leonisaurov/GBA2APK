"use strict";
// Compare host-input/translated-MMIO ordering with an independent
// selected-key model, and optionally a pinned stock mGBA history trace.
// No frame-level reassertion or STOP timing claim.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-keypad-selector-"));
const stock=process.argv[2]&&path.resolve(process.argv[2]);
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
function run(bin,args,check=true){
    const r=spawnSync(bin,args,{cwd:tmp,encoding:"utf8",timeout:90000});
    if(r.error)throw r.error;
    if(check)assert.equal(r.status,0,r.stdout+r.stderr);
    return r;
}
const sources=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
const K=0x132,F=0x202, P=0x130, history=[];
const reset=()=>history.push([5,0,0]), host=h=>history.push([0,0,h]);
const put=(w,a,v)=>history.push([w,a,v]), ack=()=>put(2,F,0x1000);
for(const h of [1,2,0x100,0x200]){
    reset();host(h|4);put(2,K,0xc000|h);ack();
    put(2,K,0xc004|h);ack();put(2,K,0xc000|h);ack(); // add/retract a held selector
    host(h|4);host(h);ack();host(0);host(h);
    reset();host(h);put(2,K,0x4000|h);ack();host(h);ack(); // repeated OR callback
    put(2,K,0xc000|h);ack();host(h);host(0);host(h);
    reset();put(4,P,(0xc000|h)<<16);host(h);ack();
    put(1,K+1,0x80|(h>>>8));host(0);host(h);
    put(1,K+1,0xc0|(h>>>8));ack();host(h);
}
reset();put(2,K,0xc000);ack();host(0);host(2);ack();host(2);
function fixture(thumb){
    const rom=Buffer.alloc(0x400,255), keys=[], base=thumb?0x242:0x13c,
        step=thumb?4:8, rd=thumb?4:2, rn=thumb?5:3;
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    const ops=thumb?[0x7000,0x8000,0x6000,0x7800,0x8800,0x6800]:
        [0xe5c00000,0xe1c000b0,0xe5800000,0xe5d00000,0xe1d000b0,0xe5900000];
    ops.forEach((op,i)=>{
        const p=base+i*step;
        if(thumb){rom.writeUInt16LE(op|(rn<<3)|rd,p);rom.writeUInt16LE(0x4770,p+2);}
        else{rom.writeUInt32LE((op|(rn<<16)|(rd<<12))>>>0,p);rom.writeUInt32LE(0xe12fff1e,p+4);}
        keys.push(0x08000000+p+Number(thumb));
    });
    const d=fs.mkdtempSync(path.join(tmp,"fixture-")),romFile=path.join(d,"fixture.gba"),
        profile=path.join(d,"profile.json"),gen=path.join(d,"gen"),cls=path.join(d,"cls"),probe=path.join(d,"KeypadSelector.java");
    fs.writeFileSync(romFile,rom);fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    run(process.execPath,[path.join(root,"tools/recompiler.js"),romFile,"96","--java-dir",gen,"--profile",profile,"--no-cartridge","--audit",path.join(d,"audit.json")]);
    const vectors=path.join(d,"history");
    fs.writeFileSync(vectors,history.map(([w,a,v])=>[w,a.toString(16),v.toString(16)].join(" ")).join("\n")+"\n");
    const native=stock&&run(stock,[romFile,Number(thumb).toString(),vectors]).stdout.trim().split("\n");
    fs.unlinkSync(romFile);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.lang.reflect.Method;
final class KeypadSelector {
    static final int IO=0x04000000,INPUT=IO+0x130,SELECT=IO+0x132,IF=IO+0x202;
    static final int RD=${rd}, RN=${rn};
    static final boolean THUMB=${thumb};
    static final int[] KEY={${keys.join(",")}};
    static int checks,cases;
    static String mutant="";
    static Method advance;
    static final class KeyModel {
        int selector,held,previousMatch=-1,events=8; // independent pending Timer 0 event
        boolean qualifies(){
            if((selector&0x4000)==0)return false;
            int possible=0,down=0;
            for(int k=0;k<10;k++)if((selector&(1<<k))!=0){
                possible++;
                if((held&(1<<k))!=0)down++;
            }
            return (selector&0x8000)==0?down!=0:down==possible;
        }
        void poll(){
            if((selector&0x4000)==0)return;
            if(!qualifies()){previousMatch=-1;return;}
            if((selector&0x8000)==0||held!=previousMatch)events|=0x1000;
            previousMatch=held;
        }
        void host(int mask){held=mask&0x3ff;poll();}
        void select(int mask){
            int previous=selector;selector=mask&0xc3ff;
            if(previousMatch>=0){
                for(int k=0;k<10;k++)if((previous&(1<<k))==0&&(selector&(1<<k))!=0)
                    previousMatch&=~(1<<k);
            }
            poll();
        }
        void guest(int w,int a,int v){
            if(a==SELECT&&w==2){select(v);return;}
            if(a==INPUT&&w==4){select(v>>>16);return;}
            if(a==SELECT&&w==1){select((selector&0xff00)|(v&255));return;}
            if(a==SELECT+1&&w==1){select((selector&255)|((v&255)<<8));return;}
            if(a==IF+1&&w==1){events&=~((v&255)<<8);return;}
            if(a==IF&&w==1){events&=~(v&255);return;}
            if(a==IF&&w==2){events&=~(v&65535);return;}
            if(a==INPUT)return;
            throw new AssertionError("unmodeled test operation");
        }
    }
    static void eq(int a,int b,String where){
        checks++;
        if(a!=b)throw new AssertionError(where+" actual="+Integer.toHexString(a)+" expected="+Integer.toHexString(b));
    }
    static int guest(Game g,boolean read,int w,int a,int v){
        int k=KEY[(read?3:0)+(w==1?0:w==2?1:2)];
        g.CPSR=0x1f|(THUMB?32:0);g.R[15]=k&~1;g.R[14]=0x080000c0;g.R[RD]=v;g.R[RN]=a;
        if(Program.run(g,k)==0)throw new AssertionError("missing translated keypad MMIO");
        eq(g.R[15],0x080000c0,"guest return");
        return g.R[RD];
    }
    static void trace(String path)throws Exception{
        Game g=null;
        for(String line:java.nio.file.Files.readAllLines(java.nio.file.Paths.get(path))){
            String[] s=line.split(" ");int w=Integer.parseInt(s[0]),a=Integer.parseInt(s[1],16),v=Integer.parseInt(s[2],16);
            if(w==5)g=new Game(new byte[0]);
            else if(w==0)g.keys(v);
            else guest(g,false,w,IO+a,v);
            System.out.printf("%04x %04x %04x%n",g.rh(INPUT),g.rh(SELECT),g.rh(IF));
        }
    }
    static void put(Game g,KeyModel m,int w,int a,int v){guest(g,false,w,a,v);m.guest(w,a,v);}
    static void host(Game g,KeyModel m,int h){g.keys(h);m.host(h);}
    static int get(Game g,int w,int a){return guest(g,true,w,a,0);}
    static void snap(Game g,KeyModel m,String tag){
        int lo=m.held^1023;
        eq(get(g,1,INPUT),lo&255,tag+" input low");
        eq(get(g,1,INPUT+1),lo>>>8,tag+" input high");
        eq(get(g,4,INPUT),(m.selector<<16)|lo,tag+" paired KEYINPUT/KEYCNT");
        eq(get(g,2,SELECT),m.selector,tag+" KEYCNT");
        eq(get(g,2,IF),m.events,tag+" IF");
    }
    static Game fresh()throws Exception {
        Game g=new Game(new byte[0]);
        guest(g,false,4,IO+0x100,0x00c0ffff);advance.invoke(g,1);
        guest(g,false,2,IO+0x102,0);eq(get(g,2,IF),8,"unrelated Timer 0 pending");
        return g;
    }
    static void mixedSelectors(int low,int high,int order)throws Exception {
        Game g=fresh();KeyModel m=new KeyModel();
        final int selected=(1<<low)|(1<<high), future=1<<(17-high);
        put(g,m,4,INPUT,(0xc000|selected)<<16);host(g,m,(1<<high)|0x10000);
        snap(g,m,"initial selector does not match");
        if(order==0){
            if(mutant.equals("atomic"))guest(g,false,2,SELECT,0xc000|future);
            else guest(g,false,1,SELECT,0);
            m.guest(1,SELECT,0);
            snap(g,m,"intermediate match");
            put(g,m,1,SELECT+1,0xfc|(future>>>8));
        }else if(order==1){
            put(g,m,1,SELECT+1,0xfc|(future>>>8));snap(g,m,"high lane updated first");
            put(g,m,1,SELECT,0);
        }else put(g,m,2,SELECT,0xfc00|future);
        snap(g,m,"final selector does not match");
        if(mutant.equals("ack"))guest(g,false,2,IF,0xffff);
        put(g,m,1,IF+1,0x10);snap(g,m,"selective keypad ACK");
        host(g,m,future);snap(g,m,"fresh match");
        put(g,m,1,IF,8);snap(g,m,"selective timer ACK");
        cases++;
    }
    static void reassert(int high,boolean all,boolean interrupt)throws Exception {
        Game g=fresh();KeyModel m=new KeyModel();
        int h=1<<high,cfg=(all?0x8000:0)|(interrupt?0x4000:0)|h;
        host(g,m,h);
        put(g,m,2,INPUT,0xffff);snap(g,m,"KEYINPUT is read-only");
        put(g,m,4,INPUT,(cfg<<16)|0xbeef);snap(g,m,"enable while held");
        put(g,m,1,IF+1,0x10);snap(g,m,"ack while held");
        // Reserved bits differ in the write, but not in the effective selector.
        put(g,m,1,SELECT+1,(cfg>>>8)|0x3c);snap(g,m,"same selector OR/AND rewrite");
        put(g,m,2,IF,0x1000);
        host(g,m,h);snap(g,m,"same held mask repeats only OR");
        host(g,m,0);host(g,m,h|1);snap(g,m,"new selected edge with unselected key");
        cases++;
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached output required");
        advance=Game.class.getDeclaredMethod("advance",int.class);advance.setAccessible(true);
        if(args.length==2){trace(args[1]);return;}
        if(args.length>0){mutant=args[0];mixedSelectors(0,8,0);return;}
        for(int h=8;h<10;h++){
            for(int k=0;k<8;k++)for(int order=0;order<3;order++)mixedSelectors(k,h,order);
            for(boolean and:new boolean[]{false,true})for(boolean en:new boolean[]{false,true})reassert(h,and,en);
        }
        System.out.println("PASS "+cases+" keypad selector cases, "+checks+" observations, Thumb="+THUMB);
    }
}
`);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",cls,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    const cmd=["-cp",cls,"com.gba2apk.game.KeypadSelector"];
    if(stock){
        const out=run(java,[...cmd,"trace",vectors]).stdout.trim().split("\n");
        assert.equal(out.length,native.length);
        for(const [i,row] of native.entries())
            assert.equal(out[i],row,`stock history row ${i} [${history[i]}], Thumb=${thumb}`);
        console.log(`PASS ${out.length} stock keypad history transitions, Thumb=${thumb}`);
    }
    console.log(run(java,cmd).stdout.trim());
    for(const [name,label] of [["atomic","intermediate match"],["ack","selective keypad ACK IF"]]){
        const r=run(java,[...cmd,name],false);
        assert(r.status!==0&&r.stderr.includes(label),"oracle missed "+name+"\n"+r.stderr);
    }
}
try{
    fixture(false);fixture(true);
    console.log("PASS atomic-selector replacement and over-wide ACK negative controls");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
