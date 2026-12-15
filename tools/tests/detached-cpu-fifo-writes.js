"use strict";
// Direct Sound software writes through all guest widths, with no FIFO consumer.
// Build the companion oracle against matching stock mGBA source and static build:
//   defs=$(sed -n 's/^C_DEFINES = //p' "$BUILD/CMakeFiles/mgba.dir/flags.make")
//   cc -std=gnu11 $defs -I"$MGBA/include" -I"$BUILD/include" tools/tests/cpu-fifo-write-mgba.c "$BUILD/libmgba.a" -lm -ldl -lpthread -lz -o /tmp/fifo-oracle
//   node tools/tests/detached-cpu-fifo-writes.js /tmp/fifo-oracle
// Pinned reference: 26b7884bc25a5933960f3cdcd98bac1ae14d42e2.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."), java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]);
if(!oracle||process.argv.length!==3)throw Error("usage: node detached-cpu-fifo-writes.js trusted-native-oracle");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-cpu-fifo-"));
const base=0x08000000,sink=0x02000940,mark=0x49bfd17c;
const cases=[];
for(const powered of [false,true])for(const fifo of [0,1])
    for(const [lane,width] of [[0,0],[1,0],[2,0],[3,0],[0,1],[2,1],[0,2]])
        for(const reset of [false,true])cases.push({powered,fifo,lane,width,reset});
function run(cmd,args){
    const p=spawnSync(cmd,args,{cwd:root,encoding:"utf8",timeout:65000});
    if(p.error)throw p.error;
    assert.equal(p.status,0,p.stdout+p.stderr);return p.stdout.trim();
}
function fixture(thumb,layout){
    const rom=Buffer.alloc(0x8000), boot=layout?0x1c0:0xc0,
        entry=layout?(thumb?0x512:0x510):0x400, step=0x200;
    const regs=layout?[6,3,4]:[0,1,2], [io,val,out]=regs;
    const w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let pc=entry,pool=entry+0x180;
    function op(v){if(thumb)rom.writeUInt16LE(v,pc);else w(pc,v);pc+=thumb?2:4;}
    function lit(r,v){
        const d=pool-(thumb?((pc+4)&~3):pc+8);
        assert.ok(d>=0 && d<=1020);
        op(thumb?0x4800|(r<<8)|(d>>>2):0xe59f0000|(r<<12)|d);
        w(pool,v);pool+=4;
    }
    function mem(load,size,rd,rn,off){
        if(thumb){
            assert.ok(off>=0 && (off>>size)<32);
            op((load?[0x7800,0x8800,0x6800]:[0x7000,0x8000,0x6000])[size]|
                ((off>>size)<<6)|(rn<<3)|rd);
        }else{
            const u=off>=0?0x800000:0, n=Math.abs(off);
            const code=size===1?(load?0xe15000b0:0xe14000b0)|((n&0xf0)<<4)|(n&15):
                (load?0xe5100000:0xe5000000)|(size===0?0x400000:0)|n;
            op(code|u|(rn<<16)|(rd<<12));
        }
    }
    const branch=dest=>op(thumb?0xe000|(((dest-pc-4)>>1)&0x7ff):
        0xea000000|(((dest-pc-8)>>2)&0xffffff));
    w(0,0xea000000|((boot-8)>>2));rom[0xb2]=0x96;
    w(boot,0xe321f0df); // Disable CPU IRQ; no external wake source.
    if(thumb){w(boot+4,0xe59f0000);w(boot+8,0xe12fff10);w(boot+12,base+entry+1);}
    else w(boot+4,0xea000000|((entry-boot-12)>>2));
    const result=[],seeds=[];
    for(const [i,c] of cases.entries()){
        const {powered,fifo,lane,width,reset}=c, begin=entry+i*step;
        pc=begin;pool=begin+0x140-(begin&3);
        seeds.push(base+begin+Number(thumb));
        const slots=[Array(8).fill(0),Array(8).fill(0)], heads=[0,0], shadows=[0,0];
        const put=(address,size,value)=>{
            lit(io,0x04000000+address);lit(val,value);mem(false,size,val,io,0);
        };
        const audioCtl=(val)=>{
            if(val&0x800)heads[0]=0;
            if(val&0x8000)heads[1]=0;
            put(0x82,1,val);
            return val&0x770f;
        };
        const push=(ch,k,size,value)=>{
            const shift=k*8, mask=[255,65535,0xffffffff][size]<<shift;
            const merged=((shadows[ch]&~mask)|((value<<shift)&mask))>>>0;
            slots[ch][heads[ch]++]=merged;
            assert.ok(heads[ch]<8,"no overflow or full ring alias in this coverage");
            shadows[ch]=slots[ch][heads[ch]];
            put(0xa0+4*ch+k,size,value);
        };
        const serial=(0x31427f00|i|(layout<<8))>>>0;
        put(0x84,1,powered?0x80:0);
        let ctrl=audioCtl(0x730f); // Stable timer and stereo routing, but no timer is enabled.
        push(fifo,0,2,serial);
        push(1-fifo,0,2,0x9b824d98^(i<<13));
        push(fifo,0,2,serial^0x531936c5);
        push(1-fifo,1,0,0xee);
        push(fifo,0,2,serial^0x6fbc90d1);
        if(reset)ctrl=audioCtl(0x730f|(0x800<<(4*fifo)));
        push(fifo,lane,width,0xf3ae58e7^i);
        push(1-fifo,2,1,0xa751^i);
        push(fifo,lane,width,0x0142aab9^(i<<4));
        lit(out,sink);lit(val,mark);mem(false,2,val,out,0);
        op(thumb?0x2000|(val<<8):0xe3a00000|(val<<12));
        op(thumb?0xdf03:0xef030000);branch(pc);
        assert.ok(pc<begin+0x140 && pool<begin+step);
        result.push([0,1].flatMap(ch=>[heads[ch],...slots[ch].slice(0,heads[ch]),
            shadows[ch]&65535,shadows[ch]>>>16]).concat(ctrl));
    }
    return {rom,seeds,result};
}
const probe=f=>`package com.gba2apk.game;
import java.lang.reflect.Field;
final class CpuFifoWrites {
    private static Object read(Game g,String key)throws Exception{
        Field f=Game.class.getDeclaredField(key);f.setAccessible(true);return f.get(g);
    }
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still present");
        for(int key:new int[]{${f.seeds.join(",")}}){
            Game g=new Game(new byte[0]);
            g.psr((key&1)!=0?0xff:0xdf);g.R[15]=key&~1;
            g.stepLogicFrame(5000);
            if(g.rw(0x02000940)!=0x49bfd17c)throw new AssertionError("guest completion");
            int[] heads=(int[])read(g,"afHead"), tails=(int[])read(g,"afTail");
            int[] remain=(int[])read(g,"fifoRemaining");
            int[][] backing=(int[][])read(g,"soundFifo");
            byte[] io=g.io;
            for(int ch=0;ch<2;ch++){
                if(tails[ch]!=0||remain[ch]!=0)throw new AssertionError("unexpected FIFO consumer");
                System.out.printf("%08x ",heads[ch]);
                for(int i=0;i<heads[ch];i++)System.out.printf("%08x ",backing[ch][i]);
                int off=0xa0+4*ch;
                System.out.printf("%04x %04x ",(io[off]&255)|((io[off+1]&255)<<8),(io[off+2]&255)|((io[off+3]&255)<<8));
            }
            System.out.printf("%04x%n",g.rh(0x04000082));
        }
    }
}`;
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function decode(s){
    return s.split("\n").map(row=>{
        assert.match(row,/^(?:[0-9a-f]{4,8} )*[0-9a-f]{4,8}$/);
        return row.split(" ").map(v=>parseInt(v,16));
    });
}
function verify(actual,expected,label){
    assert.equal(actual.length,expected.length,label+" case count");
    for(let i=0;i<expected.length;i++)
        assert.deepEqual(actual[i],expected[i],label+" "+JSON.stringify(cases[i]));
}
try {
    for(const layout of [0,1])for(const thumb of [false,true]){
        const d=fs.mkdtempSync(path.join(tmp,"guest-")),cart=path.join(d,"guest.gba"),
            gen=path.join(d,"generated"),classes=path.join(d,"classes"),f=fixture(thumb,layout),
            label=`${thumb?"Thumb":"ARM"} layout=${layout}`,
            a=path.join(d,"CpuFifoWrites.java"),profile=path.join(d,"profile.json"),report=path.join(d,"report.json");
        fs.mkdirSync(classes);fs.writeFileSync(cart,f.rom);
        verify(decode(run(oracle,[cart,...f.seeds.map(s=>s.toString(16))])),f.result,"stock "+label);
        console.log("stock matches: "+label);
        fs.writeFileSync(a,probe(f));fs.writeFileSync(profile,JSON.stringify({seeds:f.seeds,relocations:[]}));
        run(process.execPath,["tools/recompiler.js",cart,"320","--profile",profile,
            "--java-dir",gen,"--no-cartridge","--audit",report]);
        const audit=JSON.parse(fs.readFileSync(report));
        for(const k of ["missingStaticEdges","unresolvedIndirect","externalDirectEdges","unloweredSites"])
            assert.equal(audit.findings[k],0,"exact synthetic audit: "+k);
        fs.unlinkSync(cart);
        run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
            "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8","-d",classes,
            ...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),a]);
        const observe=()=>decode(run(java,["-XX:-UsePerfData","-Xmx120m","-cp",classes,"com.gba2apk.game.CpuFifoWrites"]));
        verify(observe(),f.result,"detached "+label);
        if(!thumb&&!layout){
            // Verify the matrix rejects a plausible adjacent-lane regression.
            // Compile only a scratch copy; canonical Game and all fixture ROMs stay untouched.
            const source=fs.readFileSync(path.join(root,"java/src/com/gba2apk/game/Game.java"),"utf8");
            const original="int other=raw16(io,off^2), ch=(off-0xa0)>>2;";
            assert.equal(source.split(original).length,2,"single negative-control mutation site");
            const mutant=path.join(d,"Game.java");
            fs.writeFileSync(mutant,source.replace(original,"int other=0, ch=(off-0xa0)>>2;"));
            run(java,["-XX:-UsePerfData","-Xmx320m","-XX:ActiveProcessorCount=1",
                "-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
                "-cp",classes,"-d",classes,mutant]);
            const control=observe();
            assert.deepEqual(control[0],f.result[0],"no-reset control unchanged");
            assert.notDeepEqual(control[1],f.result[1],"selective reset exposes preserved adjacent shadow");
            console.log("negative zero-shadow mutant rejected on reset, no-reset control unchanged");
        }
        console.log("detached matches: "+label);
    }
    console.log(`PASS ${cases.length*4} CPU FIFO store cases on both channels, with three widths and reset isolation.`);
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
