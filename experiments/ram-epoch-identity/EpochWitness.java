package com.gba2apk.game;
public final class EpochWitness {
    static final int DEST=0x03002000;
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
    public static void main(String[] args){
        final int second=Integer.parseInt(args[0]);final boolean thumb=second==120;
        Game neverInstalled=new Game(new byte[0]);
        denied(neverInstalled,true,"sin imagen válida");
        Game normal=boot(second);
        if(normal.experimentalRamImage!=2)throw new AssertionError("wrong active bank");
        denied(normal,!thumb,"modo o entrada");
        normal.R[15]=0x080000f0;normal.R[9]=0x040000d4;
        normal.R[0]=0x08000180;normal.R[2]=DEST;normal.R[5]=0x84000009;
        if(EpochBank.install(normal,0)||normal.experimentalRamImage!=2)throw new AssertionError("changed count published an image");
        Game near=boot(second);
        near.wb(DEST+0x20,0xff);
        if(near.experimentalRamImage!=2)throw new AssertionError("nonoverlap revoked");
        for(int width:new int[]{1,2,4}){
            Game changed=boot(second);
            if(width==1)changed.wb(0x0300a000,0); // mirror of same physical live byte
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
        System.out.println("PASS detached F1 9/"+second+"; stale mode, wrong count, CPU/DMA writes rejected");
    }
}
