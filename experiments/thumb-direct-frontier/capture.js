"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),Mod=require("node:module"),path=require("node:path");
const [checkout,out,...args]=process.argv.slice(2);
const cli=path.resolve(checkout,"tools/recompiler.js"),needle='  drain(top,undefined,"entry-and-proven-roots");';
const prior=Mod._extensions[".js"];
Mod._extensions[".js"]=(m,f)=>{
    if(f!==cli)return prior(m,f);
    const s=fs.readFileSync(f,"utf8");a.equal(s.split(needle).length,2);
    return m._compile(s.replace(needle,needle+`
  fs.writeFileSync(${JSON.stringify(out)},JSON.stringify({
    entryTarget,erasedTail,blocks:blocks.map(b=>({key:b.key,
      sites:b.lines.map(line=>/^\\s*\\/\\* 0x([\\da-f]+):/i.exec(line)).filter(Boolean).map(x=>parseInt(x[1],16)),
      successors:b.succs.map(e=>({addr:e.addr,thumb:e.thumb,
        ...(e.auditDirect?{auditDirect:e.auditDirect}:{}),...(e.auditRoute?{auditRoute:e.auditRoute}:{}),
        ...(e.directThumbReturn?{directThumbReturn:true}:{}),...(e.local?{local:true}:{})})),
      exit:b.auditExit,external:b.auditExternal
    }))
  },null,2)+"\\n");
`),f);
};
process.argv=[process.execPath,cli,...args];
require(cli);
