"use strict";
const z=require("node:assert/strict"),{discover,source}=require("../script-starter-remove"),R=0x08000000;
for(const [d,op,lastId] of [[0,41,0x800f],[0x900,73,0x8014]]){
    const r=Buffer.alloc(0x6000),p=n=>R+d+n,
        b=(a,v)=>r.writeUInt8(v,a-R),h=(a,v)=>r.writeUInt16LE(v,a-R),w=(a,v)=>r.writeUInt32LE(v,a-R),
        o=(a,...v)=>v.forEach((x,i)=>h(a+2*i,x)),bl=(a,q)=>{const x=q-a-4;o(a,0xf000|((x>>12)&2047),0xf800|((x>>1)&2047));},
        lit=(a,i,c,v)=>{const x=c-((a+4)&~3);z(x>=0&&x<1024&&!(x&3));h(a,0x4800|(i<<8)|(x>>2));w(c,v);};
    const base=p(0x100),end=base+0x240,runner=p(0x500),hideFn=p(0x600),rm=p(0x680),half=p(0x700),get=p(0x780),
        resolver=p(0x820),hi=resolver+0xb4,bounded=p(0x980),jump=p(0xa00),remove=p(0xb00),interact=p(0xc00),
        first=p(0xe00),limit=first+0x60,last=limit+0x28,addr=0x02003400+d,resultAddr=addr+4,scheduler=addr+8,
        save=0x03005000+d,old=p(0x1700),hideAt=p(0x1900),offset=hideAt+1,choiceHeader=p(0x1a00),events=p(0x1b00),
        resultId=lastId-2,cell=first+4*(lastId-0x8000),resultCell=first+4*(resultId-0x8000);
    [hideFn,rm,bounded].forEach((a,i)=>w(base+4*(op+i),a|1));
    b(old,op+1);h(old+1,4);b(hideAt,op);b(offset,op+1);h(offset+1,lastId);b(offset+3,255);
    o(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    o(rm,0xb500,0,0,0x0400,0x0c00,0,0,0x0600,0x0e00,0,0x680a,0x7951,0x7912,0,0,0x2000,0xbc02,0x4708);
    bl(rm+2,half);bl(rm+10,get);lit(rm+18,1,rm+48,save);bl(rm+26,remove);
    o(get,0xb510,0x0400,0x0c04,0x1c20);bl(get+8,resolver);
    o(get+12,0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708);
    o(resolver,0xb570,0x0400,0x0c04,0x1c26);lit(resolver+8,0,resolver+40,0x3fff);o(resolver+10,0x4284,0xd804,0x2000);
    o(resolver+24,0x0420,0x2800,0xdb00|((hi-resolver-32)>>1));
    lit(hi,0,hi+24,first);lit(hi+2,3,hi+28,0xffff8000);o(hi+4,0x18f1,0x0089,0x1809,0x6808,0xbc70,0xbc02,0x4708);
    o(bounded,0xb500);bl(bounded+2,half);o(bounded+6,0x0400,0x0b80);
    lit(bounded+10,1,bounded+64,limit);o(bounded+12,0x1841);lit(bounded+14,0,bounded+68,last);
    o(bounded+16,0x4281,0xd207,0x6808);bl(bounded+22,jump);o(jump,0x4700);o(bounded+26,0xe009);
    o(bounded+48,0x2000,0xbc02,0x4708);
    lit(interact+176,4,interact+204,addr);w(cell,addr);w(resultCell,resultAddr);
    const common={base,end,runner},choice={...common,kind:"offline-object-choice-proof",header:choiceHeader,events,
        native:{lastTalked:addr,save,interaction:interact}},
        result={...common,kind:"starter-choice-results",yes:{target:hideAt},half,prompt:{result:{address:resultAddr,schedulerState:scheduler}},
            rows:[{id:resultId,site:hi+10,addr:resultAddr,scheduler,cell:resultCell}]},
        hide={...common,choice,results:result,answer:1,offset:hideAt,frontier:offset,
            records:[{offset:hideAt,kind:"hide-starter-portrait",opcode:op,target:hideFn|1,params:[],operands:[]}]},
        placement={...common,owner:{header:choiceHeader},half,records:[
            {offset:old,opcode:op+1,target:rm|1,kind:"remove-lifecycle-live-object"},null,null]};
    const opts={hide,placement,engine:common};
    r.readUInt8=function(a){z(a!==offset+3-R,"unowned following script byte");return Buffer.prototype.readUInt8.call(this,a);};
    const q=discover(r,opts,()=>false);z(q);z.equal(q.frontier,offset+3);
    z.deepEqual(q.records,[{offset,opcode:op+1,target:rm|1,kind:"remove-selected-starter-object",params:[2],operands:[lastId]}]);
    z.deepEqual(q.reader,{site:hi+10,cell,addr,id:lastId,cursor:offset+3,link:get+13,localLink:rm+15,
        caller:runner+111,base,end,scheduler,result:resultAddr});
    for(const [p,v,n=2] of [[offset+1,resultId],[rm+48,save+4,4],[get+16,0x8810],[resolver+28,0x2800],
        [hi+28,0xffff8100,4],[cell,addr+2,4],[resultCell,resultAddr+2,4],[bounded+64,first+4,4],
        [interact+204,addr+6,4],[hideAt,op+1,1],[offset,op,1]]){
        const b=Buffer.from(r);b.writeUIntLE(v,p-R,n);z.equal(discover(b,opts,()=>false),null);
    }
    z.equal(discover(r,{...opts,hide:{...hide,answer:0}},()=>false),null);
    z.equal(discover(r,opts,x=>x===cell),null);
    // Execute the guarded source using its Java-shaped interface. A miss
    // returns zero to the containing comparison/SETVAR/raw fallback.
    const java=source([q.reader],()=>"g.owned()"),body=java.split("int site){")[1].split("\n    }")[0]
        .replace(/int\[\] r=/,"let r=").replace(/\bint id=/g,"let id=").replace(/\bint c=/,"let c=").replace(/\bint cursor=/,"let cursor=");
    const read=new Function("g","p","site",body);
    const sp=0x02009f00+d,c=sp+0x100,mem=new Map([[16,c],[20,rm+15],[24,runner+111],
        [c-sp+8,offset+3],[c-sp+92,base],[c-sp+96,end]]);
    const g={R:[],copyStackWordAvailable:k=>mem.has(k),copyStackWord:k=>mem.get(k)??-1,
        owned:()=>true,rb:q=>q===scheduler?0:255,rh:q=>q===resultAddr?1:0,readProvedCartWord:(_p,v)=>v};
    g.R[1]=cell;g.R[4]=g.R[6]=lastId;g.R[13]=sp;g.R[14]=get+13;
    z.equal(read(g,cell,hi+10),addr);
    for(const [k,v] of [[16,c+4],[20,rm+13],[24,runner+109],[c-sp+8,offset+4],[c-sp+92,base+4],[c-sp+96,end-4]]){
        const old=mem.get(k);mem.set(k,v);z.equal(read(g,cell,hi+10),0);mem.set(k,old);
    }
    z.equal(read({...g,owned:()=>false},cell,hi+10),0);
    z.equal(read({...g,rh:()=>0},cell,hi+10),0);
    z.equal(read({...g,rb:()=>1},cell,hi+10),0);
    z.equal(read(g,cell,hi+12),0);
}
console.log("PASS two relocated choice removal commands, 26 structural negatives and 20 resolver fallbacks");
