ENTRY(_start)
SECTIONS {
    . = 0x08000000;
    .text : { *(.text.entry) *(.text*) *(.rodata*) }
    /DISCARD/ : { *(.ARM.exidx*) *(.ARM.attributes*) *(.comment*) }
}
