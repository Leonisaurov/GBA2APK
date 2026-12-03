"use strict";

const fs=require("node:fs"),path=require("node:path");
const ROM=0x08000000, hex=x=>"0x"+x.toString(16);
const ram=(v,n)=>Number.isInteger(v)&&((v>=0x02000000&&v<=0x02040000-n)||(v>=0x03000000&&v<=0x03008000-n));

// Accept only already-owned coordinate command rows. The unchecked native
// high-variable resolver is not evidence that arbitrary high IDs are valid.
function prepare(rom,rows,isProtected){
    const sites=new Map(),cells=[],approvedOffsets=new Set();
    if(!Array.isArray(rows)||rows.length>256||typeof isProtected!=="function")return {sites,cells,approvedOffsets};
    const ok=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&ok(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,d)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|d<<8))return -1;
        const q=((p+4)&~3)+4*(h(p)&255);
        return ok(q,4)?w(q):-1;
    };
    const call=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const branch=p=>p+4+((h(p)<<24)>>23);
    const caps=new Map();
    function limits(base,end,half){
        const key=base+":"+end+":"+half;
        if(caps.has(key))return caps.get(key);
        const found=new Map();
        for(let p=base;p<end;p+=4){
            const raw=w(p),a=raw-1;
            if(!(raw&1)||!eq(a,[0xb500])||call(a+2)!==half||
                !eq(a+6,[0x0400,0x0b80])||!eq(a+12,[0x1841])||
                !eq(a+16,[0x4281,0xd207,0x6808])||!eq(call(a+22),[0x4700])||
                !eq(a+26,[0xe009])||!eq(a+48,[0x2000,0xbc02,0x4708]))continue;
            const first=lit(a+10,1),last=lit(a+14,0);
            if(first<end||(first&3)||last<=first||(last&3)||last-first>2048||!ok(first,last-first))continue;
            if(found.has(first)&&found.get(first)!==last)return -1;
            found.set(first,last);
        }
        const hi=found.size===1?[...found.keys()][0]:-1;
        caps.set(key,hi);return hi;
    }
    const seen=new Set();
    for(let i=0;i<rows.length;i++){
        const {offset,opcode,target,operands,runner,base,end}=rows[i];
        if(!ok(offset,5)||!Number.isInteger(opcode)||b(offset)!==opcode||!Array.isArray(operands)||operands.length!==2)continue;
        const [id,value]=operands;
        if(id<0x8000||id>0xffff||h(offset+1)!==id||h(offset+3)!==value)continue;
        if((base&3)||(end&3)||!ok(base,end-base)||end-base<128||end-base>1024||
            base+4*opcode>=end||w(base+4*opcode)!==target||!(target&1))continue;
        if(!eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
            !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
            !eq(call(runner+106),[0x4708]))continue;
        const a=target-1,half=call(a+4),resolver=call(a+12);
        if(!eq(a,[0xb530,0x1c05])||!eq(a+8,[0x0400,0x0c00])||!eq(a+16,[0x1c04,0x1c28])||
            call(a+20)!==half||!eq(a+24,[0x8020,0x2000,0xbc30,0xbc02,0x4708])||
            !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770]))continue;
        if(!eq(resolver,[0xb570,0x0400,0x0c04,0x1c26])||lit(resolver+8,0)!==0x3fff||
            !eq(resolver+10,[0x4284,0xd804,0x2000])||!eq(resolver+24,[0x0420,0x2800])||
            !ok(resolver+28,2)||(h(resolver+28)&0xff00)!==0xdb00)continue;
        const high=branch(resolver+28);
        if(high<resolver+32||high>resolver+512||lit(high+2,3)!==0xffff8000||
            !eq(high+4,[0x18f1,0x0089,0x1809,0x6808,0xbc70,0xbc02,0x4708]))continue;
        const first=lit(high,0),last=limits(base,end,half);
        if(first<end||(first&3)||last<=first||last-first>256||!ok(first,last-first))continue;
        const cell=first+4*(id-0x8000),site=high+10;
        if(cell>=last||isProtected(cell,4)!==false)continue;
        const addr=w(cell);
        if((addr&1)||!ram(addr,2))continue;
        const row={site,cursor:offset+3,id,cell,addr,link:a+17,caller:runner+111,base,end};
        const key=JSON.stringify(row);
        if(!seen.has(key)){seen.add(key);cells.push(row);approvedOffsets.add(offset);}
    }
    cells.forEach(({site})=>sites.set(site,"R[0]=NativeScriptSpecialVars.read(g,R[1],"+hex(site)+");"));
    return {sites,cells,approvedOffsets};
}
function source(cells){
    const out=["package com.gba2apk.game;","final class NativeScriptSpecialVars {",
        "    static int read(Game g,int p,int site){",
        "        int[] r=g.R; int c=r[5], id=r[6], sp=r[13];",
        "        if(p!=r[1]||r[4]!=id||(c&3)!=0||!((c>=0x02000000&&c<=0x02040000-124)||(c>=0x03000000&&c<=0x03008000-124)))return g.rw(p);",
        "        if((sp&3)!=0||!((sp>=0x02000000&&sp<=0x02040000-28)||(sp>=0x03000000&&sp<=0x03008000-28)))return g.rw(p);",
        "        int cursor=g.copyStackWord(c-sp+8), caller=g.copyStackWord(24);",
        "        switch(cursor){"];
    const groups=new Map();
    cells.forEach(row=>{
        if(!groups.has(row.cursor))groups.set(row.cursor,[]);
        groups.get(row.cursor).push(row);
    });
    groups.forEach((rows,cursor)=>{
        out.push(`        case ${hex(cursor)}:`);
        rows.forEach(({addr,cell,id,link,caller,base,end,site})=>out.push(
            `            if(site==${hex(site)}&&p==${hex(cell)}&&id==${hex(id)}&&r[14]==${hex(link)}&&caller==${hex(caller)}&&g.copyStackWord(c-sp+92)==${hex(base)}&&g.copyStackWord(c-sp+96)==${hex(end)})return g.readProvedCartWord(p,${hex(addr)});`));
        out.push("            break;");
    });
    out.push("        default:break;","        }","        return g.rw(p);","    }","}","");
    return out.join("\n");
}
function emit(dir,cells){fs.writeFileSync(path.join(dir,"NativeScriptSpecialVars.java"),source(cells));}
module.exports={prepare,emit,source};
