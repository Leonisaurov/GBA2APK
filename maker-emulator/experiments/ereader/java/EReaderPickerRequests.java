package com.gitsnup.mgbaandroid;

/** Activity-thread-only session binding; only the counter may be saved on recreation. */
final class EReaderPickerRequests {
    static final class Request {
        final int code;
        final long token;
        final EReaderImportOwner owner;
        Request(int code, long token, EReaderImportOwner owner) {
            this.code=code;this.token=token;this.owner=owner;
        }
    }
    private final int last;
    private int used;
    private Request pending;
    EReaderPickerRequests(int first, int last, int highestUsed) {
        if(first<1||last<first||last>0xffff||highestUsed<first-1||highestUsed>last)
            throw new IllegalArgumentException("request code range");
        this.used=highestUsed;this.last=last;
    }
    int highestUsed() { return used; }
    Request begin(EReaderImportOwner owner) {
        if(owner==null||used==last||pending!=null)return null;
        long token=owner.beginPicker();
        if(token==0)return null;
        return pending=new Request(++used,token,owner);
    }
    Request take(int requestCode, EReaderImportOwner currentOwner) {
        Request request=pending;
        if(request==null||request.code!=requestCode)return null;
        pending=null;
        if(request.owner==currentOwner)return request;
        request.owner.cancel(request.token);
        return null;
    }
    void cancel(Request request) {
        if(request!=null&&request==pending){
            pending=null;
            request.owner.cancel(request.token);
        }
    }
    void retire() { cancel(pending); }
}
