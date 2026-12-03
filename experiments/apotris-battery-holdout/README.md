# Public Apotris: normal battery save and process restart

Run `bash experiments/apotris-battery-holdout/check.sh CLASSPATH`
with Python 3 and a Java runtime (`JAVA_HOME` optional). Provide
existing **detached** Apotris 4.2.0 Java classes and Headless on the
classpath, e.g. a previous local generated-output run. This script
does not download a release, take a ROM, compile an APK, or rebuild
classes. It requires the pinned original public ROM digest used by
the generated classes (see `factory/ci/README.md`); Java only receives
an empty cartridge input. Calibrated on pre-existing 9143cec classes.

A current-process Game Over / Play Again input route ends at F1450
and exports normal in-game SRAM. A brand-new JVM starts from that
battery alone (no checkpoint). Two unrelated new JVMs use absent and
fully erased battery controls, with identical cold inputs. All three
must complete F400. The two controls agree byte-for-byte in battery
and all 21 captures; the played battery remains 65,536 bytes and
differs from controls by 22 bytes, and RGB5 behavior diverges from
the controls at the sampled F60/F400 points. Those calibrated checks
do not name the specific guest record or certify general playability.
A separate 65,535-byte all-erased synthetic battery must be refused
before READY, first frame, or output write.

Nothing but sources is included. Input scripts are synthetic controls;
saving, generated traces, captures and controls exist only in a
private disposable working directory deleted on exit. No commercial
ROM, Android, CI service, secret, instant state, or private battery
file is read or bundled.
