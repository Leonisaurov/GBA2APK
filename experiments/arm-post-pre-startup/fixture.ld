ENTRY(_start)
MEMORY { ROM (rx) : ORIGIN = 0x08000000, LENGTH = 32M
         RAM (rw) : ORIGIN = 0x03000100, LENGTH = 0x7000 }
SECTIONS {
 .text : { *(.text.start) } > ROM
 .data : { *(.data.fixture) } > RAM AT> ROM
 __data_rom = LOADADDR(.data);
 __data_bytes = SIZEOF(.data);
}
