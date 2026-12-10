package com.gitsnup.mgbaandroid.linklab;
final class UsbIpRouteTest {
    static int addr(int a,int b,int c,int d){return a<<24|b<<16|c<<8|d;}
    static final int local=addr(192,168,42,20),peer=addr(192,168,42,33);
    static final int[] usb={UsbIpRoute.USB},host={local},mask={24};
    static UsbIpRoute route(int[] transports,int[] addresses,int[] prefixes,int target){
        return UsbIpRoute.select(37,"fixture",transports,addresses,prefixes,target);
    }
    static void check(boolean pass,String label){if(!pass)throw new AssertionError(label);}
    public static void main(String[] args){
        UsbIpRoute r=route(usb,host,mask,peer);
        check(r!=null&&r.source==local&&r.peer==peer&&r.stillSelected(37,"fixture",usb,host,mask),"same USB IP path");
        check(route(usb,new int[]{addr(172,16,5,6)},new int[]{31},addr(172,16,5,7))!=null,"point-to-point /31");
        check(route(usb,new int[]{addr(10,11,0,1)},new int[]{16},addr(10,11,255,254))!=null,"private /16");
        for(int[] transport:new int[][]{{},{0},{1},{3},{4},{UsbIpRoute.USB,1},{UsbIpRoute.USB,4}})
            check(route(transport,host,mask,peer)==null,"non-USB or ambiguous transport");
        for(int p:new int[]{0,32,33,-1})check(route(usb,host,new int[]{p},peer)==null,"invalid/local prefix");
        for(int p:new int[]{local,addr(192,168,42,0),addr(192,168,42,255),addr(192,168,43,33),
                addr(169,254,1,1),addr(1,1,1,1),0})
            check(route(usb,host,mask,p)==null,"out of scope/self/network/broadcast peer");
        check(route(usb,new int[]{local,addr(192,168,42,21)},new int[]{24,24},peer)==null,"ambiguous source");
        check(route(usb,new int[]{addr(192,168,43,10),local},new int[]{24,24},peer)!=null,"unrelated source ignored");
        check(!r.stillSelected(38,"fixture",usb,host,mask),"different Android Network");
        check(!r.stillSelected(37,"new-link",usb,host,mask),"interface changed");
        check(!r.stillSelected(37,"fixture",usb,new int[]{local+1},mask),"source address changed");
        check(!r.stillSelected(37,"fixture",usb,host,new int[]{25}),"subnet changed");
        check(!r.stillSelected(37,"fixture",new int[]{1},host,mask),"cannot fall back to Wi-Fi");
        check(!r.stillSelected(37,"fixture",usb,new int[]{},new int[]{}),"IPv4 removed");
        System.out.println("PASS USB IP route admission, ambiguity and selected-network invalidation controls");
    }
}
