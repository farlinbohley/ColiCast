'use strict';

function visitData(payload, frozenBase, pilotTools) {
  const score = frozenBase(payload);
  const header = 'site_id,date,water_temp_c,ph,specific_conductance_us_cm,ecoli_per_100ml,ecoli_unit';
  const timedHeader = header + ',local_time';
  const units = ['MPN/100ML', 'CFU/100ML'];
  const limit = 50000;
  function check(ok, message) { if (!ok) throw Error(message); }
  function dateOK(date) {
    if (typeof date !== 'string' || !/^(19\d{2}|20\d{2})-\d\d-\d\d$/.test(date)) return false;
    const d = new Date(date+'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === date;
  }
  const inRange = (t,p,e) => t >= 0 && t <= 45 && p >= 2 && p <= 12 && e >= 1 && e < 2000;
  // Round positive decimal measurements exactly half-up as on the V8 register.
  function quantize(decimal, digits) {
    const [whole, frac=''] = decimal.split('.');
    const s = frac.padEnd(digits+1,'0');
    return (+whole * (10**digits) + Number(s.slice(0,digits)) + Number(s[digits] >= '5')) / (10**digits);
  }

  function parse(text, config) {
    check(typeof text === 'string' && text.length <= 8000000, 'Choose a UTF-8 CSV under 8 MB.');
    const lines = text.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/);
    const cells = line => line.split(',').map(v => v.trim().replace(/^"([^"]*)"$/, '$1'));
    const columns = cells(lines.shift()).join(',');
    const timed = columns === timedHeader;
    check(timed || columns === header, 'Use the seven Pilot columns in order, optionally followed by local_time.');
    check(config.profile !== 'v81' || timed, 'The V8.1 correction needs local_time. For seven columns, start a regional federation.');
    check(lines.length > 0 && lines.length <= limit, 'Supply between 1 and 50,000 visits.');
    const seen = new Set(), training = [], later = [], pending = [];
    const counts = {rows:lines.length, training:0, later:0, pending:0, outside:0, outsideLater:0, outsideElevated:0};
    const numeric = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
    for (let i=0; i<lines.length; i++) {
      const v = cells(lines[i]);
      const require = (ok, message) => check(ok, 'Row '+(i+2)+' · '+message);
      require(v.length === (timed ? 8 : 7), 'Unexpected column count.');
      const [site,date,ts,ps,es,lab,unit,time] = v;
      require(/^[A-Za-z0-9][A-Za-z0-9._:/ -]{0,79}$/.test(site), 'Check the site code.');
      require(dateOK(date), 'Use a real calendar date in YYYY-MM-DD format.');
      const key = site+'|'+date;
      require(!seen.has(key), 'Duplicate site and date. Keep one verified visit per site-day.');
      seen.add(key);
      if (timed && (time || config.profile === 'v81')) {
        require(/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time), 'Supply the actual local time as HH:MM:SS.');
      }
      require([ts,ps,es].every(x => numeric.test(x) && Number.isFinite(+x)), 'Missing or invalid sensor measurement.');
      require((!unit && !lab) || unit.toUpperCase() === config.unit, 'Use the agreed reporting unit for every label. Keep methods separate.');
      require(!lab || (numeric.test(lab) && Number.isFinite(+lab) && +lab >= 0),
        'Use an exact nonnegative lab value or leave it blank. Do not substitute a prediction or a censored value.');
      const y = lab === '' ? null : Number(+lab > 235);
      const test = date >= config.testFrom;
      const t = quantize(ts,1), p = quantize(ps,2), e = quantize(es,1);
      if (!inRange(+ts,+ps,+es) || !inRange(t,p,e)) {
        counts.outside++;
        if (test) { counts.outsideLater++; counts.outsideElevated += y === 1 ? 1 : 0; }
        continue;
      }
      const day = (Date.parse(date+'T00:00:00Z') - Date.UTC(+date.slice(0,4),0,1))/86400000 + 1;
      const a = day*2*Math.PI/365.25;
      const clip = z => Math.max(-3,Math.min(3,z));
      const x = [1, Math.sin(a), Math.cos(a), Math.sin(2*a), Math.cos(2*a),
                 clip((t-15)/10), clip(p-7.5), clip((Math.log1p(e)-Math.log1p(300))/1.25)];
      let base = .5, offset = 0;
      if (config.profile === 'v81') {
        const [hh,mm,ss] = time.split(':').map(Number);
        base = score(t,p,e,a,(hh*3600 + mm*60 + ss)/3600);
        const safe = Math.min(1-1e-6,Math.max(1e-6,base));
        offset = Math.log(safe/(1-safe));
        x.push(clip(offset/2));
      }
      const record = {site,date,y,x,base,offset};
      if (y === null) pending.push(record);
      else (test ? later : training).push(record);
    }
    for (const group of [training,later,pending]) {
      group.sort((a,b) => a.date === b.date ? (a.site < b.site ? -1 : 1) : a.date < b.date ? -1 : 1);
    }
    Object.assign(counts, {training:training.length, later:later.length, pending:pending.length});
    return {session:config.session, profile:config.profile, testFrom:config.testFrom, unit:config.unit, training, later, pending, counts};
  }

  // Reuse the released V8.1 exact-match checks without computing any US scores.
  // A register with an unconfirmed time is never matched by nearest reading.
  function pair(register, backups) {
    const pilot = pilotTools({build:payload.id, byID:new Set(payload.stations)}, payload.deviceHeader);
    const result = pilot.run(register, backups, false);
    const times = new Map(pilot.ledger(register).map(r => [r.key,r.time]));
    const rows = result.files.paired.trimEnd().split('\n').slice(1);
    const matched = rows.map(line => {
      const [tag,date] = line.split(',');
      return line+','+times.get(tag+'|'+date);
    });
    return {csv:[timedHeader,...matched].join('\n')+'\n', issues:result.files.issues,
            matched:matched.length, scheduled:result.total.scheduled,
            repeats:result.repeats, missing:result.total.scheduled-result.total.labeled};
  }
  return {header, timedHeader, units, limit, dateOK, parse, pair};
}
if (typeof module !== 'undefined') module.exports = visitData;
