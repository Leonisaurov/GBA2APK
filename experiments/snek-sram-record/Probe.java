import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
class Probe {
    static final int RAM=0x02000000;
    static Method rh,keys,logic,render,pixels,save,load,import32;
    static Class<?> g;
    static Method m(String n,Class<?>...p)throws Exception{
        Method m=g.getDeclaredMethod(n,p);m.setAccessible(true);return m;
    }
    static Object fresh()throws Exception{return g.getConstructor(byte[].class).newInstance((Object)new byte[0]);}
    static byte[] s(Object x)throws Exception{return (byte[])save.invoke(x);}
    static int len(Object x)throws Exception{return (int)rh.invoke(x,RAM);}
    static int record(byte[] s){return (s[0]&255)|((s[1]&255)<<8);}
    static void req(boolean b,String label){if(!b)throw new AssertionError(label);}
    static byte[] earn(boolean steer)throws Exception{
        Object x=fresh();int ate=0,growth=0,last=0,death=0;
        for(int i=0;i<550;i++){
            int input=i>=120&&i<130?8:(i>=201&&i<247?0x80:
                (steer&&i>=247&&i<303?0x10:(steer&&i>=303&&i<430?0x40:0)));
            keys.invoke(x,input);logic.invoke(x,700000);
            int len=len(x),food=(int)rh.invoke(x,RAM+6);
            int head=len>0?(int)rh.invoke(x,RAM+0x20+2*(len-1)):0;
            if(i==246)req(head==0x0e16&&food==0x0e1d,"pre-turn target mismatch");
            if(head==0x0e1d&&food!=head&&ate==0)ate=i+1;
            if(last==4&&len==5){req(head==0x0d1d,"growth on first move after food");growth=i+1;}
            if(last>0&&len==0)death=i+1;
            last=len;
        }
        byte[] b=s(x);
        System.out.printf("%s ate=%d grew=%d returned=%d record=%d%n",steer?"Route to food":"No Right",ate,growth,death,record(b));
        req((steer?growth>ate&&ate>0:growth==0&&ate==0)&&death>0&&record(b)==(steer?8:4),"not distinct earned records");
        return b;
    }
    static Object boot(byte[] saved,boolean stock)throws Exception{
        Object x=fresh();(stock?import32:load).invoke(x,(Object)saved);
        req(len(x)==0,"SRAM contains record, not the active board");
        for(int i=0;i<240;i++){keys.invoke(x,i>=120&&i<130?8:0);render.invoke(x,700000);}
        req(len(x)==4,"new game must start with four segments");
        return x;
    }
    public static void main(String[] args)throws Exception{
        g=Class.forName("com.gba2apk.game.Game");Class<?> p=Class.forName("com.gba2apk.game.Program");
        Field no=p.getDeclaredField("NO_CARTRIDGE"),sha=p.getDeclaredField("ROM_SHA256"),kind=p.getDeclaredField("SAVE_KIND");
        for(Field f:new Field[]{no,sha,kind})f.setAccessible(true);
        req(no.getBoolean(null)&&kind.getInt(null)==0&&sha.get(null).equals("953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140"),"wrong author fixture");
        save=m("save");load=m("loadSave",byte[].class);import32=m("importSram32",byte[].class);keys=m("keys",int.class);rh=m("rh",int.class);
        logic=m("stepLogicFrame",int.class);render=m("stepFrame",int.class);pixels=m("pixels");
        Path la=Path.of(args[0]),lb=Path.of(args[1]);
        String mode=args.length==3?args[2]:"both";
        boolean stock=mode.equals("reopen-stock");
        req(mode.equals("produce")||mode.equals("reopen")||mode.equals("both")||stock,"unknown test mode");
        if(!mode.equals("reopen")&&!stock){
            byte[] a=earn(true),b=earn(false);
            req(a.length==65536&&b.length==65536,"wrong SRAM medium");
            Files.write(la,a);Files.write(lb,b);
        }
        if(mode.equals("produce"))return;
        Object opened=boot(Files.readAllBytes(la),stock),control=boot(Files.readAllBytes(lb),stock);
        req(record(s(opened))==8&&record(s(control))==4,"record lost across reopen");
        int[] i=(int[])pixels.invoke(opened),j=(int[])pixels.invoke(control);
        int n=0,x0=240,x1=-1,y0=160,y1=-1;
        for(int k=0;k<i.length;k++)if(i[k]!=j[k]){
            int x=k%240,y=k/240;n++;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
        }
        System.out.printf("fresh F240 len=%d/%d persisted=%d/%d HUD %d pixels [%d,%d..%d,%d]%n",
            len(opened),len(control),record(s(opened)),record(s(control)),n,x0,y0,x1,y1);
        req(n>0&&y1<16,"persisted record not isolated to score HUD");
    }
}
