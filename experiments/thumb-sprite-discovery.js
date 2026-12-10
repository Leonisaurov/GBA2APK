"use strict";
const {discovery}=require("./retained-sprite-discovery");
const {translateThumb}=require("../tools/arm");
const BASE=0x08000000;
function decode(b, at) {
    const p=at-BASE, h=b.readUInt16LE(p), s=p+4<=b.length?b.readUInt16LE(p+2):0;
    if (translateThumb(h,at,s)==null) throw Error("unsupported Thumb opcode");
    const signed=(x,n)=>x-(x&(1<<(n-1))?1<<n:0);
    const rd=h&7, rb=(h>>3)&7, rn=(h>>6)&7, imm8=h&255;
    if ((h&0xf800)===0xf000 && (s&0xf800)===0xf800)
        return ["bl",at+4+(signed(h&2047,11)<<12)+2*(s&2047),4];
    if ((h&0xff87)===0x4700) return ["bx",h>>3&15];
    if ((h&0xfe00)===0xb400) return ["push",h&511];
    if ((h&0xfe00)===0xbc00) return ["pop",h&511];
    if ((h&0xf800)===0x4800) {
        const ea=((at+4)&~3)+4*imm8;
        return ["literal",(h>>8)&7,b.readUInt32LE(ea-BASE),ea];
    }
    if ((h&0xf800)===0x0000) return ["lsl",rd,rb,(h>>6)&31];
    if ((h&0xf800)===0x1800 && ((h>>9)&3)===0) return ["add",rd,rb,rn];
    if ((h&0xfe00)===0x1c00) return ["addimm3",rd,rb,rn];
    if ((h&0xffc0)===0x4240) return ["neg",rd,rb];
    if ((h&0xffc0)===0x4000) return ["and",rd,rb];
    if ((h&0xffc0)===0x4300) return ["orr",rd,rb];
    if ((h&0xffc0)===0x4340) return ["mul",rd,rb];
    if ((h&0xffc0)===0x4280) return ["cmpreg",rd,rb];
    if ((h&0xe000)===0x2000) return [["mov","cmp","addi","subi"][(h>>11)&3],(h>>8)&7,imm8];
    if ((h&0xe000)===0x6000) {
        const op=(h>>11)&3, width=op<2?4:1;
        return [["store","load","storeb","loadb"][op],rd,rb,((h>>6)&31)*width];
    }
    if ((h&0xf000)===0x8000) return [h&2048?"loadh":"storeh",rd,rb,((h>>6)&31)*2];
    if ((h&0xf000)===0xd000 && (h&0x0f00)<0x0e00) return ["bc",(h>>8)&15,at+4+2*signed(imm8,8)];
    if ((h&0xf800)===0xe000) return ["b",at+4+2*signed(h&2047,11)];
    throw Error("unsupported certificate instruction");
}
function writerZeroCopy(op, destination, source, immediate) {
    if (destination!==4 || source!==0 || immediate!==0) return null;
    if (op!=="lsl" && op!=="addimm3") return null;
    const cv=op==="lsl" ? "preserve" : "clear";
    return Object.freeze({operation:op,destination,source,
        flags:Object.freeze({N:"result-bit31",Z:"result-is-zero",C:cv,V:cv})});
}
function scanRowHelper(leaf) {
    // R0 is the freshly read sprite row, R1 is the MOVS argument. Never
    // invent values for other live-in registers or erase guest flag effects.
    // This is row-relative evidence, not proof that owner and row are disjoint.
    const regs=[0,"scalar",undefined,undefined], ops=[], writes=new Set(), accesses=[];
    const nz={N:"result-bit31",Z:"result-is-zero"};
    const arithmetic={...nz,C:"unsigned-carry",V:"signed-overflow"};
    const logic={...nz,C:"preserve",V:"preserve"};
    function reg(r){if(r<0||r>3)throw Error("helper register");return regs[r];}
    function scalar(r){if(reg(r)!=="scalar")throw Error("helper needs scalar");}
    for(let i=0;i<16;i++){
        const {at,a}=leaf.take(), [op,d,s,n]=a;
        let flags=logic;
        switch(op){
        case "addimm3":
            reg(d);
            if(typeof reg(s)!=="number")throw Error("helper needs row");
            regs[d]=regs[s]+n;flags=arithmetic;break;
        case "addi":
            if(typeof reg(d)!=="number")throw Error("helper needs row");
            regs[d]+=s;flags=arithmetic;break;
        case "mov": reg(d);regs[d]="scalar";break;
        case "lsl":
            reg(d);scalar(s);regs[d]="scalar";
            if(n)flags={...logic,C:"last-bit-shifted-out"};
            break;
        case "neg":
            reg(d);scalar(s);regs[d]="scalar";
            flags={...nz,C:"no-unsigned-borrow",V:"signed-overflow"};break;
        case "orr": case "and":
            scalar(d);scalar(s);break;
        case "loadb": case "storeb": {
            reg(d);
            if(typeof reg(s)!=="number")throw Error("helper needs row");
            const offset=regs[s]+n;
            if(writes.has(offset))throw Error("helper accesses row after write");
            accesses.push(Object.freeze({at,offset,width:1,write:op==="storeb"}));
            if(op==="storeb"){scalar(d);writes.add(offset);}else regs[d]="scalar";
            flags=null;break;
        }
        case "bx":
            if(d!==14||writes.size!==2)throw Error("helper exit or write count");
            ops.push(Object.freeze({at,instruction:Object.freeze(a),flags:null}));
            return Object.freeze({operations:Object.freeze(ops),accesses:Object.freeze(accesses)});
        default: throw Error("unsupported helper operation");
        }
        ops.push(Object.freeze({at,instruction:Object.freeze(a),flags:flags&&Object.freeze(flags)}));
    }
    throw Error("helper instruction bound");
}
function scanRowReset(reader, peek, ownerOffset) {
    const row=[false,false], scalar=[false,false], operations=[], accesses=[], written=new Set();
    const movFlags=Object.freeze({N:"result-bit31",Z:"result-is-zero",C:"preserve",V:"preserve"});
    for(let i=0;i<12;i++){
        const [op,d,b,n]=peek(0);
        // Leave the authority store, target literal and its owner reload for
        // the original setter recognizer. A reset is never authority evidence.
        if(op==="load"&&d===1&&peek(2)[0]==="literal"){
            if(!accesses.length)throw Error("empty reset");
            return Object.freeze({operations:Object.freeze(operations),accesses:Object.freeze(accesses)});
        }
        let flags=null;
        const {at,a}=reader.take();
        if(d!==0&&d!==1)throw Error("reset register");
        switch(op){
        case "load":
            if(b!==4||n!==ownerOffset)throw Error("reset owner slot");
            row[d]=true;scalar[d]=false;break;
        case "mov": row[d]=false;scalar[d]=true;flags=movFlags;break;
        case "storeh":
            if(!scalar[d]||!row[b]||accesses.length===3||written.has(n)||written.has(n+1))
                throw Error("reset write provenance or overlap");
            accesses.push(Object.freeze({at,offset:n,width:2,write:true}));
            written.add(n);written.add(n+1);break;
        default: throw Error("unsupported reset operation");
        }
        operations.push(Object.freeze({at,instruction:Object.freeze(a),flags}));
    }
    throw Error("reset instruction bound");
}
function analyze(b, symbols) {
    try {
        const seen=new Set(), pools=new Set();
        function reader(nameOrAddr) {
            let p=typeof nameOrAddr==="string"?symbols[nameOrAddr]:nameOrAddr;
            if(!Number.isInteger(p)||(p&1)||p<BASE+0xc0)throw Error("code anchor");
            return {get pc(){return p;},take(){return this.next(decode(b,p)[0]);},next(op,...expect){
                const at=p, a=decode(b,p);
                if(a[0]!==op || expect.some((v,i)=>v!==null && v!==a[i+1]))throw Error("semantic mismatch");
                const end=p+(op==="bl"?4:2);
                for(;p<end;p+=2){if(seen.has(p))throw Error("overlapping code");seen.add(p);}
                if(op==="literal"){pools.add(a[3]);pools.add(a[3]+2);}
                return {at,a};
            },ret(reg,saved){
                if(saved)this.next("pop",saved);
                this.next("pop",1<<reg);this.next("bx",reg);
            }};
        }
        const s=reader("writer");
        const wStart=s.pc;s.next("push",0x110);
        // Both shapes transfer the owner register; the exact flags are not
        // interchangeable and may be observable across the following BL.
        const copy=writerZeroCopy(...decode(b,s.pc));
        if(!copy)return null;
        s.next(copy.operation,copy.destination,copy.source,0);
        let writerHelperPrep=null;
        if(decode(b,s.pc)[0]==="load"){
            // This is an actual guest data read, ordered before MOVS and BL.
            // Do not turn the owner slot into a constant or grant memory authority.
            const read=s.next("load",0,4,null);
            const immediate=s.next("mov",1,null);
            writerHelperPrep=Object.freeze({
                rowRead:Object.freeze({at:read.at,operation:"load",destination:0,base:4,
                    offset:read.a[3],width:4,flags:"preserve"}),
                argument:Object.freeze({at:immediate.at,operation:"mov",destination:1,
                    value:immediate.a[2],flags:Object.freeze({
                        N:"result-bit31",Z:"result-is-zero",C:"preserve",V:"preserve"})})
            });
        }
        const leaf=reader(s.next("bl").a[1]); // independently checked callee effect
        const writerRowHelper=writerHelperPrep?scanRowHelper(leaf):null;
        if(!writerHelperPrep){leaf.next("mov",2,null);leaf.next("bx",14);}
        const continuation=s.pc, peek=(offset)=>decode(b,s.pc+offset);
        const writerRowReset=writerHelperPrep&&peek(0)[0]==="load"&&peek(0)[1]===0
            ?scanRowReset(s,peek,writerHelperPrep.rowRead.offset):null;
        const ownerPtr=s.next("load",1,4,null).a[3];
        if(writerHelperPrep && writerHelperPrep.rowRead.offset!==ownerPtr)
            throw Error("helper and setter read different owner slots");
        const target=s.next("literal",0,null).a[2], st=s.next("store",0,1,null);
        s.ret(0,16);
        const caller=reader("writerCaller");caller.next("push",0x100);caller.next("bl",wStart);
        const savedLink=caller.pc;caller.ret(0);
        const d=reader("spriteDispatch");d.next("push",0x160);d.next("mov",6,0);
        const spriteBase=d.next("literal",5,null).a[2],loop=d.pc,active=d.next("loadb",2,5,null).a[3];
        d.next("mov",3,1);
        // Positive fixture uses CMP against 1 after selecting a single bit.
        // Test decode of AND below via private narrow helper.
        d.next("and",2,3);d.next("cmp",2,1);
        const skip=d.next("bc",1).a[2];
        const cb=d.next("load",1,5,null).a[3];d.next("lsl",0,5,0);const vx=d.next("bl"), link=d.pc;
        reader(vx.a[1]).next("bx",1);
        if(d.pc!==skip)throw Error("active branch");
        const stride=d.next("addi",5,null).a[2];d.next("addi",6,1);
        const overlaps=(a,w,b,v)=>a<b+v&&b<a+w;
        const reserved=({offset,width})=>offset<0||offset+width>stride||
            overlaps(offset,width,active,1)||overlaps(offset,width,cb,4);
        if(writerRowHelper && writerRowHelper.accesses.some(reserved))throw Error("helper aliases reserved or out-of-row lane");
        if(writerRowReset && writerRowReset.accesses.some(r=>reserved(r)||writerRowHelper.accesses.some(h=>
            overlaps(r.offset,r.width,h.offset,h.width))))throw Error("reset aliases reserved, helper or out-of-row lane");
        const count=d.next("cmp",6,null).a[2];d.next("bc",3,loop);d.ret(0,0x60);
        const t=reader("actorDispatch"), tEntry=t.pc;t.next("push",0x110);t.next("lsl",4,0,0);
        const taskCount=t.next("cmp",4,null).a[2], toExit=t.next("bc",2).a[2];
        const taskStride=t.next("mov",2,null).a[2];t.next("mul",0,2);
        const taskBase=t.next("literal",3,null).a[2];t.next("add",2,3,0);
        const taskCb=t.next("load",1,2,null).a[3];t.next("literal",0,tEntry|1);t.next("cmpreg",1,0);t.next("bc",1,toExit);
        const taskActive=t.next("loadb",0,2,null).a[3];t.next("cmp",0,1);t.next("bc",1,toExit);
        const lo=t.next("loadh",0,2,null).a[3],hi=t.next("loadh",3,2,null).a[3];
        t.next("lsl",3,3,16);t.next("orr",0,3);
        const ownerId=t.next("loadb",3,0,null).a[3];t.next("cmpreg",3,4);t.next("bc",0,toExit);
        t.next("mov",0,0);
        if(t.pc!==toExit)throw Error("task guard branch");
        t.ret(1,16);
        if(!(target&1))return null;
        const p=reader(target&~1);p.next("push",0x100);p.next("loadh",2,0,null);p.next("cmp",2,0);
        const pg=p.next("bc",0), denied=p.next("b").a[1];
        if(p.pc!==pg.a[2])throw Error("phase branch");
        // Only proves phase-selector/return shape. A separate pass verifies
        // all phase-0 effects and incoming edges before code emission.
        p.next("mov",0,null);p.next("pop",2);const ret=p.next("bx",1).at;
        if(seen.has(denied)||denied<BASE+0xc0||denied>=BASE+b.length)throw Error("phase escape");
        if([...pools].some(x=>seen.has(x)))throw Error("code/literal overlap");
        const candidate=discovery({sprite:{base:spriteBase,stride,count,active,callback:cb},
            task:{base:taskBase,stride:taskStride,count:taskCount,active:taskActive,callback:taskCb,ownerLow:lo,ownerHigh:hi,dispatcher:tEntry|1},
            owner:{extent:Math.max(ownerId+1,ownerPtr+4),taskId:ownerId,spritePtr:ownerPtr},
            setter:{functionEntry:wStart|1,site:st.at|1,continuation:continuation|1,savedLink:savedLink|1,callerTarget:wStart|1,
                target,receiver:"fresh-owner-slot",ownerPtrOffset:ownerPtr,targetSource:"literal",width:4,storeOffset:st.a[3],ownerPreservedByHelper:true},
            dispatch:{site:vx.at|1,link:link|1,veneer:vx.a[1]|1,base:spriteBase,stride,count,receiver:"same-row",mode:"bx",
                callbackOffset:cb,activeOffset:active,activeMask:1,operandReg:1,receiverReg:0},
            phase:{branch:pg.at|1,allowed:pg.a[2]|1,returnEdge:ret|1,sample:"cmp-equal-saved-flags",reg:2,equalTo:0}});
        // Diagnostic evidence only; never an authority to substitute opcodes.
        return candidate && Object.freeze({...candidate,writerOwnerCopy:copy,writerHelperPrep,writerRowHelper,writerRowReset});
    } catch(e) {
        if(e instanceof Error) return null;
        throw e;
    }
}
module.exports={analyze,decode};
