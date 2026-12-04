"use strict";
const {decodeLz77}=require("./bios-visual-lowering");
const ROM=0x08000000,VRAM0=0x06000000,over=(a,n,b,m)=>a<b+m&&b<a+n,hex=x=>"0x"+x.toString(16);

// Independently nominated full and staged battle textbox backgrounds.
// This proof intentionally leaves the already-owned tilemap lane alone.
function discover(rom,{full,staged}={},isProtected=()=>false){
    if(typeof isProtected!=="function")return null;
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
    if(!eq(full,[0xb500])||!eq(full+4,[0x21c0,0x04c9])||
        !eq(full+14,[0x2000,0x2200,0x2300])||!eq(full+24,[0x2000])||
        !eq(full+32,[0x2100,0x2240])||!eq(full+48,[0xbc01,0x4700])||
        !eq(staged,[0xb510,0x0600,0x0e00,0x2400,0x2806,0xd868,0x0080])||
        !eq(staged+16,[0x1840,0x6800,0x4687]))return null;
    const tile=lit(full+2,0),map=lit(full+12,1),pal=lit(full+30,0),switchTable=lit(staged+14,1),
        vramRelay=bl(full+8),palLoader=bl(full+36),mapCopy=bl(full+20),mapFlush=bl(full+26),menu=bl(full+40);
    if(!tile||!pal||!map||!switchTable||((tile.v|pal.v|map.v|switchTable.v)&3)||
        !fit(switchTable.v,28)||!fit(mapCopy,2)||!fit(mapFlush,2)||!fit(menu,2))return null;
    const vt=w(switchTable.v),mt=w(switchTable.v+4),pt=w(switchTable.v+8),
        sv=lit(vt,0),sm=lit(mt,1),sp=lit(pt,0),m= w(switchTable.v+24);
    if(new Set([vt,mt,pt,m]).size!==4||sv?.v!==tile.v||sm?.v!==map.v||sp?.v!==pal.v||
        !eq(vt+2,[0x21c0,0x04c9])||bl(vt+6)!==vramRelay||
        !eq(mt+2,[0x2000,0x2200,0x2300])||bl(mt+8)!==mapCopy||
        !eq(mt+12,[0x2000])||bl(mt+14)!==mapFlush||
        !eq(pt+2,[0x2100,0x2240])||bl(pt+6)!==palLoader||bl(m)!==menu||
        ![vt+10,mt+18,pt+10].every(x=>fit(x,2)&&(h(x)&0xf800)===0xe000))return null;
    const endBranch=p=>p+4+((h(p)<<21)>>20),exit=endBranch(vt+10);
    if(endBranch(mt+18)!==exit||endBranch(pt+10)!==exit||!fit(exit,2))return null;
    const scratch=lit(palLoader+12,6),unfaded=lit(palLoader+22,1),faded=lit(palLoader+36,0),
        palRelay=bl(palLoader+16),copy=bl(palLoader+32);
    if(!eq(palLoader,[0xb570,0x1c0c,0x1c15,0x0424,0x0c24,0x042d])||
        !eq(palLoader+14,[0x1c31])||!eq(palLoader+20,[0x0064])||
        !eq(palLoader+24,[0x1861,0x0c6d,0x1c30,0x1c2a])||
        !eq(palLoader+38,[0x1824,0x1c30,0x1c21,0x1c2a])||bl(palLoader+46)!==copy||
        !eq(palLoader+50,[0xbc70,0xbc01,0x4700])||!eq(copy,[0xdf0b,0x4770])||
        !scratch||!unfaded||!faded||((scratch.v|unfaded.v|faded.v)&3)||
        [scratch,unfaded,faded].some(x=>x.v<0x02000000||x.v>0x02040000-64)||
        over(unfaded.v,512,faded.v,512)||over(scratch.v,64,unfaded.v,512)||over(scratch.v,64,faded.v,512))return null;
    const vrSwi=bl(vramRelay+2),palSwi=bl(palRelay+2);
    if(![vramRelay,palRelay].every(x=>eq(x,[0xb500])&&eq(x+6,[0xbc01,0x4700]))||
        !eq(vrSwi,[0xdf12,0x4770])||!eq(palSwi,[0xdf11,0x4770]))return null;
    const live=[[full,52],[staged,24],[switchTable.v,28],[vt,12],[mt,20],[pt,12],[m,4],[exit,2],
        [vramRelay,10],[palRelay,10],[vrSwi,4],[palSwi,4],[palLoader,56],[copy,4],
        ...[tile,map,pal,switchTable,sv,sm,sp,scratch,unfaded,faded].map(x=>[x.at,4])];
    if(!fit(tile.v,4)||!fit(pal.v,4)||!fit(map.v,4)||!(tile.v+4<pal.v&&pal.v+4<map.v)||
        [[tile.v,pal.v-tile.v],[pal.v,map.v-pal.v]].some(([p,n])=>live.some(([q,m])=>over(p,n,q,m))))return null;
    const bounded=(source,end,min,max,alignment)=>{
        const header=w(source),size=header>>>8;
        if((header&255)!==0x10||size<min||size>max||size%alignment||end-source>0x8000)return null;
        const view={length:end-ROM,readUInt32LE:p=>rom.readUInt32LE(p),readUInt8:p=>rom.readUInt8(p)};
        const decoded=decodeLz77(view,source);
        return decoded&&isProtected(source,ROM+decoded.end-source)===false?decoded:null;
    };
    const tiles=bounded(tile.v,pal.v,32,0x4000,32),colors=bounded(pal.v,map.v,64,64,2);
    if(!tiles||!colors)return null;
    // The WRAM decoder's legal distance-1 run isn't necessarily legal
    // for the VRAM halfword BIOS service. Verify only the tile stream's
    // distances and keep use of the shared decoder for all actual bytes.
    let d=tile.v+4,done=0;
    while(done<tiles.size){
        const flags=b(d++);
        for(let mask=128;mask&&done<tiles.size;mask>>>=1){
            const x=b(d++);
            if(!(flags&mask)){done++;continue;}
            const y=b(d++);
            if((x&15)===0&&y===0)return null;
            done+=(x>>>4)+3;
        }
    }
    if(d!==ROM+tiles.end||done!==tiles.size)return null;
    const words=[];
    for(let i=0;i<32;i++){
        const c=colors.data[2*i]|colors.data[2*i+1]<<8;
        if(c&0x8000)return null;
        words.push(c);
    }
    return {kind:"battle-bg-textbox-assets",tilemap:map.v,full,staged,
        video:{source:tile.v,sourceEnd:ROM+tiles.end,dest:VRAM0,end:VRAM0+tiles.size,
            site:vrSwi,relayLink:(vramRelay+6)|1,caller:[(full+12)|1,(vt+10)|1],halfword:true,bytes:tiles.data},
        palette:{source:pal.v,sourceEnd:ROM+colors.end,dest:scratch.v,end:scratch.v+64,
            site:palSwi,relayLink:(palRelay+6)|1,loaderLink:(palLoader+20)|1,
            caller:[(full+40)|1,(pt+10)|1],halfword:false,words,unfaded:unfaded.v,faded:faded.v}};
}
// The full loader is called immediately after the already typed battle
// window initialization. Nominate the preceding staged family only from
// its independently checked bounded dispatch and terminal function seam.
// That second witness corroborates the family; it does not publish a root
// or assert that an indirect caller to the staged function has been seen.
function prepare(rom,{scan,windows}={},isProtected=()=>false){
    if(scan?.kind!=="native-battle-scanline-descriptor"||windows?.kind!=="native-battle-window-layout"||
        scan.entry!==windows.entry||scan.main!==windows.main||!(scan.entry&1)||
        !Array.isArray(windows.links)||windows.links.length!==4||
        typeof isProtected!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&!(p&1)&&p>=ROM+0xc0&&p<=ROM+rom.length-n,
        h=p=>rom.readUInt16LE(p-ROM);
    const eq=(p,a)=>fit(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const entry=scan.entry-1,boot=bl(entry+60),outer=bl(boot+200),relay=bl(outer+8),init=bl(relay+20),
        full=bl(boot+204),join=entry-8,fallback=join-2;
    if(!eq(entry,[0xb510])||!eq(boot,[0xb530,0xb081,0x2000])||!eq(boot+198,[0x7008])||
        !eq(outer,[0xb500,0x20c5])||!eq(relay,[0xb500,0x2000])||!fit(init,2)||
        !eq(fallback,[0x2401,0x1c20,0xbc10,0xbc02,0x4708])||
        scan.link!==((entry+64)|1)||!fit(full,2)||full===outer||full===relay||
        ![[36,(relay+24)|1],[40,(outer+12)|1],[44,(boot+204)|1],[60,scan.link]]
            .every(([offset,link],i)=>windows.links[i]?.[0]===offset&&windows.links[i]?.[1]===link))return null;
    const {inspect}=require("./local-thumb-dispatch");
    const nominees=[];
    for(let staged=Math.max(ROM+0xc0,entry-512);staged+28<fallback;staged+=2){
        if(!eq(staged,[0xb510,0x0600,0x0e00,0x2400,0x2806]))continue;
        const dispatch=inspect(rom,staged+18-ROM);
        if(!dispatch||dispatch.fallback!==fallback||dispatch.targets.length!==7||
            new Set(dispatch.targets).size!==7||!dispatch.targets.every((x,i,a)=>
                x>=dispatch.table+28&&x<fallback&&(!i||x>a[i-1])))continue;
        const cases=dispatch.targets;
        if(![cases[0]+10,cases[1]+18,cases[2]+10].every(p=>
            fit(p,2)&&(h(p)&0xf800)===0xe000&&p+4+((h(p)<<21)>>20)===join))continue;
        const q=discover(rom,{full,staged},isProtected);
        if(q)nominees.push(q);
    }
    return nominees.length===1?{...nominees[0],origin:{boot,entry,windowCall:boot+200,fullCall:boot+204,
        stagedTransfer:nominees[0].staged+20,stagedEntryReachability:"unproved"}}:null;
}

function source(q){
    const {video:v,palette:p}=q;
    const packed=bytes=>{
        const out=[];
        for(let i=0;i<bytes.length;i+=512)out.push(JSON.stringify(bytes.slice(i,i+512).map(b=>b.toString(16).padStart(2,"0")).join("")));
        return out.join(",\n");
    };
    return ["package com.gba2apk.game;","final class NativeBattleTextbox {",
        "private static boolean word(Game g,int off,int a,int b){if(!g.copyStackWordAvailable(off))return false;int p=g.copyStackWord(off);return p==a||p==b;}",
        "static boolean video(Game g){int[] r=g.R;",
        `if(!Program.NO_CARTRIDGE||r[0]!=${hex(v.source)}||r[1]!=${hex(v.dest)}||r[14]!=${hex(v.relayLink)}||!word(g,0,${hex(v.caller[0])},${hex(v.caller[1])}))return false;`,
        `g.installBiosDecoded(${hex(v.source)},${hex(v.dest)},0,${hex(v.sourceEnd)},${hex(v.end)},${hex(v.end)},false,true,true,TILES);return true;}`,
        "static boolean palette(Game g){int[] r=g.R;",
        `if(!Program.NO_CARTRIDGE||r[0]!=${hex(p.source)}||r[1]!=${hex(p.dest)}||r[2]!=64||r[4]!=0||r[5]!=(64<<16)||r[6]!=r[1]||r[14]!=${hex(p.relayLink)}||!word(g,0,${hex(p.loaderLink)},${hex(p.loaderLink)})||!word(g,16,${hex(p.caller[0])},${hex(p.caller[1])}))return false;`,
        `g.installBiosDecoded(${hex(p.source)},${hex(p.dest)},0,${hex(p.sourceEnd)},${hex(p.end)},${hex(p.end)},false,false,true,PALETTE);return true;}`,
        "private static final String[] TILES={",packed(v.bytes),"};",
        "private static final String[] PALETTE={",packed(p.words.flatMap(w=>[w&255,w>>>8])),"};","}",""].join("\n");
}
function sites(q){
    if(q?.kind!=="battle-bg-textbox-assets")return new Map();
    return new Map([[q.video.site,"NativeBattleTextbox.video(g)"],[q.palette.site,"NativeBattleTextbox.palette(g)"]]);
}
function emit(dir,q){require("node:fs").writeFileSync(require("node:path").join(dir,"NativeBattleTextbox.java"),source(q));}
module.exports={discover,prepare,source,sites,emit};
