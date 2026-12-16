"use strict";

const ROM = 0x08000000;

// Prove a bounded, straight-line factory tail. The caller must independently
// prove entry reachability, the incoming receiver and saved return address,
// and the type of the address point. This does not seed dispatch by itself.
function proveOwnedReturn(rom, start, end, { ownerReg, stack, allowAddressPoint }) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0xc0 ||
        end > rom.length || end <= start || (start | end) & 1 ||
        end - start > 32 || !Number.isInteger(ownerReg) || ownerReg < 1 ||
        ownerReg > 12 || !Array.isArray(stack) || stack.length > 16 ||
        stack.filter(x => x === "return").length !== 1 ||
        typeof allowAddressPoint !== "function") return null;
    const owner = Symbol("receiver"), ret = Symbol("return address");
    const r = Array(15).fill(null);
    r[ownerReg] = owner;
    let consumed = 0, publication = null;
    const pop = () => stack[consumed++] === "return" ? ret : null;
    const finish = () => consumed === stack.length && r[0] === owner ? publication : null;
    for (let p = start; p < end; p += 2) {
        const op = rom.readUInt16LE(p);
        if ((op & 0xf800) === 0x4800) {
            const q = ((p + 4) & ~3) + 4 * (op & 255);
            if (q < end || q + 4 > rom.length) return null;
            r[(op >> 8) & 7] = rom.readUInt32LE(q);
        } else if ((op & 0xffc0) === 0) {
            r[op & 7] = r[(op >> 3) & 7];
        } else if ((op & 0xff00) === 0x4600) {
            const dst = (op & 7) | ((op >> 4) & 8), src = (op >> 3) & 15;
            if (dst >= 13 || src === 13 || src === 15) return null;
            r[dst] = r[src];
        } else if ((op & 0xffc0) === 0x6000) {
            const val = r[op & 7], base = r[(op >> 3) & 7];
            if (publication || base !== owner || !Number.isInteger(val) ||
                (val & 3) || val < ROM + 0xc0 || val - ROM >= rom.length ||
                !allowAddressPoint(val)) return null;
            publication = { addressPoint: val, store: p };
        } else if ((op & 0xfe00) === 0xbc00) {
            const mask = op & 255, pc = (op & 256) !== 0;
            if (!mask && !pc) return null;
            for (let i = 0; i < 8; i++) if (mask & (1 << i)) r[i] = pop();
            if (pc) return p + 2 === end && pop() === ret ? finish() : null;
            if (consumed > stack.length) return null;
        } else if ((op & 0xff87) === 0x4700) {
            return p + 2 === end && r[(op >> 3) & 15] === ret ? finish() : null;
        } else return null;
    }
    return null;
}

module.exports = { proveOwnedReturn };
