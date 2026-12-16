"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const qualified = "com.gba2apk.game";
const hex = n => "0x" + (n >>> 0).toString(16);

// These are SDK strings, not hardware probes. Preserve legacy precedence
// even when different marker families coexist; the audit labels that ambiguity.
const SAVE_MARKERS=[["FLASH1M_V",2],["FLASH512_V",1],["FLASH_V",1],["EEPROM_V",3],["SRAM_V",0]];
function saveKind(rom){
  for(const [marker,kind] of SAVE_MARKERS)if(kind!==0&&rom.indexOf(marker)>=0)return kind;
  return 0;
}
function saveMedia(rom,detached,sram32=false){
  const markers=[];
  for(const [marker,kind] of SAVE_MARKERS){
    const offset=rom.indexOf(marker);
    if(offset>=0)markers.push({marker,kind,offset});
  }
  const kinds=new Set(markers.map(row=>row.kind));
  return {scope:"ASCII SDK markers only; no save-protocol, capacity handshake or physical chip verified",
    detachedSaveKind:detached?(sram32?4:(markers[0]?.kind??0)):null,markers,
    ...(detached&&sram32?{explicitSramBytes:32768}:{}),
    status:kinds.size>1?"conflicting-markers":kinds.size?"marker-only":"no-marker"};
}

// Lower the existing frontend's restricted operation strings, not arbitrary C.
// Any unknown operation is rejected instead of running a decoder on Android.
const scalarCpuReadKinds={rb:0,rh:1,rw:2,ldrh:3,ldrsh:4};
function lower(line, key, strictSite=null) {
  if (/^\s*\/\*/.test(line)) {
    if (line.includes("(dato)")) return "if(g.endBlock()) {g.unsupported(\"instruction\");return;}";
    return "";
  }
  if (/\/\* TODO:/.test(line))
    return "if(g.endBlock()) {g.unsupported(\"banked block transfer\");return;}";
  line = line.replace(/gba_dp(_exc)?\(0x([0-9a-f]+)(?:,\s*&CPSR)?\)/gi,
    (_, exc, h) => {
      const w = parseInt(h, 16), op = (w >>> 21) & 15, rn = (w >>> 16) & 15, rd = (w >>> 12) & 15;
      const imm = !!(w & 0x02000000), set = !!(w & 0x00100000);
      const regAmount = !!(w & 0x10) && !imm, rm = w & 15;
      const operand = imm ? `g.imm(${w&255},${((w>>>8)&15)*2})`
        : `g.shift(${rm},${(w>>>5)&3},${regAmount ? "R[" + ((w>>>8)&15) + "] & 255" : (w>>>7)&31},${regAmount})`;
      return `g.alu(${op},${rn},${rd},${operand},${set},${!!exc},${regAmount})`;
    })
    .replace(/\(uint64_t\)R\[(\d+)\]/g, "Integer.toUnsignedLong(R[$1])")
    .replace(/(Integer\.toUnsignedLong\(R\[\d+\]\)\s*\*)\s*R\[(\d+)\]/g, "$1 Integer.toUnsignedLong(R[$2])")
    .replace(/(<<32\)\|)R\[(\d+)\]/g, "$1Integer.toUnsignedLong(R[$2])")
    .replace(/\b(?:uint64_t|int64_t)\b/g, "long")
    .replace(/\(uint32_t\)/g, "(int)").replace(/\(int32_t\)/g, "(int)")
    .replace(/\((?:u?int8_t)\)/g, "(byte)").replace(/\((?:u?int16_t)\)/g, "(short)")
    .replace(/\buint32_t\b/g, "int")
    .replace(/\b(0x[0-9a-f]+|[0-9]+)u\b/gi, (_, n) => /^0x/i.test(n) ? n : hex(Number(n)))
    .replace(/,\s*&CPSR\b/g, "")
    .replace(/gba_cond\((0x[0-9a-f]+),\s*CPSR\)/gi, "gba_cond($1)")
    .replace(/\bCPSR\b/g, "g.CPSR")
    .replace(/\(\(R\[(\d+)\]\s*&\s*0x1\)\s*\?/g, "((R[$1] & 1) != 0 ?")
    .replace(/\((_(?:t|bx)\d*)\s*\?/g, "($1 != 0 ?")
    .replace(/if\s*\((\d+\s*&\s*\(1<<_i\))\)/g, "if (($1) != 0)")
    .replace(/\bgba_([a-z0-9_]+)\(/g, (m, name) => {
      const supported = /^(cond|jblock|[rw][bhw]|ldrs?h|shift_off|set_nz(?:64)?|cmpv|clz|mrs|msr|exception_return|swi)$/;
      if (!supported.test(name)) throw Error(`Java lowering: ${hex(key)}: ${m}`);
      if(strictSite!==null&&Object.hasOwn(scalarCpuReadKinds,name))
        return `g.strictCpuRead(${scalarCpuReadKinds[name]},${hex(strictSite)},`;
      if(strictSite!==null&&name==="jblock")return `g.strictCpuBlock(${hex(strictSite)},`;
      return "g." + name + "(";
    })
    .replace(/\breturn;/g, "if(g.endBlock())return;");
  if (/\b(?:uint\w*_t|int\d+_t|goto)\b/.test(line)) throw Error("Unsupported operation: " + line);
  return line;
}

// Initial restartable subset. All instructions in a block must qualify;
// never run a translated prefix and then fall back to its legacy dispatch.
function checkpointParts(block,rom){
  const thumb=(block.key&1)!==0,width=thumb?2:4,parts=[];
  let current=null;
  if(block.aliasOf!==undefined)return null;
  for(const line of block.lines){
    const m=/^\s*\/\* (0x[0-9a-f]+):/i.exec(line);
    if(m){
      const pc=Number(m[1]);
      if(pc!==(block.key&~1)+parts.length*width)return null;
      current={pc,body:[]};parts.push(current);
    }else if(line.trim()){
      if(!current)return null; // typed prelude / provenance guard
      current.body.push(lower(line,block.key).trim());
    }
  }
  if(!parts.length||parts.length>16)return null; // bound the opt-in emitted expansion
  for(let i=0;i<parts.length;i++){
    const p=parts[i],off=p.pc-0x08000000,tail=i===parts.length-1;
    if(off<0||off+width>rom.length)return null;
    const w=thumb?rom.readUInt16LE(off):rom.readUInt32LE(off);
    const body=p.body.slice();
    if(!thumb&&body.shift()!==`R[15] = ${hex(p.pc+8)};`)return null;
    const isStore=thumb?(w&0xf800)===0x6000:
      ((w&0xfff00000)>>>0)===0xe5800000&&((w>>>16)&15)<13&&((w>>>12)&15)<13;
    const wordBase=thumb?(w>>>3)&7:(w>>>16)&15,wordRd=thumb?w&7:(w>>>12)&15;
    const wordDisp=thumb?((w>>>6)&31)*4:w&4095;
    // Compare with the exact ARM/Thumb lowering; Game.ww owns alignment.
    const wordBody=thumb?`g.ww((R[${wordBase}] + ${wordDisp}), R[${wordRd}]);`:
      `{ int _b${wordBase}=R[${wordBase}]; g.ww((_b${wordBase} + ${wordDisp}), R[${wordRd}]); }`;
    const isAddSub=thumb?(w&0xf000)===0x3000:
      ((w&0xffb00000)>>>0)===0xe2800000&&((w>>>16)&15)<13&&((w>>>12)&15)<13;
    const isHalf=thumb?(w&0xf800)===0x8800:
      ((w&0xfff000f0)>>>0)===0xe1d000b0&&((w>>>16)&15)<13&&((w>>>12)&15)<13;
    const halfBase=thumb?(w>>>3)&7:(w>>>16)&15, halfRd=thumb?w&7:(w>>>12)&15;
    const halfOffset=thumb?((w>>>6)&31)*2:((w>>>8)&15)*16+(w&15);
    const halfBody=thumb?`R[${halfRd}] = g.ldrh((R[${halfBase}] + ${halfOffset}));`:
      `{ int _b${halfBase}=R[${halfBase}]; R[${halfRd}] = (int)g.ldrh((_b${halfBase} + ${halfOffset})); }`;
    const isBx=!thumb&&((w&0xfffffff0)>>>0)===0xe12fff10&&(w&15)<13;
    const isJump=thumb&&(w&0xf800)===0xe000;
    if((isHalf&&body[0]===halfBody)||isStore&&body[0]===wordBody||
       isAddSub&&/^g\.alu\((?:2|4),\d+,\d+,g\.imm\(\d+,\d+\),(?:true|false),false,false\);$/.test(body[0]||"")){
      body.shift();
      if(!tail&&body.length)return null;
      if(tail&&(body.length!==2||!isPcSet(body[0],p.pc+width)||body[1]!=="if(g.endBlock())return;"))return null;
      p.flow=tail?"dispatch":"next";
      if(isHalf)p.preflight=`g.requireCheckpointReadHalf(g.R[${halfBase}]+${halfOffset});`;
      if(isStore)p.preflight=`g.requireCheckpointWord(g.R[${wordBase}]+${wordDisp});`;

    }else if(tail&&isBx&&body.length===1&&
      body[0]===`{ g.CPSR = (g.CPSR & ~CPSR_T) | ((R[${w&15}] & 1) != 0 ? CPSR_T : 0x0); R[15] = R[${w&15}] & ((g.CPSR & CPSR_T) != 0 ? ~0x1 : ~0x3); if(g.endBlock())return; }`){
      p.flow="dispatch";
    }else if(tail&&isJump&&body.length===1){
      const target=p.pc+4+((w<<21)>>20);
      const match=/^R\[15\] = (0x[0-9a-f]+); if\(g\.endBlock\(\)\)return;$/.exec(body[0]);
      if(!match||Number(match[1])!==target)return null;
      p.flow="dispatch";
    }else return null;
    p.cost=1; // synthetic atomic window, not ARM bus-cycle estimation
    p.width=width;
  }
  return parts;
}
function isPcSet(line,pc){
  const m=/^R\[15\] = (0x[0-9a-f]+);$/.exec(line);
  return !!m&&Number(m[1])===pc;
}

// Optional additional hardware-observation boundaries around already
// emitted, straight-line scalar effects. No runtime opcode decoding.
function irqScalarCuts(blocks,rom){
  const keys=new Set(blocks.map(b=>b.key)),result=[];
  for(const b of blocks){
    const thumb=!!(b.key&1),width=thumb?2:4,base=b.key&~1;
    const parts=[];
    let current=null,valid=b.aliasOf===undefined&&base>=0x08000000;
    if(valid)for(const line of b.lines){
      const m=/^\s*\/\* (0x[0-9a-f]+):/i.exec(line);
      if(m){
        const pc=Number(m[1]);
        if(pc!==base+width*parts.length){valid=false;break;}
        current={pc,lines:[line]};parts.push(current);
      }else if(current)current.lines.push(line);
      else if(line.trim()){valid=false;break;}
    }
    if(!valid||parts.length<=4||parts.some(p=>p.pc-0x08000000+width>rom.length||
      p.lines.some(l=>/Native|requireStartupCode|requireTypedCrtCode/.test(l)))){
      result.push(b);continue;
    }
    const safe=p=>{
      const off=p.pc-0x08000000,w=thumb?rom.readUInt16LE(off):rom.readUInt32LE(off);
      const scalar=thumb?
        (w&0xf800)===0x4800||(w&0xf800)===0x6000||(w&0xe000)===0x2000||w===0x46c0:
        w>>>28===14&&((w&0x0f7f0000)===0x051f0000&&(w>>>12&15)<13||
          (w&0x0ff00000)===0x05800000&&(w>>>16&15)<13&&(w>>>12&15)<13||
          (w&0x0e000000)===0x02000000&&[2,4,13].includes(w>>>21&15)&&(w>>>12&15)<13||
          w===0xe1a00000);
      if(!scalar)return false;
      const body=p.lines.slice(1).map(l=>lower(l,b.key).trim()).filter(Boolean);
      if(!thumb&&body.shift()!==`R[15] = ${hex(p.pc+8)};`)return false;
      if(!thumb&&w===0xe1a00000)return body.length===1&&
        body[0]==="g.alu(13,0,0,g.shift(0,0,0,false),false,false,false);";
      return body.length===1&&
        /^R\[(?:[0-9]|1[0-2])\] = (?:0x[0-9a-f]+|R\[0\]|R\[8\]);$|^g\.alu\((?:2|4|13),\d+,\d+,g\.imm\(\d+,\d+\),(?:true|false),false,false\);$|^\{ int _b\d+=R\[\d+\]; g\.ww\(\(_b\d+ \+ \d+\), R\[\d+\]\); \}$|^g\.ww\(\(\(R\[\d+\] \+ \d+\) & ~0x3\), R\[\d+\]\);$/.test(body[0]);
    };
    const body=parts.slice(0,-1);
    const tail=parts[parts.length-1],off=tail.pc-0x08000000;
    const op=thumb?rom.readUInt16LE(off):rom.readUInt32LE(off);
    const tailLines=tail.lines.slice(1).map(l=>lower(l,b.key).trim()).filter(Boolean);
    if(!thumb&&tailLines.shift()!==`R[15] = ${hex(tail.pc+8)};`){
      result.push(b);continue;
    }
    // Only stand-alone scalar effects followed by a bare branch/BX. In
    // particular do not add dispatch keys into a proof that spans the cut.
    const terminal=tailLines.length===1&&(thumb?
      ((op&0xf800)===0xe000&&/^R\[15\] = 0x[0-9a-f]+; if\(g\.endBlock\(\)\)return;$/.test(tailLines[0])||
      (op&0xff87)===0x4700&&/^\{ int _bx\d+=R\[\d+\] & 0x1; g\.CPSR = .+; R\[15\] = R\[\d+\] & ~0x1; if\(g\.endBlock\(\)\)return; \}$/.test(tailLines[0])) :
      (op>>>24)===0xea&&/^R\[15\] = 0x[0-9a-f]+; if\(g\.endBlock\(\)\)return;$/.test(tailLines[0]));
    if(!terminal||!body.every(safe)){result.push(b);continue;}
    const boundary=[0];
    for(let i=4;i<parts.length;i+=4)boundary.push(i);
    if(boundary.slice(1).some(i=>keys.has(parts[i].pc|Number(thumb)))){
      result.push(b);continue;
    }
    boundary.push(parts.length);
    for(let j=1;j<boundary.length;j++){
      const from=boundary[j-1],to=boundary[j],key=parts[from].pc|Number(thumb);
      keys.add(key);
      const lines=parts.slice(from,to).flatMap(p=>p.lines);
      if(to<parts.length)lines.push(`R[15] = ${hex(parts[to].pc)};`);
      result.push({...b,key,lines});
    }
  }
  return result;
}

// Opt-in retirement around a proven timer MMIO access in a plain Thumb
// block. Literal provenance just chooses a boundary: the original guest
// load/store and its registers still run, including on an interrupt return.
function irqTimerMmioCuts(blocks,rom,mixedTimerPrefix=false){
  const keys=new Set(blocks.map(b=>b.key)),out=[],ROM=0x08000000;
  for(const b of blocks){
    const pc=b.key&~1,parts=[];
    let current=null,ok=b.aliasOf===undefined&&(b.key&1)!==0&&pc>=ROM;
    if(ok)for(const line of b.lines){
      const m=/^\s*\/\* (0x[0-9a-f]+):/i.exec(line);
      if(m){
        const at=Number(m[1]);
        if(at!==pc+parts.length*2||at+2-ROM>rom.length){ok=false;break;}
        current={at,lines:[line]};parts.push(current);
      }else if(current)current.lines.push(line);
      else if(line.trim()){ok=false;break;}
    }
    // Reject auxiliary effects, handwritten wrappers, and unknown fallthroughs.
    if(!ok||parts.length<3||parts.length>32){out.push(b);continue;}
    const get=p=>rom.readUInt16LE(p.at-ROM);
    const body=p=>p.lines.slice(1).map(l=>lower(l,b.key).trim()).filter(Boolean);
    const tail=parts[parts.length-1],tailOp=get(tail),terminal=body(tail);
    const branch=/^R\[15\] = (0x[0-9a-f]+); if\(g\.endBlock\(\)\)return;$/.exec(terminal[0]||"");
    if(terminal.length!==1||!((tailOp&0xf800)===0xe000&&branch&&
      Number(branch[1])===tail.at+4+((tailOp<<21)>>20)||
      (tailOp&0xff87)===0x4700&&/^\{ int _bx\d+=R\[\d+\] & 0x1; g\.CPSR = .+; R\[15\] = R\[\d+\] & ~0x1; if\(g\.endBlock\(\)\)return; \}$/.test(terminal[0]))){
      out.push(b);continue;
    }
    const literal=new Array(8).fill(null),bounds=new Set([0,parts.length]);
    // Only the tested six-instruction prefix, with both stores left in
    // the public block. No inference from literal state across the seam.
    const prefixOps=[0x4800,0x2000,0x8000,0x4800,0x2000,0x6000];
    const prefixStoreAt=(i,address,width)=>{
      const load=parts[i],ld=get(load),mov=get(parts[i+1]),st=get(parts[i+2]);
      const rd=(ld>>>8)&7,disp=((st>>>6)&31)*width;
      const off=(((load.at+4)&~3)+(ld&255)*4)-ROM;
      return off>=0&&off+4<=rom.length&&rd===((st>>>3)&7)&&rd!==((mov>>>8)&7)&&
        rom.readUInt32LE(off)+disp===address;
    };
    const prefix=mixedTimerPrefix&&parts.length>=10&&prefixOps.every((op,i)=>
      (get(parts[i])&0xf800)===op)&&(get(parts[6])&0xf800)===0x4800&&
      prefixStoreAt(0,0x04000080,2)&&prefixStoreAt(3,0x040000d4,4);
    for(let j=0;ok&&j<parts.length-1;j++){
      if(prefix&&j===6)literal.fill(null);
      const p=parts[j],op=get(p),code=body(p),v=code[0];
      if(code.length!==1){ok=false;break;}
      if((op&0xf800)===0x4800){
        const rd=(op>>>8)&7,at=(((p.at+4)&~3)+(op&255)*4)-ROM;
        if(at<0||at+4>rom.length||at<pc-ROM+parts.length*2&&at+4>pc-ROM){ok=false;break;}
        const n=rom.readUInt32LE(at);
        if(v!==`R[${rd}] = ${hex(n)};`||
            (prefix&&j===6&&n!==0x04000100)){ok=false;break;}
        literal[rd]=n;
      }else if((op&0xe000)===0x2000){
        // Exact MOV/CMP/ADD/SUB immediate. Do not transport pointer
        // provenance through any register mutation, even a known constant.
        const type=(op>>>11)&3,rd=(op>>>8)&7,n=op&255,
              operation=[13,10,4,2][type];
        if(v!==`g.alu(${operation},${rd},${rd},g.imm(${n},0),true,false,false);`){
          ok=false;break;
        }
        if(type!==1)literal[rd]=null;
      }else if((op&0xf800)===0x6000||(op&0xf000)===0x8000){
        const half=(op&0xf000)===0x8000,read=half&&(op&0x800)!==0,
              rb=(op>>>3)&7,rd=op&7,width=half?2:4,disp=((op>>>6)&31)*width;
        const base=literal[rb],ea=base===null?null:base+disp;
        const prefixStore=prefix&&((j===2&&half&&!read&&ea===0x04000080)||
                                   (j===5&&!half&&ea===0x040000d4));
        if((prefix&&j<6&&!prefixStore)||(!prefixStore&&
            (ea===null||ea<0x04000100||ea+width>0x04000110||(ea&(width-1))!==0||
             (read&&ea!==0x04000100)))){ok=false;break;}
        const expression=read?`R[${rd}] = g.ldrh((R[${rb}] + ${disp}));`:
            half?`g.wh((R[${rb}] + ${disp}), (short)R[${rd}]);`:
            `g.ww((R[${rb}] + ${disp}), R[${rd}]);`;
        if(v!==expression){ok=false;break;}
        if(read)literal[rd]=null;
        if(!prefixStore){bounds.add(j);bounds.add(j+1);}
      }else ok=false;
    }
    // No splitting if a new dispatch key would conflict with an existing
    // entry. Wholly-permitted blocks only: no half-cut fallback at runtime.
    const cuts=[...bounds].sort((a,b)=>a-b);
    if(!ok||cuts.length<3||cuts.slice(1,-1).some(j=>keys.has(parts[j].at|1))){
      out.push(b);continue;
    }
    for(let i=1;i<cuts.length;i++){
      const begin=cuts[i-1],end=cuts[i],key=parts[begin].at|1,
            lines=parts.slice(begin,end).flatMap(p=>p.lines);
      if(end<parts.length)lines.push(`R[15] = ${hex(parts[end].at)};`);
      keys.add(key);out.push({...b,key,lines,ninstr:end-begin});
    }
  }
  return out;
}

// Exact non-link conditional direct branch from a statically decoded ROM word.
function observedConditional(rom,pc,thumb) {
  const off=pc-0x08000000;
  if(off<0||off+(thumb?2:4)>rom.length)return null;
  const op=thumb?rom.readUInt16LE(off):rom.readUInt32LE(off);
  if(thumb&&(op&0xf000)!==0xd000||!thumb&&(op&0x0f000000)!==0x0a000000)return null;
  const cond=thumb?(op>>>8)&15:op>>>28;
  if(cond>=14)return null;
  const dest=pc+(thumb?4+((op<<24)>>23):8+((op<<8)>>6));
  const code=`if (g.cond(0x${cond.toString(16)})) { R[15] = ${thumb?"0x"+dest.toString(16).padStart(8,"0"):hex(dest)}; if(g.endBlock())return; }`;
  return {cond,dest,code};
}

// Opt-in cuts around ordinary immediate LDRH, where a live base may resolve
// to the timer bank. No address speculation: the original read still uses
// its guest register. Restrict the whole block to recognized scalar forms.
function observedHalfwordCuts(blocks,rom,observeArmCallRefill,thumbRefill,armRefill,backwardRefill){
  const owners=new Map(blocks.map(b=>[b.key,b])), keys=new Set(owners.keys()),out=[],ROM=0x08000000;
  if(owners.size!==blocks.length)return blocks.slice();
  // The legacy direct B/BL rules remain. Backward conditionals additionally
  // need a separately proved, single-marker landing stub and canonical merge.
  const conditionalBlocks=new Set(), conditionalTargets=new Set();
  const backwardRejoins=new Map(), admittedLandings=new Set(), admittedSites=new Set();
  function backwardRejoin(isa,branch,pc){
    if(!backwardRefill||branch.dest>=pc)return null;
    const owner=owners.get(branch.dest|isa),width=isa?2:4,off=branch.dest-ROM;
    if(!owner||owner.aliasOf!==undefined||owner.byteCopyCycles!==undefined||off<0||off+2*width>rom.length)return null;
    const groups=[];
    for(const line of owner.lines){
      const match=/^\s*\/\* (0x[0-9a-f]+):/i.exec(line);
      if(match)groups.push({pc:Number(match[1]),code:[]});
      else if(line.trim()){
        if(groups.length===0)return null;
        groups.at(-1).code.push(lower(line,owner.key).trim());
      }
    }
    const at=branch.dest+width;
    if(groups.length!==2||groups[0].pc!==branch.dest||groups[1].pc!==at)return null;
    const marker=isa?rom.readUInt16LE(off):rom.readUInt32LE(off);
    const code=groups[0].code.slice();
    if(!isa&&!isPcSet(code.shift()||"",branch.dest+8))return null;
    const rd=isa?(marker>>>8)&7:(marker>>>12)&15;
    if(isa?(marker&0xf800)!==0x2000:((marker&0xffff0f00)>>>0)!==0xe3a00000||rd>=13)return null;
    const mov=isa?`g.alu(13,${rd},${rd},g.imm(${marker&255},0),true,false,false);`:
                  `g.alu(13,0,${rd},g.imm(${marker&255},0),false,false,false);`;
    if(code.length!==1||code[0]!==mov)return null;
    const jump=groups[1].code.slice();
    if(!isa&&!isPcSet(jump.shift()||"",at+8))return null;
    const w=isa?rom.readUInt16LE(off+width):rom.readUInt32LE(off+width);
    if(isa?(w&0xf800)!==0xe000:(w>>>24)!==0xea)return null;
    const merge=at+(isa?4+((w<<21)>>20):8+((w<<8)>>6));
    const target=/^R\[15\] = (0x[0-9a-f]+); if\(g\.endBlock\(\)\)return;$/.exec(jump[0]||"");
    if(merge<=pc||!owners.has(merge|isa)||jump.length!==1||Number(target?.[1])!==merge)return null;
    return {merge,landing:owner.key};
  }
  for(const b of blocks){
    const isa=b.key&1;
    if(!(isa?thumbRefill:armRefill)||b.aliasOf!==undefined||b.byteCopyCycles!==undefined)continue;
    for(let i=0;i<b.lines.length;i++){
      const match=/^\s*\/\* (0x[0-9a-f]+):/i.exec(b.lines[i]);
      if(!match)continue;
      const pc=Number(match[1]), branch=observedConditional(rom,pc,isa);
      if(!branch||branch.dest===pc||!owners.has(branch.dest|isa))continue;
      const rejoin=branch.dest<pc?backwardRejoin(isa,branch,pc):null;
      if(branch.dest<pc&&rejoin===null)continue;
      const actual=lower(b.lines[i+(isa?1:2)]||"",b.key).trim();
      if(actual===branch.code){
        conditionalBlocks.add(b.key);
        conditionalTargets.add(branch.dest|isa);
        if(rejoin!==null){conditionalTargets.add(rejoin.merge|isa);backwardRejoins.set(pc|isa,rejoin);}
      }
    }
  }
  for(const b of blocks){
    const isa=b.key&1,width=isa?2:4,base=b.key&~1,parts=[];
    let p=null,ok=b.aliasOf===undefined&&b.byteCopyCycles===undefined&&base>=ROM;
    if(ok)for(const line of b.lines){
      const m=/^\s*\/\* (0x[0-9a-f]+):/i.exec(line);
      if(m){
        const at=Number(m[1]);
        if(at!==base+parts.length*width||at-ROM+width>rom.length){ok=false;break;}
        p={at,lines:[line]};parts.push(p);
      }else if(p)p.lines.push(line);
      else if(line.trim()){ok=false;break;}
    }
    if(!ok||parts.length<3||parts.length>40){out.push(b);continue;}
    const conditionalRefill=conditionalBlocks.has(b.key);
    let canonicalEnd=false;
    const tail=parts.at(-1).lines;
    const next=parts.at(-1).at+width;
    const lastTwo=tail.slice(-2).map(x=>lower(x,b.key).trim());
    const terminalOwner=owners.get(next|isa);
    if(conditionalTargets.has(b.key)&&terminalOwner&&terminalOwner.aliasOf===undefined&&terminalOwner.byteCopyCycles===undefined&&isPcSet(lastTwo[0]||"",next)&&lastTwo[1]==="if(g.endBlock())return;"){
      tail.splice(-2);
      canonicalEnd=true;
    }
    const canonicalBytes=(block, code)=>code.map(x=>lower(x,block.key).trim()).filter(Boolean);
    const join=parts.findIndex((part,j)=>j>0&&owners.has(part.at|isa));
    if(conditionalRefill&&join>0){
      const owner=owners.get(parts[join].at|isa);
      const a=canonicalBytes(owner,owner.lines);
      // Reuse only an identical canonical prefix whose terminal is a
      // direct sequential dispatch to the identical suffix's final branch.
      const end=parts.length-1, last=parts[end], terminal=owners.get(last.at|isa);
      const suffix=parts.slice(join,end);
      const entryOffset=parts[join].at-ROM;
      const entryWord=isa?rom.readUInt16LE(entryOffset):rom.readUInt32LE(entryOffset);
      const startsWithRead=isa?(entryWord&0xf800)===0x8800:((entryWord&0xfff000f0)>>>0)===0xe1d000b0;
      if(suffix.length<3||!startsWithRead||!terminal||terminal.aliasOf!==undefined||terminal.byteCopyCycles!==undefined||
          canonicalBytes(b,last.lines).join("\n")!==canonicalBytes(terminal,terminal.lines).join("\n")||owner.aliasOf!==undefined||owner.byteCopyCycles!==undefined||end<=join||
          !isPcSet(a.at(-2)||"",parts[end].at)||a.at(-1)!=="if(g.endBlock())return;"||
          a.slice(0,-2).join("\n")!==suffix.flatMap(part=>canonicalBytes(b,part.lines)).join("\n")||
          !parts.slice(0,join).some(part=>(observedConditional(rom,part.at,isa)?.dest===(owner.key&~1)||backwardRejoins.get(part.at|isa)?.merge===(owner.key&~1)))){out.push(b);continue;}
      parts.splice(join);
      parts.at(-1).nextCanonical=owner.key&~1;
      canonicalEnd=true;
    }
    const bounds=new Set([0,parts.length]);
    for(let j=0;j<parts.length&&ok;j++){
      const p=parts[j],off=p.at-ROM,w=isa?rom.readUInt16LE(off):rom.readUInt32LE(off);
      const code=p.lines.slice(1).map(l=>lower(l,b.key).trim()).filter(Boolean);
      if(!isa&&!isPcSet(code.shift()||"",p.at+8)){ok=false;break;}
      if(code.length!==1){ok=false;break;}
      const actual=code[0];
      if(j===parts.length-1&&!canonicalEnd){
        const linked=observeArmCallRefill&&!isa&&(w>>>24)===0xeb;
        const isBranch=isa?(w&0xf800)===0xe000:(w>>>24)===0xea||linked;
        const target=p.at+(isa?4+((w<<21)>>20):8+((w<<8)>>6));
        const branch=/^(?:R\[14\] = (0x[0-9a-f]+); )?R\[15\] = (0x[0-9a-f]+); if\(g\.endBlock\(\)\)return;$/.exec(actual);
        ok=isBranch&&branch!==null&&Number(branch[2])===target&&
            (linked?Number(branch[1])===p.at+4:branch[1]===undefined);
      }else if(conditionalRefill&&observedConditional(rom,p.at,isa)){
        const branch=observedConditional(rom,p.at,isa);
        const backward=backwardRejoins.get(p.at|isa);
        ok=actual===branch.code&&keys.has(branch.dest|isa)&&
           (branch.dest>p.at||(backward&&backward.merge===parts.at(-1).nextCanonical));
      }else if(isa){
        if(w===0x46c0){ok=actual==="R[8] = R[8];";continue;}
        if(conditionalRefill&&(w&0xf800)===0x2000){
          const rd=(w>>>8)&7;
          ok=actual===`g.alu(13,${rd},${rd},g.imm(${w&255},0),true,false,false);`;
          continue;
        }
        if((w&0xf000)!==0x8000){ok=false;break;}
        const rb=(w>>>3)&7,rd=w&7,disp=((w>>>6)&31)*2,read=(w&0x800)!==0;
        ok=actual===(read?`R[${rd}] = g.ldrh((R[${rb}] + ${disp}));`:`g.wh((R[${rb}] + ${disp}), (short)R[${rd}]);`);
        if(ok&&read){bounds.add(j);bounds.add(j+1);}
      }else{
        if(w===0xe1a08008){
          ok=actual==="g.alu(13,0,8,g.shift(8,0,0,false),false,false,false);";continue;
        }
        if(conditionalRefill&&((w&0xffff0f00)>>>0)===0xe3a00000){
          const rd=(w>>>12)&15;
          ok=rd<13&&actual===`g.alu(13,0,${rd},g.imm(${w&255},0),false,false,false);`;
          continue;
        }
        // Unconditional, preindexed positive immediate with no writeback.
        if(((w&0xffe000f0)>>>0)!==0xe1c000b0){ok=false;break;}
        const rb=(w>>>16)&15,rd=(w>>>12)&15,disp=((w>>>4)&0xf0)|(w&15),read=(w&0x100000)!==0;
        if(rb>=13||rd>=13){ok=false;break;}
        const head=`{ int _b${rb}=R[${rb}]; `;
        ok=actual===(read?`${head}R[${rd}] = (int)g.ldrh((_b${rb} + ${disp})); }`:
          `${head}g.wh((_b${rb} + ${disp}), (short)R[${rd}]); }`);
        if(ok&&read){bounds.add(j);bounds.add(j+1);}
      }
    }
    const cuts=[...bounds].sort((a,b)=>a-b);
    if(!ok||cuts.length<3||cuts.slice(1,-1).some(j=>keys.has(parts[j].at|isa))){
      out.push(b);continue;
    }
    for(const part of parts){
      const backward=backwardRejoins.get(part.at|isa);
      if(backward&&backward.merge===parts.at(-1).nextCanonical){
        admittedSites.add(part.at|isa);
        admittedLandings.add(backward.landing);
      }
    }
    for(let i=1;i<cuts.length;i++){
      const begin=cuts[i-1],end=cuts[i],key=parts[begin].at|isa;
      const lines=parts.slice(begin,end).flatMap(p=>p.lines);
      if(end<parts.length)lines.push(`R[15] = ${hex(parts[end].at)};`);
      else if(canonicalEnd)lines.push(`R[15] = ${hex(parts.at(-1).nextCanonical??next)};`);
      keys.add(key);out.push({...b,key,lines,ninstr:end-begin,observedHalfwordSlice:true});
    }
  }
  if(backwardRejoins.size){
    // No partial timing model: if any discovered path failed the ordinary
    // scalar/overlap proof, or either shared block was not instrumented,
    // retain exactly the forward-only emitter for this compilation.
    const emitted=new Map(out.map(b=>[b.key,b]));
    for(const [site,{merge,landing}] of backwardRejoins){
      const key=merge|(landing&1);
      if(!admittedSites.has(site)||!emitted.get(key)?.observedHalfwordSlice)
        return observedHalfwordCuts(blocks,rom,observeArmCallRefill,thumbRefill,armRefill,false);
    }
    return out.map(b=>admittedLandings.has(b.key)?{...b,observedHalfwordSlice:true}:b);
  }
  return out;
}

// Only unshifted, non-writeback register offset scalar transfers. The
// generated guest operation remains unchanged apart from its timing wrapper.
function workramBeatOperation(rom,off,thumb){
  if(off<0||off+(thumb?2:4)>rom.length)return null;
  const op=thumb?rom.readUInt16LE(off):rom.readUInt32LE(off);
  if(thumb)return ({0x5000:"ww",0x5200:"wh",0x5400:"wb",0x5600:"rb",0x5800:"rw",0x5a00:"ldrh",0x5c00:"rb"})[op&0xfe00]||null;
  const kind=({0xe7800000:"ww",0xe7900000:"rw",0xe7c00000:"wb",0xe7d00000:"rb"})[(op&0xfff00ff0)>>>0]||
      ({0xe18000b0:"wh",0xe19000b0:"ldrh",0xe19000d0:"rb"})[(op&0xfff00ff0)>>>0];
  return kind&&((op>>>16)&15)<13&&((op>>>12)&15)<13&&(op&15)<13?kind:null;
}

module.exports = function emit(dir, rom, entry, blocks, noCartridge, cartFetchTiming, stackFlashLoops=false,strings=[],stringCopies=[],cpuCheckpoints=false,irqScalarBoundaries=false,irqTimerMmioBoundaries=false,experimentalLeaf=null,mixedTimerPrefix=false,fragmentedThumbEntry=false,workramBeatAccounting=false,strictHighCpuReads=false,observeHalfwordBoundaries=false,observeHalfwordBusTiming=false,observeThumbBranchRefill=false,observeArmBranchRefill=false,observeArmCallRefill=false,sram32=false,observeBackwardBranchRefill=false) {
  if(fragmentedThumbEntry&&(!noCartridge||experimentalLeaf))throw Error("Registro WRAM requiere Java ordinario sin cartucho");
  if(mixedTimerPrefix&&!irqTimerMmioBoundaries)throw Error("Prefijo mixto requiere límites de temporizador");
  if(experimentalLeaf&&irqTimerMmioBoundaries)throw Error("No se pueden combinar ambos modos experimentales");
  if(experimentalLeaf&&(!noCartridge||cartFetchTiming||cpuCheckpoints||irqScalarBoundaries))
    throw Error("alcance experimental requiere despacho Java ordinario sin cartucho");
  if(observeHalfwordBoundaries&&(!noCartridge||!cartFetchTiming||cpuCheckpoints||irqScalarBoundaries||irqTimerMmioBoundaries||experimentalLeaf||fragmentedThumbEntry))
    throw Error("Límites de media palabra requieren Java sin cartucho y una partición independiente");
  if(observeHalfwordBusTiming&&(!observeHalfwordBoundaries||workramBeatAccounting||strictHighCpuReads))
    throw Error("Costo observado requiere límites de media palabra, sin otro modelo de bus");
  if(observeBackwardBranchRefill&&!(observeArmBranchRefill||observeThumbBranchRefill))
    throw Error("Refill condicional hacia atrás requiere refill ARM o Thumb");
  if(observeArmCallRefill&&!observeArmBranchRefill)
    throw Error("Refill BL requiere refill de rama ARM");
  if((observeThumbBranchRefill||observeArmBranchRefill)&&!observeHalfwordBusTiming)
    throw Error("Refill ARM/Thumb requiere el experimento de bus de media palabra");
  fs.mkdirSync(dir, {recursive:true});
  if (fs.readdirSync(dir).some(n => n === "Program.java" || /^JavaBlock\d+\.java$/.test(n)))
    throw Error("Use an empty directory for --java-dir");
  const sorted = (observeHalfwordBoundaries?observedHalfwordCuts(blocks,rom,observeArmCallRefill,observeThumbBranchRefill,observeArmBranchRefill,observeBackwardBranchRefill):irqTimerMmioBoundaries?irqTimerMmioCuts(blocks,rom,mixedTimerPrefix):irqScalarBoundaries?irqScalarCuts(blocks,rom):blocks.slice()).sort((a,b) => (a.key>>>0) - (b.key>>>0));
  const groups = [];
  for (let i=0;i<sorted.length;i+=128) groups.push(sorted.slice(i,i+128));
  let privateShard=null;
  const frameInfo=new Map((experimentalLeaf?.frameBlocks||[]).map(x=>[x.key,x])), frameShards=[];
  const leafArgs=experimentalLeaf?[experimentalLeaf.entry,experimentalLeaf.row,experimentalLeaf.rowSize,experimentalLeaf.slot,experimentalLeaf.link].map(hex).join(","):null;
  for (let i=0;i<groups.length;i++) {
    const group=groups[i];
    const src = [`package ${qualified};\nimport static ${qualified}.Game.*;\nfinal class JavaBlock${i} {`,
      "static int run(Game g, int key) { switch (key) {"];
    for (let n=0;n<group.length;n++){
      const b=group[n];
      if(frameInfo.has(b.key)){
        frameShards.push({...frameInfo.get(b.key),i,n,cycles:Math.max(1,Math.round(b.ninstr*1.2))});
        continue;
      }
      if(experimentalLeaf&&!experimentalLeaf.frameBlocks&&b.key===experimentalLeaf.entry){
        if(privateShard!==null)throw Error("entrada de alcance experimental duplicada");
        privateShard={i,n,cycles:Math.max(1,Math.round(b.ninstr*1.2))};
        continue;
      }
      src.push(b.byteCopyCycles!==undefined?
        `case ${hex(b.key)}: { int cost = ${b.byteCopyCycles}; f${n}(g); return cost; }`:
        cartFetchTiming?`case ${hex(b.key)}: g.startFetchBlock(); f${n}(g); return g.endFetchBlock();`:
        `case ${hex(b.key)}: f${n}(g); return ${Math.max(1, Math.round(b.ninstr * (b.key&1 ? 1.2 : 1.3)))};`);
    }
    src.push("default: return 0; }}");
    if(privateShard?.i===i)
      src.push(`static int runPrivateLeaf(Game g) { if(!g.takePrivateLeaf(${hex(experimentalLeaf.entry)},${leafArgs}))return 0; f${privateShard.n}(g); return ${privateShard.cycles}; }`);
    for(const f of frameShards.filter(x=>x.i===i)){
      const k=hex(f.key),edges=`privateEdges${f.n}`;
      src.push(`private static final int[] ${edges}=new int[]{${f.next.map(hex).join(",")}};`);
      const extra=f.innerLink||f.leafReturn?`,${hex(f.innerLink||0)},${hex(f.innerTarget||0)},${!!f.leafReturn}`:"";
      src.push(`static int runPrivateFrame${f.n}(Game g) {
        Game.PrivateFrame permit=g.enterPrivateFrame(${k},${leafArgs});
        if(permit==null)return 0;
        f${f.n}(g);
        g.advancePrivateFrame(permit,${k},${leafArgs},${experimentalLeaf.fifoDeadline},${f.ends},${edges}${extra});
        return ${f.cycles};
      }`);
    }
    for (let n=0;n<group.length;n++) {
      const b=group[n];
      src.push(`${frameInfo.has(b.key)?"private ":""}static void f${n}(Game g) { int[] R = g.R;\n`);
      let beat=null,strictSite=b.key,sourcePc=-1;
      for(const line of b.lines){
        if(strictHighCpuReads){
          const original=/^\s*\/\* (0x[0-9a-f]+):/i.exec(line);
          if(original){
            const emitted=Number(original[1])+(b.aliasOf===undefined?0:(b.key&~1)-(b.aliasOf&~1));
            strictSite=emitted|(b.key&1);
          }
        }
        if(cartFetchTiming){
          const source=/^\s*\/\* (0x[0-9a-f]+):/i.exec(line);
          if(source){
            const pc=Number(source[1]),thumb=(b.key&1)!==0;
            const emitted=pc+(b.aliasOf===undefined?0:(b.key&~1)-(b.aliasOf&~1));
            sourcePc=pc;
            const off=pc-0x08000000;
            beat=workramBeatAccounting&&b.aliasOf===undefined&&pc>=0x08000000&&pc<0x0a000000?
              workramBeatOperation(rom,off,thumb):null;
            src.push(`g.fetchTick(${hex(emitted)},${thumb?2:4});`);
            if(thumb&&off>=0&&off+4<=rom.length&&
                (rom.readUInt16LE(off)&0xf800)===0xf000&&(rom.readUInt16LE(off+2)&0xf800)===0xf800)
              src.push(`g.fetchTick(${hex(emitted+2)},2);`);
          }
        }
        let statement=lower(line,b.key,strictHighCpuReads?strictSite:null);
        if(observeHalfwordBusTiming&&b.observedHalfwordSlice)
          statement=statement.replace(/g\.(ldrh|wh)\(/,(_,op)=>`g.observed_bus_${op}(`);
        const refill=(b.key&1)!==0?"Thumb":"Arm";
        if((refill==="Thumb"?observeThumbBranchRefill:observeArmBranchRefill)&&b.observedHalfwordSlice&&
            sourcePc>=0x08000000&&sourcePc<0x0a000000){
          const branch=/^\s*(?:R\[14\] = (0x[0-9a-f]+); )?R\[15\] = (0x[0-9a-f]+); if\(g\.endBlock\(\)\)return;$/.exec(statement);
          if(branch&&(!branch[1]||(observeArmCallRefill&&refill==="Arm")))
            statement=`g.observed${refill}Branch(${hex(sourcePc)}, ${branch[2]});`+statement;
          const conditional=observedConditional(rom,sourcePc,refill==="Thumb");
          if(conditional&&statement.trim()===conditional.code)
            statement=statement.replace(" { ",` { g.observed${refill}Branch(${hex(sourcePc)}, ${hex(conditional.dest)}); `);
        }
        if(beat&&statement.includes(`g.${beat}(`)){
          statement=statement.replace(`g.${beat}(`,`g.beat_${beat}(`);
          beat=null;
        }
        src.push(statement);
      }
      src.push("}");
    }
    if(cpuCheckpoints){
      const all=group.map(b=>checkpointParts(b,rom));
      src.push("static CpuCheckpoint.Instruction checkpoint(Game g,int key,int index) { switch(key){");
      for(let n=0;n<all.length;n++)if(all[n])
        src.push(`case ${hex(group[n].key)}: return c${n}(g,index);`);
      src.push("default:return null; }}");
      for(let n=0;n<all.length;n++)if(all[n]){
        src.push(`static CpuCheckpoint.Instruction c${n}(Game g,int index){switch(index){`);
        all[n].forEach((p,i)=>{
          src.push(`case ${i}: return new CpuCheckpoint.Instruction(){`,
            ` public int key(){return ${hex(p.pc|(group[n].key&1))};}`,
            ` public int cycles(){return ${p.cost};}`,
            ` public CpuCheckpoint.Cursor retire(CpuCheckpoint.Cursor at){${p.preflight||""}g.key=at.key();s${n}_${i}(g);`,
            p.flow==="next"
              ?` g.R[15]=at.pc+${p.width}; return at.sequential(${p.width}); }};`
              :" boolean t=(g.CPSR&CPSR_T)!=0; g.R[15]&=t?~1:~3; return CpuCheckpoint.Cursor.dispatch(g.R[15],t); }};");
        });
        src.push("default:return null;}}");
      }
      for(let n=0;n<all.length;n++)if(all[n])all[n].forEach((p,i)=>{
        src.push(`static void s${n}_${i}(Game g){int[] R=g.R;`,...p.body,"}");
      });
    }
    src.push("}");
    fs.writeFileSync(path.join(dir, `JavaBlock${i}.java`), src.join("\n"));
  }
  const sha = crypto.createHash("sha256").update(rom).digest("hex");
  const storage=noCartridge?(sram32?4:saveKind(rom)):0;
  // Binary partition by key: logarithmic routing between shards; no opcode fetch.
  const lookup=(lo,hi,checkpoint=false)=>{
    if (lo===hi) return `return JavaBlock${lo}.${checkpoint?"checkpoint(g,k,index)":"run(g, k)"};`;
    const mid=(lo+hi)>>1, edge=groups[mid].at(-1).key;
    return `if(Integer.compareUnsigned(k,${hex(edge)})<=0){${lookup(lo,mid,checkpoint)}}else{${lookup(mid+1,hi,checkpoint)}}`;
  };
  const textCatalog=new Map();
  for(const row of strings){
    const prior=textCatalog.get(row.address);
    if(!prior||prior.bytes<row.bytes)textCatalog.set(row.address,row);
  }
  const catalogs=[...textCatalog.values()].sort((a,b)=>a.address-b.address);
  // Chunk table construction so the portable Java compiler never has to
  // emit a large initializer body for otherwise independent strings.
  let typedText="  static int stringResourceByte(int address){return -1;}";
  if(catalogs.length){
    const chunks=[],methods=[];
    for(let i=0;i<catalogs.length;i+=128){
      const bit=catalogs.slice(i,i+128),id=chunks.length;
      chunks.push(hex(bit[0].address));
      for(const [key,type,values] of [
        ["A","int",bit.map(s=>hex(s.address))],
        ["L","int",bit.map(s=>s.bytes)],
        ["T","String",bit.map(s=>JSON.stringify(s.text))]
      ]){
        methods.push(`  private static ${type}[] make${key}${id}(){return new ${type}[]{${values.join(",")}};}`,
          `  private static final ${type}[] ${key}${id}=make${key}${id}();`);
      }
    }
    typedText=[
      ...methods,"  static int stringResourceByte(int address){",
      ...chunks.map((a,i)=>`    if(address>=${a}${i+1<chunks.length?"&&address<"+chunks[i+1]:""})return stringResourceByte(address,A${i},L${i},T${i});`),
      "    return -1;",
      "  }",
      "  private static int stringResourceByte(int address,int[] base,int[] bytes,String[] text){",
      "    int i=java.util.Arrays.binarySearch(base,address);if(i<0)i=-2-i;",
      "    if(i<0||address-base[i]>=bytes[i])return -1;",
      "    int k=address-base[i];return k<text[i].length()?text[i].charAt(k):0;",
      "  }"
    ].join("\n");
  }
  let scopedWords="  static int scopedStringWord(Game g,int address){return -1;}";
  if(stringCopies.length){
    const compiled=stringCopies.map((p,i)=>{
      const n=p.words.length*4;
      return [
        `  private static final int[] COPY${i}={${p.words.map(hex).join(",")}};`,
        `  private static int copy${i}(Game g,int a){`,
        `    int off=a-${hex(p.source)},progress=g.R[1]-${hex(p.source)};`,
        `    if(off<0||off>=${n}||progress<0||(progress&3)!=0||g.R[14]!=${hex(p.wrapper+8)})return -1;`,
        `    int width=g.R[15]==${hex(p.start+0x50)}?32:g.R[15]==${hex(p.start+0x74)}?4:0;`,
        `    if(width==0||progress>${n}-width||off<progress||off>=progress+width)return -1;`,
        `    int stackBytes=width==32?36:8,dest=g.copyStackWord(stackBytes-8);`,
        `    if(g.copyStackWord(stackBytes-4)!=${hex(p.returnLink)}||dest!=g.R[13]+stackBytes+${p.destDisp}||g.R[0]!=dest+progress)return -1;`,
        `    if((dest&3)!=0||!(dest>=0x02000000&&dest<=0x02040000-${n}||dest>=0x03000000&&dest<=0x03008000-${n}))return -1;`,
        `    return COPY${i}[off>>>2];`,
        "  }"
      ].join("\n");
    });
    scopedWords=compiled.concat("  static int scopedStringWord(Game g,int address){",
      "    if((g.CPSR&32)!=0||(address&3)!=0)return -1; int v;",
      ...stringCopies.map((_,i)=>`    if((v=copy${i}(g,address))>=0)return v;`),
      "    return -1;", "  }").join("\n");
  }
  if(experimentalLeaf&&(experimentalLeaf.frameBlocks?frameShards.length!==frameInfo.size:privateShard===null))throw Error("entrada de alcance experimental ausente");
  const ordinaryRun=(stackFlashLoops?"int spent=NativeStackFlashLoops.run(g,k);if(spent>0)return spent;":"")+
    (groups.length?lookup(0,groups.length-1):"return 0;");
  const permitTiming=experimentalLeaf?.fifoDeadline?",true":"";
  const privateDispatch=experimentalLeaf?.frameBlocks?
    frameShards.map(f=>`    if(k==${hex(f.key)})return JavaBlock${f.i}.runPrivateFrame${f.n}(g);`).join("\n"):
    experimentalLeaf?`    if(k==${hex(experimentalLeaf.entry)})
      return JavaBlock${privateShard.i}.runPrivateLeaf(g);`:"";
  const writerGuard=experimentalLeaf?.writerKey?`
    if(k==${hex(experimentalLeaf.writerKey)}){
      g.revokePrivateLeaf();
      int ticks=runOrdinary(g,k);
      if(ticks>0)g.mintPrivateWriter(k,${hex(experimentalLeaf.caller)},${leafArgs},${experimentalLeaf.fifoDeadline});
      return ticks;
    }
    boolean wrote=k==${hex(experimentalLeaf.caller)}&&g.takePrivateWriter(k,${leafArgs});`:"";
  const requiresWriter=experimentalLeaf?.writerKey?"&&wrote":"";
  const dispatch=experimentalLeaf?`
  static int run(Game g,int k){
${privateDispatch}
    if(k==${hex(experimentalLeaf.scheduler)}){
      boolean armed=g.takePrivateLeaf(k,${leafArgs});
      int ticks=runOrdinary(g,k);
      if(armed&&ticks>0)g.mintPrivateLeaf(k,${hex(experimentalLeaf.entry)},${leafArgs}${permitTiming});
      return ticks;
    }${writerGuard}
    g.revokePrivateLeaf();
    int ticks=runOrdinary(g,k);
    if(k==${hex(experimentalLeaf.caller)}&&ticks>0${requiresWriter})g.mintPrivateLeaf(k,${hex(experimentalLeaf.scheduler)},${leafArgs}${permitTiming});
    return ticks;
  }
  private static int runOrdinary(Game g,int k) {${ordinaryRun}}`:
    fragmentedThumbEntry?`  static int run(Game g,int k) {
    if(k==ENTRY) g.initializeFragmentedThumbCodeAtEntry(k, FragmentedThumbCodeRegistration::create);
    ${ordinaryRun}
  }`:`  static int run(Game g,int k) {${ordinaryRun}}`;
  fs.writeFileSync(path.join(dir,"Program.java"), `package ${qualified};
public final class Program {
  public static final int ENTRY=${hex(entry)};
  public static final String ROM_SHA256="${sha}";
  public static final int BLOCKS=${blocks.length};
  static final int ROM_LENGTH=${rom.length};
  public static final boolean NO_CARTRIDGE=${!!noCartridge};
  static final int SAVE_KIND=${storage};
${typedText}
${scopedWords}
${cpuCheckpoints?`  static CpuCheckpoint.Result runCheckpoint(Game g,CpuCheckpoint cpu,CpuCheckpoint.Window window){
    if(cpu.next().thumb!=((g.CPSR&32)!=0))throw new IllegalArgumentException("checkpoint instruction-set state does not match Game");
    return cpu.runBlock(new CpuCheckpoint.Lookup(){
      public CpuCheckpoint.Instruction find(int k,int index){return lookupCheckpoint(g,k,index);}
    },window);
  }
  private static CpuCheckpoint.Instruction lookupCheckpoint(Game g,int k,int index){
    ${groups.length?lookup(0,groups.length-1,true):"return null;"}
  }
`:""}${dispatch}
}\n`);
  console.error(`[java] ${blocks.length} bloques y ${groups.length} clases de código específico para la ROM`);
};

module.exports.lower=lower;
module.exports.saveMedia=saveMedia;
