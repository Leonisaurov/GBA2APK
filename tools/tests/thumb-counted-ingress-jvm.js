"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {inspectTrace}=require("../thumb-counted-ingress-trace");
const {sourcePlan}=require("../thumb-counted-copy-source");
const project=path.resolve(__dirname,"../.."), B=0x08000000;
function fixture(second,width){
    const rom=Buffer.alloc(0x1000), p=second?0x232:0x1a8, pool=second?0x2b0:0x208;
    const src=second?0x524:0x484, dst=second?0x020021c0:0x030019a0;
    const [s,d,n,t]=second?[7,4,6,2]:[0,1,2,3];
    const h=(at,v)=>rom.writeUInt16LE(v,at), w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    const lit=(at,slot,r)=>0x4800+(r<<8)+((slot-((at+4)&~3))>>2);
    h(p,lit(p,pool,second?d:s));h(p+2,lit(p+2,pool+4,second?s:d));
    w(pool,second?dst:B+src);w(pool+4,second?B+src:dst);
    const load={1:0x7800,2:0x8800,4:0x6800}[width];
    [0x2000+(n<<8)+8/width,load+(s<<3)+t,load-0x800+(d<<3)+t,
      0x3000+((second?d:s)<<8)+width,0x3000+((second?s:d)<<8)+width,
      0x3801+(n<<8),0xd1f9,0x4770].forEach((v,i)=>h(p+4+2*i,v));
    [second?0x2035:0x201a,0x3009,0x4048,0x4770].forEach((v,i)=>h(src+2*i,v));
    w(0,0xea00002e);rom[0xb2]=0x96;
    const landing=second?0x904:0xcc,tag=second?1:0,reg=second?3:9;
    if(second){
        w(0xc0,0xe59f7000);w(0xc4,0xe12fff17);w(0xc8,B+0x901);
        const delta=p-0x904;
        h(0x900,0xf000+((delta>>12)&2047));h(0x902,0xf800+((delta>>1)&2047));
        h(landing,lit(landing,landing+8,reg));h(landing+2,0x4700+8*reg);w(landing+8,dst+1);
    }else{
        [0xe59f7010,0xe1a0e00f,0xe12fff17,0xe59f900c,0xe12fff19].forEach((v,i)=>w(0xc0+4*i,v));
        w(0xd8,B+p+1);w(0xe0,dst+1);
    }
    return {rom,p,src,dst,s,t,width,landing,tag,reg};
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-ingress-jvm-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const files=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
function observed(f){
    const dir=fs.mkdtempSync(path.join(tmp,"fixture-")),cart=path.join(dir,"fixture.gba"),classes=path.join(dir,"classes");
    fs.writeFileSync(cart,f.rom);
    execFileSync(process.execPath,[path.join(project,"tools/recompiler.js"),cart,"128","--java-dir",dir,
        "--profile",path.join(project,"tools/profile-empty.json"),"--no-cartridge","--cart-fetch-timing"],{cwd:dir,stdio:"pipe"});
    fs.unlinkSync(cart);
    const {width,s,t,p,src,dst,landing,tag,reg}=f,entry=B+p+1,site=entry+6;
    const typed=sourcePlan(f.rom,entry,{claims:[{owner:"fixture",type:"immutable-copy-source",
        start:B+src,bytes:8}],protectedRanges:[]});
    assert.equal(typed.status,"guarded-source-plan");
    const original={1:`R[${t}] = (int)g.rb((R[${s}] + 0));`,2:`R[${t}] = g.ldrh((R[${s}] + 0));`,
        4:`R[${t}] = g.rw(R[${s}] + 0);`}[width];
    // Emit standard Java with fetch-site markers, then substitute markers
    // with test hooks rather than advancing the GBA timing model here.
    // The only opcode-body change is the guarded source materialization
    // for the explicitly owned synthetic bytes.
    let reads=0,stores=0;
    for(const shard of files(dir).filter(x=>/JavaBlock\d+\.java$/.test(x))){
        let pc;
        const out=fs.readFileSync(shard,"utf8").split("\n").flatMap(line=>{
            const at=/^\s*g\.fetchTick\((0x[0-9a-f]+),[24]\);$/i.exec(line);
            if(at){
                pc=Number(at[1]);
                return `    Trace.before(g,${pc});`;
            }
            if(pc===site-1&&line.includes(original)){
                const body=typed.lower(original,site);assert.notEqual(body,original);
                reads++;return line.replace(original,body);
            }
            // Observe the actual operands at the emitted bus call; do not simulate its effect.
            return line.replace(/\bg\.(wb|wh|ww)\(/g,(_,method)=>{
                if(pc===entry+7)stores++;
                return `Trace.store${{wb:1,wh:2,ww:4}[method]}(g,`;
            });
        });
        fs.writeFileSync(shard,out.join("\n"));
    }
    assert.ok(reads>0&&stores>0,"compiler emitted no producer access to instrument "+[reads,stores,dir,entry.toString(16)]);
    const dest=dst+(tag?0x40000:0x8000);
    fs.writeFileSync(path.join(dir,"Trace.java"),`
package com.gba2apk.game;
import java.util.*;
final class Trace {
    static final int ENTRY=${entry}, DEST=${dst}, MIRROR=${dest}, LAUNCH=${B+landing+tag};
    static final int JUMP=LAUNCH+${tag?2:4};
    static final List<Event> events=new ArrayList<>();
    static boolean interfered;
    static class Event {
        int key,link,value;
        List<String> writes=new ArrayList<>();
        Event(Game g,int key){this.key=key;link=g.R[14];value=g.R[${reg}];}
        void add(String actor,int raw,int w,int data) {
            long mask=w==4?0xffffffffL:(1L<<(w*8))-1;
            writes.add("{\\"actor\\":\\""+actor+"\\",\\"address\\":"+Integer.toUnsignedLong(raw)+
                ",\\"width\\":"+w+",\\"value\\":"+(data&mask)+"}");
        }
        String json(int seq,int next,int loaded){
            return "{\\"seq\\":"+seq+",\\"key\\":"+key+",\\"next\\":"+next+",\\"link\\":"+link+
                ",\\"loaded\\":"+loaded+",\\"target\\":"+value+
                ",\\"writes\\":["+String.join(",",writes)+"]}";
        }
    }
    static void before(Game g,int pc) {
        int key=pc+((g.CPSR>>>5)&1);
        if(events.isEmpty()&&key!=ENTRY)return;
        Event now=new Event(g,key);events.add(now);
        if(interfered&&key==LAUNCH){
            int data=g.rb(DEST+7);
            g.wb(MIRROR+7,data);
            now.add("other",MIRROR+7,1,data);
        }
    }
    static void observedStore(int address,int width,int value){
        if(events.isEmpty())throw new AssertionError("store outside trace");
        events.get(events.size()-1).add("cpu",address,width,value);
    }
    static void store1(Game g,int a,int v){g.wb(a,v);observedStore(a,1,v);}
    static void store2(Game g,int a,int v){g.wh(a,v);observedStore(a,2,v);}
    static void store4(Game g,int a,int v){g.ww(a,v);observedStore(a,4,v);}
    static int key(Game g){return g.R[15]+((g.CPSR>>>5)&1);}
    public static void main(String[] args){
        interfered=args.length>0;
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge present");
        // An isolated direct dispatcher, with no DMA/timer ticks, IRQ scheduler,
        // or emulation fetching guest code. Each emitted method executes once.
        for(int n=0;key(g)!=DEST+1;n++){
            if(n>=100||Program.run(g,key(g))==0)throw new AssertionError("unexpected dispatch");
        }
        if(Program.run(g,key(g))!=0)throw new AssertionError("receipt admitted RAM execution");
        for(int i=0;i<events.size();i++){
            Event e=events.get(i),next=i+1<events.size()?events.get(i+1):null;
            int loaded=e.key==LAUNCH&&next!=null&&next.key==JUMP?next.value:0;
            System.out.println(e.json(i,next==null?key(g):next.key,loaded));
        }
        int savedSp=g.R[13];g.R[13]=DEST;
        try{
            for(int i=0;i<8;i+=4){
                if(!g.copyStackWordAvailable(i))throw new AssertionError("unmaterialized byte lane");
                System.out.println(Integer.toUnsignedLong(g.copyStackWord(i)));
            }
        }finally{g.R[13]=savedSp;}
    }
}
`);
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...files(dir),...files(path.join(project,"java/src/com/gba2apk/game"))],
        {stdio:"pipe"});
    const claims={romClaims:[{start:B+src,bytes:8,kind:"copy-code-owner"}],ramClaims:[]};
    for(const negative of [false,true]){
        const lines=execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Trace",
            ...(negative?["interfere"]:[])],{encoding:"utf8",cwd:dir}).trim().split("\n");
        const words=lines.splice(-2).map(Number),events=lines.map(JSON.parse);
        assert.deepEqual(words,[f.rom.readUInt32LE(src),f.rom.readUInt32LE(src+4)]);
        const result=inspectTrace(f.rom,entry,claims,events,a=>words[(a-dst)/4]??-1);
        if(negative)assert.equal(result.reason,"interfering-write",JSON.stringify(result));
        else {
            assert.equal(result.status,"observed-completed-ingress-candidate",JSON.stringify(result));
            assert.equal(result.stores,8/width);
            assert.equal(result.admission,false);
        }
    }
}
try{
    for(const width of [1,2,4])for(const second of [false,true])observed(fixture(second,width));
    console.log("PASS six detached executed copy/ingress traces and six observed same-byte mirror-write refusals");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
