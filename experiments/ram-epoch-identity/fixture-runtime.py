"""Modify only the throwaway JVM fixture runtime, never the source checkout."""
from pathlib import Path
import sys

p=Path(sys.argv[1])
text=p.read_text()
start=text.index("    private void store(int a,int v) {")
text=text[:start]+"""
    // Fixture-only proof state, never exported from this temporary runtime.
    transient int experimentalRamImage,experimentalRamSize;
    private void revokeExperimentalRamImage(int first,int bytes){
        if(experimentalRamImage!=0&&first<0x2000+experimentalRamSize&&0x2000<first+bytes)
            experimentalRamImage=0;
    }
"""+text[start:]
for old,new in [
    ("            case 3:\n                if(lockedCrtBank!=null",
     "            case 3:\n                revokeExperimentalRamImage(a&0x7fff,1);\n                if(lockedCrtBank!=null"),
    ("    void installTypedRamBank(int dest,int bytes,int[] code,int[] offsets,int[] values){\n",
     "    void installTypedRamBank(int dest,int bytes,int[] code,int[] offsets,int[] values){\n        if((dest>>>24)==3)revokeExperimentalRamImage(dest&0x7fff,bytes);\n"),
    ("    private void clearTypedCrtCode(int from,int to){",
     "    private void clearTypedCrtCode(int from,int to){\n        revokeExperimentalRamImage(from,to-from);"),
]:
    assert text.count(old)==1,old
    text=text.replace(old,new)
p.write_text(text)
