"use strict";
// Stage the recompiler in this Node process only; no filesystem edits to tools.
const path=require("node:path"),fs=require("node:fs"),Module=require("node:module");
const walker=require("./unsigned-walker");
const [filename,lo,hi,...args]=process.argv.slice(2);
if(!args.includes("--no-cartridge"))throw new Error("detached-only experiment");
const plans=walker.inspect(fs.readFileSync(filename),Number(lo)-0x08000000,Number(hi)-0x08000000);
if(!plans.length)throw new Error("no proven bounded constructor loops");
const checker=new Map(plans.map(p=>[p.site,walker.java(p)]));
const parent=path.resolve(__dirname,"../../tools/recompiler.js"),src=fs.readFileSync(parent,"utf8");
const rule="      if(audioSequences&&audioSequences.sites.has(a))c=audioSequences.sites.get(a);";
if(src.split(rule).length!==2)throw new Error("unexpected emitter insertion point");
global.__gbaStagedInit=checker;
process.argv=[process.execPath,parent,filename,...args];
const staged=new Module(parent,module);
staged.filename=parent;staged.paths=Module._nodeModulePaths(path.dirname(parent));
staged._compile(src.replace(rule,rule+'\n      if(noCartridge&&global.__gbaStagedInit?.has(a))c=global.__gbaStagedInit.get(a);'),parent);
