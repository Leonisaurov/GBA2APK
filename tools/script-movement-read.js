"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
const ROM=0x08000000,hex=p=>"0x"+(p>>>0).toString(16);
const ram=(a,z)=>Number.isInteger(a)&&((a>=0x02000000&&a<=0x02040000-z)||(a>=0x03000000&&a<=0x03008000-z));
const overlap=(a,z,b,n)=>a<b+n&&b<a+z;

// Inputs are compiled-source candidates already proven through the native
// APPLY publisher, action dispatcher and matching first movement script.
function prove(rom,rows){
    const out=[];
    if(!Array.isArray(rows)||!rows.length||rows.length>256)return out;
    const ok=(a,n)=>Number.isInteger(a)&&a>=ROM+0xc0&&a<=ROM+rom.length-n;
    const h=a=>rom.readUInt16LE(a-ROM),w=a=>rom.readUInt32LE(a-ROM);
    const eq=(a,v)=>!(a&1)&&ok(a,2*v.length)&&v.every((x,i)=>h(a+2*i)===x);
    const bl=a=>ok(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    const lit=(a,j)=>{
        if(!ok(a,2)||(h(a)&0xff00)!==(0x4800|j<<8))return -1;
        const p=((a+4)&~3)+4*(h(a)&255);
        return ok(p,4)?w(p):-1;
    };
    let drivers;
    function driver(arena){
        if(!drivers){
            drivers=new Map();
            const a=find(rom,0xffff,0x6821,0xc0+24,rom.length-20);
            for(let i=0;i<a.length;i++){
                const p=ROM+a[i],f=p-24,base=lit(f+14,5),first=bl(f+2);
                if(!ram(base,640)||(base&3)||!eq(f,[0xb530])||
                    !eq(f+6,[0x0600,0x0e00,0x2810,0xd00a])||
                    !eq(f+16,[0x0084,0x1824,0x00e4,0x1964,0x6821])||!eq(bl(p+2),[0x4708])||
                    !eq(p+6,[0x79a0,0x28ff,0xd1f5,0xbc30,0xbc01,0x4700])||
                    !eq(first,[0xb500,0x2200])||lit(first+4,0)!==base||
                    !eq(first+26,[0x2a0f,0xd809,0x0090,0x1880,0x00c0,0x18c1]))continue;
                drivers.set(base,drivers.has(base)?0:p+7);
            }
        }
        return drivers.get(arena);
    }
    for(let i=0;i<rows.length;i++){
        if(!rows[i])continue;
        const {kind,object,movement,task}=rows[i];
        const paired=kind==="offline-paired-movement-shape",map=kind==="offline-map-movement-shape"||
            paired&&object?.id!==255, bytes=map||paired?movement?.bytes:[movement?.action,0xfe];
        if(!object||object.slots!==16||object.stride!==36||task?.slots!==16||task.stride!==4||!(task.callback&1)||
            !Array.isArray(bytes)||bytes.length<2||bytes.length>(paired?32:16)||!ok(movement?.start,bytes.length)||
            movement.end!==movement.start+bytes.length||bytes[bytes.length-1]!==0xfe||
            !bytes.every((b,i)=>Number.isInteger(b)&&b>=0&&b<=255&&
              (i===bytes.length-1||b!==0xfe)&&rom.readUInt8(movement.start-ROM+i)===b))continue;
        if(paired&&movement.role!=="bounded-paired-walk-then-terminal")continue;
        if(map){
            if(!paired&&movement.role!=="bounded-map-walk-then-terminal"||object.id<1||object.id>254||
                !ram(object.mapSlot,4)||(object.mapSlot&3)||
                ![object.mapNumber,object.mapGroup].every(v=>Number.isInteger(v)&&v>=0&&v<=255))continue;
        }else if(object.id!==255||!paired&&(kind!=="offline-structure-only"||
            !["single-counted-sprite-action-then-terminal","single-native-effect-action-then-terminal"].includes(movement.role)))continue;
        const from=movement.start,main=task.callback-1,work=task.worker,cursor=task.cursorBase,actorArena=object.arena;
        if(task.read!==work+72||!ram(cursor,64)||(cursor&3)||!ram(actorArena,16*36)||(actorArena&3)||
            overlap(cursor,64,actorArena,16*36))continue;
        const high=object.highResolver;
        if(lit(high+8,4)!==actorArena||!eq(high,[0xb510,0x0600,0x0e03,0x2200])||
            !eq(high+10,[0x00d0,0x1880,0x0080,0x1901,0x7808,0x07c0,0x2800,0xd006,0x7a08,0x4298,0xd103,0x1c10,0xe007])||
            !eq(high+40,[0x1c50,0x0600,0x0e02,0x2a0f,0xd9eb,0x2010,0xbc10,0xbc02,0x4708]))continue;
        if(!eq(main,[0xb5f0,0xb081,0x0600,0x0e07,0x2500,0x466e,0x1c38,0x1c29,0x466a])||
            !eq(main+22,[0x7830,0x28ff,0xd009,0x1c04,0x1c28])||bl(main+44)!==work||
            !eq(main+36,[0x1c03,0x1c38,0x1c29,0x1c22])||
            !eq(main+48,[0x1c68,0x0600,0x0e05,0x2d0f,0xd9e8,0xb001,0xbcf0,0xbc01,0x4700]))continue;
        const getSlot=bl(main+18),getActor=bl(getSlot+16),getCursor=bl(main+32),done=bl(work+26),doneStore=bl(work+82);
        const taskArena=lit(done+8,3),mask=lit(done+18,0);
        if(!ram(taskArena,640)||(taskArena&3)||overlap(taskArena,640,actorArena,16*36)||overlap(taskArena,640,cursor,64)||
            !eq(getSlot,[0xb510,0xb081,0x1c14,0x0600,0x0e00,0x0609,0x0e09,0x466a])||
            !eq(getSlot+20,[0x9800,0x7800,0x7020,0xb001,0xbc10,0xbc01,0x4700])||
            !eq(getActor,[0xb500,0x0600,0x0e00,0x0609,0x0e0b,0x0081,0x1809,0x00c9])||
            lit(getActor+16,0)!==taskArena+8||!eq(getActor+18,[0x1809,0x3102,0x6011,0x2000,0x4298,0xd206])||
            !eq(getActor+30,[0x3001,0x0600,0x0e00,0x3101,0x4298,0xd3f9,0x6011,0xbc01,0x4700])||
            !eq(getCursor,[0x0600])||lit(getCursor+2,1)!==cursor||!eq(getCursor+4,[0x0d80,0x1840,0x6800,0x4770])||
            !eq(done,[0xb500,0x0600,0x0e00,0x0609])||!eq(done+10,[0x0082,0x1812,0x00d2,0x18d2])||
            !eq(done+20,[0x0d89,0x1809,0x6808,0x8911,0x4008,0x2800,0xd106,0x2000,0xe005])||
            !eq(done+48,[0x2001,0xbc02,0x4708])||lit(doneStore+6,3)!==taskArena||lit(doneStore+16,0)!==mask||
            !eq(doneStore+18,[0x0d89,0x1809,0x6808,0x8911,0x4308,0x8110,0x4770]))continue;
        if(!eq(work,[0xb5f0,0x4647,0xb480,0x1c1e,0x0600,0x0e00,0x1c07,0x0609,0x0e0d,0x46a8,0x0612,0x0e14,0x1c29])||
            !eq(work+30,[0x0600,0x0e00,0x2801,0xd029,0x00e0,0x1900,0x0080])||lit(work+44,1)!==actorArena||
            !eq(work+46,[0x1844,0x1c20])||!eq(work+54,[0x0600,0x2800,0xd005,0x1c20])||
            !eq(work+66,[0x0600,0x2800,0xd018,0x7831,0x29fe,0xd10a,0x1c38,0x1c29])||
            !eq(work+106,[0x0600,0x2800,0xd104,0x3601,0x4640,0x1c31])||
            !eq(work+122,[0xbc08,0x4698,0xbcf0,0xbc01,0x4700]))continue;
        const busy=bl(work+50),ready=bl(work+62),readyLeaf=bl(ready+4),advance=bl(work+118);
        if(!eq(busy,[0xb500,0x1c01,0x7808,0x0640,0x2800,0xda04,0x7f08,0x28ff,0xd001,0x2001,0xe000,0x2000,0xbc02,0x4708])||
            !eq(ready,[0xb530,0x1c05])||
            !eq(ready+8,[0x0600,0x0e04,0x2c00,0xd004,0x2c10,0xd002,0x1c28])||
            !eq(ready+26,[0x1c20,0xbc30,0xbc02,0x4708])||
            !eq(readyLeaf,[0xb500,0x7801,0x0648,0x2800,0xdb01,0x2010,0xe000,0x09c8,0xbc02,0x4708])||
            advance!==task.advance||!eq(advance,[0x0600])||lit(advance+2,2)!==cursor||!eq(advance+4,[0x0d80,0x1880,0x6001,0x4770]))continue;
        const later=bl(ready+22),reset=bl(later+14),spriteBase=lit(reset+18,3);
        const nestedReset=eq(ready+16,[0x2c10,0xd002,0x1c28])&&
            eq(later,[0xb500,0x1c01,0x7808,0x0640,0x2800,0xda02,0x1c08])&&
            eq(later+18,[0xbc01,0x4700])&&
            eq(reset,[0x21ff,0x7701,0x7802,0x2141,0x4249,0x4011,0x227f,0x4011,0x7001])&&
            ram(spriteBase,64*68)&&(spriteBase&3)===0&&
            eq(reset+20,[0x7902,0x0111,0x1889,0x0089,0x18c9,0x2200,0x860a,0x7901,0x0108,0x1840,0x0080,0x18c0,0x8642,0x4770]);
        // A leaf entered by BL can return with LR still at its own
        // caller, while both older native return addresses are saved.
        const links=[work+55,ready+9];
        if(nestedReset)links.push(later+19);
        const outer=driver(taskArena);
        if(!outer||[[main,66],[work,132],[getSlot,34],[getActor,48],[getCursor,12],[done,54],
            [doneStore,32],[busy,28],[ready,34],[readyLeaf,20],[advance,12],[high,58]]
            .some(([p,n])=>overlap(from,bytes.length,p,n)))continue;
        out.push({site:task.read,source:from,action:bytes[0],...(map||paired?{bytes,guestId:object.id,mapSlot:object.mapSlot,
            mapNumber:object.mapNumber,mapGroup:object.mapGroup}:{}),actorArena,taskArena,cursorBase:cursor,
            callback:task.callback,caller:main+49,outer,links});
    }
    return out;
}

function prepare(candidates,isProtected){
    const sites=new Map(),cells=[];
    if(!Array.isArray(candidates)||candidates.length>256||typeof isProtected!=="function")return {sites,cells};
    const accepted=new Set();
    for(let i=0;i<candidates.length;i++){
        const c=candidates[i],key=JSON.stringify(c);
        if(accepted.has(key)||isProtected(c.source,c.bytes?.length??2)!==false)continue;
        accepted.add(key);cells.push(c);
        sites.set(c.site,"R[1]=NativeScriptMovementRead.read(g,R[6],"+hex(c.site)+");");
    }
    return {sites,cells};
}

function source(cells){
    const out=["package com.gba2apk.game;","final class NativeScriptMovementRead {",
        "    private static boolean matches(Game g,int p,int site,int actual,int start,int actorArena,int taskArena,int cursorBase,int callback,int caller,int outer,int lr1,int lr2,int lr3,int length,int guestId,int mapSlot,int maps){",
        "        int[] r=g.R; int sp=r[13], tid=r[7], slot=r[8];",
        "        if(actual!=site||p!=r[6]||(p<start||p>=start+length)||tid<0||tid>=16||slot<0||slot>=16||(r[14]!=lr1&&r[14]!=lr2&&r[14]!=lr3))return false;",
        "        if((sp&3)!=0||!((sp>=0x02000000&&sp<=0x02040000-48)||(sp>=0x03000000&&sp<=0x03008000-48)))return false;",
        "        if(g.copyStackWord(20)!=caller||g.copyStackWord(44)!=outer||g.copyStackWord(cursorBase+slot*4-sp)!=p)return false;",
        "        int task=taskArena+tid*40,flags=g.copyStackWord(task+4-sp),mask=g.copyStackWord(task+8-sp);",
        "        if(g.copyStackWord(task-sp)!=callback||flags==-1||(flags&255)!=1||mask==-1||(mask&(1<<slot))!=0)return false;",
        "        int lane=task+10+slot,actors=g.copyStackWord((lane&~3)-sp);",
        "        if(actors==-1)return false;",
        "        int id=(actors>>>((lane&3)*8))&255;",
        "        if(id>=16||r[4]!=actorArena+id*36)return false;",
        "        if(guestId!=255){",
        "            int root=g.copyStackWord(mapSlot-sp);",
        "            if((root&3)!=0||!((root>=0x02000000&&root<=0x02040000-8)||(root>=0x03000000&&root<=0x03008000-8)))return false;",
        "            int map=g.copyStackWord(root+4-sp);",
        // SaveBlock stores group then number. The object row stores
        // number then group, as witnessed by the native map-ID resolver.
        "            if(map==-1||(map&255)!=(maps>>>8)||((map>>>8)&255)!=(maps&255))return false;",
        "        }",
        "        int found=-1;",
        "        for(int i=0;i<16;i++){",
        "            int a=actorArena+i*36,active=g.copyStackWord(a-sp);",
        "            if(active==-1)return false;",
        "            if((active&1)==0)continue;",
        "            int tag=g.copyStackWord(a+8-sp);",
        "            if(tag==-1)return false;",
        "            if((tag&255)==guestId&&(guestId==255||((tag>>>8)&65535)==maps)){if(found!=-1)return false;found=i;}",
        "        }",
        "        return found==id;",
        "    }",
        "    static int read(Game g,int p,int site){"];
    for(let i=0;i<cells.length;i++){
        const q=cells[i],maps=(q.mapNumber??0)|((q.mapGroup??0)<<8),
            args=[q.site,q.source,q.actorArena,q.taskArena,q.cursorBase,q.callback,q.caller,q.outer,
                q.links[0],q.links[1],q.links[2]??q.links[1],q.bytes?.length??2,q.guestId??255,q.mapSlot??0,maps];
        const value=q.bytes?'"'+q.bytes.map(x=>String.fromCharCode(65+(x>>>4),65+(x&15))).join("")+'"':null;
        if(value)out.push("        if(matches(g,p,site,"+args.map(hex).join(",")+")){int i=2*(p-"+hex(q.source)+
            ");String s="+value+";return g.readProvedCartByte(p,((s.charAt(i)-65)<<4)|(s.charAt(i+1)-65));}");
        else out.push("        if(matches(g,p,site,"+args.map(hex).join(",")+"))return g.readProvedCartByte(p,p=="+hex(q.source)+"?"+q.action+":254);");
    }
    out.push("        return g.rb(p);","    }","}","");
    return out.join("\n");
}
function emit(dir,cells){if(cells.length)fs.writeFileSync(path.join(dir,"NativeScriptMovementRead.java"),source(cells));}
module.exports={prove,prepare,source,emit};
