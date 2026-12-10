"""Apply the inert experimental candidate to a disposable Game.java copy."""
from pathlib import Path
import sys

source, output = map(Path, sys.argv[1:])
text = source.read_bytes().decode("utf-8")

old = '                if(count!=0&&(R[0]>>>24)>=0x10)\n                    unsupported("BIOS SWI "+Integer.toHexString(no)+" origen alto no modelado: 0x"+Integer.toHexString(R[0]));\n                int step=word?4:2,s=R[0]&~(step-1),d=R[1]&~(step-1);\n                for(int i=0;i<count;i++,d+=step){\n                    int v=word?rw(s):rh(s);\n                    if(word)ww(d,v);else wh(d,v);\n'
new = '                if(count!=0&&(R[0]>>>24)>=0x10)\n                    unsupported("BIOS SWI "+Integer.toHexString(no)+" origen alto no modelado: 0x"+Integer.toHexString(R[0]));\n                int step=word?4:2,s=R[0]&~(step-1),d=R[1]&~(step-1);\n                if(experimentalFastCopyBurst&&no==0x0c&&!fill&&tryExperimentalFastCopyBurst(count))return;\n                for(int i=0;i<count;i++,d+=step){\n                    int v=word?rw(s):rh(s);\n                    if(word)ww(d,v);else wh(d,v);\n'
if text.count(old) != 1:
    raise SystemExit("Expected exactly one matching Game.java source region")
text = text.replace(old, new, 1)

old = '                return;\n            default:unsupported("BIOS SWI "+Integer.toHexString(no)+" en "+Integer.toHexString(address));\n        }\n    }\n\n    private static final int[] ARC_COEFFICIENTS={0xa9,0x390,0x91c,0xfb6,0x16aa,0x2081,0x3651,0xa2f9};\n'
new = '                return;\n            default:unsupported("BIOS SWI "+Integer.toHexString(no)+" en "+Integer.toHexString(address));\n        }\n    }\n\n    private transient boolean experimentalFastCopyBurst;\n    void enableExperimentalFastCopyBurst(){experimentalFastCopyBurst=true;}\n\n    // Memory ordering only. Both full, aligned physical spans and every\n    // source byte must already be admitted; no new bus regions, aliases,\n    // timing, register writeback, fill, or CpuSet behavior.\n    private boolean tryExperimentalFastCopyBurst(int roundedWords){\n        final int bytes=roundedWords*4, src=R[0], dst=R[1], control=R[2];\n        if(!Program.NO_CARTRIDGE||timedRamDma!=null||checkpointProgram!=null||\n                !crtCopyQuiescent()||irqInFlight()||roundedWords<=0||\n                control<=0||(control&~0x1fffff)!=0||((src|dst)&3)!=0||\n                src<0x02000000||src>0x02040000-bytes||dst<0x02000000||dst>0x02040000-bytes||\n                dst<=src||dst-src>=Math.min(32,bytes))return false;\n        if(intersectsDmaRange(missingIwram,0x8000+src-0x02000000,0x8000+src-0x02000000+bytes))return false;\n        int[] snapshot=new int[8];\n        for(int base=0;base<bytes;base+=32){\n            for(int i=0;i<8;i++)snapshot[i]=rw(src+base+4*i);\n            for(int i=0;i<8;i++)ww(dst+base+4*i,snapshot[i]);\n        }\n        return true;\n    }\n\n    private static final int[] ARC_COEFFICIENTS={0xa9,0x390,0x91c,0xfb6,0x16aa,0x2081,0x3651,0xa2f9};\n'
if text.count(old) != 1:
    raise SystemExit("Expected exactly one matching Game.java source region")
text = text.replace(old, new, 1)

with output.open("xb") as target:
    target.write(text.encode("utf-8"))
