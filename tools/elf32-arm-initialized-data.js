"use strict";

const {createHash}=require("node:crypto");
const ROM=0x08000000, ROM_MAX=0x02000000, FIRST_DATA=ROM+0xcc;
const WRAM=[[0x02000000,0x02040000],[0x03000000,0x03007ffc]];
const sha256=b=>createHash("sha256").update(b).digest("hex");
const contains=(a,n,b,m)=>m>0&&b>=a&&m<=n&&b-a<=n-m;
const overlaps=(a,n,b,m)=>n>0&&m>0&&a<b+m&&b<a+n;
const touchesAlias=(a,n)=>[[0x0a000000,0x0e000000],[0x02040000,0x03000000],
    [0x03008000,0x04000000]].some(([lo,hi])=>overlaps(a,n,lo,hi-lo));
const withinWram=(a,n)=>WRAM.some(([lo,hi])=>contains(lo,hi-lo,a,n));
const power2=n=>n>0&&(n&(n-1))===0;

// The caller must obtain trustedElfSha256 independently from a known
// bare-metal GBA link. A digest read from the same untrusted upload does
// not authenticate the input. No startup pointer, code proof or symbols
// are used to nominate data, and no execution/translation is authorized.
function extract(rom,elf,{trustedElfSha256}={}){
    const fail=reason=>Object.freeze({status:"unproved",reason,admission:false});
    if(!Buffer.isBuffer(rom)||rom.length<0xd0||rom.length>ROM_MAX||rom[0xb2]!==0x96||
        !Buffer.isBuffer(elf)||elf.length<52||elf.length>64*1024*1024||
        typeof trustedElfSha256!=="string"||!/^[a-f0-9]{64}$/.test(trustedElfSha256))
        return fail("input");
    if(sha256(elf)!==trustedElfSha256)return fail("elf-identity");
    const u16=o=>elf.readUInt16LE(o),u32=o=>elf.readUInt32LE(o);
    if(u32(0)!==0x464c457f||elf[4]!==1||elf[5]!==1||elf[6]!==1||
        u16(16)!==2||u16(18)!==40||u32(20)!==1||u16(40)!==52||
        u16(42)!==32||u16(46)!==40)
        return fail("elf-format");
    const phoff=u32(28),shoff=u32(32),phnum=u16(44),shnum=u16(48),shstr=u16(50);
    if(!phnum||phnum>64||shnum<2||shnum>1024||shstr>=shnum||
        phoff<52||shoff<52||!contains(0,elf.length,phoff,phnum*32)||
        !contains(0,elf.length,shoff,shnum*40)||overlaps(phoff,phnum*32,shoff,shnum*40))
        return fail("elf-tables");
    const loads=[], sections=[];
    for(let i=0;i<phnum;i++){
        const p=phoff+32*i,type=u32(p);
        // This is a static bare-metal extraction. Dynamic/TLS/interpreter
        // metadata are not modeled; other non-load headers are not owners.
        if(type===2||type===3||type===7)return fail("elf-runtime");
        if(type!==1)continue;
        const offset=u32(p+4),vma=u32(p+8),lma=u32(p+12),filesz=u32(p+16),
            memsz=u32(p+20),flags=u32(p+24),align=u32(p+28);
        if(!memsz||memsz<filesz||vma+memsz>0x100000000||lma+filesz>0x100000000||
            offset>elf.length||filesz>elf.length-offset||
            (align>1&&(!power2(align)||vma%align!==offset%align))||(flags&~7))
            return fail("elf-load");
        if(touchesAlias(vma,memsz)||touchesAlias(lma,filesz))return fail("elf-alias-load");
        loads.push({offset,vma,lma,filesz,memsz,flags,index:i});
    }
    if(!loads.length)return fail("elf-load");
    for(let i=0;i<shnum;i++){
        const p=shoff+40*i,type=u32(p+4),flags=u32(p+8),vma=u32(p+12),
            offset=u32(p+16),size=u32(p+20),align=u32(p+32);
        if(i===0){if(elf.subarray(p,p+40).some(Boolean))return fail("elf-null-section");continue;}
        if(vma+size>0x100000000||(type!==8&&(offset>elf.length||size>elf.length-offset))||
            (align>1&&(!power2(align)||((flags&2)!==0&&vma%align))))
            return fail("elf-section");
        sections.push({type,flags,vma,offset,size,index:i});
    }
    const ranges=[], destinations=[];
    for(const s of sections){
        if(s.type!==1||s.flags!==3||!withinWram(s.vma,s.size))continue;
        if(s.vma%4||s.size%4)return fail("data-alignment");
        // Search without first filtering flags: a second structurally valid
        // load must not be hidden just because it advertises different flags.
        const candidates=loads.filter(p=>contains(p.offset,p.filesz,s.offset,s.size)&&
            contains(p.vma,p.memsz,s.vma,s.size)&&s.offset-p.offset===s.vma-p.vma);
        if(candidates.length!==1)return fail("data-mapping");
        const p=candidates[0],start=p.lma+s.offset-p.offset;
        if(p.flags!==6||start<FIRST_DATA||start%4||!contains(ROM,rom.length,start,s.size))
            return fail("data-load");
        if(loads.some(q=>q!==p&&(overlaps(s.vma,s.size,q.vma,q.memsz)||
            overlaps(start,s.size,q.lma,q.filesz)||overlaps(s.offset,s.size,q.offset,q.filesz))))
            return fail("data-load-overlap");
        if(overlaps(s.offset,s.size,0,52)||overlaps(s.offset,s.size,phoff,phnum*32)||
            overlaps(s.offset,s.size,shoff,shnum*40)||
            sections.some(t=>t!==s&&(((t.flags&2)!==0&&overlaps(s.vma,s.size,t.vma,t.size))||
            (t.type!==8&&overlaps(s.offset,s.size,t.offset,t.size)))))
            return fail("data-section-overlap");
        // An allocated section can independently declare a ROM role for
        // these bytes even if no competing PT_LOAD or file range exists.
        // Treat canonical and physically mirrored section VMAs alike.
        if(sections.some(t=>t!==s&&(t.flags&2)!==0&&
            [0,ROM_MAX,2*ROM_MAX].some(delta=>overlaps(start+delta,s.size,t.vma,t.size))))
            return fail("data-rom-section-overlap");
        const bytes=elf.subarray(s.offset,s.offset+s.size);
        if(!bytes.equals(rom.subarray(start-ROM,start-ROM+s.size)))return fail("data-rom-mismatch");
        if(ranges.length===32||ranges.some(r=>overlaps(start,s.size,r.start,r.bytes)))
            return fail("data-range-overlap");
        const id="elf-data-"+s.index;
        ranges.push(Object.freeze({id,kind:"initialized-data",start,bytes:s.size,hexBytes:bytes.toString("hex")}));
        destinations.push(Object.freeze({id,destination:s.vma,bytes:s.size,section:s.index,segment:p.index}));
    }
    if(!ranges.length)return fail("no-initialized-data");
    return Object.freeze({status:"layout-derived",admission:false,
        dataLayout:Object.freeze({romSha256:sha256(rom),ranges:Object.freeze(ranges)}),
        destinations:Object.freeze(destinations)});
}

module.exports={extract};
