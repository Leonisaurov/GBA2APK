package com.gitsnup.mgbaandroid;

final class CheatDiagnostics {
    // Mirrors enum DirectCheatPreview. Unknown codes, including lifecycle failures,
    // must not be represented as one of the known parser restrictions.
    enum Reason {
        ACCEPTED, NATIVE_SYNTAX, PATCH_OR_HOOK, INCOMPLETE, OUTSIDE_RAM,
        LIMIT, OPERATION, CONDITIONAL, NO_WRITES, UNAVAILABLE
    }
    static Reason nativeReason(int previewResult){
        switch(previewResult){
            case 0:return Reason.ACCEPTED;
            case -10:return Reason.NATIVE_SYNTAX;
            case -11:return Reason.PATCH_OR_HOOK;
            case -12:return Reason.INCOMPLETE;
            case -13:return Reason.OUTSIDE_RAM;
            case -14:return Reason.LIMIT;
            case -15:return Reason.OPERATION;
            case -16:return Reason.CONDITIONAL;
            case -17:return Reason.NO_WRITES;
            default:return Reason.UNAVAILABLE;
        }
    }
    private CheatDiagnostics(){}
}
