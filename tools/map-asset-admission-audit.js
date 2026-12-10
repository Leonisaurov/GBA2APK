"use strict";
// Optional offline inventory of WorldLayout's static admissions. The
// translator does not import this tool. A set bit never claims that a
// native caller reached (or passed) the runtime guard.
const fs=require("node:fs");
const ROLES=Object.freeze([
    "headerGetter","layoutVector","gridRow","primaryDescriptor","secondaryDescriptor",
    "primaryCompressedSource","secondaryCompressedSource","primaryPaletteSource",
    "secondaryPaletteSource","primaryMetatile","secondaryMetatile","primaryAttributes",
    "secondaryAttributes","eventDescriptor"
]);
const hex=v=>v===undefined||v===null?null:"0x"+(v>>>0).toString(16);
function inventory(world,options={}){
    if(!Array.isArray(world?.plans)||!(world.sites instanceof Map))throw new TypeError("invalid WorldLayout admission snapshot");
    const {group,number}=options,planSelection=options.plan;
    for(const [k,v] of Object.entries({group,number,plan:planSelection}))
        if(v!==undefined&&(!Number.isInteger(v)||v<0))throw new RangeError("invalid "+k);
    if((group===undefined)!==(number===undefined))throw new RangeError("--group and --number must be specified together");
    const tiles=new Map(),palettes=new Map();
    for(const n of world.tileSources??[]){
        if(!tiles.has(n.source))tiles.set(n.source,[]);
        tiles.get(n.source).push(hex(n.heap));
    }
    for(const n of world.paletteSources??[]){
        const key=n.source+":"+n.bytes;
        if(!palettes.has(key))palettes.set(key,[]);
        palettes.get(key).push(hex(n.helper));
    }
    const rows=[];
    for(const [i,p] of world.plans.entries()){
        if(planSelection!==undefined&&i!==planSelection)continue;
        const siteNames=new Set();
        for(const src of world.sites.values()){
            if(typeof src!=="string")continue;
            for(const m of src.matchAll(/\bNativeWorldLayout\.([A-Za-z]+)(\d+)\(/g))
                if(+m[2]===i)siteNames.add(m[1]);
        }
        const canvasOwners=new Set([...p.canvasReaders?.values()??[]].map(r=>r.canvas));
        // Tie the emitted row guard to this plan and one of its proved
        // owners; the translated guard still checks the live registers.
        const rowGuard=[...world.copies?.values()??[]].some(guards=>guards.some(s=>
            [...canvasOwners].some(base=>s.endsWith("NativeWorldLayout.gridRow"+i+"(g,"+hex(base)+")"))));
        const groups=group===undefined?p.groups.entries():group<p.groups.length?[[group,p.groups[group]]]:[];
        for(const [g,start] of groups){
            const end=p.groups[g+1]??p.records.length;
            if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>p.records.length||end<=start)continue;
            const ordinals=number===undefined?Array.from({length:end-start},(_,m)=>m):number<end-start?[number]:[];
            for(const n of ordinals){
                const slot=start+n,row=p.records[slot],layout=p.layouts?.get(row[0]),grid=p.layoutTiles?.get(row[0]);
                const status={headerGetter:siteNames.has("group")&&siteNames.has("header"),
                    layoutVector:siteNames.has("layout")&&p.layoutVector?.values[(row[4]>>>16)-1]===row[0],
                    gridRow:rowGuard&&p.grids?.has(grid),eventDescriptor:siteNames.has("eventPointer")&&p.events?.has(row[1])};
                const sources={};
                for(const [kind,role] of ["primary","secondary"].entries()){
                    const address=layout?.[role],s=p.sets?.get(address),descriptor=s?.kind===kind&&siteNames.has("tileset"),
                        compressed=descriptor&&s.compressed===1,graphicsHelpers=compressed?tiles.get(s.graphics):null;
                    // The uncompressed native branch is not covered by
                    // this inventory's queued-LZ admission, even when
                    // another independently lowered copy may handle it.
                    const paletteSource=descriptor?s.colors+(kind?224:2):undefined,paletteBytes=kind?192:222;
                    const paletteHelpers=palettes.get(paletteSource+":"+paletteBytes);
                    status[role+"Descriptor"]=descriptor;
                    status[role+"CompressedSource"]=compressed&&!!graphicsHelpers?.length&&siteNames.has("tilesetGraphics");
                    status[role+"PaletteSource"]=descriptor&&!!paletteHelpers?.length&&siteNames.has("tilesetPalette");
                    status[role+"Metatile"]=descriptor&&p.metatileCells?.has(s.tiles)&&
                        siteNames.has("metatileBase")&&siteNames.has("metatileCell");
                    status[role+"Attributes"]=descriptor&&!!s.values?.length&&siteNames.has("attributes")&&siteNames.has("tileAttribute");
                    sources[role]={descriptor:hex(address),graphics:hex(s?.graphics),
                        graphicsRoute:!descriptor?"unproved":compressed?"queued-lz":"raw-not-audited",
                        graphicsHelpers:graphicsHelpers??[],palette:hex(paletteSource),paletteBytes,paletteHelpers:paletteHelpers??[]};
                }
                const bits=ROLES.reduce((a,k,j)=>a|(status[k]?1<<j:0),0);
                rows.push({plan:i,group:g,number:n,header:hex(p.headerBegin+28*slot),layout:hex(row[0]),
                    width:layout?.width??null,height:layout?.height??null,grid:hex(grid),bitmap:hex(bits),
                    admitted:ROLES.filter(k=>status[k]),notAdmitted:ROLES.filter(k=>!status[k]),sources});
            }
        }
    }
    return {kind:"offline-static-admission-only",roles:ROLES,rows};
}
function main(args){
    if(!args.length)throw new Error("usage: node tools/map-asset-admission-audit.js ROM.gba [--plan N] [--group N --number N]");
    const options={};
    for(let i=1;i<args.length;i+=2){
        const name=args[i].slice(2);
        if(!["--plan","--group","--number"].includes(args[i])||!(i+1<args.length)||!/^\d+$/.test(args[i+1])||
            Object.hasOwn(options,name))throw new Error("invalid option "+args[i]);
        options[name]=Number(args[i+1]);
    }
    const file=fs.statSync(args[0]);
    if(!file.isFile()||file.size<0xc0||file.size>0x02000000)throw new RangeError("expected a bounded GBA cartridge file");
    const rom=fs.readFileSync(args[0]);
    if(rom.length<0xc0||rom.length>0x02000000)throw new RangeError("expected a bounded GBA cartridge file");
    const world=require("./world-layout").prepare(rom);
    const audit=inventory(world,options);
    process.stdout.write(JSON.stringify(audit,null,2)+"\n");
    if(!audit.rows.length)process.exitCode=1;
}
if(require.main===module){
    try{main(process.argv.slice(2));}catch(e){process.stderr.write(e.message+"\n");process.exitCode=1;}
}
module.exports={inventory,ROLES};
