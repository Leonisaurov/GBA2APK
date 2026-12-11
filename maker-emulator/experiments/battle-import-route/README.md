# Opt-in 2v2 import gate (no runtime, no release)
 
Maker recognizes the purpose from the BPS metadata bytes, not its filename.
The existing Android file picker and history remain the only route: pick the
base ROM and BPS, then use the regular name/icon/export flow. Plain BPS or UPS
and GCPR use the pre-existing paths; no matching GBT2 is ever downgraded into
ABI7 to get around a rejection. An unavailable build says “Esta versión de
Maker no admite parches de combate 2v2”; a failing signed import says that
the patch does not match the ROM or its signature is not valid. Missing or
wrong template assets deny export without using the normal Player.

A lab build would need two privately provisioned compiled app assets:
`battle-import-lab/v1.policy` (GBABLA1, two independent fixed P-256 SPKIs,
then SHA-256 of the exact dedicated template) and
`battle-import-lab/player.apk`. Neither is in this branch. These are
trusted build inputs, never alternate files the user picks and never
supplied via patch metadata. Public release custody explicitly rejects
these assets and the private runtime capability. The default release is
intentionally incapable of accepting GBT2.

The source branch integrates the Java Maker Android lifecycle only. It
does not port the native battle runtime, any cartridge-specific layout,
signer, key, fingerprint, cart or patch. A prepared product template still
requires a separately audited native gate, Android verifier/loader and
controlled release provisioning. Before enabling it, exercise the actual
picker → prepared output → generated Player → native handshake and match
in Android with approved inputs. Keep the output off the public feed until
that passes. Host tests generate invented bytes and two ephemeral signers;
the ZIP fixture is not an installable Player.
