const $ = id => document.getElementById(id);
let srcBytes = null, items = [], downloads = null;

try { pdfjsLib.GlobalWorkerOptions.workerSrc = "pdf.worker.min.js"; } catch (e) {}
(async () => { try { downloads = await claude.use("downloads"); } catch (e) { downloads = null; } })();

function setStatus(msg, err) { const s = $("status"); s.textContent = msg; s.className = err ? "err" : ""; }
function setProgress(p) { $("bar").style.display = p == null ? "none" : "block"; if (p != null) $("barfill").style.width = (p * 100) + "%"; }

const drop = $("drop"), fileIn = $("file");
drop.onclick = () => fileIn.click();
drop.onkeydown = e => { if (e.key === "Enter" || e.key === " ") fileIn.click(); };
drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); };
fileIn.onchange = () => { if (fileIn.files[0]) load(fileIn.files[0]); };

async function load(f) {
  if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") { setStatus("Please choose a PDF file.", true); return; }
  srcBytes = new Uint8Array(await f.arrayBuffer());
  $("fname").textContent = f.name + " (" + (f.size / 1048576).toFixed(1) + " MB)";
  $("go").disabled = false; $("results").hidden = true; items = []; $("cls").value = "";
  setStatus("Ready. Click “Split PDF”.");
}

async function pageText(page) {
  const tc = await page.getTextContent();
  const rows = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const y = it.transform[5], x = it.transform[4];
    let r = rows.find(r => Math.abs(r.y - y) < 3);
    if (!r) { r = { y, parts: [] }; rows.push(r); }
    r.parts.push({ x, s: it.str });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map(r => r.parts.sort((a, b) => a.x - b.x).map(p => p.s).join(" ").replace(/\s+/g, " ")).join("\n");
}

function clean(s) { return s.replace(/[\\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim().replace(/ /g, "_"); }

$("go").onclick = async () => {
  if (!srcBytes) return;
  $("go").disabled = true; items = [];
  try {
    const per = Math.max(1, parseInt($("ppc").value) || 2);
    setStatus("Reading PDF…"); setProgress(0);
    const pdf = await pdfjsLib.getDocument({ data: srcBytes.slice() }).promise;
    const lib = await PDFLib.PDFDocument.load(srcBytes.slice());
    const total = lib.getPageCount();
    const nChunks = Math.ceil(total / per);
    if (total % per) setStatus("Warning: " + total + " pages is not a multiple of " + per + ". The last student has fewer pages.", true);

    for (let n = 0; n < nChunks; n++) {
      const start = n * per, end = Math.min(start + per, total);
      const text = await pageText(await pdf.getPage(start + 1));
      const m = text.match(/Name[\s\S]{0,15}?:\s*([A-Z\s'-]+?)(?=\s*(?:ID|:|\n|$))/i);
      const r = text.match(/Ref\.\s*No\s*:\s*(\d+)/);
      const name = m ? clean(m[1]) : "unknown";
      const ref = r ? parseInt(r[1]) : n + 1;
      const g = text.match(/Grade\s*:\s*([A-Za-z0-9\-]+)/);

      const out = await PDFLib.PDFDocument.create();
      const idx = []; for (let i = start; i < end; i++) idx.push(i);
      (await out.copyPages(lib, idx)).forEach(p => out.addPage(p));
      const bytes = await out.save();
      items.push({ start: start + 1, end, ref, name, bytes, found: !!m, grade: g ? g[1] : "" });
      setProgress((n + 1) / nChunks);
      setStatus("Processing student " + (n + 1) + " of " + nChunks + "…");
    }
    if (!$("cls").value.trim()) { const f = items.find(i => i.grade); if (f) $("cls").value = f.grade; }
    render();
    const miss = items.filter(i => !i.found).length;
    setStatus(miss ? "Done, but " + miss + " student(s) had no name found. Edit them below." : "Done.", !!miss);
  } catch (e) {
    console.error(e); setStatus("Error: " + (e.message || e), true);
  } finally { $("go").disabled = false; setTimeout(() => setProgress(null), 600); }
};

function fileName(it) {
  const base = $("prefix").checked ? String(it.ref).padStart(2, "0") + "_" + it.name : it.name;
  return base.replace(/\.pdf$/i, "") + ".pdf";
}

function render() {
  $("results").hidden = false;
  $("count").textContent = items.length + " files ready";
  const tb = $("rows"); tb.innerHTML = "";
  items.forEach((it, i) => {
    const tr = document.createElement("tr");
    const td1 = document.createElement("td"); td1.textContent = it.start === it.end ? it.start : it.start + "–" + it.end;
    const td2 = document.createElement("td");
    const inp = document.createElement("input"); inp.type = "text"; inp.value = fileName(it);
    inp.oninput = () => { it.custom = inp.value; };
    td2.appendChild(inp);
    if (!it.found) { const w = document.createElement("div"); w.className = "warn"; w.textContent = "Name not found on page " + it.start; td2.appendChild(w); }
    const td3 = document.createElement("td");
    const b = document.createElement("button"); b.className = "ghost"; b.textContent = "Download";
    b.onclick = () => save(it.custom || inp.value, new Blob([it.bytes], { type: "application/pdf" }));
    td3.appendChild(b);
    tr.append(td1, td2, td3); tb.appendChild(tr);
    it._input = inp;
  });
}
$("prefix").onchange = () => { if (items.length) { items.forEach(i => delete i.custom); render(); } };

async function save(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus("Downloaded " + filename + ".");
}

$("zip").onclick = async () => {
  if (!items.length) return;
  const cls = ($("cls").value.trim() || "Class").replace(/[\\\/:*?"<>|]/g, "").replace(/\s+/g, "_");
  const zip = new JSZip(), used = {};
  const folder = zip.folder(cls);
  for (const it of items) {
    let name = (it._input ? it._input.value : fileName(it)).replace(/[\\\/:*?"<>|]/g, "").trim() || "unknown.pdf";
    if (!/\.pdf$/i.test(name)) name += ".pdf";
    const key = name.toLowerCase();
    used[key] = (used[key] || 0) + 1;
    if (used[key] > 1) name = name.replace(/\.pdf$/i, "") + "_" + used[key] + ".pdf";
    folder.file(name, it.bytes);
  }
  setStatus("Building ZIP…");
  const blob = await zip.generateAsync({ type: "blob" });
  await save(cls + ".zip", blob);
};