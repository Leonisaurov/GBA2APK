"use strict";
const z=require("node:assert/strict"),{discover,source}=require("../script-starter-acquisition"),R=0x08000000;
for(const [bias,op,id] of [[0,31,18],[0xa00,78,23]]){
    const r=Buffer.alloc(0x7000),p=n=>R+bias+n,
        b=(a,v)=>r.writeUInt8(v,a-R),h=(a,v)=>r.writeUInt16LE(v,a-R),w=(a,v)=>r.writeUInt32LE(v,a-R),
        o=(a,...v)=>v.forEach((x,i)=>h(a+2*i,x)),bl=(a,q)=>{const x=q-a-4;o(a,0xf000|((x>>12)&2047),0xf800|((x>>1)&2047));},
        lit=(a,i,c,v)=>{const x=c-((a+4)&~3);z(x>=0&&x<1024&&!(x&3));h(a,0x4800|(i<<8)|(x>>2));w(c,v);};
    const base=p(0x100),end=base+0x240,runner=p(0x500),half=p(0x680),word=p(0x700),push=p(0x800),add=p(0x880),
        a=p(0x900),copy=p(0xa00),ret=p(0xa80),bit=p(0xb00),bitFn=p(0xb80),bitGet=p(0xc00),ptr=p(0xd00),hi=ptr+0xb4,
        bound=p(0xe00),bx=p(0xe80),c7=p(0xf00),data=p(0x1000),limit=data+0x80,last=limit+0x40,
        parent=p(0x1800),child=p(0x1900),text=p(0x1980),cart=p(0x1a00),restore=p(0x1b00),knownSet=p(0x1c00),
        callAt=parent+8,live=0x02005000+bias,saved=live+2,
        ld=p(0x2200),std=p(0x2280),msg=p(0x2300),msgWait=p(0x2380),button=p(0x2400),rm=p(0x2480),dst=id+0x8000,src=dst+1;
    const native=[ld,std,msg,msgWait,button,ret,rm,a,copy,bit,bound];
    native.forEach((x,i)=>w(base+4*(op+i),x|1));
    const rec=(offset,i,kind,ops=[])=>{b(offset,op+i);return {offset,opcode:op+i,target:native[i]|1,kind,operands:ops};};
    const common={base,end,runner},result={rows:[{site:hi+10}]},remove={...common,half,offset:parent-3,frontier:parent,
        results:result,reader:{site:hi+10},hide:{answer:1},records:[rec(parent-3,6,"remove-selected-starter-object")]},
        custody={kind:"starter-post-remove-custody",remove,offset:parent,flag:7};
    w(parent+2,text);w(cart,child);
    const compact={...common,parent,continuation:callAt,child,cart,source:text,records:[
        {...rec(parent,0,"literal-word"),wordRead:word-R},rec(parent+6,1,"standard"),rec(child,2,"message"),
        rec(child+5,3,"message-wait"),rec(child+6,4,"button-wait"),rec(child+7,5,"return")]};
    const lifecycle={...common,records:[{}, {target:c7|1,kind:"save-replace-lifecycle-state"}]};
    const state={...common,offset:knownSet,frontier:knownSet+3,half,records:[rec(knownSet,9,"bit-set")]};
    rec(callAt,7,"call-restore-native-text-color");w(callAt+1,restore);
    rec(restore,8,"copy-native-text-color");h(restore+1,dst);h(restore+3,src);rec(restore+5,5,"return");
    rec(callAt+5,9,"bit-set");h(callAt+6,0x270);rec(callAt+8,9,"bit-set");h(callAt+9,0x100);
    o(a,0xb510,0x1c04);bl(a+4,word);o(a+8,0x1c01,0x1c20);bl(a+12,push);
    o(a+16,0x2000,0xbc10,0xbc02,0x4708);bl(std+28,push);
    o(push,0xb530,0x1c04,0x1c0d,0x68a1);bl(push+8,add);o(push+12,0x60a5,0xbc30,0xbc01,0x4700);
    o(add,0xb500,0x1c02,0x1c0b,0x7811,0x1c48,0x2813,0xdc09,0x0088,0x1c11,
        0x310c,0x1809,0x600b,0x7810,0x3001,0x7010,0x2000,0xe000,0x2001,0xbc02,0x4708);
    lit(c7,2,c7+32,saved);lit(c7+2,3,c7+36,live);
    o(c7+4,0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770);
    o(copy,0xb530,0x1c04);bl(copy+4,half);o(copy+8,0x0400,0x0c00);bl(copy+12,ptr);
    o(copy+16,0x1c05,0x1c20);bl(copy+20,half);o(copy+24,0x0400,0x0c00);bl(copy+28,ptr);
    o(copy+32,0x8800,0x8028,0x2000,0xbc30,0xbc02,0x4708);
    o(ptr,0xb570,0x0400,0x0c04,0x1c26);lit(ptr+8,0,ptr+40,0x3fff);
    o(ptr+10,0x4284,0xd804,0x2000);o(ptr+24,0x0420,0x2800,0xdb00|((hi-ptr-32)>>1));
    lit(hi,0,hi+24,data);lit(hi+2,3,hi+28,0xffff8000);o(hi+4,0x18f1,0x0089,0x1809,0x6808,0xbc70,0xbc02,0x4708);
    o(bound,0xb500);bl(bound+2,half);o(bound+6,0x0400,0x0b80);
    lit(bound+10,1,bound+64,limit);o(bound+12,0x1841);lit(bound+14,0,bound+68,last);
    o(bound+16,0x4281,0xd207,0x6808);bl(bound+22,bx);o(bx,0x4700);o(bound+26,0xe009);o(bound+48,0x2000,0xbc02,0x4708);
    const leftCell=data+4*id,rightCell=leftCell+4;w(leftCell,live);w(rightCell,saved);
    o(bit,0xb500);bl(bit+2,half);o(bit+6,0x0400,0x0c00);bl(bit+10,bitFn);o(bit+14,0x2000,0xbc02,0x4708);
    o(bitFn,0xb510,0x0400,0x0c04,0x1c20);bl(bitFn+8,bitGet);
    o(bitFn+12,0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4301,0x7011,0x2000,0xbc10,0xbc02,0x4708);
    const opts={custody,compact,lifecycle,state};
    r.readUInt8=function(a){z(![callAt+11,text].includes(a+R),"unowned text or following opcode read");
        return Buffer.prototype.readUInt8.call(this,a);};
    const x=discover(r,opts,()=>false);z(x);z.equal(x.frontier,callAt+11);z.equal(x.results,result);
    z.deepEqual(x.records.map(q=>q.kind),["call-restore-native-text-color","copy-native-text-color","return","bit-set","bit-set"]);
    z.deepEqual(x.readers.map(q=>[q.cell,q.addr,q.dest,q.link,q.cursor,q.returnAt]),
        [[leftCell,live,null,copy+17,restore+3,callAt+5],[rightCell,saved,live,copy+33,restore+5,callAt+5]]);
    const java=source(x.readers,()=>"g.owned()"),body=java.split("int site){")[1].split("\n}")[0]
        .replace(/int\[\] r=/,"let r=").replace(/\bint (sp|c|cursor)=/g,"let $1=");
    const read=new Function("g","p","site",body),sp=0x02010000,c=sp+0x200,m=new Map([[0,c],[24,runner+111],
        [c-sp,1],[c-sp+8,restore+3],[c-sp+12,callAt+5],[c-sp+92,base],[c-sp+96,end]]);
    const g={R:[],copyStackWordAvailable:x=>m.has(x),copyStackWord:x=>m.get(x),owned:()=>true,readProvedCartWord:(_p,v)=>v};
    g.R[1]=leftCell;g.R[4]=g.R[6]=dst;g.R[13]=sp;g.R[14]=copy+17;
    z.equal(read(g,leftCell,hi+10),live);
    g.R[1]=rightCell;g.R[4]=g.R[6]=src;g.R[14]=copy+33;m.set(c-sp+8,restore+5);
    z.equal(read(g,rightCell,hi+10),0);g.R[5]=live;z.equal(read(g,rightCell,hi+10),saved);
    z.equal(read({...g,owned:()=>false},rightCell,hi+10),0);m.set(c-sp+12,callAt+6);z.equal(read(g,rightCell,hi+10),0);
    for(const [at,v,n=2] of [[a+12,0],[std+28,0],[callAt+1,parent,4],[restore+1,src],[restore+5,op,1],
        [leftCell,saved,4],[rightCell,live,4],[c7+32,saved+2,4],[copy+34,0x8029],[callAt+6,7],[callAt+9,0x270],
        [bitFn+28,0x4388],[bound+64,data+4,4]]){
        const q=Buffer.from(r);q.writeUIntLE(v,at-R,n);z.equal(discover(q,opts,()=>false),null);
    }
    z.equal(discover(r,opts,a=>a===leftCell),null);
}
console.log("PASS two relocated acquisition tails, 28 negative controls, scoped COPYVAR fallback");
