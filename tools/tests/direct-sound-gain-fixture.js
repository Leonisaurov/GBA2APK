"use strict";
const fs = require("node:fs"), path = require("node:path");
const d = process.argv[2];
// Timer 0 clocks both FIFOs at 4096 Hz. Each signed waveform is a 1024 Hz square;
// DMA1/2 recycle one EWRAM word forever (different levels distinguish A and B).
const cases = {
    "a-left-full": 0x0204, "a-right-full": 0x0104, "a-both-full": 0x0304,
    "a-both-half": 0x0300,
    "b-left-full": 0x2008, "b-right-full": 0x1008, "b-both-full": 0x3008,
    "b-both-half": 0x3000,
    "ab-left-right": 0x120c, "ab-both-full": 0x330c, "ab-both-half-a": 0x3308,
    "mute": 0x000c,
};
for (const psg of [false, true]) for (const [name, ctrl] of Object.entries(cases)) {
    const rom = Buffer.alloc(0x4000), w = (i, v) => rom.writeUInt32LE(v >>> 0, i);
    w(0, 0xea00007e); rom[0xb2] = 0x96;
    let pc = 0x200, pool = 0x800;
    const word = v => { w(pc, v); pc += 4; };
    const load = (r, v) => {
        if (pool - pc - 8 >= 4096) throw Error("literal pool out of reach");
        word(0xe59f0000 | (r << 12) | (pool - pc - 8)); w(pool, v); pool += 4;
    };
    const store = (address, v, half = false) => {
        load(0, address); load(1, v); word(half ? 0xe1c010b0 : 0xe5801000);
    };
    const io = (off, v, half = true) => store(0x04000000 + off, v, half);
    io(0x84, 0x80);
    if (psg) {
        // Clock the combined PSG/PCM stream without routing the square tone.
        io(0x80, 0); io(0x68, 0xf080); io(0x6c, 0x8000 | 1750);
    }
    io(0x82, ctrl | 0x8800);
    for (const [ch, source, sample] of [[0, 0x02001000, 0xf0f01010], [1, 0x02001004, 0xe0e02020]]) {
        const fifo = 0xa0 + ch * 4, dma = 0xbc + ch * 12;
        store(source, sample);
        io(fifo, sample, false); io(fifo, sample, false);
        io(dma, source, false); io(dma+4, 0x04000000 + fifo, false);
        io(dma+8, 4); io(dma+10, 0xb740); // FIFO timing, fixed source/dest, word, repeat
    }
    io(0x100, 0xf000); io(0x102, 0x80);
    word(0xeafffffe);
    fs.writeFileSync(path.join(d, (psg ? "mixed-" : "timer-") + name + ".gba"), rom);
}
