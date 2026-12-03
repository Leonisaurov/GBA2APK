# Two confirmed Link rounds and stale-frame rejection

Run `bash experiments/link-guest-two-rounds/check.sh` with Node,
JDK and GNU ARM binutils (`ARM_NONE_EABI_PREFIX` if needed).
This extends the original synthetic Link inventory guest with a
debounced A input, a second guest-written SEND and a semantic
counter. It builds one original 452-byte ARM fixture in a
temporary directory, translates one Java program and destroys the
ROM before JVM execution. No Android or title ROM.

Both detached guests receive and apply the first round exactly once
(100→134/149), then idle without applying it again. A second actual
A pulse requests a distinct exchange (second offers 62 and 41,
both written by guest code); both read the opposite slot and reach
175/211 with exactly two confirmations and last values 41/62.
They acknowledge the SIO interrupt they poll; this is not a guest
BIOS interrupt-handler or timing test.

After both rounds, the host re-delivers the actual first REPLY to
the parent and the actual first COMMIT to the child through their
mailboxes. The ordered protocol **terminates** both sessions on
stale input; neither guest applies anything again or reasserts IF.
This does not claim that duplicated frames are gracefully ignored
on the underlying connection. No-link and in-flight cut controls
still apply nothing. No transport driver, Android/cable, save,
renderer, commercial exchange or production code is changed.
