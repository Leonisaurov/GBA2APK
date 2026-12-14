package com.gitsnup.mgbaandroid;

import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/** UI-thread-only receipt for the exact authorized Wi-Fi wire handed to the core. */
final class DirectLanAdmissionReceipt {
    final DirectLanWire wire;
    private boolean answered, admitted;

    DirectLanAdmissionReceipt(DirectLanWire wire){this.wire=wire;}
    /** Keep preparation owned by the attempt until the last UI/transport checks. */
    static void handoff(DirectLanWire wire,BooleanSupplier current,Runnable dismiss,
                        Runnable retireClosed,Consumer<DirectLanAdmissionReceipt> publish){
        if(!current.getAsBoolean()){wire.close();return;}
        if(wire.isClosed()){retireClosed.run();return;}
        dismiss.run(); // Android IPC can delay publication while the reader sees EOF.
        if(!current.getAsBoolean()){wire.close();return;}
        if(wire.isClosed()){retireClosed.run();return;}
        publish.accept(new DirectLanAdmissionReceipt(wire));
    }
    boolean complete(boolean accepted){
        if(answered)return false;
        answered=true;
        admitted=accepted&&!wire.isClosed();
        return true;
    }
    boolean ready(){return admitted&&!wire.isClosed();}
}
