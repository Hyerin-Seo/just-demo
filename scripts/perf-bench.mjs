/**
 * 성능 측정: 임시 Chrome 으로 실행 중인 개발 서버(5190)를 열고, 탭 9개를 연 상태에서
 * 동작마다 화면이 멈춘 시간을 잰다. 쓰던 브라우저의 볼트는 건드리지 않는다.
 *
 *   node scripts/perf-bench.mjs            측정
 *   node scripts/perf-bench.mjs --profile switch   한 동작의 함수별 시간
 *
 * 지표 "멈춤" = 동작 한 번 동안 가장 긴 작업(ms). 여러 번 해서 가운데 값을 쓴다. 50ms 아래면 멈춤이 아니다.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1]; };
const only = arg("--profile");
const URL0 = arg("--url") ?? "http://localhost:5190/";
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9300 + Math.floor(Math.random() * 600);
const dir = mkdtempSync(join(tmpdir(), "just-demo-perf-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, "--window-size=1800,960", "--no-first-run", "about:blank"], { stdio: "ignore" });
const done = async (code) => {
  try { await Promise.race([send("Browser.close"), sleep(1500)]); } catch {}
  chrome.kill();
  await sleep(700);
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
  process.exit(code);
};
let send = async () => {};
setTimeout(() => { console.log("시간 초과"); void done(1); }, 110_000);

let page;
for (let i = 0; i < 60 && !page; i++) {
  try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => x.type === "page"); } catch {}
  if (!page) await sleep(200);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const pending = new Map();
const errors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id) { pending.get(d.id)?.(d); pending.delete(d.id); }
  else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  else if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push(d.params.args.map((a) => a.value ?? a.description).join(" "));
};
send = (method, params = {}) => new Promise((r) => { pending.set(++seq, r); ws.send(JSON.stringify({ id: seq, method, params })); });
const run = async (body) => {
  const r = await send("Runtime.evaluate", { expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
  return r.result.result?.value;
};

await send("Page.enable"); await send("Runtime.enable"); await send("Profiler.enable"); await send("Performance.enable");
await send("Page.navigate", { url: URL0 });
for (let i = 0; i < 60; i++) { await sleep(300); if (await run(`return !!document.querySelector(".cm-content")`)) break; }
await sleep(1200);
await run(`
  const url = (re) => performance.getEntriesByType("resource").map((r) => r.name).find((n) => re.test(n));
  window.S = await import(url(/\\/app\\/store\\.ts/)); window.J = await import(url(/\\/jenni\\/store\\.ts/));
  window.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.lt = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => lt.push(Math.round(e.duration)))).observe({ type: "longtask" });
  window.find = (re) => S.vault.getFiles().find((f) => re.test(f.path));
  window.tab = (re) => S.layout.getActiveGroup().tabs.find((t) => re.test(t.view.path));
  window.go = async (re) => { S.layout.activateTab(tab(re).id); await sleep(700); };
`);
const FILES = ["보고서\\.md", "파리 여행 개요\\.outline", "프랑스 파리 여행\\.md", "아웃라인\\.outline", "임베드\\.md", "고급 문법\\.md", "레퍼런스 논문\\.pdf", "Obsidian Developer Docs"];

const metrics = async () => Object.fromEntries((await send("Performance.getMetrics")).result.metrics.map((m) => [m.name, m.value]));
const rows = [];
/** n 번 반복해 각 반복의 가장 긴 작업을 재고 가운데 값을 낸다. */
async function measure(key, label, goal, body, { n = 5, wait = 450, before = "" } = {}) {
  if (only && only !== key) { if (before) await run(before); return; }
  if (before) await run(before);
  if (only) { await send("Profiler.setSamplingInterval", { interval: 300 }); await send("Profiler.start"); }
  const worst = await run(`const out = []; for (let i = 0; i < ${n}; i++) { lt.length = 0; ${body}; await sleep(${wait}); out.push(Math.max(0, ...lt)); } return out;`);
  if (only) {
    const p = (await send("Profiler.stop")).result.profile;
    const node = new Map(p.nodes.map((x) => [x.id, x])), parent = new Map(), self = new Map();
    for (const x of p.nodes) for (const c of x.children ?? []) parent.set(c, x.id);
    p.samples.forEach((s, i) => self.set(s, (self.get(s) ?? 0) + p.timeDeltas[i]));
    const name = (x) => `${x.callFrame.functionName || "(anon)"} ${x.callFrame.url.replace(/\?.*$/, "").split("/").slice(-2).join("/")}:${x.callFrame.lineNumber + 1}`;
    const total = {}, own = {};
    for (const [id, t] of self) {
      own[name(node.get(id))] = (own[name(node.get(id))] ?? 0) + t;
      const seen = new Set();
      for (let k = id; k; k = parent.get(k)) { const s = name(node.get(k)); if (!seen.has(s)) { seen.add(s); total[s] = (total[s] ?? 0) + t; } }
    }
    const top = (o, f, k) => Object.entries(o).filter(([a]) => f(a)).sort((a, b) => b[1] - a[1]).slice(0, k).map(([a, t]) => `  ${(t / 1000).toFixed(0).padStart(5)}ms ${a}`).join("\n");
    // 가장 긴 연속 작업 하나가 무엇으로 이루어졌는지
    let segs = [], cur = null;
    p.samples.forEach((s, i) => { const idle = node.get(s).callFrame.functionName === "(idle)"; if (idle) cur = null; else { if (!cur) segs.push((cur = { t: 0, by: {} })); cur.t += p.timeDeltas[i]; const seen = new Set(); for (let k = s; k; k = parent.get(k)) { const q = name(node.get(k)); if (!seen.has(q)) { seen.add(q); cur.by[q] = (cur.by[q] ?? 0) + p.timeDeltas[i]; } } } });
    for (const s of segs.sort((a, b) => b.t - a.t).slice(0, 3)) console.log(`긴 작업 ${(s.t / 1000).toFixed(0)}ms\n${top(s.by, (a) => /\.tsx?:|^\(program|^\(garbage|commitRoot|flushPassive|renderRootSync/.test(a), 32)}`);
    console.log(`자체 시간\n${top(own, (a) => !/^\((idle|root)/.test(a), 18)}\n앱 코드 누적\n${top(total, (a) => /\.tsx?:/.test(a), 40)}`);
  }
  const mid = [...worst].sort((a, b) => a - b)[Math.floor(n / 2)];
  rows.push({ 동작: label, "멈춤(ms)": mid < 50 ? "<50" : mid, 최대: Math.max(...worst) || "<50", 목표: `≤${goal}`, 결과: mid <= goal ? "통과" : "미달" });
}

try {
  const toggle = "S.settings.set({ leftOpen: !S.settings.get().leftOpen })";
  await measure("one", "탭 1개: 왼쪽 패널 여닫기", 100, toggle, { n: 4 });
  if (only === "open") { await measure("open", "보고서.md 처음 열기", 200, `S.layout.open(S.viewFor(find(/보고서\\.md/)), "tab")`, { n: 1, wait: 1500 }); console.table(rows); await done(0); }
  const opened = [];
  for (const re of FILES) opened.push(await run(`lt.length = 0; S.layout.open(S.viewFor(find(/${re}/)), "tab"); await sleep(${only ? 500 : 900}); return Math.max(0, ...lt);`));
  if (!only) {
    const mid = [...opened].sort((a, b) => a - b)[4];
    rows.push({ 동작: "파일 새 탭으로 열기", "멈춤(ms)": mid || "<50", 최대: Math.max(...opened), 목표: "≤200", 결과: mid <= 200 ? "통과" : "미달" });
    console.log("파일별 열기(ms): " + FILES.map((f, i) => `${f.replace(/\\/g, "")} ${opened[i] || "<50"}`).join(" · "));
  }
  await measure("switch", "탭 이동", 100, `S.layout.activateTab(tab(i % 2 ? /고급 문법/ : /보고서/).id)`, { n: 6 });
  const key = `{ const v = S.activeEditor.api.getEditorView(); const h = v.state.selection.main.head; v.dispatch({ changes: { from: h, insert: "가" }, selection: { anchor: h + 1 }, userEvent: "input.type" }); }`;
  await measure("type", "문서 타이핑 후 멈춤", 50, key, { n: 5, wait: 750, before: `await go(/보고서/); const v = S.activeEditor.api.getEditorView(); v.focus(); v.dispatch({ selection: { anchor: v.state.doc.lineAt(Math.floor(v.state.doc.length * 0.6)).to }, scrollIntoView: true }); await sleep(600);` });
  await measure("caret", "커서 줄 이동", 50, `{ const v = S.activeEditor.api.getEditorView(); v.dispatch({ selection: { anchor: v.state.doc.line(20 + i * 9).from } }); }`, { n: 6, wait: 200 });
  await measure("left", "왼쪽 패널 여닫기", 100, toggle, { n: 4 });
  await measure("right", "오른쪽 패널 여닫기", 100, "S.settings.set({ rightOpen: !S.settings.get().rightOpen })", { n: 4 });
  await measure("mode", "오른쪽 패널 내용 바꾸기", 100, `J.jenniUi.set({ rightPanelMode: i % 2 ? "chat" : "comments" })`, { n: 4 });
  await measure("chat", "AI 채팅창 타이핑", 50, `document.execCommand("insertText", false, "가")`, { n: 5, wait: 150, before: `J.jenniUi.set({ rightPanelMode: "chat" }); await sleep(500); document.querySelector(".jenni-right-split [contenteditable=true], .jenni-right-split textarea").focus();` });
  await measure("outline", "아웃라인 타이핑", 50, `document.execCommand("insertText", false, "가")`, { n: 5, wait: 600, before: `await go(/파리 여행 개요/); const el = [...document.querySelectorAll(".jenni-md-main .vibe-outliner [data-node-id] [contenteditable]")].find((e) => e.offsetParent && e.textContent.length > 3); el.focus(); await sleep(500);` });
  // 큰 파일: 제목 60개·3,000줄 문서와 불릿 600개 아웃라인 (임시 볼트에만 만든다)
  if (!only || only.startsWith("big")) await run(`
    const md = Array.from({ length: 60 }, (_, s) => "## 단원 " + s + "\\n\\n" + Array.from({ length: 48 }, (_, i) => i % 6 ? "본문 " + s + "-" + i + " **굵게** [[보고서]] #태그 글이 이어집니다." : "- 목록 " + i).join("\\n")).join("\\n\\n");
    const p = await S.vault.create("큰 문서.md", md);
    const node = (id, text, children = []) => ({ id, text, children, createdAt: 1, updatedAt: 1 });
    const src = JSON.parse(S.vault.read(find(/파리 여행 개요\\.outline/)));
    const roots = Array.from({ length: 60 }, (_, a) => node("big-" + a, "큰 불릿 " + a, Array.from({ length: 9 }, (_, b) => node("big-" + a + "-" + b, "하위 불릿 " + a + "-" + b))));
    await S.vault.create("큰 아웃라인.outline", JSON.stringify({ ...src, rootNodes: roots }));
    for (const re of [/큰 문서/, /큰 아웃라인/]) { S.layout.open(S.viewFor(find(re)), "tab"); await sleep(2500); }
  `);
  await measure("bigdoc", "큰 문서(3천 줄) 타이핑", 50, key, { n: 5, wait: 1300, before: only && only !== "bigdoc" ? "" : `await go(/큰 문서/); await sleep(800); const v = S.activeEditor.api.getEditorView(); v.focus(); v.dispatch({ selection: { anchor: v.state.doc.line(1500).to }, scrollIntoView: true }); await sleep(800);` });
  const bigFocus = `await go(/큰 아웃라인/); await sleep(800); const el = [...document.querySelectorAll(".jenni-md-main .vibe-outliner [data-node-id] [contenteditable]")].find((e) => e.offsetParent && e.textContent.startsWith("하위")); el.focus(); await sleep(800);`;
  await measure("bigoutline", "큰 아웃라인(불릿 600개) 타이핑", 50, `document.execCommand("insertText", false, "가")`, { n: 5, wait: 900, before: only && only !== "bigoutline" ? "" : bigFocus });
  await measure("bigenter", "큰 아웃라인 줄 추가", 100, `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))`, { n: 4, wait: 900, before: only && only !== "bigenter" ? "" : bigFocus });
  if (!only || only.startsWith("big")) {
    // 잰 동작이 실제로 일어났는지 확인한다
    const did = await run(`const d = S.vault.read(find(/큰 문서/)), o = JSON.stringify(JSON.parse(S.vault.read(find(/큰 아웃라인/)))); return { 문서글자: (d.match(/가/g) ?? []).length, 아웃라인글자: (o.match(/"text":"[^"]*가/g) ?? []).length, 불릿: (o.match(/"text":/g) ?? []).length };`);
    console.log("실제로 바뀐 내용(기대: 문서글자 5, 아웃라인글자 1 이상, 불릿 604): " + JSON.stringify(did));
  }
  if (!only) {
    await run(`await go(/보고서/); await sleep(3000);`);
    const a = await metrics(); await sleep(4000); const b = await metrics();
    const cpu = Math.round(((b.ScriptDuration - a.ScriptDuration + b.LayoutDuration - a.LayoutDuration) / 4) * 1000);
    rows.push({ 동작: "가만히 있을 때 (초당 계산 ms)", "멈춤(ms)": cpu, 최대: cpu, 목표: "≤10", 결과: cpu <= 10 ? "통과" : "미달" });
  }
  console.table(rows);
  console.log(`DOM 요소 ${await run(`return document.querySelectorAll("*").length`)}개 · 콘솔 오류 ${errors.length}건`);
  for (const e of [...new Set(errors)].slice(0, 5)) console.log("  " + String(e).slice(0, 300));
  await done(0);
} catch (e) { console.log(String(e.stack ?? e)); await done(1); }
