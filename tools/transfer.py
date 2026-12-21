"""Export a public, evaluation-only partner example from the separate project comparison."""
import csv,hashlib,io,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
ORIGIN=ROOT/'past'/'conrad_model_comparison/independent'
SHA={
    'inputs.csv':'6935216515e457afe20080c4095c670a91c4b1d5c1188c1fb18e9f86be9ec3ea',
    'outcomes.csv':'1a0ff6a4afa9785aa0953422d7baf01f10cf6f1ba075c583ee4481c66afcdc95'
}
def rows(path):
    with path.open(newline='') as f:return list(csv.DictReader(f))
def key(r):return (r['site_id'],r['date'])

def export():
    for name,digest in SHA.items():
        if hashlib.sha256((ORIGIN/name).read_bytes()).hexdigest()!=digest:
            raise ValueError('Unexpected source '+name)
    features=rows(ORIGIN/'inputs.csv')
    labels=rows(ORIGIN/'outcomes.csv')
    lab={key(r):r['ecoli_per_100ml'] for r in labels}
    assert len(lab)==len(labels)==len(features)==len(set(map(key,features))) and lab.keys()==set(map(key,features))
    earlier={r['site_id'] for r in rows(ROOT/'past'/'conrad_v8/data/train.csv')}
    earlier.update(json.loads((ROOT/'reference/basins.json').read_text()))
    test=[r for r in features if r['ecoli_unit']=='MPN/100ML']
    assert all(r['site_id'] not in earlier and r['date']>='2025-01-01' for r in test)
    fields=(ROOT/'examples/AZ.csv').read_text().splitlines()[0].split(',')
    s=io.StringIO()
    out=csv.DictWriter(s,fields,lineterminator='\n',extrasaction='ignore')
    out.writeheader()
    for r in test:out.writerow(dict(r,local_time=r['time'],ecoli_per_100ml=lab[key(r)]))
    example=ROOT/'examples/validation.csv'
    example.write_text(s.getvalue())
    eligible=[r for r in test if r['eligible']=='1']
    report=dict(inputs=SHA,sha256=hashlib.sha256(example.read_bytes()).hexdigest(),source_visits=len(features),mpn=len(test),
        eligible=len(eligible),sites=len(set(r['site_id'] for r in eligible)),states=len(set(r['state'] for r in eligible)),
        agencies=len(set(r['agency'] for r in eligible)),basins=len(set(r['huc8'] for r in eligible)),
        activity_matches=sum(r['match']=='activity' for r in eligible))
    (ROOT/'reference/transfer.json').write_text(json.dumps(report,indent=2)+'\n')
    print(report)
if __name__=='__main__':export()
