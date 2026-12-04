"use strict";
const R=0x08000000,H=n=>"0x"+(n>>>0).toString(16),find=require("./halfword-candidates");
function prepare(rom,world,fence=()=>false){
    if(world?.plans?.length!==1||!(world.sites instanceof Map)||typeof fence!=="function")return null;
    const plan=world.plans[0];
    if(!Array.isArray(plan.records)||!Array.isArray(plan.groups)||plan.groups.length>128||plan.records.length>8192||
        ![plan.events,plan.objectRows,plan.warps,plan.coordinates,plan.backgrounds].every(x=>x instanceof Map))return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        w=p=>rom.readUInt32LE(p-R),h=p=>rom.readUInt16LE(p-R),
        eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>x===null||h(p+2*i)===x),
        call=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,r)=>{
            if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
            const a=((p+4)&~3)+4*(h(p)&255);
            return fit(a,4)?{a,v:w(a)}:null;
        },ew=(a,n)=>a>=0x02000000&&a<=0x02040000-n&&!(a&3),
        pair=(a,b)=>(a&65535)|(b<<16);
    const owners=new Map(),getters=[];
    for(const [p,code] of world.sites)
        if(code==="R[0]=NativeWorldLayout.group0(g,R[0]);"&&lit(p-6,2)?.v===plan.base&&
            eq(p-10,[0x0400,0x0409,null,0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770]))getters.push(p-10);
    if(getters.length!==1)return null;
    for(const off of find(rom,0xffff,0xc14c,0xc0+34,rom.length-14)){
        const p=R+off-34,header=lit(p+2,4),save=lit(p+4,5);
        if(!header||!ew(header.v,28)||!save||save.v<0x03000000||save.v>0x03007ffc||(save.v&3)||
            call(p+26)!==getters[0]||!eq(p,[0xb570,null,null,0x6829,0x2004,0x5608,0x0400,0x0c00,0x7949,
                0x0609,0x1609,0x0409,0x0c09])||!eq(p+30,[0x1c21,0xc84c,0xc14c,0xc84c,0xc14c,0x6800,0x6008])||
            !eq(p+44,[0x6829,0x8a60,0x8648]))continue;
        owners.set(header.v,save.v);
    }

    const roots=[];
    for(const off of find(rom,0xffff,0x6910,0xc0+20,rom.length-17)){
        const f=R+off-20,header=lit(f+2,0),save=lit(f+6,0);
        if(!header||!save||owners.get(header.v)!==save.v||
            !eq(f,[0xb500,null,0x6841,null,0x6800,0x684a,0x238e,0x011b,0x18c1,0x233f,0x6910,0x6108,
                0x3218,0x3118,0x3b01,0x2b00,0xdaf8,0xbc01,0x4700]))continue;
        for(const o of find(rom,0xffff,0x2003,0xc0+12,rom.length-40)){
            const p=R+o-12;
            if(call(p+24)!==f||!eq(p,[0xb500,null,null,null,null,null,0x2003,0x7008])||
                ![2,6,16,20,28,32,36,40,44].every(x=>fit(call(p+x),2))||
                !eq(p+48,[null,0x2001,0x7008])||!fit(call(p+54),2)||
                !eq(p+58,[0x2801,0xd110])||!fit(call(p+62),2)||
                !eq(p+74,[null,null,null,0xe00b])||!eq(p+106,[0xbc01,0x4700]))continue;
            roots.push({site:R+off,link:(p+28)|1,header:header.v,save:save.v});
        }
    }
    if(roots.length!==1)return null;

    // Reconstruct only lanes whose complete original record has a typed
    // world receipt. Mixed incidental words are real writes, not script
    // roots. Aliased distinct owners disqualify a lane even if bytes agree.
    const lanes=new Map(),conflicted=new Set(),forms=["object","warp","coord","bg"];
    const sizes=[24,8,16,12],tables=[plan.objectRows,plan.warps,plan.coordinates,plan.backgrounds];
    const add=(p,words,role)=>{
        if((p&3)||!fit(p,4*words.length)||words.some(v=>!Number.isInteger(v)))return;
        words.forEach((v,j)=>{
            const a=p+4*j,x=lanes.get(a),key=role+"/"+p;
            if(w(a)!==(v>>>0)||x&&x.key!==key){conflicted.add(a);return;}
            lanes.set(a,{key,v:v>>>0});
        });
    };
    for(const [p,{counts,pointers}] of plan.events){
        if(counts?.length!==4||pointers?.length!==4||counts.some(c=>!Number.isInteger(c)||c<0||c>128))continue;
        add(p,[counts.reduce((n,x,j)=>n|x<<(j*8),0),...pointers],"event");
        for(let i=0;i<4;i++)for(let j=0;j<counts[i];j++){
            const a=pointers[i]+j*sizes[i],row=tables[i].get(a);
            // Missing/partial object rows do not grant guessed ownership.
            if(!row){for(let k=0;k<sizes[i];k+=4)conflicted.add(a+k);continue;}
            const values=i?row:[row.localId|(row.graphicsId<<8),pair(row.x,row.y),
                row.elevation|(row.movement<<8)|(row.rangeX<<16)|(row.rangeY<<20),
                pair(row.trainer,row.trainerRange),row.script,row.flag];
            if(!Array.isArray(values)||values.length*4!==sizes[i])continue;
            add(a,values,forms[i]);
        }
    }
    const rows=[],values=new Map();
    for(const [g,start] of plan.groups.entries()){
        const end=plan.groups[g+1]??plan.records.length;
        if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>plan.records.length||end<start||end-start>128)return null;
        for(let n=0;n<end-start;n++){
            const header=plan.headerBegin+28*(start+n),rec=plan.records[start+n],map=plan.events.get(rec?.[1]);
            if(!rec||!map||!map.counts[0]||map.counts[0]>64||
                !fit(header,28)||w(header)!==rec[0]||w(header+4)!==rec[1])continue;
            const origin=map.pointers[0],reads=Array.from({length:64},(_,j)=>origin+16+24*j);
            if(reads.some(a=>!lanes.has(a)||conflicted.has(a)||fence(a,4)!==false))continue;
            rows.push([g*256+n,rec[0],rec[1],origin]);
            for(const a of reads)values.set(a,lanes.get(a).v);
        }
    }
    if(!rows.length||values.size>32768)return null;
    return {...roots[0],rows,values:[...values].sort((a,b)=>a[0]-b[0])};
}
function source(q){
    if(!q?.rows?.length||!q?.values?.length)return null;
    const out=[];
    for(const [prefix,data] of [["MAP",q.rows],["LANE",q.values]]){
        const methods=[];
        for(let i=0;i<data.length;i+=96){
            const m=prefix.toLowerCase()+i,values=data.slice(i,i+96).flat().map(H);
            methods.push(m+"()");
            out.push("private static int[] "+m+"(){return new int[]{"+values.join(",")+"};}");
        }
        out.push("private static final int[][] "+prefix+"={"+methods.join(",")+"};");
    }
    return out.concat([
        "private static int word(Game g,int sp,int a){int n=a-sp;return g.copyStackWordAvailable(n)?g.copyStackWord(n):-1;}",
        "private static int entry(int[][] rows,int key,int width,int len){int lo=0,hi=len;while(lo<hi){",
        "int m=(lo+hi)>>>1,x=rows[m/96][width*(m%96)];if(x<key)lo=m+1;else if(x>key)hi=m;else return m;}return -1;}",
        "static boolean mapIsRestored(Game g){int sp=g.R[13],save=word(g,sp,"+H(q.save)+");",
        "if(save<0x02000000||save>0x02040000-0xee0||(save&3)!=0)return false;",
        "int loc=word(g,sp,save+4),key=((loc&255)<<8)|((loc>>>8)&255),j=entry(MAP,key,4,"+q.rows.length+");",
        "if(j<0)return false;int[] m=MAP[j/96];int k=4*(j%96);",
        "return word(g,sp,"+H(q.header)+")==m[k+1]&&word(g,sp,"+H(q.header+4)+")==m[k+2];}",
        "static long load(Game g){int[] r=g.R;int sp=r[13],i=63-r[3],save=word(g,sp,"+H(q.save)+");",
        "if((sp&3)!=0||r[14]!="+H(q.link)+"||word(g,sp,sp)!="+H(q.link)+"||i<0||i>63||",
        "save<0x02000000||save>0x02040000-0xee0||(save&3)!=0||(i==0&&r[0]!=save)||",
        "r[1]!=save+0x8e0+24*i)return -1L;",
        "int loc=word(g,sp,save+4),key=((loc&255)<<8)|((loc>>>8)&255),j=entry(MAP,key,4,"+q.rows.length+");",
        "if(j<0)return -1L;int[] map=MAP[j/96];int k=4*(j%96);",
        "if(word(g,sp,"+H(q.header)+")!=map[k+1]||word(g,sp,"+H(q.header+4)+")!=map[k+2]||r[2]!=map[k+3]+24*i)return -1L;",
        "int a=r[2]+16,m=entry(LANE,a,2,"+q.values.length+");if(m<0)return -1L;",
        "return Integer.toUnsignedLong(g.readProvedCartWord(a,LANE[m/96][2*(m%96)+1]));}",
    ]).join("\n");
}
module.exports={prepare,source};
