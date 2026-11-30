package com.gba2apk.game;
public final class StackFlashLoopsProbe {
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE)throw new AssertionError("necesita JVM sin ROM");
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        for(int n:new int[]{0,8})for(int mismatch:new int[]{-1,3,7}){
            Game g=new Game(new byte[0]);g.R[13]=v[3];g.wb(v[4],n);g.ww(v[5],v[1]);
            for(int j=0;j<9;j++){
                g.wb(v[1]+j,0x41+j);
                g.wb(v[2]+j,v[0]==1&&j!=mismatch?0x41+j:0x99);
            }
            g.stepFrame(700000);
            if(g.R[7]!=0x65)throw new AssertionError("no retornó");
            if(v[0]==0){
                for(int j=0;j<8;j++)if(g.rb(v[2]+j)!=(j<n?0x41+j:0x99))throw new AssertionError("copiado "+j);
                if(g.rb(v[2]+8)!=0x99||g.R[1]!=v[2]+n)throw new AssertionError("copia fuera de rango");
            }else if(g.R[0]!=(mismatch>=0&&mismatch<n?v[2]+mismatch:0))
                throw new AssertionError("verificación de primer error incorrecta");
            int addr=v[3]-68;
            if(g.stackFlashMark(addr+1)==0)throw new AssertionError("no preparó el código");
            try{g.rb(addr);throw new AssertionError("código expuesto");}
            catch(IllegalStateException e){if(!e.getMessage().contains("IWRAM no convertido"))throw e;}
            g.wb(addr+4,0x11);
            if(g.stackFlashMark(addr+1)!=0||g.stackFlashMark(addr+13)!=0)
                throw new AssertionError("reescritura parcial no invalidó cierre completo");
        }
        System.out.println("PASS positioned Flash leaf, exact bytes/first mismatch and invalidation");
    }
}
