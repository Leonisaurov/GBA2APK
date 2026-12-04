"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// Only the record at the caller's independently admitted Yes frontier.
// No party state or pointers are installed. Suggested targets and immutable
// data roots are compiler inputs only and must pass ordinary ownership checks.
function discover(rom,{engine,yes,choice,prior}={}){
    if(!engine?.catalog?.opcodes?.get||yes?.kind!=="starter-choice-results"||prior?.kind!=="starter-acquisition-tail"||prior.results!==yes||
        choice?.kind!=="offline-object-choice-proof"||choice.rows?.length!==3||prior.records?.length<2)return null;
    const {base,end,runner}=engine,offset=prior.frontier;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    if(![yes,choice,prior].every(x=>x.base===base&&x.end===end&&x.runner===runner)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(offset-6,21)||!fit(yes.yes?.target,1)||yes.yes.target>offset-6)return null;
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    const flags=prior.records.slice(-2);
    for(let i=0;i<2;i++){
        const p=offset-6+3*i,r=flags[i],model=engine.catalog.opcodes.get(b(p));
        if(r.kind!=="bit-set"||r.offset!==p||r.opcode!==b(p)||r.params?.length!==1||r.params[0]!==2||
            r.operands?.length!==1||r.operands[0]!==h(p+1)||
            r.target!==target(p)||!(r.target&1)||model?.kind!=="bit"||model.target!==r.target)return null;
    }
    const flag=flags[0].target-1,set=bl(flag+10);
    if(flags[0].target!==flags[1].target||flags[0].operands[0]===flags[1].operands[0]||
        !eq(flag,[0xb500])||!eq(flag+6,[0x0400,0x0c00])||!eq(flag+14,[0x2000,0xbc02,0x4708])||
        !eq(set,[0xb510,0x0400,0x0c04,0x1c20])||!eq(set+28,[0x4301,0x7011]))return null;
    const variable=h(offset+1),level=b(offset+3),item=h(offset+4),species=[];
    if(variable<0x4000||variable>=0x8000||level!==5||item!==0||w(offset+6)!==0||w(offset+10)!==0||b(offset+14)!==0)return null;
    for(const q of choice.rows){
        const r=q.records?.[3];
        if(!r||r.kind!=="var"||r.operands?.length!==2||r.operands[0]!==variable||r.params?.length!==2||
            r.params.some(n=>n!==2)||!fit(r.offset,5)||r.offset<q.root||r.offset+5>q.frontier||
            r.opcode!==b(r.offset)||r.target!==target(r.offset)||engine.catalog.opcodes.get(r.opcode)?.kind!=="var"||
            h(r.offset+1)!==variable||h(r.offset+3)!==r.operands[1]||r.operands[1]<1||r.operands[1]>1023||
            species.includes(r.operands[1]))return null;
        species.push(r.operands[1]);
    }
    const tag=target(offset),a=tag-1,half=bl(a+12),word=bl(a+62),get=bl(a+20),give=bl(a+96),res=lit(a+82,4);
    if(!(tag&1)||!eq(a,[0xb570,0x464e,0x4645,0xb460,0xb082,0x1c04])||
        !eq(a+16,[0x0400,0x0c00])||!eq(a+24,[0x1c06,0x0436,0x0c36,0x68a0,0x7801,0x4689,0x3001,0x60a0,0x1c20])||
        bl(a+42)!==half||!eq(a+46,[0x0400,0x0c00])||bl(a+50)!==get||
        !eq(a+54,[0x1c05,0x042d,0x0c2d,0x1c20])||!eq(a+66,[0x4680,0x1c20])||bl(a+70)!==word||
        !eq(a+74,[0x68a1,0x780a,0x3101,0x60a1])||
        !eq(a+84,[0x9000,0x9201,0x1c30,0x4649,0x1c2a,0x4643])||
        !eq(a+100,[0x0600,0x0e00,0x8020,0x2000,0xb002,0xbc18,0x4698,0x46a1,0xbc70,0xbc02,0x4708])||
        !res||res.v!==yes.prompt?.result?.address||!ram(res.v,2)||yes.half!==half||yes.word!==word||bl(flag+2)!==half||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
        !eq(word,[0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
            0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708])||
        !eq(get,[0xb510,0x0400,0x0c04,0x1c20])||!eq(get+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708]))return null;
    const resolver=bl(get+8),limit=lit(resolver+8,0);
    if(!eq(resolver,[0xb570,0x0400,0x0c04,0x1c26])||limit?.v!==0x3fff||
        !eq(resolver+10,[0x4284,0xd804,0x2000])||!eq(resolver+24,[0x0420,0x2800]))return null;
    const alloc=bl(give+30),create=bl(give+54),setMon=bl(give+74),party=bl(give+80),dex=bl(give+90),
        flagDex=bl(give+110),free=bl(give+124);
    if(!eq(give,[0xb5f0,0x4647,0xb480,0xb085,0x1c06,0x1c0c,0x1c15,0x0436,0x0c36,0x0624,0x0e24,
        0x042d,0x0c28,0x4680,0x2064])||
        !eq(give+34,[0x1c07,0x2000,0x9000,0x9001,0x9002,0x9003,0x1c38,0x1c31,0x1c22,0x2320])||
        !eq(give+58,[0xa804,0x4641,0x7001,0x0e2d,0x7045,0x1c38,0x210c,0xaa04])||
        !eq(give+78,[0x1c38])||!eq(give+84,[0x0600,0x0e04,0x1c30])||
        !eq(give+94,[0x0400,0x0c05,0x2c01,0xdc09,0x2c00,0xdb07,0x1c28,0x2102])||
        !eq(give+114,[0x1c28,0x2103])||bl(give+118)!==flagDex||
        !eq(give+122,[0x1c38])||!eq(give+128,[0x1c20,0xb005,0xbc08,0x4698,0xbcf0,0xbc02,0x4708])||
        ![alloc,setMon,dex,flagDex,free].every(x=>fit(x,2)))return null;
    const zero=bl(create+42),box=bl(create+66),calc=bl(create+96);
    if(!eq(create,[0xb5f0,0x4647,0xb480,0xb087,0x4680,0x1c0e,0x9c0d,0x9f0e,0x9d0f,0x0436,0x0c36,0xa804,0x7002,
        0x061b,0x0e1b,0x0624,0x0e24,0x062d,0x0e2d,0x4640,0x9306])||
        !eq(create+46,[0x9400,0x9701,0x9502,0x9810,0x9003,0x4640,0x1c31,0xaa04,0x7812,0x9b06])||
        !eq(create+70,[0x4640,0x2138,0xaa04])||bl(create+76)!==setMon||
        !eq(create+80,[0x20ff,0x9005,0xaa05,0x4640,0x2140])||bl(create+90)!==setMon||
        !eq(create+94,[0x4640])||!eq(create+100,[0xb007,0xbc08,0x4698,0xbcf0,0xbc01,0x4700])||
        ![zero,box,calc].every(x=>fit(x,2)))return null;
    const trainer=lit(party+4,4),storage=lit(party+60,0),count=lit(party+88,1),
        getMon=bl(party+70),copy=bl(party+84),pc=bl(party+110);
    if(!trainer||!storage||!count||!ram(trainer.v,4)||!ram(storage.v,600)||!ram(count.v,1)||
        over(storage.v,600,count.v,1)||!eq(party,[0xb570,0x1c06])||
        !eq(party+6,[0x6822,0x2107])||bl(party+10)!==setMon||
        !eq(party+14,[0x6822,0x3208,0x1c30,0x2131])||bl(party+22)!==setMon||
        !eq(party+26,[0x6822,0x320a,0x1c30,0x2101])||bl(party+34)!==setMon||
        !eq(party+38,[0x2500,0xe003])||!eq(party+48,[0x3501,0x2d05,0xdc1a,0x2064,0x1c29,0x4341])||
        !eq(party+62,[0x180c,0x1c20,0x210b,0x2200])||
        !eq(party+74,[0x2800,0xd1f0,0x1c20,0x1c31,0x2264])||
        !eq(party+90,[0x1c68,0x7008,0x2000,0xe009])||!eq(party+108,[0x1c30])||
        ![getMon,copy,pc].every(x=>fit(x,2)))return null;
    const spans=[[base,end-base],[runner-16,136],[flag,20],[set,42],[a,124],[half,22],[word,48],[get,28],
        [resolver,30],[res.at,4],[limit.at,4],[give,142],[create,112],[party,114],
        [yes.offset,23],...choice.rows.map(q=>[q.root,q.frontier-q.root])];
    if(spans.some(([p,n])=>over(offset,15,p,n)))return null;
    const record={offset,opcode:b(offset),target:tag,kind:"give-native-party-creature",
        params:[2,1,2,4,4,1],operands:[variable,level,item,0,0,0]};
    return {kind:"starter-give-native",base,end,runner,offset,frontier:offset+15,prior,yes,choice,
        records:[record],readers:[{at:a+32,reg:1,src:0,plus:0},{at:a+76,reg:2,src:1,plus:0}],half,word,species,
        targets:[tag,give+1,get+1,half+1,word+1],native:{give,alloc,create,box,calc,party,copy,pc,dex,flagDex,free,
            result:res.v,trainer:trainer.v,storage:storage.v,count:count.v}};
}
// A standalone variable-index name reader, tied to the exact native
// constructor invoked by a previously proved award. No adjacent slot reads.
function nameCopy(rom,give){
    if(give?.kind!=="starter-give-native"||!Array.isArray(give.species)||give.species.length!==3||
        new Set(give.species).size!==3||!give.native||give.targets?.[0]!==give.records?.[0]?.target)return null;
    const {box,create,give:award}=give.native,handler=give.targets[0]-1,
        fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n,
        h=p=>rom.readUInt16LE(p-ROM),
        eq=(p,v)=>fit(p,v.length*2)&&v.every((x,i)=>x===null||h(p+2*i)===x),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    if(!eq(box,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb088,0x1c07])||
        !eq(create,[0xb5f0,0x4647,0xb480,0xb087])||!eq(award,[0xb5f0,0x4647,0xb480,0xb085])||
        !eq(handler,[0xb570,0x464e,0x4645,0xb460,0xb082,0x1c04])||
        bl(create+66)!==box||bl(award+54)!==create||bl(handler+96)!==award)return null;
    const setter=bl(create+76),boxSetter=bl(setter+328),calls=[];
    if(!eq(setter+324,[0x1c18,0x1c21])||!eq(setter+332,[0xbc10,0xbc01,0x4700])||
        !eq(boxSetter,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14]))return null;
    for(let p=box+14;p<box+384&&fit(p,18);p+=2)
        if(eq(p,[0x4668,0x89c1])&&eq(p+8,[0x1c38,0x2102,0x466a])&&bl(p+14)===boxSetter&&fit(bl(p+4),74))
            calls.push(p);
    if(calls.length!==1)return null;
    const call=calls[0],fn=bl(call+4),pool=((fn+20)&~3)+8;
    if(!eq(fn,[0xb5f0,0x1c06,0x0409,0x0c0d,0x2100,0x20ce,0x0040,0x4684,0x4f02,0x200b,0x4368,0x19c3,
        0x1c32,0xe004])||pool!==fn+28||!fit(pool,4)||
        !eq(fn+32,[0x3301,0x3201,0x3101,0x1874,0x2909,0xdc09,0x4565,0xd902,0x19c8,0x7800,0xe000,
            0x7818,0x7010,0x7820,0x28ff,0xd1ef,0x20ff,0x7020,0xbcf0,0xbc01,0x4700]))return null;
    const base=rom.readUInt32LE(pool-ROM),rows=[];
    for(const id of give.species){
        const at=base+id*11,bytes=[];
        if(!Number.isInteger(id)||id<1||id>412||!fit(at,11)||!fit(base,11)||
            [[fn,74],[box,384],[create,112],[award,142],[handler,124]].some(([p,n])=>over(at,11,p,n)))return null;
        for(let i=0;i<10;i++){
            const value=rom.readUInt8(at+i-ROM);bytes.push(value);
            if(value===255)break;
            if(value>246)return null;
        }
        if(bytes.length<2||(bytes.at(-1)!==255&&(bytes.length!==10||rom.readUInt8(at+10-ROM)!==255)))return null;
        rows.push({id,at,bytes});
    }
    return {site:fn+54,base,rows,returns:[(call+8)|1,(create+70)|1,(award+58)|1,(handler+100)|1]};
}
function nameSource(plans){
    const hex=x=>"0x"+x.toString(16),out=["static int name(Game g,int p,int family){int[] r=g.R;",
        "int sp=r[13],dst=r[6],i=r[1];",
        "if((sp&3)==0&&((sp>=0x02000000&&sp<=0x02040000-180)||(sp>=0x03000000&&sp<=0x03008000-180))&&",
        "dst==sp+20&&i>=0&&i<10&&r[2]==dst+i&&r[4]==dst+i&&r[3]==p&&r[12]==412&&",
        "g.copyStackWordAvailable(16)&&g.copyStackWordAvailable(80)&&g.copyStackWordAvailable(132)&&g.copyStackWordAvailable(176)){", "switch(family){"];
    // Verify saved return slots as well as LR; each frame size is proved above.
    for(const [id,q] of plans.entries()){
        const [inner,box,create,award]=q.returns.map(hex);
        out.push("case "+id+":if(r[7]=="+hex(q.base)+"&&r[14]=="+inner+"&&g.copyStackWord(16)=="+inner+
            "&&g.copyStackWord(80)=="+box+"&&g.copyStackWord(132)=="+create+"&&g.copyStackWord(176)=="+award+
            "&&g.ldrh(dst+14)==r[5])switch(r[5]){");
        for(const row of q.rows)
            out.push("case "+row.id+":if(p=="+hex(row.at)+"+i&&i<"+row.bytes.length+")return g.readProvedCartByte(p,new int[]{"+
                row.bytes.join(",")+"}[i]);break;");
        out.push("}break;");
    }
    return [...out,"}}return g.rb(p)&255;}"].join("\n");
}
// The original setter's field dispatch identifies the language byte, not a
// guessed ROM address or a replacement write to the boxed creature.
function languageCopy(rom,give,name){
    if(!name||give?.kind!=="starter-give-native")return null;
    const fit=(a,n)=>Number.isInteger(a)&&a>=ROM+0xc0&&a<=ROM+rom.length-n;
    const h=a=>rom.readUInt16LE(a-ROM),w=a=>rom.readUInt32LE(a-ROM),
        eq=(a,rows)=>fit(a,rows.length*2)&&rows.every((v,i)=>h(a+2*i)===v),
        bl=a=>fit(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
            a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1,
        lit=(a,r)=>{if(!fit(a,2)||(h(a)&0xff00)!==(0x4800|r<<8))return -1;
            const p=((a+4)&~3)+4*(h(a)&255);return fit(p,4)?w(p):-1;};
    const from=name.returns[0]-1, setter=bl(from+6),source=lit(from+10,2),
        dispatch=lit(setter+138,1);
    if(!eq(from,[0x1c38,0x2102,0x466a])||!eq(from+12,[0x1c38,0x2103])||
        bl(from+16)!==setter||!eq(setter,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14])||
        !eq(setter+128,[0x4650,0x2850,0xd900,0xe2c0,0x0080])||
        !eq(setter+140,[0x1840,0x6800,0x4687])||
        !fit(dispatch,81*4)||(dispatch&3)||!fit(source,1)||
        [[setter,146],[dispatch,81*4],[give.native.box,0x2d8],[give.native.create,112],
          [give.native.give,142],[give.offset,15],...name.rows.map(v=>[v.at,11])]
            .some(([a,n])=>over(a,n,source,1)))return null;
    const site=w(dispatch+12),value=rom.readUInt8(source-ROM);
    if(!eq(site,[0x7820,0x74b8])||!fit(site+4,2)||(h(site+4)&0xf800)!==0xe000||value<1||value>8||
        over(site,6,source,1))return null;
    return {site,source,value,returns:[(from+20)|1,...name.returns.slice(1)]};
}
function languageSource(plans){
    const hex=x=>"0x"+x.toString(16),lines=["static int language(Game g,int p,int family){int[] r=g.R;int s=r[13],b=r[7];",
        "if((s&3)==0&&((s>=0x02000000&&s<=0x02040000-196)||(s>=0x03000000&&s<=0x03008000-196))&&",
        "(b&3)==0&&((b>=0x02000000&&b<=0x02040000-80)||(b>=0x03000000&&b<=0x03008000-80))&&",
        "r[10]==3&&r[2]==p&&r[4]==p&&r[3]==b&&g.copyStackWordAvailable(28)&&g.copyStackWordAvailable(92)&&",
        "g.copyStackWordAvailable(144)&&g.copyStackWordAvailable(188)){switch(family){"];
    for(const [i,v] of plans.entries()){
        if(!v)continue;
        const [a,b,c,d]=v.returns.map(hex);
        lines.push("case "+i+":if(p=="+hex(v.source)+"&&r[14]=="+a+"&&g.copyStackWord(28)=="+a+
            "&&g.copyStackWord(92)=="+b+"&&g.copyStackWord(144)=="+c+"&&g.copyStackWord(188)=="+d+
            ")return g.readProvedCartByte(p,"+v.value+");break;");
    }
    return [...lines,"}}return g.rb(p)&255;}"].join("\n");
}
module.exports={discover,nameCopy,nameSource,languageCopy,languageSource};
