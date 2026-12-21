"""Build the single-file offline browser app from the checked public snapshot."""
import base64, hashlib, json, re
from pathlib import Path

ROOT=Path(__file__).resolve().parent
TARGET=ROOT/'ColiCast.html'

def read(p):
    return (ROOT / p).read_text(encoding='utf-8')

def js(value):
    return json.dumps(value,separators=(',',':'),ensure_ascii=True).replace('<',r'\u003c')

def render():
    snapshot = json.loads(read('reference/snapshot.json'))
    for path, expected in snapshot['files'].items():
        if hashlib.sha256((ROOT/path).read_bytes()).hexdigest()!=expected:
            raise ValueError(f'Unexpected reference file {path}')
    examples = {k:read('examples/'+k+'.csv') for k in ('AZ','FL','IN','MN')}
    check = json.loads(read('reference/transfer.json'))
    validation = read('examples/validation.csv')
    if hashlib.sha256(validation.encode()).hexdigest() != check['sha256']:
        raise ValueError('The validation snapshot changed.')
    sources = ['reference/merge.js','src/base.js','src/data.js','src/protocol.js','src/learning.js','src/trial.js']
    script = "\n".join(["'use strict';",*[read(p) for p in sources],
                         "const reference = "+js(json.loads(read('reference/full_dry.json')))+";",
                         "const examples = "+js(examples)+";",
                         "const validation = "+js(validation)+";",read('ui/app.js')])
    assert '</script' not in script.lower()
    digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    fields = dict(STYLE=read('ui/style.css'),SCRIPT=script,HASH=digest)
    return re.sub('@@([A-Z]+)@@',lambda m:fields[m[1]],read('ui/app.html'))

if __name__=='__main__':
    TARGET.write_bytes(render().encode('utf8'))
    print(TARGET.name, TARGET.stat().st_size,'bytes')
