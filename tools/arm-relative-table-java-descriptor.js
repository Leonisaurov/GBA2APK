"use strict";

const {createHash}=require("node:crypto");
const {stage}=require("./arm-relative-table-java-stage");
const FILE="ArmRelativeTableRegistration.java";
const hex=n=>"0x"+(n>>>0).toString(16);
const ints=values=>"new int[]{"+values.map(hex).join(",")+"}";
const kinds={"unsigned-outside":"GUARD","relative-case":"CASE","arm-branch":"BRANCH","arm-fallthrough":"CONTINUATION"};
const sha=x=>createHash("sha256").update(x).digest("hex");

// Emit only after independently deriving the stage from the original ROM
// and stock inventory. No caller-supplied transition or key authorizes emission.
function plan(rom,stock,budget){
    const proof=stage(rom,stock,budget);
    if(proof.status!=="candidate-closed-arm-table")return proof;
    const edges=proof.transitionMetadata, p=proof.proof, digest=sha(rom),
        cells=edges.find(x=>x.kind==="relative-case")?.cells;
    if(!cells?.length||!edges.every(e=>kinds[e.kind]))throw Error("Unrecognized ARM table proof");
    const entries=cells.map(c=>
        `        new Cell(${c.slot},${hex(c.address)},${c.bank},${hex(c.physicalOffset)},${hex(c.offset)},${hex(c.literal)},${hex(c.nextKey)})`);
    const rows=edges.map(e=>
        `        new Transition(${hex(e.sourceKey)},${hex(e.instruction)},${hex(e.nextKey)},${kinds[e.kind]},${e.cell?.slot??-1},${ints(e.instructions)})`);
    const src=`package com.gba2apk.game;

// Generated static proof descriptor. No guest opcode or ROM payload.
final class ArmRelativeTableRegistration {
    private ArmRelativeTableRegistration() {}
    static final int GUARD=0, CASE=1, BRANCH=2, CONTINUATION=3;
    static final String ROM_SHA256="${digest}";
    static final int CORRIDOR_KEY=${hex(p.begin)}, GUARD_PC=${hex(p.site-8)},
        LOAD_PC=${hex(p.site-4)}, DISPATCH_PC=${hex(p.site)}, FALLBACK_KEY=${hex(p.fallback)},
        INDEX_REGISTER=${p.index}, RESULT_REGISTER=${(rom.readUInt32LE(p.site-4-0x08000000)>>>12)&15}, TABLE_ADDRESS=${hex(p.table)}, TABLE_BYTES=${p.bytes};
    static final class Cell {
        final int slot, address, bank, physicalOffset, offset, literal, nextKey;
        private Cell(int slot,int address,int bank,int physicalOffset,int offset,int literal,int nextKey) {
            this.slot=slot; this.address=address; this.bank=bank; this.physicalOffset=physicalOffset;
            this.offset=offset; this.literal=literal; this.nextKey=nextKey;
        }
    }
    static final class Transition {
        final int sourceKey, instruction, nextKey, kind, slot;
        private final int[] instructions;
        private Transition(int sourceKey,int instruction,int nextKey,int kind,int slot,int[] instructions) {
            this.sourceKey=sourceKey; this.instruction=instruction; this.nextKey=nextKey;
            this.kind=kind; this.slot=slot; this.instructions=instructions;
        }
        int instructionCount() { return instructions.length; }
        int instructionAt(int index) { return instructions[index]; }
    }
    private static final Cell[] CELLS={
${entries.join(",\n")}
    };
    private static final Transition[] EDGES={
${rows.join(",\n")}
    };
    private static final int[] PRIVILEGED=${ints(proof.additions.map(b=>b.key).sort((a,b)=>a-b))};
    static int cellCount() { return CELLS.length; }
    static Cell cellAt(int slot) { return CELLS[slot]; }
    static int transitionCount() { return EDGES.length; }
    static Transition transitionAt(int index) { return EDGES[index]; }
    static int privilegedCount() { return PRIVILEGED.length; }
    static int privilegedAt(int index) { return PRIVILEGED[index]; }
}
`;
    return Object.freeze({...proof,registration:Object.freeze({file:FILE,source:src,sha256:sha(src)})});
}
module.exports={plan};
