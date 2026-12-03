package com.gba2apk.game;

// Test-only observer on actually emitted blocks. No use outside this probe.
final class SchedulerWitness {
    static final int OWNER=0x02003100, ROW=0x02003200;
    private static int site, writes, reads, ownerReads;
    static int publishWrites, gapBlocks, privateEntries, refusals;
    private static boolean published,grant;
    static void init(Game g){
        site=writes=reads=ownerReads=publishWrites=gapBlocks=privateEntries=refusals=0;
        published=grant=false;
        g.wordObserver=(read,a,v)-> {
            if(read&&site==SyntheticSites.SCHEDULE&&a==OWNER+4&&v==ROW)ownerReads++;
            if(a!=ROW)return;
            if(read){ if(site==SyntheticSites.SCHEDULE)reads++; return; }
            publishWrites++;
            // A write to the slot kills previous proof even if bytes match.
            published=grant=false;
            if(site==SyntheticSites.PUBLISHER&&v==SyntheticSites.WORKER)writes++;
        };
    }
    static int run(Game g,int key){
        if(key==SyntheticSites.WORKER){
            boolean allowed=grant&&published&&g.R[4]==OWNER&&g.R[0]==ROW&&g.R[1]==key&&
                g.R[14]==SyntheticSites.FINISH;
            grant=false;
            if(!allowed){refusals++;return 0;}
            privateEntries++;
            return JavaBlock0.runPrivate(g,key);
        }
        site=key;
        writes=reads=ownerReads=0;
        int spent=JavaBlock0.run(g,key);
        if(spent<=0) return spent;
        int arrived=(g.R[15]&~1)|((g.CPSR>>>5)&1);
        if(key==SyntheticSites.PUBLISHER&&writes==1&&arrived==SyntheticSites.SEPARATOR)
            published=true;
        if(key==SyntheticSites.SEPARATOR)gapBlocks++;
        if(key==SyntheticSites.SCHEDULE)
            grant=published&&gapBlocks>0&&ownerReads==1&&reads==1&&arrived==SyntheticSites.WORKER&&
                g.R[0]==ROW&&g.R[1]==SyntheticSites.WORKER&&g.R[14]==SyntheticSites.FINISH;
        else grant=false;
        return spent;
    }
}
