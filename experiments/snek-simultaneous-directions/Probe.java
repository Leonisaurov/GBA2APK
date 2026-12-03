import java.lang.reflect.*;
class Probe {
  public static void main(String[] a)throws Exception{
    Class<?> c=Class.forName("com.gba2apk.game.Game"),p=Class.forName("com.gba2apk.game.Program");
    Field d=p.getDeclaredField("NO_CARTRIDGE");d.setAccessible(true);if(!d.getBoolean(null))throw new AssertionError("not detached");
    Field sha=p.getDeclaredField("ROM_SHA256");sha.setAccessible(true);
    if(!sha.get(null).equals("953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140"))throw new AssertionError("wrong author asset");
    Object g=c.getConstructor(byte[].class).newInstance((Object)new byte[0]);
    Method read=c.getDeclaredMethod("rh",int.class),step=c.getDeclaredMethod("stepLogicFrame",int.class),keys=c.getMethod("keys",int.class);read.setAccessible(true);step.setAccessible(true);
    int prior=-1,mask=Integer.parseInt(a[0],16),release=Integer.parseInt(a[1]);
    for(int i=0;i<260;i++){
      keys.invoke(g,i>=120&&i<130?8:i>=201&&i<release?mask:0);
      step.invoke(g,700000);
      int len=(int)read.invoke(g,0x02000000);
      if(len!=4) continue;
      int head=(int)read.invoke(g,0x02000026);
      if(head!=prior){System.out.printf("%d %d %d%n",i+1,head&255,head>>>8);prior=head;}
    }
  }
}
