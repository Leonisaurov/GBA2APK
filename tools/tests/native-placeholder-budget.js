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

function bufferedFixture(z,direct){
    const f=messageFixture(z),{at,H,W,V,row}=f;
    const L=(p,q)=>{const d=q-p-4;H(p,0xf000|(d>>12&2047),0xf800|(d>>1&2047));},
        lit=(p,i,q,v)=>{H(p,0x4800|(i<<8)|((q-((p+4)&~3))/4));W(q,v);},
        op=(v,p)=>W(0x1100+4*v,at(p)|1),
        producer=0x1300-14,copy=0x1b00,half=0x1b40,get=0x1b70,proc=0x1bc0,
        wait=0x1c00,fan=0x1c30,waitFan=0x1c60,slots=0x1d00,table=0x1d60,leaf=0x1e00,
        buffer=f.dest-72,alt=direct?0x1430:0x1400;
    op(20,proc);op(21,wait);op(22,fan);op(23,waitFan);
    V(producer,20,0,2,64,12);W(producer+5,at(alt));V(producer+9,21,22,1,0,23);
    H(proc,0xb510,0x6881,0x780c,0x3101,0x6081);L(proc+10,half);H(proc+14,0x0400,0x0c00);
    L(proc+18,get);H(proc+22,0x0400,0x0c00);lit(proc+26,1,proc+56,at(slots));
    H(proc+28,0x00a4,0x1864,0x6822,0x210b,0x4341);lit(proc+38,0,proc+60,at(table));
    H(proc+40,0x1809,0x1c10);L(proc+44,copy);H(proc+48,0x2000,0xbc10,0xbc02,0x4708);
    H(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    H(get,0xb510,0x0400,0x0c04,0x1c20);H(get+12,0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708);
    H(copy,0xb500,0x1c03,0xe002,0x701a,0x3301,0x3101,0x780a,0x1c10,0x28ff,0xd1f8,0x20ff,0x7018,0x1c18,0xbc02,0x4708);
    H(wait,0xb500,0x4903);L(wait+4,half);H(wait+8,0x2001,0xbc02,0x4708);
    H(waitFan,0xb500,0x4903);L(waitFan+4,half);H(waitFan+8,0x2001,0xbc02,0x4708);
    H(fan,0xb500);L(fan+2,half);H(fan+6,0x0400,0x0c00);L(fan+10,get);H(fan+14,0x2000,0xbc02,0x4708);
    for(const [i,p] of [buffer,buffer+32,buffer+52].entries()){
        W(slots+4*i,p);W(f.vector+8+4*i,at(leaf+8*i)|1);
        lit(leaf+8*i,0,leaf+8*i+4,p);H(leaf+8*i+2,0x4770);
    }
    H(0x1740,0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
        0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708);
    V(0x1355,21); // original nickname child yields immediately after MESSAGE
    const bytes=direct?[253,1,3,253,2,255]:[3,253,2,255];
    V(alt,...bytes);
    const root={...row,bytes,source:at(alt),bufferedNameProducer:at(producer)};
    if(direct)Object.assign(root,{kind:undefined,direct:true,ctx:0x03007180,parent:at(producer+4)});
    return {...f,root,buffer,producer,slots,copy,fan,alt};
}
let fd02Checks=0;
for(const [z,direct] of [[0,true],[0x300,false]]){
    const f=bufferedFixture(z,direct),p=transport.prepare(f.r,f.root,()=>false);
    t.ok(p);t.equal(p.buffered.buffer,f.buffer);t.equal(p.size.maxOutput,direct?19:12);
    for(const mutate of [f=>f.V(f.producer+1,1),f=>f.W(f.slots,f.buffer+1),f=>f.W(f.slots+4,f.buffer+31),
        f=>f.H(f.copy+18,0xd1f9),f=>f.V(f.alt,252),f=>f.root.bufferedNameProducer+=2]){
        const bad=bufferedFixture(z,direct);mutate(bad);t.equal(transport.prepare(bad.r,bad.root,()=>false),null);
    }
    t.equal(transport.prepare(f.r,f.root,()=>true),null);
    if(!direct){const bad=bufferedFixture(z,direct);bad.H(bad.fan+6,0x4000);t.equal(transport.prepare(bad.r,bad.root,()=>false),null);}
    const j=transport.emit(p,"buffered",direct?{plan:0,index:3}:null),dir=fs.mkdtempSync(path.join(os.tmpdir(),"native-fd02-"));
    const q=p.proof;
    try{
        const file=path.join(dir,"Test.java");
        fs.writeFileSync(file,[
            'import java.util.*;class Test {',
            'static class NativeScriptRecords{static boolean allowed=true;static boolean ownerMatches0(Game g,int i){return i==3&&allowed;}}',
            'static class Game{int[] R=new int[16]; Map<Integer,Integer> ram=new HashMap<>(),over=new HashMap<>();',
            'int reads;boolean copyStackWordAvailable(int d){return ram.containsKey(R[13]+d);}',
            'int copyStackWord(int d){return ram.getOrDefault(R[13]+d,-1);}',
            'int readProvedCartByte(int p,int b){reads++;return over.getOrDefault(p,b);}}',
            'static void require(boolean ok){if(!ok)throw new AssertionError();}',
            'static void put(Game g,int a,int v){int s=(a&3)*8,w=g.ram.getOrDefault(a&~3,0);g.ram.put(a&~3,w&~(255<<s)|(v<<s));}',
            ...j,'public static void main(String[] args){Game g=new Game();int[] r=g.R;',
            'int sp=0x03007100,c=sp+128; r[13]=sp;g.ram.put(sp+16,c);g.ram.put(sp+24,c);',
            `int at=${p.source},dest=${q.dest},site=${q.copySites[0]},buf=${p.buffered.buffer};r[4]=dest;r[5]=at;r[14]=${p.links[0]};`,
            `g.ram.put(c,${direct?0x100:0x101});g.ram.put(c+8,${p.cursor});g.ram.put(c+12,${p.ret});`,
            `g.ram.put(c+92,${p.base});g.ram.put(c+96,${p.end});g.ram.put(c+100,${p.source});`,
            `g.ram.put(sp,${p.busy});`,
            ...[8,12,20,28].map((x,i)=>`g.ram.put(sp+${x},${p.links[i]});`),
            `g.ram.put(${q.save2},0x02003000);put(g,0x02003000,17);put(g,0x02003001,255);`,
            'require(!bufferedPermit(g,at,site));require(g.reads==0);',
            'for(int i=0;i<10;i++)put(g,buf+i,23);put(g,buf+10,255);require(bufferedPermit(g,at,site));',
            'put(g,buf+10,1);put(g,buf+11,255);require(!bufferedPermit(g,at,site));put(g,buf+10,255);',
            'put(g,buf+5,253);require(!bufferedPermit(g,at,site));put(g,buf+5,23);',
            'put(g,buf,255);require(!bufferedPermit(g,at,site));put(g,buf,23);',
            ...(direct?['NativeScriptRecords.allowed=false;require(!bufferedPermit(g,at,site));NativeScriptRecords.allowed=true;',
                'int d=c+256;for(int j=0;j<=100;j+=4)g.ram.put(d+j,g.ram.getOrDefault(c+j,0));g.ram.put(sp+16,d);g.ram.put(sp+24,d);require(!bufferedPermit(g,at,site));g.ram.put(sp+16,c);g.ram.put(sp+24,c);']:[]),
            ...(direct?[`g.ram.put(${q.save2},dest);put(g,dest,17);put(g,dest+1,255);require(!bufferedPermit(g,at,site));g.ram.put(${q.save2},0x02003000);`]:[]),
            'r[14]++;require(!bufferedPermit(g,at,site));r[14]--;',
            'r[4]++;require(!bufferedPermit(g,at,site));r[4]--;',
            'g.ram.put(sp+24,c+4);require(!bufferedPermit(g,at,site));g.ram.put(sp+24,c);',
            'g.over.put(at+1,252);require(!bufferedPermit(g,at,site));r[5]++;require(!bufferedPermit(g,at+1,site));g.over.clear();',
            'require(bufferedPermit(g,at+1,site));',
            'r[5]=buf;int n=g.reads;require(!bufferedPermit(g,buf,site)&&bufferedReadDefault(g,buf,site)==-1&&g.reads==n);',
            '}}'
        ].join("\n"));
        const run=spawnSync("java",[file],{encoding:"utf8"});
        t.equal(run.status,0,run.stderr||String(run.error||""));fd02Checks+=direct?16:13;
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log(`native FD02 transport: direct acquisition and compact nickname, 15 structural denials, ${fd02Checks} JVM guards`);

const menus=require("../menu-text-lowering");
{
    const f=bufferedFixture(0,true),r={...f.root,extended:true},parent=r.parent,
        buffer={kind:"buffer-starter-species",offset:r.bufferedNameProducer,operands:[0,0x4002]},
        msg={kind:"message",offset:parent,opcode:12,params:[4],target:r.handler+1,operands:[r.source]},
        wait={kind:"message-wait",offset:parent+5},
        bind={base:r.base,end:r.end,runner:r.runner},
        reward={...bind,kind:"starter-reward-suffix",offset:buffer.offset-5,give:{frontier:buffer.offset-5},
            buffer,records:[{},buffer,msg,wait],direct:{offset:parent,source:r.source,cursor:wait.offset}},
        launch={...bind,offset:parent-500,ctx:r.ctx};
    const nominated=menus.directRewardMessage(reward,launch);
    t.deepEqual(nominated,Object.fromEntries(Object.keys(nominated).map(k=>[k,r[k]])));
    for(const bad of [{runner:r.runner+2},{base:r.base+4},{end:r.end+4},{ctx:r.ctx+1},{offset:parent}])
        t.equal(menus.directRewardMessage(reward,{...launch,...bad}),null);
    const old={parent:parent-100,source:r.source+512,bytes:[1,255]},prior=[old],g={admitted:prior,rows:[r]};
    const scopes={backgroundMessageScopes:[g],finalizeBackgroundMessageSources:(fence,verify)=>
        menus.finalizeBackgroundMessageSources([g],new Map(),fence,verify,()=>false,f.r)};
    t.equal(menus.qualifyDirectRewardMessage(scopes,nominated,()=>true,()=>true),null);
    t.equal(g.admitted,prior);
    t.equal(menus.qualifyDirectRewardMessage(scopes,nominated,()=>false,()=>false),null);
    t.equal(g.admitted,prior);
    g.rows.push({...r});t.equal(menus.qualifyDirectRewardMessage(scopes,nominated,()=>false,()=>true),null);g.rows.pop();
    t.equal(g.admitted,prior);
    const selected=menus.qualifyDirectRewardMessage(scopes,nominated,()=>false,(q,i)=>q.source===r.source&&i===0);
    t.ok(selected);t.equal(g.admitted,prior);
    const owner={plan:0,index:1},raw=[msg.opcode,...[0,1,2,3].map(i=>(msg.operands[0]>>>(8*i))&255)],
        plan={byteOwnerCode:[()=>"",()=>""],commandStarts:new Set([parent]),callbacks:new Map([[r.base+4*msg.opcode,msg.target]]),
            bytes:new Map(raw.map((v,i)=>[parent+i,v])),byteOwners:new Map(raw.map((_,i)=>[parent+i,1]))};
    plan.byteOwners.set(parent+3,0);
    t.equal(menus.retainDirectRewardMessage(scopes,reward,nominated,selected,plan,owner),false);
    t.equal(g.admitted,prior);
    plan.byteOwners.set(parent+3,1);
    plan.bytes.set(parent+4,7);
    t.equal(menus.retainDirectRewardMessage(scopes,reward,nominated,selected,plan,owner),false);
    plan.bytes.set(parent+4,raw[4]);
    t.equal(menus.retainDirectRewardMessage(scopes,reward,nominated,selected,plan,owner),true);
    t.equal(g.admitted[0],old);t.deepEqual(g.admitted[1].scriptOwner,owner);
    t.equal(menus.retainDirectRewardMessage(scopes,reward,nominated,selected,plan,owner),false);
}
console.log("PASS direct reward renderer: original launch identity, reversible proof, exact pointer-lane owner and retained prior scopes");

{
    const f=bufferedFixture(0,false),r={...f.root,extended:true},parent=r.parent,raw=[4,0,...[0,1,2,3].map(j=>r.source>>>(8*j)&255),8,4];
    const records=[{offset:parent,opcode:4,target:0x08001601,kind:"literal-word",params:[1,4],operands:[0,r.source]},
        {offset:parent+6,opcode:8,target:0x08001641,kind:"standard",params:[1],operands:[4]},{},{},{},{}];
    const nick={kind:"starter-nickname-no",messageSource:r,menu:{offset:parent,child:r.child,cart:r.cart,records}};
    const old={parent:parent+100,source:r.source+512,bytes:[1,255]},prior=[old],g={admitted:prior,rows:[r]};
    const scopes={backgroundMessageScopes:[g],finalizeBackgroundMessageSources:(fence,direct,compact)=>
        menus.finalizeBackgroundMessageSources([g],new Map(),fence,direct,compact,f.r)};
    t.equal(menus.qualifyNicknameMessage(scopes,{...r,direct:true},()=>false,()=>true),null);
    t.equal(menus.qualifyNicknameMessage(scopes,{...r,child:r.child+4},()=>false,()=>true),null);
    t.equal(g.admitted,prior);
    const selected=menus.qualifyNicknameMessage(scopes,r,()=>false,()=>true);
    t.ok(selected);t.equal(g.admitted,prior);
    const owner={plan:0,index:1},plan={byteOwnerCode:[()=>"",()=>""],standard:new Map([[r.cart,r.child]]),
        commandStarts:new Set([parent,parent+6]),callbacks:new Map(records.slice(0,2).map(x=>[r.base+4*x.opcode,x.target])),
        bytes:new Map(raw.map((v,i)=>[parent+i,v])),byteOwners:new Map(raw.map((_,i)=>[parent+i,1]))};
    plan.standard.set(r.cart,r.child+4);t.equal(menus.retainNicknameMessage(scopes,nick,selected,plan,owner),false);
    plan.standard.set(r.cart,r.child);plan.byteOwners.set(parent+7,0);
    t.equal(menus.retainNicknameMessage(scopes,nick,selected,plan,owner),false);plan.byteOwners.set(parent+7,1);
    t.equal(menus.retainNicknameMessage(scopes,nick,selected,plan,owner),true);
    t.equal(g.admitted[0],old);t.deepEqual(g.admitted[1].scriptOwner,owner);
}
console.log("PASS compact nickname renderer custody: exact parent LOADWORD/CALLSTD owner, standard child, prior rows preserved");

function packedOptionFixture(z,kind){
    const f=kind==="rival"?messageFixture(z):bufferedFixture(z,kind!=="nickname");
    if(kind==="rival"){f.root={...f.row,extended:true,rivalIntro:true,bytes:[253,6,3,255]};f.V(0x1400,...f.root.bytes);}
    const {at,V,H,W,root}=f,helper=0x2000,caller=0x2100,entry=0x2200,bank=0x2300,
        mode=0x03006500+z,saved=0x0200a000+z,slot=0x03006504+z,arena=0x0200b000+z;
    const L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        lit=(p,i,q,v)=>{H(p,0x4800|(i<<8)|((q-((p+4)&~3))/4));W(q,v);};
    L(f.body+12,helper);
    H(helper,0xb530,0xb084,0x0600,0x0e00,0x2500);lit(helper+10,3,helper+64,mode);
    H(helper+12,0x2401,0x4020,0x781a,0x2102,0x4249,0x4011,0x4301,0x7019);
    L(helper+28,caller);H(helper+32,0x0600,0x0e00,0x2800,0xd115);
    H(caller,0xb500);lit(caller+2,0,caller+24,saved);H(caller+4,0x8800,0x28ff,0xd11c);
    lit(caller+10,1,caller+28,slot);H(caller+12,0x7808,0x2800,0xd106,0x2003,0xe018);
    lit(caller+32,2,caller+76,arena);
    H(caller+34,0x7809,0x00c8,0x1840,0x0080,0x1880,0x7940,0x28ef,0xd906,0x3010,0x0600,0x0e00);
    L(caller+56,helper);H(caller+60,0x0600,0x0e00);L(caller+64,entry);H(caller+68,0x0600,0x0e00,0xbc02,0x4708);
    H(entry,0xb500,0x0400,0x0c01,0x0c42,0x2001,0x4001,0x0089,0x2a4b,0xd808);lit(entry+18,0,entry+32,at(bank));
    H(entry+20,0x1810,0x7800,0x4108,0x210f,0x4008,0xe002);H(entry+36,0x2003,0xbc02,0x4708);
    V(bank,...Array(76).fill(0x31),255);V(bank+75,0x12);
    return {...f,root,helper,caller,entry,bank};
}
for(const [z,kind] of [[0,"direct"],[0x300,"direct"],[0,"nickname"],[0x300,"nickname"],[0,"rival"],[0x300,"rival"]]){
    const f=packedOptionFixture(z,kind),run=(f,prot=()=>false)=>{
        const row={...f.root,transport:transport.prepare(f.r,f.root,()=>false)};
        if(kind==="direct")return transport.preparePackedTextOption(f.r,row,prot);
        const ctx=0x03007500+z;
        if(kind==="nickname")return transport.preparePackedTextOption(f.r,row,prot,ctx);
        const {base,end,runner,parent,source,child,cart,childCursor,continuation,handler}=row,offset=parent-2,
            field={base,end,runner,ctx},reward={},
            records=[{}, {}, {kind:"message",offset:child,target:handler|1,operands:[0]}, {}, {}, {}],
            d={kind:"starter-rival-dialogue",base,end,runner,offset,reward,
                approach:{kind:"starter-rival-approach",frontier:offset,reward},
                intro:{parent,source,child,cart,childCursor,continuation,records},
                introText:{source,width:row.bytes.length,placeholders:[6]},
                records:[{},records[0],records[1]],remove:{offset:continuation}};
        t.equal(transport.preparePackedTextOption(f.r,row,prot,field),null);
        t.equal(transport.preparePackedTextOption(f.r,row,prot,{...field,runner:runner+2},d),null);
        t.equal(transport.preparePackedTextOption(f.r,row,prot,field,{...d,introText:{...d.introText,placeholders:[6,2]}}),null);
        t.equal(transport.preparePackedTextOption(f.r,row,prot,field,{...d,remove:{offset:continuation+1}}),null);
        return transport.preparePackedTextOption(f.r,row,prot,field,d);
    },p=run(f);
    t.ok(p);t.equal(p.site,f.at(f.entry+22));t.equal(p.bytes.length,76);t.equal(p.bytes.at(-1),0x12);
    for(const edit of [x=>x.H(x.entry+14,0x2a4c),x=>x.H(x.entry+22,0x7801),x=>x.V(x.bank+75,0x34),
        x=>x.H(x.caller+44,0x7900),x=>x.H(x.helper+24,0x4012),x=>x.H(x.entry+24,0x4109),
        x=>x.root.ctx=0x03007ffc]){
        const other=packedOptionFixture(z,kind);edit(other);if(kind==="direct"||other.root.ctx===undefined)t.equal(run(other),null);
    }
    t.equal(run(f,(a,n)=>a===p.bank&&n===76),null);
    t.deepEqual(transport.emitPackedTextOption(p),[]);
    const code=transport.emitPackedTextOption(p,{plan:0,index:1}),dir=fs.mkdtempSync(path.join(os.tmpdir(),"native-packed-option-"));
    try{
        const a=path.join(dir,"Test.java"),[l0,l1,l2,l3,l4,l5]=p.links,n=p.name;
        fs.writeFileSync(a,[
            "import java.util.*; class Test {",
            "static class Game {int[] R=new int[16];Map<Integer,Integer> m=new HashMap<>();boolean owns=true;int reads;",
            "int copyStackWord(int p){return m.getOrDefault(R[13]+p,-1);}int rb(int p){return m.getOrDefault(p,-1);}",
            "int rh(int p){return rb(p);} int readProvedCartByte(int p,int b){reads++;return b;}}",
            "static class NativeScriptRecords{static boolean ownerMatches0(Game g,int i){return i==1&&g.owns;}}",
            'static void eq(int a,int b){if(a!=b)throw new AssertionError(a+"!="+b);}',
            ...code,
            "public static void main(String[] z){Game g=new Game();int[] r=g.R;int sp=0x03007300;",
            `int ctx=${p.ctx},bank=${p.bank},a=${p.actorArena}+5;r[13]=sp;r[0]=bank+46;r[2]=46;r[3]=${p.mode};r[4]=1;r[14]=${l0};`,
            `g.m.put(sp,${l0});g.m.put(sp+4,${l1});g.m.put(sp+32,${l2});g.m.put(sp+36,${l3});`,
            `g.m.put(sp+40,ctx);g.m.put(sp+44,${l4});g.m.put(sp+48,ctx);g.m.put(sp+52,${l5});`,
            `g.m.put(ctx,${p.direct?256:257});g.m.put(ctx+8,${p.cursor});g.m.put(ctx+92,${p.base});g.m.put(ctx+96,${p.end});`,
            ...(!p.direct?[`g.m.put(ctx+12,${p.ret});g.m.put(ctx+100,${p.source});`]:[]),
            `g.m.put(${p.mode},1);g.m.put(${p.savedOption},255);g.m.put(${p.actorSlot},0);g.m.put(a,92);`,
            ...(p.rival?[`g.m.put(ctx,258);g.m.put(ctx+16,${p.ret});eq(${n}(g,r[0]),-1);g.m.put(ctx,257);`,
                `g.m.put(ctx+100,${p.source+1});eq(${n}(g,r[0]),-1);g.m.put(ctx+100,${p.source});`]:[]),
            `eq(${n}(g,r[0]),49);g.m.put(a,93);eq(${n}(g,r[0]),-1);r[1]=4;eq(${n}(g,r[0]),49);`,
            `g.owns=false;eq(${n}(g,r[0]),-1);g.owns=true;g.m.put(sp+48,ctx+4);eq(${n}(g,r[0]),-1);g.m.put(sp+48,ctx);`,
            `g.m.put(${p.actorSlot},16);eq(${n}(g,r[0]),-1);g.m.put(${p.actorSlot},0);g.m.put(${p.savedOption},254);eq(${n}(g,r[0]),-1);`,
            `g.m.put(${p.savedOption},255);r[2]=75;r[0]=bank+75;g.m.put(a,151);eq(${n}(g,r[0]),18);`,
            `r[2]=76;r[0]=bank+76;g.m.put(a,153);eq(${n}(g,r[0]),-1);eq(g.reads,3);`,
            "}}"
        ].join("\n"));
        const run=spawnSync("java",[a],{encoding:"utf8"});
        t.equal(run.status,0,run.stderr||String(run.error||""));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("native packed actor text class: direct, nickname and FD06 rival intro, two relocations each, with structural and JVM denials");

function mixedFixture(z){
    const f=bufferedFixture(z,true),root=f.root,{source,parent,base,end,runner,bufferedNameProducer:p}=root;
    const bytes=[253,6,3,253,2,255],ids=[3,4,5],fmt=[41,42,43];
    f.V(f.alt,...bytes); root.bytes=bytes;
    const b={kind:"buffer-rival-starter-species",offset:p,opcode:20,target:f.at(0x1bc0)|1,params:[1,2],operands:[0,0x4002]},
        m={kind:"message",offset:parent,opcode:12,target:root.handler|1,params:[4],operands:[source]},
        w={kind:"message-wait",offset:parent+5,opcode:21,target:f.at(0x1c00)|1,params:[],operands:[]};
    const q=inspect(f.r,{body:f.at(f.body)});
    root.mixedRival={kind:"starter-rival-dialogue",base,end,runner,offset:p-15,frontier:parent+6,
        approach:{kind:"starter-rival-approach",frontier:p-15},buffer:b,records:[null,null,null,null,null,b,m,w],
        alternatives:ids.map(species=>({species})),direct:{offset:parent,source,cursor:parent+5},
        directText:{source,width:bytes.length,end:source+bytes.length,placeholders:[6,2]}};
    const names=ids.map((id,i)=>{
        const loc=0x1d60+11*id,bytes=[fmt[i],0xff];f.V(loc,...bytes);return {id,source:f.at(loc),bytes};
    });
    root.mixedRivalBuffer={base,end,cursor:parent,destination:f.buffer,delta:0x1004,mode:0x03007000,
        slot:f.at(f.slots),slotSite:f.at(0x1bc0+32),glyphSite:f.at(0x1b00+12),copyReturn:f.at(0x1bc0+48)|1,
        runnerReturn:(runner+110)|1,save:q.save1,rows:names};
    return f;
}
for(const delta of [0,0x300]){
    const f=mixedFixture(delta),root=f.root,p=transport.prepare(f.r,root,()=>false),q=p?.proof;
    t.ok(p);t.equal(p.size.maxOutput,19);t.deepEqual(p.size.names.map(x=>x.id),[6,2]);
    t.equal(transport.prepare(f.r,{...root,mixedRival:undefined},()=>false),null);
    t.equal(transport.prepare(f.r,{...root,mixedRivalBuffer:undefined},()=>false),null);
    for(const edit of [
        f=>f.root.mixedRivalBuffer.cursor--,f=>f.root.mixedRivalBuffer.rows[0].bytes[0]++,
        f=>f.root.mixedRival.alternatives[0].species=33,f=>f.root.mixedRival.buffer.offset++,
        f=>f.root.mixedRival.records[7].offset--,f=>f.root.mixedRival.directText.width++,
        f=>{f.root.bytes[1]=2;f.root.bytes[4]=6;f.V(f.alt,...f.root.bytes);},
        f=>{f.root.bytes[1]=1;f.V(f.alt,...f.root.bytes);}
    ]){
        const x=mixedFixture(delta);edit(x);t.equal(transport.prepare(x.r,x.root,()=>false),null,edit.toString());
    }
    t.equal(transport.prepare(f.r,root,a=>a===q.defaultMale.source),null);
    t.equal(transport.prepare(f.r,root,a=>a===q.defaultOther.source),null);
    const code=transport.emit(p,"mixed",{plan:0,index:3}),deny=transport.emit(p,"missing",null),
        dir=fs.mkdtempSync(path.join(os.tmpdir(),"native-fd06-fd02-"));
    try{
        const file=path.join(dir,"Test.java"),b=p.buffered.buffer,sp=0x03007100,
            [a,bb]=q.copySites,s1=0x02010000,s2=0x02020000,rival=s1+q.rivalOffset,delta=p.mixedRival.species.delta;
        fs.writeFileSync(file,[
            "import java.util.*; class Test {",
            "static class NativeScriptRecords{static boolean owned=true;static boolean ownerMatches0(Game g,int i){return i==3&&owned;}}",
            "static class Game{int[] R=new int[16]; Map<Integer,Integer> m=new HashMap<>(), data=new HashMap<>();",
            "int reads;int copyStackWord(int a){return m.getOrDefault(R[13]+a,-1);}",
            "boolean copyStackWordAvailable(int a){return m.containsKey(R[13]+a);}",
            "int readProvedCartByte(int p,int b){reads++;return data.getOrDefault(p,b);}}",
            "static void req(boolean ok,String s){if(!ok)throw new AssertionError(s);}",
            "static void put(Game g,int a,int v){int s=(a&3)*8,w=g.m.getOrDefault(a&~3,0);g.m.put(a&~3,w&~(255<<s)|(v<<s));}",
            ...code,...deny,
            `static void frame(Game g,int sh){int sp=${sp}, c=${p.ctx};g.R[13]=sp;g.m.put(sp+sh+16,c);g.m.put(sp+sh+24,c);`,
            `g.m.put(c,256);g.m.put(c+8,${p.cursor});g.m.put(c+92,${p.base});g.m.put(c+96,${p.end});g.m.put(sp+sh,${p.busy});`,
            ...[8,12,20,28].map((o,i)=>`g.m.put(sp+sh+${o},${p.links[i]});`)," }",
            "public static void main(String[] v){Game g=new Game();int[] r=g.R;frame(g,0);",
            `int a=${a},b=${b},s=${p.source},dest=${q.dest},rival=${rival},male=${q.defaultMale.source},other=${q.defaultOther.source};r[4]=dest;r[5]=s;r[14]=${p.links[0]};`,
            `g.m.put(${q.save1},${s1});g.m.put(${q.save2},${s2});put(g,${p.mixedRival.species.mode},0);`,
            `put(g,${s1+delta},3);put(g,${s1+delta+1},0);put(g,${s2+8},0);put(g,rival,21);put(g,rival+1,255);`,
            "put(g,b,99);put(g,b+1,255);req(!mixedPermit(g,s,a)&&g.reads==0,\"stale buffer\");",
            "put(g,b,41);req(mixedPermit(g,s,a),\"custom rival\");req(!missingPermit(g,s,a),\"missing owner\");",
            "put(g,rival,255);req(mixedPermit(g,s,a),\"male default\");",
            `put(g,${s2+8},1);req(mixedPermit(g,s,a),\"other default\");put(g,${s2+8},0);`,
            `put(g,${s1+delta},4);req(!mixedPermit(g,s,a),\"species swap\");put(g,${s1+delta},3);`,
            "g.data.put(male,91);req(!mixedPermit(g,s,a),\"decline disputed default\");g.data.clear();",
            "NativeScriptRecords.owned=false;req(!mixedPermit(g,s,a),\"external owner\");NativeScriptRecords.owned=true;",
            `int sp=${sp};frame(g,12);g.m.put(sp,dest);g.m.put(sp+4,s+2);g.m.put(sp+8,${q.nestedLR});r[5]=male;r[14]=${q.nestedLR};`,
            "req(mixedReadDefault(g,male,a)==42,\"verified recursive rival default\");",
            `g.m.put(sp+4,s+5);req(mixedReadDefault(g,male,a)==-1,\"FD02 cannot borrow FD06\");g.m.put(sp+4,s+2);`,
            "r[5]=other;req(mixedReadDefault(g,other,a)==-1,\"gender exact\");",
            `put(g,${s2+8},1);req(mixedReadDefault(g,other,a)==45,\"other default\");`,
            "put(g,b,42);req(mixedReadDefault(g,other,a)==-1,\"stale while recursive\");put(g,b,41);",
            "r[4]++;req(mixedReadDefault(g,other,a)==-1,\"mismatched dst\");r[4]--;NativeScriptRecords.owned=false;",
            "req(mixedReadDefault(g,other,a)==-1,\"owner false recursive\");}}"
        ].join("\n"));
        const result=spawnSync("java",[file],{encoding:"utf8"});
        t.equal(result.status,0,result.stderr||String(result.error||""));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("mixed FD06 + FD02 direct transport: two relocations, separate default/rival buffer grants and real JVM validation");
for(const delta of [0,0x300]){
    const f=mixedFixture(delta),r={...f.root,extended:true},d=r.mixedRival,b=r.mixedRivalBuffer,p=r.parent,
        field={base:r.base,end:r.end,runner:r.runner,ctx:r.ctx,mode:0x03001000+delta},m=d.records[6];
    Object.assign(b,{kind:"rival-starter-buffer-copy",rival:d});
    const n=menus.directRivalMessage(d,field,b);
    t.ok(n);t.equal(n.mixedRivalBuffer,b);t.equal(n.ctx,field.ctx);
    for(const shift of [{runner:field.runner+2},{ctx:field.ctx+1},{end:field.end+4}])
        t.equal(menus.directRivalMessage(d,{...field,...shift},b),null);
    t.equal(menus.directRivalMessage(d,field,{...b,rival:{...d}}),null);
    t.equal(menus.directRivalMessage(d,field,{...b,cursor:b.cursor+1}),null);
    const prev=[{parent:p-200,source:r.source+200,bytes:[22,255]}],g={admitted:prev,rows:[r]},
        menu={backgroundMessageScopes:[g],finalizeBackgroundMessageSources:(fence,choose)=>
            menus.finalizeBackgroundMessageSources([g],new Map(),fence,choose,()=>false,f.r)};
    const yes=()=>true,no=()=>false;
    t.equal(menus.qualifyDirectRewardMessage(menu,n,no,yes),null);
    t.equal(menus.qualifyDirectRivalMessage(menu,n,yes,yes),null);
    t.equal(menus.qualifyDirectRivalMessage(menu,n,no,no),null);
    g.rows.push({...r});
    t.equal(menus.qualifyDirectRivalMessage(menu,n,no,yes),null);g.rows.pop();
    const selected=menus.qualifyDirectRivalMessage(menu,n,no,yes);
    t.ok(selected);t.equal(g.admitted,prev);
    const owner={plan:0,index:1},raw=[m.opcode,...[0,1,2,3].map(i=>r.source>>>(8*i)&255)],
        plan={byteOwnerCode:[()=>"",()=>""],commandStarts:new Set([p]),callbacks:new Map([[r.base+4*m.opcode,m.target]]),
            bytes:new Map(raw.map((v,i)=>[p+i,v])),byteOwners:new Map(raw.map((_,i)=>[p+i,1]))};
    const retain=()=>menus.retainDirectRivalMessage(menu,d,n,selected,plan,owner);
    for(let i=0;i<5;i++){
        plan.byteOwners.set(p+i,0);t.equal(retain(),false);plan.byteOwners.set(p+i,1);
        plan.bytes.set(p+i,256);t.equal(retain(),false);plan.bytes.set(p+i,raw[i]);
    }
    t.equal(menus.retainDirectRivalMessage(menu,{...d},n,selected,plan,owner),false);
    t.equal(retain(),true);t.equal(g.admitted[0],prev[0]);t.equal(g.admitted[1].scriptOwner,owner);
    t.equal(retain(),false);
}
console.log("PASS mixed direct menu qualification and exact pointer-byte retention in two relocations");
