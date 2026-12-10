"""Modify only the throwaway JVM fixture runtime, never the source checkout."""
from pathlib import Path
import sys

p=Path(sys.argv[1])
text=p.read_text()
start=text.index("    private void store(int a,int v) {")
text=text[:start]+"""
    // Fixture-only proof state, never exported from this temporary runtime.
    transient int experimentalRamImage;
    private transient int pendingExactEpoch;
    boolean installExactEpoch(int image,int pc,int donor,int dst,int control,int end,int base,int rs,int rd,int rc){
        if((CPSR&CPSR_T)!=0||R[15]!=pc||pendingExactEpoch!=0||
            !EpochBank.matches(image,pc,donor,dst,control,end,base,rs,rd,rc))return false;
        pendingExactEpoch=image;
        try{
            return writeProvenDmaRamStm(base,rs,rd,rc,false,donor,dst,control,new int[]{0,end},NO_DMA_FIELDS,NO_DMA_FIELDS)
                &&experimentalRamImage==image;
        } finally {pendingExactEpoch=0;}
    }
    private void revokeExperimentalRamImage(int first,int bytes){
        if(experimentalRamImage!=0&&EpochBank.overlaps(first,bytes))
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
    ("        Arrays.fill(iwram,p,p+bytes,(byte)0);",
     "        revokeExperimentalRamImage(p,bytes);\n        Arrays.fill(iwram,p,p+bytes,(byte)0);"),
    ("                int pos=d&0x7fff;\n                if(preparedIwram==null)",
     "                int pos=d&0x7fff;\n                revokeExperimentalRamImage(pos,bootIrqBytes);\n                if(preparedIwram==null)"),
    ("                installTypedRamBank(d,bytes,typedDmaSpans,typedDmaOffsets,typedDmaValues);\n"
     "                dmaSrc[i]=s+bytes;dmaDst[i]=d+bytes;\n                put16(io,ch+10,c&0x7fff);",
     "                installTypedRamBank(d,bytes,typedDmaSpans,typedDmaOffsets,typedDmaValues);\n"
     "                dmaSrc[i]=s+bytes;dmaDst[i]=d+bytes;\n                put16(io,ch+10,c&0x7fff);\n"
     "                if(pendingExactEpoch!=0)experimentalRamImage=pendingExactEpoch;"),

]:
    assert text.count(old)==1,old
    text=text.replace(old,new)
p.write_text(text)
