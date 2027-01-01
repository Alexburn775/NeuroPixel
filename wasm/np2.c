// NP2: fixed-point context mixing. A fresh WebAssembly instance per stream.
// Every byte read from history has already been decoded.
typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef unsigned long long u64;
typedef struct { u8 c[2]; } Counts;
typedef struct { Counts node[16]; } Row;
#define H 10
#define F (H+3)
static Row rows[1<<21];
static u32 last[1<<21];
static int weights[4096][F];
__attribute__((import_module("env"),import_name("report"))) extern void report(u32 pos);
static inline int limit(int x,int a,int b){return x<a?a:x>b?b:x;}
static inline u32 hash(u32 x){x^=x>>16;x*=0x7feb352du;x^=x>>15;return x;}
static inline int letter(u32 x){return ((x|32u)-97u)<26u || x>=128;}
static inline u32 group(u32 x){
  return x==32?0:x<32?1:x>=128?2:x>=48&&x<=57?3:letter(x)?4:x==46||x==44?5:x==60||x==62?6:7;
}
// in and out occupy disjoint buffers after the lookup tables, allocated by JS.
// On encode return 0 for RAW if the result cannot beat the input.
int run(const u16 *sigmoid, const short *logtab, u8 *in, u32 len, u8 *out, u32 n, int read){
  u32 pos=0,written=0,lo=0,hi=~0u,x=0;
  if(read){if(len<4)return -1;for(int k=0;k<4;k++)x=x*256+in[pos++];}
  u8 *past=read?out:in;
  u32 hist=0,old=0,word=0,prevword=0,classes=0,streak=0,next=0;
  for(u32 i=0;i<n;i++){
    if(!(i&262143))report(i);
    u32 a=hist&255, b=hist&65535, c=hist&0xffffff;
    if(i>=4){
      u32 key=hash(hist)&((1<<21)-1), j=last[key];
      if(!streak && j && past[j-1]==a && past[j-2]==(u8)(hist>>8)
        && past[j-3]==(u8)(hist>>16) && past[j-4]==(hist>>24)){next=j;streak=1;}
      last[key]=i;
    }
    u32 cand=streak?past[next]:0, active=streak;
    u32 strength=31-__builtin_clz(streak|1);
    u32 context[H]={a,b,c,hist,hist*257u+(old&65535),hist*65537u+old,
      word*271u+a,word+prevword*773u,classes&0xffffff,(hist&0xff00ff)};
    for(int k=0;k<H;k++)context[k]+=0x9e3779b9u*(k+1);
    u32 byte=0;
    for(int half=0;half<2;half++){
      Row *banks[H];
      u32 salt=half?(byte+1)*0xa217f41du:0;
      for(int k=0;k<H;k++)banks[k]=&rows[hash(context[k]^salt)>>11];
      int node=1;
      for(int j=7-4*half;j>=4-4*half;j--){
        int f[F],guess=(cand>>j)&1,order=0;
        for(int k=0;k<H;k++){
          Counts *p=&banks[k]->node[node];
          f[k]=logtab[p->c[1]]-logtab[p->c[0]];
          if(k<6 && (p->c[0]|p->c[1]))order=k+1;
        }
        f[H]=active?((int)strength*36+120)*(guess?1:-1):0;
        f[H+1]=active?(guess?128:-128):0;
        f[H+2]=64;
        int *w=weights[a*8+j], *v=weights[2048+group(a)*128+order*16+(!!active)*8+j];
        int *u=weights[3072+(classes&127)*8+j];
        int sum=0;
        for(int k=0;k<F;k++)sum+=(w[k]+v[k]+u[k])*f[k];
        int p=limit(sigmoid[limit(768+(sum>>12),0,1536)],1,32767);
        u32 split=lo+(u32)(((u64)(hi-lo)*p)>>15);
        int bit=read?(x<=split):((in[i]>>j)&1);
        if(bit!=guess)active=0;
        if(bit)hi=split;else lo=split+1;
        while((lo>>24)==(hi>>24)){
          if(read){if(pos>=len)return -1;x=(x<<8)|in[pos++];}
          else {if(written>=n)return 0;out[written++]=lo>>24;}
          lo<<=8;hi=(hi<<8)|255;
        }
        int err=bit*32768-p;
        for(int k=0;k<F;k++){
          int d=err*f[k];
          w[k]=limit(w[k]+d/262144,-8192,12288);
          v[k]=limit(v[k]+d/262144,-8192,12288);
          u[k]=limit(u[k]+d/524288,-8192,12288);
        }
        for(int k=0;k<H;k++){
          u8 *p=banks[k]->node[node].c;
          if(p[bit]==255){p[0]>>=1;p[1]>>=1;}
          p[bit]++;
          if(p[1-bit]>5)p[1-bit]=3+(p[1-bit]>>1);
        }
        byte=byte*2+bit;node=node*2+bit;
      }
    }
    if(read)out[i]=byte;
    if(active){next++;streak++;}else streak=0;
    if(letter(byte))word=word*263u+(byte|32);
    else if(word){prevword=word;word=0;}
    classes=(classes<<3)|group(byte);
    old=(old<<8)|(hist>>24);hist=(hist<<8)|byte;
  }
  if(read)return pos==len?(int)n:-1;
  if(written+4>=n)return 0;
  for(int j=3;j>=0;j--)out[written++]=lo>>(8*j);
  return written;
}
