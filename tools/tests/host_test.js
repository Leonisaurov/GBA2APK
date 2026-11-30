#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const fixture = require("./host_fixture");
const { parseArgs } = require("node:util");
const { values: flags } = parseArgs({ options: {
  rom: { type: "string" }, profile: { type: "string" }, frames: { type: "string", default: "6" },
  blocks: { type: "string" }, workLimit: { type: "string", default: "3000000" },
  ppm: { type: "string" }, "watch-arm": { type: "string" }, keys: { type: "string" },
  sanitize: { type: "boolean" }, trace: { type: "boolean" },
}});
for (const [k, v] of Object.entries({ frames: flags.frames, blocks: flags.blocks ?? "1000",
                                      workLimit: flags.workLimit })) {
  if (!/^[1-9][0-9]*$/.test(v) || Number(v) > 0xffffffff) throw Error("Valor inválido: " + k);
}

let arm = ["1", "0"];
if (flags["watch-arm"] !== undefined) {
  const match = /^([0-9a-f]{1,8}):([0-9a-f]{1,8})$/i.exec(flags["watch-arm"]);
  if (!match || parseInt(match[1], 16) > parseInt(match[2], 16)) throw Error("Formato --watch-arm: inicio:fin en hex");
  arm = match.slice(1);
}
let inputs = "";
if (flags.keys !== undefined) {
  let last = -1;
  for (const entry of flags.keys.split(",")) {
    const m = /^(0|[1-9][0-9]*):([0-9a-f]{1,3})$/i.exec(entry);
    if (!m || Number(m[1]) <= last || Number(m[1]) >= Number(flags.frames) || parseInt(m[2], 16) > 0x3ff)
      throw Error("Formato --keys: frame:máscara hexadecimal, frames crecientes dentro de --frames");
    last = Number(m[1]);
    inputs += entry + ",";
  }
}

const root = path.resolve(__dirname, "../..");
const cpp = path.join(root, "android/cpp");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gba2apk-host-"));
const unitsName = "host_" + path.basename(tmp).replace(/[^A-Za-z0-9_]/g, "_");
const unitsDir = path.join(root, "tools/generated", unitsName);
const file = flags.rom ? path.resolve(flags.rom) : path.join(tmp, "synth.gba");
const profile = flags.profile ? path.resolve(flags.profile) :
  flags.rom ? null : path.join(__dirname, "host_profile.json");
const exe = path.join(tmp, "gba-host");

function run(bin, args, timeout) {
  const r = spawnSync(bin, args, { stdio: "inherit", timeout });
  if (r.error) throw r.error;
  if (r.status !== 0) {
    process.exitCode = r.status ?? 2;
    return false;
  }
  return true;
}

try {
  if (!flags.rom) fs.writeFileSync(file, fixture());
  const size = fs.statSync(file).size;
  if (size < 192 || size > 32 * 1024 * 1024) throw Error("Tamaño de ROM no admitido");
  const args = [path.join(root, "tools/recompiler.js"), file, flags.blocks ?? (flags.rom ? "20000" : "1000"),
    "--out", unitsName, ...(profile ? ["--profile", profile] : [])];
  if (run(process.execPath, args, 180_000)) {
    const sources = fs.readdirSync(unitsDir).filter(f => f.endsWith(".c")).sort()
      .map(f => path.join(unitsDir, f));
    if (run(process.env.CC || "cc", ["-std=gnu11", "-O0", "-DGBA_HOST_PROBE",
      ...(flags.sanitize ? ["-fsanitize=undefined", "-fno-sanitize-recover=all"] : []), "-I", cpp,
      path.join(__dirname, "host_harness.c"), path.join(cpp, "gba_runtime.c"),
      ...sources, "-o", exe], 600_000)) {
      run(exe, [file, flags.frames, flags.workLimit, flags.rom ? "0" : "1",
        flags.ppm ? path.resolve(flags.ppm) : "-", flags.trace ? "1" : "0", ...arm, inputs], 60_000);
    }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.rmSync(unitsDir, { recursive: true, force: true });
  fs.rmSync(unitsDir + "_stamp.json", { force: true });
}
