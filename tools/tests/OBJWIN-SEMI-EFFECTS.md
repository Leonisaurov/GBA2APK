# Semi-transparent OBJ and window color masks

Run against a stock mGBA static renderer at the commit checked by the wrapper:

```sh
bash tools/tests/check-objwin-semi-effects-mgba.sh MGBA_SOURCE MGBA_STATIC_BUILD
```

This differential diagnostic generates its own ARM and Thumb store fixtures
at two ROM locations. It writes WINOUT during drawing or HBlank; checks
rectangle precedence (WIN0 over WIN1), alternating transparent OBJ-window
texels, and the outside mask; and compares BG0 text and BG2 indexed bitmap.
The overlapping semi-transparent OBJ has either a visible selected second
target or an unselected backdrop. The host independently predicts complete
RGB555 frames for **each** engine. Before detached Java execution the ROM is
deleted; four translation audit counters, the dispatch result, and the
empty cartridge are checked.

In these 192 cases (7,372,800 pixels per engine), the pinned stock renderer
blends a visible semi-transparent OBJ with an eligible second target even
when that window's color-effect bit is clear. Java currently keeps that
pixel opaque. The two models differ in exactly 91,828 pixels; they agree
when the window allows effects or the second target is ineligible. There
are 2,924 visible, effect-disabled, ineligible positions in the negative
control. Per-component even palette values keep the comparison focused on
effect permission, not host RGB conversion rounding.

This is not a change to production or a silicon verdict. Nintendo's
[AGB Programming Manual, §§8.2 and 9.1](https://mutantstargoat.com/~nuclear/tmp/gba_prog_manual.pdf#page=80)
describes the window effect bit and separate BLDCNT handling for semitransparent
objects, but the documented statements do not explicitly resolve this
specific interaction. A hardware run of this fixture or equivalent is
still needed before selecting a production rule.
