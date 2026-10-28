// ensamblador ELF32-ARM mínimo: envuelve un blob plano para desensamblarlo con llvm-objdump
// uso: node mkelf.js <blob.bin> <out.elf> <dirHex>
const fs = require('fs');
const [, , inPath, outPath, addrHex] = process.argv;
const code = fs.readFileSync(inPath);
const addr = parseInt(addrHex, 16);

const shoff = 52;                       // tabla de 3 cabeceras de sección
const shstr = Buffer.from('\0.shstrtab\0.text\0', 'binary');
const shstrOff = shoff + 40 * 3;
const codeOff = shstrOff + shstr.length;
const buf = Buffer.alloc(codeOff + code.length);

buf.writeUInt32LE(0x464c457f, 0); buf[4] = 1; buf[5] = 1; buf[6] = 1; // ELF32 LE v1
buf.writeUInt16LE(2, 16);          // ET_EXEC
buf.writeUInt16LE(0x28, 18);       // EM_ARM
buf.writeUInt16LE(1, 20);          // EV_CURRENT
buf.writeUInt32LE(addr, 24);       // e_entry
buf.writeUInt32LE(shoff, 32);      // e_shoff
buf.writeUInt16LE(52, 40);         // e_ehsize
buf.writeUInt16LE(40, 46);         // e_shentsize
buf.writeUInt16LE(3, 48);          // e_shnum
buf.writeUInt16LE(2, 50);          // e_shstrndx

function sec(i, nameOff, type, flags, a, off, size, align) {
  const o = shoff + 40 * i;
  buf.writeUInt32LE(nameOff, o);      buf.writeUInt32LE(type, o + 4);
  buf.writeUInt32LE(flags, o + 8);    buf.writeUInt32LE(a, o + 12);
  buf.writeUInt32LE(off, o + 16);     buf.writeUInt32LE(size, o + 20);
  buf.writeUInt32LE(align, o + 32);
}
sec(1, shstr.indexOf('.text', 1), 1, 6, addr, codeOff, code.length, 4);
sec(2, shstr.indexOf('.shstrtab', 1), 3, 0, 0, shstrOff, shstr.length, 1);

shstr.copy(buf, shstrOff);
code.copy(buf, codeOff);
fs.writeFileSync(outPath, buf);
console.log('[mkelf]', outPath, 'code en 0x' + addr.toString(16), code.length, 'bytes');
