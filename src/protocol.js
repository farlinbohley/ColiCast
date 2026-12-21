'use strict';

// One synchronous round per parent digest. The coordinator has no data parser.
// A digest detects mix-ups or accidental damage. It cannot authenticate a sender.
function federationProtocol(data) {
  const version = 'colicast/9.0';
  // A resumed study must retain its original version, which is part of each file's ID.
  const legacyVersion = 'conrad-field/9.0';
  const algorithm = 'fedavg-4x0.2-l2.01-clip.5-cap1000-v1';
  const minRows = 20, weightCap = 1000, radius = .5;
  const maxRounds = 50, maxMembers = 50;
  const alias = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
  const isID = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
  const dim = model => model.profile === 'v81' ? 9 : 8;
  const validProfile = p => ['v81','regional'].includes(p);
  function check(ok, text) { if (!ok) throw Error(text); }
  function exactKeys(obj, names) {
    check(obj && typeof obj === 'object' && !Array.isArray(obj) &&
          Object.keys(obj).sort().join('|') === names.split(' ').sort().join('|') &&
          names.split(' ').every(key => Object.hasOwn(obj,key)),
          'Unexpected file fields. Select an original V9 JSON file.');
  }
  function int(n, lo, hi) { return Number.isInteger(n) && n >= lo && n <= hi; }
  function vector(x, size, bound) {
    return Array.isArray(x) && x.length === size && x.every(Number.isFinite)
      && Math.hypot(...x) <= bound+1e-9;
  }
  function validateConfig(m) {
    check(typeof m.name === 'string' && alias.test(m.name), 'Use a study code starting with a letter, 1–32 letters, digits, hyphens or underscores.');
    check(typeof m.session === 'string' && /^[0-9a-f]{32}$/.test(m.session), 'Invalid study identifier.');
    check(validProfile(m.profile) && m.reference === (m.profile === 'v81' ? '5a852e1aa446/full_dry' : 'regional-v1'),
          'Unknown model or base release.');
    check(data.units.includes(m.unit), 'Select MPN/100ML or CFU/100ML.');
    check(data.dateOK(m.testFrom) && (m.profile !== 'v81' || m.testFrom >= '2025-01-01'),
          'Choose a valid first test date. V8.1 tests start in 2025 or later.');
    check(int(m.rounds,1,maxRounds), 'Choose 1–50 training rounds.');
    check(Array.isArray(m.members) && int(m.members.length,2,maxMembers)
      && m.members.every(x => typeof x === 'string' && alias.test(x))
      && new Set(m.members.map(x => x.toLowerCase())).size === m.members.length
      && m.members.every((v,i) => !i || m.members[i-1] < v),
      'Use 2–50 distinct team codes. Start each with a letter and use up to 32 letters, digits, hyphens or underscores.');
  }
  // Canonical top-level order, primitives and arrays of primitives only.
  async function digest(obj) {
    const serialized = JSON.stringify(obj, Object.keys(obj).filter(k => k !== 'id').sort());
    check(globalThis.crypto?.subtle, 'Web Crypto is unavailable. Open the downloaded file in a current browser or use Node 22+.');
    const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized));
    return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2,'0')).join('');
  }
  async function seal(obj) { return {...obj, id:await digest(obj)}; }
  async function model(m) {
    exactKeys(m, 'type version algorithm name session reference profile unit testFrom members rounds round parent weights id');
    check(m.type === 'model' && (m.version === version || m.version === legacyVersion)
      && m.algorithm === algorithm, 'Incompatible V9 model or algorithm.');
    validateConfig(m);
    check(int(m.round,0,m.rounds) && (m.round ? isID(m.parent) : m.parent === null), 'Invalid model round or parent.');
    check(vector(m.weights,dim(m),radius*m.round) && (m.round || m.weights.every(x=>x === 0)), 'Invalid model coefficients.');
    check(isID(m.id) && m.id === await digest(m), 'Model checksum mismatch. Get a fresh copy from the coordinator.');
    return m;
  }
  async function create({name, members, profile, unit, testFrom, rounds=8}, session) {
    if (!session) {
      session = Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
    }
    const m = {type:'model', version, algorithm, name, session, profile,
      reference: profile === 'v81' ? '5a852e1aa446/full_dry' : 'regional-v1',
      unit, testFrom, members:[...members].sort(), rounds,
      round:0, parent:null, weights:Array(dim({profile})).fill(0)};
    validateConfig(m);
    return seal(m);
  }
  function canTrain(m, member, n) {
    check(m.round < m.rounds, 'The agreed run is complete. Evaluate this model or create a new study.');
    check(m.members.includes(member), 'This team is absent from the study roster.');
    check(int(n,minRows,data.limit), 'Training needs at least '+minRows+' eligible, labelled visits before '+m.testFrom+'.');
  }
  async function validateUpdate(m, u) {
    exactKeys(u, 'type version parent round member n delta id');
    check(u.type === 'update' && u.version === m.version, 'The update must use the same V9 version as the model.');
    check(u.parent === m.id && u.round === m.round+1, 'Wrong parent or stale update. All teams must start from the same model file.');
    canTrain(m,u.member,u.n);
    check(vector(u.delta,dim(m),radius), 'Invalid or oversized coefficient change.');
    check(isID(u.id) && u.id === await digest(u), 'Update checksum mismatch. Request the original file.');
    return u;
  }
  async function update(m, member, n, delta) {
    await model(m);
    return validateUpdate(m, await seal({type:'update',version:m.version,parent:m.id,round:m.round+1,member,n,delta}));
  }
  async function merge(m, updates) {
    await model(m);
    check(Array.isArray(updates) && updates.length <= maxMembers, 'Choose one update per team.');
    const byTeam = new Map();
    for (const u of updates) {
      await validateUpdate(m,u);
      check(!byTeam.has(u.member), 'Duplicate update for '+u.member+'.');
      byTeam.set(u.member,u);
    }
    const missing = m.members.filter(key => !byTeam.has(key));
    check(!missing.length, 'Waiting for '+missing.join(', ')+'. Select one update from every team together.');
    const sum = Array(dim(m)).fill(0);
    let mass = 0;
    // Stable iteration order makes the result independent of arrival order.
    for (const key of m.members) {
      const u = byTeam.get(key);
      const w = Math.min(weightCap,u.n);
      mass += w;
      u.delta.forEach((change,j) => { sum[j] += change*w; });
    }
    const weights = sum.map((v,j) => m.weights[j] + v/mass);
    return model(await seal({...m, parent:m.id, round:m.round+1, weights}));
  }
  function readJSON(s) {
    check(typeof s === 'string' && s.length <= 16384, 'Expected a V9 JSON file of at most 16 KB.');
    try { return JSON.parse(s); } catch { throw Error('Invalid JSON. Use the original V9 file.'); }
  }
  return {version, algorithm, minRows, weightCap, radius, maxRounds, maxMembers, model, create, canTrain, validateUpdate, update, merge, readJSON};
}
if (typeof module !== 'undefined') module.exports = federationProtocol;
