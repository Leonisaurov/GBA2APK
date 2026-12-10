package com.gba2apk.game;
import java.util.ArrayList;
public final class QueueProbe {
    static final int N=212,SP=0x03007f00;
    static int SRC,DST,ENTRY,LOOP,TAIL,RET,shift;
    static final class Done extends RuntimeException{}
    static void require(boolean b,String why){if(!b)throw new AssertionError(why);}
    static Game start(){Game g=new Game(new byte[0]);for(int i=0;i<N;i++)g.wb(DST+i,0x77);g.wb(DST-1,0xa5);g.wb(DST+N,0x5a);return g;}
    static int pattern(int i){return i<208?0:((1536+shift)>>>((i-208)*8))&255;}
    public static void main(String... args){
        shift=Integer.decode(args[0]); SRC=0x080006b4-shift;DST=0x020000e0+shift;
        ENTRY=0x08000261+shift; LOOP=0x080002b1+shift;TAIL=0x08000333+shift;RET=0x08000151+shift;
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
        for(int i=0;i<N;i++)require(bad.rb(DST+i)==0x77,"wrong LR touched bytes");
        require(bad.rb(DST-1)==0xa5&&bad.rb(DST+N)==0x5a,"wrong LR touched guards");
        Game wrongCursor=start();
        wrongCursor.blockObserver=k->{if(k==LOOP)wrongCursor.R[4]+=4;};
        try{wrongCursor.stepLogicFrame(200000);throw new AssertionError("wrong cursor ran bulk");}
        catch(IllegalStateException e){require(e.getMessage().contains("lectura de cartucho no traducida"),"wrong bulk denial");}
        for(int i=0;i<N;i++)require(wrongCursor.rb(DST+i)==(i<4?pattern(i):0x77),"wrong cursor changed bulk");
        require(wrongCursor.rb(DST-1)==0xa5&&wrongCursor.rb(DST+N)==0x5a,"wrong cursor touched guards");
        Game ime=start();ime.wh(0x04000208,1);
        try{ime.stepLogicFrame(200000);throw new AssertionError("IME-on executed transfer");}
        catch(IllegalStateException e){require(e.getMessage().contains("lectura de cartucho no traducida"),"wrong IME denial");}
        for(int i=0;i<N;i++)require(ime.rb(DST+i)==0x77,"IME touched bytes");
        Game injected=start();
        injected.R[0]=DST;injected.R[1]=SRC;injected.R[2]=N;
        injected.R[13]=SP;injected.R[14]=RET;injected.R[15]=ENTRY&~1;injected.CPSR=0x30;
        try{injected.stepLogicFrame(200000);throw new AssertionError("an exact tuple without BL obtained permission");}
        catch(IllegalStateException e){require(e.getMessage().contains("lectura de cartucho no traducida"),"wrong injected denial");}
        for(int i=0;i<N;i++)require(injected.rb(DST+i)==0x77,"injected wrote queue");
        System.out.println("PASS live Zig-shaped BL→52 cursor steps→216 original stores→Thumb BX, exact 212 bytes; wrong LR before stores, wrong cursor before bulk");
    }
}
