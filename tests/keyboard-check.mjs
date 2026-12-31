// Keyboard-only journey: sign in (with one wrong attempt) and add a wallet skill. Logs every focus stop.
import { spawn } from "node:child_process"; import { mkdtempSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const [, , exe, label, port, shotDir] = process.argv;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proc = spawn(exe, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "cdp-"))}`, "about:blank"], { stdio: "ignore" });
let t; for (let i = 0; i < 50 && !t; i++) { try { t = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(x => x.type === "page"); } catch { await sleep(200); } }
const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener("open", r));
let seq = 0; const pend = new Map(); ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } });
const send = (method, params = {}) => new Promise(res => { const id = ++seq; pend.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (e) => (await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
const key = async (k, code, kc, text) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: kc, nativeVirtualKeyCode: kc, ...(text ? { text } : {}) }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: kc, nativeVirtualKeyCode: kc }); };
const tab = () => key("Tab", "Tab", 9), enter = async () => { await sleep(300); await key("Enter", "Enter", 13, "\r"); }, esc = () => key("Escape", "Escape", 27);
const act = () => ev(`(()=>{const a=document.activeElement,s=getComputedStyle(a);return{tag:a.tagName,name:a.name||'',text:(a.textContent||'').trim().replace(/\\s+/g,' ').slice(0,20),label:a.labels&&a.labels[0]?a.labels[0].querySelector('span')?.textContent.trim()||a.labels[0].textContent.trim():null,focusRing:(s.outlineStyle!=='none'&&s.outlineWidth!=='0px')||s.boxShadow!=='none',inModal:!!a.closest('.modal-layer')}})()`);
const log = []; const step = async (what) => { const a = await act(); log.push(`${what} -> ${a.tag}${a.name ? '[' + a.name + ']' : ''} "${a.text}"${a.label ? ' label="' + a.label + '"' : ''}${a.focusRing ? ' (focus ring)' : ' (NO focus ring)'}`); return a; };
const out = { browser: label, product: ver.Browser };
await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: "http://localhost:5080/" }); await sleep(2500);
let a, n = 0;
do { await tab(); n++; a = await act(); } while (!(a.tag === "BUTTON" && a.text === "دخول") && n < 20);
await step(`Tab x${n}`); out.tabsToSignIn = n;
await enter(); await sleep(500); a = await step("Enter (open sign-in dialog)");
out.dialogOpenedInLoginMode = await ev(`document.querySelector('#authSubmit').textContent.trim() === 'دخول' && !document.querySelector('#authModal').hidden`);
n = 0; do { await tab(); n++; a = await step("Tab"); } while (a.name !== "email" && n < 6);
out.emailReached = a.name === "email"; out.emailLabel = a.label;
await send("Input.insertText", { text: "sara.demo@skillora.edu" });
await tab(); a = await step("Tab"); out.passwordReached = a.name === "password"; out.passwordLabel = a.label;
await send("Input.insertText", { text: "wrong-pass" });
await enter(); await sleep(1500); await step("Enter (submit wrong password)");
out.errorMessage = await ev(`(()=>{const e=document.querySelector('#authError');return e&&!e.hidden?e.textContent.trim():null})()`);
if (shotDir) writeFileSync(join(shotDir, `${label}-kb-error.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
// Correct the password: Shift+Tab back is not needed, focus is still in the form; select the password field text with keyboard.
await ev(`document.querySelector('#authForm [name=password]').focus()`);
await key("a", "KeyA", 65); // placeholder no-op
await send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 });
await ev(`(()=>{const p=document.querySelector('#authForm [name=password]');p.select();return true})()`);
await send("Input.insertText", { text: "123456" });
await enter(); await sleep(3000);
out.afterSignIn = await ev("location.hash + ' ' + document.title");
out.sessionAfterSignIn = await ev("fetch('/api/auth/me').then(r=>r.status)");
await send("Page.navigate", { url: "http://localhost:5080/#/profile" }); await sleep(800); await send("Page.reload", {}); await sleep(1000);
for (let i = 0; i < 40; i++) { if (await ev("document.title.includes('ملفي') && !document.querySelector('.loading-state')")) break; await sleep(250); }
await sleep(500);
out.profileLoaded = await ev("location.hash + ' ' + document.title + ' me=' ") + await ev("fetch('/api/auth/me').then(r=>r.status)");
n = 0; do { await tab(); n++; a = await act(); } while (!(a.tag === "BUTTON" && a.text === "أضف مهارة") && n < 30);
await step(`Tab x${n}`); out.tabsToAddSkill = n;
await enter(); await sleep(600); a = await step("Enter (open add-skill dialog)");
n = 0; while (a.name !== "skillName" && n < 6) { await tab(); n++; a = await step("Tab"); }
out.skillNameLabel = a.label;
const skill = "Kotlin" + label;
await send("Input.insertText", { text: skill });
await tab(); a = await step("Tab"); 
await key("ArrowDown", "ArrowDown", 40); await step("ArrowDown (change category)");
await tab(); a = await step("Tab");
await enter();
for (let i = 0; i < 20; i++) { await sleep(250); if (await ev("document.querySelector('#skillModal').hidden")) break; }
out.skillSaved = await ev(`fetch('/api/user-skills/me').then(r=>r.json()).then(a=>a.some(s=>s.skillName==='${skill}'))`);
out.dialogClosedAfterSave = await ev(`document.querySelector('#skillModal') ? document.querySelector('#skillModal').hidden : 'n/a'`);
await enter(); await sleep(300);
// Escape closes an open dialog.
await ev(`document.querySelector('[data-open-skill]').click()`); await sleep(400); await esc(); await sleep(300);
out.escapeClosesDialog = await ev(`[...document.querySelectorAll('.modal-layer')].every(m=>m.hidden)`);
out.log = log;
console.log(JSON.stringify(out, null, 1));
ws.close(); proc.kill();
