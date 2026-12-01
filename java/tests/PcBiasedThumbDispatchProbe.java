package com.gba2apk.game;

import java.util.Arrays;
import java.nio.file.Files;
import java.nio.file.Paths;

public final class PcBiasedThumbDispatchProbe {
    public static void main(String[] input)throws Exception{
        boolean ref=input[0].equals("--reference");
        byte[] data=ref?Files.readAllBytes(Paths.get(input[1])):new byte[0];
        String[] a=ref?Arrays.copyOfRange(input,2,input.length):input;
        int rd=Integer.parseInt(a[0]),owner=Integer.parseInt(a[1]),scratch=Integer.parseInt(a[2]),field=Integer.parseInt(a[3]),
            table=Integer.parseInt(a[4]),origin=Integer.parseInt(a[5]),slots=(a.length-6)/2;
        if(Program.NO_CARTRIDGE==ref)throw new AssertionError("Wrong cartridge mode");
        int object=0x02001900;
        for(int index=0;index<slots;index++){
            int target=Integer.parseInt(a[6+2*index]),marker=Integer.parseInt(a[7+2*index]);
            Game g=new Game(data);g.R[owner]=object;g.R[scratch]=0x729381;
            g.wb(object+field-1,0x5d);g.wb(object+field,index);g.wb(object+field+1,0xb9);
            g.stepFrame(700000);
            if(g.R[15]!=target+4||g.R[7]!=marker||g.R[rd]!=target-origin||g.R[scratch]!=0||
                g.rb(object+field-1)!=0x5d||g.rb(object+field)!=(index==1?0:index)||g.rb(object+field+1)!=0xb9)
                throw new AssertionError("Incorrect Thumb target/selector/reset at "+index);
            System.out.println("TRACE "+index+" "+Integer.toHexString(g.CPSR)+" "+Arrays.toString(g.R));
            if(!ref)try{g.ldrh(table+2*index);throw new AssertionError("Exposed ordinary table read");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        if(!ref)for(int index:new int[]{slots,255}){
            Game g=new Game(data);g.R[owner]=object;g.wb(object+field,index);
            try{g.stepFrame(700000);throw new AssertionError("Accepted selector outside table");}
            catch(IllegalStateException e){if(!e.getMessage().contains("fuera de la tabla de destinos Thumb"))throw e;}
        }
    }
}
