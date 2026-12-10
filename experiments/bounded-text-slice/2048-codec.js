"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),crypto=require("node:crypto");
const source="https://github.com/jonot-cyber/2048-zig/blob/993cc60fd0f4699bee5dfd9c9e032013e72fde3d/src/alphabet.zig#L901-L942";

const reference=b=>b===10?"LF":b>=32&&b<=126?"glyph":"ignored";
const decoded=b=>b===10?"LF":((b-127)&255)<161?"ignored":"glyph";
for(let b=0;b<256;b++)a.equal(decoded(b),reference(b));
function events(stream,n,codec){
    a.ok(n>=0&&n<=stream.length);
    let y=0;
    const result=[];
    for(let i=0;i<n;i++){
        const kind=codec(stream[i]);
        if(kind==="LF"){y+=8;result.push([kind,y]);}
        if(kind==="glyph")result.push([kind,y,stream[i]-32]);
    }
    return result;
}
const sample=[65,0,10,66,127,195,67];
a.deepEqual(events(sample,6,decoded),[["glyph",0,33],["LF",8],["glyph",8,34]]);
a.notDeepEqual(events(sample,sample.indexOf(0),decoded),events(sample,6,decoded),"NUL is not a sentinel");
a.notDeepEqual(events(sample,6,b=>b===10?"ignored":decoded(b)),events(sample,6,decoded),"LF cannot be skipped");
a.notDeepEqual(events(sample,7,decoded),events(sample,6,decoded),"next lane is not owned");

const rom=fs.readFileSync(process.argv[2]);
a.equal(crypto.createHash("sha256").update(rom).digest("hex"),
    "e18972a528ee210212a100a77bbd10b606487d67d2dcd4ccf0b6cee762c66dd7");
const base=0x08000000, lma=0x080072dc, end=lma+23;
const h=p=>{a.ok(p>=base&&p+2<=0x08006630);return rom.readUInt16LE(p-base);};
function exact(p,ops){a.deepEqual(ops.map((_,i)=>h(p+i*2)),ops);}
exact(0x080013c8,[0x9006,0x5c10,0x280a,0xd10c]); // indexed byte and LF
exact(0x080013ea,[0x0001,0x397f,0x24ff,0x4021,0x29a1,0x990d,0xd3e2]);
exact(0x08001404,[0x3820,0x4020,0x0102]); // glyph index byte-32

// Read only the explicitly requested bounded slice to verify its schema.
// Never emit content, classify adjacent lanes, or use this as CRT authority.
let printableOrLF=true;
for(let p=lma;p<end;p++)printableOrLF &&= decoded(rom.readUInt8(p-base))!=="ignored";
console.log(JSON.stringify({source,checkedBytes:23,printableOrLF,predicateCases:256,
    authorizesCrtWords:false,authorizesRuntime:false}));
