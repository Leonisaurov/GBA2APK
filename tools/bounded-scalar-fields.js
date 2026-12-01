"use strict";

// A small forward proof, reset at every basic block. A candidate must keep
// the provenance of an explicitly loaded literal pointer; an arbitrary
// register or a computed code address does not make ROM data readable.
module.exports=function boundedScalarFields(rom){
    const ROM=0x08000000,fit=(off,n)=>off>=0xc0&&off+n<=rom.length;
    const u32=n=>n>>>0;
    const make=(value,pointer=false,depth=0)=>({value:u32(value),pointer,depth});
    const hex=v=>"0x"+u32(v).toString(16)+"u";
    const rotated=op=>{const b=op&255,s=(op>>>8&15)*2;return u32((b>>>s)|(b<<(32-s)));};
    return function block(){
        const facts=Array(15).fill(null),scratch=new Map();
        const invalidate=()=>{facts.fill(null);scratch.clear();};
        const set=(rd,val)=>{if(rd<15)facts[rd]=val;else invalidate();};
        const copy=(rd,rs,delta=0)=>{
            const f=facts[rs];
            set(rd,f&&f.depth<8&&Math.abs(delta)<=255?make(f.value+delta,f.pointer,f.depth+1):null);
        };
        const offsetBy=(rd,rs,ri,subtract)=>{
            const v=facts[ri];
            if(v&&!v.pointer)copy(rd,rs,subtract?-v.value:v.value);
            else if(!subtract&&facts[rs]&&!facts[rs].pointer)copy(rd,ri,facts[rs].value);
            else set(rd,null);
        };
        const literal=(rd,off)=>{
            if((off&3)||!fit(off,4)){set(rd,null);return;}
            const value=rom.readUInt32LE(off);
            set(rd,make(value,fit(value-ROM,1)));
        };
        const field=(off,rd,rn,delta,width,signed=false,idx=null)=>{
            const owner=facts[rn], index=idx===null?null:facts[idx];
            const d=idx===null?delta:index?.value;
            // Do not carry arbitrary field bytes forward as pointers.
            set(rd,null);
            if(!owner?.pointer||d===undefined||Math.abs(d)>255)return null;
            const at=u32(owner.value+d)-ROM;
            if(!fit(at,width)||(at&(width-1))||at<off+4&&at+width>off)return null;
            const v=width===1?(signed?rom.readInt8(at):rom.readUInt8(at)):
                width===2?(signed?rom.readInt16LE(at):rom.readUInt16LE(at)):rom.readUInt32LE(at);
            if(width===4&&v>0xffff)return null; // no code/asset pointers or byte blobs
            const guard=`R[${rn}]==${hex(owner.value)}`+(idx===null?"":`&&R[${idx}]==${hex(d)}`);
            return {guard,assignment:`R[${rd}]=${hex(v)};`,address:ROM+at,width};
        };
        function thumb(off,op){
            const family=op&0xf800,rd=op&7,rn=op>>>3&7;
            if(family===0x4800){literal(op>>>8&7,((off+4)&~3)+4*(op&255));return null;}
            if((op&0xffc0)===0){copy(rd,rn);return null;} // LSL #0 / MOVS
            if((op&0xff00)===0x4600){
                const dest=rd|(op>>>4&8);
                if(dest>=13)invalidate();else copy(dest,op>>>3&15);
                return null;
            }
            if((op&0xfc00)===0x1800){offsetBy(rd,rn,op>>>6&7,!!(op&0x200));return null;}
            if((op&0xf000)===0x9000){
                const r=op>>>8&7,slot=(op&255)*4;
                if(op&0x800)set(r,scratch.get(slot)??null);
                else scratch.set(slot,facts[r]);
                return null;
            }
            if(family===0x2000){set(op>>>8&7,make(op&255));return null;}
            if(family===0x3000||family===0x3800){const r=op>>>8&7;copy(r,r,(family===0x3800?-1:1)*(op&255));return null;}
            if((op&0xfc00)===0x1c00){copy(rd,rn,((op&0x200)?-1:1)*(op>>>6&7));return null;}
            const width=family===0x7800?1:family===0x8800?2:family===0x6800?4:0;
            if(width)return field(off,rd,rn,(op>>>6&31)*width,width);
            if((op&0xf000)===0x5000){
                const k=op>>>9&7, w=[0,0,0,1,4,2,1,2][k];
                if(w)return field(off,rd,rn,0,w,k===3||k===7,op>>>6&7);
            }
            invalidate();return null;
        }
        function arm(off,op){
            const rd=op>>>12&15,rn=op>>>16&15;
            if((op>>>28)!==14||rd===15){invalidate();return null;}
            if((op&0x0f7f0000)===0x051f0000){literal(rd,off+8+((op&0x800000)?1:-1)*(op&4095));return null;}
            if((op&0x0fef0ff0)===0x01a00000){if(rd===13)invalidate();else copy(rd,op&15);return null;}
            if((op&0x0fef0000)===0x03a00000){set(rd,make(rotated(op)));return null;}
            const math=op&0x0fe00000;
            if(math===0x02800000||math===0x02400000){copy(rd,rn,(math===0x02400000?-1:1)*rotated(op));return null;}
            if(rn<15&&(op&0x0f300000)===0x05100000)
                return field(off,rd,rn,((op&0x800000)?1:-1)*(op&4095),op&0x400000?1:4);
            if(rn<15&&(op&0x0f700090)===0x01500090&&(op&0x60))
                return field(off,rd,rn,((op&0x800000)?1:-1)*((op>>>4&0xf0)|(op&15)),(op&0x60)===0x40?1:2,!!(op&0x40));
            invalidate();return null;
        }
        return {thumb,arm};
    };
};
