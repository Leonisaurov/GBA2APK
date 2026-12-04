"use strict";
const sceneModule=require("./quest-log-scene-table"),R=0x08000000,H=n=>"0x"+(n>>>0).toString(16);
const over=(p,n,q,m)=>p<q+m&&q<p+n;
// Only the original recap draw consumers may share the first two
// dimension lanes. Derive both roles from the literal/load and dataflow.
function companion(rom,site,ptr,offset){
    if(offset!==3&&offset!==4)return null;
    const e=rom.length+R;
    const fit=(p,n)=>p>=R+0xc0&&p<=e-n;
    const h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const at=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const a=((p+4)&~3)+4*(h(p)&255);
        return fit(a,4)?{a,value:w(a)}:null;
    };
    const eq=(p,words)=>fit(p,words.length*2)&&words.every((v,i)=>v===null||h(p+i*2)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const width=offset===3,literal=at(site-2,width?2:4),holder=at(site-6,width?0:5),
        draw=bl(site+(width?18:28));
    const shape=width?[0x7800,null,0x78d1,0x00c9,0x9100,0x7911,0x00c9,0x9101,0x210f,0x2200,0x2300]:
        [0x7828,null,0x7923,0x00db,0x3b01,0x8879,0x1a5b,0x041b,0x0c1b,0x78e1,0x00c9,0x9100,0x2601,0x9601,0x2100,0x2200];
    if(literal?.value!==ptr||!holder||!eq(site-4,shape)||!fit(draw,2)||!fit(ptr,24)||
        [literal.a,holder.a].some(a=>over(ptr,24,a,4)))return null;
    return {site,ptr,offset,holder:holder.value,draw};
}
function prepare(rom,{entry,name,dispatch,genericPlans=[]}={},isProtected=()=>false,priorProtected=isProtected){
    if(!Array.isArray(genericPlans)||genericPlans.length>8||typeof isProtected!=="function"||
        typeof priorProtected!=="function"||dispatch?.kind!=="quest-log-scene-event-table")return null;
    const prior=sceneModule.prepare(rom,{entry,name},priorProtected);
    if(!prior||JSON.stringify(prior)!==JSON.stringify(dispatch))return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const bn=p=>fit(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const ram=(p,n)=>p>=0x02000000&&p<=0x02040000-n&&!(p&3);
    const phase=prior.receipt.targets[2]&~1,phaseExit=bn(phase+10),outer=bl(phaseExit),
        slot=lit(outer+2,4),thunk=bl(outer+10),cb=prior.wrapper+52,field=bl(cb+22),
        optional=bl(field+6),setup=bl(optional+14);
    if(!eq(phaseExit+4,[0x0600,0x2800,0xd001,0x2001,0xe000,0x2000,0xbc10,0xbc02,0x4708])||
        !slot||slot.v<0x03000000||slot.v>0x03007ffc||(slot.v&3)||
        !eq(outer,[0xb510,null,0x6820,0x2800,0xd010])||!eq(thunk,[0x4700])||
        !eq(cb,[0xb500,0x2004])||!eq(cb+8,[0x21f0,0x2220])||!eq(cb+16,[0x2002])||
        ![cb+4,cb+12,cb+18].every(x=>fit(bl(x),2))||!eq(cb+26,[null,0x2000,0x6010])||
        !eq(field,[0xb500])||![field+2,field+12,field+16].every(x=>fit(bl(x),2))||!eq(field+10,[0x2000])||
        !eq(optional,[0xb500,null,0x7800,0x2802,0xd103,null,0x7800])||lit(optional+2,0)?.v!==prior.scene+2||lit(optional+10,0)?.v!==prior.scene+1||
        !eq(optional+18,[0xbc01,0x4700]))return null;

    // The original playback setup stores the exact callback in gFieldCallback2.
    // Authenticate that publisher and the callback's next-stage install;
    // merely seeing its tagged address as data is not sufficient.
    const pubs=[];
    for(let p=cb-0x80;p<cb+0x500;p+=2){
        if(!eq(p,[null,null,0x6008,null])||lit(p,1)?.v!==slot.v||lit(p+2,0)?.v!==(cb|1)||!fit(bl(p+8),2))continue;
        const init=(lit(p+6,0)?.v??0)&~1,main=lit(init+32,1);
        if(eq(init,[0xb500])&&eq(init+36,[0x6088,0xbc01,0x4700])&&
            main&&main.v>=0x03000000&&main.v<=0x03007ff4&&lit(init+34,0)?.v===(entry|1))pubs.push(p);
    }
    if(pubs.length!==1)return null;
    const ref=lit(setup+12,0),holder=lit(setup+22,6),adder=bl(setup+18);
    if(!ref||(ref.v&3)||!holder||holder.v<0x02000000||holder.v>0x02040000-3||
        !eq(setup,[0xb5f0,0xb085,0x0600,0x0e07,0x2500,0x00ec,null,0x1824,0x1c20])||
        !eq(setup+24,[0x19a9,0x7008,0x7808,0x78e1,0x00c9,0x9100,0x7921,0x00c9,0x9101,
            0x210f,0x2200,0x2300])||!fit(bl(setup+48),2)||
        !eq(setup+52,[0x1c68,0x0600,0x0e05,0x2d02,0xd9e5])||
        !eq(adder,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x4680,0x2600,null,0x7808,0x28ff,0xd00b])||
        !eq(adder+0x34,[0x4640,0x7807,0x2100,0x4689,null,0x6800,0x2801,0xd10e,0x4642,0x78d1,0x7910])||
        !eq(adder+0xb2,[0x4642,0x78d1,0x7910,0x4348])||
        !eq(adder+0x114,[0x188a,0x4643,0x6818,0x6859,0x6010,0x6051])||
        !eq(adder+0x140,[0xb001,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc02,0x4708]))return null;
    const arena=lit(adder+16,1),arena2=lit(adder+0x104,2);
    if(!arena||arena.v!==arena2?.v||!ram(arena.v,384)||over(holder.v,3,arena.v,384))return null;
    const first=ref.v,info=[[setup,62],[adder,0x150],[ref.at,4],[holder.at,4],[arena.at,4],[arena2.at,4],[slot.at,4],
        [pubs[0],12],[field,24],[optional,24],[cb,50]];
    const compatible=(a,owner)=>owner.ptr===first&&a===first+owner.offset&&
        (owner.offset===3||owner.offset===4)&&owner.holder===holder.v&&owner.draw===bl(setup+48)&&
        JSON.stringify(companion(rom,owner.site,first,owner.offset))===JSON.stringify(owner);
    if(!fit(first,24)||isProtected(first,24,compatible)!==false||info.some(([p,n])=>over(first,24,p,n)))return null;
    const rows=[];
    for(let i=0;i<3;i++){
        const p=first+8*i,kind=b(p),x=b(p+1),y=b(p+2),width=b(p+3),height=b(p+4),palette=b(p+5),tile=h(p+6);
        if(kind>3||width===0||height===0||x+width>32||y+height>32||palette>15||tile+width*height>1024)return null;
        // Existing typed template data takes precedence in the stock AddWindow
        // helper. The wrapper's own raw width/height sites are distinct.
        const generic=genericPlans.some(g=>g?.dest===arena.v&&g.rows instanceof Map&&
            [...g.rows.values()].some(a=>a.some(r=>r.src===p)));
        rows.push({p,kind,width,height,lo:w(p),hi:w(p+4),generic});
    }
    const sites=[[0x36,7,0,0,1],[0x46,1,2,3,1],[0x48,0,2,4,1],[0xb4,1,2,3,1],
        [0xb6,0,2,4,1],[0x118,0,3,0,4],[0x11a,1,3,4,4]]
        .map(([p,rd,rn,offset,width])=>({site:adder+p,rd,rn,offset,width,owner:"add"}));
    sites.push({site:setup+30,rd:1,rn:4,offset:3,width:1,owner:"loop"},
        {site:setup+36,rd:1,rn:4,offset:4,width:1,owner:"loop"});
    if(sites.some(s=>h(s.site)!==((s.width===4?0x6800:0x7800)|s.offset<<(s.width===4?4:6)|s.rn<<3|s.rd)))return null;
    return {kind:"quest-log-window-rows",setup,adder,callback:cb|1,callbackCell:slot.v,first,sites,rows,
        stack:[[36,(optional+18)|1],[40,(field+10)|1],[44,(cb+26)|1],[48,(outer+14)|1],
            [52,prior.receipt.stage],[56,(phaseExit+4)|1],[64,prior.receipt.returns[4]],[72,prior.receipt.returns[5]]]};
}
// The recap teardown publishes a different field callback after saved
// world reconstruction. Reuse the row proof only with this separate owner.
function prepareRestore(rom,{windows,restore,name,dispatch}={}){
    if(windows?.kind!=="quest-log-window-rows"||!restore||!name||
        dispatch?.kind!=="quest-log-scene-event-table"||dispatch.stage!==name.stage||
        !Array.isArray(restore.rows)||!restore.rows.length)return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),
        eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+i*2)===v),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,r)=>{
            if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
            const a=((p+4)&~3)+4*(h(p)&255);
            return fit(a,4)?{a,v:w(a)}:null;
        };
    const load=(restore.link&~1)-28,follow=bl(load+102),outer=(windows.stack[3][1]&~1)-14,
        stageCB=lit(follow+28,0),root=(stageCB?.v??0)-1,phase=bl(root+4),table=lit(phase+12,1);
    if(!eq(follow,[0xb500,null,null,0x2801,0xd106])||!eq(follow+24,[null,null,null,null,null,0xbc01,0x4700])||
        !stageCB||(stageCB.v&1)!==1||!eq(root,[0xb500,null,null,null,0x2800,0xd004])||
        lit(root+2,0)?.v!==name.stage||!eq(phase,[0xb510,0x1c04,0x7820,0x2804,0xd82c,0x0080,null,0x1840,0x6800,0x4687])||
        !table||table.v!==phase+24||!fit(table.v,20)||
        !eq(outer,[0xb510,null,0x6820,0x2800,0xd010])||lit(outer+2,4)?.v!==windows.callbackCell)return null;
    const step=w(table.v+12);
    if(bl(step)!==outer||!eq(step+4,[0x0600,0x2800,0xd005,0x7820,0x3001,0x7020,0xe001]))return null;
    const pubs=[];
    // Quest scene publication precedes its already-authenticated setup;
    // match the actual reset sequence, branch over constants and setter.
    for(let p=windows.setup-0x2000;p<windows.setup+0x2000;p+=2){
        if(!eq(p,[0xb500,null,null,null,null,0x2000,null,null,null,null,null,null,null,0x6008,
            null,null,null,0x2003,0x7008,null,0x2000,0x6008,0xbc01,0x4700])||
            lit(p+16,0)?.v!==(load|1)||lit(p+22,1)?.v!==windows.callbackCell||
            lit(p+32,1)?.v!==dispatch.scene+2||
            lit(p+38,1)?.v!==dispatch.buffer-12)continue;
        const cb=lit(p+24,0),fn=(cb?.v??0)-1;
        if(!cb||(cb.v&1)!==1||cb.v===windows.callback||!eq(fn,[0xb500,0x2004,null,null,0x21f0,0x2220,null,null,
            0x2000,null,null,null,null,null,0x21ff,null,null,0x2001,0xbc02,0x4708])||
            bl(fn+18)!==windows.setup||![fn+4,fn+12,fn+22,fn+30].every(a=>fit(bl(a),2)))continue;
        const next=lit(fn+26,0);
        if(!next||(next.v&1)!==1||!fit(next.v-1,2)||bl(p+18)!==bl(follow+30))continue;
        pubs.push(fn);
    }
    if(pubs.length!==1)return null;
    const fn=pubs[0];
    return {callback:fn|1,mode:dispatch.scene+2,phase:name.stage,
        stack:[[36,(fn+22)|1],[40,(outer+14)|1],[44,name.stage],[48,(step+4)|1],[56,(root+8)|1]]};
}
function source(q,restore=null){
    if(q?.kind!=="quest-log-window-rows")return null;
    const out=["private static boolean word(Game g,int o,int v){return g.copyStackWordAvailable(o)&&g.copyStackWord(o)==v;}",
        "private static final int[][] ROW={"+q.rows.map(t=>"{"+[t.kind,t.width,t.height,H(t.lo),H(t.hi),Number(t.generic)].join(",")+"}").join(",")+"};",
        "static int read(Game g,int site){int[] r=g.R;int sp=r[13],p,delta;",
        "if(site<0||site>="+q.sites.length+"||(sp&3)!=0||"+
        "!(sp>=0x02000000&&sp<=0x02040000-112||sp>=0x03000000&&sp<=0x03008000-112))return -1;",
        "boolean add=site<7;delta=add?36:0;",
        "if(!word(g,"+H(q.callbackCell)+"-sp,"+H(q.callback)+")||!("+
            q.stack.map(([o,v])=>"word(g,"+o+"+delta,"+H(v)+")").join("&&")+"))"+(restore?"{if(!restoreOwner(g,delta))return -1;}":"return -1;"),
        "if(add){p=r[8];if(!word(g,16,p)||!word(g,32,"+H((q.setup+22)|1)+"))return -1;}else p=r[4];",
        "int j=p-"+H(q.first)+";if(j<0||j>=24||(j&7)!=0)return -1;j>>>=3;",
        "if(add?(!word(g,20,j)||ROW[j][5]!=0):r[5]!=j)return -1;",
        "switch(site){"
    ];
    for(const [i,s] of q.sites.entries()){
        const col=s.width===4?(s.offset===0?3:4):(s.offset===0?0:s.offset===3?1:2);
        out.push("case "+i+":if(r["+s.rn+"]==p)return g.readProvedCart"+(s.width===4?"Word":"Byte")+
            "(p+"+s.offset+",ROW[j]["+col+"]);break;");
    }
    out.push("default:break;}return -1;}");
    if(restore)out.push(
        "static boolean restoreOwner(Game g,int shift){int sp=g.R[13];",
        "if((shift!=0&&shift!=36&&shift!=40)||(sp&3)!=0||",
        "!(sp>=0x02000000&&sp<=0x02040000-100||sp>=0x03000000&&sp<=0x03008000-100)||",
        "!word(g,"+H(q.callbackCell)+"-sp,"+H(restore.callback)+")||",
        "!("+restore.stack.map(([o,v])=>"word(g,"+o+"+shift,"+H(v)+")").join("&&")+"))return false;",
        "int mode="+H(restore.mode)+",a=(mode&~3)-sp,b="+H(restore.phase)+"-sp;",
        "return g.copyStackWordAvailable(a)&&((g.copyStackWord(a)>>>((mode&3)*8))&255)==3&&",
        "g.copyStackWordAvailable(b)&&(g.copyStackWord(b)&255)==3&&NativeContinueObjectScriptLanes.mapIsRestored(g);}");
    return out.join("\n");
}
module.exports={prepare,prepareRestore,source,companion};
