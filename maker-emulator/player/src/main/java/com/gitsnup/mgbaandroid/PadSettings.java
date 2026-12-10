package com.gitsnup.mgbaandroid;

/** One versioned, per-player touchscreen profile. No Android dependencies. */
final class PadSettings {
    static final int PAD=6, COUNT=7;
    static final String[] THEMES={"Clásico","Océano","Atardecer","Alto contraste"};
    private static final float[] X={.83f,.70f,.15f,.85f,.56f,.42f,.17f};
    private static final float[] Y={.67f,.80f,.13f,.13f,.91f,.91f,.71f};
    private static final int[][] COLORS={
        {0xa0303030,0xef1d677c,0xff78e6ff},
        {0xcd16435b,0xfa07577a,0xff7decff},
        {0xd05f3157,0xfa922e45,0xffffd18b},
        {0xec101010,0xff5a3737,0xffffe580}
    };
    final float[] x,y;
    boolean stick;
    int theme;
    PadSettings(){x=X.clone();y=Y.clone();}
    private PadSettings(PadSettings p){
        x=p.x.clone();y=p.y.clone();stick=p.stick;theme=p.theme;
    }
    PadSettings copy(){return new PadSettings(this);}
    int color(boolean held){return COLORS[theme][held?1:0];}
    int accent(){return COLORS[theme][2];}
    void move(int i,float nx,float ny){
        if(i>=0&&i<COUNT&&unit(nx)&&unit(ny)){x[i]=nx;y[i]=ny;}
    }
    private static boolean unit(float f){return Float.isFinite(f)&&f>=0&&f<=1;}
    String encode(){
        StringBuilder s=new StringBuilder("1;").append(stick?1:0).append(';').append(theme);
        for(int i=0;i<COUNT;i++)s.append(';').append(x[i]).append(';').append(y[i]);
        return s.toString();
    }
    static PadSettings decode(String s){
        PadSettings p=new PadSettings();
        if(s==null||s.length()>512)return p;
        try{
            String[] parts=s.split(";",-1);
            if(parts.length!=3+2*COUNT||!parts[0].equals("1")||
               (!parts[1].equals("0")&&!parts[1].equals("1")))return p;
            int t=Integer.parseInt(parts[2]);
            if(t<0||t>=THEMES.length)return p;
            PadSettings candidate=new PadSettings();
            for(int i=0;i<COUNT;i++){
                float nx=Float.parseFloat(parts[3+2*i]),ny=Float.parseFloat(parts[4+2*i]);
                if(!unit(nx)||!unit(ny))return p;
                candidate.move(i,nx,ny);
            }
            candidate.stick=parts[1].equals("1");candidate.theme=t;
            return candidate;
        }catch(NumberFormatException malformed){return p;}
    }
}
