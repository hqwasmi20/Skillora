const base = process.argv[2] || "http://localhost:5080";
const DURATION_MS = 60_000, USERS = 10;
const j = (o) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) });
// Seed 100 synthetic students so the directory holds 100+ records.
let created = 0;
for (let i = 0; i < 100; i++) {
  const r = await fetch(`${base}/api/users`, j({ name: `Perf Student ${i}`, email: `perf${i}.${Date.now()}@test.local`, password: "secret123" }));
  if (r.status === 201) created++;
}
const login = await fetch(`${base}/api/auth/login`, j({ email: "sara.demo@skillora.edu", password: "123456" }));
const cookie = login.headers.get("set-cookie").split(";")[0];
const dir = await (await fetch(`${base}/api/users`, { headers: { cookie } })).json();
const paths = ["/api/users", "/api/skills?search=Py", "/api/skills?category=%D8%A7%D9%84%D8%A8%D8%B1%D9%85%D8%AC%D8%A9", "/api/requests"];
const lat = []; let fail = 0;
const end = Date.now() + DURATION_MS;
async function worker(n) {
  let k = n;
  while (Date.now() < end) {
    const p = paths[k++ % paths.length];
    const t = performance.now();
    try { const r = await fetch(base + p, { headers: { cookie } }); await r.arrayBuffer(); if (!r.ok) fail++; }
    catch { fail++; }
    lat.push({ p, ms: performance.now() - t });
  }
}
await Promise.all(Array.from({ length: USERS }, (_, i) => worker(i)));
const pct = (a, q) => { const s = a.map(x => x.ms).sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]; };
console.log(`seeded=${created} directoryRecords=${dir.length} users=${USERS} durationSec=${DURATION_MS / 1000}`);
console.log(`requests=${lat.length} failures=${fail} throughput=${(lat.length / (DURATION_MS / 1000)).toFixed(1)} req/s`);
console.log(`all: p50=${pct(lat, .5).toFixed(1)}ms p95=${pct(lat, .95).toFixed(1)}ms max=${pct(lat, 1).toFixed(1)}ms`);
for (const p of paths) { const a = lat.filter(x => x.p === p); console.log(`${p}: n=${a.length} p95=${pct(a, .95).toFixed(1)}ms max=${pct(a, 1).toFixed(1)}ms`); }
