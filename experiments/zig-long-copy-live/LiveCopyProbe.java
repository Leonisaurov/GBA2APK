package com.gba2apk.game;
import java.util.ArrayList;
public final class LiveCopyProbe {
    static final int SRC=0x080006b4,DST=0x020000e0,N=212,ENTRY=0x08000261,
        LOOP=0x080002b1,TAIL=0x08000333,RET=0x08000151,SP=0x03007f00;
    static final class Done extends RuntimeException{}
    static void require(boolean b,String why){if(!b)throw new AssertionError(why);}
    static Game start(){Game g=new Game(new byte[0]);g.wb(DST-1,0xa5);g.wb(DST+N,0x5a);return g;}
    static int pattern(int i){return (i*17+91)&255;}
    public static void main(String... args){
        require(Program.NO_CARTRIDGE,"strict output");
        Game g=start();
        ArrayList<Integer> stores=new ArrayList<>();
        int[] loops={0},tail={0},lastCycle={0};
        g.zigWriteWitness=a->{if(a>=DST-1&&a<=DST+N)stores.add(a-DST);};
        g.blockObserver=k->{
            if(k==ENTRY){
                require(g.R[14]==RET&&(g.CPSR&63)==0x30&&g.R[13]==SP,
                        "actual BL has exact Thumb link and entry SP");
            }
            if(k==LOOP){
                int i=loops[0]++;
                require(i<52&&g.R[2]==SRC+4+4*i&&g.R[4]==DST+4+4*i&&g.R[5]==52-i&&g.R[14]==RET,
                        "original advancing source/destination and countdown at loop "+i);
                require(g.cycle>lastCycle[0],"monotonic JVM modeled cycles");lastCycle[0]=g.cycle;
            }
            if(k==TAIL){
                tail[0]++;
                require(g.R[0]==DST+208&&g.R[1]==SRC+208&&g.R[4]==DST+212&&g.R[5]==0,
                        "original final quartet cursor after descending count");
            }
            if(k==RET){
                require(g.R[0]==RET&&g.R[14]==RET&&g.R[13]==SP&&(g.CPSR&63)==0x30,
                        "original POP/BX returns Thumb and balances stack");
                require(g.R[1]==pattern(N-3)&&g.R[2]==pattern(N-2)&&g.R[3]==pattern(N-4),
                        "original live tail register values");
                throw new Done();
            }
        };
        try{g.stepLogicFrame(200000);throw new AssertionError("no actual return");}catch(Done success){}
        require(loops[0]==52&&tail[0]==1,"expected one long taken branch");
        ArrayList<Integer> expected=new ArrayList<>();
        for(int p:new int[]{3,2,1,0})expected.add(p);
        for(int p=4;p<N;p+=4)for(int delta:new int[]{0,3,2,1})expected.add(p+delta);
        for(int p:new int[]{208,211,210,209})expected.add(p);
        require(stores.equals(expected),"216 translated stores in order including repeated quartet");
        for(int i=0;i<N;i++)require(g.rb(DST+i)==pattern(i),"payload lane "+i);
        require(g.rb(DST-1)==0xa5&&g.rb(DST+N)==0x5a,"untouched neighbors");
        try{g.rb(SRC);throw new AssertionError("generic ROM readable");}
        catch(IllegalStateException e){require(e.getMessage().contains("lectura de cartucho no traducida"),"wrong ROM exception");}
        Game bad=start();bad.blockObserver=k->{if(k==ENTRY)bad.R[14]+=4;};
        try{bad.stepLogicFrame(200000);throw new AssertionError("wrong LR executed transfer");}
        catch(IllegalStateException e){require(e.getMessage().contains("lectura de cartucho no traducida"),"wrong denial");}
        for(int i=0;i<N;i++)require(bad.rb(DST+i)==0,"wrong LR touched bytes");
        require(bad.rb(DST-1)==0xa5&&bad.rb(DST+N)==0x5a,"wrong LR touched guards");
        Game wrongCursor=start();
        wrongCursor.blockObserver=k->{if(k==LOOP)wrongCursor.R[4]+=4;};
        try{wrongCursor.stepLogicFrame(200000);throw new AssertionError("wrong cursor ran bulk");}
        catch(IllegalStateException e){require(e.getMessage().contains("lectura de cartucho no traducida"),"wrong bulk denial");}
        for(int i=0;i<N;i++)require(wrongCursor.rb(DST+i)==(i<4?pattern(i):0),"wrong cursor changed bulk");
        require(wrongCursor.rb(DST-1)==0xa5&&wrongCursor.rb(DST+N)==0x5a,"wrong cursor touched guards");
        System.out.println("PASS live Zig-shaped BL→52 cursor steps→216 original stores→Thumb BX, exact 212 bytes; wrong LR before stores, wrong cursor before bulk");
    }
}
