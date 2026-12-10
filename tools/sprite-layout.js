"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0;
const hex=n=>"0x"+(n>>>0).toString(16),ov=(a,n,b,m)=>a<b+m&&b<a+n;
// The template must reach the constructor in r0. Walk back only within
// ordinary Thumb code that cannot overwrite r0 or transfer control.
function preservesArgument(op,reg=0){
    const fmt=op&0xf800,d=op&7,rd=(op>>>8)&7;
    if(fmt<=0x1800)return d!==reg;
    if(fmt===0x2800)return true;
    if(fmt===0x2000||fmt===0x3000||fmt===0x3800||fmt===0x4800||fmt===0xa000||fmt===0xa800)
        return rd!==reg;
    if((op&0xfc00)===0x4000)return d!==reg||[8,10,11].includes((op>>>6)&15);
    if((op&0xfc00)===0x4400){
        const k=(op>>>8)&3,dest=d|((op>>>4)&8);
        return k===1||k<3&&dest!==reg&&dest!==15;
    }
    if((op&0xf000)===0x5000)return ((op>>>9)&7)<3||d!==reg;
    if((op&0xe000)===0x6000||(op&0xf000)===0x8000)return !(op&0x800)||d!==reg;
    if((op&0xf000)===0x9000)return !(op&0x800)||rd!==reg;
    return false;
}
function prepare(rom,taskCatalog=new Map(),fadePlans=[]){
    const eng=new Map(),entry=new Map(),plans=[],sites=new Map(),seeds=new Map(),effectSelectors=[],tagReads=new Map(),
        h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const good=(p,n)=>p>=HEADER&&p+n<=rom.length;
    if(!good(HEADER,0x158))return {plans,sites,seeds,effectSelectors,tagReads};
    const shape=(p,ops)=>!(p&1)&&good(p,2*ops.length)&&ops.every((v,i)=>{
        const mask=(v&0xf800)===0x4800?0xff00:v===0xf000||v===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===v;
    });
    const call=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    const lit=p=>{
        const a=((p+4)&~3)+4*(h(p)&255);
        return good(a,4)?{a,value:w(a)}:null;
    };
    const roots=find(rom,0xffff,0xb5f0,HEADER,rom.length-0x54);
    for(const fn of roots){
        if(!shape(fn,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x4688,0x1c15,0x1c1e,0x9c08])||
            !shape(fn+0x5e,[0x4641,0x6848,0x6841,0x6800,0x6038,0x6079,0x4641,0x6888,
                0x60b8,0x6908,0x6138,0x6179,0x6948,0x61f8,0x843d,0x847e])||
            !shape(fn+0x90,[0x4640,0x8801,0x4c00,0x0c20,0x4281,0xd12f,0x4641,0x68c8,0x60f8,0x8880])||
            !shape(fn+0xfc,[0x4641,0x8808,0xf000,0xf800,0x1c39,0x3140,0x8008])||
            !shape(fn+0x124,[0x4640,0x8841,0x4800,0x4281,0xd009,0x4641,0x8848,0xf000,0xf800]))continue;
        eng.set(fn,{fn,creators:new Map(),rows:new Map(),coordinates:new Map(),offsets:new Map(),shadowOam:new Map(),shadowAnimations:new Set()});
    }
    if(!eng.size)return {plans,sites,seeds,effectSelectors,tagReads};
    for(const f of roots){
        if(!shape(f,[0xb5f0,0xb081,0x1c07,0x061b,0x0e1c,0x2300,0x4800,0x4684,0x040d,0x0416,0x0118,0x18c0,
            0x0080,0x4460,0x303e,0x7800,0x07c0,0x2800,0xd10c,0x9400,0x1c18,0x1c39,0x142a,0x1433,0xf000,0xf800]))continue;
        const e=eng.get(call(f+0x30)),rows=lit(f+12);
        if(e&&rows&&!(rows.value&3)&&rows.value>=0x02000000&&rows.value+65*68<0x02040000){
            entry.set(f,e);
            // The allocated-index proof also needs the actual return:
            // forward the constructor row as u8, or return the 64 sentinel.
            if(shape(f+0x34,[0x0600,0x0e00,0xe008])&&
                shape(f+0x40,[0x1c58,0x0600,0x0e03,0x2b3f,0xd9e4,0x2040,0xb001,0xbcf0,0xbc02,0x4708]))
                e.creators.set(f,rows.value);
        }
    }
    // The sibling allocator scans the same 68-byte arena backwards.
    // Its row test, constructor and failure sentinel prove the same ABI.
    for(const f of roots){
        if(!shape(f,[0xb5f0,0x4647,0xb480,0xb081,0x1c07,0x061b,0x0e1e,0x233f,0x4800,0x4680,
            0x2001,0x4240,0x4684,0x040c,0x0415,0x0418,0x1401,0x0108,0x1840,0x0080,0x4440,0x303e,
            0x7800,0x07c0,0x2800,0xd10d,0x0618,0x0e00,0x9600,0x1c39,0x1422,0x142b,0xf000,0xf800,
            0x0600,0x0e00,0xe009])||
            !shape(f+80,[0x1e48,0x0400,0x0c03,0x1400,0x4560,0xdce0,0x2040,0xb001,0xbc08,0x4698,
                0xbcf0,0xbc02,0x4708]))continue;
        const e=eng.get(call(f+64)),rows=lit(f+16);
        if(e&&rows&&(rows.value&3)===0&&rows.value>=0x02000000&&rows.value+65*68<0x02040000){
            entry.set(f,e);e.creators.set(f,rows.value);
        }
    }
    if(!entry.size)return {plans,sites,seeds,effectSelectors,tagReads};
    // The sprite bank in a typed effect bundle can be bounded from both
    // sides: it follows the task factories, and all rows end exactly at a
    // verified indexed fade table of the same arity. Require two distinct
    // factory callbacks to pass a 24-byte-derived address to the constructor.
    const owned=new Map(),bundles=[],fades=new Map(fadePlans.map(p=>[p.base,p.data.length]));
    for(const task of taskCatalog.values()){
        const count=task.targets.length,base=task.base+4*count,at=base-ROM,bytes=24*count;
        if(fades.get(base+bytes)!==count||!good(at,bytes))continue;
        const uses=new Map();
        for(const target of new Set(task.targets)){
            const f=target-ROM-1;
            if(!shape(f,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0])||ov(f,36,at,bytes))continue;
            for(let q=f+16;q<f+126&&good(q,20);q+=2){
                const op=h(q);
                if(((op&0xff00)!==0x4c00&&(op&0xff00)!==0x4800)||lit(q)?.value!==base)continue;
                if(ov(at,bytes,lit(q).a,4))continue;
                let p=-1;
                if(shape(q-8,[0x9c00,0x0060,0x1900,0x00c0,0x4c00,0x1900,0xf000,0xf800]))p=q+4;
                if(shape(q-12,[0x469a,0x4641,0x0048,0x4440,0x00c0,0x9004,0x4800,0x9a04,0x1810,
                    0x9900,0x9a01,0x9b03,0xf000,0xf800]))p=q+12;
                if(p<0||!entry.has(call(p)))continue;
                uses.set(target,{p,q});break;
            }
        }
        if(uses.size<2)continue;
        for(const {p,q} of uses.values())owned.set(p,{base,count,q});
        bundles.push({task,base,count,uses});
    }
    let records=0;
    for(const p of find(rom,0xf800,0xf000,HEADER+8,rom.length-3)){
        if((h(p+2)&0xf800)!==0xf800)continue;
        const e=entry.get(call(p));if(!e)continue;
        let ref=null,definition=-1;
        for(let q=p-2;q>=p-42&&q>=HEADER;q-=2){
            const x=h(q);
            if((x&0xff00)===0x4800){ref=lit(q);definition=q;break;}
            // GCC can fold a constant selector into the word load, or
            // add it explicitly before loading. The real constructor
            // still proves the selected object record below.
            if((x&0xf83f)===0x6800&&good(q-4,6)){
                const added=(h(q-2)&0xff00)===0x3000,from=q-(added?4:2);
                if((h(from)&0xff00)!==0x4800)break;
                const r=lit(from),delta=(x>>>6&31)*4+(added?(h(q-2)&255):0),
                    address=r?.value+delta,index=address-ROM;
                if(r&&!(index&3)&&good(index,4)&&!ov(index,4,from,p+4-from)&&!ov(index,4,r.a,4)){
                    ref={...r,value:w(index),indexed:{at:q,address,delta: (x>>>6&31)*4}};
                    definition=from;
                }
                break;
            }
            if(preservesArgument(x))continue;
            break;
        }
        if(!ref){
            // The frame's first call can receive an immutable template via
            // a saved low register. Do not walk through an earlier call;
            // later uses of the descriptor still guard the live address.
            for(let q=p-2;q>=Math.max(HEADER+4,p-8);q-=2){
                const op=h(q),reg=op>>>3&7;
                if((op&0xffc7)===0x1c00&&reg>=4){
                    const load=q-2,head=h(load-2);
                    if((head&0xff00)===0xb500&&(head&(1<<reg))&&
                        (h(load)&0xff00)===(0x4800|(reg<<8))){
                        const literal=lit(load);
                        if(literal&&literal.a>=p+4){ref=literal;definition=load;}
                    }
                    break;
                }
                if((op&0xf800)!==0x2000||(op>>>8&7)===0||(op>>>8&7)>3)break;
            }
        }
        const refs=ref?[[ref,definition]]:[],q=definition;
        const proof=owned.get(p);
        if(proof){
            refs.length=0;
            const literal=lit(proof.q);
            for(let n=0;n<proof.count;n++)refs.push([{...literal,value:proof.base+24*n},proof.q-12]);
        }
        if(!ref&&!proof){
            // A 24-byte template list walks a closed byte-indexed loop.
            // The following iteration update must branch back to the
            // same address calculation, not to a similar nearby loop.
            for(let b=p-2;b>=Math.max(HEADER+8,p-28);b-=2){
                if(!shape(b-8,[0x0060,0x1900,0x00c0,0x4900,0x1840])){
                    if(preservesArgument(h(b)))continue;
                    break;
                }
                const table=lit(b-2);
                if(!table)break;
                for(let step=p+4;step<p+120&&good(step,10);step+=2){
                    if(!shape(step,[0x1c60,0x0600,0x0e04])||(h(step+6)&0xff00)!==0x2c00||
                        (h(step+8)&0xff00)!==0xd900||step+12+((h(step+8)<<24)>>23)!==b-8)continue;
                    const count=(h(step+6)&255)+1,base=table.value-ROM;
                    if(count>=2&&count<=16&&good(base,24*count)&&!ov(base,24*count,b-8,p+4-(b-8))&&
                        !ov(base,24*count,table.a,4)&&!ov(base,24*count,step,10))
                        for(let n=0;n<count;n++)refs.push([{...table,value:table.value+24*n},b-8]);
                    break;
                }
                break;
            }
        }
        if(!proof&&ref&&good(q-12,12)&&(h(q-12)&0xf8ff)===0x2800&&(h(q-10)&0xff00)===0xd000&&
            q-6+((h(q-10)<<24)>>23)===q&&(h(q-8)&0xff00)===0x4800&&(h(q-6)&0xf800)===0xe000&&
            q-2+((h(q-6)<<21)>>20)===q+2){
            const alternate=lit(q-8);
            if(alternate)refs.push([alternate,q-12]);
        }
        if(!proof&&ref&&shape(q+2,[0x4680,0x2110,0x2211,0x2302])&&p===q+10){
            let second=-1;
            for(let k=p+4;k<=p+64;k+=2)
                if(shape(k,[0x4640,0x3018,0x2110,0x2209,0x2303,0xf000,0xf800])&&call(k+10)===call(p)){
                    second=k;break;
                }
            if(second>=0)for(let k=second+14;k<=second+72;k+=2)
                if(shape(k,[0x2030,0x4480,0x4640,0x2118,0x220d,0x2301,0xf000,0xf800])&&call(k+12)===call(p)){
                    refs.push([{...ref,value:ref.value+24},q],[{...ref,value:ref.value+48},q]);break;
                }
        }
        for(const [ref,definition] of refs){
            if(!ref||ref.value&3)continue;
            const setupIndex=()=>{
                if(!ref.indexed)return;
                const {at,address,delta}=ref.indexed;
                const index=delta?`R[0]+${delta}`:"R[0]";
                sites.set(ROM+at,`R[0]=(${index})==${hex(address)}?${hex(ref.value)}:g.rw(${index});`);
            };
            if(e.rows.has(ref.value)){setupIndex();continue;}
            const at=ref.value-ROM;
            if(!good(at,24)||ov(at,24,e.fn,0x150)||ov(at,24,definition,p+4-definition)||ov(at,24,ref.a,4))continue;
            const oam=w(at+4),anims=w(at+8),images=w(at+12),affines=w(at+16),callback=w(at+20),ptr=oam-ROM;
            function indirect(a){
                return !(a&3)&&good(a-ROM,4)&&!(w(a-ROM)&3)&&good(w(a-ROM)-ROM,4)&&!ov(w(a-ROM)-ROM,4,at,24);
            }
            if((oam&3)||!good(ptr,8)||ov(ptr,8,at,24)||!indirect(anims)||!indirect(affines)||
                !(callback&1)||!good(callback-ROM-1,2))continue;
            const cb=h(callback-ROM-1);
            if(cb!==0x4770&&(cb&0xfe00)!==0xb400)continue;
            const a=h(ptr),b=h(ptr+2),c=h(ptr+4),d=h(ptr+6),mode=(a>>>8)&3,gfx=(a>>>10)&3,shape=(a>>>14)&3;
            if(gfx===3||shape===3)continue;
            const [width,height]=[
                [[8,8],[16,16],[32,32],[64,64]],[[16,8],[32,8],[32,16],[64,32]],[[8,16],[8,32],[16,32],[32,64]]
            ][shape][b>>>14];
            const capacity=width*height*((a&0x2000)?1:.5);
            if(images){
                const q=images-ROM;
                if((q&3)||!good(q,8)||ov(q,8,at,24)||ov(q,8,ptr,8)||ov(q,8,e.fn,0x150))continue;
                const data=w(q)-ROM,size=h(q+4);
                if(data&3||size<32||size>capacity||size&31||h(q+6)||!good(data,size)||
                    ov(data,size,q,8)||ov(data,size,at,24))continue;
            }
            if(++records>1024)return {plans:[],sites:new Map(),seeds:new Map()};
            e.rows.set(ref.value,{template:ref.value,tileTag:h(at),paletteTag:h(at+2),oam,anims,images,affines,callback,capacity,
                first:[a&255,mode,gfx,(a>>>12)&1,(a>>>13)&1,shape,b&511,(b>>>9)&31,b>>>14],
                second:[c&1023,(c>>>10)&3,c>>>12,d]});
            setupIndex();
        }
    }
    for(const {task,base,count} of bundles){
        const rows=Array.from({length:count},(_,i)=>{
            for(const g of eng.values())if(g.rows.has(base+24*i))return g.rows.get(base+24*i);
            return null;
        });
        if(rows.some(r=>!r||r.anims!==rows[0].anims))continue;
        const byteBase=task.base-count,anim=rows[0].anims,entries=(byteBase-anim)/4;
        if(entries<2||entries>32||!Number.isInteger(entries)||!good(anim-ROM,4*entries+count))continue;
        const selectors=Array.from({length:count},(_,i)=>rom.readUInt8(byteBase-ROM+i));
        if(selectors.some(x=>x>=entries)||
            Array.from({length:entries},(_,i)=>w(anim-ROM+4*i)).some(a=>a&3||!good(a-ROM,4)||a>=anim))continue;
        const used=new Map(),ownerReads=new Set();
        const roots=[...new Set(task.targets)].map(a=>a-ROM-1).sort((a,b)=>a-b);
        const setter=p=>shape(p,[0x1c02,0x322a,0x7011,0x303f,0x7801,0x2204,0x4311,0x2211,0x4252,0x4011,0x7001,0x4770]);
        const loadBase=(p,r)=>shape(p,[0x4800|(r<<8)])&&lit(p)?.value===byteBase&&
            !ov(lit(p).a,4,anim-ROM,4*entries+count);
        for(const [i,f] of roots.entries()){
            const limit=Math.min(f+184,roots[i+1]??rom.length);
            for(let q=f+16;q<limit&&good(q,32);q+=2){
                let read=-1,reg=0;
                if(loadBase(q,0)){
                    if(shape(q+2,[0x9900,0x1808,0x7801,0x1c38,0xf000,0xf800]))read=q+6;
                    if(shape(q+2,[0x4440,0x7801,0x1c28,0xf000,0xf800])||
                       shape(q+2,[0x4448,0x7801,0x1c28,0xf000,0xf800]))read=q+4;
                }
                const literalReg=(h(q)>>>8)&7;
                if((literalReg===0||literalReg===1)&&loadBase(q,literalReg)&&
                   shape(q+2,[0x1800|(literalReg<<6)|((literalReg^1)<<3)|(literalReg^1),0x4682|((literalReg^1)<<3)])){
                    // r10 preserves the shifted address across calls.
                    for(let a=q+6;a<Math.min(limit,q+64)&&good(a,10);a+=2){
                        if((h(a)&0xfc87)===0x4482&&((h(a)>>>8&3)===0||(h(a)>>>8&3)===2))break;
                        if(shape(a,[0x4653,0x7819,0x1c28,0xf000,0xf800])&&setter(call(a+6))){
                            read=a+2;reg=3;break;
                        }
                    }
                }
                if(read<0||!setter(call(read+4)))continue;
                used.set(read,{reg,offset:0});ownerReads.add(f);
            }
        }
        if(ownerReads.size<2)continue;
        // Also allow a literal, constant-index read into the same setter.
        for(const p of find(rom,0xf83f,0x7801,HEADER+2,rom.length-9)){
            const offset=h(p)>>>6&31;
            if(offset>=count||!loadBase(p-2,0)||(h(p+2)&0xffc7)!==0x1c00||
                !shape(p+4,[0xf000,0xf800])||!setter(call(p+4)))continue;
            used.set(p,{reg:0,offset});
        }
        if(effectSelectors.length>=16)break;
        const j=effectSelectors.push({base:byteBase,selectors})-1;
        for(const [p,{reg,offset}] of used)
            sites.set(ROM+p,`R[1]=NativeSpriteLayout.effectSelector${j}(g,R[${reg}]+${offset});`);
    }
    // Some callers copy a selected ROM template to an EWRAM shadow and
    // patch its tag and animation reference before passing it to the
    // constructor. Match that separate producer, and only retain the OAM
    // value whose pointer and invariant descriptor fields still agree.
    for(const p of find(rom,0xffff,0x2c03,HEADER,rom.length-34)){
        if(!shape(p,[0x2c03,0xd900,0x2400,0x4b00,0x4a00,0x0060,0x1900,0x00c0,0x1c19,0x1880,
            0xc854,0xc154,0xc854,0xc154,0x805d,0x4800,0x6098]))continue;
        const shadow=lit(p+6),donor=lit(p+8),anim=lit(p+30);
        if(!shadow||!donor||!anim||(anim.value&3)||!good(anim.value-ROM,4)||
            (shadow.value&3)||shadow.value<0x02000000||shadow.value+24>0x02040000||
            (donor.value&3)||!good(donor.value-ROM,96)||ov(donor.value-ROM,96,p,34)||
            [shadow,donor,anim].some(x=>ov(donor.value-ROM,96,x.a,4)))continue;
        const rows=new Map();
        for(let n=0;n<4;n++){
            const at=donor.value-ROM+24*n,oam=w(at+4),o=oam-ROM,cb=w(at+20);
            const f=cb-ROM-1,affines=w(at+16);
            if((oam&3)||!good(o,8)||ov(o,8,donor.value-ROM,96)||!(cb&1)||!good(f,2)||
                (affines&3)||!good(affines-ROM,4))break;
            const leaf=shape(f,[0x4900,0x61c1,0x4770]),follow=leaf?lit(f):null;
            if((h(f)&0xfe00)!==0xb400&&h(f)!==0x4770&&
                (!follow||!(follow.value&1)||!good(follow.value-ROM-1,2)))break;
            const a=h(o),b=h(o+2),c=h(o+4),d=h(o+6);
            if((a>>>10&3)===3||(a>>>14)===3)break;
            const key=oam+":"+cb+":"+affines+":"+h(at);
            rows.set(key,{oam,cb,affines,tileTag:h(at),
                first:[a&255,a>>>8&3,a>>>10&3,a>>>12&1,a>>>13&1,a>>>14,b&511,b>>>9&31,b>>>14],
                second:[c&1023,c>>>10&3,c>>>12,d]});
            if(n===3)for(const e of eng.values()){
                if(e.shadowOam.size<8&&!e.shadowOam.has(shadow.value)){
                    e.shadowOam.set(shadow.value,rows);e.shadowAnimations.add(anim.value);
                }
            }
        }
    }
    // Once a constructor is proved, look for an independently bounded x/y
    // pair list passed as its two positional arguments. The same row can
    // also provide unsigned Y bits for a later fixed-point calculation.
    for(const p of find(rom,0xffff,0x5ef1,HEADER+10,rom.length-0x60)){
        const a=p-10,bl=p+8;
        if(!shape(a,[0x4800,0x4900,0x00b6,0x1876,0x2300,0x5ef1,0x2302,0x5ef2,0x2302,0xf000,0xf800])||
            !shape(p+42,[0x8870,0x0100,0x8638])||
            !shape(p+70,[0x8810,0x3001,0x8010,0x0400,0x0c00])||(h(p+80)&0xff00)!==0x2800||
            (h(p+82)&0xff00)!==0xd900)continue;
        const e=entry.get(call(bl)),table=lit(a+2),template=lit(a),count=(h(p+80)&255)+1;
        if(!e||!table||!template||!e.rows.has(template.value)||count<2||count>24)continue;
        const base=table.value-ROM,bytes=count*4;
        if((base&1)||!good(base,bytes)||ov(base,bytes,a,98)||ov(base,bytes,table.a,4)||
            ov(base,bytes,template.a,4)||[...e.rows.values()].some(r=>
                ov(base,bytes,r.template-ROM,24)||ov(base,bytes,r.oam-ROM,8)))continue;
        const pairs=[];
        for(let j=0;j<count;j++){
            const x=(h(base+4*j)<<16)>>16,y=(h(base+4*j+2)<<16)>>16;
            if(x< -240||x>479||y< -160||y>319)break;
            pairs.push([x,y]);
        }
        if(pairs.length===count)e.coordinates.set(ROM+p,{table:table.value,pairs});
    }
    // A sibling caller may form the same row with another index
    // register. Share the independently bounded table, not a new scan
    // for arbitrary coordinate-looking values past its final row.
    const coordinateTables=new Map();
    for(const e of eng.values())if(e.coordinates.size){
        const byBase=new Map();
        for(const row of e.coordinates.values()){
            if(byBase.has(row.table)&&byBase.get(row.table)?.pairs.length!==row.pairs.length)
                byBase.set(row.table,null);
            else if(!byBase.has(row.table))byBase.set(row.table,row);
        }
        coordinateTables.set(e,byBase);
    }
    if(coordinateTables.size)for(const p of find(rom,0xffff,0x5ed1,HEADER+10,rom.length-11)){
        const a=p-10,bl=p+8;
        if(!shape(a,[0x4800,0x4900,0x0092,0x1852,0x2300,0x5ed1,0x2302,0x5ed2])||
            (h(p+6)&0xfffc)!==0x2300||!shape(bl,[0xf000,0xf800]))continue;
        const e=entry.get(call(bl)),template=lit(a),table=lit(a+2),row=coordinateTables.get(e)?.get(table?.value);
        if(!row||!template||!e.rows.has(template.value))continue;
        const base=row.table-ROM,bytes=row.pairs.length*4;
        if(ov(base,bytes,a,22)||ov(base,bytes,template.a,4)||ov(base,bytes,table.a,4))continue;
        row.siblings??=[];
        if(row.siblings.length<32)row.siblings.push(ROM+p);
    }
    for(const p of find(rom,0xffff,0x7809,HEADER+8,rom.length-70)){
        const a=p-8,producer=p+14,loop=p+66,
            stem=[0x4900,0x1861,0x220a,0x5eb0,0x7809,0x1840,0x2101,0x9100,0x4649,0x4642,0x1c3b,0xf000,0xf800];
        if(!shape(a-2,[0x2400])||!shape(a,stem)||!shape(loop-4,[0x3401])||
            (h(loop-2)&0xff00)!==0x2c00||(h(loop)&0xff00)!==0xdd00||loop+4+((h(loop)<<24)>>23)!==a)
            continue;
        const helper=call(producer),table=lit(a),count=(h(loop-2)&255)+1;
        if(!table||count<2||count>32||!shape(helper,[0xb5f0,0x4647,0xb480,0x1c04,0x1c0d,0x4690,0x1c1f,0x9806])||
            !shape(helper+32,[0x1409,0x042a,0x1412,0x2300,0xf000,0xf800]))continue;
        const e=entry.get(call(helper+40)),base=table.value-ROM;
        if(!e||!e.rows.size||!good(base,count)||ov(base,count,a-2,loop+2-(a-2))||
            ov(base,count,table.a,4)||ov(base,count,helper,48)||[...e.rows.values()].some(r=>ov(base,count,r.template-ROM,24)))
            continue;
        if(e.offsets.size<64)e.offsets.set(ROM+p,{table:table.value,offsets:Array.from({length:count},(_,i)=>rom.readUInt8(base+i))});
    }
    // The destructor reads the template again through the live object.
    // Only expose these two tag fields when the shared release wrapper
    // invokes both matching consumers and they really look up those tags.
    for(const p of find(rom,0xffff,0x1c04,HEADER+2,rom.length-28)){
        const root=p-2;
        if(!shape(root,[0xb510,0x1c04,0xf000,0xf800,0x1c20,0xf000,0xf800,0x1c20,
            0xf000,0xf800,0x1c20,0xf000,0xf800,0xbc10,0xbc01,0x4700]))continue;
        const tiles=call(root+4),palette=call(root+10);
        if(!shape(tiles,[0xb500,0x6942,0x8811,0x4800,0x4281,0xd002,0x1c08,0xf000,0xf800,0xbc01,0x4700])||
            lit(tiles+6)?.value!==65535||
            !shape(palette,[0xb500,0x6940,0x8840,0xf000,0xf800,0xbc01,0x4700]))continue;
        const free=call(tiles+14),freePalette=call(palette+6);
        if(!shape(free,[0xb5f0,0x4647,0xb480,0x0400,0x0c00,0xf000,0xf800,0x0600,0x0e04,0x2cff])||
            !shape(freePalette,[0xb500,0x0400,0x0c00,0xf000,0xf800,0x0600,0x0e01,0x29ff,0xd004])||
            !good(call(root+16),2)||!good(call(root+22),2))continue;
        tagReads.set(ROM+tiles+4,'R[1]=NativeSpriteLayout.releaseTag(g,R[2],false);');
        tagReads.set(ROM+palette+4,'R[0]=NativeSpriteLayout.releaseTag(g,R[0],true);');
        if(tagReads.size>=32)break;
    }
    for(const e of eng.values())if(e.rows.size){
        const i=plans.push(e)-1,f=(off,x)=>sites.set(ROM+e.fn+off,x);
        for(const [pc,reg,field] of [[0x60,0,4],[0x6c,0,8],[0x70,0,16],[0x76,0,20],
            [0x92,1,0],[0x9e,0,12],[0xfe,0,0],[0x126,1,2],[0x130,0,2]])
            f(pc,`R[${reg}]=NativeSpriteLayout.field${i}(g,R[8],${field});`);
        for(const [j,[pc,{siblings=[]}]] of [...e.coordinates].entries()){
            for(const [d,reg,ax,signed] of [[0,1,0,true],[4,2,2,true],[42,0,2,false]])
                sites.set(pc+d,`R[${reg}]=NativeSpriteLayout.coord${i}_${j}(g,R[6],${ax},${signed});`);
            for(const alternate of siblings)for(const [d,reg,ax] of [[0,1,0],[4,2,2]])
                sites.set(alternate+d,`R[${reg}]=NativeSpriteLayout.coord${i}_${j}(g,R[2],${ax},true);`);
        }
        for(const [j,[pc]] of [...e.offsets].entries())
            sites.set(pc,`R[1]=NativeSpriteLayout.offset${i}_${j}(g,R[1],R[4]);`);
        f(0x62,`R[1]=NativeSpriteLayout.oam${i}(g,R[8],R[0],true);`);
        f(0x64,`R[0]=NativeSpriteLayout.oam${i}(g,R[8],R[0],false);`);
        seeds.set(ROM+e.fn+0x76,[...new Set([...e.rows.values()].map(x=>x.callback).concat(
            [...e.shadowOam.values()].flatMap(rows=>[...rows.values()].map(x=>x.cb))))]);
    }
    return {plans,sites,seeds,effectSelectors,tagReads};
}
// Bounded actor-to-graphics selection. The unsigned range and fallback
// come from the selector, while the consumer proves the actual struct ABI.
function prepareActors(rom){
    const records=new Map(),tables=new Map(),sites=new Map(),frameSites=new Map(),getters=new Set(),initializers=new Set(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,a)=>ok(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const literal=p=>{const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?{slot:q,value:w(q)}:null;};
    for(const p of find(rom,0xffff,0x1c05,HEADER+16,rom.length-29)){
        if(!shape(p-16,[0xb5f0,0x1c0e,0x1c14,0x1c1f,0x0600,0x0e00])||
            !shape(p,[0x1c05,0x8828,0x8020,0x8868,0x8060,0x6928,0x6060,0x69a8,0x60a0,0x69e8,
                0x60e0,0x6a28,0x6120]))continue;
        const f=bl(p-4);
        if(!shape(f,[0xb500,0x0600,0x0e01,0x29ef,0xd906,0x1c08,0x3010,0x0600,0x0e00])||
            !ok(bl(f+18),2)||!shape(f+22,[0x1c01])||!ok(f+24,18)||
            (h(f+24)&0xff00)!==0x2900||!shape(f+26,[0xd900])||
            (h(f+28)&0xff00)!==0x2100||(h(f+30)&0xff00)!==0x4800||
            !shape(f+32,[0x0089,0x1809,0x6808,0xbc02,0x4708]))continue;
        const count=(h(f+24)&255)+1,fallback=h(f+28)&255,base=literal(f+30),a=base?.value-ROM;
        if(count<2||fallback>=count||!base||(a&3)||!ok(a,4*count)||ov(a,4*count,f,42)||
            ov(a,4*count,p-16,44)||ov(a,4*count,base.slot,4)||tables.size>=8)continue;
        const ids=[],look=new Map();
        for(let j=0;j<count;j++){
            const addr=w(a+4*j),q=addr-ROM;
            if((q&3)||!ok(q,36)||ov(q,36,a,4*count)||ov(q,36,f,42)||ov(q,36,p-16,44)||
                ![8,16,32,64,128].includes(h(q+8))||![8,16,32,64,128].includes(h(q+10))||
                h(q+6)<32||h(q+6)>0x8000||(h(q+6)&31)||h(q+14)!==0)break;
            const refs=Array.from({length:5},(_,j)=>w(q+16+4*j));
            if(refs.some(x=>(x&3)||!ok(x-ROM,8)||ov(x-ROM,8,a,4*count)||ov(x-ROM,8,q,36)))break;
            const o=refs[0]-ROM,o0=h(o),o1=h(o+2),o2=h(o+4),o3=h(o+6);
            if((o0>>>10&3)===3||(o0>>>14)===3)break;
            look.set(addr,{addr,tile:h(q),palette:h(q+2),capacity:h(q+6),header:Array.from({length:7},(_,i)=>h(q+2*i)),refs,oam:[o0|(o1<<16),o2|(o3<<16)]});
            ids.push(addr);
        }
        if(ids.length!==count||records.size+look.size>1024)continue;
        for(const [addr,record] of look)records.set(addr,record);
        tables.set(base.value,ids);getters.add(f);initializers.add(p-16);
        sites.set(ROM+f+36,"R[0]=NativeSpriteLayout.actorLookup(g,R[1]);");
        for(const [offset,field] of [[2,0],[6,2],[10,16],[14,24],[18,28],[22,32],[62,20]])
            if(offset!==62||shape(p+offset,[0x6968,0x6038]))
                sites.set(ROM+p+offset,`R[0]=NativeSpriteLayout.actorField(g,R[5],${field});`);
    }
    // Track the return type through register aliases and local branches.
    // At a join, the base must still be typed on every traced path. Loads
    // outside the named fields continue to use exact hardware semantics.
    if(getters.size)for(const call of find(rom,0xf800,0xf000,HEADER,rom.length-3)){
        if(!getters.has(bl(call)))continue;
        const start=call+4,end=start+512,flow=new Map(),work=[];
        const put=(p,m)=>{
            if(p<start||p>=end||!ok(p,2))return;
            const old=flow.get(p),merged=old===undefined?m:m.map((v,i)=>v&old[i]);
            if(old===undefined||merged.some((v,i)=>v!==old[i])){flow.set(p,merged);work.push(p);}
        };
        put(start,[1,0,0]);
        for(let i=0;i<work.length;i++){
            const at=work[i],mask=flow.get(at),op=h(at),rd=op&7,src=op>>>3&7,form=op&0xf800;
            if(form===0xf000&&ok(bl(at),2)){
                const kept=mask.map(v=>v&~15);
                if(getters.has(bl(at)))kept[0]|=1;
                put(at+4,kept);continue;
            }
            if((op&0xf000)===0xd000&&(op&0x0f00)<0x0e00){
                put(at+2,mask);
                put(at+4+((op<<24)>>23),mask);
                continue;
            }
            if(form===0xe000){put(at+4+((op<<21)>>20),mask);continue;}
            if((op&0xe000)===0xe000||(op&0xf000)===0xd000||(op&0xff00)===0xbd00||
                (op&0xfc00)===0x4400&&((op>>>8&3)===3||(op>>>8&3)!==1&&(rd|(op>>>4&8))===15))continue;
            const highMove=(op&0xff00)===0x4600;
            const dst=highMove?rd|(op>>>4&8):rd,from=highMove?op>>>3&15:src;
            const copy=(op&0xffc0)===0x1c00||(op&0xffc0)===0||highMove;
            const next=mask.slice(),all=mask[0]|mask[1]|mask[2];
            for(let r=0;r<13;r++)if((all&1<<r)&&!preservesArgument(op,r))
                for(let type=0;type<3;type++)next[type]&=~(1<<r);
            if(copy&&from<13&&dst<13)for(let type=0;type<3;type++)
                if(mask[type]&1<<from)next[type]|=1<<dst;
            if(form===0x6800&&(mask[0]&1<<src)){
                const field=op>>>6&31;
                if(field===4)next[1]|=1<<rd;
                if(field===7)next[2]|=1<<rd;
            }
            put(at+2,next);
        }
        for(const [at,mask] of flow){
            const op=h(at),rd=op&7,src=op>>>3&7,form=op&0xf800;
            if([0x6800,0x7800,0x8800].includes(form)){
                const width=form===0x6800?4:form===0x8800?2:1,field=width*(op>>>6&31);
                if((mask[0]&1<<src)&&(width<4?field+width<=14:field>=16&&field<=32)&&!sites.has(ROM+at))
                    sites.set(ROM+at,`R[${rd}]=NativeSpriteLayout.actorField(g,R[${src}],${field},${width});`);
                if((mask[1]&1<<src)&&field+width<=8&&!sites.has(ROM+at))
                    sites.set(ROM+at,`R[${rd}]=NativeSpriteLayout.actorOamField(g,R[${src}],${field},${width});`);
                if((mask[2]&1<<src)&&(field===0&&width===4||field===4&&width===2))
                    frameSites.set(ROM+at,`R[${rd}]=NativeSpriteLayout.actorImage(g,R[${src}],${field===4});`);
            }
        }
    }
    // The actor constructor may prepare a size-only image descriptor next
    // to its stack template. Its pointer is deliberately not the ROM image
    // table, while the other three shape/animation fields remain unchanged.
    let stackImageTemplate=false;
    if(getters.size)for(const p of find(rom,0xffff,0x88fb,HEADER+24,rom.length-42)){
        if(!shape(p-24,[0x2000,0x9008,0x4649,0x7848])||!getters.has(bl(p-16))||
            !shape(p-12,[0x1c07,0xaa08,0x4648,0xa902])||
            (h(p+2)&0xff00)!==0x4a00||literal(p+2)?.value!==0xffff0000||
            !shape(p+4,[0xa909,0x6848,0x4010,0x4318,0x6048,0x9105,0x0424,0x1424,0x9400,
                0x042d,0x142d,0x9501,0x4648,0xa902,0x1c32,0x4643])||!ok(bl(p+36),2))continue;
        const stub=bl(p-4);
        if(!shape(stub,[0xb530,0x1c04,0x1c0d,0x1c13,0x7860,0x7a61,0x1c2a])||
            !shape(stub+18,[0xbc30,0xbc01,0x4700]))continue;
        const wrapper=bl(stub+14);
        if(!shape(wrapper,[0xb510,0x0400,0x0c00,0x0409])||
            (h(wrapper+8)&0xff00)!==0x4c00||!shape(wrapper+10,[0x0b89,0x1909,0x6809])||
            !initializers.has(bl(wrapper+16)))continue;
        stackImageTemplate=true;break;
    }
    // Another constructor places the size-only descriptor immediately
    // beyond the six-word stack template. Prove its own writer and the
    // unchanged actor initializer/dispatcher before allowing +24.
    let stackAdjacentImageTemplate=false;
    if(getters.size)for(const p of find(rom,0xffff,0x88ea,HEADER+12,rom.length-90)){
        if(!shape(p-12,[0x2000,0x9008,0x7970])||!getters.has(bl(p-6))||!shape(p-2,[0x1c05,0x88ea])||
            (h(p+2)&0xff00)!==0x4900||literal(p+2)?.value!==0xffff0000||
            !shape(p+4,[0xac06,0x6860,0x4008,0x4310,0x6060,0x7970,0x79b1,0xab08,0x466a])||
            !shape(p+26,[0x9403,0x4668])||!shape(p+74,[0x4668,0x8044,0x2100,0x2200,0x2300]))continue;
        const wrapper=bl(p+22),create=bl(p+84);
        if(!shape(wrapper,[0xb510,0x0400,0x0c00,0x0409])||
            (h(wrapper+8)&0xff00)!==0x4c00||!shape(wrapper+10,[0x0b89,0x1909,0x6809])||
            !initializers.has(bl(wrapper+16))||!shape(create,[0xb5f0,0xb081,0x1c07])||
            !shape(create+38,[0x9400,0x1c18,0x1c39,0x142a,0x1433])||
            !shape(bl(create+48),[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x4688]))continue;
        stackAdjacentImageTemplate=true;break;
    }
    // Forward and reverse lookups translate the same three (ID, flag)
    // pairs per avatar mode. Prove the loop and byte stride twice and
    // link the live mode byte to its Boolean producer; never read past
    // the two established modes even if corrupted RAM contains another.
    let modePublishers;
    function modeStates(){
        if(modePublishers)return modePublishers;
        modePublishers=new Map();
        for(const wr of find(rom,0xffff,0x71e8,HEADER+22,rom.length-16)){
            if((h(wr-22)&0xff00)!==0x4d00||
                !shape(wr-20,[0x7168,0x7129])||(h(wr-16)&0xff00)!==0x4900||
                !shape(wr-14,[0x00c4,0x1824,0x00a4,0x1864,0x7960])||
                !shape(wr+2,[0x7960,0x2120]))continue;
            const state=literal(wr-22)?.value,apply=bl(wr+6),b=bl(wr-4);
            if(state===undefined||!ok(apply,2)||
                !shape(b,[0xb500,0x0600,0x0e00,0x280b,0xdc03,0x2807,0xdb01,0x2001,0xe000,0x2000,0xbc02,0x4708]))continue;
            if(!modePublishers.has(apply))modePublishers.set(apply,new Set());
            modePublishers.get(apply).add(state);
        }
        return modePublishers;
    }
    for(const p of find(rom,0xffff,0x42a8,HEADER+30,rom.length-102)){
        const f=p-30,g=f+64,apply=g+68;
        if(!shape(f,[0xb570,0x0600,0x0e05,0x0609,0x0e09,0x2200])||(h(f+12)&0xff00)!==0x4b00||
            !shape(f+14,[0x0048,0x1840,0x0044,0x1c5e,0x0050,0x1901,0x18c8,0x7800,0x42a8,0xd104,
                0x1988,0x7800,0xe007])||!shape(f+44,[0x1c50,0x0600,0x0e02,0x2a02,0xd9ef,0x2001,0xbc70,0xbc02,0x4708])||
            !shape(g,[0xb570])||(h(g+2)&0xff00)!==0x4800||!shape(g+4,[0x7805,0x2200])||(h(g+8)&0xff00)!==0x4b00||
            !shape(g+10,[0x79c1,0x0048,0x1840,0x0044,0x1c5e,0x0050,0x1901,0x1988,0x7800,0x4028,0x2800,
                0xd006,0x18c8,0x7800,0xe009])||
            !shape(g+48,[0x1c50,0x0600,0x0e02,0x2a02,0xd9ec,0x2000,0xbc70,0xbc02,0x4708]))continue;
        // The two adjacent state helpers agree on their mutable owner.
        const state=literal(g+2)?.value,base=literal(f+12)?.value,at=base-ROM;
        if(state===undefined||!(state>=0x02000000&&state+8<=0x02040000||state>=0x03000000&&state+8<=0x03008000)||
            base===undefined||(at&1)||!ok(at,12)||ov(at,12,f,152)||literal(g+8)?.value!==base||
            !shape(apply,[0xb530,0x1c0c,0x0600,0x0e00,0x0624,0x0e24])||
            (h(apply+12)&0xff00)!==0x4d00||literal(apply+12)?.value!==state||
            !shape(apply+14,[0x79e9])||bl(apply+16)!==f||
            !shape(apply+20,[0x0600,0x0e00,0x4320,0x7869,0x4308,0x7068]))continue;
        if(!modeStates().get(apply)?.has(state))continue;
        const values=Array.from({length:12},(_,i)=>rom.readUInt8(at+i));
        const ids=values.filter((_,i)=>(i&1)===0),flags=values.filter((_,i)=>i&1);
        if(new Set(ids).size!==6||ids.some(x=>x>63)||new Set(flags.slice(0,3)).size!==3||
            flags.some((x,i)=>x<1||x>128||(x&(x-1))||x!==flags[i%3]))continue;
        for(const [addr,field] of [[f+28,0],[f+36,1],[g+26,1],[g+36,0]]){
            const expr=values.reduceRight((tail,v,i)=>(i&1)===field?`R[0]==${hex(base+i)}?${v}:${tail}`:tail,"g.rb(R[0])");
            if(!sites.has(ROM+addr))sites.set(ROM+addr,`R[0]=${expr};`);
        }
    }
    return {records,tables,sites,frameSites,stackImageTemplate,stackAdjacentImageTemplate};
}
// A ROM image descriptor is indexed by an animation command, but also
// by the allocator's fixed first-frame read. Derive this finite set of
// frame numbers before inspecting descriptors or their tile extents.
// The renderer's release path masks the live tile index to ten bits and
// clears the same bitmap that the bounded allocator sets. This grants only
// the size lane of an independently known image descriptor.
function actorBitmapReleaseSites(rom){
    const ok=(p,n)=>Number.isInteger(p)&&p>=HEADER&&p<=rom.length-n;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const eq=(p,x)=>!(p&1)&&ok(p,x.length*2)&&x.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return -1;
        const cell=((p+4)&~3)+4*(h(p)&255);
        return ok(cell,4)?w(cell):-1;
    };
    const allocated=new Set(),sites=new Map();
    for(const p of find(rom,0xffff,0x2607,HEADER+28,rom.length-46)){
        const a=p-28,b=lit(p-2,7);
        if(b<0x02000000||b>0x02040000-128||(b&3)||lit(p-8,0)!==1023||lit(p-12,0)!==b-2||
            !eq(a,[0xb5f0,0x464f,0x4646,0xb4c0,0x0400,0x0c04,0x2c00,0xd122])||
            !eq(p-10,[0x8803])||!eq(p-6,[0x4283,0xd811])||
            !eq(p,[0x2607,0x1c04,0x2501,0x08da,0x19d2,0x1c18,0x4030,0x1c29,0x4081,
                0x7810,0x4388,0x7010,0x1c58,0x0400,0x0c03,0x42a3,0xd9f1,0x2000]))continue;
        allocated.add(b);
        if(allocated.size>16)return new Map();
    }
    if(!allocated.size)return sites;
    for(const p of find(rom,0xffff,0x8882,HEADER+32,rom.length-64)){
        const a=p-32,b=lit(p+18,0);
        if(!allocated.has(b)||
            !eq(a,[0xb5f0,0x1c05,0x303e,0x7801,0x2001,0x4008,0x2800,0xd025,
                0x1c28,0x303f,0x7801,0x2040,0x4008,0x2800,0xd11b,0x68e8])||
            !eq(p,[0x8882,0x0952,0x88a8,0x0580,0x0d81,0x188c,0x1c0b,0x42a3,0xd211])||
            !eq(p+20,[0x4684,0x2607,0x2701,0x08da,0x4462,0x1c18,0x4030,0x1c39,0x4081,
                0x7810,0x4388,0x7010,0x1c58,0x0400,0x0c03,0x42a3,0xd3f1,0x1c28])||
            !eq(p+60,[0xbcf0,0xbc01,0x4700]))continue;
        const q=p+56;
        if((h(q)&0xf800)!==0xf000||(h(q+2)&0xf800)!==0xf800)continue;
        const reset=q+4+((h(q)<<21)>>9)+2*(h(q+2)&2047);
        if(!ok(reset,2)||reset>=a&&reset<p+66)continue;
        sites.set(ROM+p,"R[2]=NativeSpriteLayout.actorReleaseSize(g,R[0]);");
        if(sites.size>32)return new Map();
    }
    return sites;
}
function prepareActorImages(rom,actors,animation,layouts){
    const entries=new Map(),sites=new Map(),copies=new Map(),art=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,a)=>ok(p,a.length*2)&&a.every((v,i)=>h(p+i*2)===v);
    const sources=[...actors.values()];
    for(const layout of layouts)for(const r of layout.rows.values())if(r.images)
        sources.push({addr:r.template,capacity:r.capacity,refs:[r.oam,0,r.anims,r.images,r.affines]});
    for(const r of sources){
        const [,,,images]=r.refs,indices=new Set([0]);
        for(let i=0;i<32;i++){
            const cmd=animation?.pointers.get(r.refs[2]+4*i);
            if(cmd===undefined)break;
            for(let j=0;j<128;j++){
                const v=animation.frames.get(cmd+4*j);
                if(!v||v.type>=2)break;
                if(v.type===0&&v.v<64)indices.add(v.v);
            }
        }
        for(const i of indices){
            const addr=images+8*i,q=addr-ROM;
            if(entries.has(addr)||!ok(q,8)||entries.size>=2048)continue;
            const from=w(q),bytes=h(q+4),a=from-ROM;
            if((from&3)||h(q+6)!==0||(bytes&31)||bytes<32||bytes>r.capacity||!ok(a,bytes)||
                ov(a,bytes,q,8)||ov(a,bytes,r.addr-ROM,36))continue;
            entries.set(addr,{addr,from,bytes});
        }
    }
    if(entries.size)for(const {fn} of layouts){
        if(shape(fn+0x9e,[0x68c8,0x60f8,0x8880,0x0940,0x0600,0x0e00]))
            sites.set(ROM+fn+0xa2,"R[0]=NativeSpriteLayout.actorImage(g,R[0],true);");
    }
    // A sprite graphics change sizes the current frame using the same
    // verified descriptor ABI as construction. Follow the sprite's live
    // image field into the size-in-tiles calculation and allocation flags.
    if(entries.size)for(const p of find(rom,0xffc0,0x8880,HEADER+18,rom.length-30)){
        const op=h(p),image=op>>>3&7,size=op&7,src=h(p-2)>>>3&7;
        if(h(p-2)!==(0x68c0|src<<3|image)||h(p+2)!==(0x0940|size<<3|size))continue;
        const resize=shape(p-2,[0x68e0,0x8880,0x0940,0x0600,0x0e00,0x4682,0x1c27,0x373f,0x7839,0x2240,
            0x4691,0x4648,0x4008,0x2800,0xd102,0x1c20]);
        // The deallocator reads the old tile index from that same sprite,
        // and computes the end of the run before its bounded bitmap loop.
        const tile=h(p+4)&7,rev=h(p+8)&7,add=h(p+10),limit=add&7;
        const release=(h(p+4)&0xfff8)===(0x8880|src<<3)&&h(p+6)===(0x0580|tile<<3|tile)&&
            h(p+8)===(0x0d80|tile<<3|rev)&&
            [0x1800|rev<<3|size<<6|limit,0x1800|size<<3|rev<<6|limit].includes(add)&&rev!==size&&
            (h(p+14)&0xfff8)===(0x4280|(limit<<3))&&(h(p+16)&0xff00)===0xda00;
        if(resize||release)sites.set(ROM+p,`R[${size}]=NativeSpriteLayout.actorImage(g,R[${image}],true);`);
    }
    if(entries.size)actorBitmapReleaseSites(rom).forEach((body,site)=>{
        if(!sites.has(site))sites.set(site,body);
    });
    // The frame queue publishes {source, VRAM target, byte length} and
    // a separate consumer passes the same fields to a verified CpuSet.
    const lit=(p,r)=>{if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;};
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const queues=new Map();
    if(entries.size)for(const p of find(rom,0xffff,0x6811,HEADER+36,rom.length-48)){
        const f=p-36,base=lit(f+20,3),count=lit(f+12,4);
        if(base===null||base<0x02000000||base+768>0x02040000||base&3||count===null||count!==base-3||
            !shape(f,[0xb570,0x1c15,0x0400,0x0c02,0x0409,0x0c0e])||
            !shape(f+14,[0x7820,0x283f,0xd81d])||
            !shape(f+22,[0x1c01,0x0048,0x1840,0x0080,0x18c0,0x00d2,0x1952,0x6811,0x6001,
                0x7820,0x0041,0x1809,0x0089,0x1d18,0x1809,0x0170])||lit(f+54,5)!==0x06010000||
            !shape(f+56,[0x1940,0x6008,0x7821,0x0048,0x1840,0x0080,0x18c0,0x8891,0x8101,0x7820,
                0x3001,0x7020,0xbc70,0xbc01,0x4700]))continue;
        queues.set(base,[p,f+70]);
    }
    for(const p of find(rom,0xffff,0x0852,HEADER+42,rom.length-29)){
        const f=p-42,base=lit(f+20,6),pair=queues.get(base);
        if(!pair||lit(f+2,0)!==base-4||lit(f+12,1)!==base-3||
            !shape(f+4,[0x7800,0x2800,0xd01e,0x2400])||!shape(f+14,[0x7808,0x2800,0xd016])||
            !shape(f+22,[0x1d37,0x1c0d,0x0061,0x1909,0x0089,0x198a,0x6810,0x19c9,0x6809,0x8912,0x0852])||
            !shape(bl(p+2),[0xdf0b,0x4770])||!shape(p+6,[0x7829,0x3901,0x7029,0x1c60,0x0600,0x0e04,0x0609,0x2900,0xd1eb]))continue;
        sites.set(ROM+pair[0],"R[1]=NativeSpriteLayout.actorImage(g,R[2],false);");
        sites.set(ROM+pair[1],"R[1]=NativeSpriteLayout.actorImage(g,R[2],true);");
        copies.set(ROM+p+2,{link:ROM+p+7,base});
    }
    if(copies.size){
        let total=0;
        for(const r of entries.values()){
            const key=r.from+":"+r.bytes;
            if(art.has(key))continue;
            if((total+=r.bytes)>0x80000)break;
            const tiles=[];
            for(let i=0;i<r.bytes;i+=1024){
                let s="";
                for(let j=i;j<Math.min(i+1024,r.bytes);j++){
                    const v=rom.readUInt8(r.from-ROM+j);s+=(v&15).toString(16)+(v>>>4).toString(16);
                }
                tiles.push(s);
            }
            art.set(key,{from:r.from,bytes:r.bytes,tiles});
        }
    }
    return {entries,sites,copies,art};
}
// Subsprite layouts are passed by a verified setter, then drawn as
// bounded rows of signed pixel offsets and packed tile attributes.
function prepareSubsprites(rom,actors){
    const groups=new Map(),cells=new Map(),sites=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,a)=>ok(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;};
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const renderers=[];
    for(const p of find(rom,0xffff,0x699a,HEADER+46,rom.length-320)){
        const f=p-46;
        if(!eq(f,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb087,0x1c03,0x9100,0x4690])||
            !eq(f+36,[0x1c18,0x3042,0x7801,0x0689,0x0dc9,0x699a,0x1857,0x469c,0x9006,0x2f00,0xd002,
                0x6878,0x2800,0xd10a])||
            !eq(f+96,[0x7838,0x9003,0x78d0])||
            !eq(f+198,[0x6878,0x464a,0x0096,0x1832,0x2000,0x5610,0x0400,0x0c04,0x2001,0x5610]))continue;
        renderers.push(f);
    }
    if(!renderers.length)return {groups,cells,sites};
    const actorSources=new Set([...actors.values()].map(x=>x.refs[1])),sources=new Set(actorSources);
    for(const p of find(rom,0xf800,0xf000,HEADER+4,rom.length-3)){
        if(!eq(bl(p),[0x6181,0x3042,0x2140,0x7001,0x4770]))continue;
        const copy=h(p-2),src=lit((copy&0xffc7)===0x1c00?p-4:p-2,1);
        if(src!==null)sources.add(src);
    }
    for(const addr of sources){
        const a=addr-ROM,rows=[];let endChild=-1;
        if((a&3)||!ok(a,8)||groups.size>=64)continue;
        for(let j=0;j<16&&ok(a+8*j,8);j++){
            const q=a+8*j,n=w(q),ptr=w(q+4),o=ptr-ROM;
            // Actors may reserve row zero for the ordinary sprite path.
            if(j===0&&n===0&&ptr===0&&actorSources.has(addr)){
                rows.push({where:ROM+q,count:0,child:0});continue;
            }
            if(n<1||n>64||(o&3)||!ok(o,n*4)||o+n*4>a)break;
            endChild=Math.max(endChild,o+n*4);
            rows.push({where:ROM+q,count:n,child:ptr});
        }
        if(!rows.length||rows.length>=16||endChild!==a||cells.size>4096)continue;
        for(const r of rows)for(let j=0;j<r.count;j++){
            const p=r.child+j*4,raw=w(p-ROM);cells.set(p,raw);
        }
        groups.set(addr,rows);
    }
    let dimensions=0;
    for(const f of renderers){
        // OAM shape and size are independent two-bit selectors. Require
        // both verified axes and the complete 3 by 4 hardware grid;
        // the reserved shape is not part of this typed resource.
        const axes=new Map(),before=[0x6810,0x0301,0x0f89,0x0089,0x0380,0x0f80,0x0100,0x1809];
        for(let p=f+198;p<f+400&&ok(p,12);p+=2){
            if(!eq(p-16,before))continue;
            const isX=eq(p+2,[0x1809,0x7809,0x0609,0x1609]),
                isY=eq(p+2,[0x1889,0x7849,0x0609,0x1609]);
            if(!isX&&!isY)continue;
            const base=lit(p,isX?0:2);if(base===null||base&3||!ok(base-ROM,48))continue;
            const row=axes.get(base)||{};row[isX?"x":"y"]=p+4;axes.set(base,row);
        }
        for(const [base,{x,y}] of axes){
            if(x===undefined||y===undefined||x>=y||dimensions>=16)continue;
            const width=[[8,16,32,64],[16,32,32,64],[8,8,16,32]],
                height=[[8,16,32,64],[8,8,16,32],[16,32,32,64]];
            const expected=Array.from({length:12},(_,i)=>width[i>>>2][i&3]|height[i>>>2][i&3]<<8);
            if(expected.some((v,i)=>w(base-ROM+4*i)!==v||cells.has(base+4*i)))continue;
            dimensions++;
            expected.forEach((v,i)=>cells.set(base+4*i,v));
            sites.set(ROM+x,"R[1]=NativeSpriteLayout.subByte(g,R[1]);");
            sites.set(ROM+y,"R[1]=NativeSpriteLayout.subByte(g,R[1]+1);");
        }
    }
    if(groups.size)for(const f of renderers){
        sites.set(ROM+f+58,"R[0]=NativeSpriteLayout.subWord(g,R[7]+4);");
        sites.set(ROM+f+96,"R[0]=NativeSpriteLayout.subByte(g,R[7]);");
        // The drawer reloads the row in multiple branches and then reads
        // its packed child fields with several different low registers.
        // Constrain this to its independently observed returning epilogue;
        // the generated getters still guard the actual resource address.
        let end=f+396;
        for(let p=end;p<f+604&&ok(p,16);p+=2)if(eq(p,[0xb007,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc02,0x4708])){
            end=p;break;
        }
        for(let p=f+198;p<end&&ok(p,2);p+=2){
            const op=h(p),rd=op&7,r=(op>>>3)&7,delta=op>>>6&31,previous=h(p-2);
            if((previous&0xff00)===(0x4800|(r<<8)))continue; // retain stronger fixed-literal lowering
            if((op&0xf800)===0x6800)sites.set(ROM+p,`R[${rd}]=NativeSpriteLayout.subWord(g,R[${r}]+${4*delta});`);
            else if((op&0xf800)===0x7800)sites.set(ROM+p,`R[${rd}]=NativeSpriteLayout.subByte(g,R[${r}]+${delta});`);
            else if((op&0xf800)===0x8800)sites.set(ROM+p,`R[${rd}]=NativeSpriteLayout.subHalf(g,R[${r}]+${2*delta});`);
            else if((op&0xfe00)===0x5600)sites.set(ROM+p,`R[${rd}]=(byte)NativeSpriteLayout.subByte(g,R[${r}]+R[${op>>>6&7}]);`);
        }
        sites.set(ROM+f+198,"R[0]=NativeSpriteLayout.subWord(g,R[7]+4);");
    }
    return {groups,cells,sites};
}
function emit(dir,plans,indexed=null,effectSelectors=[],tagReads=new Map(),actors=null,subsprites=null,stackPairs=[]){
    const descriptors=indexed?.rows??new Map();
    const lines=["package com.gba2apk.game;","final class NativeSpriteLayout {",
        "    private static int first(int y,int mode,int gfx,int mosaic,int color,int shape,int x,int matrix,int dims){",
        "        return (y|(mode<<8)|(gfx<<10)|(mosaic<<12)|(color<<13)|(shape<<14))|((x|(matrix<<9)|(dims<<14))<<16);","    }",
        "    private static int second(int tile,int priority,int palette,int param){",
        "        return tile|(priority<<10)|(palette<<12)|(param<<16);","    }"];
    for(const [i,p] of plans.entries()){
        for(const [j,{table,pairs}] of [...p.coordinates.values()].entries()){
            lines.push(`    private static final int[] COORD${i}_${j}={${pairs.flat().join(",")}};`,
                `    static int coord${i}_${j}(Game g,int p,int axis,boolean signed){int d=p-${hex(table)};`,
                `        if(d<0||(d&3)!=0||d>=${pairs.length*4}||(axis!=0&&axis!=2))return signed?g.ldrsh(p+axis):g.ldrh(p+axis);`,
                `        int v=COORD${i}_${j}[(d+axis)>>>1];return signed?v:v&65535;`, "    }");
        }
        for(const [j,{table,offsets}] of [...p.offsets.values()].entries()){
            lines.push(`    private static final int[] OFFSET${i}_${j}={${offsets.join(",")}};`,
                `    static int offset${i}_${j}(Game g,int p,int index){`,
                `        if(index<0||index>=${offsets.length}||p!=${hex(table)}+index)return g.rb(p);`,
                `        return OFFSET${i}_${j}[index];`, "    }");
        }
        const rows=[...p.rows.values()].sort((a,b)=>a.template-b.template),groups=[];
        for(let j=0;j<rows.length;j+=40)groups.push(rows.slice(j,j+40));
        lines.push(`    static int field${i}(Game g,int src,int off){`);
        for(const [j,part] of groups.entries())lines.push(
            `        if(src>=${hex(part[0].template)}&&src<=${hex(part[part.length-1].template)})return field${i}_${j}(g,src,off);`);
        lines.push("        return off<4?g.ldrh(src+off):g.rw(src+off);","    }",
            `    static int oam${i}(Game g,int src,int ptr,boolean hi){`);
        for(const [shadow,entries] of p.shadowOam??[])for(const r of entries.values())
            lines.push(`        if(src==${hex(shadow)}&&ptr==${hex(r.oam)}&&g.rh(src)==${r.tileTag}&&g.rw(src+16)==${hex(r.affines)}&&g.rw(src+20)==${hex(r.cb)})return hi?second(${r.second}):first(${r.first});`);
        for(const [j,part] of groups.entries())lines.push(
            `        if(src>=${hex(part[0].template)}&&src<=${hex(part[part.length-1].template)})return oam${i}_${j}(g,src,ptr,hi);`);
        lines.push(actors?.records.size?"        return actorOam(g,src,ptr,hi);":"        return g.rw(ptr+(hi?4:0));","    }");
        for(const [j,part] of groups.entries()){
            lines.push(`    private static int field${i}_${j}(Game g,int src,int off){`,"        switch(src){");
            for(const r of part)lines.push(`        case ${hex(r.template)}:switch(off){`,
                `            case 0:return ${r.tileTag};case 2:return ${r.paletteTag};case 4:return ${hex(r.oam)};`,
                `            case 8:return ${hex(r.anims)};case 12:return ${hex(r.images)};case 16:return ${hex(r.affines)};case 20:return ${hex(r.callback)};`,
                "        } break;");
            lines.push("        } return off<4?g.ldrh(src+off):g.rw(src+off);","    }",
                `    private static int oam${i}_${j}(Game g,int src,int ptr,boolean hi){`,"        switch(src){");
            for(const r of part)lines.push(
                `        case ${hex(r.template)}:if(ptr==${hex(r.oam)})return hi?second(${r.second}):first(${r.first});break;`);
            lines.push("        } return g.rw(ptr+(hi?4:0));","   }");
        }
    }
    if(actors?.records.size){
        lines.push("    static int actorOam(Game g,int src,int p,boolean hi){",
            "        if((src&3)==0&&(src>=0x02000000&&src<=0x02040000-24||src>=0x03000000&&src<=0x03008000-24)&&g.rw(src+4)==p){",
            "            int anim=g.rw(src+8),image=g.rw(src+12),affine=g.rw(src+16);");
        const members=new Map();
        for(const r of actors.records.values())
            members.set([r.refs[0],...r.refs.slice(2)].join(":"),r);
        for(const r of members.values())if(members.size<=1024){
            const [o,,a,img,f]=r.refs;
            lines.push(`            if(p==${hex(o)}&&anim==${hex(a)}&&image==${hex(img)}&&affine==${hex(f)})return hi?${hex(r.oam[1])}:${hex(r.oam[0])};`);
        }
        if(actors.stackImageTemplate||actors.stackAdjacentImageTemplate){
            const shapeKeys=new Map(),stackOffsets=[...(actors.stackImageTemplate?[28]:[]),...(actors.stackAdjacentImageTemplate?[24]:[])];
            for(const r of actors.records.values())shapeKeys.set([r.refs[0],r.refs[2],r.refs[4],r.capacity].join(":"),r);
            lines.push(`            if((${stackOffsets.map(o=>`image==src+${o}`).join("||")})&&src>=g.R[13]&&src-g.R[13]<=512&&`,
                "                (src<=0x02040000-36||src>=0x03000000&&src<=0x03008000-36)){",
                "                int bytes=g.ldrh(image+4);");
            for(const r of shapeKeys.values()){
                const [o,,a,,f]=r.refs;
                lines.push(`                if(p==${hex(o)}&&anim==${hex(a)}&&affine==${hex(f)}&&bytes==${r.capacity})return hi?${hex(r.oam[1])}:${hex(r.oam[0])};`);
            }
            lines.push("            }");
        }
        // A separately proved local producer can pair an existing OAM
        // record with its own graphics/palette. Keep the usual full actor
        // checks for other templates and verify both live stack records.
        if(stackPairs.length)lines.push(
            "            if(src>=g.R[13]&&src-g.R[13]<=512&&",
            "                (src<=0x02040000-44||src>=0x03000000&&src<=0x03008000-44)){");
        for(const row of stackPairs)lines.push(
            `                if(g.rh(src)==${row.tag}&&g.rh(src+2)==${row.tag}&&`,
            `                   g.rw(src+28)==${hex(row.pixels)}&&g.rh(src+32)==${row.bytes}&&g.rh(src+34)==${row.tag}&&`,
            `                   g.rw(src+36)==${hex(row.colors)}&&g.rh(src+40)==${row.tag}&&g.rh(src+42)==0)`,
            "                    return actorOamField(g,p,hi?4:0,4);");
        if(stackPairs.length)lines.push("            }");
        lines.push("        }return g.rw(p+(hi?4:0));","    }");
        const oams=new Map();
        for(const r of actors.records.values())oams.set(r.refs[0],r.oam);
        lines.push("    static int actorOamField(Game g,int p,int f,int n){int v;",
            "        if(f<0||f>8-n||(n!=1&&n!=2&&n!=4)||(f&(n-1))!=0)return actorRead(g,p,f,n);",
            "        switch(p){");
        for(const [p,[lo,hi]] of oams)
            lines.push(`        case ${hex(p)}:v=f<4?${hex(lo)}:${hex(hi)};break;`);
        lines.push("        default:return actorRead(g,p,f,n);}",
            "        return n==4?g.readProvedCartWord(p+f,v):(v>>>(8*(f&3)))&(n==1?255:65535);","    }");
        lines.push("    static int actorLookup(Game g,int p){");
        for(const [base,ids] of actors.tables)lines.push(`        if(p>=${hex(base)}&&p<${hex(base+4*ids.length)}&&(p&3)==0)return A${base}[(p-${hex(base)})/4];`);
        lines.push("        return g.rw(p);","    }","    static int actorField(Game g,int p,int field){return actorField(g,p,field,field<14?2:4);}",
            "    private static int actorRead(Game g,int p,int field,int width){return width==1?g.rb(p+field):width==2?g.ldrh(p+field):g.rw(p+field);}",
            "    static int actorField(Game g,int p,int field,int width){");
        const sorted=[...actors.records].sort((a,b)=>a[0]-b[0]),groups=[];
        for(let i=0;i<sorted.length;i+=32)groups.push(sorted.slice(i,i+32));
        for(const [i,g] of groups.entries())lines.push(`        if(p>=${hex(g[0][0])}&&p<=${hex(g.at(-1)[0])})return actorField${i}(g,p,field,width);`);
        lines.push("        return actorRead(g,p,field,width);","    }");
        for(const [i,g] of groups.entries()){
            lines.push(`    private static int actorField${i}(Game g,int p,int field,int width){switch(p){`);
            for(const [addr,r] of g)lines.push(`        case ${hex(addr)}:`+
                'if(width==1&&field>=0&&field<14){switch(field>>>1){'+
                r.header.map((v,j)=>`case ${j}:return (${v}>>>(8*(field&1)))&255;`).join("")+
                '}}if(width==2){switch(field){'+r.header.map((v,j)=>`case ${j*2}:return ${v};`).join("")+
                '}}if(width==4){switch(field){'+r.refs.map((v,j)=>`case ${16+4*j}:return ${hex(v)};`).join("")+'}}break;');
            lines.push("        }return actorRead(g,p,field,width);","    }");
        }
        for(const [base,ids] of actors.tables)lines.push(`    private static final int[] A${base}={${ids.map(hex).join(",")}};`);
    }
    if(actors?.images?.entries.size){
        const sorted=[...actors.images.entries].sort((a,b)=>a[0]-b[0]),groups=[];
        for(let i=0;i<sorted.length;i+=40)groups.push(sorted.slice(i,i+40));
        lines.push("    static int actorReleaseSize(Game g,int p){return actorImage(g,p,true,true);}",
            "    static int actorImage(Game g,int p,boolean size){return actorImage(g,p,size,false);}",
            "    private static int actorImage(Game g,int p,boolean size,boolean release){");
        for(const [i,g] of groups.entries())lines.push(`        if(p>=${hex(g[0][0])}&&p<=${hex(g.at(-1)[0])})return actorImage${i}(g,p,size,release);`);
        lines.push("        return size?g.ldrh(p+4):g.rw(p);","    }");
        for(const [i,g] of groups.entries()){
            lines.push(`    private static int actorImage${i}(Game g,int p,boolean size,boolean release){switch(p){`);
            for(const [addr,r] of g)lines.push(`        case ${hex(addr)}:return size?(release?g.readProvedCartHalf(p+4,${r.bytes}):${r.bytes}):${hex(r.from)};`);
            lines.push("        }return size?g.ldrh(p+4):g.rw(p);","    }");
        }
    }
    if(actors?.images?.art.size){
        const sorted=[...actors.images.art.values()].sort((a,b)=>a.from-b.from),pages=[];
        for(let i=0;i<sorted.length;i+=32)pages.push(sorted.slice(i,i+32));
        lines.push("    static void actorUpload(Game g,int link,int base){int[] r=g.R;int p=r[0],d=r[1],n=r[2],i=r[4];",
            "        if(r[6]!=base||i<0||i>=64||n<16||n>0x4000||d<0x06010000||(d&31)!=0||d>0x06018000-2*n)return;",
            "        int q=base+i*12;if(g.rw(q)!=p||g.rw(q+4)!=d||g.ldrh(q+8)!=2*n)return;");
        for(const [i,page] of pages.entries())lines.push(
            `        if(p>=${hex(page[0].from)}&&p<=${hex(page.at(-1).from)}&&actorUpload${i}(g,link,p,n))return;`);
        lines.push("    }");
        for(const [i,page] of pages.entries()){
            lines.push(`    private static boolean actorUpload${i}(Game g,int link,int p,int n){`);
            for(const r of page)lines.push(`        if(p==${hex(r.from)}&&n==${r.bytes/2}){g.beginIndexedTileCopy(p,link,${r.bytes},new String[]{${r.tiles.map(v=>JSON.stringify(v)).join(",")}});return true;}`);
            lines.push("        return false;","    }");
        }
    }
    if(subsprites?.cells.size||subsprites?.groups.size){
        const columns=new Map(subsprites.cells);
        for(const rows of subsprites.groups.values())for(const r of rows){columns.set(r.where,r.count);columns.set(r.where+4,r.child);}
        const words=[...columns].sort((a,b)=>a[0]-b[0]),groups=[];
        for(let i=0;i<words.length;i+=48)groups.push(words.slice(i,i+48));
        lines.push("    static int subByte(Game g,int p){int a=p&~3;");
        for(const [i,g] of groups.entries())lines.push(`        if(a>=${hex(g[0][0])}&&a<=${hex(g.at(-1)[0])})return sub${i}(g,p,1);`);
        lines.push("        return g.rb(p);","    }","    static int subWord(Game g,int p){");
        for(const [i,g] of groups.entries())lines.push(`        if(p>=${hex(g[0][0])}&&p<=${hex(g.at(-1)[0])})return sub${i}(g,p,4);`);
        lines.push("        return g.rw(p);","    }","    static int subHalf(Game g,int p){int a=p&~3;");
        for(const [i,g] of groups.entries())lines.push(`        if((p&1)==0&&a>=${hex(g[0][0])}&&a<=${hex(g.at(-1)[0])})return sub${i}(g,p,2);`);
        lines.push("        return g.ldrh(p);","    }");
        for(const [i,g] of groups.entries()){
            lines.push(`    private static int sub${i}(Game g,int p,int width){switch(width<4?p&~3:p){`);
            for(const [addr,v] of g)lines.push(`        case ${hex(addr)}:return width==4?${hex(v)}:(${hex(v)}>>>(8*(p&3)))&(width==2?65535:255);`);
            lines.push("        }return width==4?g.rw(p):width==2?g.ldrh(p):g.rb(p);","    }");
        }
    }
    if(tagReads.size){
        const typed=new Map();
        for(const p of plans)for(const [a,r] of p.rows)typed.set(a,r);
        lines.push("    static int releaseTag(Game g,int p,boolean pal){switch(p){");
        for(const [addr,r] of typed)
            lines.push(`        case ${hex(addr)}:return pal?${r.paletteTag}:${r.tileTag};`);
        lines.push("        }return g.ldrh(p+(pal?2:0));","    }");
    }
    for(const [i,p] of effectSelectors.entries()){
        lines.push(`    private static final int[] EFFECT_SELECTOR${i}={${p.selectors.join(",")}};`,
            `    static int effectSelector${i}(Game g,int p){int index=p-${hex(p.base)};`,
            `        if(index>=0&&index<EFFECT_SELECTOR${i}.length)return EFFECT_SELECTOR${i}[index];`,
            "        return g.rb(p);","    }");
    }
    if(descriptors.size){
        lines.push("    static int indexedField(Game g,int descriptor,int field){switch(descriptor){");
        for(const [ptr,{palette,pixels,bytes,kind}] of descriptors)
            lines.push(`        case ${hex(ptr)}:switch(field){case 0:return ${hex(palette)};case 4:return ${hex(pixels)};case 8:return ${bytes};case 12:return ${kind};}break;`);
        lines.push("        }return field==12?g.rb(descriptor+12):g.rw(descriptor+field);","    }");
        if(indexed.dimensions.size)lines.push(
            "    static int indexedWidth(Game g,int p,int d,int base){if(p==base){if(d==0)return 32;if(d==4)return 128;}return g.rw(p+d);}");
        if(indexed.names.size){
            lines.push("    static int indexedNameField(Game g,int p,int field){switch(p){");
            for(const [a,t] of indexed.names)lines.push(
                `        case ${hex(a)}:switch(field){case 0:return ${hex(t.name)};case 4:return ${t.text.length};case 8:return ${hex(t.sprite)};case 12:return ${t.size};}break;`);
            lines.push("        }return g.rw(p+field);","    }",
                "    static int indexedNameByte(Game g,int p,int i){switch(p){");
            const unique=new Map();
            for(const t of indexed.names.values())if(!unique.has(t.name)||t.text.length>unique.get(t.name).text.length)
                unique.set(t.name,t);
            for(const t of unique.values()){
                const escaped=JSON.stringify(String.fromCharCode(...t.text));
                lines.push(`        case ${hex(t.name)}:if(i>=0&&i<${t.text.length})return ${escaped}.charAt(i);break;`);
            }
            lines.push("        }return g.rb(p+i);","    }");
        }
        const assets=[...indexed.assets];
        for(const [i,[,item]] of assets.entries()){
            if(item.palette)lines.push(`    private static final int[] PAL${i}={${item.palette.map(hex).join(",")}};`);
            else lines.push(`    private static final String TILE${i}="${item.pixels}";`);
        }
        lines.push("    static boolean readIndexedChunk(Game g){int[] r=g.R;int d=r[0],p=r[1],left=r[2];",
            "        if(((p|d)&3)!=0||left<0||left>96||(left&31)!=0||!(d>=0x2000000&&d<=0x2040000-32||",
            "            d>=0x3000000&&d<=0x3008000-32||d>=0x5000000&&d<=0x5000400-32||d>=0x6000000&&d<=0x6018000-32))return false;");
        for(const [i,[start,item]] of assets.entries()){
            if(item.palette)lines.push(`        if(p==${hex(start)}&&left==0){for(int j=0;j<8;j++)r[3+j]=PAL${i}[j*2]|(PAL${i}[j*2+1]<<16);r[1]+=32;return true;}`);
            else{
                const n=item.pixels.length/2;
                lines.push(`        if((p-${hex(start)})>=0&&(p-${hex(start)})+left==${n-32}){readPixels(r,TILE${i},2*(p-${hex(start)}));return true;}`);
            }
        }
        lines.push("        return false;","    }",
            "    private static void readPixels(int[] r,String tile,int start){for(int j=0;j<8;j++){int w=0;",
            "        for(int n=0;n<8;n++)w|=Character.digit(tile.charAt(start+j*8+n),16)<<(4*n);r[3+j]=w;}r[1]+=32;}");

    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeSpriteLayout.java"),lines.join("\n")+"\n",{flag:"wx"});
}
// Registered sprite callbacks may change after construction. Link a
// proven index calculation and write to the reader of the same pool.
function registeredCallbacks(rom,layouts=[],taskRoots=[]){
    const arenas=new Set(),targets=new Set(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const ok=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const shape=(p,a)=>ok(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const q=((p+4)&~3)+4*(h(p)&255);return ok(q,4)?w(q):null;
    };
    const call=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    for(const p of find(rom,0xffff,0x69e1,HEADER+30,rom.length-40)){
        const f=p-30,arena=lit(f+12,1);
        if(arena===null||(arena&3)||!(arena>=0x02000000&&arena+68*64<=0x02040000||
            arena>=0x03000000&&arena+68*64<=0x03008000)||
            !shape(f,[0xb5f0,0x2600,0x2701,0x0130,0x1980,0x0080])||
            !shape(f+14,[0x1844,0x1c25,0x353e,0x7829,0x1c38,0x4008,0x2800,0xd00b,0x69e1,0x1c20])||
            !shape(call(p+4),[0x4708])||
            !shape(f+54,[0x1c70,0x0600,0x0e06,0x2e3f,0xd9e2,0xbcf0,0xbc01,0x4700]))continue;
        arenas.add(arena);
    }
    if(!arenas.size)return targets;
    for(const p of find(rom,0xffff,0x6020,HEADER+24,rom.length-8)){
        if(!shape(p-8,[0x201c,0x4480,0x4444]))continue;
        const callback=lit(p-2,0),f=(callback&~1)-ROM;
        if(!(callback&1)||!ok(f,4)||(h(f)&0xff00)!==0xb500)continue;
        for(let q=p-18;q>=Math.max(HEADER+4,p-112);q-=2){
            if(!arenas.has(lit(q,3))||!shape(q-4,[0x0600,0x0e00])||
                !shape(q+2,[0x4698,0x0104,0x1824,0x00a4]))continue;
            let stable=true;
            for(let s=q+10;s<p-8;s+=2)if(!preservesArgument(h(s),4)||!preservesArgument(h(s),8)){
                stable=false;break;
            }
            if(stable)targets.add(callback);
            break;
        }
        if(targets.size>256)return new Set();
    }
    for(const p of find(rom,0xffff,0x6020,HEADER+28,rom.length-8)){
        if(!shape(p-28,[0x0600,0x0e00,0x0104,0x1824,0x00a4])||
            !arenas.has(lit(p-18,5))||!shape(p-16,[0x1967,0x1c38,0x2101])||
            !ok(call(p-10),2)||!shape(p-6,[0x351c,0x1964]))continue;
        const t=lit(p-2,0),off=t-ROM-1;
        if((t&1)&&ok(off,4)&&((h(off)&0xff00)===0xb500||h(off)===0x4770))targets.add(t);
        if(targets.size>256)return new Set();
    }
    for(const p of find(rom,0xffff,0x600a,HEADER+30,rom.length-12)){
        if(!ok(call(p-30),2)||!shape(p-26,[0x0600,0x0e01,0x1c0c,0x2940,0xd00c])||
            !arenas.has(lit(p-16,3))||!shape(p-14,[0x0108,0x1840,0x0080,0x1c19,0x311c,0x1841])||
            !shape(p+2,[0x18c0,0x2187,0x0089,0x8601,0x1c20]))continue;
        const t=lit(p-2,2),off=t-ROM-1;
        if((t&1)&&ok(off,4)&&(h(off)&0xff00)===0xb500)targets.add(t);
        if(targets.size>256)return new Set();
    }
    for(const p of find(rom,0xffff,0x6001,HEADER+78,rom.length-6)){
        // Variant that keeps the same array base in r12 while filling sprite
        // coordinates. The unchanged row index is used for the final callback.
        if(!ok(call(p-78),2)||!shape(p-74,[0x0600,0x0e01,0x2940,0xd029])||
            !arenas.has(lit(p-66,0))||
            !shape(p-64,[0x4684,0x0108,0x1840,0x0086,0x4661,0x1872])||
            !shape(p-16,[0x8710,0x4669,0x8b09,0x8751,0x4660,0x301c,0x1830])||
            !shape(p+2,[0x2001,0xe006]))continue;
        const t=lit(p-2,1),off=t-ROM-1;
        if((t&1)&&ok(off,4)&&(h(off)&0xff00)===0xb500)targets.add(t);
        if(targets.size>256)return new Set();
    }
    for(const p of find(rom,0xffff,0x600b,HEADER+80,rom.length-8)){
        if(!shape(p-12,[0x221c,0x1992,0x4692,0x4451])||!shape(p-2,[0x4699])||
            !shape(p-36,[0x0600,0x0e07,0x0139,0x19c9,0x0089,0x198a]))continue;
        const value=lit(p-4,3),cb=value-ROM-1,arena=lit(cb,3);
        if(!arenas.has(arena)||!(value&1)||
            !shape(cb+2,[0x212e,0x5e42,0x0111,0x1889,0x0089,0x18c9,0x312b,0x7809,0x84c1,0x4770]))continue;
        let source=false;
        for(let q=p-28;q>=p-88;q-=2)if(lit(q,6)===arena&&shape(q+2,[0x0139,0x19c9,0x0089,0x1989])){
            source=true;break;
        }
        if(source)targets.add(value);
        if(targets.size>256)return new Set();
    }
    const roots=new Set(targets),creators=new Map();
    for(const g of layouts){
        for(const r of g.rows.values())roots.add(r.callback);
        for(const [f,a] of g.creators)if(arenas.has(a))creators.set(f,a);
    }
    const taskEntries=new Set(taskRoots),localDispatch=require("./local-thumb-dispatch");
    const b=p=>ok(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    // Independent task-object dispatcher. Its getter reassembles a pointer
    // from the same bounded scheduler row, not from the sprite arena.
    function taskObjectSetters(){
        const named=[];
        if(taskEntries.size>2048)return named;
        for(const root of taskEntries){
            const f=root-ROM-1;
            if(!(root&1)||!shape(f,[0xb510,0x0600,0x0e00,0x2100])||
                !shape(f+12,[0x1c04])||lit(f+14,0)===null||
                !shape(f+16,[0x8dc1,0x200d,0x4008,0x2800,0xd006,0x6820])||lit(f+28,1)===null||
                !shape(f+30,[0x4288,0xd002,0x1c20])||!shape(f+40,[0x6821,0x1c20])||
                !shape(call(f+44),[0x4708])||!shape(f+48,[0xbc10,0xbc01,0x4700]))continue;
            const getter=call(f+8),set=call(f+36),arena=lit(getter+18,3);
            if(!shape(set,[0x6001,0x2100,0x7101,0x4770])||arena===null||(arena&3)||
                !(arena>=0x02000000&&arena+640<=0x02040000||arena>=0x03000000&&arena+640<=0x03008000)||
                !shape(getter,[0xb510,0x0600,0x0e04,0x0609,0x0e09,0x290e,0xd901,0x2000,0xe010])||
                !shape(getter+20,[0x0048,0x00a2,0x1912,0x00d2,0x1880,0x3308,0x18c0,0x8800,0x3101,
                    0x0049,0x1889,0x18c9,0x2200,0x5e89,0x0409,0x4308,0xbc10,0xbc02,0x4708]))continue;
            // The matching producer stores the live outer object pointer
            // as two adjacent halfwords, in the exact same task arena.
            for(let q=Math.max(HEADER,f-256);q<f;q+=2){
                if(!shape(q,[0xb510])||lit(q+2,0)===null||!ok(call(q+4),2)||
                    !shape(q+8,[0x1c04])||!taskEntries.has(lit(q+10,1))||call(q+12)!==set||
                    lit(q+16,0)!==root||!shape(q+18,[0x2103])||
                    !shape(q+24,[0x7160,0x7960,0x2100,0x1c22])||
                    !shape(q+36,[0xbc10,0xbc01,0x4700]))continue;
                const create=call(q+20),writer=call(q+32);
                if(lit(create+10,7)!==arena||!shape(create,[0xb5f0,0x1c02,0x0609,0x0e09,0x2600])||
                    !shape(create+12,[0x00b0,0x1980,0x00c5,0x19ec,0x7920,0x2800,0xd112,0x6022])||
                    lit(writer+16,2)!==arena||!shape(writer,[0xb530,0x1c15,0x0600,0x0e04,0x0609,0x0e0b,0x2b0e,0xd80e])||
                    !shape(writer+18,[0x0058,0x00a1,0x1909,0x00c9,0x1840,0x3208,0x1880,0x8005,
                        0x1c58,0x0040,0x1840,0x1880,0x0c29,0x8001,0xbc30,0xbc01,0x4700]))continue;
                named.push({set,create,arena});
            }
        }
        return named;
    }
    let objectSetters;
    // Alternate state walker: a single readiness-guarded arm publishes a
    // new callback for the very sprite retained by the existing constructor.
    function guardedRetainedSpritePhase(method,tab,arena,taskArena){
        if(tab.targets.length!==16||!shape(method+8,[0x280f,0xd900]))return null;
        const arm=tab.targets[4]-ROM;
        if(tab.targets.some((target,i)=>i!==4&&ov(target-ROM,2,arm,16))||
            !shape(arm,[0x79a0,0x2800,0xd100])||!shape(arm+8,[0x1c20]))return null;
        const miss=b(arm+6),success=b(arm+14),exit=pos=>shape(pos,[0xb002,0xbc30,0xbc01,0x4700]);
        if(!exit(miss)||!shape(success,[0x7920,0x3001,0x7120])||b(success+6)!==miss)return null;
        const pub=call(arm+10),anim=call(pub+32);
        if(!shape(pub,[0xb510,0x1c04])||
            !shape(anim,[0x1c02,0x322a,0x7011,0x303f,0x7801,0x2204,0x4311,0x2211,0x4252,0x4011,0x7001,0x4770])||
            !shape(pub+28,[0x69a0,0x2102])||
            !shape(pub+36,[0x69a0,0x2100,0x85c1,0x69a0,0x8601,0x69a0,0x8641,0x69a0,0x8681,
                0x69a0,0x86c1,0x69a1,0x2028,0x8788,0x69a1])||
            !shape(pub+68,[0x61c8,0xbc10,0xbc01,0x4700]))return null;
        const globals=[4,10,16,22].map(pos=>lit(pub+pos,1)),base=globals[1];
        const groups=[[16,6],[3,0],[5,4],[0,2]];
        if(base===null||(base&1)||base<0x02000000||base+8>0x02040000||
            ov(base,8,arena,68*64)||ov(base,8,taskArena,640)||
            groups.some(([value,offset],i)=>globals[i]!==base+offset||
                !shape(pub+6+6*i,[0x2000|value,0x8008])))return null;
        const value=lit(pub+66,0),dest=value-ROM-1;
        if(!(value&1)||!ok(dest,4)||(h(dest)&0xff00)!==0xb500)return null;
        const owned=[[method,24],[tab.table,64],[arm,16],[success,8],[miss,8],[pub,76],[anim,24]];
        if(owned.some(([a,n],i)=>ov(a,n,dest,4)||
            owned.slice(0,i).some(([b,m])=>ov(a,n,b,m))))return null;
        const pools=[];
        for(const pos of [4,10,16,22,66]){
            const op=pub+pos,pool=((op+4)&~3)+4*(h(op)&255);
            if(ov(pool,4,dest,4)||owned.some(([a,n])=>ov(a,n,pool,4))||
                pools.some(a=>ov(a,4,pool,4)))return null;
            pools.push(pool);
        }
        return {value,anim,spans:[[arm,16],[success,8],[pub,76],[dest,4],...pools.map(p=>[p,4])]};
    }
    function retainedSpritePhase(site,owner,arena,initial){
        // Setup selects a constructor arm and a following state handoff.
        // Neither share nor infer a task row from a sprite's r0 argument.
        if(owner!==5||!ok(site+46,26))return null;
        let setup=-1,after=-1;
        for(const root of taskEntries){
            const f=root-ROM-1;
            if(!(root&1)||f>site-44||site-f>512||
                !shape(f,[0xb530,0xb081,0x1c05,0x792c,0x2c01])||
                !shape(f+12,[0x2c01,0xdc02,0x2c00,0xd007])||
                !shape(f+22,[0x2c02,0xd100])||b(f+26)!==site-44||
                !shape(f+28,[0x2c03,0xd100]))continue;
            const phase=b(f+32);
            if(phase<=site||phase-site>112)continue;
            if(setup>=0)return null;
            setup=f;after=phase;
        }
        if(setup<0||!ok(call(site-44),2)||
            !shape(site-40,[0x0600,0x0e04,0x2c00,0xd140,0x2002,0x4240])||
            lit(site-28,2)===null||!shape(site-26,[0x2100])||!ok(call(site-24),2)||
            !shape(site-20,[0x2000])||!ok(call(site-18),2)||
            !taskEntries.has(lit(site-14,0))||!shape(site-12,[0x2100])||!ok(call(site-10),2)||
            !taskEntries.has(lit(site+12,0))||!shape(site+14,[0x2100])||call(site-10)!==call(site+16)||
            !ok(call(site+20),2)||!shape(site+24,[0x826c,0x7928,0x3001,0x7128])||
            !shape(after,[0x8a68,0x3001,0x8268,0x0400,0x0c00,0x2810,0xd102,0x1c28])||
            !shape(after+20,[0x1c28])||!shape(after+26,[0x2800,0xd109])||
            lit(after+30,0)!==lit(site+12,0)||!ok(call(after+32),2)||
            !shape(after+36,[0x0600,0x2800,0xd103])||!shape(after+44,[0x1c28])||
            !shape(after+50,[0xb001,0xbc30,0xbc01,0x4700]))return null;
        // The intervening optional creator stores another slot (+36),
        // and its actual constructor must use this same sprite arena.
        const aux=call(after+16),ready=call(after+22),next=lit(after+42,1),method=next-ROM-1;
        if(!shape(aux,[0xb510,0x1c04])||lit(aux+4,0)===null||
            !shape(aux+6,[0x2194,0x0049,0x2270,0x2307])||creators.get(call(aux+14))!==arena||
            !shape(aux+18,[0x0600,0x0e01,0x2940,0xd00e,0x0108,0x1840,0x0080])||lit(aux+32,1)!==arena||
            !shape(aux+34,[0x1840,0x6260])||lit(aux+38,1)===null||
            !shape(aux+40,[0x61c1,0xe007])||!shape(aux+56,[0x2000,0x6260,0xbc10,0xbc01,0x4700])||
            !shape(ready,[0xb500,0x2200,0x6980,0x69c1])||lit(ready+8,0)!==initial||
            !shape(ready+10,[0x4281,0xd100,0x2201,0x1c10,0xbc02,0x4708])||
            !taskEntries.has(next)||!shape(method,[0xb530,0xb082,0x1c04,0x7920])||
            !(objectSetters??=taskObjectSetters()).some(x=>x.set===call(after+46)&&
                x.create===call(site-10)&&!ov(x.arena,640,arena,68*64)))return null;
        const tab=localDispatch.inspect(rom,method+20);
        if(!tab||tab.rd!==0||tab.targets.length>32||tab.fallback<=tab.table||
            tab.targets.some(x=>x<tab.table+4*tab.targets.length||x>=tab.fallback))return null;
        const candidates=new Map();
        for(const addr of tab.targets){
            const arm=addr-ROM;
            if(!shape(arm,[0x8a60,0x3001,0x8260,0x0400,0x0c00])||
                !ok(arm+18,4)||(h(arm+10)&0xff00)!==0x2800||
                !shape(arm+12,[0xd800])||!shape(b(arm+14),[0xb002,0xbc30,0xbc01,0x4700])||!shape(arm+16,[0x1c20]))continue;
            const publish=call(arm+18),animate=call(publish+8),val=lit(publish+30,0),dest=val-ROM-1;
            if(!shape(publish,[0xb510,0x1c04,0x69a0,0x2102])||
                !shape(animate,[0x1c02,0x322a,0x7011,0x303f,0x7801,0x2204,0x4311,0x2211,0x4252,0x4011,0x7001,0x4770])||
                !shape(publish+12,[0x69a0,0x2100,0x85c1,0x69a0,0x8601,0x69a1,0x2003,0x84c8,0x69a1])||
                !shape(publish+32,[0x61c8,0xbc10,0xbc01,0x4700])||
                !(val&1)||!shape(dest,[0xb530,0x1c04,0x202e,0x5e25]))continue;
            const pool=((publish+34)&~3)+4*(h(publish+30)&255);
            if(ov(pool,4,publish,40)||ov(dest,4,publish,40)||ov(pool,4,dest,4))continue;
            const spans=candidates.get(val)??[];
            spans.push({anim:animate,spans:[[arm,22],[publish,40],[pool,4],[dest,8]]});
            candidates.set(val,spans);
        }
        if(candidates.size>1)return null;
        const taskArenas=new Set(objectSetters.filter(x=>x.set===call(after+46)&&
            x.create===call(site-10)&&!ov(x.arena,640,arena,68*64)).map(x=>x.arena));
        const guarded=taskArenas.size===1?guardedRetainedSpritePhase(method,tab,arena,[...taskArenas][0]):null;
        const accepted=[...candidates.keys()];
        // Independent, disjoint arms of one proved dispatcher can publish
        // different callbacks. An overlapping arm/publisher/pool/entry is
        // not another proof. The fully decoded animation helper may be
        // shared at precisely its original entry; no partial alias qualifies.
        if(guarded!==null&&[...candidates.values()].every(rows=>rows.every(old=>
            !old.spans.some(([a,n])=>guarded.spans.some(([b,m])=>ov(a,n,b,m))||
                ov(a,n,guarded.anim,24))&&
            !guarded.spans.some(([a,n])=>ov(a,n,old.anim,24))&&
            (old.anim===guarded.anim||!ov(old.anim,24,guarded.anim,24)))))
            accepted.push(guarded.value);
        return accepted;
    }
    // An outer object can retain a sprite pointer and install a callback
    // in a separate direct call. The same object register must reach both
    // calls; the constructor binds +24 to the very arena the dispatcher
    // walks, and the setter saves the sprite argument in callee-saved R4.
    // A failed allocation sentinel is outside the dispatcher's 64 rows;
    // this only reserves possible code entries, never rewrites a dispatch.
    for(const p of find(rom,0xffc7,0x6980,HEADER+6,rom.length-12)){
        const owner=(h(p)>>>3)&7;
        if(owner<4||!shape(p-6,[0x1c00|(owner<<3)])||
            (h(p+2)&0xff00)!==0x2100||(h(p+4)&0xff00)!==0x2200||
            (h(p+6)&0xff00)!==0x2300)continue;
        const constructor=call(p-4),setter=call(p+8);
        if(!shape(constructor,[0xb510,0x1c04])||lit(constructor+4,0)===null||
            !shape(constructor+6,[0x2100,0x2200])||(h(constructor+10)&0xff00)!==0x2300||
            !shape(constructor+16,[0x0600,0x0e00,0x0101,0x1809,0x0089])||
            !shape(constructor+28,[0x1809,0x61a1,0xbc10,0xbc01,0x4700]))continue;
        const arena=lit(constructor+26,0);
        if(!arenas.has(arena)||!creators.has(call(constructor+12))||
            creators.get(call(constructor+12))!==arena)continue;
        if(!shape(setter,[0xb570,0x464e,0x4645,0xb460,0x1c04,0x1c10,0x1c1d,0x0409,0x0400,
            0x042d,0x0c2d,0x0c0a,0x4691,0x1409,0x010a,0x2300,0x4698,0x85e2,0x0c06,0x1400,
            0x1a40,0x0100,0x1c29])||!ok(call(setter+46),2)||
            !shape(setter+50,[0x8620,0x8665,0x86a6,0x4640,0x86e0,0x464a,0x8422,0x2064,0x8460])||
            !shape(setter+70,[0x61e0,0xbc18,0x4698,0x46a1,0xbc70,0xbc01,0x4700]))continue;
        const t=lit(setter+68,0),off=t-ROM-1;
        if(!t||!(t&1)||!ok(off,4)||ov(off,4,setter,84)||ov(off,4,constructor,38)||
            ov(off,4,p-6,18)||(h(off)&0xff00)!==0xb500)continue;
        const pool=((setter+72)&~3)+4*(h(setter+68)&255);
        if(ov(pool,4,setter,84)||ov(pool,4,off,4))continue;
        targets.add(t);
        for(const followup of retainedSpritePhase(p,owner,arena,t)??[])targets.add(followup);
        if(targets.size>256)return new Set();
    }
    for(const t of require("./thumb-task-flow").spriteFollowups(rom,roots,taskRoots,creators))targets.add(t);
    return targets;
}
// Indexed-tileset descriptors consumed by a cache using their palette
// pointer as a key. The wrapper and two consumers independently prove the
// register flow; only this word at the consumer is exposed to the program.
function prepareIndexedDescriptors(rom){
    const rows=new Map(),sites=new Map(),assets=new Map(),dimensions=new Set(),names=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),
        ok=(p,n)=>!(p&1)&&p>=HEADER&&p+n<=rom.length;
    const seq=(p,a)=>ok(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const a=((p+4)&~3)+4*(h(p)&255);return ok(a,4)?w(a):null;
    };
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    for(const link of find(rom,0xffff,0x4468,HEADER+2,rom.length-9)){
        const left=lit(link-2,0),table=lit(link+2,1),p=table-ROM,wrapper=bl(link+4);
        if(left===null||left>0x2000||(left&3)||table===null||!ok(p,32)||p&3||
            !seq(wrapper,[0xb5f0,0xaf03,0xb091,0x0004,0x3020]))continue;
        const lookup=bl(wrapper+10),hash=[0x9e3779b9,0x7feb352d,0x846ca68b];
        if(!seq(lookup,[0xb5f0,0xaf03,0xb097])||!ok(lookup,136)||
            !seq(lookup+8,[0x910b,0x434a,0x0c11,0x4051])||
            hash.some((v,i)=>lit(lookup+6+[0,10,18][i],2)!==v))continue;
        for(let q=lookup+40;q<lookup+160&&ok(q,12);q+=2){
            if(!seq(q,[0xa811,0x9d08,0x0029,0x9a0b]))continue;
            const consumer=bl(q+8);
            if(!seq(consumer,[0xb5f0,0xaf03,0xb097,0x9006,0x9204,0x6812])||
                hash.some((v,i)=>lit(consumer+12+[0,10,18][i],0)!==v))continue;
            const descriptors=[];
            for(let j=0;j<33&&ok(p+16*j,16);j++){
                const at=p+16*j,a=w(at),pix=w(at+4),bytes=w(at+8),kind=w(at+12);
                if((a|pix)&3||!ok(a-ROM,32)||!ok(pix-ROM,bytes)||
                    (kind!==0||bytes!==32)&&(kind!==1||bytes!==128)||
                    a===pix||descriptors.length&&descriptors[0].palette!==a)break;
                const palette=Array.from({length:16},(_,i)=>h(a-ROM+2*i));
                if(palette.some(v=>v>32767)||palette.every(v=>v===palette[0]))break;
                descriptors.push({at:ROM+at,palette:a,colors:palette,pixels:pix,bytes,kind});
            }
            if(descriptors.length<2||descriptors.length>32||rows.size+descriptors.length>128||
                descriptors.some(d=>ov(d.palette-ROM,32,p,16*descriptors.length)||
                    ov(d.pixels-ROM,d.bytes,p,16*descriptors.length)||ov(d.palette-ROM,32,d.pixels-ROM,d.bytes)))continue;
            const types=new Map();
            let valid=true;
            for(const r of descriptors){
                if(types.has(r.pixels)&&types.get(r.pixels)!==r.bytes||
                    assets.has(r.palette)&&!assets.get(r.palette).palette||
                    assets.has(r.pixels)&&assets.get(r.pixels).pixels?.length!==2*r.bytes){valid=false;break;}
                types.set(r.pixels,r.bytes);
            }
            if(!valid)continue;
            for(const {colors,...r} of descriptors){
                rows.set(r.at,r);assets.set(r.palette,{palette:colors});
                if(!assets.has(r.pixels)){
                    let pixels="";
                    for(let j=0;j<r.bytes;j++){
                        const a=rom.readUInt8(r.pixels-ROM+j);
                        pixels+=(a&15).toString(16)+(a>>>4).toString(16);
                    }
                    assets.set(r.pixels,{pixels});
                }
            }
            sites.set(ROM+consumer+10,"R[2]=NativeSpriteLayout.indexedField(g,R[2],0);");
            // Check the loader uses the dimensions/flags field to select
            // the same 32-byte or 128-byte upload, then uses data and length.
            for(let at=consumer+64;at<consumer+0x620&&ok(at,24);at+=2){
                if(!seq(at,[0x9b04,0x7b18,0x9010,0x0080])||!seq(at+10,[0x580a,0x685e,0x689c])||
                    !seq(at+18,[0x2108,0x0028])||!ok(bl(at+22),2))continue;
                const dim=lit(at+8,1);
                if(dim===null||dim&3||!ok(dim-ROM,8)||w(dim-ROM)!==32||w(dim-ROM+4)!==128)continue;
                for(const [d,reg,f] of [[2,0,12],[12,6,4],[14,4,8]])
                    sites.set(ROM+at+d,`R[${reg}]=NativeSpriteLayout.indexedField(g,R[3],${f});`);
                dimensions.add(dim);
                sites.set(ROM+at+10,`R[2]=NativeSpriteLayout.indexedWidth(g,R[1],R[0],${hex(dim)});`);
            }
        }
    }
    // A bounded slice of printable key names paired with indexed sprite
    // ranges. Prove the stride, the selection count, and the actual byte
    // consumers from code; the matcher does not assume any particular key.
    for(const p of find(rom,0xffff,0x3014,HEADER+4,rom.length-24)){
        if(!seq(p+2,[0x1c76])||!seq(p+6,[0xd101])||!ok(bl(p+8),2)||
            !seq(p+12,[0x6842])||!ok(p+14,4)||h(p-2)!==0xe005||
            (h(p+4)&0xff00)!==0x2e00||(h(p+14)&0xff00)!==0x2a00||h(p+16)!==0xd1f6)continue;
        const count=h(p+4)&255,table=lit(p-4,0),off=table-ROM,n=h(p+14)&255;
        if(table===null||table&3||count<2||count>24||n<2||n>32||!ok(off,20*count)||!seq(p+18,[0x6805]))continue;
        const texts=[];
        for(let i=0;i<count;i++){
            const at=off+20*i,name=w(at),letters=w(at+4),sprite=w(at+8),size=w(at+12),padding=w(at+16),q=name-ROM;
            if(letters<2||letters>64||q<HEADER||q+letters>off||size<1||size>16||padding||
                !Array.from({length:size},(_,j)=>rows.has(sprite+16*j)).every(Boolean))break;
            const text=Array.from({length:letters},(_,j)=>rom.readUInt8(q+j));
            if(text.some(v=>v<32||v>=127))break;
            texts.push({address:ROM+at,name,text,sprite,size});
        }
        if(texts.length!==count||names.size+texts.length>128||
            !texts.some(t=>t.text.length===n))continue;
        const cmp=p+20,end=cmp+6*n;
        if(!ok(cmp,6*n)||Array.from({length:n},(_,i)=>{
            const at=cmp+i*6,b=h(at+4);
            return !seq(at,[0x782a+(i<<6)])||(h(at+2)&0xff00)!==0x2a00||(b&0xff00)!==0xd100||
                at+8+((b<<24)>>23)!==p;
        }).some(Boolean))continue;
        const suffix=end+8;
        if(!ok(suffix,20)||lit(suffix,0)!==table||
            !seq(suffix+2,[0x1980,0x68c1,0x2900,0xd101])||!ok(bl(suffix+10),2)||
            !seq(suffix+14,[0x001d,0x3008,0x6801]))continue;
        for(const t of texts)names.set(t.address,t);
        for(const [at,reg,r,d,field] of [[p+12,2,0,0,4],[p+18,5,0,0,0],
                [suffix+4,1,0,0,12],[suffix+18,1,0,-8,8]])
            sites.set(ROM+at,`R[${reg}]=NativeSpriteLayout.indexedNameField(g,R[${r}]+${d},${field});`);
        for(let i=0;i<n;i++)
            sites.set(ROM+cmp+6*i,`R[2]=NativeSpriteLayout.indexedNameByte(g,R[5],${i});`);
    }
    // Bind an independently authenticated name directory to another
    // counted Thumb consumer with indexed frame selection.
    for(const p of find(rom,0xffff,0x3014,HEADER+4,rom.length-24)){
        if(!ok(p-4,24)||h(p-2)!==0xe005||h(p+6)!==0xd101||!ok(bl(p+8),2))continue;
        const idx=h(p+2)&7,head=h(p+12),lenReg=head&7,lcmp=h(p+14),
            first=h(p+18),name=first&7;
        if(!idx||h(p+2)!==(0x1c40|(idx<<3)|idx)||(h(p+4)&0xff00)!==(0x2800|(idx<<8))||
            (head&0xfff8)!==0x6840||!lenReg||lenReg===idx||(lcmp&0xff00)!==(0x2800|(lenReg<<8))||h(p+16)!==0xd1f6||
            (first&0xfff8)!==0x6800||!name||name===idx)continue;
        const table=lit(p-4,0),count=h(p+4)&255,n=lcmp&255,cmp=p+20,end=cmp+6*n;
        if(table===null||count<2||count>24||n<2||n>32||!ok(cmp,6*n+36))continue;
        const lookup=[];let complete=true;
        for(let i=0;i<n;i++){
            const at=cmp+6*i,x=h(at),dest=x&7,y=h(at+2),branch=h(at+4);
            if(!dest||dest===idx||x!==(0x7800|(i<<6)|(name<<3)|dest)||(i+1<n&&dest===name)||
                (y&0xff00)!==(0x2800|(dest<<8))||(branch&0xff00)!==0xd100||
                at+8+((branch<<24)>>23)!==p){complete=false;break;}
            lookup.push({at,dest,c:y&255});
        }
        if(!complete||!Array.from({length:count},(_,i)=>names.has(table+20*i)).every(Boolean)||
            !Array.from({length:count},(_,i)=>names.get(table+20*i).text).some(text=>
                text.length===n&&lookup.every((step,i)=>step.c===text[i])))continue;
        const countLoad=h(end+8),countReg=countLoad&7;
        if((h(end)&0xff00)!==0x9800||h(end+2)!==(0x4340|idx)||lit(end+4,0)!==table||
            h(end+6)!==(0x1800|(idx<<6))||(countLoad&0xfff8)!==0x68c0||countReg<2||
            (h(end+10)&0xff00)!==0x9d00||h(end+12)!==0x69e9||h(end+14)!==(0x4288|countReg)||
            h(end+16)!==0xd801||!ok(bl(end+18),2)||
            !seq(end+22,[0x3008,0x0109,0x6800,0x1841])||
            (h(end+30)&0xff00)!==0x9800||!ok(bl(end+32),2))continue;
        for(const [at,reg,d,field] of [[p+12,lenReg,0,4],[p+18,name,0,0],
                [end+8,countReg,0,12],[end+26,0,-8,8]])
            sites.set(ROM+at,"R["+reg+"]=NativeSpriteLayout.indexedNameField(g,R[0]+"+d+","+field+");");
        for(const [i,step] of lookup.entries())
            sites.set(ROM+step.at,"R["+step.dest+"]=NativeSpriteLayout.indexedNameByte(g,R["+name+"],"+i+");");
    }
    return {rows,sites,assets,dimensions,names};
}
function indexedCopyLoop(rom,bank,offset){
    const at=bank.source-ROM+offset;
    if(offset<8||offset+20>bank.bytes||at<HEADER||at+20>rom.length)return false;
    const ops=[0xe92d07f0,0xe2522020,0xa8b107f8,0xa8a007f8,0xcafffffb,0xe8bd07f0,0x12fff1e];
    return ops.every((v,i)=>rom.readUInt32LE(at-8+i*4)===v);
}
module.exports={prepare,emit,prepareActors,prepareActorImages,prepareSubsprites,preservesArgument,registeredCallbacks,prepareIndexedDescriptors,indexedCopyLoop,actorBitmapReleaseSites};
