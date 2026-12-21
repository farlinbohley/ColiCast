"""Package the checked public snapshot using a file allowlist."""
import hashlib, json, re, sys, zipfile
from pathlib import Path
from tempfile import NamedTemporaryFile

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import build
OUTPUT=ROOT/'ColiCast-V9.zip'
FILES='''
.gitattributes .gitignore README.md RESULTS.md PLAN.md PROTOCOL.md package.json
build.py colicast.cjs network.cjs
src/base.js src/data.js src/protocol.js src/learning.js src/trial.js src/index.cjs
ui/app.html ui/app.js ui/style.css ui/preview.png
reference/full_dry.json reference/snapshot.json reference/merge.js reference/basins.json reference/transfer.json
examples/AZ.csv examples/FL.csv examples/IN.csv examples/MN.csv examples/validation.csv
results/intervals.json
tests/core.test.cjs tests/network.test.cjs tests/cli.test.cjs tests/browser.cjs tests/parity.cjs tests/independent.py
tools/package.py tools/transfer.py tools/snapshot.py tools/intervals.cjs
'''.split()
for profile in ['v81','regional']:
    for file in [f'model-{i}.json' for i in range(9)]+['budgets.json','report.json','transfer.json']:
        FILES.append(f'results/{profile}/{file}')

def assemble():
    page=build.render().encode('utf8')
    if page!=build.TARGET.read_bytes():raise ValueError('Run python3 build.py before packaging.')
    contents={build.TARGET.name:page}
    for file in sorted(FILES):
        f=ROOT/file
        if not f.is_file() or f.is_symlink() or ROOT not in f.resolve().parents:
            raise ValueError('Missing or unexpected file '+file)
        b=f.read_bytes()
        if file.endswith('.md'):
            for link in re.findall(r'\]\(([^)]+)\)',b.decode()):
                if not link.startswith('https://') and link not in FILES and link != build.TARGET.name:
                    raise ValueError('Broken reference '+link)
        if file.startswith('results/') and '/model-' in file:
            m=json.loads(b)
            if m['name']!='Archive' or m['members']!=['AZ','FL','IN','MN']:
                raise ValueError('Expected the public archive model.')
        contents[file]=b
    sums=''.join(hashlib.sha256(b).hexdigest()+'  '+name+'\n' for name,b in contents.items())
    contents['CHECKSUMS.sha256']=sums.encode()
    with NamedTemporaryFile(dir=OUTPUT.parent,delete=False) as fp:
        tmp=Path(fp.name)
    try:
        with zipfile.ZipFile(tmp,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
            for name,blob in contents.items():
                i=zipfile.ZipInfo('ColiCast/'+name,(2026,12,21,0,0,0))
                i.external_attr=0o100644<<16
                z.writestr(i,blob,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
        with zipfile.ZipFile(tmp) as z:
            if z.testzip() is not None:raise ValueError('ZIP verification failed.')
        tmp.replace(OUTPUT)
    finally:
        tmp.unlink(missing_ok=True)
    print(len(contents),'files in',OUTPUT.name,OUTPUT.stat().st_size,'bytes')
if __name__=='__main__':assemble()
