package com.gba2apk.game;
public final class Q8SineProbe {
    public static void main(String[] args){
        int base=Integer.parseInt(args[0]),dest=Integer.parseInt(args[1]),fn=Integer.parseInt(args[2]);boolean signed=dest==1;
        for(int i=0;i<320;i++){
            Game g=new Game(new byte[0]);g.R[0]=i;
            if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
            g.R[15]=fn;g.CPSR|=32;
            if(Program.run(g,fn|1)==0)throw new AssertionError("missing translated routine");
            double precise=Math.sin(i*Math.PI/128)*256;
            int value=(i&63)==0?(int)Math.round(precise):(int)precise;
            if(!signed)value&=65535;
            if(g.R[7]!=0x7d||g.R[dest]!=value)throw new AssertionError("sample "+i+": "+g.R[dest]+" != "+value);
        }
        Game g=new Game(new byte[0]);
        int ram=0x02001a00;g.wh(ram,0xfedc);
        if(g.q8SineHalf(ram,base,true)!=-292||g.q8SineHalf(ram+1,base,true)!=-2||
           g.q8SineHalf(ram+1,base,false)!=Integer.rotateRight(0xfedc,8))throw new AssertionError("ARM7 fallbacks");
        for(int invalid:new int[]{base-2,base+1,base+640}){
            try{g.q8SineHalf(invalid,base,signed);throw new AssertionError("invalid table lookup "+invalid);}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS all 320 translated Q8 samples and aligned/signed fallback");
    }
}
