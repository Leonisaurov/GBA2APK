"use strict";
const budget=require("./native-placeholder-budget"),ROM=0x08000000;
const hex=x=>"0x"+(x>>>0).toString(16),span=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);
const encode=bytes=>bytes.map(x=>x.toString(16).padStart(2,"0")).join("");

// Consume a candidate whose complete compact MESSAGE ownership is
// independently validated by the text/record pipeline. This supplier
// rebinds native transport and never selects or approves a script row.
function prepare(rom,row,isProtected){
    if(Number.isInteger(row?.bufferedNameProducer))return prepareBuffered(rom,row,isProtected);
    if(row?.kind!=="compact"||row.direct||!Array.isArray(row.links)||row.links.length!==4||typeof isProtected!=="function")return null;
    const {parent,child,source,handler,runner,expand,busy,base,end,cart,childCursor,continuation,links,bytes}=row;
    if(![parent,child,source,handler,runner,expand,busy,base,end,cart,childCursor,continuation,...links].every(Number.isInteger)||
        !Array.isArray(bytes)||bytes.length<2||bytes.length>512)return null;
    const fit=(a,n)=>Number.isInteger(a)&&Number.isInteger(n)&&n>0&&a>=ROM+0xc0&&a<=ROM+rom.length-n;
    const h=a=>rom.readUInt16LE(a-ROM),w=a=>rom.readUInt32LE(a-ROM),b=a=>rom.readUInt8(a-ROM);
    const eq=(a,v)=>!(a&1)&&fit(a,2*v.length)&&v.every((x,i)=>h(a+i*2)===x);
    const bl=a=>fit(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const a=((p+4)&~3)+4*(h(p)&255);
        return fit(a,4)?{a,value:w(a)}:null;
    };
    if((base&3)||(end&3)||(cart&3)||end-base<128||end-base>1024||!fit(base,end-base)||
        !fit(parent,8)||!fit(child,8)||!fit(cart,4)||!fit(source,bytes.length)||!ram(busy,1)||
        bytes.some((v,i)=>v!==b(source+i))||childCursor!==child+5||continuation!==parent+8||
        b(parent+1)!==0||w(parent+2)!==source||w(cart)!==child||w(child+1)!==0)return null;
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    const load=target(parent)-1,call=target(parent+6)-1,first=lit(call+14,0),last=lit(call+18,0),slot=b(parent+7),
        word=bl(load+14),msg=target(child)-1,printer=bl(msg+14),body=bl(printer+14),ret=target(child+7)-1;
    if(!eq(load,[0xb530,0x1c04,0x68a0,0x7805,0x3001,0x60a0,0x1c20])||
        !eq(load+18,[0x00ad,0x3464,0x1964,0x6020,0x2000,0xbc30,0xbc02,0x4708])||
        !eq(call,[0xb500,0x1c02,0x6890,0x7801,0x3001,0x6090,0x0089])||
        !eq(call+20,[0x4281,0xd203,0x6809,0x1c10])||!first||!last||first.value+4*slot!==cart||cart>=last.value||
        msg!==handler||!eq(msg,[0xb510,0x1c04])||bl(msg+4)!==word||
        !eq(msg+8,[0x2800,0xd100,0x6e60])||!eq(msg+18,[0x2000,0xbc10,0xbc02,0x4708])||
        !eq(ret,[0xb500])||!eq(ret+6,[0x2000,0xbc02,0x4708])||
        !eq(printer,[0xb510,0x1c01])||lit(printer+4,4)?.value!==busy||
        !eq(printer+6,[0x7820,0x2800,0xd109,0x1c08])||
        !eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708])||!eq(runner+110,[0x0600,0x0e00,0x2801,0xd1e3])||
        links.some((x,i)=>x!==[body+11,printer+19,msg+19,runner+111][i]))return null;
    const proof=budget.inspect(rom,{body}),size=proof&&budget.analyze(bytes,proof);
    if(!proof||proof.expand!==expand||!size||!size.names.some(x=>x.id===6))return null;
    const spans=[[parent,8],[child,8],[cart,4],[source,bytes.length],[runner,120],[load,34],[call,38],[msg,26],
        [printer,40],[word,48],[ret,12],[base,end-base],...proof.protectedSpans];
    const defaults=[proof.defaultMale,proof.defaultOther];
    if(defaults.some(q=>isProtected(q.source,q.bytes.length)!==false||
        spans.some(([p,n])=>span(q.source,q.bytes.length,p,n))))return null;
    return {source,bytes,childCursor,continuation,base,end,busy,links:[...links],proof,size};
}

// Java-only supplier. The caller installs Permit in the existing row
// branch and ReadDefault before raw fallback, passing original read PC.
function emit(p,name,owner){
    if(p?.mixedRival)return emitMixedRival(p,name,owner);
    if(p?.buffered)return emitBuffered(p,name,owner);
    if(!p||!p.proof||!p.size||typeof name!=="string"||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))return null;
    const q=p.proof,d0=q.defaultMale,d1=q.defaultOther,
        ends=p.size.names.filter(r=>r.id===6).map(r=>hex(p.source+r.continuation));
    if(!ends.length)return null;
    const args={N:name,S:hex(p.source),E:hex(p.source+p.bytes.length),D:hex(q.dest),DE:hex(q.dest+p.size.maxOutput),
        A:hex(q.copySites[0]),B:hex(q.copySites[1]),R:hex(q.nestedLR),V1:hex(q.save1),V2:hex(q.save2),
        H:String(q.rivalOffset),W:String(q.rivalOffset+8),D0:hex(d0.source),D1:hex(d1.source),
        D0E:hex(d0.source+d0.bytes.length),D1E:hex(d1.source+d1.bytes.length),M0:encode(d0.bytes),M1:encode(d1.bytes),
        C:hex(p.childCursor),P:hex(p.continuation),TB:hex(p.base),TE:hex(p.end),BUSY:hex(p.busy),
        L0:hex(p.links[0]),L1:hex(p.links[1]),L2:hex(p.links[2]),L3:hex(p.links[3]),TEXT:encode(p.bytes),
        OFF:ends.map(x=>"after!="+x).join("&&"),
        PLAYER:p.size.names.some(x=>x.id===1)?"||!"+name+"Name(g,sp,b)":""};
    const template=[
'private static boolean @N@Ram(int a,int n){return (a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);}',
'private static int @N@Peek(Game g,int sp,int a){int d=(a&~3)-sp;if(!@N@Ram(a,1)||!g.copyStackWordAvailable(d))return -1;return (g.copyStackWord(d)>>>((a&3)*8))&255;}',
'private static int @N@Ptr(Game g,int sp,int slot,int n){int off=slot-sp;if(!g.copyStackWordAvailable(off))return -1;int a=g.copyStackWord(off);return @N@Ram(a,n)?a:-1;}',
'private static boolean @N@Name(Game g,int sp,int p){if(!@N@Ram(p,8))return false;for(int i=0;i<8;i++){int b=@N@Peek(g,sp,p+i);if(b==255)return true;if(b<0||b>246)return false;}return false;}',
'private static boolean @N@Same(Game g,int p,String s){for(int i=0;i<s.length();i+=2){int b=(Character.digit(s.charAt(i),16)<<4)|Character.digit(s.charAt(i+1),16);if(g.readProvedCartByte(p+(i>>>1),b)!=b)return false;}return true;}',
'private static boolean @N@Outer(Game g,int sp,int shift){',
'    if((sp&3)!=0||!@N@Ram(sp,32+shift))return false;int c=g.copyStackWord(shift+16);',
'    if(c!=g.copyStackWord(shift+24)||(c&3)!=0||!@N@Ram(c,104))return false;',
'    int o=c-sp,active=g.copyStackWord(o),depth=active&255;',
'    return depth>=1&&depth<=19&&(active&0xff00)==0x100&&g.copyStackWord(o+8+4*depth)==@P@&&',
'        g.copyStackWord(o+8)==@C@&&g.copyStackWord(o+92)==@TB@&&g.copyStackWord(o+96)==@TE@&&g.copyStackWord(o+100)==@S@&&',
'        g.copyStackWord(shift)==@BUSY@&&g.copyStackWord(shift+8)==@L0@&&g.copyStackWord(shift+12)==@L1@&&',
'        g.copyStackWord(shift+20)==@L2@&&g.copyStackWord(shift+28)==@L3@;',
'}',
'static boolean @N@Permit(Game g,int p,int site){',
'    int sp=g.R[13];if((site!=@A@&&site!=@B@)||p!=g.R[5]||p<@S@||p>=@E@||!@N@Outer(g,sp,0))return false;',
'    if(p!=@S@){String s="@TEXT@";int j=(p-@S@)<<1,v=(Character.digit(s.charAt(j),16)<<4)|Character.digit(s.charAt(j+1),16);return g.readProvedCartByte(p,v)==v;}',
'    if(site!=@A@||g.R[4]!=@D@||g.R[14]!=@L0@)return false;',
'    int a=@N@Ptr(g,sp,@V1@,@W@),b=@N@Ptr(g,sp,@V2@,9);',
'    if(a<0||b<0||!@N@Name(g,sp,a+@H@)@PLAYER@)return false;',
'    int first=@N@Peek(g,sp,a+@H@);',
'    if(first==255){int gdr=@N@Peek(g,sp,b+8);if(gdr<0)return false;',
'        if(gdr==0?!@N@Same(g,@D0@,"@M0@"):!@N@Same(g,@D1@,"@M1@"))return false;}',
'    return @N@Same(g,@S@,"@TEXT@");',
'}',
'static int @N@ReadDefault(Game g,int p,int site){',
'    if(site!=@A@||!((p>=@D0@&&p<@D0E@)||(p>=@D1@&&p<@D1E@)))return -1;',
'    int sp=g.R[13];if(g.R[5]!=p||g.R[14]!=@R@||g.copyStackWord(8)!=@R@||!@N@Outer(g,sp,12))return -1;',
'    int after=g.copyStackWord(4);if(@OFF@)return -1;',
'    int out=g.copyStackWord(0),a=@N@Ptr(g,sp,@V1@,@W@),b=@N@Ptr(g,sp,@V2@,9);',
'    if(a<0||b<0||out<@D@||out>=@DE@||@N@Peek(g,sp,a+@H@)!=255)return -1;',
'    int gdr=@N@Peek(g,sp,b+8);if(gdr<0)return -1;',
'    int start=gdr==0?@D0@:@D1@;String s=gdr==0?"@M0@":"@M1@";',
'    int i=p-start;if(i<0||i>=(s.length()>>>1)||g.R[4]!=out+i||out+i>=@DE@||!@N@Same(g,start,s))return -1;',
'    int j=i<<1,bk=(Character.digit(s.charAt(j),16)<<4)|Character.digit(s.charAt(j+1),16);',
'    return g.readProvedCartByte(p,bk);',
'}'];
    return template.map(line=>line.replace(/@([A-Z0-9]+)@/g,(_,k)=>args[k]));
}
module.exports={prepare,emit};

// Narrow FD02 proof. The live encoded name is placed by the native producer
// into StringVar1; the original resolver and recursive expander still read RAM.
// Neither neighboring text nor any species-name cartridge data is granted here.
function prepareBuffered(rom,row,isProtected){
    if(typeof isProtected!=="function"||!Array.isArray(row.links)||row.links.length!==4||!Array.isArray(row.bytes))return null;
    const {parent,source,base,end,runner,handler,expand,busy,links,bytes,direct,bufferedNameProducer:p,mixedRival:rival,mixedRivalBuffer:producer}=row;
    const fit=(a,n)=>Number.isInteger(a)&&Number.isInteger(n)&&n>0&&a>=ROM+0xc0&&a<=ROM+rom.length-n;
    const h=a=>rom.readUInt16LE(a-ROM),w=a=>rom.readUInt32LE(a-ROM),b=a=>rom.readUInt8(a-ROM);
    const eq=(a,v)=>!(a&1)&&fit(a,2*v.length)&&v.every((x,i)=>x===null||h(a+2*i)===x);
    const bl=a=>fit(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    const lit=(a,r)=>{
        if(!fit(a,2)||(h(a)&0xff00)!==(0x4800|r<<8))return null;
        const at=((a+4)&~3)+4*(h(a)&255);return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=a=>fit(a,1)&&base+4*b(a)<end&&(w(base+4*b(a))&1)?w(base+4*b(a))-1:-1;
    if(!fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(p,direct?10:14)||!fit(source,bytes.length)||bytes.some((x,i)=>b(source+i)!==x)||
        !ram(busy,1)||b(p+1)!==0||h(p+2)<0x4000||h(p+2)>=0x8000||
        !eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708])||!eq(runner+110,[0x0600,0x0e00,0x2801,0xd1e3]))return null;
    const prod=target(p),msg=target(p+4),wait=target(p+9),fan=direct?-1:target(p+10),waitFan=direct?-1:target(p+13),
        half=bl(prod+10),varGet=bl(prod+18),copy=bl(prod+44),slots=lit(prod+26,1),table=lit(prod+38,0);
    if(!eq(prod,[0xb510,0x6881,0x780c,0x3101,0x6081])||
        !eq(prod+14,[0x0400,0x0c00])||!eq(prod+22,[0x0400,0x0c00])||
        !eq(prod+28,[0x00a4,0x1864,0x6822,0x210b,0x4341])||
        !eq(prod+40,[0x1809,0x1c10])||!eq(prod+48,[0x2000,0xbc10,0xbc02,0x4708])||
        !slots||!fit(slots.value,12)||(slots.value&3)||!table||!fit(table.value,11)||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
        !eq(varGet,[0xb510,0x0400,0x0c04,0x1c20])||
        !eq(varGet+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708])||
        !eq(copy,[0xb500,0x1c03,0xe002,0x701a,0x3301,0x3101,0x780a,0x1c10,0x28ff,0xd1f8,0x20ff,0x7018,0x1c18,0xbc02,0x4708])||
        msg!==handler||!eq(msg,[0xb510,0x1c04])||!eq(msg+8,[0x2800,0xd100,0x6e60])||
        !eq(msg+18,[0x2000,0xbc10,0xbc02,0x4708]))return null;
    const word=bl(msg+4),printer=bl(msg+14),body=bl(printer+14),proof=budget.inspect(rom,{body});
    if(!eq(word,[0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
            0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708])||
        !proof||proof.expand!==expand||!eq(printer,[0xb510,0x1c01])||lit(printer+4,4)?.value!==busy||
        !eq(printer+6,[0x7820,0x2800,0xd109,0x1c08])||
        links.some((x,i)=>x!==[body+11,printer+19,msg+19,runner+111][i]))return null;
    const resolver=bl(expand+0x3c),vector=lit(resolver+6,1)?.value;
    if(!fit(vector,56))return null;
    const leafSpans=[],ptrs=[];
    for(let i=2;i<=4;i++){
        const tag=w(vector+4*i),leaf=tag-1,ptr=lit(leaf,0);
        if(!(tag&1)||!ptr||!eq(leaf+2,[0x4770])||!ram(ptr.value,11)||
            ptr.value!==w(slots.value+4*(i-2)))return null;
        ptrs.push(ptr.value);leafSpans.push([leaf,4],[ptr.at,4]);
    }
    const [buffer,next,last]=ptrs;
    if(next-buffer!==32||last-next!==20||proof.dest-last!==20||!ram(buffer,72))return null;
    const spans=[[base,end-base],[runner,120],[p,direct?10:14],[prod,56],[slots.value,12],[copy,30],...proof.protectedSpans,...leafSpans];
    let cursor,ret=0;
    if(direct){
        if(parent!==p+4||w(parent+1)!==source)return null;
        cursor=parent+5;
    }else{
        const {child,cart,childCursor,continuation}=row,first=target(parent),std=target(parent+6);
        if(row.kind!=="compact"||parent!==p+14||!fit(parent,8)||!fit(cart,4)||!fit(child,8)||
            b(parent+1)!==0||w(parent+2)!==source||w(cart)!==child||w(child+1)!==0||
            childCursor!==child+5||continuation!==parent+8||target(child)!==msg||
            target(child+5)!==wait||!eq(wait,[0xb500,null,null,null,0x2001,0xbc02,0x4708])||
            !eq(fan,[0xb500])||bl(fan+2)!==half||!eq(fan+6,[0x0400,0x0c00])||!fit(bl(fan+10),2)||
            !eq(fan+14,[0x2000,0xbc02,0x4708])||!eq(waitFan,[0xb500,null,null,null,0x2001,0xbc02,0x4708])||
            !eq(first,[0xb530,0x1c04,0x68a0,0x7805,0x3001,0x60a0,0x1c20])||
            bl(first+14)!==word||!eq(first+18,[0x00ad,0x3464,0x1964,0x6020,0x2000,0xbc30,0xbc02,0x4708])||
            !eq(std,[0xb500,0x1c02,0x6890,0x7801,0x3001,0x6090,0x0089])||
            !eq(std+20,[0x4281,0xd203,0x6809,0x1c10])||
            lit(std+14,0)?.value+4*b(parent+7)!==cart||!lit(std+18,0)||cart>=lit(std+18,0).value)return null;
        cursor=childCursor;ret=continuation;spans.push([parent,8],[child,8],[cart,4],[first,34],[std,38]);
    }
    if(spans.some(([a,n])=>span(source,bytes.length,a,n))||isProtected(source,bytes.length)!==false)return null;
    const size=budget.analyze(bytes,{...proof,buffered:{maxName:10}});
    if(!size||!size.names.some(x=>x.id===2))return null;
    let mixed=null;
    if(rival!==undefined||producer!==undefined||size.names.some(x=>x.id===6)){
        const rb=rival?.buffer, message=rival?.records?.[6], waiting=rival?.records?.[7], alternatives=rival?.alternatives;
        if(!direct||rival?.kind!=="starter-rival-dialogue"||rival.approach?.kind!=="starter-rival-approach"||
            rival.approach.frontier!==rival.offset||p!==rival.offset+15||rival.buffer!==rival.records?.[5]||
            ![base,end,runner].every((x,i)=>x===[rival.base,rival.end,rival.runner][i])||
            rb?.kind!=="buffer-rival-starter-species"||rb.offset!==p||rb.opcode!==b(p)||rb.target!==(prod|1)||
            rb.params?.join()!=="1,2"||rb.operands?.join()!==[0,h(p+2)].join()||
            message?.kind!=="message"||message.offset!==parent||message.opcode!==b(parent)||message.target!==(msg|1)||
            message.params?.join()!=="4"||message.operands?.join()!==String(source)||
            waiting?.kind!=="message-wait"||waiting.offset!==cursor||waiting.opcode!==b(cursor)||waiting.target!==(wait|1)||
            waiting.params?.length!==0||waiting.operands?.length!==0||
            !eq(wait,[0xb500,null,null,null,0x2001,0xbc02,0x4708])||
            rival.frontier!==cursor+1||rival.direct?.offset!==parent||rival.direct.cursor!==cursor||rival.direct.source!==source||
            rival.directText?.source!==source||rival.directText.width!==bytes.length||rival.directText.end!==source+bytes.length||
            rival.directText.placeholders?.join()!=="6,2"||size.names.map(x=>x.id).join()!=="6,2"||
            alternatives?.length!==3||new Set(alternatives.map(x=>x.species)).size!==3||
            !producer||producer.base!==base||producer.end!==end||producer.cursor!==parent||
            producer.destination!==buffer||producer.delta!==2*h(p+2)-0x7000||
            producer.slot!==slots.value||producer.slotSite!==prod+32||producer.glyphSite!==copy+12||
            producer.copyReturn!==((prod+48)|1)||producer.runnerReturn!==((runner+110)|1)||
            producer.save!==proof.save1||!ram(producer.mode,1)||producer.rows?.length!==3||
            new Set(producer.rows.map(x=>x.id)).size!==3||!producer.rows.every(q=>
                alternatives.some(a=>a.species===q.id)&&q.source===table.value+11*q.id&&
                Array.isArray(q.bytes)&&q.bytes.length>=2&&q.bytes.length<=11&&q.bytes.at(-1)===255&&
                fit(q.source,q.bytes.length)&&q.bytes.every((x,i)=>b(q.source+i)===x&&(i===q.bytes.length-1||x<=246))))return null;
        const defaults=[proof.defaultMale,proof.defaultOther];
        if(defaults.some(q=>isProtected(q.source,q.bytes.length)!==false||
            [...spans,[source,bytes.length]].some(([a,n])=>span(q.source,q.bytes.length,a,n))))return null;
        mixed={species:{save:producer.save,mode:producer.mode,delta:producer.delta,rows:producer.rows.map(({id,bytes})=>({id,bytes:[...bytes]}))}};
    }else if(size.names.some(x=>x.id!==1&&x.id!==2))return null;
    return {source,bytes,base,end,busy,links:[...links],proof,size,cursor,ret,direct:!!direct,ctx:row.ctx,buffered:{buffer,maxName:10},
        ...(mixed?{mixedRival:mixed}:{})};
}

function emitBuffered(p,name,owner){
    if(typeof name!=="string"||!/^[A-Za-z_][A-Za-z_0-9]*$/.test(name))return null;
    const {source,bytes,base,end,busy,links,proof,size,cursor,ret,direct,ctx,buffered}=p;
    if(direct&&(!Number.isInteger(ctx)||(ctx&3)||!ram(ctx,104)))return null;
    const scope=Number.isInteger(owner?.plan)&&owner.plan>=0&&Number.isInteger(owner?.index)&&owner.index>=0?
        `if(!NativeScriptRecords.ownerMatches${owner.plan}(g,${owner.index}))return false;`:"";
    const ht=hex, fn=name, player=size.names.some(x=>x.id===1), [a,b]=proof.copySites;
    const lines=[
        `private static boolean ${fn}Ram(int a,int n){return (a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);}`,
        `private static boolean ${fn}Name(Game g,int sp,int p,int max,boolean nonEmpty){if(!${fn}Ram(p,max+1))return false;`,
        "for(int i=0;i<=max;i++){int at=p+i,d=(at&~3)-sp;if(!g.copyStackWordAvailable(d))return false;",
        "int v=(g.copyStackWord(d)>>>((at&3)*8))&255;if(v==255)return !nonEmpty||i>0;if(v>246)return false;}return false;}",
        `static boolean ${fn}Permit(Game g,int p,int site){int sp=g.R[13];`,
        `if((site!=${ht(a)}&&site!=${ht(b)})||p!=g.R[5]||p<${ht(source)}||p>=${ht(source+bytes.length)}||(sp&3)!=0||!${fn}Ram(sp,32))return false;`,
        "int c=g.copyStackWord(16);",
        `if(c!=g.copyStackWord(24)||(c&3)!=0||!${fn}Ram(c,104))return false;`,
        "int o=c-sp,active=g.copyStackWord(o),depth=active&255;",
        `if(g.copyStackWord(o+8)!=${ht(cursor)}||g.copyStackWord(o+92)!=${ht(base)}||g.copyStackWord(o+96)!=${ht(end)}||`,
        `    g.copyStackWord(0)!=${ht(busy)}||g.copyStackWord(8)!=${ht(links[0])}||g.copyStackWord(12)!=${ht(links[1])}||g.copyStackWord(20)!=${ht(links[2])}||g.copyStackWord(28)!=${ht(links[3])})return false;`,
        direct?`if((active&65535)!=256||c!=${ht(ctx)})return false;`:
            `if(depth<1||depth>19||(active&0xff00)!=0x100||g.copyStackWord(o+8+4*depth)!=${ht(ret)}||g.copyStackWord(o+100)!=${ht(source)})return false;`,
        scope,
        `if(g.R[4]<${ht(proof.dest)}||g.R[4]>=${ht(proof.dest+size.maxOutput)})return false;`,
        `if(p!=${ht(source)}){String s="${encode(bytes)}";int j=(p-${ht(source)})<<1,v=(Character.digit(s.charAt(j),16)<<4)|Character.digit(s.charAt(j+1),16);return g.readProvedCartByte(p,v)==v;}`,
        `if(site!=${ht(a)}||g.R[14]!=${ht(links[0])}||g.R[4]!=${ht(proof.dest)}||!${fn}Name(g,sp,${ht(buffered.buffer)},10,true))return false;`,
        ...(player?[`int off=${ht(proof.save2)}-sp;if(!g.copyStackWordAvailable(off))return false;int n=g.copyStackWord(off);if(!${fn}Ram(n,8)||(n<${ht(proof.dest+size.maxOutput)}&&n+8>${ht(proof.dest)})||!${fn}Name(g,sp,n,7,false))return false;`]:[]),
        `String data="${encode(bytes)}";for(int i=0;i<data.length();i+=2){int v=(Character.digit(data.charAt(i),16)<<4)|Character.digit(data.charAt(i+1),16);if(g.readProvedCartByte(p+(i>>>1),v)!=v)return false;}return true;}`,
        `static int ${fn}ReadDefault(Game g,int p,int site){return -1;}`];
    return lines;
}

function emitMixedRival(p,name,owner){
    if(typeof name!=="string"||!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))return null;
    const deny=[`static boolean ${name}Permit(Game g,int p,int site){return false;}`,
        `static int ${name}ReadDefault(Game g,int p,int site){return -1;}`];
    const q=p.proof,{source,bytes,base,end,busy,links,size,cursor,ctx,buffered}=p,
        names=p.mixedRival.species,{defaultMale:d0,defaultOther:d1}=q, [a,b]=q.copySites,
        after=size.names.find(x=>x.id===6)?.continuation, last=q.dest+size.maxOutput,
        h=hex,n=name,D=h(q.dest),DE=h(last),S=h(source),SE=h(source+bytes.length),buf=h(buffered.buffer);
    if(!p.direct||!Number.isInteger(ctx)||(ctx&3)||!ram(ctx,104)||!Number.isInteger(after)||
        !Number.isInteger(owner?.plan)||owner.plan<0||!Number.isInteger(owner?.index)||owner.index<0)return deny;
    return [
        `private static boolean ${n}Ram(int a,int n){return (a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);}`,
        `private static int ${n}Peek(Game g,int sp,int a){int w=(a&~3)-sp;return ${n}Ram(a,1)&&g.copyStackWordAvailable(w)?(g.copyStackWord(w)>>>((a&3)*8))&255:-1;}`,
        `private static int ${n}Ptr(Game g,int sp,int slot,int len){int d=slot-sp;if(!g.copyStackWordAvailable(d))return -1;int p=g.copyStackWord(d);return (p&3)==0&&${n}Ram(p,len)?p:-1;}`,
        `private static int ${n}Hex(String s,int i){return (Character.digit(s.charAt(i*2),16)<<4)|Character.digit(s.charAt(i*2+1),16);}`,
        `private static boolean ${n}Same(Game g,int p,String s){for(int i=0;i<(s.length()>>>1);i++){int v=${n}Hex(s,i);if(g.readProvedCartByte(p+i,v)!=v)return false;}return true;}`,
        `private static boolean ${n}Outer(Game g,int sp,int sh){int c=${h(ctx)},d=c-sp;`,
        `    return (sp&3)==0&&${n}Ram(sp,32+sh)&&g.copyStackWord(sh+16)==c&&g.copyStackWord(sh+24)==c&&`,
        `      (g.copyStackWord(d)&65535)==256&&g.copyStackWord(d+8)==${h(cursor)}&&g.copyStackWord(d+92)==${h(base)}&&g.copyStackWord(d+96)==${h(end)}&&`,
        `      g.copyStackWord(sh)==${h(busy)}&&g.copyStackWord(sh+8)==${h(links[0])}&&g.copyStackWord(sh+12)==${h(links[1])}&&`,
        `      g.copyStackWord(sh+20)==${h(links[2])}&&g.copyStackWord(sh+28)==${h(links[3])}&&NativeScriptRecords.ownerMatches${owner.plan}(g,${owner.index});}`,
        `private static boolean ${n}Input(Game g,int sp,int len,int name){return name>=0&&(name>=${DE}||name+len<=${D})&&(name>=${buf}+11||name+len<=${buf});}`,
        `private static boolean ${n}Buffered(Game g,int sp){`,
        `  int ptr=${n}Ptr(g,sp,${h(names.save)},${names.delta+2});if(ptr<0||${n}Peek(g,sp,${h(names.mode)})!=0)return false;`,
        `  int x=${n}Peek(g,sp,ptr+${names.delta}),y=${n}Peek(g,sp,ptr+${names.delta+1});if(x<0||y<0)return false;String s;`,
        "  switch(x|(y<<8)){",
        ...names.rows.map(r=>`  case ${r.id}:s="${encode(r.bytes)}";break;`),
        "  default:return false;}",
        `  for(int i=0;i<(s.length()>>>1);i++)if(${n}Peek(g,sp,${buf}+i)!=${n}Hex(s,i))return false;return true;}`,
        `private static int ${n}Rival(Game g,int sp){int p=${n}Ptr(g,sp,${h(q.save1)},${q.rivalOffset+8});if(p<0)return -1;p+=${q.rivalOffset};`,
        `  return ${n}Input(g,sp,8,p)?p:-1;}`,
        `private static int ${n}Gender(Game g,int sp){int p=${n}Ptr(g,sp,${h(q.save2)},9);return ${n}Input(g,sp,9,p)?${n}Peek(g,sp,p+${q.genderOffset}):-1;}`,
        `static boolean ${n}Permit(Game g,int p,int site){int sp=g.R[13];`,
        `  if((site!=${h(a)}&&site!=${h(b)})||p!=g.R[5]||p<${S}||p>=${SE}||g.R[4]<${D}||g.R[4]>=${DE}||!${n}Outer(g,sp,0))return false;`,
        `  if(p!=${S}){int v=${n}Hex("${encode(bytes)}",p-${S});return g.readProvedCartByte(p,v)==v;}`,
        `  if(site!=${h(a)}||g.R[14]!=${h(links[0])}||g.R[4]!=${D}||!${n}Buffered(g,sp))return false;`,
        `  int r=${n}Rival(g,sp);if(r<0)return false;int first=${n}Peek(g,sp,r);`,
        `  if(first==255){int gender=${n}Gender(g,sp);if(gender<0)return false;`,
        `    if(gender==0?!${n}Same(g,${h(d0.source)},"${encode(d0.bytes)}"):!${n}Same(g,${h(d1.source)},"${encode(d1.bytes)}"))return false;`,
        `  }else{boolean eos=false;for(int i=0;i<8;i++){int v=${n}Peek(g,sp,r+i);if(v==255){eos=true;break;}if(v<0||v>246)return false;}if(!eos)return false;}`,
        `  return ${n}Same(g,${S},"${encode(bytes)}");}`,
        `static int ${n}ReadDefault(Game g,int p,int site){int sp=g.R[13];`,
        `  if(site!=${h(a)}||!((p>=${h(d0.source)}&&p<${h(d0.source+d0.bytes.length)})||(p>=${h(d1.source)}&&p<${h(d1.source+d1.bytes.length)}))||`,
        `    g.R[5]!=p||g.R[14]!=${h(q.nestedLR)}||g.copyStackWord(8)!=${h(q.nestedLR)}||!${n}Outer(g,sp,12)||`,
        `    g.copyStackWord(4)!=${h(source+after)}||!${n}Buffered(g,sp))return -1;`,
        `  int out=g.copyStackWord(0),r=${n}Rival(g,sp);if(out<${D}||out>=${DE}||r<0||${n}Peek(g,sp,r)!=255)return -1;`,
        `  int gender=${n}Gender(g,sp);if(gender<0)return -1;int start=gender==0?${h(d0.source)}:${h(d1.source)};`,
        `  String s=gender==0?"${encode(d0.bytes)}":"${encode(d1.bytes)}";int i=p-start;`,
        `  if(i<0||i>=(s.length()>>>1)||g.R[4]!=out+i||out+i>=${DE}||!${n}Same(g,start,s))return -1;`,
        `  return g.readProvedCartByte(p,${n}Hex(s,i));}`
    ];
}

// Packed four-bit classes read by the text setup path from a live actor's
// native field. Qualify only an independently admitted FD02 renderer with
// the original printer, helper and both nested calls. A compact caller
// supplies its separately proved field VM context (not the special VM).
function preparePackedTextOption(rom,row,isProtected,fieldContext,dialogue){
    const t=row?.transport,intro=dialogue?.intro,rival=dialogue!==undefined,records=intro?.records;
    if(rival&&(
        dialogue?.kind!=="starter-rival-dialogue"||dialogue.approach?.kind!=="starter-rival-approach"||
        dialogue.offset!==dialogue.approach.frontier||dialogue.reward!==dialogue.approach.reward||
        row?.kind!=="compact"||row.direct||!row.extended||
        !t||t.direct!==undefined||t.buffered||t.size?.names?.map(n=>n.id).join()!=="6"||
        !["base","end","runner"].every(k=>row[k]===dialogue[k]&&fieldContext?.[k]===row[k])||
        !["parent","child","source","cart","childCursor","continuation"].every(k=>row[k]===intro?.[k])||
        t.source!==row.source||t.bytes!==row.bytes||t.childCursor!==row.childCursor||
        t.continuation!==row.continuation||t.base!==row.base||t.end!==row.end||
        t.links?.join()!==row.links?.join()||
        dialogue.introText?.source!==row.source||dialogue.introText?.width!==row.bytes.length||
        dialogue.introText?.placeholders?.join()!=="6"||intro.parent!==dialogue.offset+2||
        intro.continuation!==dialogue.remove?.offset||records?.length!==6||
        records[0]!==dialogue.records?.[1]||records[1]!==dialogue.records?.[2]||
        records[2]?.kind!=="message"||records[2].offset!==row.child||
        records[2].target!==(row.handler|1)||records[2].operands?.join()!=="0"))return null;
    const q=rival?{...t,direct:false,cursor:t.childCursor,ret:t.continuation}:t,links=row?.links,body=links?.[0]-11,direct=q?.direct===true,
        compact=q?.direct===false&&row?.kind==="compact"&&!row.direct&&q.cursor===row.childCursor&&
            q.cursor===row.child+5&&q.ret===row.continuation&&q.ret===row.parent+8,
        ctx=direct?q.ctx:rival?fieldContext?.ctx:fieldContext;
    if((!rival&&!q?.buffered)||(direct?row.direct!==true:!compact)||q.source!==row.source||
        !Array.isArray(links)||links.length!==4||typeof isProtected!=="function"||
        !Number.isInteger(ctx)||!ram(ctx,124)||(ctx&3))return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,v)=>!(p&1)&&fit(p,2*v.length)&&v.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);return fit(at,4)?{at,v:w(at)}:null;
    };
    const printer=links[1]-19,message=links[2]-19,runner=links[3]-111,
        helper=bl(body+12),caller=bl(helper+28),entry=bl(caller+64),
        mode=lit(helper+10,3),savedOption=lit(caller+2,0),actorSlot=lit(caller+10,1),
        actorArena=lit(caller+32,2),bank=lit(entry+18,0);
    if(row.handler!==message||row.runner!==runner||!eq(body,[0xb500,0x1c01])||!eq(body+10,[0x2001])||
        !eq(body+20,[0xbc01,0x4700])||bl(printer+14)!==body||bl(message+14)!==printer||
        !eq(printer,[0xb510,0x1c01])||!eq(message,[0xb510,0x1c04])||
        !eq(helper,[0xb530,0xb084,0x0600,0x0e00,0x2500])||
        !eq(helper+12,[0x2401,0x4020,0x781a,0x2102,0x4249,0x4011,0x4301,0x7019])||
        !eq(helper+32,[0x0600,0x0e00,0x2800,0xd115])||
        !mode||!ram(mode.v,1)||!savedOption||!ram(savedOption.v,2)||(savedOption.v&1)||
        !actorSlot||!ram(actorSlot.v,1)||!actorArena||!ram(actorArena.v,576)||(actorArena.v&3)||
        !eq(caller,[0xb500])||!eq(caller+4,[0x8800,0x28ff,0xd11c])||
        !eq(caller+12,[0x7808,0x2800,0xd106,0x2003,0xe018])||
        !eq(caller+34,[0x7809,0x00c8,0x1840,0x0080,0x1880,0x7940,0x28ef,0xd906,0x3010,0x0600,0x0e00])||
        !fit(bl(caller+56),2)||!eq(caller+60,[0x0600,0x0e00])||
        !eq(caller+68,[0x0600,0x0e00,0xbc02,0x4708])||
        !eq(entry,[0xb500,0x0400,0x0c01,0x0c42,0x2001,0x4001,0x0089,0x2a4b,0xd808])||
        !eq(entry+20,[0x1810,0x7800,0x4108,0x210f,0x4008,0xe002])||
        !eq(entry+36,[0x2003,0xbc02,0x4708])||!bank||!fit(bank.v,76)||
        isProtected(bank.v,76)!==false)return null;
    const spans=[[row.source,row.bytes.length],[row.parent,direct?5:8],[row.base,row.end-row.base],
        ...(compact?[[row.child,10],[row.cart,4]]:[]),
        [body,24],[printer,40],[message,26],[runner,120],[helper,40],[caller,80],[entry,42],
        ...[mode,savedOption,actorSlot,actorArena,bank].map(x=>[x.at,4])];
    if(spans.some(([p,n])=>span(bank.v,76,p,n)))return null;
    const bytes=[];
    for(let i=0;i<76;i++){
        const v=b(bank.v+i);
        if((v&15)>3||(v>>>4)>3)return null;
        bytes.push(v);
    }
    return {name:"packedTextOption"+row.parent.toString(16),site:entry+22,bank:bank.v,bytes,ctx,cursor:q.cursor,direct,rival,ret:q.ret,source:row.source,
        base:q.base,end:q.end,mode:mode.v,savedOption:savedOption.v,actorSlot:actorSlot.v,actorArena:actorArena.v,
        links:[(caller+68)|1,(helper+32)|1,(body+16)|1,links[1],links[2],links[3]]};
}
function emitPackedTextOption(p,owner){
    if(!p||!Number.isInteger(owner?.plan)||owner.plan<0||!Number.isInteger(owner?.index)||owner.index<0)return [];
    const [a,b,c,d,e,f]=p.links.map(hex);
    return [`static int ${p.name}(Game g,int p){int[] r=g.R;int sp=r[13],idx=r[2],d=${hex(p.ctx)}-sp;`,
        `if(idx<0||idx>75||p!=${hex(p.bank)}+idx||r[0]!=p||r[14]!=${a}||r[3]!=${hex(p.mode)}||r[4]!=1||`,
        "   (sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-56||sp>=0x03000000&&sp<=0x03008000-56))return -1;",
        `if(g.copyStackWord(0)!=${a}||g.copyStackWord(4)!=${b}||g.copyStackWord(32)!=${c}||g.copyStackWord(36)!=${d}||`,
        `   g.copyStackWord(40)!=${hex(p.ctx)}||g.copyStackWord(44)!=${e}||g.copyStackWord(48)!=${hex(p.ctx)}||g.copyStackWord(52)!=${f})return -1;`,
        ...(p.direct?["if((g.copyStackWord(d)&65535)!=256)return -1;"]:[
            "int active=g.copyStackWord(d),depth=active&255;",
            `if(${p.rival?"depth!=1":"depth<1||depth>19"}||(active&0xff00)!=0x100||g.copyStackWord(d+8+4*depth)!=${hex(p.ret)}||`,
            `   g.copyStackWord(d+100)!=${hex(p.source)})return -1;`]),
        `if(g.copyStackWord(d+8)!=${hex(p.cursor)}||`,
        `   g.copyStackWord(d+92)!=${hex(p.base)}||g.copyStackWord(d+96)!=${hex(p.end)}||`,
        `   !NativeScriptRecords.ownerMatches${owner.plan}(g,${owner.index})||(g.rb(${hex(p.mode)})&1)==0||g.rh(${hex(p.savedOption)})!=255)return -1;`,
        `int actor=g.rb(${hex(p.actorSlot)});if(actor<0||actor>=16)return -1;int val=g.rb(${hex(p.actorArena)}+36*actor+5);`,
        "if((val>>>1)!=idx||r[1]!=(val&1)*4)return -1;",
        `String s="${encode(p.bytes)}";int k=idx<<1;return g.readProvedCartByte(p,(Character.digit(s.charAt(k),16)<<4)|Character.digit(s.charAt(k+1),16));}`];
}
module.exports.preparePackedTextOption=preparePackedTextOption;
module.exports.emitPackedTextOption=emitPackedTextOption;
