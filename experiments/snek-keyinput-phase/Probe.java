import java.lang.reflect.*;
class Probe {
  public static void main(String[] a)throws Exception{
    Class<?> c=Class.forName("com.gba2apk.game.Game"),p=Class.forName("com.gba2apk.game.Program");
    Field d=p.getDeclaredField("NO_CARTRIDGE");d.setAccessible(true);if(!d.getBoolean(null))throw new AssertionError("not detached");
    Field sha=p.getDeclaredField("ROM_SHA256");sha.setAccessible(true);
    if(!sha.get(null).equals("953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140"))throw new AssertionError("wrong author asset");
    Object g=c.getConstructor(byte[].class).newInstance((Object)new byte[0]);
    Method read=c.getDeclaredMethod("rh",int.class),step=c.getDeclaredMethod("stepLogicFrame",int.class),keys=c.getMethod("keys",int.class);read.setAccessible(true);step.setAccessible(true);
    Field ob=c.getDeclaredField("blockObserver"),cy=c.getDeclaredField("cycle");ob.setAccessible(true);cy.setAccessible(true);
    Method kr=c.getMethod("keysRegister");
    int[] frame={0}, maskApplied={0};
    ob.set(g,(java.util.function.IntConsumer)(key->{
       if(key!=0x08000d81)return;
       try{System.err.printf("JAVA %d %d %03x %03x%n",frame[0],cy.getInt(g),maskApplied[0],(int)kr.invoke(g));}
       catch(Exception e){throw new RuntimeException(e);}
    }));
    int prior=-1,mask=Integer.parseInt(a[0],16),release=Integer.parseInt(a[1]);
    for(int i=0;i<(a.length<3?260:Integer.parseInt(a[2]));i++){
      frame[0]=i+1;maskApplied[0]=i>=120&&i<130?8:i>=201&&i<release?mask:0;
      keys.invoke(g,maskApplied[0]);
      step.invoke(g,700000);
      int len=(int)read.invoke(g,0x02000000);
      if(len!=4) continue;
      int head=(int)read.invoke(g,0x02000026);
      if(head!=prior){System.out.printf("%d %d %d%n",i+1,head&255,head>>>8);prior=head;}
    }
  }
}
