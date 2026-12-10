"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const [input,output]=process.argv.slice(2);
let java=fs.readFileSync(input,"utf8");
function once(original,replacement){
    const at=java.indexOf(original);
    assert.ok(at>=0 && java.indexOf(original,at+1)<0,original);
    java=java.replace(original,replacement);
}
once("    WordObserver wordObserver;",
    "    WordObserver wordObserver;\n    transient RetainedSchedulerGuard retainedSchedulerGuard;");
once("    private void store(int a,int v) {",
    "    private void store(int a,int v) {\n        if(retainedSchedulerGuard!=null)retainedSchedulerGuard.physicalWrite(a);");
once('        if(handler==0)unsupported("IRQ sin rutina instalada");',
     '        if(handler==0)unsupported("IRQ sin rutina instalada");\n        if(retainedSchedulerGuard!=null)retainedSchedulerGuard.opaqueIrqEntered();');
fs.writeFileSync(output,java);
