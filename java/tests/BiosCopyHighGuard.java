package com.gba2apk.game;

public final class BiosCopyHighGuard {
    private static final int DST=0x02010400, CANARY=0x19ab, RAM=0x02010600;
    private static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    private static Game game(int source,int control,boolean fast){
        Game g=new Game(new byte[0]);
        check(Program.NO_CARTRIDGE,"expected detached fixture");
        for(int i=-1;i<=16;i++)g.wh(DST+2*i,CANARY);
        for(int i=0;i<16;i++)g.wh(RAM+2*i,0x2100+i);
        g.ww(0x06000000,0x76543210);
        g.R[0]=source;g.R[1]=DST;g.R[2]=control;g.R[7]=fast?1:0;
        return g;
    }
    private static void runHigh(int source,int control,boolean fast){
        Game g=game(source,control,fast);
        String message="";
        try{g.stepFrame(700000);}catch(IllegalStateException e){message=e.getMessage();}
        for(int i=-1;i<=16;i++)check(g.rh(DST+2*i)==CANARY,"unmodeled source silently wrote destination "+i);
        check(message.contains("BIOS")&&message.contains(Integer.toUnsignedString(source,16)), "missing high-source diagnostic: "+message);
    }
    private static void runMapped(int source,int control,boolean fast,int words,boolean fill){
        Game g=game(source,control,fast);g.stepFrame(700000);
        for(int i=-1;i<=16;i++){
            int v=CANARY;
            if(i>=0&&i<words)v=0x2100+(fill?i&1:i);
            check(g.rh(DST+2*i)==v,"mapped/low copy changed behavior "+i);
        }
    }
    public static void main(String[] args){
        runHigh(0x16000000,2,false);
        runHigh(0x16000000,0x01000002,false);
        runMapped(0x96000000,0x04000002,false,0,false);
        runMapped(0xf6000000,0x05000002,false,0,false);
        runHigh(0x16000100,0x04000002,false);
        runMapped(0x80000100,8,true,0,false);
        runMapped(0xfffffff0,0x01000008,true,0,true);
        runHigh(0x16000000,8,true);
        runHigh(0x16000000,0x01000008,true);
        runMapped(RAM,2,false,2,false);
        runMapped(RAM,0x04000002,false,4,false);
        runMapped(RAM,8,true,16,false);
        runMapped(RAM,0x01000008,true,16,true);
        runMapped(0x01000000,2,false,0,false);
        runMapped(0x16000000,0,false,0,false);
        System.out.println("PASS detached ARM CpuSet/FastSet: positive high sources stay strict; signed-negative source gate preserves canaries");
    }
}
