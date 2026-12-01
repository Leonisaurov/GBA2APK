package com.gba2apk.game;

public final class BitmapAffineProbe {
    private static final int backdrop=0x7c1f;
    private static int index(int u,int v){return ((u*2+v*5)>>>2)%3;}
    private static int bitmap(int u,int v){return v==0?(u==239?0x7fff:0x7fe0):((u*3+v*67)&0x7fff);}
    private static int bright(int c){
        int n=0;for(int i=0;i<15;i+=5){int v=c>>>i&31;n|=((31+v)/2)<<i;}return n;
    }
    public static void main(String[] args){
        int[] a=new int[args.length];for(int i=0;i<a.length;i++)a[i]=Integer.parseInt(args[i]);
        int mode=a[0],page=a[1],w=mode==5?160:240,h=mode==5?128:160,dest=0x06000000+page*0xa000;
        int[] pal={backdrop,0x001f,0x03e0};
        Game g=new Game(new byte[0]);
        for(int i=0;i<3;i++)g.wh(0x05000000+2*i,pal[i]);
        for(int y=0;y<h;y++)for(int x=0;x<w;x+=mode==4?2:1){
            int pos=y*w+x;
            if(mode==4)g.wh(dest+pos,index(x,y)|(index(x+1,y)<<8));
            else g.wh(dest+2*pos,bitmap(x,y));
        }
        g.stepFrame(700000);
        int[] pixels=g.pixels();
        for(int y=0;y<160;y++)for(int x=0;x<240;x++){
            int u=Math.floorDiv(a[6]+a[2]*x+a[3]*y,256),v=Math.floorDiv(a[7]+a[4]*x+a[5]*y,256),c=backdrop;
            if(0<=u&&u<w&&0<=v&&v<h){
                if(mode==4){int i=index(u,v);if(i!=0)c=bright(pal[i]);}
                else c=bitmap(u,v);
            }
            int p=pixels[y*240+x];
            if((((p>>>19)&31)|(((p>>>11)&31)<<5)|(((p>>>3)&31)<<10))!=c)
                throw new AssertionError("bitmap mode "+mode+" pixel "+x+","+y+" actual="+Integer.toHexString(p)+" expected="+Integer.toHexString(c));
        }
        if(!Program.NO_CARTRIDGE)throw new AssertionError("fixture retained cartridge");
        System.out.println("PASS bitmap affine mode "+mode+": verified all 38400 pixels without a cartridge");
    }
}
