const FORMAT_OPTIONS = {
  image: [
    { value: "pdf", label: "PDF Document (.pdf)" },
    { value: "docx", label: "Word Document (.docx)" },
    { value: "webp", label: "WebP Image (.webp)" },
    { value: "jpg", label: "JPG Image (.jpg)" },
    { value: "png", label: "PNG Image (.png)" },
  ],
  pdf: [
    { value: "docx-text", label: "Word (.docx) — Editable Text" },
    { value: "docx-visual", label: "Word (.docx) — Exact Layout (Pages as Images)" },
    { value: "txt", label: "Plain Text (.txt)" },
    { value: "jpg", label: "JPG Images (.jpg / .zip)" },
    { value: "png", label: "PNG Images (.png / .zip)" },
    { value: "webp", label: "WebP Images (.webp / .zip)" },
    { value: "pdf-compress", label: "Compressed PDF (.pdf — rasterized)" },
  ],
  docx: [
    { value: "pdf", label: "PDF Document (.pdf)" },
    { value: "txt", label: "Plain Text (.txt)" },
    { value: "html", label: "Web Page (.html)" },
    { value: "jpg", label: "JPG Snapshot (.jpg / .zip)" },
    { value: "png", label: "PNG Snapshot (.png / .zip)" },
  ],
  text: [
    { value: "pdf", label: "PDF Document (.pdf)" },
    { value: "docx", label: "Word Document (.docx)" },
    { value: "html", label: "Web Page (.html)" },
    { value: "txt", label: "Plain Text (.txt)" },
    { value: "csv", label: "CSV Table (.csv — from JSON)" },
    { value: "json", label: "JSON Data (.json — from CSV)" },
  ],
};

function initApp() {
  const uploadBox = document.getElementById("uploadBox");
  const picker = document.getElementById("picker");
  const modeBar = document.getElementById("modeBar");
  const modeLabel = document.getElementById("modeLabel");
  const modeHint = document.getElementById("modeHint");
  const formatSelect = document.getElementById("formatSelect");
  const resizeSelect = document.getElementById("resizeSelect");
  const qualityRange = document.getElementById("qualityRange");
  const qualityLabel = document.getElementById("qualityLabel");
  const qualityNote = document.getElementById("qualityNote");
  const customName = document.getElementById("customName");
  const pdfSettings = document.getElementById("pdfSettings");
  const pdfPage = document.getElementById("pdfPage");
  const pdfOrient = document.getElementById("pdfOrient");
  const pdfMargin = document.getElementById("pdfMargin");
  const summaryBanner = document.getElementById("summaryBanner");
  const galleryCount = document.getElementById("galleryCount");
  const galleryGrid = document.getElementById("galleryGrid");
  const toastMsg = document.getElementById("toastMsg");
  const resetAllBtn = document.getElementById("resetAllBtn");
  const actionBtn = document.getElementById("actionBtn");
  const renderStage = document.getElementById("renderStage");

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }

  let items = [];
  let activeCategory = null;
  let calcSeq = 0;
  let debounceTimer = null;

  /* Utility helpers */
  function humanSize(bytes) {
    if (!bytes || bytes <= 0) return "0 KB";
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function getExt(name) {
    const idx = name.lastIndexOf(".");
    return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
  }

  function stripExt(name) {
    const idx = name.lastIndexOf(".");
    return idx > 0 ? name.slice(0, idx) : name;
  }

  function detectCategory(file) {
    const ext = getExt(file.name);
    const mime = file.type || "";
    if (mime.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "jfif", "gif", "bmp"].includes(ext)) {
      return "image";
    }
    if (mime === "application/pdf" || ext === "pdf") {
      return "pdf";
    }
    if (ext === "docx") {
      return "docx";
    }
    if (["txt", "md", "csv", "json", "html", "htm"].includes(ext) || mime.startsWith("text/")) {
      return "text";
    }
    return null;
  }

  function safeBaseName() {
    const cleaned = customName.value
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/\s+/g, "-");
    return cleaned || "converted-file";
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeHtml(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("script, iframe, object, embed, link[rel='import']").forEach((n) => n.remove());
    doc.querySelectorAll("*").forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const attrName = attr.name.toLowerCase();
        if (attrName.startsWith("on")) {
          el.removeAttribute(attr.name);
        } else if ((attrName === "href" || attrName === "src") && /^\s*javascript:/i.test(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    });
    return doc.body.innerHTML;
  }

  function formatInlineMd(s) {
    return s
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.+?)\*/g, "<em>$1</em>")
      .replace(/`(.+?)`/g, "<code>$1</code>");
  }

  function simpleMarkdownToHtml(md) {
    return md
      .split(/\r?\n/)
      .map((line) => {
        const safe = escapeHtml(line);
        if (safe.startsWith("### ")) return `<h3>${safe.slice(4)}</h3>`;
        if (safe.startsWith("## ")) return `<h2>${safe.slice(3)}</h2>`;
        if (safe.startsWith("# ")) return `<h1>${safe.slice(2)}</h1>`;
        if (/^[-*] /.test(safe)) return `<p>• ${formatInlineMd(safe.slice(2))}</p>`;
        if (!safe.trim()) return "<p>&nbsp;</p>";
        return `<p>${formatInlineMd(safe)}</p>`;
      })
      .join("\n");
  }

  function dataUrlSize(url) {
    const parts = url.split(",");
    const b64 = parts[1] || "";
    const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
    return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
  }

  function dataUrlToBytes(url) {
    const raw = atob(url.split(",")[1]);
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  }

  function dataUrlToBlob(url) {
    const match = url.split(",")[0].match(/:(.*?);/);
    const mime = match ? match[1] : "application/octet-stream";
    return new Blob([dataUrlToBytes(url)], { type: mime });
  }

  function triggerDownload(blob, filename) {
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
  }

  function setToast(text, kind = "info") {
    toastMsg.textContent = text;
    toastMsg.className = `toast ${kind}`;
  }

  function clearToast() {
    toastMsg.className = "toast hidden";
    toastMsg.textContent = "";
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error("File read kora jayni."));
      r.readAsDataURL(file);
    });
  }

  function readImageEl(src) {
    return new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image load hoyni."));
      el.src = src;
    });
  }

  async function compressImageUrl(srcUrl, mime, quality, maxWidth) {
    const img = await readImageEl(srcUrl);
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;

    if (maxWidth > 0 && w > maxWidth) {
      const factor = maxWidth / w;
      w = Math.max(1, Math.round(w * factor));
      h = Math.max(1, Math.round(h * factor));
    }

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    if (mime === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);
    const outUrl =
      mime === "image/png" ? canvas.toDataURL("image/png") : canvas.toDataURL(mime, quality);
    return { dataUrl: outUrl, width: w, height: h, bytes: dataUrlSize(outUrl) };
  }

  /* CSV and JSON helpers */
  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;

    const pushRow = () => {
      row.push(cell);
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
      cell = "";
    };

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(cell);
          cell = "";
        } else if (ch === "\n") {
          pushRow();
        } else if (ch === "\r") {
          if (next === "\n") i++;
          pushRow();
        } else {
          cell += ch;
        }
      }
    }
    pushRow();
    return rows;
  }

  function csvToJson(text) {
    const rows = parseCsv(text);
    if (rows.length < 2) return JSON.stringify(rows, null, 2);
    const headers = rows[0].map((h, i) => h.trim() || `col_${i + 1}`);
    const data = rows.slice(1).map((r) => {
      const obj = {};
      headers.forEach((h, i) => {
        obj[h] = r[i] !== undefined ? r[i] : "";
      });
      return obj;
    });
    return JSON.stringify(data, null, 2);
  }

  function jsonToCsv(text) {
    const parsed = JSON.parse(text);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    if (arr.length === 0) return "";
    const keys = Array.from(
      new Set(
        arr.flatMap((item) => (item && typeof item === "object" ? Object.keys(item) : ["value"]))
      )
    );
    const escapeCell = (v) => {
      let s = "";
      if (v === null || v === undefined) {
        s = "";
      } else if (typeof v === "object") {
        s = JSON.stringify(v);
      } else {
        s = String(v);
      }
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [keys.map(escapeCell).join(",")];
    arr.forEach((item) => {
      if (item && typeof item === "object") {
        lines.push(keys.map((k) => escapeCell(item[k])).join(","));
      } else {
        lines.push(escapeCell(item));
      }
    });
    return lines.join("\n");
  }

  function csvToHtmlTable(text) {
    const rows = parseCsv(text);
    if (rows.length === 0) return "<p>(Empty CSV)</p>";
    const head = rows[0].map((c) => `<th>${escapeHtml(c)}</th>`).join("");
    const body = rows
      .slice(1)
      .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`)
      .join("");
    return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  }

  /* PDF rendering helpers */
  async function loadPdfDoc(file) {
    if (!window.pdfjsLib) {
      throw new Error("pdf.js load hoyni. Internet connection check koro.");
    }
    const buf = await file.arrayBuffer();
    const copy = new Uint8Array(buf.slice(0));
    try {
      return await window.pdfjsLib.getDocument({ data: copy }).promise;
    } catch (err) {
      throw new Error("PDF open korte problem hoyeche (VS Code Live Server diye run koro). " + err.message);
    }
  }

  async function renderPdfPageCanvas(page, maxWidth, defaultScale = 1.6) {
    const baseVp = page.getViewport({ scale: 1 });
    const scale = maxWidth > 0 ? Math.min(2.2, maxWidth / baseVp.width) : defaultScale;
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return canvas;
  }

  async function extractPdfPageLines(page) {
    const content = await page.getTextContent();
    const linesMap = new Map();
    for (const item of content.items) {
      if (!item.str) continue;
      const y = Math.round(item.transform[5] / 5) * 5;
      if (!linesMap.has(y)) linesMap.set(y, []);
      linesMap.get(y).push({ x: item.transform[4], text: item.str });
    }
    return Array.from(linesMap.keys())
      .sort((a, b) => b - a)
      .map((y) =>
        linesMap
          .get(y)
          .sort((a, b) => a.x - b.x)
          .map((t) => t.text)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim()
      )
      .filter(Boolean);
  }

  /* HTML to PDF and Image snapshots */
  async function htmlToPdfBlob(html, pageSize, orientation, marginMm, quality) {
    if (!window.jspdf || !window.jspdf.jsPDF || !window.html2canvas) {
      throw new Error("PDF/Canvas library load hoyni. Internet check koro.");
    }

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation, unit: "mm", format: pageSize });
    const pw = pdf.internal.pageSize.getWidth();
    const ph = pdf.internal.pageSize.getHeight();
    const usableW = Math.max(40, pw - marginMm * 2);
    const usableH = Math.max(40, ph - marginMm * 2);

    const stagePxW = orientation === "landscape" ? 1050 : 794;
    renderStage.style.width = `${stagePxW}px`;
    renderStage.innerHTML = html;
    await new Promise((r) => setTimeout(r, 80));

    const fullCanvas = await window.html2canvas(renderStage, {
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true,
      logging: false,
    });

    const slicePxH = Math.max(100, Math.floor(fullCanvas.width * (usableH / usableW)));
    let y = 0;
    let pageIdx = 0;

    while (y < fullCanvas.height) {
      if (pageIdx > 0) pdf.addPage(pageSize, orientation);
      const currH = Math.min(slicePxH, fullCanvas.height - y);

      const slice = document.createElement("canvas");
      slice.width = fullCanvas.width;
      slice.height = currH;
      const ctx = slice.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(fullCanvas, 0, y, fullCanvas.width, currH, 0, 0, fullCanvas.width, currH);

      const imgData = slice.toDataURL("image/jpeg", quality);
      const drawH = (currH / fullCanvas.width) * usableW;
      pdf.addImage(imgData, "JPEG", marginMm, marginMm, usableW, drawH, undefined, "FAST");

      y += slicePxH;
      pageIdx++;
    }

    renderStage.innerHTML = "";
    return pdf.output("blob");
  }

  async function htmlToSnapshotBlobs(html, mime, quality, maxWidth) {
    if (!window.html2canvas) {
      throw new Error("html2canvas load hoyni.");
    }
    renderStage.style.width = "794px";
    renderStage.innerHTML = html;
    await new Promise((r) => setTimeout(r, 80));

    const fullCanvas = await window.html2canvas(renderStage, {
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true,
      logging: false,
    });
    renderStage.innerHTML = "";

    const sliceH = Math.floor(fullCanvas.width * 1.414);
    const blobs = [];
    for (let y = 0; y < fullCanvas.height; y += sliceH) {
      const ch = Math.min(sliceH, fullCanvas.height - y);
      const c = document.createElement("canvas");
      const targetW = maxWidth > 0 && fullCanvas.width > maxWidth ? maxWidth : fullCanvas.width;
      const scale = targetW / fullCanvas.width;
      c.width = Math.round(targetW);
      c.height = Math.round(ch * scale);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(fullCanvas, 0, y, fullCanvas.width, ch, 0, 0, c.width, c.height);

      const url = mime === "image/png" ? c.toDataURL("image/png") : c.toDataURL(mime, quality);
      blobs.push(dataUrlToBlob(url));
    }
    return blobs;
  }

  async function textToDocxBlob(text) {
    if (!window.docx || !window.docx.Document) {
      throw new Error("DOCX library load hoyni.");
    }
    const { Document, Packer, Paragraph, TextRun } = window.docx;
    const paragraphs = text.split(/\r?\n/).map(
      (line) =>
        new Paragraph({
          children: [new TextRun({ text: line })],
        })
    );
    const doc = new Document({ sections: [{ children: paragraphs }] });
    return Packer.toBlob(doc);
  }

  function wrapStandaloneHtml(title, bodyHtml) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: system-ui, "Segoe UI", sans-serif; max-width: 820px; margin: 40px auto; padding: 0 20px; line-height: 1.6; color: #111827; }
    table { border-collapse: collapse; width: 100%; margin: 16px 0; }
    th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: left; }
    pre { background: #f1f5f9; padding: 14px; border-radius: 8px; overflow-x: auto; }
  </style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
  }

  /* UI Sync */
  function populateFormats(category) {
    formatSelect.innerHTML = "";
    const options = category ? FORMAT_OPTIONS[category] : null;
    if (!options) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Upload a file first...";
      formatSelect.appendChild(opt);
      formatSelect.disabled = true;
      return;
    }

    options.forEach((optInfo) => {
      if (category === "text" && items.length === 1) {
        const ext = items[0].ext;
        if (optInfo.value === "csv" && ext !== "json") return;
        if (optInfo.value === "json" && ext !== "csv") return;
      }
      const opt = document.createElement("option");
      opt.value = optInfo.value;
      opt.textContent = optInfo.label;
      formatSelect.appendChild(opt);
    });
    formatSelect.disabled = false;
  }

  function syncUI() {
    const count = items.length;
    const fmt = formatSelect.value;

    modeBar.classList.toggle("hidden", !activeCategory || count === 0);
    if (activeCategory) {
      const labels = {
        image: "Images (JPG / PNG / WebP)",
        pdf: "PDF Document",
        docx: "Word Document (.docx)",
        text: "Text / Data File",
      };
      const hints = {
        image: "Drag order with ← / → & compress size",
        pdf: "Export to Word (Text / Visual), Images, TXT or Compressed PDF",
        docx: "Export to PDF, TXT, HTML or Image snapshots",
        text: "Export to PDF, Word (.docx), HTML, TXT, CSV ↔ JSON",
      };
      modeLabel.textContent = labels[activeCategory];
      modeHint.textContent = hints[activeCategory];
    }

    const showPdfOpts = ["pdf", "pdf-compress"].includes(fmt);
    pdfSettings.classList.toggle("hidden", !showPdfOpts);

    const disableQuality = ["png", "txt", "html", "csv", "json", "docx-text"].includes(fmt);
    qualityRange.disabled = disableQuality;
    qualityLabel.textContent = `${qualityRange.value}%`;
    qualityNote.textContent = disableQuality
      ? "PNG lossless format / text file — quality slider proyojon nei. Image size komate JPG/WebP select koro ba Resize use koro."
      : "Quality komale file size kombe (Images, Compressed PDF, Visual Word, PDF export).";

    const isMultiDoc = count > 1 || activeCategory === "pdf" || activeCategory === "docx";
    const isMultiWebp = count > 1 || activeCategory === "pdf";

    const btnLabels = {
      pdf: "Download PDF",
      "pdf-compress": "Download Compressed PDF",
      docx: "Download DOCX",
      "docx-text": "Download Word (.docx)",
      "docx-visual": "Download Word (.docx)",
      txt: "Download TXT",
      html: "Download HTML",
      csv: "Download CSV",
      json: "Download JSON",
      jpg: isMultiDoc ? "Download JPG / ZIP" : "Download JPG",
      png: isMultiDoc ? "Download PNG / ZIP" : "Download PNG",
      webp: isMultiWebp ? "Download WebP / ZIP" : "Download WebP",
    };

    actionBtn.textContent = btnLabels[fmt] || "Convert & Download";
    actionBtn.disabled = count === 0 || !fmt;
    resetAllBtn.disabled = count === 0;
    galleryCount.textContent = `${count} ${count === 1 ? "file" : "files"} selected`;
  }

  function renderGallery() {
    galleryGrid.innerHTML = "";
    if (items.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-msg";
      empty.textContent = "No files uploaded yet.";
      galleryGrid.appendChild(empty);
      return;
    }

    items.forEach((entry, idx) => {
      const card = document.createElement("div");
      card.className = "thumb-card";

      if (entry.previewUrl) {
        const img = document.createElement("img");
        img.src = entry.previewUrl;
        img.alt = entry.name;
        card.appendChild(img);
      } else {
        const box = document.createElement("div");
        box.className = "doc-preview";
        const extBadge = document.createElement("span");
        extBadge.className = "doc-ext";
        extBadge.textContent = entry.ext || entry.category;
        const snippet = document.createElement("div");
        snippet.className = "doc-snippet";
        snippet.textContent = entry.snippet || "Ready to convert...";
        box.appendChild(extBadge);
        box.appendChild(snippet);
        card.appendChild(box);
      }

      const idxBadge = document.createElement("span");
      idxBadge.className = "index-pill";
      idxBadge.textContent = `#${idx + 1}`;

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "del-btn";
      delBtn.textContent = "×";
      delBtn.title = "Remove";
      delBtn.onclick = () => {
        items = items.filter((item) => item.id !== entry.id);
        if (items.length === 0) {
          activeCategory = null;
          populateFormats(null);
          summaryBanner.classList.add("hidden");
        } else {
          populateFormats(activeCategory);
        }
        syncUI();
        renderGallery();
        if (activeCategory === "image") scheduleEstimate();
      };

      const meta = document.createElement("div");
      meta.className = "thumb-meta";
      const nameEl = document.createElement("div");
      nameEl.className = "thumb-name";
      nameEl.textContent = entry.name;
      nameEl.title = entry.name;

      const sizeEl = document.createElement("div");
      sizeEl.className = "thumb-size";
      sizeEl.dataset.sizeId = entry.id;
      if (entry.category === "image" && entry.estBytes != null) {
        sizeEl.textContent = `${humanSize(entry.origBytes)} → ${humanSize(entry.estBytes)}`;
      } else if (entry.info) {
        sizeEl.textContent = `${humanSize(entry.origBytes)} • ${entry.info}`;
      } else {
        sizeEl.textContent = humanSize(entry.origBytes);
      }
      meta.appendChild(nameEl);
      meta.appendChild(sizeEl);

      card.appendChild(idxBadge);
      card.appendChild(delBtn);
      card.appendChild(meta);

      if (items.length > 1) {
        const btns = document.createElement("div");
        btns.className = "thumb-btns";
        const leftBtn = document.createElement("button");
        leftBtn.type = "button";
        leftBtn.className = "order-btn";
        leftBtn.textContent = "←";
        leftBtn.disabled = idx === 0;
        leftBtn.onclick = () => {
          [items[idx], items[idx - 1]] = [items[idx - 1], items[idx]];
          renderGallery();
        };
        const rightBtn = document.createElement("button");
        rightBtn.type = "button";
        rightBtn.className = "order-btn";
        rightBtn.textContent = "→";
        rightBtn.disabled = idx === items.length - 1;
        rightBtn.onclick = () => {
          [items[idx], items[idx + 1]] = [items[idx + 1], items[idx]];
          renderGallery();
        };
        btns.appendChild(leftBtn);
        btns.appendChild(rightBtn);
        card.appendChild(btns);
      }

      galleryGrid.appendChild(card);
    });
  }

  function updateCardSizesInPlace() {
    items.forEach((entry) => {
      const el = galleryGrid.querySelector(`[data-size-id="${entry.id}"]`);
      if (el && entry.category === "image" && entry.estBytes != null) {
        el.textContent = `${humanSize(entry.origBytes)} → ${humanSize(entry.estBytes)}`;
      }
    });
  }

  async function recalculateImageEstimates() {
    const token = ++calcSeq;
    if (activeCategory !== "image" || items.length === 0) {
      summaryBanner.classList.add("hidden");
      return;
    }

    const fmt = formatSelect.value;
    const mime = fmt === "webp" ? "image/webp" : fmt === "png" ? "image/png" : "image/jpeg";
    const quality = Number(qualityRange.value) / 100;
    const maxW = Number(resizeSelect.value);

    let origSum = 0;
    let estSum = 0;
    for (const entry of items) {
      if (!entry.previewUrl) continue;
      origSum += entry.origBytes;
      try {
        const res = await compressImageUrl(entry.previewUrl, mime, quality, maxW);
        if (token !== calcSeq) return;
        entry.estBytes = res.bytes;
        estSum += res.bytes;
      } catch {
        if (token !== calcSeq) return;
        entry.estBytes = entry.origBytes;
        estSum += entry.origBytes;
      }
    }

    if (token !== calcSeq) return;
    const diff = origSum - estSum;
    const pct = origSum > 0 ? Math.round((diff / origSum) * 100) : 0;
    const note = diff > 0 ? `Saved ${pct}%` : diff < 0 ? `${Math.abs(pct)}% bigger` : "Same size";
    summaryBanner.textContent = `Original: ${humanSize(origSum)} → Estimated: ${humanSize(estSum)} (${note})`;
    summaryBanner.classList.remove("hidden");
    updateCardSizesInPlace();
  }

  function scheduleEstimate() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(recalculateImageEstimates, 150);
  }

  async function buildPreview(entry) {
    try {
      if (entry.category === "image") {
        entry.previewUrl = await readFileAsDataUrl(entry.file);
      } else if (entry.category === "pdf") {
        const doc = await loadPdfDoc(entry.file);
        entry.info = `${doc.numPages} ${doc.numPages === 1 ? "page" : "pages"}`;
        const page = await doc.getPage(1);
        const canvas = await renderPdfPageCanvas(page, 360, 1);
        entry.previewUrl = canvas.toDataURL("image/jpeg", 0.7);
      } else if (entry.category === "docx") {
        if (window.mammoth) {
          const buf = await entry.file.arrayBuffer();
          const res = await window.mammoth.extractRawText({ arrayBuffer: buf });
          const clean = (res.value || "").replace(/\s+/g, " ").trim();
          entry.snippet = clean ? clean.slice(0, 180) : "Word document loaded.";
          const words = clean ? clean.split(" ").length : 0;
          entry.info = `${words} words`;
        } else {
          entry.snippet = "Word document ready to convert.";
        }
      } else if (entry.category === "text") {
        const txt = await entry.file.text();
        entry.snippet = txt ? txt.slice(0, 180) : "(Empty file)";
        entry.info = `${txt.length} chars`;
      }
    } catch (err) {
      entry.snippet = `Preview error: ${err.message}`;
    }
  }

  async function ingestFiles(fileList) {
    clearToast();
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const firstValid = files.find((f) => detectCategory(f) !== null);
    if (!firstValid) {
      const extUpper = getExt(files[0].name).toUpperCase() || "This";
      setToast(
        `${extUpper} file browser-e directly convert hoy na (e.g. old .doc, .pptx, video/audio-r jonno backend server lagbe). Supported: JPG, PNG, WebP, GIF, BMP, PDF, DOCX, TXT, MD, CSV, JSON, HTML.`,
        "err"
      );
      return;
    }

    const incomingCat = detectCategory(firstValid);
    if (activeCategory && activeCategory !== incomingCat) {
      items = [];
      summaryBanner.classList.add("hidden");
      setToast(`Mode switched to ${incomingCat.toUpperCase()}.`, "info");
    }
    activeCategory = incomingCat;

    const matching = files.filter((f) => detectCategory(f) === incomingCat);
    const prevSelected = formatSelect.value;

    const newEntries = matching.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file,
      name: file.name,
      ext: getExt(file.name),
      category: incomingCat,
      origBytes: file.size,
      previewUrl: null,
      snippet: "Loading preview...",
      info: "",
      estBytes: null,
    }));

    if (items.length === 0) {
      customName.value = stripExt(newEntries[0].name) || "converted-file";
    }

    items.push(...newEntries);
    populateFormats(activeCategory);
    if (Array.from(formatSelect.options).some((o) => o.value === prevSelected)) {
      formatSelect.value = prevSelected;
    }
    syncUI();
    renderGallery();

    for (const entry of newEntries) {
      await buildPreview(entry);
    }
    renderGallery();
    if (activeCategory === "image") scheduleEstimate();
  }

  /* Event listeners */
  uploadBox.addEventListener("click", (e) => {
    if (e.target === picker || e.target.closest("label[for='picker']")) return;
    picker.click();
  });

  picker.addEventListener("change", (e) => {
    ingestFiles(e.target.files);
    picker.value = "";
  });

  uploadBox.addEventListener("dragover", (e) => {
    e.preventDefault();
    uploadBox.classList.add("is-drag");
  });

  uploadBox.addEventListener("dragleave", (e) => {
    if (!uploadBox.contains(e.relatedTarget)) uploadBox.classList.remove("is-drag");
  });

  uploadBox.addEventListener("drop", (e) => {
    e.preventDefault();
    uploadBox.classList.remove("is-drag");
    ingestFiles(e.dataTransfer.files);
  });

  formatSelect.addEventListener("change", () => {
    syncUI();
    if (activeCategory === "image") scheduleEstimate();
  });

  resizeSelect.addEventListener("change", () => {
    if (activeCategory === "image") scheduleEstimate();
  });

  qualityRange.addEventListener("input", () => {
    qualityLabel.textContent = `${qualityRange.value}%`;
    if (activeCategory === "image") scheduleEstimate();
  });

  resetAllBtn.addEventListener("click", () => {
    items = [];
    activeCategory = null;
    populateFormats(null);
    summaryBanner.classList.add("hidden");
    clearToast();
    syncUI();
    renderGallery();
  });

  /* Main conversion logic */
  actionBtn.addEventListener("click", async () => {
    if (items.length === 0 || !activeCategory) return;

    const fmt = formatSelect.value;
    const quality = Number(qualityRange.value) / 100;
    const maxW = Number(resizeSelect.value);
    const base = safeBaseName();
    const pageSize = pdfPage.value;
    const orientation = pdfOrient.value;
    const margin = Number(pdfMargin.value);

    actionBtn.disabled = true;
    resetAllBtn.disabled = true;
    actionBtn.textContent = "Converting...";
    setToast("Processing your file(s), please wait...", "info");

    try {
      /* 1. IMAGES */
      if (activeCategory === "image") {
        if (fmt === "pdf") {
          if (!window.jspdf || !window.jspdf.jsPDF) {
            throw new Error("jsPDF load hoyni. Internet check koro.");
          }
          const { jsPDF } = window.jspdf;
          const doc = new jsPDF({ orientation, unit: "mm", format: pageSize });
          const pw = doc.internal.pageSize.getWidth();
          const ph = doc.internal.pageSize.getHeight();
          for (let i = 0; i < items.length; i++) {
            if (i > 0) doc.addPage(pageSize, orientation);
            const out = await compressImageUrl(items[i].previewUrl, "image/jpeg", quality, maxW);
            const ratio = Math.min((pw - margin * 2) / out.width, (ph - margin * 2) / out.height);
            doc.addImage(
              out.dataUrl,
              "JPEG",
              (pw - out.width * ratio) / 2,
              (ph - out.height * ratio) / 2,
              out.width * ratio,
              out.height * ratio,
              undefined,
              "FAST"
            );
          }
          const blob = doc.output("blob");
          triggerDownload(blob, `${base}.pdf`);
          setToast(`Saved ${base}.pdf (${humanSize(blob.size)})`, "ok");
        } else if (fmt === "docx") {
          if (!window.docx || !window.docx.Document) {
            throw new Error("DOCX library load hoyni. Internet check koro.");
          }
          const { Document, Packer, Paragraph, ImageRun, AlignmentType } = window.docx;
          const blocks = [];
          for (let i = 0; i < items.length; i++) {
            const out = await compressImageUrl(items[i].previewUrl, "image/jpeg", quality, maxW);
            const scale = Math.min(560 / out.width, 740 / out.height, 1);
            blocks.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                pageBreakBefore: i > 0,
                children: [
                  new ImageRun({
                    data: dataUrlToBytes(out.dataUrl),
                    transformation: {
                      width: Math.max(1, Math.round(out.width * scale)),
                      height: Math.max(1, Math.round(out.height * scale)),
                    },
                  }),
                ],
              })
            );
          }
          const blob = await Packer.toBlob(new Document({ sections: [{ children: blocks }] }));
          triggerDownload(blob, `${base}.docx`);
          setToast(`Saved ${base}.docx (${humanSize(blob.size)})`, "ok");
        } else {
          const mime = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[fmt];
          if (items.length === 1) {
            const out = await compressImageUrl(items[0].previewUrl, mime, quality, maxW);
            const blob = dataUrlToBlob(out.dataUrl);
            triggerDownload(blob, `${base}.${fmt}`);
            setToast(`Saved ${base}.${fmt} (${humanSize(blob.size)})`, "ok");
          } else {
            if (!window.JSZip) throw new Error("JSZip load hoyni. Internet check koro.");
            const zip = new window.JSZip();
            for (let i = 0; i < items.length; i++) {
              const out = await compressImageUrl(items[i].previewUrl, mime, quality, maxW);
              zip.file(`${base}-${i + 1}.${fmt}`, dataUrlToBytes(out.dataUrl));
            }
            const blob = await zip.generateAsync({ type: "blob" });
            triggerDownload(blob, `${base}-${fmt}.zip`);
            setToast(`Saved ${items.length} images as ${base}-${fmt}.zip (${humanSize(blob.size)})`, "ok");
          }
        }
      }

      /* 2. PDF */
      else if (activeCategory === "pdf") {
        const entry = items[0];
        const pdfDoc = await loadPdfDoc(entry.file);

        if (fmt === "txt") {
          const parts = [];
          for (let p = 1; p <= pdfDoc.numPages; p++) {
            const page = await pdfDoc.getPage(p);
            const lines = await extractPdfPageLines(page);
            parts.push(`--- Page ${p} ---\n${lines.join("\n")}`);
          }
          const blob = new Blob([parts.join("\n\n")], { type: "text/plain;charset=utf-8" });
          triggerDownload(blob, `${base}.txt`);
          setToast(`Saved ${base}.txt`, "ok");
        } else if (fmt === "docx-text") {
          if (!window.docx || !window.docx.Document) {
            throw new Error("DOCX library load hoyni. Internet check koro.");
          }
          const { Document, Packer, Paragraph, TextRun, ImageRun, AlignmentType } = window.docx;
          const children = [];
          let usedImageFallback = false;

          for (let p = 1; p <= pdfDoc.numPages; p++) {
            const page = await pdfDoc.getPage(p);
            const lines = await extractPdfPageLines(page);

            if (lines.length === 0) {
              usedImageFallback = true;
              const canvas = await renderPdfPageCanvas(page, maxW || 1280, 1.5);
              const url = canvas.toDataURL("image/jpeg", quality);
              const scale = Math.min(560 / canvas.width, 740 / canvas.height, 1);
              children.push(
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  pageBreakBefore: p > 1,
                  children: [
                    new ImageRun({
                      data: dataUrlToBytes(url),
                      transformation: {
                        width: Math.max(1, Math.round(canvas.width * scale)),
                        height: Math.max(1, Math.round(canvas.height * scale)),
                      },
                    }),
                  ],
                })
              );
            } else {
              lines.forEach((line, idx) => {
                children.push(
                  new Paragraph({
                    pageBreakBefore: p > 1 && idx === 0,
                    children: [new TextRun({ text: line })],
                  })
                );
              });
            }
          }

          const blob = await Packer.toBlob(new Document({ sections: [{ children }] }));
          triggerDownload(blob, `${base}.docx`);
          setToast(
            usedImageFallback
              ? `Saved ${base}.docx (scanned page image hisebe rakha hoyeche)`
              : `Saved editable ${base}.docx!`,
            "ok"
          );
        } else if (fmt === "docx-visual") {
          if (!window.docx || !window.docx.Document) {
            throw new Error("DOCX library load hoyni. Internet check koro.");
          }
          const { Document, Packer, Paragraph, ImageRun, AlignmentType } = window.docx;
          const children = [];
          for (let p = 1; p <= pdfDoc.numPages; p++) {
            const page = await pdfDoc.getPage(p);
            const canvas = await renderPdfPageCanvas(page, maxW || 1400, 1.6);
            const url = canvas.toDataURL("image/jpeg", quality);
            const scale = Math.min(560 / canvas.width, 740 / canvas.height, 1);
            children.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                pageBreakBefore: p > 1,
                children: [
                  new ImageRun({
                    data: dataUrlToBytes(url),
                    transformation: {
                      width: Math.max(1, Math.round(canvas.width * scale)),
                      height: Math.max(1, Math.round(canvas.height * scale)),
                    },
                  }),
                ],
              })
            );
          }
          const blob = await Packer.toBlob(new Document({ sections: [{ children }] }));
          triggerDownload(blob, `${base}.docx`);
          setToast(`Saved ${base}.docx (${humanSize(blob.size)})`, "ok");
        } else if (fmt === "pdf-compress") {
          if (!window.jspdf || !window.jspdf.jsPDF) {
            throw new Error("jsPDF load hoyni. Internet check koro.");
          }
          const { jsPDF } = window.jspdf;
          const outPdf = new jsPDF({ orientation, unit: "mm", format: pageSize });
          const pw = outPdf.internal.pageSize.getWidth();
          const ph = outPdf.internal.pageSize.getHeight();
          for (let p = 1; p <= pdfDoc.numPages; p++) {
            if (p > 1) outPdf.addPage(pageSize, orientation);
            const page = await pdfDoc.getPage(p);
            const canvas = await renderPdfPageCanvas(page, maxW || 1280, 1.35);
            const url = canvas.toDataURL("image/jpeg", quality);
            const ratio = Math.min((pw - margin * 2) / canvas.width, (ph - margin * 2) / canvas.height);
            outPdf.addImage(
              url,
              "JPEG",
              (pw - canvas.width * ratio) / 2,
              (ph - canvas.height * ratio) / 2,
              canvas.width * ratio,
              canvas.height * ratio,
              undefined,
              "FAST"
            );
          }
          const outBlob = outPdf.output("blob");
          triggerDownload(outBlob, `${base}-compressed.pdf`);
          setToast(
            `Saved ${base}-compressed.pdf (${humanSize(entry.origBytes)} → ${humanSize(outBlob.size)})`,
            "ok"
          );
        } else {
          const mime = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" }[fmt];
          if (pdfDoc.numPages === 1) {
            const page = await pdfDoc.getPage(1);
            const canvas = await renderPdfPageCanvas(page, maxW, 1.8);
            const url = mime === "image/png" ? canvas.toDataURL("image/png") : canvas.toDataURL(mime, quality);
            const blob = dataUrlToBlob(url);
            triggerDownload(blob, `${base}.${fmt}`);
            setToast(`Saved ${base}.${fmt} (${humanSize(blob.size)})`, "ok");
          } else {
            if (!window.JSZip) throw new Error("JSZip load hoyni. Internet check koro.");
            const zip = new window.JSZip();
            for (let p = 1; p <= pdfDoc.numPages; p++) {
              const page = await pdfDoc.getPage(p);
              const canvas = await renderPdfPageCanvas(page, maxW, 1.6);
              const url = mime === "image/png" ? canvas.toDataURL("image/png") : canvas.toDataURL(mime, quality);
              zip.file(`${base}-page-${p}.${fmt}`, dataUrlToBytes(url));
            }
            const blob = await zip.generateAsync({ type: "blob" });
            triggerDownload(blob, `${base}-pages-${fmt}.zip`);
            setToast(`Saved ${pdfDoc.numPages} pages as ${base}-pages-${fmt}.zip`, "ok");
          }
        }
      }

      /* 3. DOCX (WORD) */
      else if (activeCategory === "docx") {
        if (!window.mammoth) throw new Error("mammoth.js load hoyni.");
        const entry = items[0];
        const buf = await entry.file.arrayBuffer();

        if (fmt === "txt") {
          const res = await window.mammoth.extractRawText({ arrayBuffer: buf });
          const blob = new Blob([res.value || ""], { type: "text/plain;charset=utf-8" });
          triggerDownload(blob, `${base}.txt`);
          setToast(`Saved ${base}.txt`, "ok");
        } else if (fmt === "html") {
          const res = await window.mammoth.convertToHtml({ arrayBuffer: buf });
          const full = wrapStandaloneHtml(base, sanitizeHtml(res.value));
          const blob = new Blob([full], { type: "text/html;charset=utf-8" });
          triggerDownload(blob, `${base}.html`);
          setToast(`Saved ${base}.html`, "ok");
        } else if (fmt === "pdf") {
          const res = await window.mammoth.convertToHtml({ arrayBuffer: buf });
          const cleanHtml = sanitizeHtml(res.value || "<p>(Empty document)</p>");
          const pdfBlob = await htmlToPdfBlob(cleanHtml, pageSize, orientation, margin, quality);
          triggerDownload(pdfBlob, `${base}.pdf`);
          setToast(`Saved ${base}.pdf (${humanSize(pdfBlob.size)})`, "ok");
        } else {
          const mime = fmt === "png" ? "image/png" : "image/jpeg";
          const res = await window.mammoth.convertToHtml({ arrayBuffer: buf });
          const blobs = await htmlToSnapshotBlobs(sanitizeHtml(res.value), mime, quality, maxW);
          if (blobs.length === 1) {
            triggerDownload(blobs[0], `${base}.${fmt}`);
            setToast(`Saved ${base}.${fmt}`, "ok");
          } else {
            if (!window.JSZip) throw new Error("JSZip load hoyni. Internet check koro.");
            const zip = new window.JSZip();
            for (let i = 0; i < blobs.length; i++) {
              zip.file(`${base}-page-${i + 1}.${fmt}`, await blobs[i].arrayBuffer());
            }
            const zipBlob = await zip.generateAsync({ type: "blob" });
            triggerDownload(zipBlob, `${base}-${fmt}.zip`);
            setToast(`Saved ${blobs.length} pages as ${base}-${fmt}.zip`, "ok");
          }
        }
      }

      /* 4. TEXT / DATA */
      else if (activeCategory === "text") {
        const entry = items[0];
        const rawText = await entry.file.text();
        const isHtml = entry.ext === "html" || entry.ext === "htm";

        const asHtml = () => {
          if (isHtml) return sanitizeHtml(rawText);
          if (entry.ext === "md") return simpleMarkdownToHtml(rawText);
          if (entry.ext === "csv") return csvToHtmlTable(rawText);
          return `<pre>${escapeHtml(rawText)}</pre>`;
        };

        const asPlainText = () => {
          if (isHtml) {
            const doc = new DOMParser().parseFromString(sanitizeHtml(rawText), "text/html");
            return doc.body.textContent || "";
          }
          return rawText;
        };

        if (fmt === "txt") {
          const blob = new Blob([asPlainText()], { type: "text/plain;charset=utf-8" });
          triggerDownload(blob, `${base}.txt`);
          setToast(`Saved ${base}.txt`, "ok");
        } else if (fmt === "html") {
          const blob = new Blob([wrapStandaloneHtml(base, asHtml())], {
            type: "text/html;charset=utf-8",
          });
          triggerDownload(blob, `${base}.html`);
          setToast(`Saved ${base}.html`, "ok");
        } else if (fmt === "pdf") {
          const pdfBlob = await htmlToPdfBlob(asHtml(), pageSize, orientation, margin, quality);
          triggerDownload(pdfBlob, `${base}.pdf`);
          setToast(`Saved ${base}.pdf (${humanSize(pdfBlob.size)})`, "ok");
        } else if (fmt === "docx") {
          const blob = await textToDocxBlob(asPlainText());
          triggerDownload(blob, `${base}.docx`);
          setToast(`Saved ${base}.docx`, "ok");
        } else if (fmt === "csv") {
          const csv = jsonToCsv(rawText);
          triggerDownload(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${base}.csv`);
          setToast(`Saved ${base}.csv`, "ok");
        } else if (fmt === "json") {
          const json = csvToJson(rawText);
          triggerDownload(
            new Blob([json], { type: "application/json;charset=utf-8" }),
            `${base}.json`
          );
          setToast(`Saved ${base}.json`, "ok");
        }
      }
    } catch (err) {
      setToast(`Error: ${err.message}`, "err");
    } finally {
      syncUI();
    }
  });

  syncUI();
  renderGallery();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}
