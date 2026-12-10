package com.gba2apk.game;
public final class EpochWitness {
    static final int DEST=EpochBank.key(1)&~1;
    static Game boot(int second){
        Game g=new Game(new byte[0]);g.stepLogicFrame(300000);
        int[] want={0x77,9,second,0x77,0x051c002a};
        for(int i=0;i<want.length;i++)if(g.rw(0x02000000+i*4)!=want[i])throw new AssertionError("word "+i);
        return g;
    }
    static void denied(Game g,boolean thumb,String reason){
        g.R[15]=DEST;
        g.CPSR=(g.CPSR&~32)|(thumb?32:0);
        try{Program.run(g,DEST|(thumb?1:0));throw new AssertionError("invalid image dispatched");}
        catch(IllegalStateException e){if(!e.getMessage().contains(reason))throw e;}
    }
    public static void main(String[] args)throws Exception{
        final int second=Integer.parseInt(args[0]);final boolean thumb=second==120;
        Game neverInstalled=new Game(new byte[0]);
        denied(neverInstalled,true,"sin imagen válida");
        Game normal=boot(second);
        if(normal.epochImage()!=2)throw new AssertionError("wrong active bank");
        denied(normal,!thumb,"modo o entrada");
        normal.R[15]=0x080000f0;normal.R[9]=0x040000d4;
        normal.R[0]=0x08000180;normal.R[2]=DEST;normal.R[5]=0x84000009;
        if(EpochBank.install(normal,0)||normal.epochImage()!=2)throw new AssertionError("changed count published an image");
        // A field-for-field clone is never a registered authority.
        java.lang.reflect.Field descriptor=EpochBank.class.getDeclaredField("D2");
        descriptor.setAccessible(true);
        EpochDescriptor d=(EpochDescriptor)descriptor.get(null);
        EpochDescriptor clone=new EpochDescriptor(d.id,d.pc,d.source,d.dest,d.control,d.end,
            d.base,d.srcReg,d.dstReg,d.ctlReg,d.key,d.imageHash,d.installerHash);
        normal.R[15]=d.pc;normal.CPSR&=~32;
        normal.R[d.base]=0x040000d4;normal.R[d.srcReg]=d.source;
        normal.R[d.dstReg]=d.dest;normal.R[d.ctlReg]=d.control;
        if(normal.installExactEpoch(clone)||normal.hasEpoch(clone)||!normal.hasEpoch(d))
            throw new AssertionError("unregistered cloned descriptor");
        Game near=boot(second);
        near.wb(DEST+0x20,0xff);
        if(near.epochImage()!=2)throw new AssertionError("nonoverlap revoked");
        for(int width:new int[]{1,2,4}){
            Game changed=boot(second);
            if(width==1)changed.wb(DEST+0x8000,0); // mirror of same physical live byte
            if(width==2)changed.wh(DEST+2,0);
            if(width==4)changed.ww(DEST+4,0);
            denied(changed,thumb,"sin imagen válida");
        }
        Game dma=boot(second);
        dma.ww(0x02001000,0x12345678);
        dma.ww(0x040000d4,0x02001000);dma.ww(0x040000d8,DEST);
        dma.ww(0x040000dc,0x84000001); // ordinary unknown copy, not either typed installation
        if(dma.rw(DEST)!=0x12345678)throw new AssertionError("ordinary DMA failed");
        denied(dma,thumb,"sin imagen válida");
        Game partial=boot(second);
        partial.ww(0x02001000,0x0a0b0c0d);
        partial.ww(0x02001004,0x12345678);
        partial.ww(0x040000d4,0x02001000);partial.ww(0x040000d8,DEST+0x8000-4);
        partial.ww(0x040000dc,0x84000002); // first beat outside; second aliases exactly into the live interval
        if(partial.rw(DEST-4)!=0x0a0b0c0d||partial.rw(DEST)!=0x12345678)
            throw new AssertionError("partial/mirrored DMA bytes wrong");
        denied(partial,thumb,"sin imagen válida");
        Game soft=boot(second);
        soft.CPSR&=~32;soft.swi(0,0);
        if(soft.epochImage()!=2)throw new AssertionError("disjoint SoftReset revoked image");
        soft.R[0]=1;soft.swi(0x10000,0);
        if(soft.epochImage()!=2)throw new AssertionError("EWRAM-only clear revoked IWRAM image");
        soft.R[0]=2;soft.swi(0x10000,0);
        denied(soft,thumb,"sin imagen válida");
        if(EpochBank.descriptor(1).equals(EpochBank.descriptor(2))||
            EpochBank.installerDescriptor(1).equals(EpochBank.installerDescriptor(2)))
            throw new AssertionError("manifest aliases distinct translations or suppliers");
        System.out.println("PASS detached F1 9/"+second+"; exact descriptor, stale mode, wrong count, mirrored/partial DMA, CPU writes, selective resets");
    }
}
