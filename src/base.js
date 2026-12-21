'use strict';

// The three regression members of V8.1 full_dry, with the original float32
// split and accumulation semantics. Only the frozen score is used by V9.
// The caller handles eligibility and dates (including pre-2025 training rows).
function frozenBase(payload) {
  if (payload.id !== '5a852e1aa446' || payload.mode !== 'full_dry') {
    throw Error('The V8.1 reference is incompatible with this release.');
  }
  const raw = Uint8Array.from(atob(payload.forest), v => v.charCodeAt(0));
  const bytes = new DataView(raw.buffer);
  function normalCdf(z) {
    if (z > 8.3) return 1;
    if (z < -8.3) return 0;
    let term = z, sum = z;
    for (let n = 3; n <= 385; n += 2) {
      term *= z * z / n;
      if (sum + term === sum) break;
      sum += term;
    }
    return Math.max(0, Math.min(1, .5 + sum * Math.exp(-.5*z*z) / Math.sqrt(2*Math.PI)));
  }
  return (temp, ph, ec, angle, hour) => {
    const x = Float32Array.of(temp, ph, Math.log1p(ec), Math.sin(angle), Math.cos(angle), hour);
    let score = 0;
    for (const [offset, trees, base, weight] of payload.parts) {
      let p = offset, total = base;
      for (let t = 0; t < trees; t++) {
        const count = raw[p++];
        let node = p;
        for (let depth = 0; ; depth++) {
          if (depth > 7 || node >= p + 6*count) throw Error('Invalid frozen tree.');
          const value = bytes.getFloat32(node, true), feature = raw[node+4];
          if (feature === 255) { total = Math.fround(total + value); break; }
          node = p + 6*(raw[node+5] + (x[feature] < value ? 0 : 1));
        }
        p += 6*count;
      }
      score += weight * normalCdf((total - Math.log10(236))*2);
    }
    return score;
  };
}
if (typeof module !== 'undefined') module.exports = frozenBase;
