"use strict";
const ROM=0x08000000,ANY=0xffff,LIT=0xfffe,hex=x=>"0x"+(x>>>0).toString(16);
const OWNER=[
    LIT,0x4694,LIT,0x9403,0x0034,0x9b01,0x4463,0x4698,LIT,0x4699,LIT,0x469a,LIT,LIT,
    0x9302,0x4646,0x9d02,0x0029,0x0030,0x2203,0x3520,ANY,ANY,0x3606,0x42a5,0xd1f6,
    0x4648,0x2206,0x4651,ANY,ANY,0x2320,0x469c,0x330a,0x44e1,0x469c,0x44e0,0x45b9,0xd1e7,
];
const SLICE=[
    0xb510,0x2a05,0xd911,0x1c03,0x404b,0x07db,0xd20d,0x07c3,0xd304,0x880b,0x8003,0x3002,0x3102,
    0x3a01,0x07d4,0x0852,LIT,ANY,ANY,0x0fe2,0xd006,0x3a01,0xd304,0x0052,0x5a8b,0x5283,0x3a02,0xd2fb,
    0xbc10,0xbc08,0x4718,
];
const ARM_COPY=require("./bounded-scalar-fields").armReferenceCopyBody().slice(41,50);
// A tint routine is fed a particular fixed-width OBJ palette row. Its
// original saturation, shifts, flags and output writes remain generated code.
function tintRows(rom,banks,result){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),size=rom.length,
        fit=(p,n)=>p>=0xc0&&p<=size-n,find=require("./halfword-candidates");
    const producer=[0x43fa,0x17d2,0x403a,0x0133,0x0212,0x18d2,null,0x0052,0x18d2,0x2100,0x2305,0x0020,0x9500];
    const head=[0x0100,0xb5f0,0x1840,0x241f,0x21a0,0x0027,0x0489,0x468c,0x8816,0x9905,0x4037,0x10c9];
    const loads=[[16,0x8816],[82,0x8857],[140,0x8896],[202,0x88d6],[264,0x8916],[324,0x8956],[384,0x8996],[440,0x89d4]];
    const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
    for(const p of find(rom,0xffff,0x43fa,0xc0,size-35)){
        if(!producer.every((x,i)=>x===null?(h(p+2*i)&0xff00)===0x4b00:h(p+2*i)===x))continue;
        const bl=p+26,hi=h(bl),lo=h(bl+2),leaf=bl+4+((hi<<21)>>9)+2*(lo&2047);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800||!fit(leaf,502)||
            !head.every((x,i)=>h(leaf+2*i)===x)||!loads.every(([d,x])=>h(leaf+d)===x)||
            ![0xbcf0,0xbc01,0x4700].every((x,i)=>h(leaf+496+2*i)===x))continue;
        const lp=p+12,pool=((lp+4)&~3)+4*(h(lp)&255);
        if(!fit(pool,4)||pool<=bl+4)continue;
        const base=w(pool),off=base-ROM;
        if((off&3)||!fit(off,1024)||[[p,30],[leaf,502],[pool,4],
            ...banks.map(b=>[b.source-ROM,b.bytes])].some(([q,n])=>overlaps(q,n,off,1024)))continue;
        const colors=Array.from({length:32},(_,row)=>Array.from({length:16},(_,i)=>h(off+32*row+2*i)));
        if(colors.some(row=>row[0]!==0||row.some(c=>c>0x7fff))||new Set(colors.map(r=>r.join())).size<4)continue;
        const row=`((R[2]-${hex(base)})>>>5)`,stack="(R[13]&3)==0&&((R[13]>=0x02000000&&R[13]<=0x0203ffec)||(R[13]>=0x03000000&&R[13]<=0x03007fec))";
        const own=`Program.NO_CARTRIDGE&&R[14]==${hex((ROM+bl+4)|1)}&&${stack}&&g.rw(R[13]+8)>=0&&g.rw(R[13]+8)<16`+
            `&&g.rw(R[13]+12)<=1&&R[2]==${hex(base)}+32*(g.rw(R[13]+8)+(g.rw(R[13]+12)<0?0:16*g.rw(R[13]+12)))`;
        for(const [lane,[d,op]] of loads.entries()){
            const site=ROM+leaf+d,data=colors.map(r=>"\\u"+(r[lane]+256).toString(16).padStart(4,"0")).join(""),
                assignment=`R[${op&7}]="${data}".charAt(${row})-256;`,prior=result.sites.get(site);
            result.sites.set(site,prior?{guard:`(${own})||(${prior.guard})`,
                assignment:`if(${own}){${assignment}}else{${prior.assignment}}`}:{guard:own,assignment});
        }
        result.plans.push({kind:"tint-row-bgr555",source:base,caller:ROM+p,consumer:ROM+leaf,rows:32,colors:8});
        if(result.plans.length>=8)return;
    }
}
function partialBgr555(rom,banks){
    const sites=new Map(),armSites=new Map(),plans=[],result={sites,armSites,plans},size=rom.length;
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=0xc0&&p<=size-n,
        exact=(p,x)=>fit(p,2*x.length)&&x.every((v,j)=>v===ANY||v===LIT||h(p+2*j)===v),
        overlap=(a,n,b,m)=>a<b+m&&b<a+n;
    const entries=new Set();
    for(const bank of banks||[]){
        const at=bank.source-ROM;
        if(!fit(at,bank.bytes))continue;
        const regs=new Set(bank.instructions.filter(i=>!i.thumb&&i.width===4).map(i=>i.offset));
        for(const i of regs){
            if(i+ARM_COPY.length*4<=bank.bytes&&w(at+i)===ARM_COPY[0]&&
                ARM_COPY.every((x,j)=>regs.has(i+4*j)&&w(at+i+4*j)===x))entries.add(bank.dest+i);
        }
    }
    tintRows(rom,banks||[],result);
    if(!entries.size)return result;
    const call=p=>{
        if(!fit(p,4))return -1;
        const hi=h(p),lo=h(p+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return -1;
        return p+4+(((((hi&2047)<<11)|(lo&2047))<<10)>>9);
    };
    const ldr=(p,r)=>{
        if(!fit(p,2)||h(p)>>>8!==0x48+r)return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?{q,value:w(q)}:null;
    };
    function records(a,count){
        const o=a-ROM;
        if(!fit(o,32*count)||(o&1))return null;
        const out=[];
        for(let i=0;i<count;i++){
            const row=Array.from({length:16},(_,j)=>h(o+i*32+2*j));
            if(row.some((x,j)=>x>32767||j>=8&&x!==0)||new Set(row.slice(0,3)).size!==3||
                row.slice(0,3).every(x=>x===0))return null;
            out.push(row.slice(0,3));
        }
        return out;
    }
    const candidates=rom.matchHalfwords?rom.matchHalfwords(0xffff,0x4694,0xc2,size-1):
        (function*(){for(let p=0xc2;p+2<=size;p+=2)if(h(p)===0x4694)yield p;})();
    function append(map,pc,c){
        const prior=map.get(pc);
        if(!prior){map.set(pc,c);return;}
        map.set(pc,{guard:`(${prior.guard})||(${c.guard})`,assignment:`if(${prior.guard}){${prior.assignment}}else{${c.assignment}}`});
    }
    for(const pos of candidates){
        const p=pos-2,limit=p+2*OWNER.length;
        if(!exact(p,OWNER))continue;
        const refs=[[0,2],[4,6],[16,3],[20,3],[24,3],[26,7]].map(([off,reg])=>ldr(p+off,reg));
        if(refs.some(x=>!x||x.q<limit))continue;
        const [dest,end,pal,secondary,base,palEnd]=refs.map(x=>x.value),count=(end-base)/32;
        if(count!==7||(dest&1)||dest<0x20||dest>0x4000||pal<0x05000200||palEnd>0x05000400||
            (pal&31)||palEnd-pal!==96||overlap(base,224,secondary,32))continue;
        if([[base,224],[secondary,32]].some(([s,n])=>overlap(s-ROM,n,p,limit-p)||refs.some(x=>overlap(s-ROM,n,x.q,4))))continue;
        const first=records(base,7),second=records(secondary,1);
        if(!first||!second)continue;
        const leaf=call(p+42),v=call(p+58);
        // Count three takes the exact small backward halfword loop: the
        // large-copy path and all unrelated callers remain untranslated.
        if(!exact(leaf,SLICE)||!ldr(leaf+32,3)||call(leaf+34)<0||!fit(v,12)||(v&3)||
            w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004||!entries.has(w(v+8)))continue;
        const arm=w(v+8),lr1=(ROM+p+46)|1,lr2=(ROM+p+62)|1;
        const immutable=`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}`;
        const validStack=(d)=>`(R[13]&3)==0&&((R[13]>=0x02000000&&R[13]<=${hex(0x0203fffc-d)})||(R[13]>=0x03000000&&R[13]<=${hex(0x03007ffc-d)}))`;
        const owner=d=>{
            const o=`g.rw(R[13]+${d})`,hd=`g.rw(${o}-4)`,min=((dest+126+3)&~3)+8;
            const chunk=x=>`(${x}>=${min}&&${x}<=${min+1024}&&(${x}&3)==0)`;
            return `${validStack(d)}&&${o}>=0x02000008&&${o}<=0x02040000-${min+1028}&&(${o}&7)==0&&`+
                `(${chunk(hd)}||${hd}==-4&&${chunk(`g.rw(${o}-8)`)})&&R[9]>=${hex(pal)}&&R[9]<${hex(palEnd)}&&((R[9]-${hex(pal)})&31)==0&&`+
                `R[8]==${o}+${dest}+42*((R[9]-${hex(pal)})>>5)&&R[7]==${hex(palEnd)}&&R[10]==${hex(secondary)}`;
        };
        const narrow=(values,index)=>values.reduceRight((a,v,i)=>`(${index}==${i}?${v}:${a})`,"0");
        const row=`(R[1]-${hex(base)})`;
        append(sites,ROM+leaf+48,{
            guard:`${immutable}&&R[14]==${hex(lr1)}&&${owner(12)}&&g.rw(R[13]+4)==${hex(lr1)}&&R[4]==${hex(end)}&&R[5]==R[1]+32&&`+
                `${row}>=0&&${row}<224&&(${row}&31)==0&&R[0]==R[6]&&R[0]==R[8]+6*(${row}>>5)&&(R[2]==0||R[2]==2||R[2]==4)`,
            assignment:`R[3]=${narrow(first.flat(),`(3*(${row}>>5)+(R[2]>>1))`)};`,
        });
        const step=`(R[1]-${hex(secondary)})`;
        append(armSites,arm+4,{
            guard:`${immutable}&&R[14]==${hex(lr2)}&&g.cond(10)&&${owner(4)}&&R[5]==${hex(end)}&&R[6]==R[8]+42&&`+
                `(${step}==0||${step}==2||${step}==4)&&R[2]==4-${step}&&R[0]==R[9]+${step}`,
            assignment:`R[3]=${narrow(second[0],`(${step}>>1)`)};R[1]+=2;`,
        });
        plans.push({caller:ROM+p,thumb:ROM+leaf+48,arm:arm+4,primary:base,secondary,rows:7,bytesPerRow:6});
        if(plans.length===8)break;
    }
    // Two rows of BGR555 palettes, advanced in lock-step across both
    // PRAM banks. The owner's six exact call shapes decide which portion
    // of each row is copied. Only the resident ARM halfword load changes.
    const rotating=rom.matchHalfwords?rom.matchHalfwords(0xffff,0x465b,0xc2,size-1):
        (function*(){for(let p=0xc2;p+2<=size;p+=2)if(h(p)===0x465b)yield p;})();
    for(const p of rotating){
        if(!fit(p-8,170)||!exact(p-8,[0x2b01,0xd801,0x021b,0x469b,0x465b,0x005d,LIT,0x26a0,0x469a,0x2400,LIT,0x4455,0x04f6]))continue;
        const source=ldr(p+4,3),second=ldr(p+12,7);
        if(!source||!second||second.value!==0x05000200||(source.value&1))continue;
        const table=source.value-ROM;
        if(!fit(table,1024)||overlap(table,1024,p-8,170)||
           overlap(table,1024,source.q,4)||overlap(table,1024,second.q,4))continue;
        if(!exact(p+64,[0x3401,0x3620,0x3520,0x3720,0x2c07,0xdde4,0x2c09,0xddf7])||
           !exact(p+102,[0x2c10,0xd1eb]))continue;
        const calls=[
            [46,8,8,0x000,[0x2308,0x4699,0x0030,0x44a9,0x2208,0x4649,0x3008]],
            [60,8,8,0x200,[0x2382,0x009b,0x2208,0x4649,0x18f0]],
            [86,32,0,0x000,[0x2220,0x0029,0x0030]],
            [98,32,0,0x200,[0x2220,0x0029,0x0038]],
            [146,16,0,0x000,[0x2210,0x0029,0x0030]],
            [156,16,0,0x200,[0x2210,0x0029,0x0038]],
        ];
        const v=call(p+calls[0][0]);
        if(!fit(v,12)||(v&3)||w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004||
            !entries.has(w(v+8))||calls.some(([at,,, ,proof])=>!exact(p+at-2*proof.length,proof)||call(p+at)!==v))continue;
        let occupied=0,valid=true;
        for(let row=0;row<32;row++){
            const colors=Array.from({length:16},(_,i)=>h(table+32*row+2*i));
            if(colors[0]!==0||colors.some(x=>x>0x7fff)){valid=false;break;}
            if(new Set(colors).size>=3)occupied++;
        }
        if(!valid||occupied<16)continue;
        const bg="(R[6]-0x05000000)",guards=calls.map(([at,n,part,dst])=>{
            const delta=`(R[1]-R[5]-${part})`,lr=(ROM+p+at+4)|1,
                 allowed=n===32?`${bg}>=320`:`${bg}<256`;
            return `R[14]==${hex(lr)}&&${allowed}&&${delta}>=0&&${delta}<${n}&&(${delta}&1)==0&&`+
              `R[2]==${n-2}-${delta}&&R[0]==R[6]+${dst+part}+${delta}`;
        });
        // Other branches of the same owner use the same atlas but copy
        // a selected entire row to fixed PRAM destinations. Keep them
        // separate from the rolling R6/R7 progression.
        const fixedCalls=[
            [562,4,[-10,[0x0164,0x4454,0x0021,0x2220]],0x05000100],
            [572,4,[-6,[0x2220,0x0021]],0x05000300],
            [592,4,[-12,[0x445c,0x0064,0x4454,0x0021,0x2220]],0x05000100],
            [602,4,[-6,[0x0021,0x2220]],0x05000300],
            [758,5,[-16,[0x021b,0x0121,0x1859,0x0049,0x4451,0x000d,0x2220]],0x05000100],
            [768,5,[-6,[0x2220,0x0029]],0x05000300],
        ];
        // The emitted owner guards must agree with the actual local LDR,
        // arithmetic and relocated veneer. A ROM address alone isn't proof.
        const fixed=[];
        for(const [at,reg,[back,ops],dst] of fixedCalls){
            const site=p+at;
            if(!exact(site+back,ops)||ldr(site-2,0)?.value!==dst||call(site)!==v)continue;
            const origin=`(R[${reg}]-${hex(source.value)})`,delta=`(R[1]-R[${reg}])`;
            fixed.push(`(R[14]==${hex((ROM+site+4)|1)}&&${origin}>=0&&${origin}<=992&&(${origin}&31)==0&&`+
              `${delta}>=0&&${delta}<32&&(${delta}&1)==0&&R[2]==30-${delta}&&R[0]==${hex(dst)}+${delta})`);
        }
        const data=Array.from({length:1024},(_,i)=>"\\u01"+rom.readUInt8(table+i).toString(16).padStart(2,"0")).join("");
        append(armSites,w(v+8)+4,{
            guard:`Program.NO_CARTRIDGE&&g.cond(10)&&R[10]==${hex(source.value)}&&`+
              `(((R[11]==0||R[11]==256)&&${bg}>=0&&${bg}<512&&(${bg}&31)==0&&R[7]==R[6]+512&&`+
              `R[5]==${hex(source.value)}+2*R[11]+${bg}&&(${guards.map(x=>`(${x})`).join("||")}))${fixed.length?"||"+fixed.join("||"):""})`,
            assignment:`String _bgr="${data}";int _pi=R[1]-${hex(source.value)};`+
                `R[3]=(_bgr.charAt(_pi)&255)|((_bgr.charAt(_pi+1)&255)<<8);R[1]+=2;`,
        });
        plans.push({caller:ROM+p,arm:w(v+8)+4,source:source.value,rows:32,width:16,calls:calls.length+fixed.length});
        if(plans.length>=10)break;
    }
    // Paired five-color ranges, selected by the same live settings byte.
    // Preserve the literal AND semantics, including offsets 4 and 16, not
    // only the two values observed for boolean settings.
    const paired=rom.matchHalfwords?rom.matchHalfwords(0xffff,0x2734,0xc0,size-1):
        (function*(){for(let p=0xc0;p+2<=size;p+=2)if(h(p)===0x2734)yield p;})();
    for(const p of paired){
        if(!fit(p-84,166)||!exact(p,[0x2734,0x2614,0x682b,0x5dd9,0x4249,LIT,0x4031,0x310a,0x1861,0x220a]))continue;
        const declared=ldr(p-84,5),base=ldr(p+10,4);
        if(!declared||!base||(base.value&1)||!fit(base.value-ROM,40)||
            !(declared.value>=0x02000000&&declared.value<=0x0203fffc||declared.value>=0x03000000&&declared.value<=0x03007ffc)||
            (declared.value&3)||overlap(base.value-ROM,40,p-84,166)||
            overlap(base.value-ROM,40,declared.q,4)||overlap(base.value-ROM,40,base.q,4))continue;
        const cases=[
            [22,10,0x050001e0,[0x220a]],
            [42,10,0x050003e0,[0x682b,0x5dd9,0x4249,0x4031,0x310a,0x1861,0x220a]],
            [60,0,0x050001c0,[0x682b,0x5dd9,0x4249,0x4031,0x1861,0x220a]],
            [78,0,0x050003c0,[0x682b,0x5ddb,0x425b,0x401e,0x19a1,0x220a]],
        ];
        const v=call(p+22);
        if(!fit(v,12)||(v&3)||w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004||!entries.has(w(v+8))||
           cases.some(([at,,dst,ops])=>!exact(p+at-2-2*ops.length,ops)||ldr(p+at-2,0)?.value!==dst||call(p+at)!==v))continue;
        const at=base.value-ROM,colors=Array.from({length:20},(_,i)=>h(at+2*i));
        if(colors.some(x=>x>0x7fff)||new Set(colors).size<4||
           [0,5,10,15].some(i=>colors[i]!==0||colors[i+1]!==0))continue;
        const slot=`g.rw(R[5])`,field=`((-g.rb(${slot}+52))&20)`,guards=cases.map(([at,part,dst])=>{
            const delta=`(R[0]-${hex(dst)})`,lr=(ROM+p+at+4)|1;
            return `R[14]==${hex(lr)}&&${delta}>=0&&${delta}<10&&(${delta}&1)==0&&`+
              `R[2]==8-${delta}&&R[1]==R[4]+${part}+${field}+${delta}`;
        });
        const data=colors.map(x=>`\\u01${(x&255).toString(16).padStart(2,"0")}\\u01${(x>>>8).toString(16).padStart(2,"0")}`).join("");
        append(armSites,w(v+8)+4,{
            guard:`Program.NO_CARTRIDGE&&g.cond(10)&&R[4]==${hex(base.value)}&&R[5]==${hex(declared.value)}&&`+
              `((${slot}>=0x02000000&&${slot}<=0x0203ffcb)||(${slot}>=0x03000000&&${slot}<=0x03007fcb))&&`+
              `(${guards.map(x=>`(${x})`).join("||")})`,
            assignment:`String _bpc="${data}";int _pc=R[1]-${hex(base.value)};`+
                `R[3]=(_bpc.charAt(_pc)&255)|((_bpc.charAt(_pc+1)&255)<<8);R[1]+=2;`,
        });
        plans.push({caller:ROM+p,arm:w(v+8)+4,source:base.value,rows:4,width:5,calls:4});
        if(plans.length>=12)break;
    }
    // A constant-linked constructor copies consecutive 32-byte slots
    // inside one BG or OBJ bank. Leave every original write, flag and
    // loop effect in ARM; lift only the immutable guarded halfword read.
    const fullCandidates=rom.matchHalfwords?rom.matchHalfwords(0xff1f,0x2200,0xc0,size-1):
        (function*(){for(let p=0xc0;p+2<=size;p+=2)if((h(p)&0xff1f)===0x2200)yield p;})();
    for(const p of fullCandidates){
        if(!fit(p,10))continue;
        const bytes=h(p)&255;
        if(bytes<32||bytes>128)continue;
        const s=ldr(p+2,1),d=ldr(p+4,0),v=call(p+6);
        if(!s||!d||!fit(v,12)||(v&3)||w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004||!entries.has(w(v+8)))continue;
        const src=s.value-ROM,dst=d.value,arm=w(v+8),bankEnd=dst<0x05000200?0x05000200:0x05000400;
        if(!fit(src,bytes)||(src&1)||dst<0x05000000||dst+bytes>bankEnd||(dst&31)||
           [p,v,s.q,d.q].some((q,i)=>overlap(src,bytes,q,[10,12,4,4][i]))||
           bytes>32&&(banks||[]).some(b=>overlap(src,bytes,b.source-ROM,b.bytes)))continue;
        const colors=Array.from({length:bytes/2},(_,i)=>h(src+2*i));
        if(colors.some(x=>x&0x8000)||new Set(colors).size<4)continue;
        const off=`(R[1]-${hex(s.value)})`,link=(ROM+p+10)|1;
        let read;
        if(bytes===32){
            const select=colors.reduceRight((rest,n,i)=>`(${off}==${2*i}?${n}:${rest})`,"0");
            read=`R[3]=${select};`;
        }else{
            // Byte planes encoded above ASCII preserve zero and avoid
            // Java lexical escapes/newlines while keeping expression depth
            // constant for a full 128-byte transfer.
            const data=colors.map(x=>"\\u01"+(x&255).toString(16).padStart(2,"0")+
                "\\u01"+(x>>>8).toString(16).padStart(2,"0")).join("");
            read=`String _bpm="${data}";int _bpo=${off};R[3]=(_bpm.charAt(_bpo)&255)|((_bpm.charAt(_bpo+1)&255)<<8);`;
        }
        append(armSites,arm+4,{
            guard:`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}&&R[14]==${hex(link)}&&g.cond(10)&&`+
                `${off}>=0&&${off}<${bytes}&&(${off}&1)==0&&R[0]==${hex(dst)}+${off}&&R[2]==${bytes-2}-${off}`,
            assignment:read+"R[1]+=2;",
        });
        plans.push({caller:ROM+p,arm:arm+4,source:s.value,destination:dst,rows:bytes/32,bytesPerRow:32});
        if(plans.length>=24)break;
    }
    // A scene chooses between a static 160-line default and a separate
    // calculated gradient. Recognize the default only with a VCOUNT-to-PRAM
    // consumer of the same IWRAM buffer. Keep all ARM loop/store/writeback
    // effects: materialize just each proved halfword at the original load.
    const scanShape=[LIT,0x881a,0x2a9f,0xd806,0x881a,LIT,0x0052,0x5ad2,0x23a0,0x04db,0x801a,0x4770];
    const find=(op,start)=>rom.matchHalfwords?rom.matchHalfwords(0xffff,op,start,size-1):
        (function*(){for(let at=start;at+2<=size;at+=2)if(h(at)===op)yield at;})();
    const iwram=(a,n)=>(a&3)===0&&a>=0x03000000&&a<=0x03008000-n;
    const consumers=new Map();
    for(const x of find(0x2a9f,0xc4)){
        const p=x-4;
        if(!exact(p,scanShape))continue;
        const vcount=ldr(p,3),buffer=ldr(p+10,3);
        if(vcount?.value!==0x04000006||!buffer||!iwram(buffer.value,320)||
           vcount.q<p+24||buffer.q<p+24)continue;
        const d=buffer.value;
        consumers.set(d,consumers.has(d)?null:{p,vcount,buffer});
        if(consumers.size>=64)break;
    }
    if(consumers.size)for(const p of find(0x22a0,0xcc)){
        if(!exact(p-12,[LIT,0x681a,0x23e8,0x58d0,0x2800,0xd118,0x22a0,LIT,LIT,0x0052,ANY,ANY,0x2184]))continue;
        const slot=ldr(p-12,3),s=ldr(p+2,1),d=ldr(p+4,0),v=call(p+8),alternative=p+50;
        if(!slot||!iwram(slot.value,4)||!s||!d||!fit(v,12)||(v&3)||
           w(v)!==0xe7fd4778||w(v+4)!==0xe51ff004||!entries.has(w(v+8)))continue;
        const dest=d.value,consumer=consumers.get(dest),src=s.value-ROM,arm=w(v+8),dynamic=call(alternative);
        if(!consumer||(src&1)||!fit(src,320)||!fit(alternative+4,2)||!fit(dynamic,2)||
           [slot,s,d].some(x=>x.q<alternative+6)||h(alternative+4)!==0xe7e9)continue;
        const spans=[[p-12,26],[alternative,6],[dynamic,2],[v,12],[consumer.p,24],
                     ...[slot,s,d,consumer.vcount,consumer.buffer].map(x=>[x.q,4])];
        if(spans.some(([at,n])=>overlap(src,320,at,n))||(slot.value>=dest&&slot.value<dest+320)||
           (banks||[]).some(bank=>overlap(src,320,bank.source-ROM,bank.bytes)))continue;
        const colors=Array.from({length:160},(_,i)=>h(src+2*i));
        if(colors.some(c=>c>0x7fff)||new Set(colors).size<2)continue;
        // Offset each typed color into a safe UTF-16 range (no Java string
        // delimiters/line terminators, not a general ROM byte resolver).
        const samples=colors.map(c=>"\\u"+(c+256).toString(16).padStart(4,"0")).join("");
        const delta=`(R[1]-${hex(s.value)})`,lr=(ROM+p+12)|1;
        append(armSites,arm+4,{
            guard:`Program.NO_CARTRIDGE&&Program.ROM_LENGTH==${size}&&g.cond(10)&&R[14]==${hex(lr)}&&`+
                `${delta}>=0&&${delta}<320&&(${delta}&1)==0&&R[0]==${hex(dest)}+${delta}&&R[2]==318-${delta}`,
            assignment:`String _scanBgr="${samples}";R[3]=_scanBgr.charAt(${delta}>>1)-256;R[1]+=2;`,
        });
        plans.push({kind:"scanline-bgr555",caller:ROM+p,arm:arm+4,source:s.value,destination:dest,
                    consumer:ROM+consumer.p,samples:160});
        if(plans.length>=28)break;
    }
    return result;
}
module.exports={partialBgr555};
