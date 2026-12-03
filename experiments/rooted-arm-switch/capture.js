"use strict";

// Test-only tap: collect the ordinary compiler's emitted instruction
// receipts before and after Phase B, with no changes to emitted code.
const fs=require("node:fs"),Module=require("node:module"),path=require("node:path"),assert=require("node:assert/strict");
const compiler=path.resolve(__dirname,"../../tools/recompiler.js");
const [rom,out,profile,audit,receipt,budget]=process.argv.slice(2);
let source=fs.readFileSync(compiler,"utf8");
const phase="// Fase B: sembrado conservador";
const emit='  require("./java_backend")(javaDir, rom, entryTarget, blocks, noCartridge, cartFetchTiming,';
assert.ok(source.includes(phase)&&source.includes(emit));
source=source.replace(phase,"const holdoutEarlyKeys=new Set(blocks.map(b=>b.key));\n"+phase)
    .replace(emit,`  fs.writeFileSync(${JSON.stringify(receipt)},JSON.stringify({early:Array.from(holdoutEarlyKeys),
    entry:entryTarget,blocks,discarded:Array.from(discarded),pending:Array.from(pendingDirectAtLimit.values())}));
`+emit);
process.argv=["node",compiler,rom,budget,"--java-dir",out,"--no-cartridge","--profile",profile,"--audit",audit];
const m=new Module(compiler,module);m.filename=compiler;m.paths=Module._nodeModulePaths(path.dirname(compiler));m._compile(source,compiler);
