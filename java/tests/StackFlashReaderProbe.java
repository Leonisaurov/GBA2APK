package com.gba2apk.game;
public final class StackFlashReaderProbe {
    public static void main(String[] args){
        int slot=Integer.parseInt(args[0]),sp=Integer.parseInt(args[1]),save=Integer.parseInt(args[2]),value=Integer.parseInt(args[3]);
        Game g=new Game(new byte[0]);g.R[13]=sp;g.wb(save,value);
        g.stepFrame(700000);
        int dest=sp-20;
        if(g.R[7]!=0x5e||g.R[0]!=value||g.rw(slot)!=dest+1)throw new AssertionError("lectura dinámica en pila incorrecta");
        try{g.rw(dest);throw new AssertionError("bytes de código expuestos");}
        catch(IllegalStateException expected){
            if(!expected.getMessage().contains("IWRAM no convertido"))throw expected;
        }
        g.ww(dest,0x47707800);g.R[15]=dest;g.R[0]=save;
        try{g.stepFrame(700000);throw new AssertionError("código escrito como bytes logró ejecutarse");}
        catch(IllegalStateException expected){
            if(!expected.getMessage().contains("bloque sin traducir"))throw expected;
        }
        System.out.println("PASS ROM-free dynamic stack reader and invalidation on write");
    }
}
