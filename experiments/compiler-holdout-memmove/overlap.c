typedef unsigned int u32;
typedef unsigned short u16;
typedef unsigned char u8;
static inline void xfer(u32 d,u32 s,u32 w) {
 if(w==4)*(volatile u32*)d=*(volatile u32*)s;
 else if(w==2)*(volatile u16*)d=*(volatile u16*)s;
 else *(volatile u8*)d=*(volatile u8*)s;
}
static inline u32 width(u32 d,u32 s,u32 n) {
 return n>=4&&((d|s)&3)==0?4:n>=2&&((d|s)&1)==0?2:1;
}
void kernel(u32 d,u32 s,u32 n) {
 if(d==s||n==0)return;
 if(d>s&&d-s<n) {
  while(n){
   u32 w=(n>=4&&(((d+n)|(s+n))&3)==0)?4:(n>=2&&(((d+n)|(s+n))&1)==0)?2:1;
   n-=w;xfer(d+n,s+n,w);
  }
 } else while(n){u32 w=width(d,s,n);xfer(d,s,w);d+=w;s+=w;n-=w;}
}
