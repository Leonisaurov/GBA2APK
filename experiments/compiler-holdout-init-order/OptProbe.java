package com.gba2apk.game;
public final class OptProbe {
    public static void main(String[] a){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached only");
        Game g=new Game(new byte[0]);
        g.stepLogicFrame(700000);
        int[] expected={0x12739,0x127,0x12739,0x61};
        for(int i=0;i<4;i++)if(g.rw(0x02000100+4*i)!=expected[i])
            throw new AssertionError("wrong activation/return order");
        int dispatch=Integer.parseInt(a[0]), r=Integer.parseInt(a[1]), hiReg=Integer.parseInt(a[2]),
            lo=Integer.parseInt(a[3]),hi=Integer.parseInt(a[4]), result=Integer.parseInt(a[5]);
        for(int bad:new int[]{lo-4,lo+1}){
            Game wrong=new Game(new byte[0]);
            wrong.CPSR|=Game.CPSR_T;
            wrong.R[15]=dispatch&~1;wrong.R[r]=bad;wrong.R[hiReg]=hi;
            int before=wrong.R[result];
            try{Program.run(wrong,dispatch);throw new AssertionError("accepted neighboring slot");}
            catch(IllegalStateException e){
                if(!e.getMessage().contains("constructor slot not proved"))throw e;
                if(wrong.R[r]!=bad||wrong.R[result]!=before)throw new AssertionError("failed guard mutated registers");
            }
        }
        if(a.length==7&&a[6].equals("--check-ime")){
            Game irq=new Game(new byte[0]);
            irq.CPSR|=Game.CPSR_T;
            irq.R[15]=dispatch&~1;irq.R[r]=lo;irq.R[hiReg]=hi;
            int before=irq.R[result];
            irq.wh(0x04000208,1);
            try{Program.run(irq,dispatch);throw new AssertionError("accepted IRQ-enabled constructor");}
            catch(IllegalStateException e){
                if(!e.getMessage().contains("constructor con IRQ habilitada"))throw e;
                if(irq.R[r]!=lo||irq.R[result]!=before)throw new AssertionError("failed IRQ guard mutated registers");
            }
        }
        System.out.println("PASS detached F1 preinit and init callback order, return and neighboring/misaligned slot refusal");
    }
}
