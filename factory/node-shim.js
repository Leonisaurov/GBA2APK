/* Standard inputs for the bundled, trusted recompiler. Never evaluate ROM data. */
(function (bridge, blockLimit) {
  if(!Array.prototype.at) Array.prototype.at=function(n){return this[n<0?this.length+n:n];};
  const path={join:function(){return Array.prototype.join.call(arguments,"/");},
    basename:function(x){return x.substring(x.lastIndexOf("/")+1);}};
  const romSize=Number(bridge.size());
  // An explicit iterator is restartable and does not recurse through
  // Rhino's interpreted yield* when consecutive pages have no matches.
  function paged(start,end,load,newFilter){
    const values={};
    values[Symbol.iterator]=function(){
      var state={cursor:start,index:0,page:[]};
      var accept=newFilter?newFilter():null,iterator={};
      var maximum=Math.ceil((end-start)/131072);
      iterator.next=function(){
        for(var scans=0;scans<=maximum;scans++){
          // Capture the index in explicit state rather than an increment
          // expression scoped to the interpreted closure.
          while(state.index<state.page.length){
            var value=state.page[state.index];
            state.index=state.index+1;
            if(!accept||accept(value))return {value:value,done:false};
          }
          if(state.cursor>=end)return {done:true};
          var from=state.cursor,to=Math.min(end,from+131072);
          if(!(to>from))throw Error("La página no avanzó");
          state.cursor=to;
          state.index=0;
          state.page=JSON.parse(String(load(from,to)));
        }
        throw Error("Demasiadas páginas consecutivas");
      };
      iterator.return=function(){state.cursor=end;state.page=[];return {done:true};};
      iterator[Symbol.iterator]=function(){return iterator;};
      return iterator;
    };
    return values;
  }
  function halfwordMatches(mask,value,start,end){
    // Preserve the bridge's exclusive end and even address alignment.
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end>romSize-1)
      throw Error("Búsqueda fuera de ROM");
    return paged(start,end,function(from,to){return bridge.matchHalfwords(mask,value,from,to);});
  }
  function maskedWordMatches(mask,value,start,end,max){
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<start||end>romSize-3||(start&3)!==0)
      throw Error("Búsqueda fuera de ROM");
    if(mask!==(mask>>>0)||value!==(value>>>0)||((value&mask)>>>0)!==value)
      throw Error("Máscara inválida");
    const matches=paged(start,end,function(from,to){return bridge.matchMaskedWords(mask,value,from,to);});
    // Limits are properties of individual recognizers, not of the bridge.
    if(max===undefined)return matches;
    const out=[],it=matches[Symbol.iterator]();
    for(var step=0;step<=max;step++){
      var entry=it.next();
      if(entry.done)return out;
      if(step===max){it.return();return [];}
      out.push(entry.value);
    }
    throw Error("Límite de reconocimiento inválido");
  }
  function pointerWords(){
    const base=0x08000000,end=romSize&~3;
    return paged(0,end,function(from,to){return bridge.pointerWords(from,to);},function(){
      // Deduplication is per traversal and preserves the raw ARM/Thumb tag.
      const seen=new Uint8Array(Math.ceil(romSize/8));
      return function(address){
        const offset=address-base,byteIndex=offset>>>3,bit=1<<(offset&7);
        if(seen[byteIndex]&bit)return false;
        seen[byteIndex]|=bit;
        return true;
      };
    });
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
  // Match the Node host's empty-profile scope. Scan aligned words
  // through the Java bridge instead of pretending the shim has Node's Buffer.
  if(bridge.detached()&&romSize>=0xc4){
    // Some host bridge consumers exercise the shim without a profile.
    // Absence is not an empty-profile receipt for IRQ admission.
    let text=null;
    try{text=fs.readFileSync("profile.json","utf8");}catch(ignored){}
    const profile=text===null?null:JSON.parse(text);
    if(profile&&Object.keys(profile).length===2&&
      Array.isArray(profile.seeds)&&profile.seeds.length===0&&
      Array.isArray(profile.relocations)&&profile.relocations.length===0){
      const marker=rom.matchWords(0x03007ffc,0,romSize-3)[Symbol.iterator]();
      if(!marker.next().done)process.argv.push("--reserve-rom-arm-irq");
      marker.return();
    }
  }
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
    if(["./arm.js","./java_backend","./pcm-lowering","./find-pcm-loaders","./video-lowering","./halfword-candidates","./irq-table-lowering","./crt-resource-audit","./gbfs-archive-lookup","./gbfs-member-lookup","./gbfs-effect-catalog","./maxmod-mas-pattern","./maxmod-mas-rows","./maxmod-mas-directory","./maxmod-mas-instrument","./maxmod-mas-sample","./maxmod-pitch","./maxmod-effect-memory","./maxmod-msl-pcm","./maxmod-event-lowering","./decimal-pair-copy","./packed-tile-pair-copy","./bgr555-partial-palette","./vram-tile-uploads","./thumb-crt-callbacks","./mode3-bitmap-copies","./thumb-gnu-startup-copy","./copied-interworking-proof","./record-cursor-lowering","./mono-glyph-lowering","./local-arm-dispatch","./local-thumb-dispatch","./bios-visual-lowering","./irq-bootstrap-lowering","./thumb-rom-arm-irq-vector","./cpuset-bank-audit","./thumb-callback-catalog","./thumb-phase-chain","./thumb-phase-delay-table","./actor-wait-countdown","./thumb-task-flow","./thumb-provenance","./thumb-enum-tables","./thumb-scene-methods","./bounded-scalar-fields","./compact-action-lists","./guarded-memory","./ram-mixer-tables","./ram-mixer-pcm","./world-layout","./cart-interval-fence","./counted-pair-template","./script-records","./script-special-vars","./script-special-call","./script-lookahead","./script-staged-effects","./script-message-tail","./script-object-movement-proof","./script-movement-read","./script-movement-mask","./script-movement-next","./script-movement-effect","./script-movement-spawn","./script-spawn-fork","./script-post-fork-wait","./script-compact-message","./script-compact-close","./script-post-close-fork","./script-animated-door","./script-post-door-state","./script-map-transition","./script-transition-tail","./script-map-entry-orientation","./script-lifecycle-state","./script-lifecycle-walk","./script-lifecycle-placement","./script-lifecycle-clear","./script-lifecycle-music","./script-dialogue-rival-walk","./script-dialogue-release","./script-object-choice-proof","./script-starter-confirm-walk","./script-choice-yesno","./script-choice-results","./script-starter-hide-portrait","./script-starter-remove","./script-starter-post-owner","./script-starter-acquisition","./script-starter-give","./quest-log-scratch-name","./quest-log-scene-table","./quest-log-event-width","./quest-log-action-callback","./quest-log-windows","./quest-log-text-style","./continue-object-script-lanes","./quest-log-object-callback","./quest-log-scratch-metadata","./quest-log-scratch-level-moves","./quest-log-scratch-stats","./script-starter-reward","./script-starter-rival-approach","./script-starter-rival-dialogue","./script-rival-removal-proof","./script-starter-rival-release","./script-rival-field-trigger","./script-rival-battle-initial-motion","./script-rival-battle-compact-owner","./script-rival-battle-oak-face","./script-rival-battle-dispatch","./script-rival-battle-final-approach","./script-trainer-parser","./script-trainer-child-motion","./script-trainer-child-music","./script-trainer-child-quest-state","./script-trainer-encounter","./trainer-transition-row","./trainer-transition-lut","./trainer-transition-phases","./trainer-transition-effect","./trainer-window-effect","./battle-sprite-template-copy","./battle-scanline-descriptor","./battle-window-layout","./battle-bg-textbox-proof","./trainer-transition-primary-type","./trainer-transition-primary-ramp","./trainer-transition-strength","./trainer-battle-music","./script-starter-buffer-copy","./starter-fanfare-table","./starter-species-growth","./starter-experience-proof","./starter-origin-version","./starter-level-read-proof","./starter-species-tail","./starter-national-dex","./script-starter-stats","./script-starter-moves","./script-starter-choice-branch","./portrait-assets","./portrait-oam","./portrait-weather-copy","./portrait-cleanup","./script-paired-walk-proof","./script-map-movement-proof","./direct-sound-tables","./audio-player-descriptors","./audio-sequence-template","./dma-arm-bank","./thumb-copy-loop-bank","./stack-flash-reader","./flash-catalog","./palette-buffer-copy","./oam-template","./sprite-reset-template","./save-section-layout","./stack-flash-loops","./bg-layer-layout","./heap-lz77-assets","./window-layout","./window-border-tiles","./song-catalog","./compressed-sprite-sheets","./sprite-palette-catalog","./sprite-layout","./obj-pivot-layout","./sprite-animations","./q8-sine-lowering","./mp2k-track","./mp2k-driver-lowering","./mp2k-voices","./frame-skin-catalog","./queued-tile-animation","./menu-option-rows","./menu-text-lowering","./native-placeholder-budget","./native-placeholder-transport"].indexOf(n)>=0){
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
