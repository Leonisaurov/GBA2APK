package com.gba2apk.game;
public final class ObjPivotLayoutProbe {
    public static void main(String[] args){
        int[] v=new int[args.length];
        for(int i=0;i<v.length;i++)v[i]=Integer.parseInt(args[i]);
        for(int shape=0;shape<3;shape++)for(int size=0;size<4;size++)for(int affine=0;affine<4;affine++){
            Game g=new Game(new byte[0]);g.R[0]=0x02001a00;g.R[1]=shape;g.R[2]=size;g.R[3]=affine;
            g.wb(0x02001a27,0x55);g.wb(0x02001a2a,0x56);
            g.stepFrame(700000);
            int scale=(affine&2)==0?2:1;
            if(g.R[7]!=0x7a||g.rb(0x02001a28)!=((-v[1+shape*8+size*2]/scale)&255)||
                g.rb(0x02001a29)!=((-v[2+shape*8+size*2]/scale)&255)||
                g.rb(0x02001a27)!=0x55||g.rb(0x02001a2a)!=0x56)
                throw new AssertionError("pivote o modo afín incorrecto");
            try{g.objPivotByte(v[0]+1,v[0],0);throw new AssertionError("eje incorrecto");}
            catch(IllegalStateException e){if(!e.getMessage().contains("cartucho no traducida"))throw e;}
        }
        System.out.println("PASS all OBJ shapes, sizes, affine modes and checked axes");
    }
}
