"""Import only the public examples and the frozen full_dry head from the archived V8.1 project.
Ordinary builds work from this snapshot and have no dependency on an old project.
"""
from pathlib import Path
import base64, csv, hashlib, io, json, re

ROOT = Path(__file__).resolve().parents[1]
OLD = ROOT / 'past' / 'conrad_v8'
ORIGINAL = {
    'prototype/packed.json': 'a360edcdd0ecf6bf644e400075a3e836300d559740b78fd6dedc0bd84f28665d',
    'pilot/merge.js': '2b692b1b4d06fd6af16a2338a4a7fe79725c9a6d6ef0e7731c83371e2ae00b7c',
    'data/agency_past.csv': '9fa0e67bb7b6c5096329c12939f34dfc387c6ad841bc016de068d90271d61ed4',
    'data/agency_test.csv': '5a1dba7ac05bbfc4448506a590ec7e3ee2455e020eb65d0291f68d7b6afb58f4',
}
COLUMNS = 'site_id,date,water_temp_c,ph,specific_conductance_us_cm,ecoli_per_100ml,ecoli_unit,local_time'.split(',')
NETWORKS = ('AZ','FL','IN','MN')

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def make():
    for f, expected in ORIGINAL.items():
        if digest(OLD / f) != expected:
            raise ValueError('Unexpected V8.1 input ' + f)
    p = json.loads((OLD / 'prototype/packed.json').read_text())
    start, end, _, _, name = p['heads'][6]
    assert name == 'full_dry' and p['id'] == '5a852e1aa446'
    a, b = (p['parts'][k][0] for k in (start, end))
    parts = [[offset - a, *part] for offset, *part in p['parts'][start:end]]
    assert all(not x[-1] for x in parts)
    encoded = base64.b64encode(base64.b64decode(p['forest'])[a:b]).decode()
    log = (OLD / 'hardware/ConradField/Log.h').read_text()
    header = re.search(r'return "(sequence,local_time,[^"]+)";', log)[1]
    info = dict(id=p['id'], mode=name, parts=parts, forest=encoded,
                deviceHeader=header, stations=[site[1] for site in p['sites']])
    files = {'reference/full_dry.json': json.dumps(info,separators=(',',':'))+'\n',
             'reference/merge.js': (OLD / 'pilot/merge.js').read_text()}
    groups = {key: [] for key in NETWORKS}
    training_sites = {r['site_id'] for r in csv.DictReader((OLD/'data/train.csv').open())}
    for period in ['past','test']:
        with (OLD / ('data/agency_'+period+'.csv')).open(newline='') as f:
            for r in csv.DictReader(f):
                assert r['site_id'] not in training_sites
                assert (r['date'] < '2025-01-01') == (period == 'past')
                assert r['ecoli_unit'] == 'MPN/100ML'
                r['local_time'] = r['time']
                groups[r['agency']].append(r)
    basins = {r['site_id']:r['huc8'] for rows in groups.values() for r in rows}
    assert all(basins[r['site_id']]==r['huc8'] for rows in groups.values() for r in rows)
    files['reference/basins.json'] = json.dumps(basins,sort_keys=True,indent=2)+'\n'
    for name, rows in groups.items():
        out = io.StringIO()
        writer = csv.DictWriter(out, COLUMNS, lineterminator='\n', extrasaction='ignore')
        writer.writeheader()
        writer.writerows(sorted(rows,key=lambda x:(x['date'],x['site_id'])))
        files['examples/'+name+'.csv'] = out.getvalue()
    paths = {}
    for name, text in files.items():
        (ROOT / name).write_bytes(text.encode())
        paths[name] = digest(ROOT / name)
    manifest = dict(build=p['id'], inputs=ORIGINAL, files=paths)
    (ROOT / 'reference/snapshot.json').write_text(json.dumps(manifest,indent=2)+'\n')
    print('Wrote V8.1 head and', sum(map(len,groups.values())), 'archived visits')

if __name__ == '__main__':
    make()
