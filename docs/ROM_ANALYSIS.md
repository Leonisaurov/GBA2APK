# Analisis del ROM de trabajo

**Archivo:** `Pokemon - FireRed Version (USA, Europe) (Rev 1).gba`
**Ruta:** `roms/Pokemon - FireRed Version (USA, Europe) (Rev 1).gba` (gitignored)
**Tamanio:** 16,777,216 bytes (16.00 MiB)
**SHA256:** `729041B940AFE031302D630FDBE57C0C145F3F7B6D9B8ECA5E98678D0CA4D059`

## Header GBA

| Campo | Valor | Notas |
|---|---|---|
| Entry point | `0xEA00007F` (bytes `7F 00 00 EA`) | branch ARM a 0x08000020 (tipico) |
| Titulo | `POKEMON FIRE` | 12 bytes, espacio-padded |
| Game code | `BPRE` | Pokemon FireRed (USA/Europe) |
| Maker code | `01` | Nintendo |
| Fixed value (0xB2) | `0x96` | OK |
| Unit code (0xB3) | `0x00` | GBA |
| Device type (0xB4) | `0x00` | sin rumble |
| Software version (0xBC) | `0x01` | **Rev 1** (coincide con el nombre del archivo) |
| Complement check (0xBD) | `0x67` | Valido (formula GBATEK) |

## Caracteristicas del juego

- **Save type:** Flash 1M (128 KiB). Detectado string `FLASH1M` en offset `0x6FBF74`. El port debe implementar flash de 128 KiB.
- **Compresion:** uso intensivo de LZ77/Huffman/RLE (tipico de Pokemon). El codigo del juego descomprime assets en runtime; la recompilacion debe conservar las rutinas de descompresion (vienen con pokefirered).
- **Tamano 16 MiB:** ROM completo, sin trimming.

## Validacion

- Header valido (fixed value 0x96, complement check correcto).
- Game code `BPRE` + Rev 1 confirma que es Pokemon FireRed (USA/Europe) Rev 1.
- SHA256 registrado para verificacion futura (comparar con el ROM generado por pokefirered en Fase 2).

## Herramienta

`tools/rom_header.js` (Node.js). Ejecutar:
```
node tools/rom_header.js "roms/Pokemon - FireRed Version (USA, Europe) (Rev 1).gba"
```
