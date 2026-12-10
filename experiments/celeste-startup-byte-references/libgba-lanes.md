# Additional static evidence: byte lanes +2 and +3

Same compiler freeze, arguments and author release as README.md.
The previously unclassified lanes also have direct, live-shaped consumers
in the existing generated Java; no ROM was downloaded or compared.

- `JavaBlock15.f42`, Thumb block 0x08007e78: active-low KEYINPUT scan,
  current/last state and pressed/released masks, a byte read at .data+2
  through a literal base of 0x030030ee, then a conditional copy to the
  count at .data+4. The nonzero gate and decrement implement initial delay.
- `JavaBlock15.f42/f43` (second block 0x08007ebc): the decrement reaching
  zero makes a byte read at .data+3. It reloads count at .data+4 and updates
  the repeat halfword with held keys.
- [Author's v1.2 main.c, lines 2565–2567](https://github.com/JeffRuLz/Celeste-Classic-GBA/blob/v1.2/src/main.c#L2565-L2567)
  calls scanKeys, keysHeld and keysDown. Independent
  [devkitPro libgba input.c at 99347e8, lines 55–88](https://github.com/devkitPro/libgba/blob/99347e8f5fc5386d45cc20a654d873de170b6a15/src/input.c#L55-L88)
  corroborates the delay, decrement, repeat reload and output update.
  [Its declaration at line 44](https://github.com/devkitPro/libgba/blob/99347e8f5fc5386d45cc20a654d873de170b6a15/src/input.c#L44)
  says delay=60, repeat=30, count=60. This revision is an independent
  semantic comparator, not proof of the linked library version or values.

The keypad repeat base is at .data+2, not 4-byte-aligned; the existing
canonical Tonc contract instead requires its own aligned record with an
input-mask field. Do not use that contract here. The first word spans
game-owned state and library state, and the library's active counter is
in the next word. Four identified readers do not constitute proof of
four linked initializers or justify a production patch.

Text-only rerun with files already present locally:

```sh
python3 check-libgba-signatures.py /local/author/src/main.c \
  /local/pinned-libgba/src/input.c /local/java-dir/JavaBlock15.java
```

The original sources and emitted Java pass. Changing only the generated
reload read from base+1 to base+0 in a scratch copy fails the lane +3 check.
The script never compiles, downloads or checks binary initializer bytes.
