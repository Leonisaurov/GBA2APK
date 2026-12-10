"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
const lookahead=require("./script-lookahead");
const ROM=0x08000000,HEADER=0xc0,hex=v=>"0x"+(v>>>0).toString(16);

function prepare(rom,world=[]){
    const plans=[],sites=new Map(),targets=new Set(),messageSources=[],tentative=[],h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),
        ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=p=>{
        const q=((p+4)&~3)+4*(h(p)&255);
        return ok(q,4)?w(q):null;
    };
    const call=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const is=(p,r)=>(h(p)&0xff00)===(0x4800|r<<8);
    // Recover a fixed operand schema from a handler's cursor updates,
    // not from an opcode number. The regular handler must return 0, and
    // any unknown operation that receives the live context rejects it.
    const preserves=require("./sprite-layout").preservesArgument;
    function fixedOperands(a,half,word){
        if(!ok(a,8)||(h(a)&0xff00)!==0xb500)return null;
        const ctx=new Set([0]),params=[],reads=[];
        let wordRead;
        for(let p=a+2;p<a+112&&ok(p,4);p+=2){
            const op=h(p),form=op&0xf800,d=op&7,r=op>>>3&7;
            if((op&0xff00)===0xbc00){
                if(!eq(p-2,[0x2000]))return null;
                const saved=h(a)&255;
                if(saved){if((op&255)!==saved)return null;p+=2;}
                if(!ok(p,4)||(h(p)&0xff00)!==0xbc00)return null;
                const ret=h(p)&255;
                if(!ret||(ret&(ret-1))||h(p+2)!==(0x4700|((31-Math.clz32(ret))<<3)))return null;
                return params.length>0&&params.length<=8?{kind:"fixed",params,reads,wordRead}:null;
            }
            if(form===0xf000&&ok(call(p),2)){
                const to=call(p);
                if(to===half||to===word){
                    if(!ctx.has(0))return null;
                    params.push(to===half?2:4);
                    if(to===word)wordRead=word;
                }else if([...ctx].some(v=>v<4))return null;
                for(let k=0;k<4;k++)ctx.delete(k);
                p+=2;continue;
            }
            if(form===0x6800&&(op>>>6&31)===2&&ctx.has(r)){
                if(d===r)return null;
                let k=p+2;
                while(ok(k,6)&&(h(k)&0xfff8)===(0x7800|d<<3)&&h(k+2)===(0x3001|d<<8)&&
                    h(k+4)===(0x6080|r<<3|d)){
                    const reg=h(k)&7;
                    if(reg===d||ctx.has(reg))return null;
                    reads.push({at:k,reg,src:d});params.push(1);k+=6;
                    if(params.length>8)return null;
                }
                if(k===p+2)return null;
                ctx.delete(d);p=k-2;continue;
            }
            if((op&0xe000)===0xe000||(op&0xf000)===0xd000||(op&0xf000)===0xb000||(op&0xf000)===0xc000||
                (op&0xfc00)===0x4400&&((op>>>8&3)!==2||((op&7)|(op>>>4&8))>12))return null;
            if(form===0x6800&&ctx.has(r))return null;
            if(form===0x6000||form===0x7000||form===0x8000||form===0x9000||
                (op&0xfe00)===0x5000||(op&0xfe00)===0x5200||(op&0xfe00)===0x5400)return null;
            const high=(op&0xff00)===0x4600,from=high?op>>>3&15:r,dst=high?d|(op>>>4&8):d;
            const copy=high||(op&0xffc0)===0x1c00||(op&0xffc0)===0;
            const typed=copy&&ctx.has(from);
            for(const k of [...ctx])if(!preserves(op,k))ctx.delete(k);
            if(typed)ctx.add(dst);
        }
        return null;
    }
    // A background message uses an independently owned first command,
    // one bounded standard-script vector cell and one proved child.
    // This receipt does not own the text that the child may later render.
    function messageCatalog(base,length,runner,word,opcodes){
        if(word===null)return null;
        const kinds=new Map(),stds=new Map();
        const resume=runner-16;
        if(!eq(resume,[0x2202,0x7042,0x6041,0x4770]))return null;
        const scriptPause=(a,p)=>call(a+p)===resume;
        const direct=p=>ok(p,2);
        const literal=(p,r)=>ok(p,2)&&is(p,r)?lit(p):null;
        const thumb=(p,r)=>{
            const v=literal(p,r);return v!==null&&(v&1)!==0&&ok(v-ROM-1,2);
        };
        // Mode 2 reads only ctx+4, calls through BX R0, and resumes
        // normal opcode dispatch only on the callback's original boolean 1.
        const yielded=eq(runner+12,[0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d])&&
            eq(call(runner+30),[0x4700])&&eq(runner+34,[0x0600,0x0e00,0x2801,0xd125,0x7060]);
        const ram=(v,n)=>(v>=0x02000000&&v<=0x02040000-n)||(v>=0x03000000&&v<=0x03008000-n);
        function nativeYield(role,field){
            if(!yielded)return null;
            const off={lock:16,"message-wait":2,"button-wait":34}[role];
            if(off===undefined)return null;
            const tag=literal(field+off,1),p=tag-ROM-1;
            let width=0;
            if(role==="lock"){
                if(eq(p,[0xb500])&&thumb(p+2,0)&&direct(call(p+4))&&
                    eq(p+8,[0x0600,0x2800,0xd106])&&direct(call(p+14))&&
                    eq(p+18,[0x2001,0xe003,0])&&eq(p+28,[0x2000,0xbc02,0x4708]))width=34;
            }else if(role==="message-wait"){
                const busy=literal(p+2,0);
                if(ram(busy,1)&&eq(p,[0xb500])&&
                    eq(p+4,[0x7800,0x2800,0xd004,0x2000,0xe003,0])&&
                    eq(p+20,[0x2001,0xbc02,0x4708]))width=26;
            }else{
                const keys=literal(p+2,0),ctx=literal(p+22,4),mode=literal(p+58,0),ticks=literal(p+130,1);
                if((keys&1)||(ctx&3)||!ram(keys,48)||!ram(ctx,4)||!ram(mode,1)||!ram(ticks,1)||
                    ctx!==literal(field+4,0)||mode!==literal(field+20,0)||mode!==literal(p+122,0)||
                    ticks!==literal(field+28,1))return null;
                if(eq(p,[0xb510])&&eq(p+4,[0x8dc1,0x2001,0x4008,0x2800,0xd13d,0x2002,0x4008,0x2800,0xd139])&&
                    eq(p+24,[0x6820])&&eq(p+30,[0x0600,0x0e00,0x2801,0xd123,0x6820])&&
                    eq(p+44,[0x0600,0x0e04,0x1c20])&&eq(p+54,[0x2c00,0xd019])&&
                    eq(p+60,[0x7800,0x2802,0xd015])&&eq(p+70,[0x1c20,0x3809,0x0600,0x0e00,0x2801,0xd908])&&
                    eq(p+86,[0xe018])&&eq(p+108,[0xe00d])&&
                    eq(p+114,[0x0600,0x0e00,0x2801,0xd003])&&
                    eq(p+124,[0x7800,0x2802,0xd10c])&&eq(p+132,[0x7808,0x2878,0xd106,0x2001,0xe007,0])&&
                    eq(p+152,[0x3001,0x7008,0x2000,0xbc10,0xbc02,0x4708])&&
                    [26,40,50,66,82,100,104,110].every(d=>direct(call(p+d))))width=164;
            }
            if(!width||p<runner+120&&runner<p+width||p<field+(role==="lock"?40:role==="message-wait"?14:50)&&field<p+width||
                p<base-ROM+4*length&&base-ROM<p+width)return null;
            return {tag,width,contextSlot:width===164?literal(p+22,4):undefined};
        }
        for(let i=0;i<length;i++){
            const target=w(base-ROM+4*i),a=target-ROM-1;
            if(!(target&1)||!ok(a,50))continue;
            let role=null,params=[],reads=[],wordRead;
            if(eq(a,[0xb530,0x1c04,0x68a0,0x7805,0x3001,0x60a0,0x1c20])&&call(a+14)===word&&
                eq(a+18,[0x00ad,0x3464,0x1964,0x6020,0x2000,0xbc30,0xbc02,0x4708])){
                role="literal-word";params=[1,4];wordRead=word;reads=[{at:a+6,reg:5,src:0}];
            }else if(eq(a,[0xb500,0x1c02,0x6890,0x7801,0x3001,0x6090,0x0089])&&
                eq(a+16,[0x1809])&&eq(a+20,[0x4281,0xd203,0x6809,0x1c10])&&
                eq(a+32,[0x2000,0xbc02,0x4708])){
                const first=literal(a+14,0),end=literal(a+18,0),push=call(a+28),pushWord=call(push+8);
                if(first===null||end===null||(first&3)||((end-first)&3)||end-first<8||end-first>128||
                    !ok(first-ROM,end-first)||first-ROM<a+38&&a<end-ROM||
                    !eq(push,[0xb530,0x1c04,0x1c0d,0x68a1])||
                    !eq(push+12,[0x60a5,0xbc30,0xbc01,0x4700])||
                    !eq(pushWord,[0xb500,0x1c02,0x1c0b,0x7811,0x1c48,0x2813,0xdc09,0x0088,0x1c11,
                        0x310c,0x1809,0x600b,0x7810,0x3001,0x7010,0x2000,0xe000,0x2001,0xbc02,0x4708]))continue;
                role="standard";params=[1];reads=[{at:a+6,reg:1,src:0}];stds.set(i,{first,end,at:a+24});
            }else if(eq(a,[0xb510,0x1c04])&&call(a+4)===word&&
                eq(a+8,[0x2800,0xd100,0x6e60])&&direct(call(a+14))&&
                eq(a+18,[0x2000,0xbc10,0xbc02,0x4708])){
                role="message";params=[4];wordRead=word;
            }else if(eq(a,[0xb510,0x1c04])&&direct(call(a+4))&&eq(a+8,[0x2800,0xd109])&&
                direct(call(a+12))&&thumb(a+16,1)&&eq(a+18,[0x1c20])&&scriptPause(a,20)&&
                eq(a+24,[0x2001,0xe002])&&eq(a+32,[0x2000,0xbc10,0xbc02,0x4708]))role="lock";
            else if(eq(a,[0xb500])&&thumb(a+2,1)&&scriptPause(a,4)&&
                eq(a+8,[0x2001,0xbc02,0x4708]))role="message-wait";
            else if(eq(a,[0xb510,0x1c04])&&literal(a+4,0)!==null&&eq(a+6,[0x6004])&&direct(call(a+8))&&
                eq(a+12,[0x0600,0x0e00,0x2801,0xd003])&&literal(a+20,0)!==null&&
                eq(a+22,[0x7800,0x2802,0xd102])&&literal(a+28,1)!==null&&eq(a+30,[0x2000,0x7008])&&
                thumb(a+34,1)&&eq(a+36,[0x1c20])&&scriptPause(a,38)&&
                eq(a+42,[0x2001,0xbc10,0xbc02,0x4708]))role="button-wait";
            else if(eq(a,[0xb500])&&direct(call(a+2))&&eq(a+6,[0x20ff,0x2100,0x2200])&&direct(call(a+12))&&
                eq(a+16,[0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080])&&literal(a+28,1)!==null&&
                eq(a+30,[0x1840])&&[32,36,40].every(p=>direct(call(a+p)))&&
                eq(a+44,[0x2000,0xbc02,0x4708]))role="release";
            if(role)kinds.set(i,{kind:role,target,params,reads,wordRead,nativeYield:nativeYield(role,a)});
        }
        return {kinds,stds,opcodes};
    }
    const roleWidth={"literal-word":34,standard:38,message:26,lock:40,"message-wait":14,"button-wait":50,release:50};
    function closedMessage(model,root){
        const {kinds,stds,opcodes}=model.messages,src=root-ROM;
        if(!ok(src,9))return null;
        const a=kinds.get(rom.readUInt8(src)),c=kinds.get(rom.readUInt8(src+6)),end=opcodes.get(rom.readUInt8(src+8));
        // Match exactly the local slot that the independently checked
        // child reads. Other context slots and arbitrary pointers stay out.
        if(a?.kind!=="literal-word"||c?.kind!=="standard"||end?.kind!=="end"||rom.readUInt8(src+1)!==0)return null;
        const text=w(src+2),sel=rom.readUInt8(src+7),{first,end:last,at}=stds.get(rom.readUInt8(src+6));
        const cart=first+4*sel;
        if(!ok(text-ROM,1)||cart>=last)return null;
        const child=w(cart-ROM),o=child-ROM;
        const over=(x,n,y,m)=>x<y+m&&y<x+n;
        const collision=(x,n)=>over(x,n,model.base-ROM,model.end-model.base)||
            [...kinds.values()].some(k=>over(x,n,k.target-ROM-1,roleWidth[k.kind]));
        if(!ok(o,10)||collision(src,9)||collision(o,10)||over(src,9,o,10)||over(src,9,first-ROM,last-first)||over(o,10,first-ROM,last-first)||
            over(text-ROM,1,src,9)||over(text-ROM,1,o,10)||over(text-ROM,1,first-ROM,last-first))return null;
        const commands=[];
        const add=(p,command,operands)=>commands.push({offset:ROM+p,opcode:rom.readUInt8(p),...command,operands});
        add(src,a,[0,text]);add(src+6,c,[sel]);add(src+8,{...end,params:[]},[]);
        for(const [d,role] of [[0,"lock"],[1,"message"],[6,"message-wait"],[7,"button-wait"],[8,"release"],[9,"return"]]){
            const code=rom.readUInt8(o+d),handler=(role==="return"?opcodes:kinds).get(code);
            if(handler?.kind!==role||role==="message"&&w(o+d+1)!==0)return null;
            add(o+d,{...handler,params:handler.params??[]},role==="message"?[0]:[]);
        }
        // This is provenance for a separate native expansion proof. It
        // grants no read of the source or of any nested placeholder.
        const handler=commands.find(x=>x.kind==="message").target-1;
        return {commands,at,cart,child,messageSource:{parent:root,child,source:text,handler,runner:ROM+model.runner}};
    }
    // Only this exact coordinate-owned executable prefix is materialized.
    // The branch changes the original cursor through its original handler;
    // unknown commands after the prefix remain ordinary cartridge reads.
    function coordinatePrefix(model,root,descriptors){
        const catalog=model.messages,from=root-ROM,word=model.word;
        if(!catalog||word===null||!ok(from,11))return null;
        const first=rom.readUInt8(from),lock=catalog.kinds.get(first);
        if(lock?.kind!=="lock"||!lock.nativeYield)return null;
        const jumpOpcode=rom.readUInt8(from+6),slot=model.base+4*jumpOpcode;
        if(slot>=model.end)return null;
        const target=w(slot-ROM),handler=target-ROM-1;
        if(!(target&1)||
            !eq(handler,[0xb510,0x1c04])||call(handler+4)!==word||
            !eq(handler+8,[0x1c01,0x1c20])||!eq(call(handler+12),[0x6081,0x4770])||
            !eq(handler+16,[0x2000,0xbc10,0xbc02,0x4708]))return null;
        const dest=w(from+7)-ROM;
        if(dest<from+11||dest-from>4096||!ok(dest,5))return null;
        const overlap=(p,n,q,m)=>p<q+m&&q<p+n;
        const disjoint=(p,n)=>!overlap(p,n,model.base-ROM,model.end-model.base)&&
            !overlap(p,n,model.runner,120)&&!overlap(p,n,model.halfRead,22)&&
            !overlap(p,n,word,48)&&!overlap(p,n,handler,24)&&!overlap(p,n,call(handler+12),4)&&
            !overlap(p,n,lock.target-ROM-1,40)&&!overlap(p,n,lock.nativeYield.tag-ROM-1,lock.nativeYield.width)&&
            !descriptors.some(q=>overlap(p,n,q,16))&&
            ![...catalog.stds.values()].some(({first,end})=>overlap(p,n,first-ROM,end-first));
        if(!disjoint(from,11))return null;
        const addVar=p=>{
            if(!ok(p,5))return null;
            const opcode=rom.readUInt8(p),varHandler=model.opcodes.get(opcode);
            if(varHandler?.kind!=="var")return null;
            const lhs=h(p+1),rhs=h(p+3);
            if(lhs<0x4000||lhs>=0x8000||!disjoint(p,5)||
                overlap(p,5,varHandler.target-ROM-1,34))return null;
            return {offset:ROM+p,opcode,...varHandler,params:[2,2],operands:[lhs,rhs]};
        };
        const firstVar=addVar(from+1);
        if(!firstVar)return null;
        const commands=[{offset:root,opcode:first,...lock,operands:[]},firstVar,
            {offset:root+6,opcode:jumpOpcode,kind:"goto",target,wordRead:word,params:[4],operands:[ROM+dest]}];
        // Anchor the jump destination independently to a known handler
        // family; only normal variable-domain operands are yet owned.
        if(!disjoint(dest,5)||model.opcodes.get(rom.readUInt8(dest))?.kind!=="var")return null;
        let at=dest;
        for(let i=0;i<8;i++,at+=5){
            if(model.opcodes.get(rom.readUInt8(at))?.kind!=="var")break;
            if(!ok(at,5))return null;
            // Special-variable IDs call a separate native pointer table.
            // Keep this first command (including its opcode) raw.
            if(h(at+1)>=0x8000)break;
            const cmd=addVar(at);
            if(!cmd)return null;
            commands.push(cmd);
            if(!ok(at+5,1))return null;
        }
        const frontier=ROM+at,high=[];
        for(let n=0;n<8&&ok(at,5)&&disjoint(at,5);n++,at+=5){
            const opcode=rom.readUInt8(at),op=model.opcodes.get(opcode),lhs=h(at+1);
            if(op?.kind!=="var"||lhs<0x8000||overlap(at,5,op.target-ROM-1,34))break;
            high.push({offset:ROM+at,opcode,target:op.target,operands:[lhs,h(at+3)],
                runner:ROM+model.runner,base:model.base,end:model.end});
        }
        let callRow=null;
        if(high.length===2&&ok(at,3)&&disjoint(at,3)){
            const opcode=rom.readUInt8(at),slot=model.base+4*opcode;
            if(slot<model.end&&ok(slot-ROM,4)){
                callRow={offset:ROM+at,opcode,target:w(slot-ROM),operands:[h(at+1)],
                    runner:ROM+model.runner,ctx:model.ctx,base:model.base,end:model.end,prior:high.map(c=>c.offset)};
            }
        }
        let messageWait=null;
        if(callRow&&ok(at+17,1)&&disjoint(at+17,1)){
            // The staged effects module proves the intervening command
            // lengths. This is only a nomination until that exact prefix
            // and its direct MESSAGE are admitted together by the caller.
            const offset=at+17,opcode=rom.readUInt8(offset),role=catalog.kinds.get(opcode);
            if(role?.kind==="message-wait"&&role.nativeYield&&role.params.length===0)
                messageWait={offset:ROM+offset,opcode,target:role.target,yieldTarget:role.nativeYield.tag,busy:lit(role.nativeYield.tag-ROM+1),params:[],operands:[]};
        }
        return {commands,frontier,high,callRow,messageWait};
    }
    const launches=new Map();
    for(const p of find(rom,0xffff,0x1c20,HEADER+10,rom.length-38)){
        const f=p-10;
        if(!eq(f,[0xb530,0x1c05])||!is(f+4,4)||!is(f+6,1)||!is(f+8,2)||
            !eq(f+16,[0x1c20,0x1c29])||!is(f+24,0)||
            !eq(f+30,[0x0600,0x0e00,0x2801,0xd0f8,0xbc30,0xbc01,0x4700]))continue;
        const init=call(f+12),start=call(f+20),runner=call(f+26),
            ctx=lit(f+4),base=lit(f+6),end=lit(f+8),length=(end-base)/4;
        if(ctx===null||(ctx&3)||!(ctx>=0x02000000&&ctx+124<=0x02040000||ctx>=0x03000000&&ctx+124<=0x03008000)||
            ctx!==lit(f+24)||base===null||end===null||(base&3)||!Number.isInteger(length)||length<32||length>256||
            !ok(base-ROM,4*length)||
            !eq(init,[0xb500,0x1c03,0x2000,0x7058,0x6098,0x7018,0x6058,0x65d9,0x661a])||
            !eq(start,[0x6081,0x2101,0x7041,0x2001,0x4770])||
            !eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
            !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
            !eq(call(runner+106),[0x4708]))continue;
        const opcodes=new Map(),flagAddresses=new Set(),flagQueries=new Set();let halfRead=null;
        for(let i=0;i<length;i++){
            const target=w(base-ROM+4*i),a=target-ROM-1;
            if(!(target&1)||!ok(a,34))continue;
            if(eq(a,[0xb500])&&eq(a+6,[0x2000,0xbc02,0x4708])&&eq(call(a+2),[0x2100,0x7041,0x6081,0x4770])){
                opcodes.set(i,{kind:"end",target,arity:0});continue;
            }
            if(eq(a,[0xb500])&&eq(a+6,[0x0400,0x0c00])&&eq(a+14,[0x2000,0xbc02,0x4708])){
                const bit=call(a+10),rd=call(a+2);
                if(eq(rd,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])&&
                    eq(bit,[0xb510,0x0400,0x0c04,0x1c20])&&ok(call(bit+8),2)&&
                    eq(bit+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810])&&
                    ok(bit+28,12)&&[0x4301,0x4388].includes(h(bit+28))&&eq(bit+32,[0x2000,0xbc10,0xbc02,0x4708])&&
                    (halfRead===null||halfRead===rd)){
                    halfRead=rd;flagAddresses.add(call(bit+8));opcodes.set(i,{kind:"bit",target,arity:1});
                }
            }
        }
        if(halfRead===null||![...opcodes.values()].some(x=>x.kind==="end"))continue;
        for(let i=0;i<length;i++){
            const target=w(base-ROM+4*i),a=target-ROM-1;
            if(!(target&1)||!eq(a,[0xb530,0x1c05])||call(a+4)!==halfRead||
                !eq(a+8,[0x0400,0x0c00])||!ok(call(a+12),2)||!eq(a+16,[0x1c04,0x1c28])||
                call(a+20)!==halfRead||!eq(a+24,[0x8020,0x2000,0xbc30,0xbc02,0x4708]))continue;
            opcodes.set(i,{kind:"var",target,arity:2});
        }
        // Build additional operands from verified handlers, including
        // an acyclic closure for conditional subroutine targets.
        for(let i=0;i<length;i++){
            const target=w(base-ROM+4*i),a=target-ROM-1;
            if(!(target&1)||!ok(a,46))continue;
            if(eq(a,[0xb510,0x1c04])&&call(a+4)===halfRead&&eq(a+8,[0x0400,0x0c00])&&
                eq(a+16,[0x70a0,0x2000,0xbc10,0xbc02,0x4708])){
                // The getter reuses the independently proved flag-address
                // resolver. It reads one bit and writes only the Boolean
                // comparison byte in the original script context.
                const bit=call(a+12);
                if(eq(bit,[0xb510,0x0400,0x0c04,0x1c20])&&flagAddresses.has(call(bit+8))&&
                    eq(bit+12,[0x2800,0xd009,0x7800,0x2107,0x4021,0x4108,0x2101,0x4008,
                        0x2800,0xd001,0x2001,0xe000,0x2000,0xbc10,0xbc02,0x4708])){
                    flagQueries.add(bit);opcodes.set(i,{kind:"test-bit",target,arity:1});
                }
            }else if(eq(a,[0xb500])&&eq(a+6,[0x2000,0xbc02,0x4708])){
                const pop=call(a+2);
                if(eq(pop,[0xb510,0x1c04])&&eq(pop+8,[0x60a0,0xbc10,0xbc01,0x4700])&&
                    eq(call(pop+4),[0xb500,0x1c02,0x7810,0x2800,0xd008,0x3801,0x7010]))
                    opcodes.set(i,{kind:"return",target,arity:0});
            }else if(eq(a,[0xb530,0x1c04])&&call(a+4)===halfRead&&call(a+20)===halfRead&&
                eq(a+8,[0x0400,0x0c00])&&ok(call(a+12),2)&&eq(a+16,[0x8805,0x1c20])&&
                eq(a+24,[0x1c01,0x0409,0x0c09,0x1c28])&&eq(a+36,[0x70a0,0x2000,0xbc30,0xbc02,0x4708])&&
                eq(call(a+32),[0xb500,0x0400,0x0c00,0x0409,0x0c09,0x4288,0xd201,0x2000,0xe004,
                    0x4288,0xd001,0x2002,0xe000,0x2001,0xbc02,0x4708])){
                opcodes.set(i,{kind:"compare",target,arity:2});
            }else if(eq(a,[0xb500])&&call(a+2)===halfRead&&eq(a+6,[0x0400,0x0c00])&&
                ok(call(a+10),2)&&eq(a+14,[0x0600,0x0e00])&&ok(call(a+18),2)&&
                eq(a+22,[0x2000,0xbc02,0x4708])){
                opcodes.set(i,{kind:"narrow",target,arity:1});
            }else if(eq(a,[0xb530,0x1c05,0x68a8,0x7804,0x3001,0x60a8,0x1c28])&&
                ok(a,54)&&eq(a+18,[0x1c02])&&is(a+20,1)&&eq(a+22,[0x0060,0x1900,0x78ab,0x18c0,
                    0x1840,0x7800,0x2801,0xd103,0x1c28,0x1c11])&&eq(a+46,[0x2000,0xbc30,0xbc02,0x4708])){
                const rd=call(a+14),push=call(a+42),table=lit(a+20),at=table-ROM;
                if(!eq(rd,[0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
                    0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708])||
                    !ok(at,18)||
                    ![1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1].every((v,i)=>rom.readUInt8(at+i)===v))continue;
                const kind=eq(push,[0x6081,0x4770])?"goto-if":
                    eq(push,[0xb530,0x1c04,0x1c0d,0x68a1])&&ok(call(push+8),2)&&
                    eq(push+12,[0x60a5,0xbc30,0xbc01,0x4700])?"call-if":null;
                if(kind)opcodes.set(i,{kind,target,params:[1,4],wordRead:rd,take:a,table});
            }
        }
        const wordReads=new Set([...opcodes.values()].filter(x=>x.kind==="call-if"||x.kind==="goto-if").map(x=>x.wordRead));
        const word=wordReads.size===1?[...wordReads][0]:null;
        for(let i=0;i<length;i++)if(!opcodes.has(i)){
            const target=w(base-ROM+4*i),a=target-ROM-1;
            if(!(target&1)||!ok(a,8))continue;
            const model=fixedOperands(a,halfRead,word);
            if(model)opcodes.set(i,{...model,target});
        }
        launches.set(f,{base,end,ctx,runner,halfRead,opcodes,flagQueries,streams:new Map(),word});
        if(launches.size>8)return {plans:[],sites:new Map(),targets:new Set()};
    }
    if(!launches.size)return {plans,sites,targets};
    // A bounded native loop compares a contiguous list of flag IDs
    // before calling exactly the same independently verified getter.
    const flagQueries=new Set([...launches.values()].flatMap(m=>[...m.flagQueries]));
    if(flagQueries.size)for(const p of find(rom,0xffff,0x8803,HEADER+32,rom.length-28)){
        if(!eq(p-32,[0x2100])||!is(p-30,4)||!is(p-28,0)||!eq(p-26,[0xe009])||
            !eq(p-12,[0x2000,0xe00d,0x3002,0x3101])||(h(p-4)&0xff00)!==0x2900||h(p-2)!==0xdc0a||
            !eq(p,[0x8803,0x429a,0xd1f8,0x1c10])||!flagQueries.has(call(p+8))||
            !eq(p+12,[0x0600,0x2800,0xd1f0,0x2001,0x7020,0xbc10,0xbc01,0x4700]))continue;
        const top=h(p-4)&255,n=top+1,base=lit(p-28),off=base-ROM,flag=ok(off,2)?h(off):-1;
        if(n<2||n>32||(base&1)||!ok(off,2*n)||off<p+28&&p-32<off+2*n||flag<0||flag+top>=0x8000)continue;
        if(!Array.from({length:n},(_,i)=>h(off+2*i)===flag+i).every(Boolean))continue;
        sites.set(ROM+p,`R[3]=R[1]>=0&&R[1]<=${top}&&R[0]==${hex(base)}+2*R[1]?g.readProvedCartHalf(R[0],${flag}+R[1]):g.ldrh(R[0]);`);
    }
    function close(model,source){
        const from=source-ROM;
        if(source===null||model.streams.size>=48||model.streams.has(source)||!ok(from,3))return;
        const commands=new Map(),owned=new Map(),edges=new Map(),entryKinds=new Map(),pending=[[from,false]];
        let terminal=false;
        for(let i=0;i<pending.length;i++){
            const [off,child]=pending[i];
            if(entryKinds.has(off)){if(entryKinds.get(off)!==child)return;continue;}
            if(commands.size>=256||!ok(off,1))return;
            const opcode=rom.readUInt8(off),command=model.opcodes.get(opcode);
            const params=command?.params??Array(command?.arity??0).fill(2),size=1+params.reduce((x,y)=>x+y,0);
            if(!command||!ok(off,size))return;
            let p=off+1;
            const operands=params.map(n=>{
                const v=n===1?rom.readUInt8(p):n===2?h(p):w(p);
                p+=n;return v;
            });
            const conditional=command.kind==="call-if"||command.kind==="goto-if";
            const dest=conditional?operands[1]-ROM:null;
            // A scoped jump within a subroutine may share a distant
            // one-byte ScriptReturn. Do not invent an extended bank or
            // decode a distant arbitrary command chain.
            const remoteReturn=command.kind==="goto-if"&&child&&ok(dest,1)&&
                model.opcodes.get(rom.readUInt8(dest))?.kind==="return";
            if(["bit","test-bit"].includes(command.kind)&&operands[0]>=0x8000||
                ["compare","var"].includes(command.kind)&&!(operands[0]>=0x4000&&operands[0]<0x8000)||
                conditional&&(operands[0]>=6||!ok(dest,1)||!remoteReturn&&Math.abs(operands[1]-source)>0x4000)||
                command.kind==="return"&&!child)return;
            for(let k=0;k<size;k++){if(owned.has(off+k))return;owned.set(off+k,off);}
            commands.set(off,{offset:ROM+off,opcode,...command,params,operands});
            entryKinds.set(off,child);
            const exits=command.kind==="end"||command.kind==="return";
            const next=exits?[]:[[off+size,child]];
            if(conditional)next.push([operands[1]-ROM,command.kind==="call-if"||child]);
            edges.set(off,new Set(next.map(t=>t[0])));
            pending.push(...next);
            terminal||=exits;
        }
        // A sibling path can converge on an already verified command.
        // Backward jumps are accepted only when the complete owned graph
        // is acyclic, so repeating a cursor cannot fake closure.
        const indegree=new Map([...commands.keys()].map(k=>[k,0]));
        for(const targets of edges.values())for(const t of targets)indegree.set(t,indegree.get(t)+1);
        const ready=[...indegree].filter(([,q])=>q===0).map(([k])=>k);
        for(let i=0;i<ready.length;i++)for(const t of edges.get(ready[i])){
            const remain=indegree.get(t)-1;indegree.set(t,remain);if(!remain)ready.push(t);
        }
        if(terminal&&commands.size>=3&&commands.size<256&&ready.length===commands.size)
            model.streams.set(source,[...commands.values()]);
    }
    for(const p of find(rom,0xf800,0xf000,HEADER+2,rom.length-3)){
        const model=launches.get(call(p));
        if(model&&is(p-2,0))close(model,lit(p-2));
    }
    for(const model of launches.values())for(const plan of world){
        for(const {tag,target} of plan.triggers.values())if(tag&1)close(model,target);
        for(const target of plan.predicateRoots??[])close(model,target);
    }
    const messageRoots=new Set(world.flatMap(p=>[...(p.backgroundRoots??[])])),
        coordinateRoots=new Set(world.flatMap(p=>[...(p.coordinateRoots??[])])),
        coordinateDescriptors=world.flatMap(p=>[...(p.coordinates?.keys()??[])].map(a=>a-ROM));
    for(const model of launches.values()){
        const standard=new Map(),provedBytes=new Set(),provedHandlers=new Set(),stdSites=new Set(),nativeYields=new Set();
        const ownedLookaheads=[];
        const commands=[...model.streams.values()].flat(),messageCommands=new Map(),owned=new Map(),closed=new Map(),acceptedMessages=[];
        // Legacy traversal keeps its own 48-stream limit. Admit this
        // bounded family atomically, independently of root order.
        if(messageRoots.size&&messageRoots.size<=512){
            model.messages=messageCatalog(model.base,(model.end-model.base)/4,model.runner,model.word,model.opcodes);
            let conflict=false;
            for(const cmd of commands){
                const params=cmd.params??Array(cmd.arity??0).fill(2);
                for(let i=0;i<=params.reduce((n,w)=>n+w,0);i++)
                    owned.set(cmd.offset+i,cmd.offset);
            }
            const oldHandlers=new Set(commands.map(x=>model.base+4*x.opcode)),messageBytes=new Set();
            if(model.messages)for(const root of messageRoots){
                if(model.streams.has(root))continue;
                const x=closedMessage(model,root);
                if(!x)continue;
                closed.set(root,x);
                for(const cmd of x.commands){
                    const {offset,params,opcode}=cmd;
                    if(!messageCommands.has(offset))messageCommands.set(offset,cmd);
                    for(let i=0;i<=params.reduce((n,w)=>n+w,0);i++){
                        const a=offset+i,prior=owned.get(a);
                        if(prior!==undefined&&(prior!==offset||!messageBytes.has(a)))conflict=true;
                        owned.set(a,offset);messageBytes.add(a);
                    }
                    if(!oldHandlers.has(model.base+4*opcode))provedHandlers.add(model.base+4*opcode);
                }
            }
            if(!conflict&&messageBytes.size<=8192){
                for(const [root,x] of closed){
                    model.streams.set(root,x.commands);
                    standard.set(x.cart,x.child);stdSites.add(x.at);
                    acceptedMessages.push(x.messageSource);
                }
                for(const a of messageBytes)provedBytes.add(a);
                commands.push(...messageCommands.values());
                // Commit these ordinary code roots with their parent batch,
                // never from a merely recognized command table entry.
                for(const {nativeYield:y} of messageCommands.values()){
                    if(!y)continue;
                    const lo=y.tag-1,hi=lo+y.width;
                    if([...owned.keys()].some(a=>a>=lo&&a<hi)||
                        [...model.messages.stds.values()].some(({first,end})=>first<hi&&lo<end))continue;
                    nativeYields.add(y.tag);
                    const proof=y.contextSlot===undefined?null:lookahead.prove(rom,y);
                    if(proof)ownedLookaheads.push(proof);
                }
            }else provedHandlers.clear();
        }
        const coordinatePrefixes=new Map();
        if(coordinateRoots.size&&coordinateRoots.size<=512&&coordinateDescriptors.length<=4096){
            model.messages??=messageCatalog(model.base,(model.end-model.base)/4,model.runner,model.word,model.opcodes);
            const prior=new Map(),partial=new Map(),active=new Map(),partialBytes=new Map();
            const width=cmd=>1+(cmd.params??Array(cmd.arity??0).fill(2)).reduce((n,w)=>n+w,0);
            for(const cmd of commands)for(let i=0;i<width(cmd);i++)prior.set(cmd.offset+i,cmd.offset);
            let conflict=false;
            for(const root of coordinateRoots){
                if(model.streams.has(root))continue;
                const p=coordinatePrefix(model,root,coordinateDescriptors);
                if(!p)continue;
                active.set(root,p);
                for(const cmd of p.commands){
                    partial.set(cmd.offset,cmd);
                    for(let i=0;i<width(cmd);i++){
                        const a=cmd.offset+i;
                        if(prior.has(a)||partialBytes.has(a)&&partialBytes.get(a)!==cmd.offset)conflict=true;
                        partialBytes.set(a,cmd.offset);
                    }
                }
            }
            // Preserve every legacy stream, even if the optional family
            // would exceed the old total generated-command limit.
            if(!conflict&&partialBytes.size<=8192&&commands.length+partial.size<=2048){
                const oldHandlers=new Set(commands.map(cmd=>model.base+4*cmd.opcode));
                for(const [root,p] of active)coordinatePrefixes.set(root,p);
                for(const a of partialBytes.keys())provedBytes.add(a);
                for(const cmd of partial.values()){
                    const k=model.base+4*cmd.opcode;
                    if(!oldHandlers.has(k))provedHandlers.add(k);
                    if(cmd.nativeYield)nativeYields.add(cmd.nativeYield.tag);
                    commands.push(cmd);
                }
            }
        }
        if(!model.streams.size&&!coordinatePrefixes.size)continue;
        if(commands.length>2048)continue;
        const bytes=new Map(),callbacks=new Map(),more=new Map();
        for(const {offset,opcode,target,operands,params,wordRead,take,table,reads} of commands){
            bytes.set(offset,opcode);callbacks.set(model.base+4*opcode,target);
            let a=offset+1;
            for(const [i,v] of operands.entries())for(let j=0;j<params[i];j++)bytes.set(a++,(v>>>(8*j))&255);
            if(wordRead!==undefined){
                for(const [off,reg,src] of [[6,6,0],[12,5,0],[18,4,0],[24,0,2]])
                    more.set(wordRead+off,{reg,src,plus:off===18||off===24?1:0});
            }
            if(take!==undefined){
                more.set(take+6,{reg:4,src:0,plus:0});more.set(take+32,{reg:0,src:0,plus:0});
                for(let j=0;j<18;j++)bytes.set(table+j,rom.readUInt8(table-ROM+j));
            }
            for(const {at,reg,src} of reads??[])more.set(at,{reg,src,plus:0});
        }
        const i=tentative.length, local=new Map(), ambiguous=new Set();
        const plan={bytes,callbacks,streams:model.streams,coordinatePrefixes,standard,provedBytes,provedHandlers,
            engine:{base:model.base,end:model.end,runner:ROM+model.runner,catalog:model.messages},
            commandStarts:new Set(commands.map(c=>c.offset)),lookahead:ownedLookaheads.length>0};
        const claim=(p,code)=>{
            if(local.has(p)&&local.get(p)!==code)ambiguous.add(p);
            local.set(p,code);
        };
        const {runner,halfRead}=model;
        for(const [at,reg,src] of [[runner+84,1,2],[halfRead+4,0,2],[halfRead+10,1,2]])
            claim(ROM+at,`R[${reg}]=NativeScriptRecords.byte${i}(g,R[${src}]);`);
        for(const [at,{reg,src,plus}] of more)claim(ROM+at,`R[${reg}]=NativeScriptRecords.byte${i}(g,R[${src}]${plus?"+"+plus:""});`);
        for(const at of stdSites)claim(ROM+at,`R[1]=NativeScriptRecords.standard${i}(g,R[1]);`);
        claim(ROM+runner+102,`R[1]=NativeScriptRecords.handler${i}(g,R[1]);`);
        ownedLookaheads.forEach(proof=>claim(proof.site,lookahead.emit(proof,i)));
        tentative.push({plan,local,ambiguous,acceptedMessages,nativeYields});
    }
    // Ambiguous physical readers must not depend on launch scan order.
    // Exclude whole families before publishing seeds, bytes or text owners.
    const counts=new Map();
    tentative.forEach(({local})=>local.forEach((_,a)=>counts.set(a,(counts.get(a)??0)+1)));
    tentative.forEach(({plan,local,ambiguous,acceptedMessages,nativeYields})=>{
        if(ambiguous.size||[...local.keys()].some(a=>counts.get(a)>1||sites.has(a)))return;
        const index=plans.push(plan)-1;
        local.forEach((code,a)=>{if(code)sites.set(a,code.replace(/NativeScriptRecords\.([a-z]+)\d+\(/g,`NativeScriptRecords.$1${index}(`));});
        plan.callbacks.forEach(v=>targets.add(v));
        nativeYields.forEach(v=>targets.add(v));
        messageSources.push(...acceptedMessages);
    });
    return {plans,sites,targets,messageSources};
}

// Materialize only the consecutive portion whose native SETVAR guards
// survived installation. A missing earlier proof keeps everything after it raw.
function admitSpecial(plans,approved){
    const admitted=new Set();
    plans.forEach(p=>p.coordinatePrefixes.forEach(prefix=>{
      for(let j=0;j<prefix.high.length;j++){
        const row=prefix.high[j];
        if(!approved.has(row.offset))break;
        const values=[row.opcode,row.operands[0]&255,row.operands[0]>>>8,row.operands[1]&255,row.operands[1]>>>8];
        if(p.callbacks.get(row.base+4*row.opcode)!==row.target||
            values.some((v,i)=>p.bytes.has(row.offset+i)&&
                (!p.provedBytes.has(row.offset+i)||p.bytes.get(row.offset+i)!==v)))break;
        values.forEach((v,i)=>{p.bytes.set(row.offset+i,v);p.provedBytes.add(row.offset+i);});
        admitted.add(row.offset);
      }
    }));
    return admitted;
}
function admitSpecialCalls(plans,approved,admittedVars){
    const admitted=new Set();
    plans.forEach(p=>p.coordinatePrefixes.forEach(({callRow:row})=>{
        if(!row||!approved.has(row.offset)||!row.prior.every(a=>admittedVars.has(a)))return;
        const values=[row.opcode,row.operands[0]&255,row.operands[0]>>>8],slot=row.base+4*row.opcode;
        if((p.callbacks.has(slot)&&p.callbacks.get(slot)!==row.target)||
            values.some((v,i)=>p.bytes.has(row.offset+i)&&
                (!p.provedBytes.has(row.offset+i)||p.bytes.get(row.offset+i)!==v)))return;
        if(!p.callbacks.has(slot)){p.callbacks.set(slot,row.target);p.provedHandlers.add(slot);}
        values.forEach((v,i)=>{p.bytes.set(row.offset+i,v);p.provedBytes.add(row.offset+i);});
        admitted.add(row.offset);
    }));
    return admitted;
}
function admitStagedEffects(plan,candidate){
    const {base,end}=candidate;
    const bytes=new Map(),handlers=new Map();
    for(let j=0;j<candidate.records.length;j++){
        const {offset,opcode,target,operands,params}=candidate.records[j],slot=base+4*opcode;
        if(slot<base||slot>=end||(plan.callbacks.has(slot)&&plan.callbacks.get(slot)!==target)||
            (handlers.has(slot)&&handlers.get(slot)!==target))return false;
        handlers.set(slot,target);
        const raw=[opcode];
        operands.forEach((v,i)=>{for(let b=0;b<params[i];b++)raw.push((v>>>(8*b))&255);});
        for(let i=0;i<raw.length;i++){
            const a=offset+i;
            if(bytes.has(a)||plan.bytes.has(a))return false;
            bytes.set(a,raw[i]);
        }
    }
    bytes.forEach((v,a)=>{plan.bytes.set(a,v);plan.provedBytes.add(a);});
    handlers.forEach((v,a)=>{if(!plan.callbacks.has(a)){plan.callbacks.set(a,v);plan.provedHandlers.add(a);}});
    return true;
}
// A newly proved parent can call an already translated standard child.
// Keep the old ownership for complete, byte-identical records only. A
// partial instruction, changed handler, or internally overlapping receipt
// must not turn into permission to read the surrounding script.
function admitAdditionalEffects(plan,candidate){
    const {base,end}=candidate,seen=new Set(),unowned=[];
    if(!Number.isInteger(base)||!Number.isInteger(end)||end<=base||!Array.isArray(candidate.records))return false;
    for(const r of candidate.records){
        if(!Number.isInteger(r.offset)||!Number.isInteger(r.opcode)||r.opcode<0||r.opcode>255||
            !Number.isInteger(r.target)||!(r.target&1)||!Array.isArray(r.params)||
            !Array.isArray(r.operands)||r.params.length!==r.operands.length||
            r.params.some(n=>![1,2,4].includes(n))||r.operands.some(v=>!Number.isInteger(v)))return false;
        const raw=[r.opcode];
        r.operands.forEach((v,i)=>{for(let k=0;k<r.params[i];k++)raw.push((v>>>(8*k))&255);});
        const first=r.offset,slot=base+4*r.opcode;
        if(slot<base||slot>=end)return false;
        let present=0,exact=0;
        for(const [i,v] of raw.entries()){
            const p=first+i;
            if(seen.has(p))return false;
            seen.add(p);
            if(plan.bytes.has(p)){present++;if(plan.bytes.get(p)===v)exact++;}
        }
        if(present===0)unowned.push(r);
        else if(exact!==raw.length||plan.callbacks.get(slot)!==r.target)return false;
    }
    return admitStagedEffects(plan,{base,end,records:unowned});
}

function ownsUnscopedEffects(plan,{base,end,records}={}){
    if(!Number.isInteger(base)||!Number.isInteger(end)||end<=base||!Array.isArray(records)||!records.length)return false;
    return records.every(r=>{
        if(!Number.isInteger(r.offset)||!Number.isInteger(r.opcode)||r.opcode<0||r.opcode>255||
            (base+4*r.opcode)>=end||plan.callbacks.get(base+4*r.opcode)!==r.target||
            !Array.isArray(r.params)||!Array.isArray(r.operands)||r.params.length!==r.operands.length||
            r.params.some(n=>![1,2,4].includes(n))||r.operands.some(v=>!Number.isInteger(v)))return false;
        const row=[r.opcode];
        r.operands.forEach((v,i)=>{for(let j=0;j<r.params[i];j++)row.push((v>>>(8*j))&255);});
        return row.every((v,i)=>plan.bytes.get(r.offset+i)===v&&!plan.byteOwners?.has(r.offset+i));
    });
}

// Some event roots have native runtime custody in addition to a
// static script shape. Publish each complete root atomically and gate
// every opcode/operand lane, not only the first fetch.
function admitScopedEffects(plan,{base,end,owners}={}){
    if(!Number.isInteger(base)||!Number.isInteger(end)||end<=base||
        !Array.isArray(owners)||!owners.length||(plan.byteOwners?.size??0)>16384)return false;
    const ids=[],records=[],seen=new Set(),staged=[];
    for(const [i,row] of owners.entries()){
        if(!Array.isArray(row.records)||!row.records.length||typeof row.render!=="function")return false;
        ids.push(row.render);
        for(const r of row.records){
            if(!Number.isInteger(r.offset)||!Number.isInteger(r.opcode)||r.opcode<0||r.opcode>255||
                !Number.isInteger(r.target)||!(r.target&1)||!Array.isArray(r.params)||
                !Array.isArray(r.operands)||r.operands.length!==r.params.length||
                r.params.some(n=>![1,2,4].includes(n))||r.operands.some(v=>!Number.isInteger(v)))return false;
            const n=1+r.params.reduce((x,y)=>x+y,0);
            for(let j=0;j<n;j++){
                const addr=r.offset+j;
                if(seen.has(addr))return false;
                seen.add(addr);staged.push([addr,i]);
            }
            records.push(r);
        }
    }
    if(staged.length+(plan.byteOwners?.size??0)>16384||
        !admitStagedEffects(plan,{base,end,records}))return false;
    const old=plan.byteOwnerCode?.length??0;
    (plan.byteOwnerCode??=[]).push(...ids);
    for(const [addr,i] of staged)(plan.byteOwners??=new Map()).set(addr,old+i);
    return true;
}

// Another independently proved VM caller may reuse an immutable standard
// child. Widen only the exact byte-identical, already-owned lanes, keeping
// old runtime checks as an alternative. Never add a grant or callback here.
function appendExactScopedAlias(plan,{base,end,records,priorOwner,planIndex,render}={}){
    if(!Number.isInteger(base)||!Number.isInteger(end)||end<=base||
        !Number.isInteger(planIndex)||planIndex<0||!Number.isInteger(priorOwner)||priorOwner<0||
        typeof plan?.byteOwnerCode?.[priorOwner]!=="function"||typeof render!=="function"||
        !Array.isArray(records)||!records.length||records.length>64)return false;
    const found=new Set();
    for(const row of records){
        const {offset,opcode,target,params,operands}=row??{},slot=base+4*opcode;
        if(!Number.isInteger(offset)||!Number.isInteger(opcode)||opcode<0||opcode>255||
            slot>=end||!Number.isInteger(target)||!(target&1)||plan.callbacks?.get(slot)!==target||
            !plan.commandStarts?.has(offset)||!Array.isArray(params)||!Array.isArray(operands)||
            params.length!==operands.length||params.some(n=>![1,2,4].includes(n))||
            operands.some(v=>!Number.isInteger(v)))return false;
        const raw=[opcode];
        operands.forEach((v,i)=>{for(let j=0;j<params[i];j++)raw.push((v>>>(8*j))&255);});
        for(const [i,v] of raw.entries()){
            const a=offset+i;
            if(found.has(a)||plan.bytes?.get(a)!==v||!plan.provedBytes?.has(a)||plan.byteOwners?.get(a)!==priorOwner)return false;
            found.add(a);
        }
    }
    if(!found.size||found.size>512)return false;
    const i=plan.byteOwnerCode.length;
    plan.byteOwnerCode.push(name=>render(name+"Extra")+"\n"+
        "private static boolean "+name+"(Game g){return ownerMatches"+planIndex+"(g,"+priorOwner+")||"+name+"Extra(g);}");
    for(const a of found)plan.byteOwners.set(a,i);
    return true;
}

function emit(dir,plans){
    const out=["package com.gba2apk.game;","final class NativeScriptRecords {"];
    for(const [i,{bytes,callbacks,standard,provedBytes,provedHandlers,commandStarts,lookahead,byteOwners,byteOwnerCode}] of plans.entries()){
        const ownerName=k=>`scriptByteOwner${i}_${k}`;
        for(const [k,render] of (byteOwnerCode??[]).entries())out.push(render(ownerName(k)));
        if(byteOwnerCode?.length){
            out.push(`static boolean ownerMatches${i}(Game g,int owner){switch(owner){`,
                ...byteOwnerCode.map((_,k)=>`case ${k}:return ${ownerName(k)}(g);`),"default:return false;}}");
        }
        const valueAt=(a,v,forceProved=false)=>{
            const owner=byteOwners?.get(a),value=(forceProved||provedBytes?.has(a))?`g.readProvedCartByte(p,${v})`:`${v}`;
            return owner===undefined?value:`${ownerName(owner)}(g)?${value}:g.rb(p)`;
        };
        const ordered=[...bytes].sort((a,b)=>a[0]-b[0]),parts=[];
        for(let k=0;k<ordered.length;k+=64)parts.push(ordered.slice(k,k+64));
        out.push(`static int byte${i}(Game g,int p){`);
        for(const [j,part] of parts.entries())
            out.push(`if(p>=${hex(part[0][0])}&&p<=${hex(part.at(-1)[0])})return bytes${i}_${j}(g,p);`);
        out.push("return g.rb(p);}");
        for(const [j,part] of parts.entries())
            out.push(`private static int bytes${i}_${j}(Game g,int p){switch(p){`,
                ...part.map(([a,v])=>`case ${hex(a)}:return ${valueAt(a,v)};`),"default:return g.rb(p);}}");
        out.push(`static int handler${i}(Game g,int p){switch(p){`,
            ...[...callbacks].map(([a,v])=>`case ${hex(a)}:return ${provedHandlers?.has(a)?`g.readProvedCartWord(p,${hex(v)})`:hex(v)};`),"default:return g.rw(p);}}");
        if(lookahead&&commandStarts?.size){
            const approved=[...commandStarts].sort((a,b)=>a-b);
            out.push(`static int command${i}(Game g,int p){switch(p){`);
            approved.forEach(a=>out.push(`case ${hex(a)}:return ${valueAt(a,bytes.get(a),true)};`));
            out.push("default:return g.rb(p);}}");
        }
        if(standard?.size)out.push(`static int standard${i}(Game g,int p){switch(p){`,
            ...[...standard].map(([a,v])=>`case ${hex(a)}:return g.readProvedCartWord(p,${hex(v)});`),"default:return g.rw(p);}}");
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeScriptRecords.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,admitSpecial,admitSpecialCalls,admitStagedEffects,admitAdditionalEffects,admitScopedEffects,appendExactScopedAlias,ownsUnscopedEffects,emit};
