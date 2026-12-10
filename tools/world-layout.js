"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,hexLiteral=n=>"0x"+(n>>>0).toString(16);

function encounterReaders(rom,start,lookup,keys){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const call=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const literal=(p,r)=>fit(p,2)&&(h(p)&0xff00)===(0x4800|r<<8)&&fit(((p+4)&~3)+4*(h(p)&255),4)?
        w(((p+4)&~3)+4*(h(p)&255)):null;
    const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
    // After the RNG/%100 prefix, both allowed branches must reach the
    // original register return with a bounded, immediate ordinal.
    function selector(f,count){
        if(!eq(f,[0xb500])||!fit(call(f+2),2)||!eq(f+6,[0x0400,0x0c00,0x2164])||
            !fit(call(f+12),2)||!eq(f+16,[0x0600,0x0e01]))return false;
        const states=[[f+20,null]],seen=new Set(),result=new Set();
        for(let i=0;i<states.length&&i<768;i++){
            const [p,v]=states[i],key=p+':'+v;
            if(p<f+20||p>f+196||!fit(p,2))return false;
            if(seen.has(key))continue;
            seen.add(key);
            const op=h(p),fmt=op&0xf800;
            if(eq(p,[0xbc02,0x4708])){if(v===null||v>=count)return false;result.add(v);continue;}
            const branch=(op&0xf000)===0xd000;
            if(branch||fmt===0xe000){
                if(branch&&(op>>>8&15)>=14)return false;
                const t=p+4+(branch?((op<<24)>>23):((op<<21)>>20));
                if(t<=p)return false;
                states.push([t,v]);if(branch)states.push([p+2,v]);continue;
            }
            if(fmt===0x2800){states.push([p+2,v]);continue;}
            if(fmt===0x2000){states.push([p+2,(op>>>8&7)!==0?v:op&255]);continue;}
            if(fmt===0x3800){states.push([p+2,(op>>>8&7)!==0?v:null]);continue;}
            if(fmt===0x0000||fmt===0x0800||fmt===0x1800){states.push([p+2,(op&7)!==0?v:null]);continue;}
            return false;
        }
        return states.length<=768&&result.size===count;
    }
    const consumers=[];
    for(const p of find(rom,0xffff,0x6805,HEADER+34,rom.length-104)){
        const f=p-34;
        if(!eq(f,[0xb570,0x1c06,0x2000,0x7030])||call(f+8)!==lookup||
            !eq(f+12,[0x0400,0x0c03])||literal(f+16,0)!==65535||
            !eq(f+18,[0x4283,0xd00d])||literal(f+22,2)!==start||
            !eq(f+24,[0x0099,0x18c9,0x0089,0x1d10,0x1808,0x6805,0x3208,0x1889,0x680c,
                0x2d00,0xd108,0x2c00,0xd109,0x2000,0xe027])||
            !eq(f+64,[0x2c00,0xd107,0xe018,0x2001,0x7030])||!eq(f+78,[0x0600,0x6861,0xe015])||
            !eq(f+106,[0x2001,0x7030])||!eq(f+114,[0x0600,0x6861,0xe003])||
            !eq(f+124,[0x0600,0x6869,0x0d80,0x1840,0x8840,0xbc70,0xbc02,0x4708]))continue;
        const water=call(f+74),land=call(f+120);
        if(water!==call(f+110)||!selector(water,5)||!selector(land,12))continue;
        consumers.push(f);
    }
    if(!consumers.length||consumers.length>8)return null;
    const rows=[],info=new Map(),species=new Map(),arrays=new Map(),table=start-ROM;
    for(let i=0;i<keys.length-1;i++)for(let kind=0;kind<2;kind++){
        const pointer=w(table+20*i+4+4*kind);
        if(!pointer){rows.push(0);continue;}
        const off=pointer-ROM,arity=kind?5:12;
        if(pointer&3||!fit(off,8)||w(off)>100||overlap(off,8,table,20*keys.length))return null;
        const base=w(off+4),data=base-ROM;
        if((base&3)||!fit(data,4*arity)||overlap(data,4*arity,table,20*keys.length)||overlap(data,4*arity,off,8))return null;
        if(consumers.some(f=>overlap(off,8,f,140)||overlap(data,4*arity,f,140)))return null;
        const old=info.get(pointer);
        if(old&&old!==base)return null;
        info.set(pointer,base);rows.push(pointer);
        arrays.set(base,Math.max(arrays.get(base)??0,4*arity));
        for(let n=0;n<arity;n++){
            const p=data+4*n,low=rom.readUInt8(p),high=rom.readUInt8(p+1),id=h(p+2);
            if(!low||low>high||high>100||id<1||id>1023)return null;
            species.set(base+4*n+2,id);
        }
    }
    if(species.size>4096||[...info.keys()].some(a=>[...arrays].some(([b,n])=>overlap(a,8,b,n))))return null;
    return {rows,info,species,consumers};
}

// Explicit role is required when combining independently proved frame
// families. Do not infer a role from list order or overlapping metadata.
function normalizeTileTransitionFrameAliases(frames){
    if(!Array.isArray(frames)||!frames.length||frames.length>8)return null;
    const legacy=frames.length===2&&frames.every(f=>f?.variant===undefined),out=[];
    for(const [i,f] of frames.entries()){
        if(!f||!Number.isInteger(f.base)||f.base<ROM+HEADER||(f.base&3)||
            !Array.isArray(f.offsets)||!f.offsets.length||f.offsets.length>=16||
            f.offsets.some(x=>!Number.isInteger(x)||x<0||x>65535))return null;
        const variant=legacy?i:f.variant,end=f.base+4*(f.offsets.length+1);
        if((variant!==0&&variant!==1)||end>0x0a000000||
            out.some(q=>q.base<end&&f.base<q.base+4*(q.offsets.length+1)))return null;
        out.push({...f,variant});
    }
    return out;
}

// Keep the publisher's selected table independent from the resolved
// address. A signed underflow can otherwise reach an adjacent valid table.
function tileTransitionOffsetLane(dir,rows,frames,link,afterCompare=false){
    let c="boolean owner=false;switch(R[4]){";
    for(let i=0;i<rows;i++)c+="case "+hexLiteral(dir+12*i)+":";
    // The second LDRH is on the taken non-sentinel branch. R0 and R1
    // still hold the reference FFFF and the value from the first read.
    const compared=afterCompare?"&&R[0]==0xffff&&(R[1]&0xffff)==R[1]&&R[1]!=0xffff":"";
    c+="owner=true;break;}if(owner&&R[14]=="+hexLiteral(link)+compared+"){int base=g.copyStackWord(4);switch(base){";
    for(const f of frames){
        c+="case "+hexLiteral(f.base)+":switch(R[5]){";
        f.offsets.forEach((value,i)=>{
            if(afterCompare&&value===0xffff)return;
            const row=f.base+4*i,address=hexLiteral(row+2);
            c+="case "+hexLiteral(row)+":R[1]=g.readProvedCartHalf("+address+","+hexLiteral(value)+");break;";
        });
        c+="default:R[1]=g.ldrh(R[5]+2);break;}break;";
    }
    c+="default:R[1]=g.ldrh(R[5]+2);break;}}else R[1]=g.ldrh(R[5]+2);";
    return "{"+c+"}";
}

// The pointer read retires after both original offset reads. Admit only
// the live, known non-FFFF frame offset in that row's own frame bank;
// an earlier raw fallback or overlay is never replaced with a guessed offset.
function tileTransitionGraphicsPointerLane(dir,rows,frames,link){
    let c="int bank=-1,backing=-1;if(R[14]=="+hexLiteral(link)+"){switch(g.copyStackWord(4)){";
    for(const f of normalizeTileTransitionFrameAliases(frames)??[]){
        const variant=f.variant;
        c+="case "+hexLiteral(f.base)+":switch(R[5]){";
        f.offsets.forEach((offset,i)=>{
            if(offset===65535||offset<0||(offset&31)||offset>1024)return;
            c+="case "+hexLiteral(f.base+4*i)+":if(R[1]=="+offset+")bank="+variant+";break;";
        });
        c+="}break;";
    }
    c+="}if(bank>=0)switch(R[4]){";
    rows.forEach((r,i)=>{
        c+="case "+hexLiteral(dir+12*i)+":if(bank=="+r.variant+")backing="+hexLiteral(r.graphics)+";break;";
    });
    c+="}}R[0]=backing<0?g.rw(R[4]+4):g.readProvedCartWord(R[4]+4,backing);";
    return "{"+c+"}";
}

// This is the directory's scalar pointer, not a receipt for an upload
// and not permission to access any data at the pointer's destination.
function tileTransitionAttrsPointerLane(dir,rows,frames,{link,outerLink,drawLink,destination}){
    const hex=hexLiteral;
    let c="int attrs=-1;if(R[0]=="+hex(drawLink)+"&&R[14]=="+hex(link)+"&&R[1]=="+hex(destination)+
        "&&R[2]==64&&g.copyStackWord(16)=="+hex(outerLink)+"&&g.copyStackWord(8)==R[4]){"+
        "int base=g.copyStackWord(4);switch(R[4]){";
    const banks=normalizeTileTransitionFrameAliases(frames)??[];
    for(const [i,row] of rows.entries()){
        c+="case "+hex(dir+12*i)+":";
        for(const f of banks){
            if(f.variant!==row.variant||!f.offsets.some(v=>v!==65535))continue;
            c+="if(base=="+hex(f.base)+"){switch(R[5]){";
            f.offsets.forEach((v,j)=>{if(v!==65535)c+="case "+hex(f.base+4*j)+":";});
            c+="attrs="+hex(row.attrs)+";break;}}";
        }
        c+="break;";
    }
    return "{"+c+"}}R[3]=attrs>=0?g.readProvedCartWord(R[4]+8,attrs):g.rw(R[4]+8);}";
}

// Only the non-FFFF draw call into the mixer reaches this scalar.
// The overlaid attrs pointer already in R4 is independent of this read.
function tileTransitionMixVariantLane(dir,rows,frames,{mixLink,outerLink}){
    const hex=hexLiteral;
    let c="int variant=-1;if(R[14]=="+hex(mixLink)+"&&g.copyStackWord(28)==R[14]"+
        "&&g.copyStackWord(48)=="+hex(outerLink)+"&&g.copyStackWord(16)==R[0]){"+
        "int base=g.copyStackWord(36),cursor=g.copyStackWord(20);switch(R[0]){";
    const banks=normalizeTileTransitionFrameAliases(frames)??[];
    for(const [i,row] of rows.entries()){
        const relevant=banks.filter(f=>f.variant===row.variant&&f.offsets.some(v=>v!==65535));
        if(!relevant.length)continue;
        c+="case "+hex(dir+12*i)+":";
        for(const f of relevant){
            c+="if(base=="+hex(f.base)+"){switch(cursor){";
            f.offsets.forEach((v,j)=>{if(v!==65535)c+="case "+hex(f.base+4*j)+":";});
            c+="variant="+row.variant+";break;}}";
        }
        c+="break;";
    }
    return "{"+c+"}}R[0]=variant>=0?g.readProvedCartByte(R[0]+3,variant):g.rb(R[0]+3);}";
}

// Stage only each exact eight-byte owner. No fence means no bytes.
function finalizeTileTransitionAttrRows(rom,group,intersects,owners=group.rows){
    if(typeof intersects!=="function")return [];
    const seen=new Map();
    const out=[];
    for(const row of group.rows){
        const p=row.attrs-ROM;
        if(p<HEADER||p>rom.length-8||owners.some(x=>x.row!==row.row&&
            x.attrs<row.attrs+8&&row.attrs<x.attrs+8)||intersects(row.attrs,8)!==false)continue;
        if(!seen.has(row.attrs)){
            let packed=0,ok=true;
            for(let i=0;i<8;i++){
                const lane=rom.readUInt8(p+i);
                if(lane>15){ok=false;break;}
                packed|=lane<<(4*i);
            }
            seen.set(row.attrs,ok?packed:null);
        }
        const packed=seen.get(row.attrs);
        if(packed!==null)out.push({...row,packed});
    }
    return out;
}
function tileTransitionFirstAttrsBody(group,admitted){
    if(!admitted.length)return "return g.rb(R[2]);";
    const hex=hexLiteral;
    let c="int link=R[14],sp=R[13],i=R[4];"+
        "if((link=="+hex(group.links[0])+"||link=="+hex(group.links[1])+
        ")&&(sp&3)==0&&((sp>=0x02000000&&sp<=0x02040000-68)||(sp>=0x03000000&&sp<=0x03008000-68))"+
        "&&i>=lane&&i<lane+4&&R[5]==0x3f8&&R[6]==sp+16&&R[1]==R[6]+2*i"+
        "&&g.copyStackWord(12)==link&&g.copyStackWord(44)=="+hex(group.mixLink)+
        "&&g.copyStackWord(64)=="+hex(group.outerLink)+"){"+
        "int row=g.copyStackWord(32),base=g.copyStackWord(52),frame=g.copyStackWord(36);"+
        "if(g.copyStackWord(56)==row){boolean active=false;switch(base){";
    for(const f of group.frames){
        c+="case "+hex(f.base)+":switch(frame){";
        f.offsets.forEach((v,j)=>{if(v!==65535)c+="case "+hex(f.base+4*j)+":";});
        c+="active=true;break;}break;";
    }
    c+="}if(active)switch(row){";
    for(const {row,attrs,packed} of admitted)
        c+="case "+hex(row)+":if(g.copyStackWord(0)=="+hex(attrs)+"&&R[2]=="+hex(attrs)+
            "+i)return g.readProvedCartByte(R[2],("+hex(packed)+">>>4*i)&15);break;";
    return c+"}}}return g.rb(R[2]);";
}

// The two duration loads retire at distinct sites. Only the advance
// reads the zero terminator; never mint backing for a reserved byte.
function tileTransitionDelayLane(dir,rows,frames,returnLink,arena,advance){
    let c="boolean owner=false;switch(R[6]){";
    for(let i=0;i<rows;i++)c+="case "+hexLiteral(dir+12*i)+":";
    c+="owner=true;break;}";
    c+="int task=R[4]-"+hexLiteral(arena)+";if(owner&&task>=0&&task<640&&task%40==0&&g.copyStackWord(12)=="+
        hexLiteral(returnLink)+"){switch(R[5]){";
    for(const f of frames){
        c+="case "+hexLiteral(f.base)+":switch(R[0]){";
        for(let i=advance?1:0;i<(advance?f.delays.length:f.delays.length-1);i++){
            const address=hexLiteral(f.base+4*i);
            c+="case "+address+":R[0]=g.readProvedCartByte("+address+","+f.delays[i]+");break;";
        }
        c+="default:R[0]=g.rb(R[0]);break;}break;";
    }
    return "{"+c+"default:R[0]=g.rb(R[0]);break;}}else R[0]=g.rb(R[0]);}";
}

// A coordinate-selected tile transition directory has separately proven
// metadata and backing. Only read the original search/mode lanes here;
// never install the pointed graphics or palette descriptor as cart data.
// Private tile partitions are only committed with a positive late fence.
// Addresses below are physical canonical Game Pak byte addresses.
function proveTileTransitionAtoms(rom,groups,localSpans,intersects){
    const sites=new Map(),stats={status:"no-fence",windows:0,admitted:0,atoms:0,bytes:0,
        localConflict:0,lateConflict:0,phaseConflict:0};
    const pack=(assets=null)=>({sites,stats,assets});
    if(typeof intersects!=="function")return pack();
    if(!groups?.length){stats.status="no-candidates";return pack();}
    const windows=new Map();
    for(const {routes} of groups)for(const route of routes){
        const s=route.source;
        if((s&3)||s<ROM+HEADER||s-ROM>rom.length-256||s>0x09ffff00)continue;
        if(!windows.has(s))windows.set(s,{s,why:null});
    }
    stats.windows=windows.size;
    if(windows.size>128){stats.status="window-budget";return pack();}
    const inOrder=[...windows.values()].sort((a,b)=>a.s-b.s);
    for(let i=0;i<inOrder.length;i++)for(let j=i+1;j<inOrder.length&&inOrder[j].s<inOrder[i].s+256;j++){
        const a=inOrder[i],b=inOrder[j];
        if((a.s-b.s)&31){a.why="phaseConflict";b.why="phaseConflict";}
    }
    const overlap=(a,n,b,m)=>a<b+m&&b<a+n, atoms=[],atomIndex=new Map(),fenced=new Map(),toWindow=new Map(),owned=[];
    for(const {s,why} of inOrder){
        if(why){stats[why]++;continue;}
        if(localSpans.some(([a,n])=>overlap(a,n,s,256))){stats.localConflict++;continue;}
        let safe=true;
        for(let j=0;j<8;j++){
            const a=s+32*j;
            if(!fenced.has(a))fenced.set(a,intersects(a,32)===false);
            if(!fenced.get(a)){safe=false;break;}
        }
        if(!safe){stats.lateConflict++;continue;}
        const row=[];
        for(let j=0;j<8;j++){
            const a=s+32*j;
            if(!atomIndex.has(a)){
                atomIndex.set(a,atoms.length);
                // Eight little-endian rows of eight packed palette
                // indices in one 4bpp tile, not a generic cartridge span.
                atoms.push(Array.from({length:8},(_,i)=>rom.readUInt32LE(a-ROM+4*i)));
            }
            row.push(atomIndex.get(a));
        }
        toWindow.set(s,owned.length);owned.push(row);
    }
    stats.admitted=owned.length;stats.atoms=atoms.length;stats.bytes=32*atoms.length;
    if(stats.bytes>32768){stats.status="atom-budget";return pack();}
    if(!owned.length){stats.status="no-owned-windows";return pack();}
    const transfers=[];
    for(const group of groups){
        const routes=group.routes.filter(r=>toWindow.has(r.source)).map(r=>({...r,window:toWindow.get(r.source)}));
        if(!routes.length)continue;
        const {site}=group,guard=`NativeWorldLayout.tileTransitionCopy${transfers.length}(g)`;
        transfers.push({...group,routes});
        sites.set(site,sites.has(site)?sites.get(site)+"||"+guard:guard);
    }
    stats.status="finalized";
    return pack({atoms,windows:owned,transfers});
}
function emitTileTransitionAssets(out,assets){
    if(!assets)return;
    const {atoms,windows,transfers}=assets;
    // Paginate data and keep each constant initializer small for Java/D8.
    for(let p=0;p<atoms.length;p+=32){
        out.push(`private static final class TileTransitionAtoms${p>>>5}{`,
            "static final int[][] WORDS={"+atoms.slice(p,p+32).map(a=>"{"+a.map(hexLiteral).join(",")+"}").join(",")+"};}");
    }
    out.push("private static int[] tileTransitionAtom(int id){switch(id>>>5){");
    for(let p=0;p<atoms.length;p+=32)
        out.push(`case ${p>>>5}:return TileTransitionAtoms${p>>>5}.WORDS[id&31];`);
    out.push("default:throw new AssertionError(\"tile atom\");}}",
        "private static final class TileTransitionWindows{static final short[][] IDS={"+
            windows.map(a=>"{"+a.join(",")+"}").join(",")+"};}",
        "private static boolean applyTileTransitionWindow(Game g,int s,int d,int id){",
        "    for(short atom:TileTransitionWindows.IDS[id])for(int w:tileTransitionAtom(atom)){",
        "        g.ww(d,g.readProvedCartWord(s,w));s+=4;d+=4;}return true;}");
    for(const [i,group] of transfers.entries()){
        const {link,outerLink,drawLink,destination,routes}=group,rows=new Map(),hex=hexLiteral;
        for(const r of routes){const a=rows.get(r.row)??[];a.push(r);rows.set(r.row,a);}
        out.push(`static boolean tileTransitionCopy${i}(Game g){int[] r=g.R;`,
            `if(!Program.NO_CARTRIDGE||(g.CPSR&32)==0||r[14]!=${hex(link)}||r[1]!=${hex(destination)}||r[2]!=64||`,
            `g.copyStackWord(0)!=${hex(drawLink)}||g.copyStackWord(12)!=r[4]||g.copyStackWord(20)!=${hex(outerLink)})return false;`,
            "int base=g.copyStackWord(8);switch(r[4]){");
        for(const [row,rr] of rows){
            const views=new Map();
            let conflict=false;
            for(const v of rr){
                const fs=views.get(v.frameBase)??new Map(),old=fs.get(v.frame);
                if(old&&(old.source!==v.source||old.window!==v.window)){conflict=true;break;}
                fs.set(v.frame,v);views.set(v.frameBase,fs);
            }
            if(conflict)continue;
            if(views.size===1){
                const [base,fs]=views.entries().next().value;
                out.push(`case ${hex(row)}:if(base!=${hex(base)})return false;switch(r[5]){`);
                for(const v of fs.values())out.push(`case ${hex(v.frame)}:return r[0]==${hex(v.source)}&&applyTileTransitionWindow(g,r[0],r[1],${v.window});`);
                out.push("default:return false;}");
            }else{
                out.push(`case ${hex(row)}:switch(base){`);
                for(const [base,fs] of views){
                    out.push(`case ${hex(base)}:switch(r[5]){`);
                    for(const v of fs.values())out.push(`case ${hex(v.frame)}:return r[0]==${hex(v.source)}&&applyTileTransitionWindow(g,r[0],r[1],${v.window});`);
                    out.push("default:return false;}");
                }
                out.push("default:return false;}");
            }
        }
        out.push("default:return false;}}");
    }
}

function tileTransitionDirectories(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),b=p=>rom.readUInt8(p),
        fit=(p,n)=>p>=HEADER&&p<=rom.length-n,
        exact=(p,...a)=>fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v),
        call=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,r)=>{
            if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
            const a=((p+4)&~3)+4*(h(p)&255);return fit(a,4)?{a,v:w(a)}:null;
        },
        over=(a,n,c,m)=>a<c+m&&c<a+n;
    const sites=new Map(),plans=[],uploadCandidates=[],uploadProtected=[],attrCandidates=[];
    let verifiedTasks;
    const matchesLookup=p=>exact(p,0xb500,0x1c02,0x0409,0x0c09,0xe005,0x8810,0x4288,0xd101,
        0x1c10,0xe004,0x320c,0x6850,0x2800,0xd1f6,0x2000,0xbc02,0x4708);
    function gridGetter(a,pools){
        if(!exact(a,0xb5f0,0x464f,0x4646,0xb4c0,0x4680,0x4689,0x2800,0xdb13)||
            !exact(a+18,0x680a,0x4590,0xda0f,0x4648,0x2800,0xdb0c,0x6848,0x4581,0xda09,0x4648,
                0x4350,0x4440,0x6889,0x0040,0x1840,0x8807,0xe01e)||
            !exact(a+116,0x4287,0xd007,0x4007,0x1c38,0xe021)||
            !exact(a+190,0x4308,0x4038,0xbc18,0x4698,0x46a1,0xbcf0,0xbc02,0x4708))return false;
        const state=lit(a+16,1),mask=lit(a+114,0);
        if(!state||!mask||mask.v!==1023||(state.v&3)||!(state.v>=0x02000000&&state.v<=0x0203fff4||
            state.v>=0x03000000&&state.v<=0x03007ff4))return false;
        pools.push([state.a,4],[mask.a,4]);return true;
    }
    function frameOffsets(cell){
        if(!cell)return null;
        const start=cell.v-ROM;
        if(start&3)return null;
        let bytes=0,prev=-1;
        for(let i=0;i<16&&fit(start+i*4,4);i++){
            const p=start+i*4,delay=b(p),reserved=b(p+1),offs=h(p+2);
            if(!delay)return !reserved&&!offs&&i>=2&&bytes?{start,n:(i+1)*4,bytes}:null;
            if(reserved||delay>60)break;
            if(!i){if(offs!==65535)break;}
            else{
                if(offs<=prev||offs>1024||(offs&31))break;
                prev=offs;bytes=Math.max(bytes,offs+256);
            }
        }
        return null;
    }
    function firstAttrCalls(mix){
        const fields=call(mix+24),redraw=call(mix+48);
        if(!exact(mix,0xb570,0xb084,0x1c0d,0x1c16,0x1c1c,0x78c0,0x2800,0xd106,0x21fe,0x0089,0x4668,0x1c22)||
            !fit(fields,64)||!exact(mix+28,0xe010,0x21fe,0x0089,0x4668,0x1c22)||call(mix+38)!==fields||
            !exact(mix+42,0x1e71,0x1c28,0x466a)||!fit(redraw,2)||
            !exact(mix+52,0x21ff,0x0089,0x1d22,0x4668)||call(mix+60)!==fields||
            !exact(mix+64,0x1c28,0x1c31,0x466a)||call(mix+70)!==redraw||
            !exact(mix+74,0xb004,0xbc70,0xbc01,0x4700))return null;
        // sibling() already independently matched the entire shared
        // fields function and both its original byte-to-STRH loops.
        return {fields,links:[(ROM+mix+28)|1,(ROM+mix+42)|1]};
    }
    function sibling(a,get,lookup,dir,spans){
        if(!exact(a,0xb570,0x1c04,0x1c0d,0x1c16,0x1c28,0x1c31)||call(a+12)!==get||
            !exact(a+16,0x1c01,0x0409,0x0c09,0x1c20)||call(a+24)!==lookup||
            !exact(a+28,0x1c04,0x2800,0xd00d,0x78c0)||!exact(a+38,0x2800,0xd100)||
            !exact(a+44,0x1c08)||!exact(a+50,0x1c01,0x1c20,0x1c2a,0x1c33)||
            !exact(a+62,0xbc70,0xbc01,0x4700))return null;
        const variants=[lit(a+42,1),lit(a+36,1)],frames=variants.map(frameOffsets),last=call(a+46),draw=call(a+58);
        if(frames.some(f=>!f)||frames[0].start===frames[1].start||
            !exact(last,0xb500,0x1c01,0xe000,0x3104,0x7808,0x2800,0xd1fb,0x1f08,0xbc02,0x4708))return null;
        if(!exact(draw,0xb5f0,0x1c04,0x1c0d,0x1c16,0x1c1f,0x8869)||
            lit(draw+12,0)?.v!==65535||!exact(draw+14,0x4281,0xd108,0x1c20,0x1c31,0x1c3a)||
            !fit(call(draw+24),2)||!exact(draw+28,0xe00d)||!exact(draw+36,0x8869,0x6860,0x1840)||
            !exact(draw+46,0x68a3,0x1c20,0x1c31,0x1c3a)||!exact(draw+58,0xbcf0,0xbc01,0x4700))return null;
        const upload=call(draw+42),mix=call(draw+54),dst=lit(upload+2,1);
        if(!exact(upload,0xb500)||!dst||dst.v<0x06000000||dst.v>0x0600ff00||(dst.v&31)||
            !exact(upload+4,0x2240)||!exact(call(upload+6),0xdf0c,0x4770)||
            !exact(upload+10,0xbc01,0x4700)||!exact(mix,0xb570,0xb084,0x1c0d,0x1c16,0x1c1c,0x78c0,0x2800,0xd106)||
            !exact(mix+16,0x21fe,0x0089,0x4668,0x1c22))return null;
        const fields=call(mix+24);
        if(!exact(fields,0xb570,0x1c06,0x0409,0x0c0d,0x2400,0x1c31,0x7810,0x0700,0x0c03,0x3201,
            0x1928,0x4303,0x800b,0x3102,0x3401,0x2c03,0xddf4,0x2c07,0xdc09,0x0060,0x1981,
            0x7810,0x0303,0x3201,0x800b,0x3102,0x3401,0x2c07,0xddf7,0xbc70,0xbc01,0x4700))return null;
        // A separate entry from a shared table literal must actually
        // forward both signed coordinates to this returned-row consumer.
        for(let q=a+68;q<=a+0x180&&fit(q,48);q+=2){
            const base=lit(q+32,0);
            if(base?.v!==dir||call(q+38)!==a||!exact(q,0xb530,0x1c04,0x1c0d,0x0420,0x1400,0x0429,0x1409)||
                !fit(call(q+14),2)||!exact(q+18,0x0600,0x0e00)||!fit(call(q+22),2)||
                !exact(q+26,0x0600,0x2800,0xd004)||!exact(q+34,0x1c21,0x1c2a)||
                !exact(q+42,0xbc30,0xbc01,0x4700))continue;
            spans.push([a,68],[q,48],[base.a,4],[last,20],[draw,64],[upload,14],[dst.a,4],
                [call(upload+6),4],[mix,28],[fields,64],...variants.map(v=>[v.a,4]),
                ...frames.map(v=>[v.start,v.n]));
            return {frames,draw,mix};
        }
        return null;
    }
    function taskVariant(a,get,lookup,dir,frames,spans){
        if(!exact(a,0xb570,0x1c04,0x1c0d,0x1c16,0x1c28,0x1c31)||call(a+12)!==get||
            !exact(a+16,0x1c01,0x0409,0x0c09,0x1c20)||call(a+24)!==lookup||
            !exact(a+28,0x1c02,0x1c14,0x2a00,0xd102,0x2001,0x4240,0xe010,
                0x78d0,0x2800,0xd005)||
            !exact(a+50,0x1c10,0xe004,0)||!exact(a+62,0x1c20,0x1c2a,0x1c33)||
            !exact(a+72,0x0600,0x1600,0xbc70,0xbc02,0x4708))return null;
        const on=lit(a+48,1),off=lit(a+60,1),target=call(a+68);
        if(on?.a!==a+56||off===null||(frames&&(on.v!==ROM+frames[1].start||off.v!==ROM+frames[0].start))||
            !exact(target,0xb5f0,0x4647,0xb480,0x1c06,0x1c0d,0x1c17,0x4698))return null;
        // This independent entry forwards the same table/x/y to the
        // sibling; its false arm returns -1 without reaching the read.
        for(let q=a+82;q<=a+0x220&&fit(q,62);q+=2){
            const base=lit(q+32,0);
            if(base?.v!==dir||base.a!==q+48||call(q+38)!==a||
                !exact(q,0xb530,0x1c04,0x1c0d,0x0420,0x1400,0x0429,0x1409)||
                !fit(call(q+14),2)||!exact(q+18,0x0600,0x0e00)||!fit(call(q+22),2)||
                !exact(q+26,0x0600,0x2800,0xd009)||!exact(q+34,0x1c21,0x1c2a)||
                !exact(q+42,0x0600,0x1600,0xe003)||
                !exact(q+52,0x2001,0x4240,0xbc30,0xbc02,0x4708))continue;
            spans.push([a,82],[on.a,4],[off.a,4],[q,62],[target,14]);
            return {at:a+42,target,wrapper:q,checks:[call(q+14),call(q+22)],framePointers:[off.v,on.v]};
        }
        return null;
    }
    // Compare complete active records in reverse order, but the terminator
    // remains at the end. A reversed raw byte span is not a frame list.
    function reverseFramePair(pointers,frames,protectedSpans){
        const pair=[];
        for(let k=0;k<2;k++){
            const f=frames[k],base=pointers[k],start=base-ROM;
            if((start&3)||!fit(start,f.n)||protectedSpans.some(([u,n])=>over(start,f.n,u,n))||
                pair.some(q=>over(start,f.n,q.base-ROM,q.byteLength)))return null;
            const count=f.n/4-1,offsets=[],delays=[];
            if(w(start+4*count)!==0)return null;
            for(let i=0;i<count;i++){
                const p=start+4*i;
                if(w(p)!==w(f.start+4*(count-1-i)))return null;
                delays.push(b(p));offsets.push(h(p+2));
            }
            pair.push({base,offsets,delays,byteLength:f.n});
        }
        return pair;
    }
    function activeTaskFrames(p,draw){
        const callback=lit(p+14,4),arena=lit(p+48,2),lookup=call(p+18),create=call(p+34);
        if(!callback||callback.a!==p+76||!arena||arena.a!==p+80||
            !exact(p+16,0x1c20)||!exact(p+22,0x0600,0x0e00,0x2801,0xd01a,0x1c20,0x2150)||
            !exact(p+38,0x0600,0x0e00,0x0081,0x1809,0x00c9)||
            !exact(p+50,0x1889,0x818f,0x4642,0x81ca,0x804d,0x0c2a,0x800a,0x80ce,0x0c32,0x808a,
                0x0600,0x1600,0xe005)||!exact(p+84,0x2001,0x4240,0xbc08,0x4698,0xbcf0,0xbc02,0x4708))return null;
        const owner=arena.v-8,scan=lit(lookup+6,4);
        if(scan?.v!==owner||scan.a!==lookup+32||
            !exact(lookup,0xb510,0x1c03,0x2200)||
            !exact(lookup+8,0x0090,0x1880,0x00c0,0x1901,0x7908,0x2801,0xd106,0x6808,0x4298,0xd103,0x2001,0xe007)||
            !exact(lookup+36,0x1c50,0x0600,0x0e02,0x2a0f,0xd9ec,0x2000,0xbc10,0xbc02,0x4708))return null;
        const cb=callback.v-ROM-1,row=lit(cb+12,0),worker=call(cb+32);
        if(row?.v!==arena.v||row.a!==cb+52||
            !exact(cb,0xb510,0x0600,0x0e04,0x00a2,0x1912,0x00d2)||
            !exact(cb+14,0x1812,0x8811,0x0409,0x8850,0x4301,0x8890,0x0400,0x88d3,0x4318)||
            !exact(cb+36,0x2800,0xd102,0x1c20)||!fit(call(cb+42),2)||!exact(cb+46,0xbc10,0xbc01,0x4700)||
            !exact(worker,0xb570,0x1c06,0x1c0d,0x1c14,0x210a,0x5e60,0x2800,0xd10a,
                0x2208,0x5ea1,0x0089,0x1869,0x200c,0x5e22,0x200e,0x5e23,0x1c30)||
            call(worker+34)!==draw)return null;
        if(!verifiedTasks){
            const writers=new Map(),targets=require("./thumb-callback-catalog").discoverTaskTargets(rom,null,writers);
            verifiedTasks={writers,targets};
        }
        if(verifiedTasks.writers.get(create)!==owner||!verifiedTasks.targets.has(callback.v))return null;
        const continuation=exact(worker+38,0x220a,0x5ea1,0x2208,0x5ea0,0x0080,0x1940,
            0x7800,0x4281,0xd10d,0x2000,0x8160,0x8920,0x3001,0x8120,0x2108,0x5e60,0x0080,0x1940,
            0x7800,0x2800,0xd104,0x2000,0xe003,0x8960,0x3001,0x8160,0x2001,0xbc70,0xbc02,0x4708);
        return {spans:[[p,98],[lookup,54],[cb,56],[worker,38],[create,80]],link:(ROM+worker+38)|1,
            worker,continuation,returnLink:(ROM+cb+36)|1,taskBase:arena.v};
    }
    function sentinelRestore(draw,grid,owned){
        if(!exact(draw,0xb5f0,0x1c04,0x1c0d,0x1c16,0x1c1f,0x8869)||lit(draw+12,0)?.v!==65535||
            !exact(draw+14,0x4281,0xd108,0x1c20,0x1c31,0x1c3a)||!exact(draw+28,0xe00d))return null;
        const restore=call(draw+24),redraw=call(restore+16);
        if(!exact(restore,0xb530,0x1c0d,0x1c14,0x78c0,0x2800,0xd104,0x1c28,0x1c21)||
            !exact(restore+20,0xe007,0x1c28,0x1c21)||call(restore+26)!==redraw||
            !exact(restore+30,0x1e61,0x1c28)||call(restore+34)!==redraw||
            !exact(restore+38,0xbc30,0xbc01,0x4700)||
            !exact(redraw,0xb530,0x1c04,0x1c0d)||!exact(redraw+8,0x1c21,0x1c2a)||
            !exact(redraw+16,0x1c01,0x2900,0xdb07)||
            !exact(redraw+24,0x6800,0x0409,0x0c09,0x1c22,0x1c2b)||
            !exact(redraw+38,0xbc30,0xbc01,0x4700))return null;
        const ramAt=p=>p&&!(p.v&3)&&(p.v>=0x02000000&&p.v<0x02040000||p.v>=0x03000000&&p.v<0x03008000);
        const pos=lit(redraw+6,0),map=lit(redraw+22,0),render=call(redraw+34);
        if(!ramAt(pos)||!ramAt(map)||pos.v===map.v||!fit(call(redraw+12),2)||
            !exact(render,0xb5f0,0x4647,0xb480,0x1c05,0x1c16,0x1c1f,0x0409,0x0c09,0x4688,0x1c30,0x1c39)||
            call(render+22)!==grid)return null;
        owned.push([restore,44],[redraw,44],[pos.a,4],[map.a,4],[render,26]);
        return {site:restore+6,link:(ROM+draw+28)|1};
    }
    // Anchor on the signed-mode consumer, then bind the file-adjacent
    // literal entry guards and the independent graphics reader.
    for(const p of find(rom,0xffff,0x7880,HEADER+28,rom.length-18)){
        const a=p-28,q=a-36;
        if(!exact(a,0xb510,0x1c04,0x1c08,0x1c11)||!exact(a+12,0x1c01,0x0409,0x0c09,0x1c20)||
            !exact(a+24,0x2800,0xd003,0x7880,0x0600,0x1600,0xe001,0x2001,0x4240,0xbc10,0xbc02,0x4708)||
            !exact(q,0xb500,0x1c03,0x1c0a)||!exact(q+8,0x1c19)||call(q+10)!==a||
            !exact(q+14,0x0600,0x2800,0xd003)||!exact(q+22,0xe002)||
            !fit(q,36)||(h(q+20)&0xff00)!==0x2000||(h(q+28)&0xff00)!==0x2000||
            !exact(q+30,0xbc02,0x4708))continue;
        const base=lit(q+6,0),lookup=call(a+20),get=call(a+8),spans=[[q,36],[a,46],[lookup,34],[get,206]];
        if(!base||base.a!==q+24||!matchesLookup(lookup)||!gridGetter(get,spans))continue;
        const dir=base.v,t=dir-ROM;
        if(t&3||!fit(t,36))continue;
        let entry=null;
        for(let s=Math.max(HEADER,a-0x300);s<a&&!entry;s+=2)if(h(s)===0xb570)
            entry=sibling(s,get,lookup,dir,spans);
        if(!entry)continue;
        const {frames,draw,mix}=entry;
        const rows=[],keys=new Set();
        let terminator=false;
        for(let i=0;i<=64&&fit(t+12*i,12);i++){
            const r=t+12*i,key=h(r),mode=b(r+2),variant=b(r+3),graphics=w(r+4),attrs=w(r+8);
            if(!graphics){
                terminator=i>=2&&!key&&!mode&&!variant&&!attrs;break;
            }
            const physical=graphics-ROM,data=attrs-ROM;
            if(i===64||key>1023||keys.has(key)||mode>1||variant>1||(physical&3)||(data&3)||
                !fit(physical,frames[variant].bytes)||!fit(data,8)||Array.from({length:8},(_,j)=>b(data+j)).some(x=>x>15))break;
            keys.add(key);rows.push({key,mode,variant,graphics,attrs,physical,data});
        }
        const size=12*(rows.length+1);
        if(!terminator||spans.some(([u,n])=>over(t,size,u,n)))continue;
        if(rows.some(r=>{
            const size=frames[r.variant].bytes;
            return over(r.physical,size,r.data,8)||[...spans,[t,12*(rows.length+1)]].some(([u,n])=>
                over(r.physical,size,u,n)||over(r.data,8,u,n));
        }))continue;
        // Distinct proved code sites only. Do not merge overlapping or
        // independently anchored ambiguous directories at one reader.
        if(plans.some(x=>x.lookup===lookup||over(t,size,x.dir-ROM,12*(x.rows.length+1))))return {sites:new Map(),plans:[]};
        const word=(offset,expr,read,field,width,terminal=false)=>{
            let c="switch("+expr+"){";
            rows.forEach((r,i)=>{const addr=hexLiteral(dir+12*i+offset);
                c+="case "+addr+":R[0]=g."+read+"("+addr+","+hexLiteral(r[field])+");break;";});
            if(terminal){const addr=hexLiteral(dir+12*rows.length+offset);
                c+="case "+addr+":R[0]=g."+read+"("+addr+",0);break;";}
            return c+"default:R[0]=g."+width+"("+expr+");break;}";
        };
        sites.set(ROM+lookup+22,word(4,"R[2]+4","readProvedCartWord","graphics","rw",true));
        sites.set(ROM+lookup+10,word(0,"R[2]","readProvedCartHalf","key","ldrh"));
        sites.set(ROM+p,word(2,"R[0]+2","readProvedCartByte","mode","rb"));
        // Only the sibling's original nonnull lookup result reaches this
        // lane. The remaining pointed data and other +3 sites stay intact.
        let reverseVariant;
        const variants=[];
        for(let s=Math.max(HEADER,a-0x300);s<a;s+=2)if(h(s)===0xb570){
            const owned=[],at=taskVariant(s,get,lookup,dir,frames,owned);
            if(!at||owned.some(([u,n])=>over(t,size,u,n)||rows.some(r=>
                over(r.physical,frames[r.variant].bytes,u,n)||over(r.data,8,u,n))))continue;
            variants.push({...at,owned});
            if(variants.length>1)break;
        }
        if(variants.length===1){
            const {at,target}=variants[0];
            sites.set(ROM+at,word(3,"R[2]+3","readProvedCartByte","variant","rb"));
            const task=activeTaskFrames(target,draw),allData=[[t,size],...frames.map(f=>[f.start,f.n]),
                ...rows.flatMap(r=>[[r.physical,frames[r.variant].bytes],[r.data,8]])];
            const separateFrames=frames.every((f,i)=>
                !frames.slice(i+1).some(q=>over(f.start,f.n,q.start,q.n))&&
                !spans.slice(0,-frames.length).some(([u,n])=>over(f.start,f.n,u,n)));
            if(task&&separateFrames&&!task.spans.some(([u,n])=>allData.some(([v,m])=>over(u,n,v,m)))){
                // Closing is a separately matched winner. Reusing a task
                // writer or choosing another +3 load alone proves nothing.
                const opening=variants[0],closing=[];
                for(let s=Math.max(HEADER,at-42-0x400);s<=at-42+0x400&&fit(s,82);s+=2){
                    if(s===at-42||h(s)!==0xb570)continue;
                    const owned=[],v=taskVariant(s,get,lookup,dir,null,owned);
                    if(!v||v.target!==target||v.checks.some((p,i)=>p!==opening.checks[i]))continue;
                    const occupied=[...allData,...spans,...opening.owned,...task.spans];
                    const code=owned.slice(0,-1); // common, already verified task writer
                    if(code.some(([u,n])=>occupied.some(([p,m])=>over(u,n,p,m))))continue;
                    const pair=reverseFramePair(v.framePointers,frames,[...occupied,...code]);
                    if(!pair)continue;
                    closing.push({v,pair,code});
                    if(closing.length>1)break;
                }
                if(closing.length===1){
                    const {v,pair,code}=closing[0],site=ROM+v.at;
                    sites.set(site,word(3,"R[2]+3","readProvedCartByte","variant","rb"));
                    reverseVariant={site,wrapper:ROM+v.wrapper,frames:pair};
                    uploadProtected.push(...code,...pair.map(f=>[f.base-ROM,f.byteLength]));
                }
                // Exact draw PUSH spills the worker's frame base at SP+4.
                // The original LDRH resolves the current row, not the
                // terminator. Keep the original FFFF branch and miss.
                const openingFrames=frames.map((f,variant)=>({base:ROM+f.start,variant,
                    offsets:Array.from({length:(f.n-4)/4},(_,i)=>h(f.start+i*4+2)),
                    delays:Array.from({length:f.n/4},(_,i)=>b(f.start+i*4))}));
                // The reverse publisher proves the same writer/worker and
                // exact per-role reversed active tuples. Expose only their
                // new cursors; physical graphics windows stay identical.
                const reverseFrames=(reverseVariant?.frames??[]).map((f,variant)=>({base:f.base,variant,
                    offsets:f.offsets,delays:[...f.delays,0]}));
                const typed=normalizeTileTransitionFrameAliases([...openingFrames,...reverseFrames])??openingFrames;
                sites.set(ROM+draw+10,tileTransitionOffsetLane(dir,rows.length,typed,task.link));
                // Reuse the proved frame backing only for the original
                // second LDRH. The next original +4 pointer is not this lane.
                sites.set(ROM+draw+36,tileTransitionOffsetLane(dir,rows.length,typed,task.link,true));
                // Keep the second original LDRH and the following
                // source address arithmetic unchanged. The row pointer
                // supports no other resource reads or transfer authority.
                if(exact(draw+36,0x8869,0x6860,0x1840)){
                    sites.set(ROM+draw+38,tileTransitionGraphicsPointerLane(dir,rows,typed,task.link));
                }
                const upload=call(draw+42),swi=call(upload+6),dest=lit(upload+2,1);
                if(dest&&exact(draw+36,0x8869,0x6860,0x1840)&&exact(upload,0xb500)&&
                    exact(upload+4,0x2240)&&exact(upload+10,0xbc01,0x4700)&&exact(swi,0xdf0c,0x4770)){
                    const routes=[];
                    for(const [i,row] of rows.entries()){
                        for(const frame of typed)if(frame.variant===row.variant)
                            for(const [j,offset] of frame.offsets.entries())if(offset!==65535){
                                routes.push({row:dir+i*12,frameBase:frame.base,frame:frame.base+j*4,source:row.graphics+offset});
                            }
                    }
                    const transfer={site:ROM+swi,link:(ROM+upload+10)|1,drawLink:(ROM+draw+46)|1,
                        outerLink:task.link,destination:dest.v,routes};
                    uploadCandidates.push(transfer);
                    // Reached through the wrapper's POP/BX return, but
                    // independent of the previously copied source/pixels.
                    if(exact(draw+46,0x68a3,0x1c20,0x1c31,0x1c3a))
                        sites.set(ROM+draw+46,tileTransitionAttrsPointerLane(dir,rows,typed,transfer));
                    uploadProtected.push(...task.spans,[dest.a,4],[upload,14],[swi,4]);
                }
                if(exact(draw+46,0x68a3,0x1c20,0x1c31,0x1c3a)&&call(draw+54)===mix&&
                    exact(mix,0xb570,0xb084,0x1c0d,0x1c16,0x1c1c,0x78c0)){
                    const mixLink=(ROM+draw+58)|1;
                    sites.set(ROM+mix+10,tileTransitionMixVariantLane(dir,rows,typed,{
                        mixLink,outerLink:task.link}));
                    const first=firstAttrCalls(mix);
                    if(first&&uploadCandidates.some(g=>g.drawLink===((ROM+draw+46)|1))){
                        const protectedSpans=[...spans,...task.spans,[t,size],[mix,82],
                            ...rows.map(r=>[r.physical,frames[r.variant].bytes])];
                        const owned=rows.flatMap((r,i)=>protectedSpans.some(([x,n])=>over(r.data,8,x,n))||
                            rows.some(q=>q.data!==r.data&&over(r.data,8,q.data,8))?[]:[{row:dir+12*i,attrs:r.attrs}]);
                        const low=ROM+first.fields+12,high=ROM+first.fields+42;
                        if(owned.length&&!sites.has(low)&&!sites.has(high)){
                            const id=attrCandidates.length;
                            attrCandidates.push({mixLink,outerLink:task.link,links:first.links,frames:typed,rows:owned});
                            sites.set(low,`R[0]=NativeWorldLayout.tileTransitionFirstAttrs${id}(g,R,0);`);
                            sites.set(high,`R[0]=NativeWorldLayout.tileTransitionFirstAttrs${id}(g,R,4);`);
                        }
                    }
                }
                if(task.continuation&&!allData.some(([v,m])=>over(task.worker+38,60,v,m))){
                    sites.set(ROM+task.worker+50,tileTransitionDelayLane(dir,rows.length,typed,task.returnLink,task.taskBase,false));
                    sites.set(ROM+task.worker+74,tileTransitionDelayLane(dir,rows.length,typed,task.returnLink,task.taskBase,true));
                }
                // Separate FFFF restore read, at the exact retired
                // call site and only when its active row is in this table.
                const owned=[],restore=sentinelRestore(draw,get,owned);
                if(restore&&!owned.some(([u,n])=>allData.some(([v,m])=>over(u,n,v,m)))){
                    const variant=word(3,"R[0]+3","readProvedCartByte","variant","rb");
                    sites.set(ROM+restore.site,`if(R[14]==${hexLiteral(restore.link)}){${variant}}else R[0]=g.rb(R[0]+3);`);
                }
            }
        }
        plans.push(reverseVariant?{dir,lookup,rows,reverseVariant}:{dir,lookup,rows});
        uploadProtected.push(...spans,[t,size],...rows.map(r=>[r.data,8]));
        if(plans.length>8)return {sites:new Map(),plans:[]};
    }
    return {sites,plans,uploadCandidates,uploadProtected,attrCandidates};
}

function prepare(rom){
    const tileTransitions=tileTransitionDirectories(rom);
    const plans=[],sites=tileTransitions.sites,copies=new Map(),targetsBySite=new Map(),tileSources=[],paletteSources=[],h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,2*a.length)&&a.every((op,i)=>h(p+2*i)===op);
    const lit=p=>{const a=((p+4)&~3)+4*(h(p)&255);return ok(a,4)?w(a):null;};
    const jump=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const ptr=(v,n=4,mask=3)=>!(v&mask)&&ok(v-ROM,n);
    // Follow register provenance from the independently established
    // mutable header. Each instruction uses the live pointer, and unknown
    // control flow or an overwritten alias ends the proof.
    function headerConsumers(headers,getter,i,hasEvents,rows){
        const found=new Map(),preserves=require("./sprite-layout").preservesArgument;
        const seeds=[],returns=new Set([getter]),links=[];
        for(const p of find(rom,0xf800,0xf000,HEADER,rom.length-3)){
            const q=jump(p);if(ok(q,2))links.push([p,q]);
        }
        // A straight-line adapter may prepare the two map indices and
        // then return the proved getter's r0 unchanged. Verify the whole
        // local entry/exit so a conditional call is not treated as a
        // function-wide return type.
        for(let round=0;round<2;round++){
            const more=new Set();
            for(const [p,q] of links){
                if(!returns.has(q)||!ok(p+4,4))continue;
                for(let a=p-2;a>=Math.max(HEADER,p-36);a-=2){
                    const op=h(a),shape=op&0xf800;
                    if((op&0xff00)===0xb500&&!(op&15)){
                        const saved=op&255,k=p+4+(saved?2:0);
                        if((!saved||eq(p+4,[0xbc00|saved]))&&
                            [[0xbc02,0x4708],[0xbc04,0x4710],[0xbc08,0x4718]].some(x=>eq(k,x)))
                            more.add(a);
                        break;
                    }
                    if(shape===0x4800){
                        const pool=((a+4)&~3)+4*(op&255);
                        if(!ok(pool,4)||pool<p+8&&pool>=a)break;
                    }else if(![0x0000,0x0800,0x1000,0x1800,0x2000,0x6800,0x7800,0x8800].includes(shape)&&
                        (op&0xfe00)!==0x5600&&(op&0xfe00)!==0x5e00)break;
                }
            }
            if(more.size>48)break;
            for(const f of more)returns.add(f);
        }
        for(const p of find(rom,0xf800,0x4800,HEADER,rom.length-4)){
            if(headers.has(lit(p)))seeds.push({at:p+2,r:h(p)>>>8&7,kind:1});
        }
        for(const [p,q] of links){
            if(returns.has(q))seeds.push({at:p+4,r:0,kind:3});
        }
        for(const {at,r,kind} of seeds){
            const entry=Array(16).fill(0),flow=new Map(),work=[];
            entry[r]=kind;
            const put=(p,values)=>{
                if(p<at||p>=at+256||!ok(p,2))return;
                const old=flow.get(p),next=old===undefined?values:values.map((v,k)=>v===old[k]?v:0);
                if(old===undefined||next.some((v,k)=>v!==old[k])){flow.set(p,next);work.push(p);}
            };
            put(at,entry);
            for(let i=0;i<work.length;i++){
                const a=work[i],alias=flow.get(a),op=h(a),form=op&0xf800,d=op&7,r=op>>>3&7,field=op>>>6&31;
                if(form===0xf000&&ok(jump(a),2)){
                    const after=alias.map((v,k)=>k<4||k===12?0:v);
                    if(returns.has(jump(a)))after[0]=3;
                    put(a+4,after);continue;
                }
                if((op&0xf000)===0xd000&&(op&0x0f00)<0x0e00){
                    put(a+2,alias);put(a+4+((op<<24)>>23),alias);continue;
                }
                if(form===0xe000){put(a+4+((op<<21)>>20),alias);continue;}
                if((op&0xe000)===0xe000||(op&0xf000)===0xd000||(op&0xff00)===0xbd00||
                    (op&0xfc00)===0x4400&&((op>>>8&3)===3||((op&7)|(op>>>4&8))===15))continue;
                const after=alias.slice();
                if(form===0x6800){
                    const owner=alias[r];
                    after[d]=(owner===1||owner===3)?field===0?4:hasEvents&&field===1?2:0:
                        owner===4&&field===2?5:owner===2&&field>=2&&field<=4&&rows[field-2]?field+4:0;
                }
                else if(form===0x7800||form===0x8800)after[d]=0;
                else if(form===0x4800)after[op>>>8&7]=headers.has(lit(a))?1:0;
                else if((op&0xffc0)===0x1c00||(op&0xffc0)===0)after[d]=alias[r];
                else if((op&0xff00)===0x4600)after[d|(op>>>4&8)]=alias[op>>>3&15];
                else if((op&0xfe00)===0x1800){
                    const left=alias[r],right=alias[op>>>6&7];
                    after[d]=left>=5&&right===0?left:left===0&&right>=5?right:0;
                }
                else if((op&0xfe00)===0x1c00)after[d]=alias[r]>=6?alias[r]:0;
                else if((op&0xf800)===0x3000){const d=op>>>8&7;if(alias[d]<6)after[d]=0;}
                else for(let k=0;k<16;k++)if(alias[k]&&!preserves(op,k))after[k]=0;
                put(a+2,after);
            }
            for(const [a,alias] of flow){
                const op=h(a),form=op&0xf800,d=op&7,r=op>>>3&7,field=op>>>6&31;
                if(form===0x6800){
                    if(hasEvents&&alias[r]===2&&field>=1&&field<=4)
                        found.set(ROM+a,`R[${d}]=NativeWorldLayout.eventPointer${i}(g,R[${r}],${field-1});`);
                    if(alias[r]===3&&field<7)
                        found.set(ROM+a,`R[${d}]=NativeWorldLayout.field${i}(g,R[${r}]+${4*field});`);
                    if(alias[r]===4&&field<6)
                        found.set(ROM+a,`R[${d}]=NativeWorldLayout.layoutInfo${i}(g,R[${r}],${4*field},4);`);
                    if(alias[r]===7||alias[r]===8)
                        found.set(ROM+a,`R[${d}]=NativeWorldLayout.${alias[r]===7?"coordEvent":"background"}${i}(g,R[${r}]+${4*field},4);`);
                }else if(form===0x7800||form===0x8800){
                    if(hasEvents&&form===0x7800&&alias[r]===2&&field<4)
                        found.set(ROM+a,`R[${d}]=NativeWorldLayout.eventCount${i}(g,R[${r}],${field});`);
                    if(alias[r]===4&&form===0x7800&&(field===24||field===25))
                        found.set(ROM+a,`R[${d}]=NativeWorldLayout.layoutInfo${i}(g,R[${r}],${field},1);`);
                    if(alias[r]===5&&form===0x8800)
                        found.set(ROM+a,`R[${d}]=NativeWorldLayout.border${i}(g,R[${r}]+${2*field});`);
                    if(alias[r]>=6&&alias[r]<=8){
                        const step=form===0x7800?1:2,fun=["warp","coordEvent","background"][alias[r]-6];
                        found.set(ROM+a,`R[${d}]=NativeWorldLayout.${fun}${i}(g,R[${r}]+${step*field},${step});`);
                    }
                    if(alias[r]===3&&field*(form===0x7800?1:2)<28){
                        const step=form===0x7800?1:2,fn=step===1?"fieldByte":"fieldHalf";
                        found.set(ROM+a,`R[${d}]=NativeWorldLayout.${fn}${i}(g,R[${r}]+${step*field});`);
                    }
                }
            }
        }
        return found;
    }
    for(const p of find(rom,0xffff,0x6808,HEADER+16,rom.length-3)){
        const f=p-16;
        if(!eq(f,[0x0400,0x0409])||(h(f+4)&0xff00)!==0x4a00||
            !eq(f+6,[0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770]))continue;
        const base=lit(f+4),table=base-ROM;
        if(!ptr(base,12)||table<f+20&&table+12>f)continue;
        const readers=[];
        for(const q of find(rom,0xffff,0xc14c,HEADER+34,rom.length-15)){
            const a=q-34;
            if(!eq(a,[0xb570])||!ok(a,54)||(h(a+2)&0xff00)!==0x4c00||(h(a+4)&0xff00)!==0x4d00||
                !eq(a+6,[0x6829,0x2004,0x5608,0x0400,0x0c00,0x7949,0x0609,0x1609,0x0409,0x0c09])||
                jump(a+26)!==f||!eq(a+30,[0x1c21,0xc84c,0xc14c,0xc84c,0xc14c,0x6800,0x6008])||
                !eq(a+44,[0x6829,0x8a60,0x8648]))continue;
            const ram=lit(a+2),slot=lit(a+4);
            if(ram===null||slot===null||(ram|slot)&3||
                !(ram>=0x02000000&&ram+28<=0x02040000||ram>=0x03000000&&ram+28<=0x03008000)||
                !(slot>=0x02000000&&slot+4<=0x02040000||slot>=0x03000000&&slot+4<=0x03008000))continue;
            readers.push(a);
        }
        if(!readers.length)continue;
        const groups=[],offsets=[],first=w(table),firstOff=first-ROM;
        if(!ptr(first)||firstOff>=table)continue;
        let ended=false;
        for(let i=0;i<=128&&ok(table+4*i,4);i++){
            const v=w(table+4*i);
            if(!ptr(v)||v>=base){
                ended=i>=2&&i<=128&&(v===0||v<=1024);
                break;
            }
            if(v<first||i&&v<=offsets.at(-1))break;
            offsets.push(v);
        }
        if(!ended)continue;
        const headerBegin=w(firstOff),records=[],layouts=new Map();
        if(!ptr(headerBegin,28)||headerBegin>=first||((first-headerBegin)%28))continue;
        let addr=headerBegin,valid=true;
        for(let i=0;i<offsets.length&&valid;i++){
            const col=offsets[i],end=offsets[i+1]??base,len=(end-col)/4;
            if(len<1||len>128||records.length+len>1024){valid=false;break;}
            groups.push(records.length);
            for(let j=0;j<len;j++){
                const value=w(col-ROM+4*j),a=value-ROM;
                if(value!==addr||!ptr(value,28)||addr+28>first){valid=false;break;}
                const layout=w(a),events=w(a+4),script=w(a+8),connections=w(a+12);
                if(!ptr(layout,28)||layout>=headerBegin||!ptr(events,16)||!ptr(script,1,0)||
                    !!connections&&!ptr(connections,8)||h(a+18)===0){valid=false;break;}
                if(!layouts.has(layout)){
                    const q=layout-ROM,x=w(q),y=w(q+4),bw=rom.readUInt8(q+24),bh=rom.readUInt8(q+25);
                    if(x<1||y<1||x*y>0x5000||bw<1||bw>8||bh<1||bh>8||
                        !ptr(w(q+8),2*bw*bh,1)||!ptr(w(q+12),2*x*y,1)||!ptr(w(q+16),8)||!ptr(w(q+20),8)){
                        valid=false;break;
                    }
                    layouts.set(layout,{width:x,height:y,bw,bh,border:w(q+8),tiles:w(q+12),primary:w(q+16),secondary:w(q+20)});
                }
                records.push([layout,events,script,connections,h(a+16)|(h(a+18)<<16),w(a+20),w(a+24)]);
                addr+=28;
            }
        }
        if(!valid||addr!==first||records.length<3||plans.length>=4)continue;
        // A connection reader proves the two descriptor fields, the signed
        // count guard, and the 12-byte induction. Its row adapter must pass
        // the two destination bytes to this exact world header getter.
        const connectionReaders=[],connectionDescriptors=new Map(),connectionRows=new Map();
        for(const a of find(rom,0xffff,0x68f0,HEADER+12,rom.length-125)){
            const k=a-12,child=jump(k+32);
            if(!eq(k,[0xb5f0,0x1c06])||(h(k+4)&0xff00)!==0x4a00||
                (h(k+6)&0xff00)!==0x4800||
                !eq(k+8,[0x6800,0x6010,0x68f0,0x2800,0xd038,0x6801,0x6845,
                    0x2900,0xdd34,0x1c14,0x1c0f,0x1c28])||
                !eq(k+36,[0x1c01,0x686a,0x7828,0x2802,0xd013,0x2802,0xdc06,
                    0x2801,0xd009,0xe021])||
                !eq(k+120,[0x4308,0x7020,0x3f01,0x350c,0x2f00,0xd1cc,0xbcf0,0xbc01,0x4700])||
                !eq(child,[0xb500,0x7a02,0x7a41,0x1c10])||jump(child+8)!==f||
                !eq(child+12,[0xbc02,0x4708]))continue;
            // The proved row adapter returns the destination header in
            // r0, moved to r1 before the four-way direction dispatch.
            const geometry=[];
            if(eq(k+64,[0x2803,0xd00e,0x2804,0xd012,0xe018])){
                const variants=[
                    [76,[0x1c03,0x1c0d,0x2d00,0xd026,0x6828,0x6804,0x3207,0x6818,0x6840,0x1dc7],12,[[14,4,0]], [20,4]],
                    [88,[0x1c0d,0x2d00,0xd024,0x6828,0x6804,0x6840,0x3207,0x1fc7],10,[[12,4,0],[14,0,4]]],
                    [100,[0x1c0d,0x2d00,0xd024,0x6828,0x6801,0x6844,0x3207,0x1fcf],10,[[12,1,0],[14,4,4]]],
                    [112,[0x1c03,0x1c0d,0x2d00,0xd025,0x6828,0x6844,0x6818,0x6800,0x1dc7],12,[[14,4,4]], [18,0]],
                ];
                for(const [off,body,header,fields,current] of variants){
                    const at=jump(k+off);
                    if(eq(k+off-2,[0x1c30])&&eq(k+off+4,[0x7820,0x2100|1<<((off-76)/12)])&&
                       eq(at,[0xb5f0,0xb083,...body]))
                        geometry.push({at,header,fields,current});
                }
            }
            // Only link the shared rectangle reader when all four exact
            // direction tails forward their unchanged saved linked header.
            let rectangle=-1;
            if(geometry.length===4){
                const tails=[
                    [86,[0x1c23,0x2000,0x9000,0x9301,0x2007,0x9002,0x1c10,0x1c39,0x1c2a,0x1c33]],
                    [80,[0xda00,0x1c23,0x9700,0x9301,0x2007,0x9002,0x1c10,0x2100,0x1c2a,0x1c33]],
                    [80,[0xda00,0x1c23,0x9600,0x2007,0x9001,0x9302,0x2000,0x1c11,0x1c2a,0x1c3b]],
                    [84,[0xda00,0x1c23,0x9600,0x2008,0x9001,0x9302,0x1c38,0x1c11,0x1c2a,0x2300]]
                ];
                const target=jump(geometry[0].at+tails[0][0]);
                if(eq(target,[0xb5f0,0x4647,0xb480,0x9d06,0x6814,0x6827,0x1c3a,0x436a,0x18d2,0x0052,0x68e3,0x189e])&&
                   tails.every(([call,ops],j)=>{
                       const at=geometry[j].at;
                       return eq(at+call-20,ops)&&jump(at+call)===target&&eq(at+call+4,[0xb003,0xbcf0,0xbc01,0x4700]);
                   }))rectangle=target;
            }
            connectionReaders.push({k,child,geometry,rectangle});
        }
        if(connectionReaders.length){
            const descriptorBases=new Set(records.map(row=>row[3]).filter(Boolean)),intervals=[];
            for(const base of descriptorBases)intervals.push([base,base+8]);
            // The first small non-pointer only delimits discovery; it
            // is not owned by the group vector and may begin another record.
            intervals.push([headerBegin,first],[first,base+4*offsets.length]);
            for(const {k,child} of connectionReaders){
                intervals.push([ROM+k,ROM+k+138],[ROM+child,ROM+child+16]);
            }
            const candidates=[];
            for(const c of descriptorBases){
                const a=c-ROM,count=w(a),rows=w(a+4);
                if(count<1||count>32||!ptr(rows,count*12)||intervals.some(([lo,hi])=>rows<hi&&lo<rows+count*12))continue;
                const data=[];
                for(let j=0;j<count;j++){
                    const r=rows+j*12,q=r-ROM,dir=w(q),offset=w(q+4),dest=w(q+8),group=dest&255,map=(dest>>>8)&255;
                    if(dir<1||dir>4||(dest>>>16)!==0||group>=groups.length||
                       map>=(groups[group+1]??records.length)-groups[group])break;
                    data.push([r,dir,offset,dest]);
                }
                if(data.length===count)candidates.push({c,count,rows,data,end:rows+count*12});
            }
            for(const v of candidates){
                if(candidates.some(u=>u.rows<v.end&&v.rows<u.end&&(u.rows-v.rows)%12!==0))continue;
                connectionDescriptors.set(v.c,[v.count,v.rows]);
                for(const [r,dir,offset,dest] of v.data)connectionRows.set(r,[dir,offset,dest]);
            }
        }
        const connectionHeaders=new Map(),connectionLayouts=new Map();
        for(const [, ,dest] of connectionRows.values()){
            const record=groups[dest&255]+(dest>>>8&255),address=headerBegin+28*record,layout=records[record][0],
                {width,height,tiles}=layouts.get(layout);
            connectionHeaders.set(address,[layout]);
            connectionLayouts.set(layout,[width,height,tiles]);
        }
        // An independent one-based lookup may carry the rest of the
        // layout vector, including explicitly empty slots. Every header
        // ID must refer to the identical layout, not just a valid pointer.
        let layoutVector=null;
        for(const reader of readers){
            const get=jump(reader+50),slot=lit(reader+4);
            if(!ok(get,38)||!eq(get,[0xb500])||(h(get+2)&0xff00)!==0x4800||lit(get+2)!==slot||
                !eq(get+4,[0x6800,0x8e41,0x2900,0xd103,0x2000,0xe006])||
                (h(get+20)&0xff00)!==0x4800||
                !eq(get+22,[0x3901,0x0089,0x1809,0x6808,0xbc02,0x4708]))continue;
            const start=lit(get+20),len=(headerBegin-start)/4;
            if(start===null||len<1||len>1024||!Number.isInteger(len)||!ptr(start,len*4)||
                records.some(row=>{const id=row[4]>>>16;return id>len||w(start-ROM+4*(id-1))!==row[0];}))continue;
            const values=Array.from({length:len},(_,i)=>w(start-ROM+4*i));
            if(values.some(v=>v!==0&&!ptr(v,28)))continue;
            layoutVector={start,values,get:get+28};
            break;
        }
        // Each referenced event descriptor has four count/pointer
        // pairs. Inventory the descriptors as a family, and enable a
        // consumer only when it reaches the same mutable header arena.
        const eventReaders=[],events=new Map(),headers=new Set(readers.map(a=>lit(a+2)));
        function objectShape(a){
            const target=jump(a+70);
            return eq(a+52,[0x28ff,0xd159,0x7a14,0x7b15,0x9500,0x7b92,0x9201,0x1c10,0x1c29])&&
                eq(target,[0x0400,0x0409])&&eq(target+6,[0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770])&&
                (h(target+4)&0xff00)===0x4a00&&ptr(lit(target+4));
        }
        for(const q of find(rom,0xffff,0x4581,HEADER+24,rom.length-26)){
            const a=q-24;
            if(!eq(a,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb082,0x2000,0x4681,0x4680])||
                (h(a+18)&0xff00)!==0x4900||!headers.has(lit(a+18))||
                !eq(a+20,[0x6848,0x7800,0x4581,0xd300,0xe085])||
                (h(a+30)&0xff00)!==0x4a00||!eq(a+32,[0x4692])||(h(a+34)&0xff00)!==0x4b00||
                lit(a+34)!==lit(a+18)||!eq(a+36,[0x6858,0x6841,0x464c,0x0060,0x4448,0x00c7,0x187a,0x7890]))continue;
            const old=jump(a+70)===f;
            if(old||objectShape(a))eventReaders.push(a);
        }
        if(eventReaders.length){
            for(const row of records){
                const key=row[1],q=key-ROM;
                if(events.has(key))continue;
                if(!ptr(key,20)){events.clear();break;}
                const counts=Array.from({length:4},(_,i)=>rom.readUInt8(q+i));
                const pointers=Array.from({length:4},(_,i)=>w(q+4+4*i));
                if(counts.some((count,i)=>count>128||(!count)!==(!pointers[i])||
                    count&&!ptr(pointers[i],count*4))){
                    events.clear();break;
                }
                events.set(key,{counts,pointers});
            }
        }
        // This consumer computes 24 * index from the proved object-event
        // count, then reads graphics and narrow placement fields. Never
        // export whole records or grant access to unrelated consumers.
        const objectReaders=eventReaders.filter(objectShape),objectFields=new Map(),objectRows=new Map(),objectCopies=[];
        // The ordinary fall-through branch copies one bounded 24-byte record to
        // a live RAM workspace. Its clone sibling uses a different map getter
        // and deliberately does not authorize either of its own loads.
        for(const a of objectReaders){
            const b=a+236,slot=lit(a+30),header=lit(a+18);
            const body=[0x4650,0x6801,0x4643,0x0058,0x4440,0x00c0,0x1809];
            if(!Number.isInteger(slot)||(slot&3)||
                !(slot>=0x02000000&&slot<0x02040000||slot>=0x03000000&&slot<0x03008000)||
                !eq(b,body)||!eq(b+18,[0x1909,0x1c10,0xc864,0xc164,0xc838,0xc138])||
                (h(b+14)&0xff00)!==0x2400||(h(b+16)&0xf83f)!==0x0024)continue;
            const shift=(h(b+16)>>>6)&31,offset=(h(b+14)&255)*2**shift;
            if(offset<4||offset>0x4000||(offset&3))continue;
            objectCopies.push({b,slot,header,offset});
        }
        if(events.size&&objectReaders.length){
            const groups=new Map(),intervals=[];
            for(const [address,{counts,pointers}] of events){
                intervals.push([address,20]);
                for(const [i,width] of [[1,8],[2,16],[3,12]])if(counts[i])intervals.push([pointers[i],counts[i]*width]);
                if(!counts[0])continue;
                const start=pointers[0],count=counts[0];
                if(!groups.has(start))groups.set(start,count);
                else if(groups.get(start)!==count)groups.set(start,0);
            }
            const sorted=[...groups].filter(([,n])=>n).sort((a,b)=>a[0]-b[0]);
            for(const [i,[start,count]] of sorted.entries()){
                const end=start+24*count;
                if(!ptr(start,24*count)||(start<first&&end>headerBegin)||
                    i&&sorted[i-1][0]+24*sorted[i-1][1]>start||i+1<sorted.length&&sorted[i+1][0]<end||
                    intervals.some(([at,n])=>at<end&&start<at+n)||
                    objectReaders.some(a=>start<ROM+a+88&&ROM+a<end)||
                    objectCopies.some(({b})=>start<ROM+b+30&&ROM+b<end))continue;
                for(let j=0;j<count;j++){
                    const at=start+24*j;
                    objectFields.set(at,[2,8,12,14].reduce((v,k,n)=>v|rom.readUInt8(at-ROM+k)<<(8*n),0));
                    if(!objectCopies.length)continue;
                    const q=at-ROM,byte=i=>rom.readUInt8(q+i),half=i=>h(q+i),script=w(q+16);
                    // Normal object record: only present semantic lanes. Padding
                    // and a normal discriminator must be proved before copying.
                    if(byte(2)!==0||byte(3)!==0||byte(11)!==0||half(22)!==0||
                        script!==0&&!ptr(script,1,0))continue;
                    objectRows.set(at,{
                        localId:byte(0),graphicsId:byte(1),x:(half(4)<<16)>>16,y:(half(6)<<16)>>16,
                        elevation:byte(8),movement:byte(9),rangeX:byte(10)&15,rangeY:byte(10)>>>4,
                        trainer:half(12),trainerRange:half(14),script,flag:half(20)
                    });
                }
            }
        }
        // A warp scan receives a map header from its signed-position
        // adapter, and the separate destination reader ties the same
        // event column to the mutable world arena and the proved getter.
        const warps=new Map(),warpScans=[],warpDestinations=[];
        if(events.size)for(const q of find(rom,0xffff,0x5ea9,HEADER+58,rom.length-48)){
            const a=q-58;
            if(!eq(a,[0xb5f0,0x1c15])||(h(a+4)&0xff00)!==0x4800||!headers.has(lit(a+4))||
                !eq(a+6,[0x6840,0x0609,0x160f,0x00fe,0x6880,0x1984,0x79a0,0x287f,0xd105,0x7960])||
                !ok(jump(a+26),2)||!eq(a+30,[0xe027])||
                !eq(a+36,[0x2007,0x5620,0x2106,0x5661,0x2205,0x56a2])||!ok(jump(a+48),2)||
                !eq(a+52,[0x2100,0x5e68,0x2202,0x5ea9])||!ok(jump(a+60),2)||
                !eq(a+64,[0x79e0,0x79a1])||jump(a+68)!==f||
                !eq(a+72,[0x6841,0x7960,0x6889,0x00c0,0x1840,0x7980,0x287f,0xd10b,0x1870,0x7940]))continue;
            warpDestinations.push(a);
        }
        if(warpDestinations.length)for(const p of find(rom,0xffff,0x6840,HEADER+14,rom.length-58)){
            const a=p-14;
            if(!eq(a,[0xb570,0x0409,0x0c0e,0x0412,0x0c15,0x061b,0x0e1c,0x6840,0x6881,0x7843,0x2200,
                0x429a,0xda11,0x8808,0x42b0,0xd10a,0x8848,0x42a8,0xd107,0x7908,0x42a0,0xd001,0x2800,
                0xd102,0x0610,0x1600,0xe005,0x3201,0x3108,0x429a,0xdbed,0x2001,0x4240,0xbc70,0xbc02,0x4708]))continue;
            for(const q of find(rom,0xf800,0xf000,HEADER+22,rom.length-14)){
                if(jump(q)!==a||!eq(q-22,[0xb500,0x1c0b,0x8819,0x3907,0x0409,0x0c09,0x885a,0x3a07,0x0412,0x0c12,0x791b])||
                    !eq(q+4,[0x0600,0x1600,0xbc02,0x4708]))continue;
                warpScans.push(a);break;
            }
            if(warpScans.length>=16)break;
        }
        if(warpScans.length){
            const groups=new Map();
            for(const {counts,pointers} of events.values()){
                if(!counts[1])continue;
                const a=pointers[1],count=counts[1],same=groups.get(a);
                if(!ptr(a,8*count)||a<first&&a+8*count>headerBegin||same!==undefined&&same!==count){groups.clear();break;}
                groups.set(a,count);
            }
            const sorted=[...groups].sort((a,b)=>a[0]-b[0]),descriptors=[...events.keys()].sort((a,b)=>a-b);
            for(const [i,[a,count]] of sorted.entries()){
                const q=a-ROM,end=a+8*count;
                if(i&&a<sorted[i-1][0]+8*sorted[i-1][1]||descriptors.some(d=>d<end&&d+20>a)){
                    warps.clear();break;
                }
                for(let j=0;j<count;j++){
                    const k=q+8*j,packed=w(k),dest=w(k+4),x=(packed<<16)>>16,y=packed>>16;
                    if(Math.abs(x)>2047||Math.abs(y)>2047){warps.clear();break;}
                    warps.set(a+8*j,[packed,dest]);
                }
                if(!warps.has(a)||!warps.has(end-8)){warps.clear();break;}
            }
        }
        // Spatial interaction records use a different width from warps.
        // Prove two independent callers, including one which dispatches
        // the verified type byte before using script or packed data.
        const backgrounds=new Map(),backgroundSites=new Map(),backgroundRoots=new Set();
        if(events.size)for(const p of find(rom,0xffff,0x6904,HEADER+16,rom.length-64)){
            const a=p-16;
            if(!eq(a,[0xb5f0,0x0409,0x0c0f,0x0412,0x0c16,0x061b,0x0e1d,0x6840,0x6904,0x78c3,0x2200,
                0x429a,0xd215,0x0050,0x1880,0x0080,0x1901,0x8808,0x42b8,0xd109,0x8848,0x42b0,0xd106,0x7908,
                0x42a8,0xd001,0x2800,0xd101,0x1c08,0xe005,0x1c50,0x0600,0x0e02,0x429a,0xd3e9,0x2000,0xbcf0,0xbc02,0x4708]))continue;
            const uses=[],kinds=new Set();
            for(const q of find(rom,0xf800,0xf000,HEADER+22,rom.length-232)){
                if(jump(q)!==a||(h(q-22)&0xff00)!==0x4c00||!headers.has(lit(q-22))||
                    !eq(q-20,[0x8801,0x3907,0x0409,0x0c09,0x8842,0x3a07,0x0412,0x0c12,0x7903,0x1c20]))continue;
                if(eq(q+4,[0x1c05,0x2d00,0xd02a,0x68a8,0x2800,0xd105])&&
                    eq(q+36,[0x0600,0x0e02,0x7968,0x2807,0xd852,0x0080])&&
                    [118,134,146,158].every((d,i)=>eq(q+d,[0x68a8,0x2100|[3,0,1,2][i]]))&&
                    eq(q+224,[0x68a8,0xbcf0,0xbc02,0x4708])){
                    uses.push([q+40,0,5,5,1],...[10,118,134,146,158,224].map(d=>[q+d,0,5,8,4]));
                    kinds.add(0);
                }else if(eq(q+4,[0x2800,0xd103,0x2000,0xe005])&&eq(q+16,[0x6880,0x2800,0xd100])){
                    uses.push([q+16,0,0,8,4]);kinds.add(1);
                }
            }
            if(kinds.size!==2||uses.length>=64)continue;
            const groups=new Map(),rows=new Map(),scripts=new Set(),descriptors=[...events.keys()];
            let valid=true;
            for(const {counts,pointers} of events.values()){
                const b=pointers[3],n=counts[3];
                if(!n)continue;
                if(!ptr(b,12*n)||b<first&&b+12*n>headerBegin||
                    groups.has(b)&&groups.get(b)!==n){valid=false;break;}
                groups.set(b,n);
            }
            const ordered=[...groups].sort((a,b)=>a[0]-b[0]);
            for(const [i,[b,n]] of ordered.entries()){
                const end=b+12*n;
                if(!valid||i&&b<ordered[i-1][0]+12*ordered[i-1][1]||descriptors.some(d=>d<end&&d+20>b)){
                    valid=false;break;
                }
                for(let j=0;j<n;j++){
                    const addr=b+12*j,off=addr-ROM,xy=w(off),tag=w(off+4),data=w(off+8),kind=tag>>>8&255;
                    if(Math.abs((xy<<16)>>16)>2047||Math.abs(xy>>16)>2047||(tag>>>16)!==0||kind>7||
                        (kind!==7&&data!==0&&!ptr(data,1,0))){valid=false;break;}
                    rows.set(addr,[xy,tag,data]);if(kind!==7&&data)scripts.add(data);
                }
            }
            if(!valid||!rows.size||rows.size>4096)continue;
            for(const r of rows)backgrounds.set(...r);
            for(const s of scripts)backgroundRoots.add(s);
            backgroundSites.set(a+16,{descriptor:"pointer",reg:4,ptr:0});
            backgroundSites.set(a+18,{descriptor:"count",reg:3,ptr:0});
            for(const [d,field,n] of [[34,0,2],[40,2,2],[46,4,1]])uses.push([a+d,0,1,field,n]);
            for(const [p,reg,ptr,delta,width] of uses)backgroundSites.set(p,{reg,ptr,delta,width});
            break;
        }
        // Coordinate-trigger rows have a separate 16-byte stride and
        // a variable/value or weather branch before the script return.
        const coordinates=new Map(),coordinateRoots=new Set(),coordinateScans=[];
        if(events.size)for(const p of find(rom,0xffff,0x68c1,HEADER+30,rom.length-73)){
            const a=p-30;
            if(!eq(a,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x0409,0x0c09,0x468a,0x0412,0x0c12,0x4691,
                0x061b,0x0e1b,0x4698,0x6840,0x68c1,0x7887,0x2600,0x42be,0xda16,0x1c0d,0x1c2c,
                0x8820,0x4550,0xd10c,0x8860,0x4548,0xd109,0x7920,0x4540,0xd001,0x2800,0xd104,0x1c28])||
                !eq(a+72,[0x2800,0xd105,0x3410,0x3510,0x3601,0x42be,0xdbea,0x2000,0xbc38,0x4698,
                    0x46a1,0x46aa,0xbcf0,0xbc02,0x4708]))continue;
            const handler=jump(a+68);
            if(!eq(handler,[0xb510,0x1c04,0x2c00,0xd016,0x68e1,0x2900,0xd103,0x79a0])||
                !ok(jump(handler+16),2)||!eq(handler+20,[0xe00f,0x88e0,0x2800,0xd009,0x88e0])||
                !ok(jump(handler+30),2)||!eq(handler+34,[0x0400,0x0c00,0x7a21,0x4288,0xd104,0x68e0,0xe003,0x1c08])||
                !ok(jump(handler+50),2)||!eq(handler+54,[0x2000,0xbc10,0xbc02,0x4708]))continue;
            const kinds=new Set();
            for(const q of find(rom,0xf800,0xf000,HEADER+24,rom.length-20)){
                if(jump(q)!==a||!eq(q-24,[0xb510])||(h(q-22)&0xff00)!==0x4c00||!headers.has(lit(q-22))||
                    !eq(q-20,[0x8801,0x3907,0x0409,0x0c09,0x8842,0x3a07,0x0412,0x0c12,0x7903,0x1c20]))continue;
                if(eq(q+4,[0x2800,0xd005])&&ok(jump(q+8),2)&&eq(q+12,[0x2001]))kinds.add(0);
                if(eq(q+4,[0xbc10,0xbc02,0x4708]))kinds.add(1);
            }
            if(kinds.size!==2)continue;
            coordinateScans.push({a,handler});
            if(coordinateScans.length>=16)break;
        }
        if(coordinateScans.length){
            const groups=new Map(),spans=[...events.keys()].sort((a,b)=>a-b);let valid=true;
            for(const {counts,pointers} of events.values()){
                const b=pointers[2],n=counts[2];
                if(!n)continue;
                if(!ptr(b,16*n)||b<first&&b+16*n>headerBegin||groups.has(b)&&groups.get(b)!==n){
                    valid=false;break;
                }
                groups.set(b,n);
            }
            const ordered=[...groups].sort((a,b)=>a[0]-b[0]);
            for(const [i,[b,n]] of ordered.entries()){
                const end=b+16*n;
                if(!valid||i&&b<ordered[i-1][0]+16*ordered[i-1][1]||spans.some(d=>d<end&&d+20>b)){
                    valid=false;break;
                }
                for(let j=0;j<n;j++){
                    const addr=b+16*j,p=addr-ROM,xy=w(p),condition=w(p+4),value=w(p+8),script=w(p+12);
                    if(Math.abs((xy<<16)>>16)>2047||Math.abs(xy>>16)>2047||(condition&0xff00)||
                        (value>>>16)!==0||(script!==0&&!ptr(script,1,0))){valid=false;break;}
                    coordinates.set(addr,[xy,condition,value,script]);
                    if(script)coordinateRoots.add(script);
                }
            }
            if(!valid||coordinates.size>4096){coordinates.clear();coordinateRoots.clear();coordinateScans.length=0;}
        }
        // Optional map-indexed resource catalogs use 20-byte records
        // containing a group/map selector and four resource pointers.
        // Cross-check selectors against the entire proved hierarchy.
        const mapResources=new Map(),ramSlots=new Set(readers.map(a=>lit(a+4)));
        for(const q of find(rom,0xffff,0x29ff,HEADER+10,rom.length-124)){
            const a=q-10;
            if(!ok(a,136)||!eq(a,[0xb570,0x2400])||(h(a+4)&0xff00)!==0x4800||
                !eq(a+6,[0x7801,0x1c05,0x29ff,0xd038])||(h(a+14)&0xff00)!==0x4e00||
                !eq(a+16,[0x00a0,0x1900,0x0080,0x1943,0x7819])||(h(a+26)&0xff00)!==0x4800||
                !ramSlots.has(lit(a+26))||!eq(a+28,[0x6802,0x2004,0x5610,0x4281,0xd122,0x7859,0x2005,0x5610,0x4281,0xd11d])||
                !eq(a+108,[0x1c60,0x0400,0x0c04,0x00a0,0x1900,0x0080,0x1940,0x7800,0x28ff,0xd1c7])||
                (h(a+128)&0xff00)!==0x4800||lit(a+128)!==65535||
                !eq(a+130,[0xbc70,0xbc02,0x4708]))continue;
            const start=lit(a+4);
            if(!ptr(start,40)||mapResources.has(start)||mapResources.size>=8)continue;
            let closed=false;
            const keys=[];
            for(let j=0;j<=256&&ok(start-ROM+20*j,20);j++){
                const q0=start-ROM+20*j,g=rom.readUInt8(q0),m=rom.readUInt8(q0+1),
                    r=Array.from({length:4},(_,i)=>w(q0+4+4*i));
                if(g===255&&m===255&&r.every(x=>!x)&&h(q0+2)===0){keys.push(65535);closed=j>=2;break;}
                if(j===256||g>=groups.length||m>=(groups[g+1]??records.length)-groups[g]||h(q0+2)!==0||
                    r.every(x=>!x)||r.some(x=>x!==0&&(!ptr(x,8)||x>=start)))break;
                keys.push(g|(m<<8));
            }
            if(closed)mapResources.set(start,{keys,reader:a,encounters:encounterReaders(rom,start,a,keys)});
        }
        // Map script triggers are short tagged pointer lists. Accept
        // only complete lists from headers already proved above, and
        // retain the interpreter's existing lookup and empty behavior.
        const triggers=new Map(),triggerReaders=[];
        for(const q of find(rom,0xffff,0x6882,HEADER+8,rom.length-54)){
            const a=q-8;
            if(!ok(a,62)||!eq(a,[0xb500,0x0600,0x0e01])||(h(a+6)&0xff00)!==0x4800||
                !headers.has(lit(a+6))||!eq(a+8,[0x6882,0x2a00,0xd002,0x7810,0x2800,0xd103,0x2000,0xe010])||
                !eq(a+28,[0x4288,0xd001,0x3205,0xe7f4,0x3201,0x7810,0x7851,0x0209,0x1840,
                    0x7891,0x0409,0x1840,0x78d1,0x0609,0x1840,0xbc02,0x4708]))continue;
            triggerReaders.push(a);
        }
        if(triggerReaders.length){
            const visited=new Set();
            for(const r of records){
                const start=r[2];
                if(visited.has(start))continue;
                visited.add(start);
                const members=[],tags=new Set();
                let ended=false;
                for(let j=0;j<=7;j++){
                    const addr=start+5*j,q=addr-ROM;
                    if(!ok(q,1))break;
                    const tag=rom.readUInt8(q);
                    if(tag===0){members.push({addr,tag,target:0});ended=true;break;}
                    if(j===7||tag>7||tags.has(tag)||!ok(q,5)||!ptr(w(q+1),1,0))break;
                    tags.add(tag);members.push({addr,tag,target:w(q+1)});
                }
                if(!ended){triggers.clear();break;}
                for(const row of members)triggers.set(row.addr,row);
            }
        }
        // Some map trigger selectors return a conditional record list
        // rather than a script. Prove the caller's tag and the consumer's
        // two variable reads, eight-byte stride, sentinel, and return word.
        const predicates=new Map(),predicateRoots=new Set(),predicateReaders=new Set(),predicateTags=new Set();
        if(triggers.size)for(const q of find(rom,0xffff,0x7831,HEADER+16,rom.length-82)){
            const a=q-16;
            if(!eq(a,[0xb570,0x0600,0x0e00])||!triggerReaders.includes(jump(a+6))||
                !eq(a+10,[0x1c06,0x2e00,0xd005,0x7831,0x7870,0x0200,0x4301,0x2900,0xd101,0x2000,0xe01c,
                    0x3602,0x7835,0x7870,0x0200,0x4305,0x3602,0x1c08])||
                !eq(a+50,[0x1c04,0x1c28])||
                !eq(a+58,[0x0424,0x0400,0x4284,0xd001,0x3604,0xe7e4,0x7830,0x7871,0x0209,
                    0x1840,0x78b1,0x0409,0x1840,0x78f1,0x0609,0x1840,0xbc70,0xbc02,0x4708]))continue;
            const vars=jump(a+46);
            if(vars!==jump(a+54)||!eq(vars,[0xb510,0x0400,0x0c04,0x1c20])||
                !eq(vars+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708]))continue;
            predicateReaders.add(a);
        }
        if(predicateReaders.size)for(const q of find(rom,0xf800,0xf000,HEADER+2,rom.length-13)){
            if(!predicateReaders.has(jump(q))||(h(q-2)&0xff00)!==0x2000||!eq(q+4,[0x2800])||
                ![0xd001,0xd005].includes(h(q+6))||!ok(jump(q+8),2))continue;
            const tag=h(q-2)&255;
            if(tag>=1&&tag<=7)predicateTags.add(tag);
        }
        if(predicateTags.size){
            const visited=new Set(),bytes=new Set();
            for(const {tag,target} of triggers.values()){
                if(!predicateTags.has(tag)||visited.has(target))continue;
                visited.add(target);
                const candidates=[];let sealed=false;
                for(let i=0;i<=32;i++){
                    const a=target+8*i,q=a-ROM;
                    if(!ok(q,2))break;
                    const lhs=h(q);
                    if(!lhs){candidates.push({addr:a,lhs:0,rhs:0,target:0});sealed=true;break;}
                    if(i===32||lhs<0x4000||lhs>=0x8000||!ok(q,8))break;
                    const rhs=h(q+2),child=w(q+4);
                    if(!ptr(child,1,0)||triggers.has(child)||child>=target&&child<target+8*(i+1))break;
                    candidates.push({addr:a,lhs,rhs,target:child});
                }
                if(!sealed||candidates.length<1||predicates.size+candidates.length>4096||
                    candidates.some(r=>r.target>=target&&r.target<candidates.at(-1).addr+2))continue;
                const addresses=candidates.flatMap(r=>Array.from({length:r.lhs?8:2},(_,i)=>r.addr+i));
                if(addresses.some(a=>bytes.has(a)||Array.from({length:5},(_,d)=>triggers.get(a-d))
                    .some((t,i)=>t&&(i===0||t.tag))))continue;
                for(const a of addresses)bytes.add(a);
                for(const r of candidates){
                    predicates.set(r.addr,r);
                    if(r.target)predicateRoots.add(r.target);
                }
            }
        }
        // Closed map-pair scans compare both selectors against the
        // active saved location. Check every tuple against the same
        // previously verified hierarchy, including repeated entries.
        const routePairs=new Map(),routeReaders=[];
        for(const q of find(rom,0xffff,0x8810,HEADER+18,rom.length-84)){
            const a=q-18,loop=a+0x58;
            if(!ok(a,104)||!eq(a,[0xb570,0x2400])||(h(a+4)&0xff00)!==0x4e00||!ramSlots.has(lit(a+4))||
                (h(a+6)&0xff00)!==0x4d00||
                !eq(a+8,[0x6833,0x2104,0x5659])||![0x00a0,0x00e0].includes(h(a+14))||
                !eq(a+16,[0x1942,0x8810,0x4281,0xd11f,0x2005,0x5618,0x8852,0x4290,0xd11a])||
                !eq(loop,[0x1c60,0x0600,0x0e04])||(h(loop+6)&0xff00)!==0x2c00||
                !eq(loop+8,[0xd9d2,0xbc70,0xbc01,0x4700]))continue;
            const start=lit(a+6),at=start-ROM,n=(h(loop+6)&255)+1,stride=1<<(h(a+14)>>>6&31);
            if(n<2||n>128||!ptr(start,stride*n)||at<a+104&&at+stride*n>a||routePairs.size>=16&&!routePairs.has(start)||
                routePairs.has(start)&&routePairs.get(start).stride!==stride)continue;
            const rows=[];
            for(let i=0;i<n;i++){
                const g=h(at+stride*i),m=h(at+stride*i+2);
                if(g>=groups.length||m>=(groups[g+1]??records.length)-groups[g])break;
                rows.push(g|(m<<16));
            }
            if(rows.length!==n||new Set(rows).size<2)continue;
            if(!routePairs.has(start)||routePairs.get(start).rows.length<n)routePairs.set(start,{stride,rows});
            routeReaders.push({a,start,slot:lit(a+4),stride,n});
        }
        // A companion consumer uses the same bounded route bank in reverse:
        // compare the second map and then pass the first map to the proved
        // world getter. Require both columns of every row, not a guess from
        // adjacent map-like words or a new extent based on a runtime index.
        const transitionPairs=new Map(),transitionReaders=[];
        const validMapPair=(g,m)=>g<groups.length&&m<(groups[g+1]??records.length)-groups[g];
        for(const q of find(rom,0xffff,0x8888,HEADER+12,rom.length-25)){
            const a=q-12;
            if(!eq(a,[0x683b,0x2204,0x569a])||(h(a+6)&0xff00)!==0x4900||
                !eq(a+8,[0x00e8,0x1841,0x8888,0x4282])||
                !eq(q+6,[0x2005,0x5618,0x88ca,0x4290])||!eq(q+16,[0x8808,0x8849])||
                !eq(q+24,[0x7d01]))continue;
            const fail1=h(q+4),fail2=h(q+14),skip=q+8+((fail1<<24)>>23);
            if((fail1&0xff00)!==0xd100||(fail2&0xff00)!==0xd100||!ok(skip,2)||skip<q+26||
                skip!==q+18+((fail2<<24)>>23))continue;
            const start=lit(a+6),known=routePairs.get(start),getter=jump(q+20);
            if(known?.stride!==8||!eq(getter,[0x0400,0x0409])||!ok(getter+4,2)||
                (h(getter+4)&0xff00)!==0x4a00||lit(getter+4)!==base||
                !eq(getter+6,[0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770]))continue;
            const matches=routeReaders.filter(r=>r.start===start&&r.stride===8),n=known.rows.length,at=start-ROM,end=at+8*n;
            const literal=((a+10)&~3)+4*(h(a+6)&255);
            if(!matches.length||matches.some(r=>r.n!==n||r.slot!==matches[0].slot)||
                at<q+26&&end>a||at<getter+20&&end>getter||at<literal+4&&end>literal||
                start<base+4*groups.length&&start+8*n>headerBegin||
                [...routePairs].some(([key,v])=>key!==start&&key<start+8*n&&key+v.stride*v.rows.length>start))continue;
            const rows=[];
            for(let i=0;i<n;i++){
                const g=h(at+8*i+4),m=h(at+8*i+6);
                if(!validMapPair(g,m))break;
                rows.push(g|(m<<16));
            }
            if(rows.length!==n)continue;
            transitionPairs.set(start,{outgoing:known.rows,incoming:rows});
            transitionReaders.push({q,start,slot:matches[0].slot});
        }
        // A map-range family stores group, first map, and length. Prove
        // the three-byte row address, both nested loop counters, and the
        // same saved-map receiver before accepting the full range bank.
        const mapRanges=new Map(),rangeReaders=[];
        for(const q of find(rom,0xffff,0xd3d5,HEADER+122,rom.length-24)){
            const a=q-122;
            if(!ok(a,148)||!eq(a,[0xb5f0,0x464f,0x4646,0xb4c0,0x2500])||(h(a+10)&0xff00)!==0x4800||
                !eq(a+12,[0x4681,0x2002,0x4448,0x4680,0x2600,0x464c,0x0069,0x1948,0x4440,0x1c0f,0xe029])||
                !eq(a+40,[0x194b,0x1918,0x7801])||(h(a+46)&0xff00)!==0x4800||!ramSlots.has(lit(a+46))||
                !eq(a+48,[0x6802,0x2004,0x5610,0x4281,0xd116,0x1c60,0x1818,0x7800,0x1980,0x2105,0x5651,0x4288,0xd10e])||
                !eq(a+104,[0x1c70,0x0600,0x0e06])||(h(a+110)&0xff00)!==0x4c00||
                !eq(a+112,[0x1c39,0x1948,0x4440,0x7800,0x4286,0xd3d5,0x1c68,0x0600,0x0e05])||
                (h(a+130)&0xff00)!==0x2d00||
                !eq(a+132,[0xd9c6,0x2000,0xbc18,0x4698,0x46a1,0xbcf0,0xbc02,0x4708]))continue;
            const start=lit(a+10),at=start-ROM,n=(h(a+130)&255)+1;
            if(start!==lit(a+110)||n<2||n>64||!ptr(start,3*n,0)||at<a+148&&at+3*n>a||
                mapRanges.size>=16&&!mapRanges.has(start))continue;
            const rows=[];
            for(let i=0;i<n;i++){
                const q=at+3*i,g=rom.readUInt8(q),m=rom.readUInt8(q+1),span=rom.readUInt8(q+2);
                if(g>=groups.length||!span||m+span>(groups[g+1]??records.length)-groups[g])break;
                rows.push(g|(m<<8)|(span<<16));
            }
            if(rows.length!==n||new Set(rows).size<2)continue;
            if(!mapRanges.has(start)||mapRanges.get(start).length<n)mapRanges.set(start,rows);
            rangeReaders.push({a,start});
        }
        // Coordinates selected by one-based ID must be inside the
        // actual map dimensions, not just in a valid ROM address range.
        const positions=new Map();
        for(const q of find(rom,0xffff,0x5669,HEADER+26,rom.length-34)){
            const a=q-26;
            if(!ok(a,60)||!eq(a,[0xb530,0xb082,0x0600,0x0e00])||
                !eq(a+12,[0x1c05,0x2d00,0xd010])||(h(a+18)&0xff00)!==0x4800||!ramSlots.has(lit(a+18))||
                !eq(a+20,[0x6800,0x301c,0x2100,0x5669,0x2201,0x56aa,0x2301,0x425b,0x2402,
                    0x572c,0x9400,0x2404,0x572c,0x9401])||
                !eq(a+52,[0xb002,0xbc30,0xbc01,0x4700])||
                !eq(jump(a+48),[0xb530,0x9c03,0x9d04,0x7001,0x7042,0x7083,0x0624,0x1624,
                    0x8084,0x062d,0x162d,0x80c5,0xbc30,0xbc01,0x4700]))continue;
            const get=jump(a+8);
            if(!ok(get,30)||!eq(get,[0xb500,0x2800,0xd008])||(h(get+6)&0xff00)!==0x2800||
                !eq(get+8,[0xd806,0x00c0])||(h(get+12)&0xff00)!==0x4900||
                !eq(get+14,[0x1840,0xe003])||!eq(get+24,[0x2000,0xbc02,0x4708]))continue;
            const base=lit(get+12),len=h(get+6)&255,start=base+8,at=start-ROM;
            if(len<2||len>128||!ptr(start,8*len,1)||positions.has(start)||positions.size>=8)continue;
            const rows=[];
            for(let i=0;i<len;i++){
                const r=at+8*i,g=rom.readUInt8(r),m=rom.readUInt8(r+1),x=h(r+2),y=h(r+4);
                if(g>=groups.length||m>=(groups[g+1]??records.length)-groups[g]||h(r+6)!==0)break;
                const l=layouts.get(records[groups[g]+m][0]);
                if(x>=l.width||y>=l.height)break;
                rows.push({g,m,x,y});
            }
            if(rows.length===len)positions.set(start,{rows,reader:a});
        }
        // Recover the counted row transfer into the independently owned
        // world canvas. The original BIOS call still handles unproved
        // caller/argument combinations. Tile IDs and attributes remain
        // exact, stored as run-length records per map row.
        const grids=new Map(),canvasReaders=new Map();
        for(const q of find(rom,0xffff,0x6835,HEADER+6,rom.length-75)){
            const a=q-6;
            if(!ok(a,86)||!eq(a,[0xb570,0xb081,0x1c06,0x6835])||(h(a+8)&0xff00)!==0x4800||
                !eq(a+10,[0x9000])||(h(a+12)&0xff00)!==0x4c00||(h(a+14)&0xff00)!==0x4a00||
                !eq(a+16,[0x4668,0x1c21])||(h(a+24)&0xff00)!==0x4a00||
                !eq(a+26,[0x6094,0x6829,0x310f,0x6011,0x6868,0x300e,0x6050,0x4341,0x20a0,0x0180,0x4281,0xdd05])||
                !eq(a+62,[0x68e8,0x8829,0x88aa])||!eq(a+72,[0x1c30])||
                !eq(a+78,[0xb001,0xbc70,0xbc01,0x4700]))continue;
            const canvas=lit(a+12),ctrl=lit(a+14),state=lit(a+24),clear=jump(a+20),copy=jump(a+68);
            if(canvas===null||canvas<0x02000000||canvas+0xa000>0x02040000||(canvas&3)||ctrl!==0x01001400||
                state===null||state<0x03000000||state+12>0x03008000||(state&3)||!eq(clear,[0xdf0c,0x4770])||
                !eq(copy,[0xb5f0,0x464f,0x4646,0xb4c0,0x1c07,0x0409,0x0c09,0x4688,0x0412,0x0c12])||
                !ok(copy,82)||(h(copy+20)&0xff00)!==0x4800||lit(copy+20)!==state||
                !eq(copy+22,[0x6884,0x6801,0x00c8,0x1a40,0x0040,0x300e,0x1824,0x2a00,0xd00f,0x4640,0x0046,0x1c15,
                    0x201e,0x1980,0x4681,0x1c38,0x1c21,0x4642])||
                !eq(copy+62,[0x444c,0x19bf,0x3d01,0x2d00,0xd1f5,0xbc18,0x4698,0x46a1,0xbcf0,0xbc01,0x4700]))continue;
            const bios=jump(copy+58);
            if(!eq(bios,[0xdf0b,0x4770]))continue;
            const currentHeaders=new Set();
            for(const q0 of find(rom,0xf800,0xf000,HEADER+2,rom.length-3)){
                if(jump(q0)!==a||(h(q0-2)&0xff00)!==0x4800||!headers.has(lit(q0-2)))continue;
                currentHeaders.add(lit(q0-2));
            }
            if(!currentHeaders.size)continue;
            canvasReaders.set(a,{bios,link:ROM+copy+63,canvas,state,currentHeaders});
        }
        if(canvasReaders.size){
            let budget=0;
            for(const [addr,l] of layouts){
                const start=w(addr-ROM+12),n=l.width*l.height,at=start-ROM;
                if(grids.has(start)){
                    if(grids.get(start).w!==l.width||grids.get(start).h!==l.height){grids.clear();break;}
                    continue;
                }
                if((budget+=n)>0x50000){grids.clear();break;}
                const runs=[],rows=[];
                for(let y=0;y<l.height;y++){
                    rows.push(runs.length);
                    for(let x=0;x<l.width;){
                        const cell=h(at+2*(x+y*l.width));let k=1;
                        while(x+k<l.width&&h(at+2*(x+k+y*l.width))===cell)k++;
                        runs.push((k<<16)|cell);x+=k;
                    }
                }
                rows.push(runs.length);grids.set(start,{start,w:l.width,h:l.height,runs,rows});
            }
        }
        const currentConnectionGeometry=new Map();
        if(connectionDescriptors.size)for(const {k,geometry} of connectionReaders){
            // Canvas init preserves its incoming map in r6 and explicitly
            // forwards it at +72/+74. The dispatcher likewise initializes
            // r6 from that argument and passes it as r0 on each exact case.
            const owners=[...canvasReaders].filter(([at])=>jump(at+74)===k);
            for(const {at,current} of geometry)if(current&&owners.length){
                const [off,field]=current,address=ROM+at+off,list=currentConnectionGeometry.get(address);
                if(list&&list.field!==field)continue;
                const owned=list?.owned??new Set();
                for(const [,canvas] of owners)for(const header of canvas.currentHeaders)owned.add(header);
                currentConnectionGeometry.set(address,{field,owned});
            }
        }
        // The clipped copy uses a different frame/cursor convention.
        // Match the complete loop and exact halfword CpuSet veneer, then
        // join its two state literals to a unique owned canvas initializer.
        const neighborCopies=new Map();
        if(grids.size)for(const {rectangle:a} of connectionReaders){
            if(a<0||!ok(a,92)||(h(a+24)&0xff00)!==0x4b00||
                !eq(a+26,[0x681a,0x4351,0x1809,0x0049,0x6898,0x1845,0x9808,0x2800,0xdd12,0x1c04])||
                (h(a+46)&0xff00)!==0x4b00||lit(a+46)!==0x1fffff||
                !eq(a+48,[0x4698,0x1c30,0x1c29,0x9a07,0x4643,0x401a])||(h(a+64)&0xff00)!==0x4800||
                !eq(a+66,[0x6800,0x0040,0x182d,0x0078,0x1836,0x3c01,0x2c00,0xd1ef,0xbc08,0x4698,0xbcf0,0xbc01,0x4700]))continue;
            const state=lit(a+24),bios=jump(a+60);
            if(state!==lit(a+64)||!eq(bios,[0xdf0b,0x4770]))continue;
            const owners=[...canvasReaders.values()].filter(x=>x.state===state);
            if(owners.length===1)neighborCopies.set(a,{bios,link:ROM+a+65,canvas:owners[0].canvas,state});
        }
        // The renderer partitions its packed metatile index into primary
        // and secondary namespaces. Prove all referenced tilesets together
        // and keep attribute arrays separate from graphics and palettes.
        const sets=new Map(),attributeReaders=[];
        for(const q of find(rom,0xffff,0x6960,HEADER+56,rom.length-28)){
            const a=q-56;
            if(!ok(a,88)||!eq(a,[0xb570,0x1c04,0x0409,0x0c0b,0x1c1d,0x0612,0x0e12,0x1c16])||
                (h(a+16)&0xff00)!==0x4800||!eq(a+18,[0x4283,0xd808,0x6920,0x6941,0x0098,0x1840,0x6800,0x1c11,0xe011])||
                (h(a+40)&0xff00)!==0x4800||!eq(a+42,[0x4283,0xd904,0x20ff,0xe00c])||
                !eq(a+56,[0x6960,0x6941,0x00a8,0x1840])||(h(a+64)&0xff00)!==0x4900||
                !eq(a+66,[0x1840,0x6800,0x1c31])||!ok(jump(a+72),2)||
                !eq(a+76,[0xbc70,0xbc02,0x4708]))continue;
            const cutoff=lit(a+16)+1,total=lit(a+40)+1;
            if(cutoff<2||cutoff>1024||total<=cutoff||total>1024||lit(a+64)!==(-4*cutoff>>>0))continue;
            let linked=false;
            for(const x of find(rom,0xf800,0xf000,HEADER+6,rom.length-3)){
                if(jump(x)===a&&(h(x-6)&0xff00)===0x4800&&headers.has(lit(x-6))&&eq(x-4,[0x6800,0x1c22])){
                    linked=true;break;
                }
            }
            if(!linked)continue;
            const members=new Map();
            let good=true;
            for(const l of layouts.values()){
                for(const [kind,set] of [l.primary,l.secondary].entries()){
                    if(!ptr(set,24)){good=false;break;}
                    const p=set-ROM,kindWord=w(p),graphics=w(p+4),colors=w(p+8),tiles=w(p+12),animate=w(p+16),attr=w(p+20),
                        cells=(attr-tiles)/16;
                    if((kindWord&~0x101)!==0||(kindWord>>>8)!==kind||!ptr(graphics,4)||!ptr(colors,32,1)||
                        !Number.isInteger(cells)||cells<1||(kind?cells>total-cutoff:cells!==cutoff)||
                        !ptr(tiles,16*cells,1)||!ptr(attr,4*cells)||animate&&(!(animate&1)||!ptr(animate-1,2,1))){
                        good=false;break;
                    }
                    if(!members.has(set))members.set(set,{attr,tiles,graphics,colors,animate,compressed:kindWord&1,kind,values:Array.from({length:cells},(_,i)=>w(attr-ROM+4*i))});
                }
                if(!good)break;
            }
            if(!good||!members.size||members.size>96||[...members.values()].reduce((s,t)=>s+t.values.length,0)>32768)continue;
            for(const [set,m] of members)sets.set(set,m);
            attributeReaders.push(a);
        }
        // Link layout members to the tileset graphics loaders and their
        // ordinary decompression queue, retaining the original VRAM work.
        const tileWrappers=new Map(),tileConsumers=new Map();
        if(sets.size)for(const q of find(rom,0xffbf,0x6900,HEADER+2,rom.length-18)){
            const a=q-2,secondary=h(q)===0x6940;
            if(![0x6900,0x6940].includes(h(q))||!eq(a,[0xb500])||
                !eq(a+4,secondary?[0x21c0,0x0049,0x22a0,0x0092]:[0x21a0,0x0089,0x2200]))continue;
            const call=a+(secondary?12:10),f=jump(call);
            if(!eq(call+4,[0xbc01,0x4700])||
                !eq(f,[0xb5f0,0xb081,0x1c03,0x0409,0x0c0c,0x1c26,0x0412,0x0c15,0x1c2f,
                    0x2b00,0xd012,0x7818,0x2800,0xd107,0x6859,0x0562,0x0c12,0x2002,0x1c2b])||
                !ok(jump(f+38),2)||!eq(f+42,[0xe007,0x6859,0x0172,0x2000,0x9000,0x2002,0x1c3b])||
                !eq(f+60,[0xb001,0xbcf0,0xbc01,0x4700]))continue;
            const queue=jump(f+56);
            let heap=-1;
            if(eq(queue,[0xb5f0,0x464f,0x4646,0xb4c0,0xb082,0x1c0c,0x1c16,0x9909,0x0600,0x0e00,0x4680,
                0x041b,0x0c1b,0x4699,0x0609,0x0e0f])&&eq(queue+40,[0x1c20,0xa901]))heap=jump(queue+44);
            if(eq(queue,[0xb5f0,0x4647,0xb480,0xb082,0x1c14,0x9a08,0x0600,0x0e07,0x041b,0x0c1b,0x4698,
                0x0612,0x0e16,0x1c08,0xa901]))heap=jump(queue+30);
            if(!eq(heap,[0xb530,0x1c05,0x7868,0x7008,0x78a8,0x7048,0x78e8,0x7088,0x2000,0x70c8,0x6808])||
                !eq(jump(heap+36),[0xdf11,0x4770]))continue;
            tileWrappers.set(a,{f,heap,secondary});
        }
        if(tileWrappers.size)for(const p of find(rom,0xf800,0xf000,HEADER+4,rom.length-3)){
            const a=jump(p),t=tileWrappers.get(a);
            if(!t||(h(p-4)&0xff00)!==0x4800||!headers.has(lit(p-4))||!eq(p-2,[0x6800]))continue;
            tileConsumers.set(a,t);
            for(const v of sets.values())if(v.kind===Number(t.secondary)&&v.compressed&&tileSources.length<256&&
                !tileSources.some(x=>x.heap===t.heap&&x.source===v.graphics))
                tileSources.push({heap:t.heap,source:v.graphics});
        }
        const combinedTileReaders=new Map();
        // Index the owners once. A ROM with many matching loader shapes
        // must not cause a whole-cartridge rescan for each candidate.
        const combinedOwners=new Set();
        if(tileWrappers.size)for(const q of find(rom,0xf800,0xf000,HEADER+10,rom.length-8)){
            if(!eq(q-10,[0xb510])||!ok(jump(q-8),2)||(h(q-4)&0xff00)!==0x4c00||
                !headers.has(lit(q-4))||!eq(q-2,[0x6820])||!eq(q+4,[0x6820])||!ok(jump(q+6),2))continue;
            const target=jump(q);
            if(ok(target,2))combinedOwners.add(target);
        }
        if(tileWrappers.size)for(const p of find(rom,0xffff,0x6928,HEADER+8,rom.length-32)){
            const a=p-8,core=jump(a+18);
            const proof=[...tileWrappers.values()].find(t=>t.f===core);
            if(!proof||!combinedOwners.has(a)||jump(a+30)!==core||!eq(a,[0xb530,0x1c05,0x2d00,0xd00c,0x6928,0x24a0,0x00a4,0x1c21,0x2200])||
                !eq(a+22,[0x6968,0x21c0,0x0049,0x1c22])||!eq(a+34,[0xbc30,0xbc01,0x4700]))continue;
            combinedTileReaders.set(a,core);
            for(const v of sets.values())if(v.compressed&&tileSources.length<256&&
                !tileSources.some(x=>x.heap===proof.heap&&x.source===v.graphics))
                tileSources.push({heap:proof.heap,source:v.graphics});
        }
        // The companion palette loader binds the correct half-bank
        // lengths and link to the shared mirrored GPU color upload.
        const paletteWrappers=new Map(),paletteConsumers=new Map();
        if(sets.size)for(const q of find(rom,0xffbf,0x6900,HEADER+2,rom.length-16)){
            const a=q-2,secondary=h(q)===0x6940;
            if(!eq(a,[0xb500])||![0x6900,0x6940].includes(h(q))||
                !eq(a+4,secondary?[0x2170,0x22c0]:[0x2100,0x22e0])||!eq(a+12,[0xbc01,0x4700]))continue;
            const f=jump(a+8),helper=jump(f+44);
            if(!eq(f,[0xb5f0,0x4647,0xb480,0xb081,0x1c04,0x0409,0x0c0d,0x46a8,0x0416,0x0c37,0x1c3a,0x2100,
                    0x4668,0x8001,0x2c00,0xd02e,0x7860,0x2800,0xd116,0x4668,0x1c29,0x2202])||
                !eq(f+48,[0x68a0,0x3002,0x3501,0x042d,0x0c2d,0x1ebc,0x0422,0x0c12,0x1c29])||
                !eq(f+84,[0x2801,0xd10a,0x68a0,0x30e0,0x1c29,0x1c3a])||
                !eq(f+110,[0x68a0,0x4641])||!eq(f+126,[0xb001,0xbc08,0x4698,0xbcf0,0xbc01,0x4700])||
                helper!==jump(f+66)||helper!==jump(f+96)||
                !eq(helper,[0xb570,0x1c06,0x1c0c,0x1c15,0x0424,0x042d,0x0be4]))continue;
            paletteWrappers.set(a,{f,helper,secondary});
        }
        const paletteLinked=new Set();
        if(paletteWrappers.size)for(const p of find(rom,0xf800,0xf000,HEADER+4,rom.length-3)){
            const direct=(h(p-4)&0xff00)===0x4800&&headers.has(lit(p-4))&&eq(p-2,[0x6800]);
            const paired=ok(p-10,14)&&(h(p-10)&0xff00)===0x4c00&&headers.has(lit(p-10))&&
                eq(p-8,[0x6820])&&combinedTileReaders.has(jump(p-6))&&
                eq(p-2,[0x6820]);
            if(!direct&&!paired)continue;
            const a=jump(p);
            if(paletteWrappers.has(a)){paletteLinked.add(a);continue;}
            if(!eq(a,[0xb510,0x1c04,0x2c00,0xd004])||!eq(a+12,[0x1c20])||
                !eq(a+18,[0xbc10,0xbc01,0x4700]))continue;
            const primary=jump(a+8),secondary=jump(a+14),l=paletteWrappers.get(primary),r=paletteWrappers.get(secondary);
            if(!l||!r||l.secondary||!r.secondary||l.f!==r.f)continue;
            paletteLinked.add(primary);paletteLinked.add(secondary);
        }
        for(const a of paletteLinked){
            const t=paletteWrappers.get(a);paletteConsumers.set(a,t);
            for(const v of sets.values())if(v.kind===Number(t.secondary)){
                const source=v.colors+(t.secondary?224:2),bytes=t.secondary?192:222,at=source-ROM,helper=ROM+t.helper;
                if(ptr(source,bytes,1)&&!Array.from({length:bytes/2},(_,j)=>h(at+2*j)).some(v=>v>=0x8000)&&
                    paletteSources.length<128&&!paletteSources.some(x=>x.helper===helper&&x.source===source&&x.bytes===bytes))
                    paletteSources.push({helper,source,bytes});
            }
        }
        // The map renderer selects an eight-halfword metatile from one
        // of two validated tilesets and writes its component cells to
        // three BG maps. Keep index, flips and palette bits exact.
        const metatileReaders=[],rasterizers=new Map(),metatileCells=new Map();
        if(sets.size)for(const q of find(rom,0xffff,0x68c5,HEADER+48,rom.length-34)){
            const a=q-48;
            if(!eq(a,[0xb5f0,0x4647,0xb480,0x1c05,0x1c16,0x1c1f,0x0409,0x0c09,0x4688,0x1c30,0x1c39])||
                !ok(jump(a+22),2)||!eq(a+26,[0x0400,0x0c04,0x2080,0x00c0,0x4284,0xd900,0x2400])||
                (h(a+40)&0xff00)!==0x4800||!eq(a+42,[0x4284,0xd804,0x6928,0x68c5,0xe007])||
                !eq(a+56,[0x6968,0x68c5])||(h(a+60)&0xff00)!==0x4900||
                !eq(a+62,[0x1860,0x0400,0x0c04,0x0430,0x1400,0x0439,0x1409])||
                !eq(a+80,[0x0600,0x0e00,0x0121,0x1869,0x4642])||
                !eq(a+94,[0xbc08,0x4698,0xbcf0,0xbc01,0x4700]))continue;
            const split=lit(a+40)+1,cap=0x400;
            if(split<2||split>=cap||lit(a+60)!==(-split>>>0)||[...sets.values()].some(t=>t.kind?t.values.length>cap-split:t.values.length!==split))continue;
            const draw=jump(a+90);
            if(!eq(draw,[0xb510,0x1c0c,0x0412,0x0c12,0x2801,0xd025,0x2801,0xdc02,0x2800,0xd051,0xe079,0x2802,0xd177])||
                !eq(draw+0x11c,[0xbc10,0xbc01,0x4700]))continue;
            const reads=[];
            let okDraw=true;
            for(const [start,mode,rd] of [[0x22,0,1],[0x60,0,1],[0x7c,4,1],[0xd8,0,1],[0xf4,4,0]]){
                const expected=[0x8820|mode<<6|rd,0x8000|(rd?1:24),0x8860|mode<<6|rd,
                    rd?0x8041:0x8058,rd?0x1c02:0x1c19,rd?0x3240:0x3140,
                    0x88a0|mode<<6|rd,rd?0x8011:0x8008,rd?0x3042:0x3342,0x88e0|mode<<6|rd,rd?0x8001:0x8018];
                if(!eq(draw+start,expected)){okDraw=false;break;}
                for(const [j,d] of [0,4,12,18].entries())reads.push([start+d,rd,2*(mode+j)]);
            }
            if(!okDraw)continue;
            metatileReaders.push(a);rasterizers.set(draw,reads);
        }
        if(rasterizers.size)for(const set of sets.values()){
            const n=8*set.values.length,off=set.tiles-ROM;
            if((metatileCells.get(set.tiles)?.length??0)<n)
                metatileCells.set(set.tiles,Array.from({length:n},(_,i)=>h(off+2*i)));
        }
        const cellSpans=[...metatileCells].sort((a,b)=>a[0]-b[0]);
        if(cellSpans.some(([addr],i)=>i>0&&addr<cellSpans[i-1][0]+2*cellSpans[i-1][1].length)){
            metatileCells.clear();rasterizers.clear();metatileReaders.length=0;
        }
        // The two animation timers clear their callback before reading
        // the typed tileset member and invoking the checked BX veneer.
        const animationReaders=[];
        if(sets.size)for(const q of find(rom,0xffff,0xd004,HEADER+26,rom.length-18)){
            const a=q-26;
            if(!ok(a,42)||!eq(a,[0xb500])||
                ![[2,0],[8,0],[12,1],[18,0]].every(([p,r])=>(h(a+p)&0xff00)===(0x4800|r<<8))||
                !eq(a+4,[0x2100,0x8001])||!eq(a+10,[0x8001])||!eq(a+14,[0x2000,0x6008])||
                !headers.has(lit(a+18))||!eq(a+20,[0x6800])||![0x6900,0x6940].includes(h(a+22))||
                !eq(a+24,[0x2800,0xd004,0x6900,0x2800,0xd001])||
                !eq(jump(a+34),[0x4700])||!eq(a+38,[0xbc01,0x4700]))continue;
            const current=lit(a+2),limit=lit(a+8),cb=lit(a+12);
            if(![current,limit,cb].every(v=>v>=0x03000000&&v<=0x03007ffc)||
                current&1||limit!==current+2||cb&3||cb<=limit||cb-current>16)continue;
            animationReaders.push({a,secondary:h(a+22)===0x6940});
        }
        // Map section entries combine two selector bytes, a halfword,
        // a compressed graphics/map pair and an adjacent fixed color bank.
        // Two independent readers must agree on the table and its count.
        const sectionBanks=new Map(),sectionReaders=new Map(),sectionLookups=new Map(),sectionShapes=new Map();
        if(layouts.size)for(const p of find(rom,0xffff,0x7810,HEADER+10,rom.length-32)){
            const a=p-10;
            if(!eq(a,[0xb500,0x0600,0x0e03,0x2100])||(h(a+8)&0xff00)!==0x4a00||
                !eq(a+10,[0x7810,0x4298,0xd105,0x0608,0x0e00,0xe007])||
                !eq(a+28,[0x3210,0x3101])||(h(a+32)&0xff00)!==0x2900||!eq(a+34,[0xd9f2])||
                (h(a+36)&0xff00)!==0x2000||!eq(a+38,[0xbc02,0x4708]))continue;
            const n=(h(a+32)&255)+1,base=lit(a+8);
            if(n<2||n>64||(h(a+36)&255)!==n||!ptr(base,16*n)||sectionShapes.size>=16)continue;
            sectionShapes.set(a,{base,n});
        }
        if(sectionShapes.size)for(const p of find(rom,0xf800,0xf000,HEADER+12,rom.length-55)){
            const a=p-12,lookup=jump(p),model=sectionShapes.get(lookup);
            if(!model||!eq(a,[0xb530,0x0600,0x0e00,0x0609,0x0e0c,0x1c25])||
                !eq(a+16,[0x0600,0x0e00,0x1c01,0x2900|model.n,0xd010,0x2c02,0xd101,0x2001,0xe00d,0x2200])||
                (h(a+36)&0xff00)!==0x4800||lit(a+36)!==model.base||
                !eq(a+38,[0x0109,0x1809,0x7848,0x42a8,0xd100,0x2201,0x1c10,0xe003])||
                !eq(a+60,[0x2000,0xbc30,0xbc02,0x4708]))continue;
            const {base,n}=model,at=base-ROM,rows=[],ids=new Set(),decoded=new Map();
            const shapeOf=src=>{
                if(!decoded.has(src))decoded.set(src,require("./bios-visual-lowering").decodeLz77(rom,src));
                return decoded.get(src);
            };
            let mapSize=-1;
            for(let j=0;j<n;j++){
                const q=at+16*j,id=rom.readUInt8(q),variant=rom.readUInt8(q+1),label=h(q+2),
                    gfx=w(q+4),map=w(q+8),pal=w(q+12);
                if(ids.has(id)||variant>1||!ptr(gfx,4)||!ptr(map,4)||!ptr(pal,64,1)||pal+64!==gfx)break;
                const image=shapeOf(gfx),grid=shapeOf(map);
                if(!image||!grid||image.size<64||image.size>0x10000||image.size&31||
                    grid.size<16||grid.size>0x1000||grid.size&1||
                    mapSize>=0&&mapSize!==grid.size||image.end>map-ROM||
                    Array.from({length:32},(_,i)=>h(pal-ROM+2*i)).some(c=>c>=0x8000))break;
                mapSize=grid.size;ids.add(id);rows.push([id|(variant<<8)|(label<<16),gfx,map,pal]);
            }
            if(rows.length!==n)continue;
            sectionBanks.set(base,rows);sectionReaders.set(a,base);sectionLookups.set(lookup,base);
        }
        const sectionMembers=[];
        if(sectionLookups.size)for(const p of find(rom,0xf800,0xf000,HEADER+6,rom.length-30)){
            const a=p-6,base=sectionLookups.get(jump(p)),n=sectionBanks.get(base)?.length;
            if(!n||!eq(a,[0xb500,0x0600,0x0e00])||
                !eq(a+10,[0x0600,0x0e01,0x2900|n,0xd101,0x2000,0xe019])||
                (h(a+22)&0xff00)!==0x4800||lit(a+22)!==base||
                !eq(a+24,[0x0109,0x1809,0x884a,0x7848,0x2800,0xd109]))continue;
            sectionMembers.push({a,base});
        }
        const sectionRenderers=[];
        if(sectionLookups.size)for(const p of find(rom,0xf800,0xf000,HEADER+8,rom.length-136)){
            const a=p-8,base=sectionLookups.get(jump(p)),n=sectionBanks.get(base)?.length;
            if(!n||!eq(a,[0xb530,0xb081,0x0600,0x0e00])||
                !eq(a+12,[0x0600,0x0e05,0x2d00|n,0xd039])||
                (h(a+24)&0xff00)!==0x4c00||lit(a+24)!==base||
                !eq(a+26,[0x012d,0x1c20,0x300c,0x1828,0x6800,0x21d0,0x2260])||
                !ok(jump(a+40),2)||!eq(a+44,[0x3404,0x192c,0x6821,0x2400,0x9400,0x2000,0x2200,0x2300])||
                !ok(jump(a+60),2)||(h(a+112)&0xff00)!==0x4800||lit(a+112)!==base||
                !eq(a+114,[0x3008,0x1828,0x6801,0x2000,0x2200,0x2300])||!ok(jump(a+126),2))continue;
            sectionRenderers.push({a,base});
        }
        const ranges=[...grids.values()].sort((a,b)=>a.start-b.start);
        if(ranges.some((r,i)=>i&&r.start<ranges[i-1].start+2*ranges[i-1].w*ranges[i-1].h))
            grids.clear();
        const borders=new Map();
        for(const {border,bw,bh} of layouts.values())
            for(let j=0;j<bw*bh;j++)borders.set(border+2*j,h(border-ROM+2*j));
        const n=plans.push({base,first,headerBegin,offsets,groups,records,layouts,borders,layoutVector,events,objectFields,objectRows,warps,backgrounds,backgroundRoots,connectionDescriptors,connectionRows,connectionHeaders,connectionLayouts,currentConnectionGeometry,
            coordinates,coordinateRoots,coordinateConsumers:coordinateScans.length>0,mapResources,triggers,predicates,predicateRoots,routePairs,transitionPairs,mapRanges,sectionBanks,positions,grids,canvasReaders,neighborCopies,sets,attributeReaders,metatileCells,
            layoutTiles:new Map([...layouts.keys()].map(a=>[a,w(a-ROM+12)]))})-1;
        sites.set(ROM+f+10,`R[0]=NativeWorldLayout.group${n}(g,R[0]);`);
        sites.set(ROM+f+16,`R[0]=NativeWorldLayout.header${n}(g,R[1],R[0]);`);
        if(layoutVector)sites.set(ROM+layoutVector.get,`R[0]=NativeWorldLayout.layout${n}(g,R[1],R[0]);`);
        for(const [address,code] of headerConsumers(headers,f,n,events.size>0,
            [warps.size,coordinates.size,backgrounds.size]))sites.set(address,code);
        if(connectionDescriptors.size)for(const {k,child,geometry,rectangle} of connectionReaders){
            sites.set(ROM+k+18,`R[1]=NativeWorldLayout.connectionMeta${n}(g,R[0],0);`);
            sites.set(ROM+k+20,`R[5]=NativeWorldLayout.connectionMeta${n}(g,R[0],1);`);
            sites.set(ROM+k+38,`R[2]=NativeWorldLayout.connectionOffset${n}(g,R[5]);`);
            sites.set(ROM+k+40,`R[0]=NativeWorldLayout.connectionByte${n}(g,R[5],0);`);
            sites.set(ROM+child+2,`R[2]=NativeWorldLayout.connectionByte${n}(g,R[0],8);`);
            sites.set(ROM+child+4,`R[1]=NativeWorldLayout.connectionByte${n}(g,R[0],9);`);
            if(rectangle>=0){
                sites.set(ROM+rectangle+8,`R[4]=NativeWorldLayout.connectionLayout${n}(g,R[2]);`);
                sites.set(ROM+rectangle+10,`R[7]=NativeWorldLayout.connectionGeometry${n}(g,R[4],0);`);
                sites.set(ROM+rectangle+20,`R[3]=NativeWorldLayout.connectionGeometry${n}(g,R[4],12);`);
            }
            for(const {at,header,fields} of geometry){
                sites.set(ROM+at+header,`R[0]=NativeWorldLayout.connectionLayout${n}(g,R[5]);`);
                for(const [off,d,field] of fields)
                    sites.set(ROM+at+off,`R[${d}]=NativeWorldLayout.connectionGeometry${n}(g,R[0],${field});`);
            }
        }
        for(const [address,{field,owned}] of currentConnectionGeometry)
            sites.set(address,`R[0]=NativeWorldLayout.currentConnectionGeometry${n}(g,R[0],${field},${[...owned].map(a=>`R[3]==${hexLiteral(a)}`).join("||")});`);
        if(events.size)for(const a of eventReaders){
            sites.set(ROM+a+22,`R[0]=NativeWorldLayout.eventCount${n}(g,R[0],0);`);
            sites.set(ROM+a+38,`R[1]=NativeWorldLayout.eventPointer${n}(g,R[0],0);`);
        }
        if(objectFields.size)for(const a of objectReaders)
            for(const [site,reg,field] of [[50,0,2],[56,4,8],[58,5,12],[62,2,14]])
                sites.set(ROM+a+site,`R[${reg}]=NativeWorldLayout.objectByte${n}(g,R[2],${field});`);
        if(objectRows.size)for(const {b,slot,header,offset} of objectCopies){
            for(const tail of [false,true]){
                const pc=ROM+b+(tail?26:22),options=copies.get(pc)??[];
                options.push(`R[10]==${hexLiteral(slot)}&&NativeWorldLayout.objectBurst${n}(g,g.rw(${hexLiteral(header+4)}),g.rw(R[10]),${offset},${tail})`);
                copies.set(pc,options);
            }
        }
        if(warps.size){
            for(const a of warpScans){
                sites.set(ROM+a+16,`R[1]=NativeWorldLayout.eventPointer${n}(g,R[0],1);`);
                sites.set(ROM+a+18,`R[3]=NativeWorldLayout.eventCount${n}(g,R[0],1);`);
                for(const [off,delta,width] of [[26,0,2],[32,2,2],[38,4,1]])
                    sites.set(ROM+a+off,`R[0]=NativeWorldLayout.warp${n}(g,R[1]+${delta},${width});`);
            }
            for(const a of warpDestinations){
                for(const [off,reg] of [[14,0],[76,1]])sites.set(ROM+a+off,`R[${reg}]=NativeWorldLayout.eventPointer${n}(g,R[${reg}],1);`);
                for(const [off,reg,ptr,d,signed] of [[18,0,4,6,false],[24,0,4,5,false],[38,0,4,7,true],
                    [42,1,4,6,true],[46,2,4,5,true],[64,0,4,7,false],[66,1,4,6,false],[74,0,4,5,false],
                    [82,0,0,6,false],[90,0,0,5,false]])
                    sites.set(ROM+a+off,`R[${reg}]=${signed?"(byte)":""}NativeWorldLayout.warp${n}(g,R[${ptr}]+${d},1);`);
            }
        }
        for(const [a,{descriptor,reg,ptr,delta,width}] of backgroundSites){
            const get=descriptor?`NativeWorldLayout.event${descriptor==="pointer"?"Pointer":"Count"}${n}(g,R[${ptr}],3)`:
                `NativeWorldLayout.background${n}(g,R[${ptr}]+${delta},${width})`;
            sites.set(ROM+a,`R[${reg}]=${get};`);
        }
        for(const {a,handler} of coordinateScans){
            sites.set(ROM+a+30,`R[1]=NativeWorldLayout.eventPointer${n}(g,R[0],2);`);
            sites.set(ROM+a+32,`R[7]=NativeWorldLayout.eventCount${n}(g,R[0],2);`);
            if(coordinates.size){
                for(const [off,delta,width] of [[44,0,2],[50,2,2],[56,4,1]])
                    sites.set(ROM+a+off,`R[0]=NativeWorldLayout.coordEvent${n}(g,R[4]+${delta},${width});`);
                for(const [off,reg,delta,width] of [[8,1,12,4],[14,0,6,1],[22,0,6,2],[28,0,6,2],[38,1,8,1],[44,0,12,4]])
                    sites.set(ROM+handler+off,`R[${reg}]=NativeWorldLayout.coordEvent${n}(g,R[4]+${delta},${width});`);
            }
        }
        for(const [start,{reader:a}] of mapResources)for(const [off,dst,src] of [[6,1,0],[24,1,3],[38,1,3],[122,0,0]]){
            const field=off===38?1:0;
            sites.set(ROM+a+off,`R[${dst}]=NativeWorldLayout.resourceKey${n}(g,R[${src}]+${field},${hexLiteral(start)});`);
        }
        for(const [base,{encounters}] of mapResources)if(encounters)for(const f of encounters.consumers){
            sites.set(ROM+f+34,`R[5]=NativeWorldLayout.encounterRef${n}(g,R[0],${hexLiteral(base)});`);
            sites.set(ROM+f+40,`R[4]=NativeWorldLayout.encounterRef${n}(g,R[1],${hexLiteral(base)});`);
            for(const [off,reg] of [[80,4],[116,4],[126,5]])
                sites.set(ROM+f+off,`R[1]=NativeWorldLayout.encounterSlots${n}(g,R[${reg}],${hexLiteral(base)});`);
            sites.set(ROM+f+132,`R[0]=NativeWorldLayout.encounterSpecies${n}(g,R[0]+2,${hexLiteral(base)});`);
        }
        if(triggers.size)for(const a of triggerReaders)for(const [off,dst,field] of [[14,0,0],[38,0,0],[40,1,1],[46,1,2],[52,1,3]]){
            sites.set(ROM+a+off,`R[${dst}]=NativeWorldLayout.trigger${n}(g,R[2]+${field});`);
        }
        if(predicates.size)for(const a of predicateReaders)
            for(const [off,out,delta] of [[16,1,0],[18,0,1],[34,5,0],[36,0,1],[70,0,0],[72,1,1],[78,1,2],[84,1,3]])
                sites.set(ROM+a+off,`R[${out}]=NativeWorldLayout.predicate${n}(g,R[6]+${delta});`);
        for(const {a,start} of routeReaders){
            sites.set(ROM+a+18,`R[0]=NativeWorldLayout.routePair${n}(g,R[2],${hexLiteral(start)},false);`);
            sites.set(ROM+a+28,`R[2]=NativeWorldLayout.routePair${n}(g,R[2],${hexLiteral(start)},true);`);
        }
        for(const {q,start,slot} of transitionReaders)
            for(const [off,rd,field] of [[0,0,4],[10,2,6],[16,0,0],[18,1,2]]){
                sites.set(ROM+q+off,`R[${rd}]=R[7]==${hexLiteral(slot)}?NativeWorldLayout.transitionPair${n}(g,R[1],${hexLiteral(start)},R[5],${field}):g.ldrh(R[1]+${field});`);
            }
        for(const {a,start} of rangeReaders)
            for(const [off,rd] of [[44,1],[62,0],[118,0]])
                sites.set(ROM+a+off,`R[${rd}]=NativeWorldLayout.mapRange${n}(g,R[0],${hexLiteral(start)});`);
        for(const [a,base] of sectionLookups)
            sites.set(ROM+a+10,`R[0]=NativeWorldLayout.sectionField${n}(g,R[2],${hexLiteral(base)},0);`);
        for(const [a,base] of sectionReaders)
            sites.set(ROM+a+42,`R[0]=NativeWorldLayout.sectionField${n}(g,R[1],${hexLiteral(base)},1);`);
        for(const {a,base} of sectionMembers){
            sites.set(ROM+a+28,`R[2]=NativeWorldLayout.sectionField${n}(g,R[1],${hexLiteral(base)},2);`);
            sites.set(ROM+a+30,`R[0]=NativeWorldLayout.sectionField${n}(g,R[1],${hexLiteral(base)},1);`);
        }
        for(const {a,base} of sectionRenderers){
            sites.set(ROM+a+34,`R[0]=NativeWorldLayout.sectionField${n}(g,R[0]-12,${hexLiteral(base)},12);`);
            sites.set(ROM+a+48,`R[1]=NativeWorldLayout.sectionField${n}(g,R[4]-4,${hexLiteral(base)},4);`);
            sites.set(ROM+a+118,`R[1]=NativeWorldLayout.sectionField${n}(g,R[0]-8,${hexLiteral(base)},8);`);
        }
        for(const [start,{reader:a}] of positions)for(const [off,dst,field] of [[26,1,0],[30,2,1],[38,4,2],[44,4,4]])
            sites.set(ROM+a+off,`R[${dst}]=NativeWorldLayout.position${n}(g,R[5],${field},${hexLiteral(start)});`);
        if(grids.size)for(const [a,frame] of canvasReaders){
            for(const [off,rd,field,half] of [[28,1,0,false],[34,0,4,false],[62,0,12,false],[64,1,0,true],[66,2,4,true]])
                sites.set(ROM+a+off,`R[${rd}]=NativeWorldLayout.geometry${n}(g,R[5],${field},${half});`);
            const at=ROM+frame.bios,options=copies.get(at)??[];
            options.push(`R[14]==${hexLiteral(frame.link)}&&NativeWorldLayout.gridRow${n}(g,${hexLiteral(frame.canvas)})`);
            copies.set(at,options);
        }
        for(const {bios,link,canvas,state} of neighborCopies.values()){
            const at=ROM+bios,options=copies.get(at)??[];
            options.push(`NativeWorldLayout.neighborGridRow${n}(g,${hexLiteral(link)},${hexLiteral(canvas)},${hexLiteral(state)})`);
            copies.set(at,options);
        }
        for(const [a,{f,secondary}] of tileConsumers){
            sites.set(ROM+a+2,`R[0]=NativeWorldLayout.tileset${n}(g,R[0],${secondary});`);
            sites.set(ROM+f+22,`R[0]=NativeWorldLayout.tilesetGraphics${n}(g,R[3],false);`);
            for(const off of [28,44])sites.set(ROM+f+off,`R[1]=NativeWorldLayout.tilesetGraphics${n}(g,R[3],true);`);
        }
        for(const [a,f] of combinedTileReaders){
            sites.set(ROM+a+8,`R[0]=NativeWorldLayout.tileset${n}(g,R[5],false);`);
            sites.set(ROM+a+22,`R[0]=NativeWorldLayout.tileset${n}(g,R[5],true);`);
            sites.set(ROM+f+22,`R[0]=NativeWorldLayout.tilesetGraphics${n}(g,R[3],false);`);
            for(const off of [28,44])sites.set(ROM+f+off,`R[1]=NativeWorldLayout.tilesetGraphics${n}(g,R[3],true);`);
        }
        for(const [a,{f,secondary}] of paletteConsumers){
            sites.set(ROM+a+2,`R[0]=NativeWorldLayout.tileset${n}(g,R[0],${secondary});`);
            sites.set(ROM+f+32,`R[0]=NativeWorldLayout.tilesetPalette${n}(g,R[4],false);`);
            for(const off of [48,88,110])sites.set(ROM+f+off,`R[0]=NativeWorldLayout.tilesetPalette${n}(g,R[4],true);`);
        }
        for(const a of metatileReaders){
            for(const [off,second] of [[46,false],[56,true]]){
                sites.set(ROM+a+off,`R[0]=NativeWorldLayout.tileset${n}(g,R[5],${second});`);
                sites.set(ROM+a+off+2,`R[5]=NativeWorldLayout.metatileBase${n}(g,R[0]);`);
            }
        }
        for(const [draw,reads] of rasterizers)for(const [off,rd,d] of reads)
            sites.set(ROM+draw+off,`R[${rd}]=NativeWorldLayout.metatileCell${n}(g,R[4]+${d});`);
        for(const {a,secondary} of animationReaders){
            sites.set(ROM+a+22,`R[0]=NativeWorldLayout.tileset${n}(g,R[0],${secondary});`);
            sites.set(ROM+a+28,`R[0]=NativeWorldLayout.tilesetAnimation${n}(g,R[0]);`);
            targetsBySite.set(ROM+a+28,new Set([...sets.values()].filter(t=>t.kind===Number(secondary)&&t.animate).map(t=>t.animate)));
        }
        for(const a of attributeReaders){
            for(const [off,field,second] of [[22,16,false],[56,20,true]]){
                sites.set(ROM+a+off,`R[0]=NativeWorldLayout.tileset${n}(g,R[4],${second});`);
                sites.set(ROM+a+off+2,`R[1]=NativeWorldLayout.attributes${n}(g,R[0]);`);
            }
            for(const [off,second] of [[30,false],[68,true]])
                sites.set(ROM+a+off,`R[0]=NativeWorldLayout.tileAttribute${n}(g,R[0],R[4],${second});`);
        }
        // A restore can copy the same proved 28-byte header and then
        // resolve its live layout ID again. Tie both RAM slots and both
        // callees to the primary reader, preserve its different register
        // list and both source writebacks.
        const saveSlots=new Set(readers.map(a=>lit(a+4)));
        if(layoutVector)for(const p of find(rom,0xffff,0xc82c,HEADER+32,rom.length-26)){
            const a=p-32;
            if(!eq(a,[0xb530])||(h(a+2)&0xff00)!==0x4c00||(h(a+4)&0xff00)!==0x4800||
                !headers.has(lit(a+2))||!saveSlots.has(lit(a+4))||
                !eq(a+6,[0x6801,0x2004,0x5608,0x0400,0x0c00,0x7949,0x0609,0x1609,0x0409,0x0c09])||
                jump(a+26)!==f||!eq(a+30,[0x1c21,0xc82c,0xc12c,0xc82c,0xc12c,0x6800,0x6008])||
                jump(a+44)!==layoutVector.get-28||!eq(a+48,[0x6020,0xbc30,0xbc01,0x4700]))continue;
            for(const off of [32,36]){
                const body=[2,3,5].map((r,i)=>`R[${r}]=NativeWorldLayout.field${n}(g,(R[0]&~3)+${4*i});`);
                sites.set(ROM+a+off,body.join("")+"R[0]+=12;");
            }
            sites.set(ROM+a+40,`R[0]=NativeWorldLayout.field${n}(g,R[0]);`);
        }
        for(const a of readers){
            // LDS/STS copy preserves each original register, including
            // the advanced source and the game's distinct destination.
            for(const [d,refs] of [[32,[2,3,6]],[36,[2,3,6]]]){
                const body=refs.map((r,i)=>`R[${r}]=NativeWorldLayout.field${n}(g,(R[0]&~3)+${4*i});`);
                sites.set(ROM+a+d,body.join("")+"R[0]+=12;");
            }
            sites.set(ROM+a+40,`R[0]=NativeWorldLayout.field${n}(g,R[0]);`);
        }
    }
    // Allocate the fallback-only methods even without a final fence.
    plans.tileTransitionAttrs=tileTransitions.attrCandidates?.map(group=>({group,admitted:[]}));
    if(!plans.tileTransitionAttrs?.length)delete plans.tileTransitionAttrs;
    const reverseVariants=tileTransitions.plans.flatMap(p=>p.reverseVariant?[{dir:p.dir,...p.reverseVariant}]:[]);
    if(reverseVariants.length)plans.tileTransitionReverseVariants=reverseVariants;
    const attrOwners=plans.tileTransitionAttrs?tileTransitions.plans.flatMap(p=>
        p.rows.map((r,i)=>({row:p.dir+12*i,attrs:r.attrs}))):[];
    function finalizeTileTransitionAssets(intersects){
        const protectedSpans=(tileTransitions.uploadProtected??[]).map(([p,n])=>[ROM+p,n]);
        const result=proveTileTransitionAtoms(rom,tileTransitions.uploadCandidates,protectedSpans,intersects);
        plans.tileTransitionAssets=result.assets;
        for(const entry of plans.tileTransitionAttrs??[])
            entry.admitted=finalizeTileTransitionAttrRows(rom,entry.group,intersects,attrOwners);
        return {sites:result.sites,stats:result.stats};
    }
    return {plans,sites,copies,targetsBySite,tileSources,paletteSources,finalizeTileTransitionAssets,
        hasTileTransitionAssetCandidates:!!tileTransitions.uploadCandidates?.length||!!plans.tileTransitionAttrs?.length};
}

function emit(dir,plans){
    const out=["package com.gba2apk.game;","final class NativeWorldLayout {"],hex=n=>"0x"+(n>>>0).toString(16);
    emitTileTransitionAssets(out,plans.tileTransitionAssets);
    for(const [i,{group,admitted}] of (plans.tileTransitionAttrs??[]).entries())
        out.push(`static int tileTransitionFirstAttrs${i}(Game g,int[] R,int lane){${tileTransitionFirstAttrsBody(group,admitted)}}`);
    for(const [i,p] of plans.entries()){
        out.push(`private static final int[] G${i}={${p.offsets.map(hex).join(",")}};`,
            `private static final int[] I${i}={${p.groups.join(",")},${p.records.length}};`,
            `static int group${i}(Game g,int a){int d=a-${hex(p.base)};return (d&3)==0&&d>=0&&d<${p.groups.length*4}?G${i}[d>>>2]:g.rw(a);}`,
            `static int header${i}(Game g,int a,int b){int d=a-b;if((d&3)==0&&d>=0){for(int j=0;j<G${i}.length;j++)if(G${i}[j]==b){int n=d>>>2;if(n<I${i}[j+1]-I${i}[j])return ${hex(p.headerBegin)}+28*(I${i}[j]+n);break;}}return g.rw(a);}`);
        if(p.layoutVector){
            const {start,values}=p.layoutVector;
            out.push(`private static final int[] L${i}={${values.map(hex).join(",")}};`,
                `static int layout${i}(Game g,int a,int b){int d=a-b;return b==${hex(start)}&&d>=0&&(d&3)==0&&d<${4*values.length}?L${i}[d>>>2]:g.rw(a);}`);
        }
        if(p.events.size){
            const order=[...p.events].sort((a,b)=>a[0]-b[0]);
            out.push(`private static final int[] E${i}={${order.map(([a])=>hex(a)).join(",")}};`);
            const slices=[];
            for(let j=0;j<order.length;j+=64)slices.push(order.slice(j,j+64));
            out.push(`private static final int[][] ED${i}={${slices.map((_,j)=>`events${i}_${j}()`).join(",")}};`);
            for(const [j,rows] of slices.entries()){
                const words=rows.flatMap(([,r])=>[r.counts.reduce((v,x,k)=>v|(x<<(8*k)),0),...r.pointers]);
                out.push(`private static int[] events${i}_${j}(){return new int[]{${words.map(hex).join(",")}};}`);
            }
            const ix=`java.util.Arrays.binarySearch(E${i},b)`;
            out.push(`static int eventCount${i}(Game g,int b,int f){int i=${ix};return i>=0&&f>=0&&f<4?(ED${i}[i>>>6][5*(i&63)]>>>(f*8))&255:g.rb(b+f);}`,
                `static int eventPointer${i}(Game g,int b,int f){int i=${ix};return i>=0&&f>=0&&f<4?ED${i}[i>>>6][5*(i&63)+1+f]:g.rw(b+4+f*4);}`);
        }
        if(p.connectionDescriptors?.size){
            const emitRows=(tag,values)=>{
                const rows=[...values].sort((a,b)=>a[0]-b[0]),parts=[];
                for(let j=0;j<rows.length;j+=64)parts.push(rows.slice(j,j+64));
                out.push(`private static final int[] ${tag}A={${rows.map(([b])=>hex(b)).join(",")}};`,
                    `private static final int[][] ${tag}V={${parts.map((_,j)=>tag+"_"+j+"()").join(",")}};`);
                for(const [j,part] of parts.entries())
                    out.push(`private static int[] ${tag}_${j}(){return new int[]{${part.flatMap(([,v])=>v).map(hex).join(",")}};}`);
            };
            const m="CM"+i,r="CR"+i;
            emitRows(m,p.connectionDescriptors);emitRows(r,p.connectionRows);
            const h="CH"+i, l="CL"+i;
            emitRows(h,p.connectionHeaders);emitRows(l,p.connectionLayouts);
            out.push(`static int connectionLayout${i}(Game g,int b){int j=java.util.Arrays.binarySearch(${h}A,b);return j>=0?g.readProvedCartWord(b,${h}V[j>>>6][j&63]):g.rw(b);}`,
                `static int connectionGeometry${i}(Game g,int b,int f){int j=java.util.Arrays.binarySearch(${l}A,b);return j>=0&&(f==0||f==4||f==12)?g.readProvedCartWord(b+f,${l}V[j>>>6][3*(j&63)+(f==12?2:f>>>2)]):g.rw(b+f);}`);
            out.push(`static int connectionMeta${i}(Game g,int b,int f){int j=java.util.Arrays.binarySearch(${m}A,b);return j>=0&&f>=0&&f<=1?g.readProvedCartWord(b+4*f,${m}V[j>>>6][2*(j&63)+f]):g.rw(b+4*f);}`,
                `static int connectionOffset${i}(Game g,int b){int j=java.util.Arrays.binarySearch(${r}A,b);return j>=0?g.readProvedCartWord(b+4,${r}V[j>>>6][3*(j&63)+1]):g.rw(b+4);}`,
                `static int connectionByte${i}(Game g,int b,int f){int j=java.util.Arrays.binarySearch(${r}A,b);if(j>=0){int[] v=${r}V[j>>>6];int o=3*(j&63);if(f==0)return g.readProvedCartByte(b,v[o]);if(f==8||f==9)return g.readProvedCartByte(b+f,(v[o+2]>>>(8*(f-8)))&255);}return g.rb(b+f);}`);
        }
        if(p.objectFields?.size){
            const rows=[...p.objectFields].sort((a,b)=>a[0]-b[0]),parts=[];
            for(let off=0;off<rows.length;off+=128)parts.push(rows.slice(off,off+128));
            for(const [j,part] of parts.entries())
                out.push(`private static int[] objectData${i}_${j}(){return new int[]{${part.flat().map(hex).join(",")}};}`);
            out.push(`private static final int[] OB${i}=combine(new int[][]{${parts.map((_,j)=>`objectData${i}_${j}()`).join(",")}},${rows.length*2});`,
                `static int objectByte${i}(Game g,int base,int field){int lo=0,hi=${rows.length};`,
                "int n=field==2?0:field==8?1:field==12?2:field==14?3:-1;",
                `if(n>=0)while(lo<hi){int mid=(lo+hi)>>>1,key=OB${i}[2*mid];if(key<base)lo=mid+1;else if(key>base)hi=mid;else return (OB${i}[2*mid+1]>>>(8*n))&255;}`,
                "return g.rb(base+field);}");
        }
        if(p.objectRows?.size){
            const rows=[...p.objectRows].sort((a,b)=>a[0]-b[0]),parts=[];
            for(let off=0;off<rows.length;off+=80)parts.push(rows.slice(off,off+80));
            const pair=(low,high)=>(low&65535)|(high<<16);
            for(const [j,part] of parts.entries()){
                const fields=part.flatMap(([a,r])=>[a,r.localId|r.graphicsId<<8,pair(r.x,r.y),
                    r.elevation|r.movement<<8|r.rangeX<<16|r.rangeY<<20,pair(r.trainer,r.trainerRange),r.script,r.flag]);
                out.push(`private static int[] objectRows${i}_${j}(){return new int[]{${fields.map(hex).join(",")}};}`);
            }
            out.push(`private static final int[] OR${i}=combine(new int[][]{${parts.map((_,j)=>`objectRows${i}_${j}()`).join(",")}},${rows.length*7});`,
                `static boolean objectBurst${i}(Game g,int events,int save,int offset,boolean tail){`,
                "int[] r=g.R;int source=r[9],dest=r[8],delta=tail?12:0;",
                `int e=java.util.Arrays.binarySearch(E${i},events);`,
                "if(e<0||source<0||dest<0||dest>source||offset<4||offset>0x4000||(offset&3)!=0||",
                "   (save&3)!=0||save<0x02000000)return false;",
                `int[] event=ED${i}[e>>>6];int at=5*(e&63);`,
                "if(source>=(event[at]&255)||save>0x02040000-offset-24*(dest+1)||r[1]!=save+offset+24*dest+delta)return false;",
                "int addr=event[at+1]+24*source;if(r[0]!=addr+delta)return false;",
                `int lo=0,hi=${rows.length};while(lo<hi){int m=(lo+hi)>>>1,key=OR${i}[7*m];`,
                `    if(key<addr)lo=m+1;else if(key>addr)hi=m;else{int k=7*m;`,
                `        if(tail){r[3]=OR${i}[k+4];r[4]=OR${i}[k+5];r[5]=OR${i}[k+6];}`,
                `        else{r[2]=OR${i}[k+1];r[5]=OR${i}[k+2];r[6]=OR${i}[k+3];}`,
                "        r[0]+=12;return true;}}return false;}");
        }
        if(p.warps?.size){
            const rows=[...p.warps].sort((a,b)=>a[0]-b[0]);
            for(const [tag,data] of [["A",rows.map(r=>r[0])],["XY",rows.map(r=>r[1][0])],["D",rows.map(r=>r[1][1])]]){
                const parts=[];
                for(let j=0;j<data.length;j+=256)parts.push(data.slice(j,j+256));
                for(const [j,part] of parts.entries())
                    out.push(`private static int[] warp${i}${tag}${j}(){return new int[]{${part.map(hex).join(",")}};}`);
                out.push(`private static final int[] W${i}${tag}=combine(new int[][]{${parts.map((_,j)=>`warp${i}${tag}${j}()`).join(",")}},${data.length});`);
            }
            out.push(`static int warp${i}(Game g,int p,int n){int i=java.util.Arrays.binarySearch(W${i}A,p);if(i<0)i=-i-2;`,
                `if(i>=0){int d=p-W${i}A[i];if(n==1&&d>=0&&d<8)return ((d<4?W${i}XY[i]:W${i}D[i])>>>((d&3)*8))&255;`,
                `if(n==2&&(d==0||d==2))return (W${i}XY[i]>>>(d*8))&65535;}`,
                "return n==2?g.ldrh(p):g.rb(p);}");
        }
        if(p.backgrounds?.size){
            const rows=[...p.backgrounds].sort((a,b)=>a[0]-b[0]);
            for(const [tag,data] of [["A",rows.map(r=>r[0])],["XY",rows.map(r=>r[1][0])],
                ["K",rows.map(r=>r[1][1])],["D",rows.map(r=>r[1][2])]]){
                const parts=[];
                for(let j=0;j<data.length;j+=256)parts.push(data.slice(j,j+256));
                for(const [j,part] of parts.entries())
                    out.push(`private static int[] bg${i}${tag}${j}(){return new int[]{${part.map(hex).join(",")}};}`);
                out.push(`private static final int[] Q${i}${tag}=combine(new int[][]{${parts.map((_,j)=>`bg${i}${tag}${j}()`).join(",")}},${data.length});`);
            }
            out.push(`static int background${i}(Game g,int p,int n){int i=java.util.Arrays.binarySearch(Q${i}A,p);if(i<0)i=-i-2;`,
                `if(i>=0){int d=p-Q${i}A[i];if(n==1&&(d==4||d==5))return (Q${i}K[i]>>>((d&3)*8))&255;`,
                `if(n==2&&(d==0||d==2))return (Q${i}XY[i]>>>(d*8))&65535;if(n==4&&d==8)return Q${i}D[i];}`,
                "return n==4?g.rw(p):n==2?g.ldrh(p):g.rb(p);}");
        }
        if(p.coordinates?.size){
            const rows=[...p.coordinates].sort((a,b)=>a[0]-b[0]),addresses=[] ,columns=[];
            for(let j=0;j<rows.length;j+=128){
                const a=rows.slice(j,j+128),k=addresses.length;
                addresses.push(`coordA${i}_${k}()`);columns.push(`coordD${i}_${k}()`);
                out.push(`private static int[] coordA${i}_${k}(){return new int[]{${a.map(([p])=>hex(p)).join(",")}};}`,
                    `private static int[] coordD${i}_${k}(){return new int[]{${a.flatMap(([,r])=>r.map(hex)).join(",")}};}`);
            }
            out.push(`private static final int[] C${i}E=combine(new int[][]{${addresses.join(",")}},${rows.length});`,
                `private static final int[][] C${i}D={${columns.join(",")}};`,
                `static int coordEvent${i}(Game g,int p,int n){int i=java.util.Arrays.binarySearch(C${i}E,p);if(i<0)i=-i-2;`,
                `if(i>=0){int d=p-C${i}E[i];if(d>=0&&d<16&&((n==1&&(d==4||d==6||d==8))||`,
                `(n==2&&(d==0||d==2||d==6))||(n==4&&d==12))){int v=C${i}D[i>>>7][4*(i&127)+(d>>>2)];`,
                "return n==4?v:(v>>>((d&3)*8))&(n==1?255:65535);}}",
                "return n==4?g.rw(p):n==2?g.ldrh(p):g.rb(p);}");
        }
        if(p.mapResources.size){
            for(const [base,{keys}] of p.mapResources)
                out.push(`private static final int[] M${i}_${base}={${keys.join(",")}};`);
            out.push(`static int resourceKey${i}(Game g,int p,int b){int d=p-b;if(d>=0&&d%20<2)switch(b){`);
            for(const [base,{keys}] of p.mapResources)
                out.push(`case ${hex(base)}:if(d<${20*keys.length})return (M${i}_${base}[d/20]>>>(8*(d%20)))&255;break;`);
            out.push("}return g.rb(p);}");
        }
        const encounterBanks=[...p.mapResources].filter(([,r])=>r.encounters);
        if(encounterBanks.length){
            function encounterArray(name,values){
                const parts=[];
                for(let j=0;j<values.length;j+=192){
                    const part=name+'Chunk'+(j/192);
                    out.push(`private static int[] ${part}(){return new int[]{${values.slice(j,j+192).map(hexLiteral)}};}`);
                    parts.push(part+'()');
                }
                out.push(`private static final int[] ${name}=combine(new int[][]{${parts}},${values.length});`);
            }
            for(const [b,{encounters:e}] of encounterBanks){
                const id=i+'_'+b,info=[...e.info].sort((a,b)=>a[0]-b[0]),species=[...e.species].sort((a,b)=>a[0]-b[0]);
                encounterArray('EL'+id,e.rows);
                encounterArray('EI'+id,info.map(a=>a[0]));encounterArray('ET'+id,info.map(a=>a[1]));
                encounterArray('ES'+id,species.map(a=>a[0]));encounterArray('EV'+id,species.map(a=>a[1]));
            }
            out.push(`static int encounterRef${i}(Game g,int p,int b){int d=p-b;if(d>=0&&(d%20==4||d%20==8))switch(b){`);
            for(const [b,{encounters:e}] of encounterBanks)
                out.push(`case ${hexLiteral(b)}:if(d<${10*e.rows.length})return g.readProvedCartWord(p,EL${i}_${b}[2*(d/20)+(d%20==8?1:0)]);break;`);
            out.push("}return g.rw(p);}",`static int encounterSlots${i}(Game g,int p,int b){int k;switch(b){`);
            for(const [b] of encounterBanks)
                out.push(`case ${hexLiteral(b)}:k=java.util.Arrays.binarySearch(EI${i}_${b},p);if(k>=0)return g.readProvedCartWord(p+4,ET${i}_${b}[k]);break;`);
            out.push("}return g.rw(p+4);}",`static int encounterSpecies${i}(Game g,int p,int b){int k;switch(b){`);
            for(const [b] of encounterBanks)
                out.push(`case ${hexLiteral(b)}:k=java.util.Arrays.binarySearch(ES${i}_${b},p);if(k>=0)return g.readProvedCartHalf(p,EV${i}_${b}[k]);break;`);
            out.push("}return g.ldrh(p);}");
        }
        if(p.triggers.size){
            const data=[...p.triggers.values()].sort((a,b)=>a.addr-b.addr);
            for(const [suffix,field] of [["A","addr"],["K","tag"],["P","target"]]){
                const parts=[];
                for(let j=0;j<data.length;j+=256)parts.push(data.slice(j,j+256));
                for(const [j,part] of parts.entries())
                    out.push(`private static int[] triggers${i}${suffix}${j}(){return new int[]{${part.map(row=>hex(row[field])).join(",")}};}`);
                out.push(`private static final int[] T${i}${suffix}=combine(new int[][]{${parts.map((_,j)=>`triggers${i}${suffix}${j}()`).join(",")}},${data.length});`);
            }
            out.push(`static int trigger${i}(Game g,int p){int i=java.util.Arrays.binarySearch(T${i}A,p);if(i>=0)return T${i}K[i];`,
                `i=-i-2;if(i<0||T${i}K[i]==0)return g.rb(p);int d=p-T${i}A[i];return d>=1&&d<=4?(T${i}P[i]>>>(8*(d-1)))&255:g.rb(p);}`);
        }
        if(p.predicates?.size){
            const rs=[...p.predicates.values()].sort((a,b)=>a.addr-b.addr);
            for(const [key,col] of [["A",r=>r.addr],["V",r=>r.lhs|(r.rhs<<16)],["P",r=>r.target]]){
                const slices=[];
                for(let k=0;k<rs.length;k+=256)slices.push(rs.slice(k,k+256));
                for(const [j,part] of slices.entries())
                    out.push(`private static int[] predicates${i}${key}${j}(){return new int[]{${part.map(col).map(hex).join(",")}};}`);
                out.push(`private static final int[] C${i}${key}=combine(new int[][]{${slices.map((_,j)=>`predicates${i}${key}${j}()`).join(",")}},${rs.length});`);
            }
            out.push(`static int predicate${i}(Game g,int p){int j=java.util.Arrays.binarySearch(C${i}A,p);if(j<0)j=-j-2;`,
                `if(j>=0){int d=p-C${i}A[j],v=C${i}V[j];if(d<2||v!=0&&d<4)return (v>>>(d*8))&255;`,
                `if(v!=0&&d<8)return (C${i}P[j]>>>((d-4)*8))&255;}return g.rb(p);}`);
        }
        if(p.routePairs?.size){
            for(const [base,{rows}] of p.routePairs)
                out.push(`private static final int[] Q${i}_${base}={${rows.map(hex).join(",")}};`);
            out.push(`static int routePair${i}(Game g,int p,int b,boolean map){int d=p-b;if(d>=0)switch(b){`);
            for(const [base,{stride,rows}] of p.routePairs)
                out.push(`case ${hex(base)}:if(d<${rows.length*stride}&&(d&${stride-1})==0)return (Q${i}_${base}[d/${stride}]>>>(map?16:0))&65535;break;`);
            out.push("}return g.ldrh(p+(map?2:0));}");
        }
        if(p.transitionPairs?.size){
            for(const [base,{incoming}] of p.transitionPairs)
                out.push(`private static final int[] TP${i}_${base}={${incoming.map(hex).join(",")}};`);
            out.push(`static int transitionPair${i}(Game g,int ptr,int base,int row,int field){if(row>=0&&(field&1)==0&&field>=0&&field<8)switch(base){`);
            for(const [base,{incoming}] of p.transitionPairs)
                out.push(`case ${hex(base)}:if(row<${incoming.length}&&ptr==base+8*row){int v=field<4?Q${i}_${base}[row]:TP${i}_${base}[row];return (v>>>((field&2)*8))&65535;}break;`);
            out.push("}return g.ldrh(ptr+field);}");
        }
        if(p.mapRanges?.size){
            for(const [base,rows] of p.mapRanges)
                out.push(`private static final int[] MR${i}_${base}={${rows.map(hex).join(",")}};`);
            out.push(`static int mapRange${i}(Game g,int p,int b){int d=p-b;if(d>=0)switch(b){`);
            for(const [base,rows] of p.mapRanges)out.push(`case ${hex(base)}:if(d<${3*rows.length})return (MR${i}_${base}[d/3]>>>(8*(d%3)))&255;break;`);
            out.push("}return g.rb(p);}");
        }
        if(p.sectionBanks?.size){
            for(const [base,rows] of p.sectionBanks)
                out.push(`private static final int[] BS${i}_${base}={${rows.flat().map(hex).join(",")}};`);
            out.push(`static int sectionField${i}(Game g,int p,int b,int f){int d=p-b;if(d>=0&&(d&15)==0)switch(b){`);
            for(const [base,rows] of p.sectionBanks)out.push(
                `case ${hex(base)}:if(d<${16*rows.length}){int[] a=BS${i}_${base};int j=d>>>2;`,
                "if(f==0)return a[j]&255;if(f==1)return (a[j]>>>8)&255;if(f==2)return a[j]>>>16;",
                "if(f==4||f==8||f==12)return a[j+(f>>>2)];}break;");
            out.push("}return f<2?g.rb(p+f):f==2?g.ldrh(p+f):g.rw(p+f);}");
        }
        if(p.positions.size){
            for(const [base,{rows}] of p.positions){
                const vals=rows.flatMap(r=>[r.g,r.m,r.x,r.y]);
                out.push(`private static final int[] P${i}_${base}={${vals.join(",")}};`);
            }
            out.push(`static int position${i}(Game g,int p,int f,int b){int d=p-b,j=f==4?3:f;if(d>=0&&(d&7)==0&&j>=0&&j<4)switch(b){`);
            for(const [base,{rows}] of p.positions)
                out.push(`case ${hex(base)}:if(d<${8*rows.length})return P${i}_${base}[d/2+j];break;`);
            out.push("}return f<2?(byte)g.rb(p+f):g.ldrsh(p+f);}");
        }
        // The layout's border shape and cells are independent of the
        // playable map grid. Export exactly bw×bh cells per proved layout.
        const lb=[...p.layouts].sort((a,b)=>a[0]-b[0]),br=[...p.borders].sort((a,b)=>a[0]-b[0]);
        for(const [tag,items] of [
            ["LA",lb.map(([a])=>a)],["LM",lb.flatMap(([,r])=>[r.width,r.height,r.border,r.tiles,r.primary,r.secondary,r.bw|(r.bh<<8)])],
            ["BA",br.map(([a])=>a)],["BV",br.map(([,v])=>v)]
        ]){
            const chunks=[];
            for(let j=0;j<items.length;j+=256)chunks.push(items.slice(j,j+256));
            for(const [j,v] of chunks.entries())out.push(`private static int[] layoutMeta${i}${tag}${j}(){return new int[]{${v.map(hex).join(",")}};}`);
            out.push(`private static final int[] ${tag}${i}=combine(new int[][]{${chunks.map((_,j)=>`layoutMeta${i}${tag}${j}()`).join(",")}},${items.length});`);
        }
        if(p.currentConnectionGeometry?.size)out.push(`static int currentConnectionGeometry${i}(Game g,int b,int f,boolean owner){int j=java.util.Arrays.binarySearch(LA${i},b);return owner&&j>=0&&(f==0||f==4)?g.readProvedCartWord(b+f,LM${i}[7*j+(f>>>2)]):g.rw(b+f);}`);
        out.push(`static int layoutInfo${i}(Game g,int p,int f,int n){int i=java.util.Arrays.binarySearch(LA${i},p);`,
            `if(i>=0){if(n==4&&f>=0&&f<24&&(f&3)==0)return LM${i}[7*i+(f>>>2)];`,
            `if(n==1&&(f==24||f==25))return (LM${i}[7*i+6]>>>(8*(f-24)))&255;}`,
            "return n==1?g.rb(p+f):g.rw(p+f);}",
            `static int border${i}(Game g,int p){int j=java.util.Arrays.binarySearch(BA${i},p);return j>=0?BV${i}[j]:g.ldrh(p);}`);
        if(p.grids.size){
            const order=[...p.layouts].sort((a,b)=>a[0]-b[0]),tiles=[...p.grids.values()].sort((a,b)=>a.start-b.start);
            out.push(`private static final int[] LGA${i}={${order.map(([a])=>hex(a)).join(",")}};`,
                `private static final int[] LGW${i}={${order.map(([,l])=>l.width).join(",")}};`,
                `private static final int[] LGH${i}={${order.map(([,l])=>l.height).join(",")}};`,
                `private static final int[] LGT${i}={${order.map(([a])=>hex(p.layoutTiles.get(a))).join(",")}};`,
                `static int geometry${i}(Game g,int p,int f,boolean half){int d=java.util.Arrays.binarySearch(LGA${i},p);if(d>=0){`,
                `if(f==0)return LGW${i}[d];if(f==4)return LGH${i}[d];if(f==12&&!half)return LGT${i}[d];}`,
                "return half?g.ldrh(p+f):g.rw(p+f);}");
            out.push(`private static final int[] TA${i}={${tiles.map(r=>hex(r.start)).join(",")}};`,
                `private static final int[] TW${i}={${tiles.map(r=>r.w).join(",")}};`,
                `private static final int[] TH${i}={${tiles.map(r=>r.h).join(",")}};`);
            const families=[];
            for(const [z,t] of tiles.entries()){
                const parts=[];
                for(let q=0;q<t.runs.length;q+=384)parts.push(t.runs.slice(q,q+384));
                for(const [j,part] of parts.entries())out.push(`private static int[] r${i}_${z}_${j}(){return new int[]{${part.map(hex).join(",")}};}`);
                const fname=`grid${i}_${z}`;
                out.push(`private static int[][] ${fname}(){return new int[][]{new int[]{${t.rows.join(",")}},${parts.map((_,j)=>`r${i}_${z}_${j}()`).join(",")}};}`);
                families.push(fname);
            }
            out.push(`private static final int[][][] GR${i}={${families.map(f=>f+"()").join(",")}};`,
                `static boolean gridRow${i}(Game g,int base){int[] r=g.R;int s=r[0],d=r[1],w=r[2];`,
                "if(s!=r[7]||d!=r[4]||w!=r[8]||w<1||r[9]!=2*w+30||d<base||d>base+0xa000-2*w||(d&1)!=0)return false;",
                `int i=java.util.Arrays.binarySearch(TA${i},s);if(i<0)i=-i-2;`,
                `if(i<0||w!=TW${i}[i])return false;int a=s-TA${i}[i];if(a<0||a%(2*w)!=0||a>=2*w*TH${i}[i])return false;`,
                `int y=a/(2*w);int[][] z=GR${i}[i];for(int j=z[0][y];j<z[0][y+1];j++){int v=z[1+j/384][j%384];for(int n=v>>>16;n>0;n--){g.wh(d,v&65535);d+=2;}}return true;}`);
            if(p.neighborCopies?.size){
                const linked=[...new Set([...p.connectionLayouts.values()].map(x=>x[2]))].sort((a,b)=>a-b);
                out.push(`private static final int[] NG${i}={${linked.map(hex).join(",")}};`,
                    `static boolean neighborGridRow${i}(Game g,int lr,int base,int state){int[] r=g.R;int s=r[0],d=r[1],w=r[2],left=r[4],sp=r[13];`,
                    "if(r[14]!=lr||r[3]!=0x1fffff||s!=r[6]||d!=r[5]||((s|d)&1)!=0||w<1||w>0x1fffff||left<1||(sp&3)!=0)return false;",
                    // copyStackWord is the existing checked, unobserved
                    // canonical WRAM accessor. State offsets are relative
                    // to a bounded canonical SP only after both bounds.
                    "if(!(sp>=0x03000000&&sp<=0x03007fdc||sp>=0x02000000&&sp<=0x0203ffdc)||sp<state+12&&state<sp+36||sp<base+0xa000&&base<sp+36)return false;",
                    "if(g.copyStackWord(28)!=w)return false;int stride=g.copyStackWord(state-sp),height=g.copyStackWord(state+4-sp),vertex=g.copyStackWord(state+8-sp);",
                    "if(stride<1||height<1||vertex!=base||2L*stride*height>0xa000||d<base||d>=base+2L*stride*height)return false;",
                    "int da=(d-base)>>>1;if((long)(da%stride)+w>stride||(long)(da/stride)+left>height)return false;",
                    `int i=java.util.Arrays.binarySearch(TA${i},s);if(i<0)i=-i-2;if(i<0||java.util.Arrays.binarySearch(NG${i},TA${i}[i])<0)return false;`,
                    `int width=TW${i}[i],delta=(s-TA${i}[i])>>>1,y=delta/width,x=delta%width;`,
                    `if(r[7]!=width||x+(long)w>width||y+(long)left>TH${i}[i])return false;`,
                    `int[][] z=GR${i}[i];int at=0,stop=x+w;for(int j=z[0][y];j<z[0][y+1]&&at<stop;j++){int v=z[1+j/384][j%384],after=at+(v>>>16);`,
                    "for(int col=Math.max(at,x);col<Math.min(after,stop);col++){int value=g.readProvedCartHalf(s,v&65535);g.wh(d,value);s+=2;d+=2;}at=after;}return true;}");
            }
        }
        if(p.metatileCells?.size){
            const all=[...p.metatileCells].sort((a,b)=>a[0]-b[0]),order=[...p.sets].sort((a,b)=>a[0]-b[0]);
            out.push(`private static final int[] MT${i}={${order.map(([,r])=>hex(r.tiles)).join(",")}};`,
                `private static final int[] MA${i}={${all.map(([p])=>hex(p)).join(",")}};`,
                `private static final int[] MN${i}={${all.map(([,v])=>v.length).join(",")}};`);
            for(const [j,[,values]] of all.entries()){
                const chunks=[];
                for(let k=0;k<values.length;k+=512)
                    chunks.push(JSON.stringify(values.slice(k,k+512).map(v=>(v+0x10000).toString(16).slice(1)).join("")));
                out.push(`private static String[] metatile${i}_${j}(){return new String[]{${chunks.join(",")}};}`);
            }
            out.push(`private static final String[][] MC${i}={${all.map((_,j)=>`metatile${i}_${j}()`).join(",")}};`,
                `static int metatileBase${i}(Game g,int p){int i=java.util.Arrays.binarySearch(STA${i},p);return i>=0?MT${i}[i]:g.rw(p+12);}`,
                `static int metatileCell${i}(Game g,int p){int i=java.util.Arrays.binarySearch(MA${i},p);if(i<0)i=-i-2;`,
                `if(i<0)return g.ldrh(p);int d=p-MA${i}[i];if((d&1)!=0||d<0||d/2>=MN${i}[i])return g.ldrh(p);`,
                `String s=MC${i}[i][d>>>10];int q=(d&1023)*2,v=0;for(int j=0;j<4;j++){char c=s.charAt(q+j);v=(v<<4)|(c<='9'?c-'0':c-'a'+10);}return v;}`);
        }
        if(p.sets.size){
            const l=[...p.layouts].sort((a,b)=>a[0]-b[0]),sets=[...p.sets].sort((a,b)=>a[0]-b[0]);
            out.push(`private static final int[] SLM${i}={${l.map(([a])=>hex(a)).join(",")}};`,
                `private static final int[] SLO${i}={${l.flatMap(([,m])=>[hex(m.primary),hex(m.secondary)]).join(",")}};`,
                `private static final int[] STA${i}={${sets.map(([a])=>hex(a)).join(",")}};`,
                `private static final int[] STB${i}={${sets.map(([,s])=>hex(s.attr)).join(",")}};`,
                `private static final int[] STN${i}={${sets.map(([,s])=>s.values.length).join(",")}};`,
                `private static final int[] STG${i}={${sets.map(([,s])=>hex(s.graphics)).join(",")}};`,
                `private static final int[] STC${i}={${sets.map(([,s])=>s.compressed).join(",")}};`,
                `private static final int[] STF${i}={${sets.map(([,s])=>hex(s.animate)).join(",")}};`,
                `static int tilesetAnimation${i}(Game g,int p){int i=java.util.Arrays.binarySearch(STA${i},p);return i>=0?STF${i}[i]:g.rw(p+16);}`,
                `private static final int[] STP${i}={${sets.map(([,s])=>hex(s.colors)).join(",")}};`,
                `private static final int[] STK${i}={${sets.map(([,s])=>s.kind).join(",")}};`,
                `static int tilesetPalette${i}(Game g,int p,boolean ptr){int i=java.util.Arrays.binarySearch(STA${i},p);return i>=0?(ptr?STP${i}[i]:STK${i}[i]):ptr?g.rw(p+8):g.rb(p+1);}`,
                `static int tilesetGraphics${i}(Game g,int p,boolean ptr){int i=java.util.Arrays.binarySearch(STA${i},p);return i>=0?(ptr?STG${i}[i]:STC${i}[i]):ptr?g.rw(p+4):g.rb(p);}`);
            const families=[];
            for(const [j,[,s]] of sets.entries()){
                const parts=[];
                for(let k=0;k<s.values.length;k+=256)parts.push(s.values.slice(k,k+256));
                for(const [k,v] of parts.entries())out.push(`private static int[] attributes${i}_${j}_${k}(){return new int[]{${v.map(hex).join(",")}};}`);
                const name=`tileSet${i}_${j}`;
                out.push(`private static int[][] ${name}(){return new int[][]{${parts.map((_,k)=>`attributes${i}_${j}_${k}()`).join(",")}};}`);
                families.push(name);
            }
            out.push(`private static final int[][][] STV${i}={${families.map(name=>name+"()").join(",")}};`,
                `static int tileset${i}(Game g,int p,boolean second){int i=java.util.Arrays.binarySearch(SLM${i},p);return i>=0?SLO${i}[2*i+(second?1:0)]:g.rw(p+(second?20:16));}`,
                `static int attributes${i}(Game g,int p){int i=java.util.Arrays.binarySearch(STA${i},p);return i>=0?STB${i}[i]:g.rw(p+20);}`,
                `static int tileAttribute${i}(Game g,int p,int l,boolean second){int i=java.util.Arrays.binarySearch(SLM${i},l);`,
                `if(i>=0){int k=java.util.Arrays.binarySearch(STA${i},SLO${i}[2*i+(second?1:0)]);`,
                `if(k>=0){int d=p-STB${i}[k];if(d>=0&&(d&3)==0&&d<4*STN${i}[k]){int n=d>>>2;return STV${i}[k][n>>>8][n&255];}}}return g.rw(p);}`);
        }
        const chunks=[];
        for(let k=0;k<p.records.length;k+=64)chunks.push(p.records.slice(k,k+64).flat());
        out.push(`private static final int[][] H${i}={${chunks.map((_,j)=>`fields${i}_${j}()`).join(",")}};`);
        for(const [j,values] of chunks.entries())out.push(`private static int[] fields${i}_${j}(){return new int[]{${values.map(hex).join(",")}};}`);
        out.push(`static int field${i}(Game g,int a){int d=a-${hex(p.headerBegin)};if(d>=0&&d<${28*p.records.length}&&(d&3)==0){int r=d/28;return H${i}[r>>>6][7*(r&63)+(d%28)/4];}return g.rw(a);}`);
        out.push(`static int fieldByte${i}(Game g,int a){int d=a-${hex(p.headerBegin)};return d>=0&&d<${28*p.records.length}?(field${i}(g,a&~3)>>>(8*(d&3)))&255:g.rb(a);}`,
            `static int fieldHalf${i}(Game g,int a){int d=a-${hex(p.headerBegin)};return d>=0&&d<${28*p.records.length}&&(d&1)==0?(field${i}(g,a&~3)>>>(8*(d&3)))&65535:g.ldrh(a);}`);
    }
    if(plans.length)out.push("private static int[] combine(int[][] a,int n){int[] r=new int[n];int k=0;for(int[] v:a){System.arraycopy(v,0,r,k,v.length);k+=v.length;}return r;}");
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeWorldLayout.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit,normalizeTileTransitionFrameAliases,proveTileTransitionAtoms,encounterReaders,tileTransitionFirstAttrsBody,finalizeTileTransitionAttrRows,tileTransitionMixVariantLane,tileTransitionAttrsPointerLane,tileTransitionGraphicsPointerLane,tileTransitionOffsetLane,tileTransitionDelayLane};
