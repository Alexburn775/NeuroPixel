"""Read benchmark files; require identical input hashes and a complete baseline matrix."""
from pathlib import Path
import sys,json,collections
HERE=Path(__file__).resolve().parent
corpora=json.loads((HERE/'manifest.json').read_text())
group={k:g for g,v in corpora.items() for k in v}
common='NP1 NP1-M zstd-3 zstd-9 zstd-19 brotli-6 deflate-9 XZ-LZMA2-6'.split()
def collect(root):
    data={name:{} for name in group}
    def add(d):
        f=d['file']; k=d['codec']; meta=corpora[group[f]][f]
        if d['n']!=meta['size'] or d.get('sha',meta['sha256'])!=meta['sha256'] or not d['match']:
            raise ValueError(f+' input or output mismatch')
        if k in data[f]:raise ValueError('duplicate '+f+' '+k)
        data[f][k]=d
    for p in sorted(root.glob('*.jsonl')):
        for l in p.read_text().splitlines():add(json.loads(l))
    for p in sorted(root.glob('*.tsv')):
        for l in p.read_text().splitlines():
            f,n,k,m,e,d,ok=l.split('\t')
            add(dict(file=f,n=int(n),codec=k,m=int(m),enc=float(e),dec=float(d),match=ok=='PASS'))
    return data
def stats(data,names):
    rows=[]
    for code in sorted(set.intersection(*(set(data[f]) for f in names))):
        vals=[data[f][code] for f in names]
        n=sum(d['n'] for d in vals);m=sum(d['m'] for d in vals)
        rows.append(dict(codec=code,n=n,m=m,bpb=8*m/n,mean_bpb=sum(8*d['m']/d['n'] for d in vals)/len(vals),
                         enc=sum(d['enc'] for d in vals),dec=sum(d['dec'] for d in vals)))
    return sorted(rows,key=lambda a:a['m'])
def summary(data):
    lines=['# NeuroPixel 0.2 — измерения','', 'Размеры в байтах. Секунды сложены по файлам. Бит/байт рассчитаны по сумме объёмов, среднее — с равным весом файлов.','']
    for g,files in corpora.items():
        names=list(files)
        if not any(data[f] for f in names):continue
        rows=stats(data,names)
        if not set(common).issubset({r['codec'] for r in rows}): raise ValueError('Incomplete measurements: '+g)
        lines.extend(['## '+g+' · '+str(len(names))+' файл(ов)','',
         '| Кодек | Объём | Бит/байт | Среднее | Сжатие, с | Чтение, с |','|---|---:|---:|---:|---:|---:|'])
        for d in rows:
            lines.append('| {codec} | {m} | {bpb:.4f} | {mean_bpb:.4f} | {enc:.3f} | {dec:.3f} |'.format(**d))
        lines+=['','| Файл | Вход | NP1 | NP1-M | Экономия к NP1 | Минимум в тесте |','|---|---:|---:|---:|---:|---|']
        for f in names:
            d=data[f];a=d['NP1']['m'];b=d['NP1-M']['m']
            winner=min(d.values(),key=lambda x:x['m'])
            lines.append(f"| {f} | {files[f]['size']} | {a} | {b} | {100*(1-b/a):+.2f}% | {winner['codec']} · {winner['m']} |")
        lines+=['']
    lines+=['PAQ8L включает служебный заголовок и имя файла. В статистике по корпусу учитываются только кодеки, обработавшие все его файлы. Подробности в lab/results.']
    return '\n'.join(lines)
if __name__=='__main__':print(summary(collect(Path(sys.argv[1]) if len(sys.argv)>1 else HERE/'results')))
