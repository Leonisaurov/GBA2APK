# Original Tonc-like record: packed countdown / delay setter

```sh
bash experiments/tonc-repeat-packed-lanes/check.sh /trusted/mgba_libretro.so
```

One original Thumb cartridge fixture exercises a full 8-byte record.
Halfword 0 is repeat output, halfword 1 is the 10-bit mask; byte lanes
4, 5, 6 are countdown, initial delay, and reload. Byte 7 is only known
fixed padding at initialization. The output reader, mask writer,
packed delay writer, and sampler all bind the same canonical base.
The alternate delay writer duplicates the low byte into two lanes and
stores the pair as one halfword; reload is a separate byte store.
The sampler independently checks actual KEYINPUT and the prior/current
halfwords, countdown decrement/reload and output writes.

mGBA checks both initial words, truncation of wide mask/delay inputs,
a no-key expiry and reload, and an unchanged adjacent word. The JS
witness uses fixture symbols as evidence labels, validates the actual
Thumb instructions and exact CRT tuple, and regenerates defaults from
named constants (zero state, 10-bit mask, 60 initial/count, 30 reload)
rather than emitting raw source words. Tests reject malformed defaults,
neighbor/mirror, wrong device, wrong width/lanes or branch and partial
copy. The third advancing cursor is refused even with otherwise
consistent registers.

The stock compact matcher is more specific: the alternate consumer
has a distinct exit/reload control flow and its delay setter writes a
paired halfword instead of two separate byte stores. This experiment
does not change that matcher, introduce a game-specific exception, or
prove a current cold build can advance. It is a source-only proof
target for that additional Libtonc family; Newlib is a different owner.

## Optional packed matcher

The private selector `collect(rom,{experimentalToncPacked:true})` adds
only the packed path to the existing GNU startup consumer ordering. The
ordinary and compact default paths still run first and are unchanged.
The new path recognizes a full bounded KeyInput/current+previous
sampler corridor and all three same-slot helpers in a ±256-byte window.
It allows one unambiguous owner, restricts scanning to the pre-data
prefix of at most 2 MiB, and fails closed at the 1,025th anchor even if
an earlier valid match was found. The result must match both canonical
initial words; Java regenerates them through the existing Tonc helper.
The guard accepts only those two CRT words.

The runner covers malformed state, lane, mask, reload, owner, regional
alias, partial range, scanner saturation, and a duplicate iterator
candidate. It performs exactly one isolated synthetic Java helper
compile and does not build or execute any game. There is no recompiler
or Factory flag in this candidate, and startup/gameplay completion is
not implied.
