package com.gba2apk.game;
public final class PackedSliceTilesProbe {
    public static void main(String[] args){
        int tag=Integer.parseInt(args[0]),payload=Integer.parseInt(args[1]),length=Integer.parseInt(args[2]),
            vram=Integer.parseInt(args[3]),fixture=Integer.parseInt(args[4]),stride=1<<tag,n=length/stride,indices=Integer.parseInt(args[5]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("cartridge still attached");
        int[] sample=n>8?new int[]{0,1,2048/stride-1,2048/stride,n/2,n-1}:new int[n];
        if(n<=8)for(int i=0;i<n;i++)sample[i]=i;
        for(int tile:sample){
            Game g=new Game(new byte[0]);g.R[11]=tile;g.R[10]=3;
            g.wh(vram-2,0x7931);g.wh(vram+stride,0xbad1);
            g.stepLogicFrame(700000);
            for(int i=0;i<stride;i++){
                int expected=(227+7*(tile*stride+i)+31*fixture)&255;
                if(g.rb(vram+i)!=expected)throw new AssertionError("packed byte mismatch");
            }
            if(n>8&&(g.R[3]!=7||g.R[12]!=(fixture==0?0x2007:0x1007)))
                throw new AssertionError("ordered tile attribute lost its live flag bits across the earlier draw call");
            if(g.rh(vram-2)!=0x7931||g.rh(vram+stride)!=0xbad1)
                throw new AssertionError("changed a neighboring VRAM word");
            try{g.rb(payload);throw new AssertionError("unscoped resource read");}
            catch(IllegalStateException correct){}
        }
        for(int invalid:new int[]{-1,n}){
            Game bad=new Game(new byte[0]);bad.R[11]=invalid;
            try{bad.stepLogicFrame(700000);throw new AssertionError("read outside the tile slice");}
            catch(IllegalStateException correct){
                if(!correct.getMessage().contains(Integer.toHexString(payload+invalid*stride)))throw correct;
            }
        }
        if(n>8){
            Game outside=new Game(new byte[0]);outside.R[10]=n;
            try{outside.stepLogicFrame(700000);throw new AssertionError("read outside moving atlas indexes");}
            catch(IllegalStateException correct){
                if(!correct.getMessage().contains(Integer.toHexString(indices+4*n+2)))throw correct;
            }
        }
        if(args.length>=8){
            int entry=Integer.parseInt(args[6]),base=Integer.parseInt(args[7]);
            for(int k:new int[]{0,1,2,3,4,-1}){
                Game g=new Game(new byte[0]);g.CPSR|=Game.CPSR_T;g.R[15]=entry&~1;
                g.ww(g.R[13]+64,k);
                try{
                    if(Program.run(g,entry)==0||k<0||k>3||g.rw(g.R[13]+4)!=(k==0?0:(fixture==0?0x7000:0x9800)|k))
                        throw new AssertionError("compact tile selector result");
                }catch(IllegalStateException e){
                    if(k>=0&&k<=3||!e.getMessage().contains(Integer.toHexString(base+2*k)))throw e;
                }
            }
        }
        if(args.length>=11){
            int reader=Integer.parseInt(args[8]),done=0x08000200;
            for(int layout=0;layout<(args.length>=14?2:1);layout++){
                int record=Integer.parseInt(args[9+2*layout]),raw=Integer.parseInt(args[10+2*layout]),
                    count=layout==0?4:Integer.parseInt(args[13]),index=layout==0?2:count-1;
                Game g=new Game(new byte[0]);g.CPSR|=Game.CPSR_T;g.R[15]=reader&~1;g.R[14]=done|1;
                g.R[1]=tag;g.R[11]=index;
                g.ww(g.R[13],record);g.ww(g.R[13]+4,index|(fixture==0?0x7000:0x9800));
                g.wh(vram-2,0x3142);g.wh(vram+stride,0x7190);
                for(int i=0;i<40&&g.pc()!=done;i++)
                    if(Program.run(g,g.pc()|1)==0)throw new AssertionError("missing far renderer block");
                if(g.pc()!=done||g.R[0]!=tag||g.R[1]!=raw||g.R[2]!=count*stride||
                    g.rh(vram-2)!=0x3142||g.rh(vram+stride)!=0x7190)
                    throw new AssertionError("far descriptor ABI or bounds");
                for(int i=0;i<stride;i++){
                    int expected=((layout==0?19+17*(index*stride+i):137+23*(index*stride+i))+fixture)&255;
                    if(g.rb(vram+i)!=expected)throw new AssertionError("far descriptor tile byte "+i);
                }
            }
        }
        System.out.println("PASS ROM detached: "+sample.length+" selected tiles of "+n+" at "+stride+" bytes each; neighbors intact, indices on both sides rejected");
    }
}
