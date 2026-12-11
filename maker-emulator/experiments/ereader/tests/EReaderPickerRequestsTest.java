package com.gitsnup.mgbaandroid;

import java.io.ByteArrayInputStream;
import java.util.concurrent.FutureTask;

final class EReaderPickerRequestsTest {
    static void check(boolean ok) { if(!ok)throw new AssertionError(); }
    public static void main(String[] args) throws Exception {
        Thread ui=Thread.currentThread();
        EReaderImportOwner old=new EReaderImportOwner(ui), current=new EReaderImportOwner(ui);
        EReaderPickerRequests host=new EReaderPickerRequests(101,104,100);
        EReaderPickerRequests.Request first=host.begin(old);
        check(first.code==101&&first.token==1&&host.begin(current)==null);
        int saved=host.highestUsed();
        host.retire();old.close();
        EReaderPickerRequests reopened=new EReaderPickerRequests(101,104,saved);
        EReaderPickerRequests.Request second=reopened.begin(current);
        check(second.code==102&&second.token==1);
        check(reopened.take(first.code,current)==null&&current.state()==EReaderImportOwner.State.PICKING);
        reopened.cancel(first);
        check(reopened.take(second.code,old)==null&&current.state()==EReaderImportOwner.State.IDLE);
        check(reopened.take(second.code,current)==null);
        EReaderPickerRequests.Request third=reopened.begin(current);
        check(third.code==103&&third.token==2&&reopened.take(third.code,current)==third);
        check(reopened.take(third.code,current)==null);
        byte[] bytes=new byte[1872];bytes[8]=19;
        current.selected(third.token,ui,()->new ByteArrayInputStream(bytes),op->{
            FutureTask<Void> work=new FutureTask<>(op,null);new Thread(work).start();
            try{work.get();}catch(Exception e){throw new AssertionError(e);}
        });
        check(current.drain(b->b[8]==19)==EReaderImportOwner.Result.QUEUED);
        EReaderPickerRequests.Request fourth=reopened.begin(current);
        check(fourth.code==104);
        reopened.cancel(fourth); // local launch failure
        check(reopened.take(fourth.code,current)==null && reopened.begin(current)==null);
        check(current.state()==EReaderImportOwner.State.IDLE);
        System.out.println("PASS retired, delayed, foreign, duplicate, failed-launch and exhausted e-Reader picker routes");
    }
}
