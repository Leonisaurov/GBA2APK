"use strict";
// Offline structure witness only. No script bytes, pointers, actions or
// dispatch roots are installed in the application by this module.
const ROM=0x08000000,find=require("./halfword-candidates");

// Movement tasks do not synchronously call the action dispatcher. Discover
// only the candidate behind an independently shaped sprite wrapper and its
// held-action branch sharing the movement worker's readiness predicate.
function inspectActionDispatchCandidates(rom,{arena,readiness}={}){
    if(!Number.isInteger(arena)||!Number.isInteger(readiness))return [];
    const ok=(p,n)=>Number.isInteger(p)&&p>=0xc0&&p<=rom.length-n;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const eq=(p,x)=>!(p&1)&&ok(p,2*x.length)&&x.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return -1;
        const slot=((p+4)&~3)+4*(h(p)&255);
        return ok(slot,4)?w(slot):-1;
    };
    const candidates=new Map();
    let examined=0;
    for(const pos of find(rom,0xffff,0x202e,0xc4,rom.length-24)){
        if(++examined>32768)return [];
        const wrap=pos-4,held=bl(wrap+20);
        if(!eq(wrap,[0xb500,0x1c01,0x202e,0x5e0a,0x00d0,0x1880,0x0080])||
            lit(wrap+14,2)!==arena||!eq(wrap+16,[0x1880])||
            lit(wrap+18,2)<=ROM+0xc0||!(lit(wrap+18,2)&1)||!ok(lit(wrap+18,2)-ROM-1,2)||
            !eq(wrap+24,[0xbc01,0x4700])||
            !eq(held,[0xb570,0x1c04,0x1c0d,0x1c16])||
            !ok(bl(held+8),2)||!eq(held+12,[0x1c20,0x1c29])||!ok(bl(held+16),2)||
            !eq(held+20,[0x1c20])||bl(held+22)!==readiness-ROM||
            !eq(held+26,[0x0600,0x2800,0xd004,0x1c20,0x1c29])||!eq(held+40,[0xe00a]))continue;
        const d=bl(held+36);
        if(!eq(d,[0xb510,0x1c04])||!eq(d+6,[0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,
             0x0092,0x1812,0x6812,0x1c20])||!eq(bl(d+26),[0x4710]))continue;
        const pc=ROM+d;
        if(!candidates.has(pc))candidates.set(pc,{dispatcher:pc,held:ROM+held,spriteWrappers:[]});
        const row=candidates.get(pc);
        if(row.held!==ROM+held||candidates.size>8||row.spriteWrappers.length>=256)return [];
        row.spriteWrappers.push(ROM+wrap+1);
    }
    return [...candidates.values()];
}

function prove(rom,request,isProtected){
    if(!request||typeof isProtected!=="function")return null;
    const {apply,wait,runner,base,end,actionDispatch:explicitDispatch}=request;
    const ok=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,x)=>!(p&1)&&ok(p,2*x.length)&&x.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return -1;
        const slot=((p+4)&~3)+4*(h(p)&255);
        return ok(slot,4)?w(slot):-1;
    };
    const ram=(p,n)=>Number.isInteger(p)&&p>=0x02000000&&p<=0x02040000-n;
    const thumb=(p,n)=>Number.isInteger(p)&&(p&1)!==0&&ok(p-1,n);
    const clear=(p,n)=>isProtected(p,n)===false;
    const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
    if(wait!==apply+7||!ok(apply,10)||(base&3)||(end&3)||!ok(base,end-base)||
        end-base<128||end-base>1024||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const opcodeCell=p=>base+4*b(p);
    const ac=opcodeCell(apply),wc=opcodeCell(wait);
    if(ac>=end||wc>=end||ac===wc)return null;
    const at=w(ac),wt=w(wc);
    if(!thumb(at,58)||!thumb(wt,64))return null;
    const a=at-1,q=wt-1;
    if(!eq(a,[0xb530,0x1c05])||!eq(a+8,[0x0400,0x0c00])||
        !eq(a+16,[0x1c04,0x0424,0x0c24,0x1c28])||!eq(a+28,[0x1c03,0x0620,0x0e00])||
        !eq(a+36,[0x680a,0x7951,0x7912])||!eq(a+48,[0x8004,0x2000,0xbc30,0xbc02,0x4708])||
        !eq(q,[0xb510,0x1c04])||!eq(q+8,[0x0400,0x0c00])||!eq(q+16,[0x0400,0x0c01,0x2900,0xd001])||
        !eq(q+26,[0x8001])||!eq(q+32,[0x6802,0x2004,0x5610,0x8008])||
        !eq(q+42,[0x2005,0x5610,0x8008])||!eq(q+50,[0x1c20])||
        !eq(q+56,[0x2001,0xbc10,0xbc02,0x4708]))return null;
    const half=bl(a+4),word=bl(a+24),v=bl(a+12),savedId=lit(a+46,0),saveRoot=lit(a+34,1),
        grp=lit(q+28,1),map=lit(q+40,1),cont=lit(q+48,1);
    if(bl(q+4)!==half||bl(q+12)!==v||lit(q+24,0)!==savedId||
        lit(q+30,0)!==saveRoot||(saveRoot&3)||saveRoot<0x03000000||saveRoot>0x03007ffc||
        !ram(savedId,2)||(savedId&1)||grp!==savedId+2||map!==savedId+4||!ram(map,2)||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
        !eq(word,[0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,0x6099,0x7850,0x3101,0x6099,
            0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708])||
        !eq(v,[0xb510,0x0400,0x0c04,0x1c20])||!ok(bl(v+8),2)||
        !eq(v+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708]))return null;
    const setWait=bl(q+52),f=cont-1;
    if(!thumb(cont,26)||!eq(setWait,[0x2202,0x7042,0x6041,0x4770])||
        !eq(f,[0xb500])||lit(f+2,0)!==savedId||lit(f+6,1)!==map||lit(f+10,2)!==grp||
        !eq(f+4,[0x7800])||!eq(f+8,[0x7809])||!eq(f+12,[0x7812])||
        !eq(f+18,[0x0600,0x0e00,0xbc02,0x4708]))return null;
    const setup=bl(a+42),lookup=bl(setup+20),resolver=bl(lookup+16),hi=bl(resolver+18);
    if(!eq(setup,[0xb510,0xb081,0x1c1c,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x466b])||
        !eq(setup+24,[0x0600,0x2800,0xd001,0x2001,0xe013])||
        !eq(lookup,[0xb510,0x1c1c,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12])||
        !eq(lookup+20,[0x7020,0x0600,0x0e00,0x2810,0xd001,0x2000,0xe000,0x2001])||
        !eq(resolver,[0xb500,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x28fe,0xd902])||
        !eq(resolver+22,[0xe001])||!ok(bl(resolver+24),2)||
        !eq(hi,[0xb510,0x0600,0x0e03,0x2200])||
        !eq(hi+10,[0x00d0,0x1880,0x0080,0x1901,0x7808,0x07c0,0x2800,0xd006,0x7a08,0x4298,0xd103])||
        !eq(hi+40,[0x1c50,0x0600,0x0e02,0x2a0f,0xd9eb,0x2010]))return null;
    const arena=lit(hi+8,4),task=lit(setup+34,0),t=task-1;
    if(!ram(arena,16*36)||(arena&3)||!thumb(task,0x42)||!eq(t,[0xb5f0,0xb081,0x0600,0x0e07,0x2500,0x466e])||
        !eq(t+48,[0x1c68,0x0600,0x0e05,0x2d0f,0xd9e8]))return null;
    const worker=bl(t+44),getter=bl(t+32);
    if(lit(worker+44,1)!==arena||
        !eq(worker+72,[0x7831,0x29fe,0xd10a])||
        !eq(worker+100,[0x1c20])||!eq(worker+106,[0x0600,0x2800,0xd104,0x3601,0x4640,0x1c31])||
        !eq(getter,[0x0600])||!eq(getter+4,[0x0d80,0x1840,0x6800,0x4770]))return null;
    const cursorBase=lit(getter+2,1),advance=bl(worker+118);
    if(!ram(cursorBase,64)||(cursorBase&3)||lit(advance+2,2)!==cursorBase||
        !eq(advance,[0x0600])||!eq(advance+4,[0x0d80,0x1880,0x6001,0x4770]))return null;
    const source=w(apply+3),id=h(apply+1),waitId=h(wait+1);
    if(id===0||id>255||(waitId!==0&&waitId!==id)||!ok(source,2)||b(source+1)!==0xfe||
        overlaps(source,2,apply,10)||overlaps(source,2,base,end-base)||!clear(source,2))return null;
    const readiness=bl(worker+50);
    const candidates=explicitDispatch===undefined?inspectActionDispatchCandidates(rom,{arena,readiness}):[];
    if(explicitDispatch===undefined&&candidates.length!==1)return null;
    const ad=explicitDispatch??candidates[0].dispatcher,bank=lit(ad+4,2),action=b(source);
    if(!eq(ad,[0xb510,0x1c04])||!eq(ad+6,[0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,
        0x0092,0x1812,0x6812,0x1c20])||!eq(bl(ad+26),[0x4710]))return null;
    const cell=bank+4*action;
    if(action===0xfe||(cell&3)||!ok(cell,8)||!clear(cell,4)||overlaps(cell,4,source,2))return null;
    const states=w(cell),span=w(cell+4)-states;
    if((states&3)||![8,12].includes(span)||!ok(states,span)||!clear(states,span)||
        overlaps(states,span,cell,4)||overlaps(states,span,source,2))return null;
    const callbacks=Array.from({length:span/4},(_,i)=>w(states+i*4)),
        canonicalDone=p=>thumb(p,14)&&eq(p-1,[0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770]);
    if(callbacks.some(p=>!thumb(p,4))||new Set(callbacks).size!==callbacks.length)return null;
    let actionRole;
    if(span===8){
        const enter=callbacks[0]-1,orient=bl(enter+4);
        if(eq(callbacks[1]-1,[0x2001,0x4770])){
            // A native effect handoff, not a face/movement shortcut.
            // Recognize its first native dispatch only as a witness;
            // it confers no reads, roots or permission over effect scripts.
            const args=lit(enter+4,1),copy=bl(enter+12),dispatch=bl(enter+18);
            if(!ram(args,12)||(args&3)||overlaps(args,12,arena,16*36)||overlaps(args,12,cursorBase,64)||
                overlaps(args,12,savedId,6)||!eq(enter,[0xb510,0x1c0c])||
                !eq(enter+6,[0x1d0a,0x1c0b,0x3308])||!eq(enter+16,[0x2000])||
                !eq(enter+22,[0x2001,0x8660,0xbc10,0xbc02,0x4708])||
                !eq(copy,[0xb510,0x7a04,0x700c,0x7a41,0x7011,0x7a80,0x7018,0xbc10,0xbc01,0x4700])||
                !eq(dispatch,[0xb530,0xb082,0x1c04,0x0624,0x0e24,0x1c20])||
                !ok(bl(dispatch+12),2)||!eq(dispatch+18,[0x00a4,0x1824,0x6820,0x9000,0xac01])||
                !eq(dispatch+30,[0x9800,0x7800,0x0080,0x1940,0x6802,0x4668,0x1c21])||
                !eq(bl(dispatch+44),[0x4710])||!eq(dispatch+48,[0x0600,0x2800,0xd1f3,0x9801,
                    0xb002,0xbc30,0xbc02,0x4708]))return null;
            const effects=lit(dispatch+16,0),commands=lit(dispatch+28,5);
            if((effects&3)||(commands&3)||!ok(effects,4)||!ok(commands,4)||
                effects===commands||overlaps(effects,4,source,2)||overlaps(commands,4,source,2))return null;
            const program=w(effects);
            if(!ok(program,1)||overlaps(program,1,source,2)||overlaps(program,1,apply,10)||
                overlaps(program,1,base,end-base))return null;
            const op=b(program),firstCell=commands+4*op;
            if((firstCell&3)||!ok(firstCell,4)||overlaps(firstCell,4,source,2)||
                overlaps(firstCell,4,effects,4)||overlaps(firstCell,4,states,span))return null;
            const first=w(firstCell)-1;
            if((w(firstCell)&1)===0||!eq(first,[0xb500,0x6802,0x3201,0x6002])||
                !ok(bl(first+8),2)||!eq(first+12,[0x2001,0xbc02,0x4708]))return null;
            actionRole="single-native-effect-action-then-terminal";
        }else{
            if(!canonicalDone(callbacks[1])||!eq(enter,[0xb500])||!ok(enter+2,2)||(h(enter+2)&0xff00)!==0x2200||
                (h(enter+2)&255)<1||(h(enter+2)&255)>4||!eq(enter+8,[0x2001,0xbc02,0x4708])||
                !eq(orient,[0xb530,0x1c04,0x1c0d,0x0611,0x0e09])||
                !eq(orient+56,[0x2001,0x8668,0xbc30,0xbc01,0x4700]))return null;
            actionRole="single-facing-action-then-terminal";
        }
    }else{
        const enter=callbacks[0]-1,tick=callbacks[1]-1,initialize=bl(enter+30);
        if(!canonicalDone(callbacks[2])||!eq(enter,[0xb530,0xb081,0x1c04,0x1c0d,0x2001])||!ok(bl(enter+10),2)||
            !eq(enter+14,[0x1c03,0x061b,0x0e1b,0x2004,0x9000,0x1c20,0x1c29,0x2201])||
            !eq(enter+34,[0x1c20,0x1c29])||bl(enter+38)!==tick||
            !eq(enter+42,[0x0600,0x0e00,0xb001,0xbc30,0xbc02,0x4708])||
            !eq(initialize,[0xb570,0x4646,0xb440,0x4680,0x1c0e,0x1c11,0x1c1c,0x9d05,
                 0x0609,0x0e09,0x0624,0x0e24,0x042d,0x0c2d])||
            !ok(bl(initialize+28),2)||!eq(initialize+32,[0x4640,0x1c31,0x1c22])||
            !ok(bl(initialize+38),2)||!eq(initialize+42,[0x1c32,0x322c,0x7811,0x2041,0x4240,
                 0x4008,0x7010,0x2001,0x8670,0x86b5,0xbc08,0x4698,0xbc70,0xbc01,0x4700])||
            !eq(tick,[0xb500,0x8e88,0x3801,0x8688,0x0400,0x2800,0xd001,0x2000,0xe008,
                 0x2002,0x8648,0x1c0a,0x322c,0x7810,0x2140,0x4308,0x7010,0x2001,0xbc02,0x4708]))return null;
        actionRole="single-counted-sprite-action-then-terminal";
    }
    return {kind:"offline-structure-only",readers:{half,word},apply:{address:apply,handler:at,operandRole:"resolved-local-object-u8"},
        wait:{address:wait,handler:wt,continuation:cont,operandRole:waitId===0?"previous-object":"explicit-object"},
        object:{id,resolver,highResolver:hi,arena,slots:16,stride:36,
            runtime:id===255?"active-object-id-scan; no fixed avatar; reject missing or ambiguous":"validate live map and unique active local ID"},
        movement:{start:source,end:source+2,role:actionRole,action},
        task:{setup,callback:task,worker,read:worker+72,cursorBase,slots:16,stride:4,advance},
        action:{dispatcher:ad,selectorCell:cell,states:callbacks,signedSpritePhase:true,staticCallers:candidates[0]??null},
        pending:["independent coordinate ownership","exact publication and slot lifetime","live object/sprite binding","independently rooted action dispatcher"]};
}
module.exports={prove,inspectActionDispatchCandidates};
