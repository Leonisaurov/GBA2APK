import java.lang.reflect.*;
class Probe {
    static final int RAM=0x02000000, CAP=560;
    static final class Result {int enter,turn,wall,reset,reenter,restartMove,lastLen;}
    static Class<?> C;
    static Method keys,step,rh;
    static Method method(String name,Class<?>...args)throws Exception{
        Method m=C.getDeclaredMethod(name,args);m.setAccessible(true);return m;
    }
    static void require(boolean ok,String reason){if(!ok)throw new AssertionError(reason);}
    static Result run(boolean restart)throws Exception{
        Object g=C.getConstructor(byte[].class).newInstance((Object)new byte[0]);
        Result r=new Result();int lastY=-1,oldX=-1;
        for(int i=0;i<CAP;i++){
            int input=i>=120&&i<130?8:(i>=201&&i<250?0x40:0);
            if(restart&&i>=400&&i<=540&&(i-400)%20<6)input=8;
            keys.invoke(g,input);
            step.invoke(g,700000);
            int len=(Integer)rh.invoke(g,RAM),head=(Integer)rh.invoke(g,RAM+0x26),x=head&255,y=head>>>8,f=i+1;
            r.lastLen=len;
            if(r.enter==0&&len==4){
                r.enter=f;require(x==22&&y==11,"invalid first starting position");lastY=y;
            }else if(r.enter!=0&&r.reset==0&&len==0){
                r.reset=f;
            }else if(r.enter!=0&&r.reset==0&&len==4){
                if(y<lastY){if(r.turn==0)r.turn=f;lastY=y;}
                if(y==2&&r.wall==0)r.wall=f;
            }else if(r.reset!=0&&len==4){
                if(r.reenter==0){r.reenter=f;require(x==22&&y==11,"invalid restart");oldX=x;}
                else if(r.restartMove==0&&x!=oldX){
                    require(x==oldX-1&&y==11,"restart did not restore normal movement");r.restartMove=f;
                }
            }
        }
        System.out.printf("%s start=%d up=%d wall=%d reset=%d restart=%d move=%d F%d.len=%d%n",
            restart?"Start after wall":"No restart",r.enter,r.turn,r.wall,r.reset,r.reenter,r.restartMove,CAP,r.lastLen);
        return r;
    }
    public static void main(String[] args)throws Exception{
        C=Class.forName("com.gba2apk.game.Game");Class<?> p=Class.forName("com.gba2apk.game.Program");
        Field no=p.getDeclaredField("NO_CARTRIDGE"),sha=p.getDeclaredField("ROM_SHA256");
        no.setAccessible(true);sha.setAccessible(true);
        require(no.getBoolean(null),"not detached");
        require(sha.get(null).equals("953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140"),"wrong public author fixture");
        keys=method("keys",int.class);step=method("stepLogicFrame",int.class);rh=method("rh",int.class);
        Result a=run(false),b=run(true);
        require(a.enter==b.enter&&a.turn==b.turn&&a.wall==b.wall&&a.reset==b.reset&&b.reset>0,"pre-restart branch drift");
        require(a.reenter==0&&b.reenter>b.reset&&b.restartMove>b.reenter,"restart contrast failed");
    }
}
