"use strict";

// Prototype proof over a CLOSED normalized CFG, not a decoder or ROM scanner.
// All memory-effect aliases must appear explicitly as queue ops or bounded access.
const widths = { head: 4, tail: 4, count: 4, used: 4, limit: 4 };
const scalar = Object.keys(widths);
function verify(g) {
  const deny = reason => ({ ok: false, reason });
  const { base, capacity, stride, budget, entry, roles, blocks } = g;
  if (!Number.isInteger(capacity) || capacity < 2 || capacity > 64 ||
      (capacity & (capacity - 1))) return deny("capacity");
  if (stride !== 12) return deny("stride");
  const records = capacity * stride, bytes = records + 20, mask = capacity - 1;
  if (!Number.isInteger(base) || base < 0x02000000 || (base & 3) ||
      base + bytes > 0x02040000) return deny("queue range");
  if (!Number.isInteger(budget) || budget < 1 || budget > 0x7fffffff)
    return deny("budget");
  const ids = new Set([roles.init, roles.dispatch, roles.pushCheck, roles.push,
    roles.drainCheck, roles.drain]);
  if (ids.size !== 6 || !blocks.has(entry) ||
      [...ids].some(id => !blocks.has(id))) return deny("missing or overlapping roles");
  const field = name => base + records + scalar.indexOf(name) * 4;
  const read = name => ["load", field(name), widths[name], name];
  const write = (name, value) => ["store", field(name), widths[name], value];
  const init = Array.from({ length: records / 4 }, (_, i) =>
    ["store", base + i * 4, 4, 0]).concat(scalar.map(
    name => write(name, name === "limit" ? budget : 0)));
  const record = (op, index, names) => names.map(([off, w, value]) =>
    [op, base, stride, index, off, w, value]);
  const fields = [[0,4,"source"],[4,4,"destination"],[8,2,"units"],[10,1,"mode"]];
  const expected = new Map([
    [roles.init, init],
    [roles.dispatch, []],
    [roles.pushCheck, [read("count"), read("used"), read("limit"),
      ["guard-enqueue", capacity, "count", "used", "limit", "cost"]]],
    [roles.push, [read("tail"), ...record("store-indexed", "tail", fields),
      write("tail", ["wrap-inc", "tail", mask]), write("count", ["inc", "count"]),
      write("used", ["add", "used", "cost"])]],
    [roles.drainCheck, [read("count"), ["guard-nonempty", "count"]]],
    [roles.drain, [read("head"), ...record("load-indexed", "head", fields),
      ["dma3-transfer", "source", "destination", "units", "mode", "bounded-disjoint-queue"],
      write("head", ["wrap-inc", "head", mask]), write("count", ["dec", "count"]),
      write("used", ["subtract-checked-cost", "used"])]]
  ]);
  const flow = new Map([
    [roles.init, [roles.dispatch]],
    [roles.dispatch, [roles.pushCheck, roles.drainCheck]],
    [roles.pushCheck, [roles.push, roles.dispatch]], // guarded success edge first
    [roles.push, [roles.dispatch]],
    [roles.drainCheck, [roles.drain, roles.dispatch]],
    [roles.drain, [roles.dispatch]]
  ]);
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const [id, b] of blocks) {
    if (!Array.isArray(b.ops) || !Array.isArray(b.next) ||
        b.next.some(n => !blocks.has(n))) return deny("malformed CFG");
    if (expected.has(id)) {
      if (!eq(b.ops, expected.get(id))) return deny("role mismatch: " + id);
      if (!eq(b.next, flow.get(id))) return deny("invalid role edges: " + id);
    } else {
      for (const op of b.ops) {
        const [kind, addr, width] = op;
        // Reject mirrors, unidentified addresses, escapes and unknown DMA effects.
        // This slice only admits known non-queue, canonical EWRAM accesses.
        if (op.length !== 3 || !["other-load", "other-store"].includes(kind) ||
            ![1,2,4].includes(width) || !Number.isInteger(addr) ||
            addr < 0x02000000 || addr + width > 0x02040000 || addr % width ||
            (addr < base + bytes && base < addr + width)) return deny("alias/unknown");
      }
    }
  }
  function reachable(skip) {
    const seen = new Set(), todo = [entry];
    while (todo.length) {
      const id = todo.pop();
      if (id === skip || seen.has(id)) continue;
      seen.add(id);
      todo.push(...blocks.get(id).next);
    }
    return seen;
  }
  const all = reachable(), bypass = reachable(roles.init);
  if (all.size !== blocks.size || [...ids].some(id => !all.has(id)) ||
      [...ids].some(id => id !== roles.init && bypass.has(id)) ||
      [...blocks.values()].some(b => b.next.includes(entry)))
    return deny("init not dominant or non-closed CFG");
  return { ok: true, schema: { base, capacity, stride, bytes, budget,
    // Only typed u32 writes, not an arbitrary source byte range.
    initialWords: init.map(([,address,width,value]) => ({address,width,value})) } };
}
module.exports = { verify };
