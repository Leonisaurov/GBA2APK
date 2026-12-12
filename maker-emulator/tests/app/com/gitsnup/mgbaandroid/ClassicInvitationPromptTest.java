package com.gitsnup.mgbaandroid;

/** Exact same attempt remains pending when old Copy loses ownership to the consent dialog. */
public final class ClassicInvitationPromptTest {
    private static int checks;
    private static void need(boolean yes,String why){checks++;if(!yes)throw new AssertionError(why);}
    private static final class Flow{
        final Object attempt=new Object(),invite=new Object(),approval=new Object();
        Object currentPrompt=invite;
        boolean copiedHost,foreground=true,focused=true,granted=true;
        int reads,writes;
        // This mirrors the original callback boundary after invite() kept the same Attempt:
        // keepFresh(attempt) && usable() && clipboard.copy(...).
        void oldCopy(Object expectedAttempt){
            if(attempt==expectedAttempt&&foreground){writes++;copiedHost=true;}
        }
        boolean gate(Object prompting){
            return ClassicPermissionFence.invitationClipboard(prompting==currentPrompt,focused,foreground,granted);
        }
        void copy(Object expectedAttempt,Object prompting){
            if(gate(prompting)&&expectedAttempt==attempt){writes++;copiedHost=true;}
        }
        void paste(Object prompting){if(gate(prompting))reads++;}
        void showApproval(){copiedHost=false;currentPrompt=approval;}
    }
    private static final class CancelFlow {
        Object prompt=new Object(),attempt=new Object();
        boolean foreground=true,cancelled;
        void oldCancel(){cancelled=true;}
        void cancel(Object expectedPrompt,Object expectedAttempt){
            if(ClassicPermissionFence.invitationCancel(prompt==expectedPrompt,attempt==expectedAttempt,foreground))
                cancelled=true;
        }
    }
    private static void checkCancel(){
        CancelFlow f=new CancelFlow();
        Object oldPrompt=f.prompt,oldAttempt=f.attempt;
        f.prompt=new Object(); // Consent replaces invitation without replacing its attempt.
        f.oldCancel();
        need(f.cancelled,"old callback unconditionally cancelled the still-pending consent");
        f.cancelled=false;
        f.cancel(oldPrompt,oldAttempt);
        need(!f.cancelled,"old invitation cancelled same attempt's consent");
        f.attempt=new Object(); // New session, possibly while Android delivers an old Cancel.
        f.cancel(oldPrompt,oldAttempt);
        need(!f.cancelled,"old invitation cancelled replacement attempt");
        f.cancel(f.prompt,oldAttempt);
        need(!f.cancelled,"current prompt alone authorized cancellation of a replacement");
        f.foreground=false;
        f.cancel(f.prompt,f.attempt);
        need(!f.cancelled,"posted callback cancelled retained background invitation");
        f.foreground=true;
        f.cancel(f.prompt,f.attempt);
        need(f.cancelled,"current foreground invitation stopped honoring explicit Cancel");
    }
    private static final class SubmitFlow {
        final Object old=new Object(),current=new Object();
        Object shown=current;
        boolean foreground=true,granted=true;
        int reads, invalidNotices, starts;
        void submit(Object prompt, boolean valid){
            if(!ClassicPermissionFence.invitationSubmit(shown==prompt,foreground,granted))return;
            readAndDispatch(valid);
        }
        void readAndDispatch(boolean valid){
            reads++;
            if(valid)starts++;else {invalidNotices++;shown=new Object();}
        }
    }
    private static void checkSubmit(){
        SubmitFlow f=new SubmitFlow();
        f.readAndDispatch(false); // Previous listener parsed even a dismissed/cleared input.
        need(f.invalidNotices==1&&f.shown!=f.current,"baseline stale callback did not dismiss replacement");
        f.shown=f.current;f.invalidNotices=0;f.reads=0;
        f.submit(f.old,false);f.submit(f.old,true);
        need(f.shown==f.current&&f.invalidNotices==0&&f.starts==0&&f.reads==0,"retired Submit reached parser");
        f.foreground=false;f.submit(f.current,true);
        f.foreground=true;f.granted=false;f.submit(f.current,true);
        need(f.starts==0&&f.reads==0,"background/revoked Submit reached parser");
        f.granted=true;f.submit(f.current,true);
        need(f.starts==1&&f.reads==1,"current Submit lost valid invitation");
        f.submit(f.current,false);
        need(f.invalidNotices==1&&f.reads==2,"current invalid invitation no longer reported");
    }
    public static void main(String[] ignored){
        checkCancel();
        checkSubmit();
        Flow old=new Flow();
        old.showApproval();old.oldCopy(old.attempt);
        need(old.writes==1&&old.copiedHost,"original callback must reproduce stale clipboard write and retention");
        Flow gate=new Flow();
        gate.copy(gate.attempt,gate.invite);
        need(gate.writes==1&&gate.copiedHost,"fresh Copy unavailable");
        gate.paste(gate.invite);
        need(gate.reads==1,"fresh Paste unavailable");
        gate.showApproval();
        gate.copy(gate.attempt,gate.invite);
        gate.paste(gate.invite);
        need(gate.writes==1&&gate.reads==1&&!gate.copiedHost,"old prompt mutated clipboard or revived background allowance");
        gate.currentPrompt=gate.invite;gate.focused=false;
        gate.copy(gate.attempt,gate.invite);gate.paste(gate.invite);
        need(gate.reads==1&&gate.writes==1,"unfocused prompt reached the clipboard");
        gate.focused=true;gate.foreground=false;
        gate.copy(gate.attempt,gate.invite);gate.paste(gate.invite);
        need(gate.reads==1&&gate.writes==1,"background prompt reached the clipboard");
        gate.foreground=true;gate.granted=false;
        gate.copy(gate.attempt,gate.invite);gate.paste(gate.invite);
        need(gate.reads==1&&gate.writes==1,"revoked prompt reached the clipboard");
        gate.granted=true;gate.copy(new Object(),gate.invite);
        need(gate.writes==1&&!gate.copiedHost,"stale attempt with visible prompt");
        gate.copy(gate.attempt,gate.invite);
        need(gate.writes==2&&gate.copiedHost,"new explicit copy no longer works");
        System.out.println("PASS Classic Link invitation prompt ownership; checks="+checks);
    }
}
