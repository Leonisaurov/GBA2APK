#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {compareDetachedDispatch} = require("./check-detached-dispatch-delta");

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const hex = n => "0x" + n.toString(16);
const pkg = "package com.gba2apk.game;";
const registration = "FragmentedThumbCodeRegistration.java";
const entryHook = "    if(k==ENTRY) g.initializeFragmentedThumbCodeAtEntry(k, FragmentedThumbCodeRegistration::create);";
const int = s => { const n = Number(s); if (!Number.isSafeInteger(n)) throw Error("unsafe integer"); return n; };
const need = (valid, message) => { if (!valid) throw Error(message); };

// This validator accepts the plain, fixed-cycle emitter grammar. Don't admit
// unfamiliar profiles (private dispatch, checkpoints, dynamic cycle costs).
function readSource(dir, name) {
    const bytes = fs.readFileSync(path.join(dir, name));
    const text = bytes.toString("utf8");
    // Java preprocesses Unicode escapes before lexing; they can manufacture
    // delimiters even inside comments. Fail closed instead of normalizing them.
    need(Buffer.from(text).equals(bytes) && !/[\r\x00]|\\u+[a-f0-9]{4}/i.test(text),
        "unsupported Java source encoding: " + name);
    return text.split("\n");
}

// Only locate structural braces. Not a Java compiler or semantic validator.
function addBraces(state, line) {
    let quote = "";
    for (let i=0; i<line.length; i++) {
        const c=line[i], next=line[i+1];
        if (state.comment) {
            if (c==="*" && next==="/") { state.comment=false; i++; }
        } else if (quote) {
            if (c==="\\") i++;
            else if (c===quote) quote="";
        } else if (c==="/" && next==="/") {
            break;
        } else if (c==="/" && next==="*") {
            state.comment=true; i++;
        } else if (c==='"' || c==="'") {
            need(line.slice(i,i+3)!=='"""',"unsupported Java text block");
            quote=c;
        } else if (c==="{") {
            state.depth++;
        } else if (c==="}") {
            state.depth--;
            if(state.depth<state.floor) state.escaped=true;
        }
    }
    need(!quote,"unterminated Java literal");
}

function read(dir, withEntryHook=false) {
    const names=fs.readdirSync(dir).sort();
    for(const name of names) need(fs.lstatSync(path.join(dir,name)).isFile(),"non-regular output: "+name);
    const files=names.filter(n=>/^JavaBlock\d+\.java$/.test(n));
    const program=readSource(dir,"Program.java");
    const romHash=/^  public static final String ROM_SHA256="([a-f0-9]{64})";$/.exec(program[3]);
    const count=/^  public static final int BLOCKS=([1-9]\d*);$/.exec(program[4]);
    need(program[0]===pkg && program[1]==="public final class Program {" &&
        /^  public static final int ENTRY=0x[0-9a-f]{1,8};$/.test(program[2]) && romHash && count &&
        /^  static final int ROM_LENGTH=[1-9]\d*;$/.test(program[5]) &&
        program[6]==="  public static final boolean NO_CARTRIDGE=true;" &&
        /^  static final int SAVE_KIND=[0-4];$/.test(program[7]) &&
        program.at(-2)==="}" && program.at(-1)==="",
        "unrecognized detached Program.java scaffold");
    const n=int(count[1]), shards=Math.ceil(n/128), keys=new Set(), exact=new Map(), edges=[];
    need(shards===files.length && files.length>0,"Program.BLOCKS/shard count mismatch");
    let prev=-1;
    for(let i=0;i<shards;i++) {
        const name="JavaBlock"+i+".java", lines=readSource(dir,name);
        need(lines[0]===pkg && lines[1]==="import static com.gba2apk.game.Game.*;" &&
            lines[2]==="final class JavaBlock"+i+" {" &&
            lines[3]==="static int run(Game g, int key) { switch (key) {",
            "unrecognized shard scaffold: "+name);
        const size=Math.min(128,n-i*128), entries=[];
        let cursor=4;
        for(let m=0;m<size;m++) {
            const e=/^case (0x[0-9a-f]{1,8}): f([0-9]+)\(g\); return ([1-9]\d*);$/.exec(lines[cursor++]);
            need(e && String(m)===e[2],"unrecognized static dispatch in "+name);
            const key=Number(e[1]), cycles=int(e[3]);
            need(hex(key)===e[1] && key>prev && cycles<=0x7fffffff,"invalid order, key or cycle cost in "+name);
            prev=key;
            keys.add(key);entries.push({key,cycles});
        }
        edges.push(prev);
        need(lines[cursor++]==="default: return 0; }}","invalid dispatch terminator in "+name);
        for(let m=0;m<size;m++) {
            need(lines[cursor++]==="static void f"+m+"(Game g) { int[] R = g.R;" &&
                lines[cursor++]==="","invalid translated method header in "+name);
            const body=[], state={depth:1,floor:1,comment:false,escaped:false};
            for(;cursor<lines.length;cursor++) {
                const line=lines[cursor];
                if(line==="}" && state.depth===1 && !state.comment) break;
                addBraces(state,line);
                need(!state.escaped,"translated method escapes its structural boundary: "+name);
                body.push(line);
            }
            need(lines[cursor++]==="}","unterminated translated method in "+name);
            const {key,cycles}=entries[m];
            exact.set(key,{body:hash(body.map(line=>line+"\n").join("")),cycles});
        }
        need(cursor===lines.length-1 && lines[cursor]==="}","unexpected shard members in "+name);
    }
    // Verify the complete router, not a regex that erases arbitrary code.
    function lookup(lo,hi) {
        if(lo===hi) return "return JavaBlock"+lo+".run(g, k);";
        const mid=Math.floor((lo+hi)/2);
        return "if(Integer.compareUnsigned(k,"+hex(edges[mid])+")<=0){"+lookup(lo,mid)+"}else{"+lookup(mid+1,hi)+"}";
    }
    const router=program.length-(withEntryHook?6:3);
    const routerLines=withEntryHook?4:1;
    let dispatch;
    if(withEntryHook) {
        need(program[router]==="  static int run(Game g,int k) {" &&
            program[router+1]===entryHook && program[router+2]?.startsWith("    ") &&
            program[router+3]==="  }","unrecognized fragmented Thumb entry hook");
        dispatch=program[router+2].slice(4);
    } else {
        dispatch=/^  static int run\(Game g,int k\) \{(.*)\}$/.exec(program[router])?.[1];
    }
    const prefix="int spent=NativeStackFlashLoops.run(g,k);if(spent>0)return spent;";
    const preserve=dispatch?.startsWith(prefix)?prefix:"";
    need(dispatch===preserve+lookup(0,shards-1),"unrecognized or incorrect Program.java shard router");
    // The router must be a real top-level member, not text inside an open
    // comment, method or initializer. Preserve the full helper text untouched.
    const state={depth:1,floor:1,comment:false,escaped:false};
    for(const line of program.slice(2,router)) addBraces(state,line);
    need(state.depth===1 && !state.escaped && !state.comment,"invalid Program.java helper boundary");
    const stable=program.slice();
    stable[4]="  public static final int BLOCKS=<validated count>;";
    stable.splice(router,routerLines,"  static int run(Game g,int k) {"+preserve+"<validated shard router>}");
    const ancillary=new Map([["Program.java",hash(stable.join("\n"))]]);
    for(const name of names) {
        if(name==="Program.java" || /^JavaBlock\d+\.java$/.test(name)) continue;
        ancillary.set(name,hash(fs.readFileSync(path.join(dir,name))));
    }
    return {hash:romHash[1],keys,exact,ancillary};
}
function compareAdditiveJavaRetention(base,candidate,{fragmentedThumbRegistrationSha256,fragmentedThumbEntryHook=false}={}) {
    need(typeof fragmentedThumbEntryHook==="boolean","invalid fragmented Thumb entry hook selector");
    need(!fragmentedThumbEntryHook || fragmentedThumbRegistrationSha256!==undefined,
        "fragmented Thumb entry hook requires a pre-verified registration SHA-256");
    const before=read(base), after=read(candidate,fragmentedThumbEntryHook), allowed=[];
    if(fragmentedThumbRegistrationSha256!==undefined) {
        need(typeof fragmentedThumbRegistrationSha256==="string" &&
             /^[a-f0-9]{64}$/.test(fragmentedThumbRegistrationSha256),
             "invalid fragmented Thumb registration SHA-256");
        need(!before.ancillary.has(registration),
             "fragmented Thumb registration already exists in baseline");
        need(after.ancillary.get(registration)===fragmentedThumbRegistrationSha256,
             "candidate fragmented Thumb registration missing or SHA-256 mismatch");
        allowed.push(registration);
    }
    const result=compareDetachedDispatch(before,after);
    const retained=Object.entries(result).every(([name,values])=>
        name==="added" || !Array.isArray(values) ||
        (name==="addedAncillaryJava"?values.every(p=>allowed.includes(p)):values.length===0));
    return {...result,...(allowed.length?{approvedNewRegistration:registration}:{}),
        ...(fragmentedThumbEntryHook?{verifiedEntryHook:true}:{}),
        retained,additive:retained && result.added.length>0};
}
if(require.main===module) {
    try {
        const [base,candidate,flag,digest,entry,...rest]=process.argv.slice(2);
        need(base && candidate && !rest.length &&
            (flag===undefined || flag==="--fragmented-thumb-registration-sha256" && digest!==undefined) &&
            (entry===undefined || entry==="--fragmented-thumb-entry-hook"),
            "usage: node tools/check-additive-java-retention.js BASELINE_JAVA CANDIDATE_JAVA [--fragmented-thumb-registration-sha256 SHA256 [--fragmented-thumb-entry-hook]]");
        const result=compareAdditiveJavaRetention(base,candidate,{fragmentedThumbRegistrationSha256:digest,
            fragmentedThumbEntryHook:entry!==undefined});
        process.stdout.write(JSON.stringify(result,null,2)+"\n");
        process.exitCode=result.additive?0:1;
    } catch(error) {
        process.stderr.write("additive Java retention: "+error.message+"\n");
        process.exitCode=2;
    }
}
module.exports={compareAdditiveJavaRetention};
