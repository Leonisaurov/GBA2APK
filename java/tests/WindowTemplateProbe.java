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
        int i=3+6*rows,pc=Integer.parseInt(args[i]),holder=Integer.parseInt(args[i+1]),source=Integer.parseInt(args[i+2]);
        for(int speed=0;speed<8;speed++){
            Game g=new Game(new byte[0]);int cfg=0x02007000,end=0x02008000;
            g.ww(holder,cfg);g.wb(cfg+20,0xa0|speed);g.R[15]=pc;g.R[14]=end|1;g.CPSR|=32;
            for(int j=0;j<20&&g.R[15]!=end;j++)if(Program.run(g,g.R[15]|1)==0)throw new AssertionError("speed branch");
            int index=speed>2?1:speed,value=index==0?8:index==1?4:1;
            if(g.R[15]!=end||g.R[0]!=value||g.rb(cfg+20)!=(0xa0|index)||g.textSpeedIndex(source+index,source)!=value)
                throw new AssertionError("text speed and reset bits");
        }
        int font=Integer.parseInt(args[i+3]),catalog=Integer.parseInt(args[i+4]),count=Integer.parseInt(args[i+5]);
        for(int keyIndex=-1;keyIndex<count;keyIndex++){
            int key=keyIndex<0?255:Integer.parseInt(args[i+6+2*keyIndex]),
                callback=keyIndex<0?0:Integer.parseInt(args[i+7+2*keyIndex]),end=0x02008000;
            Game g=new Game(new byte[0]);g.R[0]=key;g.R[15]=font;g.R[14]=end|1;g.CPSR|=32;
            for(int j=0;j<100&&g.R[15]!=end;j++)if(Program.run(g,g.R[15]|1)==0)throw new AssertionError("font loop");
            if(g.R[15]!=end||g.R[0]!=callback)throw new AssertionError("font callback");
            if(keyIndex>=0&&(NativeWindowLayout.font0(g,catalog+8*keyIndex,false)!=key||
                NativeWindowLayout.font0(g,catalog+8*keyIndex+4,true)!=callback))
                throw new AssertionError("font table fields");
        }
        System.out.println("PASS six verified menu fields preserve both LDM/STM arms");
    }
}
