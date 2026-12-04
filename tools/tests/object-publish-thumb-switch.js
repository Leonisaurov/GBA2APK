"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {inspect,emit}=require("../local-thumb-dispatch"),ROM=0x08000000;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"object-publish-thumb-switch-"));
let denied=0;
try{
    const plans=[];
    for(const [at,regs,count,gap,direct] of [
        [0x220,[2,3,6,4,1,1,5],5,1,true],
        [0x382,[0,4,7,2,3,3,1],9,3,false],
    ]){
        const [base,obj,src,state,index,rd,tableReg]=regs;
        const buf=Buffer.alloc(0x1400),h=(a,x,b=buf)=>b.writeUInt16LE(x,a),
            w=(a,x,b=buf)=>b.writeUInt32LE(x>>>0,a);
        const select=at+8+gap*2,cmp=select+4,p=cmp+(direct?10:12),
            data=(p+7)&~3,slots=[data,data+4],pool=data+8,table=pool+4,end=table+count*4,
            fallback=end+count*4+8,ptr=0x03000400+(at&~3),statePointer=0x02001000+at;
        const ldr=(a,r,d)=>0x4800|r<<8|((d-((a+4)&~3))>>>2);
        h(at,ldr(at,base,slots[0]));h(at+2,0x6800|base<<3|obj);
        h(at+4,0x3000|obj<<8|7);h(at+6,0x7000|2<<6|obj<<3|src);
        [0x2404,0x1c25,0x4065].slice(0,gap).forEach((x,i)=>h(at+8+i*2,x));
        h(select,ldr(select,state,slots[1]));h(select+2,0x7800|5<<6|state<<3|index);
        h(cmp,0x2800|index<<8|(count-1));
        if(direct)h(cmp+2,0xd800|((fallback-(cmp+6))>>>1));
        else{h(cmp+2,0xd900);h(cmp+4,0xe000|((fallback-(cmp+8))>>>1));}
        h(p-6,0x0080|index<<3|rd);h(p-4,ldr(p-4,tableReg,pool));
        h(p-2,0x1800|tableReg<<6|rd<<3|rd);h(p,0x6800|rd<<3|rd);h(p+2,0x4687|rd<<3);
        w(slots[0],ptr);w(slots[1],statePointer);w(pool,ROM+table);
        h(fallback,0x207e);h(fallback+2,0x4770);
        const targets=[];
        for(let i=0;i<count;i++){
            const target=end+4*i;
            targets.push(ROM+target);w(table+4*i,ROM+target);
            h(target,0x2700|(20+i));h(target+2,0x4770);
        }
        const plan=inspect(buf,p);
        assert.deepEqual(plan,{rd,table:ROM+table,targets,fallback:ROM+fallback,
            unprovedTransferEntry:true,effectiveReadOnMiss:true});
        plans.push(plan);
        for(const change of [
            b=>w(slots[0],ptr+1,b),
            b=>w(slots[0],0x04000100,b),
            b=>w(slots[1],ptr-5,b), // selector aliases the mutable pointer cell
            b=>w(slots[1],0x0203fffc,b), // byte field outside WRAM
            b=>h(at+2,0x6840|base<<3|obj,b), // different dereference offset
            b=>h(at+4,0x3000|obj<<8,b),
            b=>h(at+6,0x6000|obj<<3|src,b), // not a byte store
            b=>h(select-2,0xe000,b), // prep cannot skip the remaining path
            b=>h(select+2,0x8800|state<<3|index,b),
            b=>h(cmp,0x2800|index<<8|(count-2),b), // truncation leaves an unclaimed table row
            b=>w(table+4,ROM+end+1,b),
            b=>w(table+4,ROM+table,b),
            b=>h(end+4,0xf800,b),
            b=>h(p+2,0x4700|rd<<3,b), // BX is not MOV PC
        ]){
            const changed=Buffer.from(buf);change(changed);
            assert.equal(inspect(changed,p),null);denied++;
        }
    }
    emit(tmp,plans);
    const java=fs.readFileSync(path.join(tmp,"NativeLocalThumbDispatch.java"),"utf8");
    for(const [i,plan] of plans.entries()){
        const addr=`g.R[${plan.rd}]`;
        assert.ok(java.includes(`static void target${i}(Game g){int delta=${addr}-0x${plan.table.toString(16)};`));
        assert.ok(java.includes(`${addr}=g.rw(${addr});return;}`));
        for(const target of plan.targets)
            assert.ok(java.includes(`${addr}=g.readProvedCartWord(${addr},0x${target.toString(16)});`));
    }
    console.log(`PASS object-publish Thumb switch: ${plans.length} relocated layouts, ${denied} denials, live effective-address emit`);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
