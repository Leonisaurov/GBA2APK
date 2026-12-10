/* SPDX-License-Identifier: CC0-1.0 */
ENTRY(_start)
SECTIONS {
    . = 0x08000000;
    .text : { KEEP(*(.text.entry)) *(.text*) *(.rodata*) }
    /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) *(.comment) }
}
