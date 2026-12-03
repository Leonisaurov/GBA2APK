ENTRY(_start)
SECTIONS {
  . = 0x08000000;
  .text : { *(.boot) *(.text) }
  . = ALIGN(32) + 12;
  .callbacks : { *(.callbacks) }
  /DISCARD/ : { *(.note*) *(.comment*) }
}
