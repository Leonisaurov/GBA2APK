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

// Check direct initialization stores between an already established allocation
// and a return tail. Calls are allowed only by the caller's independently
// checked ABI/effect summary; this routine neither infers nor trusts callees
// implicitly. All other control flow, memory loads and stack access reject.
function proveOwnedInitialization(rom, start, end, { ownerReg, bytes, allowCall, ownerInR0 = false, sizeReg = null }) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0xc0 ||
        end > rom.length || end < start || (start | end) & 1 || end - start > 1024 ||
        !Number.isInteger(ownerReg) || ownerReg < 4 || ownerReg > 11 ||
        !Number.isInteger(bytes) || bytes < 4 || bytes > 0x10000 ||
        typeof allowCall !== "function" ||
        sizeReg !== null && (!Number.isInteger(sizeReg) || sizeReg < 1 || sizeReg > 11 || sizeReg === ownerReg)) return null;
    const at = n => ({ ownedOffset: n });
    const owned = v => v != null && typeof v === "object";
    const r = Array(13).fill(null), stores = [], calls = [], words = new Map();
    r[ownerReg] = at(0);
    if (ownerInR0 === true) r[0] = at(0);
    if (sizeReg !== null) r[sizeReg] = bytes;
    const add = (v, step) => {
        if (!Number.isInteger(step)) return null;
        if (owned(v)) return at(v.ownedOffset + step);
        return Number.isInteger(v) ? (v + step) >>> 0 : null;
    };
    for (let p = start; p < end; p += 2) {
        const op = rom.readUInt16LE(p), rd = op & 7, rn = (op >> 3) & 7;
        if ((op & 0xf800) === 0x4800) {
            const q = ((p + 4) & ~3) + 4 * (op & 255);
            if (q < end || q + 4 > rom.length) return null;
            r[(op >> 8) & 7] = rom.readUInt32LE(q);
        } else if ((op & 0xf800) === 0) {
            const bits = (op >> 6) & 31;
            r[rd] = bits === 0 ? r[rn] : Number.isInteger(r[rn]) ? (r[rn] << bits) >>> 0 : null;
        } else if ((op & 0xff00) === 0x4600) {
            const dst = rd | ((op >> 4) & 8), src = (op >> 3) & 15;
            if (dst > 12 || src > 12) return null;
            r[dst] = r[src];
        } else if ((op & 0xe000) === 0x2000) {
            const reg = (op >> 8) & 7, imm = op & 255, kind = (op >> 11) & 3;
            if (kind === 0) r[reg] = imm;
            else if (kind >= 2) r[reg] = add(r[reg], kind === 2 ? imm : -imm);
        } else if ((op & 0xf800) === 0xf000) {
            if (p + 4 > end) return null;
            const lo = rom.readUInt16LE(p + 2);
            if ((lo & 0xf800) !== 0xf800) return null;
            const target = p + 4 + ((op << 21) >> 9) + 2 * (lo & 2047);
            const args = r.slice(0, 4).map(v => owned(v) ? { ...v } : v);
            if (target < 0xc0 || target + 2 > rom.length || target >= start && target < end ||
                !allowCall({ site: p, target, args, wordAt: offset => {
                    const v = words.get(offset);
                    return owned(v) ? { ...v } : v;
                } })) return null;
            calls.push({ site: p, target });
            // A permitted call's effect summary cannot confer freshness on
            // another call site: require a new direct word store.
            words.clear();
            r.fill(null, 0, 4);
            r[12] = null;
            p += 2;
        } else {
            const immKind = (op & 0xf800);
            const regKind = (op & 0xfe00);
            const width = immKind === 0x6000 || regKind === 0x5000 ? 4
                : immKind === 0x8000 || regKind === 0x5200 ? 2
                : immKind === 0x7000 || regKind === 0x5400 ? 1 : 0;
            if (!width) return null;
            const indexed = (op & 0xf000) === 0x5000;
            const step = indexed ? r[(op >> 6) & 7] : ((op >> 6) & 31) * width;
            const address = add(r[rn], step);
            if (!owned(address) || !Number.isSafeInteger(address.ownedOffset) ||
                address.ownedOffset < 0 || address.ownedOffset + width > bytes ||
                address.ownedOffset % width !== 0) return null;
            const offset = address.ownedOffset;
            for (const q of words.keys()) if (q < offset + width && q + 4 > offset) words.delete(q);
            if (width === 4) words.set(offset, r[rd]);
            stores.push({ site: p, offset, width });
        }
    }
    return owned(r[ownerReg]) && r[ownerReg].ownedOffset === 0 ? { stores, calls } : null;
}

// A straight-line Thumb tail consumer, entered with the freshly published
// receiver in r0. The caller must prove that this exact entry is reached
// directly with that value, without intervening effects. No implicit memory
// reads, writes, calls or control-flow joins are admitted here.
function proveOwnedTailDispatch(rom, start, end, {
    publication, slot, allowAddressPoint, allowTarget,
}) {
    const point = publication?.addressPoint;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0xc0 ||
        end > rom.length || end <= start || ((start | end) & 1) || end - start > 32 ||
        !Number.isInteger(point) || point < ROM + 0xc0 || (point & 3) ||
        !Number.isInteger(slot) || slot < 0 || slot > 124 || (slot & 3) ||
        typeof allowAddressPoint !== "function" || typeof allowTarget !== "function") return null;
    const tableWord = point - ROM + slot;
    if (tableWord + 4 > rom.length || !allowAddressPoint(point, slot)) return null;

    const owner = Symbol("receiver"), entry = Symbol("slot");
    const table = Object.freeze({ displacement: 0 });
    const r = Array(13).fill(null);
    r[0] = owner;
    let receiverLoad, slotLoad;
    for (let p = start; p < end; p += 2) {
        const op = rom.readUInt16LE(p), dst = op & 7, src = (op >> 3) & 7;
        if ((op & 0xffc0) === 0) {
            r[dst] = r[src];
        } else if ((op & 0xff00) === 0x4600) {
            const d = dst | ((op >> 4) & 8), a = (op >> 3) & 15;
            if (d >= 13 || a >= 13) return null;
            r[d] = r[a];
        } else if ((op & 0xf800) === 0x2000) {
            r[(op >> 8) & 7] = op & 255;
        } else if ((op & 0xf800) === 0x3000) {
            const d = (op >> 8) & 7, value = r[d];
            // Only an alias of the validated, immutable address point
            // may move. Never admit arithmetic on the live receiver.
            if (!value || !Number.isInteger(value.displacement)) return null;
            const displacement = value.displacement + (op & 255);
            if (displacement > slot || (displacement & 3)) return null;
            r[d] = Object.freeze({ displacement });
        } else if ((op & 0xf800) === 0x6800 || (op & 0xfe00) === 0x5800) {
            const indexed = (op & 0xf800) !== 0x6800;
            const offset = indexed ? r[(op >> 6) & 7] : ((op >> 6) & 31) * 4;
            if (!Number.isInteger(offset)) return null;
            if (r[src] === owner && offset === 0 && receiverLoad === undefined) {
                receiverLoad = p;
                r[dst] = table;
            } else if (r[src]?.displacement + offset === slot && slotLoad === undefined) {
                slotLoad = p;
                r[dst] = entry;
            } else return null;
        } else if ((op & 0xff87) === 0x4700) {
            if (p + 2 !== end || r[(op >> 3) & 15] !== entry || r[0] !== owner) return null;
            const target = rom.readUInt32LE(tableWord);
            // ARM-state targets are deliberately outside this proof.
            const code = target - ROM - 1;
            if (!(target & 1) || code < 0xc0 || code + 2 > rom.length ||
                code >= start && code < end || !allowTarget(target)) return null;
            return { addressPoint: point, slot, target, receiverLoad, slotLoad, dispatch: p };
        } else return null;
    }
    return null;
}

// Join a validated factory return to a validated tail consumer. This local
// proof is scoped to the exact BL entry and return continuation: callers must
// still demonstrate how that entry is reached and account for other entries
// and asynchronous effects before lowering a real dispatch site.
function proveOwnedCallToTailDispatch(rom, start, end, {
    consumer, consumerEnd, proveFactory, slot, allowAddressPoint, allowTarget,
}) {
    if (![start, end, consumer, consumerEnd].every(Number.isInteger) ||
        start < 0xc0 || ((start | end | consumer | consumerEnd) & 1) ||
        end - start < 4 || end - start > 32 || end > rom.length ||
        consumer < 0xc0 || consumerEnd <= consumer || consumerEnd > rom.length ||
        consumer < end && consumerEnd > start || typeof proveFactory !== "function") return null;

    const hi = rom.readUInt16LE(start), lo = rom.readUInt16LE(start + 2);
    if ((hi & 0xf800) !== 0xf000 || (lo & 0xf800) !== 0xf800) return null;
    const continuation = start + 4;
    const factory = continuation + ((hi << 21) >> 9) + 2 * (lo & 2047);
    if (factory < 0xc0 || factory + 2 > rom.length ||
        factory >= start && factory < end ||
        factory >= consumer && factory < consumerEnd) return null;
    // After BL only r0 carries the newly returned receiver. MOV/LSL #0 are
    // allowed as value copies; all memory access, unknown operations and
    // conditional control flow (which could use updated flags) are refused.
    const r = Array(13).fill(false);
    r[0] = true;
    let destination = end;
    for (let p = continuation; p < end; p += 2) {
        const op = rom.readUInt16LE(p), rd = op & 7, rs = (op >> 3) & 7;
        if ((op & 0xffc0) === 0) {
            r[rd] = r[rs];
        } else if ((op & 0xff00) === 0x4600) {
            const d = rd | ((op >> 4) & 8), a = (op >> 3) & 15;
            if (d >= 13 || a >= 13) return null;
            r[d] = r[a];
        } else if ((op & 0xf800) === 0xe000 && p + 2 === end) {
            destination = p + 4 + ((op << 21) >> 20);
        } else return null;
    }
    if (!r[0] || destination !== consumer) return null;
    const publication = proveFactory({ factory, call: start, continuation });
    const dispatch = proveOwnedTailDispatch(rom, consumer, consumerEnd, {
        publication, slot, allowAddressPoint, allowTarget,
    });
    return dispatch ? { factory, continuation, consumer, ...dispatch } : null;
}

module.exports = { proveOwnedReturn, proveOwnedInitialization, proveOwnedTailDispatch, proveOwnedCallToTailDispatch };
