const $ = id => document.getElementById(id);
let srcBytes = null, srcLabel = "", items = [];
const STORAGE_KEY = "srs_settings_v1";

try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
} catch (e) {}

function applyTheme(theme) {
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  const isDark = theme === "dark" || (!theme && window.matchMedia("(prefers-color-scheme:dark)").matches);
  $("themeBtn").textContent = isDark ? "☀ Light" : "🌙 Dark";
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      ppc: $("ppc").value,
      autoSplit: $("autoSplit").checked,
      nameFmt: $("nameFmt").value,
      cMode: $("cMode").value,
      cStep1: $("cStep1").value,
      cStep2: $("cStep2").value,
      cRev2: $("cRev2").checked,
      theme: document.documentElement.dataset.theme || ""
    }));
  } catch (e) {}
}

function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}"); } catch (e) {}
  if (s.ppc) $("ppc").value = s.ppc;
  if (typeof s.autoSplit === "boolean") $("autoSplit").checked = s.autoSplit;
  if (s.nameFmt) $("nameFmt").value = s.nameFmt;
  else if (s.prefix === false) $("nameFmt").value = "name";
  if (s.cMode) $("cMode").value = s.cMode;
  if (s.cStep1) $("cStep1").value = s.cStep1;
  if (s.cStep2) $("cStep2").value = s.cStep2;
  if (typeof s.cRev2 === "boolean") $("cRev2").checked = s.cRev2;
  applyTheme(s.theme || "");
  $("ppc").disabled = $("autoSplit").checked;
  $("cStepWrap").style.display = $("cMode").value === "interleave" ? "flex" : "none";
}

$("themeBtn").onclick = () => {
  const cur = document.documentElement.dataset.theme;
  const isDark = cur === "dark" || (!cur && window.matchMedia("(prefers-color-scheme:dark)").matches);
  applyTheme(isDark ? "light" : "dark");
  saveSettings();
};

["ppc", "autoSplit", "nameFmt", "cMode", "cStep1", "cStep2", "cRev2"].forEach(id => {
  $(id).addEventListener("change", () => {
    $("ppc").disabled = $("autoSplit").checked;
    $("cStepWrap").style.display = $("cMode").value === "interleave" ? "flex" : "none";
    saveSettings();
    if (id === "cMode" || id === "cStep1" || id === "cStep2") updateCombineUi();
  });
});

loadSettings();

function setStatus(msg, err, id = "status") { const s = $(id); s.textContent = msg; s.className = (id === "cStatus" ? "cstatus" : "") + (err ? " err" : ""); }
function setProgress(p) { $("bar").style.display = p == null ? "none" : "block"; if (p != null) $("barfill").style.width = (p * 100) + "%"; }

function isPdfFile(f) { return f && (/\.pdf$/i.test(f.name) || f.type === "application/pdf"); }

function bindDropZone(dropEl, inputEl, onFile) {
  dropEl.onclick = () => inputEl.click();
  dropEl.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inputEl.click(); } };
  dropEl.ondragover = e => { e.preventDefault(); dropEl.classList.add("over"); };
  dropEl.ondragleave = () => dropEl.classList.remove("over");
  dropEl.ondrop = e => { e.preventDefault(); dropEl.classList.remove("over"); if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]); };
  inputEl.onchange = () => { if (inputEl.files[0]) onFile(inputEl.files[0]); };
}

bindDropZone($("drop"), $("file"), load);

function loadIntoSplitter(bytes, label, statusMsg) {
  srcBytes = bytes;
  srcLabel = label;
  $("fname").textContent = label + " (" + (bytes.byteLength / 1048576).toFixed(1) + " MB)";
  $("go").disabled = false; $("previewSrc").disabled = false; $("results").hidden = true; items = []; $("cls").value = "";
  setStatus(statusMsg);
}

$("previewSrc").onclick = async () => {
  if (!srcBytes) return;
  let diag = null;
  try {
    const pdf = await pdfjsLib.getDocument({ data: srcBytes.slice() }).promise;
    const text = await pageText(await pdf.getPage(1));
    diag = { found: NAME_RE.test(text), page: 1, text };
  } catch (e) {}
  openPreview(srcLabel || "Source PDF", srcBytes, diag);
};

async function load(f) {
  if (!isPdfFile(f)) { setStatus("Please choose a PDF file.", true); return; }
  loadIntoSplitter(new Uint8Array(await f.arrayBuffer()), f.name, "Ready. Click “Split PDF”.");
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

const NAME_RE = /Name[\s\S]{0,15}?:\s*([\p{L}\s'-]+?)(?=\s+(?:ID\b|Ref\.|Grade\b)|\s*:|\n|$)/iu;

function parseStudentMeta(text, fallbackRef) {
  const m = text.match(NAME_RE);
  const r = text.match(/Ref\.\s*No\s*:\s*(\d+)/i);
  const g = text.match(/Grade\s*:\s*([A-Za-z0-9\-]+)/i);
  return {
    name: m ? clean(m[1]) : "unknown",
    ref: r ? parseInt(r[1], 10) : fallbackRef,
    found: !!m,
    grade: g ? g[1] : ""
  };
}

async function runSplit() {
  if (!srcBytes) return;
  $("go").disabled = true; items = [];
  try {
    const auto = $("autoSplit").checked;
    const per = Math.max(1, parseInt($("ppc").value, 10) || 2);
    setStatus("Reading PDF…"); setProgress(0);
    const pdf = await pdfjsLib.getDocument({ data: srcBytes.slice() }).promise;
    const lib = await PDFLib.PDFDocument.load(srcBytes.slice());
    const total = lib.getPageCount();

    let chunks = [], remainder = 0;
    if (auto) {
      const starts = [];
      const pageTexts = new Map();
      for (let i = 0; i < total; i++) {
        setStatus("Scanning page " + (i + 1) + " of " + total + "…");
        setProgress(((i + 1) / total) * 0.4);
        const text = await pageText(await pdf.getPage(i + 1));
        if (NAME_RE.test(text)) { starts.push(i); pageTexts.set(i, text); }
      }
      if (!starts.length) {
        chunks.push({ start: 0, end: total, text: await pageText(await pdf.getPage(1)) });
      } else {
        if (starts[0] > 0) chunks.push({ start: 0, end: starts[0], text: await pageText(await pdf.getPage(1)) });
        for (let k = 0; k < starts.length; k++) {
          const s = starts[k], e = k + 1 < starts.length ? starts[k + 1] : total;
          chunks.push({ start: s, end: e, text: pageTexts.get(s) });
        }
      }
    } else {
      const nChunks = Math.ceil(total / per);
      remainder = total % per;
      for (let n = 0; n < nChunks; n++) {
        const start = n * per, end = Math.min(start + per, total);
        chunks.push({ start, end, text: null });
      }
    }

    for (let n = 0; n < chunks.length; n++) {
      const { start, end } = chunks[n];
      const text = chunks[n].text != null ? chunks[n].text : await pageText(await pdf.getPage(start + 1));
      const meta = parseStudentMeta(text, n + 1);

      const out = await PDFLib.PDFDocument.create();
      const idx = []; for (let i = start; i < end; i++) idx.push(i);
      (await out.copyPages(lib, idx)).forEach(p => out.addPage(p));
      const bytes = await out.save();
      items.push({ start: start + 1, end, bytes, text, ...meta });
      const baseProg = auto ? 0.4 : 0;
      setProgress(baseProg + ((n + 1) / chunks.length) * (1 - baseProg));
      setStatus("Processing student " + (n + 1) + " of " + chunks.length + "…");
    }
    if (!$("cls").value.trim()) { const f = items.find(i => i.grade); if (f) $("cls").value = f.grade; }
    render();
    const miss = items.filter(i => !i.found).length;
    const notes = [];
    if (remainder) notes.push(total + " pages is not a multiple of " + per + " (the last student has " + remainder + " page(s))");
    if (miss) notes.push(miss + " student(s) had no name found — edit them below");
    setStatus(notes.length ? "Done, with warnings: " + notes.join("; ") + "." : "Done.", notes.length > 0);
  } catch (e) {
    console.error(e); setStatus("Error: " + (e.message || e), true);
  } finally { $("go").disabled = false; setTimeout(() => setProgress(null), 600); }
}

$("go").onclick = runSplit;

function sanitizePdfName(raw, fallback = "unknown.pdf") {
  let name = String(raw || "").replace(/[\\\/:*?"<>|]/g, "").trim() || fallback;
  if (!/\.pdf$/i.test(name)) name += ".pdf";
  return name;
}

function fileName(it) {
  const fmt = $("nameFmt").value;
  const ref = String(it.ref).padStart(2, "0");
  const grade = it.grade ? clean(it.grade) : "";
  const parts = [];
  if ((fmt === "grade_ref_name" || fmt === "grade_name") && grade) parts.push(grade);
  if (fmt === "ref_name" || fmt === "grade_ref_name") parts.push(ref);
  parts.push(it.name);
  return parts.join("_").replace(/\.pdf$/i, "") + ".pdf";
}

let previewUrl = null;
function openPreview(title, bytes, diag = null) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  $("previewTitle").textContent = title;
  const noteEl = $("previewNote"), wrapEl = $("previewTextWrap"), textEl = $("previewText");
  if (diag && !diag.found) {
    noteEl.hidden = false;
    noteEl.textContent = !diag.text.trim()
      ? "No selectable text found on page " + diag.page + " — this PDF looks like a scanned image (OCR needed for auto-naming)."
      : "Could not match “Name : …” on page " + diag.page + ". Check the extracted text below to see how the fields are formatted.";
  } else {
    noteEl.hidden = true;
    noteEl.textContent = "";
  }
  if (diag && diag.text != null) {
    wrapEl.hidden = false;
    wrapEl.open = !diag.found;
    textEl.textContent = diag.text.trim() || "(empty — no text layer found on this page)";
  } else {
    wrapEl.hidden = true;
    wrapEl.open = false;
    textEl.textContent = "";
  }
  $("previewFrame").src = previewUrl;
  $("previewDlg").showModal();
}
$("previewClose").onclick = () => $("previewDlg").close();
$("previewDlg").addEventListener("close", () => {
  $("previewFrame").src = "about:blank";
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
});

function render() {
  $("results").hidden = false;
  $("count").textContent = items.length + " files ready";
  const nameCounts = new Map();
  for (const it of items) {
    const key = sanitizePdfName(it.custom != null ? it.custom : fileName(it)).toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) || 0) + 1);
  }
  const tb = $("rows"); tb.innerHTML = "";
  items.forEach(it => {
    const tr = document.createElement("tr");
    const td1 = document.createElement("td"); td1.textContent = it.start === it.end ? it.start : it.start + "–" + it.end;
    const td2 = document.createElement("td");
    const inp = document.createElement("input"); inp.type = "text"; inp.value = it.custom != null ? it.custom : fileName(it);
    inp.oninput = () => { it.custom = inp.value; };
    td2.appendChild(inp);
    if (!it.found) {
      const w = document.createElement("div"); w.className = "warn";
      w.textContent = !it.text.trim()
        ? "Name not found on page " + it.start + " (no text layer — scanned PDF?)"
        : "Name not found on page " + it.start + " — click Preview to inspect";
      td2.appendChild(w);
    }
    if ((nameCounts.get(sanitizePdfName(inp.value).toLowerCase()) || 0) > 1) {
      const dw = document.createElement("div"); dw.className = "warn"; dw.textContent = "Duplicate file name"; td2.appendChild(dw);
    }
    const td3 = document.createElement("td");
    td3.className = "row-acts";
    const pBtn = document.createElement("button"); pBtn.className = "ghost"; pBtn.type = "button"; pBtn.textContent = "Preview";
    pBtn.onclick = () => openPreview(sanitizePdfName(it._input ? it._input.value : fileName(it)), it.bytes, { found: it.found, page: it.start, text: it.text });
    const b = document.createElement("button"); b.className = "ghost"; b.type = "button"; b.textContent = "Download";
    b.onclick = () => {
      const raw = it._input ? it._input.value : fileName(it);
      save(sanitizePdfName(raw), new Blob([it.bytes], { type: "application/pdf" }));
    };
    td3.append(pBtn, b);
    tr.append(td1, td2, td3); tb.appendChild(tr);
    it._input = inp;
  });
}
$("nameFmt").onchange = () => {
  if (!items.length) return;
  for (const it of items) {
    if (it.custom == null && it._input) it._input.value = fileName(it);
  }
};

function save(filename, blob) {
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
  const zipBtn = $("zip");
  zipBtn.disabled = true;
  try {
    const cls = ($("cls").value.trim() || "Class").replace(/[\\\/:*?"<>|]/g, "").replace(/\s+/g, "_") || "Class";
    const zip = new JSZip(), used = new Set();
    const folder = zip.folder(cls);
    for (const it of items) {
      const baseName = sanitizePdfName(it._input ? it._input.value : fileName(it));
      let candidate = baseName, n = 2;
      while (used.has(candidate.toLowerCase())) {
        candidate = baseName.replace(/\.pdf$/i, "") + "_" + n++ + ".pdf";
      }
      used.add(candidate.toLowerCase());
      folder.file(candidate, it.bytes);
    }
    setStatus("Building ZIP…");
    const blob = await zip.generateAsync({ type: "blob" });
    save(cls + ".zip", blob);
  } catch (e) {
    console.error(e);
    setStatus("Error building ZIP: " + (e.message || e), true);
  } finally {
    zipBtn.disabled = false;
  }
};

const combineBytes = [null, null];
const combineMeta = [null, null];

function renderCombineLabel(slot) {
  const m = combineMeta[slot];
  $("cName" + (slot + 1)).textContent = m ? m.name + " (" + (m.size / 1048576).toFixed(1) + " MB, " + m.pages + " pages)" : "";
}

function updateCombineUi() {
  const ready = !!(combineBytes[0] && combineBytes[1]);
  $("cGo").disabled = !ready;
  $("cSplitNow").disabled = !ready;
  $("cToSplit").disabled = !ready;
  $("cSwap").disabled = !(combineBytes[0] || combineBytes[1]);
  $("cPrev1").disabled = !combineBytes[0];
  $("cPrev2").disabled = !combineBytes[1];
  if (!ready) {
    setStatus(combineBytes[0] || combineBytes[1] ? "Choose the other PDF file." : "Choose two PDF files to combine.", false, "cStatus");
    return;
  }
  const n1 = combineMeta[0].pages, n2 = combineMeta[1].pages;
  const s1 = Math.max(1, parseInt($("cStep1").value, 10) || 1);
  const s2 = Math.max(1, parseInt($("cStep2").value, 10) || 1);
  if ($("cMode").value === "interleave" && Math.ceil(n1 / s1) !== Math.ceil(n2 / s2)) {
    setStatus("Ready — note: turn counts differ (PDF 1: " + n1 + " pages, PDF 2: " + n2 + " pages); extra pages will be appended.", false, "cStatus");
  } else {
    setStatus("Ready (" + (n1 + n2) + " total pages). Click “Combine & Download” or load into the splitter.", false, "cStatus");
  }
}

async function loadCombineFile(slot, f) {
  if (!isPdfFile(f)) { setStatus("Please choose a PDF file for PDF " + (slot + 1) + ".", true, "cStatus"); return; }
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const doc = await PDFLib.PDFDocument.load(bytes);
    combineBytes[slot] = bytes;
    combineMeta[slot] = { name: f.name, size: f.size, pages: doc.getPageCount() };
    renderCombineLabel(slot);
    updateCombineUi();
  } catch (e) {
    console.error(e);
    setStatus("Could not read PDF " + (slot + 1) + ": " + (e.message || e), true, "cStatus");
  }
}

$("cSwap").onclick = () => {
  [combineBytes[0], combineBytes[1]] = [combineBytes[1], combineBytes[0]];
  [combineMeta[0], combineMeta[1]] = [combineMeta[1], combineMeta[0]];
  renderCombineLabel(0);
  renderCombineLabel(1);
  updateCombineUi();
};

bindDropZone($("cDrop1"), $("cFile1"), f => loadCombineFile(0, f));
bindDropZone($("cDrop2"), $("cFile2"), f => loadCombineFile(1, f));

async function buildCombinedPdf(bytes1, bytes2, mode, reverse2, step1, step2) {
  const [doc1, doc2] = await Promise.all([
    PDFLib.PDFDocument.load(bytes1),
    PDFLib.PDFDocument.load(bytes2)
  ]);
  const out = await PDFLib.PDFDocument.create();
  const n1 = doc1.getPageCount(), n2 = doc2.getPageCount();
  const idx1 = Array.from({ length: n1 }, (_, i) => i);
  const idx2 = Array.from({ length: n2 }, (_, i) => (reverse2 ? n2 - 1 - i : i));
  const pages1 = idx1.length ? await out.copyPages(doc1, idx1) : [];
  const pages2 = idx2.length ? await out.copyPages(doc2, idx2) : [];

  if (mode === "interleave") {
    let i1 = 0, i2 = 0;
    while (i1 < pages1.length || i2 < pages2.length) {
      for (let k = 0; k < step1 && i1 < pages1.length; k++) out.addPage(pages1[i1++]);
      for (let k = 0; k < step2 && i2 < pages2.length; k++) out.addPage(pages2[i2++]);
    }
  } else {
    pages1.forEach(p => out.addPage(p));
    pages2.forEach(p => out.addPage(p));
  }
  return { bytes: await out.save(), n1, n2, total: out.getPageCount() };
}

async function runCombine(action) {
  if (!combineBytes[0] || !combineBytes[1]) return;
  const btns = [$("cGo"), $("cSplitNow"), $("cToSplit"), $("cSwap"), $("cPrev1"), $("cPrev2")];
  btns.forEach(b => { b.disabled = true; });
  try {
    const mode = $("cMode").value, reverse2 = $("cRev2").checked;
    const step1 = Math.max(1, parseInt($("cStep1").value, 10) || 1);
    const step2 = Math.max(1, parseInt($("cStep2").value, 10) || 1);
    setStatus("Combining PDFs…", false, "cStatus");
    const res = await buildCombinedPdf(combineBytes[0], combineBytes[1], mode, reverse2, step1, step2);
    const outName = sanitizePdfName($("cOut").value, "combined.pdf");
    const diffNote = mode === "interleave" && Math.ceil(res.n1 / step1) !== Math.ceil(res.n2 / step2)
      ? " (turn counts differed: " + res.n1 + " vs " + res.n2 + " pages; extra pages appended)"
      : "";
    if (action === "load" || action === "split") {
      if (mode === "interleave" && !$("autoSplit").checked) {
        $("ppc").value = String(step1 + step2);
        saveSettings();
      }
      loadIntoSplitter(res.bytes, outName, "Combined PDF (" + res.total + " pages) loaded. Click “Split PDF”.");
      setStatus("Combined " + res.total + " pages" + (action === "split" ? " and splitting…" : " and loaded into Splitter") + diffNote + ".", false, "cStatus");
      if (action === "split") {
        await runSplit();
        $("results").scrollIntoView({ behavior: "smooth" });
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } else {
      save(outName, new Blob([res.bytes], { type: "application/pdf" }));
      setStatus("Downloaded " + outName + " (" + res.total + " pages)" + diffNote + ".", false, "cStatus");
    }
  } catch (e) {
    console.error(e);
    setStatus("Error combining PDFs: " + (e.message || e), true, "cStatus");
  } finally {
    const ready = !!(combineBytes[0] && combineBytes[1]);
    $("cGo").disabled = !ready;
    $("cSplitNow").disabled = !ready;
    $("cToSplit").disabled = !ready;
    $("cSwap").disabled = !(combineBytes[0] || combineBytes[1]);
    $("cPrev1").disabled = !combineBytes[0];
    $("cPrev2").disabled = !combineBytes[1];
  }
}

$("cPrev1").onclick = () => { if (combineBytes[0]) openPreview(combineMeta[0].name, combineBytes[0]); };
$("cPrev2").onclick = () => { if (combineBytes[1]) openPreview(combineMeta[1].name, combineBytes[1]); };

$("cGo").onclick = () => runCombine("download");
$("cSplitNow").onclick = () => runCombine("split");
$("cToSplit").onclick = () => runCombine("load");