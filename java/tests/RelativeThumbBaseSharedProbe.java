package com.gba2apk.game;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;

public final class RelativeThumbBaseSharedProbe {
    private static void check(boolean p,String why){if(!p)throw new AssertionError(why);}
    private static void reject(Method helper,Game g,int reg,int expected)throws Exception{
        try {
            helper.invoke(null,g);
            throw new AssertionError("guarded load silently read a different relative table");
        } catch(InvocationTargetException e) {
            check(e.getCause() instanceof IllegalStateException &&
                e.getCause().getMessage().contains("selector fuera"),"wrong guard failure");
        }
        check(g.R[reg]==expected,"rejected helper modified the destination");
    }
    public static void main(String[] args)throws Exception{
        check(Program.NO_CARTRIDGE,"not detached");
        int rd=Integer.parseInt(args[0]),base=Integer.parseInt(args[1]),selector=Integer.parseInt(args[2]),
            table=Integer.parseInt(args[3]),done=Integer.parseInt(args[4]),firstOffset=Integer.parseInt(args[5]),
            scale=Integer.parseInt(args[6]),count=3;
        int[] cases={0x78,0x62,0x62,0x63,0x78};
        for(int i=-1;i<=count;i++){
            Game g=new Game(new byte[0]);g.R[selector]=i;
            for(int j=0;j<30&&g.pc()!=done;j++){
                int key=(g.pc()&~1)|((g.CPSR&Game.CPSR_T)!=0?1:0);
                check(Program.run(g,key)!=0,"no translated case");
            }
            check(g.pc()==done&&(g.CPSR&Game.CPSR_T)!=0&&g.R[7]==cases[i+1],"wrong shared case/default");
        }
        Method helper=Class.forName("com.gba2apk.game.NativeLocalThumbDispatch$B0")
            .getDeclaredMethod("target0",Game.class);
        Game g=new Game(new byte[0]);g.R[base]=table;g.R[rd]=1<<scale;
        helper.invoke(null,g);
        check(g.R[rd]==firstOffset,"valid base incorrectly rejected");
        for(int bad:new int[]{table+(1<<scale),0x02000000,0x0a000000+(table-0x08000000)}){
            g.R[base]=bad;g.R[rd]=0;reject(helper,g,rd,0);
        }
        g.R[base]=table;
        if(scale==1){g.R[rd]=1;reject(helper,g,rd,1);}
        g.R[rd]=count<<scale;reject(helper,g,rd,count<<scale);
    }
}
