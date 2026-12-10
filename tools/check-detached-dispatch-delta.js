#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");

const start = /^\s*static int run\(Game g, int key\) \{ switch \(key\) \{\s*$/;
const stop = /^\s*default: return 0; \}\}\s*$/;
const dispatch = /^\s*case (0x[0-9a-fA-F]{1,8}): (f\d+)\(g\); return (\d+);\s*$/;
const bodyStart = /^static void (f\d+)\(Game g\) \{ int\[\] R = g\.R;$/;
const guard = /\bint (\w+)=(Native\w+\.\w+)\(g(?:,([^()\r\n]+))?\);\s*if\(\1>=0\)R\[(\d+)\]=(?:\((byte|short|char|int)\))?\1;else\{/g;

function readGuardCalls(lines, offset, methods, guards, file) {
    let body;
    const seen = new Set();
    for (const line of lines.slice(offset)) {
        const m = bodyStart.exec(line);
        if (m) {
            if (body !== undefined || !methods.has(m[1]) || seen.has(m[1]))
                throw new Error("unrecognized guard method in " + file);
            seen.add(m[1]);
            body = {counts:new Map(), order:[]};
            guards.set(methods.get(m[1]), body);
        } else if (body !== undefined && line === "}") body = undefined;
        else if (body !== undefined && !line.trimStart().startsWith("/*")) {
            for (const match of line.matchAll(guard)) {
                // Many guards distinguish the original reader by a literal
                // site or row operand. An equal number of calls to the same
                // method is not preservation if those operands changed.
                const operands = match[3]?.split(",").map(arg => arg.trim()).join(",") ?? "";
                const call = match[2] + (operands ? "(g," + operands + ")" : "") + " -> R[" + match[4] + "]";
                const cast = match[5] ?? "none", variants = body.counts.get(call) ?? new Map();
                variants.set(cast, (variants.get(cast) ?? 0) + 1);
                body.counts.set(call, variants);
                body.order.push(call);
            }
        }
    }
    if (body !== undefined || seen.size !== methods.size)
        throw new Error("generated guard methods missing or truncated in " + file);
}
// Only compare the emitter's format, not arbitrary Java source. Relative
// branch order and cast spellings are intentionally not normalized.
function readExactBodies(lines, offset, methods, exact, file) {
    let entry, body;
    const seen = new Set();
    for (const line of lines.slice(offset)) {
        const declaration = bodyStart.exec(line);
        if (declaration) {
            const name = declaration[1];
            if (body || !methods.has(name) || seen.has(name)) {
                throw new Error("ambiguous generated block body in " + file);
            }
            seen.add(name);
            entry = methods.get(name);
            body = [];
        } else if (body && line === "}") {
            exact.set(entry.key, {cycles: entry.cycles, body: digest(body.join("\n"))});
            body = undefined;
        } else if (body) {
            body.push(line);
        }
    }
    if (body || seen.size !== methods.size) {
        throw new Error("generated block bodies missing or truncated in " + file);
    }
}
const digest = data => crypto.createHash("sha256").update(data).digest("hex");

const keyText = key => "0x" + key.toString(16).padStart(8, "0");

function readDetachedDispatch(dir, preserveGuards = false, exactBlocks = false, exactAncillary = false) {
    const program = fs.readFileSync(path.join(dir, "Program.java"), "utf8");
    const count = /^\s*public static final int BLOCKS=(\d+);\s*$/m.exec(program);
    const hash = /^\s*public static final String ROM_SHA256="([0-9a-f]{64})";\s*$/m.exec(program);
    if (!count || !hash || !/^\s*(?:public )?static final boolean NO_CARTRIDGE=true;\s*$/m.test(program)) {
        throw new Error("not a recognized detached Program.java");
    }

    const generated = fs.readdirSync(dir).sort();
    const files = generated.filter(name => /^JavaBlock\d+\.java$/.test(name));
    const ancillary = exactAncillary ? new Map() : null;
    if (ancillary) for (const name of generated) {
        // Program contains startup/resource constants and the dispatch router.
        // Native helpers contain materialized data and logic. Keep both
        // byte-exact; resharding may legitimately change Program but cannot
        // be treated as an exact package comparison.
        if (!name.endsWith(".java") || /^JavaBlock\d+\.java$/.test(name)) continue;
        const file = path.join(dir, name);
        if (!fs.lstatSync(file).isFile()) throw new Error("invalid generated Java file " + name);
        ancillary.set(name, digest(fs.readFileSync(file)));
    }
    const routed = new Set(Array.from(program.matchAll(/\b(JavaBlock\d+)\.run\(g, k\)/g),
        match => match[1] + ".java"));
    if (!files.length || files.length !== routed.size || files.some(file => !routed.has(file))) {
        throw new Error("Program dispatch shards and files do not match");
    }

    const keys = new Set(), guards = preserveGuards ? new Map() : null;
    const exact = exactBlocks ? new Map() : null;
    for (const file of files) {
        const lines = fs.readFileSync(path.join(dir, file), "utf8").split(/\r?\n/);
        const a = lines.findIndex(line => start.test(line));
        const b = lines.findIndex((line, i) => i > a && stop.test(line));
        if (a < 0 || b < a + 2) throw new Error("missing dispatch switch in " + file);
        const methods = new Map(), exactMethods = new Map();
        for (const line of lines.slice(a + 1, b)) {
            const entry = dispatch.exec(line);
            if (!entry) throw new Error("unrecognized dispatch entry in " + file);
            const key = Number(entry[1]);
            if (keys.has(key)) throw new Error("duplicate generated dispatch key " + keyText(key));
            keys.add(key);
            if (exact) {
                const cycles = Number(entry[3]);
                if (!Number.isSafeInteger(cycles) || exactMethods.has(entry[2])) {
                    throw new Error("ambiguous generated block or invalid cycle cost in " + file);
                }
                exactMethods.set(entry[2], {key, cycles});
            }
            if (guards) {
                if (methods.has(entry[2])) throw new Error("ambiguous generated method in " + file);
                methods.set(entry[2], key);
            }
        }
        if (guards) readGuardCalls(lines, b + 1, methods, guards, file);
        if (exact) readExactBodies(lines, b + 1, exactMethods, exact, file);
    }
    if (keys.size !== Number(count[1])) throw new Error("Program.BLOCKS does not match emitted keys");
    return { hash: hash[1], keys, ...(guards ? {guards} : {}), ...(exact ? {exact} : {}), ...(ancillary ? {ancillary} : {}) };
}

function compareDetachedDispatch(before, after) {
    if (before.hash !== after.hash) throw new Error("cannot compare different source cartridges");
    const difference = (a,b) => [...a].filter(key => !b.has(key)).sort((x,y) => x-y).map(keyText);
    const result = {
        baselineCount: before.keys.size, candidateCount: after.keys.size,
        removed: difference(before.keys, after.keys), added: difference(after.keys, before.keys)
    };
    if (Boolean(before.guards) !== Boolean(after.guards)) throw new Error("inconsistent guard inventory");
    if (before.guards) {
        result.removedGuardCalls = [];
        result.changedGuardCasts = [];
        result.changedGuardOrder = [];
        const total = counts => [...counts.values()].reduce((n,v) => n+v, 0);
        const show = counts => Object.fromEntries([...counts].sort(([a],[b]) => a.localeCompare(b)));
        for (const key of [...before.keys].sort((a,b) => a-b)) {
            if (!after.keys.has(key)) continue; // Already a lost dispatch key.
            const oldBody=before.guards.get(key), newBody=after.guards.get(key);
            let removed=false;
            for (const [call, prior] of oldBody.counts) {
                const current = newBody.counts.get(call) ?? new Map();
                const missing = total(prior)-total(current);
                if (missing > 0) {
                    result.removedGuardCalls.push({key:keyText(key), call, missing});
                    removed=true;
                }
                else if ([...prior].some(([cast,n]) => (current.get(cast)??0)<n))
                    result.changedGuardCasts.push({key:keyText(key), call, before:show(prior), after:show(current)});
            }
            // Adding an outer guard or suffix is fine. Earlier guards
            // must keep relative source order within the same native key.
            // This is a syntactic diagnostic, not branch-semantic proof.
            if (!removed && oldBody.order.length>1) {
                let retained=0;
                for (const call of newBody.order) if (call===oldBody.order[retained]) retained++;
                if (retained < oldBody.order.length)
                    result.changedGuardOrder.push({key:keyText(key),before:oldBody.order,after:newBody.order});
            }
        }
    }
    if (Boolean(before.exact) !== Boolean(after.exact)) throw new Error("inconsistent exact block inventory");
    if (before.exact) {
        result.changedBlockBodies = [];
        result.changedCycleCosts = [];
        for (const key of [...before.keys].sort((a,b) => a-b)) {
            if (!after.keys.has(key)) continue;
            const a = before.exact.get(key), b = after.exact.get(key);
            if (a.body !== b.body) result.changedBlockBodies.push(keyText(key));
            if (a.cycles !== b.cycles) {
                result.changedCycleCosts.push({key:keyText(key),before:a.cycles,after:b.cycles});
            }
        }
    }
    if (Boolean(before.ancillary) !== Boolean(after.ancillary)) throw new Error("inconsistent ancillary Java inventory");
    if (before.ancillary) {
        result.removedAncillaryJava = [...before.ancillary.keys()].filter(n => !after.ancillary.has(n));
        result.addedAncillaryJava = [...after.ancillary.keys()].filter(n => !before.ancillary.has(n));
        result.changedAncillaryJava = [...before.ancillary.keys()].filter(n =>
            after.ancillary.has(n) && before.ancillary.get(n) !== after.ancillary.get(n));
    }
    return result;
}

if (require.main === module) {
    try {
        const [base, candidate, ...options] = process.argv.slice(2);
        const guards = options.includes("--preserve-guard-calls");
        const exact = options.includes("--exact-blocks");
        const ancillary = options.includes("--exact-ancillary");
        if (!base || !candidate || options.length !== Number(guards)+Number(exact)+Number(ancillary)) {
            throw new Error("usage: node tools/check-detached-dispatch-delta.js BASELINE_JAVA CANDIDATE_JAVA [--preserve-guard-calls] [--exact-blocks] [--exact-ancillary]");
        }
        const result = compareDetachedDispatch(...[base,candidate].map(p => readDetachedDispatch(p, guards, exact, ancillary)));
        process.stdout.write(JSON.stringify(result, null, 2) + "\n");
        process.exitCode = (result.removed.length || result.removedGuardCalls?.length || result.changedGuardOrder?.length ||
            result.changedBlockBodies?.length || result.changedCycleCosts?.length ||
            result.removedAncillaryJava?.length || result.addedAncillaryJava?.length ||
            result.changedAncillaryJava?.length) ? 1 : 0;
    } catch (error) {
        process.stderr.write("dispatch delta: " + error.message + "\n");
        process.exitCode = 2;
    }
}
module.exports = {readDetachedDispatch, compareDetachedDispatch};
