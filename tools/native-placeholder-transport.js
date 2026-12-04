"use strict";
const budget=require("./native-placeholder-budget"),ROM=0x08000000;
const hex=x=>"0x"+(x>>>0).toString(16),span=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);
const encode=bytes=>bytes.map(x=>x.toString(16).padStart(2,"0")).join("");

// Consume a candidate whose complete compact MESSAGE ownership is
// independently validated by the text/record pipeline. This supplier
// rebinds native transport and never selects or approves a script row.
function prepare(rom,row,isProtected){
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
function emit(p,name){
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
