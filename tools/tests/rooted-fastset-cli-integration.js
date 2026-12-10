"use strict";

// Keep the complete CLI-to-JVM opt-in gate distinct from static ownership,
// isolated emitter evidence, and the stock diagnostics-only invocation.
const {execFileSync}=require("node:child_process");
const {join}=require("node:path");
execFileSync(process.execPath,[join(__dirname,"cpufastset-wram-copy-diagnostic.js"),"--expect-lowered"],{stdio:"inherit"});
