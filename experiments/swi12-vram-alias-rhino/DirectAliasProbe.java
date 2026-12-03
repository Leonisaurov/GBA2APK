package com.gba2apk.game;

public final class DirectAliasProbe {
    static void require(boolean ok,String msg){if(!ok)throw new AssertionError(msg);}
    public static void main(String[] args)throws Exception{
        int n=Integer.parseInt(args[0]),dest=n>=2?0x06017ffc:0x06010040;
        boolean admitted=args.length==2&&Integer.parseInt(args[1])>n;
        require(Program.NO_CARTRIDGE,"detached only");
        Game g=new Game(new byte[0]);
        try{g.stepLogicFrame(700000);}
        catch(IllegalStateException e){
            if(admitted||!e.getMessage().contains("cartucho no traducida"))throw e;
            require(g.rw(dest)==0x66554433&&g.rw(n>=2?0x06000000:dest+4)==0xbbaa9988,"rejected case wrote texture");
            System.out.println("PASS unadmitted VRAM SWI refuses before destination effects");
            return;
        }
        require(admitted,"unproved case executed");
        require(g.rw(0x02000400+20)==0x7c592ab1,"guest did not complete");
        for(int i=0;i<10;i++)System.out.printf("%08x%s",g.rw(0x02000400+new int[]{0,4,8,12,16,20,0x3c,0x40,0x44,0x48}[i]),i==9?"\n":" ");
    }
}
