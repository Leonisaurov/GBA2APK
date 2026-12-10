"use strict";
const z=require("node:assert/strict"),{discover}=require("../script-starter-choice-branch"),R=0x08000000;
for(const [bias,op,selectorVar,ids,selectors] of [[0,21,0x4001,[5,6,7],[0,1,2]],
    [0xc00,58,0x4230,[29,30,31],[14,6,29]]]){
    const r=Buffer.alloc(0x7000),p=n=>R+bias+n,
        b=(a,v)=>r.writeUInt8(v,a-R),h=(a,v)=>r.writeUInt16LE(v,a-R),w=(a,v)=>r.writeUInt32LE(v,a-R),
        o=(a,...v)=>v.forEach((x,i)=>h(a+2*i,x)),bl=(a,q)=>{const x=q-a-4;o(a,0xf000|((x>>12)&2047),0xf800|((x>>1)&2047));},
        lit=(a,i,c,v)=>{const x=c-((a+4)&~3);z(x>=0&&x<1024&&!(x&3));h(a,0x4800|(i<<8)|(x>>2));w(c,v);};
    const base=p(0x100),end=base+0x240,runner=p(0x480),apply=p(0x600),wait=p(0x680),
        photo=p(0x700),state=p(0x780),cmp=p(0x800),go=p(0x880),set=p(0x900),half=p(0x980),word=p(0xa00),
        jump=p(0xaa0),table=p(0xb00),header=p(0xc00),events=p(0xd00),objectRows=p(0xe00),confirm=p(0x1100),
        photoAt=confirm+10,offset=photoAt+5,frontier=offset+35,prior=p(0x1300),live=0x02004000+bias,
        species=selectorVar+1;
    const natives=[apply,wait,photo,state,cmp,go,set];natives.forEach((a,i)=>w(base+4*(op+i),a|1));
    const rec=(a,i,kind,params,operands)=>{b(a,op+i);return {offset:a,opcode:op+i,target:natives[i]|1,kind,params,operands};};
    const common={base,end,runner},head={...common,offset:confirm,frontier:photoAt,records:[
        rec(confirm,0,"apply-starter-confirmation-face",[2,4],[4,p(0x3000)]),
        rec(confirm+7,1,"wait-starter-confirmation-face",[2],[0])]};
    const portrait={...rec(photoAt,2,"show-portrait-witness",[2,1,1],[species,10,3]),half,end:offset};
    h(photoAt+1,species);b(photoAt+3,10);b(photoAt+4,3);bl(photo+4,half);
    b(prior,op+3);b(prior+1,0);b(offset,op+3);b(offset+1,0);
    lit(state,2,state+32,live+2);lit(state+2,3,state+36,live);
    o(state+4,0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770);
    bl(cmp+4,half);bl(cmp+20,half);
    bl(go+14,word);lit(go+20,1,go+64,table);bl(go+42,jump);o(jump,0x6081,0x4770);
    [1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1].forEach((v,i)=>b(table+i,v));
    const engine={...common,catalog:{opcodes:new Map([
        [op+4,{kind:"compare",target:cmp|1,arity:2}],[op+5,{kind:"goto-if",target:go|1,params:[1,4],take:go-R,wordRead:word-R,table}],
        [op+6,{kind:"var",target:set|1,arity:2}]])}};
    const lifecycle={...common,owner:{kind:2,header},reader:{at:state+10,reg:2,src:1},
        records:[{}, {offset:prior,opcode:op+3,target:state|1,kind:"save-replace-lifecycle-state",operands:[0]}]};
    w(header+4,events);
    const rows=ids.map((localId,i)=>{
        const row=objectRows+24*i,root=p(0x1500+80*i),c=root+30,j=c+5,setAt=root+2,sp=setAt+5;
        b(row,localId);w(row+16,root);
        h(setAt+1,selectorVar);h(setAt+3,selectors[i]);h(sp+1,species);h(sp+3,100+i);
        h(c+1,0x4050);h(c+3,1);b(j+1,1);w(j+2,confirm);
        const records=Array(10).fill(null);
        records[2]=rec(setAt,6,"var",[2,2],[selectorVar,selectors[i]]);
        records[3]=rec(sp,6,"var",[2,2],[species,100+i]);
        records[8]=rec(c,4,"compare",[2,2],[0x4050,1]);
        records[9]=rec(j,5,"goto-if",[1,4],[1,confirm]);
        return {localId,row,root,frontier:j+6,records};
    });
    const questions=[p(0x2000),p(0x2040),p(0x2080)],perm=[2,0,1];
    perm.forEach((i,j)=>{
        const a=offset+2+11*j;rec(a,4,"compare");h(a+1,selectorVar);h(a+3,selectors[i]);
        rec(a+5,5,"goto-if");b(a+6,1);w(a+7,questions[i]);b(questions[i],0xff);
    });
    b(frontier,0xfe);
    const choice={...common,kind:"offline-object-choice-proof",header,events,rows,
        shared:{afterConfirmMovement:photoAt,portrait}};
    head.choice=choice;
    const opts={confirm:head,choice,engine,lifecycle};
    r.readUInt8=function(a){z(![frontier,...questions].includes(a+R),"unowned fallback or branch opcode read");
        return Buffer.prototype.readUInt8.call(this,a);};
    const a=discover(r,opts);z(a);z.equal(a.frontier,frontier);z.equal(a.offset,offset);
    z.deepEqual(a.branches.map(q=>[q.selector,q.localId,q.target]),perm.map(i=>[selectors[i],ids[i],questions[i]]));
    z.deepEqual(a.records.map(q=>q.kind),["save-replace-lifecycle-state",...Array(3).fill(["compare-starter-selector","goto-starter-question-if-equal"]).flat()]);
    z.deepEqual(a.reader,{at:state+10,reg:2,src:1});
    z.equal(a.branchReader,go+6);z.equal(a.predicateReader,go+32);
    for(const [a,v,n=2] of [[photoAt+1,species+1],[prior+1,1,1],[offset+1,1,1],[state+32,live+4,4],[state+10,0x781a],
        [offset+3,selectorVar+1],[offset+5,47],[offset+16,selectors[2]],[offset+8,0,1],
        [offset+9,questions[0],4],[offset+31,frontier,4],[rows[1].row+16,rows[0].root,4],[table+4,0,1],[cmp+20,0]]){
        const bad=Buffer.from(r);bad.writeUIntLE(v,a-R,n);z.equal(discover(bad,opts),null);
    }
    z.equal(discover(r,{...opts,lifecycle:{...lifecycle,reader:{at:state+10,reg:1,src:1}}}),null);
}
console.log("PASS two relocated starter dispatches, 30 fail-closed controls; no question or fallback read");
