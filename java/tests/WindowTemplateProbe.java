package com.gba2apk.game;
public final class WindowTemplateProbe {
    public static void main(String[] args){
        int id=Integer.parseInt(args[0]),table=Integer.parseInt(args[1]),rows=Integer.parseInt(args[2]);
        int object=0x02001000,buf=0x02002100;
        for(int r=0;r<rows;r++){
            Game g=new Game(new byte[0]);g.R[4]=object;g.R[1]=r;g.R[5]=r;
            int dest=buf+(id==0?0:24*r);g.ww(object+16,buf);g.ww(dest-4,0x52921102);g.ww(dest+24,0x19332215);
            g.stepLogicFrame(700000);
            for(int j=0;j<6;j++){
                int value=Integer.parseInt(args[3+6*r+j]);
                if(g.rw(dest+4*j)!=value||NativeWindowLayout.template0(g,table+24*r+4*j,j)!=value)
                    throw new AssertionError("template row "+r+", field "+j+" and variant "+id);
            }
            if(g.rw(dest-4)!=0x52921102||g.rw(dest+24)!=0x19332215)
                throw new AssertionError("LDM/STM length");
            try{NativeWindowLayout.template0(g,table+24*rows,0);throw new AssertionError("unmapped configuration");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS six verified menu fields preserve both LDM/STM arms");
    }
}
