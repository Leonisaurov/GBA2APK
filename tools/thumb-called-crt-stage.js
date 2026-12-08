"use strict";

// Experimental transaction over the emitted original-byte block inventory.
// The expected layout digest must be obtained independently of the ROM and
// JSON. A digest only identifies a layout; this module does not authenticate
// who made it. Never construct the layout from the copy's source literals.
const {createHash}=require("node:crypto");
const {inspectResetCorridor}=require("./thumb-called-crt-root");
const {inspect:inspectRoles}=require("./closed-startup-byte-roles");
const {inspect:inspectSites}=require("./thumb-called-crt-render-sites");
const {lower}=require("./thumb-called-crt-java-load");
const {translateThumb}=require("./arm");
const B=0x08000000,LIMIT=0x1000;
const prepared=new WeakMap();
const sha256=s=>createHash("sha256").update(s).digest("hex");

function spansFor(rom,root){
    const spans=[],keys=new Set(),heads=new Map();
    const word=a=>rom.readUInt32LE(a-B),half=a=>rom.readUInt16LE(a-B);
    const add=(start,bytes,kind)=>{
        const key=start+":"+bytes+":"+kind;
        if(!keys.has(key)){keys.add(key);spans.push({start,bytes,kind});}
    };
    const reset=word(B),arm=B+8+4*((reset<<8)>>8),ldr=word(arm);
    const armLiteral=arm+8+((ldr&0x800000)?1:-1)*(ldr&0xfff);
    add(arm,8,"arm");add(armLiteral,4,"literal");
    for(const pc of [B,arm,arm+4])heads.set(pc,{width:4,thumb:false});
    for(const pc of root.incoming.keys()){
        if(pc===arm||pc===arm+4)continue;
        const op=half(pc),wide=(op&0xf800)===0xf000;
        add(pc,wide?4:2,"thumb");
        heads.set(pc,{width:wide?4:2,thumb:true});
        if((op&0xf800)===0x4800)add(((pc+4)&~3)+4*(op&255),4,"literal");
    }
    return {spans,heads};
}

function prepare(rom,{registers,dataLayout,expectedLayoutSha256}={}){
    const no=reason=>Object.freeze({status:"unchanged",reason,admission:false,fence:null});
    if(!Buffer.isBuffer(rom)||rom.length>LIMIT||rom.length<0xd0||
       typeof dataLayout!=="string"||Buffer.byteLength(dataLayout)>65536||
       typeof expectedLayoutSha256!=="string"||!/^[a-f0-9]{64}$/.test(expectedLayoutSha256))
        return no("input");
    if(sha256(dataLayout)!==expectedLayoutSha256)return no("layout-digest");
    let layout;
    try{layout=JSON.parse(dataLayout);}catch{return no("layout-json");}
    if(!Array.isArray(layout?.ranges)||!layout.ranges.length||layout.ranges.length>32)
        return no("layout-shape");
    if(layout.romSha256!==sha256(rom))return no("image-mismatch");
    // This first pass matches only candidate geometry, not authority. It
    // derives rooted intervals before they are reconciled with source data.
    const root=inspectResetCorridor(rom,{registers,owns:({start,bytes,kind})=>
        layout.ranges.some(r=>r?.start===start&&r.bytes===bytes&&r.kind===kind)});
    if(!root)return no("closed-root");
    const {spans,heads}=spansFor(rom,root);
    const roles=inspectRoles(rom,{rootedSpans:spans,dataLayout:layout});
    if(roles.status!=="roles-checked")return no(roles.reason);

    const ownerRows=new Map(),claims=[];
    for(const row of root.shape.rows){
        if(!row.bytes)continue;
        const {source:start,bytes,link}=row;
        const id=roles.ownerForRange({start,end:start+bytes,kind:"initialized-data"});
        if(id===null)return no("uncertified-owner");
        ownerRows.set(link,id);
        if(claims.some(c=>c.id===id))continue;
        const cells=[];
        for(let a=start;a<start+bytes;a+=4){
            const v=roles.ledger.inspect(id,a,4);
            if(v.status!=="consistent"||v.address!==a)return no("uncertified-word");
            cells.push({address:a,width:4,value:v.value});
        }
        claims.push({id,owner:id,type:"immutable-copy-source",start,bytes,cells});
    }
    const data=layout.ranges.map(({start,bytes})=>[start,start+bytes]);
    const fence=Object.freeze({admission:false,intersects(address,bytes){
        return Number.isSafeInteger(address)&&Number.isSafeInteger(bytes)&&bytes>0&&
            address>=B&&address+bytes<=B+0x02000000&&
            data.some(([a,b])=>address<b&&a<address+bytes);
    }});
    const receipt=Object.freeze({status:"prepared-called-crt-copy",reason:null,admission:false,fence});
    prepared.set(receipt,{root,heads,roles,ownerRows,claims,registers:{...registers},hash:layout.romSha256});
    return receipt;
}

function checkHeads(blocks,heads){
    const seen=new Set(),keys=new Set(),mark=/^  \/\* 0x([0-9a-f]+):[^\r\n]* \*\/$/;
    for(const b of blocks){
        if(!Number.isSafeInteger(b?.key)||b.key<B||b.key>=B+LIMIT||
           b.aliasOf!==undefined||b.auditRoot==="pointer-scan"||b.pointerGuess===true||
           keys.has(b.key)||!Array.isArray(b.lines)||!b.lines.length)return false;
        keys.add(b.key);
        const thumb=(b.key&1)!==0;
        let next=b.key&~1,count=0;
        for(const line of b.lines){
            if(typeof line!=="string")return false;
            if(!/^\s*\/\*/.test(line))continue;
            const m=mark.exec(line);
            if(!m)return false;
            const pc=parseInt(m[1],16),instruction=heads.get(pc);
            if(pc!==next||!instruction||instruction.thumb!==thumb)return false;
            seen.add(pc);count++;next+=instruction.width;
        }
        if(!count||!mark.test(b.lines[0]))return false;
    }
    // The stock compiler can bypass the reset header instruction at Base.
    return [...heads.keys()].every(pc=>pc===B||seen.has(pc));
}

function stagePrepared(rom,blocks,receipt){
    const no=reason=>({status:"unchanged",reason,admission:false,blocks});
    const p=prepared.get(receipt);
    if(!p||!Buffer.isBuffer(rom)||rom.length>LIMIT||!Array.isArray(blocks))return no("prepared-input");
    if(sha256(rom)!==p.hash)return no("image-mismatch");
    const {root,heads,roles,ownerRows,claims,registers}=p;
    if(!checkHeads(blocks,heads))return no("closed-emitted-program");
    const render=(op,pc)=>translateThumb(op,pc,null);
    const matches=inspectSites(rom,blocks,root.shape,root.renderWitness,render);
    if(!matches)return no("emitted-sites");
    const pc=root.shape.load,original=render(rom.readUInt16LE(pc-B),pc);
    // The effect adapter independently protects the same loop; avoid
    // submitting its original instruction lanes twice to the ledger.
    const protectedSpans=roles.protectedSpans.filter(x=>
        x.start<root.shape.loop||x.start>=root.shape.loop+20);
    const adapted=lower(rom,{proof:root.shape,registers,original,
        sourceOwners:ownerRows,claims,protectedSpans});
    if(adapted.status!=="candidate-called-crt-load")return no(adapted.reason);

    // Publish a new array only after all checks have passed. Do not mutate
    // any old block or line array, including on a successful call.
    const result=blocks.slice();
    for(const {blockIndex,lineIndex} of matches.sites){
        const block=blocks[blockIndex],lines=block.lines.slice();
        lines[lineIndex]="  "+adapted.code;
        result[blockIndex]={...block,lines};
    }
    return {status:"staged-called-crt-copy",reason:null,admission:false,
        words:adapted.words,sites:matches.sites.length,owners:matches.sites.map(x=>x.key),blocks:result};
}
function stage(rom,blocks,evidence){
    const receipt=prepare(rom,evidence);
    if(receipt.status!=="prepared-called-crt-copy")
        return {status:"unchanged",reason:receipt.reason,admission:false,blocks};
    return stagePrepared(rom,blocks,receipt);
}
module.exports={prepare,stage,stagePrepared};
