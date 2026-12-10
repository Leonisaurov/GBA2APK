ENTRY(_start)
SECTIONS {
  . = 0x08000000;
  .text : { *(.boot) *(.text .text.*) *(.rodata .rodata.*) }
  . = ALIGN(64) + 28;
  .init_array : { init_begin = .; KEEP(*(SORT_BY_NAME(.init_array.*))) init_end = .; }
  .preinit_array : { pre_begin = .; KEEP(*(SORT_BY_NAME(.preinit_array.*))) pre_end = .; }
  /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) *(.comment*) *(.note*) }
}
