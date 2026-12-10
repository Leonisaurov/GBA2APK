"""Categorize emulator launch failures without emitting private runner log lines."""
import re
import sys

RULES = (
    ("missing-library", r"error while loading shared libraries|cannot open shared object file"),
    ("netsim-logging-argument", r"unknown (?:option|argument)[^\n]{0,150}netsim-args"),
    ("netsim-inventory-feature", r"unknown (?:option|argument|feature)[^\n]{0,150}NetsimCliUi"),
    ("unsupported-argument", r"unknown (?:option|argument|feature)|unrecognized (?:option|argument)|invalid command.line"),
    ("kvm", r"(?:kvm|acceleration).{0,100}(?:denied|failed|not installed|not usable|not available)|/dev/kvm.{0,100}permission"),
    ("missing-image", r"cannot find avd|broken avd system path|missing (?:system|kernel) image|cannot find (?:system|kernel) image"),
    ("graphics", r"(?:vulkan|egl|opengl|gpu).{0,100}(?:failed|error|not supported)"),
    ("storage", r"no space left|not enough (?:disk )?space|failed to create.{0,100}(?:image|qcow)"),
    ("port", r"address already in use|could not bind|port.{0,50}already in use"),
    ("netsim", r"netsim.{0,100}(?:failed|error|panic)|(?:failed|error).{0,100}netsim"),
)

def categories(log):
    return [label for label, rule in RULES if re.search(rule, log, re.I)] or ["unclassified"]

if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        assert categories("qemu: error while loading shared libraries: /private/x") == ["missing-library"]
        assert categories("ERROR | Unknown option: -x\nKVM: permission denied") == ["unsupported-argument", "kvm"]
        assert categories("WARNING | netsim log connected\n/private/user") == ["unclassified"]
        assert categories("ERROR | No space left on device\nAddress already in use") == ["storage", "port"]
        print("PASS bounded boot diagnostic categories (no raw log output)")
    else:
        try:
            with open(sys.argv[1], "rb") as source:
                log = source.read(131072).decode("utf-8", "replace")
        except OSError:
            print("boot category: no-log")
        else:
            print("boot categories:", ", ".join(categories(log)))
