"use strict";
// No runtime change. Open bus with real code installed by a guest CpuSet.
const {inspect}=require("../cpuset-bank-audit");
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-high-read-wram-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),ROM=0x08000000;
assert(oracle,"pass compiled high-read-wram-mgba.c");
const strict=process.env.HIGH_READ_STRICT==="1",baseline=process.env.CPUSET_EWRAM_BASELINE==="1";
assert(!baseline||!strict);
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
const ror=(x,n)=>((x>>>n)|(x<<((32-n)&31)))>>>0;
const read=(x,w,l)=>w===4?ror(x,l*8):w===2?ror((x>>>((l&2)*8))&65535,(l&1)*8):(x>>>(l*8))&255;
function image(id,copy,wrapper,start,dst,thumb){
    const rom=Buffer.alloc(0x40100,255),h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p);
    const ret=copy+14, ops=[];
    let pool=copy+24;
    const literal=(p,rd,x)=>{h(p,0x4800|rd<<8|((pool-((p+4)&~3))>>2));w(pool,x);pool+=4;};
    const branch=(at,to)=>0xea000000|((to-at-8)>>2&0xffffff);
    w(0,branch(0,0xc0));rom[0xb2]=0x96;
    w(0xc0,0xe59f0000);w(0xc4,0xe12fff10);w(0xc8,ROM+copy-11);
    literal(copy-12,0,ROM+start+1);
    h(copy-10,0x2102);h(copy-8,0x4249);h(copy-6,0x4008);
    literal(copy-4,1,dst);literal(copy-2,2,0x04000010);
    const d=wrapper-copy-4;
    h(copy,0xf000|(d>>12&2047));h(copy+2,0xf800|(d>>1&2047));
    literal(copy+4,3,ROM+ret+1);h(copy+6,0x469e);literal(copy+8,4,dst+1);
    literal(copy+10,1,0x02000800);h(copy+12,0x4720);h(ret,0x2749);h(ret+2,0xe7fe);
    h(wrapper,0xdf0b);h(wrapper+2,0x4770);
    rom.fill(0xff,start,start+64);

    if(!thumb)h(start,0x4778);
    else if(id)h(start,0x46c0);
    let off=thumb?2*id:4;
    for(const [i,width] of [1,2,4].entries()){
        const next1=(thumb?0x2411:0xe3a04011)+id*8+i,
            next2=(thumb?0x2561:0xe3a05061)+id*8+i;
        if(thumb){
            h(start+off,[0x7808,0x8808,0x6808][i]);
            h(start+off+2,next1);h(start+off+4,next2);
        }else{
            w(start+off,[0xe5d10000,0xe1d100b0,0xe5910000][i]);
            w(start+off+4,next1);w(start+off+8,next2);
        }
        const site=dst+off,combined=!thumb?next2:dst>>>24!==3?(next2|(next2<<16)):
            site&2?next1|(next2<<16):next2|(next1<<16);
        ops.push({key:site|Number(thumb),width,bus:combined,duplicated:next2|(next2<<16)});
        off+=thumb?6:12;
    }
    const bankPool=60,literalValue=0x02000a00+id*4;
    if(thumb){
        h(start+off,0x4e00|((bankPool-((off+4)&~3))>>2));h(start+off+2,0x4770);
    }else{
        w(start+off,0xe59f6000|(bankPool-off-8));w(start+off+4,0xe12fff1e);
    }
    w(start+bankPool,literalValue);
    return {rom,ops,literalValue};
}
const probe=`
package com.gba2apk.game;
import java.nio.file.*;
final class WramOpenBusProbe {
    public static void main(String[] args)throws Exception {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        int base=Integer.parseUnsignedInt(args[2],16),key0=Integer.parseUnsignedInt(args[3],16),
            literal=Integer.parseUnsignedInt(args[4],16);
        Game g=new Game(new byte[0]);
        try{Program.run(g,key0);throw new AssertionError("executed before CpuSet");}
        catch(IllegalStateException e){if(!e.getMessage().contains("todavía no preparada"))throw e;}
        g.ww(base+64,0xda8197e3);
        g.stepFrame(700000);
        if(g.rw(base+64)!=0xda8197e3||g.rw(base+60)!=literal||g.R[6]!=literal)
            throw new AssertionError("bank literal or adjacent bytes lost ownership");
        try{g.rb(key0&~1);throw new AssertionError("opcode bytes leaked as data");}
        catch(IllegalStateException e){if(!e.getMessage().contains("dato "))throw e;}
        if(g.R[7]!=0x49)throw new AssertionError("bank not installed by guest");
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] s=line.split(" ");
            int key=Integer.parseUnsignedInt(s[0],16),addr=Integer.parseUnsignedInt(s[1],16),
                data=Integer.parseUnsignedInt(s[2],16);
            if(key==0){g.ww(addr,data);continue;}
            g.CPSR=0x1f|((key&1)<<5);g.R[15]=key&~1;g.R[0]=data;g.R[1]=addr;
            try{
                if(Program.run(g,key)<=0)throw new AssertionError("no installed RAM instruction");
            }catch(IllegalStateException e){
                if(data==0x1d65a7b9&&e.getMessage().contains("todavía no preparada")&&g.R[0]==data){
                    System.out.println("revoked");continue;
                }
                String why=((key&1)!=0?"Thumb":"ARM")+" PC=0x"+Integer.toHexString(key&~1)+
                    " dirección=0x"+Integer.toHexString(addr);
                if(!args[1].equals("strict")||(addr>>>28)==0||!e.getMessage().contains(why)||g.R[0]!=0)throw e;
                System.out.println("refused");
                continue;
            }
            System.out.printf("%08x%n",g.R[0]);
        }
    }
}
`;
try{
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    const check=path.join(tmp,"WramOpenBusProbe.java");
    fs.writeFileSync(check,probe);
    let nativeCount=0,javaCount=0,mismatch=0,disproveDuplicate=0;
    for(const [id,copy,wrapper,start] of [[0,0x220,0x340,0x400],[1,0x280,0x200,0x580]])
    for(const thumb of [false,true])for(const region of [2,3]){
        const dst=(region<<24)+0x2100+id*0xb00,{rom,ops,literalValue}=image(id,copy,wrapper,start,dst,thumb),
            d=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(d,"synth.gba"),
            matrix=path.join(d,"matrix"),gen=path.join(d,"gen"),classes=path.join(d,"classes"),
            rows=[],want=[],legacy=[];
        if(region===2&&!baseline){
            const literal=((copy&~3)+4*(rom.readUInt16LE(copy-4)&255));
            assert.equal(rom.readUInt32LE(literal),dst);
            const move=address=>{const b=Buffer.from(rom);b.writeUInt32LE(address,literal);return b;};
            assert.equal(inspect(move(0x0203ffc0),copy)?.dest,0x0203ffc0,"last complete bank");
            for(const bad of [0x02040000,0x0203fffc,dst+2,0x06000000,0x13002100])
                assert.equal(inspect(move(bad),copy),null,"inadmissible destination "+hex(bad));
        }

        for(const [low,sentinel] of [[0x02000920,0xabc18e45],[0x03000780,0x9b52f149]]){
            rows.push([0,low,sentinel].map(hex).join(" "));
            for(const {key,width,bus,duplicated} of ops)for(const lane of [0,1,2,3])
            for(const upper of [0,0x10000000,0xf0000000]){
                rows.push([key,low+lane+upper,0].map(hex).join(" "));
                want.push(hex(read(upper?bus:sentinel,width,lane)));
                legacy.push(hex(read(sentinel,width,lane)));
                if(upper&&thumb&&region===3&&width===4&&read(bus,width,lane)!==read(duplicated,width,lane))
                    disproveDuplicate++;
            }
        }
        // Real hardware executes the new MOV after a mirror write. AOT
        // must revoke ownership rather than execute the old translation.
        const key0=ops[0].key,wordOff=((key0&~1)-dst)&~3,hi=(key0&2)!==0,
            shadow=thumb?((rom.readUInt32LE(start+wordOff)&(hi?0xffff:0xffff0000))|
                (0x2042<<(hi?16:0))):0xe3a00042;
        rows.push([0,dst+wordOff+(region===2?0x40000:0x8000),shadow].map(hex).join(" "));
        rows.push([key0,0x02000920,0x1d65a7b9].map(hex).join(" "));
        want.push("00000042");legacy.push("revoked");
        fs.writeFileSync(cart,rom);fs.writeFileSync(matrix,rows.join("\n")+"\n");
        const stock=run(oracle,[cart,matrix]).split("\n");
        assert.deepEqual(stock,want,`stock region=${region} Thumb=${thumb} layout=${id}`);
        nativeCount+=stock.length;
        {
            run(process.execPath,["tools/recompiler.js",cart,"180","--profile","tools/profile-empty.json","--java-dir",gen,
                "--no-cartridge","--irq-bootstrap","--audit",path.join(d,"audit.json"),...(strict?["--strict-high-cpu-reads"]:[])]);
            const audit=JSON.parse(fs.readFileSync(path.join(d,"audit.json"),"utf8"));
            assert.equal(audit.coverage.codeDomains.installedBanks.banks,baseline&&region===2?0:1);
            if(baseline&&region===2)continue;
            fs.unlinkSync(cart);
            run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
                "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
            const got=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.WramOpenBusProbe",matrix,strict?"strict":"default",hex(dst),hex(key0),hex(literalValue)]).split("\n");
            assert.deepEqual(got,strict?legacy.map((x,i)=>x===stock[i]||x==="revoked"?x:"refused"):legacy);
            javaCount+=got.length;
            mismatch+=got.filter((v,i)=>v!==stock[i]&&v!=="revoked").length;
            console.log(`${region===2?"EWRAM":"IWRAM"} layout=${id} Thumb=${thumb} 32-bit stock=${hex(ops[2].bus)}`);
        }
    }
    assert.equal(nativeCount,584);assert.equal(javaCount,baseline?292:584);assert.equal(mismatch,baseline?192:384);
    assert.equal(disproveDuplicate,32);
    console.log(baseline?"CPUSET_EWRAM_BASELINE: 4 native EWRAM banks not admitted; 4 IWRAM controls":
        "CPUSET_WRAM 8 native/Java banks; 576 reads incl 384 "+(strict?"explicit high-read refusals":"known high-read aliases")+
        "; 8 executed native edits revoke stale Java ownership; 32 wrong duplicated-prefetch controls");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
