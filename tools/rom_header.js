#!/usr/bin/env node
// Analisis basico del header de un ROM GBA.
const fs = require("fs");
const crypto = require("crypto");

function main(filePath) {
  const data = fs.readFileSync(filePath);
  const sha = crypto.createHash("sha256").update(data).digest("hex");

  console.log("Archivo:", filePath.split(/[\\/]/).pop());
  console.log("Tamanio:", data.length, "bytes", `(${(data.length / 1024 / 1024).toFixed(2)} MiB)`);
  console.log("SHA256:", sha.toUpperCase());
  console.log();

  const title = data.slice(0xA0, 0xAC);
  const gameCode = data.slice(0xAC, 0xB0);
  const maker = data.slice(0xB0, 0xB2);
  const fixed = data[0xB2];
  const unit = data[0xB3];
  const devType = data[0xB4];

  console.log("=== Header GBA ===");
  console.log("Entry point:", data.slice(0, 4).toString("hex"));
  console.log("Titulo (raw):", title.toString("hex"));
  console.log("Titulo (str):", title.toString("ascii").replace(/\x00/g, "").trim());
  console.log("Game code:", gameCode.toString("ascii"));
  console.log("Maker code:", maker.toString("ascii"));
  console.log("Fixed value (0xB2, debe ser 0x96):", "0x" + fixed.toString(16).padStart(2, "0"));
  console.log("Unit code (0xB3, 0x00=GBA):", "0x" + unit.toString(16).padStart(2, "0"));
  console.log("Device type (0xB4):", "0x" + devType.toString(16).padStart(2, "0"));
  console.log();

  console.log("Hex dump 0xA0-0xBF:");
  for (let off = 0xA0; off < 0xC0; off += 16) {
    const chunk = data.slice(off, off + 16);
    const hexs = Array.from(chunk).map(b => b.toString(16).padStart(2, "0").toUpperCase()).join(" ");
    const asc = Array.from(chunk).map(b => (b >= 32 && b < 127) ? String.fromCharCode(b) : ".").join("");
    console.log(`  ${off.toString(16).toUpperCase().padStart(4, "0")}: ${hexs.padEnd(47)} ${asc}`);
  }

  console.log();
  console.log("Byte 0xBC:", "0x" + data[0xBC].toString(16).padStart(2, "0"),
    "0xBD:", "0x" + data[0xBD].toString(16).padStart(2, "0"),
    "0xBE:", "0x" + data[0xBE].toString(16).padStart(2, "0"),
    "0xBF:", "0x" + data[0xBF].toString(16).padStart(2, "0"));

  // Formula correcta (nocash GBATEK): chk=0; for i=0xA0..0xBC: chk-=data[i]; chk=(chk-0x19)&0xFF
  let chk = 0;
  for (let i = 0xA0; i <= 0xBC; i++) chk = (chk - data[i]) & 0xFF;
  const expected = (chk - 0x19) & 0xFF;
  const s = Array.from(data.slice(0xA0, 0xBD)).reduce((a, b) => a + b, 0);
  console.log(`Suma bytes 0xA0..0xBC: ${s} (mod256=${s & 0xFF})`);
  console.log(`Complement check esperado (GBATEK): 0x${expected.toString(16).padStart(2, "0")}`);
  console.log(`Complement check actual en 0xBD: 0x${data[0xBD].toString(16).padStart(2, "0")}`);
  console.log("Header valido:", expected === data[0xBD]);

  console.log();
  console.log("=== Deteccion de save type (strings) ===");
  for (const n of ["EEPROM", "FLASH", "SRAM", "FLASH512", "FLASH1M"]) {
    const idx = data.indexOf(Buffer.from(n));
    if (idx !== -1) console.log(`  ${n} encontrado en offset 0x${idx.toString(16)}`);
  }

  console.log();
  console.log("=== Firmas de compresion GBA (alineadas a 4 bytes) ===");
  let lz = 0, huff = 0, rle = 0;
  for (let i = 0; i < data.length - 4; i += 4) {
    if (data[i] === 0x10) {
      const size = data[i + 1] | (data[i + 2] << 8) | (data[i + 3] << 16);
      if (size > 0 && size < data.length) lz++;
    }
    if ([0x20, 0x24, 0x28, 0x2C].includes(data[i])) huff++;
    if (data[i] === 0x30) rle++;
  }
  console.log(`  Candidatos LZ77: ${lz}`);
  console.log(`  Candidatos Huffman: ${huff}`);
  console.log(`  Candidatos RLE: ${rle}`);
}

const arg = process.argv[2];
if (!arg) {
  console.error("Uso: node rom_header.js <rom.gba>");
  process.exit(1);
}
main(arg);
