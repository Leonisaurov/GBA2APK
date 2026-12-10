"use strict";
const find=require("./halfword-candidates");
const ROM=0x08000000,hex=v=>"0x"+v.toString(16);
const ram=(a,n)=>Number.isInteger(a)&&((a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n));
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;

// Produces an offline receipt only. No script bytes, hooks, object script
// overrides, callback seeds or missing child effects are installed.
function discover(rom,{world,engine,destination}={}){
    const {group,number,header}=destination??{}, {base,end,runner,catalog}=engine??{};
    if(!Array.isArray(world?.plans)||world.plans.length>4||!(world.copies instanceof Map)||
        !(world.sites instanceof Map)||!(catalog?.opcodes instanceof Map)||!(catalog?.kinds instanceof Map)||
        ![group,number].every(v=>Number.isInteger(v)&&v>=0&&v<128))return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return -1;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?w(at):-1;
    };
    const thumb=p=>(p&1)!==0&&fit(p-1,2);
    if(!fit(header,28)||(base&3)||(end&3)||end-base<128||end-base>1024||!fit(base,end-base)||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const tableSlot=(p,o)=>p.base+4*o;
    const matches=world.plans.flatMap((p,i)=>{
        if(!Array.isArray(p.groups)||group>=p.groups.length||!Array.isArray(p.offsets)||!Array.isArray(p.records)||
            !(p.events instanceof Map)||!(p.objectRows instanceof Map)||p.groups.length>128||p.records.length>1024)return [];
        const first=p.groups[group],last=p.groups[group+1]??p.records.length,ordinal=first+number,row=p.offsets[group];
        if(!Number.isInteger(first)||!Number.isInteger(last)||first<0||ordinal>=last||last>p.records.length||last-first>128||
            header!==p.headerBegin+28*ordinal||!fit(tableSlot(p,group),4)||w(tableSlot(p,group))!==row||
            !fit(row+4*number,4)||w(row+4*number)!==header||p.records[ordinal]?.[1]!==w(header+4))return [];
        return [{p,i}];
    });
    if(matches.length!==1)return null;
    const {p:plan,i:planIndex}=matches[0],events=w(header+4),d=plan.events.get(events),
        count=d?.counts?.[0],start=d?.pointers?.[0];
    if(!fit(events,20)||!Number.isInteger(count)||count<4||count>64||b(events)!==count||
        !fit(start,count*24)||w(events+4)!==start||(start&3)||overlap(start,count*24,header,28)||
        overlap(start,count*24,events,20))return null;
    const rows=[],ids=new Set();
    for(let i=0;i<count;i++){
        const row=start+24*i,x=plan.objectRows.get(row),id=b(row);
        if(!id||id>=255||ids.has(id))return null;
        ids.add(id);
        // Non-normal rows may exist on the same map; do not use their
        // IDs to nominate scripts or let them masquerade as these rows.
        if(x&&x.localId===id&&x.graphicsId===b(row+1)&&x.elevation===b(row+8)&&x.script===w(row+16)&&
            x.flag===h(row+20)&&x.x===((h(row+4)<<16)>>16)&&x.y===((h(row+6)<<16)>>16)&&fit(x.script,1))
            rows.push({...x,row});
    }
    if(rows.length<4)return null;

    // Native actor-slot -> logical object identity -> template search.
    // The current map uses the mutable save-array template, with the
    // typed block only proving its normal initial script-pointer source.
    const getters=[];
    for(const q of find(rom,0xffff,0x7a10,0xc0+16,rom.length-16)){
        if(getters.length>8)return null;
        const g=ROM+q-16,arena=lit(g+6,1),script=bl(g+22),resolve=bl(script+14);
        if(!ram(arena,16*36)||(arena&3)||!eq(g,[0xb500,0x0600,0x0e00])||
            !eq(g+8,[0x00c2,0x1812,0x0092,0x1852,0x7a10,0x7a51,0x7a92])||!eq(g+26,[0xbc02,0x4708])||
            !eq(script,[0xb500,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12])||
            !eq(script+18,[0x6900,0xbc02,0x4708]))continue;
        const save=lit(resolve+14,0),headerRam=lit(resolve+40,0),worldGetter=bl(resolve+60),scan=bl(resolve+72);
        if(!ram(save,4)||!ram(headerRam,28)||((save|headerRam)&3)||
            !eq(resolve,[0xb510,0x0600,0x0e04,0x0609,0x0e0b,0x0612,0x0e12])||
            !eq(resolve+16,[0x6801,0x2005,0x5608,0x4298,0xd10e,0x2004,0x5608,0x4290,0xd10a])||
            !fit(resolve+34,4)||(h(resolve+34)&0xff00)!==0x2000||(h(resolve+36)&0xf83f)!==0x0000||
            !eq(resolve+38,[0x1809])||!eq(resolve+42,[0x6840,0xe00a])||!eq(resolve+56,[0x1c10,0x1c19])||
            !eq(resolve+64,[0x6840,0x6841,0x7802,0x1c20])||!eq(resolve+76,[0xbc10,0xbc02,0x4708])||
            !eq(worldGetter,[0x0400,0x0409])||lit(worldGetter+4,2)!==plan.base||
            !eq(worldGetter+6,[0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770])||
            world.sites.get(worldGetter+10)!=="R[0]=NativeWorldLayout.group"+planIndex+"(g,R[0]);"||
            world.sites.get(worldGetter+16)!=="R[0]=NativeWorldLayout.header"+planIndex+"(g,R[1],R[0]);"||
            !eq(scan,[0xb530,0x1c0d,0x0600,0x0e04,0x0612,0x0e12,0x2100,0x4291,0xd20d,0x0048,0x1840,0x00c0,
                0x1943,0x7818,0x42a0,0xd101,0x1c18,0xe005,0x1c48,0x0600,0x0e01,0x4291,0xd3f1,0x2000,0xbc30,0xbc02,0x4708]))continue;
        const templateOffset=(h(resolve+34)&255)*2**((h(resolve+36)>>>6)&31);
        if(templateOffset<4||templateOffset>0x4000||(templateOffset&3))continue;
        const copySuffix=tail=>`R[10]==${hex(save)}&&NativeWorldLayout.objectBurst${planIndex}(g,g.rw(${hex(headerRam+4)}),g.rw(R[10]),${templateOffset},${tail})`;
        const copies=[...world.copies.entries()];
        if(!copies.some(([pc,lanes])=>lanes.includes(copySuffix(false))&&world.copies.get(pc+4)?.includes(copySuffix(true))))continue;
        getters.push({g,arena,script,resolve,save,headerRam,templateOffset,scan});
    }
    if(getters.length!==1)return null;
    const native=getters[0],interactions=[];
    for(const q of find(rom,0xffff,0x8020,0xc0+188,rom.length-36)){
        const a=ROM+q-188,select=lit(a+172,0),last=lit(a+176,4),facing=lit(a+190,0),position=bl(a+24),
            override=bl(a+206),overrideMetaOffset=lit(override+12,0);
        if(bl(a+198)!==native.g||bl(a+102)!==position||lit(a+178,1)!==native.arena||lit(a+36,2)!==native.arena||
            lit(a+114,2)!==native.arena||!ram(select,1)||!ram(last,2)||!ram(facing,2)||((last|facing)&1)||
            !eq(a,[0xb5f0,0x4647,0xb480,0x1c04,0x0609,0x0e0f,0x0612,0x0e12,0x4690,0x8820,0x8861,0x7922])||
            !eq(a+28,[0x0600,0x0e05,0x2d10,0xd008])||!eq(a+38,[0x00e9,0x1948,0x0080,0x1880,0x7a00,0x1c0e,0x28ff])||
            !eq(a+100,[0x7922])||!eq(a+106,[0x0600,0x0e05,0x2d10,0xd015])||!eq(a+174,[0x7005])||
            !eq(a+180,[0x1970,0x0080,0x1840,0x7a00,0x8020])||
            !eq(a+192,[0x4641,0x8001,0x1c28])||!eq(a+202,[0x1c01,0x7820])||
            !eq(a+210,[0x1c01,0xbc08,0x4698,0xbcf0,0xbc02,0x4708])||
            !eq(position,[0xb5f0,0x4647,0xb480,0x0400,0x0c07,0x0409,0x0c0e,0x0612,0x0e15,0x2400])||
            lit(position+20,0)!==native.arena||!eq(position+22,[0x4680,0x00e0,0x1900,0x0080,0x4642,0x1881,0x7808,0x07c0])||
            !eq(override,[0xb5f0,0x1c0c,0x0600,0x0e03])||lit(override+8,6)!==native.save||
            !Number.isInteger(overrideMetaOffset)||overrideMetaOffset<=native.templateOffset+24*count||
            overrideMetaOffset>0x6000||(overrideMetaOffset&3)||!eq(override+10,[0x6835])||!eq(override+14,[0x182a])||
            !eq(override+22,[0x7810,0x2833,0xd125,0x7851,0x2004,0x5628,0x4281,0xd120,
                0x7891,0x2005,0x5628,0x4281,0xd11b,0x78d0,0x4298,0xd118])||
            !eq(override+104,[0x1c20,0xbcf0,0xbc02,0x4708]))continue;
        interactions.push({a,select,last,facing,position,override,overrideMetaOffset});if(interactions.length>1)return null;
    }
    if(interactions.length!==1)return null;
    const interaction=interactions[0],dispatchers=[];
    for(const q of find(rom,0xffff,0x1c27,0xc0+18,rom.length-50)){
        const a=ROM+q-18;
        if(bl(a+24)!==interaction.a||!eq(a,[0xb5f0,0x4647,0xb480,0x1c06,0x0609,0x0e0d,0x46a8,0x0612,
            0x0e14,0x1c27,0x1c29,0x1c22])||!eq(a+28,[0x2800,0xd115,0x1c30,0x1c29,0x1c22])||
            !fit(bl(a+38),2)||!eq(a+42,[0x2800,0xd10e,0x1c30,0x1c29,0x1c22]))continue;
        dispatchers.push(a);if(dispatchers.length>1)return null;
    }
    if(dispatchers.length!==1)return null;

    const slot=opcode=>base+4*opcode,target=opcode=>slot(opcode)<end?w(slot(opcode)):0;
    const model=(opcode,kind,arity,table=catalog.opcodes)=>{
        const t=target(opcode),x=table.get(opcode);
        return thumb(t)&&x?.kind===kind&&x.target===t&&(x.params?.length??x.arity)===arity;
    };
    const read=(address,args,kind)=>{
        const n=1+args.reduce((s,t)=>s+t,0);
        if(!fit(address,n))return null;
        const opcode=b(address),t=target(opcode);if(!thumb(t))return null;
        let at=address+1;
        const operands=args.map(n=>{const v=n===1?b(at):n===2?h(at):w(at);at+=n;return v;});
        return {offset:address,end:at,kind,opcode,target:t,params:args,operands};
    };
    function lock(t){
        const a=t-1,g=bl(a+46),y=lit(a+42,1),z=lit(a+68,1);
        return eq(a,[0xb510,0x1c04])&&fit(bl(a+4),2)&&eq(a+8,[0x2800,0xd001,0x2000,0xe01e])&&
            lit(a+16,2)===native.arena&&lit(a+18,0)===interaction.select&&
            eq(a+20,[0x7801,0x00c8,0x1840,0x0080,0x1880,0x7800,0x07c0,0x2800,0xd00c])&&
            fit(bl(a+38),2)&&thumb(y)&&thumb(z)&&y!==z&&eq(a+44,[0x1c20])&&fit(bl(a+64),2)&&
            eq(a+70,[0x1c20])&&bl(a+72)===g&&eq(g,[0x2202,0x7042,0x6041,0x4770])&&
            eq(a+76,[0x2001,0xbc10,0xbc02,0x4708])?{waitActive:y,waitInactive:z}:null;
    }
    function face(t){
        const a=t-1;
        return eq(a,[0xb510])&&lit(a+2,2)===native.arena&&lit(a+4,0)===interaction.select&&
            eq(a+6,[0x7801,0x00c8,0x1840,0x0080,0x1884,0x7820,0x07c0,0x2800,0xd007])&&
            fit(bl(a+24),2)&&eq(a+28,[0x1c01,0x0609,0x0e09,0x1c20])&&
            fit(bl(a+36),2)&&eq(a+40,[0x2000,0xbc10,0xbc02,0x4708]);
    }
    function releaseSelected(t){
        const a=t-1;
        return eq(a,[0xb510])&&fit(bl(a+2),2)&&lit(a+6,4)===native.arena&&lit(a+8,0)===interaction.select&&
            eq(a+10,[0x7801,0x00c8,0x1840,0x0080,0x1901,0x7808,0x07c0,0x2800,0xd002,0x1c08])&&
            fit(bl(a+30),2)&&bl(a+30)===bl(a+58)&&eq(a+34,[0x20ff,0x2100,0x2200])&&fit(bl(a+40),2)&&
            eq(a+44,[0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080,0x1900])&&
            fit(bl(a+62),2)&&fit(bl(a+66),2)&&eq(a+70,[0x2000,0xbc10,0xbc02,0x4708]);
    }
    const ranges=[[base,end-base],[runner-16,136],[header,28],[events,20],[start,24*count],[native.g,30],
        [native.resolve,82],[native.scan,54],[native.script,24],[interaction.a,222],[interaction.override,112],
        [dispatchers[0],76]];
    function stream(o){
        const l=read(o.script,[],"object-lock"),f=read(o.script+1,[],"face-selected-object");
        if(!l||!f||!lock(l.target)||!face(f.target)||l.target===f.target)return null;
        const prefix=[l,f];
        for(let j=0,at=o.script+2;j<8;j++){
            const kind=j<4?"var":j%2?"goto-if":"compare",words=kind==="goto-if"?[1,4]:[2,2];
            const r=read(at,words,kind);
            if(!r||!model(r.opcode,kind,2)||kind!=="goto-if"&&
                !(r.operands[0]>=0x4000&&r.operands[0]<0x8000))return null;
            prefix.push(r);at=r.end;
        }
        if(new Set(prefix.slice(2,6).map(r=>r.operands[0])).size!==4||
            !prefix.slice(2,6).every(x=>x.target===prefix[2].target)||
            prefix[6].target!==prefix[8].target||prefix[7].target!==prefix[9].target||
            prefix[6].operands[0]!==prefix[8].operands[0]||prefix.slice(2,6).some(r=>r.operands[0]===prefix[6].operands[0])||
            prefix[6].operands[1]!==prefix[8].operands[1]+1||prefix[7].operands[0]!==4||prefix[9].operands[0]!==1)return null;
        const end=prefix.at(-1).end,last=prefix[7].operands[1],confirm=prefix[9].operands[1],
            excluded=[...ranges,[l.target-1,84],[f.target-1,48]];
        if(excluded.some(([p,n])=>overlap(o.script,end-o.script,p,n))||
            ![end,last,confirm].every(p=>fit(p,1)&&Math.abs(p-o.script)<=0x4000&&
                !overlap(o.script,end-o.script,p,1)&&!excluded.some(([q,n])=>overlap(q,n,p,1))))return null;
        // Structural confirmation checks only. Stop before the new
        // message/picture routines; don't accidentally grant their bytes.
        function messageShape(p){
            const m=read(p,[1,4],"literal-word");
            if(!m||!model(m.opcode,"literal-word",2,catalog.kinds)||m.operands[0]!==0||!fit(m.operands[1],1))return null;
            const std=read(m.end,[1],"standard"),release=std&&read(std.end,[],"release"),stop=release&&read(release.end,[],"end");
            if(!std||!release||!stop||!model(std.opcode,"standard",1,catalog.kinds)||
                !releaseSelected(release.target)||!model(stop.opcode,"end",0)||
                excluded.some(([q,n])=>overlap(q,n,p,stop.end-p)))return null;
            return {source:m.operands[1],standard:std.operands[0],release:release.target,end:stop.end};
        }
        const fallback=messageShape(end),lastMessage=messageShape(last);
        if(last===confirm||!fallback||!lastMessage||fallback.source===lastMessage.source||
            fallback.standard!==lastMessage.standard||fallback.release!==lastMessage.release)return null;
        const apply=read(confirm,[2,4],"applymovement-witness");
        if(!apply||!rows.some(r=>r.localId===apply.operands[0]&&r.graphicsId!==o.graphicsId)||
            !fit(apply.operands[1],2))return null;
        const wait=read(apply.end,[2],"waitmovement-witness"),a=apply.target-1,k=wait?.target-1,
            half=bl(a+4),word=bl(a+24);
        if(!wait||wait.operands[0]!==0||lit(a+34,1)!==native.save||bl(k+4)!==half||
            catalog.opcodes.get(prefix[2].opcode)?.arity!==2||
            bl(prefix[2].target+3)!==half||catalog.opcodes.get(prefix[7].opcode)?.wordRead!==word-ROM||
            !eq(a,[0xb530,0x1c05])||!eq(a+36,[0x680a,0x7951,0x7912])||
            !eq(k,[0xb510,0x1c04])||!eq(k+16,[0x0400,0x0c01,0x2900,0xd001]))return null;
        const picture=read(wait.end,[2,1,1],"show-portrait-witness"),j=picture?.target-1;
        if(!picture||picture.operands[0]!==prefix[3].operands[0]||picture.operands[1]>=30||picture.operands[2]>=20||
            !eq(j,[0xb530,0x1c05])||bl(j+4)!==half||bl(j+12)!==bl(a+12)||
            !eq(j+8,[0x0400,0x0c00])||!eq(j+16,[0x1c04,0x0424,0x0c24,0x68a8,0x7801,0x3001,0x60a8,
                0x7802,0x3001,0x60a8,0x1c20])||!fit(bl(j+38),2)||!eq(j+42,[0x1c20,0x2100])||
            !fit(bl(j+46),2)||!eq(j+50,[0x2000,0xbc30,0xbc02,0x4708]))return null;
        return {object:o,offset:o.script,end,prefix,last,confirm,fallback,lastMessage,
            confirmActor:apply.operands[0],confirmAfterWait:wait.end,
            portrait:{...picture,half,readers:[{at:j+24,reg:1,src:0},{at:j+30,reg:2,src:0}]}};
    }
    const all=rows.map(stream).filter(Boolean),families=[];
    for(const x of all){
        const groupFor=dx=>all.filter(y=>y.object.x===x.object.x+dx&&y.object.y===x.object.y&&
            y.object.graphicsId===x.object.graphicsId&&y.object.elevation===x.object.elevation);
        const y=groupFor(1),z=groupFor(2);if(y.length!==1||z.length!==1||groupFor(-1).length||groupFor(3).length)continue;
        const group=[x,y[0],z[0]],sameKey=g=>g.prefix.map((r,i)=>i>=6?r.operands:i>=2?[r.operands[0]]:[]),
            keys=JSON.stringify(sameKey(x));
        if(group.some((g,j)=>g.prefix[2].operands[1]!==j||g.confirmActor!==x.confirmActor||
            g.confirmAfterWait!==x.confirmAfterWait||g.fallback.source!==x.fallback.source||
            g.fallback.standard!==x.fallback.standard||JSON.stringify(sameKey(g))!==keys||
            g.prefix.some((r,i)=>r.target!==x.prefix[i].target)||
            group.slice(0,j).some(h=>overlap(g.offset,g.fallback.end-g.offset,h.offset,h.fallback.end-h.offset))))continue;
        const species=new Map(group.map(g=>[g.prefix[3].operands[1],g.object.localId]));
        if(species.size!==3||[...species.keys()].some(s=>s<1||s>=1024)||
            new Set(group.map(g=>g.prefix[5].operands[1])).size!==3||group.some(g=>
                g.prefix[5].operands[1]===g.object.localId||species.get(g.prefix[4].operands[1])!==g.prefix[5].operands[1]))continue;
        families.push(group);if(families.length>1)return null;
    }
    if(families.length!==1)return null;
    const choices=families[0];
    return {kind:"offline-object-choice-proof",group,number,header,events,base,end,runner,
        native:{...native,interaction:interaction.a,dispatcher:dispatchers[0],ramOverride:interaction.override,
            selectedSlot:interaction.select,lastTalked:interaction.last,facing:interaction.facing,
            overrideMetaOffset:interaction.overrideMetaOffset,overrideMagic:0x33,
            objectCount:count,actorStride:36,templateStride:24,lockWait:lock(choices[0].prefix[0].target)},
        rows:choices.map(x=>({row:x.object.row,localId:x.object.localId,root:x.offset,frontier:x.end,
            records:x.prefix.map(({end,...r})=>r)})),
        shared:{last:choices[0].last,confirm:choices[0].confirm,confirmActor:choices[0].confirmActor,
            afterConfirmMovement:choices[0].confirmAfterWait,portrait:choices[0].portrait}};
}
// Compatible with script-records.admitScopedEffects: the returned
// renderer owns only one row's enumerated bytes. It cannot retarget the
// native script, write RAM, or treat an applicable RAM override as ROM.
function emitGate(receipt,row){
    const n=receipt?.native,id=row?.localId,group=receipt?.group,number=receipt?.number;
    if(receipt?.kind!=="offline-object-choice-proof"||!receipt.rows?.includes(row)||
        ![id,group,number].every(x=>Number.isInteger(x)&&x>=0&&x<255)||id===0||
        !ram(n?.arena,36*16)||!ram(n?.save,4)||!ram(n?.headerRam,28)||
        !ram(n?.selectedSlot,1)||!ram(n?.lastTalked,2)||!Number.isInteger(row.root)||row.root<ROM+0xc0||row.root>=0x0a000000||
        !Number.isInteger(receipt.events)||receipt.events<ROM+0xc0||receipt.events>=0x0a000000||
        n.actorStride!==36||n.templateStride!==24||!Number.isInteger(n.objectCount)||
        n.objectCount<4||n.objectCount>64||!Number.isInteger(n.templateOffset)||n.templateOffset<4||
        n.templateOffset>0x4000||!Number.isInteger(n.overrideMetaOffset)||n.overrideMetaOffset>0x6000||
        n.overrideMetaOffset<=n.templateOffset+24*n.objectCount||n.overrideMagic!==0x33||
        ((n.arena|n.save|n.headerRam|n.templateOffset|n.overrideMetaOffset)&3)||(n.lastTalked&1))return null;
    const a=hex(n.selectedSlot&~3),last=hex(n.lastTalked&~3),map6=hex(group|(number<<8)),
        tag=hex(id|(number<<8)|(group<<16)),meta=hex((n.overrideMagic|(group<<8)|(number<<16)|(id<<24))>>>0);
    return name=>{
        if(!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name))throw new TypeError("invalid object choice gate name");
        return [
            `private static boolean ${name}(Game g){int sp=g.R[13];`,
            "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x0203fffc||sp>=0x03000000&&sp<=0x03007ffc))return false;",
            `if(!g.copyStackWordAvailable(${hex(n.save)}-sp)||!g.copyStackWordAvailable(${hex(n.headerRam+4)}-sp)||`,
            `   !g.copyStackWordAvailable(${a}-sp)||!g.copyStackWordAvailable(${last}-sp))return false;`,
            `int save=g.copyStackWord(${hex(n.save)}-sp);`,
            `if((save&3)!=0||save<0x02000000||save>0x02040000-${n.overrideMetaOffset+4}||`,
            `   g.copyStackWord(${hex(n.headerRam+4)}-sp)!=${hex(receipt.events)}||`,
            `   ((g.copyStackWord(${last}-sp)>>>${(n.lastTalked&3)*8})&65535)!=${id}||`,
            `   !g.copyStackWordAvailable(save+4-sp)||(g.copyStackWord(save+4-sp)&65535)!=${map6})return false;`,
            `int slot=(g.copyStackWord(${a}-sp)>>>${(n.selectedSlot&3)*8})&255;`,
            "if(slot>=16)return false;",
            `int owner=-1;for(int i=0;i<16;i++){int a=${hex(n.arena)}+36*i;`,
            "if(!g.copyStackWordAvailable(a-sp))return false;",
            "if((g.copyStackWord(a-sp)&1)==0)continue;",
            "if(!g.copyStackWordAvailable(a+8-sp))return false;",
            `if((g.copyStackWord(a+8-sp)&0xffffff)==${tag}){if(owner!=-1)return false;owner=i;}}`,
            "if(owner!=slot)return false;",
            `int override=save+${n.overrideMetaOffset};`,
            `if(!g.copyStackWordAvailable(override-sp)||g.copyStackWord(override-sp)==${meta})return false;`,
            `int matched=0;for(int i=0;i<${n.objectCount};i++){int a=save+${n.templateOffset}+24*i;`,
            "if(!g.copyStackWordAvailable(a-sp))return false;",
            `if((g.copyStackWord(a-sp)&255)==${id}){`,
            `if(++matched!=1||!g.copyStackWordAvailable(a+16-sp)||g.copyStackWord(a+16-sp)!=${hex(row.root)})return false;}}`,
            "return matched==1;}"
        ].join("\n");
    };
}
// An object interaction starts the field VM, not the earlier synchronous
// special-call VM. Prove the original pass-through launcher AND recurring
// tick reading the same context/mode before authorizing a renderer row.
function interactionContext(rom,choice){
    if(choice?.kind!=="offline-object-choice-proof")return null;
    const {base,end,runner}=choice,d=choice.native?.dispatcher;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);return fit(at,4)?w(at):null;
    };
    const ram=(a,n)=>Number.isInteger(a)&&(a>=0x02000000&&a<=0x02040000-n||a>=0x03000000&&a<=0x03008000-n);
    if(!fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(d,48)||bl(d+24)!==choice.native.interaction||
        !eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const choices=[];
    for(let f=Math.max(ROM+0xc0,d-1024);f<d+1024&&fit(f,56);f+=2){
        if(!eq(f,[0xb510,0x0612,0x0e12,0x0609,0x0e09])||bl(f+10)!==d||
            !eq(f+14,[0x1c04,0x2c00,0xd101,0x2000,0xe00c])||
            !fit(lit(f+24,0),1)||!eq(f+26,[0x4284,0xd005])||!fit(lit(f+30,0),1)||
            !eq(f+32,[0x4284,0xd002,0x2005])||!fit(bl(f+38),2)||
            !eq(f+42,[0x1c20])||!eq(f+48,[0x2001,0xbc10,0xbc02,0x4708]))continue;
        const setup=bl(f+44),ctx=lit(setup+16,4),mode=lit(setup+40,1),pre=bl(setup+36),
            init=bl(setup+24),start=bl(setup+32);
        if(!eq(setup,[0xb530,0x1c05])||![4,8,12,36].every(off=>fit(bl(setup+off),2))||
            !ram(ctx,124)||(ctx&3)||!ram(mode,1)||mode>=ctx&&mode<ctx+124||
            lit(setup+18,1)!==base||lit(setup+20,2)!==end||!eq(setup+22,[0x1c20])||
            !eq(init,[0xb500,0x1c03,0x2000,0x7058,0x6098,0x7018,0x6058,0x65d9,0x661a])||
            !eq(setup+28,[0x1c20,0x1c29])||!eq(start,[0x6081,0x2101,0x7041,0x2001,0x4770])||
            !eq(setup+42,[0x2000,0x7008,0xbc30,0xbc01,0x4700]))continue;
        const ticks=[];
        for(let t=Math.max(ROM+0xc0,setup-512);t<setup+512&&fit(t,60);t+=2){
            if(!eq(t,[0xb510])||lit(t+2,4)!==mode||
                !eq(t+4,[0x7820,0x2802,0xd014,0x2801,0xd012])||bl(t+14)!==pre||
                lit(t+18,0)!==ctx||bl(t+20)!==runner||
                !eq(t+24,[0x0600,0x2800,0xd006,0x2001,0xe009])||
                !eq(t+44,[0x2002,0x7020])||!fit(bl(t+48),2)||
                !eq(t+52,[0x2000,0xbc10,0xbc02,0x4708]))continue;
            ticks.push(t);
        }
        if(ticks.length===1)choices.push({ctx,mode,launch:setup,tick:ticks[0],caller:f,base,end,runner});
    }
    return choices.length===1?choices[0]:null;
}
module.exports={discover,emitGate,interactionContext};
