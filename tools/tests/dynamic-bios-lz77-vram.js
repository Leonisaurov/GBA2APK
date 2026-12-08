"use strict";

// Guest-written literal LZ77 packets, exercised through SWI 0x12 and the
// detached Java recompiler. The offline reference is the checked-in mGBA
// HLE test experiments/vram-lz77-rhino/{check.sh,swi12-boundary.s}: source
// there was ROM. Here only its consumed-byte offset and aligned VRAM
// outcomes are compared. This does not rerun mGBA or assert R2/R3 parity.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");

const root = process.env.GBA_LZ_TEST_ROOT || path.resolve(__dirname, "../..");
const referenceMode = process.argv.includes("--expect-reference");
const BASE = 0x08000000;
const DST = 0x06000602;
const INITIAL_LEFT = 0x66554433, INITIAL_RIGHT = 0xbbaa9988;
const PACKET_LITERALS = 0x627bad00;
const layouts = [
    { thumb: false, entry: 0xc0, pool: 0x1e4, src: 0x02003240 },
    { thumb: true, entry: 0x15a, pool: 0x1c4, src: 0x03001960 },
];

function build(layout, length) {
    const rom = Buffer.alloc(0x400, 0xff);
    const { entry, pool, src, thumb } = layout;
    const word = (at, value) => rom.writeUInt32LE(value >>> 0, at);
    const half = (at, value) => rom.writeUInt16LE(value, at);
    const branch = (from, to) => 0xea000000 | ((to - from - 8) >> 2) & 0xffffff;
    word(0, branch(0, 0xc0));
    rom[0xb2] = 0x96;
    if (thumb) {
        word(0xc0, 0xe59f6000);              // LDR r6, [pc]
        word(0xc4, 0xe12fff16);              // BX r6
        word(0xc8, BASE + entry + 1);
    }

    // Keep the parameters in separate literal slots, not a contiguous ROM
    // resource; guest instructions build both words in initially empty RAM.
    const values = [[0, src], [1, DST], [4, 0x10 + length * 256], [5, PACKET_LITERALS]];
    let at = entry, slot = pool;
    for (const [rd, value] of values) {
        const pc = thumb ? (at + 4) & ~3 : at + 8;
        const disp = slot - pc;
        if (thumb) {
            assert.ok(disp >= 0 && disp % 4 === 0 && disp <= 1020);
            half(at, 0x4800 | (rd << 8) | (disp >>> 2)); at += 2;
        } else {
            assert.ok(disp >= 0 && disp <= 4095);
            word(at, 0xe59f0000 | (rd << 12) | disp); at += 4;
        }
        word(slot, value); slot += 8;
    }
    if (thumb) {
        for (const ins of [0x6004, 0x6045, 0x2255, 0x23a6, 0xdf12, 0x271b, 0xdf03, 0xe7fe]) {
            half(at, ins); at += 2;
        }
    } else {
        for (const ins of [0xe5804000, 0xe5805004, 0xe3a02055, 0xe3a030a6, 0xef120000, 0xe3a0701b, 0xef030000, 0xeafffffe]) {
            word(at, ins); at += 4;
        }
    }
    return rom;
}

function run(bin, args) {
    const r = spawnSync(bin, args, { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    if (r.error) throw r.error;
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout;
}
const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, "bin", "java") : "java";
const sources = dir => fs.readdirSync(dir).filter(n => n.endsWith(".java")).map(n => path.join(dir, n));

function probe(layout, length, temp) {
    const tag = (layout.thumb ? "thumb" : "arm") + length;
    const dir = path.join(temp, tag), gen = path.join(dir, "gen"), cls = path.join(dir, "classes");
    fs.mkdirSync(cls, { recursive: true });
    const cart = path.join(dir, "input.gba"), src = path.join(dir, "VramLzProbe.java");
    fs.writeFileSync(cart, build(layout, length));
    run(process.execPath, ["tools/recompiler.js", cart, "96", "--profile", "tools/profile-empty.json",
        "--java-dir", gen, "--no-cartridge"]);
    fs.unlinkSync(cart);
    fs.writeFileSync(src, `
package com.gba2apk.game;
public final class VramLzProbe {
    private static void eq(int actual, int expected, String what) {
        if(actual != expected) throw new AssertionError(what + ": got 0x" + Integer.toHexString(actual) +
            ", expected 0x" + Integer.toHexString(expected));
    }
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE) throw new AssertionError("detached policy");
        Game g = new Game(new byte[0]);
        int src = ${layout.src}, dst = ${DST};
        eq(g.rw(src), 0, "header must start empty");
        eq(g.rw(src+4), 0, "literal word must start empty");
        g.ww(dst-2, ${INITIAL_LEFT});
        g.ww(dst+2, ${INITIAL_RIGHT|0});
        g.ww(dst-6, 0x11223344);
        g.ww(dst+6, 0x1234abcd);
        g.stepLogicFrame(256);
        eq(g.R[7], 0x1b, "post-SWI continuation marker");
        eq(g.CPSR & 32, ${layout.thumb ? 32 : 0}, "ISA mode");
        eq(g.rw(src), ${0x10 + length * 256}, "guest-built header");
        eq(g.rw(src+4), ${PACKET_LITERALS}, "guest-built literals");
        eq(g.rw(dst-6), 0x11223344, "adjacent left guard");
        eq(g.rw(dst+6), 0x1234abcd, "adjacent right guard");
        System.out.printf("%08x %08x %08x %08x %08x %08x%n", g.rw(dst-2), g.rw(dst+2),
            g.R[0], g.R[1], g.R[2], g.R[3]);
    }
}
`);
    run(java, ["-Xmx260m", "-XX:ActiveProcessorCount=1", "-m", "jdk.compiler/com.sun.tools.javac.Main",
        "-source", "8", "-target", "8", "-d", cls, ...sources(gen),
        ...sources(path.join(root, "java/src/com/gba2apk/game")), src]);
    const text = run(java, ["-Xmx128m", "-cp", cls, "com.gba2apk.game.VramLzProbe"]).trim();
    assert.match(text, /^(?:[0-9a-f]{8} ){5}[0-9a-f]{8}$/);
    const actual = text.split(" ").map(n => parseInt(n, 16));
    const reference = [length === 1 ? INITIAL_LEFT : 0x7bad4433,
        INITIAL_RIGHT, layout.src + 5 + length, DST + length];
    const stock = [length === 1 ? 0x00ad4433 : 0x7bad4433,
        length === 3 ? 0xbbaa0062 : INITIAL_RIGHT, layout.src, DST];
    assert.deepEqual(actual.slice(0, 4), referenceMode ? reference : stock, tag);
    if (!referenceMode) {
        assert.notDeepEqual(stock, reference, tag + " documented difference");
        if (length === 2) assert.deepEqual(stock.slice(0, 2), reference.slice(0, 2), tag + " output control");
    }
    console.log(tag + " " + text + " (R2/R3 are observations, initialized to 55/a6)");
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "gba-dynamic-lz77-"));
try {
    for (const layout of layouts) for (const length of [1, 2, 3]) probe(layout, length, temp);
    console.log(referenceMode ? "six detached observations match aligned mGBA HLE vectors" :
        "six exact stock differences; lengths 1/3 change odd tail, all lengths fail R0/R1 advancement");
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
