ENTRY(_start)
SECTIONS {
  . = 0x08000000;
  .text : { *(.boot) *(.text .text.*) }
  /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) *(.comment*) *(.note*) }
}
