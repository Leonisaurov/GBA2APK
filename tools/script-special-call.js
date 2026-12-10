"use strict";

const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000,hex=n=>"0x"+(n>>>0).toString(16);
const ram=(n,z)=>Number.isInteger(n)&&((n>=0x02000000&&n<=0x02040000-z)||(n>=0x03000000&&n<=0x03008000-z));
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;

// Common bounded SPECIAL invocation ABI. The receipt only identifies the
// original callback. Each caller must prove the callback's behavior and fence
// its own cell before publishing a runtime read.
function proveDispatch(rom,record){
    if(!record)return null;
    const ok=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>=0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),byte=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const call=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return ok(at,4)?{at,v:w(at)}:null;
    };
    const {offset,opcode,target,operands,runner,base,end}=record;
    if(!ok(offset,3)||!Number.isInteger(opcode)||opcode<0||opcode>255||byte(offset)!==opcode||
        !Array.isArray(operands)||operands.length!==1||!Number.isInteger(operands[0])||
        operands[0]<0||operands[0]>65535||h(offset+1)!==operands[0]||
        (base&3)||(end&3)||end-base<128||end-base>1024||!ok(base,end-base)||
        base+4*opcode>=end||w(base+4*opcode)!==target||!(target&1))return null;
    if(!eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(call(runner+106),[0x4708]))return null;
    const a=target-1,half=call(a+2),jump=call(a+22);
    if(!eq(a,[0xb500])||!eq(a+6,[0x0400,0x0b80])||!eq(a+12,[0x1841])||
        !eq(a+16,[0x4281,0xd207,0x6808])||!eq(jump,[0x4700])||!eq(a+26,[0xe009])||
        !eq(a+40,[0x21f1,0x2301])||!ok(call(a+44),2)||!eq(a+48,[0x2000,0xbc02,0x4708])||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770]))return null;
    const first=lit(a+10,1),last=lit(a+14,0),diag=lit(a+36,0),diagEnd=lit(a+38,2);
    if(!first||!last||!diag||!diagEnd||
        first.v<end||(first.v&3)||(last.v&3)||last.v<=first.v||last.v-first.v>2048||
        !ok(first.v,last.v-first.v))return null;
    const index=operands[0],cell=first.v+4*index;
    if(cell>=last.v)return null;
    const callback=w(cell),areas=[[offset,3],[a,54],[runner,120],[half,22],[jump,2],[base,end-base],
        ...[first,last,diag,diagEnd].map(p=>[p.at,4])];
    if(!(callback&1)||!ok(callback-1,2)||overlap(offset,3,a,54)||
        areas.some(([p,n])=>overlap(first.v,last.v-first.v,p,n)))return null;
    return {offset,site:a+20,cell,callback,cursor:offset+3,link:a+7,caller:runner+111,
        base,end,table:first.v,tableEnd:last.v,areas,wrapper:a,half};
}

// Rows have already been linked to a coordinate prefix by the script
// scanner. The native procedure supplies the index bound, not the row.
function discover(rom,rows){
    const out=[],seen=new Set();
    if(!Array.isArray(rows)||rows.length>256)return out;
    const ok=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>=0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return ok(at,4)?{at,v:w(at)}:null;
    };
    // Native callback with two checked halfword inputs: 0..N and 1..2.
    // It shares the same owner/base for operations and replaces precisely
    // the low two bits of a byte at index*4 + a fixed aligned owner field.
    function low2Callback(a){
        if(!ok(a,84)||!eq(a,[0xb510])||!eq(a+4,[0x8808])||(h(a+6)&0xff00)!==0x2800||
            (h(a+6)&255)>63||!eq(a+8,[0xd821])||
            !eq(a+12,[0x8804,0x1c20,0x2802,0xd81c,0x2800,0xd01a])||
            !eq(a+26,[0x880b,0x2801,0xd109,0x6810,0x0099,0x1840])||
            !eq(a+40,[0x1840,0x7800,0x0780,0x0f80,0x2802,0xd00c,0x6812,0x0098,0x1812])||
            !eq(a+60,[0x1812,0x2103,0x4021,0x7813,0x2004,0x4240,0x4018,0x4308,0x7010,0xbc10,0xbc01,0x4700]))return null;
        const x=lit(a+2,1),y=lit(a+10,0),owner=lit(a+24,2),one=lit(a+38,1),two=lit(a+58,0);
        const literals=[x,y,owner,one,two];
        if(literals.some(q=>!q||overlap(q.at,4,a,84))||
            !ram(x.v,4)||(x.v&1)||y.v!==x.v+2||!ram(owner.v,4)||(owner.v&3)||
            overlap(x.v,4,owner.v,4)||one.v!==two.v||one.v===0||one.v>65532||(one.v&3))return null;
        return {address:a,width:84,arguments:[x.v,y.v],slots:literals.map(p=>p.at)};
    }
    for(let i=0;i<rows.length;i++){
        const q=proveDispatch(rom,rows[i]);
        if(!q)continue;
        const {offset,site,cell,callback,cursor,link,caller,base,end,table,tableEnd,areas,wrapper}=q;
        const proof=(callback&1)?low2Callback(callback-1):null;
        if(!proof)continue;
        if(areas.some(([p,n])=>overlap(table,tableEnd-table,p,n))||
            overlap(offset,3,proof.address,proof.width)||overlap(offset,3,wrapper,54)||proof.slots.some(at=>overlap(table,tableEnd-table,at,4))||
            overlap(table,tableEnd-table,proof.address,proof.width))continue;
        const row={offset,site,cell,callback,cursor,link,caller,base,end,tableEnd,arguments:proof.arguments};
        const key=JSON.stringify(row);
        if(!seen.has(key)){seen.add(key);out.push(row);}
    }
    return out;
}

// Code nomination is separate from access permission. Only a cell with
// a complete late ownership fence can produce a runtime accessor.
function prepare(candidates,isProtected){
    const sites=new Map(),cells=[],approvedOffsets=new Set();
    if(!Array.isArray(candidates)||candidates.length>256||typeof isProtected!=="function")return {sites,cells,approvedOffsets};
    for(let i=0;i<candidates.length;i++){
        const c=candidates[i];
        if(isProtected(c.cell,4)!==false)continue;
        sites.set(c.site,"R[0]=NativeScriptSpecialCall.read(g,R[1],"+hex(c.site)+");");
        cells.push(c);approvedOffsets.add(c.offset);
    }
    return {sites,cells,approvedOffsets};
}

function source(cells){
    const out=["package com.gba2apk.game;","final class NativeScriptSpecialCall {",
        "    static int read(Game g,int cell,int site){",
        "        int[] r=g.R; int c=r[4],sp=r[13];",
        "        if(cell!=r[1]||(c&3)!=0||!((c>=0x02000000&&c<=0x02040000-124)||(c>=0x03000000&&c<=0x03008000-124)))return g.rw(cell);",
        "        if((sp&3)!=0||!((sp>=0x02000000&&sp<=0x02040000-4)||(sp>=0x03000000&&sp<=0x03008000-4)))return g.rw(cell);",
        "        int cursor=g.copyStackWord(c-sp+8), caller=g.copyStackWord(0);",
        "        switch(cursor){"];
    const groups=new Map();
    for(let i=0;i<cells.length;i++){
        const c=cells[i];
        if(!groups.has(c.cursor))groups.set(c.cursor,[]);
        groups.get(c.cursor).push(c);
    }
    groups.forEach((rows,cursor)=>{
        out.push("        case "+hex(cursor)+":");
        for(let i=0;i<rows.length;i++){
            const q=rows[i];
            out.push("            if(site=="+hex(q.site)+"&&cell=="+hex(q.cell)+"&&r[0]=="+hex(q.tableEnd)+
                "&&r[14]=="+hex(q.link)+"&&caller=="+hex(q.caller)+"&&g.copyStackWord(c-sp+92)=="+hex(q.base)+
                "&&g.copyStackWord(c-sp+96)=="+hex(q.end)+")return g.readProvedCartWord(cell,"+hex(q.callback)+");");
        }
        out.push("            break;");
    });
    out.push("        default:break;","        }","        return g.rw(cell);","    }","}","");
    return out.join("\n");
}
function emit(dir,cells){fs.writeFileSync(path.join(dir,"NativeScriptSpecialCall.java"),source(cells));}
module.exports={proveDispatch,discover,prepare,emit,source};
