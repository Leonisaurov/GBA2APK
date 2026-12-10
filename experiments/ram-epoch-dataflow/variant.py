"""Transform the original assembly before assembling a second dataflow shape."""
from pathlib import Path
import sys
text = Path(sys.argv[1]).read_text()
for source,dest,control,entry,arg in [
    ('first_source','dest','control32','first_entry','7'),
    ('second_source','dest2','control16','second_entry','9'),
]:
    before=f"""  ldr r9,dma3
  ldr r0,{source}
  ldr r2,{dest}
  ldr r5,{control}
  stmia r9,{{r0,r2,r5}}
  mov r0,#{arg}
  ldr r12,{entry}
  mov lr,pc
  bx r12"""
    after=f"""  ldr r7,{control}
  ldr r10,dma3
  ldr r6,{dest}
  ldr r3,{source}
  stmia r10,{{r3,r6,r7}}
  ldr r11,{entry}
  mov r0,#{arg}
  mov lr,pc
  bx r11"""
    assert text.count(before)==1
    text=text.replace(before,after)
# Move every installer and corridor, and reserve a genuinely different window.
text=text.replace('boot:\n','boot:\n  mov r0,#0\n').replace('0x0300200','0x0300240')
Path(sys.argv[2]).write_text(text)
