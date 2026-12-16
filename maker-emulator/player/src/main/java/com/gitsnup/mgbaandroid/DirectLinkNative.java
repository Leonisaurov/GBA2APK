package com.gitsnup.mgbaandroid;

/** Native calls are only made by DirectLinkOwner on the Direct core's owner. */
final class DirectLinkNative {
    private DirectLinkNative() {}
    static native int begin(long core,long generation,int role);
    static native boolean multi(long core);
    static native boolean peer(long core,long generation,boolean mode);
    static native int transfer(long core);
    static native boolean take(long core,long[] event);
    static native boolean accept(long core,long generation,long round,int word,int kind,int baud);
    static native long work(long core,int keys,int budget,int[] pixels);
    static native void cancel(long core);

    static final DirectLinkOwner.Core API=new DirectLinkOwner.Core() {
        public int begin(long c,long g,int r){return DirectLinkNative.begin(c,g,r);}
        public boolean multi(long c){return DirectLinkNative.multi(c);}
        public boolean peer(long c,long g,boolean m){return DirectLinkNative.peer(c,g,m);}
        public int transfer(long c){return DirectLinkNative.transfer(c);}
        public boolean take(long c,long[] e){return DirectLinkNative.take(c,e);}
        public boolean accept(long c,long g,DirectLinkOwner.Packet p){
            return DirectLinkNative.accept(c,g,p.round,p.word,p.kind,p.baud);
        }
        public long work(long c,int k,int n,int[] p){return DirectLinkNative.work(c,k,n,p);}
        public void cancel(long c){DirectLinkNative.cancel(c);}
    };
}
