"""Preserve Java classpath resources discarded when adding only DEX to an APK."""
import sys
from pathlib import PurePosixPath
from zipfile import ZipFile, ZIP_DEFLATED

# ECJ message bundles and parser tables, Rhino messages, R8 built-ins and
# service registration. Don't copy classes, JAR signatures or a JavaCompiler
# service intended for the desktop javax.tools API.
RESOURCE_PREFIXES = ("org/eclipse/jdt/", "org/mozilla/", "com/android/")
REQUIRED = (
    "org/eclipse/jdt/internal/compiler/batch/messages.properties",
    "org/eclipse/jdt/internal/compiler/messages.properties",
    "org/eclipse/jdt/internal/compiler/problem/messages.properties",
    "org/eclipse/jdt/internal/compiler/parser/parser1.rsc",
    "org/mozilla/javascript/resources/Messages.properties",
)

def main(apk, jars):
    resources = {}
    for jar in jars:
        with ZipFile(jar) as src:
            for entry in src.infolist():
                name = entry.filename
                if entry.is_dir() or name.endswith(".class"):
                    continue
                if not (name.startswith(RESOURCE_PREFIXES)
                        or name.startswith("META-INF/services/com.android.tools.r8.")):
                    continue
                p = PurePosixPath(name)
                if p.is_absolute() or ".." in p.parts or "\\" in name:
                    raise ValueError(f"Invalid resource path: {name}")
                data = src.read(entry)
                if name in resources and resources[name] != data:
                    raise ValueError(f"Incompatible resources: {name}")
                resources[name] = data
    missing = set(REQUIRED) - resources.keys()
    if missing:
        raise ValueError(f"Missing Java resources: {sorted(missing)}")
    with ZipFile(apk, "a", compression=ZIP_DEFLATED) as target:
        if set(target.namelist()) & resources.keys():
            raise ValueError("Java resources collide with APK entries")
        for name, content in sorted(resources.items()):
            target.writestr(name, content)
    print(f"[java resources] {len(resources)} files preserved")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
