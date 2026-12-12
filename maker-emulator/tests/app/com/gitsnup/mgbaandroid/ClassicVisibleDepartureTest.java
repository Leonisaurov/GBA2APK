package com.gitsnup.mgbaandroid;

public final class ClassicVisibleDepartureTest {
    private static int controls;
    private static void need(boolean yes,String reason){controls++;if(!yes)throw new AssertionError(reason);}
    private static final class Cable{
        boolean closed;int localCloses;
        void close(){closed=true;localCloses++;}
    }
    private static final class Flow{
        final Cable old=new Cable(),replacement=new Cable();
        final Object retired=new Object(),currentPrompt=new Object();
        boolean foreground=true,showing=true,nativeOwner;
        int voluntary,automatic;
        Cable current=old;
        Object dialog=retired;
        void autoEof(){current.closed=true;automatic++;}
        boolean voluntary(){voluntary++;return nativeOwner;}
        // Original listener read current at execution, never the displayed cable.
        void oldClick(){Cable captured=current;current=null;if(captured!=null&&!voluntary())captured.close();}
        void showedReplacement(){current=replacement;dialog=currentPrompt;}
        void click(Object prompting,Cable shown){
            if(!ClassicPermissionFence.voluntaryDeparture(dialog==prompting&&showing,current==shown,foreground,()->shown.closed))return;
            current=null;if(!voluntary())shown.close();
        }
    }
    public static void main(String[] args){
        Flow old=new Flow();old.showedReplacement();old.oldClick();
        need(old.voluntary==1&&old.replacement.closed,"known old behavior closes replacement");
        Flow gone=new Flow();gone.autoEof();gone.oldClick();
        need(gone.automatic==1&&gone.voluntary==1,"known old behavior relabels peer EOF as voluntary");
        Flow f=new Flow();f.showedReplacement();f.click(f.retired,f.old);
        need(f.current==f.replacement&&!f.replacement.closed&&f.voluntary==0,"late listener stopped a replacement");
        f.click(f.currentPrompt,f.old);
        need(f.current==f.replacement&&!f.replacement.closed&&f.voluntary==0,"stale displayed cable authorized");
        f.showing=false;f.click(f.currentPrompt,f.replacement);
        need(f.current==f.replacement&&!f.replacement.closed&&f.voluntary==0,"dismissed but still-referenced dialog authorized");
        f.showing=true;
        f.foreground=false;f.click(f.currentPrompt,f.replacement);
        need(f.current==f.replacement&&!f.replacement.closed&&f.voluntary==0,"background click authorized");
        f.foreground=true;f.autoEof();f.click(f.currentPrompt,f.replacement);
        need(f.voluntary==0&&f.automatic==1&&f.replacement.localCloses==0,"auto EOF was reported as voluntary");
        Flow manual=new Flow();manual.click(manual.retired,manual.old);manual.click(manual.retired,manual.old);
        need(manual.voluntary==1&&manual.old.localCloses==1,"fresh manual leave closes unowned channel once");
        Flow owned=new Flow();owned.nativeOwner=true;owned.click(owned.retired,owned.old);
        need(owned.voluntary==1&&owned.old.localCloses==0&&owned.current==null,"native-owned wire closes on its owner only");
        System.out.println("PASS Classic Bluetooth visible voluntary vs automatic departure; controls="+controls);
    }
}
