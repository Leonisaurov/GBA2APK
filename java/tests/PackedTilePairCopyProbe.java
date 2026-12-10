package com.gba2apk.game;
import java.nio.file.Files;
import java.nio.file.Paths;
public final class PackedTilePairCopyProbe {
    static void missing(Runnable action){
        try{action.run();throw new AssertionError("unexpected generic tile read");}
        catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
    }
    public static void main(String[] args)throws Exception{
        byte[] rom=Program.NO_CARTRIDGE?new byte[0]:Files.readAllBytes(Paths.get(args[0]));
        int obj=Integer.parseInt(args[1]),offset=Integer.parseInt(args[2]),rows=Integer.parseInt(args[3]),
            src1=Integer.parseInt(args[4]),src2=Integer.parseInt(args[5]),done=Integer.parseInt(args[6]),
            seed=Integer.parseInt(args[7]),arm=Integer.parseInt(args[8]),ret=Integer.parseInt(args[9]);
        int end=offset+68*rows;
        Game g=new Game(rom);g.ww(obj-4,end+8);int oldSp=g.R[13];g.R[8]=0x123445ab;
        for(int i=offset-65;i<=end;i++)g.wb(obj+i,0xad);
        g.stepLogicFrame(700000);
        if(g.R[15]!=done||g.R[13]!=oldSp||g.R[8]!=0x123445ab||g.rb(obj+offset-65)!=0xad||
            g.rb(obj+end-4)!=0xad||g.rb(obj+end)!=0xad)throw new AssertionError("bad return or extent");
        for(int r=0;r<rows;r++){
            int row=obj+offset+68*r-64;
            for(int j=0;j<64;j++){
                int k=j%32,which=j/32,v=(((k+which+seed)%5)<<4)|((3*k+which+seed)%6);
                if(g.rb(row+j)!=v)throw new AssertionError("mismatch "+r+":"+j);
            }
            if(g.rb(row+64)!=0||g.rb(row+65)!=0xad)throw new AssertionError("non-pixel field mismatch");
        }
        if(Program.NO_CARTRIDGE){
            missing(()->g.rh(src1));missing(()->g.rh(src2));missing(()->g.rb(src1+32));
            g.CPSR=(g.CPSR&~(Game.CPSR_T|Game.N|Game.V));g.R[15]=arm+4;g.R[0]=obj+offset-64;
            g.R[1]=src1;g.R[2]=30;g.R[4]=obj+offset;g.R[5]=obj+end;g.R[6]=0;g.R[7]=src2;g.R[8]=src1;g.R[14]=ret+2;
            missing(()->Program.run(g,arm+4));
            if(g.R[1]!=src1)throw new AssertionError("wrong link changed index");
        }
        System.out.printf("pc=%x r13=%x layout=%d,%d\n",done,oldSp,offset,rows);
    }
}
