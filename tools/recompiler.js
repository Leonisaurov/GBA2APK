#!/usr/bin/env node
/*
 * recompiler.js — Recompilador estático GBA (ARM7TDMI) → C
 *
 * Lee un ROM GBA, descubre TODOS los bloques básicos alcanzables desde el
 * entry point (BFS por ramas estáticas; las indirectas —BX, LDR PC, POP PC—
 * se resuelven en tiempo de ejecución contra la tabla de bloques), y genera
 * C equivalente compilado a ARM64 nativo. No emula la CPU: traduce cada
 * instrucción a C que llama al núcleo semántico (gba_ops.h) y al runtime.
 *
 * Estados: cada bloque lleva clave (addr & ~1) | (Thumb?1:0). El dispatcher
 * enruta por PC + bit T del CPSR.
 *
 * El desensamblado/traducción viven en arm.js (importable por las pruebas).
 *
 * Uso: node tools/recompiler.js <rom.gba> [max-bloques]
 * Salida: tools/generated/units/uXXX.c + units/master.c (unidades de 2048 bloques)
 */

"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { disasmARM, translateARM, disasmThumb, translateThumb, armPredicatedAbsentCdp, armSequentialImmediateAlu } = require("./arm.js");
if(process.argv.includes("--prove-thumb-add-pc-slice")){
  if(typeof process.versions?.node!=="string")
    throw Error("--prove-thumb-add-pc-slice requiere Node");
  require("./staged-thumb-add-pc").run(__filename,process.argv.slice(2));
  process.exit(0);
}

// ---------------------------------------------------------------------------
// 1. LECTURA DEL ROM
// ---------------------------------------------------------------------------

if(process.argv.includes("--prove-rooted-fragmented-wram")){
  if(typeof process.versions?.node!=="string")throw Error("--prove-rooted-fragmented-wram requiere Node");
  require("./staged-rooted-wram").run(__filename,process.argv.slice(2));
  process.exit(0);
}
const wramBase=process.argv.includes("--rooted-fragmented-wram-unpublished-base");
const wramTrial=process.argv.includes("--rooted-fragmented-wram-unpublished-trial");
if(wramBase&&wramTrial)throw Error("Etapas WRAM incompatibles");
const rootedWram=wramBase||wramTrial?require("./staged-rooted-wram"):null;
const closedCalledThumbCli=(process.argv.includes("--closed-thumb-called-crt-copy")||
  process.argv.includes("--closed-thumb-called-crt-elf"))?
  require("./closed-thumb-called-crt-cli"):null;
const closedCalledThumbOptions=closedCalledThumbCli?.parseOptions(process.argv.slice(2));
const romPath = process.argv[2] || "../../roms/rom.gba";
const maxBlocks = parseInt(process.argv[3] || "20000", 10);
const rom = fs.readFileSync(romPath);
const javaPos = process.argv.indexOf("--java-dir");
const javaDir = javaPos < 0 ? null : process.argv[javaPos + 1];
if(rootedWram)rootedWram.requireStageOutput(javaDir,wramBase?"base":"trial");
const noCartridge = process.argv.includes("--no-cartridge");
const sram32=process.argv.includes("--sram32");
if(sram32){
  if(!noCartridge||!javaDir||javaDir.startsWith("--"))
    throw Error("--sram32 requiere Java sin cartucho");
  const markers=require("./java_backend").saveMedia(rom,true).markers;
  if(!markers.some(m=>m.marker==="SRAM_V")||markers.some(m=>m.kind!==0))
    throw Error("--sram32 requiere marcador SRAM_V sin marcadores Flash o EEPROM");
}
const headlessQuiet=process.argv.includes("--headless-quiet-checkpoints");
if(headlessQuiet&&(!noCartridge||!javaDir))
  throw Error("--headless-quiet-checkpoints requiere Java sin cartucho (solo JVM de pruebas)");
// A long erased suffix is not an unbounded sequence of standalone Thumb
// BL halves. Keep alignment and the first possible half/link at the edge;
// the ROM bytes remain available to independent resource proofs.
function erasedCodeTail(){
  if(!noCartridge)return rom.length;
  let end=rom.length;
  if(typeof rom.gbaErasedTailStart==="function")end=rom.gbaErasedTailStart();
  else while(end>0xc0&&rom.readUInt8(end-1)===0xff)end--;
  return rom.length-end<0x1000?rom.length:Math.min(rom.length,((end+1)&~1)+4);
}
const erasedTail=erasedCodeTail(),paddingStarts=new Set();
const scalarModule=noCartridge?require("./bounded-scalar-fields"):null;
const newScalarProof=scalarModule?.(rom),scalarFieldSites=new Set(),pointerCopies=scalarModule?.stringPointerCopies(rom);
const directText=scalarModule?.stringConsumerLiterals(rom)??[];
const kickTables=scalarModule?.kickTables(rom),coordinatePairs=scalarModule?.periodicCoordinatePairs(rom);
const objectBytePairs=scalarModule?.countedObjectBytePairs(rom);
const cLocaleCase=scalarModule?.cLocaleCaseConversion(rom);
const toncSine=scalarModule?.toncSineSamples(rom);
const compactActionModule=noCartridge?require("./compact-action-lists"):null;
const compactActionCfg=process.argv.includes("--compact-action-cfg");
if(compactActionCfg&&(!noCartridge||!javaDir))throw Error("--compact-action-cfg requiere Java sin cartucho");
const compactActions=compactActionModule?.prepare(rom,compactActionCfg);
const taggedSlices=scalarModule?.taggedSliceDescriptors(rom);
const sliceTiles=scalarModule?.taggedSliceTileCopies(rom,taggedSlices.plans);
const atlasIndices=scalarModule?.taggedAtlasIndexLoads(rom,taggedSlices.plans);
const tileLayouts=scalarModule?.pairedTileLayoutTables(rom);
const uploadLayouts=scalarModule?.tileUploadDimensions(rom);

const guardedMemory=require("./guarded-memory").createGuardedMemory();
const thumbProvenance=require("./thumb-provenance"),computedThumbTargets=new Map();
const auditArg=process.argv.indexOf("--audit"),auditPath=auditArg===-1?null:process.argv[auditArg+1];
const strictHighCpuReads=process.argv.includes("--strict-high-cpu-reads");
if(strictHighCpuReads&&(!javaDir||!noCartridge||!auditPath))
  throw Error("--strict-high-cpu-reads requiere --java-dir --no-cartridge --audit");
if(strictHighCpuReads&&["--closed-thumb-startup-recovery","--closed-startup-crt-copy","--closed-startup-crt-elf"]
    .some(flag=>process.argv.includes(flag)))
  throw Error("--strict-high-cpu-reads no puede combinar rutas experimentales de ejecución");


const translationAudit=auditPath?require("./translation-audit"):null;
if(auditArg!==-1&&(!javaDir||!auditPath||auditPath.startsWith("--")))
  throw new Error("--audit requiere salida Java y un archivo de informe nuevo");
const auditRootedCfg=process.argv.includes("--audit-rooted-rom-cfg");
if(auditRootedCfg&&(!auditPath||!noCartridge))
  throw Error("--audit-rooted-rom-cfg requiere Java sin cartucho y --audit");
const auditRootedDerivedLoads=process.argv.includes("--audit-rooted-derived-loads");
if(auditRootedDerivedLoads&&!auditRootedCfg)
  throw Error("--audit-rooted-derived-loads requiere --audit-rooted-rom-cfg");
const auditRootedSparse=process.argv.includes("--audit-rooted-sparse-inventory");
if(auditRootedSparse&&!auditRootedCfg)
  throw Error("--audit-rooted-sparse-inventory requiere --audit-rooted-rom-cfg");
const auditRootedSlotPublication=process.argv.includes("--audit-rooted-slot-publication");
if(auditRootedSlotPublication&&!auditRootedCfg)
  throw Error("--audit-rooted-slot-publication requiere --audit-rooted-rom-cfg");
let rootedCfgReport=null;
const typedCountedBiosArg=process.argv.includes("--typed-thumb-counted-bios-source");
const typedDescriptorBiosArg=process.argv.includes("--typed-thumb-rooted-descriptor");
const typedArmDescriptorBiosArg=process.argv.includes("--typed-arm-rooted-descriptor");
const typedBackwardBiosArg=process.argv.includes("--typed-thumb-backward-bios-copy");
let typedBackwardBiosReport=null;
let typedDescriptorBiosReport=null,typedArmDescriptorBiosReport=null;
let typedCountedBiosBoot=null,typedCountedBiosRows=[];
// An explicit target list only observes scheduling. It never adds roots.
const watchPointerArg=process.argv.indexOf("--audit-pointer-targets");
const watchPointerTargets=new Map();
if(watchPointerArg!==-1){
  if(!auditPath||!noCartridge||!javaDir)throw Error("--audit-pointer-targets requiere Java sin cartucho y --audit");
  const spec=process.argv[watchPointerArg+1]??"";
  const names=spec.split(",");
  if(names.length>24||!names.every(s=>/^0x[0-9a-f]{1,8}$/i.test(s)))
    throw Error("--audit-pointer-targets requiere de 1 a 24 claves hexadecimales separadas por comas");
  for(const raw of names){
    const key=Number(raw),off=(key&~1)-0x08000000;
    if(off<0xc0||off+(key&1?2:4)>rom.length||(key&3)===2||watchPointerTargets.has(key))
      throw Error("Clave de código fuera de rango, desalineada o repetida");
    watchPointerTargets.set(key,{key,firstCandidate:null,occurrences:0,priorityAttempts:0,rawAttempts:0});
  }
}
let pointerWordsFound=null,rawPointerExamined=0;
function* bufferPointers(){
  // Unaligned reads turn Thumb halfwords into false pointer candidates.
  for(let off=0;off+4<=rom.length;off+=4){
    const w=rom.readUInt32LE(off);
    if(w>=0x08000000&&w<0x08000000+rom.length&&(w&3)!==2)yield w;
  }
}
function pointers(){
  // Use the adapter's iterable directly; Rhino can recurse through yield*.
  return typeof rom.gbaPointerWords==="function"?rom.gbaPointerWords():bufferPointers();
}
if(watchPointerTargets.size){
  pointerWordsFound=0;
  for(const w of pointers()){
    pointerWordsFound++;
    const row=watchPointerTargets.get(w);
    if(row){row.firstCandidate??=pointerWordsFound;row.occurrences++;}
  }
}
const resourceAudit=process.argv.indexOf("--resource-audit");
if(resourceAudit!==-1){
  const output=process.argv[resourceAudit+1];
  if(!output||output.startsWith("--"))throw new Error("Falta el archivo de --resource-audit");
  const report=require("./crt-resource-audit").audit(rom);
  fs.writeFileSync(output,JSON.stringify(report,null,2)+"\n",{flag:"wx"});
}
if (javaPos >= 0 && !javaDir) throw new Error("Falta el directorio de --java-dir");

const profileArg = process.argv.indexOf("--profile");
if (profileArg !== -1 && !process.argv[profileArg + 1]) throw new Error("Falta el archivo de --profile");
const profile = profileArg === -1 ? null :
  JSON.parse(fs.readFileSync(process.argv[profileArg + 1], "utf8"));
if (profile !== null && (!profile || typeof profile !== "object" ||
    !Array.isArray(profile.seeds) || !Array.isArray(profile.relocations))) {
  throw new Error("El perfil requiere los arrays seeds y relocations");
}
const rootedFastSetCli=process.argv.includes("--typed-rooted-bios-fastset-copy")?
  require("./rooted-fastset-cli"):null;
if(rootedFastSetCli){
  if(typeof process.versions?.node!=="string")throw Error("La prueba CpuFastSet requiere Node");
  rootedFastSetCli.validate(process.argv.slice(2),profile,{javaDir,noCartridge,auditPath});
}
// Experimental registration of a bounded local target. It does not
// rewrite the guest transfer or extend PC/data authority.
const proveThumbAddPcSlice=process.argv.includes("--thumb-add-pc-unpublished-trial");
if(proveThumbAddPcSlice){
  if(typeof process.versions?.node!=="string"||!javaDir||!noCartridge||!profile||
      Object.keys(profile).length!==2||profile.seeds.length||profile.relocations.length)
    throw Error("La prueba Thumb ADD-PC requiere Node, Java sin cartucho y perfil vacío");
  if(process.env.GBA2APK_ADD_PC_STAGE!==path.dirname(path.resolve(javaDir))||
      path.basename(javaDir)!=="trial"||
      !path.basename(process.env.GBA2APK_ADD_PC_STAGE).startsWith(".gba-addpc-stage-"))
    throw Error("La prueba interna Thumb ADD-PC requiere la salida temporal de la validación");
}
const closedCalledThumb=closedCalledThumbCli?.prepare(rom,closedCalledThumbOptions,profile)??null;
const calledThumbStage=closedCalledThumb?.evidence?require("./thumb-called-crt-stage"):null;
const calledThumbPrepared=calledThumbStage?.prepare(rom,closedCalledThumb.evidence)??null;
const closedThumbCli=process.argv.includes("--closed-thumb-startup-recovery")?
  require("./closed-thumb-recovery-cli.js"):null;
const closedThumbDirs=closedThumbCli?.validate(process.argv.slice(2),profile);
// This Node-only experiment changes only pointer guesses, not authoritative
// roots, emitted data, or source-role discovery. An absent proof is inert.
const closedCrtCopyFlag="--closed-startup-crt-copy";
const closedCrtElfFlag="--closed-startup-crt-elf",trustedElfHashFlag="--trusted-elf-sha256";
const closedCrtElf=process.argv.includes(closedCrtElfFlag);
const closedCrtCli=(closedCrtElf||process.argv.includes(closedCrtCopyFlag))?require("./closed-startup-crt-cli.js"):null;
const closedDataFenceFlag=closedCrtElf?closedCrtElfFlag:closedCrtCli?closedCrtCopyFlag:"--closed-startup-data-fence";
let closedCrtPrepared=null,closedCrtReport=null;
let closedDataFence=null,closedDataFenceReport=null;
if(process.argv.includes(closedDataFenceFlag)){
  const args=process.argv.slice(2);
  if(typeof process.versions?.node!=="string"||!/^[1-9][0-9]{0,2}$/.test(args[1])||
      maxBlocks>256||!profile||Object.keys(profile).length!==2||
      profile.seeds.length||profile.relocations.length)
    throw Error(closedDataFenceFlag+" requiere Node, perfil vacío y presupuesto de 1 a 256");
  const options=new Map();
  for(let i=2;i<args.length;i++){
    const k=args[i];
    if(options.has(k))throw Error("Opción duplicada en "+closedDataFenceFlag);
    if(k==="--no-cartridge")options.set(k,true);
    else if(([closedDataFenceFlag,"--java-dir","--profile","--audit"].includes(k)||
        (closedCrtElf&&k===trustedElfHashFlag))&&
        args[i+1]&&!args[i+1].startsWith("--"))options.set(k,args[++i]);
    else throw Error("Opción incompatible con "+closedDataFenceFlag+": "+k);
  }
  if(options.size!==(closedCrtElf?6:5))throw Error(closedDataFenceFlag+
    " requiere --java-dir, --no-cartridge, --profile y --audit"+(closedCrtElf?" y "+trustedElfHashFlag:""));
  const evidencePath=options.get(closedDataFenceFlag);
  let evidenceText;
  if(!closedCrtElf){
    const stat=fs.statSync(evidencePath);
    if(!stat.isFile()||stat.size>65536)throw Error("Mapa de datos fuera del límite");
    evidenceText=fs.readFileSync(evidencePath,"utf8");
  }
  if(closedCrtCli){
    closedCrtCli.outputs(javaDir,auditPath);
    closedCrtPrepared=closedCrtElf?closedCrtCli.prepareElf(rom,evidencePath,options.get(trustedElfHashFlag)):
      closedCrtCli.prepare(rom,evidenceText);
    closedCrtReport=closedCrtPrepared.report??null;
    closedDataFence=closedCrtPrepared.fence??null;
    if(closedDataFence)closedDataFenceReport={status:"certified",blocked:0};
  }else{
    closedDataFence=require("./closed-startup-data-fence.js").inspect(rom,JSON.parse(evidenceText));
    closedDataFenceReport={status:closedDataFence?"certified":"unproved",blocked:0};
  }
}
if(calledThumbPrepared?.fence){
  closedDataFence=calledThumbPrepared.fence;
  closedDataFenceReport={status:"certified-called-thumb",blocked:0};
}
function fencedPointerInstruction(a,thumb){
  if(!closedDataFence)return false;
  const off=a-ROM_BASE;
  // Match the decoder's BL pair, including its suffix. Neither a suffix on
  // its own nor a prefix followed by a non-suffix consumes four bytes.
  const span=!thumb?4:off>=0&&off+4<=erasedTail&&
      (romU16(off)&0xf800)===0xf000&&(romU16(off+2)&0xf800)===0xf800?4:2;
  if(!closedDataFence.intersects(a,span))return false;
  closedDataFenceReport.blocked++;
  return true;
}
// The host CLI can retire a proven BIOS ARM vector additively after the
// ordinary budget settles. Profile overlays and the staged Factory shim
// keep their previous behavior; the Factory does not bundle this verifier.
const explicitRomArmIrq=process.argv.includes("--reserve-rom-arm-irq");
const suppressRomArmIrq=process.argv.includes("--no-reserve-rom-arm-irq");
if(explicitRomArmIrq&&suppressRomArmIrq)throw Error("Opciones de reserva IRQ ROM incompatibles");
const hostEmptyProfile=typeof process.versions?.node==="string"&&profile!==null&&
  profile.seeds.length===0&&profile.relocations.length===0&&Object.keys(profile).length===2;
const reserveRomArmIrq=javaDir&&noCartridge&&!suppressRomArmIrq&&(explicitRomArmIrq||
  hostEmptyProfile&&rom.includes("\xfc\x7f\x00\x03",0,"latin1"));
const reserveDirectFrontier=process.argv.includes("--reserve-direct-frontier");
const reserveThumbFrontier=process.argv.includes("--reserve-direct-frontier-thumb");
const reserveThumbReturns=process.argv.includes("--reserve-direct-frontier-thumb-returns");
if(reserveThumbReturns&&!reserveThumbFrontier)
  throw Error("--reserve-direct-frontier-thumb-returns requiere --reserve-direct-frontier-thumb");
const reserveCpuSetFrontier=process.argv.includes("--reserve-direct-frontier-cpuset");
if(reserveCpuSetFrontier&&!reserveDirectFrontier)
  throw Error("--reserve-direct-frontier-cpuset requiere --reserve-direct-frontier");
if(reserveThumbFrontier&&!reserveDirectFrontier)
  throw Error("--reserve-direct-frontier-thumb requiere --reserve-direct-frontier");
if(reserveDirectFrontier&&(!noCartridge||!javaDir||!auditPath||!profile||
    profile.seeds.length||profile.relocations.length||Object.keys(profile).some(k=>k!=="seeds"&&k!=="relocations")))
  throw Error("--reserve-direct-frontier requiere Java sin cartucho, --audit y perfil vacío");
let directFrontierAudit=null;
const rootedInitArg=process.argv.includes("--rooted-init-walkers");
if(rootedInitArg&&(!noCartridge||!javaDir||!auditPath||!profile||
    profile.seeds.length||profile.relocations.length||Object.keys(profile).some(k=>k!=="seeds"&&k!=="relocations")))
  throw Error("--rooted-init-walkers requiere Java sin cartucho, --audit y perfil vacío");
const rootedInitModule=rootedInitArg?require("./constructor-walker-cfg"):null;
const rootedInitProof=rootedInitModule?.prove(rom);
const rootedInitSites=new Map((rootedInitProof?.plans??[]).map(plan=>[plan.site,plan]));
const emittedInitSites=new Set();
const detachedCodeArg=process.argv.indexOf("--startup-code-trace");
if(detachedCodeArg!==-1&&(!noCartridge||!process.argv[detachedCodeArg+1]))
  throw new Error("--startup-code-trace requiere traza y modo sin cartucho");
if(noCartridge && (!javaDir || !profile))
  throw new Error("--no-cartridge requiere salida Java y un perfil explícito");
const recordCursorArg=process.argv.includes("--record-cursors");
if(recordCursorArg&&!noCartridge)throw new Error("--record-cursors requiere modo sin cartucho");
const recordModule=recordCursorArg?require("./record-cursor-lowering"):null;
const recordPlans=recordModule?recordModule.find(rom):[], recordHeaders=new Map(),recordRows=new Map();
recordPlans.forEach((p,i)=>{recordHeaders.set(p.header,i);recordRows.set(p.row,i);});
const monoGlyphArg=process.argv.includes("--mono-glyphs");
if(monoGlyphArg&&!noCartridge)throw new Error("--mono-glyphs requiere modo sin cartucho");
const monoGlyphModule=monoGlyphArg?require("./mono-glyph-lowering"):null;
const monoGlyphPlans=monoGlyphModule?monoGlyphModule.find(rom):[],monoGlyphRows=new Map();
monoGlyphPlans.forEach((p,i)=>monoGlyphRows.set(p.site,i));
const armNulText=monoGlyphModule?monoGlyphModule.findNulArm(rom):[],armNulLoads=new Map(),armNulRows=new Map();
armNulText.forEach((p,i)=>{armNulLoads.set(p.site,i);armNulRows.set(p.glyphSite,i);});
const armNulCatalogues=new Map();
for(const p of armNulText)for(const c of p.catalogues)armNulCatalogues.set(c.site,armNulCatalogues.size);

const monoPacked=monoGlyphModule?monoGlyphModule.findPacked(rom):[],monoPackedSites=new Map(monoPacked.map((p,i)=>[p.site,i]));
const monoTextPlans=monoGlyphModule?monoGlyphModule.findText(rom,monoGlyphPlans):[],monoTextLoads=new Map();
monoTextPlans.forEach((p,i)=>monoTextLoads.set(p.site,i));
const localArmDispatchArg=process.argv.includes("--local-arm-dispatch");
if(localArmDispatchArg&&!noCartridge)throw new Error("--local-arm-dispatch requiere modo sin cartucho");
const boundedArmSwitchArg=process.argv.includes("--arm-bounded-switch");
if(boundedArmSwitchArg&&(!noCartridge||!javaDir))
  throw new Error("--arm-bounded-switch requiere Java sin cartucho");
const rootedArmSwitchArg=process.argv.includes("--arm-rooted-switch");
const stagedRelativeArmCases=process.argv.includes("--arm-rooted-switch-staged-cases");
const stagedSignedArmWords=process.argv.includes("--arm-rooted-switch-staged-signed-words");
if(stagedSignedArmWords&&!stagedRelativeArmCases)
  throw new Error("--arm-rooted-switch-staged-signed-words requiere --arm-rooted-switch-staged-cases");
if(stagedRelativeArmCases&&!rootedArmSwitchArg)
  throw new Error("--arm-rooted-switch-staged-cases requiere --arm-rooted-switch");
if(rootedArmSwitchArg&&(!noCartridge||!javaDir||boundedArmSwitchArg||localArmDispatchArg||
    ["--cpu-checkpoints","--irq-scalar-boundaries","--irq-timer-mmio-boundaries","--irq-mixed-timer-prefix","--workram-beat-accounting",
     "--experimental-scoped-leaf","--cart-fetch-timing"].some(flag=>process.argv.includes(flag))))
  throw new Error("--arm-rooted-switch requiere Java ordinario sin cartucho ni otros escaneos ARM");
const rootedArmSwitchProof=rootedArmSwitchArg?require("./rooted-arm-switch-proof"):null;
const localArmModule=localArmDispatchArg||boundedArmSwitchArg||rootedArmSwitchArg?require("./local-arm-dispatch"):null;
let rootedArmSwitchAudit=null;
const rootedSwitchAdverse=[];
function noteRootedSwitchAdverse(source,target){
  if(rootedSwitchAdverse.length<=100000)rootedSwitchAdverse.push({source,target});
}
const boundedArmSwitches=boundedArmSwitchArg?localArmModule.findBoundedSwitches(rom):[];
const boundedArmSwitchSites=new Map(boundedArmSwitches.map((p,i)=>[p.site,i]));
function noteBoundedArmThumbVeneer(source,target){
  if((target&3)!==0)return;
  for(const p of boundedArmSwitches){
    if(target>p.start&&target<=p.transfer){
      if(!p.thumbInteriorVeneers)p.thumbInteriorVeneers=new Map();
      p.thumbInteriorVeneers.set(source,target);
    }
  }
}
const localArmPlans=localArmDispatchArg?localArmModule.find(rom):[],localArmLoads=new Map();
const scriptRecordsModule=noCartridge&&javaDir?require("./script-records"):null;
const worldLayoutModule=noCartridge&&javaDir?require("./world-layout"):null;
const worldLayout=worldLayoutModule?.prepare(rom);
const countedPairSwitchPools=new Map();
const countedPairTemplate=noCartridge&&javaDir?require("./counted-pair-template").prepare(rom,countedPairSwitchPools):null;
const scriptRecords=scriptRecordsModule?.prepare(rom,worldLayout?.plans);
const thumbEnumModule=noCartridge&&javaDir?require("./thumb-enum-tables"):null;
const thumbEnums=thumbEnumModule?.prepare(rom,worldLayout?.plans);
const localThumbModule=noCartridge&&javaDir?require("./local-thumb-dispatch"):null;
const localThumbPlans=[],localThumbLoads=new Map(),guardedThumbTransfers=new Set();
const localThumbHelpers=[],localThumbHelperLoads=new Map();
function registerThumbHelper(h){
  let i=localThumbHelperLoads.get(h.load);
  if(i===undefined&&localThumbHelpers.length<64){
    i=localThumbHelpers.length;
    localThumbHelpers.push({calls:new Map(),signed:h.signed});localThumbHelperLoads.set(h.load,i);
  }
  return i;
}
const localArmPublishers=new Map();
localArmPlans.forEach((p,i)=>{
  localArmLoads.set(p.site,i);
  if(p.publisher)localArmPublishers.set(p.publisher.site,i);
});
const cartFetchTiming=process.argv.includes("--cart-fetch-timing");
const workramBeatAccounting=process.argv.includes("--workram-beat-accounting");
const cpuCheckpoints=process.argv.includes("--cpu-checkpoints");
const irqScalarBoundaries=process.argv.includes("--irq-scalar-boundaries");
const irqTimerMmioBoundaries=process.argv.includes("--irq-timer-mmio-boundaries");
const observeArmCallRefill=process.argv.includes("--observe-arm-call-refill");
const observeArmBranchRefill=process.argv.includes("--observe-arm-branch-refill");
const observeBackwardBranchRefill=process.argv.includes("--observe-backward-branch-refill");
const observeThumbBranchRefill=process.argv.includes("--observe-thumb-branch-refill");
const observeHalfwordBusTiming=process.argv.includes("--observe-halfword-bus-timing");
const observeHalfwordBoundaries=process.argv.includes("--observe-halfword-boundaries");
const mixedTimerPrefix=process.argv.includes("--irq-mixed-timer-prefix");
if(mixedTimerPrefix&&!irqTimerMmioBoundaries)
  throw Error("--irq-mixed-timer-prefix requiere --irq-timer-mmio-boundaries");
const scopeArg=process.argv.indexOf("--experimental-scoped-leaf");
const iwramByteCopyTiming=process.argv.includes("--iwram-byte-copy-timing");
if(observeBackwardBranchRefill&&!(observeArmBranchRefill||observeThumbBranchRefill))
  throw Error("--observe-backward-branch-refill requiere refill de rama ARM o Thumb");
if(observeArmCallRefill&&!observeArmBranchRefill)
  throw new Error("--observe-arm-call-refill requiere --observe-arm-branch-refill");
if((observeThumbBranchRefill||observeArmBranchRefill)&&!observeHalfwordBusTiming)
  throw new Error("El refill ARM/Thumb requiere --observe-halfword-bus-timing");
if(observeHalfwordBusTiming&&(!observeHalfwordBoundaries||workramBeatAccounting||strictHighCpuReads))
  throw new Error("--observe-halfword-bus-timing requiere --observe-halfword-boundaries sin otro modelo de bus");
if(observeHalfwordBoundaries&&(!javaDir||!noCartridge||!cartFetchTiming||cpuCheckpoints||
    irqScalarBoundaries||irqTimerMmioBoundaries||iwramByteCopyTiming||scopeArg!==-1))
  throw new Error("--observe-halfword-boundaries requiere Java sin cartucho, --cart-fetch-timing y una partición independiente");
if(iwramByteCopyTiming&&(scopeArg!==-1||irqTimerMmioBoundaries||irqScalarBoundaries))
  throw new Error("--iwram-byte-copy-timing es incompatible con el alcance de hojas o las particiones IRQ experimentales");
if(irqTimerMmioBoundaries&&scopeArg!==-1)
  throw new Error("--irq-timer-mmio-boundaries y --experimental-scoped-leaf son incompatibles");
if(irqTimerMmioBoundaries&&(!javaDir||!noCartridge||!cartFetchTiming||cpuCheckpoints||irqScalarBoundaries))
  throw new Error("--irq-timer-mmio-boundaries requiere Java sin cartucho y --cart-fetch-timing, sin otra partición experimental");
if(iwramByteCopyTiming&&(!javaDir||!noCartridge||cartFetchTiming||cpuCheckpoints))
  throw new Error("--iwram-byte-copy-timing requiere Java sin cartucho ni otros modelos de ciclo");
let iwramByteCopyTimedSites=0;

if(irqScalarBoundaries&&(!javaDir||!noCartridge||!cartFetchTiming||cpuCheckpoints))
  throw new Error("--irq-scalar-boundaries requiere Java sin cartucho y --cart-fetch-timing");

if(strictHighCpuReads&&(cpuCheckpoints||scopeArg!==-1||wramBase||wramTrial||workramBeatAccounting||closedCalledThumbCli))
  throw Error("--strict-high-cpu-reads no puede combinar rutas experimentales de ejecución");
if(workramBeatAccounting&&(!javaDir||!noCartridge||!cartFetchTiming||cpuCheckpoints||scopeArg!==-1||wramBase||wramTrial))
  throw Error("--workram-beat-accounting requiere temporización de cartucho sin ROM ni otras pruebas de registro");

if(cpuCheckpoints&&(!javaDir||cartFetchTiming))
  throw new Error("--cpu-checkpoints requiere Java sin temporización de fetch de cartucho");

if(cartFetchTiming&&!javaDir)throw new Error("--cart-fetch-timing requiere salida Java");
if(scopeArg!==-1&&(!noCartridge||!javaDir||cartFetchTiming||cpuCheckpoints||detachedCodeArg!==-1||
     profile.seeds.length||profile.relocations.length||profile.observed?.length||
     !process.argv[scopeArg+1]||process.argv[scopeArg+1].startsWith("--")))
  throw new Error("--experimental-scoped-leaf requiere salida Java sin cartucho, modo ordinario y perfil vacío");

const biosVisualArg=process.argv.includes("--bios-visual");
if(biosVisualArg&&!noCartridge)throw new Error("--bios-visual requiere modo sin cartucho");
if((typedCountedBiosArg||typedDescriptorBiosArg||typedArmDescriptorBiosArg||typedBackwardBiosArg)&&(!biosVisualArg||!noCartridge||!javaDir||!auditPath||
    !profile||profile.seeds.length||profile.relocations.length||Object.keys(profile).some(k=>k!=="seeds"&&k!=="relocations")))
  throw Error("Las opciones de datos BIOS tipados requieren BIOS visual, Java sin cartucho, auditoría y perfil vacío");
const typedCountedBiosOwners=new Map();
const biosVisualModule=biosVisualArg?require("./bios-visual-lowering"):null;
const biosVisualPlans=[],biosVisualSites=new Map(),biosVisualVeneers=[],biosVeneerSites=new Map();
const smallCopies=biosVisualModule?.smallCopies(rom);
const biosKnownVeneers=biosVisualModule?biosVisualModule.veneers(rom):new Map();
let biosVisualBytes=0;
function registerBiosVisual(plan){
    const i=biosVisualPlans.length;
    biosVisualPlans.push(plan);biosVisualBytes+=plan.data.length;
    return i;
}
function lowerBiosVisual(off,thumb,n){
    if(!biosVisualModule)return null;
    const key=off*2+Number(thumb);
    const service=thumb?(romU16(off)&255):((romU32(off)>>>16)&255);
    const local=n>=((service===0x0c||service===0x10)?3:2);
    const direct=biosVisualSites.get(key);
    if(direct&&(local||direct.guarded))return direct.code;
    const knownWrapper=biosKnownVeneers.get(key);
    const branches=thumb&&!knownWrapper?biosVisualModule.directBranches(rom,off,service):null;
    if(!branches&&(local||thumb&&!knownWrapper)){
        const plan=biosVisualModule.inspect(rom,off,thumb,!local);
        if(plan&&(!plan.direct||!knownWrapper)&&biosVisualPlans.length<128&&biosVisualBytes+plan.data.length<=0x40000){
            const i=registerBiosVisual(plan),guarded=!!plan.direct;
            if((typedCountedBiosArg||typedDescriptorBiosArg||typedArmDescriptorBiosArg||typedBackwardBiosArg)&&!guarded)typedCountedBiosOwners.set(i,ROM_BASE+off+Number(thumb));
            const code=`NativeBiosVisual.${guarded?"direct":"apply"}${i}(g);`;
            biosVisualSites.set(key,{code,guarded});
            return code;
        }
    }
    if(biosVeneerSites.has(key))return `NativeBiosVisual.veneer${biosVeneerSites.get(key)}(g);`;
    const proof=knownWrapper||branches;
    if(!proof||!proof.rows.length||biosVisualPlans.length+proof.rows.length>128||
       biosVisualBytes+proof.rows.reduce((n,r)=>n+r.plan.data.length,0)>0x40000)return null;
    const i=biosVisualVeneers.length;
    biosVeneerSites.set(key,i);
    const rows=proof.rows.map(r=>({link:r.link,index:registerBiosVisual(r.plan)}));
    biosVisualVeneers.push({thumb,p:off,service:proof.service,direct:proof.direct,rows});
    return `NativeBiosVisual.veneer${i}(g);`;
}
const typedCrtArg=process.argv.includes("--typed-crt");
if(typedCrtArg&&!noCartridge)throw new Error("--typed-crt requiere modo sin cartucho");
const typedCrtScalarGain=process.argv.includes("--typed-crt-scalar-gain");
if(typedCrtScalarGain&&(!typedCrtArg||!javaDir||!auditPath))
  throw new Error("--typed-crt-scalar-gain requiere Java sin cartucho, --typed-crt y --audit");
const typedCrtPaletteSentinel=process.argv.includes("--typed-crt-palette-sentinel");
if(typedCrtPaletteSentinel&&(!typedCrtArg||!javaDir||!auditPath))
  throw new Error("--typed-crt-palette-sentinel requiere Java sin cartucho, --typed-crt y --audit");
const typedCrtOversizeLegacy=process.argv.includes("--typed-crt-oversize-legacy");
if(typedCrtOversizeLegacy&&(!typedCrtArg||!javaDir||!auditPath))
  throw new Error("--typed-crt-oversize-legacy requiere Java sin cartucho, --typed-crt y --audit");
const typedCrtToncPacked=process.argv.includes("--typed-crt-tonc-packed");
if(typedCrtToncPacked&&(!typedCrtArg||!javaDir||!auditPath))
  throw new Error("--typed-crt-tonc-packed requiere Java sin cartucho, --typed-crt y --audit");
const typedCrtNewlibHeader=process.argv.includes("--typed-crt-newlib-header");
const typedCrtNewlibBins=process.argv.includes("--typed-crt-newlib-bins");
if((typedCrtNewlibHeader||typedCrtNewlibBins)&&(!typedCrtArg||!javaDir||!auditPath))
  throw new Error("Las opciones Newlib requieren Java sin cartucho, --typed-crt y --audit");
const thumbCrtCallbacks=typedCrtArg?require("./thumb-crt-callbacks"):null;
const thumbCrtCallbackSites=thumbCrtCallbacks?thumbCrtCallbacks.collect(rom):new Map();
const thumbGnuStartupCopy=typedCrtArg?require("./thumb-gnu-startup-copy"):null;
const thumbGnuStartupPlans=thumbGnuStartupCopy?.collect(rom,{
  experimentalScalarGain:typedCrtScalarGain,experimentalPaletteSentinel:typedCrtPaletteSentinel,
  experimentalOversizeLegacy:typedCrtOversizeLegacy,experimentalToncPacked:typedCrtToncPacked,
  experimentalNewlibHeader:typedCrtNewlibHeader,experimentalNewlibBins:typedCrtNewlibBins})??[];
const thumbGnuStartupGuard=thumbGnuStartupPlans.length?thumbGnuStartupCopy.guard(thumbGnuStartupPlans):null;
const auditedGnuStartupRows=auditPath&&thumbGnuStartupCopy?thumbGnuStartupCopy.describe(rom):[];
const auditedGnuLoadSites=new Set(auditedGnuStartupRows.map(row=>row.site));
const mode3Copy=typedCrtArg?require("./mode3-bitmap-copies"):null;
const mode3Bitmaps=mode3Copy?.collect(rom);

const typedCrtBooleanBytes=process.argv.includes("--typed-crt-boolean-bytes");
if(typedCrtBooleanBytes&&(!typedCrtArg||!noCartridge||!javaDir||scopeArg!==-1))
  throw Error("--typed-crt-boolean-bytes requiere Java sin cartucho, --typed-crt y sin alcance experimental");
const typedCrt=typedCrtArg?require("./crt-resource-audit").closedPlans(rom,true,typedCrtBooleanBytes):[];
const crtBanks=typedCrt.flatMap(group=>group.rows.flatMap(r=>r.bank?[r.bank]:[]));
const inlineAscii=scalarModule?.inlineAllocatedAscii(rom,crtBanks);
const levelCurves=scalarModule?.levelCurves(rom);
const decimalPairs=typedCrtArg?require("./decimal-pair-copy").decimalPairCopy(rom,crtBanks,inlineAscii?.plans):null;
const packedTilePairs=typedCrtArg?require("./packed-tile-pair-copy").packedTilePairCopy(rom,crtBanks):null;
const vramUploadModule=typedCrtArg?require("./vram-tile-uploads"):null;
const vramUploads=vramUploadModule?.vramTileUploads(rom,crtBanks);
const partialPalettes=typedCrtArg?require("./bgr555-partial-palette").partialBgr555(rom,crtBanks):null;
const normalGamePak=typedCrtArg?require("./crt-resource-audit").normalGamePakProbe(rom,crtBanks):null;
const compactGlyphs=typedCrtArg?require("./crt-resource-audit").clippedPackedGlyphRows(rom,crtBanks):null;
const erasedSlotScan=noCartridge?require("./crt-resource-audit").classicErasedSlotProbe(rom):null;
const ordinaryCartMode=noCartridge?require("./crt-resource-audit").ordinaryCartModeProbe(rom):null;
const gbfsArchiveLookup=noCartridge?require("./gbfs-archive-lookup").classicGbfsLookup(rom):null;
const gbfsMemberLookup=gbfsArchiveLookup?require("./gbfs-member-lookup").classicGbfsMembers(rom,gbfsArchiveLookup):null;
const gbfsEffect=gbfsMemberLookup?require("./gbfs-effect-catalog").gbfsEffectCatalog(rom,gbfsMemberLookup,crtBanks):null;
const maxmodDirectoryModule=gbfsEffect?.eventBankOwners.length?require("./maxmod-mas-directory"):null;
const maxmodDirectory=maxmodDirectoryModule?.prepare(rom,gbfsEffect.eventBankOwners);
const maxmodInstrumentModule=maxmodDirectory?.instrumentFunctions?.size?require("./maxmod-mas-instrument"):null;
const maxmodInstrument=maxmodInstrumentModule?.prepare(rom,maxmodDirectory,crtBanks);
const maxmodSampleModule=maxmodDirectory?.sampleFunctions?.size?require("./maxmod-mas-sample"):null;
const maxmodSample=maxmodSampleModule?.prepare(rom,maxmodDirectory,crtBanks);
const maxmodPitchModule=noCartridge?require("./maxmod-pitch"):null;
const maxmodPitch=maxmodPitchModule?.prepare(rom,crtBanks);
const maxmodEffectMemory=crtBanks.length?require("./maxmod-effect-memory").prepare(rom,crtBanks):null;
const maxmodPcmModule=gbfsEffect?.eventBankOwners.length?require("./maxmod-msl-pcm"):null;
const maxmodPcm=maxmodPcmModule?.prepare(rom,gbfsEffect.eventBankOwners,crtBanks);
const scopedStrings=scalarModule?.scopedStringCopies(rom,crtBanks)??{copies:[],strings:[]};
const stringResources=(pointerCopies?.plans.flatMap(p=>p.strings)??[]).concat(directText,scopedStrings.strings);
const initRanges=typedCrtArg?require("./crt-resource-audit").initializeRanges(rom):[];
const rangeSites=new Map(initRanges.map((p,i)=>[p.site,i]));
const armStartupBanks=typedCrtArg?require("./crt-resource-audit").proveArmStartupBanks(rom,initRanges):[];
const ramMixerTables=noCartridge&&javaDir?require("./ram-mixer-tables").prepare(rom,armStartupBanks):null;
const ramMixerPcmModule=noCartridge&&javaDir?require("./ram-mixer-pcm"):null;
const ramMixerPcm=ramMixerPcmModule?.prepare(rom,armStartupBanks);
const armBankSites=new Map(),crtWordSites=new Map();
for(const [i,p] of armStartupBanks.entries()){
  if(!p.wordLoop){
    if(!armBankSites.has(p.site))armBankSites.set(p.site,[]);
    armBankSites.get(p.site).push(i);continue;
  }
  for(const [site,store] of [[p.site,false],[p.site+2,true]]){
    if(!crtWordSites.has(site))crtWordSites.set(site,[]);
    crtWordSites.get(site).push({i,store});
  }
}
const typedCall=new Map(),typedRow=new Map();
typedCrt.forEach((p,i)=>{typedCall.set(p.call,i);typedRow.set(p.call-8,i);});
const crtForwarders=[];
for(const plan of typedCrt)for(const row of plan.rows)
  for(const f of row.forwarders||[])crtForwarders.push(f);
const crtRelocs=[];
for(const f of crtForwarders){
  crtRelocs.push({rom:f.source.toString(16),iwram:(f.thumb&~1).toString(16),len:"2",thumb:true});
  crtRelocs.push({rom:(f.source+4).toString(16),iwram:f.arm.toString(16),len:"8",thumb:false});
}
const crtKeys=new Map(crtRelocs.map(r=>[parseInt(r.iwram,16)|Number(r.thumb),
  {rom:parseInt(r.rom,16),len:parseInt(r.len,16)}]));
const emittedCrtKeys=new Set();
const armNopSites=new Map();
if(profile&&profile.armNopSites!==undefined){
  if(!javaDir||!Array.isArray(profile.armNopSites)||profile.armNopSites.length>32)
    throw new Error("armNopSites requiere salida Java y hasta 32 sitios comprobados");
  for (const site of profile.armNopSites) {
    const from=Number(site.rom), to=Number(site.iwram), p=from-0x08000000;
    const valid=profile.relocations.some(r=>!r.thumb&&to===from+Number(r.iwram)-Number(r.rom)&&
      from>=Number(r.rom)&&from+8<=Number(r.rom)+Number(r.len));
    if(!Number.isInteger(from)||!Number.isInteger(to)||p<0xc0||p+8>rom.length||
        ((from|to)&3)||to<0x03000000||to>=0x03007ffc||!valid||armNopSites.has(to)||
        ((rom.readUInt32LE(p)&0xff000000)>>>0)!==0xea000000)
      throw new Error("Variante ARM B/NOP fuera de la reubicación comprobada");
    armNopSites.set(to,{from,opcode:rom.readUInt32LE(p)});
  }
}
const pcmArg=process.argv.indexOf("--pcm-observations");
if(pcmArg!==-1&&(!noCartridge||!process.argv[pcmArg+1]))
  throw new Error("--pcm-observations requiere un archivo de traza y modo sin cartucho");
const pcmModule=noCartridge?require("./pcm-lowering"):null;
const pcmEvidence=pcmArg!==-1?fs.readFileSync(process.argv[pcmArg+1],"utf8"):pcmModule?.discover(rom);
const pcm=(pcmArg!==-1||pcmEvidence)?pcmModule.prepare(rom,pcmEvidence):null;
const videoArg=process.argv.indexOf("--video-observations");
if(videoArg!==-1&&(!noCartridge||!process.argv[videoArg+1]))
  throw new Error("--video-observations requiere un archivo de traza y modo sin cartucho");
const videoModule=noCartridge?require("./video-lowering"):null;
const videoEvidence=videoArg!==-1?fs.readFileSync(process.argv[videoArg+1],"utf8"):videoModule?.discover(rom);
const video=(videoArg!==-1||videoEvidence)?videoModule.prepare(rom,videoEvidence,{verifyLayout:videoArg===-1}):null;
const paletteCopyArg=process.argv.indexOf("--copy16-palette-trace");
if(paletteCopyArg!==-1&&(!noCartridge||!process.argv[paletteCopyArg+1]))
  throw new Error("--copy16-palette-trace requiere traza y modo sin cartucho");
const paletteCopy=paletteCopyArg===-1?null:require("./palette-copy-lowering").prepare(rom,
  JSON.parse(fs.readFileSync(process.argv[paletteCopyArg+1],"utf8")));
const tileCopyArg=process.argv.indexOf("--copy32-video-trace");
if(tileCopyArg!==-1&&(!noCartridge||!process.argv[tileCopyArg+1]))
  throw new Error("--copy32-video-trace requiere traza y modo sin cartucho");
const tileCopy=tileCopyArg===-1?null:require("./tile-copy-lowering").prepare(rom,profile,
  JSON.parse(fs.readFileSync(process.argv[tileCopyArg+1],"utf8")));
const startupFlag=process.argv.includes("--startup-data")||detachedCodeArg!==-1;
if(startupFlag&&!noCartridge)throw new Error("--startup-data requiere modo sin cartucho");
const startup=startupFlag?require("./startup-data-lowering").prepare(rom,
  detachedCodeArg===-1?null:JSON.parse(fs.readFileSync(process.argv[detachedCodeArg+1],"utf8")),profile):null;
const irqBoot=noCartridge&&process.argv.includes("--irq-bootstrap")?require("./irq-bootstrap-lowering").prepare(rom,profile):null;
const cpuSetBank=irqBoot?require("./cpuset-bank-audit"):null;
const cpuSetPlans=cpuSetBank?cpuSetBank.installable(rom):[];
const cpuSetSites=new Map();
for(const [i,p] of cpuSetPlans.entries()){
  if(!cpuSetSites.has(p.wrapper))cpuSetSites.set(p.wrapper,[]);
  cpuSetSites.get(p.wrapper).push(i);
}
const dmaArmModule=irqBoot?require("./dma-arm-bank"):null;
const dmaArm=dmaArmModule?dmaArmModule.prepare(rom):null;
const thumbLoopBankModule=dmaArm&&dmaArm.plans.length?require("./thumb-copy-loop-bank"):null;
const thumbLoopBank=thumbLoopBankModule?thumbLoopBankModule.prepare(rom,dmaArm):null;
const compressedSpritesModule=noCartridge&&biosVisualModule?require("./compressed-sprite-sheets"):null;
const compressedSprites=compressedSpritesModule?compressedSpritesModule.prepare(rom):null;
if(compressedSprites)compressedSprites.raw=compressedSpritesModule.prepareRaw(rom);
const heapLzModule=noCartridge&&biosVisualModule?require("./heap-lz77-assets"):null;
const heapLz=heapLzModule?heapLzModule.prepare(rom,worldLayout?.tileSources):null;
const windowModule=noCartridge?require("./window-layout"):null;
const windowBorderModule=noCartridge?require("./window-border-tiles"):null;
const windowBorder=windowBorderModule?.prepare(rom);
const windowLayout=windowModule?windowModule.prepare(rom):null;
const windowDecor=windowModule?windowModule.prepareDecorations(rom):null;
const windowTemplates=windowModule?windowModule.prepareTemplates(rom):null;
const windowFonts=windowModule?windowModule.prepareFonts(rom):null;
const bgLayerModule=noCartridge?require("./bg-layer-layout"):null;
const bgLayer=bgLayerModule?bgLayerModule.prepare(rom):null;
const bgTilemaps=bgLayerModule?bgLayerModule.prepareTilemaps(rom):null;
const saveSectionModule=noCartridge?require("./save-section-layout"):null;
const saveSections=saveSectionModule?saveSectionModule.prepare(rom):null;
const sramMedia=saveSectionModule?.prepareSramMedia(rom);
const oamModule=noCartridge?require("./oam-template"):null;
const oamTemplate=oamModule?oamModule.prepare(rom):null;
const objModule=noCartridge?require("./obj-pivot-layout"):null;
const objPivot=objModule?.prepare(rom),objAllocationSizes=objModule?.allocationSizes(rom);
const objPixelDimensions=objModule?.pixelDimensions(rom);
const sineLowering=noCartridge?require("./q8-sine-lowering"):null;
const q8Sine=sineLowering?.prepare(rom),q12Sine=sineLowering?.prepareQ12(rom);
const paletteBufferModule=noCartridge?require("./palette-buffer-copy"):null;
const lumaSites=paletteBufferModule?paletteBufferModule.prepareGray(rom):null;
const fadeColors=paletteBufferModule?paletteBufferModule.prepareFadeColors(rom):null;
const indexedFade=paletteBufferModule?paletteBufferModule.prepareIndexedFadeColors(rom):null;
const thumbCallbacks=noCartridge?require("./thumb-callback-catalog"):null;
const taskFlowTargets=new Set(),taskWriters=new Map(),
    taskCallbackTargets=thumbCallbacks?.discoverTaskTargets(rom,taskFlowTargets,taskWriters)??new Set();
const boundedAllocatedStates=thumbCallbacks?.boundedAllocatedStates(rom,taskWriters);
const publishedActorCatalog=thumbCallbacks?.publishedActorCatalog(rom);
const stackCallbackCopies=thumbCallbacks?.stackCallbackCopies(rom);
const effectCallbacks=thumbCallbacks?.effectCallbacks(rom);
const serializerCallbacks=thumbCallbacks?.serializerCallbacks(rom);
const serializerPacketLengths=thumbCallbacks?.serializerPacketLengths(rom,serializerCallbacks);
if(thumbCallbacks)for(const phase of [thumbCallbacks.nestedPhaseCallbacks(rom),thumbCallbacks.timedPhaseCallbacks(rom)])
for(const [outer,rows] of phase.nested){
  if([outer,...rows].some(a=>effectCallbacks.banks.has(a)))continue;
  for(const a of [outer,...rows])effectCallbacks.banks.set(a,phase.banks.get(a));
  for(const [site,plan] of phase.sites)if(plan.base===outer&&!effectCallbacks.sites.has(site)){
    effectCallbacks.sites.set(site,plan);
    if(plan.half!==undefined)(effectCallbacks.half??=new Map()).set(plan.half,phase.half.get(plan.half));
  }
  for(const a of rows)for(const target of phase.banks.get(a))effectCallbacks.targets.add(target);
  (effectCallbacks.nested??=new Map()).set(outer,rows);
}
let actorWaitModule=null,actorWaitArms=[],phaseDelayModule=null,phaseDelayRows=[];
if(thumbCallbacks){
  const phaseChain=require("./thumb-phase-chain").prepare(rom);
  for(const [base,rows] of phaseChain.banks){
    if(effectCallbacks.banks.has(base))continue;
    for(const [site,plan] of phaseChain.sites)if(plan.base===base&&!effectCallbacks.sites.has(site)){
      effectCallbacks.banks.set(base,rows);effectCallbacks.sites.set(site,plan);
      for(const target of rows)effectCallbacks.targets.add(target);
    }
  }
  if(noCartridge&&javaDir&&[...phaseChain.sites.values()].some(p=>p.phaseCount===5)){
    phaseDelayModule=require("./thumb-phase-delay-table");
    phaseDelayRows=phaseDelayModule.prove(rom,phaseChain);
  }
  if(javaDir&&[...phaseChain.sites.values()].some(p=>p.provedPhase)){
    actorWaitModule=require("./actor-wait-countdown");
    actorWaitArms=actorWaitModule.proveArms(rom,phaseChain);
  }
}
const specialVarsRows=scriptRecords?.plans.flatMap(p=>[...p.coordinatePrefixes.values()].flatMap(x=>x.high))??[];
const specialVarsModule=specialVarsRows.length?require("./script-special-vars"):null;
const specialCallRows=scriptRecords?.plans.flatMap(p=>[...p.coordinatePrefixes.values()].flatMap(x=>x.callRow?[x.callRow]:[]))??[];
const specialCallModule=specialCallRows.length?require("./script-special-call"):null;
const specialCallInfo=new Map(specialCallRows.map(row=>[row.offset,row]));
function specialCallCandidates(varCells){
  if(!specialCallModule)return [];
  const vars=new Map(varCells.map(c=>[c.cursor-3,c.addr]));
  return specialCallModule.discover(rom,specialCallRows).filter(c=>{
    const row=specialCallInfo.get(c.offset);
    return row.prior.every((a,i)=>vars.get(a)===c.arguments[i]);
  });
}
// Early roots nominate ordinary native code only. No script bytes or table
// cell are granted until the later complete ownership fence and installed reads.
const specialCallRoots=specialCallModule?
  specialCallCandidates(specialVarsModule.prepare(rom,specialVarsRows,()=>false).cells)
    .flatMap(c=>[specialCallInfo.get(c.offset).target,c.callback]):[];
const stagedEffectsModule=specialCallRoots.length?require("./script-staged-effects"):null;
const stagedEffects=stagedEffectsModule?.discover(rom,specialCallRows.map(c=>({
  offset:c.offset+3,runner:c.runner,base:c.base,end:c.end
})))??[];
const directWaits=new Map();
scriptRecords?.plans.forEach(p=>p.coordinatePrefixes.forEach(x=>{
  if(x.messageWait)directWaits.set(x.messageWait.offset,x.messageWait);
}));
const directMessages=stagedEffects.flatMap(c=>{
  const source=c.messageCandidate,owner=specialCallInfo.get(c.offset-3);
  return source&&owner?[{direct:true,parent:source.offset,source:source.source,handler:source.target-1,
    runner:c.runner,ctx:owner.ctx,base:c.base,end:c.end}]:[];
});
const waitRoots=directMessages.flatMap(r=>{
  const w=directWaits.get(r.parent+5);
  return w?[w.target,w.yieldTarget]:[];
});
const messageTailModule=waitRoots.length?require("./script-message-tail"):null;
const messageTails=messageTailModule?.discover(rom,directMessages.flatMap(owner=>{
  const wait=directWaits.get(owner.parent+5);
  const priorDelay=stagedEffects.find(c=>c.messageCandidate?.offset===owner.parent)?.records.find(r=>r.kind==="wait-frames");
  return wait&&priorDelay?[{...owner,wait,priorDelay}]:[];
}))??[];
const scriptMovementModule=messageTails.length?require("./script-object-movement-proof"):null;
const scriptMovementCandidates=messageTails.flatMap(t=>{
  const request={apply:t.frontier,wait:t.frontier+7,runner:t.runner,base:t.base,end:t.end};
  const proof=scriptMovementModule.prove(rom,request,()=>false);
  return proof&&proof.action.staticCallers?[{t,request,proof}]:[];
});
const scriptMovementNext=scriptMovementCandidates.length?require("./script-movement-next"):null;
const followingMovements=scriptMovementNext?.discover(rom,scriptMovementCandidates.map(({t,proof})=>({
  previous:proof,runner:t.runner,base:t.base,end:t.end
})))??[];
const laterMovementCandidates=followingMovements.flatMap(n=>{
  if(!n.movementRequest)return [];
  const proof=scriptMovementModule.prove(rom,n.movementRequest,()=>false);
  return proof&&proof.action.staticCallers?[{n,proof}]:[];
});
const scriptMovementRead=scriptMovementCandidates.length?require("./script-movement-read"):null;
const scriptMovementMask=scriptMovementRead?require("./script-movement-mask"):null;
const maskBankProofs=scriptMovementMask?.prove(rom,scriptMovementCandidates.map(({proof})=>proof))??[];
const scriptMaskBankAt=a=>maskBankProofs.some(p=>a>=p.base&&a<p.base+64);
const movementReadCandidates=scriptMovementRead?.prove(rom,[...scriptMovementCandidates,...laterMovementCandidates].map(({proof})=>proof))??[];
const scriptMovementSpawn=laterMovementCandidates.length?require("./script-movement-spawn"):null;
const spawnCandidates=laterMovementCandidates.flatMap(({n,proof})=>{
  const effect=stagedEffects.find(c=>c.base===n.base&&c.end===n.end&&c.runner===n.runner&&
    messageTails.some(t=>t.frontier===n.predecessor-7&&t.parent===c.messageCandidate?.offset));
  const priorDelay=effect?.records.find(x=>x.kind==="wait-frames");
  if(!priorDelay)return [];
  const requests=scriptRecords.plans.flatMap(p=>[...p.coordinatePrefixes.entries()].flatMap(([coordinateRoot,x])=>
    x.callRow?.offset===effect.offset-3&&x.callRow.runner===n.runner&&x.callRow.base===n.base&&x.callRow.end===n.end?
      [{previous:proof,priorDelay,runner:n.runner,base:n.base,end:n.end,coordinateRoot}]:[]));
  const found=scriptMovementSpawn.discover(rom,requests,worldLayout.plans);
  if(!found.length||!found.every(c=>c.owner.events===found[0].owner.events&&
    c.owner.objectRow===found[0].owner.objectRow&&c.owner.id===found[0].owner.id&&c.offset===found[0].offset))return [];
  return [{n,proof,row:found[0],launch:specialCallInfo.get(effect.offset-3)}];
});
const scriptSpawnFork=spawnCandidates.length?require("./script-spawn-fork"):null;
const spawnForks=spawnCandidates.flatMap(c=>{
  const fork=scriptSpawnFork.discover(rom,{spawn:c.row,movement:c.proof});
  return fork?[{c,fork}]:[];
});
const postForkWaitModule=spawnForks.length?require("./script-post-fork-wait"):null;
const postForkWaits=spawnForks.map(x=>postForkWaitModule.discover(rom,{fork:x.fork,spawn:x.c.row}));
const compactMessageModule=postForkWaits.some(Boolean)?require("./script-compact-message"):null;
const compactCandidates=postForkWaits.flatMap(pause=>pause?scriptRecords.plans.flatMap(plan=>{
  const e=plan.engine;
  if(e.base!==pause.base||e.end!==pause.end||e.runner!==pause.runner)return [];
  const compact=compactMessageModule.discover(rom,{catalog:e.catalog,wait:pause});
  return compact?[{plan,compact,pause}]:[];
}):[]);
const compactCloseModule=compactCandidates.length?require("./script-compact-close"):null;
const compactCloses=compactCandidates.flatMap(({compact, pause})=>{
  const close=compactCloseModule.discover(rom,{compact,wait:pause});
  return close?[{compact,close}]:[];
});
const compactTextSources=compactCandidates.map(({compact:c})=>({
  kind:"compact",parent:c.parent,child:c.child,source:c.source,handler:c.messageHandler,
  runner:c.runner,base:c.base,end:c.end,cart:c.cart,childCursor:c.childCursor,continuation:c.continuation
}));
const scriptMapMovement=spawnForks.length?require("./script-map-movement-proof"):null;
const mapMovementCandidates=spawnForks.flatMap(x=>x.fork.children.flatMap(child=>{
  const request={apply:child.start,wait:child.wait,runner:x.fork.runner,base:x.fork.base,end:x.fork.end,
    previous:x.c.proof,owner:x.c.row.owner,worldPlans:worldLayout.plans};
  const proof=scriptMapMovement.prove(rom,request,()=>false);
  return proof?[{x,child,request,proof}]:[];
}));
const mapMovementReads=scriptMovementRead?.prove(rom,mapMovementCandidates.map(c=>c.proof))??[];
const mapMovementRoots=mapMovementCandidates.flatMap(c=>[
  c.child.returnTarget,...c.proof.action.handlers.flatMap(h=>[...h.entries,h.init|1,h.tick|1])
]);
const postCloseForkModule=compactCloses.length?require("./script-post-close-fork"):null;
const postCloseForks=compactCloses.flatMap(z=>{
  const candidates=spawnForks.filter((x,i)=>postForkWaits[i]?.frontier===z.compact.parent&&
    x.fork.base===z.close.base&&x.fork.end===z.close.end&&x.fork.runner===z.close.runner);
  if(candidates.length!==1)return [];
  const x=candidates[0],fork=postCloseForkModule.discover(rom,{close:z.close,fork:x.fork,movement:x.c.proof});
  return fork?[{z,x,fork}]:[];
});
const pairedWalkModule=postCloseForks.length?require("./script-paired-walk-proof"):null;
const pairedWalks=postCloseForks.flatMap(f=>{
  const prior=mapMovementCandidates.filter(y=>y.x===f.x);
  if(prior.length!==2||!["id","arena","mapSlot","mapNumber","mapGroup"].every(k=>prior[0].proof.object[k]===prior[1].proof.object[k]))return [];
  return f.fork.children.flatMap(child=>{
    const proof=pairedWalkModule.prove(rom,{child,priorMap:prior[0].proof,previous:f.x.c.proof},()=>false);
    return proof?[{f,child,proof}]:[];
  });
});
const pairedMovementReads=scriptMovementRead?.prove(rom,pairedWalks.flatMap(x=>x.proof.streams))??[];
const animatedDoorModule=postCloseForks.length?require("./script-animated-door"):null;
const animatedDoors=postCloseForks.flatMap(f=>{
  const d=animatedDoorModule.discover(rom,{fork:f.fork,movement:f.x.c.proof});
  return d?[{f,d}]:[];
});
const postDoorWalks=animatedDoors.flatMap(z=>{
  const maps=mapMovementCandidates.filter(m=>m.x===z.f.x);
  if(maps.length!==2||!["id","arena","mapSlot","mapNumber","mapGroup"].every(k=>maps[0].proof.object[k]===maps[1].proof.object[k]))return [];
  const walk=pairedWalkModule.provePostDoor(rom,{door:z.d,priorMap:maps[0].proof,previous:z.f.x.c.proof},()=>false);
  if(!walk)return [];
  const close=animatedDoorModule.discoverClose(rom,{opening:z.d,walk,priorMap:maps[0].proof,readers:z.f.fork.readers});
  return [{z,walk,close}];
});
const doorMovementReads=scriptMovementRead?.prove(rom,postDoorWalks.flatMap(y=>y.walk.streams))??[];
const postDoorStateModule=postDoorWalks.some(x=>x.close)?require("./script-post-door-state"):null;
const postDoorStates=postDoorWalks.flatMap(x=>{
  if(!x.close)return [];
  const e=x.z.f.z.compact;
  const previousMessage=compactCandidates.find(y=>y.compact===e),engine=previousMessage?.plan.engine,catalog=engine?.catalog;
  const state=postDoorStateModule.discover(rom,{close:x.close,catalog});
  return state?[{x,state,catalog,engine,timing:previousMessage.pause}]:[];
});
const mapTransitionModule=postDoorStates.length?require("./script-map-transition"):null;
const transitionTailModule=mapTransitionModule?require("./script-transition-tail"):null;
const orientationModule=mapTransitionModule?require("./script-map-entry-orientation"):null;
const lifecycleStateModule=mapTransitionModule?require("./script-lifecycle-state"):null;
const lifecycleWalkModule=lifecycleStateModule?require("./script-lifecycle-walk"):null;
const lifecyclePlacementModule=lifecycleWalkModule?require("./script-lifecycle-placement"):null;
const lifecycleClearModule=lifecyclePlacementModule?require("./script-lifecycle-clear"):null;
const lifecycleMusicModule=lifecycleClearModule?require("./script-lifecycle-music"):null;
const dialogueRivalModule=lifecycleMusicModule?require("./script-dialogue-rival-walk"):null;
const dialogueReleaseModule=dialogueRivalModule?require("./script-dialogue-release"):null;
const objectChoiceModule=dialogueReleaseModule?require("./script-object-choice-proof"):null;
const starterConfirmModule=objectChoiceModule?require("./script-starter-confirm-walk"):null;
const starterDispatchModule=starterConfirmModule?require("./script-starter-choice-branch"):null;
const starterYesNoModule=starterDispatchModule?require("./script-choice-yesno"):null;
const starterResultsModule=starterYesNoModule?require("./script-choice-results"):null;
const starterHideModule=starterResultsModule?require("./script-starter-hide-portrait"):null;
const starterRemoveModule=starterHideModule?require("./script-starter-remove"):null;
const starterPostModule=starterRemoveModule?require("./script-starter-post-owner"):null;
const starterAcquisitionModule=starterPostModule?require("./script-starter-acquisition"):null;
const starterGiveModule=starterAcquisitionModule?require("./script-starter-give"):null;
const starterRewardModule=starterGiveModule?require("./script-starter-reward"):null;
const starterRivalApproachModule=starterRewardModule?require("./script-starter-rival-approach"):null;
const starterRivalDialogueModule=starterRivalApproachModule?require("./script-starter-rival-dialogue"):null;
const starterRivalRemovalModule=starterRivalDialogueModule?require("./script-rival-removal-proof"):null;
const starterRivalReleaseModule=starterRivalRemovalModule?require("./script-starter-rival-release"):null;
const starterRivalTriggerModule=starterRivalReleaseModule?require("./script-rival-field-trigger"):null;
const starterRivalInitialMotionModule=starterRivalTriggerModule?require("./script-rival-battle-initial-motion"):null;
const starterRivalBattleTextModule=starterRivalInitialMotionModule?require("./script-rival-battle-compact-owner"):null;
const starterRivalOakFaceModule=starterRivalBattleTextModule?require("./script-rival-battle-oak-face"):null;
const starterRivalBattleDispatchModule=starterRivalOakFaceModule?require("./script-rival-battle-dispatch"):null;
const starterRivalFinalApproachModule=starterRivalBattleDispatchModule?require("./script-rival-battle-final-approach"):null;
const starterTrainerParserModule=starterRivalFinalApproachModule?require("./script-trainer-parser"):null;
const trainerChildMusicModule=starterTrainerParserModule?require("./script-trainer-child-music"):null;
const trainerChildQuestModule=starterTrainerParserModule?require("./script-trainer-child-quest-state"):null;
const trainerEncounterModule=starterTrainerParserModule?require("./script-trainer-encounter"):null;
const trainerTransitionRowModule=trainerEncounterModule?require("./trainer-transition-row"):null;
const trainerStrengthModule=trainerTransitionRowModule?require("./trainer-transition-strength"):null;
const trainerTransitionLutModule=trainerTransitionRowModule?require("./trainer-transition-lut"):null;
const trainerTransitionPhaseModule=trainerTransitionLutModule?require("./trainer-transition-phases"):null;
const trainerTransitionEffectModule=trainerTransitionPhaseModule?require("./trainer-transition-effect"):null;
const trainerWindowEffectModule=trainerTransitionEffectModule?require("./trainer-window-effect"):null;
const battleSpriteTemplateModule=trainerTransitionPhaseModule?require("./battle-sprite-template-copy"):null;
const battleScanlineDescriptorModule=battleSpriteTemplateModule?require("./battle-scanline-descriptor"):null;
const battleWindowLayoutModule=battleScanlineDescriptorModule?require("./battle-window-layout"):null;
const battleTextboxModule=battleWindowLayoutModule?require("./battle-bg-textbox-proof"):null;
const trainerTransitionPrimaryTypeModule=trainerTransitionPhaseModule?require("./trainer-transition-primary-type"):null;
const trainerTransitionPrimaryRampModule=trainerTransitionPrimaryTypeModule?require("./trainer-transition-primary-ramp"):null;
const trainerBattleMusicModule=trainerTransitionRowModule?require("./trainer-battle-music"):null;
const starterBufferModule=starterRewardModule?require("./script-starter-buffer-copy"):null;
const starterFanfareModule=starterRewardModule?require("./starter-fanfare-table"):null;
let starterDirections=null;
const originalMapTransitions=postDoorStates.flatMap(q=>{
  const warp=mapTransitionModule.discover(rom,{prior:q.state,worldPlans:worldLayout.plans});
  if(!warp)return [];
  const tail=transitionTailModule.discover(rom,{warp,catalog:q.catalog});
  const orientation=orientationModule.discover(rom,{warp,state:q.state,engine:q.engine,
    worldPlans:worldLayout.plans,previous:q.x.z.f.x.c.proof});
  const lifecycle=lifecycleStateModule.discover(rom,{warp,state:q.state,engine:q.engine,
    worldPlans:worldLayout.plans});
  const maps=mapMovementCandidates.filter(m=>m.x===q.x.z.f.x);
  const walk=lifecycle&&maps.length===2?lifecycleWalkModule.discover(rom,{entry:lifecycle,warp,
    previous:q.x.z.f.x.c.proof,priorMap:maps[0].proof,worldPlans:worldLayout.plans},()=>false):null;
  const placement=walk?lifecyclePlacementModule.discover(rom,{walk,warp,
    previous:q.x.z.f.x.c.proof,worldPlans:worldLayout.plans}):null;
  const paired=placement?pairedWalks.filter(y=>y.f===q.x.z.f).map(y=>y.proof):[];
  const continuation=placement?lifecycleClearModule.discover(rom,{placement,walk,warp,state:q.state,
    previous:q.x.z.f.x.c.proof,paired,worldPlans:worldLayout.plans},()=>false):null;
  const music=continuation?lifecycleMusicModule.discover(rom,{stages:continuation,state:q.state,warp}):null;
  const dialogue=music?compactMessageModule.discover(rom,{catalog:q.catalog,after:music}):null;
  const dialogueClose=dialogue?compactCloseModule.discover(rom,{compact:dialogue,wait:q.timing,after:music}):null;
  const delay=dialogueClose?.records[1],secondWait=delay?.kind==="wait-frames"?{
    base:dialogueClose.base,end:dialogueClose.end,runner:dialogueClose.runner,half:q.timing.half,
    offset:delay.offset,frontier:dialogueClose.frontier,records:[delay],targets:[delay.target,dialogueClose.targets[2]]
  }:null;
  const secondText=secondWait?compactMessageModule.discover(rom,{catalog:q.catalog,wait:secondWait}):null;
  const secondClose=secondText?compactCloseModule.discover(rom,{compact:secondText,wait:secondWait}):null;
  const rival=secondClose?dialogueRivalModule.discover(rom,{close:secondClose,compact:secondText,
    priorClose:dialogueClose,continuation,previous:q.x.z.f.x.c.proof},()=>false):null;
  const third=rival?compactMessageModule.discover(rom,{catalog:q.catalog,movement:rival}):null;
  const fourth=third?compactMessageModule.discover(rom,{catalog:q.catalog,previousMessage:third}):null;
  const terminal=fourth?dialogueReleaseModule.discover(rom,{third,fourth,state:q.state,engine:q.engine}):null;
  const pairRecords=terminal?compactMessageModule.linkedRecords(third,fourth,terminal):null;
  const choice=pairRecords?objectChoiceModule.discover(rom,{world:worldLayout,engine:q.engine,destination:warp.destination}):null;
  const confirm=choice&&walk&&rival?starterConfirmModule.discover(rom,{choice,oak:walk.proof,prior:rival,
    previous:q.x.z.f.x.c.proof,world:worldLayout,
    directions:starterDirections??=require("./sprite-animations").directions(rom,publishedActorCatalog?.sites)},()=>false):null;
  const selection=confirm?starterDispatchModule.discover(rom,{confirm,choice,engine:q.engine,lifecycle}):null;
  const possible=selection?.branches.map(branch=>({branch,menu:starterYesNoModule.discover(rom,{engine:q.engine,root:branch.target})}))??[];
  const prompts=possible.length===3&&possible.every(({menu})=>menu&&["child","cart","standardSite","runner"]
    .every(k=>menu[k]===possible[0].menu[k]))?possible.map(x=>{
      const result=starterResultsModule.discover(rom,{engine:q.engine,prompt:x.menu});
      const hideNo=result?starterHideModule.discover(rom,{choice,results:result,answer:0}):null;
      const hideYes=result?starterHideModule.discover(rom,{choice,results:result,answer:1}):null;
      const noTail=hideNo?starterResultsModule.noTail(rom,{engine:q.engine,results:result,hide:hideNo}):null;
      const remove=hideYes?starterRemoveModule.discover(rom,{hide:hideYes,placement,engine:q.engine},()=>false):null;
      const custody=remove?starterPostModule.discover(rom,{choice,dispatch:selection,remove}):null;
      const narration=custody?compactMessageModule.discover(rom,{catalog:q.catalog,removed:custody}):null;
      const tail=narration?starterAcquisitionModule.discover(rom,{custody,compact:narration,lifecycle,state:q.state},()=>false):null;
      const give=tail?starterGiveModule.discover(rom,{engine:q.engine,yes:result,choice,prior:tail}):null;
      const reward=give?starterRewardModule.discover(rom,{give,catalog:q.catalog}):null;
      const nickname=reward?starterResultsModule.nicknameNo(rom,{engine:q.engine,reward},()=>false):null;
      const approach=nickname&&rival&&continuation?starterRivalApproachModule.discover(rom,
        {nickname,prior:rival,phases:continuation,previous:q.x.z.f.x.c.proof,catalog:q.catalog}):null;
      const rivalDialogue=approach&&selection&&placement?starterRivalDialogueModule.discover(rom,
        {approach,selection,placement,catalog:q.catalog,decode:require("./menu-text-lowering").decode}):null;
      return {...x,result,hideNo,hideYes,noTail,remove,custody,narration,tail,give,reward,nickname,approach,rivalDialogue,rivalPlacement:placement,rivalEngine:q.engine,rivalPrevious:q.x.z.f.x.c.proof};
    }):[];
  const linked=pairRecords?{third,fourth,terminal,pairRecords,choice,confirm,selection,prompts,catalog:q.catalog}:null;
  return [{q,warp,tail,orientation,lifecycle,walk,placement,continuation,music,dialogue,dialogueClose,secondText,secondClose,rival,linked}];
});
const starterGiveRequests=[...new Map(originalMapTransitions.flatMap(x=>
  x.linked?.prompts.flatMap(({give})=>give?[[give.offset,give]]:[])??[])).values()];
const starterGrowthModule=starterGiveRequests.length?require("./starter-species-growth"):null;
const starterGrowth=starterGrowthModule?.prepare(rom,starterGiveRequests);
const starterMovesModule=starterGiveRequests.length===1?require("./script-starter-moves"):null;
const starterMovePlan=starterMovesModule?.discover(rom,{give:starterGiveRequests[0]});
const starterMoveSites=starterMovePlan?starterMovesModule.sites(starterMovePlan):null;
const starterExperienceModule=starterGiveRequests.length===1?require("./starter-experience-proof"):null;
const starterExperiencePlan=starterExperienceModule?.discover(rom,{give:starterGiveRequests[0]});
const starterExperienceSites=starterExperiencePlan?starterExperienceModule.sites(starterExperiencePlan):null;
const starterLevelModule=starterExperiencePlan?require("./starter-level-read-proof"):null;
const starterLevelPlan=starterLevelModule?.discover(rom,{give:starterGiveRequests[0],experience:starterExperiencePlan,includeCalc:true});
const starterLevelSites=starterLevelPlan?starterLevelModule.sites(starterLevelPlan):null;
const starterOriginModule=starterGiveRequests.length===1?require("./starter-origin-version"):null;
const starterOriginPlan=starterOriginModule?.discover(rom,{give:starterGiveRequests[0]});
const starterOriginSites=starterOriginPlan?starterOriginModule.sites(starterOriginPlan):null;
const starterTailModule=starterGiveRequests.length?require("./starter-species-tail"):null;
const starterTailPlans=[],starterTailSites=new Map();
for(const phase of ["friendship","ability"]){
  const selection=starterTailModule?.prepare(rom,starterGiveRequests,phase);
  if(!selection)continue;
  const base=starterTailPlans.length;
  for(const [a,c] of selection.sites)starterTailSites.set(a,c.replace(/NativeStarterSpeciesTail\.read(\d+)/,(_,i)=>"NativeStarterSpeciesTail.read"+(base+Number(i))));
  starterTailPlans.push(...selection.plans);
}
const starterDexModule=starterGiveRequests.length?require("./starter-national-dex"):null;
const starterDex=starterDexModule?.prepare(rom,starterGiveRequests);
const starterStatsModule=starterGiveRequests.length===1?require("./script-starter-stats"):null;
const starterStatsPlan=starterStatsModule?.discover(rom,{give:starterGiveRequests[0],includeNature:true});
const starterStatsSites=starterStatsPlan?starterStatsModule.sites(starterStatsPlan):null;
const portraitRequests=originalMapTransitions.flatMap(x=>{
  const choice=x.linked?.confirm&&x.linked.choice,pic=choice?.shared.portrait;
  return pic?[{command:pic.target,selectors:choice.rows.map(r=>r.records[3].operands[1])}]:[];
});
const portraitAssetsModule=portraitRequests.length?require("./portrait-assets"):null;
const portraitAssets=portraitAssetsModule?.prepare(rom,portraitRequests);
const portraitOamModule=portraitAssets?.plans.length?require("./portrait-oam"):null;
const portraitOam=portraitOamModule?.prepare(rom,portraitAssets.plans);
const portraitWeatherModule=portraitAssets?.plans.length?require("./portrait-weather-copy"):null;
const portraitWeather=portraitWeatherModule?.prepare(rom,portraitAssets.plans);
const portraitCleanupReceipts=originalMapTransitions.flatMap(x=>x.linked?.prompts.flatMap(m=>
  [m.hideNo,m.hideYes].filter(Boolean))??[]);
const portraitCleanupModule=portraitCleanupReceipts.length?require("./portrait-cleanup"):null;
const portraitCleanup=portraitCleanupModule?.prepare(rom,portraitCleanupReceipts);
const lifecycleWalkReads=scriptMovementRead?.prove(rom,originalMapTransitions.flatMap(c=>c.walk?[c.walk.proof,...(c.continuation?.walks.map(y=>y.stream)??[]),...(c.rival?[c.rival.stream]:[]),...(c.linked?.confirm?[c.linked.confirm.stream]:[]),
  ...(c.linked?.prompts.flatMap(p=>p.approach?.streams??[])??[])]:[]))??[];
const scriptMovementEffect=laterMovementCandidates.length?require("./script-movement-effect"):null;
const movementEffectCandidates=laterMovementCandidates.flatMap(({proof})=>movementReadCandidates.filter(c=>
  c.site===proof.task.read&&c.source===proof.movement.start&&c.action===proof.movement.action)
  .map(movementRead=>({proof,movementRead})));
const effectNominations=scriptMovementEffect?.prepare(rom,movementEffectCandidates,()=>false);
const movementEffectRoots=effectNominations?.targets??[];
const movementRoots=[...scriptMovementCandidates,...laterMovementCandidates].flatMap(({proof:p})=>[
  p.apply.handler,p.wait.handler,p.wait.continuation,p.task.callback,p.action.dispatcher|1,...p.action.states
]);
const extendedTextSources=originalMapTransitions.flatMap(({dialogue,secondText,linked})=>[dialogue,secondText,linked?.third,linked?.fourth].filter(Boolean).map(c=>({
  kind:"compact",extended:true,parent:c.parent,child:c.child,source:c.source,handler:c.messageHandler,
  runner:c.runner,base:c.base,end:c.end,cart:c.cart,childCursor:c.childCursor,continuation:c.continuation
})));
const choiceTextSources=originalMapTransitions.flatMap(c=>c.linked?.prompts.map(({menu})=>
  ({...menu.messageSource,objectChoice:true}))??[]);
const postTextSources=originalMapTransitions.flatMap(c=>c.linked?.prompts.flatMap(({narration:q,tail})=>q&&tail?[{
  kind:"compact",postRemove:true,parent:q.parent,child:q.child,source:q.source,handler:q.messageHandler,
  runner:q.runner,base:q.base,end:q.end,cart:q.cart,childCursor:q.childCursor,continuation:q.continuation
}]:[])??[]);
const menuTextModule=noCartridge?require("./menu-text-lowering"):null;
const starterRewardTextByReceipt=new Map(),starterFieldByReceipt=new Map(),starterRivalTextByReceipt=new Map();
if(menuTextModule)for(const {q,linked} of originalMapTransitions){
  const field=objectChoiceModule?.interactionContext(rom,linked?.choice),previous=q.x.z.f.x.c.launch;
  if(!field||!previous||!["base","end","runner"].every(k=>field[k]===previous[k]))continue;
  for(const [pi,{reward,rivalDialogue}] of (linked?.prompts??[]).entries()){
    const proposal=menuTextModule.directRewardMessage(reward,{...previous,ctx:field.ctx});
    if(proposal){
      starterRewardTextByReceipt.set(reward,proposal);
      starterFieldByReceipt.set(reward,field);
      if(pi===0&&rivalDialogue&&menuTextModule.directRivalMessage){
        const buffer=starterBufferModule.prepareRival(rom,rivalDialogue,()=>false);
        const proof=buffer&&menuTextModule.directRivalMessage(rivalDialogue,field,buffer);
        if(proof)starterRivalTextByReceipt.set(rivalDialogue,proof);
      }
    }
  }
}
const starterNicknameSources=originalMapTransitions.flatMap(x=>x.linked?.prompts
  .flatMap(({nickname})=>nickname?[nickname.messageSource]:[])??[]);
const starterRivalIntroSources=originalMapTransitions.flatMap(x=>x.linked?.prompts.flatMap(({rivalDialogue})=>{
  const c=rivalDialogue?.intro;
  return c?[{kind:"compact",extended:true,rivalIntro:true,parent:c.parent,child:c.child,source:c.source,
    handler:c.messageHandler,runner:c.runner,base:c.base,end:c.end,cart:c.cart,childCursor:c.childCursor,continuation:c.continuation}]:[];
})??[]);
const menuText=menuTextModule?menuTextModule.prepare(rom,windowFonts?windowFonts.plans:[],[...(scriptRecords?.messageSources??[]),...directMessages,...compactTextSources,...extendedTextSources,...choiceTextSources,...postTextSources,...starterRewardTextByReceipt.values(),...starterNicknameSources,...starterRivalIntroSources,...starterRivalTextByReceipt.values()]):null;
const separateNameData=menuText?.backgroundMessageScopes?.flatMap(g=>
  g?.rows.flatMap(r=>r.defaultSpans??[])??[])??[];
const overlapsTypedName=(site,width)=>separateNameData.some(([a,b])=>site<b&&a<site+width);
const glyphAdvances=menuTextModule?.prepareGlyphAdvances(rom);
if(glyphAdvances)for(const [site,code] of glyphAdvances.sites)menuText.sites.set(site,code);
const animationFenceModule=phaseDelayRows.length||specialVarsRows.length||worldLayout?.hasTileTransitionAssetCandidates||actorWaitArms.length||menuText?.backgroundMessageScopes?.length?
  require("./cart-interval-fence"):null;
const animationFence=animationFenceModule?.cartridgeFence(rom.length,
  {trackByteLanes:originalMapTransitions.some(x=>x.linked?.confirm)});
const indexedTaskCatalog=thumbCallbacks?.indexedTaskCatalog(rom,compressedSprites?.pairedCounts,taskWriters);
const spriteLayoutModule=noCartridge?require("./sprite-layout"):null;
const spriteLayout=spriteLayoutModule?spriteLayoutModule.prepare(rom,indexedTaskCatalog,indexedFade.plans):null;
const actorSprites=spriteLayoutModule?spriteLayoutModule.prepareActors(rom):null;
const subsprites=spriteLayoutModule?spriteLayoutModule.prepareSubsprites(rom,actorSprites.records):null;
const indexedSprites=spriteLayoutModule?spriteLayoutModule.prepareIndexedDescriptors(rom):null;
const spriteAnimationsModule=spriteLayout&&(spriteLayout.plans.length||actorSprites.records.size)?require("./sprite-animations"):null;
const spriteAnimations=spriteAnimationsModule?spriteAnimationsModule.prepare(rom,spriteLayout.plans,actorSprites.records,publishedActorCatalog.sites,compressedSprites?.raw?.stackPairs):null;
if(actorSprites&&(actorSprites.records.size||spriteLayout.plans.some(x=>[...x.rows.values()].some(r=>r.images))))
  actorSprites.images=spriteLayoutModule.prepareActorImages(rom,actorSprites.records,spriteAnimations,spriteLayout.plans);
const spriteResetModule=oamTemplate&&oamTemplate.plans.length?require("./sprite-reset-template"):null;
const spriteReset=spriteResetModule?spriteResetModule.prepare(rom,oamTemplate.plans):null;
const spritePaletteModule=noCartridge?require("./sprite-palette-catalog"):null;
const spritePalette=spritePaletteModule?spritePaletteModule.prepare(rom,compressedSprites?.plans,compressedSprites?.pairedLayouts,spriteAnimations?.frames,spriteAnimations?.pointers,spriteLayout?.effectSelectors,indexedTaskCatalog,compressedSprites?.raw?.stackPairs):null;
const frameSkinModule=noCartridge?require("./frame-skin-catalog"):null;
const frameSkin=frameSkinModule?frameSkinModule.prepare(rom):null;
const queuedTileAnimation=noCartridge?require("./queued-tile-animation").prepare(rom):null;
const paletteRows=paletteBufferModule?paletteBufferModule.prepareUnrolledRows(rom):null;
const paletteBuffer=paletteBufferModule?paletteBufferModule.prepare(rom,[...(spritePalette?spritePalette.sources:[]),...(frameSkin?frameSkin.sources:[]),...(worldLayout?.paletteSources??[])]):null;
const stackFlashLoopsModule=noCartridge?require("./stack-flash-loops"):null;
const stackFlashLoops=stackFlashLoopsModule?stackFlashLoopsModule.prepare(rom):null;
const flashCatalogModule=noCartridge?require("./flash-catalog"):null;
const flashCatalog=flashCatalogModule?flashCatalogModule.prepare(rom):null;
const stackFlash=noCartridge?require("./stack-flash-reader").prepare(rom):null;
const audioPlayersModule=noCartridge?require("./audio-player-descriptors"):null;
const audioPlayers=audioPlayersModule?audioPlayersModule.prepare(rom):null;
const songCatalogModule=audioPlayers&&audioPlayers.plans.length?require("./song-catalog"):null;
const songCatalog=songCatalogModule?songCatalogModule.prepare(rom,audioPlayers.plans):null;
const audioSequencesModule=audioPlayers&&audioPlayers.plans.length?require("./audio-sequence-template"):null;
const audioSequences=audioSequencesModule?audioSequencesModule.prepare(rom,audioPlayers.plans):null;
const mp2kModule=songCatalog&&songCatalog.plans.length?require("./mp2k-driver-lowering"):null;
const mp2k=mp2kModule?mp2kModule.prepare(rom,songCatalog.plans,audioSequences?audioSequences.plans:[]):null;
const directSoundModule=noCartridge?require("./direct-sound-tables"):null;
const directSound=directSoundModule?directSoundModule.prepare(rom):null;
const fifoOffsets=directSoundModule?.pairedFifoOffsets(rom);
const objectMethods=thumbCallbacks?thumbCallbacks.objectMethods(rom):null;
const sceneMethods=thumbCallbacks?require("./thumb-scene-methods").prepare(rom,crtBanks):null;
const thumbCallbackPlans=[], thumbCallbackSites=new Map();
const irqFields=noCartridge?require("./irq-table-lowering")(rom):null;
const mixerFields=startup&&startup.mixed?require("./mixer-table-lowering")(rom):null;
const screenMap=startup&&startup.mixed?require("./screen-map-lowering").prepare(rom):null;
const uiTextArg=process.argv.indexOf("--ui-text-trace");
if(uiTextArg!==-1&&(!noCartridge||!process.argv[uiTextArg+1]))
  throw new Error("--ui-text-trace requiere traza y modo sin cartucho");
const uiText=uiTextArg===-1?null:require("./ui-text-lowering").prepare(rom,
  JSON.parse(fs.readFileSync(process.argv[uiTextArg+1],"utf8")));
let translatedLiterals=0;
let translatedPalettes=0;
const rgbPaletteSites=new Set();
// Solo se materializan colores RGB cuando CpuSet lee una fuente y un
// destino demostrables en el mismo bloque. No se expone un lector por
// dirección de cartucho ni se empaquetan bytes arbitrarios.
function lowerPaletteTransfer(off, thumb, n, fast=false) {
  if(n<3)return null;
  const values=[],literals=[];
  const step=thumb?2:4, base=0x08000000;
  for(let i=0;i<3;i++){
    const p=off-(3-i)*step, a=base+p;
    if(p<0)return null;
    let source,rd;
    if(thumb){
      const ins=rom.readUInt16LE(p);
      if((ins&0xf800)!==0x4800)return null;
      rd=(ins>>>8)&7; source=((a+4)&~3)+(ins&255)*4;
    }else{
      const ins=rom.readUInt32LE(p)>>>0;
      if(((ins&0xff7f0000)>>>0)!==0xe51f0000)return null;
      rd=(ins>>>12)&15; source=a+8+((ins&0x800000)?1:-1)*(ins&4095);
    }
    if(rd>2||values[rd]!==undefined||(source&3)||source<base||source-base+4>rom.length)return null;
    literals.push(source);
    values[rd]=rom.readUInt32LE(source-base)>>>0;
  }
  const [source,dest,flags]=values, words=fast||!!(flags&0x04000000),count=flags&0x1fffff,
    fill=!!(flags&0x01000000);
  // FastSet operates on groups of eight words. Only type complete groups;
  // rounding remains with the original dispatcher.
  if(fast&&(count&7))return null;
  const alignment=words?4:2,len=count*alignment,readLen=fill?alignment:len;
  if((flags&0xfae00000)!==0||(source&(alignment-1))||(dest&(alignment-1))||
    !len||dest<0x05000000||dest+len>0x05000400||source<base||source-base+readLen>rom.length)return null;
  const overlaps=(a,b)=>source<b&&a<source+readLen;
  if(overlaps(base+off-3*step,base+off+step)||literals.some(a=>overlaps(a,a+4)))return null;
  const colors=[];
  for(let j=0;j<len;j+=2){
    const word=rom.readUInt16LE(source-base+(fill?(j&(alignment-1)):j));
    if(word&32768)return null; // No perder el bit reservado al round-trip.
    const rgb=shift=>{const v=(word>>>shift)&31;return (v<<3)|(v>>>2);};
    colors.push("0x"+((rgb(0)<<16)|(rgb(5)<<8)|rgb(10)).toString(16));
  }
  translatedPalettes++;
  if(auditPath)rgbPaletteSites.add(ROM_BASE+off+Number(thumb));
  return `g.installRgbPalette(0x${(dest-0x05000000).toString(16)},new int[]{${colors.join(",")}});`;
}
function readRomUnsignedScalar(off,size,companion=null){
  const aligned=off-(off&(size-1));
  if(off<0||aligned+size>rom.length)return null;
  // A PC-relative scalar occurrence may share an independently
  // proved one-hot word. Other code/asset/partial ownership never shares.
  if(animationFence){
    const a=ROM_BASE+aligned;
    if(size===4&&off===aligned&&scriptMaskBankAt(a))animationFence.shareScalar(a,size);
    else if(size===1&&companion)animationFence.protectOwnedByte(a,companion);
    else animationFence.protect(a,size);
  }
  // ARM7TDMI rotates the aligned bus value within 32 bits even for
  // an odd LDRH. No byte of the neighboring physical word is read.
  const value=size===4?rom.readUInt32LE(aligned):size===2?rom.readUInt16LE(aligned):rom.readUInt8(aligned);
  const shift=(off-aligned)*8;
  return ((value>>>shift)|(value<<((32-shift)&31)))>>>0;
}
function lowerWordLiteral(addr, rd, cond) {
  const aligned=(addr&~3)>>>0,value=readRomUnsignedScalar(addr-ROM_BASE,4);
  if(value===null)return null;
  const body=rd===15?`R[15] = 0x${((value&~3)>>>0).toString(16)}u; goto gba_dispatch;`
    :`R[${rd}] = 0x${value.toString(16)}u;`;
  translatedLiterals++;
  return {aligned,value,code:cond===14?body:`if (gba_cond(0x${cond.toString(16)}, CPSR)) { ${body} }`};
}
function lowerArmSubwordLiteral(pc,instr){
  const cond=instr>>>28,rd=(instr>>>12)&15;
  if(cond===15||rd===15)return null;
  let type,imm;
  if((instr&0x0f7f0000)===0x055f0000){ // LDRB, immediate pre-indexed, no write-back
    type=0;imm=instr&4095;
  }else if((instr&0x0f7f0090)===0x015f0090){ // ARMv4T halfword/signed immediate
    type=(instr>>>5)&3;
    if(type===0)return null;
    imm=((instr>>>4)&0xf0)|(instr&15);
  }else return null;
  const off=pc+8+(instr&0x800000?imm:-imm)-ROM_BASE;
  if(off<0||off>=rom.length)return null;
  let value;
  if(type===0||type===1){
    value=readRomUnsignedScalar(off,type===0?1:2);
    if(value===null)return null;
  }else if(type===2)value=rom.readInt8(off);
  else{
    const aligned=off&~1;
    if(aligned+2>rom.length)return null;
    value=off&1?rom.readInt8(off):rom.readInt16LE(aligned);
  }
  translatedLiterals++;
  const body=`R[${rd}] = 0x${(value>>>0).toString(16)}u;`;
  return cond===14?body:`if (gba_cond(0x${cond.toString(16)}, CPSR)) { ${body} }`;
}
function smallArmScalar(value){
  return value<=0xffff||value>=0x04000000&&value<0x04000400||value>=0x0e000000&&value<0x10000000;
}
function lowerArmMirroredScalar(off,ins,n){
  const rn=(ins>>>16)&15,rd=(ins>>>12)&15;
  if(n<2||rn>=15||rd>=15||((ins&0xff700000)>>>0)!==0xe5100000)return null;
  const add=romU32(off-4);
  if(((add&0xfffff000)>>>0)!==((0xe2800000|(rn<<16)|(rn<<12))>>>0))return null;
  const rotate=((add>>>8)&15)*2,byte=add&255,mirror=((byte>>>rotate)|(byte<<((32-rotate)&31)))>>>0;
  if(mirror!==0x02000000&&mirror!==0x04000000)return null;
  const base=armAdrTarget(romU32(off-8),ROM_BASE+off-8,rn);
  if(base===null||base<ROM_BASE+0xc0||base-ROM_BASE>=rom.length||(base&3))return null;
  const delta=(ins&0x800000?1:-1)*(ins&4095),pos=base-ROM_BASE+delta;
  if(pos<=off||(pos&3)||pos+4>rom.length||pos-off>64)return null;
  // The base-derived word is only a scalar when a local unconditional
  // branch skips it, not merely because a mirrored address points there.
  let skipped=false;
  for(let start=off+4;start<pos;start+=4){
    const branch=romU32(start);
    if((branch>>>24)!==0xea)continue;
    const end=start+8+4*((branch<<8)>>8);
    if(end>=pos+4&&end<=rom.length&&end-start<=68){skipped=true;break;}
  }
  if(!skipped||!smallArmScalar(romU32(pos)))return null;
  translatedLiterals++;
  const expected=(base+mirror)>>>0,value=romU32(pos);
  return `R[${rd}] = R[${rn}]==0x${expected.toString(16)}u ? 0x${value.toString(16)}u : gba_rw(R[${rn}]+(${delta}));`;
}
// A bounded, skipped ARM literal island may be addressed by ADR and
// read with several non-writing LDRs. Inline only each consumed scalar,
// and preserve the real address check even for alternate entry paths.
function lowerArmInlineScalar(off,ins,n){
  const field=(op,base)=>((op&0xff700000)>>>0)===0xe5100000&&((op>>>16)&15)===base,
    offset=op=>((op&0x00800000)?1:-1)*(op&4095),rn=(ins>>>16)&15,rd=(ins>>>12)&15;
  if(rn>=15||rd>=15||!field(ins,rn))return null;
  for(let k=1;k<=Math.min(n,4);k++){
    const at=off-4*k,previous=romU32(at),base=armAdrTarget(previous,ROM_BASE+at,rn);
    if(base!==null){
      const p=base-ROM_BASE,which=p+offset(ins);
      if((p&3)||(which&3)||p<0xc4||p>=at||which<0xc0||which+4>rom.length)return null;
      let valid=false;
      for(let start=p-4;start>=Math.max(0xc0,p-64);start-=4){
        const branch=romU32(start);
        if((branch>>>24)!==0xea)continue;
        const end=start+8+4*((branch<<8)>>8);
        if(end>p&&end<=at&&end-start<=68&&which>start&&which+4<=end){valid=true;break;}
      }
      if(!valid)return null;
      const value=romU32(which);
      // Scalars, MMIO and backup media addresses; arbitrary byte payloads
      // and potential code pointers are not part of this resource family.
      if(!smallArmScalar(value))return null;
      translatedLiterals++;
      return `R[${rd}] = R[${rn}]==0x${base.toString(16)}u ? 0x${value.toString(16)}u : gba_rw(R[${rn}]+(${offset(ins)}));`;
    }
    if(!field(previous,rn)||((previous>>>12)&15)>=15||((previous>>>12)&15)===rn)break;
  }
  return null;
}
// A zero immediate shift field denotes #32 for ARM LSR/ASR. Admit only
// AL word LDR [Rn, +Rm, shift] without writeback, with both registers
// established inside this bounded straight-line prefix.
function lowerArmShift32Literal(off,ins,n){
  if(((ins&0xfff00f90)>>>0)!==0xe7900000)return null;
  const shift=(ins>>>5)&3,rn=(ins>>>16)&15,rd=(ins>>>12)&15,rm=ins&15;
  if((shift!==1&&shift!==2)||rn===15||rd===15||rm===15||rn===rm)return null;
  let pointer=null,index=null,adjust=0;
  for(let k=1;k<=Math.min(n,6);k++){
    const at=off-4*k,op=romU32(at),reg=(op>>>12)&15;
    if((op>>>28)!==14||reg===15)return null;
    const form=(op&0xfffff000)>>>0;
    if(form===((0xe3a00000|(rm<<12))>>>0)&&index===null){
      const rot=((op>>>8)&15)*2,b=op&255;
      index=((b>>>rot)|(b<<((32-rot)&31)))>>>0;
    }else if(pointer===null&&reg===rn&&((op&0xff7f0000)>>>0)===0xe51f0000){
      const pool=at+8+(op&0x800000?1:-1)*(op&4095);
      if(pool<0||pool+4>rom.length||(pool&3))return null;
      pointer=romU32(pool);
      if(pointer<ROM_BASE||pointer-ROM_BASE>=rom.length)return null;
    }else if(pointer===null&&reg===rn&&((op>>>16)&15)===rn&&
        (form===(0xe2800000|(rn<<16)|(rn<<12))>>>0||
         form===(0xe2400000|(rn<<16)|(rn<<12))>>>0)){
      const rot=((op>>>8)&15)*2,b=op&255,value=((b>>>rot)|(b<<((32-rot)&31)))>>>0;
      if(value>1||Math.abs(adjust+(op&0x00800000?value:-value))>1)return null;
      adjust+=op&0x00800000?value:-value;
    }else return null;
    if(index===null||pointer===null)continue;
    const delta=shift===2&&(index>>>31)?-1:0;
    // Only a full, aligned physical word at the literal pointer. Do not
    // expose neighboring words reached by a different address derivation.
    if(adjust+delta!==0||(pointer&3))return null;
    const value=readRomUnsignedScalar(pointer-ROM_BASE,4);
    if(value===null)return null;
    const base=(pointer+adjust)>>>0;
    const dynamic=shift===1?"0":`((R[${rm}] & 0x80000000u)!=0 ? -1 : 0)`;
    translatedLiterals++;
    return `R[${rd}] = R[${rn}]==0x${base.toString(16)}u && R[${rm}]==0x${index.toString(16)}u ? 0x${value.toString(16)}u : gba_rw(R[${rn}]+${dynamic});`;
  }
  return null;
}
// A straight-line, bounded ARM slice may carry a literal address through
// a non-flag-setting ADD/SUB immediate or an unshifted MOV. A conditional
// overwrite is not assumed to happen: the original bus load remains the
// fallback whenever the effective base differs. Never seed dispatch here.
function lowerArmDerivedLiteral(off,ins,n){
  const load=op=>((op&0x0f700000)>>>0)===0x05100000;
  const preWrite=op=>((op&0xff700000)>>>0)===0xe5300000;
  const literal=op=>((op&0xff7f0000)>>>0)===0xe51f0000;
  const delta=op=>(op&0x800000?1:-1)*(op&4095);
  const rn=(ins>>>16)&15,rd=(ins>>>12)&15,condition=ins>>>28;
  const writeback=preWrite(ins);
  // This pair uses a locally initialized R4=2 and immediate shift. It is
  // not a runtime index into a retained vector of cartridge bytes.
  const indexed=ins===0xe79000a4||ins===0xe7920104;
  const actualDelta=indexed?(ins===0xe79000a4?1:8):delta(ins);
  const originalOffset=indexed?(ins===0xe79000a4?"((R[4] >> 1) & 0x7fffffffu)":"(R[4] << 2)"):`(${actualDelta})`;
  if(condition!==14||rn===15||rd===15||(!load(ins)&&!writeback&&!indexed))return null;
  // Rn==Rd is architecturally unpredictable; admit only opcodes witnessed
  // by mGBA and the existing Java model. For descending distinct-reg loads
  // also keep the exact observed opcode rather than broadening the family.
  if(writeback){
    if(rn===rd){
      if(ins!==0xe5b00000&&ins!==0xe5b00002&&ins!==0xe5300002&&ins!==0xe53000ce)return null;
    }else if(ins!==0xe5320001&&(delta(ins)<1||delta(ins)>4))return null;
  }
  let wanted=rn,adjust=0,derived=false,indexProved=!indexed;
  for(let k=1;k<=Math.min(n,8);k++){
    const at=off-4*k,op=romU32(at),cond=op>>>28,dest=(op>>>12)&15,src=(op>>>16)&15;
    if(cond===15||dest===15)return null;
    if(!indexProved){
      if(op===0xe3a04002){indexProved=true;continue;}
      if(dest===4)return null;
    }
    if(indexed&&op===0xe79000a4&&wanted===2)continue; // first exact load writes only R0
    if(literal(op)&&dest===wanted){
      const literalOff=at+8+delta(op);
      if(literalOff<0||literalOff+4>rom.length||(literalOff&3))return null;
      const pointer=romU32(literalOff);
      if(pointer<ROM_BASE||pointer-ROM_BASE>=rom.length)return null;
      if(ins===0xe53000ce&&(!derived||adjust!==206))return null;
      if(!indexProved||indexed&&(!derived||adjust!==-actualDelta))return null;
      if(!derived&&!writeback&&!indexed&&actualDelta===0)return null; // existing aligned adjacency
      const base=(pointer+adjust)>>>0,pos=base+actualDelta-ROM_BASE;
      if(indexed&&(pos&3)!==0)return null; // only the witnessed aligned lanes
      const value=readRomUnsignedScalar(pos,4);
      if(value===null)return null;
      translatedLiterals++;
      const guard=`R[${rn}]==0x${base.toString(16)}u`+(indexed?" && R[4]==2":"");
      const read=`R[${rd}] = ${guard} ? 0x${value.toString(16)}u : gba_rw(R[${rn}]+${originalOffset});`;
      // The read (and possible failure) happens before writeback. If Rn and
      // Rd are distinct, assigning Rd cannot alter the original base.
      return writeback&&rn!==rd?`${read} R[${rn}] = R[${rn}]+(${delta(ins)});`:read;
    }
    if(load(op)||preWrite(op)){
      if(dest===wanted||preWrite(op)&&src===wanted)return null;
      continue;
    }
    // Only data-processing immediate and the simple unshifted register forms
    // below; reject remaining transfers, branches, multiply, and mode changes.
    const alu=(op>>>21)&15,immediate=(op&0x02000000)!==0,
      simple=(op&0x0e000ff0)===0,
      data=immediate&&(op&0x0c000000)===0||simple&&(alu===10||alu===13);
    if(!data)return null;
    if(alu===10&&(op&0x00100000))continue; // CMP cannot write tracked register
    if(alu!==2&&alu!==4&&alu!==12&&alu!==13)return null;
    if(dest!==wanted)continue;
    if(cond!==14){
      if(alu===13&&!(op&0x00100000))continue; // runtime base guard covers the other arm
      return null;
    }
    if(op&0x00100000)return null;
    if(alu===13&&simple){wanted=op&15;if(wanted===15)return null;derived=true;continue;}
    if((alu!==2&&alu!==4)||!immediate||src===15)return null;
    const rot=((op>>>8)&15)*2,byte=op&255,value=((byte>>>rot)|(byte<<((32-rot)&31)))>>>0;
    if(value>0xff||Math.abs(adjust+(alu===2?-value:value))>0xff)return null;
    adjust+=alu===2?-value:value;wanted=src;derived=true;
  }
  return null;
}
// Propagación de una instrucción: un LDR literal seguido de LDR/LDRH/LDRB
// admite sustituir solo el campo constante, no el resto de la tabla.
// La guarda mantiene el comportamiento si el segundo opcode es otro entry.
function lowerThumbLiteralField(off, ins) {
  if (off < 2) return null;
  const type=ins&0xf800, load=rom.readUInt16LE(off-2);
  if ((load&0xf800)!==0x4800 || (type!==0x6800 && type!==0x8800 && type!==0x7800))return null;
  const rd=ins&7, rn=(ins>>>3)&7, size=type===0x6800?4:type===0x8800?2:1;
  if(rn!==((load>>>8)&7))return null;
  const literal=((off+2)&~3)+(load&255)*4;
  if(literal+4>rom.length)return null;
  const ptr=rom.readUInt32LE(literal), delta=((ins>>>6)&31)*size;
  const bank=ptr>>>24,effective=ptr+delta;
  let pos=effective-ROM_BASE;
  if(bank>=0x0a&&bank<=0x0c){
    // These Game Pak wait-state windows address the same physical bytes,
    // but keep the real bus address in the guard and the original load.
    // Do not treat the EEPROM window, a bank crossing, or the low
    // header/GPIO area as an ordinary mirrored cartridge resource.
    if(effective>>>24!==bank)return null;
    pos=effective&0x1ffffff;
    if((pos&-size)<0xca)return null;
  }
  const companion=animationFence&&size===1&&bank===8&&
      (delta===3&&ins===0x78d1||delta===4&&ins===0x7923)?
      require("./quest-log-windows").companion(rom,ROM_BASE+off,ptr,delta):null;
  const value=readRomUnsignedScalar(pos,size,companion);
  if(value===null)return null;
  translatedLiterals++;
  return {ptr,effective,literal,size,rn,rd,value,
    code:`if (R[${rn}] == 0x${ptr.toString(16)}u) { R[${rd}] = 0x${value.toString(16)}u; } else { R[${rd}] = gba_${size===4?"rw":size===2?"ldrh":"rb"}(R[${rn}]+${delta}); }`};
}
// Tabla pequeña de divisores: el índice viene del guardado y debe
// validarse; no se materializan los bytes vecinos ni un índice inválido.
function lowerThumbDivisorField(off, ins){
  if(off<6||(ins&0xfe00)!==0x5c00)return null;
  const load=rom.readUInt16LE(off-2), rn=(ins>>>3)&7, idx=(ins>>>6)&7, rd=ins&7;
  if((load&0xff00)!==(0x4800|(rn<<8))||rn===idx)return null;
  const previous=rom.readUInt16LE(off-4), source=rom.readUInt16LE(off-6);
  if((previous&0xffc7)!==(0x7880|idx)||(source&0xf800)!==0x4800
      ||((previous>>>3)&7)!==((source>>>8)&7))return null;
  const prior=((off-2)&~3)+(source&255)*4;
  const literal=((off+2)&~3)+(load&255)*4;
  if(prior+4>rom.length||literal+4>rom.length||rom.readUInt32LE(prior)!==0x0e000000)return null;
  const ptr=rom.readUInt32LE(literal), pos=ptr-0x08000000;
  if(pos<0xc0||pos+4>rom.length)return null;
  const values=[0,1,2,3].map(i=>rom.readUInt8(pos+i));
  if(new Set(values).size!==4||values.some(v=>v===0||v>32||(v&(v-1))!==0))return null;
  const choices=values.map((v,i)=>`R[${idx}]==${i} ? ${v} : `).join("");
  translatedLiterals++;
  return `R[${rd}] = R[${rn}]==0x${ptr.toString(16)}u ? (${choices}g.rb(R[${rn}]+R[${idx}])) : g.rb(R[${rn}]+R[${idx}]);`;
}


/* Sello de la generación. Medido: en la pasada caliente (215 MB de .o ya
 * cacheados) RE-GENERAR el C cuesta 21,7 s de los 29,3 s totales. Si el ROM y el
 * tope de bloques no cambian y el directorio tiene exactamente los ficheros que
 * dejamos la vez anterior, no hay nada que hacer. */
/* Directorio de unidades por prueba: boot_test (ROM sintético, 1000 bloques) y
 * rom_smoke (ROM real) escribían en el MISMO `units`, así que cada vez que se
 * alternaba entre ambas se borraba la caché de la otra y la pasada completa volvía
 * a pagar los 215 MB (medido: 7 m 47 s en vez de 30 s). argv[4] = --out <subdir>. */
const unitsName = (() => {
  const i = process.argv.indexOf("--out");
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1].replace(/[^A-Za-z0-9_-]/g, "_") : "units";
})();
const unitsDirEarly = path.join(__dirname, "generated", unitsName);
const stampFile = path.join(__dirname, "generated", unitsName + "_stamp.json");
/* Las relocaciones declaradas cambian lo generado: entran en la clave del sello,
 * si no una edición de iwram_relocs.json quedaría invisibles y el smoke seguiría
 * usando unidades viejas. */
let relocKey = "", seedKey = "";
try { relocKey = fs.readFileSync(path.join(__dirname, "iwram_relocs.json"), "utf8"); } catch (e) { relocKey = "-"; }
/* Las semillas forzadas también cambian lo generado: sin entrar en la clave,
 * editar exec_seeds.json dejaba el sello "al día" y la prueba releía unidades
 * sin los bloques nuevos (medido: 106 ms de recompilación y el mismo UNDEF). */
try { seedKey = fs.readFileSync(path.join(__dirname, "exec_seeds.json"), "utf8"); } catch (e) { seedKey = "-"; }
/* El propio generador entra en la clave: el sello anterior solo miraba ROM+tope,
 * así que editar la LÓGICA de emisión (p.ej. tope de clones, formato del master)
 * no invalidaba nada y el smoke releía unidades viejas creyendo que estaba al día. */
if (profile !== null) {
  const safeRelocs=noCartridge&&detachedCodeArg===-1?(irqBoot?irqBoot.relocs:[]):profile.relocations;
  if(noCartridge&&profile.relocations.length&&!safeRelocs.length)
    console.error("[sin-cartucho] Se probará el arranque sin las reubicaciones que aún requieren ROM");
  relocKey = JSON.stringify(safeRelocs.concat(crtRelocs));
  seedKey = JSON.stringify(profile.seeds);
}
const genKey = ["recompiler.js", "arm.js"].map(f => fs.readFileSync(path.join(__dirname, f))).map(b => crypto.createHash("sha1").update(b).digest("hex")).join("|");
const romKey = crypto.createHash("sha1").update(rom).update(`|${maxBlocks}`).update(`|${relocKey}`).update(`|${seedKey}`).update(`|${genKey}`).digest("hex");
try {
  const st = JSON.parse(fs.readFileSync(stampFile, "utf8"));
  if (!javaDir && st.key === romKey) {
    const tienen = fs.readdirSync(unitsDirEarly).filter(f => f.endsWith(".c")).sort();
    const esperados = Array.from(st.files).sort();
    if (tienen.length === esperados.length && tienen.every((f, i) => f === esperados[i])) {
      console.error(`[recomp] ROM: ${romPath} (${rom.length} bytes)`);
      console.error(`[recomp] Unidades al día — omito la generación (${st.files.length} ficheros)`);
      console.error(`[recomp] Bloques: ${st.blocks} (límite ${maxBlocks})`);
      console.error(`[recomp] Instrucciones emitidas: ${st.ninstr}`);
      process.exit(0);
    }
  }
} catch (e) { /* sin sello o ilegible: genera normal */ }

console.error(`[recomp] ROM: ${romPath} (${rom.length} bytes)`);
console.error(`[recomp] Titulo: ${rom.slice(0xA0, 0xAC).toString("ascii").trim()}`);
console.error(`[recomp] Game code: ${rom.slice(0xAC, 0xB0).toString("ascii")}`);

const ROM_BASE = 0x08000000;
const romU32 = (off) => rom.length >= off + 4 ? rom.readUInt32LE(off) : 0xFFFFFFFF;
const romU16 = (off) => rom.length >= off + 2 ? rom.readUInt16LE(off) : 0xFFFF;
const inRom = (off,width=2) => off >= 0 && off + width <= rom.length;

// ---------------------------------------------------------------------------
// 2. ENTRY POINT (branch inicial del header)
// ---------------------------------------------------------------------------

const entryInstr = romU32(0);
let imm24 = entryInstr & 0x00ffffff;
if (imm24 & 0x800000) imm24 |= 0xff000000;
const entryTarget = ((ROM_BASE + 8) + (imm24 << 2)) >>> 0;
console.error(`[recomp] Entry: 0x${entryTarget.toString(16)} (offset 0x${(entryTarget - ROM_BASE).toString(16)})`);

function sext(v, bits) { const m = 1 << (bits - 1); return ((v & (m - 1)) - (v & m)) | 0; }

// ---------------------------------------------------------------------------
// 3. ANÁLISIS DE FLUJO POR BLOQUE
// ---------------------------------------------------------------------------
// Para cada instrucción se devuelve: {succ: [targets estáticos], term:
// "uncond" | "cond" | "dyn" | null}. "uncond"/"dyn" terminan el bloque.

// Java models the complete ARM7TDMI register-bank and transfer behavior in
// Game.jblock. Use that same lowering for ROM, relifted and typed RAM code.
function javaArmBlock(instr) {
  if((instr&0x0e000000)!==0x08000000)return null;
  const cc=instr>>>28,mask=instr&65535,load=(instr>>>20)&1,
        control=(instr>>>20)&31,rn=(instr>>>16)&15;
  return `if (gba_cond(0x${cc.toString(16)}, CPSR)) { gba_jblock(${control}, ${rn}, ${mask}); ${load&&((mask&0x8000)||!mask)?"return;":""} }`;
}

// Most BIOS calls return to the next instruction (possibly after waiting).
// SoftReset is different: the runtime chooses an ARM cartridge or WRAM
// entry, so only an untaken ARM predicate has a sequential continuation.
function javaBiosTransfer(word,thumb){
  if(!javaDir)return null;
  if(thumb)return word===0xdf00?{condition:14,immediate:0}:null;
  const condition=word>>>28;
  return condition!==15&&(word&0x0fff0000)===0x0f000000?
    {condition,immediate:word&0xffffff}:null;
}
function javaBiosTransferCode(transfer,site){
  const body=`gba_swi(${transfer.immediate}, ${site}); return;`;
  return transfer.condition===14?body:`if (gba_cond(0x${transfer.condition.toString(16)}, CPSR)) { ${body} }`;
}

function armFlow(instr, addr) {
  const cond = (instr >> 28) & 0xf;
  const AL = cond === 0xe;
  if(javaBiosTransfer(instr,false))
    return {term:AL?"dyn":null,succ:[],predicatedIndirect:!AL};
  // B / BL
  if ((instr & 0x0e000000) === 0x0a000000) {
    if(cond===15)return {term:null,succ:[]}; // NV on ARMv4T, not ARMv5 BLX
    let off = (instr & 0x00ffffff) << 2;
    if (off & 0x02000000) off |= 0xfc000000;
    const target = (addr + 8 + off) >>> 0;
    if((instr&0x01000000)!==0)
      return {term:AL?"uncond":null,succ:[target,(addr+4)>>>0]};
    if (AL) return { term: "uncond", succ: [target] };
    return { term: null, succ: [target] };            // condicional: continúa y añade destino
  }
  // BX PC uses the ARM architectural PC (+8), an aligned ARM address.
  // Predication keeps the sequential path as well as the taken edge.
  if(cond!==15&&(instr&0x0fffffff)===0x012fff1f)
    return {term:AL?"uncond":null,succ:[(addr+8)>>>0]};
  // Unshifted, non-S MOV pc,pc uses that same PC value and preserves ARM.
  // Do not infer a mode or address for SPSR restore or a register shift.
  if(cond!==15&&(instr&0x0fffffff)===0x01a0f00f)
    return {term:AL?"uncond":null,succ:[(addr+8)>>>0]};
  // ADD/SUB pc,pc,#imm derives a closed address from the architectural
  // ARM PC. An S form may restore T from SPSR: retain both aligned slices
  // for the Java backend and leave the mode switch to instruction semantics.
  if(cond!==15&&(instr&0x0e0ff000)===0x020ff000){
    const op=(instr>>>21)&15;
    if(op===2||op===4){
      const n=instr&255,rot=(instr>>>8&15)*2,value=((n>>>rot)|(n<<((32-rot)&31)))>>>0;
      const target=(addr+8+(op===4?value:-value))>>>0;
      const succ=[(target&~3)>>>0];
      if(javaDir&&(instr&0x00100000)!==0)succ.push((target|1)>>>0);
      return {term:AL?"uncond":null,succ};
    }
  }
  // A failed predicate keeps sequential execution. Record the alternate
  // indirect route without changing the existing block-splitting behavior.
  if(cond!==15&&armIndirectWrite(instr))
    return {term:AL?"dyn":null,succ:[],predicatedIndirect:!AL};
  return { term: null, succ: [] };
}

function armIndirectWrite(instr) {
  if((instr&0x0ffffff0)===0x012fff10)return true; // BX Rm
  if((instr&0x0c10f000)===0x0410f000)return true; // LDR pc
  if((instr&0x0e100000)===0x08100000)
    return !!((instr&0x8000)||(javaDir&&!(instr&0xffff))); // LDM PC / empty list
  if((instr&0x0c00f000)===0x0000f000){
    const op=(instr>>>21)&15;
    return op<8||op>11;
  }
  return false;
}

// Recognize adjacent ADR; BX with no intervening instructions or conditions.
// The PC-derived address is a code target even when not stored in a literal pool.
function armAdrTarget(instr, address, register) {
  const family = instr & 0xFFF00000;
  const add = family === (0xE2800000 | 0);
  if (!add && family !== (0xE2400000 | 0)) return null;
  if (((instr >>> 16) & 15) !== 15 || ((instr >>> 12) & 15) !== register) return null;
  const imm = instr & 255;
  const rotate = ((instr >>> 8) & 15) * 2;
  const value = ((imm >>> rotate) | (imm << ((32-rotate) & 31))) >>> 0;
  return (address + 8 + (add ? value : -value)) >>> 0;
}

// ARMv4T exception return with an exact locally written SPSR control byte
// and original PC-relative address. This selects a successor only; no CPU
// state or instruction is replaced and the runtime still restores SPSR.
function armRotatedImmediate(word){
  const rot=(word>>>8&15)*2,v=word&255;
  return ((v>>>rot)|(v<<((32-rot)&31)))>>>0;
}
function armImmediateSpsrControl(writer){
  if(((writer&0xfff1f000)>>>0)!==0xe361f000)return null;
  const control=armRotatedImmediate(writer)&255;
  return [0x10,0x11,0x12,0x13,0x17,0x1b,0x1f].includes(control&31)?control:null;
}
function armImmediateSpsrReturn(writer,adr,ret,site){
  if(((ret&0xfffffff0)>>>0)!==0xe1b0f000||(ret&15)===15)return null;
  const control=armImmediateSpsrControl(writer);
  if(control===null)return null;
  const raw=armAdrTarget(adr,site-4,ret&15),thumb=!!(control&32);
  if(raw===null||(!thumb&&(raw&3)))return null;
  return {addr:(raw&(thumb?~1:~3))>>>0,thumb,control};
}

// CPSR transfer with a known privileged bank and both interrupt masks.
function armMaskedImmediateBank(word){
  if(((word&0xfffff000)>>>0)!==0xe321f000)return null;
  const v=armRotatedImmediate(word);
  return (v&~31)===0xc0&&
    [0x11,0x12,0x13,0x17,0x1b,0x1f].includes(v&31)?v&31:null;
}
function armLocalStackSpsrReturn(banked,stackInit,producer,store,saved,ret,site){
  const bank=armMaskedImmediateBank(banked);
  if(bank===null||bank===0x1f||
      ((stackInit&0xfffff000)>>>0)!==0xe3a0d000||
      ((store&0xffff0000)>>>0)!==0xe58d0000||
      ((ret&0xffff0000)>>>0)!==0xe8fd0000)return null;
  const mask=ret&65535,rd=store>>>12&15;
  if(!(mask&0x8000)||(mask&0x2000)||rd>=13)return null; // LDMIA SP! with PC, without SP in the list.
  const control=armImmediateSpsrControl(saved);
  if(control===null)return null;
  const len=4*bits16(mask),stack=armRotatedImmediate(stackInit),slot=stack+len-4;
  if((store&4095)!==len-4||(stack&3)||
      !(stack>=0x02000000&&stack+len<=0x02040000||stack>=0x03000000&&stack+len<=0x03008000))return null;
  const raw=armAdrTarget(producer,site-12,rd),thumb=!!(control&32);
  if(raw===null||(!thumb&&(raw&3)))return null;
  return {addr:(raw&(thumb?~1:~3))>>>0,thumb,control,stack,slot};
}

// Walk backwards through up to three strictly adjacent original ARM MOV
// or MOVS register copies. The issuer only consumes the value: the actual
// copies, status flags and register branch remain emitted instructions.
function armCopiedAdrValue(reg,site,exactTail,read){
  const copies=[];
  for(let depth=1;depth<=3&&depth+1<=exactTail;depth++){
    const at=site-depth*4,word=read(at);
    if(((word&0xffef0ff0)>>>0)!==0xe1a00000||(word>>>12&15)!==reg)return null;
    reg=word&15;
    if(reg>=13)return null;
    copies.unshift(at);
    const producer=at-4,raw=armAdrTarget(read(producer),producer,reg);
    if(raw!==null)return {raw,producer,copies};
  }
  return null;
}

// ADD/SUB PC,PC,Rm with an immediate shifter: ARM reads PC as site+8.
// Register-specified shifts use another PC phase; S may change the ISA;
// RRX also consumes live carry. None is covered by this local proof.
function armLocalShiftedPc(producer,op,site){
  const cc=op>>>28,reg=op&15,shape=op&0x0ffff010,
    kind=op>>>5&3,amount=op>>>7&31;
  if(cc===15||reg>=13||(shape!==0x008ff000&&shape!==0x004ff000)||
      ((producer&0xfffff000)>>>0)!==((0xe3a00000|(reg<<12))>>>0)||(!amount&&kind))return null;
  const operand=armRotatedImmediate(producer);
  const offset=(kind===0?operand<<amount:kind===1?operand>>>amount:kind===2?
    operand>>amount:(operand>>>amount)|(operand<<(32-amount)))>>>0;
  const target=(site+8+(shape===0x004ff000?-offset:offset))>>>0;
  return (target&3)?null:{target,condition:cc,operand,offset,kind,amount};
}

function blockSlot(op,reg){
  const list=op&65535;
  if(!(list&(1<<reg)))return null;
  const count=bits16(list),up=(op&0x00800000)!==0,pre=(op&0x01000000)!==0;
  const start=up?(pre?4:0):-(count-(pre?0:1))*4;
  return {offset:start+4*bits16(list&((1<<reg)-1)),step:(op&0x00200000)?(up?1:-1)*4*count:0};
}
function bits16(x){let n=0;for(;x;x&=x-1)n++;return n;}

function thumbFlow(half, next) {
  const h = half;
  if(javaBiosTransfer(h,true))return {term:"dyn"};
  if ((h & 0xF800) === 0xF800) return { term:"dyn", link:true };
  if ((h & 0xF800) === 0xF000) {                      // BL (par)
    if (next != null && (next & 0xF800) === 0xF800) {
      return { term: "uncond", pair: true, target: (t) => {
        const off = ((sext(h & 0x7ff, 11) << 12) + ((next & 0x7ff) << 1)) | 0;
        return (t + 4 + off) >>> 0;
      } };
    }
    return { term: null, pair: false };
  }
  if ((h & 0xF000) === 0xD000) {                      // B{cond} / SWI
    const cond = (h >> 8) & 0xf;
    if (cond === 0xf) return { term: null };          // SWI: continúa tras el handler
    if (cond === 0xe) return { term: null };          // indefinido: seguir al traductor
    return { term: null, target: (t) => (t + 4 + (sext(h & 0xff, 8) << 1)) >>> 0 };
  }
  if ((h & 0xF800) === 0xE000) {                      // B
    return { term: "uncond", target: (t) => (t + 4 + (sext(h & 0x7ff, 11) << 1)) >>> 0 };
  }
  // Exact ARMv4T BX PC takes Thumb PC+4, clears T and word-aligns.
  // Do not promote BX Rm or non-canonical encodings to direct edges.
  if(h===0x4778)return {term:"uncond",target:t=>((t+4)&~3)>>>0,targetThumb:false,targetKind:"pc-derived"};
  if ((h & 0xFC00) === 0x4400 && ((h >> 8) & 3) === 3 && ((h >> 7) & 1) === 0)
    return { term: "dyn" };                            // BX (AL siempre)
  // High-register MOV pc,pc reads the halfword's PC (+4), not the
  // word-aligned literal base, and keeps the target in Thumb mode.
  if(h===0x46ff)return {term:"uncond",target:t=>(t+4)>>>0,targetKind:"pc-derived"};
  if ((h & 0xFC00) === 0x4400 &&
      [0,2].includes((h >>> 8) & 3) && ((h & 7) | ((h >>> 4) & 8)) === 15)
    return { term: "dyn" };                            // ADD/MOV pc (high register)
  if ((h & 0xF8FF) === 0xC800) return { term: "dyn" }; // LDM lista vacía carga PC
  if (h===0xbc00 || (h&0xff00)===0xbd00) return { term: "dyn" }; // POP {}, POP {..., pc}
  return { term: null };
}

// ---------------------------------------------------------------------------
// 4. BFS DE BLOQUES
// ---------------------------------------------------------------------------

const MAX_INSTR_PER_BLOCK = 400;   // Bloques de datos "traducibles" terminan aquí
const blocks = [];                    // {key, addr, thumb, lines, ncalls}
const visited = new Set();            // keys
const discarded = new Set();          // trayectorias que no dieron bloque (no re-lifrar)
const directThumbReturns=new Set(),longThumbRejected=new Set();
function provedLongThumbEnd(at){
  let emptyRun=0,meaningful=0;
  for(let p=at,n=0;n<2048;p+=2,n++){
    const off=p-ROM_BASE;
    if(off<0xc0||off+2>erasedTail)return false;
    const h=romU16(off),hi=h&0xf800,next=hi===0xf000&&off+4<=erasedTail?romU16(off+2):null;
    if(h===0||h===0x46c0){if(++emptyRun>16)return false;}else{emptyRun=0;meaningful++;}
    if(h===0xffff||translateThumb(h,p,next)===null)return false;
    const flow=thumbFlow(h,next);
    if(flow.term){
      if(!meaningful)return false;
      if(flow.term==="uncond"){const to=flow.target(p)-ROM_BASE;return to>=0xc0&&to+(flow.targetThumb===false?4:2)<=erasedTail;}
      return h===0x4770||(h&0xff00)===0xbd00; // direct framed return, not unexplained transfer
    }
    if(hi===0xf000||(h&0xfe00)===0xde00)return false; // dangling BL/SWI
    if(typeof flow.target==="function"){
      const to=flow.target(p)-ROM_BASE;
      if(to<0xc0||to+2>erasedTail)return false;
    }
  }
  return false;
}

// (los objetivos de rama se recogen durante el propio BFS, ver branchTargets abajo)

// Objetivos de rama descubiertos por el propio BFS (claves, con su bit T). No
// se adivina ARM/Thumb en un pre-pase: se usan los destinos que el traductor ya
// calcula, que son exactos.
const branchTargets = new Set();
const pendingDirectAtLimit = new Map(), rejectedDecodeStarts=new Map();
const keyAt = (addr, isThumb) => (((addr >>> 0) & ~1) | (isThumb ? 1 : 0)) >>> 0;
const ninstrOf = (ls) => ls.filter(l => l.trim().startsWith("/* 0x")).length;

// BFS iterativo (evita desbordar la pila de JS en grafos grandes).
function buildBlockTop(addr, thumb, queue, auditRoot, rootedSwitchRoot=false,pointerGuess=false) {
  if(pointerGuess&&fencedPointerInstruction(addr,thumb))return;
  if(pointerGuess&&(overlapsTypedName(addr,thumb?2:4)||overlapsVerifiedBattleDescriptor(addr,thumb?2:4)))return;
  const key = ((addr & ~1) | (thumb ? 1 : 0)) >>> 0;
  // A speculative scan may have seen this address before the actual
  // predecessor was emitted. Retry only the prior size rejection.
  if(directThumbReturns.has(key)&&longThumbRejected.delete(key)){
    visited.delete(key);discarded.delete(key);
  }
  if (visited.has(key) || discarded.has(key)) return;
  if(erasedTail!==rom.length&&addr-ROM_BASE>=erasedTail){
    paddingStarts.add(key);
    discarded.add(key);
    return;
  }
  visited.add(key);
  const lines = [], scalarProof=newScalarProof?.();
  function scalarField(proof, original, selected, site){
    if(proof&&original!==null&&original===selected){
      if(auditPath)scalarFieldSites.add(((site&~1)|Number(thumb))>>>0);
      return `if (${proof.guard}) { ${proof.assignment} } else { ${original} }`;
    }
    return selected;
  }
  if(uiText&&uiText.used.has(key))
    lines.push(`NativeText.begin(g,0x${key.toString(16)}u,R[${uiText.used.get(key)}],R[14]);`);
  if(paletteCopy&&paletteCopy.entries.has(key))
    lines.push(`NativePalette.begin(g,0x${key.toString(16)}u,R[0],R[1],R[2],R[14]);`);
  let a = addr >>> 0;
  /* Paridad: la PC de una instrucción Thumb es PAR — el bit 0 de la clave es solo
   * el estado T. Pasar `addr|1` al traductor descoloca medio word todos los BL de 32
   * bits (el BL de 0x8000226 se ensamblaba con el cmp de 0x800022a y calculaba un
   * destino una instrucción fuera de sitio: regresión medida en boot_test).
   * El SWI recibe la PC par, que es exactamente lo que el BIOS devuelve. */
  let n = 0, succs = [];
  const directEdge=(addr,thumb,site,local=false,kind="encoded-target",condition=null)=>({addr,thumb,...(local?{local}:{}),
    ...(rootedArmSwitchArg&&kind==="encoded-target"?{
      rootedSwitchRoot,rootedSwitchWitness:keyAt(site,(key&1)!==0)
    }:{}),...((auditPath||reserveRomArmIrq)?{auditDirect:{from:key,site},auditRoute:{kind,condition}}:{})});
  const rootedSwitchReads=rootedArmSwitchArg?[]:null;
  let thumbMeaningful=0,thumbPaddingRun=0,thumbMaxPaddingRun=0;
  const seedTarget = (target,typedThumbTable) => {
    if(target!==null){
      const thumb=!!(target&1),addr=(target&(thumb?~1:~3))>>>0,pos=addr-ROM_BASE;
      if(pos<0||pos+(thumb?2:4)>rom.length)return false;
      succs.push({addr,thumb,...(typedThumbTable?{typedThumbTable}:{})});
      return true;
    }
    return false;
  };
  let prevAddr = -1;
  let term = false;
  let continuation = null;
  /* `visited` se comprometía al entrar, pero hay tres caminos que ABANDONAN el
   * bloque sin emitirlo (líneas vacías, o data que choca contra el tope sin rama).
   * Al quedarse las direcciones marcadas, las cayados de esas trayectorias — p.ej.
   * el `BX LR` al que el BIOS devuelve un SWI — nunca llegaban a ser inicio de
   * bloque: agujeros silenciosos. Ahora lo visitado es local y solo se publica si
   * el bloque existe; lo descartado va a su propio conjunto, para no re-liftarlo. */
  const seenLocal = new Set();
  /* Idiom de llamada ARM: `PUSH{LR}; ADD/MOV Rd,PC; BX Rm` construye el enlace en
   * un registro y el callee devuelve a la instrucción tras el BX. Solo entonces el
   * fallthrough del terminador dinámico es punto de retorno y debe sembrarse.
   * `linkRegs` registra los destinos de DP que usan PC como fuente (ADD Rd,PC#imm,
   * MOV Rd,PC, ...). Sembrar sin esta condición levantaba pools de literales como
   * bloques basura de ~140 `STM` condicionales: +16 MB de C, unidades monstruo y
   * un crash de ISel en clang -O2 (medido en u035.c/gbb_73441, 2026-10-20). */
  const linkRegs = new Set();
  /* Corte en objetivos de rama: un `b`/`bne`/`bl` puede apuntar a una dirección que
   * cae EN MEDIO del bloque que se está levantando (medido en boot_test: el lazo
   * `bne 0x224` apunta dentro del bloque que empieza en 0x220 y termina en el `bl`).
   * Al volver por la rama, el dispatcher pide la clave 0x225, que no existe, y para.
   * Si la instrucción siguiente ya es destino de alguna rama, se corta aquí y ese
   * destino se siembra como bloque propio. `branchTargets` se llena en un pre-pase. */
  const nextIsTarget = () => branchTargets.has(((a | (thumb ? 1 : 0)) >>> 0));
  let auditExit=null,auditUnsupported=null,auditUndefinedTaken=null,auditSpsrAdrReturn=null,
      auditSpsrStackReturn=null,auditArmCopiedAdr=null,exactArmTail=0;
  const auditShiftedPc=[];
  let previousArmWordLiteral=null,exactThumbTail=0,armKnownLiteralWords=null;
  let thumbKnownLiteralWords=null,previousThumbWordLoad=null,previousThumbWordField=null;
  // A genuine reset B and an uninterrupted immediate-ALU prefix are a small,
  // independent proof. In particular this is not available to profile
  // seeds, pointer guesses, or relocated/copied blocks.
  let resetLinear=!!(javaDir&&noCartridge&&hostEmptyProfile&&relocKey==="[]"&&
    !thumb&&!pointerGuess&&key===entryTarget&&addr>=ROM_BASE+0xc0&&
    (romU32(0)>>>24)===0xea);
  const guardedLocalTransfers=new Set(),auditLiteralReads=[],auditThumbLinks=[],auditBiosCalls=[];
  let auditGnuCrtWordReads=false;
  const auditGnuLoadSites=[];
  const auditExternal=[],auditPredicatedArms=[];
  while (n < MAX_INSTR_PER_BLOCK && blocks.length < maxBlocks) {
    const off = a - ROM_BASE;
    if (!inRom(off) || off>=erasedTail || seenLocal.has(a >>> 0)) break;
    if(pointerGuess&&n>0&&fencedPointerInstruction(a,thumb)){
      // Dropping the guess is safer than inventing a fallthrough into data.
      // A later authentic root may still decode from this block's start.
      visited.delete(key);return;
    }
    // A guessed root cannot make a proved string executable by decoding
    // through the preceding bytes. All earlier authoritative phases still
    // decode their real edges and can conflict with the later text grant.
    if(pointerGuess&&(overlapsTypedName(a,thumb?2:4)||overlapsVerifiedBattleDescriptor(a,thumb?2:4)))break;
    /* Corte en objetivo de rama: si la instrucción que VAMOS a leer es destino de
     * alguna rama conocida, ahí debe empezar un bloque propio. Sin esto el lazo
     * `bne 0x224` (dentro del bloque 0x220..0x226 de boot_test) hace que al volver
     * por la rama el dispatcher pida 0x225, que no existe, y pare con UNDEF. */
    if (n > 0 && branchTargets.has(keyAt(a, thumb))) break;
    seenLocal.add(a >>> 0);
    if (thumb) {
      const half = romU16(off);
      if(half===0||half===0x46c0)thumbMaxPaddingRun=Math.max(thumbMaxPaddingRun,++thumbPaddingRun);
      else{thumbPaddingRun=0;thumbMeaningful++;}
      let next = null;
      if ((half & 0xF800) === 0xF000 && inRom(off + 2)) next = romU16(off + 2);
      const asm = disasmThumb(half, a, next);
      const original=translateThumb(half,a,next), field=scalarProof?.thumb(off,half);
      const biosTransfer=javaBiosTransfer(half,true);
      let c=biosTransfer?javaBiosTransferCode(biosTransfer,a):original,thumbWordLoad=null,thumbWordField=null;
      let thumbCaseCall=false;
      if(localThumbModule){
        if(half===0x5609||half===0x5c09||half===0x5a09||half===0x5e09||half===0x5808){
          const helper=localThumbModule.gccHelper(rom,off-(half===0x5808?12:half===0x5a09||half===0x5e09?10:8));
          if(helper){
            const i=registerThumbHelper(helper);
            if(i!==undefined)c=`NativeLocalThumbDispatch.helper${i}(g);`;
          }
        }
        if(next!==null&&(next&0xf800)===0xf800){
          const dst=off+4+((half<<21)>>9)+2*(next&2047);
          const helper=localThumbModule.gccHelper(rom,dst);
          const call=helper?localThumbModule.gccHelperCall(rom,off,helper):null;
          if(call){
            const i=registerThumbHelper(helper),h=i===undefined?null:localThumbHelpers[i];
            if(h&&(h.calls.has(call.link)||h.calls.size<64)){
              h.calls.set(call.link,call);thumbCaseCall=true;
              for(const target of call.targets){seedTarget(target|1);succs.push({addr:target,thumb:true});}
            }
          }
        }
      }
      if(noCartridge && (half&0xf800)===0x4800){
        const address=((a+4)&~3)+((half&255)*4),lowered=lowerWordLiteral(address,(half>>>8)&7,14);
        if(lowered){
          c=lowered.code;
          thumbWordLoad={rd:(half>>>8)&7,site:a,...lowered};
          (thumbKnownLiteralWords??=new Set()).add(lowered.aligned);
          if(auditPath)auditLiteralReads.push(lowered.aligned);
        }
      }
      if(noCartridge&&n>0&&prevAddr===a-2){
        const loadedField=lowerThumbLiteralField(off,half);
        if(loadedField){
          c=loadedField.code;
          if(loadedField.size===4&&previousThumbWordLoad?.site===a-2&&
              previousThumbWordLoad.rd===loadedField.rn&&previousThumbWordLoad.value===loadedField.ptr)
            thumbWordField={site:a,...loadedField};
        }else c=lowerThumbDivisorField(off,half)||c;
      }
      if(half===0xdf0b&&cpuSetSites.has(a)){
        const plans=cpuSetSites.get(a);
        const guard=plans.map(i=>`NativeCpuSetBank.copy${i}(g)`).join("||");
        c=`if(!(${guard})){ ${c} }`;
        for(const i of plans)for(const target of cpuSetPlans[i].externalTargets)seedTarget(target);
      }
      if(half===0xdf0b&&windowBorder?.sites.has(a)){
        const guard=windowBorder.sites.get(a).map(i=>`NativeWindowBorderTiles.copy${i}(g)`).join("||");
        c=`if(!(${guard})){ ${c} }`;
      }
      if(paletteBuffer&&paletteBuffer.sites.has(a))c=`if(!${paletteBuffer.sites.get(a)}){ ${c} }`;
      if(half===0xdf0c||(half>=0xdf10&&half<=0xdf18))c=lowerBiosVisual(off,true,n)||c;
      if(noCartridge&&(half===0xdf0b||half===0xdf0c))c=lowerPaletteTransfer(off,true,n,half===0xdf0c)||c;
      if(heapLz&&heapLz.swis.has(a)){
        const guard=heapLz.swis.get(a).map(i=>`NativeHeapLz77Assets.unpack${i}(g)`).join("||");
        c=`if(!(${guard})){ ${c} }`;
      }
      if(heapLz&&heapLz.readers.has(a))c=heapLz.readers.get(a);
      if(compressedSprites&&compressedSprites.swis.has(a)){
        const guard=compressedSprites.swis.get(a).map(i=>`NativeCompressedSpriteSheets.unpack${i}(g)`).join("||");
        c=`if(!(${guard})){ ${c} }`;
      }
      if(compressedSprites&&compressedSprites.reads.has(a))c=compressedSprites.reads.get(a);
      if(compressedSprites?.raw.sites.has(a)){
        const raw=compressedSprites.raw.sites.get(a);
        c=raw.replace??raw.before+c;
      }
      if(pcm&&pcm.sites.has(a))c=pcm.sites.get(a);
      if(video&&video.sites.has(a))c=video.sites.get(a);
      if(thumbCallbacks&&half===0x6813){
        if(!thumbCallbackSites.has(a)&&thumbCallbackPlans.length<thumbCallbacks.MAX_PLANS){
          const plan=thumbCallbacks.inspect(rom,off);
          if(plan){
            thumbCallbackSites.set(a,thumbCallbackPlans.length);
            thumbCallbackPlans.push(plan);
          }
        }
        const i=thumbCallbackSites.get(a);
        if(i!==undefined&&i>=0&&thumbCallbackPlans[i].address===undefined){
          c=`R[3]=NativeThumbCallbacks.read${i}(g,R[2],R[1]);`;
          for(const target of new Set(thumbCallbackPlans[i].targets))seedTarget(target);
        }
      }
      if(thumbCallbacks&&(half&0xffc0)===0x6800){
        if(!thumbCallbackSites.has(a)&&thumbCallbackPlans.length<thumbCallbacks.MAX_PLANS){
          const plan=thumbCallbacks.inspectGuardedCall(rom,off)||(half===0x6800?
            indexedTaskCatalog?.get(a)||thumbCallbacks.inspectBoundedValueDispatch(rom,off):
            half===0x6802?thumbCallbacks.inspectSelectorReturnDispatch(rom,off):
            (half&0xffc7)===0x6801&&(publishedActorCatalog.sites.get(a)||boundedAllocatedStates?.get(a)||thumbCallbacks.inspectPairedDirections(rom,off)||thumbCallbacks.inspectFoldedDirections(rom,off)||thumbCallbacks.inspectStackPredicateLoop(rom,off)||thumbCallbacks.inspectActorEventDispatch(rom,off)||thumbCallbacks.inspectFlagDispatch(rom,off)||
            thumbCallbacks.inspectSignedDispatch(rom,off)||thumbCallbacks.inspectStateDispatch(rom,off)||thumbCallbacks.inspectLoopedStateDispatch(rom,off)||
            (taskWriters.size?(thumbCallbacks.inspectTaskStateDispatch(rom,off,taskWriters)||thumbCallbacks.inspectCompanionTaskDispatch(rom,off,taskWriters)):null)));
          thumbCallbackSites.set(a,plan?thumbCallbackPlans.length:-1);
          if(plan)thumbCallbackPlans.push(plan);
        }
        const i=thumbCallbackSites.get(a);
        if(i!==undefined&&i>=0&&thumbCallbackPlans[i].address!==undefined){
          const plan=thumbCallbackPlans[i];
          c=`R[${plan.result??1}]=NativeThumbCallbacks.flag${i}(g,R[${plan.address}]);`;
          for(const target of new Set(plan.targets))if(target)seedTarget(target);
        }
      }
      if(stackCallbackCopies?.sites.has(a)&&c!==null){
        const {source,rows,sourceReg=1}=stackCallbackCopies.sites.get(a);
        const restore=rows.map(({reg,t})=>`R[${reg}]=${t};`).join("");
        c=`if(R[${sourceReg}]==${source}){${restore}R[${sourceReg}]+=${4*rows.length};}else{ ${c} }`;
      }
      if(serializerCallbacks?.has(a)){
        const plan=serializerCallbacks.get(a);
        c=plan.code;
        for(const target of plan.targets)seedTarget(target);
      }
      if(serializerPacketLengths?.has(a))c=serializerPacketLengths.get(a);
      if(effectCallbacks?.sites.has(a)){
        const {base,reg,address=reg,bankReg,byte,half,delta=0,writeback,provedPhase,baseRegister,phaseCount=7}=effectCallbacks.sites.get(a);
        const addr=writeback===undefined?`R[${address}]${delta?`+${delta}`:""}`:`R[${address}]&~3`;
        if(provedPhase){
          const rows=effectCallbacks.banks.get(base);
          if(c===original&&c!==null&&(phaseCount===5||phaseCount===7)&&rows?.length===phaseCount&&reg===2&&address===2&&baseRegister===3&&delta===0&&writeback===undefined){
            const fallback=c;
            const cases=rows.map((target,i)=>`case ${base+4*i}:R[2]=g.readProvedCartWord(R[2],${target});break;`).join("");
            c=`if(R[3]==${base}){switch(R[2]){${cases}default:${fallback}break;}}else{${fallback}}`;
          }
        }else{
          c=bankReg===undefined?`R[${reg}]=NativeThumbCallbacks.${half!==undefined?"effectHalf":byte?"effectByte":"effect"}(g,${addr},${half??base});`:
            `R[${reg}]=NativeThumbCallbacks.nested(g,R[${address}],R[${bankReg}],${base});`;
          if(writeback!==undefined)c+=`R[${writeback}]+=4;`;
        }
      }
      if(audioSequences&&audioSequences.sites.has(a))c=audioSequences.sites.get(a);
      if(spriteReset&&spriteReset.sites.has(a)){
        for(const p of spriteReset.sites.get(a)){
          c=`if(R[14]==${p.link}){R[0]=NativeSpriteResetTemplate.word${p.index}(g,R[3],R[5],R[2],${p.slot});R[3]+=4;}else{ ${c} }`;
          seedTarget(p.callback);
        }
      }
      const banksAtSite=armBankSites.get(a)?.filter(i=>!!armStartupBanks[i].thumb===true);
      if(banksAtSite?.length&&c!==null){
        const known=banksAtSite.map(i=>`NativeCrtData.armBank${i}(g)`).join("||");
        c=`if(!(${known})){ ${c} }`;
        for(const i of banksAtSite)for(const target of armStartupBanks[i].externalTargets)seedTarget(target);
      }
      if(thumbCrtCallbackSites.has(a)){
        const alternatives=thumbCrtCallbacks.guard(thumbCrtCallbackSites.get(a));
        c=alternatives.map(x=>`if(${x.condition}){ ${x.body} }else `).join("")+`{ ${c} }`;
        for(const a of alternatives)seedTarget(a.target);
      }
      if(auditedGnuLoadSites.has(a)&&c!==null)auditGnuLoadSites.push(a);
      if(thumbGnuStartupGuard&&a===thumbGnuStartupPlans[0].site&&c!==null){
        c=thumbGnuStartupGuard+`{ ${c} }`;
        if(auditPath)auditGnuCrtWordReads=true;
      }
      const bitmapSite=mode3Bitmaps?.sites.get(a);
      if(bitmapSite&&c!==null)c=mode3Copy.expression(bitmapSite,c);
      if(crtWordSites.has(a)&&c!==null){
        const copies=crtWordSites.get(a);
        c=`if(!(${copies.map(({i,store})=>`NativeCrtData.armBank${i}(g,${store})`).join("||")})){ ${c} }`;
        for(const {i} of copies)for(const target of armStartupBanks[i].externalTargets)seedTarget(target);
      }
      if(paletteBuffer&&paletteBuffer.peekSites.has(a))c=paletteBuffer.peekSites.get(a);
      if(lumaSites&&lumaSites.has(a))c=lumaSites.get(a);
      if(fadeColors?.sites.has(a))c=fadeColors.sites.get(a);
      if(indexedFade?.sites.has(a))c=indexedFade.sites.get(a);
      if(paletteRows?.sites.has(a))c=paletteRows.sites.get(a);
      if(frameSkin&&frameSkin.sites.has(a))c=frameSkin.sites.get(a);
      if(queuedTileAnimation?.sites.has(a))c=queuedTileAnimation.sites.get(a);
      if(queuedTileAnimation?.publications.has(a))c=`if(!(${queuedTileAnimation.publications.get(a).join("||")})){ ${c} }`;
      if(queuedTileAnimation?.transfers.has(a))c=`if(!(${queuedTileAnimation.transfers.get(a).join("||")})){ ${c} }`;
      if(frameSkin&&frameSkin.dma.has(a))c=`if(!${frameSkin.dma.get(a)}){ ${c} }`;
      if(songCatalog&&songCatalog.sites.has(a))c=songCatalog.sites.get(a);
      if(mp2k&&mp2k.sites.has(a)){
        c=mp2k.sites.get(a);
        if(mp2k.targets.has(a))for(const t of new Set(mp2k.targets.get(a)))seedTarget(t);
      }
      if(objectMethods?.sites.has(a)){
        const m=objectMethods.sites.get(a);
        c=`R[${m.reg}]=NativeThumbCallbacks.objectMethod(g,R[${m.baseReg}]+${m.offset});`;
        for(const to of m.targets)seedTarget(to);
      }
      if(sceneMethods?.sites.has(a)){
        const m=sceneMethods.sites.get(a);
        c=m.code;
        for(const to of m.targets)seedTarget(to);
      }
      if(objectMethods?.resultSites.has(a))c=objectMethods.resultSites.get(a);
      if(audioPlayers&&audioPlayers.sites.has(a))c=audioPlayers.sites.get(a);
      if(directSound&&directSound.sites.has(a))c=directSound.sites.get(a);
      if(irqFields&&irqFields.has(a))c=irqFields.get(a);
      if(irqBoot&&irqBoot.sites.has(a))c=irqBoot.sites.get(a);
      if(spritePalette&&spritePalette.sites.has(a))c=spritePalette.sites.get(a);
      if(indexedSprites?.sites.has(a))c=indexedSprites.sites.get(a);
      if(publishedActorCatalog?.propertyReads.has(a)){
        const {base,address,dest}=publishedActorCatalog.propertyReads.get(a);
        c=`R[${dest}]=NativeThumbCallbacks.actorProperty(g,R[${address}],${base});`;
      }
      if(actorSprites?.sites.has(a))c=actorSprites.sites.get(a);
      if(subsprites?.sites.has(a))c=subsprites.sites.get(a);
      if(actorSprites?.images?.sites.has(a))c=actorSprites.images.sites.get(a);
      if(actorSprites?.images?.entries.size&&actorSprites.frameSites.has(a))c=actorSprites.frameSites.get(a);
      if(actorSprites?.images?.art.size&&actorSprites.images.copies.has(a)){
        const proof=actorSprites.images.copies.get(a);
        c=`NativeSpriteLayout.actorUpload(g,${proof.link},${proof.base}); ${c}`;
      }
      if(smallCopies?.sites.has(a))c=smallCopies.sites.get(a);
      if(thumbEnums?.sites.has(a))c=thumbEnums.sites.get(a);
      if(worldLayout?.sites.has(a)){
        c=worldLayout.sites.get(a);
        for(const target of worldLayout.targetsBySite.get(a)??[])seedTarget(target);
      }
      if(countedPairTemplate?.has(a))c=countedPairTemplate.get(a);
      if(worldLayout?.copies.has(a)&&c!==null)
        c=`if(!(${worldLayout.copies.get(a).map(v=>`(${v})`).join("||")})){ ${c} }`;
      if(scriptRecords?.sites.has(a))c=scriptRecords.sites.get(a);
      if(ramMixerTables?.sites.has(a))c=ramMixerTables.sites.get(a);
      if(menuText&&menuText.sites.has(a)){
        c=menuText.sites.get(a);
        for(const t of menuText.targets?.get(a)??[])seedTarget(t);
      }
      if(windowFonts&&windowFonts.sites.has(a)){
        c=windowFonts.sites.get(a);
        if(windowFonts.targets.has(a))for(const t of new Set(windowFonts.targets.get(a)))seedTarget(t);
      }
      if(windowTemplates&&windowTemplates.sites.has(a)){
        c=windowTemplates.sites.get(a);
        if(windowTemplates.targets.has(a))for(const t of new Set(windowTemplates.targets.get(a)))seedTarget(t);
      }
      if(windowDecor&&windowDecor.sites.has(a))c=windowDecor.sites.get(a);
      if(windowLayout&&windowLayout.sites.has(a))c=windowLayout.sites.get(a);
      if(bgLayer&&bgLayer.sites.has(a))c=bgLayer.sites.get(a);
      if(bgTilemaps?.sites.has(a))c=bgTilemaps.sites.get(a);
      if(saveSections&&saveSections.sites.has(a))c=saveSections.sites.get(a);
      if(sramMedia?.sites.has(a)){
        c=sramMedia.sites.get(a);
        for(const target of sramMedia.targets.get(a)??[])seedTarget(target);
      }
      if(spriteAnimations&&spriteAnimations.sites.has(a)){
        c=spriteAnimations.sites.get(a);
        for(const target of spriteAnimations.dispatchSeeds?.get(a)??[])seedTarget(target);
      }
      if(objPivot&&objPivot.has(a))c=objPivot.get(a);
      if(objAllocationSizes?.has(a))c=objAllocationSizes.get(a);
      if(objPixelDimensions?.has(a))c=objPixelDimensions.get(a);
      if(q8Sine&&q8Sine.has(a))c=q8Sine.get(a);
      if(q12Sine?.has(a))c=q12Sine.get(a);
      if(spriteLayout?.plans.length&&spriteLayout.tagReads.has(a))c=spriteLayout.tagReads.get(a);
      if(spriteLayout&&spriteLayout.sites.has(a)){
        c=spriteLayout.sites.get(a);
        if(spriteLayout.seeds.has(a))for(const t of spriteLayout.seeds.get(a))seedTarget(t);
      }
      if(oamTemplate&&oamTemplate.sites.has(a))c=oamTemplate.sites.get(a);
      if(flashCatalog&&flashCatalog.sites.has(a))c=flashCatalog.sites.get(a);
      if(flashCatalog&&flashCatalog.selectors.has(a)){
        const i=flashCatalog.selectors.get(a),plan=flashCatalog.plans[i];
        c=`if(NativeFlashCatalog.select${i}(g))return; ${c}`;
        seedTarget(plan.epilogue|1);
        for(const h of new Set(plan.rows.flatMap(r=>r.handlers)))seedTarget(h);
      }
      if(stackFlashLoops&&stackFlashLoops.sites.has(a)){
        const loop=stackFlashLoops.sites.get(a);
        c=loop.body+" "+c;
        seedTarget(loop.resume|1);
      }
      if(stackFlash&&stackFlash.has(a)){
        const flash=stackFlash.get(a);
        c=flash.body+" "+c;
        seedTarget(flash.resume|1);
      }
      if(thumbLoopBank&&thumbLoopBank.sites.has(a)){
        const native=thumbLoopBank.sites.get(a).map(i=>`NativeThumbCopyLoopBank.copy${i}(g)`).join("||");
        c=`if(${native})return; ${c}`;
      }
      if(dmaArm&&dmaArm.sites.has(a)){
        const native=dmaArm.sites.get(a).map(i=>`NativeDmaArmBank.write${i}(g)`).join("||");
        c=`if(!(${native})){ ${c} }`;
      }
      if(mixerFields&&mixerFields.has(a))c=mixerFields.get(a);
      if(screenMap&&screenMap.sites.has(a))c=screenMap.sites.get(a);
      if(paletteCopy&&(half&0xf800)===0x6800&&paletteCopy.pointers.has(key)){
        const rn=(half>>>3)&7, rd=half&7, offset=((half>>>6)&31)*4;
        const address=`(R[${rn}]+${offset})`;
        let expr="";
        for(const [src,dest] of paletteCopy.pointers.get(key))
          expr+=`${address}==0x${src.toString(16)}u ? 0x${dest.toString(16)}u : `;
        c=`R[${rd}] = ${expr}g.rw(${address});`;
      }
      if(startup&&startup.copySites.has(a))
        c='R[0] = NativeStartup.initialWord(g,R[1],R[2]); R[1] += 4;';
      if(startup&&startup.storeSites.has(a))
        c='g.writeStartupWord(R[2],R[0]); R[2] += 4;';
      const pcRelativeLoad=localThumbModule&&n>=1&&
        ((half&0xf800)===0x7800||(half&0xf800)===0x8800)&&(romU16(off-2)&0xfff8)===0x4478;
      if(localThumbModule&&prevAddr===a-2&&
          (n>=3&&(half&0xf800)===0x6800||n>=1&&(half&0xf800)===0x5800||
           pcRelativeLoad)){
        let i=localThumbLoads.get(a);
        let typedThumbTable;
        const describe=plan=>auditPath?{site:a,table:plan.table,entries:plan.targets.length,
            fallback:plan.fallback??null,transfer:a+(plan.movOffset||2),
            transferEntryUnproved:!!plan.unprovedTransferEntry}:undefined;
        if(i===undefined){
          // BLS can open a separate block beginning at the table literal.
          const plan=pcRelativeLoad&&n<4?localThumbModule.inspectBoundedPcRelative(rom,off):
            n===1?localThumbModule.inspectScaledBeforeBound(rom,off):localThumbModule.inspect(rom,off,countedPairSwitchPools.get(off));
          if(plan){
            i=localThumbPlans.length;
            localThumbPlans.push(plan);localThumbLoads.set(a,i);
            typedThumbTable=describe(plan);
            for(const target of plan.targets)seedTarget(target|1,typedThumbTable);
            if(!plan.unprovedTransferEntry)guardedThumbTransfers.add(a+(plan.movOffset||2));
          }else if(n>1)localThumbLoads.set(a,-1);
        }
        if(i!==undefined&&i>=0){
          c=`NativeLocalThumbDispatch.${localThumbModule.owner(i)}.target${i}(g);`;
          const plan=localThumbPlans[i];
          if(!typedThumbTable)typedThumbTable=describe(plan);
          for(const target of plan.targets)succs.push({addr:target,thumb:true,
            ...(typedThumbTable?{typedThumbTable}:{})});
        }
      }
      if(c===original&&c!==null){
        if(field&&auditPath)scalarFieldSites.add((a|1)>>>0);
        const coordinate=coordinatePairs?.get(a);
        const legacyChoices=[
          ["pointer-copy",pointerCopies?.sites.get(a)],["allocated-ascii",inlineAscii?.sites.get(a)],
          ["uniform-scalars",inlineAscii?.uniformSites.get(a)],["bounded-level-curve",levelCurves?.get(a)],["paired-tile-layout",tileLayouts?.sites.get(a)],
          ["tile-upload-dimensions",uploadLayouts?.sites.get(a)],["fifo-offsets",fifoOffsets?.sites.get(a)],
          ["erased-save-slot",erasedSlotScan?.sites.get(a)],["ordinary-cart-mode",ordinaryCartMode?.sites.get(a)],
          ["gbfs-archive",gbfsArchiveLookup?.sites.get(a)],["gbfs-member",gbfsMemberLookup?.sites.get(a)],
          ["gbfs-effects",gbfsEffect?.sites.get(a)],["maxmod-directory",maxmodDirectory?.sites.get(a)],["maxmod-instrument-direct",maxmodInstrument?.directSites?.get(a)],["maxmod-sample-direct",maxmodSample?.updater?.sites.get(a)],["maxmod-ui-effect",maxmodPcm?.thumbSites?.get(a)],["maxmod-sine",maxmodPitch?.sine?.get(a)],["maxmod-fraction",maxmodPitch?.fraction?.sites.get(a)],["partial-palette",partialPalettes?.sites.get(a)],
          ["vram-tile-table",vramUploads?.tableSites.get(a)],["connected-tile-index",vramUploads?.edgeLookupSites.get(a)],["tile-pointer-row",vramUploads?.pointerLookupSites.get(a)],["tagged-slice",taggedSlices?.sites.get(a)],
          ["packed-slice",sliceTiles?.sites.get(a)],["atlas-index",atlasIndices?.sites.get(a)],
          ["compact-action-lists",compactActions?.sites.get(a)],["signed-displacement-pairs",kickTables?.get(a)],["periodic-coordinate-pairs",coordinate],["counted-object-byte-pairs",objectBytePairs?.get(a)],["c-locale-case",cLocaleCase?.get(a)],["tonc-sine",toncSine?.get(a)],["scalar-field",field],
        ],readAudit=auditPath?`thumb:${a}`:undefined;
        // Do not mix address-only claims with existing opaque guards.
        // Another legacy claimant retains exactly the original composition.
        if(javaDir&&coordinate?.structural&&!legacyChoices.some(([owner,rows])=>
            owner!=="periodic-coordinate-pairs"&&(Array.isArray(rows)?rows.some(Boolean):!!rows))){
          const {site,rows}=coordinate.structural;
          c=guardedMemory.lower(c,[["periodic-coordinate-pairs",rows]],readAudit,site);
        }else c=guardedMemory.lower(c,legacyChoices,readAudit);
      }
      const initPlan=rootedInitSites.get(a);
      if(initPlan&&c!==null&&c===original){
        c='if((g.rh(0x04000208)&1)!=0)g.unsupported("constructor con IRQ habilitada"); '+rootedInitModule.java(initPlan);
        emittedInitSites.add(a);
        for(const t of initPlan.rows)seedTarget(t);
      }
      // Portraits share BIOS entry sites with separately proved
      // resources. Chain the guarded owners, keep original fallback.
      if(c===original&&c!==null&&portraitAssets?.sites.has(a))c=portraitAssets.sites.get(a);
      if(c===original&&c!==null&&starterGrowth?.sites.has(a))c=starterGrowth.sites.get(a);
      if(c===original&&c!==null&&starterMoveSites?.has(a))c=starterMoveSites.get(a);
      if(c===original&&c!==null&&starterExperienceSites?.has(a))c=starterExperienceSites.get(a);
      if(c===original&&c!==null&&starterLevelSites?.has(a))c=starterLevelSites.get(a);
      if(c===original&&c!==null&&starterOriginSites?.has(a))c=starterOriginSites.get(a);
      if(c===original&&c!==null&&starterTailSites.has(a))c=starterTailSites.get(a);
      if(c===original&&c!==null&&starterDex?.sites.has(a))c=starterDex.sites.get(a);
      if(c===original&&c!==null&&starterStatsSites?.has(a))c=starterStatsSites.get(a);
      const portraitCopy=portraitOam?.sites.get(a);
      if(portraitCopy&&c!==null&&half===(portraitCopy.reg===1?0x6841:0x6800)){
        const stock=/^R\[(0|1)\]=NativeSpriteLayout\.oam[0-9]+\(g,R\[8\],R\[0\],(true|false)\);$/.exec(c);
        if(c===original||stock&&Number(stock[1])===portraitCopy.reg&&(stock[2]==="true")===(portraitCopy.reg===1))
          c=`if(${portraitCopy.test}){R[${portraitCopy.reg}]=${portraitCopy.body};}else{ ${c} }`;
      }
      if(c!==null&&half===0xdf11&&portraitAssets?.swis.has(a)){
        const guard=portraitAssets.swis.get(a);
        c=`if(!(${guard})){ ${c} }`;
      }
      if(c!==null&&half===0xdf0b&&portraitWeather?.swis.has(a)){
        const guard=portraitWeather.swis.get(a);
        c=`if(!(${guard})){ ${c} }`;
      }
      if(c!==null&&half===0xc81c&&portraitCleanup?.sites.has(a)){
        const guard=portraitCleanup.sites.get(a);
        c=`if(!(${guard})){ ${c} }`;
      }
      if (c === null) { if(auditPath||reserveRomArmIrq)auditUnsupported=a; lines.push(`  /* (dato) 0x${(half >>> 0).toString(16)} */`); break; }
      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);
      lines.push(`  ${c.replace(/goto gba_dispatch;/g, "return;")}`);
      if(auditPath&&(half&0xff00)===0xdf00)auditBiosCalls.push({site:a,service:half&255});
      const fl = thumbFlow(half, next);
      if(animationFence){
        animationFence.protect(a,fl.pair?4:2);
        animationFence.thumbLiteral(a,half);
      }
      if((auditPath||rootedArmSwitchArg)&&fl.term==="dyn"&&!(n>=4&&prevAddr===a-2&&
         (guardedThumbTransfers.has(a)||half===0x46f7&&localThumbHelperLoads.has(a-8))))
        auditExit={site:a,kind:half===0x4770||(half&0xff00)===0xbd00?"return":"dynamic",
          family:biosTransfer?"bios-soft-reset":translationAudit?.indirectFamily(true,half)};
      // PIC Thumb local jump: MOVS (optionally LSLS) produces a bounded
      // byte displacement, then ADD PC,Rm uses the instruction's PC+4.
      // No literal or jump table ownership is inferred from this pattern.
      if(javaDir&&noCartridge&&hostEmptyProfile&&relocKey==="[]"&&!pointerGuess&&
          (half&0xff87)===0x4487&&c===original&&exactThumbTail&&prevAddr===a-2&&off>=0xc2){
        const rm=(half>>>3)&15,prior=romU16(off-2);
        let producer=a-2,immediate=null;
        if(rm<8&&(prior&0xff00)===(0x2000|(rm<<8)))immediate=prior&255;
        else if(rm<8&&off>=0xc4&&exactThumbTail>=2&&(prior&0xf807)===rm){
          const source=(prior>>>3)&7,move=romU16(off-4),shift=(prior>>>6)&31;
          if(shift<8&&(move&0xff00)===(0x2000|(source<<8))){
            producer-=2;
            immediate=(move&255)<<shift;
          }
        }
        if(immediate!==null){
          const end=a+2,target=((a+4+immediate)&~1)>>>0;
          const inRomCode=(p,w)=>p>=ROM_BASE+0xc0&&p-ROM_BASE+w<=erasedTail&&
            !closedDataFence?.intersects(p,w)&&!overlapsTypedName(p,w)&&!overlapsVerifiedBattleDescriptor(p,w);
          const otherEntry=succs.some(e=>e.addr>=producer&&e.addr<end&&(e.addr!==producer||!e.thumb));
          let distinguished=!otherEntry;
          for(let p=producer;p<end&&distinguished;p+=2)
            distinguished=(p===producer||!branchTargets.has(keyAt(p,true)))&&
              !branchTargets.has(keyAt(p&~3,false));
          if(distinguished&&!thumbKnownLiteralWords?.has(target&~3)&&target>=end&&
              inRomCode(producer,end-producer)&&inRomCode(target,2)){
            succs.push(directEdge(target,true,a,false,"thumb-add-pc-immediate"));
            if(auditExit?.site===a)auditExit=null;
          }
        }
      }
      if(localThumbModule&&prevAddr===a-2&&(fl.link||(half&0xf800)===0xe000)){
        const proof=localThumbModule.splitThumbLink(rom,off,seenLocal)||
          (fl.link?localThumbModule.literalThumbLink(rom,off,seenLocal):null);
        if(proof&&seedTarget(proof.target)&&auditPath)auditThumbLinks.push(proof);
      }
      if (fl && typeof fl.target === "function") {
        const t = fl.target(a) >>> 0;
        const targetThumb=fl.targetThumb!==false;
        if (t >= ROM_BASE && inRom(t - ROM_BASE,targetThumb?2:4)) {
          const conditional=!fl.term&&(half&0xf000)===0xd000;
          succs.push(directEdge(t&~1,targetThumb,a,conditional,fl.targetKind??"encoded-target",conditional?half>>>8&15:null));
        }
        else if(auditPath)auditExternal.push({site:a,target:t|Number(targetThumb),kind:"direct-outside-rom"});
      }
      if(fl.pair&&prevAddr===a-2){
        let start=off-2;
        while(off-start<24&&seenLocal.has(ROM_BASE+start-2))start-=2;
        const proof=thumbProvenance.callViaRegister(rom,start,off);
        if(proof&&((proof.target&~1)-ROM_BASE)<erasedTail&&seedTarget(proof.target)&&auditPath){
          computedThumbTargets.set(a,{...proof,site:a,kind:"bl-call-via-register",source:"decoded-caller-constant",
            otherIncomingEdgesProvenAbsent:false});
        }
      }
      // Thumb indirect BL from a literal via LR (compiler/linker trampolines).
      if (fl.link && n>=2 && prevAddr===a-2) {
        const move=romU16(off-2), load=romU16(off-4);
        const rm=(move>>>3)&15;
        if ((move&0xFF87)===0x4686 && (load&0xF800)===0x4800 && rm===((load>>>8)&7)) {
          const literal=((a&~3)+(load&255)*4)>>>0;
          if (literal>=ROM_BASE && literal-ROM_BASE+4<=rom.length) {
            const target=(romU32(literal-ROM_BASE)+(half&0x7ff)*2)|1;
            if(seedTarget(target>>>0)&&auditPath&&
                (literal>=a+2||literal+4<=a-4)&&
                ((target&~1)<a-4||(target&~1)>a)&&
                ((target&~1)<literal||(target&~1)>=literal+4))
              auditThumbLinks.push({producer:a-4,suffix:a,target:target>>>0,form:"literal-link"});
          }
        }
      }
      const isBx = (half & 0xFF87) === 0x4700;
      const isMovPc = (half & 0xFF87) === 0x4687;
      // Two adjacent immutable loads can prove an entry-specific target
      // without treating the field as a table or rewriting either load.
      if(javaDir&&noCartridge&&hostEmptyProfile&&relocKey==="[]"&&!pointerGuess&&
          c===original&&(isBx||isMovPc)&&previousThumbWordField?.site===a-2&&
          previousThumbWordField.rd===((half>>>3)&15)){
        const {literal,effective,ptr,value}=previousThumbWordField;
        const producer=a-4,end=a+2,pool=ROM_BASE+literal,
          targetThumb=isMovPc||!!(value&1),width=targetThumb?2:4,target=(value&-width)>>>0;
        const bounded=(p,w)=>p>=ROM_BASE+0xc0&&p-ROM_BASE+w<=erasedTail;
        const separate=(p,w,q,v)=>p+w<=q||q+v<=p;
        const code=(p,w)=>bounded(p,w)&&!closedDataFence?.intersects(p,w)&&
          !overlapsTypedName(p,w)&&!overlapsVerifiedBattleDescriptor(p,w);
        let dominated=!succs.some(e=>e.addr>=producer&&e.addr<end&&(e.addr!==producer||!e.thumb));
        for(let p=producer;p<end&&dominated;p+=2)
          dominated=(p===producer||!branchTargets.has(keyAt(p,true)))&&!branchTargets.has(keyAt(p&~3,false));
        if(dominated&&(targetThumb||!(value&3))&&!(ptr&3)&&!(effective&3)&&
            bounded(ptr,4)&&bounded(pool,4)&&bounded(effective,4)&&
            code(producer,end-producer)&&code(target,width)&&
            separate(pool,4,effective,4)&&separate(pool,4,producer,6)&&separate(effective,4,producer,6)&&
            separate(target,width,producer,6)&&separate(target,width,pool,4)&&separate(target,width,effective,4)&&
            !thumbKnownLiteralWords?.has(target&~3)){
          succs.push(directEdge(target,targetThumb,a,false,"thumb-rom-word-field"));
          if(auditExit?.site===a)auditExit=null;
          if(rootedArmSwitchArg&&!targetThumb)noteRootedSwitchAdverse(a|1,target);
        }
      }
      // Constant-link veneers emitted as LDR literal + BX/MOV, or as
      // LDR literal; PUSH {rX}; POP {pc}. POP/MOV preserve Thumb on ARMv4T;
      // BX selects ISA by bit zero. Only use same-block adjacent definitions.
      if(fl.term==="dyn"&&prevAddr===a-2){
        let loadAddr=a-2,rm=(half>>>3)&15;
        if(half===0xbd00&&n>=2){
          const push=romU16(off-2),mask=push&255;
          if((push&0xff00)===0xb400&&mask!==0&&(mask&(mask-1))===0){
            rm=31-Math.clz32(mask);loadAddr-=2;
          }else rm=16;
        }else if(!isBx&&!isMovPc)rm=16;
        if(rm<8){
          const load=romU16(loadAddr-ROM_BASE);
          if((load&0xff00)===(0x4800|(rm<<8))){
            const literal=((loadAddr+4)&~3)+(load&255)*4;
            if(literal>=a+2&&literal-ROM_BASE+4<=rom.length){
              const pointer=romU32(literal-ROM_BASE)>>>0;
              const target=(isBx?pointer:pointer|1)>>>0;
              const aligned=target&(target&1?~1:~3), size=target&1?2:4;
              if(aligned>=ROM_BASE+0xc0&&aligned-ROM_BASE+size<=rom.length&&
                  (aligned+size<=literal||aligned>=literal+4)&&seedTarget(target)){
                auditExit=null;
                if(boundedArmSwitches.length&&isBx)noteBoundedArmThumbVeneer(a,target);
                if(rootedArmSwitchArg&&isBx&&!(target&3))noteRootedSwitchAdverse(a|1,target);
              }
            }
          }
        }
      }
      // Infer register targets from a known fall-through; never replace the
      // actual transfer or infer values through an unknown read.
      if(fl.term==="dyn"&&(isBx||isMovPc)&&((half>>>3)&15)<15){
        const reg=(half>>>3)&15;
        const arms=thumbProvenance.branchRegister(rom,off,reg);
        if(arms.length){
          const candidates=arms.map(proof=>{
            const raw=(isBx?proof.value:proof.value|1)>>>0,size=raw&1?2:4,
              offset=(raw&-size)-ROM_BASE;
            if(offset<0xc0||offset+size>erasedTail||
                (offset<off+2&&offset+size>proof.split)||
                arms.some(x=>x.pools.some(p=>offset<p+4&&p<offset+size)))return null;
            if(!(raw&1)&&(raw&3))return null;
            return {addr:(raw&-size)>>>0,thumb:size===2};
          });
          if(candidates.every(Boolean)){
            for(const edge of candidates){
              succs.push(edge);
              if(rootedArmSwitchArg&&!edge.thumb)noteRootedSwitchAdverse(a|1,edge.addr);
            }
            if(auditPath){
              const byMode=[...new Set(candidates.map(edge=>keyAt(edge.addr,edge.thumb)))].sort((a,b)=>a-b);
              computedThumbTargets.set(a,{site:a,targets:byMode,kind:isBx?"bx":"mov-pc",
                source:"branch-alternatives",split:ROM_BASE+arms[0].split,merge:ROM_BASE+arms[0].merge,
                otherIncomingEdgesProvenAbsent:false});
            }
            // Keep auditExit: this slice does not establish dominance
            // over all incoming edges and must not rewrite the transfer.
          }
        }
        let proof;
        if(prevAddr===a-2&&n>=2&&
           (reg>=8||(romU16(off-2)&0xff00)!==(0x4800|(reg<<8)))){
          let start=off-2;
          while(off-start<24&&seenLocal.has(ROM_BASE+start-2))start-=2;
          proof=thumbProvenance.linearRegister(rom,start,off,reg);
        }
        if(proof){
          const raw=(isBx?proof.value:proof.value|1)>>>0;
          const aligned=raw&(raw&1?~1:~3),size=raw&1?2:4;
          if(aligned>=ROM_BASE+0xc0&&aligned-ROM_BASE+size<=erasedTail&&
              !proof.pools.some(p=>aligned-ROM_BASE<p+4&&p<aligned-ROM_BASE+size)&&seedTarget(raw)){
            const highPath=reg>=8||proof.usesHighMove;
            if(!highPath)auditExit=null;
            if(auditPath)computedThumbTargets.set(a,{site:a,target:(aligned|(raw&1))>>>0,kind:isBx?"bx":"mov-pc",
              ...(highPath?{source:"high-register-constant-slice",otherIncomingEdgesProvenAbsent:false}:{})});
          }
        }
      }
      // A stack veneer may push a computed highest register and pop that
      // same word into PC. Other popped registers must match the lower list.
      // Seed a candidate only; alternate ingress/stack effects are not
      // ruled out and the actual PUSH/POP are never rewritten.
      if((half&0xff00)===0xbd00&&prevAddr===a-2){
        const popMask=half&255;
        for(let push=off-2;off-push<=12&&seenLocal.has(ROM_BASE+push);push-=2){
          const op=romU16(push);
          if((op&0xff00)===0xb400){
            const mask=op&255,reg=31-Math.clz32(mask);
            if(mask&&popMask===(mask^(1<<reg))){
              let start=push-2;
              while(push-start<24&&seenLocal.has(ROM_BASE+start-2))start-=2;
              if(seenLocal.has(ROM_BASE+start)){
                const proof=thumbProvenance.linearRegister(rom,start,push,reg);
                if(proof){
                  const target=proof.value&~1,offset=target-ROM_BASE;
                  if(offset>=0xc0&&offset+2<=erasedTail&&
                      !proof.pools.some(p=>offset<p+4&&p<offset+2)&&seedTarget((target|1)>>>0)&&auditPath)
                    computedThumbTargets.set(a,{site:a,target:(target|1)>>>0,kind:"pop-pc",
                      source:"stack-register-candidate",otherIncomingEdgesProvenAbsent:false});
                }
              }
            }
            break;
          }
          if(op!==0x46c0&&(op&0xe000)!==0x2000&&(op&0xffc0)!==0x4280)break;
        }
      }
      // A Thumb return address may be intentionally manufactured with
      // ADR/ADD and stored by PUSH {...,LR}, then consumed by POP {...,PC}.
      if((half&0xff00)===0xbd00&&n>=4&&prevAddr===a-2&&romU16(off-2)===(0xb500|(half&255))){
        const mov=romU16(off-4),add=romU16(off-6),adr=romU16(off-8),rm=(mov>>>3)&15;
        if(rm<8&&(mov&0xff87)===0x4686&&(adr&0xff00)===(0xa000|(rm<<8))){
          let adjustment=null;
          if((add&0xff00)===(0x3000|(rm<<8)))adjustment=add&255;
          else if((add&0xfe3f)===(0x1c00|(rm<<3)|rm))adjustment=(add>>>6)&7;
          if(adjustment!==null)seedTarget(((((a-4)&~3)+4*(adr&255)+adjustment)|1)>>>0);
        }
      }
      // An empty Thumb LDM reads PC from its base. Follow a same-block
      // ADR, immediate adjustment, STR and a zero-offset base alias.
      if((half&0xf8ff)===0xc800&&n>=4&&prevAddr===a-2){
        const mov=romU16(off-2),store=romU16(off-4),add=romU16(off-6),adr=romU16(off-8);
        const reg=store&7,base=(store>>>3)&7,loadBase=(half>>>8)&7;
        if(base!==reg&&(store&0xffc0)===0x6000&&mov===(0x1c00|(base<<3)|loadBase)&&
            (adr&0xff00)===(0xa000|(reg<<8))){
          let delta=null;
          if((add&0xff00)===(0x3000|(reg<<8)))delta=add&255;
          else if((add&0xfe3f)===(0x1c00|(reg<<3)|reg))delta=(add>>>6)&7;
          if(delta!==null)seedTarget(((((a-4)&~3)+4*(adr&255)+delta)|1)>>>0);
        }
      }
      // Common agbcc switch: LSL r0,#2; LDR r1,table; ADD r0,r0,r1;
      // LDR r0,[r0]; MOV pc,r0. Table entries are even but remain Thumb.
      if (half === 0x4687 && n>=4 && prevAddr===a-2 &&
          romU16(off-2)===0x6800 && romU16(off-4)===0x1840 && (romU16(off-8)&0xffc7)===0x0080) {
        const load=romU16(off-6);
        if ((load&0xff00)===0x4900) {
          const literal=((a-2)&~3)+(load&255)*4;
          if(literal>=ROM_BASE&&literal-ROM_BASE+4<=rom.length){
            const table=romU32(literal-ROM_BASE);
            const targets=[];
            if((table&3)===0&&table>=ROM_BASE&&table-ROM_BASE+4<=rom.length&&Math.abs(table-a)<1024) {
              for(let q=table-ROM_BASE;q+4<=rom.length&&q<table-ROM_BASE+256;q+=4){
                const target=romU32(q);
                if(target<ROM_BASE||target-ROM_BASE+2>rom.length||Math.abs(target-a)>65536||(target&1))break;
                targets.push(target|1);
              }
            }
            if(targets.length>=2)for(const target of targets)seedTarget(target>>>0);
          }
        }
      }

      if ((half & 0xFF87) === 0x4487 && prevAddr === a - 2) {
        const previous = romU16(off-2), rm = (half >>> 3) & 15;
        if ((previous & 0xF800) === 0x2000 && ((previous >>> 8)&7) === rm)
          seedTarget((a+4+(previous&255))|1);
        else if(proveThumbAddPcSlice&&rm<8&&n>=2){
          let start=off-2;
          while(off-start<24&&seenLocal.has(ROM_BASE+start-2))start-=2;
          const proof=thumbProvenance.linearRegister(rom,start,off,rm);
          if(proof){
            const raw=(a+4+proof.value)>>>0, pos=(raw&~1)-ROM_BASE;
            // Keep the transfer dynamic. This is only an edge from the
            // proven current block, never evidence about alternative entry.
            if(pos>=0xc0&&pos+2<=erasedTail&&
                (pos+2<=start||pos>=off+2)&&!proof.pools.some(p=>pos<p+4&&p<pos+2)&&
                seedTarget((raw|1)>>>0)&&auditPath)
              computedThumbTargets.set(a,{site:a,target:(raw|1)>>>0,kind:"add-pc",
                source:"local-constant-slice",otherIncomingEdgesProvenAbsent:false});
          }
        }
      }
      if ((isBx || isMovPc) && prevAddr === a - 2) {
        const rm = (half >>> 3) & 15;
        let last = romU16(off - 2), adr = prevAddr, delta = 0;
        // Common Thumb address construction: ADR Rx, label; ADD/SUB Rx, #imm.
        if (n >= 2 && (last & 0xF000) === 0x3000 && ((last >>> 8) & 7) === rm) {
          delta = (last & 255) * ((last & 0x0800) ? -1 : 1);
          last = romU16(off - 4);
          adr -= 2;
        }
        if ((last & 0xF800) === 0xA000 && ((last >>> 8) & 7) === rm) {
          const target = ((((adr + 4) & ~3) + (last & 255) * 4) + delta) >>> 0;
          seedTarget(isMovPc ? (target | 1) >>> 0 : target);
        }
      }
      if(auditPath&&auditExit?.site===a&&auditExit.kind==="dynamic"){
        const adjacent=prevAddr===a-2;
        const context=translationAudit.thumbTargetContext(half,adjacent?romU16(off-2):null,
          adjacent&&seenLocal.has(a-4)?romU16(off-4):null);
        if(context)auditExit.targetContext=context;
      }
      previousThumbWordLoad=thumbWordLoad?.code===c?thumbWordLoad:null;
      previousThumbWordField=thumbWordField?.code===c?thumbWordField:null;
      exactThumbTail=!fl.pair&&c===original&&original!==null?exactThumbTail+1:0;
      prevAddr = a;
      const adv = fl.pair ? 4 : 2;
      a = (a + adv) >>> 0;
      // BL: el punto de retorno es el LR que pone la traducción (target|1 para
      // BL a ARM, addr+4 para BL a Thumb), no necesariamente addr+4.
      if (!thumbCaseCall&&((fl.pair && fl.term === "uncond") || fl.link)){
        if(fl.pair){
          let start=off;
          while(off-start<24&&seenLocal.has(ROM_BASE+start-2))start-=2;
          // Summary edge from the decoded BL through its proven leaf and
          // return fall-through. It is independent of CFG visitation order
          // and never discharges other entries into the register transfer.
          const trace=thumbProvenance.returnTransfer(rom,start,off);
          if(trace){
            const raw=(trace.isBx?trace.value:trace.value|1)>>>0;
            const size=raw&1?2:4,offset=(raw&-size)-ROM_BASE;
            if(offset>=0xc0&&offset+size<=erasedTail&&
               !trace.pools.some(p=>offset<p+4&&p<offset+size)){
              const edge={addr:(raw&-size)>>>0,thumb:size===2,viaReturn:true};
              succs.push(edge);
              if(auditPath){
                const site=ROM_BASE+trace.at;
                computedThumbTargets.set(site,{site,target:keyAt(edge.addr,edge.thumb),kind:trace.isBx?"bx":"mov-pc",
                  source:"direct-leaf",call:ROM_BASE+off,callee:ROM_BASE+trace.call.target});
              }
            }
          }
        }
        if(reserveThumbReturns&&fl.pair&&c===original)
          succs.push({...directEdge(a,true,prevAddr,true,"thumb-link-continuation"),directThumbReturn:true});
        else
          succs.push({ addr: a, thumb: true, local:true, directThumbReturn:!!fl.pair });
      }
      if (javaDir && (half & 0xFF00) === 0xDF00) {
        if(biosTransfer){term=true;break;}
        continuation={addr:a,returns:false};
        lines.push(`  R[15] = 0x${a.toString(16)}u;`);
        succs.push({ addr: a, thumb: true }); term = true; break;
      }
      if (fl.term) { term = true; break; }
    } else {
      if (off + 4 > rom.length) break;
      const instr = romU32(off) >>> 0;
      // ARM7TDMI ignores NV. An all-ones padding word is not an SWI
      // boundary and must not spend the block budget one word at a time.
      const armSwi=(instr>>>28)!==15&&(instr&0x0f000000)===0x0f000000;
      const asm = disasmARM(instr, a);
      const original=translateARM(instr,a),field=scalarProof?.arm(off,instr);
      const biosTransfer=javaBiosTransfer(instr,false);
      let c=biosTransfer?javaBiosTransferCode(biosTransfer,a):original,provedPcLiteral=null,armWordLiteral=null;
      if(instr===0xef0c0000||(instr>=0xef100000&&instr<=0xef180000&&(instr&0xffff)===0))
        c=lowerBiosVisual(off,false,n)||c;
      if(noCartridge&&(instr===0xef0b0000||instr===0xef0c0000))
        c=lowerPaletteTransfer(off,false,n,instr===0xef0c0000)||c;
      // LDR Rd,[PC,+/-imm12] sin write-back. ARMv4T conserva estado
      // ARM al cargar PC; una lectura estática también descubre ese destino.
      if(noCartridge && (instr&0x0f7f0000)===0x051f0000 && (instr>>>28)!==15){
        const address=a+8+((instr&0x800000)?1:-1)*(instr&4095),rd=(instr>>>12)&15;
        const lowered=lowerWordLiteral(address,rd,instr>>>28);
        if(lowered){
          c=lowered.code;
          (armKnownLiteralWords??=new Set()).add(lowered.aligned);
          if(auditPath)auditLiteralReads.push(lowered.aligned);
          if(rd<13&&(instr>>>28)===14&&address===lowered.aligned)armWordLiteral={rd,...lowered};
          if(rd===15){
            const target=(lowered.value&~3)>>>0;
            if(target>=ROM_BASE&&inRom(target-ROM_BASE))succs.push({addr:target,thumb:false});
            // The ROM word bus sees the aligned word, not the nominal
            // byte address. The same ARM7 rotation used by the emitted
            // load proves its dispatch key even when that address is odd.
            const pool=lowered.aligned;
            if(auditPath&&pool>=ROM_BASE+0xc0&&pool-ROM_BASE+4<=erasedTail&&
                target>=ROM_BASE+0xc0&&target-ROM_BASE+4<=erasedTail&&target!==pool&&pool!==a&&
                ((instr>>>28)===14||pool!==a+4))
              provedPcLiteral={edge:succs[succs.length-1],code:c};
          }
        }
      }
      if(noCartridge&&c===original&&c!==null)c=lowerArmSubwordLiteral(a,instr)??c;
      if(noCartridge&&n>0&&prevAddr===a-4)c=lowerArmInlineScalar(off,instr,n)||lowerArmMirroredScalar(off,instr,n)||(c===original?(lowerArmShift32Literal(off,instr,n)||lowerArmDerivedLiteral(off,instr,n)):null)||c;
      if(javaDir)c=javaArmBlock(instr)??c;
      // LDR Rn,[PC,#imm] seguido de LDMIA Rn!,{PC} en el mismo bloque:
      // dos lecturas estáticas de una tabla; incorpora solo el destino.
      if(noCartridge && ((instr&0xfff0ffff)>>>0)===0xe8b08000 && prevAddr===a-4){
        const previous=romU32(off-4),rn=(instr>>>16)&15;
        if(rn!==15 && ((previous&0xff7f0000)>>>0)===0xe51f0000 && ((previous>>>12)&15)===rn){
          const first=a+4+((previous&0x800000)?1:-1)*(previous&4095)-ROM_BASE;
          if(first>=0&&first+4<=rom.length&&!(first&3)){
            const second=romU32(first)-ROM_BASE;
            if(second>=0&&second+4<=rom.length&&!(second&3)){
              const target=(romU32(second)&~3)>>>0;
              c=`R[${rn}] = 0x${(ROM_BASE+second+4).toString(16)}u; R[15] = 0x${target.toString(16)}u; goto gba_dispatch;`;
              translatedLiterals++;
              if(target>=ROM_BASE&&inRom(target-ROM_BASE))succs.push({addr:target,thumb:false});
            }
          }
        }
      }
      if(localArmPublishers.has(a))c=`NativeLocalArmDispatch.select${localArmPublishers.get(a)}(g);`;
      if(localArmLoads.has(a)){
        const i=localArmLoads.get(a),p=localArmPlans[i];
        c=`NativeLocalArmDispatch.target${i}(g);`;
        for(const t of p.targets)if(t!==null)seedTarget(t);
        if(p.continuation!==null)seedTarget(p.continuation);
        guardedLocalTransfers.add(p.bx);
      }
      if(armNulCatalogues.has(a))c=`NativeArmNulText.label${armNulCatalogues.get(a)}(g);`;
      if(armNulLoads.has(a))c=`NativeArmNulText.char${armNulLoads.get(a)}(g);`;
      if(armNulRows.has(a))c=`NativeArmNulText.row${armNulRows.get(a)}(g);`;
      if(monoTextLoads.has(a))c=`NativeMonoGlyph.char${monoTextLoads.get(a)}(g);`;
      if(monoGlyphRows.has(a))c=`NativeMonoGlyph.row${monoGlyphRows.get(a)}(g);`;
      if(monoPackedSites.has(a))c=`NativeMonoGlyph.packed${monoPackedSites.get(a)}(g);`;
      if(recordHeaders.has(a))c=`NativeRecordCursor.header${recordHeaders.get(a)}(g);`;
      if(recordRows.has(a))c=`NativeRecordCursor.row${recordRows.get(a)}(g);`;
      if(typedRow.has(a))c=`NativeCrtData.row${typedRow.get(a)}(g);`;
      if(typedCall.has(a)){
        const i=typedCall.get(a);
        c=`if (g.cond(1)) { NativeCrtData.copy${i}(g); }`;
        for(const r of typedCrt[i].rows)if(r.bank)for(const t of r.bank.externalTargets)seedTarget(t);
      }
      if(rangeSites.has(a)&&c!==null){
        const i=rangeSites.get(a);
        c=`if(!NativeCrtData.initialize${i}(g)){ ${c} }`;
        for(const r of initRanges[i].records){seedTarget(r.startGetter);seedTarget(r.endGetter);}
      }
      const banksAtSite=armBankSites.get(a)?.filter(i=>!!armStartupBanks[i].thumb===false);
      if(banksAtSite?.length&&c!==null){
        const known=banksAtSite.map(i=>`NativeCrtData.armBank${i}(g)`).join("||");
        c=`if(!(${known})){ ${c} }`;
        for(const i of banksAtSite)for(const target of armStartupBanks[i].externalTargets)seedTarget(target);
      }
      c=scalarField(field,original,c,a);
      if(boundedArmSwitchSites.has(a)&&c===original&&c!==null){
        const i=boundedArmSwitchSites.get(a),p=boundedArmSwitches[i];
        if(!p.alternate&&!p.thumbInteriorVeneers?.size){
          c=localArmModule.guardBoundedSwitch(p,i,c);
          p.ungatedLine=original.replace(/goto gba_dispatch;/g,"return;");
          p.gatedLine=c.replace(/goto gba_dispatch;/g,"return;");
          for(const t of p.targets)seedTarget(t);
          p.lowered=true;
        }
      }
      const absentCdp=c===null&&resetLinear&&n>0&&prevAddr===a-4&&off+8<=erasedTail?
        armPredicatedAbsentCdp(instr):null;
      if(absentCdp!==null&&!closedDataFence?.intersects(a,4)&&!overlapsTypedName(a,4)&&
          !overlapsVerifiedBattleDescriptor(a,4)){
        const after=(a+4)>>>0,site=a.toString(16);
        lines.push(`  /* 0x${site}: ${asm} */`,
          `  R[15] = 0x${((a+8)>>>0).toString(16)}u;`,
          `  if (g.cond(${absentCdp})) g.unsupported("CDP p14 no disponible en 0x${site}");`,
          `  R[15] = 0x${after.toString(16)}u;`, "  return;");
        auditUndefinedTaken={site:a,condition:absentCdp,family:"arm.cdp-p14"};
        continuation={addr:after,returns:true};
        succs.push(directEdge(after,false,a,true,"predicated-fallthrough",absentCdp^1));
        if(animationFence)animationFence.protect(a,4);
        n++; // The skipped word still consumes an ordinary A32 instruction slot.
        term=true;
        break;
      }
      if (c === null) { if(auditPath||reserveRomArmIrq)auditUnsupported=a; lines.push(`  /* (dato) 0x${instr.toString(16)} */`); break; }
      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);
      /* ARM: R15 en ejecución = dirección de instrucción + 8 (pipeline) */
      lines.push(`  R[15] = 0x${((a + 8) >>> 0).toString(16)}u;`);
      if(rootedSwitchReads&&c===original){
        const mode=(instr&0xfff00070)>>>0;
        if(mode===0xe7d00000||mode===0xe7900000)rootedSwitchReads.push({site:a,line:lines.length,original:c});
      }
      lines.push(`  ${c.replace(/goto gba_dispatch;/g, "return;")}`);
      if(auditPath&&armSwi)auditBiosCalls.push({site:a,service:instr>>>16&255});
      const fl = armFlow(instr, a);
      resetLinear=resetLinear&&original!==null&&c===original&&armSequentialImmediateAlu(instr);
      if(animationFence){
        animationFence.protect(a,4);
        animationFence.armLiteral(a,instr);
      }
      const closedPcLiteral=provedPcLiteral!==null&&provedPcLiteral.code===c;
      if(closedPcLiteral){
        // Do not seed an extra route or change ordering; the literal
        // successor above is the first edge added for this instruction.
        const edge=provedPcLiteral.edge;
        if(rootedArmSwitchArg&&!edge.thumb)noteRootedSwitchAdverse(a,edge.addr);
        edge.auditDirect={from:key,site:a};
        edge.auditRoute={kind:"rom-literal-target",condition:instr>>>28};
      }
      let closedPredicatedVeneer=false,closedLocalShiftedPc=false,closedLiteralMove=false;
      // A literal value is available to an immediately adjacent MOV PC,Rm
      // only on this block's entry path. No register is substituted at
      // runtime, and a separately entered MOV remains an indirect jump.
      if(javaDir&&noCartridge&&hostEmptyProfile&&relocKey==="[]"&&!pointerGuess&&
          !closedPcLiteral&&previousArmWordLiteral&&prevAddr===a-4&&c===original&&
          (instr>>>28)!==15&&((instr&0x0ffffff0)===0x01a0f000)&&
          previousArmWordLiteral.rd===(instr&15)&&!branchTargets.has(keyAt(a,false))){
        const {aligned:pool,value:raw}=previousArmWordLiteral,target=(raw&~3)>>>0,condition=instr>>>28;
        const begin=a-4,end=a+4,
          inBody=p=>p>=ROM_BASE+0xc0&&p-ROM_BASE+4<=erasedTail,
          free=(p,w)=>!closedDataFence?.intersects(p,w)&&!overlapsTypedName(p,w)&&
            !overlapsVerifiedBattleDescriptor(p,w);
        const otherEntry=succs.some(e=>e.addr>=begin&&e.addr<end&&(e.addr!==begin||e.thumb))||
          [begin,begin+2,a,a+2].some(p=>branchTargets.has(keyAt(p,true)));
        if(!otherEntry&&!(raw&2)&&inBody(pool)&&inBody(target)&&pool!==target&&
            (pool+4<=begin||pool>=end)&&(target+4<=begin||target>=end)&&
            free(begin,8)&&free(target,4)&&(condition===14||inBody(end)&&pool!==end&&free(end,4))){
          succs.push(directEdge(target,false,a,false,"rom-literal-mov-pc",condition));
          closedLiteralMove=true;
          if(rootedArmSwitchArg)noteRootedSwitchAdverse(a,target);
        }
      }
      if((fl.term==="dyn"||fl.predicatedIndirect)&&javaDir&&noCartridge&&hostEmptyProfile&&relocKey==="[]"&&
          !pointerGuess&&!(a&3)&&off>=0xc4&&exactArmTail>=1&&prevAddr===a-4&&c===original){
        const index=armLocalShiftedPc(romU32(off-4),instr,a);
        if(index){
          const {condition,target}=index,source=a-4,end=a+4,
            alternate=succs.some(e=>e.addr>=source&&e.addr<end&&(e.addr!==source||e.thumb))||
              branchTargets.has(keyAt(a,false))||
              [source,source+2,a,a+2].some(p=>branchTargets.has(keyAt(p,true)));
          const free=(p,w)=>!closedDataFence?.intersects(p,w)&&!overlapsTypedName(p,w)&&
            !overlapsVerifiedBattleDescriptor(p,w);
          if(!alternate&&target>=ROM_BASE+0xc0&&target-ROM_BASE+4<=erasedTail&&
              (target+4<=source||target>=end)&&free(source,8)&&free(target,4)&&
              (condition===14||end-ROM_BASE+4<=erasedTail&&free(end,4))){
            succs.push(directEdge(target,false,a,false,"arm-pc-shifted-offset",condition));
            if(condition!==14)succs.push(directEdge(end,false,a,false,"predicated-fallthrough",condition^1));
            auditShiftedPc.push({site:a,producer:source,...index,...(condition===14?{}:{fallthrough:end})});
            closedPredicatedVeneer=condition!==14;
            closedLocalShiftedPc=true;
            if(rootedArmSwitchArg)noteRootedSwitchAdverse(a,target);
          }
        }
      }
      // An original ADR copied through ordinary ARM MOV/MOVS can feed
      // BX{cc}. Preserve live flags and prove only this source-block edge,
      // not other entries that may be discovered later at the BX.
      if(fl.predicatedIndirect&&(instr&0x0ffffff0)===0x012fff10&&(instr&15)<13&&
          javaDir&&noCartridge&&hostEmptyProfile&&relocKey==="[]"&&!pointerGuess&&
          !closedPredicatedVeneer&&exactArmTail>=2&&prevAddr===a-4&&c===original){
        const proof=armCopiedAdrValue(instr&15,a,exactArmTail,p=>romU32(p-ROM_BASE));
        if(proof){
          const thumb=!!(proof.raw&1),target=(proof.raw&(thumb?~1:~3))>>>0,width=thumb?2:4,
            begin=proof.producer,end=a+4,condition=instr>>>28;
          let alternate=succs.some(e=>e.addr>=begin&&e.addr<end&&(e.addr!==begin||e.thumb));
          for(let p=begin;p<end&&!alternate;p+=2)
            alternate=branchTargets.has(keyAt(p,true))||(p!==begin&&!(p&3)&&branchTargets.has(keyAt(p,false)));
          const code=(p,w)=>p>=ROM_BASE+0xc0&&p-ROM_BASE+w<=erasedTail&&
            !closedDataFence?.intersects(p,w)&&!overlapsTypedName(p,w)&&!overlapsVerifiedBattleDescriptor(p,w);
          if(!alternate&&(thumb||!(proof.raw&3))&&code(begin,end-begin)&&code(target,width)&&code(end,4)&&
              !armKnownLiteralWords?.has(target&~3)&&!armKnownLiteralWords?.has(end)&&
              (target+width<=begin||target>=end)){
            succs.push(directEdge(target,thumb,a,false,"arm-predicated-copied-adr-bx",condition),
              directEdge(end,false,a,false,"predicated-fallthrough",condition^1));
            closedPredicatedVeneer=true;
            if(rootedArmSwitchArg&&!thumb)noteRootedSwitchAdverse(a,target);
          }
        }
      }
      if(!closedPredicatedVeneer&&fl.predicatedIndirect&&(instr&0x0ffffff0)===0x012fff10&&(instr&15)<14&&
          n>=1&&prevAddr===a-4&&off+8<=erasedTail){
        // A taken BX sees an unconditional adjacent producer in this
        // block, or the same producer followed by a write to LR alone.
        // A separately entered BX has neither fact.
        const previous=romU32(off-4);
        const linked=n>=2&&seenLocal.has(a-8)&&(previous===0xe1a0e00f||previous===0xe28fe000);
        const producer=linked?a-8:a-4;
        const op=linked?romU32(off-8):previous,reg=instr&15;
        let target=armAdrTarget(op,producer,reg),pool=-1;
        // Word LDR [PC,#±imm] without writeback. Cartridge contents are
        // immutable; an aligned literal gives the same pointer in detached Java.
        if(target===null&&((op&0xff7f0000)>>>0)===0xe51f0000&&(op>>>12&15)===reg){
          const literal=producer+8+((op&0x800000)?1:-1)*(op&4095);
          const pos=literal-ROM_BASE;
          if((literal&3)===0&&pos>=0xc0&&pos+4<=erasedTail&&
              (literal+4<=producer||literal>=a+8)){
            pool=literal;
            target=romU32(pos);
          }
        }
        if(target!==null&&(target&1||!(target&3))){
          const address=target&~1,thumb=!!(target&1),width=thumb?2:4;
          if(address>=ROM_BASE+0xc0&&address-ROM_BASE+width<=erasedTail&&
              (address<producer||address>=a+4)&&
              (pool<0||address+width<=pool||address>=pool+4)){
            const condition=instr>>>28;
            if(rootedArmSwitchArg&&!thumb)noteRootedSwitchAdverse(a,address);
            succs.push(directEdge(address,thumb,a,false,pool<0?"pc-derived":"rom-literal-target",condition),
              directEdge(a+4,false,a,false,"predicated-fallthrough",condition^1));
            closedPredicatedVeneer=true;
          }
        }
      }
      if(auditPath&&fl.predicatedIndirect&&!closedPcLiteral&&!closedLiteralMove&&!closedPredicatedVeneer&&!guardedLocalTransfers.has(a))
        auditPredicatedArms.push({site:a,condition:instr>>>28,
          kind:(instr&0x0fffffff)===0x012fff1e?"return":"dynamic",
          family:biosTransfer?"bios-soft-reset":translationAudit.indirectFamily(false,instr)});
      if((auditPath||rootedArmSwitchArg)&&fl.term==="dyn"&&!closedPcLiteral&&!closedLiteralMove&&!closedLocalShiftedPc&&!guardedLocalTransfers.has(a))
        auditExit={site:a,kind:instr===0xe12fff1e?"return":"dynamic",
          family:biosTransfer?"bios-soft-reset":translationAudit?.indirectFamily(false,instr)};
      for(let i=0;i<fl.succ.length;i++){
        const t=fl.succ[i],b=(instr&0x0e000000)===0x0a000000;
        if(t>=ROM_BASE&&inRom(t-ROM_BASE)){
          const kind=b?(i===0?"encoded-target":"link-continuation"):"pc-derived";
          succs.push(directEdge(t&~1,(t&1)===1,a,false,kind,instr>>>28));
        }else if(auditPath)auditExternal.push({site:a,target:t,kind:"direct-outside-rom"});
      }
      /* Registro de enlaces: data-proc (no-test) que usa PC como fuente y escribe
       * un registro ≠ PC → `MOV R14,PC`, `ADD R14,PC,#0`, `ADD Rd,PC,#imm`... */
      {
        const rd = (instr >> 12) & 0xf;
        if ((instr & 0x0c000000) === 0x00000000 && rd !== 15) {
          const op = (instr >> 21) & 0xf;
          if (op < 8 || op > 11) {
            const I = (instr >> 25) & 1;
            const rn = (instr >> 16) & 0xf;
            const rm = instr & 0xf;
            if (I && rn === 15) linkRegs.add(rd);
            else if (!I && rm === 15 && ((instr >> 7) & 0x1f) === 0) linkRegs.add(rd);
          }
        }
      }
      let closedBxTarget=false;
      if (fl.term === "dyn" && prevAddr === a - 4) {
        if(javaDir&&noCartridge&&hostEmptyProfile&&relocKey==="[]"&&!pointerGuess&&
            !(a&3)&&off>=0xc8&&n>=2&&seenLocal.has(a-8)&&exactArmTail>=2&&c===original){
          const candidate=armImmediateSpsrReturn(romU32(off-8),romU32(off-4),instr,a);
          if(candidate){
            const begin=a-8,end=a+4,width=candidate.thumb?2:4,target=candidate.addr;
            let alternate=succs.some(e=>e.addr>=begin&&e.addr<end&&(e.addr!==begin||e.thumb));
            for(let p=begin;p<end&&!alternate;p+=2)
              alternate=branchTargets.has(keyAt(p,true))||
                (p!==begin&&!(p&3)&&branchTargets.has(keyAt(p,false)));
            const unclassified=(p,w)=>!closedDataFence?.intersects(p,w)&&!overlapsTypedName(p,w)&&
              !overlapsVerifiedBattleDescriptor(p,w);
            if(!alternate&&target>=ROM_BASE+0xc0&&target-ROM_BASE+width<=erasedTail&&
                (target+width<=begin||target>=end)&&unclassified(begin,12)&&unclassified(target,width)){
              succs.push(directEdge(target,candidate.thumb,a,false,"spsr-adr-return",14));
              auditSpsrAdrReturn={site:a,writer:begin,addressProducer:a-4,control:candidate.control,
                target:keyAt(target,candidate.thumb),mode:candidate.thumb?"Thumb":"ARM"};
              auditExit=null;
            }
          }
        }
        // A local word in WRAM is not immutable ROM data. Admit only a
        // reset-local store and its exact LDM^ slot. The genuine reset
        // prefix has no MMIO, DMA setup, calls or alternative entries.
        // This adds a candidate block; the ordinary LDM/SPSR still runs.
        if(javaDir&&noCartridge&&hostEmptyProfile&&relocKey==="[]"&&!pointerGuess&&
            key===entryTarget&&key>=ROM_BASE+0xc0&&(romU32(0)>>>24)===0xea&&
            !(a&3)&&n>=5&&exactArmTail===n&&a===key+4*n&&c===javaArmBlock(instr)){
          const begin=a-20,words=[20,16,12,8,4].map(k=>romU32(off-k)),
            candidate=armLocalStackSpsrReturn(...words,instr,a);
          if(candidate){
            let sound=!succs.length;
            for(let p=key;p<a&&sound;p+=4){
              if(branchTargets.has(keyAt(p,true))||branchTargets.has(keyAt(p+2,true))||
                  (p!==key&&branchTargets.has(keyAt(p,false))))sound=false;
              if(p<begin){
                const w=romU32(p-ROM_BASE);
                if(!armSequentialImmediateAlu(w)&&armMaskedImmediateBank(w)===null)sound=false;
              }
            }
            if(branchTargets.has(keyAt(a,true))||branchTargets.has(keyAt(a+2,true))||
                branchTargets.has(keyAt(a,false)))sound=false;
            const width=candidate.thumb?2:4,target=candidate.addr,
              free=(p,w)=>!closedDataFence?.intersects(p,w)&&!overlapsTypedName(p,w)&&
                !overlapsVerifiedBattleDescriptor(p,w);
            if(sound&&target>=ROM_BASE+0xc0&&target-ROM_BASE+width<=erasedTail&&
                (target+width<=key||target>=a+4)&&free(key,a+4-key)&&free(target,width)){
              succs.push(directEdge(target,candidate.thumb,a,false,"spsr-ldm-stack-return",14));
              auditSpsrStackReturn={site:a,writer:a-4,addressProducer:a-12,store:a-8,stack:candidate.stack,
                slot:candidate.slot,control:candidate.control,target:keyAt(target,candidate.thumb),
                mode:candidate.thumb?"Thumb":"ARM"};
              auditExit=null;
            }
          }
        }
        const bx=(instr & 0xFFFFFFF0)===(0xE12FFF10 | 0);
        const movPc=(instr & 0xFFFFFFF0)===(0xE1A0F000 | 0);
        // An immediately stored ADR value can be read back with LDR pc.
        // Seeds are possible successors only; the memory access still runs.
        if(n>=2&&((instr&0xfe50f000)>>>0)===0xe410f000){
          const store=romU32(off-4),reg=store>>>12&15,base=instr>>>16&15;
          const offset=op=>(op&0x01000000)?((op&0x00800000)?1:-1)*(op&4095):0;
          if(((store&0xff700000)>>>0)===0xe5000000&&base<15&&base!==reg&&reg<15&&
              (store>>>16&15)===base&&offset(store)===offset(instr)){
            const target=armAdrTarget(romU32(off-8),a-8,reg);
            if(target!==null)seedTarget((target&~3)>>>0);
          }
        }
        // An empty ARM register list transfers PC but computes addressing
        // and writeback as though there were sixteen entries.
        if(javaDir&&n>=3&&((instr&0xfe50ffff)>>>0)===0xe8100000){
          const loadBase=(instr>>>16)&15,mov=romU32(off-4),store=romU32(off-8),base=mov&15,reg=(store>>>12)&15;
          const up=(instr&0x00800000)!==0,pre=(instr&0x01000000)!==0;
          const delta=up?(pre?4:0):(pre?-64:-60);
          if(loadBase<15&&base<15&&base!==reg&&reg<15&&mov===(0xe1a00000|(loadBase<<12)|base)>>>0&&
              ((store&0xff700000)>>>0)===0xe5000000&&((store>>>16)&15)===base&&
              ((store&0x00800000)?1:-1)*(store&4095)===delta){
            const target=armAdrTarget(romU32(off-12),a-12,reg);
            if(target!==null)seedTarget((target&~3)>>>0);
          }
        }
        // STM/LDM use architectural register order, not the name of the
        // source register. Match the stored and loaded word across writeback.
        if(n>=2&&((instr&0xfe508000)>>>0)===0xe8108000){
          const store=romU32(off-4),adr=romU32(off-8),reg=(adr>>>12)&15,base=(instr>>>16)&15;
          if(((store&0xfe500000)>>>0)===0xe8000000&&base<15&&reg<15&&base!==reg&&
              ((store>>>16)&15)===base&&((instr|store)&(1<<base))===0){
            const dst=blockSlot(store,reg),src=blockSlot(instr,15);
            if(dst&&src&&dst.offset===dst.step+src.offset){
              const target=armAdrTarget(adr,a-8,reg);
              if(target!==null)seedTarget((target&~3)>>>0);
            }
          }
        }
        if((bx||movPc)&&(instr&15)<13&&javaDir&&noCartridge&&hostEmptyProfile&&relocKey==="[]"&&!pointerGuess&&
            !(a&3)&&exactArmTail>=2&&c===original){
          const proof=armCopiedAdrValue(instr&15,a,exactArmTail,p=>romU32(p-ROM_BASE));
          if(proof){
            const thumb=bx&&!!(proof.raw&1),target=(proof.raw&(thumb?~1:~3))>>>0,width=thumb?2:4,
              begin=proof.producer,end=a+4;
            let alternate=succs.some(e=>e.addr>=begin&&e.addr<end&&(e.addr!==begin||e.thumb));
            for(let p=begin;p<end&&!alternate;p+=2)
              alternate=branchTargets.has(keyAt(p,true))||
                (p!==begin&&!(p&3)&&branchTargets.has(keyAt(p,false)));
            const free=(p,w)=>!closedDataFence?.intersects(p,w)&&!overlapsTypedName(p,w)&&
              !overlapsVerifiedBattleDescriptor(p,w);
            if(!alternate&&(thumb||!(proof.raw&3))&&begin>=ROM_BASE+0xc0&&
                target>=ROM_BASE+0xc0&&target-ROM_BASE+width<=erasedTail&&
                (target+width<=begin||target>=end)&&free(begin,end-begin)&&free(target,width)){
              succs.push(directEdge(target,thumb,a,false,"arm-copied-adr-transfer",14));
              auditArmCopiedAdr={site:a,producer:begin,copies:proof.copies,raw:proof.raw,target:keyAt(target,thumb),
                transfer:bx?"BX":"MOV PC",mode:thumb?"Thumb":"ARM"};
              auditExit=null;
              closedBxTarget=bx;
            }
          }
        }
        if((bx||movPc)&&!auditArmCopiedAdr){
          const r=instr&15;
          let previous=romU32(off-4),at=prevAddr;
          // ARMv4T interworking call: materialize the target, form the link
          // from the architectural PC, then BX. The link changes only LR.
          if(bx&&r<14&&n>=2&&(previous===0xe1a0e00f||previous===0xe28fe000)){
            previous=romU32(off-8);at-=4;
          }
          let target=armAdrTarget(previous,at,r);
          if(bx&&r<15&&target===null&&((previous&0xff7f0000)>>>0)===0xe51f0000&&
              (previous>>>12&15)===r){
            const literal=at+8+((previous&0x800000)?1:-1)*(previous&4095);
            const pos=literal-ROM_BASE;
            if((literal&3)===0&&pos>=0xc0&&pos+4<=rom.length)target=romU32(pos);
          }
          if(bx&&target===null&&r<13&&n>=2&&seenLocal.has(a-8)&&
              romU32(off-4)===((0xe2800001|(r<<16)|(r<<12))>>>0)){
            // Some startup veneers store the untagged Thumb label and set
            // its mode bit in ARM with ADD #1. Only prove this when both
            // unconditional producers ran contiguously in this block.
            const load=romU32(off-8);
            if(((load&0xff7ff000)>>>0)===((0xe51f0000|(r<<12))>>>0)){
              const literal=a+((load&0x800000)?1:-1)*(load&4095),pos=literal-ROM_BASE;
              if((literal&3)===0&&pos>=0xc0&&pos+4<=erasedTail&&
                  (literal+4<=a-8||literal>=a+4)){
                const raw=romU32(pos);
                if(!(raw&1)&&raw>=ROM_BASE+0xc0&&raw-ROM_BASE+2<=erasedTail&&
                    (raw+2<=a-8||raw>=a+4)&&(raw+2<=literal||raw>=literal+4))
                  target=raw|1;
              }
            }
          }
          if(seedTarget(target===null||bx?target:target&~3)){
            if(rootedArmSwitchArg&&!(target&3))noteRootedSwitchAdverse(a,target);
            auditExit=null;
            closedBxTarget=bx;
            if(bx&&auditPath){
              const edge=succs[succs.length-1];
              succs[succs.length-1]=directEdge(edge.addr,edge.thumb,a,false,"pc-derived",instr>>>28);
            }
          }
        }
      }
      previousArmWordLiteral=armWordLiteral?.code===c?armWordLiteral:null;
      exactArmTail=c===original&&original!==null?exactArmTail+1:0;
      prevAddr = a;
      a = (a + 4) >>> 0;
      if (javaDir && armSwi) {
        if(biosTransfer){
          if(biosTransfer.condition!==14){
            continuation={addr:a,returns:false};
            lines.push(`  R[15] = 0x${a.toString(16)}u;`);
            succs.push(directEdge(a,false,prevAddr,true,"predicated-fallthrough",biosTransfer.condition^1));
          }
          term=true;break;
        }
        continuation={addr:a,returns:false};
        lines.push(`  R[15] = 0x${a.toString(16)}u;`);
        succs.push({addr:a,thumb:false,...(reserveCpuSetFrontier&&instr===0x1f0b0000?
          {biosContinuation:{from:key,site:prevAddr}}:{})}); term = true; break;
      }
      /* Terminador dinámico ARM: sembrar la caída SOLO para `BX Rm` cuando el
       * bloque construyó el enlace que el callee devolverá aquí (linkRegs toca
       * R14 o, sin destino probado, el propio Rm). Si Rm contiene un destino
       * comprobado, esa escritura no es un enlace de retorno.
       * `BX LR` final de función NO siembra: su caída suele
       * ser el pool de literales (basura asegurada); a ese retorno ya lo levanta
       * el sitio de `bl`/`ADD LR,PC` del llamante. LDR→PC / LDM{PC} / MOVS PC
       * tampoco: son saltos o retornos, nunca continúan. */
      if (fl.term === "dyn" && (instr & 0x0ffffff0) === 0x012fff10 && ((instr >> 28) & 0xf) === 0xe) {
        const rm = instr & 0xf;
        if (linkRegs.has(14) || (!closedBxTarget&&linkRegs.has(rm))) succs.push({ addr: a, thumb: false });
      }
      if (fl.term) { term = true; break; }
    }
    n++;
  }
  /* Caída de bloque cortado (bug (41), medido con FireRed ejecutado): si el
   * while sale por corte en branchTarget / tope de ROM SIN terminador, el C
   * devolvía con R[15] == última instrucción ejecutada (ARM: valor pipeline
   * a+8; Thumb: ni se tocaba) → el dispatcher pedía la MISMA clave → autobucle
   * infinito invisible hasta que el juego ejecutó un bloque cortado (spin de
   * IntrMain llamando al lector de VCOUNT en 0x08000afe). Consecuencia del
   * fix: todo bloque sin terminador emite `R[15] = siguiente;` y su sucesor.
   * Y los bloques que empiezan/terminan en (dato) se DESCARTAN: antes se
   * emitían con la línea de comentario como único contenido, que es justo la
   * «clave (dato) vacía ejecutada en bucle» documentada el 2026-10-20. */
  const ninstrReal = ninstrOf(lines);
  if (lines.length === 0 || ninstrReal === 0) {
    if(auditUnsupported!==null)rejectedDecodeStarts.set(key,auditUnsupported);
    discarded.add(key);return;
  }  // (dato) puro: la clave NO debe existir (UNDEF honesto, no bucle)
  const capped=!term&&n>=MAX_INSTR_PER_BLOCK;
  const retainLongThumb=!!(capped&&javaDir&&thumb&&directThumbReturns.has(key)&&
    thumbMeaningful>=32&&thumbMaxPaddingRun<=16&&provedLongThumbEnd(a));
  if(capped&&!retainLongThumb){
    if(thumb)longThumbRejected.add(key);
    discarded.add(key);return;
  }
  if(!term){
    continuation={addr:a,returns:true};
    lines.push(`  R[15] = 0x${(a >>> 0).toString(16)}u;`);
    lines.push(`  return;`);
    const pos=a-ROM_BASE,width=thumb?2:4;
    if(pos>=0&&pos+width<=rom.length)
      succs.push({addr:a>>>0,thumb,local:true,directThumbReturn:retainLongThumb,
        ...(rootedArmSwitchArg?{rootedSwitchRoot}:{})});
    else if(auditPath)
      auditExternal.push({site:prevAddr,target:keyAt(a,thumb),kind:"sequential-past-rom"});
  }
  if(pointerGuess&&closedDataFence&&succs.some(s=>fencedPointerInstruction(s.addr,s.thumb))){
    // Do not publish a suspect edge or add it to global branchTargets.
    visited.delete(key);return;
  }
  blocks.push({ key, lines, ninstr: Math.max(n, 1), succs, continuation,auditExit,auditExternal,auditUnsupported,auditUndefinedTaken,
    ...(auditSpsrAdrReturn?{auditSpsrAdrReturn}:{}),...(auditSpsrStackReturn?{auditSpsrStackReturn}:{}),
    ...(auditArmCopiedAdr?{auditArmCopiedAdr}:{}),...(auditShiftedPc.length?{auditShiftedPc}:{}),
    auditLiteralReads,auditThumbLinks,auditBiosCalls,auditPredicatedArms,auditRoot,
    ...(auditGnuCrtWordReads?{auditGnuCrtWordReads}:{}),
    ...(auditGnuLoadSites.length?{auditGnuLoadSites}:{}),
    ...(rootedArmSwitchArg?{rootedSwitchRoot,rootedSwitchReads}:{}) });
  for (const sb of succs) {
    const k = keyAt(sb.addr, sb.thumb);
    branchTargets.add(k);
    if(sb.directThumbReturn)directThumbReturns.add(k);
    if(!visited.has(k)||directThumbReturns.has(k)&&longThumbRejected.has(k))queue.push(sb);
  }
}

// Fase A: alcanzables estáticos desde el entry.
// Recorrido con sucesores insertados justo detrás del nodo actual: se agota primero
// el grafo de llamadas cercano al entry y luego las semillas de punteros, en
// orden de ROM (el código de arranque está al principio).
function notePendingDirect(queue,phase,limit,start=0) {
  if(!auditPath||blocks.length<limit)return;
  for(let i=start;i<queue.length;i++){
    const sub=queue[i],origin=sub.auditDirect;
    if(!origin)continue; // no attribution to raw roots or guessed pointers
    const target=keyAt(sub.addr,sub.thumb);
    if(visited.has(target)||discarded.has(target))continue;
    const id=origin.from+":"+origin.site+":"+target;
    pendingDirectAtLimit.set(id,{...origin,target,isa:sub.thumb?"thumb":"arm",phase,limit});
  }
}
function drain(queue, stop, phase) {
  if (stop === undefined) stop = maxBlocks;
  if(reserveDirectFrontier&&phase==="entry-and-proven-roots"){
    const reserve=Math.min(32,Math.floor((stop-blocks.length)/8));
    if(reserve>0){
      directFrontierAudit=require("./bounded-direct-frontier").drain({queue,limit:stop,phase,
        buildBlockTop,notePendingDirect,blocks,visited,discarded,keyAt,entryTarget,romU32,romLength:rom.length,reserve,
        ...(reserveThumbFrontier?{thumbProof:{romU16,erasedTail,returns:reserveThumbReturns}}:{}),
        ...(reserveCpuSetFrontier?{cpuSetProof:require("./arm-cpuset-frontier"),biosExtent:erasedTail}:{})});
      return;
    }
  }
  const stack=queue.slice().reverse();
  while (stack.length && blocks.length < stop) {
    const s = stack.pop();
    const local = [];
    buildBlockTop(s.addr, s.thumb, local, s.auditRoot, s.rootedSwitchRoot,phase==="pointer-scan");
    for(let i=local.length-1;i>=0;i--)stack.push(local[i]);
  }
  notePendingDirect(stack,phase,stop);
}
// A mapped RAM entry must be discovered even if it has no ROM-side caller.
const verifiedBattleDescriptorData=new Map();
function overlapsVerifiedBattleDescriptor(address,size){
  for(const [a,n] of verifiedBattleDescriptorData)if(address<a+n&&a<address+size)return true;
  return false;
}

if (javaDir) {
  let entries = [];
  try { entries = JSON.parse(relocKey); } catch (e) { /* no profile */ }
  for (const entry of entries) {
    const addr = parseInt(entry.rom, 16) >>> 0, thumb = !!entry.thumb;
    if (addr < ROM_BASE || addr - ROM_BASE + (thumb ? 2 : 4) > rom.length) continue;
    const cap = Math.min(maxBlocks, blocks.length + Math.max(4, Math.min(128, Math.floor(maxBlocks / 20))), Math.floor(maxBlocks / 2));
    drain([{ addr: addr & (thumb ? ~1 : ~3), thumb }], cap,"declared-relocation");
  }
}
// Fase A2: semillas FORZADAS, leídas de tools/exec_seeds.json.
// Con ROMs de 16 MB el BFS agota el tope de bloques antes de llegar a funciones
// que sí se ejecutan (medido: con 6000 bloques la segunda semilla se comía todo
// el presupuesto y la tercera nunca se visitaba). Por eso van en la MISMA cola
// que el entry, no drenadas de una en una.
{
  let forced = [];
  try { forced = JSON.parse(seedKey); }
  catch (e) { /* sin fichero: sólo el entry */ }
  const top = [{ addr: entryTarget & ~1, thumb: false,
    ...(rootedArmSwitchArg?{rootedSwitchRoot:true}:{}) }];
  if(irqBoot)for(const record of irqBoot.records)top.push({addr:record.source,thumb:false});
  const observed=javaDir&&profile&&Array.isArray(profile.observed)?profile.observed:[];
  function targetOf(s) {
    const raw = (s && typeof s === "object") ? s.addr : s;
    const a = typeof raw === "number" ? raw : parseInt(raw, 16);
    if (!(a >>> 0)) return null;
    const t = (s && typeof s === "object" && s.thumb !== undefined) ? !!s.thumb : (a & 1) === 1;
    return { addr: a & ~1, thumb: t };
  }
  // Reserve every runtime-confirmed start before considering speculative seeds.
  if (observed.length) {
    const linked=[];
    for (const s of observed) {
      const sub=targetOf(s);
      if (sub)buildBlockTop(sub.addr,sub.thumb,linked);
    }
    for (const sub of linked)top.push(sub);
  }
  for (const s of forced) { const sub=targetOf(s);if(sub)top.push(sub); }
  // Hardware-proven interrupt handlers can preempt any ordinary path.
  // Reserve their first direct edges fairly before a larger main or
  // callback graph spends the translation budget on deep call chains.
  const irqRoots=[...new Set(irqBoot?.records.flatMap(r=>r.callbackTargets)??[])];
  if(irqRoots.length){
    const irqPending=irqRoots.map(addr=>({addr:addr&~1,thumb:true}));
    const irqCap=Math.min(maxBlocks,blocks.length+Math.min(320,Math.max(8,Math.floor(maxBlocks/16))));
    let i=0;
    for(;i<irqPending.length&&blocks.length<irqCap;i++){
      const s=irqPending[i];
      buildBlockTop(s.addr,s.thumb,irqPending);
    }
    top.push(...irqPending.slice(i));
  }
  // The signed startup copy proves a closed IRQ catalog. Reserve its entries
  // before a large cartridge's speculative pointer scan can spend the budget.
  const trainerHandlerRoots=originalMapTransitions.flatMap(y=>y.linked?.prompts.flatMap(p=>{
    if(!p.rivalDialogue||!starterTrainerParserModule)return [];
    const target=starterTrainerParserModule.nominateHandler(rom,p.rivalEngine);
    const mode=target&&starterTrainerParserModule.nominateMode9Child(rom,p.rivalEngine);
    const args={engine:p.rivalEngine,mode},sound=mode?trainerChildMusicModule.nominate(rom,args):[],
      quest=mode?trainerChildQuestModule.nominate(rom,args):[];
    const encounter=sound.length&&quest.length===2&&trainerEncounterModule.nominateReceipt(rom,args);
    const phase=encounter&&trainerTransitionPhaseModule.nominateReceipt(rom,encounter);
    const phases=phase?[phase.parent,phase.child,...phase.targets]:[];
    if(phase){
      const templates=battleSpriteTemplateModule.prepare(rom,phase,windowTemplates);
      const descriptor=templates&&battleScanlineDescriptorModule.prepare(rom,templates);
      if(descriptor){
        verifiedBattleDescriptorData.set(descriptor.data,12);
        const windows=battleWindowLayoutModule.prepare(rom,descriptor,windowLayout);
        if(windows){
          verifiedBattleDescriptorData.set(windows.base,windows.rows.length*8);
          const art=battleTextboxModule.prepare(rom,{scan:descriptor,windows});
          if(art)for(const part of [art.video,art.palette])
            verifiedBattleDescriptorData.set(part.source,part.sourceEnd-part.source);
        }
      }
    }

    const primary=trainerTransitionPrimaryTypeModule.nominate(rom,phases);
    const effects=phase&&trainerTransitionEffectModule.prepare(rom,{...phase,
      lut:{values:trainerTransitionLutModule.codeSelectors(rom,encounter)}}),
      window=effects&&trainerWindowEffectModule.prepare(rom,effects);
    return target?[target,...sound,...quest,...(encounter?encounter.targets:[]),
      ...phases,...primary,...trainerTransitionPrimaryRampModule.nominate(rom,primary,phases),
      ...(effects?effects.rows.map(r=>r.tag):[]),...(window?window.states:[])]:[];
  })??[]);
  const recapObjectCallbacks=require("./quest-log-object-callback").discover(rom).map(x=>x.target);
  const recapActionRoots=require("./quest-log-action-callback").nominate(rom);
  const abiCallbacks=new Set([...recapActionRoots,...trainerHandlerRoots,...recapObjectCallbacks,...(scriptRecords?.targets??[]),...specialCallRoots,...stagedEffects.flatMap(c=>c.targets),...directMessages.map(r=>r.handler+1),...waitRoots,...messageTails.flatMap(c=>c.targets),...movementRoots,...movementEffectRoots,...spawnCandidates.flatMap(c=>c.row.targets),...spawnForks.flatMap(c=>[...c.fork.targets]),...compactCandidates.flatMap(({compact:c})=>[...c.records.map(r=>r.target),...c.nativeYields.map(y=>y.tag)]),...compactCloses.flatMap(x=>x.close.targets),...postCloseForks.flatMap(x=>x.fork.targets),...pairedWalks.flatMap(x=>x.proof.targets),...animatedDoors.flatMap(x=>x.d.targets),...postDoorWalks.flatMap(y=>[...y.walk.targets,...(y.close?.targets??[])]),...postDoorStates.flatMap(y=>y.state.targets),...originalMapTransitions.flatMap(y=>[...y.warp.targets,...(y.tail?.targets??[]),...(y.orientation?.targets??[]),...(y.lifecycle?.targets??[]),...(y.walk?.targets??[]),...(y.placement?.targets??[]),...(y.continuation?.clear.targets??[]),...(y.continuation?.walks.flatMap(w=>w.targets)??[]),...(y.music?.targets??[]),...(y.dialogue?.records.map(r=>r.target)??[]),...(y.dialogue?.nativeYields.map(n=>n.tag)??[]),...(y.dialogueClose?.targets??[]),...(y.secondText?.records.map(r=>r.target)??[]),...(y.secondText?.nativeYields.map(n=>n.tag)??[]),...(y.secondClose?.targets??[]),...(y.rival?.targets??[]),...(y.linked?.pairRecords.map(r=>r.target)??[]),...(y.linked?.third.nativeYields.map(n=>n.tag)??[]),...(y.linked?.fourth.nativeYields.map(n=>n.tag)??[]),...(y.linked?.terminal.targets??[]),
    ...(y.linked?.choice?[...y.linked.choice.rows.flatMap(row=>row.records.map(r=>r.target)),
      y.linked.choice.native.lockWait.waitActive,y.linked.choice.native.lockWait.waitInactive,
      y.linked.choice.native.dispatcher|1,y.linked.choice.native.interaction|1,y.linked.choice.native.ramOverride|1]:[]),...(y.linked?.confirm?.targets??[]),...(y.linked?.choice?.shared.portrait?[y.linked.choice.shared.portrait.target]:[]),
    ...(y.linked?.selection?.targets??[]),...(y.linked?.prompts.flatMap(x=>[...x.menu.targets,...(x.result?.targets??[]),...(x.hideNo?.targets??[]),
      ...(x.hideYes?.targets??[]),...(x.noTail?.targets??[]),...(x.remove?.targets??[]),
      ...(x.narration?.records.map(r=>r.target)??[]),...(x.narration?.nativeYields.map(n=>n.tag)??[]),
      ...(x.tail?.targets??[]),...(x.give?.targets??[]),...(x.reward?.targets??[]),...(x.reward?.records.filter(r=>r.nativeYield).map(r=>r.nativeYield.tag)??[]),...(x.nickname?.targets??[]),...(x.approach?.targets??[]),...(x.rivalDialogue?.targets??[]),...(x.rivalDialogue?.records.filter(r=>r.nativeYield).map(r=>r.nativeYield.tag)??[])])??[])]),...(portraitOam?.plans.map(p=>p.callback)??[]),...(starterMovePlan?.targets??[]),...(starterStatsPlan?.targets??[]),...mapMovementRoots,...followingMovements.flatMap(n=>n.targets),...(irqBoot?.records.flatMap(r=>r.callbackTargets)??[]),
    ...(audioPlayers?.callbackTargets??[]),...(thumbCallbacks?.discoverSetterTargets(rom)??[]),
    ...taskCallbackTargets,...(effectCallbacks?.targets??[]),...(stackCallbackCopies?.targets??[]),
    ...Array.from(boundedAllocatedStates?.values()??[]).flatMap(p=>p.targets),
    ...(thumbCallbacks?.forwardedActorTargets(rom)??[]),
    ...Array.from(worldLayout?.targetsBySite.values()??[]).flatMap(s=>[...s]),
    ...(spriteLayoutModule?.registeredCallbacks(rom,spriteLayout.plans,
      [...taskCallbackTargets,...Array.from(indexedTaskCatalog.values()).flatMap(p=>p.targets)])??[]),
    ...Array.from(sceneMethods?.copied.values()??[]).flatMap(m=>[...m.targets]),
    ...(thumbCallbacks?.discoverStateSlots(rom)??[]),...(windowLayout?.callbackTargets??[])]);
  const callbackEdges=[];
  const callbackBodies=[];
  function reserveCallbackBlock(address,thumb){
    const links=[];
    buildBlockTop(address,thumb,links);
    for(const s of links)(s.local?callbackBodies:callbackEdges).push(s);
  }
  // A verified entrance alone is unusable if the budget starves its return
  // sites behind unrelated callees. Share a bounded first pass over local
  // continuations of all verified callbacks, then expand their call graphs.
  const cap=Math.min(maxBlocks,blocks.length+Math.max(32,Math.min(1100,Math.floor(maxBlocks/8))));
  for(const t of abiCallbacks){
    const thumb=(t&1)!==0,addr=t&~(thumb?1:3);
    if(blocks.length>=cap){callbackEdges.push({addr,thumb});continue;}
    reserveCallbackBlock(addr,thumb);
  }
  let body=0;
  for(;body<callbackBodies.length&&blocks.length<cap;body++){
    const s=callbackBodies[body];
    reserveCallbackBlock(s.addr,s.thumb);
  }
  top.push(...callbackBodies.slice(body));
  top.push(...callbackEdges);
  if (top.length > 1) console.error(`[recomp] semillas forzadas: ${top.length - 1}`);
  drain(top,undefined,"entry-and-proven-roots");
  if(auditRootedCfg||typedCountedBiosArg){
    const cfg=require("./rooted-rom-cfg");
    const expandedAudit=auditRootedDerivedLoads||auditRootedSparse||auditRootedSlotPublication;
    const boot=typedCountedBiosArg||!expandedAudit?cfg.analyze(rom,entryTarget,blocks):null;
    if(auditRootedCfg)rootedCfgReport=expandedAudit?
      cfg.analyze(rom,entryTarget,blocks,{derivedWordLoads:auditRootedDerivedLoads,sparseInventory:auditRootedSparse,
        observePublishedSlots:auditRootedSlotPublication}):boot;
    if(typedCountedBiosArg)typedCountedBiosBoot=boot;
  }
}

// Discover publication before the speculative sweep, but do not spend
// the ordinary dispatch budget or influence later proof stages.
const romArmIrqModule=reserveRomArmIrq?require("./thumb-rom-arm-irq-vector"):null;
const irqLeafProtected=(a,n)=>overlapsTypedName(a,n)||overlapsVerifiedBattleDescriptor(a,n)||
  (animationFence?.intersects(a,n)??false);
const rootedRomArmIrq=romArmIrqModule?.discover(rom,entryTarget,blocks,irqLeafProtected);
let romArmIrqReservation=reserveRomArmIrq?
  {status:rootedRomArmIrq?"pending":"unproved",added:0}:null;

// Fase B: sembrado conservador — todo word del ROM que parezca puntero a
// código (impar=Thumb alineado a 2, par=ARM alineado a 4). Las entradas de
// dato que resulten no forman bloque (el traductor aborta en "(dato)").
if (blocks.length < maxBlocks) {
  const callbacks=[];
  const codeRange=javaDir&&profile&&profile.thumbCodeRange;
  const low=codeRange?Number(codeRange[0]):0,high=codeRange?Number(codeRange[1]):0;
  const hasPriorityRange=low<high;
  const prioritized=new Set();
  if(hasPriorityRange)for(const w of pointers()){
    if(!(w&1))continue;
    const t=w&~1,off=t-ROM_BASE;
    if(t<low||t>=high||off+2>rom.length)continue;
    const op=rom.readUInt16LE(off);
    if(((op&0xff00)===0xb500||op===0x4770)&&!prioritized.has(w)){
      prioritized.add(w);
      callbacks.push({addr:t,thumb:true});
    }
  }
  if (callbacks.length) {
    console.error(`[recomp] comienzos Thumb probables: ${callbacks.length}; bloques previos: ${blocks.length}`);
    const todo=[];
    // Reserve an entry for each likely callback before spending the rest on
    // any one call graph. The explicit profile retains first priority.
    for (const s of callbacks){
      // Beyond the cap no decode runs. Don't mark its key discarded: a
      // previously discovered direct edge may still point to this root.
      if(blocks.length>=maxBlocks)break;
      const watched=watchPointerTargets.get((s.addr|1)>>>0);
      if(watched)watched.priorityAttempts++;
      buildBlockTop(s.addr,true,todo,auditPath?"likely-callback-pointer":undefined);
    }
    // This tier has thousands of independent roots; a single deep subtree
    // must not consume the budget before the first edges of other roots.
    let i=0;
    for(;i<todo.length&&blocks.length<maxBlocks;i++){
      const sub=todo[i];
      buildBlockTop(sub.addr,sub.thumb,todo);
    }
    notePendingDirect(todo,"likely-callbacks",maxBlocks,i);
  }
  let examined=0;
  // drain() visits a seed and its edges before the next seed; raw roots
  // have no parent edge to report at the cap. Keep the same discovery
  // order without retaining millions of speculative roots in memory.
  if(blocks.length<maxBlocks)for(const w of pointers()){
    // The verified one-hot layout is an ordinary data bank. A naked
    // pointer scan may mistake its literal address for an ARM code seed.
    // Never suppress edges derived from original instructions or roots.
    const target=w&~1;
    // Reset templates also have independent typed data ownership. Keep
    // any explicit compiled edges into them, but do not guess an entry
    // simply because a literal points at the template bytes.
    // Do not conjecture code at independently certified native text
    // data, but live/explicit instruction edges still build and fence it.
    if(prioritized.has(w)||scriptMaskBankAt(target)||
        overlapsVerifiedBattleDescriptor(target,w&1?2:4)||
        overlapsTypedName(target,(w&1)?2:4)||
        spriteReset?.plans.some(p=>target>=p.source&&target<p.source+68))continue;
    if(fencedPointerInstruction(target,!!(w&1)))continue;
    const watched=watchPointerTargets.get(w);
    if(watched)watched.rawAttempts++;
    drain([{addr:w&~1,thumb:!!(w&1),auditRoot:auditPath||reserveRomArmIrq?"pointer-scan":undefined}],undefined,"pointer-scan");
    examined++;
    if(blocks.length>=maxBlocks)break;
  }
  rawPointerExamined=examined;
  console.error(`[recomp] semillas de punteros examinadas: ${examined}; bloques: ${blocks.length}`);
}

// ---------------------------------------------------------------------------
// 4b. RELOCACIONES ROM → IWRAM declaradas
//
// Los ROM comerciales se copian a sí mismos rutinas a IWRAM durante el arranque
// (FireRed: IntrMain en 0x03003540 ← 0x081e9f98) y luego ejecutan desde allí.
// El BFS solo levanta la imagen del ROM, así que esas direcciones no tienen
// bloque y el dispatcher para con UNDEF=1. Decodificar estáticamente la tabla de
// copias de cada juego no escala (FireRed la recorre con un bucle Thumb cuyo
// tamaño no está en un campo legible), así que el mapeo se DECLARA en
// tools/iwram_relocs.json, obtenido observando las escrituras reales del runtime
// (trazas 0x0B/0x2A/0x2C/0x2D de gba_runtime.c + tools/tests/iw_parse.js).
//
// No se vuelve a analizar el código: se CLONA el bloque ya levantado con la
// clave de IWRAM. Es correcto porque las rutinas copiadas son PIC — las ramas
// son relativas, así que el bloque clonado apunta a otros bloques clonados con la
// misma delta — y los literales los lee el clon por PC absoluto, es decir el
// pool del ROM. Eso es exactamente lo que no sirve cuando el juego copia también
// el pool: en ese caso el clon debe re-liftarse desde la memoria en runtime.
// ---------------------------------------------------------------------------
{
  const mapFile = path.join(__dirname, "iwram_relocs.json");
  let relocs = [];
  try { relocs = JSON.parse(relocKey); }
  catch (e) { console.error(`[recomp] sin relocaciones IWRAM (${mapFile} ausente o ilegible)`); }
  /* Las direcciones se declaran como strings hex porque JSON no admite literales
   * 0x..., y escribirlas en decimal a mano ya produjo dos relocaciones apuntando
   * a 0x030045xx en vez de 0x030035xx sin que nada lo avisara. */
  relocs = relocs.map(r => ({
    rom: parseInt(r.rom, 16) >>> 0,
    iwram: parseInt(r.iwram, 16) >>> 0,
    len: r.len === undefined ? 0x1000 : parseInt(r.len, 16),
    thumb: !!r.thumb
  }));
  const cloneInputs = [];
  for(const r of relocs) {
    for(const b of blocks) {
      const addr=b.key&~1;
      if(r.thumb===!!(b.key&1)&&addr>=r.rom&&addr<r.rom+(r.len||0x1000))cloneInputs.push([b,r]);
    }
  }
  let added = 0, clashed = 0;
  const clones = [];
  const cloneCap = Math.max(2048, Math.floor(maxBlocks * 0.2));
  const relift=javaDir&&profile&&(profile.preciseRelocation===true||irqBoot&&irqBoot.relocs.length>0);
  function liftAtRam(b,r){
    const result=[],thumb=!!(b.key&1),delta=r.iwram-r.rom;
    for(const line of b.lines){
      if(line.includes("/* (dato)")){result.push(line);continue;}
      const m=/^\s*\/\* 0x([0-9a-f]+):/.exec(line);
      if(!m)continue;
      const source=parseInt(m[1],16),off=source-ROM_BASE, addr=(source+delta)>>>0;
      if(thumb){
        const end=r.rom+r.len;
        if(source+2>end||off+2>rom.length)return null;
        const h=romU16(off),prefix=(h&0xf800)===0xf000;
        const next=prefix&&source+4<=end&&off+4<=rom.length?romU16(off+2):null;
        const code=translateThumb(h,addr,next);
        if(code===null)return null;
        result.push(line,`  ${code.replace(/goto gba_dispatch;/g,"return;")}`);
        if(prefix&&source+2===end){
          // The Thumb BL high half independently sets LR. An adjacent
          // suffix in the ROM is not evidence that it was copied to RAM.
          // Materialize the next PC and let the normal dispatcher require
          // an independently translated continuation.
          result.push(`  R[15] = 0x${((addr+2)>>>0).toString(16)}u;`,"  return;");
          return result;
        }
      }else{
        if(source+4>r.rom+r.len)return null;
        const word=romU32(off),code=javaArmBlock(word)??translateARM(word,addr);
        if(code===null)return null;
        result.push(line,`  R[15] = 0x${((addr+8)>>>0).toString(16)}u;`,
          `  ${code.replace(/goto gba_dispatch;/g,"return;")}`);
      }
    }
    if(b.continuation){
      result.push(`  R[15] = 0x${((b.continuation.addr+delta)>>>0).toString(16)}u;`);
      if(b.continuation.returns)result.push("  return;");
    }
    return result;
  }
  for (const pair of cloneInputs) {
    if (added >= cloneCap) break;
    const b=pair[0],r=pair[1];
    if(b.auditUndefinedTaken)continue; // Only original ROM reset is proven.
    const newKey = ((r.iwram + (b.key & ~1) - r.rom) | (b.key & 1)) >>> 0;
    if (visited.has(newKey)) { clashed++; continue; }
    /* El C emitido lleva direcciones ABSOLUTAS de ROM (R[15] = 0x8000374u por
     * instrucción ARM, y destinos de ramas). Copiar las líneas tal cual dejaba
     * los saltos internos del clon apuntando a la ROM — y a mitad de bloque, sin
     * clave, el dispatcher paraba. Remapeo todo address-instrumento que caiga
     * dentro de la región fuente. Los literales fuera de la región se leen por
     * PC absoluto, o sea ROM, que sigue accesible. */
    const delta = r.iwram - r.rom;
    const typedForwarder=crtKeys.has(newKey);
    if(typedForwarder&&(crtKeys.get(newKey).rom!==(b.key&~1)||crtKeys.get(newKey).rom!==r.rom||
        crtKeys.get(newKey).len!==r.len||!b.lines.length||b.lines.some(l=>{
      if(l.includes("/* (dato)"))return true;
      const m=/^\s*\/\* 0x([0-9a-f]+):/.exec(l);
      return m&&(parseInt(m[1],16)<r.rom||parseInt(m[1],16)>=r.rom+r.len);
    })))continue;
    const lines = relift||typedForwarder?liftAtRam(b,r):b.lines.map(L => L.replace(/\b(0x[0-9a-f]{1,8}|[0-9]{1,10})u\b/g, (m0, h) => {
      const v = Number(h) >>> 0;
      if (v & 0xF0000000) return m0;
      const t = v & ~1;
      return (t >= r.rom && t < r.rom + (r.len || 0x1000))
        ? "0x" + ((v + delta) >>> 0).toString(16) + "u" : m0;
    }));
    if(!lines)continue;
    visited.add(newKey);
    const variant=armNopSites.get(newKey);
    if(variant&&variant.from===b.key){
      lines.unshift(`if (g.rw(0x${newKey.toString(16)}) == 0xe1a00000) { R[15] = 0x${(newKey+4).toString(16)}u; return; }`,
        `if (g.rw(0x${newKey.toString(16)}) != 0x${variant.opcode.toString(16)}) { g.unsupported("variante ARM no traducida"); return; }`);
    }
    if(tileCopy&&tileCopy.entries.has(newKey))
      lines.unshift(`NativeTiles.begin(g,0x${newKey.toString(16)}u,R[0],R[1],R[2],R[14]);`);
    if(startup&&startup.mixed||irqBoot&&irqBoot.relocs.length){
      let end=newKey&~1;
      for(const line of lines){
        const m=/^\s*\/\* 0x([0-9a-f]+):/.exec(line);
        if(m)end=Math.max(end,parseInt(m[1],16)+delta+((b.key&1)?2:4));
      }
      lines.unshift(`g.requireStartupCode(${newKey&~1},${end-(newKey&~1)});`);
    }
    if(typedForwarder){
      lines.unshift(`g.requireTypedCrtCode(${newKey&~1},${crtKeys.get(newKey).len});`);
      emittedCrtKeys.add(newKey);
    }
    clones.push({ from: b.key, to: newKey });
    blocks.push({ key: newKey, lines, ninstr: b.ninstr, succs: b.succs, aliasOf: b.key });
    added++;
  }
  if (relocs.length) {
    console.error(`[recomp] relocaciones IWRAM declaradas: ${relocs.length} → bloques clonados ${added} (colisiones ${clashed})`);
    for (const c of clones.slice(0, 8)) console.error(`[recomp]   0x${c.from.toString(16)} → 0x${c.to.toString(16)}`);
  }
}

// ---------------------------------------------------------------------------
// 5. EMISIÓN DEL C GENERADO — por UNIDADES (build incremental)
//    units/uXXX.c  : funciones de bloque (símbolos globales gbb_N)
//    units/master.c: estado CPU + tabla de bloques + dispatcher + arranque
//    Así clang solo recompila las unidades afectadas por un cambio.
// ---------------------------------------------------------------------------

if (javaDir) {
  if(crtForwarders.length){
    const keys=new Set(blocks.map(b=>b.key));
    let missingCrtKey=false;
    crtKeys.forEach((_,k)=>{if(!emittedCrtKeys.has(k))missingCrtKey=true;});
    if(missingCrtKey||crtForwarders.some(f=>!keys.has(f.destination)))
      throw new Error("Faltan bloques comprobados del puente CRT en la compilación");
  }
  // Multiple proven instructions may install the exact same image. Its
  // generated instructions are shared; each independently guarded copy stays.
  const uniqueStartupBanks=[...new Map(armStartupBanks.map(p=>[p.bankKey,p])).values()];
  const installedBanks=cpuSetPlans.concat(dmaArm?dmaArm.plans:[],thumbLoopBank?thumbLoopBank.plans:[],uniqueStartupBanks,crtBanks);
  const mp2kMixer=mp2k?mp2kModule.mixer(rom,cpuSetPlans,mp2k.banks):null;
  const maxmodOwners=gbfsEffect?.eventBankOwners??[];
  const maxmodEventsModule=maxmodOwners.length?require("./maxmod-mas-rows"):null;
  const maxmodCopied=maxmodEventsModule?require("./cpuset-bank-audit").maxmodEventSites(rom,crtBanks):[];
  const maxmodEvents=maxmodEventsModule?.prepareOwnedEventSites(rom,maxmodOwners,maxmodCopied);
  const installedExceptionReturns=[],installedBiosCalls=[],installedFlow=[];
  // This deliberately scoped experiment meters the existing single ARM
  // instruction dispatches of a proved IWRAM byte-copy kernel. Use the
  // guest's live addresses before the emitted effects, not ROM identities
  // or a cycle multiplier. Other addressing/transfer forms stay legacy.
  const bankByteCopyCosts=new Map();
  if(iwramByteCopyTiming)for(const bank of installedBanks){
    if(bank.dest<0x03000000||bank.dest+bank.bytes>0x03008000)continue;
    const costs=new Map();
    const arm=new Set(bank.instructions.filter(i=>!i.thumb&&i.width===4).map(i=>i.offset));
    const word=i=>rom.readUInt32LE(bank.source-ROM_BASE+i);
    const loadInside=(reg,adjust)=>`Integer.compareUnsigned(g.R[${reg}]${adjust},0x02000000)>=0&&Integer.compareUnsigned(g.R[${reg}]${adjust},0x02040000)<0`;
    const storeInside=(reg,adjust)=>`Integer.compareUnsigned(g.R[${reg}]${adjust},0x03000000)>=0&&Integer.compareUnsigned(g.R[${reg}]${adjust},0x03008000)<0`;
    for(const at of arm){
      if(![4,8,12].every(n=>arm.has(at+n)))continue;
      const first=word(at),second=word(at+4),third=word(at+8),branch=word(at+12);
      const predicated=((first&0xfff00fff)>>>0)===0xe2500001;
      const l=predicated?second:first,w=predicated?third:second,dec=predicated?first:third;
      if(((l&0xfff00fff)>>>0)!==(predicated?0xa4d00001:0xe4d00001)||
          ((w&0xfff00fff)>>>0)!==(predicated?0xa4c00001:0xe4c00001)||
          branch!==0xcafffffb&&branch!==0xe1a00000)continue;
      const source=(l>>>16)&15,dest=(w>>>16)&15,byte=(l>>>12)&15,count=(dec>>>12)&15;
      if(((w>>>12)&15)!==byte||new Set([source,dest,byte,count]).size!==4||
          Math.max(source,dest,byte,count)>12||dec!==((0xe2500001|(count<<16)|(count<<12))>>>0))continue;
      const start=bank.dest+at;
      const predicate=predicated?"g.cond(10)&&":"";
      costs.set(start+(predicated?4:0),`(${predicate}${loadInside(source,"")}&&${storeInside(dest,"")}) ? 5 : 1`);
      costs.set(start+(predicated?8:4),`(${predicate}${loadInside(source,"-1")}&&${storeInside(dest,"")}) ? 2 : 1`);
      if(branch===0xcafffffb)
        costs.set(start+12,`(${loadInside(source,"-1")}&&${storeInside(dest,"-1")}&&g.cond(12)) ? 3 : 1`);
    }
    if(costs.size)bankByteCopyCosts.set(bank,costs);
  }
  for(const bank of installedBanks)for(const ins of bank.instructions){
    const address=bank.dest+ins.offset,key=address|Number(ins.thumb),off=bank.source-ROM_BASE+ins.offset;
    if(visited.has(key))throw Error("Bancos IWRAM solapados");
    visited.add(key);
    const word=ins.thumb?romU16(off):romU32(off),next=ins.thumb&&ins.width===4?romU16(off+2):null;
    if(auditPath&&(ins.thumb?(word&0xff00)===0xdf00:
        word>>>28!==15&&(word&0x0f000000)===0x0f000000)){
      installedBiosCalls.push({site:address,source:bank.source+ins.offset,bankSource:bank.source,
        bankDestination:bank.dest,isa:ins.thumb?"thumb":"arm",service:ins.thumb?word&255:word>>>16&255,
        ...(ins.thumb?{}:{condition:word>>>28})});
    }
    if(auditPath&&!ins.thumb&&word>>>28!==15&&((word&0x0e508000)>>>0)===0x08508000){
      installedExceptionReturns.push({site:address,condition:word>>>28,baseReg:(word>>>16)&15,
        writeback:!!(word&0x00200000),registerMask:word&0xffff,
        targetSource:"memory",modeSource:"SPSR",proof:"unproved"});
    }
    const flow=ins.thumb?thumbFlow(word,next):armFlow(word,address);
    if(auditPath){
      const targets=ins.thumb?(flow.target?[flow.target(address)|Number(flow.targetThumb!==false)]:[]):(flow.succ??[]);
      const guard=bank.guardedCalls?.find(c=>c.offset===ins.offset);
      const kind=targets.length?"static-candidate":flow.term==="dyn"||flow.predicatedIndirect?
        (guard?"guarded-indirect":"indirect"):"no-explicit-transfer";
      installedFlow.push({key,source:bank.source+ins.offset,bank:bank.dest,kind,targets,
        predicated:ins.thumb?(word&0xf000)===0xd000&&(word>>>8&15)<14:word>>>28<14});
    }
    const biosTransfer=javaBiosTransfer(word,ins.thumb);
    let emitted=biosTransfer?javaBiosTransferCode(biosTransfer,address):
        ins.thumb?translateThumb(word,address,next):(javaArmBlock(word)??translateARM(word,address));
    if(emitted===null)throw Error("Banco IWRAM dejó de ser traducible");
    const packedSample=!ins.thumb&&ramMixerPcm?.sites.get(`${bank.source}:${bank.dest}:${ins.offset}`);
    if(packedSample)emitted=packedSample;
    const copiedScene=ins.thumb&&sceneMethods?.copied.get(`${bank.source}:${bank.dest}:${ins.offset}`);
    if(copiedScene)emitted=copiedScene.code;
    const glyphMetric=menuTextModule?.relocatedGlyphMetric(glyphAdvances,bank,ins);
    if(glyphMetric)emitted=glyphMetric;
    const immutableReads=ins.thumb?[["immutable-cart",normalGamePak?.sites.get(address)],
      ["compact-glyph",compactGlyphs?.get(`${bank.source}:${bank.dest}:${ins.offset}`)]]:[
      ["vram-upload",vramUploads?.sites.get(address)],["indexed-halfword-grid",vramUploads?.gridSites.get(address)],["connected-tile-atlas",vramUploads?.edgeSites.get(address)],["tile-pointer-row-copy",vramUploads?.pointerSites.get(address)],["decimal-or-marker",decimalPairs?.sites.get(address)],["stack-inline-text",scopedStrings.armSites?.get(address)],
      ["packed-tile-pair",packedTilePairs?.sites.get(address)],["partial-palette",partialPalettes?.armSites.get(address)],["gbfs-player-header",gbfsEffect?.armSites.get(address)]];
    if(ins.thumb&&maxmodSample?.sites.size)
      immutableReads.push(["maxmod-sample",maxmodSample.sites.get(`${bank.source}:${bank.dest}:${ins.offset}`)]);
    if(!ins.thumb&&maxmodPcm?.sites.size)
      immutableReads.push(["maxmod-pcm",maxmodPcm.sites.get(`${bank.source}:${bank.dest}:${ins.offset}`)]);
    if(!ins.thumb&&maxmodEffectMemory?.sites.size)
      immutableReads.push(["maxmod-effect-memory",maxmodEffectMemory.sites.get(`${bank.source}:${bank.dest}:${ins.offset}`)]);
    if(!ins.thumb&&maxmodPitch?.sites.size)
      immutableReads.push(["maxmod-pitch",maxmodPitch.sites.get(`${bank.source}:${bank.dest}:${ins.offset}`)]);
    if(maxmodInstrument?.sites.size)
      immutableReads.push(["maxmod-instrument",maxmodInstrument.sites.get(`${bank.source}:${bank.dest}:${ins.offset}`)]);
    if(!ins.thumb&&maxmodEvents?.size)
      immutableReads.push(["maxmod-event",maxmodEventsModule.copiedEventLowering(maxmodEvents,bank,ins)]);
    emitted=guardedMemory.lower(emitted,immutableReads,auditPath?`ram-${ins.thumb?"thumb":"arm"}:${address}`:undefined);
    if(!ins.thumb&&indexedSprites?.assets.size&&spriteLayoutModule.indexedCopyLoop(rom,bank,ins.offset))
      emitted=`if(!g.cond(0xa)||!NativeSpriteLayout.readIndexedChunk(g)){ ${emitted} }`;
    if(mp2kMixer&&mp2kMixer.has(address)){
      const native=mp2kMixer.get(address);
      if(native.code!==undefined)emitted=native.code;
      else if(native.dpcm!==undefined){
        if(!emitted.includes("gba_rb("))throw Error("Lectura DPCM incompatible");
        emitted=emitted.replace("gba_rb(",`NativeMp2kTrack.dpcmByte${native.dpcm}(g,g.rw(R[4]+36),`);
      }else{
        if(!emitted.includes("gba_rb("))throw Error("Lectura PCM incompatible");
        // Preserve balanced effective-address arithmetic without splitting
        // the original condition, casts, or base-register writeback.
        const begin=emitted.indexOf("gba_rb(")+7;
        let end=begin,depth=1;
        for(;end<emitted.length;end++){
          if(emitted[end]==="(")depth++;
          else if(emitted[end]===")"&&--depth===0)break;
        }
        if(depth!==0)throw Error("Dirección PCM sin balance");
        emitted=emitted.slice(0,begin-7)+`NativeMp2kTrack.pcmByte${native.sample}(g,`+
          emitted.slice(begin,end)+","+native.lookahead+emitted.slice(end);
      }
    }
    const lines=[`g.requireStartupCode(${address},${ins.width});`,
        `/* 0x${address.toString(16)}: instrucción trasladada */`];
    const guard=bank.guardedCalls?.find(c=>c.offset===ins.offset);
    if(guard?.directRomPc){
      // A failed condition does not read the literal, and a bad live
      // word cannot change PC or CPSR. The validated taken path reads once.
      lines.push(`if(g.cond(${guard.condition})){ int target=g.rw(${bank.dest+guard.literalOffset}u); `+
        `if(target!=${guard.target}u)g.unsupported("destino de llamada RAM no comprobado"); R[15]=target; return; }`);
      lines.push(`R[15]=${address+4}u;`);
    }else if(guard?.baseAddress!==undefined){
      // Mutable installed literal: validate the live base first, read
      // each actual bus word once, then allow only the owned ARM target.
      // False predication neither evaluates the guard nor reads the bus.
      // For block loads, stage each general register's bus word in
      // ascending lane order. A rejected PC publishes no partial registers.
      const loads=guard.loadRegisters??[],end=bank.dest+guard.literalOffset,
        read=loads.map((r,i)=>`int lane${r}=g.rw(${end-4*(loads.length-i)}u); `).join(""),
        commit=loads.map(r=>`R[${r}]=lane${r}; `).join("");
      const index=guard.indexReg===undefined?"":`if(R[${guard.indexReg}]!=${guard.indexValue}u)g.unsupported("índice de salto RAM no comprobado"); `;
      const taken=`{ if(R[${guard.reg}]!=${guard.baseAddress}u)g.unsupported("base de salto RAM no comprobada"); `+
        index+read+`int target=g.rw(${end}u); `+
        `if(target!=${guard.target}u)g.unsupported("destino de llamada RAM no comprobado"); `+
        commit+`R[15]=target; return; }`;
      lines.push(guard.condition===undefined?taken:`if(g.cond(${guard.condition}))${taken}`);
    }else if(guard){
      const value=guard.literalOffset===undefined?`R[${guard.reg}]`:`g.rw(${bank.dest+guard.literalOffset}u)`;
      const notTarget=targets=>targets.map(t=>`${value}!=${t}u`).join("&&");
      const sceneOrigins=ins.thumb&&guard.reg===3&&guard.literalOffset===undefined&&
        sceneMethods?.copiedCalls?.get(`${bank.source}:${bank.dest}:${ins.offset}`);
      const denied=guard.origins?guard.origins.map(o=>{
        const extra=sceneOrigins&&sceneOrigins.get(o.link);
        const known=extra?.length?`&&!(${extra.map(x=>`(${x})`).join("||")})`:"";
        return `(R[14]!=${o.link}u||(${notTarget(o.targets)}${known}))`;
      }).join("&&"):notTarget(guard.targets||[guard.target]);
      const registerGuard=guard.shiftReg===undefined?denied:`(${denied})||R[${guard.shiftReg}]!=${guard.shiftValue}u`;
      const carry=guard.carryExpected??(guard.carryClear?false:undefined);
      const fullGuard=carry===undefined?registerGuard:
        `(${registerGuard})||((CPSR&0x20000000u)!=${carry?"0x20000000u":"0"})`;
      const failure=guard.condition===undefined?fullGuard:`g.cond(${guard.condition})&&(${fullGuard})`;
      lines.push(`if(${failure})g.unsupported("destino de llamada RAM no comprobado");`);
    }
    if(guard?.baseAddress===undefined&&!guard?.directRomPc){
      if(!ins.thumb)lines.push(`R[15]=${address+8}u;`);
      lines.push(emitted.replace(/goto gba_dispatch;/g,"return;"));
    }
    if(!flow.term)lines.push(`R[15]=${address+ins.width}u;`);
    const byteCopyCycles=!ins.thumb?bankByteCopyCosts.get(bank)?.get(key):undefined;
    if(byteCopyCycles!==undefined)iwramByteCopyTimedSites++;
    blocks.push(byteCopyCycles===undefined?{key,lines,ninstr:1,succs:[]}:
      {key,lines,ninstr:1,succs:[],byteCopyCycles});
  }
  // Veneers can be decoded after a guarded ARM load. Revoke the already
  // emitted specialization before any backend timing/checkpoint plans are
  // made, but retain discovered targets and unresolved incoming edges.
  const mixedArmRevocations=new Map();
  for(const p of boundedArmSwitches)if(p.lowered&&p.thumbInteriorVeneers?.size){
    mixedArmRevocations.set(p.gatedLine,p.ungatedLine);
    p.lowered=false;
  }
  if(mixedArmRevocations.size)for(const b of blocks)b.lines=b.lines.map(line=>{
    const original=mixedArmRevocations.get(line.trim());
    return original===undefined?line:`  ${original}`;
  });
  function installStagedRelativeArmCases(trial){
    if(blocks.length+trial.nodes.size>=maxBlocks)return "staged-case-budget";
    if(trial.missing.some(key=>visited.has(key)||discarded.has(key)))return "staged-case-prior-decode";
    const authorized=new Set(trial.missing),before=blocks.length,seenStarts=new Set(),seenNodes=new Set();
    const expectedBranches=new Map(trial.branchEdges.map(e=>[e.source,e.target]));
    drain(trial.missing.map(addr=>({addr,thumb:false})),maxBlocks,"staged-relative-arm-cases");
    const available=new Set(blocks.filter(b=>b.aliasOf===undefined).map(b=>b.key));
    // This queue runs before Java emission. An unexpected receipt aborts
    // the conversion rather than publish an unauthenticated block.
    for(let i=before;i<blocks.length;i++){
      const b=blocks[i];
      if(!authorized.has(b.key)||b.rootedSwitchRoot||b.auditExit)
        throw Error("staged ARM case revalidation: unexpected block");
      seenStarts.add(b.key);
      let last=null;
      for(let n=0;n<b.lines.length;n++){
        const match=/^\s*\/\* 0x([0-9a-f]+):/i.exec(b.lines[n]);
        if(!match)continue;
        const site=parseInt(match[1],16),word=trial.nodes.get(site);
        const exact=word===undefined?null:translateARM(word,site);
        if(exact===null||b.lines[n+1]?.trim()!==`R[15] = 0x${(site+8).toString(16)}u;`||
            b.lines[n+2]?.trim()!==exact.replace(/goto gba_dispatch;/g,"return;"))
          throw Error("staged ARM case revalidation: unexpected instruction");
        const branch=expectedBranches.get(site);
        if(branch!==undefined&&!b.succs.some(e=>e.rootedSwitchWitness===site&&!e.thumb&&e.addr===branch))
          throw Error("staged ARM case revalidation: missing branch receipt");
        seenNodes.add(site);last=site;
      }
      const continuation=b.continuation?.addr;
      if(last===null||(continuation!==undefined?
          continuation!==last+4||!available.has(continuation):
          (trial.nodes.get(last)>>>24)!==0xea))
        throw Error("staged ARM case revalidation: unexpected continuation");
      for(const edge of b.succs)if(edge.thumb||!(edge.rootedSwitchWitness===undefined?
          edge.addr===continuation:expectedBranches.get(edge.rootedSwitchWitness)===edge.addr)||
          !available.has(edge.addr))
        throw Error("staged ARM case revalidation: unexpected successor");
    }
    if(seenStarts.size!==authorized.size||trial.missingNodes.some(site=>!seenNodes.has(site))||
        blocks.length>=maxBlocks)
      throw Error("staged ARM case revalidation: missing dispatch entry");
    return null;
  }
  if(rootedArmSwitchProof)
    rootedArmSwitchAudit=rootedArmSwitchProof.apply(rom,{entry:entryTarget,
      blocks,budget:maxBlocks,profile,adverse:rootedSwitchAdverse,plans:boundedArmSwitches,stagedSignedArmWords,
      ...(stagedRelativeArmCases?{installMissing:installStagedRelativeArmCases}:{})},
      localArmModule.inspectBoundedSwitchAt,localArmModule.guardBoundedSwitch);
  let experimentalLeaf=null;
  if(scopeArg!==-1){
    const spec=JSON.parse(fs.readFileSync(process.argv[scopeArg+1],"utf8"));
    experimentalLeaf=require("../experiments/scoped-leaf-foundation/leaf-proof").scopedEmitterPlan(rom,blocks,spec,translateThumb);
    if(!experimentalLeaf)throw new Error("cierre experimental Thumb no comprobado");
  }
  const stagedMessageOwners=new Map(),stagedScriptReaders=new Map(),installedSpecialReadSites=new Map(),
    scriptMovementCells=[],scriptEffectCells=[],starterResultRows=[],starterRemoveRows=[],starterAcquisitionRows=[],starterNameCopies=[],starterLanguageCopies=[],starterBufferCopies=[];
  let starterFanfarePlan=null,starterTrainerPlan=null,starterTrainerScope=null;
  let trainerChildInstall=null,trainerChildSource=null,trainerChildMusicSource=null,trainerChildQuestSource=null,trainerTransitionRowSource=null;
  let battleTextboxSource=null;
  let scriptSpecialCells=[],scriptCallCells=[],scriptSpecialInstalled=false,scriptCallInstalled=false;
  const installedMovementReads=new Map();
  function stageNativeMovement(plan,index,compiled,t,p,prefix=[]){
        // Selector/table cells are witnesses for ordinary code
        // nomination only. This step emits just the separately
        // fenced two-byte stream, never those table cells.
        if(animationFence.intersects(p.movement.start,2)||!p.action.staticCallers||![p.apply.handler,p.wait.handler,p.wait.continuation,p.task.callback,
            p.action.dispatcher|1,...p.action.states].every(k=>compiled.has(k)))return;
        const check=(off,reg,src,plus)=>
          scriptRecords.sites.get(off)===`R[${reg}]=NativeScriptRecords.byte${index}(g,R[${src}]${plus?"+1":""});`;
        if(![[6,6,0,0],[12,5,0,0],[18,4,0,1],[24,0,2,1]].every(
          ([off,reg,src,plus])=>check(p.readers.word+off,reg,src,plus))||
          !check(p.readers.half+4,0,2,0)||!check(p.readers.half+10,1,2,0))return;
        const data=scriptMovementRead.prepare(movementReadCandidates.filter(x=>
          x.site===p.task.read&&x.callback===p.task.callback&&x.source===p.movement.start&&x.action===p.movement.action),
          animationFence.intersects);
        if(data.cells.length!==1)return;
        const a=p.task.read,guard=data.sites.get(a),h=romU16(a-ROM_BASE),find=[];
        if(h!==0x7831||!guard)return;
        const body=`  ${translateThumb(h,a,null)}`;
        blocks.forEach(b=>{
          if(!(b.key&1)||b.aliasOf!==undefined)return;
          for(let i=0;i+1<b.lines.length;i++)
            if(b.lines[i].startsWith("  /* 0x"+a.toString(16)+":")&&
             (b.lines[i+1]===body||installedMovementReads.get(a)===guard&&b.lines[i+1]==="  "+guard))find.push([b,i+1]);
        });
        if(!find.length)return;
        const make=(at,target,params,operands)=>({offset:at,opcode:rom.readUInt8(at-ROM_BASE),target,params,operands});
        const movementRecords=[...prefix,make(p.apply.address,p.apply.handler,[2,4],[p.object.id,p.movement.start]),
          make(p.wait.address,p.wait.handler,[2],[rom.readUInt16LE(p.wait.address-ROM_BASE+1)])];
        if(!scriptRecordsModule.admitStagedEffects(plan,{base:t.base,end:t.end,records:movementRecords}))return;
        find.forEach(([b,i])=>{b.lines[i]="  "+guard;});
        installedMovementReads.set(a,guard);
        animationFence.protect(p.movement.start,2);
        scriptMovementCells.push(data.cells[0]);
        if(scriptMovementEffect&&!scriptEffectCells.length&&effectNominations?.cells.length===1&&
            effectNominations.cells[0].movement===p.movement.start&&p.movement.role==="single-native-effect-action-then-terminal"){
          const effects=scriptMovementEffect.prepare(rom,[{proof:p,movementRead:data.cells[0]}],animationFence.intersects);
          if(effects.cells.length===1&&Array.from(effects.targets).every(k=>compiled.has(k))){
            const pending=[];
            blocks.forEach(b=>{
              if(!(b.key&1)||b.aliasOf!==undefined)return;
              for(let i=0;i+1<b.lines.length;i++){
                const match=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[i]);
                if(!match)continue;
                const at=parseInt(match[1],16),code=effects.sites.get(at);
                if(!code)continue;
                const h=romU16(at-ROM_BASE);
                if(effects.opcodes.get(at)===h&&b.lines[i+1]===`  ${translateThumb(h,at,null)}`)pending.push({at,b,i:i+1,code});
              }
            });
            if(new Set(pending.map(x=>x.at)).size===effects.sites.size){
              pending.forEach(({b,i,code})=>{b.lines[i]="  "+code;});
              const e=effects.cells[0];
              scriptEffectCells.push(e);animationFence.protect(e.select,4);
              if(e.body){
                animationFence.protect(e.program,6);
                animationFence.protect(e.callCell,4);animationFence.protect(e.endCell,4);
              }
            }
          }
        }

        // This bank is shared, but only the independently checked
        // movement scheduler operations receive a typed scalar.
        const mask=scriptMovementMask.prepare(scriptMovementMask.prove(rom,[p]),animationFence.intersectsExclusive);
        if(mask.roles.length!==1)return true;
        const maskPending=[],role=mask.roles[0];
        blocks.forEach(b=>{
          if(!(b.key&1)||b.aliasOf!==undefined)return;
          for(let i=0;i+1<b.lines.length;i++){
            const match=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[i]);
            if(!match)continue;
            const at=parseInt(match[1],16),replacement=mask.sites.get(at);
            if(!replacement)continue;
            const op=at===role.clear.site?0x680a:0x6808;
            if(romU16(at-ROM_BASE)===op&&b.lines[i+1]===`  ${translateThumb(op,at,null)}`)
              maskPending.push({at,b,i:i+1,replacement});
          }
        });
        if(new Set(maskPending.map(x=>x.at)).size!==mask.sites.size)return true;
        maskPending.forEach(({b,i,replacement})=>{b.lines[i]="  "+replacement;});
        animationFence.protect(role.base,64);
        return true;
  }
  if(animationFence){
    // These are input spans with owned physical lengths, not decompressed
    // output lengths. This fence records conflicts with known ownership;
    // it does not assert that the entire cartridge has been decoded.
    for(const p of heapLz?.assets.values()??[])animationFence.protect(p.source,p.end-p.source);
    for(const [source,p] of compressedSprites?.assets??[])animationFence.protect(source,ROM_BASE+p.image.end-source);
    for(const p of [...(spritePalette?.sources??[]),...(frameSkin?.sources??[])])animationFence.protect(p.source,p.bytes);
    for(const p of queuedTileAnimation?.plans??[])for(const source of p.entries)
      animationFence.protect(source,p.bytes);
    for(const p of irqBoot?.records??[])animationFence.protect(p.source,p.bytes);
    for(const bank of installedBanks)animationFence.protect(bank.source,bank.bytes);
    for(const p of initRanges)animationFence.protect(p.src,(p.ctrl&0x1fffff)*(p.ctrl&0x04000000?4:2));
    for(const [base,rows] of effectCallbacks?.banks??[])animationFence.protect(base,4*rows.length);
    if(menuText?.backgroundMessageScopes?.length||specialVarsModule){
      for(const p of scriptRecords?.plans??[]){
        for(const a of p.bytes.keys())animationFence.protect(a,1);
        for(const a of p.callbacks.keys())animationFence.protect(a,4);
        for(const a of p.standard?.keys()??[])animationFence.protect(a,4);
      }
      if(specialVarsModule){
        const staged=specialVarsModule.prepare(rom,specialVarsRows,animationFence.intersects),installed=new Set();
        staged.sites.forEach((guard,site)=>{
          if(animationFenceModule.replaceOriginalThumbSites(blocks,new Map([[site,guard]]),
            a=>a>=ROM_BASE&&a-ROM_BASE+2<=rom.length&&romU16(a-ROM_BASE)===0x6808?
              translateThumb(0x6808,a,null):null,body=>body)){
            installed.add(site);installedSpecialReadSites.set(site,guard);
          }
        });
        scriptSpecialInstalled=installed.size>0;
        const installedCells=staged.cells.filter(c=>installed.has(c.site));
        const admitted=scriptRecordsModule.admitSpecial(scriptRecords.plans,new Set(installedCells.map(c=>c.cursor-3)));
        scriptSpecialCells=installedCells.filter(c=>admitted.has(c.cursor-3));
        scriptSpecialCells.forEach(c=>animationFence.protect(c.cell,4));
        scriptRecords.plans.forEach(p=>p.provedBytes.forEach(a=>animationFence.protect(a,1)));
        if(specialCallModule){
          const candidates=specialCallCandidates(scriptSpecialCells);
          const stagedCalls=specialCallModule.prepare(candidates.filter(c=>
            blocks.some(b=>b.key===c.callback&&b.aliasOf===undefined)),animationFence.intersects);
          const installedCalls=new Set();
          stagedCalls.sites.forEach((guard,site)=>{
            if(animationFenceModule.replaceOriginalThumbSites(blocks,new Map([[site,guard]]),
              a=>a>=ROM_BASE&&a-ROM_BASE+2<=rom.length&&romU16(a-ROM_BASE)===0x6808?
                translateThumb(0x6808,a,null):null,body=>body))installedCalls.add(site);
          });
          const installedCells=stagedCalls.cells.filter(c=>installedCalls.has(c.site));
          const allowed=scriptRecordsModule.admitSpecialCalls(scriptRecords.plans,
            new Set(installedCells.map(c=>c.offset)),admitted);
          scriptCallCells=installedCells.filter(c=>allowed.has(c.offset));
          scriptCallInstalled=installedCalls.size>0;
          scriptCallCells.forEach(c=>animationFence.protect(c.cell,4));
          scriptRecords.plans.forEach(p=>p.provedBytes.forEach(a=>animationFence.protect(a,1)));
          const compiled=new Set(blocks.filter(b=>b.aliasOf===undefined).map(b=>b.key));
          stagedEffects.forEach(c=>{
            if(!allowed.has(c.offset-3)||!c.targets.every(t=>compiled.has(t)))return;
            const index=scriptRecords.plans.findIndex(p=>[...p.coordinatePrefixes.values()].some(x=>
              x.callRow?.offset===c.offset-3&&x.callRow.runner===c.runner&&x.callRow.base===c.base&&x.callRow.end===c.end));
            if(index<0)return;
            const plan=scriptRecords.plans[index],sites=new Map(),pending=[];
            c.records.forEach(cmd=>(cmd.reads??[]).forEach(({at,reg,src,plus})=>{
              sites.set(at,`R[${reg}]=NativeScriptRecords.byte${index}(g,R[${src}]+${plus??0});`);
            }));
            // Probe the exact original loads first. Only replace and publish
            // if every operand read in this accepted family is covered.
            blocks.forEach(b=>{
              if(!(b.key&1)||b.aliasOf!==undefined)return;
              for(let i=0;i+1<b.lines.length;i++){
                const mark=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[i]);
                if(!mark)continue;
                const a=parseInt(mark[1],16),code=sites.get(a);
                if(!code)continue;
                const h=romU16(a-ROM_BASE);
                if((h&0xf800)===0x7800&&b.lines[i+1]===`  ${translateThumb(h,a,null)}`)
                  pending.push({a,b,i:i+1,code});
              }
            });
            if(new Set(pending.map(x=>x.a)).size!==sites.size||
              !scriptRecordsModule.admitStagedEffects(plan,c))return;
            pending.forEach(({a,b,i,code})=>{
              b.lines[i]="  "+code;
              stagedScriptReaders.set(a,{plan,code});
            });
            if(c.messageCandidate){
              const key=c.messageCandidate.offset;
              stagedMessageOwners.set(key,stagedMessageOwners.has(key)?null:{c,plan,index,compiled});
            }
            c.records.forEach(cmd=>{
              animationFence.protect(cmd.offset,1+cmd.params.reduce((a,b)=>a+b,0));
              animationFence.protect(c.base+4*cmd.opcode,4);
            });
          });
        }
      }
      if(menuText?.backgroundMessageScopes?.length){
        const verifyDirect=r=>{
          const owner=stagedMessageOwners.get(r.parent);
          if(!owner)return false;
          const {c,plan,index,compiled}=owner,m=c.messageCandidate;
          const call=specialCallInfo.get(c.offset-3);
          if(!call||call.ctx!==r.ctx||c.runner!==r.runner||c.base!==r.base||c.end!==r.end||
              !compiled.has(m.target)||m.target-1!==r.handler||m.source!==r.source||
              ![[6,6,0,0],[12,5,0,0],[18,4,0,1],[24,0,2,1]].every(([off,reg,src,plus])=>
                scriptRecords.sites.get(r.word+off)===`R[${reg}]=NativeScriptRecords.byte${index}(g,R[${src}]${plus?"+1":""});`))return false;
          return true;
        };
        menuText.finalizeBackgroundMessageSources(animationFence.intersects,verifyDirect);
        const owns=new Set(),counts=new Map(),compactReady=new Map(),sceneWalkClaims=[],extendedCompactReady=new Map(),installedCompactPeeks=new Map();
        const stageMapWalk=(plan,compiled,receipt,proof,
          publish=()=>scriptRecordsModule.admitStagedEffects(plan,receipt),isProtected=animationFence.intersects)=>{
          if(!receipt?.targets.every(k=>compiled.has(k)))return false;
          const path=proof.movement,at=proof.task.read;
          if(!sceneWalkClaims.every(p=>p.end<=path.start||path.end<=p.start))return false;
          const lease=scriptMovementRead.prepare(lifecycleWalkReads.filter(c=>
            c.site===at&&c.source===path.start&&c.guestId===proof.object.id),isProtected);
          if(lease.cells.length!==1||!lease.sites.has(at)||
              lease.sites.get(at)!==installedMovementReads.get(at)||
              !publish())return false;
          scriptMovementCells.push(lease.cells[0]);
          // Compare exact byte intervals before rounding the shared fence.
          sceneWalkClaims.push(path);
          return true;
        };
        menuText.backgroundMessageScopes.forEach(g=>g?.admitted.forEach(r=>{
          counts.set(r.parent,(counts.get(r.parent)??0)+1);
        }));
        menuText.backgroundMessageScopes.forEach(g=>g?.admitted.forEach(r=>{
          if(!r.direct||counts.get(r.parent)!==1)return;
          const {c,plan,index,compiled}=stagedMessageOwners.get(r.parent);
          const m=c.messageCandidate,record={offset:m.offset,opcode:m.opcode,target:m.target,params:[4],operands:[m.source]};
          const wait=directWaits.get(r.parent+5),records=[record];
          if(wait&&wait.busy===r.busy&&compiled.has(wait.target)&&compiled.has(wait.yieldTarget))records.push(wait);
          if(scriptRecordsModule.admitStagedEffects(plan,{base:c.base,end:c.end,records})){
            owns.add(r.parent);
            if(records.length>1){
              const tails=messageTails.filter(t=>t.parent===r.parent&&t.runner===r.runner&&t.busy===r.busy&&
                t.predecessor===wait.offset&&t.base===r.base&&t.end===r.end&&t.targets.every(k=>compiled.has(k)));
              if(tails.length===1&&scriptRecordsModule.admitStagedEffects(plan,tails[0])&&scriptMovementRead){
                const t=tails[0],candidates=scriptMovementCandidates.filter(x=>
                    x.t.frontier===t.frontier&&x.t.base===t.base&&x.t.end===t.end&&x.t.runner===t.runner);
                if(candidates.length!==1)return;
                const prior=candidates[0].proof;
                if(!stageNativeMovement(plan,index,compiled,t,prior))return;
                const next=followingMovements.filter(n=>n.offset===prior.wait.address+3&&n.runner===t.runner&&
                  n.base===t.base&&n.end===t.end&&n.targets.every(k=>compiled.has(k)));
                if(next.length!==1||!scriptRecordsModule.admitStagedEffects(plan,next[0]))return;
                const second=laterMovementCandidates.filter(n=>n.n===next[0]);
                if(second.length===1&&stageNativeMovement(plan,index,compiled,t,second[0].proof)&&
                    scriptEffectCells.some(c=>c.movement===second[0].proof.movement.start&&c.body)){
                  const ready=spawnCandidates.filter(x=>x.n===next[0]&&x.proof===second[0].proof&&
                    x.row.targets.every(k=>compiled.has(k)));
                  if(ready.length===1&&scriptRecordsModule.admitStagedEffects(plan,ready[0].row)){
                    const forks=spawnForks.filter(x=>x.c===ready[0]);
                    if(forks.length!==1)return;
                    const f=forks[0].fork;
                    if(![...f.targets].every(k=>compiled.has(k)))return;
                    const check=(off,reg,src,plus)=>
                      scriptRecords.sites.get(off)===`R[${reg}]=NativeScriptRecords.byte${index}(g,R[${src}]${plus?"+1":""});`;
                    if(!check(f.readers.half+4,0,2,0)||!check(f.readers.half+10,1,2,0)||
                       ![[6,6,0,0],[12,5,0,0],[18,4,0,1],[24,0,2,1]].every(
                         ([off,reg,src,plus])=>check(f.readers.word+off,reg,src,plus))||
                       !check(f.branchReader,4,0,0)||!check(f.predicateReader,0,0,0)||
                       !Array.from({length:18},(_,j)=>plan.bytes.get(f.table+j)===rom.readUInt8(f.table-ROM_BASE+j)).every(Boolean))
                      return;
                    if(!scriptRecordsModule.admitStagedEffects(plan,f))return;
                    const walkClaims=[];
                    mapMovementCandidates.filter(y=>y.x===forks[0]).forEach(y=>{
                      const {child,proof:p}=y;
                      if([...sceneWalkClaims,...walkClaims].some(q=>q.start<p.movement.end&&p.movement.start<q.end))return;
                      if(![child.returnTarget,...p.action.handlers.flatMap(h=>h.entries)].every(k=>compiled.has(k)))return;
                      const scope=scriptMovementRead.prepare(mapMovementReads.filter(q=>q.site===p.task.read&&
                        q.source===p.movement.start&&q.callback===p.task.callback&&q.guestId===p.object.id),animationFence.intersects);
                      if(scope.cells.length!==1||installedMovementReads.get(p.task.read)!==scope.sites.get(p.task.read))return;
                      const make=(o,t,params,operands)=>({offset:o,opcode:rom.readUInt8(o-ROM_BASE),target:t,params,operands});
                      const prev=y.x.c.proof,records=[
                        make(child.start,prev.apply.handler,[2,4],[p.object.id,p.movement.start]),
                        make(child.wait,prev.wait.handler,[2],[0]),make(child.returnAt,child.returnTarget,[],[])
                      ];
                      if(scriptRecordsModule.admitStagedEffects(plan,{base:f.base,end:f.end,records})){
                        walkClaims.push(p.movement);
                        scriptMovementCells.push(scope.cells[0]);
                      }
                    });
                    // Adjacent immutable byte streams may share one
                    // physical halfword without sharing any byte lane.
                    // Compare themselves above, then publish their
                    // halfword claims for every later independent owner.
                    // Adjacent later movement streams can share a physical halfword
                    // but not a byte. Delay painting the coarse fence until these
                    // sibling scene claims have all been checked exactly.
                    sceneWalkClaims.push(...walkClaims);
                    const pause=postForkWaits[spawnForks.indexOf(forks[0])];
                    if(walkClaims.length===f.children.length&&pause&&pause.targets.every(k=>compiled.has(k))&&
                        check(pause.half+4,0,2,0)&&check(pause.half+10,1,2,0)&&scriptRecordsModule.admitStagedEffects(plan,pause)){
                      const candidates=compactCandidates.filter(x=>x.plan===plan&&x.pause===pause);
                      if(candidates.length!==1)return;
                      const c=candidates[0].compact;
                      if(c.records.some(q=>!compiled.has(q.target)||(q.reads??[]).some(v=>!check(ROM_BASE+v.at,v.reg,v.src,0)))||
                          c.nativeYields.some(k=>!compiled.has(k.tag))||
                          scriptRecords.sites.get(c.standardSite)!==`R[1]=NativeScriptRecords.standard${index}(g,R[1]);`||
                          (plan.standard.has(c.cart)&&plan.standard.get(c.cart)!==c.child))return;
                      compactReady.set(c.parent,compactReady.has(c.parent)?null:{c,plan,pause,compiled});
                    }
                  }
                }
              }
            }
          }
        }));
        menuText.backgroundMessageScopes.forEach(g=>{if(g)g.admitted=g.admitted.filter(r=>!r.direct||owns.has(r.parent));});
        if(compactReady.size){
          const saved=menuText.backgroundMessageScopes.map(g=>g?.admitted??[]);
          menuText.finalizeBackgroundMessageSources(animationFence.intersects,r=>owns.has(r.parent),r=>{
            const x=compactReady.get(r.parent),c=x?.c;
            return !!c&&!sceneWalkClaims.some(w=>w.start<r.source+r.bytes.length&&r.source<w.end)&&
              r.source===c.source&&r.child===c.child&&r.runner===c.runner&&r.cart===c.cart&&
              r.base===c.base&&r.end===c.end&&r.childCursor===c.childCursor&&r.continuation===c.continuation;
          });
          const groups=menuText.backgroundMessageScopes;
          if(saved.some((rows,i)=>rows.some(r=>!groups[i]?.admitted.includes(r)))){
            groups.forEach((g,i)=>{if(g)g.admitted=saved[i];});
          }else{
            const n=new Map();
            groups.forEach(g=>g?.admitted.forEach(r=>n.set(r.parent,(n.get(r.parent)??0)+1)));
            groups.forEach(g=>{if(g)g.admitted=g.admitted.filter(r=>{
              if(r.kind!=="compact")return true;
              const x=compactReady.get(r.parent);
              if(n.get(r.parent)!==1||!x)return false;
              const c=x.c,closes=compactCloses.filter(e=>e.compact===c&&e.close.targets.every(k=>x.compiled.has(k)));
              const timer=postForkWaitModule.afterCompact(rom,{compact:c,wait:x.pause});
              const continuationRecords=closes.length===1?closes[0].close.records:timer?[timer]:[];
              const continuation=continuationRecords[0];
              const pending=[];
              let approvedLookahead=null;
              if(continuation){
                const helper=require("./script-lookahead"),pair=helper.proveParent(rom,{compact:c,wait:continuation});
                const index=scriptRecords.plans.indexOf(x.plan);
                if(pair&&index>=0){
                  const old=scriptRecords.sites.get(pair.site),
                    legacy=old===helper.emit(pair,index)&&x.plan.lookahead;
                  if(legacy||!old){
                    const scopes=new Map([[pair.site,helper.emitChild(pair,legacy?index:undefined)],
                      [pair.parentSite,helper.emitParent(pair)]]);
                    approvedLookahead={pairs:[pair],legacyIndex:legacy?index:undefined,scopes};
                    blocks.forEach(b=>{
                      if(!(b.key&1)||b.aliasOf!==undefined)return;
                      for(let i=0;i+1<b.lines.length;i++){
                        const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[i]);
                        if(!m)continue;
                        const at=parseInt(m[1],16),replacement=scopes.get(at);
                        if(!replacement||romU16(at-ROM_BASE)!==0x7800)continue;
                        const expected=at===pair.site&&legacy?old:translateThumb(0x7800,at,null);
                        if(b.lines[i+1]==="  "+expected)pending.push({at,b,i:i+1,replacement});
                      }
                    });
                  }
                }
              }
              const usesPeek=new Set(pending.map(y=>y.at)).size===2;
              if(!scriptRecordsModule.admitStagedEffects(x.plan,
                  usesPeek?{...c,records:[...c.records,...continuationRecords]}:c))return false;
              if(usesPeek){
                pending.forEach(y=>{y.b.lines[y.i]="  "+y.replacement;});
                installedCompactPeeks.set(approvedLookahead.pairs[0].site,approvedLookahead);
              }
              if(usesPeek&&closes.length===1){
                const forks=postCloseForks.filter(y=>y.z===closes[0]);
                if(forks.length===1){
                  const f=forks[0],walks=pairedWalks.filter(y=>y.f===f),compiled=x.compiled;
                  if(walks.length===f.fork.children.length&&f.fork.targets.every(k=>compiled.has(k))&&
                      walks.every(y=>y.proof.targets.every(k=>compiled.has(k)))){
                    const sources=walks.flatMap(y=>y.proof.streams);
                    const p=scriptMovementRead.prepare(pairedMovementReads.filter(q=>sources.some(y=>
                      q.source===y.movement.start&&q.site===y.task.read&&q.guestId===y.object.id)),animationFence.intersects);
                    const disjoint=sources.every((y,i)=>{
                      const a=y.movement;
                      return [...sceneWalkClaims,...sources.slice(i+1).map(z=>z.movement),
                        {start:r.source,end:r.source+r.bytes.length}].every(b=>a.end<=b.start||b.end<=a.start);
                    });
                    if(disjoint&&p.cells.length===sources.length&&
                        [...p.sites].every(([at,body])=>installedMovementReads.get(at)===body)&&
                        scriptRecordsModule.admitStagedEffects(x.plan,
                          {...f.fork,records:[...f.fork.records,...walks.flatMap(y=>y.proof.records)]})){
                      sceneWalkClaims.push(...sources.map(y=>y.movement));
                      scriptMovementCells.push(...p.cells);
                      const doors=animatedDoors.filter(y=>y.f===f&&y.d.targets.every(k=>compiled.has(k)));
                      if(doors.length===1&&scriptRecordsModule.admitStagedEffects(x.plan,doors[0].d)){
                        const staged=postDoorWalks.filter(q=>q.z===doors[0]&&q.walk.targets.every(k=>compiled.has(k)));
                        if(staged.length===1){
                          const q=staged[0].walk,ms=q.streams;
                          const scoped=scriptMovementRead.prepare(doorMovementReads.filter(d=>ms.some(y=>
                            y.movement.start===d.source&&y.task.read===d.site&&y.object.id===d.guestId)),animationFence.intersects);
                          const independent=ms.every((y,i)=>[...sceneWalkClaims,...ms.slice(i+1).map(z=>z.movement),
                            {start:r.source,end:r.source+r.bytes.length}].every(p=>
                              y.movement.end<=p.start||p.end<=y.movement.start));
                          if(independent&&scoped.cells.length===ms.length&&
                            [...scoped.sites].every(([at,body])=>installedMovementReads.get(at)===body)&&
                            scriptRecordsModule.admitStagedEffects(x.plan,q)){
                            sceneWalkClaims.push(...ms.map(y=>y.movement));
                            scriptMovementCells.push(...scoped.cells);
                            const close=staged[0].close;
                            if(close?.targets.every(k=>compiled.has(k))&&scriptRecordsModule.admitStagedEffects(x.plan,close)){
                              const states=postDoorStates.filter(y=>y.x===staged[0]&&y.state.targets.every(k=>compiled.has(k)));
                              if(states.length===1){
                                const state=states[0].state,idx=scriptRecords.plans.indexOf(x.plan);
                                if(idx>=0&&scriptRecords.sites.get(state.half+4)===`R[0]=NativeScriptRecords.byte${idx}(g,R[2]);`&&
                                    scriptRecords.sites.get(state.half+10)===`R[1]=NativeScriptRecords.byte${idx}(g,R[2]);`&&
                                    scriptRecordsModule.admitStagedEffects(x.plan,state)){
                                  const candidates=originalMapTransitions.filter(y=>y.q===states[0]&&
                                    y.warp.targets.every(k=>compiled.has(k)));
                                  if(candidates.length===1){
                                    const {warp,tail,orientation,lifecycle,walk,placement,continuation,music,dialogue,dialogueClose,secondText,secondClose,rival,linked}=candidates[0];
                                    const planReaders=readers=>{
                                      const sites=new Map(readers.map(y=>[y.at,y])),changes=[];
                                      blocks.forEach(b=>{
                                        if(!(b.key&1)||b.aliasOf!==undefined)return;
                                        for(let i=0;i+1<b.lines.length;i++){
                                          const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[i]);
                                          if(!m)continue;
                                          const at=parseInt(m[1],16),d=sites.get(at);
                                          if(!d)continue;
                                          const h=romU16(at-ROM_BASE);
                                          if(h!==(0x7800|(d.plus<<6)|(d.src<<3)|d.reg))continue;
                                          const code=`R[${d.reg}]=NativeScriptRecords.byte${idx}(g,R[${d.src}]${d.plus?"+"+d.plus:""});`;
                                          const current=b.lines[i+1],line=`  ${code}`;
                                          // A fixed-operand proof may already own this exact byte reader.
                                          // Accept only a canonical same-plan hook, never a conflicting hook.
                                          const owned=stagedScriptReaders.get(at);
                                          const priorLine=`R[${d.reg}]=NativeScriptRecords.byte${idx}(g,R[${d.src}]+${d.plus});`;
                                          if(current!==`  ${translateThumb(h,at,null)}`&&
                                              !(current===line&&scriptRecords.sites.get(at)===code)&&
                                              !(owned?.plan===x.plan&&owned.code===priorLine&&current==="  "+priorLine))continue;
                                          changes.push({at,b,i:i+1,line});
                                        }
                                      });
                                      return new Set(changes.map(z=>z.at)).size===sites.size?changes:null;
                                    };
                                    const changes=planReaders(warp.readers);
                                    const completeTail=tail&&tail.targets.every(k=>compiled.has(k));
                                    const receipt=completeTail?
                                      {...warp,frontier:tail.frontier,records:[...warp.records,...tail.records]}:warp;
                                    if(changes&&scriptRecordsModule.admitStagedEffects(x.plan,receipt)){
                                      changes.forEach(z=>{z.b.lines[z.i]=z.line;});
                                      if(completeTail&&orientation?.targets.every(k=>compiled.has(k))&&
                                          orientation.half===state.half){
                                        const hooks=planReaders(orientation.readers);
                                        if(hooks&&scriptRecordsModule.admitStagedEffects(x.plan,orientation))
                                          hooks.forEach(z=>{z.b.lines[z.i]=z.line;});
                                      }
                                      if(completeTail&&lifecycle?.targets.every(k=>compiled.has(k))){
                                        const hooks=planReaders([{...lifecycle.reader,plus:0}]);
                                        if(hooks&&scriptRecordsModule.admitStagedEffects(x.plan,lifecycle)){
                                          hooks.forEach(z=>{z.b.lines[z.i]=z.line;});
                                          const admitMapWalk=(receipt,proof)=>stageMapWalk(x.plan,compiled,receipt,proof);
                                          if(admitMapWalk(walk,walk?.proof)&&placement?.half===state.half&&
                                              placement.targets.every(k=>compiled.has(k))){
                                            const hooks=planReaders([{...placement.reader,plus:0}]);
                                            if(hooks&&scriptRecordsModule.admitStagedEffects(x.plan,placement)){
                                              hooks.forEach(z=>{z.b.lines[z.i]=z.line;});
                                              const clear=continuation?.clear;
                                              if(clear?.half===state.half&&clear.targets.every(k=>compiled.has(k))&&
                                                  scriptRecordsModule.admitStagedEffects(x.plan,clear)){
                                                let walked=0;
                                                for(const next of continuation.walks){
                                                  if(!admitMapWalk(next,next.stream))break;
                                                  walked++;
                                                }
                                                if(walked===2&&music?.half===state.half&&music.targets.every(k=>compiled.has(k))&&
                                                    scriptRecordsModule.admitStagedEffects(x.plan,music)){
                                                  const offer=(c,close,predecessor,successor=null,pair=null)=>{
                                                    if(!c||!c.records.every(r=>compiled.has(r.target)&&
                                                        (r.reads??[]).every(d=>scriptRecords.sites.get(ROM_BASE+d.at)===
                                                          `R[${d.reg}]=NativeScriptRecords.byte${idx}(g,R[${d.src}]);`))||
                                                        !c.nativeYields.every(n=>compiled.has(n.tag))||
                                                        scriptRecords.sites.get(c.standardSite)!==
                                                          `R[1]=NativeScriptRecords.standard${idx}(g,R[1]);`||
                                                        (x.plan.standard.has(c.cart)&&x.plan.standard.get(c.cart)!==c.child))
                                                      return false;
                                                    const k=c.parent;
                                                    extendedCompactReady.set(k,extendedCompactReady.has(k)?null:{
                                                      c,plan:x.plan,predecessor,successor,compiled,pair,
                                                      close:close?.targets.every(t=>compiled.has(t))?close:null});
                                                    return true;
                                                  };
                                                  if(offer(dialogue,dialogueClose,null)&&dialogueClose&&
                                                      offer(secondText,secondClose,dialogue.parent,rival)&&
                                                      linked?.terminal.targets.every(t=>compiled.has(t))){
                                                    offer(linked.third,null,secondText.parent,null,linked);
                                                    offer(linked.fourth,null,secondText.parent,null,linked);
                                                  }
                                                }
                                              }
                                            }
                                          }
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
              x.plan.standard.set(c.cart,c.child);
              c.records.forEach(q=>x.plan.commandStarts.add(q.offset));
              return true;
            });});
          }
        }
        if(extendedCompactReady.size){
          // Finalize only newly proved extended rows. The earlier native
          // corridors keep their published source/guard identities.
          const groups=menuText.backgroundMessageScopes;
          const prior=groups.map(g=>g?.admitted??[]);
          const priorSpans=prior.flat().map(r=>[r.source,r.bytes.length]);
          const reserved=(a,n)=>animationFence.intersects(a,n)||
            priorSpans.some(([p,k])=>a<p+k&&p<a+n)||
            sceneWalkClaims.some(w=>a<w.end&&w.start<a+n);
          menuText.finalizeBackgroundMessageSources(reserved,()=>false,r=>{
            const job=extendedCompactReady.get(r.parent),c=job?.c;
            return !!r.extended&&!!c&&r.source===c.source&&r.child===c.child&&r.cart===c.cart&&
              r.runner===c.runner&&r.base===c.base&&r.end===c.end&&
              r.childCursor===c.childCursor&&r.continuation===c.continuation;
          });
          const working=groups.map(g=>g?.admitted.filter(r=>r.extended&&r.transport)??[]);
          const budgets=new Map();
          for(const r of [...prior.flat(),...working.flat()])budgets.set(r.source,r.bytes.length);
          const bounded=[...budgets.values()].reduce((a,b)=>a+b,0)<=32768;
          const duplicate=new Map();
          working.flat().forEach(r=>duplicate.set(r.parent,(duplicate.get(r.parent)??0)+1));
          groups.forEach((g,i)=>{if(g)g.admitted=prior[i];});
          const ready=working.flatMap((rows,i)=>rows.map(r=>({r,i,job:extendedCompactReady.get(r.parent)})))
            .sort((a,b)=>Number(a.job.predecessor!==null)-Number(b.job.predecessor!==null));
          const priorClosed=new Set(),rivalMoved=new Set(),choiceMenusReady=[],acquisitionReady=[];
          const rendererPresent=(r,i)=>{
            const wrapped=groups[i].rows.some(x=>x.extended);
            const code=at=>wrapped?`NativeMenuText.backgroundMessageAt${i}(g,R[5],0x${at.toString(16)});`:
              `NativeMenuText.backgroundMessage${i}(g,R[5]);`;
            const sites=new Map([[r.expand+6,`R[2]=${code(r.expand+6)}`],[r.expand+0x38,`R[0]=${code(r.expand+0x38)}`]]);
            const guarded=new Set();
            blocks.forEach(b=>{
              if(!(b.key&1)||b.aliasOf!==undefined)return;
              for(let j=0;j+1<b.lines.length;j++){
                const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[j]);
                if(!m)continue;
                const at=parseInt(m[1],16),body=sites.get(at);
                if(body&&b.lines[j+1]==="  "+body)guarded.add(at);
              }
            });
            return guarded.size===sites.size;
          };
          for(const {r,i,job} of ready){
            if(job.pair||!bounded||duplicate.get(r.parent)!==1||
                job.predecessor!==null&&!priorClosed.has(job.predecessor))continue;
            const {c,plan,close}=job;
            if(!rendererPresent(r,i))continue;
            const helper=close?require("./script-lookahead"):null,
              pair=helper?.proveParent(rom,{compact:c,wait:close.records[0]}),
              prev=pair&&installedCompactPeeks.get(pair.site);
            let nextPeek=null,pending=[];
            if(pair&&prev){
              const pairs=[...prev.pairs,pair],scopes=new Map([[pair.site,helper.emitChildren(pairs,prev.legacyIndex)],
                [pair.parentSite,helper.emitParents(pairs)]]);
              if([...scopes.values()].every(Boolean)){
                blocks.forEach(b=>{
                  if(!(b.key&1)||b.aliasOf!==undefined)return;
                  for(let j=0;j+1<b.lines.length;j++){
                    const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[j]);
                    if(!m)continue;
                    const at=parseInt(m[1],16),body=scopes.get(at);
                    if(body&&b.lines[j+1]==="  "+prev.scopes.get(at))pending.push({b,j:j+1,at,body});
                  }
                });
                if(new Set(pending.map(p=>p.at)).size===2)nextPeek={pairs,scopes,legacyIndex:prev.legacyIndex};
              }
            }
            const bundle=nextPeek?{...c,records:[...c.records,...close.records]}:c;
            if(!scriptRecordsModule.admitAdditionalEffects(plan,bundle))continue;
            if(nextPeek){
              pending.forEach(p=>{p.b.lines[p.j]="  "+p.body;});
              installedCompactPeeks.set(pair.site,nextPeek);
              priorClosed.add(c.parent);
              const walk=job.successor,lookup=walk?.lookup;
              if(lookup&&walk.offset===close.frontier&&!reserved(lookup.address,1)){
                const hooks=[];
                const previousBody=`R[0]=NativeSpriteAnimations.direction(g,R[0],${lookup.table});`;
                const canReuse=spriteAnimations?.directions.get(lookup.table)?.[lookup.index]===lookup.value&&
                  spriteAnimations.sites.get(lookup.site)===previousBody;
                blocks.forEach(b=>{
                  if(!(b.key&1)||b.aliasOf!==undefined)return;
                  for(let j=0;j+1<b.lines.length;j++){
                    const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[j]);
                    if(!m||parseInt(m[1],16)!==lookup.site)continue;
                    const h=romU16(lookup.site-ROM_BASE);
                    if(h!==0x7800)continue;
                    if(b.lines[j+1]===`  ${translateThumb(h,lookup.site,null)}`)
                      hooks.push({b,j:j+1,reuse:false});
                    else if(canReuse&&b.lines[j+1]==="  "+previousBody)
                      hooks.push({b,j:j+1,reuse:true});
                  }
                });
                if(hooks.length&&stageMapWalk(plan,job.compiled,walk,walk.stream)){
                  const body=dialogueRivalModule.lookupBody(lookup);
                  hooks.forEach(p=>{if(!p.reuse)p.b.lines[p.j]="  "+body;});
                  if(hooks.some(p=>!p.reuse))animationFence.protect(lookup.address,1);
                  rivalMoved.add(c.parent);
                }
              }
            }
            plan.standard.set(c.cart,c.child);
            bundle.records.forEach(q=>plan.commandStarts.add(q.offset));
            groups[i].admitted=[...groups[i].admitted,r];
          }
          const table=ready.filter(x=>x.job.pair&&bounded&&duplicate.get(x.r.parent)===1);
          for(const {r:left,i:li,job} of table){
            const p=job.pair;
            if(left.parent!==p.third.parent||!rivalMoved.has(job.predecessor))continue;
            const match=table.filter(x=>x.job.pair===p&&x.r.parent===p.fourth.parent&&x.job.plan===job.plan);
            if(match.length!==1)continue;
            const {r:right,i:ri}=match[0],plan=job.plan;
            if([left,right].some(r=>reserved(r.source,r.bytes.length)||[r.transport.proof.defaultMale,
                r.transport.proof.defaultOther].some(d=>reserved(d.source,d.bytes.length)))||
                !rendererPresent(left,li)||!rendererPresent(right,ri))continue;
            const helper=require("./script-lookahead");
            const first=helper.proveParent(rom,{compact:p.third,wait:p.fourth.records[0]});
            const last=helper.proveParent(rom,{compact:p.fourth,wait:p.terminal.records[0]});
            const prev=first&&last&&installedCompactPeeks.get(first.site);
            if(!prev)continue;
            const pairs=[...prev.pairs,first,last],scopes=new Map([[first.site,helper.emitChildren(pairs,prev.legacyIndex)],
              [first.parentSite,helper.emitParents(pairs)]]);
            if(![...scopes.values()].every(Boolean))continue;
            const hooks=[];
            blocks.forEach(b=>{
              if(!(b.key&1)||b.aliasOf!==undefined)return;
              for(let j=0;j+1<b.lines.length;j++){
                const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[j]);
                if(!m)continue;
                const at=parseInt(m[1],16),body=scopes.get(at);
                if(body&&b.lines[j+1]==="  "+prev.scopes.get(at))hooks.push({at,b,j:j+1,body});
              }
            });
            if(new Set(hooks.map(x=>x.at)).size!==2||!scriptRecordsModule.admitAdditionalEffects(plan,
                {...p.third,records:p.pairRecords}))continue;
            hooks.forEach(x=>{x.b.lines[x.j]="  "+x.body;});
            installedCompactPeeks.set(first.site,{pairs,scopes,legacyIndex:prev.legacyIndex});
            plan.standard.set(p.third.cart,p.third.child);
            p.pairRecords.forEach(q=>plan.commandStarts.add(q.offset));
            groups[li].admitted=[...groups[li].admitted,left];
            groups[ri].admitted=[...groups[ri].admitted,right];
            const choice=p.choice;
            if(choice&&choice.base===p.third.base&&choice.end===p.third.end&&choice.runner===p.third.runner){
              const idx=scriptRecords.plans.indexOf(plan),half=p.terminal.half;
              const readOk=(at,reg,src,plus=0)=>scriptRecords.sites.get(at)===
                `R[${reg}]=NativeScriptRecords.byte${idx}(g,R[${src}]${plus?"+"+plus:""});`;
              const verifyRecord=r=>{
                if(!job.compiled.has(r.target))return false;
                if(!r.params.length)return true;
                const model=p.catalog.opcodes.get(r.opcode);
                if(!model||model.target!==r.target)return false;
                if((model.reads??[]).some(q=>!readOk(ROM_BASE+q.at,q.reg,q.src,q.plus)))return false;
                if(r.params.includes(4)){
                  if(!Number.isInteger(model.wordRead)||![[6,6,0,0],[12,5,0,0],[18,4,0,1],[24,0,2,1]]
                      .every(([off,reg,src,plus])=>readOk(ROM_BASE+model.wordRead+off,reg,src,plus)))return false;
                }
                return true;
              };
              const selected=choice.rows.map(row=>({row,records:row.records.slice(0,6)}));
              if(idx>=0&&readOk(half+4,0,2)&&readOk(half+10,1,2)&&choice.rows.length===3&&
                  [choice.native.lockWait.waitActive,choice.native.lockWait.waitInactive,choice.native.dispatcher|1,
                    choice.native.interaction|1,choice.native.ramOverride|1].every(k=>job.compiled.has(k))&&
                  selected.every(({row,records})=>records.length===6&&records.every(verifyRecord)&&
                    !reserved(row.root,row.records[6].offset-row.root))){
                const owners=selected.map(({row,records})=>({records,render:objectChoiceModule.emitGate(choice,row)}));
                const publish=rows=>{
                  if(!scriptRecordsModule.admitScopedEffects(plan,{base:choice.base,end:choice.end,owners:rows}))return false;
                  rows.forEach(o=>o.records.forEach(q=>plan.commandStarts.add(q.offset)));
                  return true;
                };
                if(publish(owners)){
                  const branches=choice.rows.map(row=>({row,records:row.records.slice(6)}));
                  if(branches.every(({row,records})=>records.length===4&&records.every(verifyRecord)&&
                      !reserved(records[0].offset,row.frontier-records[0].offset))){
                    const branchesOwned=publish(branches.map(({row,records})=>({records,render:objectChoiceModule.emitGate(choice,row)})));
                    const facing=p.confirm,watch=facing?.directionReader;
                    if(branchesOwned&&facing?.choice===choice&&watch&&
                        spriteAnimations?.sites.get(watch.site)===watch.body&&
                        !reserved(facing.offset,facing.frontier-facing.offset)){
                      const sites=blocks.flatMap(b=>{
                        if(!(b.key&1)||b.aliasOf!==undefined)return [];
                        return b.lines.flatMap((line,j)=>line.startsWith(`  /* 0x${watch.site.toString(16)}:`)?
                          [b.lines[j+1]]:[]);
                      });
                      const render=starterConfirmModule.emitGate(facing,objectChoiceModule.emitGate);
                      if(sites.length&&sites.every(body=>body==="  "+watch.body)&&render&&
                          stageMapWalk(plan,job.compiled,facing,facing.stream,()=>publish([{records:facing.records,render}]),
                            animationFence.intersectsBytes)){
                        const pic=choice.shared.portrait;
                        if(pic?.offset===facing.frontier&&pic.half===half&&job.compiled.has(pic.target)&&
                            !reserved(pic.offset,pic.end-pic.offset)){
                          const readers=new Map(pic.readers.map(q=>[q.at,q])),hooks=[];
                          blocks.forEach(b=>{
                            if(!(b.key&1)||b.aliasOf!==undefined)return;
                            for(let j=0;j+1<b.lines.length;j++){
                              const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[j]);
                              if(!m)continue;
                              const at=parseInt(m[1],16),d=readers.get(at);
                              if(!d)continue;
                              const h=romU16(at-ROM_BASE),body=`R[${d.reg}]=NativeScriptRecords.byte${idx}(g,R[${d.src}]);`;
                              if(h!==(0x7800|d.src<<3|d.reg))continue;
                              if(b.lines[j+1]===`  ${translateThumb(h,at,null)}`||
                                  (b.lines[j+1]==="  "+body&&readOk(at,d.reg,d.src)))hooks.push({at,body,b,j:j+1});
                            }
                          });
                          if(new Set(hooks.map(k=>k.at)).size===readers.size&&publish([{records:[pic],render}])){
                            hooks.forEach(k=>{k.b.lines[k.j]="  "+k.body;});
                            const select=p.selection,prompts=p.prompts;
                            if(select?.choice===choice&&select.portraitAt===pic.offset&&select.offset===pic.end&&
                                select.half===half&&prompts.length===3&&
                                select.targets.every(t=>job.compiled.has(t))&&
                                prompts.every(x=>x.menu.targets.every(t=>job.compiled.has(t)))){
                              const lanes=[[6,6,0,0],[12,5,0,0],[18,4,0,1],[24,0,2,1]];
                              const already=new Map([[select.reader.at,
                                `R[${select.reader.reg}]=NativeScriptRecords.byte${idx}(g,R[${select.reader.src}]);`]]);
                              const readersReady=lanes.every(([off,reg,src,plus])=>readOk(select.word+off,reg,src,plus))&&
                                readOk(select.branchReader,4,0)&&readOk(select.predicateReader,0,0)&&
                                Array.from({length:18},(_,i)=>plan.bytes.get(select.table+i)===rom.readUInt8(select.table-ROM_BASE+i)).every(Boolean);
                              if(readersReady)choiceMenusReady.push({plan,idx,choice,select,prompts,publish,render,already,compiled:job.compiled});
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
          if(choiceMenusReady.length){
            const saved=groups.map(g=>g?.admitted??[]),byParent=new Map();
            for(const job of choiceMenusReady)for(const x of job.prompts){
              const key=x.menu.offset;
              byParent.set(key,byParent.has(key)?null:{...x,job});
            }
            menuText.finalizeBackgroundMessageSources(reserved,()=>false,r=>{
              const x=byParent.get(r.parent),m=x?.menu.messageSource;
              return !!r.objectChoice&&!!m&&["parent","child","source","cart","runner","base","end","childCursor","continuation"]
                .every(k=>m[k]===r[k]);
            });
            const ready=groups.flatMap((g,i)=>(g?.admitted??[]).filter(r=>r.objectChoice).map(r=>({i,r})));
            groups.forEach((g,i)=>{if(g)g.admitted=saved[i];});
            for(const job of choiceMenusReady){
              const {plan,idx,choice,select,prompts,publish,render,already}=job;
              const matched=prompts.map(m=>ready.filter(({r})=>r.parent===m.menu.offset&&byParent.get(r.parent)?.job===job));
              if(matched.some(rows=>rows.length!==1)||matched.some(rows=>!rendererPresent(rows[0].r,rows[0].i)))continue;
              const base=prompts[0].menu,sites=new Map(base.readers.map(d=>[d.at,d])),edits=[],seen=new Set();
              if(scriptRecords.sites.get(base.standardSite)!==`R[1]=NativeScriptRecords.standard${idx}(g,R[1]);`||
                  (plan.standard.has(base.cart)&&plan.standard.get(base.cart)!==base.child)||
                  prompts.some(x=>x.menu.readers.length!==sites.size||x.menu.readers.some(d=>{
                    const previous=sites.get(d.at);
                    return !previous||["reg","src","plus"].some(k=>previous[k]!==d[k]);
                  })))continue;
              blocks.forEach(b=>{
                if(!(b.key&1)||b.aliasOf!==undefined)return;
                for(let j=0;j+1<b.lines.length;j++){
                  const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[j]);
                  if(!m)continue;
                  const at=parseInt(m[1],16),d=sites.get(at),code=already.get(at);
                  if(code&&b.lines[j+1]==="  "+code)seen.add(at);
                  if(!d)continue;
                  const h=romU16(at-ROM_BASE),body=`R[${d.reg}]=NativeScriptRecords.byte${idx}(g,R[${d.src}]);`;
                  if(h===(0x7800|d.src<<3|d.reg)&&(b.lines[j+1]===`  ${translateThumb(h,at,null)}`||
                      (scriptRecords.sites.get(at)===body&&b.lines[j+1]==="  "+body)))edits.push({at,body,b,j:j+1});
                }
              });
              if(seen.size!==already.size||new Set(edits.map(p=>p.at)).size!==sites.size)continue;
              const choiceOwners=prompts.map(({branch,menu})=>{
                const row=choice.rows.find(x=>x.root===branch.root&&x.localId===branch.localId);
                return {records:menu.records.slice(0,2),render:objectChoiceModule.emitGate(choice,row)};
              });
              const start=plan.byteOwnerCode?.length??0;
              if(!publish([{records:select.records,render},...choiceOwners,{records:base.records.slice(2),render}]))continue;
              edits.forEach(x=>{x.b.lines[x.j]="  "+x.body;});
              plan.standard.set(base.cart,base.child);
              matched.forEach(([{i,r}],k)=>groups[i].admitted=[...groups[i].admitted,{...r,scriptOwner:{plan:idx,index:start+1+k}}]);
              const first=prompts[0];
              if(!first.result||!first.hideNo||!first.hideYes||!first.noTail||
                  prompts.some(x=>!x.result||!x.hideNo||!x.hideYes||!x.noTail||
                    x.result.offset!==x.menu.frontier||x.result.half!==select.half||x.result.word!==select.word||
                    x.result.table!==select.table||x.result.take+6!==select.branchReader||
                    x.result.take+32!==select.predicateReader||x.hideNo.offset!==first.hideNo.offset||
                    x.hideYes.offset!==first.hideYes.offset||x.noTail.offset!==first.noTail.offset||
                    reserved(x.result.offset,x.result.frontier-x.result.offset)||
                    [...x.result.targets,...x.hideNo.targets,...x.hideYes.targets,...x.noTail.targets]
                      .some(t=>!job.compiled.has(t))))continue;
              if(reserved(first.hideNo.offset,first.noTail.frontier-first.hideNo.offset)||
                  reserved(first.hideYes.offset,first.hideYes.frontier-first.hideYes.offset))continue;
              const resultRows=prompts.flatMap(({result},k)=>result.rows.map(row=>({...row,plan:idx,owner:start+1+k})));
              const site=resultRows[0].site;
              if(resultRows.some(r=>r.site!==site)||!resultRows.length)continue;
              const expected=installedSpecialReadSites.get(site)??translateThumb(0x6808,site,null);
              const keep=[];
              if(romU16(site-ROM_BASE)!==0x6808)continue;
              blocks.forEach(b=>{
                if(!(b.key&1)||b.aliasOf!==undefined)return;
                for(let j=0;j+1<b.lines.length;j++)if(b.lines[j].startsWith(`  /* 0x${site.toString(16)}:`)&&
                    b.lines[j+1]==="  "+expected)keep.push({b,j:j+1});
              });
              const proposal=first.remove;
              const remove=proposal&&proposal.reader.site===site&&proposal.offset===first.hideYes.frontier&&
                proposal.half===select.half&&!reserved(proposal.offset,proposal.frontier-proposal.offset)&&
                prompts.every(x=>x.remove?.offset===proposal.offset&&
                  ["site","cell","addr","id","cursor","link","localLink","caller","base","end","scheduler","result"]
                    .every(k=>x.remove.reader[k]===proposal.reader[k])&&x.remove.targets.every(t=>job.compiled.has(t)))?proposal:null;
              if(!keep.length||!publish([...prompts.map(({result},k)=>({records:result.records,render:choiceOwners[k].render})),
                  {records:[...first.hideNo.records,...first.noTail.records,...first.hideYes.records,...(remove?.records??[])],render}]))continue;
              const extra=remove?`if(result==0)result=NativeScriptChoiceRemove.read(g,R[1],0x${site.toString(16)});`:"";
              const approved=`  {int result=NativeScriptChoiceResults.read(g,R[1],0x${site.toString(16)});${extra}if(result!=0)R[0]=result;else{ ${expected} }}`;
              keep.forEach(p=>{p.b.lines[p.j]=approved;});
              starterResultRows.push(...resultRows);
              if(remove){
                starterRemoveRows.push({...remove.reader,plan:idx,owners:prompts.map((_,k)=>start+1+k)});
                const sameRecords=(a,b)=>a?.length===b?.length&&a.every((r,i)=>
                  ["offset","opcode","target","kind"].every(k=>r[k]===b[i][k])&&
                  ["params","operands"].every(k=>r[k].length===b[i][k].length&&r[k].every((v,j)=>v===b[i][k][j])));
                if(first.narration&&first.tail&&prompts.every(x=>x.custody?.remove===x.remove&&
                    x.narration?.parent===remove.frontier&&x.narration.source===first.narration.source&&
                    sameRecords(x.narration.records,first.narration.records)&&sameRecords(x.tail?.records,first.tail.records)&&
                    x.tail.readers.every(d=>d.site===site)&&
                    [...x.narration.records.map(r=>r.target),...x.narration.nativeYields.map(n=>n.tag),...x.tail.targets].every(t=>job.compiled.has(t)))){
                  const give=first.give&&prompts.every(x=>sameRecords(x.give?.records,first.give.records)&&
                    x.give.targets.every(t=>job.compiled.has(t)))?first.give:null;
                  acquisitionReady.push({plan,idx,first,prompts,give,site,keep,approved,publish,compiled:job.compiled});
                }
              }
            }
          }
          if(acquisitionReady.length){
            const saved=groups.map(g=>g?.admitted??[]),byParent=new Map();
            for(const j of acquisitionReady){
              const p=j.first.narration.parent;byParent.set(p,byParent.has(p)?null:j);
            }
            menuText.finalizeBackgroundMessageSources(reserved,()=>false,r=>{
              const c=byParent.get(r.parent)?.first.narration;
              return !!r.postRemove&&!!c&&r.source===c.source&&r.child===c.child&&r.cart===c.cart&&
                r.runner===c.runner&&r.base===c.base&&r.end===c.end&&r.childCursor===c.childCursor&&r.continuation===c.continuation;
            });
            const qualified=groups.flatMap((g,i)=>(g?.admitted??[]).filter(r=>r.postRemove).map(r=>({r,i})));
            groups.forEach((g,i)=>{if(g)g.admitted=saved[i];});
            for(const j of acquisitionReady){
              const {first,plan,idx,give,site,keep,approved,publish,prompts,compiled}=j,c=first.narration,tail=first.tail;
              const selected=qualified.filter(x=>x.r.parent===c.parent&&byParent.get(c.parent)===j);
              if(selected.length!==1||!rendererPresent(selected[0].r,selected[0].i)||keep.some(x=>x.b.lines[x.j]!==approved)||
                  plan.standard.get(c.cart)!==c.child||
                  scriptRecords.sites.get(c.standardSite)!==`R[1]=NativeScriptRecords.standard${idx}(g,R[1]);`||
                  !scriptRecordsModule.ownsUnscopedEffects(plan,{...c,records:c.records.slice(2)}))continue;
              const ok=(at,reg,src,plus=0)=>scriptRecords.sites.get(at)===
                `R[${reg}]=NativeScriptRecords.byte${idx}(g,R[${src}]${plus?"+"+plus:""});`;
              if(!ok(tail.half+4,0,2)||!ok(tail.half+10,1,2)||
                  ![[6,6,0,0],[12,5,0,0],[18,4,0,1],[24,0,2,1]].every(([off,reg,src,plus])=>ok(tail.word+off,reg,src,plus))||
                  c.records.slice(0,2).some(r=>(r.reads??[]).some(d=>!ok(ROM_BASE+d.at,d.reg,d.src,d.plus))))continue;
              const renders=prompts.map(x=>starterPostModule.emitGate(x.custody));
              if(renders.some(fn=>typeof fn!=="function"))continue;
              const render=name=>renders.map((fn,k)=>fn(name+"_"+k)).concat(
                `private static boolean ${name}(Game g){return ${renders.map((_,k)=>name+"_"+k+"(g)").join("||")};}`).join("\n");
              const index=plan.byteOwnerCode?.length??0,owner={plan:idx,index};
              const helper=require("./script-lookahead"),edge=helper.proveParent(rom,{compact:c,wait:tail.records[0]}),
                old=edge&&installedCompactPeeks.get(edge.site);
              if(!old)continue;
              const pairs=[...old.pairs,{...edge,owner}],scopes=new Map([[edge.site,helper.emitChildren(pairs,old.legacyIndex)],
                [edge.parentSite,helper.emitParents(pairs)]]);
              if(![...scopes.values()].every(Boolean))continue;
              const hooks=[],giveEdits=[],readers=new Map((give?.readers??[]).map(d=>[d.at,d]));
              const name=starterGiveModule.nameCopy(rom,give),nameEdits=[],
                lang=starterGiveModule.languageCopy(rom,give,name),langEdits=[];
              blocks.forEach(b=>{
                if(!(b.key&1)||b.aliasOf!==undefined)return;
                for(let n=0;n+1<b.lines.length;n++){
                  const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]);
                  if(!m)continue;
                  const at=parseInt(m[1],16),body=scopes.get(at),read=readers.get(at);
                  if(body&&b.lines[n+1]==="  "+old.scopes.get(at))hooks.push({at,body,b,n:n+1});
                  if(name&&at===name.site&&b.lines[n+1]===`  ${translateThumb(0x7818,at,null)}`)
                    nameEdits.push({b,n:n+1});
                  if(lang&&at===lang.site&&b.lines[n+1]===`  ${translateThumb(0x7820,at,null)}`)
                    langEdits.push({b,n:n+1});
                  if(read){
                    const h=romU16(at-ROM_BASE),body=`R[${read.reg}]=NativeScriptRecords.byte${idx}(g,R[${read.src}]);`;
                    if(h===(0x7800|read.src<<3|read.reg)&&(b.lines[n+1]===`  ${translateThumb(h,at,null)}`||
                        (b.lines[n+1]==="  "+body&&ok(at,read.reg,read.src))))giveEdits.push({at,body,b,n:n+1});
                  }
                }
              });
              if(new Set(hooks.map(p=>p.at)).size!==2||reserved(c.parent,8)||tail.records.some(q=>
                  reserved(q.offset,1+q.params.reduce((a,b)=>a+b,0))))continue;
              const grantGive=give&&give.offset===tail.frontier&&give.half===tail.half&&give.word===tail.word&&
                !reserved(give.offset,give.frontier-give.offset)&&new Set(giveEdits.map(p=>p.at)).size===readers.size;
              if(!publish([{records:[...c.records.slice(0,2),...tail.records,...(grantGive?give.records:[])],render}]))continue;
              hooks.forEach(p=>{p.b.lines[p.n]="  "+p.body;});
              installedCompactPeeks.set(edge.site,{pairs,scopes,legacyIndex:old.legacyIndex});
              if(grantGive)giveEdits.forEach(p=>{p.b.lines[p.n]="  "+p.body;});
              if(grantGive&&nameEdits.length){
                const family=starterNameCopies.length;
                starterNameCopies.push(name);
                starterLanguageCopies.push(langEdits.length?lang:null);
                if(langEdits.length)langEdits.forEach(p=>{p.b.lines[p.n]=`  R[0]=NativeScriptStarterAcquisition.language(g,R[4],${family});`;});
                nameEdits.forEach(p=>{p.b.lines[p.n]=`  R[0]=NativeScriptStarterAcquisition.name(g,R[3],${family});`;});
              }
              const reward=grantGive?prompts[0].reward:null;
              if(reward&&prompts.every(x=>x.reward?.offset===reward.offset&&x.reward.frontier===reward.frontier)&&
                  reward.targets.slice(0,2).every(t=>compiled.has(t))&&!reserved(reward.offset,9)){
                const buffer=starterBufferModule.prepare(rom,reward,reserved);
                const bufferRecord=reward.records[1],edits=[],recordHook=bufferRecord.target-1+4;
                const slotBody=buffer&&translateThumb(0x6822,buffer.slotSite,null),
                  glyphBody=buffer&&translateThumb(0x780a,buffer.glyphSite,null);
                if(buffer)blocks.forEach(b=>{
                  if(!(b.key&1)||b.aliasOf!==undefined)return;
                  for(let n=0;n+1<b.lines.length;n++){
                    const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]);
                    if(!m)continue;
                    const a=parseInt(m[1],16),old=b.lines[n+1];
                    if(a===recordHook&&old===`  ${translateThumb(0x780c,a,null)}`)edits.push({k:0,b,n:n+1,old});
                    if(a===buffer.slotSite&&old===`  ${slotBody}`)edits.push({k:1,b,n:n+1,old});
                    if(a===buffer.glyphSite&&(old===`  ${glyphBody}`||
                        old==="  R[2]=NativeMenuText.read(g,R[1]);"))edits.push({k:2,b,n:n+1,old});
                  }
                });
                const withBuffer=new Set(edits.map(e=>e.k)).size===3;
                const prefix=reward.records.slice(0,withBuffer?2:1);
                const rewards=prompts.map(x=>starterPostModule.emitAwardGate(x.custody,x.give));
                const rewardOwner=name=>rewards.map((fn,k)=>fn(name+"_"+k)).concat(
                  `private static boolean ${name}(Game g){return ${rewards.map((_,k)=>name+"_"+k+"(g)").join("||")};}`).join("\n");
                if(rewards.every(fn=>typeof fn==="function")&&publish([{records:prefix,render:rewardOwner}])&&withBuffer){
                  const f=starterBufferCopies.length;starterBufferCopies.push(buffer);
                  for(const e of edits)e.b.lines[e.n]=e.k===0?`  R[4]=NativeScriptRecords.byte${idx}(g,R[1]);`:
                    e.k===1?`  {int v=NativeStarterBufferCopy.slot(g,R[4],${f});if(v!=0)R[2]=v;else{ ${e.old.trim()} }}`:
                    `  {int v=NativeStarterBufferCopy.glyph(g,R[1],${f});if(v>=0)R[2]=v;else{ ${e.old.trim()} }}`;
                  const message=reward.records.slice(2,4),nomination=starterRewardTextByReceipt.get(reward);
                  const msgReady=message.every(r=>compiled.has(r.target)&&(!r.nativeYield||compiled.has(r.nativeYield.tag)))&&
                    !reserved(message[0].offset,6);
                  const qualified=msgReady&&menuTextModule.qualifyDirectRewardMessage(menuText,nomination,reserved,rendererPresent);
                  if(qualified){
                    const option=require("./native-placeholder-transport").preparePackedTextOption(rom,qualified.r,reserved),
                      styleHooks=[];
                    if(option)blocks.forEach(b=>{
                      if(!(b.key&1)||b.aliasOf!==undefined)return;
                      for(let j=0;j+1<b.lines.length;j++)if(
                          b.lines[j].startsWith(`  /* 0x${option.site.toString(16)}:`)&&
                          b.lines[j+1]===`  ${translateThumb(0x7800,option.site,null)}`)
                        styleHooks.push({b,n:j+1,old:b.lines[j+1]});
                    });
                    if(styleHooks.length)qualified.r.packedTextOption=option;
                    // Publish the text, its VM records and their owner together.
                    // Failed validation cannot leave an opcode without the renderer.
                    const next={...plan},maps=["bytes","callbacks","byteOwners"],
                      sets=["provedBytes","provedHandlers","commandStarts"];
                    for(const k of maps)next[k]=new Map(plan[k]);
                    for(const k of sets)next[k]=new Set(plan[k]);
                    next.byteOwnerCode=[...plan.byteOwnerCode];
                    const owner={plan:idx,index:next.byteOwnerCode.length};
                    if(scriptRecordsModule.admitScopedEffects(next,{base:reward.base,end:reward.end,
                        owners:[{records:message,render:rewardOwner}]})){
                      message.forEach(r=>next.commandStarts.add(r.offset));
                      if(menuTextModule.retainDirectRewardMessage(menuText,reward,nomination,qualified,next,owner)){
                        for(const k of [...maps,...sets,"byteOwnerCode"])plan[k]=next[k];
                        for(const {b,n,old} of styleHooks)b.lines[n]=
                          `  {int v=NativeMenuText.${option.name}(g,R[0]);if(v>=0)R[0]=v;else{ ${old.trim()} }}`;
                        const fan=reward.records.slice(4),fanOwner=plan.byteOwnerCode.length;
                        const fanReady=!starterFanfarePlan&&fan.every(r=>compiled.has(r.target)&&(!r.nativeYield||compiled.has(r.nativeYield.tag)))&&
                          !reserved(fan[0].offset,4);
                        const firstSite=reward.fanfare.lookup+10,legacy=new Set();
                        if(fanReady)for(const b of blocks){
                          if(!(b.key&1)||b.aliasOf!==undefined)continue;
                          for(let n=0;n+1<b.lines.length;n++)if(
                              b.lines[n].startsWith(`  /* 0x${firstSite.toString(16)}:`)&&
                              b.lines[n+1].startsWith("  if (R[2] == 0x"))legacy.add(b.lines[n+1].trim());
                        }
                        const firstReader=legacy.size===1?{site:firstSite,body:[...legacy][0]}:undefined;
                        const table=fanReady&&starterFanfareModule.discover(rom,{reward,firstReader},reserved);
                        if(table){
                          const replacements=starterFanfareModule.sites(table,`NativeScriptRecords.ownerMatches${idx}(g,${fanOwner})`);
                          const originals=[0x8810,0x8808,0x8849],hooks=[];
                          blocks.forEach(b=>{
                            if(!(b.key&1)||b.aliasOf!==undefined)return;
                            for(let n=0;n+1<b.lines.length;n++){
                              const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]);
                              if(!m)continue;
                              const a=parseInt(m[1],16),d=table.load.indexOf(a);
                              if(d>=0&&b.lines[n+1]===`  ${translateThumb(originals[d],a,null)}`)
                                hooks.push({a,b,n:n+1});
                            }
                          });
                          const proofRetained=!table.delegatedFirst||legacy.has(table.delegatedFirst.body);
                          if(proofRetained&&new Set(hooks.map(v=>v.a)).size===3&&publish([{records:fan,render:rewardOwner}])){
                            starterFanfarePlan=table;
                            for(const {a,b,n} of hooks)b.lines[n]="  "+replacements.get(a);
                            const nick=first.nickname,ctx=nomination?.ctx;
                            if(nick&&nick.offset===reward.frontier&&nick.reward===reward&&
                                prompts.every(x=>x.nickname?.offset===nick.offset&&x.nickname.frontier===nick.frontier&&
                                  x.nickname.menu.cart===nick.menu.cart&&x.nickname.menu.child===nick.menu.child)&&
                                nick.targets.every(t=>compiled.has(t))&&nick.resultReaders.every(row=>row.site===site)&&
                                plan.standard.get(nick.menu.cart)===nick.menu.child&&
                                scriptRecords.sites.get(nick.menu.standardSite)===`R[1]=NativeScriptRecords.standard${idx}(g,R[1]);`&&
                                !reserved(nick.offset,8)&&!reserved(nick.outcome.offset,nick.outcome.frontier-nick.outcome.offset)&&
                                !reserved(nick.close.offset,1)){
                              const gates={};
                              for(const phase of ["open","branch","close"]){
                                const list=prompts.map(x=>starterPostModule.emitNicknameGate(x.custody,x.give,x.nickname,ctx,phase));
                                if(list.every(fn=>typeof fn==="function"))gates[phase]=name=>list.map((fn,k)=>fn(name+"_"+k)).concat(
                                  `private static boolean ${name}(Game g){return ${list.map((_,k)=>name+"_"+k+"(g)").join("||")};}`).join("\n");
                              }
                              const alt=Object.keys(gates).length===3&&menuTextModule.qualifyNicknameMessage(
                                menuText,nick.messageSource,reserved,rendererPresent);
                              if(alt){
                                const compactOption=styleHooks.length?
                                  require("./native-placeholder-transport").preparePackedTextOption(rom,alt.r,reserved,ctx):null;
                                const pairedStyle=compactOption&&compactOption.site===option.site;
                                if(pairedStyle)alt.r.packedTextOption=compactOption;
                                const nPlan={...plan};
                                for(const k of maps)nPlan[k]=new Map(plan[k]);
                                for(const k of sets)nPlan[k]=new Set(plan[k]);
                                nPlan.byteOwnerCode=[...plan.byteOwnerCode];
                                const [load,std,childMsg,childWait,childChoice,childReturn]=nick.menu.records;
                                const priorOwner=plan.byteOwners.get(childMsg.offset),start=nPlan.byteOwnerCode.length;
                                const stage=(records,render)=>scriptRecordsModule.admitScopedEffects(nPlan,
                                  {base:nick.base,end:nick.end,owners:[{records,render}]});
                                const child=(records,render)=>scriptRecordsModule.appendExactScopedAlias(nPlan,
                                  {base:nick.base,end:nick.end,records,priorOwner,planIndex:idx,render});
                                if(stage([load,std],gates.open)&&child([childMsg,childWait,childChoice],gates.open)&&
                                    child([childReturn],gates.branch)&&stage(nick.outcome.records,gates.branch)&&stage([nick.close],gates.close)){
                                  for(const r of [load,std,...nick.outcome.records,nick.close])nPlan.commandStarts.add(r.offset);
                                  if(menuTextModule.retainNicknameMessage(menuText,nick,alt,nPlan,{plan:idx,index:start})){
                                    for(const k of [...maps,...sets,"byteOwnerCode"])plan[k]=nPlan[k];
                                    starterResultRows.push(...nick.resultReaders.map(row=>({...row,plan:idx,owner:start+3})));
                                    if(pairedStyle)for(const {b,n,old} of styleHooks)b.lines[n]=
                                      `  {int v=NativeMenuText.${option.name}(g,R[0]);if(v<0)v=NativeMenuText.${compactOption.name}(g,R[0]);if(v>=0)R[0]=v;else{ ${old.trim()} }}`;
                                    const approach=first.approach,field=starterFieldByReceipt.get(reward);
                                    if(approach&&approach.nickname===nick&&field&&approach.branches.length===3&&
                                        prompts.every(x=>x.approach?.offset===approach.offset&&x.approach.frontier===approach.frontier)&&
                                        approach.targets.every(t=>compiled.has(t))&&approach.records.every(r=>
                                          !reserved(r.offset,1+r.params.reduce((a,b)=>a+b,0)))){
                                      const head=prompts.map(x=>starterPostModule.emitRivalApproachGate(
                                          x.custody,x.give,x.approach,field,"head"));
                                      const renderHead=name=>head.map((fn,k)=>fn(name+"_"+k)).concat(
                                        `private static boolean ${name}(Game g){return ${head.map((_,k)=>name+"_"+k+"(g)").join("||")};}`).join("\n");
                                      const branches=approach.branches.map(row=>{
                                        const owners=prompts.filter(x=>x.custody.selector===row.selector);
                                        const x=owners.length===1?owners[0]:null;
                                        return {records:row.records,render:x&&starterPostModule.emitRivalApproachGate(
                                          x.custody,x.give,x.approach,field,"branch")};
                                      });
                                      const ranges=approach.streams.map(x=>x.movement);
                                      const leases=approach.streams.map(x=>scriptMovementRead.prepare(lifecycleWalkReads.filter(c=>
                                        c.site===x.task.read&&c.source===x.movement.start&&c.guestId===x.object.id),reserved));
                                      if(head.every(fn=>typeof fn==="function")&&branches.every(b=>typeof b.render==="function")&&
                                          leases.every((d,k)=>d.cells.length===1&&
                                            d.sites.get(approach.streams[k].task.read)===installedMovementReads.get(approach.streams[k].task.read)&&
                                            d.sites.has(approach.streams[k].task.read)&&installedMovementReads.has(approach.streams[k].task.read))&&
                                          ranges.every((r,k)=>[...sceneWalkClaims,...ranges.slice(0,k)].every(u=>r.end<=u.start||u.end<=r.start))&&
                                          publish([{records:approach.records.slice(0,6),render:renderHead},...branches])){
                                        leases.forEach(x=>scriptMovementCells.push(x.cells[0]));
                                        sceneWalkClaims.push(...ranges);
                                        const d=first.rivalDialogue,c=d?.intro;
                                        if(c&&d.approach===approach&&d.offset===approach.frontier&&
                                            prompts.every(x=>x.rivalDialogue?.offset===d.offset&&x.rivalDialogue.intro.source===c.source)&&
                                            d.targets.every(t=>compiled.has(t))&&
                                            !reserved(d.offset,c.continuation-d.offset)&&plan.standard.get(c.cart)===c.child&&
                                            scriptRecords.sites.get(c.standardSite)===`R[1]=NativeScriptRecords.standard${idx}(g,R[1]);`){
                                          const readers=prompts.map(x=>starterPostModule.emitRivalIntroGate(x.custody,x.give,x.rivalDialogue,field));
                                          const renderIntro=name=>readers.map((f,k)=>f(name+"_"+k)).concat(
                                            `private static boolean ${name}(Game g){return ${readers.map((_,k)=>name+"_"+k+"(g)").join("||")};}`).join("\n");
                                          const state=d.stateRead,read=`R[${state.reg}]=NativeScriptRecords.byte${idx}(g,R[${state.src}]);`,
                                            stateBody=translateThumb(0x780a,state.at,null),stateHooks=[];
                                          let already=false,foreign=false;
                                          if(stateBody&&romU16(state.at-ROM_BASE)===0x780a)for(const b of blocks){
                                            if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                            for(let j=0;j+1<b.lines.length;j++)if(b.lines[j].startsWith(`  /* 0x${state.at.toString(16)}:`)){
                                              if(b.lines[j+1]===`  ${stateBody}`)stateHooks.push({b,n:j+1});
                                              else if(b.lines[j+1]==="  "+read)already=true;
                                              else foreign=true;
                                            }
                                          }
                                          if(readers.every(f=>typeof f==="function")&&!foreign&&(stateHooks.length||already)){
                                            const keeper=groups.map(g=>g?.admitted??[]),oldTexts=keeper.flat(),
                                              matches=r=>r.kind==="compact"&&r.extended&&!r.bufferedNameProducer&&
                                                r.parent===c.parent&&r.source===c.source&&r.child===c.child&&r.cart===c.cart&&
                                                r.runner===c.runner&&r.base===c.base&&r.end===c.end&&
                                                r.childCursor===c.childCursor&&r.continuation===c.continuation,
                                              blocked=(a,n)=>reserved(a,n)||oldTexts.some(r=>a<r.source+r.bytes.length&&r.source<a+n);
                                            let selected=[];
                                            try{
                                              menuText.finalizeBackgroundMessageSources(blocked,()=>false,matches);
                                              selected=groups.flatMap((g,i)=>(g?.admitted??[]).filter(r=>matches(r)&&r.transport)
                                                .map(r=>({r,i})));
                                            }finally{groups.forEach((g,i)=>{if(g)g.admitted=keeper[i];});}
                                            const row=selected[0],identity={plan:idx,index:plan.byteOwnerCode.length};
                                            if(selected.length===1&&rendererPresent(row.r,row.i)&&
                                                oldTexts.reduce((sum,r)=>sum+r.bytes.length,row.r.bytes.length)<=32768){
                                              const kPlan={...plan};
                                              for(const k of maps)kPlan[k]=new Map(plan[k]);
                                              for(const k of sets)kPlan[k]=new Set(plan[k]);
                                              kPlan.byteOwnerCode=[...plan.byteOwnerCode];
                                              const shared=c.records.slice(2),prior=kPlan.byteOwners.get(shared[0].offset);
                                              const unowned=scriptRecordsModule.ownsUnscopedEffects(kPlan,{base:d.base,end:d.end,records:shared});
                                              const own=scriptRecordsModule.admitScopedEffects(kPlan,{
                                                base:d.base,end:d.end,owners:[{records:d.records.slice(0,3),render:renderIntro}]});
                                              const alias=own&&(unowned||scriptRecordsModule.appendExactScopedAlias(kPlan,
                                                {base:d.base,end:d.end,records:shared,priorOwner:prior,planIndex:idx,render:renderIntro}));
                                              const edge=helper.proveParent(rom,{compact:c,wait:d.remove}),parentOld=edge&&installedCompactPeeks.get(edge.site);
                                              const peek=parentOld?prompts.map(x=>starterPostModule.emitRivalIntroPeekGate(
                                                x.custody,x.give,x.rivalDialogue,field,edge)):[];
                                              if(alias&&parentOld&&peek.length===3&&peek.every(fn=>typeof fn==="function")){
                                                const peekIdentity={plan:idx,index:kPlan.byteOwnerCode.length};
                                                kPlan.byteOwnerCode.push(name=>peek.map((f,k)=>f(name+"_"+k)).concat(
                                                  `private static boolean ${name}(Game g){return ${peek.map((_,k)=>name+"_"+k+"(g)").join("||")};}`).join("\n"));
                                                const pairs=[...parentOld.pairs,{...edge,owner:peekIdentity}],
                                                  scopes=new Map([[edge.site,helper.emitChildren(pairs,parentOld.legacyIndex)],
                                                    [edge.parentSite,helper.emitParents(pairs)]]),patch=[];
                                                if([...scopes.values()].every(Boolean))for(const b of blocks){
                                                  if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                  for(let j=0;j+1<b.lines.length;j++){
                                                    const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[j]);
                                                    if(!m)continue;
                                                    const a=parseInt(m[1],16),code=scopes.get(a);
                                                    if(code&&b.lines[j+1]==="  "+parentOld.scopes.get(a))patch.push({a,code,b,n:j+1});
                                                  }
                                                }
                                                if(new Set(patch.map(e=>e.a)).size===2){
                                                  d.records.slice(0,3).forEach(r=>kPlan.commandStarts.add(r.offset));
                                                  for(const k of [...maps,...sets,"byteOwnerCode"])plan[k]=kPlan[k];
                                                  const rivalStyle=styleHooks.length?
                                                    require("./native-placeholder-transport").preparePackedTextOption(rom,row.r,reserved,field,d):null;
                                                  const chained=rivalStyle?.site===option?.site&&styleHooks.length;
                                                  groups[row.i].admitted=[...groups[row.i].admitted,
                                                    {...row.r,scriptOwner:identity,...(chained?{packedTextOption:rivalStyle}:{})}];
                                                  if(chained)for(const {b,n,old} of styleHooks)b.lines[n]=
                                                    `  {int v=NativeMenuText.${option.name}(g,R[0]);${pairedStyle?`if(v<0)v=NativeMenuText.${compactOption.name}(g,R[0]);`:""}if(v<0)v=NativeMenuText.${rivalStyle.name}(g,R[0]);if(v>=0)R[0]=v;else{ ${old.trim()} }}`;
                                                  for(const {b,n} of stateHooks)b.lines[n]="  "+read;
                                                  for(const {b,n,code} of patch)b.lines[n]="  "+code;
                                                  installedCompactPeeks.set(edge.site,{pairs,scopes,legacyIndex:parentOld.legacyIndex});
                                                  const after=prompts.map(x=>starterRivalRemovalModule.discover(rom,{
                                                    dialogue:x.rivalDialogue,custody:x.custody,context:field,placement:x.rivalPlacement
                                                  },reserved));
                                                  if(after.every(q=>q&&q.offset===d.remove.offset&&q.stateRead.at===state.at&&
                                                      q.records.every(r=>compiled.has(r.target)))&&ok(d.reward.half+4,0,2)&&ok(d.reward.half+10,1,2)){
                                                    const restore=["remove","state"].map((phase,i)=>{
                                                      const rs=after.map((q,k)=>starterRivalRemovalModule.emitGate(q,phase,
                                                        starterPostModule.emitAwardGate(prompts[k].custody,prompts[k].give)));
                                                      return {records:[after[0].records[i]],render:rs.every(fn=>typeof fn==="function")?
                                                        name=>rs.map((f,k)=>f(name+"_"+k)).concat(
                                                          `private static boolean ${name}(Game g){return ${rs.map((_,k)=>name+"_"+k+"(g)").join("||")};}`).join("\n"):null};
                                                    });
                                                    if(restore.every(o=>o.render)&&publish(restore)){
                                                      const nominee=starterRivalTextByReceipt.get(d),
                                                        backs=nominee?.mixedRivalBuffer,
                                                        other=backs&&starterBufferModule.prepareRival(rom,d,reserved);
                                                      const fork=(phase,records)=>{
                                                        const list=after.map((q,k)=>starterRivalRemovalModule.emitGate(q,phase,
                                                          starterPostModule.emitAwardGate(prompts[k].custody,prompts[k].give)));
                                                        return {records,render:list.every(x=>typeof x==="function")?
                                                          name=>list.map((f,k)=>f(name+"_"+k)).concat(
                                                            `private static boolean ${name}(Game g){return ${list.map((_,k)=>name+"_"+k+"(g)").join("||")};}`).join("\n"):null};
                                                      };
                                                      const bRecords=after[0].followup?.buffer?.records,
                                                        identical=other&&other.slotSite===buffer.slotSite&&other.glyphSite===buffer.glyphSite&&
                                                          other.rows.length===backs.rows.length&&other.rows.every((v,k)=>{
                                                            const r=backs.rows[k];return v.id===r.id&&v.source===r.source&&v.bytes.join()===r.bytes.join();});
                                                      const buf=identical&&bRecords?.length===1&&compiled.has(bRecords[0].target)&&fork("buffer",bRecords);
                                                      if(buf?.render&&publish([buf])){
                                                        const rf=starterBufferCopies.length;
                                                        starterBufferCopies.push(other);
                                                        for(const e of edits)if(e.k===1)e.b.lines[e.n]=
                                                          `  {int v=NativeStarterBufferCopy.slot(g,R[4],${f});if(v==0)v=NativeStarterBufferCopy.slot(g,R[4],${rf});if(v!=0)R[2]=v;else{ ${e.old.trim()} }}`;
                                                        else if(e.k===2)e.b.lines[e.n]=
                                                          `  {int v=NativeStarterBufferCopy.glyph(g,R[1],${f});if(v<0)v=NativeStarterBufferCopy.glyph(g,R[1],${rf});if(v>=0)R[2]=v;else{ ${e.old.trim()} }}`;
                                                        const mRecords=after[0].followup?.message?.records,
                                                          msg=mRecords?.length===2&&mRecords.every(r=>compiled.has(r.target)&&
                                                            (!r.nativeYield||compiled.has(r.nativeYield.tag)))&&fork("message",mRecords);
                                                        const mixed=msg?.render&&menuTextModule.qualifyDirectRivalMessage(menuText,nominee,reserved,rendererPresent);
                                                        if(mixed){
                                                          const mPlan={...plan};
                                                          for(const k of maps)mPlan[k]=new Map(plan[k]);
                                                          for(const k of sets)mPlan[k]=new Set(plan[k]);
                                                          mPlan.byteOwnerCode=[...plan.byteOwnerCode];
                                                          const nOwner={plan:idx,index:plan.byteOwnerCode.length};
                                                          if(scriptRecordsModule.admitScopedEffects(mPlan,{base:d.base,end:d.end,owners:[msg]})){
                                                            mRecords.forEach(r=>mPlan.commandStarts.add(r.offset));
                                                            const mixedStyle=styleHooks.length?
                                                              require("./native-placeholder-transport").preparePackedTextOption(rom,mixed.r,reserved):null;
                                                            const active=mixedStyle?.site===option?.site&&styleHooks.length;
                                                            if(active)mixed.r.packedTextOption=mixedStyle;
                                                            if(menuTextModule.retainDirectRivalMessage(menuText,d,nominee,mixed,mPlan,nOwner)){
                                                              for(const k of [...maps,...sets,"byteOwnerCode"])plan[k]=mPlan[k];
                                                              if(active)for(const {b,n,old} of styleHooks)b.lines[n]=
                                                                `  {int v=NativeMenuText.${option.name}(g,R[0]);${pairedStyle?`if(v<0)v=NativeMenuText.${compactOption.name}(g,R[0]);`:""}${chained?`if(v<0)v=NativeMenuText.${rivalStyle.name}(g,R[0]);`:""}if(v<0)v=NativeMenuText.${mixedStyle.name}(g,R[0]);if(v>=0)R[0]=v;else{ ${old.trim()} }}`;
                                                              const second=after.map(removal=>starterFanfareModule.discoverRival(rom,
                                                                {removal,first:starterFanfarePlan,mixed:mixed.r.transport},reserved));
                                                              if(second.every(q=>q&&q.offset===second[0].offset&&q.frontier===second[0].frontier&&
                                                                  q.records.every(r=>compiled.has(r.target)&&(!r.nativeYield||compiled.has(r.nativeYield.tag))))&&
                                                                  hooks.every(({a,b,n})=>b.lines[n]==="  "+replacements.get(a))){
                                                                const sz=plan.byteOwnerCode.length,firstOwner=`NativeScriptRecords.ownerMatches${idx}(g,${fanOwner})`,
                                                                  nextOwner=`NativeScriptRecords.ownerMatches${idx}(g,${sz})`,
                                                                  held=starterFanfareModule.heldCondition(second[0],nextOwner);
                                                                const fs=after.map((q,k)=>starterRivalRemovalModule.emitGate(q,"fanfare",
                                                                  starterPostModule.emitAwardGate(prompts[k].custody,prompts[k].give),second[k]));
                                                                const together=name=>fs.map((fn,k)=>fn(name+"_"+k)).concat(
                                                                  `private static boolean ${name}(Game g){return ${fs.map((_,k)=>name+"_"+k+"(g)").join("||")};}`).join("\n");
                                                                if(held&&fs.every(fn=>typeof fn==="function")&&publish([{records:second[0].records,render:together}])){
                                                                  const shared=starterFanfareModule.sites(table,`${firstOwner}||(${held})`);
                                                                  for(const {a,b,n} of hooks)b.lines[n]="  "+shared.get(a);
                                                                  const released=second.map((fanfare,k)=>starterRivalReleaseModule.discover(rom,
                                                                    {dialogue:prompts[k].rivalDialogue,fanfare},reserved));
                                                                  const q=released[0],where=q?.conditionRead.site,edits=[];
                                                                  if(q&&released.every(r=>r&&r.offset===q.offset&&r.frontier===q.frontier&&
                                                                      r.conditionRead.site===where&&r.targets.every(t=>compiled.has(t)))){
                                                                    const old=translateThumb(romU16(where-ROM_BASE),where,null),
                                                                      existing=`R[0]=NativeScriptRecords.byte${idx}(g,R[0]);`;
                                                                    let foreign=false;
                                                                    if(old)for(const b of blocks){
                                                                      if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                      for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(`  /* 0x${where.toString(16)}:`)){
                                                                        const current=b.lines[n+1].trim();
                                                                        if(current===old||current===existing)edits.push({b,n:n+1,shared:current===existing});
                                                                        else foreign=true;
                                                                      }
                                                                    }
                                                                    const gates=mode=>released.map((r,k)=>starterRivalReleaseModule.emitGate(
                                                                      r,starterPostModule.emitAwardGate(prompts[k].custody,prompts[k].give),mode));
                                                                    const each=arr=>name=>arr.map((f,k)=>f(name+"_"+k)).concat(
                                                                      `private static boolean ${name}(Game g){return ${arr.map((_,k)=>name+"_"+k+"(g)").join("||")};}`).join("\n");
                                                                    const clear=gates("clear"),set=gates("set"),
                                                                      both=q.taken&&released.every(r=>r.taken?.offset===q.taken.offset&&
                                                                        r.taken.targets.every(t=>compiled.has(t)))&&set.every(f=>typeof f==="function");
                                                                    const nextId=plan.byteOwnerCode.length,owner=i=>`NativeScriptRecords.ownerMatches${idx}(g,${i})`,
                                                                      body=starterRivalReleaseModule.conditionSite(q,owner(both?nextId+2:nextId),both?owner(nextId+1):undefined);
                                                                    if(!foreign&&edits.length&&body&&clear.every(f=>typeof f==="function")){
                                                                      const rPlan={...plan};
                                                                      for(const k of maps)rPlan[k]=new Map(plan[k]);
                                                                      for(const k of sets)rPlan[k]=new Set(plan[k]);
                                                                      rPlan.byteOwnerCode=[...plan.byteOwnerCode];
                                                                      const owners=[{records:q.records,render:each(both?[...clear,...set]:clear)},
                                                                        ...(both?[{records:q.taken.records,render:each(set)}]:[])];
                                                                      if(scriptRecordsModule.admitScopedEffects(rPlan,{base:q.base,end:q.end,owners})){
                                                                        owners.forEach(o=>o.records.forEach(r=>rPlan.commandStarts.add(r.offset)));
                                                                        if(both)rPlan.byteOwnerCode.push(each(clear));
                                                                        for(const k of [...maps,...sets,"byteOwnerCode"])plan[k]=rPlan[k];
                                                                        for(const {b,n,shared} of edits)b.lines[n]="  "+(shared?
                                                                          body.replace("v<0?g.rb(p):",`v<0?NativeScriptRecords.byte${idx}(g,p):`):body);
                                                                        const triggers=released.map((release,k)=>starterRivalTriggerModule.discover(rom,
                                                                          {release,engine:prompts[k].rivalEngine,worldPlans:worldLayout.plans},reserved));
                                                                        const firstTrigger=triggers[0];
                                                                        if(firstTrigger&&triggers.every(t=>t&&t.tiles.length===3&&t.common===firstTrigger.common&&
                                                                            t.targets.every(target=>compiled.has(target)))&&
                                                                            ok(d.reward.half+4,0,2)&&ok(d.reward.half+10,1,2)){
                                                                          const tileOwners=firstTrigger.tiles.map((tile,i)=>{
                                                                            const gates=triggers.map(t=>t.tiles[i].entry===tile.entry?
                                                                              starterRivalTriggerModule.emitGate(t,t.tiles[i]):null);
                                                                            return {records:tile.records,render:gates.every(f=>typeof f==="function")?each(gates):null};
                                                                          });
                                                                          if(tileOwners.every(x=>x.render)&&publish(tileOwners)&&firstTrigger.opening&&
                                                                              triggers.every(t=>t.opening?.offset===firstTrigger.opening.offset&&
                                                                                t.opening.targets.every(k=>compiled.has(k)))){
                                                                            const s=firstTrigger.opening.attribute,
                                                                              want=`R[${s.reg}]=NativeScriptRecords.byte${idx}(g,R[${s.src}]);`,
                                                                              raw=translateThumb(s.opcode,s.at,null),edits=[];
                                                                            let matched=false,foreign=false;
                                                                            if(raw&&romU16(s.at-ROM_BASE)===s.opcode)for(const b of blocks){
                                                                              if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                              for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(
                                                                                  `  /* 0x${s.at.toString(16)}:`)){
                                                                                const code=b.lines[n+1].trim();
                                                                                if(code===raw)edits.push({b,n:n+1});
                                                                                else if(code===want||code===want.replace(`R[${s.src}]);`,`R[${s.src}]+0);`))matched=true;
                                                                                else foreign=true;
                                                                              }
                                                                            }
                                                                            const gates=triggers.flatMap(t=>t.tiles.map(tile=>
                                                                              starterRivalTriggerModule.emitGate(t,tile,"opening")));
                                                                            if(!foreign&&(matched||edits.length)&&gates.every(f=>typeof f==="function")&&
                                                                                publish([{records:firstTrigger.opening.records,render:each(gates)}])){
                                                                              for(const {b,n} of edits)b.lines[n]="  "+want;
                                                                              // A two-byte stock movement sequence may be shared with an
                                                                              // independently proved actor. Reuse the exact admitted backing
                                                                              // only, then require a new native worker/actor receipt.
                                                                              const motionFence=(a,n)=>{
                                                                                if(!reserved(a,n))return false;
                                                                                if(n!==2||priorSpans.some(([p,k])=>a<p+k&&p<a+n)||
                                                                                    sceneWalkClaims.some(r=>a<r.end&&r.start<a+n&&
                                                                                      (r.start!==a||r.end!==a+n)))return true;
                                                                                return !scriptMovementCells.some(c=>{
                                                                                  const bytes=c.bytes??[c.action,0xfe];
                                                                                  return c.source===a&&bytes.length===2&&installedMovementReads.has(c.site)&&
                                                                                    bytes.every((v,i)=>rom.readUInt8(a-ROM_BASE+i)===v);
                                                                                });
                                                                              };
                                                                              // The already-typed callback table is a witness only:
                                                                              // do not export row bytes or change original dispatch.
                                                                              const witnessRow=({dispatcher,bank,cell,row,entries})=>{
                                                                                const p=effectCallbacks?.sites.get(dispatcher+16),
                                                                                  q=effectCallbacks?.sites.get(dispatcher+22),
                                                                                  outer=effectCallbacks?.banks.get(bank),inner=effectCallbacks?.banks.get(row);
                                                                                return p?.base===bank&&p.reg===0&&p.bankReg===undefined&&
                                                                                  q?.base===bank&&q.reg===2&&q.bankReg===0&&
                                                                                  effectCallbacks?.nested?.get(bank)?.includes(row)&&
                                                                                  outer?.[(cell-bank)/4]===row&&entries.length>=2&&entries.length<=3&&
                                                                                  inner?.length>=entries.length&&entries.every((v,i)=>inner[i]===v);
                                                                              };
                                                                              const witnessDirection=({site,table,address,value})=>
                                                                                spriteAnimations?.sites.get(site)===`R[0]=NativeSpriteAnimations.direction(g,R[0],${table});`&&
                                                                                spriteAnimations.directions.get(table)?.[address-table]===value;
                                                                              const motion=triggers.map((trigger,k)=>starterRivalInitialMotionModule.discover(rom,
                                                                                {trigger,previous:prompts[k].rivalPrevious,worldPlans:worldLayout.plans,
                                                                                  witnessRow,witnessDirection},motionFence));
                                                                              const m=motion[0],ld=m?.lookups[0];
                                                                              if(m&&ld&&motion.every(q=>q&&q.offset===m.offset&&q.frontier===m.frontier&&
                                                                                  q.targets.every(t=>compiled.has(t)))){
                                                                                const body=starterRivalInitialMotionModule.lookupBody(m),
                                                                                  original=translateThumb(ld.opcode,ld.site,null),
                                                                                  earlier=`R[0]=NativeSpriteAnimations.direction(g,R[0],${ld.table});`,
                                                                                  at=[];
                                                                                let foreign=false;
                                                                                if(body&&original)for(const b of blocks){
                                                                                  if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                  for(let n=0;n+1<b.lines.length;n++)if(
                                                                                      b.lines[n].startsWith(`  /* 0x${ld.site.toString(16)}:`)){
                                                                                    const code=b.lines[n+1].trim();
                                                                                    if(code===original||code===earlier)at.push({b,n:n+1,earlier:code===earlier});
                                                                                    else foreign=true;
                                                                                  }
                                                                                }
                                                                                const assets=scriptMovementRead.prepare(scriptMovementRead.prove(rom,m.streams),motionFence);
                                                                                const valid=assets.cells.length===2&&m.streams.every(t=>assets.cells.some(
                                                                                  o=>o.source===t.movement.start&&o.site===t.task.read&&o.action===t.movement.action))&&
                                                                                  [...assets.sites].every(([k,c])=>installedMovementReads.get(k)===c)&&
                                                                                  assets.cells.every(cell=>!reserved(cell.source,2)||scriptMovementCells.some(c=>
                                                                                    ["site","source","action","actorArena","taskArena","cursorBase","callback","caller","outer"]
                                                                                      .every(k=>c[k]===cell[k])&&c.links.join()===cell.links.join()));
                                                                                const owners=triggers.flatMap((t,k)=>t.tiles.map(tile=>
                                                                                  starterRivalTriggerModule.emitGate(t,tile,"motion",motion[k])));
                                                                                if(!foreign&&at.length&&valid&&owners.every(f=>typeof f==="function")&&
                                                                                    publish([{records:m.records,render:each(owners)}])){
                                                                                  if(!m.lookups.every(witnessDirection))for(const e of at)e.b.lines[e.n]="  "+(e.earlier?
                                                                                    body.replace(/g\.rb\(R\[0\]\);$/,`NativeSpriteAnimations.direction(g,R[0],${ld.table});`):body);
                                                                                  scriptMovementCells.push(...assets.cells);
                                                                                  sceneWalkClaims.push(...m.streams.map(x=>x.movement));
                                                                                  const text=motion.map((one,k)=>starterRivalBattleTextModule.discover(rom,{
                                                                                    motion:one,catalog:prompts[k].rivalEngine.catalog,decode:menuTextModule.decode
                                                                                  },reserved));
                                                                                  const q=text[0],c=q?.compact;
                                                                                  if(q&&text.every(t=>t&&t.offset===q.offset&&t.frontier===q.frontier&&
                                                                                      t.compact.source===c.source&&t.targets.every(v=>compiled.has(v)))&&
                                                                                      plan.standard.get(c.cart)===c.child&&
                                                                                      scriptRecords.sites.get(c.standardSite)===`R[1]=NativeScriptRecords.standard${idx}(g,R[1]);`){
                                                                                    const roots=[{kind:"compact",extended:true,parent:c.parent,child:c.child,source:c.source,
                                                                                      handler:c.messageHandler,runner:c.runner,base:c.base,end:c.end,cart:c.cart,
                                                                                      childCursor:c.childCursor,continuation:c.continuation}];
                                                                                    const staged=menuTextModule.prepareBackgroundMessageSources(rom,roots).groups;
                                                                                    const r=staged.length===1&&staged[0].rows.length===1?staged[0].rows[0]:null;
                                                                                    const matching=r?groups.reduce((a,g,i)=>g?.expand===r.expand?[...a,i]:a,[]):[];
                                                                                    const oldTexts=groups.flatMap(g=>g?.admitted??[]),
                                                                                      deny=(p,n)=>reserved(p,n)||oldTexts.some(x=>p<x.source+x.bytes.length&&x.source<p+n);
                                                                                    const chosen=matching.length===1&&r&&!deny(r.source,r.bytes.length)&&
                                                                                      !r.bytes.some((_,i)=>menuText.exports.has(r.source+i))&&rendererPresent(r,matching[0])&&
                                                                                      !oldTexts.some(x=>x.parent===r.parent)&&
                                                                                      oldTexts.reduce((sum,x)=>sum+x.bytes.length,r.bytes.length)<=32768?
                                                                                        require("./native-placeholder-transport").prepare(rom,r,deny):null;
                                                                                    if(chosen){
                                                                                      const gates=triggers.flatMap((t,k)=>t.tiles.map(tile=>
                                                                                        starterRivalBattleTextModule.emitGate(motion[k],text[k],tile)));
                                                                                      const peek=triggers.flatMap((t,k)=>t.tiles.map(tile=>
                                                                                        starterRivalBattleTextModule.emitPeekGate(motion[k],text[k],tile)));
                                                                                      const tPlan={...plan};
                                                                                      for(const k of maps)tPlan[k]=new Map(plan[k]);
                                                                                      for(const k of sets)tPlan[k]=new Set(plan[k]);
                                                                                      tPlan.byteOwnerCode=[...plan.byteOwnerCode];
                                                                                      const index=tPlan.byteOwnerCode.length,child=q.child,
                                                                                        owner={plan:idx,index},
                                                                                        prior=tPlan.byteOwners.get(child[0].offset);
                                                                                      const fresh=gates.every(f=>typeof f==="function")&&peek.every(f=>typeof f==="function")&&
                                                                                        scriptRecordsModule.admitScopedEffects(tPlan,{base:q.base,end:q.end,
                                                                                          owners:[{records:q.records,render:each(gates)}]});
                                                                                      const accepted=fresh&&(scriptRecordsModule.ownsUnscopedEffects(tPlan,
                                                                                        {base:q.base,end:q.end,records:child})||
                                                                                        scriptRecordsModule.appendExactScopedAlias(tPlan,
                                                                                          {base:q.base,end:q.end,records:child,priorOwner:prior,planIndex:idx,render:each(gates)}));
                                                                                      const e=q.edge,past=e&&installedCompactPeeks.get(e.site);
                                                                                      if(accepted&&past){
                                                                                        const peekOwner={plan:idx,index:tPlan.byteOwnerCode.length};
                                                                                        tPlan.byteOwnerCode.push(each(peek));
                                                                                        const pairs=[...past.pairs,{...e,owner:peekOwner}],
                                                                                          scopes=new Map([[e.site,helper.emitChildren(pairs,past.legacyIndex)],
                                                                                            [e.parentSite,helper.emitParents(pairs)]]);
                                                                                        const edits=[];
                                                                                        if([...scopes.values()].every(Boolean))for(const b of blocks){
                                                                                          if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                          for(let n=0;n+1<b.lines.length;n++){
                                                                                            const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]);
                                                                                            const a=m&&parseInt(m[1],16),v=scopes.get(a);
                                                                                            if(v&&b.lines[n+1]==="  "+past.scopes.get(a))edits.push({a,b,n:n+1,v});
                                                                                          }
                                                                                        }
                                                                                        if(new Set(edits.map(x=>x.a)).size===2){
                                                                                          q.records.forEach(v=>tPlan.commandStarts.add(v.offset));
                                                                                          for(const k of [...maps,...sets,"byteOwnerCode"])plan[k]=tPlan[k];
                                                                                          const group=groups[matching[0]];
                                                                                          group.rows.push(r);
                                                                                          group.admitted=[...group.admitted,{...r,transport:chosen,scriptOwner:owner}];
                                                                                          for(const {b,n,v} of edits)b.lines[n]="  "+v;
                                                                                          installedCompactPeeks.set(e.site,{pairs,scopes,legacyIndex:past.legacyIndex});
                                                                                          const faces=text.map(compact=>{
                                                                                            const candidate=starterRivalOakFaceModule.discover(rom,
                                                                                              {compact,worldPlans:worldLayout.plans},()=>false);
                                                                                            const h=candidate?.stream.action.handlers[0],ad=candidate?.stream.action.dispatcher;
                                                                                            const w=h&&witnessRow({dispatcher:ad,bank:h.cell,cell:h.cell,row:h.row,entries:h.entries});
                                                                                            const fence=(p,n)=>motionFence(p,n)&&!(w&&
                                                                                              (p===h.cell&&n===4||p===h.row&&n===8));
                                                                                            return candidate?starterRivalOakFaceModule.discover(rom,
                                                                                              {compact,worldPlans:worldLayout.plans},fence):null;
                                                                                          });
                                                                                          const face=faces[0],row=face?.stream;
                                                                                          if(row&&faces.every(f=>f&&f.offset===face.offset&&f.frontier===face.frontier&&
                                                                                              f.targets.every(k=>compiled.has(k)))){
                                                                                            const lease=scriptMovementRead.prepare(
                                                                                              starterRivalOakFaceModule.candidates(rom,face),motionFence);
                                                                                            const owners=triggers.flatMap((t,k)=>t.tiles.map(tile=>
                                                                                              starterRivalTriggerModule.emitGate(t,tile,"oak",motion[k],text[k],faces[k])));
                                                                                            if(lease.cells.length===1&&lease.sites.has(row.task.read)&&
                                                                                                lease.sites.get(row.task.read)===installedMovementReads.get(row.task.read)&&
                                                                                                owners.every(fn=>typeof fn==="function")&&
                                                                                                publish([{records:face.records,render:each(owners)}])){
                                                                                              scriptMovementCells.push(lease.cells[0]);sceneWalkClaims.push(row.movement);
                                                                                              const selection=faces.map((face,k)=>starterRivalBattleDispatchModule.discover(rom,
                                                                                                {trigger:triggers[k],face},reserved));
                                                                                              if(selection.every(q=>q&&q.targets.every(t=>compiled.has(t)))){
                                                                                                const rPlan={...plan};
                                                                                                for(const k of maps)rPlan[k]=new Map(plan[k]);
                                                                                                for(const k of sets)rPlan[k]=new Set(plan[k]);
                                                                                                rPlan.byteOwnerCode=[...plan.byteOwnerCode];
                                                                                                const distinct=new Map();let valid=true;
                                                                                                for(const [k,s] of selection.entries())for(const lane of s.lanes){
                                                                                                  const guard=starterRivalTriggerModule.emitGate(triggers[k],lane.tile,
                                                                                                    "dispatch",motion[k],text[k],faces[k],lane);
                                                                                                  if(!guard){valid=false;break;}
                                                                                                  const id=rPlan.byteOwnerCode.push(guard)-1;
                                                                                                  for(const r of lane.records){
                                                                                                    if(!distinct.has(r.offset))distinct.set(r.offset,{r,ids:[]});
                                                                                                    distinct.get(r.offset).ids.push(id);
                                                                                                  }
                                                                                                }
                                                                                                const owners=[...distinct.values()].map(({r,ids})=>({records:[r],
                                                                                                  render:name=>`private static boolean ${name}(Game g){return ${ids.map(id=>
                                                                                                    `ownerMatches${idx}(g,${id})`).join("||")};}`}));
                                                                                                if(valid&&owners.length&&scriptRecordsModule.admitScopedEffects(rPlan,
                                                                                                    {base:face.base,end:face.end,owners})){
                                                                                                  distinct.forEach(({r})=>rPlan.commandStarts.add(r.offset));
                                                                                                  for(const k of [...maps,...sets,"byteOwnerCode"])plan[k]=rPlan[k];
                                                                                                  const input={dispatches:selection,worldPlans:worldLayout.plans},
                                                                                                    structural=starterRivalFinalApproachModule.discover(rom,input,()=>false);
                                                                                                  const finalFence=(a,n)=>motionFence(a,n)&&!structural?.handlers.some(h=>
                                                                                                    (a===h.cell&&n===4||a===h.row&&n===12)&&
                                                                                                    witnessRow({dispatcher:structural.lanes[0].stream.action.dispatcher,
                                                                                                      bank:h.cell-4*h.action,cell:h.cell,row:h.row,entries:h.entries}));
                                                                                                  const finale=structural&&starterRivalFinalApproachModule.discover(rom,input,finalFence);
                                                                                                  if(finale&&finale.targets.every(k=>compiled.has(k))){
                                                                                                    const data=scriptMovementRead.prepare(
                                                                                                      starterRivalFinalApproachModule.candidates(rom,finale),motionFence);
                                                                                                    const owners=finale.lanes.map(l=>{
                                                                                                      const i=selection.indexOf(l.dispatcher),t=l.lane.tile;
                                                                                                      return {records:l.records,render:i>=0&&starterRivalTriggerModule.emitGate(
                                                                                                        triggers[i],t,"lane",motion[i],text[i],faces[i],l.lane,l)};
                                                                                                    });
                                                                                                    if(data.cells.length===9&&finale.lanes.every(x=>data.cells.some(v=>
                                                                                                        v.source===x.source&&v.site===x.stream.task.read&&v.guestId===x.stream.object.id))&&
                                                                                                        [...data.sites].every(([k,c])=>installedMovementReads.get(k)===c)&&
                                                                                                        owners.every(o=>typeof o.render==="function")&&publish(owners)){
                                                                                                      scriptMovementCells.push(...data.cells);
                                                                                                      sceneWalkClaims.push(...finale.lanes.map(l=>l.stream.movement));
                                                                                                      const parser=!starterTrainerPlan&&starterTrainerParserModule.discover(rom,{
                                                                                                        engine:prompts[0].rivalEngine,entries:triggers[0].entries
                                                                                                      },reserved);
                                                                                                      if(parser&&parser.targets.every(t=>compiled.has(t))&&triggers.every(t=>
                                                                                                          starterRivalTriggerModule.bindParser(t,parser))){
                                                                                                        const sites=starterTrainerParserModule.sites(parser),seen=new Set(),edits=[];
                                                                                                        let foreign=false;
                                                                                                        for(const b of blocks){
                                                                                                          if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                          for(let n=0;n+1<b.lines.length;n++){
                                                                                                            const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]),
                                                                                                              a=m&&parseInt(m[1],16),body=sites.get(a);
                                                                                                            if(!body)continue;
                                                                                                            const old=translateThumb(romU16(a-ROM_BASE),a,null);
                                                                                                            if(old&&b.lines[n+1]==="  "+old){
                                                                                                              edits.push({b,n:n+1,body});seen.add(a);
                                                                                                            }else{
                                                                                                              const i=localThumbLoads.get(a);
                                                                                                              if(i>=0&&starterTrainerParserModule.coversTypeSwitch(parser,a,localThumbPlans[i])&&
                                                                                                                  b.lines[n+1]===`  NativeLocalThumbDispatch.${localThumbModule.owner(i)}.target${i}(g);`)seen.add(a);
                                                                                                              else foreign=true;
                                                                                                            }
                                                                                                          }
                                                                                                        }
                                                                                                        const ownerStart=plan.byteOwnerCode.length,ownerIds=new Map();
                                                                                                        const receipts=parser.records.map((r,ord)=>{
                                                                                                          const lanes=finale.lanes.filter(l=>l.trainer===r.offset);
                                                                                                          const gates=lanes.map(l=>{
                                                                                                            const i=selection.indexOf(l.dispatcher);
                                                                                                            return i>=0?starterRivalTriggerModule.emitGate(triggers[i],l.lane.tile,
                                                                                                              "trainer",motion[i],text[i],faces[i],l.lane,l,r):null;
                                                                                                          });
                                                                                                          ownerIds.set(r.offset,ownerStart+ord);
                                                                                                          return {records:[r],render:lanes.length===3&&gates.every(f=>typeof f==="function")?
                                                                                                            each(gates):null};
                                                                                                        });
                                                                                                        const scope={ctx:field.ctx,plan:idx,owners:ownerIds};
                                                                                                        if(!foreign&&sites.size===15&&seen.size===sites.size&&receipts.every(o=>o.render)&&
                                                                                                            starterTrainerParserModule.source(parser,scope)&&publish(receipts)){
                                                                                                          starterTrainerPlan=parser;starterTrainerScope=scope;
                                                                                                          for(const {b,n,body} of edits)b.lines[n]="  "+body;
                                                                                                          // Stage behind all prior resolver owners; verify its final generated body before publishing.
                                                                                                          trainerChildInstall=()=>{
                                                                                                            const module=require("./script-trainer-child-motion");
                                                                                                            const children=selection.map((x,j)=>module.prepareAbsent(rom,{
                                                                                                              parser,approach:finale,selector:prompts[j].custody?.selector
                                                                                                            },reserved));
                                                                                                            if(children.some(q=>!q)||children.length!==3||
                                                                                                                new Set(children.map(q=>q.actor.id)).size!==3)return;
                                                                                                            const first=children[0],site=first.reader.site,hex="0x"+site.toString(16);
                                                                                                            const byteReader=(at,rd,rn,plus=0)=>scriptRecords.sites.get(at)===
                                                                                                              `R[${rd}]=NativeScriptRecords.byte${idx}(g,R[${rn}]${plus?"+1":""});`;
                                                                                                            const {half:childHalf,word:childWord}=first.readers;
                                                                                                            if(!byteReader(childHalf+4,0,2)||!byteReader(childHalf+10,1,2)||
                                                                                                                ![[6,6,0,0],[12,5,0,0],[18,4,0,1],[24,0,2,1]].every(([off,rd,rn,plus])=>
                                                                                                                  byteReader(childWord+off,rd,rn,plus)))return;
                                                                                                            if(children.some(q=>q.reader.site!==site||q.reader.cell!==first.reader.cell||
                                                                                                                q.readers.half!==childHalf||q.readers.word!==childWord||
                                                                                                                q.records.length!==first.records.length||q.records.some((r,i)=>{
                                                                                                                  const prior=first.records[i];
                                                                                                                  return !compiled.has(r.target)||!["offset","opcode","target","kind"].every(k=>r[k]===prior[k])||
                                                                                                                    !["params","operands"].every(k=>r[k].length===prior[k].length&&r[k].every((v,j)=>v===prior[k][j]));
                                                                                                                })||
                                                                                                                !q.targets.every(t=>compiled.has(t))))return;
                                                                                                            const renderers=children.flatMap((child,j)=>finale.lanes.filter(l=>
                                                                                                                l.dispatcher===selection[j]).map(l=>starterRivalTriggerModule.emitGate(triggers[j],
                                                                                                                  l.lane.tile,"trainer-child-motion",motion[j],text[j],faces[j],
                                                                                                                  l.lane,l,parser.records.find(r=>r.offset===l.trainer),child)));
                                                                                                            if(renderers.length!==9||renderers.some(x=>typeof x!=="function"))return;
                                                                                                            const prior=`  {int post=NativeScriptStarterAcquisition.read(g,R[1],${hex});if(post!=0)R[0]=post;else{ {int result=NativeScriptChoiceResults.read(g,R[1],${hex});if(result==0)result=NativeScriptChoiceRemove.read(g,R[1],${hex});if(result!=0)R[0]=result;else{ R[0]=NativeScriptSpecialVars.read(g,R[1],${hex}); }} }}`;
                                                                                                            const found=[];
                                                                                                            for(const b of blocks){
                                                                                                              if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                              for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(`  /* ${hex}:`)){
                                                                                                                if(b.lines[n+1]!==prior)return;
                                                                                                                found.push({b,n:n+1});
                                                                                                              }
                                                                                                            }
                                                                                                            if(!found.length)return;
                                                                                                            const id=plan.byteOwnerCode.length,owner=`NativeScriptRecords.ownerMatches${idx}(g,${id})`;
                                                                                                            const body=children.map(q=>module.sourceAbsent(q,owner));
                                                                                                            if(body.some(x=>!x)||!publish([{records:first.records,render:each(renderers)}]))return;
                                                                                                            const calls=children.map(q=>`if(v==0)v=trainerChildLastTalkedAbsent${q.actor.id}(g,p,site);`).join("");
                                                                                                            trainerChildSource=`package com.gba2apk.game;
final class NativeTrainerChildMotion {
${body.join("\n")}
static int read(Game g,int p,int site){int v=0;${calls}return v;}
}
`;
                                                                                                            found.forEach(({b,n})=>{b.lines[n]=`  {int guest=NativeTrainerChildMotion.read(g,R[1],${hex});if(guest!=0)R[0]=guest;else{ ${prior.trim()} }}`;});
                                                                                                            const music=trainerChildMusicModule.prepare(rom,{absent:first},reserved);
                                                                                                            if(!music||!music.targets.every(t=>compiled.has(t))||
                                                                                                                !compiled.has(music.records[0].target)||music.dispatch.half!==childHalf)return;
                                                                                                            const renders=children.flatMap((child,j)=>finale.lanes.filter(l=>
                                                                                                                l.dispatcher===selection[j]).map(l=>starterRivalTriggerModule.emitGate(triggers[j],
                                                                                                                  l.lane.tile,"trainer-child-music",motion[j],text[j],faces[j],l.lane,l,
                                                                                                                  parser.records.find(r=>r.offset===l.trainer),child,{...music,absent:child})));
                                                                                                            if(renders.length!==9||renders.some(x=>typeof x!=="function"))return;
                                                                                                            const special=music.dispatch.site,c=music.classByte.site,t=music.category.site;
                                                                                                            const oldSpecial=`R[0]=NativeScriptSpecialCall.read(g,R[1],0x${special.toString(16)});`;
                                                                                                            const sites=new Map([[special,{rd:0,fn:"special(g,R[1])",old:oldSpecial}],
                                                                                                              [c,{rd:1,fn:"classByte(g)",old:translateThumb(0x7889,c,null)}],
                                                                                                              [t,{rd:0,fn:"category(g)",old:translateThumb(0x6800,t,null)}]]);
                                                                                                            const pending=[],seen=new Set();
                                                                                                            for(const b of blocks){
                                                                                                              if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                              for(let n=0;n+1<b.lines.length;n++){
                                                                                                                const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]),
                                                                                                                  p=m&&parseInt(m[1],16),h=sites.get(p);
                                                                                                                if(!h)continue;
                                                                                                                if(!h.old||b.lines[n+1]!=="  "+h.old)return;
                                                                                                                pending.push({b,n:n+1,h});seen.add(p);
                                                                                                              }
                                                                                                            }
                                                                                                            const mi=plan.byteOwnerCode.length,mOwner=`NativeScriptRecords.ownerMatches${idx}(g,${mi})`;
                                                                                                            const musicSource=trainerChildMusicModule.source(music,mOwner);
                                                                                                            if(seen.size!==3||!musicSource||!publish([{records:music.records,render:each(renders)}]))return;
                                                                                                            trainerChildMusicSource=`package com.gba2apk.game;
final class NativeTrainerChildMusic {
${musicSource}
}
`;
                                                                                                            pending.forEach(({b,n,h})=>{b.lines[n]=
                                                                                                              `  {int guest=NativeTrainerChildMusic.${h.fn};if(guest!=-1)R[${h.rd}]=guest;else{ ${h.old} }}`;});
                                                                                                            const existingCondition=({site,bank,values})=>
                                                                                                              scriptRecords.sites.get(site)===`R[0]=NativeScriptRecords.byte${idx}(g,R[0]);`&&
                                                                                                              values.every((v,j)=>plan.bytes.get(bank+j)===v&&!plan.byteOwners?.has(bank+j));
                                                                                                            const quests=children.map(child=>trainerChildQuestModule.prepare(rom,{motion:child,
                                                                                                              music:child===first?music:{...music,absent:child},existingCondition},reserved));
                                                                                                            const quest=quests[0];
                                                                                                            if(!quest||quests.some(q=>!q||!q.branchShared||!q.targets.every(t=>compiled.has(t))||
                                                                                                                q.offset!==quest.offset||q.frontier!==quest.frontier))return;
                                                                                                            const questRenders=quests.flatMap((q,j)=>finale.lanes.filter(l=>
                                                                                                                l.dispatcher===selection[j]).map(l=>starterRivalTriggerModule.emitGate(triggers[j],
                                                                                                                  l.lane.tile,"trainer-child-quest",motion[j],text[j],faces[j],l.lane,l,
                                                                                                                  parser.records.find(r=>r.offset===l.trainer),q.motion,q.music,q)));
                                                                                                            if(questRenders.length!==9||questRenders.some(x=>typeof x!=="function"))return;
                                                                                                            const qSpecial=pending.find(x=>x.h===sites.get(special));
                                                                                                            if(!qSpecial||quest.readers.special.at!==special||quest.readers.variable.at!==site)return;
                                                                                                            // CMP/GOTO retain the proven original branch table lowering; only
                                                                                                            // the new SPECIAL callback and live RESULT variable are hooked here.
                                                                                                            const questReads=[
                                                                                                              ...pending.filter(x=>x.h===sites.get(special)).map(x=>({b:x.b,n:x.n,at:special,reg:1})),
                                                                                                              ...found.map(x=>({...x,at:site,reg:1}))
                                                                                                            ];
                                                                                                            const qi=plan.byteOwnerCode.length,qOwner=`NativeScriptRecords.ownerMatches${idx}(g,${qi})`;
                                                                                                            const qSource=trainerChildQuestModule.source(quest,qOwner);
                                                                                                            if(!qSource||!publish([{records:quest.records,render:each(questRenders)}]))return;
                                                                                                            trainerChildQuestSource="package com.gba2apk.game;\nfinal class NativeTrainerChildQuest {\n"+qSource+"\n}\n";
                                                                                                            for(const {b,n,at,reg} of questReads){
                                                                                                              const old=b.lines[n].trim();
                                                                                                              b.lines[n]=`  {int quest=NativeTrainerChildQuest.trainerChildQuestState(g,R[${reg}],0x${at.toString(16)});if(quest!=-1)R[0]=quest;else{ ${old} }}`;
                                                                                                            }
                                                                                                            const encounters=quests.map(q=>trainerEncounterModule.prepare(rom,{quest:q},reserved));
                                                                                                            const entry=encounters[0];
                                                                                                            if(!entry||encounters.some(q=>!q||q.offset!==entry.offset||
                                                                                                                q.tag!==entry.tag||!q.targets.every(t=>compiled.has(t))))return;
                                                                                                            const launch=encounters.flatMap((q,j)=>finale.lanes.filter(l=>
                                                                                                                l.dispatcher===selection[j]).map(l=>starterRivalTriggerModule.emitGate(triggers[j],
                                                                                                                  l.lane.tile,"trainer-encounter",motion[j],text[j],faces[j],l.lane,l,
                                                                                                                  parser.records.find(r=>r.offset===l.trainer),q.quest.motion,q.quest.music,q.quest,q)));
                                                                                                            if(launch.length!==9||launch.some(x=>typeof x!=="function")||
                                                                                                                !publish([{records:entry.records,render:each(launch)}]))return;
                                                                                                            const transition=trainerTransitionRowModule.prepare(rom,{encounter:entry,handler:entry.tag},reserved);
                                                                                                            if(!transition||!transition.targets.every(t=>compiled.has(t)))return;
                                                                                                            const held=encounters.flatMap((q,j)=>finale.lanes.filter(l=>
                                                                                                                l.dispatcher===selection[j]).map(l=>starterRivalTriggerModule.emitGate(triggers[j],
                                                                                                                  l.lane.tile,"trainer-transition-row",motion[j],text[j],faces[j],l.lane,l,
                                                                                                                  parser.records.find(r=>r.offset===l.trainer),q.quest.motion,q.quest.music,q.quest,q)));
                                                                                                            if(held.length!==9||held.some(x=>typeof x!=="function"))return;
                                                                                                            const resources=new Map(transition.readers.map(r=>[r.site,r])),rawSites=[],occupied=new Set();
                                                                                                            for(const b of blocks){
                                                                                                              if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                              for(let n=0;n+1<b.lines.length;n++){
                                                                                                                const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]),at=m&&parseInt(m[1],16),r=resources.get(at);
                                                                                                                if(!r)continue;
                                                                                                                const old=translateThumb(r.opcode,at,null);
                                                                                                                if(!old||b.lines[n+1]!=="  "+old)return;
                                                                                                                rawSites.push({b,n:n+1,r,old});occupied.add(at);
                                                                                                              }
                                                                                                            }
                                                                                                            const source=trainerTransitionRowModule.source(transition,"active(g)");
                                                                                                            if(!source||occupied.size!==resources.size)return;
                                                                                                            trainerTransitionRowSource="package com.gba2apk.game;\nfinal class NativeTrainerTransitionRow {\n"+
                                                                                                              held.map((emit,i)=>emit("phase"+i)).join("\n")+"\nprivate static boolean active(Game g){return "+
                                                                                                              held.map((_,i)=>"phase"+i+"(g)").join("||")+";}\n"+source+"\n}\n";
                                                                                                            for(const {b,n,r,old} of rawSites){
                                                                                                              b.lines[n]=`  {int trainer=NativeTrainerTransitionRow.trainerTransitionByte(g,R[${r.src}]+${r.plus},0x${r.site.toString(16)});if(trainer!=-1)R[${r.reg}]=trainer;else{ ${old} }}`;
                                                                                                            }
                                                                                                            (()=>{
                                                                                                              const strength=trainerStrengthModule.prepare(rom,transition,reserved);
                                                                                                              if(!strength||!compiled.has(strength.entry))return;
                                                                                                              const strengthSites=new Map(strength.readers.map(r=>[r.site,r])),strengthLoads=[],strengthSeen=new Set();
                                                                                                              for(const b of blocks){
                                                                                                                if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                                for(let n=0;n+1<b.lines.length;n++){
                                                                                                                  const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]),p=m&&parseInt(m[1],16),r=strengthSites.get(p);
                                                                                                                  if(!r)continue;
                                                                                                                  const old=translateThumb(r.op,p,null);
                                                                                                                  if(!old||b.lines[n+1]!=="  "+old)return;
                                                                                                                  strengthLoads.push({b,n:n+1,r,old});strengthSeen.add(p);
                                                                                                                }
                                                                                                              }
                                                                                                              const strengthCode=trainerStrengthModule.source(strength,"active(g)");
                                                                                                              if(!strengthCode||strengthSeen.size!==strengthSites.size)return;
                                                                                                              trainerTransitionRowSource=trainerTransitionRowSource.slice(0,-2)+strengthCode+"\n}\n";
                                                                                                              for(const {b,n,r,old} of strengthLoads){
                                                                                                                b.lines[n]=`  {int aggregate=NativeTrainerTransitionRow.trainerStrength(g,R[${r.src}]+${r.plus},0x${r.site.toString(16)});if(aggregate!=-1)R[${r.reg}]=aggregate;else{ ${old} }}`;
                                                                                                              }
                                                                                                            })();
                                                                                                            const lut=trainerTransitionLutModule.prepare(rom,transition,reserved);
                                                                                                            if(!lut)return;
                                                                                                            const lutRaw=translateThumb(0x7808,lut.site,null),lutSource=trainerTransitionLutModule.source(lut,"active(g)"),
                                                                                                              lutHooks=[],tag=`  /* 0x${lut.site.toString(16)}:`;
                                                                                                            if(!lutRaw||!lutSource)return;
                                                                                                            for(const b of blocks){
                                                                                                              if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                              for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(tag)){
                                                                                                                if(b.lines[n+1]!=="  "+lutRaw)return;
                                                                                                                lutHooks.push({b,n:n+1});
                                                                                                              }
                                                                                                            }
                                                                                                            if(!lutHooks.length)return;
                                                                                                            trainerTransitionRowSource=trainerTransitionRowSource.slice(0,-2)+lutSource+"\n}\n";
                                                                                                            lutHooks.forEach(({b,n})=>{b.lines[n]=
                                                                                                              `  {int type=NativeTrainerTransitionRow.trainerTransitionType(g);if(type!=-1)R[0]=type;else{ ${lutRaw} }}`;});
                                                                                                            const bgm=trainerBattleMusicModule.prepare(rom,transition);
                                                                                                            if(!bgm)return;
                                                                                                            const bgmRaw=translateThumb(0x7840,bgm.site,null),bgmCode=trainerBattleMusicModule.source(bgm,"active(g)"),
                                                                                                              bgmHooks=[],marker=`  /* 0x${bgm.site.toString(16)}:`;
                                                                                                            if(!bgmRaw||!bgmCode)return;
                                                                                                            for(const b of blocks){
                                                                                                              if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                              for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(marker)){
                                                                                                                if(b.lines[n+1]!=="  "+bgmRaw)return;
                                                                                                                bgmHooks.push({b,n:n+1});
                                                                                                              }
                                                                                                            }
                                                                                                            if(!bgmHooks.length)return;
                                                                                                            trainerTransitionRowSource=trainerTransitionRowSource.slice(0,-2)+bgmCode+"\n}\n";
                                                                                                            bgmHooks.forEach(({b,n})=>{b.lines[n]=
                                                                                                              `  {int songClass=NativeTrainerTransitionRow.battleMusicClass(g);if(songClass!=-1)R[0]=songClass;else{ ${bgmRaw} }}`;});
                                                                                                            const phases=trainerTransitionPhaseModule.prepare(rom,lut,reserved);
                                                                                                            if(!phases||![phases.parent,phases.child,...phases.targets].every(t=>compiled.has(t)))return;
                                                                                                            const phaseRaw=translateThumb(0x6801,phases.site,null),phaseCode=trainerTransitionPhaseModule.source(phases,"active(g)");
                                                                                                            if(!phaseRaw||!phaseCode)return;
                                                                                                            const phaseRead=effectCallbacks?.sites.get(phases.site),phaseExisting=phaseRead?.base===phases.table&&
                                                                                                              phaseRead.reg===1&&phaseRead.address===0&&phaseRead.bankReg===undefined&&!phaseRead.byte&&
                                                                                                              phaseRead.half===undefined&&!(phaseRead.delta??0)&&phaseRead.writeback===undefined&&!phaseRead.provedPhase?
                                                                                                                `R[1]=NativeThumbCallbacks.effect(g,R[0],${phases.table});`:null;
                                                                                                            const phaseTag=`  /* 0x${phases.site.toString(16)}:`,phaseHooks=[];
                                                                                                            for(const b of blocks){
                                                                                                              if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                              for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(phaseTag)){
                                                                                                                const old=b.lines[n+1];
                                                                                                                if(old!=="  "+phaseRaw&&(!phaseExisting||old!=="  "+phaseExisting))return;
                                                                                                                phaseHooks.push({b,n:n+1,old:old.trim()});
                                                                                                              }
                                                                                                            }
                                                                                                            if(!phaseHooks.length)return;
                                                                                                            trainerTransitionRowSource=trainerTransitionRowSource.slice(0,-2)+phaseCode+"\n}\n";
                                                                                                            phaseHooks.forEach(({b,n,old})=>{b.lines[n]=
                                                                                                              `  {int target=NativeTrainerTransitionRow.nativePhaseDestination(g,R[0]);if(target!=-1)R[1]=target;else{ ${old} }}`;});
                                                                                                            (()=>{
                                                                                                              const primary=trainerTransitionPrimaryTypeModule.prepare(rom,phases,reserved);
                                                                                                              if(!primary||!compiled.has(primary.target))return;
                                                                                                              const sites=new Set(primary.readers.map(r=>r.site)),loads=[],seen=new Set();
                                                                                                              for(const b of blocks){
                                                                                                                if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                                for(let n=0;n+1<b.lines.length;n++){
                                                                                                                  const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]),at=m&&parseInt(m[1],16);
                                                                                                                  if(!sites.has(at))continue;
                                                                                                                  const old=translateThumb(0x6800,at,null);
                                                                                                                  if(!old||b.lines[n+1]!=="  "+old)return;
                                                                                                                  loads.push({b,n:n+1,at,old});seen.add(at);
                                                                                                                }
                                                                                                              }
                                                                                                              const body=trainerTransitionPrimaryTypeModule.source(primary,"active(g)");
                                                                                                              if(!body||seen.size!==sites.size)return;
                                                                                                              trainerTransitionRowSource=trainerTransitionRowSource.slice(0,-2)+body+"\n}\n";
                                                                                                              for(const {b,n,at,old} of loads)b.lines[n]=
                                                                                                                `  {int typeFn=NativeTrainerTransitionRow.nativePrimaryTransitionType(g,R[0],0x${at.toString(16)});if(typeFn!=-1)R[0]=typeFn;else{ ${old} }}`;
                                                                                                              const ramp=trainerTransitionPrimaryRampModule.prepare(rom,primary,reserved);
                                                                                                              if(!ramp||![ramp.callback,...ramp.targets].every(t=>compiled.has(t)))return;
                                                                                                              const rampRaw=translateThumb(0x6801,ramp.site,null),rampCode=trainerTransitionPrimaryRampModule.source(ramp,"active(g)"),
                                                                                                                rampLoads=[],rampTag=`  /* 0x${ramp.site.toString(16)}:`;
                                                                                                              if(!rampRaw||!rampCode)return;
                                                                                                              for(const b of blocks){
                                                                                                                if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                                for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(rampTag)){
                                                                                                                  if(b.lines[n+1]!=="  "+rampRaw)return;
                                                                                                                  rampLoads.push({b,n:n+1});
                                                                                                                }
                                                                                                              }
                                                                                                              if(!rampLoads.length)return;
                                                                                                              trainerTransitionRowSource=trainerTransitionRowSource.slice(0,-2)+rampCode+"\n}\n";
                                                                                                              rampLoads.forEach(({b,n})=>{b.lines[n]=
                                                                                                                `  {int rampFn=NativeTrainerTransitionRow.nativePrimaryRampPhase(g,R[0]);if(rampFn!=-1)R[1]=rampFn;else{ ${rampRaw} }}`;});
                                                                                                            })();
                                                                                                            const effect=trainerTransitionEffectModule.prepare(rom,phases,reserved);
                                                                                                            if(!effect)return;
                                                                                                            const admitted=effect.rows.filter(r=>compiled.has(r.tag));
                                                                                                            if(!admitted.length)return;
                                                                                                            const effects={...effect,rows:admitted};
                                                                                                            const installEffect=(sites,code)=>{
                                                                                                              if(!code)return false;
                                                                                                              const hooks=[],seen=new Set();
                                                                                                              for(const b of blocks){
                                                                                                                if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                                for(let n=0;n+1<b.lines.length;n++){
                                                                                                                  const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]),a=m&&parseInt(m[1],16),r=sites.get(a);
                                                                                                                  if(!r)continue;
                                                                                                                  const old=translateThumb(r.op,a,null);
                                                                                                                  if(!old||b.lines[n+1]!=="  "+old)return false;
                                                                                                                  hooks.push({b,n:n+1,r,old});seen.add(a);
                                                                                                                }
                                                                                                              }
                                                                                                              if(seen.size!==sites.size)return false;
                                                                                                              trainerTransitionRowSource=trainerTransitionRowSource.slice(0,-2)+code+"\n}\n";
                                                                                                              for(const {b,n,r,old} of hooks)b.lines[n]=
                                                                                                                `  {int chosen=NativeTrainerTransitionRow.${r.call};if(chosen!=${r.miss??-1})R[${r.rd}]=chosen;else{ ${old} }}`;
                                                                                                              return true;
                                                                                                            };
                                                                                                            if(!installEffect(new Map(effects.sites.map(site=>[site,{op:0x6800,rd:0,
                                                                                                              call:`nativeTransitionEffect(g,R[0],0x${site.toString(16)})`}])),
                                                                                                              trainerTransitionEffectModule.source(effects,"active(g)")))return;
                                                                                                            const window=trainerWindowEffectModule.prepare(rom,effects,reserved);
                                                                                                            if(!window||!window.states.every(t=>compiled.has(t)))return;
                                                                                                            const miss="NativeTrainerTransitionRow.WINDOW_MISS",
                                                                                                              windowSites=new Map([[window.site,{op:0x6801,rd:1,call:"windowPhase(g)",miss}],
                                                                                                                [window.delaySite,{op:0x8800,rd:0,call:"windowDelay(g)",miss}]]);
                                                                                                            for(const r of window.geometrySites)windowSites.set(r.site,{...r,miss,
                                                                                                              call:`windowGeometry(g,0x${r.site.toString(16)},R[${r.rn}]${r.rm<0?"":`+R[${r.rm}]`})`});
                                                                                                            installEffect(windowSites,trainerWindowEffectModule.source(window,"active(g)"));
                                                                                                            const spriteCopy=battleSpriteTemplateModule.prepare(rom,phases,windowTemplates);
                                                                                                            if(!spriteCopy)return;
                                                                                                            const copyBody=battleSpriteTemplateModule.source(spriteCopy),sitesToCopy=new Map(spriteCopy.sites.map((site,i)=>[site,i===1])),
                                                                                                              copyHooks=[],copySeen=new Set();
                                                                                                            if(!copyBody)return;
                                                                                                            for(const b of blocks){
                                                                                                              if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                              for(let n=0;n+1<b.lines.length;n++){
                                                                                                                const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]),address=m&&parseInt(m[1],16);
                                                                                                                if(!sitesToCopy.has(address))continue;
                                                                                                                const old=translateThumb(0xc8a4,address,null);
                                                                                                                if(!old||b.lines[n+1]!=="  "+old)return;
                                                                                                                copyHooks.push({b,n:n+1,old,second:sitesToCopy.get(address)});copySeen.add(address);
                                                                                                              }
                                                                                                            }
                                                                                                            if(copySeen.size!==2)return;
                                                                                                            trainerTransitionRowSource=trainerTransitionRowSource.slice(0,-2)+copyBody+"\n}\n";
                                                                                                            copyHooks.forEach(({b,n,old,second})=>{b.lines[n]=
                                                                                                              `  if(!NativeTrainerTransitionRow.battleSpriteTemplate(g,${second})){ ${old} }`;});

                                                                                                            const scroll=battleScanlineDescriptorModule.prepare(rom,spriteCopy,reserved);
                                                                                                            if(!scroll)return;
                                                                                                            const scrollCode=battleScanlineDescriptorModule.source(scroll),scrollOps=[0x6820,0x6861,0x68a2],
                                                                                                              scrollReads=new Map(scroll.sites.map((site,i)=>[site,i])),scrollHooks=[],scrollSeen=new Set();
                                                                                                            if(!scrollCode)return;
                                                                                                            for(const b of blocks){
                                                                                                              if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                              for(let n=0;n+1<b.lines.length;n++){
                                                                                                                const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]),address=m&&parseInt(m[1],16),
                                                                                                                  i=scrollReads.get(address);
                                                                                                                if(i===undefined)continue;
                                                                                                                const old=translateThumb(scrollOps[i],address,null);
                                                                                                                if(!old||b.lines[n+1]!=="  "+old)return;
                                                                                                                scrollHooks.push({b,n:n+1,old,i});scrollSeen.add(address);
                                                                                                              }
                                                                                                            }
                                                                                                            if(scrollSeen.size!==3)return;
                                                                                                            trainerTransitionRowSource=trainerTransitionRowSource.slice(0,-2)+scrollCode+"\n}\n";
                                                                                                            scrollHooks.forEach(({b,n,old,i})=>{b.lines[n]=
                                                                                                              `  {long value=NativeTrainerTransitionRow.battleScanlineDescriptor(g,${i});if(value>=0)R[${i}]=(int)value;else{ ${old} }}`;});
                                                                                                            const layout=battleWindowLayoutModule.prepare(rom,scroll,windowLayout,reserved);
                                                                                                            if(!layout)return;
                                                                                                            const winCode=battleWindowLayoutModule.source(layout),winSites=new Map(layout.sites.map(r=>[r.site,r])),
                                                                                                              winHooks=[],winSeen=new Set();
                                                                                                            if(!winCode)return;
                                                                                                            for(const b of blocks){
                                                                                                              if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                              for(let n=0;n+1<b.lines.length;n++){
                                                                                                                const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]),address=m&&parseInt(m[1],16),
                                                                                                                  r=winSites.get(address);
                                                                                                                if(!r)continue;
                                                                                                                const old=`R[${r.rd}]=NativeWindowLayout.read${layout.plan}(g,R[${r.rn}],${r.field},${r.width});`;
                                                                                                                if(windowLayout.sites.get(address)!==old||b.lines[n+1]!=="  "+old)return;
                                                                                                                winHooks.push({b,n:n+1,old,r});winSeen.add(address);
                                                                                                              }
                                                                                                            }
                                                                                                            if(winSeen.size!==layout.sites.length)return;
                                                                                                            trainerTransitionRowSource=trainerTransitionRowSource.slice(0,-2)+winCode+"\n}\n";
                                                                                                            winHooks.forEach(({b,n,old,r})=>{b.lines[n]=
                                                                                                              `  {long field=NativeTrainerTransitionRow.battleWindowField(g,R[${r.rn}],${r.field},${r.width},${r.rn===5});if(field!=-1L)R[${r.rd}]=(int)field;else{ ${old} }}`;});
                                                                                                            const art=battleTextboxModule.prepare(rom,{scan:scroll,windows:layout},reserved);
                                                                                                            if(!art)return;
                                                                                                            const artSites=battleTextboxModule.sites(art),artLoads=[],artSeen=new Set();
                                                                                                            for(const b of blocks){
                                                                                                              if(!(b.key&1)||b.aliasOf!==undefined)continue;
                                                                                                              for(let n=0;n+1<b.lines.length;n++){
                                                                                                                const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]),at=m&&parseInt(m[1],16),fn=artSites.get(at);
                                                                                                                if(!fn)continue;
                                                                                                                const old=b.lines[n+1];
                                                                                                                if(!/NativeBiosVisual\.veneer[0-9]+\(g\);/.test(old))return;
                                                                                                                artLoads.push({b,n:n+1,fn,old:old.trim()});artSeen.add(at);
                                                                                                              }
                                                                                                            }
                                                                                                            if(artSeen.size!==2)return;
                                                                                                            // The full loader has the witnessed native caller. Do not
                                                                                                            // nominate (or admit reads from) the unproved staged entry.
                                                                                                            battleTextboxSource=battleTextboxModule.source({...art,
                                                                                                              video:{...art.video,caller:[art.video.caller[0],art.video.caller[0]]},
                                                                                                              palette:{...art.palette,caller:[art.palette.caller[0],art.palette.caller[0]]}});
                                                                                                            artLoads.forEach(({b,n,fn,old})=>{b.lines[n]=`  if(!${fn}){ ${old} }`;});
                                                                                                          };

                                                                                                        }
                                                                                                      }
                                                                                                    }
                                                                                                  }
                                                                                                }
                                                                                              }
                                                                                            }
                                                                                          }
                                                                                        }
                                                                                      }
                                                                                    }
                                                                                  }
                                                                                }
                                                                              }
                                                                            }
                                                                          }
                                                                        }
                                                                      }
                                                                    }
                                                                  }
                                                                }
                                                              }
                                                            }
                                                          }
                                                        }
                                                      }
                                                    }
                                                  }
                                                }
                                              }
                                            }
                                          }
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
              const address="0x"+site.toString(16);
              keep.forEach(p=>{p.b.lines[p.j]=`  {int post=NativeScriptStarterAcquisition.read(g,R[1],${address});if(post!=0)R[0]=post;else{ ${approved.trim()} }}`;});
              starterAcquisitionRows.push(...tail.readers.map(d=>({...d,owner})));
              const {r,i}=selected[0];
              groups[i].admitted=[...groups[i].admitted,{...r,scriptOwner:owner}];
            }
          }
        }
        sceneWalkClaims.forEach(m=>animationFence.protect(m.start,m.end-m.start));
      }
    }
    if(worldLayout?.hasTileTransitionAssetCandidates){
      const staged=worldLayout.finalizeTileTransitionAssets(animationFence.intersects);
      animationFenceModule.installFastSetGuards(blocks,staged.sites,
        site=>site>=ROM_BASE&&site-ROM_BASE+2<=rom.length&&romU16(site-ROM_BASE)===0xdf0c,
        site=>translateThumb(0xdf0c,site,null));
    }
    if(actorWaitArms.length){
      const staged=actorWaitModule.prepare(rom,actorWaitArms,animationFence.intersects);
      animationFenceModule.replaceOriginalThumbSites(blocks,staged.sites,
        site=>site>=ROM_BASE&&site-ROM_BASE+2<=rom.length&&romU16(site-ROM_BASE)===0x5e09?
          translateThumb(0x5e09,site,null):null,
        guarded=>guarded);
    }
    // These immutable durations can have an independently proved actor
    // reader in another phase family. Preserve its original fence decision
    // and publication before fencing any new readers of the same values.
    for(const source of new Set(phaseDelayRows.map(p=>p.source))){
      const witnesses=phaseDelayRows.filter(p=>p.source===source);
      if(witnesses.length!==2||animationFence.intersects(source,8))continue;
      const rows=new Map(witnesses.map(p=>[p.site,phaseDelayModule.emit(p)]));
      if(rows.size!==2||[...rows.values()].some(x=>!x))continue;
      const installed=animationFenceModule.replaceOriginalThumbSites(blocks,rows,
        at=>romU16(at-ROM_BASE)===0x5e09?translateThumb(0x5e09,at,null):null,guard=>guard);
      if(installed)animationFence.protect(source,8);
    }
  }
  if(trainerChildInstall)trainerChildInstall();
  let questNameOutput=null,questMetadataOutput=null,recapMessageBackdrop=null,continueMapRestore=null;const questExtraOutputs=[];
  if(noCartridge&&worldLayout){
    const restore=require("./continue-object-script-lanes"),
      plan=restore.prepare(rom,worldLayout,(a,n)=>animationFence?.intersects(a,n)??false);
    if(plan&&romU16(plan.site-ROM_BASE)===0x6910){
      const original=translateThumb(0x6910,plan.site,null),edits=[];
      let foreign=false;
      for(const b of blocks){
        if(!(b.key&1)||b.aliasOf!==undefined)continue;
        for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(`  /* 0x${plan.site.toString(16)}:`)){
          if(b.lines[n+1].trim()===original)edits.push({b,n:n+1});else foreign=true;
        }
      }
      if(!foreign&&edits.length){
        for(const {b,n} of edits)b.lines[n]=
          `  {long v=NativeContinueObjectScriptLanes.load(g);if(v>=0)R[0]=(int)v;else{ ${original} }}`;
        continueMapRestore=plan;
        questExtraOutputs.push({file:"NativeContinueObjectScriptLanes.java",
          body:"package com.gba2apk.game;\nfinal class NativeContinueObjectScriptLanes {\n"+restore.source(plan)+"\n}\n"});
      }
    }
  }
  if(noCartridge){
    const questModule=require("./quest-log-scratch-name"),
      compiled=new Set(blocks.filter(b=>b.aliasOf===undefined).map(b=>b.key));
    const candidates=[];
    for(const key of compiled){
      if(!(key&1))continue;
      const q=questModule.prepare(rom,key-1,(a,n)=>animationFence?.intersects(a,n)??false);
      if(q&&q.targets.every(t=>compiled.has(t)))candidates.push(q);
    }
    if(candidates.length===1){
      const q=candidates[0],old=translateThumb(0x7818,q.site,null),edits=[];
      let foreign=false;
      for(const b of blocks){
        if(!(b.key&1)||b.aliasOf!==undefined)continue;
        for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(`  /* 0x${q.site.toString(16)}:`)){
          const body=b.lines[n+1].trim();
          if(body===old||/^R\[0\]=NativeScriptStarterAcquisition\.name\(g,R\[3\],\d+\);$/.test(body))
            edits.push({b,n:n+1,body});
          else foreign=true;
        }
      }
      if(!foreign&&edits.length){
        for(const {b,n,body} of edits)b.lines[n]=
          `  {int v=NativeQuestLogScratchName.${q.name}(g,R[3]);if(v>=0)R[0]=v;else{ ${body} }}`;
        questNameOutput="package com.gba2apk.game;\nfinal class NativeQuestLogScratchName {\n"+
          questModule.source(q)+"\n}\n";
        const sceneModule=require("./quest-log-scene-table"),
          scene=sceneModule.prepare(rom,{entry:q.targets[0]&~1,name:q},(a,n)=>animationFence?.intersects(a,n)??false);
        if(scene&&scene.targets.every(t=>compiled.has(t))){
          const old=translateThumb(0x6800,scene.site,null),found=[];
          let foreign=false;
          for(const b of blocks){
            if(!(b.key&1)||b.aliasOf!==undefined)continue;
            for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(`  /* 0x${scene.site.toString(16)}:`)){
              const body=b.lines[n+1].trim();
              if(body===old)found.push({b,n:n+1,body});else foreign=true;
            }
          }
          if(!foreign&&found.length){
            for(const {b,n,body} of found)b.lines[n]=
              `  {int v=NativeQuestLogSceneTable.target(g);if(v>=0)R[0]=v;else{ ${body} }}`;
            questExtraOutputs.push({file:"NativeQuestLogSceneTable.java",
              body:"package com.gba2apk.game;\nfinal class NativeQuestLogSceneTable {\n"+sceneModule.source(scene)+"\n}\n"});
            const widthFence=(a,n)=>animationFence?.intersectsBytes(a,n)??false,
              priorDispatchFence=(a,n)=>animationFence?.intersects(a,n)??false,
              widthModule=require("./quest-log-event-width"),
              width=widthModule.prepare(rom,{entry:q.targets[0]&~1,name:q,dispatch:scene},widthFence,priorDispatchFence);
            if(width&&compiled.has(width.reader|1)&&romU16(width.site-ROM_BASE)===0x7800){
              const original=translateThumb(0x7800,width.site,null),reads=[];
              let foreignWidth=false;
              for(const b of blocks){
                if(!(b.key&1)||b.aliasOf!==undefined)continue;
                for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(`  /* 0x${width.site.toString(16)}:`)){
                  const body=b.lines[n+1].trim();
                  if(body===original)reads.push({b,n:n+1,body});else foreignWidth=true;
                }
              }
              if(!foreignWidth&&reads.length){
                for(const {b,n,body} of reads)b.lines[n]=
                  `  {int v=NativeQuestLogEventWidth.width(g);if(v>=0)R[0]=v;else{ ${body} }}`;
                questExtraOutputs.push({file:"NativeQuestLogEventWidth.java",
                  body:"package com.gba2apk.game;\nfinal class NativeQuestLogEventWidth {\n"+widthModule.source(width)+"\n}\n"});
                const actionModule=require("./quest-log-action-callback"),
                  action=actionModule.prepare(rom,{width},priorDispatchFence);
                if(action&&compiled.has(action.tag)&&compiled.has(action.step|1)&&compiled.has(action.tick|1)){
                  const at=new Map(action.sites.map((p,i)=>[p,i])),edits=[],seen=new Set();
                  let foreignAction=false;
                  for(const b of blocks){
                    if(!(b.key&1)||b.aliasOf!==undefined)continue;
                    for(let n=0;n+1<b.lines.length;n++){
                      const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]);
                      const p=m?parseInt(m[1],16):-1;
                      if(!at.has(p))continue;
                      const i=at.get(p),op=romU16(p-ROM_BASE),body=b.lines[n+1].trim();
                      if(op!==0x6801||body!==translateThumb(op,p,null)){foreignAction=true;continue;}
                      edits.push({b,n:n+1,body,i});seen.add(p);
                    }
                  }
                  if(!foreignAction&&seen.size===at.size){
                    for(const {b,n,body,i} of edits)b.lines[n]=
                      `  {int v=NativeQuestLogActionCallback.target(g,${i===1});if(v>=0)R[1]=v;else{ ${body} }}`;
                    const getter=actionModule.prepareGetter(rom,{width,action},widthFence);
                    let appliedGetter=null;
                    if(getter&&compiled.has(getter.getter|1)&&romU16(getter.site-ROM_BASE)===0x7800){
                      const raw=translateThumb(0x7800,getter.site,null),getters=[];
                      let foreignGetter=false;
                      for(const b of blocks){
                        if(!(b.key&1)||b.aliasOf!==undefined)continue;
                        for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(`  /* 0x${getter.site.toString(16)}:`)){
                          if(b.lines[n+1].trim()===raw)getters.push({b,n:n+1});else foreignGetter=true;
                        }
                      }
                      if(!foreignGetter&&getters.length){
                        for(const {b,n} of getters)b.lines[n]=
                          `  {int v=NativeQuestLogActionCallback.width(g);if(v>=0)R[0]=v;else{ ${raw} }}`;
                        appliedGetter=getter;
                      }
                    }
                    const text=appliedGetter?actionModule.prepareText(rom,{action,getter:appliedGetter,menuText},priorDispatchFence):null;
                    let appliedText=null;
                    if(text&&compiled.has(text.copy|1)&&romU16(text.site-ROM_BASE)===0x6809){
                      const raw=translateThumb(0x6809,text.site,null),textLoads=[];
                      let foreignText=false,realCopierRead=false;
                      for(const b of blocks){
                        if(!(b.key&1)||b.aliasOf!==undefined)continue;
                        for(let n=0;n+1<b.lines.length;n++){
                          const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]);
                          const p=m?parseInt(m[1],16):-1;
                          if(p===text.copySite&&b.lines[n+1].includes("R[2]=NativeMenuText.read(g,R[1]);"))realCopierRead=true;
                          if(p!==text.site)continue;
                          if(b.lines[n+1].trim()===raw)textLoads.push({b,n:n+1});else foreignText=true;
                        }
                      }
                      if(realCopierRead&&!foreignText&&textLoads.length){
                        for(const {b,n} of textLoads)b.lines[n]=
                          `  {int v=NativeQuestLogActionCallback.textPointer(g);if(v>=0)R[1]=v;else{ ${raw} }}`;
                        appliedText=text;
                      }
                    }
                    const render=appliedText?actionModule.prepareRender(rom,{action,getter:appliedGetter,text:appliedText},
                      priorDispatchFence,widthFence):null;
                    let appliedRender=null;
                    if(render&&compiled.has(render.expand|1)&&compiled.has(render.playerTag)){
                      const pidx=thumbCallbackSites.get(render.providerRead),provider=thumbCallbackPlans[pidx];
                      const words=new Map(render.sites.map((p,i)=>[p,{
                        i,rd:[0,1,1,2,0][i],raw:translateThumb(romU16(p-ROM_BASE),p,null),typed:menuText?.sites.get(p)}]));
                      const found=[],rendered=new Set();
                      let foreignRender=false,typedProvider=false;
                      for(const b of blocks){
                        if(!(b.key&1)||b.aliasOf!==undefined)continue;
                        for(let n=0;n+1<b.lines.length;n++){
                          const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]);
                          const p=m?parseInt(m[1],16):-1,body=b.lines[n+1].trim();
                          if(p===render.providerRead&&provider?.targets[1]===render.playerTag&&
                            body===`R[0]=NativeThumbCallbacks.flag${pidx}(g,R[0]);`)typedProvider=true;
                          const hit=words.get(p);
                          if(!hit)continue;
                          const nativeText=hit.i>=3&&(/^R\[[02]\]=NativeMenuText\.backgroundMessageAt[0-9]+\(g,R\[5\],0x[0-9a-f]+\);$/.test(body));
                          if(body!==hit.raw&&!(hit.i>=3&&(body===hit.typed||nativeText))){foreignRender=true;continue;}
                          found.push({b,n:n+1,body,...hit});rendered.add(p);
                        }
                      }
                      if(typedProvider&&!foreignRender&&rendered.size===words.size){
                        for(const {b,n,body,rd,i} of found){
                          const method=i<3?`renderField(g,${i})`:`renderGlyph(g,${i===4})`;
                          b.lines[n]=`  {int v=NativeQuestLogActionCallback.${method};if(v>=0)R[${rd}]=v;else{ ${body} }}`;
                        }
                        appliedRender=render;
                      }
                    }
                    const backdrop=appliedRender?actionModule.prepareBackdrop(rom,{action,render:appliedRender},priorDispatchFence):null;
                    let appliedBackdrop=null;
                    if(backdrop&&compiled.has(backdrop.site|1)&&romU16(backdrop.site-ROM_BASE)===0xdf0b){
                      const biosCopy=`gba_swi(11, ${backdrop.site});`,copies=[];
                      let foreignBackdrop=false;
                      for(const b of blocks){
                        if(!(b.key&1)||b.aliasOf!==undefined)continue;
                        for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(`  /* 0x${backdrop.site.toString(16)}:`)){
                          const body=b.lines[n+1].trim();
                          if(body.includes(biosCopy))copies.push({b,n:n+1,body});else foreignBackdrop=true;
                        }
                      }
                      if(!foreignBackdrop&&copies.length){
                        for(const {b,n,body} of copies)b.lines[n]=`  if(!NativeQuestLogActionCallback.backdrop(g)){ ${body} }`;
                        appliedBackdrop=backdrop;
                        recapMessageBackdrop={action,render:appliedRender,backdrop};
                      }
                    }
                    questExtraOutputs.push({file:"NativeQuestLogActionCallback.java",
                      body:"package com.gba2apk.game;\nfinal class NativeQuestLogActionCallback {\n"+actionModule.source(action,appliedGetter,appliedText,appliedRender,appliedBackdrop)+"\n}\n"});
                  }
                }
              }
            }
          }
        }
        if(questExtraOutputs.some(out=>out.file==="NativeQuestLogSceneTable.java")){
          const sceneModule=require("./quest-log-scene-table"),
            priorFence=(a,n)=>animationFence?.intersects(a,n)??false,
            windowFence=(a,n,allow)=>animationFence?.intersectsBytes(a,n,true,allow)??false,
            entry=q.targets[0]&~1,dispatch=sceneModule.prepare(rom,{entry,name:q},priorFence),
            recapWindowsModule=require("./quest-log-windows"),
            recapWindows=recapWindowsModule.prepare(rom,{entry,name:q,dispatch,
              genericPlans:windowLayout?.plans??[]},windowFence,priorFence);
          if(recapWindows&&compiled.has(recapWindows.setup|1)&&compiled.has(recapWindows.adder|1)){
            const sites=new Map(recapWindows.sites.map((r,i)=>[r.site,{r,i,
              raw:translateThumb(romU16(r.site-ROM_BASE),r.site,null),
              typed:r.owner==="add"?windowLayout?.sites.get(r.site):null}]));
            const edits=[],matched=new Set();
            let foreign=false;
            for(const b of blocks){
              if(!(b.key&1)||b.aliasOf!==undefined)continue;
              for(let n=0;n+1<b.lines.length;n++){
                const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]);
                const hit=m&&sites.get(parseInt(m[1],16));
                if(!hit)continue;
                const body=b.lines[n+1].trim();
                if(body!==hit.raw&&body!==hit.typed){foreign=true;continue;}
                edits.push({b,n:n+1,body,...hit});matched.add(hit.r.site);
              }
            }
            if(!foreign&&matched.size===sites.size){
              for(const {b,n,body,r,i} of edits)b.lines[n]=
                `  {int v=NativeQuestLogWindows.read(g,${i});if(v!=-1)R[${r.rd}]=v;else{ ${body} }}`;
              const restored=continueMapRestore?recapWindowsModule.prepareRestore(rom,
                {windows:recapWindows,restore:continueMapRestore,name:q,dispatch}):null;
              const restoreOwner=restored&&compiled.has(restored.callback)?restored:null;
              questExtraOutputs.push({file:"NativeQuestLogWindows.java",
                body:"package com.gba2apk.game;\nfinal class NativeQuestLogWindows {\n"+recapWindowsModule.source(recapWindows,restoreOwner)+"\n}\n"});
              const styleModule=require("./quest-log-text-style"),
                style=styleModule.prepare(rom,{windows:recapWindows,colors:menuText?.colors},windowFence);
              if(style&&compiled.has(style.target|1)){
                const reads=new Map(style.sites.map(r=>[r.site,{r,
                  raw:translateThumb(romU16(r.site-ROM_BASE),r.site,null),
                  typed:`R[${r.rd}]=NativeMenuText.color(g,R[6],${r.lane});`}]));
                const styleEdits=[],seen=new Set();
                let foreignStyle=false;
                for(const b of blocks){
                  if(!(b.key&1)||b.aliasOf!==undefined)continue;
                  for(let n=0;n+1<b.lines.length;n++){
                    const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]);
                    const hit=m&&reads.get(parseInt(m[1],16));
                    if(!hit)continue;
                    const body=b.lines[n+1].trim();
                    if(body!==hit.raw&&body!==hit.typed){foreignStyle=true;continue;}
                    styleEdits.push({b,n:n+1,body,r:hit.r});seen.add(hit.r.site);
                  }
                }
                if(!foreignStyle&&seen.size===reads.size){
                  const later=recapMessageBackdrop?
                    styleModule.prepareLater(rom,{initial:style,...recapMessageBackdrop},windowFence):null;
                  let laterApplied=null;
                  if(later&&romU16(later.site-ROM_BASE)===0x780b){
                    const raw=translateThumb(0x780b,later.site,null),indexReads=[];
                    let foreignIndex=false;
                    for(const b of blocks){
                      if(!(b.key&1)||b.aliasOf!==undefined)continue;
                      for(let n=0;n+1<b.lines.length;n++)if(b.lines[n].startsWith(`  /* 0x${later.site.toString(16)}:`)){
                        if(b.lines[n+1].trim()===raw)indexReads.push({b,n:n+1});else foreignIndex=true;
                      }
                    }
                    if(!foreignIndex&&indexReads.length){
                      for(const {b,n} of indexReads)b.lines[n]=
                        `  {int v=NativeQuestLogTextStyle.laterIndex(g);if(v>=0)R[3]=v;else{ ${raw} }}`;
                      laterApplied=later;
                    }
                  }
                  for(const {b,n,body,r} of styleEdits){
                    const laterRead=laterApplied?`if(v<0)v=NativeQuestLogTextStyle.laterStyle(g,${r.lane});`:"";
                    b.lines[n]=`  {int v=NativeQuestLogTextStyle.read(g,${r.lane});${laterRead}if(v>=0)R[${r.rd}]=v;else{ ${body} }}`;
                  }
                  questExtraOutputs.push({file:"NativeQuestLogTextStyle.java",
                    body:"package com.gba2apk.game;\nfinal class NativeQuestLogTextStyle {\n"+styleModule.source(style,laterApplied,!!restoreOwner)+"\n}\n"});
                }
              }
            }
          }
        }
        const metadataModule=require("./quest-log-scratch-metadata"),
          strict=(a,n)=>animationFence?.intersects(a,n)??false,
          metadataFence=(a,n)=>{
            if(!strict(a,n))return false;
            // Reuse an exact stock scalar already bound by an earlier
            // independent native reader; the recap adds only its own caller.
            if(n===1&&[...starterLanguageCopies,starterOriginPlan].some(p=>
                p?.source===a&&p.value===rom.readUInt8(a-ROM_BASE)))return false;
            return true;
          },meta=metadataModule.prepare(rom,{entry:q.targets[0]&~1,name:q},metadataFence);
        if(meta){
          const rows=new Map(meta.sites.map((r,i)=>[r.site,{r,i,raw:translateThumb(romU16(r.site-ROM_BASE),r.site,null)}])),
            fields=[],matched=new Set();
          let foreign=false;
          for(const b of blocks){
            if(!(b.key&1)||b.aliasOf!==undefined)continue;
            for(let n=0;n+1<b.lines.length;n++){
              const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]);
              const v=m&&rows.get(parseInt(m[1],16));
              if(!v)continue;
              const body=b.lines[n+1].trim(),prefix=`R[${v.r.reg}]=`,rhs=body.slice(prefix.length),
                known=/^Native(?:ScriptStarterAcquisition\.language|StarterExperience\.read|StarterSpeciesGrowth\.read\d+|StarterSpeciesTail\.read\d+|StarterOriginVersion\.read)\(g[,R0-9 .+\[\]xXa-f-]+\);$/.test(rhs);
              if(body===v.raw||body.startsWith(prefix)&&(known||v.r.role==="origin"&&rhs==="NativeStarterOriginVersion.read(g);")){
                fields.push({b,n:n+1,body,...v});matched.add(v.r.site);
              }else foreign=true;
            }
          }
          if(!foreign&&matched.size===rows.size){
            for(const {b,n,body,r,i} of fields)b.lines[n]=
              `  {int v=NativeQuestLogScratchMetadata.read(g,${i});if(v>=0)R[${r.reg}]=v;else{ ${body} }}`;
            questMetadataOutput="package com.gba2apk.game;\nfinal class NativeQuestLogScratchMetadata {\n"+
              metadataModule.source(meta)+"\n}\n";
            const install=(name,file,code,sites,oldCall,newCall)=>{
              if(!code||!sites?.length)return;
              const bySite=new Map(sites.map((r,i)=>[r.site,{r,i,raw:translateThumb(romU16(r.site-ROM_BASE),r.site,null)}]));
              const edits=[],found=new Set();let foreign=false;
              for(const b of blocks){
                if(!(b.key&1)||b.aliasOf!==undefined)continue;
                for(let n=0;n+1<b.lines.length;n++){
                  const m=/^  \/\* 0x([0-9a-f]+):/.exec(b.lines[n]),row=m&&bySite.get(parseInt(m[1],16));
                  if(!row)continue;
                  const body=b.lines[n+1].trim(),prefix=`R[${row.r.reg}]=`;
                  if(body===row.raw||body.startsWith(prefix)&&oldCall(row.r,body.slice(prefix.length))){
                    edits.push({b,n:n+1,body,...row});found.add(row.r.site);
                  }else foreign=true;
                }
              }
              if(foreign||found.size!==bySite.size)return;
              for(const {b,n,body,r,i} of edits)b.lines[n]=
                `  {int v=${newCall(r,i)};if(v>=0)R[${r.reg}]=v;else{ ${body} }}`;
              questExtraOutputs.push({file,body:"package com.gba2apk.game;\nfinal class "+name+" {\n"+code+"\n}\n"});
            };
            const resolved={entry:q.targets[0]&~1,name:q,meta},movesModule=require("./quest-log-scratch-level-moves"),
              moves=movesModule.prepare(rom,resolved,strict,metadataFence);
            if(moves)install("NativeQuestLogScratchLevelMoves","NativeQuestLogScratchLevelMoves.java",movesModule.source(moves),moves.sites,
              (r,x)=>r.kind==="pp"?x==="NativeStarterInitialMoves.pp(g);":
                ["word","half"].includes(r.kind)?x===`NativeStarterInitialMoves.${r.kind}(g,${r.phase});`:
                new RegExp(`^NativeStarterLevelReader\\.${r.kind==="growth"?"growth":"xp"}\\(g,\\d+,${r.phase}\\);$`).test(x),
              (_,i)=>`NativeQuestLogScratchLevelMoves.read(g,${i})`);
            const statsModule=require("./quest-log-scratch-stats"),stats=statsModule.prepare(rom,resolved,(a,n)=>{
              if(!strict(a,n))return false;
              return !(n===125&&starterStatsPlan?.natureBase===a&&starterStatsPlan.natures?.length===25&&
                starterStatsPlan.natures.every((r,i)=>r.length===5&&r.every((v,j)=>rom.readUInt8(a-ROM_BASE+5*i+j)===v)));
            },metadataFence);
            if(stats)install("NativeQuestLogScratchStats","NativeQuestLogScratchStats.java",statsModule.source(stats),statsModule.sites(stats),
              (r,x)=>x===r.call.replace("NativeQuestLogScratchStats","NativeStarterStats")+";",r=>r.call);
          }
        }
      }
    }
  }
  const quietModule=headlessQuiet?require("./queued-tile-checkpoint-metadata"):null,
    quietCounts=quietModule?.compiledAddresses(queuedTileAnimation,blocks);
  if(rootedRomArmIrq){
    const {start,end}=rootedRomArmIrq;
    const present=blocks.some(b=>b.key===start&&b.aliasOf===undefined);
    let status=present?"already-emitted":"";
    if(!status&&blocks.length>=maxBlocks)status="budget";
    if(!status){
      // The raw scan may have guessed the odd BIOS word as a Thumb
      // pointer. Preserve that compatibility block as before, but do not
      // let it lend authority to the ARM leaf. Only isolate the pure raw
      // guess at this exact word when no decoded edge targets it. Other
      // entries, including guessed interiors, still trigger a refusal.
      const wrongModeKey=(start|1)>>>0;
      const rawGuess=(rootedRomArmIrq.raw&1)&&!branchTargets.has(wrongModeKey)?
        blocks.find(b=>b.key===wrongModeKey&&b.auditRoot==="pointer-scan"&&b.aliasOf===undefined&&
          b.lines.every(line=>{
            const m=/^\s*\/\* 0x([0-9a-f]+):/i.exec(line);
            if(!m)return true;
            const site=parseInt(m[1],16);
            return site>=start&&site+2<=end&&
              ((rom.readUInt16LE(site-ROM_BASE)&0xf800)!==0xf000||site+4<=end);
          })):null;
      const inventory=rawGuess?blocks.filter(b=>b!==rawGuess):blocks;
      const current=romArmIrqModule.discover(rom,entryTarget,inventory,irqLeafProtected);
      if(!current||Object.keys(rootedRomArmIrq).some(k=>current[k]!==rootedRomArmIrq[k])||
          visited.has(start)||discarded.has(start))status="late-conflict";
      for(let a=start+4;!status&&a<end;a+=4)if(branchTargets.has(a))status="late-conflict";
    }
    if(!status){
      const before=blocks.length,outgoing=[];
      buildBlockTop(start,false,outgoing,"proven-bios-arm-irq-vector");
      const leaf=blocks[before];
      if(blocks.length!==before+1||leaf.key!==start||leaf.continuation||leaf.succs.length||
          ninstrOf(leaf.lines)!==(end-start)/4){
        // The verifier only admits a closed leaf. Never publish a partial
        // block after a disagreement with the translator.
        blocks.length=before;
        status="decode-disagreement";
      }else status="added";
    }
    romArmIrqReservation={status,added:Number(status==="added"),target:start};
  }
  if(typedCountedBiosArg)
    typedCountedBiosRows=require("./thumb-counted-bios-source").lower(rom,blocks,typedCountedBiosBoot,biosVisualPlans,typedCountedBiosOwners,installedBanks);
  if(typedDescriptorBiosArg)typedDescriptorBiosReport=require("./thumb-rooted-descriptor-bios").lower(rom,blocks,entryTarget,biosVisualPlans,typedCountedBiosOwners,installedBanks);
  if(typedBackwardBiosArg)typedBackwardBiosReport=require("./thumb-backward-byte-copy").lower(rom,blocks,entryTarget,biosVisualPlans,typedCountedBiosOwners,installedBanks);
  if(typedArmDescriptorBiosArg)typedArmDescriptorBiosReport=require("./arm-rooted-descriptor-bios").lower(rom,blocks,entryTarget,biosVisualPlans,typedCountedBiosOwners,installedBanks);
  if(closedCrtPrepared?.evidence){
    closedCrtReport=closedCrtCli.stage(rom,blocks,closedCrtPrepared.evidence);
    if(closedCrtReport.status!=="lowered-one-closed-copy"){
      closedCrtCli.baseline({script:__filename,rom,limit:maxBlocks,profile,javaDir,auditPath,report:closedCrtReport});
      process.exit(0);
    }
  }
  const calledThumb=calledThumbPrepared?.fence?
    calledThumbStage.stagePrepared(rom,blocks,calledThumbPrepared):null;
  if(closedCalledThumb){
    const report=calledThumb??calledThumbPrepared??closedCalledThumb;
    console.error("[closed-thumb-called-crt] "+report.status+(report.reason?": "+report.reason:""));
    if(calledThumbPrepared?.fence&&calledThumb?.status!=="staged-called-crt-copy"){
      closedCalledThumbCli.baseline(__filename,rom,maxBlocks,javaDir);
      process.exit(0);
    }
  }
  if(calledThumb?.status==="staged-called-crt-copy")
    blocks.splice(0,blocks.length,...calledThumb.blocks);
  if(wramBase)rootedWram.captureStock(rom,blocks,javaDir);
  const wramPlan=wramTrial?rootedWram.trial(rom,blocks,javaDir,maxBlocks):null;
  const wramAdmitted=wramPlan?.status==="candidate-rooted-fragmented-java-plan";
  if(wramAdmitted)blocks.splice(0,blocks.length,...wramPlan.blocks);
  const rootedFastSetStage=rootedFastSetCli?.stage(rom,blocks);
  require("./java_backend")(javaDir, rom, entryTarget, blocks, noCartridge, cartFetchTiming,
    !!(stackFlashLoops&&stackFlashLoops.kinds.size),stringResources,scopedStrings.copies,cpuCheckpoints,irqScalarBoundaries,irqTimerMmioBoundaries,experimentalLeaf,mixedTimerPrefix,wramAdmitted,workramBeatAccounting,strictHighCpuReads,observeHalfwordBoundaries,observeHalfwordBusTiming,observeThumbBranchRefill,observeArmBranchRefill,observeArmCallRefill,sram32,observeBackwardBranchRefill);
  if(wramAdmitted)rootedWram.emitRegistration(javaDir,wramPlan);
  if(quietModule){
    const programFile=path.join(javaDir,"Program.java");
    fs.writeFileSync(programFile,quietModule.emitProgramField(fs.readFileSync(programFile,"utf8"),quietCounts));
  }
  if(questNameOutput)fs.writeFileSync(path.join(javaDir,"NativeQuestLogScratchName.java"),questNameOutput,{flag:"wx"});
  if(questMetadataOutput)fs.writeFileSync(path.join(javaDir,"NativeQuestLogScratchMetadata.java"),questMetadataOutput,{flag:"wx"});
  for(const {file,body} of questExtraOutputs)fs.writeFileSync(path.join(javaDir,file),body,{flag:"wx"});
  if(maxmodEvents?.emit)maxmodEvents.emit(javaDir);
  maxmodDirectoryModule?.emit(javaDir,maxmodDirectory);
  maxmodInstrumentModule?.emit(javaDir,maxmodInstrument);
  maxmodSampleModule?.emit(javaDir,maxmodSample);
  maxmodPitchModule?.emit(javaDir,maxmodPitch);
  maxmodPcmModule?.emit(javaDir,rom,maxmodPcm);
  if(sliceTiles?.banks.length||atlasIndices?.banks.length){
    const out=["package com.gba2apk.game;","final class NativeSliceTiles {"];
    function emitBanks(banks,method,prefix){
      banks.forEach((values,i)=>{
        const parts=[];
        for(let p=0;p<values.length;p+=512){
          const f=prefix+"bank"+i+"_"+parts.length,chunk=values.slice(p,p+512);
          parts.push(f+"()");
          out.push(`private static int[] ${f}(){return new int[]{${chunk.map(w=>"0x"+w.toString(16)).join(",")}};}`);
        }
        out.push(`private static final int[][] ${prefix}${i}={${parts.join(",")}};`,
          `static int ${method}${i}(int offset){return ${prefix}${i}[offset>>>9][offset&511];}`);
      });
    }
    emitBanks(sliceTiles?.banks??[],"word","W");
    emitBanks(atlasIndices?.banks??[],"index","I");
    fs.writeFileSync(path.join(javaDir,"NativeSliceTiles.java"),out.concat("}").join("\n")+"\n");
  }
  if(stackFlashLoops&&stackFlashLoops.kinds.size)stackFlashLoopsModule.emit(javaDir,stackFlashLoops.kinds);
  if(pcm)pcmModule.emit(javaDir,rom,pcm.records);
  if(ramMixerPcm?.groups.length)ramMixerPcmModule.emit(javaDir,rom,ramMixerPcm.groups);
  if(vramUploads&&(vramUploads.dispatches.length||vramUploads.gridPlans.length||vramUploads.edgePlans.length||vramUploads.pointerPlans.length||vramUploads.pagePlans.length||vramUploads.neighborPlans.length))
    vramUploadModule.emit(javaDir,vramUploads.dispatches,vramUploads.gridPlans,vramUploads.edgePlans,vramUploads.pointerPlans,vramUploads.pagePlans,vramUploads.neighborPlans);
  if(video)videoModule.emit(javaDir,rom,video.records);
  if(thumbGnuStartupGuard)thumbGnuStartupCopy.emitJava(javaDir,thumbGnuStartupPlans);
  if(mode3Bitmaps?.images.length)mode3Copy.emitJava(javaDir,mode3Bitmaps.images);
  if(typedCrt.length||initRanges.length||armStartupBanks.length)
    require("./crt-resource-audit").emitJava(javaDir,typedCrt,initRanges,armStartupBanks);
  if(recordPlans.length)recordModule.emit(javaDir,recordPlans);
  if(armNulText.length)monoGlyphModule.emitNulArm(javaDir,armNulText);
  if(monoGlyphPlans.length||monoPacked.length)monoGlyphModule.emit(javaDir,monoGlyphPlans,monoTextPlans,monoPacked);
  if(localArmPlans.length||boundedArmSwitches.some(p=>p.lowered))localArmModule.emit(javaDir,localArmPlans,boundedArmSwitches);
  if(worldLayout?.plans.length||worldLayout?.plans.tileTransitionAssets||worldLayout?.plans.tileTransitionAttrs)
    worldLayoutModule.emit(javaDir,worldLayout.plans);
  if(scriptRecords?.plans.length)scriptRecordsModule.emit(javaDir,scriptRecords.plans);
  if(scriptSpecialInstalled)specialVarsModule.emit(javaDir,scriptSpecialCells);
  if(scriptCallInstalled)specialCallModule.emit(javaDir,scriptCallCells);
  if(scriptMovementCells.length)scriptMovementRead.emit(javaDir,scriptMovementCells);
  if(scriptEffectCells.length)scriptMovementEffect.emit(javaDir,scriptEffectCells);
  if(thumbEnums&&(thumbEnums.memberships.size||thumbEnums.flagSets.size||thumbEnums.bitBanks.size||thumbEnums.recordBanks.size))
    thumbEnumModule.emit(javaDir,thumbEnums.memberships,thumbEnums.flagSets,thumbEnums.bitBanks,thumbEnums.recordBanks);
  if(localThumbPlans.length||localThumbHelpers.length)localThumbModule.emit(javaDir,localThumbPlans,localThumbHelpers);
  if(compactActions?.plans.length)compactActionModule.emit(javaDir,compactActions);
  if(biosVisualPlans.length||smallCopies?.plans.length)biosVisualModule.emit(javaDir,biosVisualPlans,biosVisualVeneers,smallCopies?.plans);
  rootedFastSetStage?.emit(javaDir);
  if(paletteCopy)require("./palette-copy-lowering").emit(javaDir,paletteCopy.copies);
  if(tileCopy)require("./tile-copy-lowering").emit(javaDir,tileCopy.records);
  if(startup)require("./startup-data-lowering").emit(javaDir,rom,startup);
  if(irqBoot&&irqBoot.records.length)require("./irq-bootstrap-lowering").emit(javaDir,irqBoot.records);
  if(compressedSprites&&(compressedSprites.plans.length||compressedSprites.raw.rawPlans.length))compressedSpritesModule.emit(javaDir,compressedSprites);
  if(heapLz&&heapLz.plans.length)heapLzModule.emit(javaDir,heapLz);
  if(portraitAssets?.plans.length)portraitAssetsModule.emit(javaDir,portraitAssets.plans);
  if(portraitOam?.plans.length)portraitOamModule.emit(javaDir,portraitOam.plans);
  if(portraitWeather?.plans.length)portraitWeatherModule.emit(javaDir,portraitWeather.plans);
  if(portraitCleanup?.plans.length)portraitCleanupModule.emit(javaDir,portraitCleanup.plans);
  if(starterGrowth?.plans.length)starterGrowthModule.emit(javaDir,starterGrowth.plans);
  if(starterMovePlan)starterMovesModule.emit(javaDir,starterMovePlan);
  if(starterExperiencePlan)starterExperienceModule.emit(javaDir,starterExperiencePlan);
  if(starterLevelPlan)starterLevelModule.emit(javaDir,starterLevelPlan);
  if(starterOriginPlan)starterOriginModule.emit(javaDir,starterOriginPlan);
  if(starterTailPlans.length)starterTailModule.emit(javaDir,starterTailPlans);
  if(starterDex?.plans.length)starterDexModule.emit(javaDir,starterDex.plans);
  if(starterStatsPlan)starterStatsModule.emit(javaDir,starterStatsPlan);
  if(starterBufferCopies.length)starterBufferModule.emit(javaDir,starterBufferCopies);
  if(starterFanfarePlan)starterFanfareModule.emit(javaDir,starterFanfarePlan);
  if(starterTrainerPlan)starterTrainerParserModule.emit(javaDir,starterTrainerPlan,starterTrainerScope);
  if(trainerChildSource)fs.writeFileSync(path.join(javaDir,"NativeTrainerChildMotion.java"),trainerChildSource,{flag:"wx"});
  if(trainerChildMusicSource)fs.writeFileSync(path.join(javaDir,"NativeTrainerChildMusic.java"),trainerChildMusicSource,{flag:"wx"});
  if(trainerChildQuestSource)fs.writeFileSync(path.join(javaDir,"NativeTrainerChildQuest.java"),trainerChildQuestSource,{flag:"wx"});
  if(trainerTransitionRowSource)fs.writeFileSync(path.join(javaDir,"NativeTrainerTransitionRow.java"),trainerTransitionRowSource,{flag:"wx"});
  if(battleTextboxSource)fs.writeFileSync(path.join(javaDir,"NativeBattleTextbox.java"),battleTextboxSource,{flag:"wx"});
  if(starterResultRows.length)starterResultsModule.emit(javaDir,starterResultRows,
    row=>`NativeScriptRecords.ownerMatches${row.plan}(g,${row.owner})`);
  if(starterRemoveRows.length)starterRemoveModule.emit(javaDir,starterRemoveRows,
    row=>row.owners.map(k=>`NativeScriptRecords.ownerMatches${row.plan}(g,${k})`).join("||"));
  if(starterAcquisitionRows.length)starterAcquisitionModule.emit(javaDir,starterAcquisitionRows,
    row=>`NativeScriptRecords.ownerMatches${row.owner.plan}(g,${row.owner.index})`,
    starterNameCopies.length?starterGiveModule.nameSource(starterNameCopies)+"\n"+starterGiveModule.languageSource(starterLanguageCopies):"");
  if(menuText&&menuText.sites.size)menuTextModule.emit(javaDir,menuText.exports,menuText.icons,menuText.glyphWidths,menuText.attributes,menuText.glyphTiles,menuText.colors,menuText.pages,menuText.cursorAtlases,menuText.fontMetrics,menuText.keyboards,glyphAdvances?.banks,glyphAdvances?.offsets,glyphAdvances?.atlasRows,menuText.backgroundMessageScopes);
  if(windowLayout&&(windowLayout.plans.length||windowDecor.plans.length||windowTemplates.plans.length||windowFonts.plans.length))windowModule.emit(javaDir,windowLayout.plans,windowDecor.plans,windowTemplates.plans,windowFonts.plans);
  if(windowBorder?.plans.length)windowBorderModule.emit(javaDir,windowBorder.plans);
  if(bgLayer&&(bgLayer.plans.length||bgTilemaps.maps.size))bgLayerModule.emit(javaDir,bgLayer.plans,bgTilemaps.maps);
  if(saveSections&&saveSections.plans.length)saveSectionModule.emit(javaDir,saveSections.plans);
  if(spriteAnimations&&spriteAnimations.sites.size)spriteAnimationsModule.emit(javaDir,spriteAnimations);
  if(spriteLayout&&(spriteLayout.plans.length||indexedSprites.rows.size||actorSprites.records.size||subsprites.groups.size||subsprites.cells.size))
    spriteLayoutModule.emit(javaDir,spriteLayout.plans,indexedSprites,spriteLayout.effectSelectors,spriteLayout.tagReads,actorSprites,subsprites,compressedSprites?.raw?.stackPairs);
  if(spriteReset&&spriteReset.plans.length)spriteResetModule.emit(javaDir,spriteReset.plans);
  if(oamTemplate&&oamTemplate.plans.length)oamModule.emit(javaDir,oamTemplate.plans);
  if(spritePalette&&(spritePalette.plans.length||spritePalette.tagPairs?.length))spritePaletteModule.emit(javaDir,spritePalette.plans,spritePalette.tagPairs);
  if(paletteBuffer&&(paletteBuffer.plans.length||fadeColors.colors.size||paletteRows.rows.size||indexedFade.plans.length))
    paletteBufferModule.emit(javaDir,paletteBuffer.plans,fadeColors.colors,paletteRows.rows,indexedFade.plans);
  if(frameSkin&&frameSkin.plans.length)frameSkinModule.emit(javaDir,frameSkin.plans);
  if(flashCatalog&&flashCatalog.plans.length)flashCatalogModule.emit(javaDir,flashCatalog.plans);
  if(thumbLoopBank&&thumbLoopBank.plans.length)thumbLoopBankModule.emit(javaDir,thumbLoopBank.plans);
  if(dmaArm&&dmaArm.plans.length)dmaArmModule.emit(javaDir,dmaArm.plans);
  if(cpuSetPlans.length)cpuSetBank.emit(javaDir,cpuSetPlans);
  if(audioSequences&&audioSequences.plans.length)audioSequencesModule.emit(javaDir,audioSequences.plans);
  if(songCatalog&&songCatalog.plans.length)songCatalogModule.emit(javaDir,songCatalog.plans);
  if(mp2k&&mp2k.sites.size)mp2kModule.emit(javaDir,mp2k.banks,rom,mp2kMixer);
  if(audioPlayers&&audioPlayers.plans.length)audioPlayersModule.emit(javaDir,audioPlayers.plans);
  if(directSound&&directSound.plans.length)directSoundModule.emit(javaDir,directSound.plans);
  if(thumbCallbackPlans.length||objectMethods?.sites.size||publishedActorCatalog?.propertyReads.size||effectCallbacks?.banks.size)
    thumbCallbacks.emit(javaDir,thumbCallbackPlans,objectMethods,publishedActorCatalog?.columns,effectCallbacks?.banks,
      effectCallbacks?.nested,effectCallbacks?.bytes,effectCallbacks?.half);
  if(screenMap&&screenMap.maps.length)require("./screen-map-lowering").emit(javaDir,screenMap.maps);
  if(uiText)require("./ui-text-lowering").emit(javaDir,uiText.records);
  if(noCartridge)console.error(`[sin-cartucho] ${translatedLiterals} cargas literales traducidas; no se conserva la ROM`);
  if(translatedPalettes)console.error(`[sin-cartucho] ${translatedPalettes} transferencias convertidas a colores RGB`);
  if(auditPath){
    const summary=translationAudit({entry:entryTarget,blocks,discarded,budget:maxBlocks,
      pendingDirectAtLimit,rejectedDecodeStarts,diagnosticRom:typedCrtArg&&noCartridge?rom:null});
    if(strictHighCpuReads)summary.highCpuReads={mode:"fail-closed",scope:"standard emitted Java CPU read helpers and ARM jblock loads",
      exclusiveUpperMappedBound:"0x10000000",unknownBus:"prefetch or DMA provenance not proved",
      excluded:["DMA","BIOS","specialized direct runtime methods"]};
    if(closedDataFenceReport)summary.closedStartupDataFence=closedDataFenceReport;
    if(closedCrtReport)summary.closedStartupCrtCopy=closedCrtReport;
    if(closedThumbCli)summary.closedThumbStartupRecovery=closedThumbCli.stage(closedThumbDirs,{
      rom,blocks,erasedTail,limit:maxBlocks,pending:pendingDirectAtLimit,discarded,
      emit:(dir,candidateBlocks)=>require("./java_backend")(dir,rom,entryTarget,candidateBlocks,noCartridge,cartFetchTiming,
        !!(stackFlashLoops&&stackFlashLoops.kinds.size),stringResources,scopedStrings.copies,cpuCheckpoints,
        irqScalarBoundaries,irqTimerMmioBoundaries,experimentalLeaf,mixedTimerPrefix,false,workramBeatAccounting,
        false,false,false,false,false,false,sram32)
    });
    summary.armSoftwareBurstCopy=require("./arm-burst-audit").inventory(rom,entryTarget,blocks);
    const ramBiosByService={};
    for(const call of installedBiosCalls){
      const row=ramBiosByService[call.service]??{armSites:0,thumbSites:0};
      row[call.isa+"Sites"]++;
      ramBiosByService[call.service]=row;
    }
    const aliases=blocks.filter(b=>b.aliasOf!==undefined);
    const allKeys=new Set(blocks.map(b=>b.key));
    if(watchPointerTargets.size)summary.pointerSchedule={
      scope:"aligned ROM-word candidates; observation only, not a reachability or permission proof",
      candidates:pointerWordsFound,rawExamined:rawPointerExamined,
      targets:Array.from(watchPointerTargets.values(),r=>({...r,emitted:allKeys.has(r.key)})),
    };
    const installedByMode={arm:0,thumb:0},aliasesByMode={arm:0,thumb:0},byTransfer={};
    for(const alias of aliases)aliasesByMode[alias.key&1?"thumb":"arm"]++;
    for(const row of installedFlow){
      installedByMode[row.key&1?"thumb":"arm"]++;
      byTransfer[row.kind]=(byTransfer[row.kind]??0)+1;
    }
    const missingInstalledEdges=installedFlow.flatMap(row=>row.targets.filter(t=>!allKeys.has(t)).map(target=>
      ({from:row.key,source:row.source,bank:row.bank,target,predicated:row.predicated})));
    summary.coverage.codeDomains={
      scope:"emission inventory; not runtime reachability, live installation or a proof of all indirect paths",
      cartridgeEntryGraph:{instructionSitesByMode:{
        arm:summary.coverage.instructions.modes.arm.uniqueSites,thumb:summary.coverage.instructions.modes.thumb.uniqueSites}},
      relocationAliases:{scope:"emitted aliases; original cartridge edges are not treated as RAM edges",
        blocksByMode:aliasesByMode,examples:aliases.slice(0,24).map(b=>({key:b.key,original:b.aliasOf}))},
      installedBanks:{scope:"emitted sites requiring an actual matching write; static candidates include possible call continuations",
        instructionSitesByMode:installedByMode,byTransfer,missingStaticCandidates:missingInstalledEdges.length,
        banks:installedBanks.length,bankExamples:installedBanks.slice(0,24).map(b=>({
          source:b.source,destination:b.dest,bytes:b.bytes,emittedInstructionSites:b.instructions.length})),
        examples:missingInstalledEdges.slice(0,24)}
    };
    summary.coverage.biosCalls.installedRam={
      scope:"emitted SWI in proved installed code banks; source bytes and destination retained, no runtime reachability claim",
      emittedSites:installedBiosCalls.length,byService:ramBiosByService,
      examples:installedBiosCalls.slice().sort((a,b)=>a.site-b.site).slice(0,24)
    };
    summary.codeDiscovery={erasedTailStart:erasedTail===rom.length?null:ROM_BASE+erasedTail,
      discardedTailEntrances:paddingStarts.size};
    if(rootedCfgReport)summary.codeDiscovery.rootedRomCfg=rootedCfgReport;
    if(rootedFastSetStage)summary.typedRootedBiosFastSetCopy=rootedFastSetStage.report;
    if(romArmIrqReservation)summary.romArmIrqReservation=romArmIrqReservation;
    if(typedDescriptorBiosReport)summary.typedThumbRootedDescriptor=typedDescriptorBiosReport;
    if(typedBackwardBiosReport)summary.typedThumbBackwardBiosCopy=typedBackwardBiosReport;
    if(typedArmDescriptorBiosReport)summary.typedArmRootedDescriptor=typedArmDescriptorBiosReport;
    if(typedCountedBiosArg)summary.typedCountedBiosSources={
      scope:"guarded original Thumb data reads with independently rooted BIOS asset provenance; not executable RAM admission",
      rows:typedCountedBiosRows
    };
    summary.saveMedia=require("./java_backend").saveMedia(rom,noCartridge,sram32);
    summary.timing={model:cartFetchTiming?"unbuffered-cart-fetch":"approximate-block-budget",cycleExact:false};
    if(workramBeatAccounting)summary.workramBeatAccounting={scope:"aligned scalar WRAM transfers from WS0, no prefetch or delivery",deviceRetirement:"legacy-block-boundary"};
    if(iwramByteCopyTiming)summary.timing={model:"iwram-arm-byte-copy-retire",
      scope:"canonical EWRAM to IWRAM ARM postindexed byte loop, legacy budget elsewhere",
      timedSites:iwramByteCopyTimedSites,cycleExact:false};
    summary.guardedMemory=guardedMemory.audit();
    summary.computedThumbTargets={scope:"local fall-through, direct leaf continuation, call veneer or branch candidates; original transfer is not rewritten",
      sites:computedThumbTargets.size,examples:[...computedThumbTargets.values()].slice(0,24)};
    const typedSwitchSites=new Map();
    for(const b of blocks)if(b.aliasOf===undefined)for(const e of b.succs??[]){
      if(!e.typedThumbTable)continue;
      const row=e.typedThumbTable,id=keyAt(row.site,true);
      if(!typedSwitchSites.has(id))typedSwitchSites.set(id,{...row,rows:new Set(),from:new Set()});
      const s=typedSwitchSites.get(id);s.rows.add(keyAt(e.addr,e.thumb));s.from.add(b.key);
    }
    if(typedSwitchSites.size)summary.typedThumbSwitchRoutes={
      scope:"candidate targets from emitted table loads; no entry lineage, complete predecessors, or runtime permission claimed",
      sites:typedSwitchSites.size,examples:[...typedSwitchSites.values()].slice(0,24).map(({rows,from,...s})=>({...s,
        sourceBlocks:[...from],targets:[...rows].map(key=>({key,emitted:allKeys.has(key)}))})),
    };
    summary.profileInputs={seedCount:profile?.seeds.length??null,
      observedStarts:profile?.observed?.length??0,requestedRelocations:profile?.relocations.length??null,
      explicitThumbRange:!!profile?.thumbCodeRange};
    // Evidence from compilation alone; no trace or live RAM inspection.
    const ramTransfer=(bank,site,mechanism)=>({
      mechanism,copySite:site,source:bank.source,destination:bank.dest,bytes:bank.bytes,
      ...(bank.argumentsFrom?{argumentsFrom:bank.argumentsFrom}:{}),
      entries:bank.entryPoints.map(address=>({address:address&~1,isa:address&1?"Thumb":"ARM"})),
      ...(bank.partial?{partial:true,ignoredEntries:bank.ignored.map(address=>({
        address:address&~1,isa:address&1?"Thumb":"ARM"})),
        unclassifiedBytes:bank.bytes-bank.instructions.reduce((sum,op)=>sum+op.width,0)-4*bank.literals.length}:{}),
    });
    summary.typedPaletteTermination={
      scope:"static callsite counts; palette loop may terminate on null pointer or allocator rejection (0xff); companion count is not a palette bound",
      ...(spritePalette?.catalogTermination??{canonicalSentinelLists:0,verifiedPayloadRowsBeforeSentinel:0,
        nonSentinelTypedPrefixes:0,verifiedRowsBeforeNonSentinel:0,companionCountedSheetRows:0})
    };
    summary.typedCatalogBoundaries={
      scope:"static evidence from proved palette consumers and neighboring layouts; not reachability or BIOS behavior",
      ...(spritePalette?.catalogBoundaries??{boundedPrefixes:0,crossTypeUnlowered:0,unclassifiedAfterPrefix:0,
        interiorSameKeyAliasesLowered:0,crossTypeSourceClasses:{unmappedHigh:0,low:0,mapped:0}})
    };
    summary.boundedScalarFields={scope:"compiler candidates selected by original width-specific reads; not runtime reachability",
      armSites:[...scalarFieldSites].filter(k=>!(k&1)).length,thumbSites:[...scalarFieldSites].filter(k=>k&1).length};
    summary.installedRamExceptionReturns={
      scope:"emitted ARM LDM^ sites, not executed paths or proof of target address and ISA",
      total:installedExceptionReturns.length,sites:installedExceptionReturns.slice(0,24)
    };
    summary.staticRamCode={
      scope:"bounded static proof only; a matching transfer must execute before dispatch is enabled",
      transfers:armStartupBanks.map(p=>ramTransfer(p,p.site,p.mechanism)).concat(
        typedCrt.flatMap(p=>p.rows.filter(r=>r.bank).map(r=>({
          ...ramTransfer(r.bank,p.call,"CRT-table"),row:r.tableRow,
        }))))
    };
    summary.staticRamData={scope:"only modeled fields are initialized; other reads remain rejected",
      partialCopies:typedCrt.flatMap(p=>p.rows.filter(r=>r.partialData).map(r=>({
        row:r.tableRow,copySite:p.call,destination:r.destination,bytes:r.bytes,
        typedBytes:4*r.offsets.length,unclassifiedBytes:r.bytes-4*r.offsets.length,
        byteCoverage:translationAudit.crtByteCoverage(r.bytes,r.offsets,r.booleanBytes)})))};
    if(typedCrtArg&&noCartridge){
      summary.armPostPreStartupCandidates={
        scope:"exact ARM call/loop shape in emitted startup blocks; does not classify data, install code or seed entries",
        ...translationAudit.armPostPreWordCopies(rom,blocks)};
    }
    if(thumbGnuStartupCopy){
      const wordGuardEmitted=blocks.some(b=>b.auditGnuCrtWordReads);
      summary.gnuStartupWordCopies={
        scope:"linked GNU CRT copy ranges; represented bytes count only this guarded word-read lowering, not installed code, other data models or runtime proof",
        rows:auditedGnuStartupRows.map(r=>{
          const lowered=thumbGnuStartupPlans.filter(p=>p.link===r.link&&p.site===r.site&&p.dst>=r.dst&&p.end<=r.end);
          const plannedBytes=lowered.reduce((n,p)=>n+p.end-p.dst,0);
          const representedBytes=wordGuardEmitted?plannedBytes:0;
          return {section:r.section,layout:r.layout,source:r.src,destination:r.dst,bytes:r.bytes,
            loadSite:r.site,loadBlockKeys:[...new Set(blocks.filter(b=>
              !b.aliasOf&&(b.key&1)&&b.key>=ROM_BASE&&b.key<r.site+2&&b.auditGnuLoadSites?.includes(r.site))
              .map(b=>b.key))].sort((a,b)=>a-b),
            plannedBytes,representedBytes,unrepresentedBytes:r.bytes-representedBytes};
        })
      };
    }
    summary.semanticRecovery={
      scope:"separate forms of static evidence, not a native rewrite percentage or complete game proof",
      instructionLevel:{
        entryGraphSites:{
          arm:summary.coverage.instructions.modes.arm.uniqueSites,
          thumb:summary.coverage.instructions.modes.thumb.uniqueSites},
        scope:"guest instruction sites in the emitted entry graph; may overlap resource transformations"},
      typedOperations:{
        rgbPaletteTransfers:{emissionSites:rgbPaletteSites.size,
          scope:"static CpuSet sites emitted as an RGB palette operation; not executed path counts"}},
      typedStructuresEvidence:"coverage.typedModels",
      wholeGameLogicRecovered:false
    };
    // Static sites can have repeated entries or point at an omitted block.
    // Keep table slots, unique targets and actually emitted entry points apart.
    const classifyThumbTable=p=>p.highBaseReg!==undefined?"retained-absolute-word":p.originalReadOnMiss?"stack-absolute-word":
      p.scaledBeforeBound?("scaled-"+p.scaledBeforeBound+"-bound-absolute-word"):
      p.values&&p.scale===2&&p.movOffset===6?"inline-absolute-word":
      p.values&&p.scale===2?"bounded-absolute-word":
      p.indexBias!==undefined?"pc-biased-halfword":
      p.values?(p.scale===0?"relative-byte":"relative-halfword"):"local-address-table";
    const thumbTableCounts=new Map();
    const accountThumbTable=(kind,rows)=>{
      let row=thumbTableCounts.get(kind);
      if(!row)thumbTableCounts.set(kind,row={sites:0,tableSlots:0,uniqueTargets:new Set()});
      row.sites++;row.tableSlots+=rows.length;
      for(const target of rows)row.uniqueTargets.add((target|1)>>>0);
    };
    for(const plan of localThumbPlans)accountThumbTable(classifyThumbTable(plan),plan.targets);
    for(const helper of localThumbHelpers)for(const call of helper.calls.values())
      accountThumbTable(call.word?"gcc-signed-word":
        `gcc-${helper.signed?"signed":"unsigned"}-${call.scale===1?"halfword":"byte"}`,call.targets);
    const emittedKeys=new Set(blocks.map(b=>b.key>>>0));
    if(reserveDirectFrontier)summary.boundedDirectFrontier={
      scope:reserveThumbFrontier?
        "optional phase-A ARM and linked Thumb scheduling; no new roots or global reachability claim":
        "optional phase-A ARM-only scheduling; potential returns, no new roots or global reachability claim",
      ...(reserveThumbFrontier?{thumbScope:"bounded same-mode encoded Thumb B/Bcond/BL targets only; ARM literal BX propagates trust without reservation"}:{}),
      ...(directFrontierAudit??{status:"no-reservable-capacity"}),
    };
    if(rootedInitProof)summary.rootedInitWalkers={
      scope:"CLI opt-in; ROM-rooted local CFG and bounded returning Thumb leaves, no global incoming-edge proof",
      recognized:!!rootedInitProof.ok,
      rejected:rootedInitProof.reason??null,
      sites:Array.from(rootedInitSites.values(),p=>({site:p.site,slots:p.rows.length,emitted:emittedInitSites.has(p.site),
        emittedCallbacks:p.rows.filter(t=>emittedKeys.has(t)).length})),
    };
    const spsrAddressReturns=blocks.flatMap(b=>b.auditSpsrAdrReturn?[b.auditSpsrAdrReturn]:[]);
    if(spsrAddressReturns.length)summary.armSpsrAddressReturns={
      scope:"original adjacent SPSR control/ADR/MOVS PC; known static successor, not evidence of live exception entry",
      sites:spsrAddressReturns.map(r=>({...r,emitted:emittedKeys.has(r.target)}))
    };
    const spsrStackReturns=blocks.flatMap(b=>b.auditSpsrStackReturn?[b.auditSpsrStackReturn]:[]);
    if(spsrStackReturns.length)summary.armSpsrStackReturns={
      scope:"original A32 reset prefix; same canonical WRAM slot written and loaded by LDM^; no runtime coverage claim",
      sites:spsrStackReturns.map(r=>({...r,emitted:emittedKeys.has(r.target)}))
    };
    const armCopiedAddressTransfers=blocks.flatMap(b=>b.auditArmCopiedAdr?[b.auditArmCopiedAdr]:[]);
    if(armCopiedAddressTransfers.length)summary.armCopiedAddressTransfers={
      scope:"original local ARM ADR and unshifted copies; exact register branch destination, not execution evidence",
      sites:armCopiedAddressTransfers.map(r=>({...r,emitted:emittedKeys.has(r.target)}))
    };
    const pcShiftedOffsets=blocks.flatMap(b=>b.auditShiftedPc??[]);
    if(pcShiftedOffsets.length)summary.armPcShiftedOffsets={
      scope:"original nearby MOV immediate and ADD/SUB PC,PC,Rm with immediate shift; ARM mode preserved",
      sites:pcShiftedOffsets.map(r=>({...r,emitted:emittedKeys.has(r.target)}))
    };
    if(rootedArmSwitchAudit)summary.armRootedSwitches={
      scope:"rooted decoder proof with exact guards; no claim of complete indirect reachability",
      ...rootedArmSwitchAudit
    };
    if(boundedArmSwitchArg)summary.armBoundedSwitches={
      scope:"exact static ARM rows, not proof of incoming indirect edges or complete dispatch",
      scanUnavailable:boundedArmSwitches.unavailable??null,
      sites:boundedArmSwitches.map(p=>({site:p.site,kind:p.byte?"relative-byte":"absolute-word",
        emitted:!!p.lowered,alternateDirectEntry:!!p.alternate,
        provenThumbInteriorEntries:Array.from(p.thumbInteriorVeneers??[],([source,target])=>({source,target})),
        declaredInteriorEntries:[...(profile.seeds??[]),...(profile.observed??[])].map(s=>{
          const raw=(s&&typeof s==="object")?s.addr:s;
          return typeof raw==="number"?raw:parseInt(raw,16);
        }).filter(t=>t>p.start&&t<=p.transfer),
        targets:p.targets.length,
        emittedTargets:p.targets.filter(t=>emittedKeys.has(t)).length}))
    };
    summary.thumbTables={
      scope:"statically recognized local dispatch tables and GCC calls in compiler discovery, not runtime reachability or complete inventory",
      families:Object.fromEntries(Array.from(thumbTableCounts).sort(([a],[b])=>a.localeCompare(b)).map(([kind,row])=>[
        kind,{sites:row.sites,tableSlots:row.tableSlots,uniqueTargets:row.uniqueTargets.size,
            emittedTargets:[...row.uniqueTargets].filter(t=>emittedKeys.has(t)).length}
      ]))
    };
    if(mp2k)summary.mp2kAudio={
      scope:"typed WaveData references counted per bank; copied mixer sites are static proofs; not runtime, WAV output or compatibility",
      ...mp2kModule.audit(mp2k.banks,mp2kMixer)
    };
    summary.coverage.typedModels={
      scope:"recognized structures in the input; counts are not reachability, runtime coverage or compatibility",
      graphics:{tilemaps:bgTilemaps?.maps.size??0,bgLayoutGroups:bgLayer?.plans.length??0,
        directTypedVideoAssets:video?.records.length??0,directTypedVideoEvidence:video?(videoArg===-1?"static-loader-layout":"diagnostic-observations"):"none",
        windowBorderTransfers:windowBorder?.plans.length??0,
        objAllocationSizeSites:objAllocationSizes?.size??0,objPixelDimensionSites:objPixelDimensions?.size??0,
        spriteLayoutGroups:spriteLayout?.plans.length??0,indexedSpriteDescriptors:indexedSprites?.rows.size??0,allocatedLz77Assets:heapLz?.assets.size??0,
        compressedSheetAssets:compressedSprites?.assets.size??0,
        rawSheetGroups:compressedSprites?.raw.rawPlans.length??0},
      audio:{playerGroups:audioPlayers?.plans.length??0,musicStreamsAccepted:mp2k?.accepted??0,
        directPcmDescriptors:pcm?.records.length??0,directPcmEvidence:pcm?(pcmArg===-1?"static-loader-call":"diagnostic-observations"):"none",
        relocatedPcmReadSites:ramMixerPcm?.sites.size??0,relocatedPcmSamples:ramMixerPcm?.groups.flat().length??0,
        musicStreamCandidates:mp2k?.roots??0,typedDirectSoundGroups:directSound?.plans.length??0,pairedFifoOffsetTables:fifoOffsets?.count??0},
      text:{staticStreams:menuText?.rootCount??0,fontGlyphBanks:menuText?.glyphTiles?.size??0,
        fontAttributeTables:menuText?.attributes.size??0,stackStringPointerTables:pointerCopies?.plans.length??0,
        inlineAllocatedAsciiCopies:inlineAscii?.plans.length??0,
        uniformAllocatedScalars:inlineAscii?.uniformPlans.length??0,
        taggedSliceDescriptors:taggedSlices?.count??0,pairedTileLayoutTables:tileLayouts?.count??0,guardedTileUploadDimensions:uploadLayouts?.count??0,guardedPackedTileSlices:sliceTiles?.count??0,guardedAtlasIndexLoads:atlasIndices?.sites.size??0,typedCStringResources:new Set(stringResources.map(s=>s.address)).size,stringsProvedByConsumer:directText.length,scopedStringCopies:scopedStrings.copies.length,windowLayoutGroups:windowLayout?.plans.length??0},
      indirectCalls:{schedulerTargets:taskCallbackTargets.size,allocatedStateSites:boundedAllocatedStates?.size??0,
        schedulerFlowTargets:[...taskFlowTargets].filter(t=>taskCallbackTargets.has(t)).length},
      startupAndMemory:{typedCrtGroups:typedCrt.length,
        irqRegistrationCandidates:noCartridge?require("./irq-table-lowering").collectRegistrations(rom).length:0,
        typedCrtRows:typedCrt.reduce((n,p)=>n+p.rows.filter(r=>!r.unresolved&&!r.bank?.partial&&!r.partialData).length,0),
        ...(typedCrtBooleanBytes?{mutableBooleanStartupByteLanes:typedCrt.reduce((n,p)=>n+p.rows.reduce((m,r)=>m+(r.booleanBytes?.length??0),0),0)}:{}),
        partiallyTypedCrtRows:typedCrt.reduce((n,p)=>n+p.rows.filter(r=>r.bank?.partial||r.partialData).length,0),
        immutableGamePakProbes:normalGamePak?.plans.length??0,
        classicErasedSlotScans:erasedSlotScan?.plans.length??0,
        ordinaryCartModeProbes:ordinaryCartMode?.plans.length??0,
        classicGbfsArchiveLookups:gbfsArchiveLookup?.plans.length??0,
        classicGbfsMemberLookups:gbfsMemberLookup?.plans.length??0,
        gbfsEffectCatalogs:gbfsEffect?.plans.length??0,
        maxmodBankHeaders:gbfsEffect?.headerPlans.length??0,
        unclassifiedCrtRows:typedCrt.reduce((n,p)=>n+p.rows.filter(r=>r.unresolved).length,0),
        earlyMemoryRangeTables:initRanges.length,closedIrqInstallers:irqBoot?.records.length??0,
        installedInstructionBanks:installedBanks.length,tableDrivenCodeBanks:crtBanks.length,
        decimalPairCopies:decimalPairs?.plans.length??0,
        wrappedMarkerCopies:decimalPairs?.markerPlans.length??0,
        packedTilePairCopies:packedTilePairs?.plans.length??0,
        partialBgr555Palettes:partialPalettes?.plans.length??0,
        indexedHalfwordGrids:vramUploads?.gridPlans.length??0,
        vramTileUploads:vramUploads?.plans.length??0,
        vramTileAtlasUploads:vramUploads?.atlasPlans.length??0,
        vramTilePointerTables:vramUploads?.tablePlans.length??0,
        typedBooleanDmaWords:installedBanks.reduce((n,p)=>n+(p.typedDmaWords||0),0),objectMethodTables:objectMethods?.tables.size??0,
        typedThumbEnumTables:thumbEnums?.tables.size??0,typedMembershipTables:thumbEnums?.memberships.size??0,typedRamMixerTables:ramMixerTables?.tables.size??0},
      persistence:{managedSramDescriptors:sramMedia?.media.size??0,managedSramReadSites:sramMedia?.sites.size??0},
      scriptRecords:{streams:scriptRecords?.plans.reduce((n,p)=>n+p.streams.size,0)??0,
        commands:scriptRecords?.plans.reduce((n,p)=>n+[...p.streams.values()].reduce((k,v)=>k+v.length,0),0)??0},
      worldLayout:{groupTables:worldLayout?.plans.length??0,
        headers:worldLayout?.plans.reduce((n,p)=>n+p.records.length,0)??0,
        sizedLayouts:worldLayout?.plans.reduce((n,p)=>n+p.layouts.size,0)??0,
        borderCells:worldLayout?.plans.reduce((n,p)=>n+p.borders.size,0)??0,
        componentTiles:worldLayout?.plans.reduce((n,p)=>n+[...p.metatileCells.values()].reduce((k,rows)=>k+rows.length,0),0)??0,
        mapPredicates:worldLayout?.plans.reduce((n,p)=>n+[...p.predicates.values()].filter(r=>r.lhs!==0).length,0)??0,
        sectionDescriptors:worldLayout?.plans.reduce((n,p)=>n+[...p.sectionBanks.values()].reduce((k,rows)=>k+rows.length,0),0)??0,
        compressedTileInputs:worldLayout?.tileSources.length??0,paletteInputs:worldLayout?.paletteSources.length??0}
    };
    fs.writeFileSync(auditPath,JSON.stringify(summary,null,2)+"\n",{flag:"wx"});
  }
  process.exit(0);
}

const UNIT_BLOCKS = 2048;
const unitsDir = unitsDirEarly;
fs.mkdirSync(unitsDir, { recursive: true });

/* Escribir solo lo que cambia. Antes se borraba el directorio y se reescribían
 * los ~215 MB en cada pasada (I/O + caché de páginas sucia). Hace falta PODAR a
 * la vez: si quedan .c de una generación anterior con más bloques, definen
 * gbb_* duplicados y el enlazado revienta — por eso existía el rmSync. */
const generados = new Set();
function writeIfChanged(name, text) {
  const p = path.join(unitsDir, name);
  generados.add(name);
  const buf = Buffer.from(text);
  let old = null;
  try { old = fs.readFileSync(p); } catch (e) { /* no existe: escribe */ }
  if (old && old.equals(buf)) return;      // idéntico → no tocar el fichero
  fs.writeFileSync(p, buf);
}

const nUnits = Math.max(1, Math.ceil(blocks.length / UNIT_BLOCKS));
for (let u = 0; u < nUnits; u++) {
  const lines = [];
  lines.push(`/* generado por recompiler.js — unidad ${u} — NO editar */`);
  lines.push(`#include "gba_runtime.h"`);
  const end = Math.min(blocks.length, (u + 1) * UNIT_BLOCKS);
  for (let i = u * UNIT_BLOCKS; i < end; i++) {
    const b = blocks[i];
    lines.push(`void gbb_${i}(void) {`);
    Array.prototype.push.apply(lines, b.lines);
    lines.push(`  return;`);
    lines.push(`}`);
  }
  writeIfChanged(`u${String(u).padStart(3, "0")}.c`, lines.join("\n"));
}

const m = [];
m.push(`/* generado por recompiler.js — master — NO editar */`);
m.push(`/* ROM: ${path.basename(romPath)} — entry 0x${entryTarget.toString(16)} — ${blocks.length} bloques */`);
m.push(`#include "gba_runtime.h"`);
m.push(``);
m.push(`uint32_t R[16];`);
m.push(`uint32_t CPSR;`);
m.push(`uint32_t gba_cycles = 0;`);
m.push(`uint32_t gba_blocks_run = 0;`);
m.push(`uint32_t gba_undef_blocks = 0;`);
m.push(`uint32_t gba_running = 0;`);
m.push(`uint32_t gba_last_key = 0;`);
m.push(``);
for (let i = 0; i < blocks.length; i++) m.push(`extern void gbb_${i}(void);`);
m.push(``);

// tabla ordenada por clave (búsqueda binaria)
const sorted = blocks.map((b, i) => ({ key: b.key, i })).sort((a, b) => (a.key - b.key) || (a.i - b.i));
m.push(`typedef struct { uint32_t key; void (*fn)(void); uint32_t cycles; } gba_block_t;`);
m.push(`static const gba_block_t gba_blocks[] = {`);
for (const s of sorted) {
  const b = blocks[s.i];
  // estimación de ciclos: ARM ~1.3 por instr, Thumb ~1.2 (redondeo a entero)
  const cyc = Math.max(1, Math.round(b.ninstr * (((b.key & 1)) ? 1.2 : 1.3)));
  m.push(`  { 0x${(b.key >>> 0).toString(16)}u, gbb_${s.i}, ${cyc}u },`);
}
m.push(`};`);
m.push(`#define GBA_NBLOCKS (sizeof(gba_blocks)/sizeof(gba_blocks[0]))`);
m.push(``);
m.push(`static const gba_block_t* gba_find_block(uint32_t key) {`);
m.push(`  unsigned long lo = 0, hi = GBA_NBLOCKS;`);
m.push(`  while (lo < hi) {`);
m.push(`    unsigned long mid = lo + (hi - lo) / 2;`);
m.push(`    if (gba_blocks[mid].key < key) lo = mid + 1;`);
m.push(`    else if (gba_blocks[mid].key > key) hi = mid;`);
m.push(`    else return &gba_blocks[mid];`);
m.push(`  }`);
m.push(`  return 0;`);
m.push(`}`);
m.push(``);
m.push(`static int gba_charge(uint32_t spent) {`);
m.push(`  uint32_t before = gba_cycles; gba_cycles += spent;`);
m.push(`  gba_hw_advance(spent);`);
m.push(`  if (before < GBA_VBLANK_CYCLE && gba_cycles >= GBA_VBLANK_CYCLE) gba_hw_vblank();`);
m.push(`  if (gba_cycles < GBA_FRAME_CYCLES) return 0;`);
m.push(`  gba_cycles -= GBA_FRAME_CYCLES; return 1;`);
m.push(`}`);
m.push(`/* Ejecuta hasta quantum de ciclos/bloques; devuelve al final de frame. */`);
m.push(`void gba_exec_quantum(void) {`);
m.push(`  for (;;) {`);
m.push(`    uint32_t key = ((R[15] & ~1u) | ((CPSR & CPSR_T) ? 1u : 0u));`);
m.push(`    /* La IRQ se toma SOLO en frontera de bloque: la instrucción pendiente */`);
m.push(`    /* es inicio de bloque y su clave existe por construcción. */`);
m.push(`    if (gba_irq_due) { gba_irq_due = 0u; gba_check_irq();`);
m.push(`      key = ((R[15] & ~1u) | ((CPSR & CPSR_T) ? 1u : 0u)); }`);
m.push(`    const gba_block_t* b = gba_find_block(key);`);
m.push(`#ifdef GBA_HOST_PROBE`);
m.push(`    extern int gba_host_probe(uint32_t, uint32_t, uint32_t, int);`);
m.push(`    if (gba_host_probe(key, CPSR, gba_blocks_run, b != 0)) { gba_running = 0; return; }`);
m.push(`#endif`);
m.push(`    if (!b && gba_intr_dispatch_guard(key)) { gba_blocks_run++; if (gba_charge(1u)) return; continue; }`);
m.push(`    if (!b) { gba_undef_blocks++;`);
m.push(`#ifdef GBA_TRACE`);
m.push(`      { extern uint32_t gba_trace_prev_key; extern uint32_t gba_trace_swi_last;`);
m.push(`        gba_dbg_trace(0x55000000u | (key & 0x00FFFFFFu), gba_trace_prev_key);`);
m.push(`        gba_dbg_trace(0x56000000u | ((gba_rw(0x03007FFC) >> 8) & 0x00FFFFFFu), gba_trace_swi_last);`);
m.push(`        gba_dbg_trace(0x54000000u | (gba_rh(0x04000202) & 0xFFFFu), gba_rh(0x04000200) | ((CPSR & 0x1Fu) << 16)); }`);
m.push(`#endif`);
m.push(`      gba_running = 0; return; }`);
m.push(`#ifdef GBA_TRACE`);
m.push(`    { extern uint32_t gba_trace_prev_key; extern uint32_t gba_xring[][2]; extern uint32_t gba_xring_i;`);
m.push(`      gba_xring[gba_xring_i % 16u][0] = gba_trace_prev_key;`);
m.push(`      gba_xring[gba_xring_i % 16u][1] = key; gba_xring_i++;`);
m.push(`      gba_trace_prev_key = key; }`);
m.push(`#endif`);
m.push(`    gba_last_key = key;`);
m.push(`    if (key == GBA_BIOS_RETURN_KEY) { gba_bios_swi_return(); gba_blocks_run++; gba_charge(1u); return; }`);
m.push(`    /* Retorno del IntrMain del juego al thunk BIOS (rom 0x138, GBATEK verbatim):`);
m.push(`     * el dispatcher lo intercepta como clave centinela y hace el ldmfd+subs. */`);
m.push(`    if (key == 0x00000138u || key == 0x00000139u) { gba_irq_exit(); gba_blocks_run++; if (gba_charge(1u)) return; continue; }`);
m.push(`#ifdef GBA_TRACE`);
m.push(`    gba_boot_trace(key, gba_blocks_run);`);
m.push(`#endif`);
m.push(`    b->fn();`);
m.push(`    /* Re-arranque pedido por SoftReset: se comprueba tras el bloque porque`);
m.push(`     * el BIOS no devuelve tras SoftReset (SWI 0; envoltorio BX LR) y ese BX no`);
m.push(`     * debe ejecutarse con R14 borrado por el reset. */`);
m.push(`    if (gba_reset_requested) { gba_reset_requested = 0u; gba_recomp_start(); continue; }`);
m.push(`#ifdef GBA_TRACE`);
m.push(`    if (gba_blocks_run < 6u) gba_dbg_trace(0x51000000u | ((R[15] >> 8) & 0x00FFFFFFu), R[15] | (((CPSR >> 5) & 1u) << 4));`);
m.push(`#endif`);
m.push(`    gba_blocks_run++;`);
m.push(`#ifdef GBA_TRACE`);
m.push(`    if ((gba_blocks_run % 50000u) == 0) gba_dbg_trace(R[15], gba_cycles);`);
m.push(`#endif`);
m.push(`    if (gba_charge(b->cycles)) return;`);
m.push(`  }`);
m.push(`}`);
m.push(``);
m.push(`/* Arranque del código recompilado (equivalente al post-boot del BIOS). */`);
m.push(`void gba_recomp_start(void) {`);
m.push(`  CPSR = 0xD3;          /* modo SVC, IRQ/FIQ enmascarados */`);
m.push(`  R[13] = 0x03007F00;   /* SP SVC en IWRAM */`);
m.push(`  R[14] = 0;`);
m.push(`  R[15] = 0x${entryTarget.toString(16)};`);
m.push(`  CPSR &= ~CPSR_T;      /* el entry arranca en ARM */`);
m.push(`  gba_running = 1;`);
m.push(`}`);
m.push(``);
m.push(`void gba_run_recompiled(void) {`);
m.push(`  if (!gba_running) return;`);
m.push(`  gba_exec_quantum();`);
m.push(`}`);
m.push(``);
m.push(`/* SWI 0x00 SoftReset: volver al entry como hace el BIOS */`);
m.push(`void gba_recomp_restart_entry(void) {`);
m.push(`  gba_recomp_start();`);
m.push(`}`);
m.push(``);

writeIfChanged("master.c", m.join("\n"));

/* podar los .c que ya no corresponden a esta generación */
let podados = 0;
for (const f of fs.readdirSync(unitsDir)) {
  if (!f.endsWith(".c") || generados.has(f)) continue;
  fs.unlinkSync(path.join(unitsDir, f));
  podados++;
}
const ninstr = blocks.reduce((a, b) => a + b.ninstr, 0);
fs.writeFileSync(stampFile, JSON.stringify({
  key: romKey, rom: path.basename(romPath), maxBlocks,
  blocks: blocks.length, ninstr, files: Array.from(generados).sort(),
}));
console.error(`[recomp] Unidades C generadas: ${unitsDir} (${nUnits} + master)` + (podados ? ` — ${podados} obsoletas podadas` : ""));
console.error(`[recomp] Bloques: ${blocks.length} (límite ${maxBlocks})`);
console.error(`[recomp] Instrucciones emitidas: ${ninstr}`);
