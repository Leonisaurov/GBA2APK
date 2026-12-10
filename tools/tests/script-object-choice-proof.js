"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),{discover,emitGate}=require("../script-object-choice-proof");
const R=0x08000000;
function fixture(delta){
    const rom=Buffer.alloc(0x3400),at=n=>R+n+delta,B=(p,v)=>rom.writeUInt8(v,p-R),
        H=(p,v)=>rom.writeUInt16LE(v,p-R),W=(p,v)=>rom.writeUInt32LE(v>>>0,p-R),
        seq=(p,v)=>v.forEach((x,i)=>H(p+2*i,x)),ln=(p,q)=>{
            const d=q-p-4;H(p,0xf000|((d>>12)&2047));H(p+2,0xf800|((d>>1)&2047));
        },lit=(p,r,q,v)=>{const d=(q-((p+4)&~3))/4;
            assert.ok(Number.isInteger(d)&&d>=0&&d<256);H(p,0x4800|(r<<8)|d);W(q,v);
        },hex=v=>"0x"+v.toString(16);
    const base=at(0x2600),runner=at(0x200),g=at(0x350),get=at(0x390),resolve=at(0x3c0),lookup=at(0x450),scan=at(0x490),
        interact=at(0x500),override=at(0x630),position=at(0x6c0),dispatch=at(0x710),lock=at(0x800),face=at(0x860),
        release=at(0x8b0),apply=at(0x910),wait=at(0x950),show=at(0x990),half=at(0xa00),word=at(0xa30),varGet=at(0xa70),
        setWait=at(0xa80),writeVar=at(0xa90),cond=at(0xaa0),compare=at(0xab0),state=at(0xac0),
        move=at(0x2400),last=at(0x2300),confirm=at(0x2200),table=at(0x2a00),entry=at(0x2a40),
        hdr=at(0x2b00),header=hdr+28,start=at(0x2c00),events=at(0x2c80),
        actor=0x02001000,save=0x03002000,headerRam=0x02002100,select=0x03003000,
        flags=0x02002200,angle=0x02002202;
    seq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20]);
    ln(runner+106,runner+120);H(runner+120,0x4708);
    seq(g,[0xb500,0x0600,0x0e00]);lit(g+6,1,g+32,actor);
    seq(g+8,[0x00c2,0x1812,0x0092,0x1852,0x7a10,0x7a51,0x7a92]);ln(g+22,get);seq(g+26,[0xbc02,0x4708]);
    seq(get,[0xb500,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12]);ln(get+14,resolve);seq(get+18,[0x6900,0xbc02,0x4708]);
    seq(resolve,[0xb510,0x0600,0x0e04,0x0609,0x0e0b,0x0612,0x0e12]);lit(resolve+14,0,resolve+48,save);
    seq(resolve+16,[0x6801,0x2005,0x5608,0x4298,0xd10e,0x2004,0x5608,0x4290,0xd10a,0x2001,0x0200,0x1809]);
    lit(resolve+40,0,resolve+52,headerRam);seq(resolve+42,[0x6840,0xe00a]);
    seq(resolve+56,[0x1c10,0x1c19]);ln(resolve+60,lookup);seq(resolve+64,[0x6840,0x6841,0x7802,0x1c20]);
    ln(resolve+72,scan);seq(resolve+76,[0xbc10,0xbc02,0x4708]);
    seq(lookup,[0x0400,0x0409]);lit(lookup+4,2,lookup+20,table);
    seq(lookup+6,[0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770]);
    seq(scan,[0xb530,0x1c0d,0x0600,0x0e04,0x0612,0x0e12,0x2100,0x4291,0xd20d,0x0048,0x1840,0x00c0,
        0x1943,0x7818,0x42a0,0xd101,0x1c18,0xe005,0x1c48,0x0600,0x0e01,0x4291,0xd3f1,0x2000,0xbc30,0xbc02,0x4708]);
    seq(interact,[0xb5f0,0x4647,0xb480,0x1c04,0x0609,0x0e0f,0x0612,0x0e12,0x4690,0x8820,0x8861,0x7922]);
    ln(interact+24,position);seq(interact+28,[0x0600,0x0e05,0x2d10,0xd008]);lit(interact+36,2,interact+164,actor);
    seq(interact+38,[0x00e9,0x1948,0x0080,0x1880,0x7a00,0x1c0e,0x28ff]);
    H(interact+100,0x7922);ln(interact+102,position);seq(interact+106,[0x0600,0x0e05,0x2d10,0xd015]);
    lit(interact+114,2,interact+164,actor);lit(interact+172,0,interact+224,select);H(interact+174,0x7005);
    lit(interact+176,4,interact+228,flags);lit(interact+178,1,interact+232,actor);
    seq(interact+180,[0x1970,0x0080,0x1840,0x7a00,0x8020]);lit(interact+190,0,interact+236,angle);
    seq(interact+192,[0x4641,0x8001,0x1c28]);ln(interact+198,g);seq(interact+202,[0x1c01,0x7820]);
    ln(interact+206,override);seq(interact+210,[0x1c01,0xbc08,0x4698,0xbcf0,0xbc02,0x4708]);
    seq(override,[0xb5f0,0x1c0c,0x0600,0x0e03]);lit(override+8,6,override+112,save);
    H(override+10,0x6835);lit(override+12,0,override+116,0x440);H(override+14,0x182a);
    seq(override+22,[0x7810,0x2833,0xd125,0x7851,0x2004,0x5628,0x4281,0xd120,
        0x7891,0x2005,0x5628,0x4281,0xd11b,0x78d0,0x4298,0xd118]);
    seq(override+104,[0x1c20,0xbcf0,0xbc02,0x4708]);
    seq(position,[0xb5f0,0x4647,0xb480,0x0400,0x0c07,0x0409,0x0c0e,0x0612,0x0e15,0x2400]);
    lit(position+20,0,position+52,actor);seq(position+22,[0x4680,0x00e0,0x1900,0x0080,0x4642,0x1881,0x7808,0x07c0]);
    seq(dispatch,[0xb5f0,0x4647,0xb480,0x1c06,0x0609,0x0e0d,0x46a8,0x0612,0x0e14,0x1c27,0x1c29,0x1c22]);
    ln(dispatch+24,interact);seq(dispatch+28,[0x2800,0xd115,0x1c30,0x1c29,0x1c22]);
    ln(dispatch+38,at(0x780));seq(dispatch+42,[0x2800,0xd10e,0x1c30,0x1c29,0x1c22]);
    seq(lock,[0xb510,0x1c04]);ln(lock+4,state);seq(lock+8,[0x2800,0xd001,0x2000,0xe01e]);
    lit(lock+16,2,lock+52,actor);lit(lock+18,0,lock+56,select);
    seq(lock+20,[0x7801,0x00c8,0x1840,0x0080,0x1880,0x7800,0x07c0,0x2800,0xd00c]);ln(lock+38,state);
    lit(lock+42,1,lock+60,at(0xbd1));H(lock+44,0x1c20);ln(lock+46,setWait);ln(lock+64,state);
    lit(lock+68,1,lock+84,at(0xbd5));H(lock+70,0x1c20);ln(lock+72,setWait);
    seq(lock+76,[0x2001,0xbc10,0xbc02,0x4708]);seq(setWait,[0x2202,0x7042,0x6041,0x4770]);
    H(face,0xb510);lit(face+2,2,face+48,actor);lit(face+4,0,face+52,select);
    seq(face+6,[0x7801,0x00c8,0x1840,0x0080,0x1884,0x7820,0x07c0,0x2800,0xd007]);
    ln(face+24,state);seq(face+28,[0x1c01,0x0609,0x0e09,0x1c20]);ln(face+36,state);
    seq(face+40,[0x2000,0xbc10,0xbc02,0x4708]);
    H(release,0xb510);ln(release+2,state);lit(release+6,4,release+80,actor);lit(release+8,0,release+84,select);
    seq(release+10,[0x7801,0x00c8,0x1840,0x0080,0x1901,0x7808,0x07c0,0x2800,0xd002,0x1c08]);
    ln(release+30,state);seq(release+34,[0x20ff,0x2100,0x2200]);ln(release+40,state);
    seq(release+44,[0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080,0x1900]);
    [58,62,66].forEach(n=>ln(release+n,state));seq(release+70,[0x2000,0xbc10,0xbc02,0x4708]);
    seq(apply,[0xb530,0x1c05]);ln(apply+4,half);ln(apply+12,varGet);ln(apply+24,word);
    lit(apply+34,1,apply+60,save);seq(apply+36,[0x680a,0x7951,0x7912]);
    seq(wait,[0xb510,0x1c04]);ln(wait+4,half);seq(wait+16,[0x0400,0x0c01,0x2900,0xd001]);
    seq(show,[0xb530,0x1c05]);ln(show+4,half);seq(show+8,[0x0400,0x0c00]);ln(show+12,varGet);
    seq(show+16,[0x1c04,0x0424,0x0c24,0x68a8,0x7801,0x3001,0x60a8,0x7802,0x3001,0x60a8,0x1c20]);
    ln(show+38,state);seq(show+42,[0x1c20,0x2100]);ln(show+46,state);seq(show+50,[0x2000,0xbc30,0xbc02,0x4708]);
    ln(writeVar+4,half);
    const tableView=new Map(),message=new Map();
    const op=(opcode,address,kind,arity,where=tableView)=>{W(base+4*opcode,address|1);if(kind)where.set(opcode,
        {target:address|1,kind,arity,...(kind==="goto-if"?{wordRead:word-R}:{})});};
    op(26,lock);op(27,face);op(28,writeVar,"var",2);op(29,compare,"compare",2);op(30,cond,"goto-if",2);
    op(31,at(0xb20),"literal-word",2,message);op(32,at(0xb30),"standard",1,message);
    op(33,release);op(34,at(0xb50),"end",0);op(35,apply);op(36,wait);op(37,show);
    W(table,entry);W(table+4,entry+4);W(entry,hdr);W(entry+4,header);W(header+4,events);
    B(events,4);W(events+4,start);const objectRows=new Map(),roots=[at(0x2000),at(0x2050),at(0x20a0)];
    const ids=[9,12,16],species=[71,27,132],assignments=[0x403a,0x403e,0x403f,0x4045],stage=0x4054;
    for(let i=0;i<4;i++){
        const row=start+24*i,o={localId:ids[i]??27,x:i<3?4+i:1,y:i<3?7:1,graphicsId:i<3?37:11,
            elevation:2,script:roots[i]??at(0x2110),flag:51+i};
        B(row,o.localId);B(row+1,o.graphicsId);H(row+4,o.x);H(row+6,o.y);B(row+8,o.elevation);
        W(row+16,o.script);H(row+20,o.flag);objectRows.set(row,o);
    }
    const msg=(p,source)=>{B(p,31);B(p+1,0);W(p+2,source);B(p+6,32);B(p+7,3);B(p+8,33);B(p+9,34);};
    const compareThen=(p,v,c,t)=>{B(p,29);H(p+1,stage);H(p+3,v);B(p+5,30);B(p+6,c);W(p+7,t);};
    for(let i=0;i<3;i++){
        const p=roots[i],other=(i+1)%3;B(p,26);B(p+1,27);
        [i,species[i],species[other],ids[other]].forEach((v,j)=>{B(p+2+5*j,28);H(p+3+5*j,assignments[j]);H(p+5+5*j,v);});
        compareThen(p+22,7,4,last);compareThen(p+33,6,1,confirm);msg(p+44,at(0x2460));
    }
    msg(last,at(0x2470));B(confirm,35);H(confirm+1,27);W(confirm+3,move);B(confirm+7,36);H(confirm+8,0);
    B(confirm+10,37);H(confirm+11,assignments[1]);B(confirm+13,15);B(confirm+14,8);
    const world={plans:[{base:table,groups:[0,1],offsets:[entry,entry+4],records:[[0,0],[0,events]],headerBegin:hdr,
        events:new Map([[events,{counts:[4,0,0,0],pointers:[start,0,0,0]}]]),objectRows}],
        sites:new Map([[lookup+10,"R[0]=NativeWorldLayout.group0(g,R[0]);"],
            [lookup+16,"R[0]=NativeWorldLayout.header0(g,R[1],R[0]);"]]),
        copies:new Map([false,true].map(t=>[at(0xc00)+(t?4:0),[`R[10]==${hex(save)}&&NativeWorldLayout.objectBurst0(g,g.rw(${hex(headerRam+4)}),g.rw(R[10]),256,${t})`]]))};
    const input={world,engine:{base,end:base+0x100,runner,catalog:{opcodes:tableView,kinds:message}},destination:{group:1,number:0,header}};
    return {rom,input,B,H,W,roots,ids,show,actor,confirm,dispatch,interact,override,get,resolve,lookup,start,at,events,position,header,species};
}
for(const delta of [0,0x360]){
    const f=fixture(delta),p=discover(f.rom,f.input);assert.ok(p);
    assert.equal(p.kind,"offline-object-choice-proof");
    assert.deepEqual(p.rows.map(x=>[x.localId,x.root,x.frontier,x.records.length]),
        f.ids.map((id,i)=>[id,f.roots[i],f.roots[i]+44,10]));
    assert.ok(p.rows.every(x=>x.records.every(r=>r.offset<x.frontier)));
    assert.equal(p.native.ramOverride,f.override);
    assert.equal(p.shared.afterConfirmMovement,f.confirm+10);
    assert.equal(p.shared.portrait.offset,f.confirm+10);
    assert.deepEqual(p.shared.portrait.params,[2,1,1]);
    assert.deepEqual(p.shared.portrait.readers.map(r=>[r.reg,r.src]),[[1,0],[2,0]]);
    assert.ok(!Object.hasOwn(p,"sites")&&!Object.hasOwn(p,"targets")&&!Object.hasOwn(p,"bytes"));
    if(process.argv.includes("--jvm")){
        const d=fs.mkdtempSync(path.join(os.tmpdir(),"object-choice-owner-")),n=p.native,
            gates=p.rows.map((row,j)=>emitGate(p,row)("owner"+j)).join("\n"),calls=p.rows.map((_,j)=>"owner"+j+"(g)"),
            select=n.selectedSlot&~3,last=n.lastTalked&~3,selectShift=8*(n.selectedSlot&3),lastShift=8*(n.lastTalked&3);
        try{
            const probe=path.join(d,"Probe.java");
            fs.writeFileSync(probe,`import java.util.*;
class Probe {
    ${gates}
    static boolean check(Game g,int i){switch(i){${calls.map((x,i)=>`case ${i}:return ${x};`).join("")}
        default:throw new AssertionError("unsupported row");}}
    public static void main(String[] args){
        int[] ids={${p.rows.map(r=>r.localId).join(",")}},roots={${p.rows.map(r=>r.root).join(",")}};
        for(int which=0;which<3;which++)for(int k=0;k<21;k++){
            Game g=new Game();int id=ids[which],root=roots[which],slot=2+which,s=0x02008000,
                actor=${n.arena}+36*slot,t=s+${n.templateOffset},saved=s+${n.overrideMetaOffset},
                pack=id|(${p.number}<<8)|(${p.group}<<16),meta=0x33|(${p.group}<<8)|(${p.number}<<16)|(id<<24);
            g.R[13]=0x03001000;g.put(${n.save},s);g.put(s+4,${p.group|(p.number<<8)});
            g.put(${n.headerRam+4},${p.events});g.put(${select},slot<<${selectShift});g.put(${last},id<<${lastShift});
            for(int i=0;i<16;i++)g.put(${n.arena}+36*i,0);
            g.put(actor,1);g.put(actor+8,pack);
            for(int i=0;i<${n.objectCount};i++)g.put(t+24*i,0);
            g.put(t+24*which,id);g.put(t+24*which+16,root);g.put(saved,0);
            switch(k){
                case 1:g.put(saved,meta^0x1000000);break; // unrelated override stays native
                case 2:g.put(s+4,0xfe);break;
                case 3:g.put(${n.headerRam+4},${p.events}+4);break;
                case 4:g.put(${last},(id+1)<<${lastShift});break;
                case 5:g.put(${select},(slot+1)<<${selectShift});break;
                case 6:g.put(${select},255<<${selectShift});break;
                case 7:g.put(actor,0);break;
                case 8:g.put(actor+8,pack^0x100);break;
                case 9:g.put(${n.arena},1);g.put(${n.arena}+8,pack);break;
                case 10:g.ram.remove(actor+8);break;
                case 11:g.put(saved,meta);break;
                case 12:g.ram.remove(saved);break;
                case 13:g.put(t+24*which+16,root+1);break;
                case 14:g.put(t+24*3,id);g.put(t+24*3+16,root);break;
                case 15:g.put(t+24*which,id+1);break;
                case 16:g.ram.remove(t+24*which+16);break;
                case 17:g.put(${n.save},0x0203f000);break;
                case 18:g.R[13]+=1;break;
                case 19:g.ram.remove(${select});break;
                case 20:g.ram.remove(t+24*3);break;
            }
            if(check(g,which)!=(k<=1))throw new AssertionError("row "+which+", gate control "+k);
            if(k<=1&&check(g,(which+1)%3))throw new AssertionError("crossed another object's scope");
        }
    }
}
class Game {
    final Map<Integer,Integer> ram=new HashMap<>();
    final int[] R=new int[16];
    void put(int address,int value){ram.put(address,value);}
    boolean copyStackWordAvailable(int offset){return ram.containsKey(R[13]+offset);}
    int copyStackWord(int offset){return ram.getOrDefault(R[13]+offset,-1);}
}
`);
            execFileSync("java",[probe],{stdio:"inherit"});
        }finally{fs.rmSync(d,{recursive:true,force:true});}
    }
    for(const mutate of [
        f=>f.input.world.copies.delete(f.at(0xc04)),f=>f.input.world.sites.delete(f.lookup+16),
        f=>f.H(f.get+18,0x6940),f=>f.H(f.resolve+36,0x0240),f=>f.B(f.events,5),
        f=>f.B(f.start+24,f.ids[0]),f=>f.H(f.interact+206,0x4700),f=>f.H(f.dispatch+28,0x2801),
        f=>f.H(f.position+32,0x0088),f=>f.H(f.roots[1]+5,0),f=>f.H(f.roots[1]+20,f.ids[1]),
        f=>f.H(f.roots[1]+15,f.species[1]),f=>f.W(f.roots[1]+40,f.at(0x2290)),
        f=>f.B(f.roots[1]+44,34),f=>f.H(f.confirm+11,0x4054),f=>f.H(f.show+28,0x780a),
        f=>f.input.destination.number=1,f=>f.H(f.override+24,0x2830),
    ]){
        const q=fixture(delta);mutate(q);assert.equal(discover(q.rom,q.input),null);
    }
}
console.log("PASS two relocated three-way object-choice receipts, no byte/target publication, 36 structural rejection controls"+
    (process.argv.includes("--jvm")?"; 126 JVM ownership cases, including RAM override and wrong actor/template":""));
