# Independent constructor window: terminal pointer versus terminal callback

Run `bash experiments/init-terminal-bound/check.sh MGBACORE` with Node,
GNU ARM binutils and a JDK. Two stripped original links are assembled
from a new source and are never patched after linking. The hand-written
walker has separate half-open bounds and a padded callback section.

The normal link places a valid but unowned Thumb callback pointer
exactly at each upper bound. If run it would add a poison digit. Node
recognizes precisely two slots per loop and never grants those pointers;
mGBA and detached JVM independently reach the same phase and return
markers without invoking poison. The other link deliberately puts a
real nonreturning Thumb callback *inside* an owned interval: mGBA
records its digit and both later return markers remain zero. The
returning-walker matcher correctly rejects this second link. Rejection
is not a way of translating terminal callbacks; it preserves the
distinction between a valid target and a proved return.

No ELF symbols are used in either matcher run. There is no production
change, game data, new default, hardware/Android test, or implication
that arbitrary callback control flow is supported.
