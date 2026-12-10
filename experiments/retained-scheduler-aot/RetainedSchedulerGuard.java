package com.gba2apk.game;

// Prototype compiled only with the temporary overlay, not public runtime ABI.
final class RetainedSchedulerGuard {
    static final int OWNER=0x02003100, ROW=0x02003200;
    private final Game bound;
    // Host object identity is the epoch. No guest address/word is a token.
    private static final class Epoch {
        final Game holder;
        final int owner,row,slot,worker;
        Epoch(Game holder,int owner,int row,int slot,int worker){
            this.holder=holder;this.owner=owner;this.row=row;this.slot=slot;this.worker=worker;
        }
    }
    private static final class Grant {
        final Epoch publication;
        final int link;
        private Grant(Epoch e,int link){publication=e;this.link=link;}
    }
    private Epoch publication;
    private Grant grant;
    private int executing,mask,ownerReads,slotReads,sourceWrites;
    private boolean separatorRetired;
    int published,revocations,privateEntries,refused,slotWriteLanes,opaqueIrqs,irqWithPublication,postPublicationSlotLaneMask;
    private RetainedSchedulerGuard(Game g){bound=g;}
    static RetainedSchedulerGuard enable(Game g){
        if(g.retainedSchedulerGuard!=null||g.wordObserver!=null)
            throw new IllegalStateException("guard needs exclusive fixture observers");
        RetainedSchedulerGuard state=new RetainedSchedulerGuard(g);
        g.retainedSchedulerGuard=state;
        g.wordObserver=state::access;
        return state;
    }
    private void access(boolean read,int address,int value){
        if(!read&&executing==SyntheticSites.PUBLISHER&&address==ROW&&value==SyntheticSites.WORKER)
            sourceWrites++;
        if(read&&executing==SyntheticSites.SCHEDULE){
            if(address==OWNER+4&&value==ROW)ownerReads++;
            if(address==ROW&&value==SyntheticSites.WORKER)slotReads++;
        }
    }
    void physicalWrite(int address){
        if(((address>>>24)&15)!=2)return;
        int lane=(address&0x3ffff)|0x02000000;
        if(lane>=ROW&&lane<ROW+4){
            slotWriteLanes++;
            if(published>0)postPublicationSlotLaneMask|=1<<(lane-ROW);
            if(executing==SyntheticSites.PUBLISHER)mask|=1<<(lane-ROW);
            revoke();
        }else if(lane>=OWNER+4&&lane<OWNER+8)revoke();
    }
    void opaqueIrqEntered(){
        opaqueIrqs++;
        if(publication!=null)irqWithPublication++;
        revoke();
    }
    private void revoke(){
        if(publication!=null)revocations++;
        publication=null;grant=null;separatorRetired=false;
    }
    static int run(Game g,int key){
        RetainedSchedulerGuard a=g.retainedSchedulerGuard;
        if(a==null||a.bound!=g)
            return key==SyntheticSites.WORKER?0:JavaBlock0.run(g,key);
        if(key==SyntheticSites.WORKER)return a.enter(g);
        a.grant=null; // only the immediately following admitted call consumes it
        a.executing=key;
        a.mask=a.ownerReads=a.slotReads=a.sourceWrites=0;
        int cost;
        try{cost=JavaBlock0.run(g,key);}
        finally{a.executing=0;}
        if(cost<=0)return cost;
        int arrived=(g.R[15]&~1)|((g.CPSR>>>5)&1);
        if(key==SyntheticSites.PUBLISHER&&a.mask==15&&a.sourceWrites==1&&
                arrived==SyntheticSites.SEPARATOR&&g.R[4]==OWNER&&g.R[0]==ROW&&
                g.rw(OWNER+4)==ROW&&g.rw(ROW)==SyntheticSites.WORKER){
            a.publication=new Epoch(g,OWNER,ROW,ROW,SyntheticSites.WORKER);
            a.separatorRetired=false;
            a.published++;
        }
        if(key==SyntheticSites.SEPARATOR&&a.publication!=null)a.separatorRetired=true;
        Epoch e=a.publication;
        if(key==SyntheticSites.SCHEDULE&&a.separatorRetired&&e!=null&&e.holder==g&&
            a.ownerReads==1&&a.slotReads==1&&g.R[4]==e.owner&&g.R[0]==e.row&&
            g.R[1]==e.worker&&arrived==e.worker&&g.R[14]==SyntheticSites.FINISH)
            a.grant=new Grant(e,g.R[14]);
        return cost;
    }
    private int enter(Game g){
        Grant t=grant;
        grant=null; // unsuccessful attempts also burn it
        Epoch e=publication;
        if(t==null||e==null||t.publication!=e||e.holder!=g||g.R[4]!=e.owner||
                g.R[0]!=e.row||g.R[1]!=e.worker||g.R[14]!=t.link||
                (g.R[15]&~1)!=(e.worker&~1)||(g.CPSR&32)==0||
                g.rw(e.owner+4)!=e.row||g.rw(e.slot)!=e.worker){
            refused++;return 0;
        }
        privateEntries++;
        return JavaBlock0.runPrivate(g,e.worker);
    }
}
