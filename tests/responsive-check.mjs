// Drives Edge/Chrome over the DevTools protocol: responsive overflow, keyboard use, screenshots.
import { spawn } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [, , exe, label, port, shotDir] = process.argv;
const BASE = "http://localhost:5080";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "cdp-"));
const proc = spawn(exe, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu", "--lang=ar", "about:blank"], { stdio: "ignore" });
let ver;
for (let i = 0; i < 50 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(200); } }
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let seq = 0; const pending = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((res) => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const key = async (k, code, keyCode, text) => {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, ...(text ? { text, unmodifiedText: text } : {}) });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
};
const tab = () => key("Tab", "Tab", 9);
const enter = () => key("Enter", "Enter", 13, "\r");
const results = { browser: label, product: ver.Browser, responsive: [], keyboard: {} };

async function viewport(width, height) {
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 });
}
const LANDING_TITLE = "Skillora — بدّل مهارة، اكسب مهارة";
async function go(hash) {
  await send("Page.navigate", { url: `${BASE}/${hash}` });
  await sleep(800);
  await send("Page.reload", { ignoreCache: true });
  await sleep(1200);
  // Wait until the app has resolved the session and rendered the route.
  for (let i = 0; i < 40; i++) {
    const ready = await evaluate(`!document.querySelector('.loading-state') && (${hash ? "document.title !== '" + LANDING_TITLE + "'" : "true"})`);
    if (ready) break;
    await sleep(250);
  }
  await sleep(600);
}
async function loginAs(email, password) {
  await send("Page.navigate", { url: BASE + "/" }); await sleep(1200);
  return evaluate(`fetch('/api/auth/logout',{method:'POST'}).then(()=>fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'${email}',password:'${password}'})})).then(r=>r.status)`);
}
const overflowCheck = `(() => {
  const vw = innerWidth, docW = document.documentElement.scrollWidth;
  const controls = [...document.querySelectorAll('a,button,input,select,textarea')].filter(el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !el.closest('[hidden]') && !el.closest('.modal-layer:not(.open)'); });
  const clipped = controls.filter(el => { const r = el.getBoundingClientRect(); return r.right > vw + 1 || r.left < -1; }).filter(el => !el.closest('.marquee, .marquee-track, [class*=marquee], .deck, .explore-deck, .filter-row, .chips, .tabs'));
  return { title: document.title, viewport: vw, scrollWidth: docW, horizontalOverflow: docW > vw, visibleControls: controls.length, clippedControls: clipped.length, clippedSample: clipped.slice(0,3).map(e => (e.textContent||e.name||'').trim().slice(0,30)) };
})()`;
async function shot(name, full = false) {
  if (!shotDir) return;
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: full });
  writeFileSync(join(shotDir, `${label}-${name}.png`), Buffer.from(r.result.data, "base64"));
}

await send("Page.enable"); await send("Runtime.enable");
const pages = [["landing", "", null], ["dashboard", "#/dashboard", "sara"], ["explore", "#/explore", "sara"], ["requests", "#/requests", "sara"], ["exchanges", "#/exchanges", "sara"], ["profile", "#/profile", "sara"], ["admin", "#/admin", "admin"]];
for (const [w, h] of [[360, 780], [1366, 768]]) {
  await viewport(w, h);
  let who = "none";
  for (const [name, hash, user] of pages) {
    if (user !== who) {
      if (user === "sara") await loginAs("sara.demo@skillora.edu", "123456");
      else if (user === "admin") await loginAs("admin.demo@skillora.edu", "Admin@123456");
      else await evaluate(`fetch('/api/auth/logout',{method:'POST'}).then(r=>r.status)`);
      who = user;
    }
    await go(hash);
    const r = await evaluate(overflowCheck);
    r.sessionStatus = await evaluate("fetch('/api/auth/me').then(r=>r.status)");
    r.hash = await evaluate("location.hash");
    results.responsive.push({ width: w, page: name, ...r });
    await shot(`${name}-${w}`, false);
  }
}

// ---- Keyboard: sign in using only the keyboard ----
await viewport(1366, 768);
await evaluate(`fetch('/api/auth/logout',{method:'POST'}).then(r=>r.status)`);
await go("");
const active = () => evaluate(`(() => { const a = document.activeElement; const s = getComputedStyle(a); return { tag: a.tagName, text: (a.textContent||'').trim().slice(0,25), name: a.name||'', id: a.id||'', outline: s.outlineStyle !== 'none' && s.outlineWidth !== '0px', shadow: s.boxShadow !== 'none', label: a.labels && a.labels[0] ? a.labels[0].textContent.trim().slice(0,30) : null }; })()`);
const kb = results.keyboard;
let steps = 0, el;
do { await tab(); steps++; el = await active(); } while (!(el.tag === "BUTTON" && el.text === "دخول") && steps < 25);
kb.tabsToSignInButton = steps; kb.signInButtonFocusVisible = el.outline || el.shadow;
await enter(); await sleep(500);
const order = [];
for (let i = 0; i < 6; i++) { el = await active(); order.push(el); if (el.name === "email") break; await tab(); }
kb.reachedEmail = el.name === "email"; kb.emailLabel = el.label; kb.emailFocusVisible = el.outline || el.shadow;
await send("Input.insertText", { text: "sara.demo@skillora.edu" });
await tab(); el = await active(); kb.passwordLabel = el.label; kb.reachedPassword = el.name === "password";
await send("Input.insertText", { text: "wrong-pass" });
await enter(); await sleep(1200);
kb.wrongPasswordError = await evaluate(`(() => { const e = document.querySelector('#authError'); return e && !e.hidden ? e.textContent.trim() : null; })()`);
await shot("keyboard-login-error");
el = await active(); kb.focusAfterError = el.name || el.id || el.tag;
await evaluate(`(() => { const p = document.querySelector('#authForm [name=password]'); p.focus(); p.select(); return true; })()`);
await send("Input.insertText", { text: "123456" });
await enter(); await sleep(2500);
kb.signedInHash = await evaluate("location.hash");
// ---- Keyboard: add a wallet skill using only the keyboard ----
await go("#/profile");
steps = 0;
do { await tab(); steps++; el = await active(); } while (!(el.tag === "BUTTON" && el.text.includes("مهارة")) && steps < 80);
kb.tabsToAddSkill = steps; kb.addSkillFocusVisible = el.outline || el.shadow;
await enter(); await sleep(500);
for (let i = 0; i < 8; i++) { el = await active(); if (el.name === "skillName") break; await tab(); }
kb.reachedSkillName = el.name === "skillName"; kb.skillNameLabel = el.label;
const skill = "Kotlin" + Date.now().toString().slice(-4);
await send("Input.insertText", { text: skill });
await enter(); await sleep(1500);
kb.skillSaved = await evaluate(`fetch('/api/user-skills/me').then(r=>r.json()).then(a=>a.some(s=>s.skillName==='${skill}'))`);
kb.skillName = skill;
await shot("keyboard-skill-added");

console.log(JSON.stringify(results, null, 1));
ws.close(); proc.kill();
