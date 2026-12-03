/** Synthetic contract only. Never consulted by Game, a manifest or the emitter. */
final class RetainedOwnerEpoch {
    static final int RAM = 0x02000000, SPAN = 0x40000;
    // One bounded watch. Object identity prevents recycled guest IDs or wrap
    // around of a numeric generation from resurrecting old authority.
    static final class Epoch {
        private final int owner, task, row, size;
        private Epoch(int owner, int task, int row, int size) {
            this.owner=owner; this.task=task; this.row=row; this.size=size;
        }
    }
    static final class Lease {
        private final Epoch epoch;
        private final int first, target;
        private Lease(Epoch epoch,int first,int target) {
            this.epoch=epoch; this.first=first; this.target=target;
        }
    }
    private Epoch active;
    private Lease lease;

    Epoch activate(int owner,int task,int row,int size) {
        if(owner<0||task<0||row<RAM||size<4||size>256||(row&3)!=0||row>RAM+SPAN-size)
            throw new IllegalArgumentException("unproved canonical row");
        lease=null;
        return active=new Epoch(owner,task,row,size);
    }
    Lease publish(Epoch generation,int offset,int target) {
        if(generation==null||generation!=active||offset<0||offset>active.size-4||
                (offset&3)!=0||target<0x08000001||target>=0x0a000000||(target&1)==0)
            throw new IllegalArgumentException("unproved registration");
        return lease=new Lease(generation,active.row-RAM+offset,target);
    }
    boolean admits(Lease presented,int owner,int task,int row,int liveTarget) {
        return presented!=null&&presented==lease&&presented.epoch==active&&
            owner==active.owner&&task==active.task&&row==active.row&&liveTarget==presented.target;
    }
    // Supply an actual byte-write event, after bus region selection or via a
    // model which mirrors Game.store's region nibble and physical RAM mask.
    // Never compare the old/new value: equal and overwritten-back values count.
    void writeByte(int address) {
        if(lease!=null&&((address>>>24)&15)==2){
            int pos=address&(SPAN-1);
            if(pos>=lease.first&&pos<lease.first+4)lease=null;
        }
    }
    // Semantic replacement (e.g. sparse RAM bank installation) marks the
    // whole canonical intended range, even without a physical byte store.
    void replaceRange(int start,int bytes) {
        if(start<RAM||bytes<=0||start>RAM+SPAN-bytes)
            throw new IllegalArgumentException("unproved replacement range");
        int pos=start-RAM;
        if(lease!=null&&pos<lease.first+4&&lease.first<pos+bytes)lease=null;
    }
    void deactivate(Epoch generation) {
        if(generation==null||generation!=active)
            throw new IllegalArgumentException("unproved deactivation generation");
        restoreOrClear();
    }
    // Called only on successful restore, global clear or equivalent
    // epoch barrier. Never deserialize this authority from a payload.
    void restoreOrClear() { lease=null; active=null; }
}
