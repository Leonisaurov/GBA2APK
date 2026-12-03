final class RetainedOwnerEpochProbe {
    static final int ROW=0x02000600, TARGET=0x08000141, SLOT=ROW+4;
    static final class Fixture {
        final byte[] bus=new byte[RetainedOwnerEpoch.SPAN];
        final RetainedOwnerEpoch authority=new RetainedOwnerEpoch();
        RetainedOwnerEpoch.Epoch live=authority.activate(7,13,ROW,16);
        RetainedOwnerEpoch.Lease ticket;
        Fixture(){publish();}
        void publish(){cpu(SLOT,4,TARGET);ticket=authority.publish(live,4,TARGET);}
        void cpu(int addr,int width,int value){
            if(width!=1&&width!=2&&width!=4)throw new IllegalArgumentException("width");
            addr&=~(width-1); // Game.wh/ww align before store
            for(int i=0;i<width;i++)if((((addr+i)>>>24)&15)==2){
                authority.writeByte(addr+i);
                bus[(addr+i)&(bus.length-1)]=(byte)(value>>>(8*i));
            }
        }
        void dma(int addr,int width,int value,int beats,int stride){
            for(int i=0;i<beats;i++)cpu(addr+i*stride,width,value); // same committed byte sink
        }
        int peek(){int x=0;for(int i=0;i<4;i++)x|=(bus[(SLOT+i)&(bus.length-1)]&255)<<(8*i);return x;}
        boolean admitted(){return authority.admits(ticket,7,13,ROW,peek());}
    }
    static int cases;
    static void check(boolean flag,String why){cases++;if(!flag)throw new AssertionError(why);}
    static void rejects(Runnable action,String why){
        try {action.run();throw new AssertionError(why);}
        catch(IllegalArgumentException expected){cases++;}
    }
    public static void main(String[] args){
        Fixture f=new Fixture();
        check(f.admitted(),"registration works");
        check(!f.authority.admits(f.ticket,8,13,ROW,TARGET),"different actor");
        check(!f.authority.admits(f.ticket,7,14,ROW,TARGET),"different task");
        check(!f.authority.admits(f.ticket,7,13,ROW+16,TARGET),"different row");
        check(!f.authority.admits(f.ticket,7,13,ROW,TARGET+2),"different live word");
        // Test every lane, alignment and three mirrors including Game's
        // region-nibble alias. Test aligned non-overlap on both sides too.
        for(int mirror:new int[]{0,0x40000,0xc0000,0x10040000})
            for(int width:new int[]{1,2,4})for(int delta=-4;delta<8;delta++){
                f.publish();
                int addr=SLOT+mirror+delta, first=(addr&~(width-1))&0x3ffff, slot=SLOT&0x3ffff;
                boolean overlap=first<slot+4&&slot<first+width;
                f.cpu(addr,width,TARGET);
                check(f.admitted()!=overlap,"CPU canonical overlap width="+width+" delta="+delta);
            }
        f.publish();f.cpu(SLOT+0x40000,4,TARGET);
        check(f.peek()==TARGET&&!f.admitted(),"equal-word CPU alias invalidates");
        f.publish();f.cpu(SLOT,4,TARGET+2);f.cpu(SLOT,4,TARGET);
        check(f.peek()==TARGET&&!f.admitted(),"overwrite-back does not reauthorize");
        f.publish();
        for(int i=0;i<60;i++){f.cpu(ROW+8,4,i);f.cpu(ROW+13,1,i);f.dma(ROW+8,2,i,2,2);}
        check(f.admitted(),"animation and counter beats outside slot survive");
        for(int width:new int[]{2,4})for(int mirrors:new int[]{0,0x40000})
            for(int stride:new int[]{-width,0,width}){
                f.publish();f.dma(SLOT+mirrors-stride,width,TARGET,2,stride);
                check(!f.admitted(),"DMA overlapping canonical beat width="+width+" stride="+stride);
            }
        f.publish();f.dma(SLOT,4,TARGET,1,0);
        check(f.peek()==TARGET&&!f.admitted(),"equal-word DMA invalidates");
        f.publish();f.authority.replaceRange(SLOT-4,4);
        check(f.admitted(),"semantic replacement touching boundary only");
        f.authority.replaceRange(SLOT+3,1);
        check(f.peek()==TARGET&&!f.admitted(),"sparse replacement invalidates without byte store");
        f.publish();RetainedOwnerEpoch.Lease old=f.ticket;
        RetainedOwnerEpoch.Epoch released=f.live;f.authority.deactivate(released);
        check(!f.admitted(),"free revokes even with original word");
        f.live=f.authority.activate(7,13,ROW,16);
        rejects(()->f.authority.publish(released,4,TARGET),"old epoch cannot publish");
        f.publish();
        check(f.admitted()&&!f.authority.admits(old,7,13,ROW,TARGET),"same IDs after reuse differ");
        rejects(()->f.authority.deactivate(released),"stale free cannot affect new epoch");
        check(f.admitted(),"stale free leaves new epoch intact");
        byte[] snapshot=f.bus.clone();old=f.ticket;
        f.authority.restoreOrClear();System.arraycopy(snapshot,0,f.bus,0,snapshot.length);
        check(f.peek()==TARGET&&!f.admitted(),"snapshot bytes do not restore host authority");
        RetainedOwnerEpoch.Epoch beforeRestore=f.live;
        rejects(()->f.authority.publish(beforeRestore,4,TARGET),"restore cuts epoch too");
        f.live=f.authority.activate(7,13,ROW,16);f.publish();
        check(f.admitted()&&!f.authority.admits(old,7,13,ROW,TARGET),"post-restore requires fresh publication");
        rejects(()->f.authority.activate(7,13,ROW+0x40000,16),"row proof never accepts mirrors");
        System.out.println("PASS "+cases+" synthetic retained-owner epoch checks; no Game hook");
    }
}
