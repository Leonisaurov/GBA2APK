ENTRY(_start)
SECTIONS {
  . = 0x08000000;
  .text : { *(.boot) *(.text) }
  /DISCARD/ : { *(.comment*) *(.note*) }
}
