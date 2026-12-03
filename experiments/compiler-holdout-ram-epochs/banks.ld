ENTRY(_start)
SECTIONS {
  . = 0x08000000;
  .text : {
    *(.boot)
    . = ALIGN(32); first_bank = .; *(.guest_first) . = first_bank + 32;
    . = ALIGN(32); second_bank = .; *(.guest_second) . = second_bank + 32;
    . = ALIGN(32); arm_bank = .; *(.guest_arm) . = arm_bank + 32;
  }
  /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) *(.comment*) *(.note*) }
}
