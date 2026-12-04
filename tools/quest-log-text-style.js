"use strict";
const R=0x08000000,H=n=>"0x"+(n>>>0).toString(16);
const setupTail=[0x7830,0x2101,0x9100,0x2102,0x9101,null,0x9102,0x2100,0x9103,0x9504,
    0x2102,0x2202,0x2302,null,null,0x7830,null,null,0x7870];
const body=[0xb570,0x464e,0x4645,0xb460,0xb084,0x1c0d,0x990a,0x4688,0x990b,0x4689,0x9e0c,
    0x990d,0x9c0e,0x9400,0x466c,0x7120,0x4668,0x7145,0x7182,0x71c3,0x466a,0x7980,0x7210,
    0x4668,0x79c0,0x7250,0x4668,0x4642,0x7282,0x464a,0x72c2,0x7b23,0x2210,0x4252,
    0x1c10,0x4018,0x7320,0x466b,0x7870,0x0100,0x250f,0x7318,0x7833,0x1c28,0x4018,0x7b63,
    0x401a,0x4302,0x7362,0x466b,0x78b0,0x0100,0x402a,0x4302,0x735a,0x0609,0x0e09,0x4668,
    0x2200,null,null,0xb004,0xbc18,0x4698,0x46a1,0xbc70,0xbc01,0x4700];
function prepare(rom,{windows,colors}={},isProtected=()=>false){
    if(windows?.kind!=="quest-log-window-rows"||windows.rows?.length!==3||
        windows.sites?.length!==9||!Array.isArray(windows.stack)||windows.stack.length!==8)return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),
        eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>x===null||h(p+2*i)===x),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,reg)=>{
            if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|(reg<<8)))return null;
            const a=((p+4)&~3)+4*(h(p)&255);
            return fit(a,4)?{a,v:w(a)}:null;
        };
    const start=windows.setup+0x62,call=start+26,target=bl(call),color=lit(start+10,1),
        holder=lit(windows.setup+22,6),arena=lit(windows.adder+16,1),printer=bl(target+0x76);
    if(!eq(start,setupTail)||!eq(target,body)||!fit(bl(start+32),2)||!fit(printer,2)||
        !holder||holder.v<0x02000000||holder.v>0x0203fffc||
        !arena||(arena.v&3)||arena.v<0x02000000||arena.v>0x02040000-384||
        !color||!fit(color.v,3)||colors?.has(color.v)||
        isProtected(color.v,3)!==false)return null;
    const src=color.v,over=(p,n)=>src<p+n&&p<src+3;
    if([[windows.first,24],[windows.setup,0x9a],[target,body.length*2],
        [printer,2],[color.a,4],[holder.a,4],[arena.a,4]].some(([p,n])=>over(p,n)))return null;
    const values=[0,1,2].map(i=>rom.readUInt8(src-R+i));
    if(values.some(v=>v>15))return null;
    return {kind:"quest-log-text-style",target,src,values,holder:holder.v,arena:arena.v,link:(call+4)|1,
        rows:windows.rows.map(r=>[r.lo,r.hi]),stack:windows.stack.map(([o,v])=>[o+40,v]),
        callbackCell:windows.callbackCell,callback:windows.callback,sites:[[0x4c,0,1],[0x54,3,0],[0x64,0,2]]
            .map(([off,rd,lane])=>({site:target+off,rd,lane}))};
}
// The later message uses the same original three color bytes but a
// distinct original owner, window ID, and argument frame. The proved
// class-3 variant has no line breaks, so only index zero is admitted.
function prepareLater(rom,{initial,action,render,backdrop}={},fence=()=>false){
    if(initial?.kind!=="quest-log-text-style"||action?.kind!=="quest-log-action-callback"||
        !render||!backdrop||!Array.isArray(render.glyphs)||!render.glyphs.length||
        render.glyphs.length>56||render.glyphs.some(c=>!Number.isInteger(c)||c<0||c>246)||
        initial.holder!==backdrop.holder||initial.arena!==backdrop.arena||
        !Array.isArray(backdrop.advanceReturns)||backdrop.advanceReturns.length!==2)return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),
        eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>x===null||h(p+2*i)===x),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,r)=>{
            if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
            const a=((p+4)&~3)+4*(h(p)&255);
            return fit(a,4)?{a,v:w(a)}:null;
        },ov=(a,n,b,m)=>a<b+m&&b<a+n;
    const print=(backdrop.buildReturn&~1)-62,build=bl(print+58),
        adv=(backdrop.printReturn&~1)-64,call=print+92,index=lit(print+64,1),style=lit(print+78,1),out=lit(print+84,1);
    if(!index||index.v!==backdrop.src+96||!fit(index.v,1)||fence(index.v,1)!==false||
        style?.v!==initial.src||out?.v!==render.output||lit(print+8,2)?.v!==render.output||
        lit(print+12,5)?.v!==initial.holder||bl(adv+60)!==print||bl(build+82)!==backdrop.site||
        bl(call)!==initial.target||!eq(initial.target,body)||
        !eq(print,[0xb530,0xb085,0x2400,0x2100,null,0x7810,null,0x28ff,0xd00f,0x1888,0x7800,0x28fe,0xd102,
            0x1c60,0x0600,0x0e04,0x1c48,0x0400,0x0c01,0x29ff,0xd803,0x1888,0x7800,0x28ff,0xd1ef])||
        !eq(print+62,[0x78a8,null,0x1861,0x780b,0x2101,0x9100,0x2200,0x9201,null,0x9102,0x9203,null,0x9104,
            0x2102,0x2202,null,null,0x2000])||
        [[print,116],[build,144],[adv,74],[index.a,4],[style.a,4],[out.a,4],[initial.src,3],[initial.target,136]]
            .some(([p,n])=>ov(index.v,1,p,n)))return null;
    const value=rom.readUInt8(index.v-R);
    if(value>32)return null;
    return {site:print+68,index:index.v,value,link:(call+4)|1,output:render.output,save2:render.save2,
        glyphs:render.glyphs,printReturn:backdrop.printReturn,advanceReturns:backdrop.advanceReturns,
        outer:action.outer,invoke:action.invoke,cell:action.cell,callback:action.callback};
}
function laterSource(q,later){
    return [
        "private static int byteAt(Game g,int sp,int a){int d=(a&~3)-sp;return g.copyStackWordAvailable(d)?(g.copyStackWord(d)>>>((a&3)*8))&255:-1;}",
        "private static final int[] LATER_GLYPHS={"+later.glyphs.join(",")+"};",
        "private static int laterOwner(Game g,int sp,int shift){",
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-100||sp>=0x03000000&&sp<=0x03008000-100)||",
        "!word(g,28+shift,"+H(later.printReturn)+")||",
        "(!word(g,36+shift,"+H(later.advanceReturns[0])+")&&!word(g,36+shift,"+H(later.advanceReturns[1])+"))||",
        "!word(g,48+shift,"+H(later.outer)+")||!word(g,56+shift,"+H(later.invoke)+")||",
        "!word(g,"+H(later.cell)+"-sp,"+H(later.callback)+"))return -1;",
        "int id=byteAt(g,sp,"+H(q.holder)+"+2);if(id<0||id>31)return -1;",
        "int row="+H(q.arena)+"+12*id-sp;",
        "if(!word(g,row,ROW[2][0])||!word(g,row+4,ROW[2][1]))return -1;",
        "int cell="+H(later.save2)+"-sp;if(!g.copyStackWordAvailable(cell))return -1;",
        "int name=g.copyStackWord(cell);if(name<0x02000000||name>0x02040000-8||(name&3)!=0)return -1;",
        "int len=-1;for(int i=0;i<8;i++){int c=byteAt(g,sp,name+i);if(c==255){len=i;break;}",
        "if(c<0||c>246||byteAt(g,sp,"+H(later.output)+"+i)!=c)return -1;}",
        "if(len<0)return -1;for(int i=0;i<LATER_GLYPHS.length;i++)if(byteAt(g,sp,"+H(later.output)+"+len+i)!=LATER_GLYPHS[i])return -1;",
        "return byteAt(g,sp,"+H(later.output)+"+len+LATER_GLYPHS.length)==255?id:-1;}",
        "static int laterIndex(Game g){int[] r=g.R;",
        "if(r[1]!="+H(later.index)+"||r[4]!=0||r[5]!="+H(q.holder)+")return -1;",
        "int id=laterOwner(g,r[13],0);if(id<0||r[0]!=id)return -1;",
        "return g.readProvedCartByte(r[1],"+later.value+");}",
        "static int laterStyle(Game g,int lane){int[] r=g.R;int sp=r[13];",
        "if(lane<0||lane>2||r[6]!="+H(q.src)+"||r[14]!="+H(later.link)+"||",
        "!word(g,36,"+H(later.link)+")||!word(g,40,1)||!word(g,44,0)||",
        "!word(g,48,"+H(q.src)+")||!word(g,52,0)||!word(g,56,"+H(later.output)+"))return -1;",
        "int id=laterOwner(g,sp,40);if(id<0||byteAt(g,sp,sp+4)!=id)return -1;",
        "return g.readProvedCartByte("+H(q.src)+"+lane,STYLE[lane]);}"
    ];
}
function source(q,later=null,restored=false){
    if(q?.kind!=="quest-log-text-style")return null;
    const cell=H(q.callbackCell),holder=H(q.holder);
    const out=[
        "private static boolean word(Game g,int off,int v){return g.copyStackWordAvailable(off)&&g.copyStackWord(off)==v;}",
        "private static final int[][] ROW={"+q.rows.map(r=>"{"+r.map(H).join(",")+"}").join(",")+"};",
        "private static final int[] STYLE={"+q.values.join(",")+"};",
        "static int read(Game g,int lane){int[] r=g.R;int sp=r[13];",
        "if(lane<0||lane>2||r[6]!="+H(q.src)+"||r[14]!="+H(q.link)+"||(sp&3)!=0||"+
            "!(sp>=0x02000000&&sp<=0x02040000-116||sp>=0x03000000&&sp<=0x03008000-116))return -1;",
        "if(!(word(g,32,"+holder+")&&word(g,36,"+H(q.link)+")&&word(g,40,1)&&word(g,44,2)&&"+
            "word(g,48,"+H(q.src)+")&&word(g,52,0)))return -1;",
        "if(!(word(g,"+cell+"-sp,"+H(q.callback)+")&&"+
            q.stack.map(([o,v])=>"word(g,"+o+","+H(v)+")").join("&&")+")"+
            (restored?"&&!NativeQuestLogWindows.restoreOwner(g,40)":"")+")return -1;",
        "int seen=0;",
        "for(int j=0;j<3;j++){int cell="+holder+"+j,at=(cell&~3)-sp;if(!g.copyStackWordAvailable(at))return -1;",
        "int id=(g.copyStackWord(at)>>>((cell&3)*8))&255;",
        "if(id>=32||(seen&(1<<id))!=0)return -1;seen|=1<<id;",
        "if(j==0&&(!g.copyStackWordAvailable(4)||(g.copyStackWord(4)&255)!=id))return -1;",
        "int row="+H(q.arena)+"+id*12-sp;",
        "if(!word(g,row,ROW[j][0])||!word(g,row+4,ROW[j][1]))return -1;}",
        "return g.readProvedCartByte("+H(q.src)+"+lane,STYLE[lane]);}"];
    if(later)out.push(...laterSource(q,later));
    return out.join("\n");
}
module.exports={prepare,prepareLater,source};
