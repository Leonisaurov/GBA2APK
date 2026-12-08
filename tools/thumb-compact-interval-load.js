"use strict";

// Emit one attested canonical Thumb LDM interval. This does not infer
// ownership, prove control-flow, or install/authorize an executable block.
const {translateThumb}=require("./arm");
const {buildLedger}=require("./typed-immutable-rom-ledger");
const B=0x08000000, E=0x0a000000, LIMIT=32768;
// Stock emission rewrites token-like text even inside strings. This alphabet
// contains no digits, C, quote, backslash, semicolon, or parentheses, so its
// literals cannot alias CPSR, the numeric suffix rule, or C-call tokens.
const CHARS=Array.from({length:64},(_,n)=>String.fromCharCode(0x3f+n))
    .join("").replace("C","!").replace(String.fromCharCode(0x5c),"&");
const int=Number.isSafeInteger, hex=n=>"0x"+n.toString(16);

function lower(rom,{key,original,start,bytes,id,claims,protectedSpans=[]}={}){
    const no=reason=>({status:"unchanged",reason,code:original,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length>E-B||!int(key)||key<B+0xc1||key>=E||
        !(key&1)||typeof original!=="string"||!int(start)||start<B+0xcc||start%4||
        !int(bytes)||bytes<4||bytes>LIMIT||bytes>E-start||bytes>B+rom.length-start||
        typeof id!=="string"||!Array.isArray(claims)||!Array.isArray(protectedSpans)||
        protectedSpans.length>=1024)return no("input");
    const pc=key-1, off=pc-B;
    if(off+2>rom.length)return no("site");
    const op=rom.readUInt16LE(off), base=(op>>>8)&7;
    if((op&0xf800)!==0xc800||!(op&255))return no("encoding");
    const regs=Array.from({length:8},(_,r)=>r).filter(r=>op&(1<<r));
    const stride=4*regs.length;
    if(bytes%stride)return no("stride");
    if(original!==translateThumb(op,pc,null))return no("stock-effect");
    const owner=claims.find(c=>c?.id===id);
    if(!owner||owner.type!=="immutable-copy-source"||owner.start!==start||owner.bytes!==bytes||
       (owner.aliases??[]).length!==0)return no("exact-owner");
    let ledger;
    try{ledger=buildLedger(rom,{claims,protectedSpans:[...protectedSpans,{start:pc,bytes:2}]});}
    catch{return no("ledger");}
    let packed="";
    for(let i=0;i<bytes;i+=4){
        const p=ledger.inspect(id,start+i,4);
        if(p.status!=="consistent"||p.address!==start+i)return no("incomplete-or-conflicted");
        for(let shift=0;shift<36;shift+=6)packed+=CHARS[p.value>>>shift&63];
    }
    // Six ASCII characters encode each 32-bit word. 32 KiB of accepted
    // words occupy 49,152 modified UTF-8 bytes, below the class-file literal
    // ceiling. No Java array is rebuilt per iteration or switch case per
    // address. Each assignment still precedes its subsequent bus read.
    const reads=regs.map((r,i)=>'_tlWord=0; for (int _tlJ=0; _tlJ<6; _tlJ++) _tlWord |= "'+CHARS+
        '".indexOf(_tlData.charAt(_tlPos++)) << (_tlJ*6); R['+r+']=g.readProvedCartWord(_tlEa + '+(i*4)+', _tlWord);').join(" ");
    const writeback=!regs.includes(base), from=hex(start), to=hex(start+bytes);
    return {status:"guarded-compact-thumb-interval-load",reason:null,admission:false,
        iterations:bytes/stride,words:bytes/4,stride,base,registers:regs,writeback,
        code:'{ int _tlBase=R['+base+'], _tlEa=_tlBase & ~3; if (_tlEa>='+from+' && _tlEa<'+to+
            ' && (_tlEa-'+from+') % '+stride+' == 0) { String _tlData="'+packed+
            '"; int _tlPos=(_tlEa-'+from+')/4*6, _tlWord; '+reads+
            (writeback?' R['+base+']=_tlBase + '+stride+';':'')+' } else { '+original+' } }'};
}
module.exports={lower};
