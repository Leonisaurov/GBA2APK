"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),{prepare}=require("../queued-tile-animation");
const BASE=0x08000000,root=path.resolve(__dirname,"../.."),jvm=process.argv.includes("--jvm"),
    quiet=process.argv.includes("--quiet-checkpoint"),
    onlyModulo=process.argv.includes("--modulo-only"),only576=process.argv.includes("--atlas576-only"),only1536=process.argv.includes("--atlas1536-only"),
    tmp=jvm?fs.mkdtempSync(path.join(process.env.TMPDIR||os.tmpdir(),"queued-tile-")):null;
if(quiet&&(!jvm||onlyModulo||only576||only1536))throw Error("--quiet-checkpoint needs --jvm and no atlas filter");
function runQuietCompilerCase({rom,boot,drain,count,seq,literal,bl}){
    // Produce at the original publisher first, and wait for the guest's
    // active-low A key. No Game field, typed lease or counter is forced.
    literal(boot+6,3,boot+24,0x04000130);
    seq(boot+8,[0x8819,0x2201,0x4211,0xd1fb]);
    bl(boot+16,drain);seq(boot+20,[0x2709,0xe7fe]);
    const cart=path.join(tmp,"typed-queue.gba"),empty=path.join(tmp,"empty.cart"),
        out=path.join(tmp,"qout"),classes=path.join(tmp,"qclasses");
    fs.writeFileSync(cart,rom);fs.writeFileSync(empty,"");
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"160","--java-dir",out,
        "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--headless-quiet-checkpoints"],
        {stdio:"inherit"});
    fs.unlinkSync(cart);
    assert.match(fs.readFileSync(path.join(out,"Program.java"),"utf8"),
        new RegExp("HEADLESS_QUEUE_COUNTS=\\{"+count+"\\};"));
    const bin=f=>process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin",f):f,
        list=p=>fs.readdirSync(p).filter(f=>f.endsWith(".java")).map(f=>path.join(p,f));
    const sources=["-d",classes,...list(out),...list(path.join(root,"java/src/com/gba2apk/game")),
        path.join(root,"java/tests/Headless.java")];
    try{execFileSync(bin("javac"),["--release","8",...sources],{stdio:"inherit"});}
    catch(e){if(e.code!=="ENOENT")throw e;execFileSync(bin("java"),["-m","jdk.compiler/com.sun.tools.javac.Main",...sources],{stdio:"inherit"});}
    const cleanEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith("GBA2APK_")));
    function run(name,frames,bound){
        const dir=path.join(tmp,name),env={...cleanEnv,GBA2APK_REQUIRE_DETACHED:"1",
            GBA2APK_KEYS:"2:1",GBA2APK_SNAPSHOT_DIR:dir,GBA2APK_SNAPSHOT_FRAMES:frames};
        if(bound!==undefined)env.GBA2APK_SNAPSHOT_QUIET_MAX_DEFER=String(bound);
        const got=execFileSync(bin("java"),["-cp",classes,"com.gba2apk.game.Headless",empty,"--raw","3"],{encoding:"utf8",env});
        assert.match(got,/GBA2APK_DETACHED_COMPLETE frames=3/);
        assert.deepEqual(fs.readdirSync(dir),["frame-3.state"]);
        return {checkpoint:fs.readFileSync(path.join(dir,"frame-3.state")),
            trace:got.split("\n").filter(s=>s.startsWith("FRAME ")),report:got.split("\n").filter(s=>s.startsWith("CHECKPOINT "))};
    }
    const legacy=run("legacy","3"),deferred=run("deferred","1,2,3",2),expires=run("expires","1,2,3",1);
    assert.deepEqual(legacy.report,[]);
    assert.deepEqual(deferred.report,["CHECKPOINT DEFERRED requested=1 actual=3","CHECKPOINT DEFERRED requested=2 actual=3",
        "CHECKPOINT EXACT requested=3 actual=3"]);
    assert.deepEqual(expires.report,["CHECKPOINT EXPIRED requested=1 last=2 reason=PENDING_QUEUE",
        "CHECKPOINT DEFERRED requested=2 actual=3","CHECKPOINT EXACT requested=3 actual=3"]);
    for(const x of [deferred,expires]){assert.deepEqual(x.trace,legacy.trace);assert.deepEqual(x.checkpoint,legacy.checkpoint);}
}
try{
for(const [id,a,count,rows,vid,size] of [
    [0,0x300,0x03001232,0x02003000,0x06003400,1536],
    [1,0x482,0x02002002,0x03001000,0x06006000,576],
    [2,0x672,0x02001109,0x03001800,0x06004c00,1536],
    [3,0x902,0x0200108a,0x03001900,0x06006780,128],
    [4,0xd40,0x03000de1,0x02002900,0x06000800,128],
    [5,0x11a2,0x030012ba,0x02002a10,0x06001220,576],
]){
    const modulo=size===128,ways=modulo?5:8;
    if(quiet&&id!==3)continue;
    if(onlyModulo&&!modulo||only576&&size!==576||only1536&&size!==1536)continue;
    const rom=Buffer.alloc(0x8000),q=a+0x100,d=a+0x200,k=a+0x300,boot=0x240,ret=0x2a0,t=0x2000+(id===2?0x180:0),
        tab=t+ways*size-(id===0?16:id===2?32:0),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        seq=(p,x)=>x.forEach((v,i)=>h(p+2*i,v)),pool=p=>(p+99)&~3,
        literal=(p,r,k,v)=>{h(p,0x4800|(r<<8)|((k-((p+4)&~3))/4));w(k,v);},
        bl=(p,x)=>{const n=x-p-4;seq(p,[0xf000|((n>>12)&2047),0xf800|((n>>1)&2047)]);},
        slot=BASE+a+(modulo?20:16);
    w(0,0xea00007e);rom[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,BASE+boot+1);
    h(boot,0xb500);bl(boot+2,a);seq(boot+6,[0x2e00,0xd001]);bl(boot+10,d);
    seq(boot+14,[0x2709,0xe7fe]);seq(ret,[0x277f,0xe7fe]);
    if(modulo){
        seq(a,[0xb510,0x0400,0x0c00,0,0x2105,0,0,0x0400,0x0b80,0x1900,0x6800,0,
            0x2280,0,0,0xbc10,0xbc01,0x4700]);
        literal(a+6,4,pool(a),BASE+tab);literal(a+22,1,pool(a)+4,vid);bl(a+10,k);bl(a+26,q);
        // A local Thumb arithmetic fixture including the complete branch
        // and restoration structure, not just a fake five-value return.
        const remainder=[
            0x2900,0xd058,0x2301,0x4288,0xd200,0x46f7,0xb410,0x2401,0x0724,0x42a1,0xd204,
            0x4281,0xd202,0x0109,0x011b,0xe7f8,0x00e4,0x42a1,0xd204,0x4281,0xd202,0x0049,
            0x005b,0xe7f8,0x2200,0x4288,0xd300,0x1a40,
        ];
        for(let lane=1;lane<=3;lane++)remainder.push(0x084c+64*(lane-1),0x42a0,0xd305,0x1b00,0x469c,
            0x2400+lane,0x41e3,0x431a,0x4663);
        remainder.push(0x469c,0x2800,0xd003,0x091b,0xd001,0x0909,0xe7d9,0x240e,0x0724,
            0x4022,0xd101,0xbc10,0x46f7);
        for(let lane=3;lane>0;lane--)remainder.push(0x4663,0x2400+lane,0x41e3,0x421a,
            0xd001,0x084c+64*(lane-1),0x1900);
        remainder.push(0xbc10,0x46f7,0x2000,0x46f7);
        seq(k,remainder);
    }else{
        seq(a,[0xb500,0x0400,0,0x21e0,0x02c9,0x4001,0x0b89,0x1889,0x6808,0,0x2200|(size===576?144:192),
            size===576?0x0092:0x00d2,0,0,0xbc01,0x4700]);
        literal(a+4,2,pool(a),BASE+tab);literal(a+18,1,pool(a)+4,vid);bl(a+24,q);
    }
    seq(q,[0xb570,0x1c04,0x1c0d,0x0412,0x0c16,0,0x7818,0x2813,0xd816,0,0x1c01,0x0048,0x1840,
        0x0080,0x1880,0x6004,0x7819,0x0048,0x1840,0x0080,0x1d11,0x1840,0x6005,0x7819,0x0048,
        0x1840,0x0080,0x1880,0x8106,0x7818,0x3001,0x7018,0xbc70,0xbc01,0x4700]);
    literal(q+10,3,pool(q),count);literal(q+18,2,pool(q)+4,rows);
    seq(d,[0xb570,0x2300,0,0x1c26,0x7820,0x4283,0xda11,0,0,0x2580,0x062d,0x6808,0x6010,0x6848,
        0x6050,0x8908,0x0840,0x4328,0x6090,0x6890,0x310c,0x3301,0x7820,0x4283,0xdbf1,0x2000,
        0x7030,0xbc70,0xbc01,0x4700]);
    literal(d+4,4,pool(d),count);literal(d+14,2,pool(d)+4,0x040000d4);literal(d+16,1,pool(d)+8,rows);
    for(let j=0;j<ways;j++)for(let i=0;i<size;i++)rom[t+j*size+i]=(i*17+10+j*19)&255;
    for(let i=0;i<ways;i++)w(tab+i*4,BASE+t+i*size);
    const p=prepare(rom),valid=ways-(id===0?1:0);
    assert.equal(p.plans.length,1);assert.equal(p.plans[0].bytes,size);assert.equal(p.plans[0].destination,vid);
    assert.match(p.sites.get(slot),/readProvedCartWord/);assert.doesNotMatch(p.sites.get(slot),/DMA|writeTyped/);
    const pages=p.plans[0].materialPages,control="R[0]==0x"+((0x80000000|size/2)>>>0).toString(16);
    assert.equal(pages.length,valid);
    assert.deepEqual(pages.map(page=>page.source),p.plans[0].entries.slice(0,valid));
    for(const page of pages){
        assert.equal(page.bytes,size);assert.equal(page.pixels.length,size*2);
        assert.equal(page.publish,BASE+q+62);assert.equal(page.drain,BASE+d+36);
    }
    assert.equal(pages[0].pixels.slice(0,8),"a0b1c2d3"); // low nibble is the left pixel.
    assert.equal(p.publications.get(pages[0].publish).length,valid);
    const terms=p.transfers.get(pages[0].drain);
    assert.equal(terms.length,valid);assert(terms.every(term=>term.includes(control)));
    if(valid<ways)assert(terms.every(term=>!term.includes("0x"+p.plans[0].entries[valid].toString(16))));
    const scattered=Buffer.from(rom);
    scattered.writeUInt32LE(BASE+t+6,tab);
    const rejected=prepare(scattered);
    assert.equal(rejected.plans.length,modulo?0:1);
    assert.equal(rejected.publications.size,0);assert.equal(rejected.transfers.size,0);
    const addPeer=(tabAt,dest,input=rom,writeEntries=true)=>{
        const b=Buffer.from(input),x=a+(modulo?0x500:0x300),g=pool(x),dlt=q-(x+24)-4;
        const op=[0xb500,0x0400,0x4a00|((g-((x+8)&~3))>>2),0x21e0,0x02c9,0x4001,0x0b89,0x1889,
            0x6808,0x4900|(((g+4)-((x+22)&~3))>>2),0x2230,0x0052,
            0xf000|((dlt>>12)&2047),0xf800|((dlt>>1)&2047),0xbc01,0x4700];
        op.forEach((v,i)=>b.writeUInt16LE(v,x+2*i));
        b.writeUInt32LE(BASE+tabAt,g);b.writeUInt32LE(dest,g+4);
        if(writeEntries)for(let i=0;i<8;i++)b.writeUInt32LE(BASE+0x5000+i*96,tabAt+i*4);
        return prepare(b);
    };
    const adjacent=addPeer(tab+ways*4,vid+size),hit=addPeer(t+size,vid+size),
        badDest=addPeer(tab+ways*4,vid+32);
    for(const m of [adjacent,hit,badDest])assert.equal(m.plans.length,2);
    const own=m=>m.plans.find(v=>v.bytes===size);
    assert.equal(own(adjacent).materialPages.length,valid);
    assert.deepEqual(own(hit).materialPages.map(page=>page.source),pages.filter((_,i)=>i!==1).map(page=>page.source));
    assert.equal(own(badDest).materialPages,undefined);
    assert.equal(badDest.transfers.size,0);
    const readerControls=modulo?[
        [a+2,0x03c0],[a+8,0x2104],[a+16,0x0bc0],[a+20,0x6840],[a+24,0x2281],
        [k+10,0x4770],[k+30,0xe7f7],[k+2*31,0x1b01],[k+2*59,0x4023],[k+180,0x4770],
        [tab+16,BASE+t+5*size,1],[pool(a),BASE+tab+4,1],[pool(a)+4,vid+2,1],
    ]:[
        [a+6,0x21f0],[a+12,0x0bc9],[a+16,0x6848],[a+18,0x4800],
        [pool(a),BASE+tab+2,1],[pool(a)+4,vid+2,1],[tab+12,BASE+q,1],[tab+16,BASE+0x7ffc,1],
    ];
    for(const [o,v,wide] of [...readerControls,
        [q+14,0x2814],[q+16,0xd815],[q+56,0x8146],
        [pool(q),rows+1,1],[pool(d),count+1,1],[pool(d)+4,0x040000c8,1],[pool(d)+8,rows+4,1],
        [d+30,0x8948],[d+32,0x0880],[d+40,0x3110],[d+48,0xdbf0],
    ]){
        const b=Buffer.from(rom);if(wide)b.writeUInt32LE(v,o);else b.writeUInt16LE(v,o);
        assert.equal(prepare(b).plans.length,0,"reject mutation at synthetic offset "+o);
    }
    if(size===1536){
        const end=t+ways*size,exact=end-32,last=BASE+end-size;
        const moveTable=to=>{
            const b=Buffer.from(rom);
            b.writeUInt32LE(BASE+to,pool(a));
            for(let i=0;i<ways;i++)b.writeUInt32LE(BASE+t+i*size,to+i*4);
            return b;
        };
        const self=moveTable(exact);
        const reference=Buffer.alloc(32);
        for(let i=0;i<ways;i++)reference.writeUInt32LE(BASE+t+i*size,4*i);
        const expected=Array.from(reference,v=>(v&15).toString(16)+(v>>>4).toString(16)).join("");
        // The overlapping tail must be projected from already decoded
        // pointer values, not read again as if those bytes were pixels.
        self.readUInt8=function(at){
            assert(at<exact||at>=end,"raw read from owned pointer vector");
            return Buffer.prototype.readUInt8.call(this,at);
        };
        const compiled=prepare(self),plan=own(compiled),shared=plan.materialPages.at(-1);
        assert.equal(plan.materialPages.length,8);
        assert.equal(shared.source,last);assert.equal(shared.bytes,1536);assert.equal(shared.pixels.length,3072);
        assert.deepEqual(shared.sharedPointerTail,{offset:1504,vector:BASE+exact});
        assert.equal(shared.pixels.slice(1504*2),expected);
        assert.equal(compiled.transfers.get(shared.drain).length,8);
        assert(compiled.transfers.get(shared.drain).some(term=>term.includes("0x80000300")&&term.includes(expected)));
        // Boundary adjacency remains harmless. An identically located
        // vector of a peer reader, with unchanged underlying bytes, is
        // still a separately owned interval and blocks only this page.
        assert.equal(own(addPeer(end,vid+size,self)).materialPages.length,8);
        const foreign=addPeer(exact,vid+size,self,false);
        assert.equal(foreign.plans.length,2);
        assert(!own(foreign).materialPages.some(page=>page.source===last));
        for(const shift of [-4,+4]){
            const bad=own(prepare(moveTable(exact+shift)));
            assert(!bad.materialPages.some(page=>page.source===last));
        }
        const nonfinal=own(prepare(moveTable(exact-size)));
        assert(!nonfinal.materialPages.some(page=>page.source===last-size));
        assert(nonfinal.materialPages.some(page=>page.source===last&&!page.sharedPointerTail));
    }
    if(modulo){
        assert.equal(p.plans[0].entries.length,5);
        assert.equal(p.plans[0].modulo,5);assert.equal(p.sites.size,1);
        const neighbor=Buffer.from(rom);
        neighbor.writeUInt32LE(BASE+t+9*size,tab+20);
        assert.deepEqual(prepare(neighbor).plans,p.plans);
    }
    if(quiet){runQuietCompilerCase({rom,boot,drain:d,count,seq,literal,bl});continue;}
    if(!jvm)continue;
    const r=path.join(tmp,"case"+id+".gba"),out=path.join(tmp,"g"+id),classes=path.join(tmp,"c"+id),probe=path.join(tmp,"Probe.java");
    fs.writeFileSync(r,rom);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),r,"80","--java-dir",out,"--profile",
        path.join(root,"tools/profile-empty.json"),"--no-cartridge"],{stdio:"inherit"});
    fs.unlinkSync(r);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
public class Probe {
    private static String pixels4(int v){
        String s="";for(int shift=0;shift<32;shift+=4)s+=Character.forDigit((v>>>shift)&15,16);
        return s;
    }
    public static void main(String[] args){
        int count=${count},rows=${rows},dest=${vid},size=${size},source=${BASE+t};
        int[] selectors=size==128?new int[]{0,1,2,3,4,5,17,32769,65534,65535}:new int[]{0,1,2,3,4,5,6,7};
        for(int i=0;i<selectors.length;i++){
            Game g=new Game(new byte[0]);
            if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
            int ordinal=size==128?selectors[i]%5:selectors[i];
            int queued=i==selectors.length-1?20:(i==selectors.length-2?19:0),p=rows+12*queued;
            g.R[0]=(size==128?0x6abc0000:0x6abc01f8)|selectors[i];
            g.R[14]=${BASE+ret+1};g.wb(count,queued);g.wh(dest,0x3a29);
            g.ww(p,0x11223344);g.ww(p+4,0x01020304);g.wh(p+8,0x2222);g.wh(p+10,0x3456);
            g.stepFrame(280896);
            if(g.R[7]!=9||g.rh(dest)!=0x3a29||g.rw(0x040000d4)!=0||g.rh(p+10)!=0x3456)
                throw new AssertionError("unexpected code/DMA for "+ordinal);
            if(g.rb(count)!=(queued==20?20:queued+1)||
               g.rw(p)!=(queued==20?0x11223344:source+size*ordinal)||
               g.rw(p+4)!=(queued==20?0x01020304:dest)||g.rh(p+8)!=(queued==20?0x2222:size))
                throw new AssertionError("queue got "+g.rb(count)+"/"+Integer.toHexString(g.rw(p))+
                    " expected "+Integer.toHexString(source+size*ordinal));
        }
        System.out.println("PASS "+selectors.length+" detached selector paths including queue 19→20 and full rejection");
        int valid=${valid},ways=${ways};
        for(int page=0;page<valid;page++){
            Game g=new Game(new byte[0]);
            g.R[0]=size==128?(page==0?65535:65530+page):0x6abc01f8|page;g.R[6]=1;
            g.wh(dest-2,0x4567);g.wh(dest+size,0x7654);g.stepFrame(280896);
            if(g.rb(count)!=0||g.R[7]!=9||g.rh(dest-2)!=0x4567||g.rh(dest+size)!=0x7654)
                throw new AssertionError("drain tail/neighbor changed for page "+page);
            for(int off=0;off<size;off+=2){
                int expected=((off*17+10+page*19)&255)|((((off+1)*17+10+page*19)&255)<<8);
                if(${id===2}&&page==ways-1&&off>=size-32){
                    int lane=off-(size-32),ptr=source+(lane>>>2)*size;
                    expected=(ptr>>>((lane&2)*8))&65535;
                }
                if(g.rh(dest+off)!=expected)throw new AssertionError("tile mismatch "+page+"/"+off);
            }
        }
        if(valid<ways){
            Game forbidden=new Game(new byte[0]);forbidden.R[0]=valid;forbidden.R[6]=1;forbidden.wh(dest,0x3256);
            try {forbidden.stepFrame(280896);throw new AssertionError("overlapping page got DMA authority");}
            catch(IllegalStateException expected){
                if(!expected.getMessage().contains("cartucho no traducida")||
                    forbidden.rw(rows)!=source+valid*size||forbidden.rh(dest)!=0x3256)throw expected;
            }
        }
        Game wrong=new Game(new byte[0]);wrong.R[0]=1;wrong.R[6]=1;wrong.wh(dest,0x3256);
        wrong.beginIndexedTileCopy(${BASE+tab+4},-1,4,new String[]{pixels4(source+ways*size)});
        try {wrong.stepFrame(280896);throw new AssertionError("neighbor source got DMA authority");}
        catch(IllegalStateException expected){
            if(!expected.getMessage().contains("cartucho no traducida")||
                wrong.rw(rows)!=source+ways*size||wrong.rh(dest)!=0x3256)throw expected;
        }
        Game overlaid=new Game(new byte[0]);overlaid.R[0]=1;overlaid.R[6]=1;
        overlaid.beginIndexedTileCopy(source+size,-1,2,new String[]{"fedc"});overlaid.stepFrame(280896);
        if(overlaid.rh(dest)!=0xcdef||overlaid.rh(dest+2)!=0x503f)
            throw new AssertionError("page1 did not preserve source overlay precedence");
        if(${id===2}){
            Game alias=new Game(new byte[0]);alias.R[0]=7;alias.R[6]=1;
            alias.beginIndexedTileCopy(source+ways*size-32,-1,2,new String[]{"fedc"});
            alias.stepFrame(280896);
            if(alias.rh(dest+size-32)!=0xcdef||alias.rh(dest+size-30)!=(source>>>16))
                throw new AssertionError("exact pointer-tail overlay did not preserve halfword bus precedence");
        }
        System.out.println("PASS "+valid+"/"+ways+" qualified "+size+"-byte pages, forbidden overlap/neighbor does not write");
    }
}
`);
    const j=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin"):"",
        bin=f=>j?path.join(j,f):f,dyn=path.join(root,"java/src/com/gba2apk/game"),
        list=p=>fs.readdirSync(p).filter(f=>f.endsWith(".java")).map(f=>path.join(p,f));
    const runtime=list(dyn).map(src=>path.basename(src)==="Game.java"&&process.env.GBA2APK_TEST_GAME_SOURCE?
        process.env.GBA2APK_TEST_GAME_SOURCE:src);
    execFileSync(bin("javac"),["--release","8","-d",classes,...list(out),...runtime,probe],{stdio:"inherit"});
    execFileSync(bin("java"),["-cp",classes,"com.gba2apk.game.Probe"],{stdio:"inherit"});
}
console.log(quiet?"PASS compiled native queue delayed/exact/expiry snapshots preserve stock state":"PASS relocated exact queued atlas families (1536 / 576 / 128) with per-page peer exclusion and exact owned pointer-tail projection");
}finally{if(tmp)fs.rmSync(tmp,{recursive:true,force:true});}
