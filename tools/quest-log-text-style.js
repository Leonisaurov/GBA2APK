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
function source(q){
    if(q?.kind!=="quest-log-text-style")return null;
    const cell=H(q.callbackCell),holder=H(q.holder);
    return [
        "private static boolean word(Game g,int off,int v){return g.copyStackWordAvailable(off)&&g.copyStackWord(off)==v;}",
        "private static final int[][] ROW={"+q.rows.map(r=>"{"+r.map(H).join(",")+"}").join(",")+"};",
        "private static final int[] STYLE={"+q.values.join(",")+"};",
        "static int read(Game g,int lane){int[] r=g.R;int sp=r[13];",
        "if(lane<0||lane>2||r[6]!="+H(q.src)+"||r[14]!="+H(q.link)+"||(sp&3)!=0||"+
            "!(sp>=0x02000000&&sp<=0x02040000-116||sp>=0x03000000&&sp<=0x03008000-116))return -1;",
        "if(!(word(g,32,"+holder+")&&word(g,36,"+H(q.link)+")&&word(g,40,1)&&word(g,44,2)&&"+
            "word(g,48,"+H(q.src)+")&&word(g,52,0)&&word(g,"+cell+"-sp,"+H(q.callback)+")&&"+
            q.stack.map(([o,v])=>"word(g,"+o+","+H(v)+")").join("&&")+"))return -1;",
        "int seen=0;",
        "for(int j=0;j<3;j++){int cell="+holder+"+j,at=(cell&~3)-sp;if(!g.copyStackWordAvailable(at))return -1;",
        "int id=(g.copyStackWord(at)>>>((cell&3)*8))&255;",
        "if(id>=32||(seen&(1<<id))!=0)return -1;seen|=1<<id;",
        "if(j==0&&(!g.copyStackWordAvailable(4)||(g.copyStackWord(4)&255)!=id))return -1;",
        "int row="+H(q.arena)+"+id*12-sp;",
        "if(!word(g,row,ROW[j][0])||!word(g,row+4,ROW[j][1]))return -1;}",
        "return g.readProvedCartByte("+H(q.src)+"+lane,STYLE[lane]);}"].join("\n");
}
module.exports={prepare,source};
