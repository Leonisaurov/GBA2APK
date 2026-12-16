# Pong Homebrew GBA: detached startup frontier

Use the author-published [ZeroDayArcade/Pong-Homebrew-GBA](https://github.com/ZeroDayArcade/Pong-Homebrew-GBA)
binary (MIT; Git blob ae5102831471bf61baef7ae51d597877879612b1) and the locally built
stock mGBA libretro core from 26b7884bc25a5933960f3cdcd98bac1ae14d42e2:

```sh
bash java/check-pong-detached-frontier.sh /path/to/Pong-Homebrew-GBA.gba /path/to/mgba_libretro.so
```

On stock, neutral input stays at the menu. Start opens a match, and after
the initial wait Up moves the left paddle up compared with a matched
match that receives no Up. From a cold boot of the same input, Java
compiled with the empty profile, typed CRT and no cartridge rejects the
first unrepresented cartridge word before frame 1. The audit identifies
2636 bytes of GNU devkitARM initialized data and 184 bytes targeting IWRAM,
but no emitted representation for either interval. The relevant Thumb word
loop uses LDMIA/STMIA with a rounded count. Recognizing that code or its
copy endpoints alone is not sufficient to grant ownership of the bytes.
The existing `bash java/check-thumb-gnu-startup-copy.sh` positive and
negative controls exercise that copy family when data has a proved role.

The Java probe gets only compiled classes and an empty cartridge file;
its compilation copy is removed first. This diagnostic requires the
known refusal, not a successful game. Reevaluate it if startup advances.
It ships no ROM, generated classes, captures or other derived assets.

The audit also checks the exact range composition without printing any cartridge
word. The initialized-data range contains 129 zero words and 530 nonzero words;
none is an aligned address inside its destination interval. The IWRAM range
contains 46 nonzero words. Expanding the all-zero/local-WRAM-pointer case alone
cannot make this title start. The next useful evidence is typed ownership of
the other initialized records and executable bytes, not additional pointer
guesses or exemption by title.
