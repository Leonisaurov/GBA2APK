#!/usr/bin/env python3
"""Analisis basico del header de un ROM GBA."""
import sys
import os
import hashlib

def main(path):
    with open(path, "rb") as f:
        data = f.read()

    print("Archivo:", os.path.basename(path))
    print("Tamanio:", len(data), "bytes", f"({len(data)//1024//1024} MiB)")
    print("SHA256:", hashlib.sha256(data).hexdigest())
    print()

    # Header GBA
    print("=== Header GBA (0x000-0x0BF) ===")
    entry = data[0:4]
    title = data[0xA0:0xAC]
    game_code = data[0xAC:0xB0]
    maker = data[0xB0:0xB2]
    fixed = data[0xB2]
    unit = data[0xB3]
    devtype = data[0xB4]
    print("Entry point bytes:", entry.hex())
    print("Titulo (raw):", title)
    print("Titulo (str):", title.split(b"\x00")[0].decode("ascii", "replace"))
    print("Game code:", game_code, game_code.decode("ascii", "replace"))
    print("Maker code:", maker, maker.decode("ascii", "replace"))
    print("Fixed value (0xB2, debe ser 0x96):", hex(fixed))
    print("Unit code (0xB3, 0x00=GBA):", hex(unit))
    print("Device type (0xB4):", hex(devtype))

    print()
    print("Hex dump 0xA0-0xBF:")
    for off in range(0xA0, 0xC0, 16):
        chunk = data[off:off+16]
        hexs = " ".join(f"{b:02X}" for b in chunk)
        asc = "".join(chr(b) if 32 <= b < 127 else "." for b in chunk)
        print(f"  {off:04X}: {hexs:<47} {asc}")

    # Complement check: byte en 0xBD (convencion comun) 
    print()
    print("Byte 0xBC:", hex(data[0xBC]), "0xBD:", hex(data[0xBD]), "0xBE:", hex(data[0xBE]), "0xBF:", hex(data[0xBF]))

    # Calcular checksum esperado (suma 0xA0..0xBC) 
    s = sum(data[0xA0:0xBD])
    expected = (0x19 - (s & 0xFF)) & 0xFF  # formula comun
    print(f"Suma bytes 0xA0..0xBC: {s} (mod256={s & 0xFF})")
    print(f"Complement check esperado (formula comun): {expected:#04x}")
    print(f"Complement check actual en 0xBD: {data[0xBD]:#04x}")
    print("Coincide:", expected == data[0xBD])

    # Deteccion de tipo de save (buscar strings)
    print()
    print("=== Deteccion de save type (strings) ===")
    needles = [b"EEPROM", b"FLASH", b"SRAM", b"FLASH512", b"FLASH1M"]
    for n in needles:
        idx = data.find(n)
        if idx != -1:
            print(f"  {n!r} encontrado en offset {idx:#x}")

    # Deteccion de compresion GBA (firmas)
    print()
    print("=== Firmas de compresion GBA ===")
    # LZ77: primer byte 0x10, seguido de size (3 bytes little-endian) con bit alto 0
    # Buscar secuencias 10 xx xx xx alineadas a 4 bytes
    lz = 0
    for i in range(0, len(data)-4, 4):
        if data[i] == 0x10:
            size = data[i+1] | (data[i+2] << 8) | (data[i+3] << 16)
            if size > 0 and size < len(data) and (size & 0x0F) == 0:
                lz += 1
    print(f"  Candidatos LZ77 (alineados a 4): {lz}")

    # Huffman: primer byte 0x20 o 0x24 o 0x28 o 0x2C
    huff = sum(1 for i in range(0, len(data)-4, 4) if data[i] in (0x20,0x24,0x28,0x2C))
    print(f"  Candidatos Huffman: {huff}")

    # RLE: primer byte 0x30
    rle = sum(1 for i in range(0, len(data)-4, 4) if data[i] == 0x30)
    print(f"  Candidatos RLE: {rle}")

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Uso: python rom_header.py <rom.gba>")
        sys.exit(1)
    main(sys.argv[1])
