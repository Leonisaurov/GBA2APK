package com.gba2apk.game;
// Optional witness for the exact public Tilemap Collision image only.
// This expectation is a regression check, not initializer-lowering authority.
public final class Cold {
    public static void main(String... argv) {
        Game g=new Game(new byte[0]);int[] early={0};boolean[] ready={false};
        g.zigWriteWitness=a->{if(!ready[0]&&a>=0x02000000&&a<0x020000d4)early[0]++;};
        g.blockObserver=k->{if(k==0x0800013b){ready[0]=true;
            if(early[0]!=216||g.rw(0x020000d0)!=4096)throw new AssertionError("queue budget/order");
            for(int i=0;i<208;i++)if(g.rb(0x02000000+i)!=0)throw new AssertionError("queue lane "+i);
            System.out.println("typed queue recovered at real Thumb link: "+early[0]+" writes, empty records, limit="+g.rw(0x020000d0));
        }};
        try {g.stepLogicFrame(10000);throw new AssertionError("unexpected cold frame completion");}
        catch(IllegalStateException e){
            if(!ready[0]||!e.getMessage().contains("lectura de cartucho no traducida: 0x8007b74 PC=80001f6"))throw e;
            System.out.println("first subsequent cold denial: "+e.getMessage().split("historial=")[0]);
        }
    }
}
