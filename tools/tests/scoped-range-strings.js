"use strict";
const assert=require("node:assert/strict"),ROM=0x08000000;
const {armReferenceCopyBody,scopedStringCopies}=require("../bounded-scalar-fields");
function fixture(d){
    const b=Buffer.alloc(0x1800),ctor=0x300+d,site=0x500+d,veneer=0x800+d,
        arm=0xa00+d,ram=0x03001000+d,alloc=0x980+d,src=0xc00+d;
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,ops)=>ops.forEach((op,i)=>h(p+2*i,op));
    const bl=(p,t)=>{const v=t-p-4;h(p,0xf000|(v>>12&2047));h(p+2,0xf800|(v>>1&2047));};
    const lit=(p,q)=>h(p,0x4a00|(q-((p+4)&~3))/4);
    const armCode=armReferenceCopyBody(),wrapper=ram+4*(armCode.length-4);
    seq(ctor,[0xb570,0x0006,0x000d,0x1a54,0x2c0f,0xd80e,0x6800,0x2c01,0xd007,0x2c00,0xd112,
        0x2300,0x6074,0x5503,0xbc70,0xbc01,0x4700,0x780b,0x7003,0x6830,0xe7f5,
        0x2380,0x05db,0x429c,0xd20a,0x1c60]);
    bl(ctor+0x34,alloc);seq(ctor+0x38,[0x60b4,0x6030,0x0022,0x0029]);bl(ctor+0x40,veneer);
    seq(ctor+0x44,[0x6830,0xe7e6,0x4801]);bl(ctor+0x4a,alloc+4);
    seq(alloc,[0x4770,0x46c0,0x4770]);
    seq(veneer,[0x4778,0xe7fd]);w(veneer+4,0xe51ff004);w(veneer+8,wrapper);
    armCode.forEach((op,i)=>w(arm+4*i,op));
    const values=["Hi 123","Span Nine","Tail 12345"];
    const p0=site,p1=site+0x40,p2=site+0x80;
    const add=(p,pool,begin,s)=>{bl(p,ctor);w(pool,ROM+begin+s.length);b.write("!"+s+"?\0",begin-1,"ascii");};
    lit(p0-10,p0+0x20);seq(p0-8,[0x2300,0x1f91,0x4668,0x9500]);
    add(p0,p0+0x20,src+1,values[0]);
    lit(p1-24,p1+0x28);seq(p1-22,[0x3bff,0x469c,0x0011,0x4b22,0x4466,0x4668,0x50e6,0x3909,0x2300,0xad02,0x9500]);
    add(p1,p1+0x28,src+25,values[1]);
    lit(p2-12,p2+0x28);seq(p2-10,[0x0011,0x2300,0x4668,0x390a,0x9500]);
    add(p2,p2+0x28,src+49,values[2]);
    const bank={source:ROM+arm,dest:ram,bytes:armCode.length*4,
        instructions:armCode.map((_,i)=>({width:4,thumb:false,offset:4*i}))};
    return {b,ctor,site,veneer,arm,alloc,src,values,bank};
}
for(const d of [0,0x100]){
    const {b,ctor,site,veneer,arm,alloc,src,values,bank}=fixture(d);
    const obtain=(x=b,banks=[bank])=>scopedStringCopies(x,banks).strings;
    const expected=values.map((text,i)=>({address:ROM+src+1+i*24,bytes:text.length,text}));
    assert.deepEqual(obtain(),expected,"only ASCII span, not prefix, neighbor or NUL");
    assert.deepEqual(obtain(b,[]),[],"no typed executable bank");
    assert.deepEqual(obtain(b,[{...bank,instructions:bank.instructions.filter(x=>x.offset!==24)}]),[],
        "one ARM instruction missing from typed bank");
    const word=(x,p,v)=>x.writeUInt32LE(v>>>0,p),half=(x,p,v)=>x.writeUInt16LE(v,p);
    const bads=[
        x=>half(x,ctor+0x22,0x7813), // wrong source byte
        x=>half(x,ctor+0x24,0x7043), // wrong destination STRB
        x=>half(x,ctor+0x1a,0x5502), // terminator value not the proved zero
        x=>word(x,arm+0x40,0xe1a00000), // incomplete ARM copy
        x=>word(x,veneer+8,bank.dest), // not the ARM wrapper entry
    ];
    for(const mutate of bads){const x=Buffer.from(b);mutate(x);assert.deepEqual(obtain(x),[]);}
    let x=Buffer.from(b);x[src+26]=0;
    assert.deepEqual(obtain(x),[expected[0],expected[2]],"embedded NUL is not part of ASCII span");
    x=Buffer.from(b);half(x,site-6,0x1f51);
    assert.deepEqual(obtain(x),expected.slice(1),"changed start/end derivation");
}
console.log("PASS three Thumb span shapes, two relocations, exact text byte counts, and typed nested ARM negatives");
for(let i=0;i<2;i++){
    const {b,veneer,bank,src}=fixture(i*0x100),p=0x700+i*0x100,pool=p+0x40,
        h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p),seq=(p,...ops)=>ops.forEach((v,n)=>h(p+2*n,v));
    const text=i===0?" > ":" / ",addr=src+0x90,lp=p-0x6e;
    seq(p-0x9c,0xb5f0,0x464e,0x4657,0x4645,0x46de,0xb5e0,0xb09b,0xab0a,0x9308,0x2300,0xae08,0x7233,0x6073);
    h(lp,0x4b00|((pool-((lp+4)&~3))/4));w(pool,ROM+addr);seq(lp+2,0x4699,0x4653,0x4682);
    const d=(veneer-p-4)>>1;
    seq(p-6,0x1840,0x2203,0x4649,0xf000|((d>>11)&2047),0xf800|(d&2047),0x2200,0x4640,0x6833,0x6077,0x55da);
    b.write(text+"\0",addr,"ascii");
    const pull=x=>scopedStringCopies(x,[bank]).strings.find(q=>q.address===ROM+addr);
    assert.deepEqual(pull(b),{address:ROM+addr,bytes:3,text});
    for(const [at,v] of [[lp+2,0x4698],[p-4,0x2204],[p+12,0x55d9],[addr,0x2061],[addr+2,0x0120]]){
        const c=Buffer.from(b);c.writeUInt16LE(v,at);assert.equal(pull(c),undefined);
    }
}
console.log("PASS exact short-string separator appends and excluded adjacent bytes across two relocations");
for(let i=0;i<2;i++){
    const {b,ctor,bank,src}=fixture(i*0x100),p=0x700+i*0x100,pool=p+0x40,addr=src+0x96;
    const h=(p,v)=>b.writeUInt16LE(v,p),seq=(p,...ops)=>ops.forEach((v,n)=>h(p+2*n,v));
    const bl=(p,q)=>{const d=(q-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    seq(p-20,0x6a62,0x3324,0x429a,0xd018);
    h(p-12,0x4a00|((pool-((p-8)&~3))/4));b.writeUInt32LE(ROM+addr+5,pool);
    seq(p-10,0x2300,0x1f51,0x4668,0xad02,0x9500);bl(p,ctor);
    seq(p+4,0x0020,0x30a9,0x30ff,0x4669);bl(p+12,ctor);
    b.write("Panel\0nearby",addr,"ascii");
    const got=()=>scopedStringCopies(b,[bank]).strings.find(x=>x.address===ROM+addr);
    assert.deepEqual(got(),{address:ROM+addr,bytes:5,text:"Panel"});
    h(p-8,0x1f91);assert.equal(got(),undefined);
}
console.log("PASS exact five-byte stack-backed button labels without reading the NUL");
for(let i=0;i<2;i++){
    const {b,veneer,bank,alloc}=fixture(i*0x100),p=0x1100+i*0x40,form=p-0x15c,pool=p+0x40,addr=0x1300+i*0x80;
    const h=(p,v)=>b.writeUInt16LE(v,p),seq=(p,...ops)=>ops.forEach((v,n)=>h(p+2*n,v));
    const bl=(p,q)=>{const d=(q-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    seq(form,0xb5f0,0x2324,0x4657,0x4682,0x46de,0x464e,0x4645,0x4453,0x469b,0x2300,
        0xb5e0,0x6a46,0xb0a7,0x9311,0x930f,0x930e,0x9310,0xac12,0xad18,0x455e,0xd100);
    seq(p-14,0x6836,0x455e,0xd000,0xe000,0x2238,0x4900|((pool-(p&~3))/4),0x0028);
    b.writeUInt32LE(ROM+addr,pool);bl(p,veneer);
    seq(p+4,0x4653,0x681b,0x4650,0x6c1b);seq(alloc,0x4718);bl(p+12,alloc);
    seq(p+16,0x0006,0x2806,0xd100);
    seq(p+30,0x2201,0x632a,0x2200);seq(p+38,0x636a,0x681b,0x9a0f,0x606a);
    const words=[0,0,0,4,1,2,8,i?192:256,0,0,0,0,0,i];
    words.forEach((v,j)=>b.writeUInt32LE(v,addr+4*j));b.writeUInt32LE(0x7fffffff,addr+56);
    const got=()=>scopedStringCopies(b,[bank]).copies.find(x=>x.source===ROM+addr);
    assert.deepEqual(got()?.words,words);assert.equal(got().destDisp,96);assert.equal(got().returnLink,ROM+p+5);
    b.writeUInt32LE(0x080000c0,addr+20);assert.equal(got(),undefined);
    b.writeUInt32LE(2,addr+20);h(form+36,0xad19);assert.equal(got(),undefined);
}
console.log("PASS exact stack-owned scalar defaults and excluded neighboring record");
for(let i=0;i<2;i++){
    const {b,ctor,bank,src}=fixture(i*0x100),p=0x1000+i*0x40,s=p+0x2dc,ready=src+0xc0,go=ready+8,pool=p+0x100;
    const h=(p,v)=>b.writeUInt16LE(v,p),seq=(p,...ops)=>ops.forEach((v,n)=>h(p+2*n,v));
    const bl=(a,q)=>{const d=(q-a-4)>>1;seq(a,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);b.writeUInt32LE(v,q);};
    lit(p-0xa2,3,pool,ROM+go+6);seq(p-0xa0,0x9304);lit(p-0x9e,3,pool+4,ROM+ready+6);seq(p-0x9c,0x9302);bl(p-0x9a,ctor);
    seq(p-12,0x2300,0x9a02);lit(p-8,1,pool+8,ROM+ready);seq(p-6,0xa810,0xad12,0x9510);bl(p,ctor);
    seq(s-12,0x2300,0x9a04);lit(s-8,1,s+0x50,ROM+go);seq(s-6,0xa810,0xae12,0x9610);bl(s,ctor);
    for(const at of [p,s])seq(at+4,0x4643,0x2107,0x17da,0x17fb,0x400a,0x4019,0x4442,0x19c9);
    const text=["LISTO?","  VA  "];
    b.write(text[0]+"\0",ready);b.write(text[1]+"\0",go);
    const pick=x=>scopedStringCopies(x,[bank]).strings.filter(x=>x.address===ROM+ready||x.address===ROM+go);
    assert.deepEqual(pick(b),[ready,go].map((a,j)=>({address:ROM+a,bytes:6,text:text[j]})));
    b[ready+6]=0x7f;assert.equal(pick(b).length,2); // copy writes its own terminator
    const wrongEnd=Buffer.from(b);wrongEnd.writeUInt32LE(ROM+ready+7,pool+4);
    assert.deepEqual(pick(wrongEnd),[{address:ROM+go,bytes:6,text:text[1]}]);
    h(p-0xa0,0x9305);assert.equal(pick(b).length,0);
}
console.log("PASS both relocated six-byte countdown labels and their exact stack-bound extents");
for(let i=0;i<2;i++){
    const {b,ctor,bank,src}=fixture(i*0x100),call=0x1100+i*0x40,
        object=44+4*i,slot=19+i,label=src+0x100,other=label+20,
        pool=call-0x20,birth=call-0xc0,writer=call-0x80,direct=call+0x60,directPool=direct+0x20;
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,...ops)=>ops.forEach((op,n)=>h(p+2*n,op));
    const bl=p=>{const d=(ctor-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(p,reg,at,val)=>{h(p,0x4800|(reg<<8)|((at-((p+4)&~3))/4));w(at,val);};
    const [str,litStr]=i?["D'Oro!","Next"]:['A"BC\\D',"Back"];
    b.write(str+"! not owned",label);b.write(litStr+"? not owned",other);
    seq(birth,0xab00|object+2,0x469b);
    const end=ROM+label+str.length;
    lit(writer,3,pool,end);h(writer+2,0x9300|slot);
    function caller(p,length){
        h(p-12,0x465b);
        seq(p-8,0x9300|object,0x1e11|(length<<6),0x2300,0xa800|object);bl(p);
    }
    caller(call,str.length);h(call-10,0x9a00|slot);
    caller(direct,litStr.length);lit(direct-10,2,directPool,ROM+other+litStr.length);
    const at=bank.dest+204,sites=rom=>scopedStringCopies(rom,[bank]).armSites.get(at)??[];
    const cases=sites(b);
    assert.equal(cases.length,2);
    assert.equal(scopedStringCopies(b,[bank]).strings.some(x=>x.address===ROM+label||x.address===ROM+other),false,
        "must not export either range as an unguarded global string");
    for(const [caseIndex,p,t,s,memo] of [[0,call,label,str,slot],[1,direct,other,litStr,-1]]){
        const item=cases[caseIndex],use=new Function('R','g','Program',
            `if(${item.guard}){${item.assignment.replace(".charAt(",".charCodeAt(")}return true;}return false;`);
        const P={NO_CARTRIDGE:true,ROM_LENGTH:b.length},R=Array(16).fill(0),sp=0x03005000,
            obj=sp+24+4*object,dst=obj+8,addr=ROM+t;
        R[13]=sp;R[14]=bank.dest+228;R[6]=obj;R[11]=dst;R[4]=s.length;R[5]=addr;
        const mem=new Map([[sp,dst],[sp+4,ROM+ctor+0x45],[sp+20,ROM+p+5],[obj,dst]]);
        if(memo>=0)mem.set(sp+24+4*memo,addr+s.length);
        const game={rw:a=>mem.get(a)??0,cond:x=>x===10};
        const set=j=>{R[0]=dst+j;R[1]=addr+j;R[2]=s.length-1-j;};
        for(let j=0;j<s.length;j++){
            set(j);assert.equal(use(R,game,P),true);assert.equal(R[3],s.charCodeAt(j));
            assert.equal(R[1],addr+j+1);assert.equal(R[0],dst+j);assert.equal(R[2],s.length-1-j);
        }
        set(s.length);assert.equal(use(R,game,P),false);
        for(const reg of [0,1,2,4,5,6,11,14]){
            set(0);const save=R[reg]++;assert.equal(use(R,game,P),false);R[reg]=save;
        }
        for(const word of mem.keys()){
            set(0);const save=mem.get(word);mem.set(word,save+4);assert.equal(use(R,game,P),false);mem.set(word,save);
        }
    }
    for(const [pos,value] of [[birth+2,0x469a],[call-8,0x9300|object+1],[writer+2,0x9300|slot+1],
        [call-6,0x1fd1],[label,0x8001]]){
        const m=Buffer.from(b);m.writeUInt16LE(value,pos);
        assert.equal(sites(m).some(x=>x.guard.includes(`==0x${(ROM+call+5).toString(16)}`)),false);
    }
}
console.log("PASS two disjoint stack-label callers, retained end provenance, exact bytes and original read fallback");
for(let i=0;i<2;i++){
    const {b,ctor,bank,src,alloc}=fixture(i*0x100),p=0x1100+i*0x40,peer=p-0x26,
        pool=p+0x60,begin0=src+0x100,begin1=begin0+12,open=alloc+0x18,draw=alloc+0x48,prime=alloc+0x60;
    const h=(a,v)=>b.writeUInt16LE(v,a),seq=(a,...ops)=>ops.forEach((op,n)=>h(a+2*n,op));
    const bl=(a,q)=>{const d=(q-a-4)>>1;seq(a,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(a,q,v)=>{h(a,0x4b00|((q-((a+4)&~3))/4));b.writeUInt32LE(v,q);};
    seq(p-0xdc,0xad16);lit(p-0xda,pool,ROM+begin0);
    seq(p-0xd8,0x9a0f,0x0019,0x0028,0x4698);bl(p-0xd0,open);
    seq(open,0x0003,0x3308,0xb570,0x0004,0x1e0d,0x6003,0xd00c,0x0008);
    lit(p-0x74,pool+4,ROM+begin1+4);seq(p-0x72,0x9305);
    seq(p-0x6c,0x4643,0x3306,0x9303);seq(p-0x5e,0xaf18);
    bl(p-0x5c,prime);h(prime,0x4770);h(draw,0x4770);
    seq(peer-10,0x9a03,0x2300,0x1f91,0x0028,0x602f);
    seq(p-10,0x9a05,0x2300,0x1f11,0x0028,0x602f);
    for(const [f,y,x] of [[peer,0x220c,0x210b],[p,0x2210,0x210e]]){
        bl(f,ctor);seq(f+4,0x0028,y,x);bl(f+10,draw);seq(f+14,0x6828,0x42b8,0xd003);
    }
    const names=i===0?["Stop: ","Back"]:["Score:","Again".slice(0,4)];
    b.write(names[0]+"outside",begin0);b.write(names[1]+"neighbor",begin1);
    const reduced=x=>scopedStringCopies(x,[bank]).armSites.get(bank.dest+204)??[];
    const links=[peer,p].map(q=>`==0x${(ROM+q+5).toString(16)}`);
    const cases=reduced(b);assert.equal(cases.length,2);
    assert.ok(links.every(link=>cases.some(c=>c.guard.includes(link))));
    assert.equal(scopedStringCopies(b,[bank]).strings.some(x=>[ROM+begin0,ROM+begin1].includes(x.address)),false);
    for(const [fn,text,start,slot] of [[peer,names[0],begin0,3],[p,names[1],begin1,5]]){
        const item=cases.find(c=>c.guard.includes(`==0x${(ROM+fn+5).toString(16)}`));
        const run=new Function("R","g","Program",`if(${item.guard}){${item.assignment.replace(".charAt(",".charCodeAt(")}return true;}return false;`);
        const source=ROM+start,R=Array(16).fill(0),sp=0x03005000,d=sp+120,owner=sp+112,
            P={NO_CARTRIDGE:true,ROM_LENGTH:b.length};
        const mem=new Map([[owner,d],[sp,d],[sp+4,ROM+ctor+0x45],[sp+20,ROM+fn+5],[sp+24+4*slot,source+text.length]]),g={rw:x=>mem.get(x)??0,cond:x=>x===10};
        R[13]=sp;R[14]=bank.dest+228;R[6]=owner;R[7]=d;R[4]=text.length;R[5]=source;
        const init=j=>{R[0]=d+j;R[1]=source+j;R[2]=text.length-1-j;};
        for(let j=0;j<text.length;j++){
            init(j);assert.ok(run(R,g,P));assert.equal(R[3],text.charCodeAt(j));assert.equal(R[1],source+j+1);
        }
        init(text.length);assert.equal(run(R,g,P),false,"exclude neighbor or NUL");
        for(const reg of [0,1,2,4,5,6,7,13,14]){
            init(0);R[reg]++;assert.equal(run(R,g,P),false);R[reg]--;
        }
        for(const [addr,value] of mem){
            init(0);mem.set(addr,value+4);assert.equal(run(R,g,P),false);mem.set(addr,value);
        }
    }
    for(const [a,v] of [[p-0x72,0x9304],[p-0x6a,0x3307],[p-0x5e,0xaf17],[p-2,0x602e],
        [peer+4,0x0020],[open,0x0001],[p+12,0xf800]]){
        const c=Buffer.from(b);c.writeUInt16LE(v,a);assert.equal(reduced(c).length,0);
    }
}
console.log("PASS both paired short dialog labels, stack owners, byte limits, and live mutation fallback");
for(const d of [0,0x82,0x84]){
    const {b,ctor,bank,src}=fixture(0),p=0x1300+d,peer=p-0x34,frame=p-0x25e,
        pool=0x1600,first=src+0x120,second=first+0x10,a=p+0x52,z=p+0x88,third=first+0x20,fourth=first+0x30+(d===0x82?2:d===0x84?1:0);
    const h=(a,v)=>b.writeUInt16LE(v,a),seq=(a,...ops)=>ops.forEach((op,n)=>h(a+2*n,op));
    const bl=(a,q)=>{const v=q-a-4;seq(a,0xf000|(v>>12&2047),0xf800|(v>>1&2047));};
    const lit=(a,q,t)=>{h(a,0x4a00|((q-((a+4)&~3))/4));b.writeUInt32LE(ROM+t,q);};
    seq(frame,0xb5f0,0x4645,0x4657,0x464e,0x46de,0xb5e0,0x0007,0x4b00,0x4698,0x781b,
        0xb0a1,0x37bd,0x0005,0x37ff,0xac1a,0xae1c,0x2b00,0xd100,0xe000|(((peer-10-frame-40)>>1)&2047));
    lit(peer-10,pool,first+4);lit(p-14,pool+4,second+5);
    seq(peer-8,0x2300,0x1f11,0x0020,0x961a);
    seq(p-16,0x238a);seq(p-12,0x009b,0x1f51,0x0020,0x18ef,0x2300,0x961a);
    seq(p+36,0x2378,0x469b,0x3b08,0x469a,0x2300,0x4699,0x3303,0x9301,0x4643,0x781b,
        0x2706,0x2b00,0xd000,0xe709);
    seq(a-18,0x23a5,0x009b,0x4698);lit(a-12,pool+8,third+6);seq(a-10,0x2300,0x1f91,0x0020,0x44a8,0x961a);
    seq(z-18,0x23c0,0x009b,0x4698);lit(z-12,pool+12,fourth+7);seq(z-10,0x2300,0x1fd1,0x0020,0x44a8,0x961a);
    const labels=d?["Post","St'ay","Supper","Letters"]:["Past","Fresh","Return","Copy me"];
    for(const [i,q,s,y,x] of [[0,peer,first,0x2258,0x2160],[1,p,second,0x2260,0x2170],
        [2,a,third,0x4652,0x2160],[3,z,fourth,0x2170,0x4640]]){
        bl(q,ctor);seq(q+4,i<2?0x0038:0x4640,0x0021);bl(q+8,0x1620);
        seq(q+12,0x981a,0x42b0,0xd003,0x68a1,0x3101);bl(q+22,0x1624);
        seq(q+26,[0x0038,0x0038,0x4640,0x465a][i],y,x);bl(q+32,0x1628);b.write(labels[i]+"! neighbor",s);
    }
    const sites=x=>scopedStringCopies(x,[bank]).armSites;
    const pick=x=>sites(x).get(bank.dest+204)??[];
    const late=x=>[27,32,34,42,47].flatMap(k=>sites(x).get(bank.dest+4*k)??[]);
    const cases=pick(b);assert.equal(cases.length,(fourth&1)?4:3);
    assert.equal(scopedStringCopies(b,[bank]).strings.some(s=>[ROM+first,ROM+second,ROM+third,ROM+fourth].includes(s.address)),false);
    for(const [i,q,s] of [[0,peer,first],[1,p,second],[2,a,third],[3,z,fourth]]){
        if(i===3&&!(fourth&1))continue;
        const c=cases[i],src=ROM+s,n=labels[i].length,sp=0x03005000,dst=sp+136,R=Array(16).fill(0);
        const P={NO_CARTRIDGE:true,ROM_LENGTH:b.length},mem=new Map([[sp,dst],[sp+4,ROM+ctor+0x45],
            [sp+8,sp+128],[sp+16,dst],[sp+20,ROM+q+5],[sp+128,dst]]);
        const use=new Function("R","g","Program",`if(${c.guard}){${c.assignment.replace(".charAt(",".charCodeAt(")}return true;}return false;`);
        const g={rw:a=>mem.get(a)??0,cond:x=>x===10};
        R[13]=sp;R[14]=bank.dest+228;R[6]=sp+128;R[4]=n;R[5]=src;
        const set=j=>{R[0]=dst+j;R[1]=src+j;R[2]=n-1-j;};
        for(let j=0;j<n;j++){set(j);assert.equal(use(R,g,P),true);assert.equal(R[3],labels[i].charCodeAt(j));assert.equal(R[1],src+j+1);}
        set(n);assert.equal(use(R,g,P),false);
        for(const r of [0,1,2,4,5,6,13,14]){set(0);R[r]++;assert.equal(use(R,g,P),false);R[r]--;}
        for(const [a,value] of mem){set(0);mem.set(a,value+4);assert.equal(use(R,g,P),false);mem.set(a,value);}
    }
    for(const [a,value] of [[frame+28,0xac1b],[frame+36,0xe000],[p-2,0x951a],[p-10,0x1f11],
        [peer+10,0xf800],[p+14,0x42b8],[p+34,0xf800]]){
        const c=Buffer.from(b);c.writeUInt16LE(value,a);assert.equal(pick(c).length,0);
    }
    for(const [x,v] of [[a-18,0x23a4],[z-8,0x1f91],[a+4,0x0038],[z+10,0xf800],[p+62,0xe700]]){
        const c=Buffer.from(b);c.writeUInt16LE(v,x);assert.equal(pick(c).length,2);
    }
    const lane=late(b),ranges=(fourth&1)?[]:(fourth&3)?[[0,2,5,10],[2,2,3,10],[4,2,1,10],[6,1,1,1]]:
        [[0,4,3,10],[4,2,-2147483648,2],[6,1,-2147483648,4]];
    assert.equal(lane.length,ranges.length);
    for(const [i,[offset,width,count,cc]] of ranges.entries()){
        const src=ROM+fourth,sp=0x03005000,dst=sp+136,R=Array(16).fill(0),
            P={NO_CARTRIDGE:true,ROM_LENGTH:b.length},
            mem=new Map([[sp,dst],[sp+4,ROM+ctor+0x45],[sp+8,sp+128],[sp+16,dst],[sp+20,ROM+z+5],[sp+128,dst]]);
        const item=lane[i],use=new Function("R","g","Program",`if(${item.guard.replace('0x80000000','-2147483648')}){${item.assignment}return true;}return false;`);
        let flags=cc;
        const g={rw:a=>mem.get(a)??0,cond:x=>x===flags};
        Object.assign(R,{0:dst+offset,1:src+offset,2:count,4:7,5:src,6:sp+128,13:sp,14:bank.dest+228});
        assert.equal(use(R,g,P),true);
        assert.equal(R[3],b.readUIntLE(fourth+offset,width));
        assert.equal(R[1],src+offset+(width===1?0:width));
        R[1]=src+offset;flags^=1;assert.equal(use(R,g,P),false);flags=cc;
        R[1]=src+7;R[0]=dst+7;assert.equal(use(R,g,P),false,"no reads at the first adjacent byte");
        R[1]=src+offset;R[0]=dst+offset;R[2]++;assert.equal(use(R,g,P),false);
    }
    const blocked=Buffer.from(b);blocked[second+1]=0;assert.equal(pick(blocked).length,(fourth&1)?3:2);
    const c=p-0x8e,m=p-0x5e,branch=z+42,fifth=first+0x50,sixth=first+0x60;
    seq(branch-6,0x464b,0x2b00,0xd100,0xe000|(((c-20-branch-4)>>1)&2047));
    seq(c-20,0x23db,0x009b,0x4698);lit(c-14,pool+16,fifth+4);
    seq(c-12,0x2300,0x1f11,0x44a8,0x0020,0x961a,0x370b);bl(c,ctor);
    seq(c+4,0x0021,0x4640);bl(c+8,0x1620);seq(c+12,0x00ff,0x0020);bl(c+16,0x162c);
    seq(c+20,0x003a,0x4640,0x2160);bl(c+26,0x1628);
    seq(m-18,0x23f6,0x009b,0x469c);lit(m-12,pool+20,sixth+4);
    seq(m-10,0x4465,0x1f11,0x2300,0x0020,0x961a);bl(m,ctor);
    seq(m+4,0x0021,0x0028);bl(m+8,0x1620);seq(m+12,0x0020);bl(m+14,0x162c);
    seq(m+18,0x003a,0x2170,0x0028,0x3208);bl(m+26,0x1628);seq(m+30,0xe078);
    b.write("Here! neighbor",fifth);b.write("Away? neighbor",sixth);
    const existing=cases.length;
    assert.equal(pick(b).length,existing+2);
    const e=frame+0x42,f=frame+0x76,seventh=first+0x70,eighth=first+0x81;
    seq(frame+40,0x681a,0x23b6,0x005b,0x5cd3,0x4699,0x2b00,0xd100,0xe0f3);
    lit(e-10,0x14a0,seventh+4);seq(e-8,0x2300,0x1f11,0x0020,0x961a);
    seq(f-16,0x238a);lit(f-14,0x14a4,eighth+7);seq(f-12,0x009b,0x1fd1,0x0020,0x18ef,0x2300,0x961a);
    for(const [q,y,x] of [[e,0x2270,0x2160],[f,0x2278,0x2170]]){
        bl(q,ctor);seq(q+4,0x0038,0x0021);bl(q+8,0x1620);
        seq(q+12,0x981a,0x42b0,0xd003,0x68a1,0x3101);bl(q+22,0x1624);
        seq(q+26,0x0038,y,x);bl(q+32,0x1628);
    }
    b.write("Then! neighbor",seventh);b.write("Forward neighbor",eighth);
    assert.equal(pick(b).length,existing+4);
    const path=Buffer.from(b);path.writeUInt16LE(0xd101,frame+52);assert.equal(pick(path).length,existing+2);

    for(const [off,k] of [[branch,0xe000],[m+16,0xf800],[c+24,0x2170]]){
        const wrong=Buffer.from(b);wrong.writeUInt16LE(k,off);assert.equal(pick(wrong).length,existing+2);
    }

}
console.log("PASS eight scoped short ranges through R7 and R8, two Thumb-pool alignments, saved frame ownership and strict fallback");
