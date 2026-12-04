"use strict";
const t=require("node:assert/strict"),{inspect,analyze,resolveNames}=require("../native-placeholder-budget"),B=0x08000000;
function fixture(z){
    const r=Buffer.alloc(0x3000),at=p=>B+z+p,H=(p,...vs)=>vs.forEach((x,i)=>r.writeUInt16LE(x,z+p+2*i)),W=(p,x)=>r.writeUInt32LE(x,z+p),
        V=(p,...v)=>v.forEach((x,i)=>r.writeUInt8(x,z+p+i)),L=(p,q)=>{const d=q-p-4;H(p,0xf000|(d>>12&2047),0xf800|(d>>1&2047));},
        lit=(p,i,q,v)=>{H(p,0x4800|(i<<8)|((q-((p+4)&~3))/4));W(q,v);};
    const body=0x400,expand=0x440,res=0x600,vector=0x700,other=0x780,player=0x790,rival=0x7a0,
        defaults=[0x900,0x920],dest=0x02001000+z,slotA=0x03001800+z,slotB=0x03001804+z,rivalOffset=0x442;
    H(body,0xb500,0x1c01);lit(body+4,0,body+24,dest);L(body+6,expand);H(body+10,0x2001);
    L(body+12,0x950);L(body+16,0x952);H(body+20,0xbc01,0x4700);
    H(expand,0xb530,0x1c04,0x1c0d,0x782a,0x3501,0x1c10,0x38fa,0x2805,0xd863,0x0080);
    lit(expand+20,1,expand+28,at(expand+0x20));H(expand+22,0x1840,0x6800,0x4687);
    [0xda,0xda,0x4c,0x38,0xda,0xe0].forEach((d,i)=>W(expand+0x20+4*i,at(expand+d)));
    H(expand+0x38,0x7828,0x3501);L(expand+0x3c,res);H(expand+0x40,0x1c01,0x1c20);L(expand+0x44,expand);
    H(expand+0x48,0x1c04,0xe7dc,0x7022,0x3401,0x782a,0x3501,0x7022);
    H(expand+0xe0,0x20ff,0x7020,0x1c20,0xbc30,0xbc02,0x4708);
    H(res,0xb500,0x280d,0xd808);lit(res+6,1,res+20,at(vector));H(res+8,0x0080,0x1840,0x6800);
    L(res+14,0x960);H(0x960,0x4700);H(res+18,0xe002);H(res+26,0xbc02,0x4708);
    W(vector,at(other)|1);W(vector+4,at(player)|1);W(vector+24,at(rival)|1);
    lit(other,0,other+4,dest+1000);H(other+2,0x4770);
    lit(player,0,player+8,slotB);H(player+2,0x6800,0x4770,0);
    H(rival,0xb500);lit(rival+2,0,rival+32,slotA);H(rival+4,0x6800);lit(rival+6,2,rival+36,rivalOffset);
    H(rival+8,0x1881,0x7808,0x28ff,0xd113);lit(rival+16,0,rival+40,slotB);H(rival+18,0x6800,0x7a00,0x2800,0xd10a);
    lit(rival+26,0,rival+44,at(defaults[0]));H(rival+28,0xe00d,0);lit(rival+48,0,rival+52,at(defaults[1]));
    H(rival+50,0xe002);H(rival+56,0x1c08,0xbc02,0x4708);
    V(defaults[0],42,43,44,0xff);V(defaults[1],45,46,0xff);
    return {r,at,H,V,W,body,expand,other,player,rival,vector,defaults,dest,rivalOffset};
}
for(const z of [0,0x300]){
    const f=fixture(z),p=inspect(f.r,{body:f.at(f.body)});
    t.equal(p.capacity,1000);t.equal(p.nestedLR,f.at(f.expand+0x48)|1);
    t.equal(p.defaultMale.source,f.at(f.defaults[0]));
    t.deepEqual(analyze([0xfd,6,...Array(297).fill(24),0xfd,1,0xff],p),
        {raw:302,maxOutput:312,names:[{id:6,continuation:2},{id:1,continuation:301}]});
    t.equal(analyze(Array(150).fill([0xfd,1]).flat().concat([0xff]),p),null); // raw short enough, output overflows
    for(const row of [[0xfc,1,0xff],[0xfd,2,0xff],[2,0xfd,0xff],[2,0xff,4,0xff],Array(513).fill(4)])
        t.equal(analyze(row,p),null);
    for(const edit of [
        f=>f.H(f.rival+14,0xd012),f=>f.H(f.rival+20,0x7a40),f=>f.W(f.rival+40,0x03001820),
        f=>f.W(f.other+4,f.dest+512),f=>f.W(f.vector+24,f.at(f.player)|1),
        f=>f.V(f.defaults[0],0xfc),f=>f.V(f.defaults[1],1,2,3,4,5,6,7,8,0xff),
        f=>f.W(f.rival+44,f.at(f.defaults[1])+1),f=>f.H(f.expand+0x48,0x1c24)
    ]){const x=fixture(z);edit(x);t.equal(inspect(x.r,{body:x.at(x.body)}),null,edit.toString());}
    const save1=0x02018000+z,save2=0x0200c000+z,ra=save1+p.rivalOffset,
        buf=new Map([[save2,20],[save2+1,0xff],[save2+8,0],[ra,38],[ra+1,0xff]]);
    const read=a=>buf.get(a)??0;
    t.deepEqual(resolveNames(p,{save1,save2,ids:[6,1]},read),
        {1:{type:"ram",source:save2,length:1},6:{type:"ram",source:ra,length:1}});
    buf.set(ra,0xff);
    t.deepEqual(resolveNames(p,{save1,save2,ids:[6]},read),{6:{type:"cartridge-default",source:f.at(f.defaults[0]),length:3}});
    buf.set(save2+8,1);
    t.deepEqual(resolveNames(p,{save1,save2,ids:[6]},read),{6:{type:"cartridge-default",source:f.at(f.defaults[1]),length:2}});
    buf.set(ra,0xfd);t.equal(resolveNames(p,{save1,save2,ids:[6]},read),null);
    buf.delete(save2+1);t.equal(resolveNames(p,{save1,save2,ids:[1]},read),null);
    t.equal(resolveNames(p,{save1:0x01fffffc,save2,ids:[6]},read),null);
}
console.log("native placeholder budget: two relocations, independent output capacity and RAM/default branches");

const transport=require("../native-placeholder-transport"),fs=require("node:fs"),os=require("node:os"),
    {spawnSync}=require("node:child_process"),path=require("node:path");
function messageFixture(z){
    const f=fixture(z),{at,H,W,V}=f;
    const L=(p,q)=>{const d=q-p-4;H(p,0xf000|(d>>12&2047),0xf800|(d>>1&2047));},
        lit=(p,i,q,v)=>{H(p,0x4800|(i<<8)|((q-((p+4)&~3))/4));W(q,v);};
    const base=0x1100,end=0x1200,parent=0x1300,child=0x1350,source=0x1400,cart=0x1580,
        ld=0x1600,std=0x1640,msg=0x1680,printer=0x16c0,ret=0x1700,word=0x1740,
        runner=0x1800,pool=0x187c,busy=0x03001200+z;
    for(const [op,fn] of [[4,ld],[8,std],[12,msg],[16,ret]])W(base+4*op,at(fn)|1);
    const bytes=[0xfd,6,3,0xfd,1,4,0xff];
    V(parent,4,0);W(parent+2,at(source));V(parent+6,8,4);W(cart,at(child));
    V(child,12,0,0,0,0,1,2,16);V(source,...bytes);
    H(ld,0xb530,0x1c04,0x68a0,0x7805,0x3001,0x60a0,0x1c20);
    L(ld+14,word);H(ld+18,0x00ad,0x3464,0x1964,0x6020,0x2000,0xbc30,0xbc02,0x4708);
    H(std,0xb500,0x1c02,0x6890,0x7801,0x3001,0x6090,0x0089);
    lit(std+14,0,std+40,at(cart-16));H(std+16,0x1809);lit(std+18,0,std+44,at(cart+4));
    H(std+20,0x4281,0xd203,0x6809,0x1c10);
    H(msg,0xb510,0x1c04);L(msg+4,word);H(msg+8,0x2800,0xd100,0x6e60);L(msg+14,printer);H(msg+18,0x2000,0xbc10,0xbc02,0x4708);
    H(printer,0xb510,0x1c01);lit(printer+4,4,printer+40,busy);
    H(printer+6,0x7820,0x2800,0xd109,0x1c08);L(printer+14,f.body);
    H(ret,0xb500);H(ret+6,0x2000,0xbc02,0x4708);
    H(runner,0xb510,0x1c04,0x7860,0x2801,0xd019);
    H(runner+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    L(runner+106,pool);H(runner+110,0x0600,0x0e00,0x2801,0xd1e3);H(pool,0x4708);
    const row={kind:"compact",parent:at(parent),child:at(child),source:at(source),handler:at(msg),runner:at(runner),
        expand:at(f.expand),busy,base:at(base),end:at(end),cart:at(cart),childCursor:at(child+5),continuation:at(parent+8),
        links:[at(f.body+11),at(printer+19),at(msg+19),at(runner+111)],bytes};
    return {...f,row};
}
for(const z of [0,0x300]){
    const f=messageFixture(z),p=transport.prepare(f.r,f.row,()=>false);
    t.ok(p);
    for(const tweak of [{cart:f.row.cart+4},{childCursor:f.row.childCursor+1},{continuation:f.row.continuation+1},
        {source:f.row.source+1},{busy:f.row.busy+1},{links:f.row.links.map(x=>x+2)},{bytes:[0xfd,6,0xff]}])
        t.equal(transport.prepare(f.r,{...f.row,...tweak},()=>false),null);
    t.equal(transport.prepare(f.r,f.row,a=>a===p.proof.defaultMale.source),null);
    const java=transport.emit(p,"rival");
    t.ok(java);t.equal(transport.emit(p,"invalid-name"),null);
    const d0=p.proof.defaultMale,d1=p.proof.defaultOther,q=p.proof;
    const header='import java.util.*;\nclass Test {\n'+
        'static class Game { int[] R=new int[16]; Map<Integer,Integer> mem=new HashMap<>(),overlay=new HashMap<>();\n'+
        'int reads=0; boolean copyStackWordAvailable(int d){return mem.containsKey(R[13]+d);}\n'+
        'int copyStackWord(int d){return mem.getOrDefault(R[13]+d,-1);}\n'+
        'int readProvedCartByte(int p,int b){reads++;return overlay.getOrDefault(p,b);}}\n'+
        'static void check(boolean t){if(!t)throw new AssertionError();}\n'+
        'static void put(Game g,int a,int v){int s=(a&3)*8,w=g.mem.getOrDefault(a&~3,0);g.mem.put(a&~3,w&~(255<<s)|(v<<s));}\n';
    const setup=[
        'public static void main(String[] argv){Game g=new Game();int sp=0x03007000,c=sp+128,a=0x02012000,b=0x02009000;',
        'g.R[13]=sp;g.mem.put(c,0x101);',
        'g.mem.put(c+8,'+p.childCursor+');g.mem.put(c+12,'+p.continuation+');',
        'g.mem.put(c+92,'+p.base+');g.mem.put(c+96,'+p.end+');g.mem.put(c+100,'+p.source+');',
        'g.mem.put(sp,'+p.busy+');g.mem.put(sp+16,c);g.mem.put(sp+24,c);',
        ...[8,12,20,28].map((d,i)=>'g.mem.put(sp+'+d+','+p.links[i]+');'),
        'g.mem.put('+q.save1+',a);g.mem.put('+q.save2+',b);a+='+q.rivalOffset+';',
        'put(g,a,31);put(g,a+1,255);put(g,b,41);put(g,b+1,255);put(g,b+8,0);',
        'int src='+p.source+',site='+q.copySites[0]+',name0='+d0.source+',name1='+d1.source+',dest='+q.dest+';',
        'g.R[4]=dest;g.R[5]=src;g.R[14]='+p.links[0]+';',
        'check(rivalPermit(g,src,site));g.overlay.put(src+2,0xfd);check(!rivalPermit(g,src,site));g.overlay.clear();',
        'put(g,a,0xfd);check(!rivalPermit(g,src,site));put(g,a,255);check(rivalPermit(g,src,site));',
        'g.overlay.put(name0,17);check(!rivalPermit(g,src,site));g.overlay.clear();',
        'g.R[13]=sp-12;g.mem.put(sp-12,dest);g.mem.put(sp-8,src+2);g.mem.put(sp-4,'+q.nestedLR+');',
        'g.R[5]=name0;g.R[14]='+q.nestedLR+';',
        'check(rivalReadDefault(g,name0,site)=='+d0.bytes[0]+');check(rivalReadDefault(g,name0,site+2)==-1);',
        'g.R[14]+=2;check(rivalReadDefault(g,name0,site)==-1);g.R[14]-=2;',
        'g.mem.put(sp-4,0);check(rivalReadDefault(g,name0,site)==-1);g.mem.put(sp-4,'+q.nestedLR+');',
        'g.mem.put(sp-8,src+5);check(rivalReadDefault(g,name0,site)==-1);g.mem.put(sp-8,src+2);',
        'g.R[4]=dest+1;check(rivalReadDefault(g,name0,site)==-1);g.R[4]=dest;',
        'put(g,a,31);check(rivalReadDefault(g,name0,site)==-1);int reads=g.reads;check(rivalReadDefault(g,a,site)==-1);check(g.reads==reads);',
        'put(g,a,255);put(g,b+8,1);check(rivalReadDefault(g,name0,site)==-1);g.R[5]=name1;check(rivalReadDefault(g,name1,site)=='+d1.bytes[0]+');',
        'g.overlay.put(name1,21);check(rivalReadDefault(g,name1,site)==-1);g.overlay.clear();',
        '}','}'];
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"native-rival-name-"));
    try{
        const file=path.join(dir,"Test.java");
        fs.writeFileSync(file,[header,...java,...setup].join("\n"));
        const run=spawnSync("java",[file],{encoding:"utf8"});
        t.equal(run.status,0,run.stderr||String(run.error||""));
        const menu=require("../menu-text-lowering"),maps=Array.from({length:13},()=>new Map());
        const candidate={...f.row,extended:true},group={rows:[candidate],admitted:[]};
        menu.finalizeBackgroundMessageSources([group],new Map(),()=>false,()=>false,()=>false,f.r);
        t.equal(group.admitted.length,0);
        menu.emit(dir,...maps,[group]);
        const out=path.join(dir,"NativeMenuText.java");
        const denied=fs.readFileSync(out,"utf8");
        t.match(denied,/backgroundMessageAt0\(Game g,int p,int site\)/);
        t.doesNotMatch(denied,/extendedMessage0_0Permit/);
        fs.unlinkSync(out);
        menu.finalizeBackgroundMessageSources([group],new Map(),()=>false,()=>false,()=>true,f.r);
        t.equal(group.admitted.length,1);
        menu.emit(dir,...maps,[group]);
        const admitted=fs.readFileSync(out,"utf8");
        t.match(admitted,/extendedMessage0_0Permit\(g,p,site\)/);
        t.match(admitted,/extendedMessage0_0ReadDefault\(g,p,site\)/);
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("native rival transport: real Java, both branches, RAM no-op, overlays and shifted recursive ownership");
