"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{proveDispatch,discover,prepare,source}=require("../script-special-call");
const ROM=0x08000000;
for(let id=0;id<2;id++){
    const r=Buffer.alloc(0x4000),delta=id*0x600,interp=0x260+delta,half=0x380+delta,
        vx=0x3b0+delta,vx0=vx+4,diag=vx+8,handler=0x420+delta,callback=0x510+delta,
        ops=0x780+delta,stop=ops+4*(40+id),special=stop+64,last=special+4*(7+id),
        index=3+id,opcode=9+id,offset=0x1702+delta,slot=special+4*index,
        arg=(id?0x03003030:0x02001020),owner=arg+0x100,
        h=(p,v)=>r.writeUInt16LE(v,p),w=(p,v)=>r.writeUInt32LE(v>>>0,p),
        seq=(p,...v)=>v.forEach((n,i)=>h(p+2*i,n)),
        bl=(p,q)=>{const d=q-p-4;seq(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        lit=(p,d,at,v)=>{h(p,0x4800|d<<8|((at-((p+4)&~3))>>2));w(at,v);};
    seq(interp,0xb510,0x1c04,0x7860,0x2801,0xd019);
    seq(interp+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    bl(interp+106,vx);seq(vx,0x4708);seq(vx0,0x4700);seq(diag,0x4770);
    seq(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    seq(handler,0xb500);bl(handler+2,half);seq(handler+6,0x0400,0x0b80);
    lit(handler+10,1,handler+28,ROM+special);seq(handler+12,0x1841);
    lit(handler+14,0,handler+32,ROM+last);seq(handler+16,0x4281,0xd207,0x6808);
    bl(handler+22,vx0);seq(handler+26,0xe009);
    lit(handler+36,0,handler+56,ROM+0x3000);lit(handler+38,2,handler+60,ROM+0x3020);
    seq(handler+40,0x21f1,0x2301);bl(handler+44,diag);seq(handler+48,0x2000,0xbc02,0x4708);
    seq(callback,0xb510);lit(callback+2,1,callback+84,arg);seq(callback+4,0x8808,0x2800|(10+id),0xd821);
    lit(callback+10,0,callback+88,arg+2);seq(callback+12,0x8804,0x1c20,0x2802,0xd81c,0x2800,0xd01a);
    lit(callback+24,2,callback+92,owner);seq(callback+26,0x880b,0x2801,0xd109,0x6810,0x0099,0x1840);
    lit(callback+38,1,callback+96,0x130+id*8);
    seq(callback+40,0x1840,0x7800,0x0780,0x0f80,0x2802,0xd00c,0x6812,0x0098,0x1812);
    lit(callback+58,0,callback+96,0x130+id*8);
    seq(callback+60,0x1812,0x2103,0x4021,0x7813,0x2004,0x4240,0x4018,0x4308,0x7010,0xbc10,0xbc01,0x4700);
    r[offset]=opcode;h(offset+1,index);
    w(ops+4*opcode,ROM+handler+1);w(slot,ROM+callback+1);
    // A neighboring valid-looking callback must not be nominated.
    w(slot+4,ROM+callback+1);
    const row={offset:ROM+offset,opcode,target:ROM+handler+1,operands:[index],runner:ROM+interp,base:ROM+ops,end:ROM+stop};
    const dispatch=proveDispatch(r,row);
    assert.ok(dispatch);
    assert.equal(dispatch.cell,ROM+slot);
    assert.equal(dispatch.callback,ROM+callback+1);
    assert.equal(dispatch.half,ROM+half);
    assert.equal(proveDispatch(r,{...row,operands:[index+1]}),null);
    const foreign=Buffer.from(r);
    foreign.writeUInt16LE(0x4770,callback);
    assert.ok(proveDispatch(foreign,row),"common ABI does not grant or constrain callback behavior");
    assert.deepEqual(discover(foreign,[row]),[]);
    const candidates=discover(r,[row,row]);
    assert.equal(candidates.length,1);
    const c=candidates[0];
    assert.deepEqual(c,{offset:ROM+offset,site:ROM+handler+20,cell:ROM+slot,callback:ROM+callback+1,
        cursor:ROM+offset+3,link:ROM+handler+7,caller:ROM+interp+111,base:ROM+ops,end:ROM+stop,tableEnd:ROM+last,arguments:[arg,arg+2]});
    assert.equal(prepare(candidates).sites.size,0);
    assert.equal(prepare(candidates,()=>undefined).sites.size,0);
    assert.equal(prepare(candidates,()=>true).sites.size,0);
    const good=prepare(candidates,(p,n)=>p!==c.cell||n!==4);
    // False means clear; deny a neighboring or ambiguous role address.
    assert.equal(good.sites.size,1);
    assert.deepEqual([...good.approvedOffsets],[ROM+offset]);
    assert.deepEqual([...good.sites.keys()],[ROM+handler+20]);
    assert.equal(prepare(candidates,(p,n)=>p===c.cell&&n===4).sites.size,0);
    const out=source(good.cells);
    assert(out.includes("readProvedCartWord(cell,0x"+(ROM+callback+1).toString(16)+")"));
    assert(!out.includes("cell==0x"+(c.cell+4).toString(16)));
    assert.match(out,/copyStackWord\(0\)/);
    assert.match(out,/return g.rw\(cell\)/);
    assert.deepEqual(discover(r,[{...row,offset:ROM+offset+1}]),[]);
    assert.deepEqual(discover(r,[{...row,operands:[index+1]}]),[]);
    for(const [at,value,width=2] of [
        [handler+6,0x0440],[handler+18,0xd807],[handler+20,0x6809],[handler+26,0xe008],
        [handler+32,ROM+special+4*index,4],[handler+48,0x2001],[vx,0x4700],[vx0,0x4708],[half+8,0x6091],
        [slot,ROM+callback,4],[callback+4,0x8809],[callback+18,0xd80c],[callback+72,0x4318],
        [callback+76,0x7011],[callback+88,arg+4,4],[callback+92,arg,4]
    ]){
        const bad=Buffer.from(r);if(width===4)bad.writeUInt32LE(value,at);else bad.writeUInt16LE(value,at);
        assert.deepEqual(discover(bad,[row]),[],"unexpected special nomination for "+at.toString(16));
    }
    if(process.argv.includes("--jvm")){
        const dir=fs.mkdtempSync(path.join(os.tmpdir(),"script-special-call-"));
        try{
            const file=path.join(dir,"Probe.java");
            fs.writeFileSync(file,`package com.gba2apk.game;
class Probe {
    public static void main(String[] args){
        for(int mode=0;mode<=9;mode++){
            Game g=new Game(); int[] r=g.R;
            r[0]=${c.tableEnd}; r[1]=${c.cell}; r[4]=0x02000100; r[13]=0x03000400; r[14]=${c.link};
            g.words.put(0,${c.caller});
            g.words.put(r[4]-r[13]+8,${c.cursor});
            g.words.put(r[4]-r[13]+92,${c.base});
            g.words.put(r[4]-r[13]+96,${c.end});
            int cell=r[1],site=${c.site};
            if(mode==1)r[0]++;
            if(mode==2){r[1]+=4;cell+=4;}
            if(mode==3)r[14]++;
            if(mode==4)g.words.put(0,${c.caller}+2);
            if(mode==5)g.words.put(r[4]-r[13]+8,${c.cursor}+1);
            if(mode==6)g.words.put(r[4]-r[13]+92,${c.base}+4);
            if(mode==7)g.words.put(r[4]-r[13]+96,${c.end}+4);
            if(mode==8)r[4]+=1;
            if(mode==9)site+=2;
            int result=NativeScriptSpecialCall.read(g,cell,site);
            if(g.proved!=(mode==0?1:0)||g.fallback!=(mode==0?0:1)||
                result!=(mode==0?(${c.callback}^16):1234))throw new AssertionError("mode "+mode);
        }
    }
}
class Game {
    int[] R=new int[16]; int proved,fallback;
    java.util.Map<Integer,Integer> words=new java.util.HashMap<>();
    int copyStackWord(int d){return words.getOrDefault(d,-1);}
    int readProvedCartWord(int a,int v){proved++;return v^16;}
    int rw(int a){fallback++;return 1234;}
}
`+out.replace("package com.gba2apk.game;",""));
            execFileSync(path.join(process.env.JAVA_HOME??"",process.env.JAVA_HOME?"bin/java":"java"),[file],{stdio:"inherit"});
        }finally{fs.rmSync(dir,{recursive:true,force:true});}
    }
}
console.log("PASS two relocated selected script SPECIAL callbacks with 36 malformed controls"+(process.argv.includes("--jvm")?", JVM guard/fallback/overlay":""));
