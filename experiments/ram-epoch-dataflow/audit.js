"use strict";
// Independent proof consumer, not wired into product code generation.
const {createHash}=require("node:crypto");
const {classify}=require("../../tools/cpuset-bank-audit");
const BASE=0x08000000;
const digest=x=>createHash("sha256").update(x).digest("hex");
function attribute(rom){
    const fail=(reason,at)=>({proofs:[],reject:{reason,pc:BASE+at}});
    const inside=(p,n)=>Number.isInteger(p)&&p>=0&&p<=rom.length-n;
    const u=p=>rom.readUInt32LE(p);
    const mask=(w,m,v)=>((w&m)>>>0)===v;
    const ldr=(p,r)=>{
        if(!inside(p,4))return null;
        const w=u(p);
        if(!mask(w,0xff7ff000,(0xe51f0000|(r<<12))>>>0))return null;
        const pool=p+8+((w&0x00800000)?1:-1)*(w&4095);
        return inside(pool,4)&&!(pool&3)?{pool,value:u(pool)}:null;
    };
    const armData=w=>{
        const op=(w>>>21)&15, rn=(w>>>16)&15;
        return (w>>>28)===14 && (w&0x0c100000)===0 && [1,4,12,13].includes(op) &&
            ((w>>>12)&15)<4 && (w&(1<<25)||!(w&16)&&(w&15)<4) &&
            (op===13?rn===0:rn<4);
    };
    const leaf=(source,bytes,dest,tag)=>{
        const bank=classify(rom,{source,dest,bytes,entryPoints:[tag],thumbEntry:!!(tag&1)},true);
        const width=(tag&1)?2:4, thumb=width===2;
        if(bank.findings.length||bank.unresolved.length||bank.externalTargets.length||
            bank.literals.length||bank.guardedCalls.length||bank.exceptionReturns.length)return null;
        const rows=bank.instructions.slice().sort((a,b)=>a.offset-b.offset);
        if(!rows.length||rows.length>32)return null;
        for(let i=0;i<rows.length;i++){
            const {offset,width:w,thumb:t}=rows[i],partial=source-BASE+offset;
            if(offset!==i*width||w!==width||t!==thumb)return null;
            if(thumb){
                const h=rom.readUInt16LE(partial);
                if(i===rows.length-1?h!==0x4770:!((h&0xe000)===0x2000||(h&0xfc00)===0x4000))return null;
            }else if(i===rows.length-1?u(partial)!==0xe12fff1e:!armData(u(partial)))return null;
        }
        const n=rows.length*width;
        // No undisclosed data/code in a claimed pad.
        if(!rom.subarray(source-BASE+n,source-BASE+bytes).every(x=>x===0))return null;
        return {n,width,digest:digest(rom.subarray(source-BASE,source-BASE+bytes))};
    };
    if(!inside(0,4)||!mask(u(0),0xff000000,0xea000000))return fail("reset-vector",0);
    let p=8+4*((u(0)<<8)>>8);
    if(p<0xc0||p>0x400||!inside(p,4))return fail("reset-target",0);
    const boot=p,proofs=[],reads=[];
    let ewramBase=null;
    for(let fuel=0;fuel<80&&inside(p,4);fuel++){
        const op=u(p);
        const getLiteral=at=>inside(at,4)?ldr(at,(u(at)>>>12)&15):null;
        if(getLiteral(p)){
            if(!inside(p,36)||proofs.length===2)return fail("installer-bound",p);
            const defs=new Map();
            for(let at=p;at<p+16;at+=4){
                const def=getLiteral(at),reg=(u(at)>>>12)&15;
                if(!def||reg===8||reg>=13||defs.has(reg))return fail("installer-definitions",at);
                defs.set(reg,{...def,at});
            }
            const stm=u(p+16),base=(stm>>>16)&15;
            if(!mask(stm,0xfff00000,0xe8800000))return fail("installer-stm",p+16);
            const list=Array.from({length:16},(_,i)=>i).filter(i=>stm&(1<<i));
            if(list.length!==3||list.includes(base)||!defs.has(base)||list.some(r=>!defs.has(r)))
                return fail("installer-register-order",p+16);
            const port=defs.get(base),[src,target,ctl]=list.map(r=>defs.get(r));
            if(port.value!==0x040000d4)return fail("installer-port",p+16);
            const bx=u(p+32),caller=bx&15;
            if(!mask(bx,0xfffffff0,0xe12fff10)||caller===0||caller===8||caller>=13||
                u(p+28)!==0xe1a0e00f)return fail("installer-caller",p+28);
            const argAt=mask(u(p+20),0xffffff00,0xe3a00000)?p+20:p+24;
            const entryAt=argAt===p+20?p+24:p+20;
            const entry=ldr(entryAt,caller);
            if(!entry||!mask(u(argAt),0xffffff00,0xe3a00000))
                return fail("installer-call-dataflow",p+20);
            const {value:source}=src,{value:dest}=target,{value:control}=ctl,{value:tag}=entry;
            const mode=control>>>16,count=control&65535,bytes=count*(mode===0x8400?4:2);
            if(![0x8000,0x8400].includes(mode)|| !count||bytes>256||(source|dest|bytes)&3||
                !inside(source-BASE,bytes)||dest<0x03000000||dest+bytes>0x03007e00||
                (tag&~1)!==dest)return fail("installer-operands",p);
            const body=leaf(source,bytes,dest,tag);
            if(!body)return fail("unclosed-donor-or-mode",p+32);
            const image={schema:"gba2apk-epoch-image/audit-1",dest,bytes,tag,span:[0,body.n],
                instructionWidth:body.width,donorSha256:body.digest};
            const identity=digest(JSON.stringify(image));
            const installer={schema:"gba2apk-epoch-installer/dataflow-1",site:BASE+p+16,
                source,kind:"DMA3-immediate-STMIA-arm",control,call:BASE+p+32,returnPc:BASE+p+36,
                width:mode===0x8400?4:2,count,base,list,caller,definitions:[port,src,target,ctl].map(x=>BASE+x.at),entryProducer:BASE+entryAt,pools:[port,src,target,ctl,entry].map(x=>BASE+x.pool),image:identity};
            for(const x of [port,src,target,ctl,entry])reads.push(x.pool);
            proofs.push({image,identity,installer,installerIdentity:digest(JSON.stringify(installer))});
            p+=36;continue;
        }
        if(op===0xeafffffe){
            if(proofs.length!==2)return fail("missing-installers",p);
            const [a,b]=proofs.map(x=>x.image);
            if(a.dest!==b.dest||a.bytes!==b.bytes||proofs[0].identity===proofs[1].identity)
                return fail("not-two-images-of-one-window",p);
            // All literal slots and donors must be out of the executed prefix, and
            // neither donor can be confused with a pool or overlap the other.
            const ds=proofs.map(({installer,image})=>[installer.source-BASE,image.bytes]);
            const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
            if(reads.some(q=>overlap(q,4,boot,p+4-boot))||overlap(...ds[0],...ds[1])||
                ds.some(([q,n])=>overlap(q,n,boot,p+4-boot)||reads.some(r=>overlap(q,n,r,4))))
                return fail("overlapping-provenance",p);
            return {proofs,reject:null};
        }
        // Exact portable straight-line proof forms for original reset scaffold.
        // No unowned branch, PC/SP write except stack initialization, or
        // arbitrary guest writes are admitted.
        if(op===0xe3a0d403||op===0xe28dda07){p+=4;continue;}
        if(op===0xe3a08402){ewramBase=0x02000000;p+=4;continue;}
        if(mask(op,0xfffff000,0xe5880000)&&ewramBase===0x02000000){p+=4;continue;}
        if(armData(op)&&((op>>>12)&15)===0){p+=4;continue;}
        return fail("unexpected-control-or-effect",p);
    }
    return fail("bounded-path-unclosed",p);
}
module.exports={attribute};
if(require.main===module)console.log(JSON.stringify(attribute(require("node:fs").readFileSync(process.argv[2])),null,2));
