#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
d=$(mktemp -d "$1/scheduler-inspector.XXXXXX"); trap 'rm -rf "$d"' EXIT
python3 - "$self/../retained-scheduler-aot/guest.s" "$d" <<'PY'
import pathlib,sys
src=pathlib.Path(sys.argv[1]).read_text()
out=pathlib.Path(sys.argv[2])
p=src.index(' ldr r2,[r4]\n',src.index('separator:'))
clean=src[:p]+' b schedule\n'+src[src.index('schedule:\n',p):]
needle=' b schedule\nschedule:\n'
assert clean.count(needle)==1
variants={
  'original':src,
  'clean':clean,
  'escape':clean.replace(needle,' ldr r3,=0x02043100\n str r3,[r4,#24]\n'+needle),
  'unknown':clean.replace(needle,' ldr r3,[r4,#24]\n str r3,[r4,#28]\n'+needle),
  'cycle':clean.replace(needle,' b .\nschedule:\n'),
  'rebind':clean.replace(needle,' str r0,[r4,#4]\n'+needle),
}
def stmia(*lines):
    return clean.replace(needle, ''.join(' '+line+'\n' for line in lines)+needle)
common=('ldr r1,=worker+1','ldr r2,=7')
variants.update({
  'stm-disjoint':stmia('ldr r3,=0x02003204','ldr r1,=1','ldr r2,=7','stmia r3!,{r1,r2}'),
  'stm-slot-first':stmia('ldr r3,=0x02003200',*common,'stmia r3!,{r1,r2}'),
  'stm-slot-second-mirror':stmia('ldr r3,=0x020431fc','ldr r1,=7','ldr r2,=worker+1','stmia r3!,{r1,r2}'),
  'stm-writeback':stmia('ldr r3,=0x020031f8',*common,'stmia r3!,{r1,r2}','str r1,[r3]'),
  'stm-empty':stmia('.short 0xc300'),
  'stm-base-in-list':stmia('.short 0xc308'),
  'stm-unknown':stmia('ldr r3,[r4,#24]','stmia r3!,{r1,r2}'),
  'stm-unknown-source':stmia('ldr r3,=0x02003204','ldr r1,[r4,#24]','stmia r3!,{r1,r2}'),
  'stm-wrap':stmia('ldr r3,=0x0203fffc',*common,'stmia r3!,{r1,r2}'),
  'stm-overflow':stmia('ldr r3,=0xfffffffc',*common,'stmia r3!,{r1,r2}'),
})
def push(sp,*lines):
    return stmia(*lines).replace('setup:\n','setup:\n ldr sp,='+sp+'\n') if sp else stmia(*lines)
variants.update({
  'push-neighbor':push('0x0200320c','ldr r1,=7','ldr r2,=9','push {r1,r2}'),
  'push-slot-direct':push('0x02003208','ldr r1,=worker+1','ldr r2,=7','push {r1,r2}'),
  'push-slot-mirror':push('0x02043204','ldr r1,=7','ldr r2,=worker+1','push {r1,r2}'),
  'push-lr':push('0x02003210','ldr r1,=7','ldr r2,=11','mov lr,r2','push {r1,lr}'),
  'push-writeback':push('0x0200320c','ldr r1,=7','ldr r2,=9','push {r1,r2}','ldr r1,=worker+1','push {r1}'),
  'push-empty':push('0x0200320c','.short 0xb400'),
  'push-unknown-sp':push(None,'ldr r1,=7','push {r1}'),
  'push-unknown-value':push('0x0200320c','ldr r1,[r4,#24]','push {r1}'),
  'push-wrap':push('0x02040004','ldr r1,=7','ldr r2,=9','push {r1,r2}'),
  'push-unaligned':push('0x0200320e','ldr r1,=7','push {r1}'),
})
for n,s in variants.items():
    (out/(n+'.s')).write_text(s)
PY
for f in "$d/"*.s; do
  v=${f##*/}; v=${v%.s}
  "${arm}as" "$d/$v.s" -o "$d/$v.o"
  "${arm}ld" -Ttext 0x08000000 "$d/$v.o" -o "$d/$v.elf"
  "${arm}objcopy" -O binary "$d/$v.elf" "$d/$v.gba"
done
node "$self/test.js" "$d"
