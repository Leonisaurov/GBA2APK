from pathlib import Path
import sys
s=Path(sys.argv[1]).read_text()
s=s.replace('control16: .word 0x80000010','control16: .word 0xa4000008')
before='''  stmia r9,{r0,r2,r5}
  mov r0,#9'''
after='''  stmia r9,{r0,r2,r5}
  @ CPU can still call old image in the arming/trigger gap.
  mov r0,#7
  ldr r12,first_entry
  mov lr,pc
  bx r12
  str r0,[r8,#20]
wait_dma:
  ldrh r7,[r9,#10]
  tst r7,#0x8000
  bne wait_dma
  mov r0,#9'''
assert s.count(before)==1
Path(sys.argv[2]).write_text(s.replace(before,after))
