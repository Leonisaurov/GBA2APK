/* Standard inputs for the bundled, trusted recompiler. Never evaluate ROM data. */
(function (bridge, blockLimit) {
  if(!Array.prototype.at) Array.prototype.at=function(n){return this[n<0?this.length+n:n];};
  const path={join:function(){return Array.prototype.join.call(arguments,"/");},
    basename:function(x){return x.substring(x.lastIndexOf("/")+1);}};
  const romSize=Number(bridge.size());
  function halfwordMatches(mask,value,start,end){
    // Match the bridge's exclusive end and even address alignment while
    // keeping peak JSON/JS allocation independent of total match count.
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end>romSize-1)
      throw Error("Búsqueda fuera de ROM");
    const matches={};
    matches[Symbol.iterator]=function*(){
      for(let from=start;from<end;){
        const to=Math.min(end,from+131072);
        yield* JSON.parse(String(bridge.matchHalfwords(mask,value,from,to)));
        from=to;
      }
    };
    return matches;
  }
  function maskedWordMatches(mask,value,start,end,max){
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end>romSize-3||(start&3)!==0)
      throw Error("Búsqueda fuera de ROM");
    if(mask!==(mask>>>0)||value!==(value>>>0)||((value&mask)>>>0)!==value)
      throw Error("Máscara inválida");
    const matches={};
    matches[Symbol.iterator]=function*(){
      for(let from=start;from<end;){
        const to=Math.min(end,from+131072);
        yield* JSON.parse(String(bridge.matchMaskedWords(mask,value,from,to)));
        from=to;
      }
    };
    // Limits are properties of individual recognizers, not of the bridge.
    if(max===undefined)return matches;
    const out=[], it=matches[Symbol.iterator]();
    // Unlike the loaded modules, this bootstrap is parsed before portable().
    // Rhino rejects const declarations in this for-of form.
    for(var entry=it.next();!entry.done;entry=it.next()){
      if(out.length===max)return [];
      out.push(entry.value);
    }
    return out;
  }
  function pointerWords(){
    const base=0x08000000, end=romSize&~3;
    const pointers={};
    pointers[Symbol.iterator]=function*(){
      // Preserve the first appearance of each raw pointer, including its
      // ARM/Thumb tag, without putting the entire ROM's matches in one JSON.
      const seen=new Uint8Array(Math.ceil(romSize/8));
      for(let from=0;from<end;){
        const to=Math.min(end,from+131072);
        const page=JSON.parse(String(bridge.pointerWords(from,to)));
        for(var i=0;i<page.length;i++){
          const address=page[i], offset=address-base, byte=offset>>>3, bit=1<<(offset&7);
          if(seen[byte]&bit)continue;
          seen[byte]|=bit;
          yield address;
        }
        from=to;
      }
    };
    return pointers;
  }
  const rom={length:romSize,
    readUInt32LE:function(i){return Number(bridge.word(i));},
    readInt32LE:function(i){return Number(bridge.word(i))|0;},
    readInt16LE:function(i){return Number(bridge.half(i))<<16>>16;},
    readInt8:function(i){return Number(bridge.octet(i))<<24>>24;},
    readUInt16LE:function(i){return Number(bridge.half(i));},
    matchMaskedWords:maskedWordMatches,
    matchWords:function(value,start,end,max){return maskedWordMatches(0xffffffff,value,start,end,max);},
    matchHalfwords:halfwordMatches,
    readUInt8:function(i){return Number(bridge.octet(i));},
    writePcmWav:function(name,start,count,rate){bridge.writePcmWav(name,start,count,rate);},
    indexOf:function(s){return Number(bridge.indexOfAscii(s));},
    gbaErasedTailStart:function(){return Number(bridge.erasedTailStart());},
    gbaPointerWords:pointerWords,
    slice:function(a,b){return {toString:function(){return String(bridge.ascii(a,b));}};}};
  const fs={
    readFileSync:function(p,enc){
      if(p==="rom.gba")return rom;
      return String(bridge.read(path.basename(p)));
    },
    mkdirSync:function(){},
    readdirSync:function(){return [];},
    writeFileSync:function(p,text){bridge.write(path.basename(p),String(text));}
  };
  const crypto={createHash:function(algo){
    return {update:function(){return this;},digest:function(){return String(bridge.sha256());}};
  }};
  const process={argv:["node","recompiler.js","rom.gba",String(blockLimit),"--java-dir","generated","--profile","profile.json"],
    exit:function(n){if(n===0)throw "__GBA_COMPLETE__"; throw Error("Compilador código "+n);}};
  if(bridge.detached())process.argv.push("--no-cartridge","--typed-crt","--record-cursors","--mono-glyphs","--local-arm-dispatch","--bios-visual","--irq-bootstrap");
  if(bridge.snekAssets())process.argv.push("--pcm-observations","snek-pcm.txt","--video-observations","snek-video.txt");
  const console={error:function(m){bridge.log(String(m));}};
  const cache={};
  // Rhino's const parser is file-wide for adjacent legacy scopes; these
  // trusted sources never modify their const bindings. Let preserves scope.
  function portable(source){return String(source).replace(/^#![^\n]*\n/,"").replace(/\bconst\b/g,"let");}
  function require(n) {
    if(n==="fs"||n==="node:fs")return fs;
    if(n==="path"||n==="node:path")return path;
    if(n==="crypto"||n==="node:crypto")return crypto;
    if(["./arm.js","./java_backend","./pcm-lowering","./find-pcm-loaders","./video-lowering","./halfword-candidates","./irq-table-lowering","./crt-resource-audit","./gbfs-archive-lookup","./gbfs-member-lookup","./gbfs-effect-catalog","./maxmod-mas-pattern","./maxmod-mas-rows","./maxmod-mas-directory","./maxmod-mas-instrument","./maxmod-mas-sample","./maxmod-pitch","./maxmod-effect-memory","./maxmod-msl-pcm","./maxmod-event-lowering","./decimal-pair-copy","./packed-tile-pair-copy","./bgr555-partial-palette","./vram-tile-uploads","./thumb-crt-callbacks","./mode3-bitmap-copies","./thumb-gnu-startup-copy","./copied-interworking-proof","./record-cursor-lowering","./mono-glyph-lowering","./local-arm-dispatch","./local-thumb-dispatch","./bios-visual-lowering","./irq-bootstrap-lowering","./cpuset-bank-audit","./thumb-callback-catalog","./thumb-phase-chain","./thumb-task-flow","./thumb-provenance","./thumb-enum-tables","./thumb-scene-methods","./bounded-scalar-fields","./compact-action-lists","./guarded-memory","./ram-mixer-tables","./ram-mixer-pcm","./world-layout","./script-records","./direct-sound-tables","./audio-player-descriptors","./audio-sequence-template","./dma-arm-bank","./thumb-copy-loop-bank","./stack-flash-reader","./flash-catalog","./palette-buffer-copy","./oam-template","./sprite-reset-template","./save-section-layout","./stack-flash-loops","./bg-layer-layout","./heap-lz77-assets","./window-layout","./window-border-tiles","./song-catalog","./compressed-sprite-sheets","./sprite-palette-catalog","./sprite-layout","./obj-pivot-layout","./sprite-animations","./q8-sine-lowering","./mp2k-track","./mp2k-driver-lowering","./mp2k-voices","./frame-skin-catalog","./menu-option-rows","./menu-text-lowering"].indexOf(n)>=0){
      const file=n==="./arm.js"?"arm.js":n.substring(2)+".js";
      if(!cache[file]){
        const child={exports:{}};
        new Function("require","module","exports","process","console","__dirname",portable(bridge.read(file)))(require,child,child.exports,process,console,"tools");
        cache[file]=child.exports;
      }
      return cache[file];
    }
    throw Error("Módulo no incluido: "+n);
  }
  try {
    new Function("require","module","process","console","__dirname",portable(bridge.read("recompiler.js")))(require,{exports:{}},process,console,"tools");
  }catch(e){if(e!=="__GBA_COMPLETE__")throw e;}
})(bridge, blockLimit);
