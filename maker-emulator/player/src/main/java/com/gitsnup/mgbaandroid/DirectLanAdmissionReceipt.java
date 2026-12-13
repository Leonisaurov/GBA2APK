package com.gitsnup.mgbaandroid;

/** UI-thread-only receipt for the exact authorized Wi-Fi wire handed to the core. */
final class DirectLanAdmissionReceipt {
    final DirectLanWire wire;
    private boolean answered, admitted;

    DirectLanAdmissionReceipt(DirectLanWire wire){this.wire=wire;}
    boolean complete(boolean accepted){
        if(answered)return false;
        answered=true;
        admitted=accepted&&!wire.isClosed();
        return true;
    }
    boolean ready(){return admitted&&!wire.isClosed();}
}
