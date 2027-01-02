"""Generate local binary test inputs from bundled scikit-learn data. No network."""
from pathlib import Path
import hashlib, json, sys
import sklearn, sklearn.datasets as data
import numpy as np

def samples():
    yield 'digits', data.load_digits().data.astype('<f8')
    yield 'diabetes', data.load_diabetes().data.astype('<f8')
    yield 'breast-cancer', data.load_breast_cancer().data.astype('<f8')
    for name in ('china','flower'):
        yield name, data.load_sample_image(name+'.jpg').astype('u1')

if __name__=='__main__':
    root=Path(sys.argv[1])/'fresh'
    root.mkdir(exist_ok=False,parents=True)
    for name,array in samples():
        raw=array.tobytes(order='C')
        (root/name).write_bytes(raw)
        print(json.dumps(dict(file='fresh/'+name,n=len(raw),shape=array.shape,dtype=array.dtype.str,
              sha=hashlib.sha256(raw).hexdigest(),sklearn=sklearn.__version__,numpy=np.__version__)))
