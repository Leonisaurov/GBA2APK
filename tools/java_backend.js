"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const qualified = "com.gba2apk.game";
const hex = n => "0x" + (n >>> 0).toString(16);

// Lower the existing frontend's restricted operation strings, not arbitrary C.
// Any unknown operation is rejected instead of running a decoder on Android.
function lower(line, key) {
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
    const isAddSub=thumb?(w&0xf000)===0x3000:
      ((w&0xffb00000)>>>0)===0xe2800000&&((w>>>16)&15)<13&&((w>>>12)&15)<13;
    const isBx=!thumb&&((w&0xfffffff0)>>>0)===0xe12fff10&&(w&15)<13;
    const isJump=thumb&&(w&0xf800)===0xe000;
    if(isStore&&/^\{ int _b1=R\[\d+\]; g\.ww\(\(_b1 \+ \d+\), R\[\d+\]\); \}$|^g\.ww\(\(\(R\[\d+\] \+ \d+\) & ~0x3\), R\[\d+\]\);$/.test(body[0]||"")||
       isAddSub&&/^g\.alu\((?:2|4),\d+,\d+,g\.imm\(\d+,\d+\),(?:true|false),false,false\);$/.test(body[0]||"")){
      body.shift();
      if(!tail&&body.length)return null;
      if(tail&&(body.length!==2||!isPcSet(body[0],p.pc+width)||body[1]!=="if(g.endBlock())return;"))return null;
      p.flow=tail?"dispatch":"next";
      if(isStore){
        const base=thumb?(w>>>3)&7:(w>>>16)&15;
        const displacement=thumb?((w>>>6)&31)*4:w&4095;
        p.preflight=`g.requireCheckpointWord(g.R[${base}]+${displacement});`;
      }

    }else if(tail&&isBx&&body.length===1&&
      body[0]===`{ g.CPSR = (g.CPSR & ~CPSR_T) | ((R[${w&15}] & 1) != 0 ? CPSR_T : 0x0); R[15] = R[${w&15}] & ~0x1; if(g.endBlock())return; }`){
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

module.exports = function emit(dir, rom, entry, blocks, noCartridge, cartFetchTiming, stackFlashLoops=false,strings=[],stringCopies=[],cpuCheckpoints=false) {
  fs.mkdirSync(dir, {recursive:true});
  if (fs.readdirSync(dir).some(n => n === "Program.java" || /^JavaBlock\d+\.java$/.test(n)))
    throw Error("Use an empty directory for --java-dir");
  const sorted = blocks.slice().sort((a,b) => (a.key>>>0) - (b.key>>>0));
  const groups = [];
  for (let i=0;i<sorted.length;i+=128) groups.push(sorted.slice(i,i+128));
  for (let i=0;i<groups.length;i++) {
    const group=groups[i];
    const src = [`package ${qualified};\nimport static ${qualified}.Game.*;\nfinal class JavaBlock${i} {`,
      "static int run(Game g, int key) { switch (key) {"];
    for (let n=0;n<group.length;n++){
      const b=group[n];
      src.push(cartFetchTiming?`case ${hex(b.key)}: g.startFetchBlock(); f${n}(g); return g.endFetchBlock();`:
        `case ${hex(b.key)}: f${n}(g); return ${Math.max(1, Math.round(b.ninstr * (b.key&1 ? 1.2 : 1.3)))};`);
    }
    src.push("default: return 0; }}");
    for (let n=0;n<group.length;n++) {
      const b=group[n];
      src.push(`static void f${n}(Game g) { int[] R = g.R;\n`);
      for(const line of b.lines){
        if(cartFetchTiming){
          const source=/^\s*\/\* (0x[0-9a-f]+):/i.exec(line);
          if(source){
            const pc=Number(source[1]),thumb=(b.key&1)!==0;
            const emitted=pc+(b.aliasOf===undefined?0:(b.key&~1)-(b.aliasOf&~1));
            const off=pc-0x08000000;
            src.push(`g.fetchTick(${hex(emitted)},${thumb?2:4});`);
            if(thumb&&off>=0&&off+4<=rom.length&&
                (rom.readUInt16LE(off)&0xf800)===0xf000&&(rom.readUInt16LE(off+2)&0xf800)===0xf800)
              src.push(`g.fetchTick(${hex(emitted+2)},2);`);
          }
        }
        src.push(lower(line,b.key));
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
  const storage=noCartridge && rom.indexOf("FLASH1M_V")>=0 ? 2 :
    noCartridge && (rom.indexOf("FLASH512_V")>=0 || rom.indexOf("FLASH_V")>=0) ? 1 :
    noCartridge && rom.indexOf("EEPROM_V")>=0 ? 3 : 0;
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
`:""}  static int run(Game g,int k) {${stackFlashLoops?"int spent=NativeStackFlashLoops.run(g,k);if(spent>0)return spent;":""}${groups.length ? lookup(0,groups.length-1) : "return 0;"}}
}\n`);
  console.error(`[java] ${blocks.length} bloques y ${groups.length} clases de código específico para la ROM`);
};

module.exports.lower=lower;
