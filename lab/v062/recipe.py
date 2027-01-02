"""Preserve original raw DEFLATE bits except literal runs. Trusted fixtures only.
ZIP reads and verifies the member first. Never choose new matches on restore.
"""
import struct
U=struct.Struct('>I')
def check(ok):
    if not ok: raise ValueError('bad DEFLATE recipe')
def codes(widths):
    check(max(widths,default=0)<=15)
    nextcode=[0]*16
    for i in range(2,16):
        nextcode[i]=(nextcode[i-1]+widths.count(i-1))*2
    table=[]
    for w in widths:
        if not w:
            table.append((0,0))
            continue
        x=nextcode[w]
        check(x<1<<w)
        table.append((int(format(x,'0%db'%w)[::-1],2),w))
        nextcode[w]+=1
    return table

class Bits:
    def __init__(self,data):
        self.data=data+b'\0\0\0'
        self.end=len(data)*8
        self.i=0
    def peek(self):
        j=self.i>>3
        a=self.data
        return (a[j]|a[j+1]<<8|a[j+2]<<16)>>(self.i&7)
    def take(self,n):
        check(0<=n<=16 and self.i+n<=self.end)
        v=self.peek()&((1<<n)-1)
        self.i+=n
        return v
    def reader(self,widths):
        bits=max(widths,default=0)
        check(bits<=15)
        lookup=[None]*(1<<bits)
        for k,(x,w) in enumerate(codes(widths)):
            if w:lookup[x::1<<w]=[(k,w)]*(1<<(bits-w))
        mask=(1<<bits)-1
        def read():
            item=lookup[self.peek()&mask]
            check(item is not None)
            symbol,w=item
            self.i+=w
            check(self.i<=self.end)
            return symbol
        return read
    def trees(self):
        nl,nd,nc=self.take(5)+257,self.take(5)+1,self.take(4)+4
        check(nl<=286 and nd<=32)
        widths=[0]*19
        for j in [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15][:nc]:
            widths[j]=self.take(3)
        read=self.reader(widths)
        seq=[]
        while len(seq)<nl+nd:
            x=read()
            if x<16:seq.append(x)
            elif x==16:
                check(seq)
                seq.extend([seq[-1]]*(3+self.take(2)))
            elif x==17:seq.extend([0]*(3+self.take(3)))
            else:seq.extend([0]*(11+self.take(7)))
        check(len(seq)==nl+nd and seq[256])
        return seq[:nl],seq[nl:]

def make(frame,original):
    b=Bits(frame)
    out=bytearray()
    position=0
    def command(op,x):
        out.append(op)
        out.extend(U.pack(x))
    def verbatim(start):
        bits=b.i-start
        if bits:
            command(0,bits)
            j=start//8
            x=int.from_bytes(frame[j:(b.i+7)//8],'little')>>(start&7)
            out.extend((x&((1<<bits)-1)).to_bytes((bits+7)//8,'little'))
    final=0
    while not final:
        start=b.i
        final,kind=b.take(1),b.take(2)
        if kind==0:
            b.take((-b.i)%8)
            n=b.take(16)
            check(b.take(16)==(n^65535))
            verbatim(start)
            check(frame[b.i//8:b.i//8+n]==original[position:position+n])
            command(1,n)
            b.i+=8*n
            position+=n
            continue
        check(kind in (1,2))
        lit,dist=([8]*144+[9]*112+[7]*24+[8]*8,[5]*32) if kind==1 else b.trees()
        verbatim(start)
        out.append(2)
        out.extend(bytes(lit).ljust(288,b'\0'))
        symbol,distance=b.reader(lit),b.reader(dist)
        run=0
        while True:
            start=b.i
            x=symbol()
            if x<256:
                check(position<len(original) and original[position]==x)
                run+=1
                position+=1
                continue
            if run:
                command(3,run)
                run=0
            if x==256:
                verbatim(start)
                break
            check(x<=285)
            base=[3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258]
            n=base[x-257]+b.take(0 if x==285 else max(0,(x-261)//4))
            d=distance()
            check(d<30)
            b.take(max(0,d//2-1))
            verbatim(start)
            command(4,n)
            position+=n
        check(len(out)<=32000000)
    start=b.i
    b.take((-b.i)%8)
    verbatim(start)
    check(position==len(original) and b.i==b.end)
    return bytes(out)

def restore(original,plan,expected):
    out=bytearray()
    i=pos=bits=acc=0
    table=None
    while i<len(plan):
        op=plan[i]
        i+=1
        if op==2:
            check(i+288<=len(plan))
            table=codes(plan[i:i+288])
            i+=288
            continue
        check(op<=4 and i+4<=len(plan))
        n=U.unpack_from(plan,i)[0]
        i+=4
        if op==0:
            size=(n+7)//8
            check(n<=8192 and i+size<=len(plan))
            v=int.from_bytes(plan[i:i+size],'little')
            check(v.bit_length()<=n)
            acc|=v<<bits
            bits+=n
            out.extend((acc&((1<<(bits//8*8))-1)).to_bytes(bits//8,'little'))
            acc>>=bits//8*8
            bits%=8
            i+=size
        else:
            check(pos+n<=len(original))
            if op==1:
                check(bits==0)
                out.extend(original[pos:pos+n])
            elif op==3:
                check(table is not None)
                for x in original[pos:pos+n]:
                    code,width=table[x]
                    check(width)
                    acc|=code<<bits
                    bits+=width
                    while bits>=8:
                        out.append(acc&255)
                        acc>>=8
                        bits-=8
            pos+=n
        check(len(out)<=expected)
    check(not bits and pos==len(original) and len(out)==expected)
    return bytes(out)
