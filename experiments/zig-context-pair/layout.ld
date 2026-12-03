ENTRY(_start)
SECTIONS {
 . = 0x08000000;
 .text : { *(.boot) *(.text .text.*) }
 .callbacks : { __cb0 = .; *(.cb) __cb1 = .; }
 .contexts : { __ctx0 = .; *(.ctx) __ctx1 = .; }
 .pairs : { __pair0 = .; *(.pairs) __pair1 = .; }
 /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) *(.comment*) *(.note*) }
}
