package com.gba2apk.game;
final class Probe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);int prev=0, slow=0;
        for(int f=1;f<=10;f++){
            g.stepLogicFrame(500000);
            int n=g.rw(0x02002000);
            if(n==prev)continue;
            if(n!=prev+1||n>8)throw new AssertionError("VBlank journal sequence");
            int p=0x02002000+4*n;
            System.out.printf("%d %d %d %d%n",n,f,g.rh(p),g.rh(p+2));
            prev=n;
            int slowN=g.rw(0x02002040);
            if(slowN==slow)continue;
            if(slowN!=slow+1)throw new AssertionError("alternate VBlank journal sequence");
            p=0x02002040+4*slowN;
            System.out.printf("slow %d %d %d %d%n",slowN,f,g.rh(p),g.rh(p+2));
            slow=slowN;
        }
    }
}
