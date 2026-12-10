ENTRY(_start)
SECTIONS {
 . = 0x08000000;
 .text : { *(.boot) *(.text .text.*) }
 .crt : { *(.crt.rows) *(.crt.source0) *(.crt.source1) }
 .witness 0 (INFO) : { *(.witness) }
 /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) *(.comment*) *(.note*) }
}
