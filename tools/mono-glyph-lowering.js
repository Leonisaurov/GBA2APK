"use strict";
const fs=require("node:fs"),path=require("node:path");
const BASE=0x08000000,MIN=0xc0,ROWS=8,GLYPHS=96,LOAD=0xe5d34000;
const hex=n=>"0x"+(n>>>0).toString(16);
function imm(op){
    const n=2*((op>>>8)&15),b=op&255;
    return ((b>>>n)|(b<<(32-n)))>>>0;
}
function inspect(rom,p){
    const read=n=>rom.readUInt32LE(n);
    if(p<MIN+20||p+64>rom.length||read(p)!==LOAD||
        read(p-16)!==0xe2422020||read(p-12)!==0xe0833182||
        read(p-8)!==0xe3a06008||read(p-4)!==0xe3a05008)return null;
    // Verify the complete pair/row painter, including exact loop back-edges
    // and the packed VRAM stores. Do not bless arbitrary indexed byte reads.
    const loop=[0xe2833001,0xe3a07000,0xe1b040a4,0x23877c01,0xe1b040a4,
        0x23877001,0xe1c070b0,0xe2400002,0xe2555002,0x1afffff6,
        0xe28000f8,0xe2566001,0x1afffff0,0xe8bd00ff,0xe12fff1e];
    if(!loop.every((w,i)=>read(p+4+i*4)===w))return null;
    let start=-1,ptr=0;
    for(let at=p-20;at>=Math.max(MIN,p-32);at-=4){
        const op=read(at),upper=(op&0xfffff000)>>>0;
        if(upper===0xe3a03000){ptr=(ptr|imm(op))>>>0;start=at;break;}
        if(upper!==0xe3833000)return null;
        ptr|=imm(op);
    }
    const font=ptr-BASE,painter=font+GLYPHS*ROWS;
    if(start<0||font<MIN||(font&3)||painter+4>rom.length||
        start-painter<4||start-painter>32||read(painter)!==0xe92d00ff)return null;
    // This resource family has a printable-ASCII bank directly before the
    // painter. Space is blank; all access is constrained by character/row.
    for(let i=0;i<ROWS;i++)if(rom.readUInt8(font+i)!==0)return null;
    return {site:BASE+p,base:BASE+font,read:(c,r)=>rom.readUInt8(font+c*ROWS+r)};
}
exports.find=function(rom){
    if(rom.length<MIN+84)return [];
    const plans=[],end=rom.length-63;
    const starts=typeof rom.matchWords==="function"?rom.matchWords(LOAD,MIN+20,end,524288):[];
    if(typeof rom.matchWords!=="function"){
        for(let p=MIN+20;p<end;p+=4)if(rom.readUInt32LE(p)===LOAD){
            if(starts.length>=524288)return [];
            starts.push(p);
        }
    }
    for(const p of starts){
        const plan=inspect(rom,p);
        if(!plan)continue;
        if(plans.length===16)return [];
        plans.push(plan);
    }
    return plans;
};
// A separate 8x8 resource form loads two packed 4-row halves for the
// renderer. Prove the local consumer and that the bounded table is data
// at the cartridge tail, not an arbitrary readable cartridge range.
exports.findPacked=function(rom){
    const p=rom.length-GLYPHS*ROWS-16,font=p+16,w=at=>rom.readUInt32LE(at);
    if(p<MIN+20||(p&3)||w(p)!==0xe893000c)return [];
    const adr=w(p-8),call=w(p+4);
    if(w(p-20)!==0xe92d400e||w(p-16)!==0xe2422020||w(p-12)!==0xe1a02182||
        (adr&0xfffff000)>>>0!==0xe28f3000||w(p-4)!==0xe0833002||
        (call>>>24)!==0xeb||w(p+8)!==0xe2800008||w(p+12)!==0xe8bd800e)return [];
    const consumer=p+12+4*((call<<8)>>8);
    if(p+imm(adr)!==font||consumer<MIN||consumer+4>p-20||
        (w(consumer)&0xffff0000)>>>0!==0xe92d0000||w(font)!==0||w(font+4)!==0)return [];
    return [{site:BASE+p,base:BASE+font,read:(i,half)=>w(font+i*ROWS+4*half)}];
};
exports.emit=function(dir,plans,text=[],packed=[]){
    const out=["package com.gba2apk.game;","final class NativeMonoGlyph {"];
    plans.forEach((p,i)=>{
        out.push(`static void row${i}(Game g){int glyph=g.R[2],row=8-g.R[6];`,
            `if(glyph<0||glyph>=96||row<0||row>=8||g.R[3]!=${hex(p.base)}+glyph*8+row){`,
            'g.unsupported("fila de glifo fuera de la fuente traducida");return;}',
            `g.R[4]=(int)(GLYPHS${i}[glyph]>>>(row*8))&255;}`,
            `private static final long[] GLYPHS${i}={`);
        for(let c=0;c<GLYPHS;c++){
            let x="";
            for(let r=ROWS-1;r>=0;r--)x+=("0"+p.read(c,r).toString(16)).slice(-2);
            out.push("0x"+x+"L,");
        }
        out.push("};");
    });
    packed.forEach((p,i)=>{
        out.push(`static void packed${i}(Game g){int slot=g.R[2];`,
            `if(slot<0||slot>=${GLYPHS*ROWS}||(slot&7)!=0||g.R[3]!=${hex(p.base)}+slot){`,
            'g.unsupported("glifo empaquetado fuera de la fuente traducida");return;}',
            `g.R[2]=PACKED${i}[slot>>>2];g.R[3]=PACKED${i}[(slot>>>2)+1];}`,
            `private static final int[] PACKED${i}={`);
        for(let c=0;c<GLYPHS;c++)out.push(`${hex(p.read(c,0))},${hex(p.read(c,1))},`);
        out.push("};");
    });
    text.forEach((printer,i)=>{
        out.push(`static void char${i}(Game g){int left=g.R[3],addr=g.R[4];`);
        for(const m of printer.messages)
            out.push(`if(left>0&&left<=${m.line.length}&&addr==${hex(m.start+m.line.length)}-left){g.R[2]=${JSON.stringify(m.line)}.charAt(${m.line.length}-left);return;}`);
        out.push('g.unsupported("texto fuera de los mensajes traducidos");}');
    });
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeMonoGlyph.java"),out.join("\n")+"\n",{flag:"wx"});
};

// Counted strings passed directly to a locally proved glyph painter. No
// per-call state is required: both the live cursor and count are checked.
exports.findText=function(rom,fonts){
    if(!fonts.length||rom.length<MIN+48)return [];
    const painter=new Set(fonts.map(f=>f.base-BASE+GLYPHS*ROWS));
    const w=p=>rom.readUInt32LE(p),branch=(p,op)=>p+8+4*((op<<8)>>8);
    const printer=new Map();
    const readers=typeof rom.matchWords==="function"?rom.matchWords(0xe5d42000,MIN+8,rom.length-31,524288):[];
    if(typeof rom.matchWords!=="function")for(let p=MIN+8;p+32<=rom.length;p+=4){
        if(w(p)!==0xe5d42000)continue;
        if(readers.length>=524288)return [];
        readers.push(p);
    }
    for(const p of readers){
        if(w(p-8)!==0xe92d401f||w(p-4)!==0xe1a04002||
           (w(p+4)>>>24)!==0xeb||!painter.has(branch(p+4,w(p+4))))continue;
        const tail=[0xe2844001,0xe2800008,0xe2533001,0x1afffff9,0xe8bd401f,0xe12fff1e];
        if(tail.every((op,i)=>w(p+8+4*i)===op))printer.set(p-8,{site:BASE+p,messages:[]});
        if(printer.size>16)return [];
    }
    if(!printer.size)return [];
    const mask=0xff000000,value=0xeb000000;
    const candidates=typeof rom.matchMaskedWords==="function"?
        rom.matchMaskedWords(mask,value,MIN+8,rom.length-3,524288):[];
    if(typeof rom.matchMaskedWords!=="function")for(let p=MIN+8;p+4<=rom.length;p+=4){
        if((w(p)&mask)>>>0!==value)continue;
        if(candidates.length>=524288)return [];
        candidates.push(p);
    }
    for(const p of candidates){
        const dest=printer.get(branch(p,w(p)));
        if(!dest)continue;
        const lengthOp=w(p-4);
        if((lengthOp&0xfffff000)>>>0!==0xe3a03000)continue;
        const length=imm(lengthOp);
        if(!length||length>96)continue;
        let value=0,start=-1;
        for(let q=p-8;q>=Math.max(MIN,p-20);q-=4){
            const op=w(q),form=(op&0xfffff000)>>>0;
            if(form===0xe3a02000){start=((value|imm(op))>>>0)-BASE;break;}
            if(form!==0xe3822000)break;
            value|=imm(op);
        }
        if(start<MIN||start+length>rom.length||start<p+4&&start+length>p-20)continue;
        let line="";
        for(let n=0;n<length;n++){
            const c=rom.readUInt8(start+n);
            if(c<32||c>126){line="";break;}
            line+=String.fromCharCode(c);
        }
        if(!line||dest.messages.some(m=>m.start===BASE+start&&m.line===line))continue;
        if(dest.messages.length>=64)return [];
        dest.messages.push({start:BASE+start,line});
    }
    return Array.from(printer.values()).filter(p=>p.messages.length);
};

// Null-terminated strings directly published by ARM literal callers to a
// monochrome 8x8 framebuffer painter. The separate font ends at another
// independently published NUL string. No general cart bytes are mapped.
exports.findNulArm=function(rom){
    const charLoad=0xe4d04001,w=p=>rom.readUInt32LE(p),mask=0xff000000,call=0xeb000000,plan=new Map();
    const candidates=(value,bits,from,to,max)=>{
        if(typeof rom.matchMaskedWords==="function")return rom.matchMaskedWords(bits,value,from,to,max);
        const out=[];
        for(let p=from;p<to;p+=4){
            if((w(p)&bits)>>>0!==value)continue;
            if(out.length>=max)return [];
            out.push(p);
        }
        return out;
    };
    if(rom.length<MIN+128)return [];
    const literal=(p,r)=>{
        const op=w(p);
        if((op&0xff7ff000)>>>0!==(0xe51f0000|(r<<12))>>>0)return -1;
        const at=p+8+(op&0x800000?1:-1)*(op&4095);
        return at>=MIN&&at+4<=rom.length&&(at&3)===0?w(at)-BASE:-1;
    };
    const core=[charLoad,0xe3540000,0x0a000015,0xe3540020,0x03a04000,0x12444025,
        0xe08aa304,0xe1a07009,0xe2899008,0xe3a05008,0xe3a06004,0xe0da10b2,
        0xe1a02421,0xe21110ff,0x11a01003,0xe21220ff,0x11a02003,0xe1811402,0xe0c710b2,
        0xe2566001,0x1afffff5,0xe28770e8,0xe2555001,0x1afffff1,0xeaffffe5,0xe8bd07f0,0xe1a0f00e];
    for(const p of candidates(charLoad,0xffffffff,MIN+24,rom.length-107,524288)){
        const entry=p-24,font=literal(p-4,10);
        if(font<p+core.length*4||(font&3)||font+128>rom.length||
            ![0xe92d07f0,0xe3a090f0,0xe0090992,0xe0899001,0xe2899406].every((o,i)=>w(entry+4*i)===o)||
            !core.every((o,i)=>w(p+4*i)===o))continue;
        plan.set(entry,{site:BASE+p,glyphSite:BASE+p+44,font,messages:new Map()});
        if(plan.size>8)return [];
    }
    if(!plan.size)return [];
    function readLine(start){
        let str="";
        for(let n=0;n<=96&&start+n<rom.length;n++){
            const c=rom.readUInt8(start+n);
            if(c===0)return str;
            if(c!==32&&(c<37||c>126))return "";
            str+=String.fromCharCode(c);
        }
        return "";
    }
    const calls=candidates(call,mask,MIN+24,rom.length-3,524288);
    const target=p=>p+8+((w(p)<<8)>>6),wrappers=new Map();
    for(const p of calls){
        const printer=plan.get(target(p));
        // This simple wrapper passes the same R0 string to the printer
        // before drawing the companion test/result label.
        const wrapper=[0xe92d403f,0xe1a04001,0xe1a05002,0xe3a01010,0xe1a02008,0xe3a03003];
        if(printer&&wrapper.every((o,i)=>w(p-24+4*i)===o))wrappers.set(p-24,printer);
    }
    for(const p of calls){
        const t=target(p),printer=plan.get(t)||wrappers.get(t);
        if(!printer)continue;
        let start=-1;
        for(let q=p-4;q>=Math.max(MIN,p-40);q-=4){
            start=literal(q,0);
            if(start>=0)break;
            const op=w(q),r=(op>>>12)&15;
            if(r<1||r>=13)break;
            // Straight-line coordinate setup may load a cursor byte and
            // shift/add it into R1/R2, but must not touch the string R0.
            if((op&0xffff0000)>>>0===0xe3a00000||
                (op&0xff7f0000)>>>0===0xe51f0000||
                ((op&0xfff00fff)>>>0===0xe5d00000&&((op>>>16)&15)<13)||
                ((op&0xffff0010)>>>0===0xe1a00000&&(op&15)<13)||
                ((op&0xfff00000)>>>0===0xe2800000&&((op>>>16)&15)<13))continue;
            break;
        }
        if(start<printer.font+128||start>=rom.length||printer.messages.has(start))continue;
        const str=readLine(start);
        if(str)printer.messages.set(start,str);
        if(printer.messages.size>256)return [];
    }
    // A result wrapper can draw a short fixed-stride suffix chosen by its
    // caller. Require its exact R2 save/restore and address-construction
    // path; an array contributes only individually witnessed indices.
    function indexedSuffixes(printer,stop){
        const witnessed=[];
        for(const [entry,owner] of wrappers){
            if(owner!==printer||entry+0x77>=rom.length||w(entry+0x1c)!==0xe1a02005)continue;
            const suffixes=[];
            for(const [rel,gate,x] of [[0x20,0xe3140102,64],[0x48,0xe3140101,40]]){
                const begin=entry+rel,l=begin+36;
                if(w(begin+4)!==gate||w(begin+8)!==0x0a000007||
                    w(begin+16)!==0xe0800102||w(begin+20)!==0xe0800002||
                    w(begin+24)!==(0xe3a01000|x)>>>0||
                    w(begin+28)!==0xe1a02008||w(begin+32)!==0xe3a03003||
                    (w(l)>>>24)!==0xeb||plan.get(target(l))!==printer)continue;
                const base=literal(begin+12,0);
                if(base<stop||base+5>rom.length)continue;
                suffixes.push(base);
            }
            if(suffixes.length!==2||suffixes[0]>=suffixes[1])continue;
            const [first,second]=suffixes;
            for(const l of calls){
                if(target(l)!==entry||l<MIN+12||!printer.messages.has(literal(l-4,0))||
                    (w(l-8)&0xfffff000)>>>0!==0xe3811000||
                    (w(l-12)&0xffffff00)>>>0!==0xe3a02000)continue;
                const index=w(l-12)&255;
                if(index>=16)continue;
                for(const [base,limit] of [[first,second],[second,Math.min(...[...printer.messages.keys()].filter(a=>a>second),rom.length)]]){
                    // An independently published endpoint proves the boundary.
                    const start=base+5*index;
                    if(limit===rom.length||start+5>limit||rom.readUInt8(start+4)!==0)continue;
                    const line=readLine(start);
                    if(line.length===4)witnessed.push({start,line});
                }
            }
        }
        return witnessed;
    }
    const result=[];
    for(const p of plan.values()){
        let stop=rom.length;
        for(const start of p.messages.keys())if(start<stop)stop=start;
        const count=(stop-p.font)/64;
        if(!Number.isInteger(count)||count<2||count>90)continue;
        const bitmap=[];
        for(let start=p.font;start<stop;start+=8){
            let row=0;
            for(let x=0;x<8;x++){
                const v=rom.readUInt8(start+x);
                if(v>1){row=-1;break;}
                row|=v<<x;
            }
            if(row<0||start<p.font+64&&row!==0)break;
            bitmap.push(row);
        }
        if(bitmap.length!==count*8)continue;
        function valid(line){
            for(let i=0;i<line.length;i++){
                const c=line.charCodeAt(i);
                if(c!==32&&c-37>=count)return false;
            }
            return !!line;
        }
        const strings=new Map();
        for(const [start,line] of p.messages)if(valid(line))strings.set(start,line);
        for(const {start,line} of indexedSuffixes(p,stop))if(valid(line))strings.set(start,line);
        // A row catalogue exists only when a fixed positive counter/stride
        // and the consumer's exact post-increment load prove the extent.
        // It cannot establish the independently witnessed font boundary.
        const catalogues=[];
        for(const l of calls){
            if(plan.get(target(l))!==p||l<MIN+24||l+16>rom.length)continue;
            const q=l-4,load=w(q),ptr=(load>>>16)&15,init=w(q-16),row=(init>>>12)&15,
                step=w(q+8),limit=w(q+12),news=w(q-8);
            if(ptr<4||ptr>=13||row<4||row>=13||row===ptr||
                load!==(0xe4900004|(ptr<<16))>>>0||
                (init&0xffff0f00)>>>0!==0xe3a00000||
                (w(q-12)&0xfffff000)>>>0!==0xe3a01000||
                news!==(0xe1a02000|row)>>>0||(w(q-4)&0xfffff000)>>>0!==0xe3a03000||
                step!==(0xe2800008|(row<<16)|(row<<12))>>>0||
                (limit&0xffffff00)>>>0!==(0xe3500000|(row<<16))>>>0||
                w(q+16)!==0x1afffff7)continue;
            const base=literal(q-20,ptr),first=init&255,last=limit&255,entries=(last-first)/8;
            if(!Number.isInteger(entries)||entries<2||entries>20||last>160||
                base<MIN||(base&3)||base+entries*4>p.font)continue;
            const rows=[];
            for(let i=0;i<entries;i++){
                const start=w(base+4*i)-BASE,line=start>=stop&&start<rom.length?readLine(start):"";
                if(!valid(line))break;
                rows.push({start,line});
            }
            if(rows.length!==entries)continue;
            if(catalogues.length>=16)return [];
            for(const {start,line} of rows)strings.set(start,line);
            catalogues.push({site:BASE+q,base:BASE+base,first,row,ptr,labels:rows.map(r=>BASE+r.start)});
        }
        if(strings.has(stop))result.push({site:p.site,glyphSite:p.glyphSite,font:p.font+BASE,bitmap,catalogues,
            messages:Array.from(strings,([start,line])=>({start:BASE+start,line}))});
    }
    return result;
};
exports.emitNulArm=function(dir,plans){
    const out=["package com.gba2apk.game;","final class NativeArmNulText {"];
    for(const [i,p] of plans.entries()){
        out.push(`static void char${i}(Game g){int a=g.R[0]; switchText${i}(g,a);g.R[0]=a+1;}`,
            `private static void switchText${i}(Game g,int a){`);
        for(const {start,line} of p.messages)out.push(
            `if(a>=${hex(start)}&&a<${hex(start+line.length)}){g.R[4]=${JSON.stringify(line)}.charAt(a-${hex(start)});return;}`,
            `if(a==${hex(start+line.length)}){g.R[4]=0;return;}`);
        out.push("g.R[4]=g.rb(a);}",
            `static void row${i}(Game g){int glyph=g.R[4],y=8-g.R[5],pair=4-g.R[6],a=g.R[10];`,
            `if(glyph<0||glyph>=${p.bitmap.length/8}||y<0||y>=8||pair<0||pair>=4||a!=${hex(p.font)}+glyph*64+y*8+pair*2){`,
            'g.unsupported("par de píxeles fuera de la fuente ARM traducida");return;}',
            `int bits=PIXELS${i}.charAt(glyph*8+y)>>>(pair*2);g.R[1]=(bits&1)|((bits&2)<<7);g.R[10]=a+2;}`,
            `private static final String PIXELS${i}="${p.bitmap.map(b=>"\\u"+("0000"+(0x100+b).toString(16)).slice(-4)).join("")}";`);
    }
    let catalog=0;
    for(const p of plans)for(const c of p.catalogues){
        const i=catalog++;
        out.push(`static void label${i}(Game g){int y=g.R[${c.row}]-${c.first},slot=y>>>3,a=g.R[${c.ptr}];`,
            `if((y&7)!=0||slot>=${c.labels.length}||a!=${hex(c.base)}+slot*4){`,
            'g.unsupported("fila fuera del catálogo de etiquetas ARM");return;}',
            `g.R[0]=LABELS${i}[slot];g.R[${c.ptr}]=a+4;}`,
            `private static final int[] LABELS${i}={${c.labels.map(hex).join(",")}};`);
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeArmNulText.java"),out.join("\n")+"\n",{flag:"wx"});
};
