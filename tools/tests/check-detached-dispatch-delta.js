#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { readDetachedDispatch, compareDetachedDispatch } = require("../check-detached-dispatch-delta");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "dispatch-delta-"));

function image(name, groups, options = {}) {
    const dir = path.join(temp, name);
    fs.mkdirSync(dir);
    const routes = groups.map((_,i) => "return JavaBlock" + i + ".run(g, k);");
    fs.writeFileSync(path.join(dir, "Program.java"), [
        'public static final String ROM_SHA256="' + (options.hash ?? "b".repeat(64)) + '";',
        "public static final int BLOCKS=" + (options.count ?? groups.flat().length) + ";",
        "static final boolean NO_CARTRIDGE=" + (options.detached ?? true) + ";",
        ...(options.missingRoute ? routes.slice(0,-1) : routes), ""
    ].join("\n"));
    groups.forEach((group,i) => fs.writeFileSync(path.join(dir,"JavaBlock"+i+".java"), [
        "static int run(Game g, int key) { switch (key) {",
        ...group.map((key,n) => "case " + key + ": f" + n + "(g); return " + (options.cycles?.[key] ?? 1) + ";"),
        "default: return 0; }}",
        "case 0xdead: f0(g); return 1; // outside dispatch and must not count",
        ...group.flatMap((key,n) => [
            "static void f" + n + "(Game g) { int[] R = g.R;",
            ...(options.body?.[key] ?? []), "}"
        ]),
        ""
    ].join("\n")));
    return dir;
}

try {
    const b = image("before",[["0x8000004","0x8000019"]]);
    const a = image("add",[["0x8000019"],["0x8000004","0x800001b"]]);
    const e = image("equal-count-change",[["0x8000004","0x800001b"]]);
    const cmd = path.resolve(__dirname,"../check-detached-dispatch-delta.js");
    const run = (...directories) => spawnSync(process.execPath,[cmd,...directories],{encoding:"utf8"});
    assert.deepEqual(compareDetachedDispatch(readDetachedDispatch(b),readDetachedDispatch(a)),{
        baselineCount: 2,candidateCount: 3,removed: [],added: ["0x0800001b"]
    });
    assert.equal(run(b,a).status,0);
    assert.equal(run(b,e).status,1);
    assert.deepEqual(JSON.parse(run(b,e).stdout).removed,["0x08000019"]);
    assert.equal(run(b,image("other-input",[["0x8000004"]],{hash:"a".repeat(64)})).status,2);
    assert.throws(() => readDetachedDispatch(image("duplicate",[["0x8000004"],["0x8000004"]])),/duplicate/);
    assert.throws(() => readDetachedDispatch(image("wrong-count",[["0x8000004"]],{count:2})),/BLOCKS/);
    assert.throws(() => readDetachedDispatch(image("non-detached",[["0x8000004"]],{detached:false})),/detached/);
    assert.throws(() => readDetachedDispatch(image("wrong-shards",[["0x8000004"],["0x8000005"]],{missingRoute:true})),/shards/);
    const first = "{int a=NativeShared.first(g);if(a>=0)R[0]=a;else{";
    const extra = "{int b=NativeShared.added(g,0x17);if(b>=0)R[0]=b;else{";
    const stable = image("guard-before", [["0x8000004", "0x8000019"]], {
        body: {"0x8000019": [first+" R[0]=g.rw(R[0]); }}"]}
    });
    const preserve = image("guard-addition", [["0x8000019"], ["0x8000004"]], {
        body: {"0x8000019": [extra+" "+first+" R[0]=g.rw(R[0]); }}}}"]}
    });
    const lost = image("guard-removal", [["0x8000019"], ["0x8000004"]], {
        body: {"0x8000019": [extra+" R[0]=g.rw(R[0]); }}"]}
    });
    assert.equal(run(stable,preserve,"--preserve-guard-calls").status,0);
    assert.equal(run(stable,lost).status,0); // Same key inventory is not enough.
    const dropped = run(stable,lost,"--preserve-guard-calls");
    assert.equal(dropped.status,1);
    assert.deepEqual(JSON.parse(dropped.stdout).removedGuardCalls,
        [{key:"0x08000019", call:"NativeShared.first -> R[0]", missing:1}]);
    const guardedSite = image("guard-site-before", [["0x8000004", "0x8000019"]], {
        body: {"0x8000019": [extra+" R[0]=g.rw(R[0]); }}"]}
    });
    const movedSite = image("guard-site-changed", [["0x8000019"], ["0x8000004"]], {
        body: {"0x8000019": [extra.replace("0x17", "0x19")+" R[0]=g.rw(R[0]); }}"]}
    });
    const whitespaceOnly = image("guard-site-whitespace", [["0x8000019"], ["0x8000004"]], {
        body: {"0x8000019": [extra.replace("g,0x17", "g, 0x17")+" R[0]=g.rw(R[0]); }}"]}
    });
    assert.equal(run(guardedSite,movedSite).status,0);
    const changedOperand = run(guardedSite,movedSite,"--preserve-guard-calls");
    assert.equal(changedOperand.status,1);
    assert.deepEqual(JSON.parse(changedOperand.stdout).removedGuardCalls,
        [{key:"0x08000019", call:"NativeShared.added(g,0x17) -> R[0]", missing:1}]);
    assert.equal(run(guardedSite,whitespaceOnly,"--preserve-guard-calls").status,0);
    const cast = image("guard-signed-read", [["0x8000019"], ["0x8000004"]], {
        body: {"0x8000019": [first.replace("R[0]=a", "R[0]=(short)a")+" R[0]=g.rw(R[0]); }}"]}
    });
    const signed = run(stable,cast,"--preserve-guard-calls");
    assert.equal(signed.status,0);
    assert.deepEqual(JSON.parse(signed.stdout).removedGuardCalls,[]);
    assert.deepEqual(JSON.parse(signed.stdout).changedGuardCasts,
        [{key:"0x08000019", call:"NativeShared.first -> R[0]", before:{none:1}, after:{short:1}}]);
    assert.equal(run(cast,lost,"--preserve-guard-calls").status,1);
    assert.equal(run(b,a,"--exact-blocks").status,0); // Resharding/renumbering is fine.
    assert.equal(run(b,a,"--exact-blocks","--exact-blocks").status,2);
    assert.equal(run(b,a,"--unknown").status,2);
    const exactCast=run(stable,cast,"--exact-blocks","--preserve-guard-calls");
    assert.equal(exactCast.status,1);
    assert.deepEqual(JSON.parse(exactCast.stdout).changedBlockBodies,["0x08000019"]);
    const movedCycle=image("cycle-change",[["0x8000019"],["0x8000004"]],{
        cycles:{"0x8000019":2}
    });
    assert.equal(run(b,movedCycle).status,0);
    const exactCycle=run(b,movedCycle,"--exact-blocks");
    assert.equal(exactCycle.status,1);
    assert.deepEqual(JSON.parse(exactCycle.stdout).changedBlockBodies,[]);
    assert.deepEqual(JSON.parse(exactCycle.stdout).changedCycleCosts,
        [{key:"0x08000019",before:1,after:2}]);
    const corrupt=image("truncated",[["0x8000004","0x8000019"]]);
    const lastShard=path.join(corrupt,"JavaBlock0.java");
    const damaged=fs.readFileSync(lastShard,"utf8").trimEnd().slice(0,-1);
    fs.writeFileSync(lastShard,damaged);
    assert.equal(run(b,corrupt,"--exact-blocks").status,2);
    const materialized = image("materialized",[["0x8000004","0x8000019"]]);
    const mutated = image("changed-resource",[["0x8000004","0x8000019"]]);
    const withResource = (dir,value) => fs.writeFileSync(path.join(dir,"NativeFixture.java"),
        "final class NativeFixture { static final int PIXEL = " + value + "; }\n");
    withResource(materialized,0x001f);
    withResource(mutated,0x03e0);
    assert.equal(run(materialized,mutated,"--exact-blocks").status,0);
    const resourceChange = run(materialized,mutated,"--exact-blocks","--exact-ancillary");
    assert.equal(resourceChange.status,1);
    assert.deepEqual(JSON.parse(resourceChange.stdout).changedAncillaryJava,["NativeFixture.java"]);
    assert.deepEqual(JSON.parse(resourceChange.stdout).changedBlockBodies,[]);
    assert.equal(run(materialized,materialized,"--exact-blocks","--exact-ancillary").status,0);
    assert.deepEqual(JSON.parse(run(materialized,b,"--exact-ancillary").stdout).removedAncillaryJava,
        ["NativeFixture.java"]);
    assert.deepEqual(JSON.parse(run(b,materialized,"--exact-ancillary").stdout).addedAncillaryJava,
        ["NativeFixture.java"]);
    fs.appendFileSync(path.join(mutated,"Program.java"),"static final int RESOURCE_LIMIT = 6;\n");
    assert.deepEqual(JSON.parse(run(materialized,mutated,"--exact-ancillary").stdout).changedAncillaryJava,
        ["NativeFixture.java","Program.java"]);
    const signedFirst=first.replace("R[0]=a","R[0]=(short)a");
    const nested=image("guard-signed-inherited",[["0x8000004","0x8000019"]],{
        body:{"0x8000019":[extra+" "+signedFirst+" R[0]=g.rw(R[0]); }}}}"]}
    });
    const missingNested=image("guard-signed-inherited-lost",[["0x8000019"],["0x8000004"]],{
        body:{"0x8000019":[extra+" R[0]=g.rw(R[0]); }}"]}
    });
    const reordered=image("guard-reversed",[["0x8000019"],["0x8000004"]],{
        body:{"0x8000019":[signedFirst+" "+extra+" R[0]=g.rw(R[0]); }}}}"]}
    });
    const wrapped=image("guard-extra-wrapper",[["0x8000019"],["0x8000004"]],{
        body:{"0x8000019":[first.replace("NativeShared.first","NativeShared.outer")+" "+extra+" "+
            signedFirst+" R[0]=g.rw(R[0]); }}}}}}"]}
    });
    const reversed=run(nested,reordered,"--preserve-guard-calls");
    assert.equal(reversed.status,1);
    const order=JSON.parse(reversed.stdout);
    assert.deepEqual(order.removedGuardCalls,[]);
    assert.equal(order.changedGuardOrder.length,1);
    assert.equal(order.changedGuardOrder[0].key,"0x08000019");
    assert.equal(run(nested,wrapped,"--preserve-guard-calls").status,0);
    const lostInner=run(nested,missingNested,"--preserve-guard-calls");
    assert.equal(lostInner.status,1);
    assert.deepEqual(JSON.parse(lostInner.stdout).removedGuardCalls,
        [{key:"0x08000019",call:"NativeShared.first -> R[0]",missing:1}]);
    console.log("dispatch delta: additive and equal-count displacement differentiated; malformed inputs rejected");
} finally {
    fs.rmSync(temp,{recursive:true,force:true});
}
