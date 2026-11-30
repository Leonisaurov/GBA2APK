package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class StatusPoolDispatchProbe {
    public static void main(String[] args)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(args[0]));
        int[] v=new int[args.length-1];
        for(int i=1;i<args.length;i++)v[i-1]=Integer.parseInt(args[i]);
        for(int flag:new int[]{0,1,0x82,0x9f})for(int index=-1;index<=v[3];index++){
            Game g=new Game(rom);g.R[v[1]]=2;g.R[v[2]]=index+1;
            g.wb(v[0]+8,flag);
            g.stepFrame(700000);
            boolean select=(flag&1)!=0&&index>=0&&index<v[3];
            int pc=select?v[4]+4*index:v[5];
            if(g.R[15]!=pc+2||g.R[7]!=(select?0x44+index:127)||(g.CPSR&32)==0)
                throw new AssertionError("rama incorrecta "+flag+" / "+index);
            System.out.printf("%d %d %08x %08x %08x%n",flag,index,g.R[15],g.R[0],g.CPSR);
        }
    }
}
