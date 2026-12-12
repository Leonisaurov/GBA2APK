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
    public static void main(String[] ignored){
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
