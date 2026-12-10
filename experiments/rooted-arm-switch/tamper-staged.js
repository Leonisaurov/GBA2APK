"use strict";
// Test adapter corrupts exactly one newly emitted stage instruction.
// The real compiler must reject the changed receipt before writing Java.
const fs=require("node:fs"),Module=require("node:module"),path=require("node:path"),assert=require("node:assert/strict");
const compiler=path.resolve(process.argv[2]);
const needle='    const available=new Set(blocks.filter(b=>b.aliasOf===undefined).map(b=>b.key));';
const src=fs.readFileSync(compiler,"utf8");
assert.equal(src.split(needle).length,2);
const spliced=src.replace(needle,needle+`
    const stagedBody=blocks[before].lines;
    const first=stagedBody.findIndex(line=>/^\\s*\\/\\* 0x/i.test(line));
    stagedBody[first+2]="  R[0]=12345;";
`);
process.argv=["node",compiler,...process.argv.slice(3)];
const m=new Module(compiler,module);
m.filename=compiler;
m.paths=Module._nodeModulePaths(path.dirname(compiler));
m._compile(spliced,compiler);
