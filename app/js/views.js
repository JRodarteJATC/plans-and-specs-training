/* List/detail screens for every module: dashboard, sheets, issues, punch,
   RFIs, submittals, photos, reports, documents, team, activity, settings. */
PT.views = (() => {
  const U = PT.util, { esc, h, $, $$, toast, modal, options, fmtDate, fmtDateTime, today, download, toCSV } = U;
  const store = PT.store;

  const ISSUE_TYPES = ["Issue", "Task", "Punch", "Safety", "Quality", "Leak", "Observation", "Warranty", "Design Coordination"];
  const ISSUE_STATUS = ["Open", "In Review", "Closed", "Void"];
  const PRIORITY = ["Low", "Medium", "High", "Critical"];
  const RFI_STATUS = ["Draft", "Open", "Answered", "Closed"];
  const SUB_STATUS = ["Pending", "Submitted", "Approved", "Approved as Noted", "Revise & Resubmit", "Rejected"];
  const WEATHER = ["Sunny", "Partly Cloudy", "Overcast", "Rain", "Rain – no roofing", "Dew / frost on deck", "Fog", "High wind (>20 mph)", "Heat Advisory"];

  const people = () => store.list("team").map((t) => t.name);
  const money = (v) => (v === "" || v == null || isNaN(+v) ? "" : "$" + (+v).toLocaleString(undefined, { maximumFractionDigits: 2 }));
  const photoStrip = (ids) => (ids || []).map((id) => store.find("photos", id)).filter(Boolean).map((p) => `<img src="${p.dataUrl}" data-pv="${p.id}" title="${esc(p.caption || "")}">`).join("");
  const sheetsSorted = () => store.list("sheets").sort((a, b) => a.number.localeCompare(b.number));
  const overdue = (d, st) => d && d < today() && !["Closed", "Void", "Approved", "Answered"].includes(st);
  const statusBadge = (s) => `<span class="badge st-${String(s).replace(/[^A-Za-z]/g, "")}">${esc(s)}</span>`;
  const header = (title, actions = "") => `<div class="page-head"><h1>${esc(title)}</h1><div class="actions">${actions}</div></div>`;

  /* ============ DASHBOARD ============ */
  function dashboard(root) {
    const p = store.project(), iss = store.list("issues"), rfis = store.list("rfis"), subs = store.list("submittals");
    const openIss = iss.filter((i) => i.status === "Open" || i.status === "In Review");
    const me = store.get().user.name;
    const mine = iss.filter((i) => i.assignee === me && i.status !== "Closed");
    const od = iss.filter((i) => overdue(i.dueDate, i.status)).length + rfis.filter((r) => overdue(r.dueDate, r.status)).length;
    const pct = PT.training.progress();
    root.innerHTML = header(p.name, `<span class="muted">${esc(p.number || "")} • ${esc(p.address || "")}</span>`) + `
      <div class="stats">
        <a class="stat" href="#/sheets"><b>${store.list("sheets").length}</b><span>Sheets</span></a>
        <a class="stat" href="#/issues"><b>${openIss.filter((i) => i.type !== "Punch").length}</b><span>Open issues</span></a>
        <a class="stat" href="#/punch"><b>${openIss.filter((i) => i.type === "Punch").length}</b><span>Open punch items</span></a>
        <a class="stat" href="#/rfis"><b>${rfis.filter((r) => r.status === "Open").length}</b><span>Open RFIs</span></a>
        <a class="stat" href="#/submittals"><b>${subs.filter((s) => !s.status.startsWith("Approved")).length}</b><span>Submittals in progress</span></a>
        <a class="stat ${od ? "stat-warn" : ""}" href="#/issues"><b>${od}</b><span>Overdue items</span></a>
      </div>
      <div class="grid2">
        <section class="card">
          <h2>Training progress</h2>
          <div class="progress"><div style="width:${pct}%"></div></div>
          <p>${pct}% of missions complete. <a href="#/training">Continue training →</a></p>
          <h3>Assigned to me (${esc(me)})</h3>
          ${mine.length ? `<ul class="list">${mine.map((i) => `<li><a href="#" data-open-issue="${i.id}">#${i.number} ${esc(i.title)}</a> ${statusBadge(i.status)} <span class="muted">due ${fmtDate(i.dueDate)}</span></li>`).join("")}</ul>` : `<p class="muted">Nothing assigned to you. Tip: set your name in Settings, then assign yourself an issue.</p>`}
        </section>
        <section class="card">
          <h2>Recent activity</h2>
          <ul class="activity">${store.list("activity").slice(0, 12).map((a) => `<li><span class="muted">${fmtDateTime(a.at)}</span> <b>${esc(a.by)}</b> ${esc(a.text)}</li>`).join("") || "<li class='muted'>No activity yet.</li>"}</ul>
          <a href="#/activity">All activity →</a>
        </section>
      </div>`;
    $$("[data-open-issue]", root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); issueForm(store.find("issues", a.dataset.openIssue)); }));
  }

  /* ============ SHEETS ============ */
  let sheetFilter = { q: "", disc: "", tag: "" };
  function sheets(root) {
    const all = sheetsSorted();
    const discs = [...new Set(all.map((s) => s.discipline).filter(Boolean))];
    const tags = [...new Set(all.flatMap((s) => s.tags || []))];
    root.innerHTML = header("Sheets", `<button class="btn" id="ppBtn" title="Adds the 11-sheet JATC Training Center Roof Replacement practice set as its own project">📐 Load practice plans</button> <button class="btn" id="rcBtn" title="Adds the 8-sheet Reedley College roofing plans (the PDF from Canvas, Day 3) – for the group project">🏫 Load Reedley College plans</button> <button class="btn btn-primary" id="upBtn">⤒ Upload sheets (PDF / image)</button>`) + `
      <div class="filters">
        <input type="search" id="fq" placeholder="Search sheet number or title…" value="${esc(sheetFilter.q)}">
        <select id="fd"><option value="">All disciplines</option>${options(discs, sheetFilter.disc)}</select>
        <select id="ft"><option value="">All tags</option>${options(tags, sheetFilter.tag)}</select>
      </div>
      <div class="sheet-grid" id="sg"></div>`;
    const draw = () => {
      const q = sheetFilter.q.toLowerCase();
      const list = all.filter((s) => (!q || (s.number + " " + s.title).toLowerCase().includes(q)) && (!sheetFilter.disc || s.discipline === sheetFilter.disc) && (!sheetFilter.tag || (s.tags || []).includes(sheetFilter.tag)));
      $("#sg", root).innerHTML = list.map((s) => {
        const v = s.versions[s.current];
        const src = v.src.kind === "sample" ? PT.samples.dataUrl(v.src.key) : v.src.dataUrl;
        const nIss = store.list("issues").filter((i) => i.sheetId === s.id && i.status !== "Closed").length;
        const nMk = store.list("markups").filter((m) => m.sheetId === s.id).length;
        return `<a class="sheet-card" href="#/sheet/${s.id}">
          <div class="thumb"><img loading="lazy" src="${src}" alt=""></div>
          <div class="meta"><b>${esc(s.number)}</b> <span>${esc(s.title)}</span></div>
          <div class="meta small muted">Rev ${esc(v.rev)} • ${esc(v.set || "")} ${s.versions.length > 1 ? `• ${s.versions.length} versions` : ""}</div>
          <div class="meta small">${nIss ? `<span class="badge st-Open">${nIss} open issues</span>` : ""} ${nMk ? `<span class="badge">${nMk} markups</span>` : ""} ${(s.tags || []).map((t) => `<span class="badge">${esc(t)}</span>`).join("")}</div>
        </a>`;
      }).join("") || `<p class="muted">No sheets match.</p>`;
    };
    draw();
    $("#fq", root).oninput = (e) => { sheetFilter.q = e.target.value; draw(); };
    $("#fd", root).onchange = (e) => { sheetFilter.disc = e.target.value; draw(); };
    $("#ft", root).onchange = (e) => { sheetFilter.tag = e.target.value; draw(); };
    $("#upBtn", root).onclick = () => chooseProject("Upload sheets to which project?", "Choose files…", () => uploadSheets());
    $("#ppBtn", root).onclick = () => loadPracticePlans();
    $("#rcBtn", root).onclick = () => loadReedley();
  }

  /* Several projects (own, team, Reedley…)? Ask which one before saving or exporting. Team projects first. */
  function chooseProject(title, verb, cb, extra) {
    const st = store.get(), ps = [...st.projects].sort((a, b) => (b.team ? 1 : 0) - (a.team ? 1 : 0));
    if (ps.length < 2 && !extra) return cb(st.activeProjectId);
    const def = (ps.find((p) => p.team && (p.team.members || []).includes(st.user.name)) || ps.find((p) => p.id === st.activeProjectId) || ps[0]).id;
    const { el } = modal({ title, submitLabel: verb,
      body: `<label>Project <select name="pid">${ps.map((p) => `<option value="${p.id}" ${p.id === def ? "selected" : ""}>${p.team ? "👥 Team: " : ""}${esc(p.name)}</option>`).join("")}${extra ? `<option value="new">${esc(extra)}</option>` : ""}</select></label>
        <p class="muted small">On a team? Pick the 👥 team project so your teammates get it.</p>`,
      onSubmit: (f) => { if (f.pid !== "new" && f.pid !== st.activeProjectId) { st.activeProjectId = f.pid; store.emit(); PT.app.renderChrome(); } cb(f.pid); } });
    return el;
  }

  /* One-tap load of the practice plan set (fictional project at the JATC's own address).
     The PDF is posted with the app, so apprentices don't need a file from the instructor. */
  const PRACTICE = {
    url: "plans/jatc-training-center-practice-plans.pdf",
    name: "Training Center Roof Replacement (practice plans)", number: "JATC-26-07", address: "5537 E. Lamona Ave. #1, Fresno, CA 93727",
    sheets: [["G001", "General / Title / Cover Sheet", "Architectural"], ["A101D", "Partial Roof Plan – Demo Architectural", "Roofing"],
      ["A101", "Partial Roof Plan – New Architectural", "Roofing"], ["A501", "Details – Architectural", "Roofing"], ["A502", "Details – Architectural", "Roofing"],
      ["M101", "Second Floor Plan – New Mechanical", "Mechanical"], ["M102D", "Partial Roof Plan – Demo Mechanical", "Mechanical"],
      ["M102", "Partial Roof Plan – New Mechanical", "Mechanical"], ["M501", "Details – Mechanical", "Mechanical"], ["M502", "Details – Mechanical", "Mechanical"],
      ["M503", "Schedules – Mechanical", "Mechanical"]],
  };
  let practiceBusy = false;
  async function loadPracticePlans() {
    const s = store.get();
    const hasPP = (pid) => s.sheets.some((sh) => sh.projectId === pid && (sh.tags || []).includes("Practice set"));
    const cur = s.projects.find((p) => p.id === s.activeProjectId);
    // An empty project (e.g. a new team project) gets the sheets; otherwise use/create the practice project.
    let target = cur && !s.sheets.some((sh) => sh.projectId === cur.id) ? cur : s.projects.find((p) => p.practicePlans);
    const done = target && hasPP(target.id) ? target : s.projects.find((p) => hasPP(p.id));
    if (done) {
      s.activeProjectId = done.id; store.emit(); PT.app.renderChrome(); location.hash = "#/sheets";
      return toast("Practice plans are already loaded – switched to that project", "ok");
    }
    if (practiceBusy) return;
    practiceBusy = true;
    try {
      toast("Downloading the practice plans (about 2 MB)…");
      const blob = await downloadPractice();
      await addPracticePages(new File([blob], "practice-plans.pdf", { type: "application/pdf" }), target);
    } catch (e) {
      console.warn("practice plans", e);
      practiceFallback(e, target);
    } finally { practiceBusy = false; }
  }

  // The posted copy on GitHub Pages – used when the app is opened from a file, a different site, or the first try drops.
  const PRACTICE_ABS = "https://jrodartejatc.github.io/plans-and-specs-training/plans/jatc-training-center-practice-plans.pdf";
  async function downloadPractice(rel = PRACTICE.url, abs = PRACTICE_ABS) {
    const urls = [];
    try { if (location.protocol !== "file:") urls.push(new URL(rel, location.href).href); } catch { }
    urls.push(abs, abs + "?t=" + Date.now());
    let last;
    for (const u of [...new Set(urls)]) {
      try {
        const res = await fetch(u, { cache: "no-store" });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const blob = await res.blob();
        if (blob.size < 100000) throw new Error("download was cut short");
        return blob;
      } catch (e) { last = e; console.warn("practice plans download failed:", u, e); }
    }
    throw last || new Error("download failed");
  }

  /* The practice-plan PDF is kept on this device so the viewer can redraw a sheet sharp at any zoom
     (the sheet picture alone has a fixed number of pixels). Devices that loaded the plans before this
     was added download the PDF again, quietly, the first time a practice sheet is opened. */
  const PRACTICE_KEY = "practice-pdf";
  let practiceDoc = null, practiceRetryAt = 0;
  function practicePdf(set) {
    if (set === "rc") return reedleyPdf();
    if (practiceDoc) return practiceDoc;
    if (Date.now() < practiceRetryAt) return Promise.reject(new Error("practice PDF not available yet"));
    const p = (async () => {
      let buf = await store.kvGet(PRACTICE_KEY);
      if (!buf || !(buf.byteLength > 100000)) {
        buf = await (await downloadPractice()).arrayBuffer();
        store.kvPut(PRACTICE_KEY, buf.slice(0));
      }
      const pdfjs = await loadPdfJs();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
      if (doc.numPages !== PRACTICE.sheets.length) throw new Error("not the practice plan set");
      return doc;
    })();
    practiceDoc = p;
    p.catch((e) => { console.warn("practice PDF for sharp zoom:", e); if (practiceDoc === p) practiceDoc = null; practiceRetryAt = Date.now() + 60000; });
    return p;
  }
  /* Reedley College roofing plans (public bid set) for the group project, posted with the app for a one-tap
     load. If the download fails, the apprentice can pick the copy from Canvas, Day 3. The PDF is kept on the
     device for sharp zooming. Sheet ids are the same on every device, so a team lines up.                  */
  const REEDLEY = {
    name: "Reedley College Roofing Replacement (practice plans)", number: "VOPS22-03352", address: "995 N. Reed Ave., Reedley, CA 93654",
    file: "Reedley College - VOPS22-03352 - Plans.pdf", key: "reedley-pdf", tag: "Reedley set",
    docs: [["notice-to-bidders", "Notice to Bidders", "Reedley – Bid Documents"], ["introductory-information", "Introductory Information (table of contents)", "Reedley – Bid Documents"],
      ["front-end-documents", "Front End Documents (contract, general conditions)", "Reedley – Bid Documents"], ["bid-response-file", "Bid Response File (bid form, allowances)", "Reedley – Bid Documents"],
      ["q-and-a-memo-2022-10-18", "Q & A Memo, 10-18-2022", "Reedley – Bid Documents"],
      ["div-01-general-requirements", "Specs – Division 01 General Requirements", "Reedley – Specifications"], ["div-02-site-work", "Specs – Division 02 Site Work", "Reedley – Specifications"],
      ["div-06-wood-and-plastics", "Specs – Division 06 Wood and Plastics", "Reedley – Specifications"], ["div-07-thermal-and-moisture-protection", "Specs – Division 07 Thermal and Moisture Protection (roofing)", "Reedley – Specifications"],
      ["addendum-01", "Addendum No. 01", "Reedley – Addendum and Appendix"], ["appendix-hazardous-materials", "Specs – E-Appendix (hazardous materials / asbestos)", "Reedley – Addendum and Appendix"]],
    url: "plans/reedley-college-roofing-plans.pdf", abs: "https://jrodartejatc.github.io/plans-and-specs-training/plans/reedley-college-roofing-plans.pdf",
    sheets: [["G000", "Cover Sheet – Project Information, Notes, Sheet Index", "Architectural"], ["A100", "Overall Campus Plan", "Architectural"],
      ["A501", "Roof Plan – Demo – Bldg. 09, 13, 20, 35", "Roofing"], ["A502", "Roof Plan – Proposed – Bldg. 09, 13, 20, 35", "Roofing"],
      ["A503", "Roof Plan – Demo and Proposed – Bldg. 18", "Roofing"], ["A800", "Details", "Roofing"], ["A801", "Details", "Roofing"], ["A802", "Details", "Roofing"]],
  };
  let reedleyDoc = null;
  function reedleyPdf() {
    if (reedleyDoc) return reedleyDoc;
    const p = (async () => {
      let buf = await store.kvGet(REEDLEY.key);
      if (!buf || !(buf.byteLength > 100000)) { buf = await (await downloadPractice(REEDLEY.url, REEDLEY.abs)).arrayBuffer(); store.kvPut(REEDLEY.key, buf.slice(0)); }
      const pdfjs = await loadPdfJs();
      return pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
    })();
    reedleyDoc = p; p.catch(() => { if (reedleyDoc === p) reedleyDoc = null; });
    return p;
  }
  function loadReedley() {
    const st = store.get();
    const onTeam = st.projects.some((p) => p.team && (p.team.members || []).includes(st.user.name));
    if (!onTeam && st.projects.length < 2) return loadReedleyInto(null);
    chooseProject("Load the Reedley College plans into which project?", "Load here", (pid) => loadReedleyInto(pid), "New project: Reedley College Roofing Replacement");
  }
  function loadReedleyInto(pick, quiet = false) {
    const s = store.get();
    const has = (pid) => s.sheets.some((sh) => sh.projectId === pid && (sh.tags || []).includes(REEDLEY.tag));
    const cur = pick === "new" ? null : s.projects.find((p) => p.id === (pick || s.activeProjectId));
    if (cur && has(cur.id)) { const n = addReedleyDocs(cur); store.emit(); return toast(n ? `Plans already here – added ${n} Reedley documents (Documents & Specs)` : "The Reedley College plans are already in this project", "ok"); }
    // an empty project (e.g. a new team project) gets the sheets; otherwise use/create the Reedley project
    // a project picked from the list gets the sheets (even if it already has others); otherwise an empty current project, or the Reedley project
    const target = pick === "new" ? null : pick ? cur : cur && !s.sheets.some((sh) => sh.projectId === cur.id) ? cur : s.projects.find((p) => p.reedleyPlans && !p.team);
    if (target && has(target.id)) { s.activeProjectId = target.id; store.emit(); PT.app.renderChrome(); location.hash = "#/sheets"; return toast("Switched to the Reedley College project", "ok"); }
    if (reedleyBusy) return;
    reedleyBusy = true;
    toast("Downloading the Reedley College plans (9 MB)…");
    return downloadPractice(REEDLEY.url, REEDLEY.abs)
      .then((blob) => addReedleyPages(new File([blob], REEDLEY.file, { type: "application/pdf" }), target, quiet))
      .catch((e) => { console.warn("Reedley plans", e); reedleyPick(target, e); })
      .finally(() => { reedleyBusy = false; });
  }
  let reedleyBusy = false;
  // download blocked or cut short: pick the PDF saved from Canvas instead
  function reedleyPick(target, err) {
    const { el } = modal({ title: "Reedley College plans didn't download", cancelLabel: "Close",
      body: `<p>${esc((err && err.message) || "The download didn't work")}. Try again, or load the copy from Canvas:</p>
        <ol><li>In <b>Canvas, Day 3</b>, open <b>${esc(REEDLEY.file)}</b> (9 MB) and save / download it.</li>
        <li style="margin-top:6px"><button type="button" class="btn btn-primary" id="rcPick">Choose the Reedley plans PDF</button></li></ol>
        <p class="muted small">${target ? "The 8 sheets go into <b>" + esc(target.name) + "</b>." : "The 8 sheets go into a new project, Reedley College Roofing Replacement."}
        On a team, each teammate loads the plans once on their own tablet – the same sheets line up for everyone.</p>` });
    $("#rcPick", el).onclick = () => {
      const inp = h(`<input type="file" accept="application/pdf,.pdf" hidden>`); document.body.appendChild(inp);
      inp.onchange = async () => {
        const f = inp.files[0]; inp.remove(); if (!f) return;
        el.remove();
        try { toast("Reading the Reedley College plans… (about 20 seconds)"); await addReedleyPages(f, target); }
        catch (e) { console.warn(e); toast(e.message, "warn"); }
      };
      inp.click();
    };
  }
  // The Reedley specs, addendum and bid documents: posted with the app, added as links (no big files to sync).
  function addReedleyDocs(p) {
    let n = 0;
    for (const [slug, name, folder] of REEDLEY.docs) {
      const id = `rcd-${p.id}-${slug}`;
      if (store.get().docs.some((d) => d.id === id)) continue;
      store.add("docs", { id, projectId: p.id, name, folder, kind: "pdf", url: `plans/reedley/${slug}.pdf`, seed: true, uploadedAt: "2022-10-12T08:00:00.000Z", uploadedBy: "Reedley College bid package" });
      n++;
    }
    return n;
  }
  function loadReedleyDocs() {
    const s = store.get(), p = store.project();
    if (!p) return;
    const n = addReedleyDocs(p); store.emit();
    toast(n ? `Added ${n} Reedley College documents – specs, addendum and bid documents` : "The Reedley College documents are already here", "ok");
    docFolder = "Reedley – Specifications"; PT.app.route && PT.app.route();
  }
  async function addReedleyPages(file, target, quiet = false) {
    const s = store.get();
    const pages = await fileToPages(file);
    if (pages.length !== REEDLEY.sheets.length || Math.abs(pages[0].w / pages[0].h - 1.4) > 0.03)
      throw new Error(`That isn't the Reedley College plans PDF (it should have ${REEDLEY.sheets.length} sheets). Pick "${REEDLEY.file}".`);
    try { await store.kvPut(REEDLEY.key, await file.arrayBuffer()); reedleyDoc = null; } catch (e) { console.warn(e); }
    const p = target || store.newProject(REEDLEY.name, REEDLEY.number, REEDLEY.address);
    if (!p.team) p.reedleyPlans = true;
    s.activeProjectId = p.id;
    pages.forEach((pg, i) => {
      const [number, title, discipline] = REEDLEY.sheets[i];
      store.add("sheets", { id: `rc-${p.id}-${number}`, projectId: p.id, number, title, discipline, tags: [REEDLEY.tag], current: 0,
        versions: [{ id: `rcv-${p.id}-${number}`, rev: "0", set: "Bid Set", date: "2022-10-12", src: { kind: "image", dataUrl: pg.dataUrl }, w: pg.w, h: pg.h, ppi: pg.ppi || null, scalePxPerFt: null, links: [] }] });
    });
    addReedleyDocs(p);
    store.log(`Loaded the Reedley College plans (${pages.length} sheets)`); store.event("upload_sheet", { count: pages.length, practice: true }); store.emit();
    PT.app.renderChrome(); if (!quiet) { location.hash = "#/sheets"; PT.app.route && PT.app.route(); }
    toast(`Reedley College plans loaded – ${pages.length} sheets, plus the specs and addendum in Documents & Specs. Set the scale with each sheet's graphic scale bar before measuring.`, "ok");
  }

  // which page of the practice PDF a sheet version was made from (0 = not a practice sheet)
  function practicePage(sheet, ver) {
    if (sheet && ver && String(sheet.id).startsWith("rc-") && String(ver.id).startsWith("rcv-")) { const id = String(ver.id); return REEDLEY.sheets.findIndex(([n]) => n === id.slice(id.lastIndexOf("-") + 1)) + 1; }
    if (!sheet || !ver || !String(sheet.id).startsWith("pp-") || !String(ver.id).startsWith("ppv-")) return 0;
    const id = String(ver.id), number = id.slice(id.lastIndexOf("-") + 1);
    return PRACTICE.sheets.findIndex(([n]) => n === number) + 1;
  }

  async function addPracticePages(file, target) {
    const s = store.get();
    const pages = await fileToPages(file);
    if (pages.length === PRACTICE.sheets.length) { try { await store.kvPut(PRACTICE_KEY, await file.arrayBuffer()); practiceDoc = null; practiceRetryAt = 0; } catch (e) { console.warn(e); } }
    const p = target || store.newProject(PRACTICE.name, PRACTICE.number, PRACTICE.address);
    if (!p.team) p.practicePlans = true;
    s.activeProjectId = p.id;
    pages.forEach((pg, i) => {
      const [number, title, discipline] = PRACTICE.sheets[i] || [pg.guess || `P-${i + 1}`, pg.name, "Roofing"];
      // same ids on every device, so teammates who each load the plans get the same sheets when they sync
      store.add("sheets", { id: `pp-${p.id}-${number}`, projectId: p.id, number, title, discipline, tags: ["Practice set"], current: 0,
        versions: [{ id: `ppv-${p.id}-${number}`, rev: "0", set: "Bid Set", date: today(), src: { kind: "image", dataUrl: pg.dataUrl }, w: pg.w, h: pg.h, ppi: pg.ppi || null, scalePxPerFt: null, links: [] }] });
    });
    store.log(`Loaded practice plans (${pages.length} sheets)`); store.event("upload_sheet", { count: pages.length, practice: true }); store.emit();
    PT.app.renderChrome(); location.hash = "#/sheets"; PT.app.route && PT.app.route();
    toast(`Practice plans loaded – ${pages.length} sheets. Calibrate with each sheet's graphic scale bar before measuring.`, "ok");
  }

  // Download didn't work (Wi-Fi blocked it, connection dropped…): let them save the PDF with the browser and pick it.
  function practiceFallback(err, target) {
    const pdfErr = /PDF library/.test((err && err.message) || "");
    const { el } = modal({ title: "Practice plans didn't download", cancelLabel: "Close",
      body: `<p>${pdfErr ? esc(err.message) : "The download was blocked or the connection dropped (" + esc((err && err.message) || "error") + ")."}</p>
        <p>Tap <b>Try again</b> first – on school or jobsite Wi-Fi a second try often works. If it still fails, do it in two steps:</p>
        <ol><li><a class="btn" href="${PRACTICE_ABS}" target="_blank" rel="noopener" download="JATC Practice Plans.pdf">Open / save the PDF</a> (about 2 MB – wait until it finishes)</li>
        <li style="margin-top:8px"><button type="button" class="btn btn-primary" id="ppPick">Choose the saved PDF</button></li></ol>`,
      extraButtons: `<button type="button" class="btn" id="ppRetry">Try again</button>` });
    el.classList.add("pp-fallback");
    $("#ppRetry", el).onclick = () => { el.remove(); loadPracticePlans(); };
    $("#ppPick", el).onclick = () => {
      const inp = h(`<input type="file" accept="application/pdf" hidden>`); document.body.appendChild(inp);
      inp.onchange = async () => {
        const f = inp.files[0]; inp.remove(); if (!f) return;
        el.remove(); practiceBusy = true;
        try { toast("Reading the practice plans…"); await addPracticePages(f, target); }
        catch (e) { toast(e.message, "warn"); } finally { practiceBusy = false; }
      };
      inp.click();
    };
  }

  let pdfjsPromise = null;
  function loadPdfJs() {
    if (!pdfjsPromise) pdfjsPromise = new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"; res(window.pdfjsLib); };
      s.onerror = () => { pdfjsPromise = null; rej(new Error("PDF library could not load (are you offline?). Upload PNG/JPG images instead.")); };
      document.head.appendChild(s);
    });
    return pdfjsPromise;
  }
  async function fileToPages(file) {
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      const pdfjs = await loadPdfJs();
      const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      const pages = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const vp0 = page.getViewport({ scale: 1 });
        const scale = Math.min(3, 2400 / Math.max(vp0.width, vp0.height));
        const vp = page.getViewport({ scale });
        const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
        await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
        // try to read the sheet number from text (PlanGrid does this with OCR)
        let guess = "";
        try { const tc = await page.getTextContent(); const m = tc.items.map((i) => i.str).join(" ").match(/\b([A-Z]{1,2}-?\d{1,3}(?:\.\d{1,2})?)\b/g); if (m) guess = m[m.length - 1]; } catch { }
        pages.push({ dataUrl: c.toDataURL("image/jpeg", 0.85), w: c.width, h: c.height, ppi: 72 * scale, guess, name: `${file.name.replace(/\.pdf$/i, "")} p${n}` });
      }
      return pages;
    }
    const raw = await U.readFileAsDataURL(file);
    const r = await U.shrinkImage(raw, 2400, 0.9);
    const guess = (file.name.match(/([A-Z]{1,2}-?\d{1,3})/i) || [])[1] || "";
    return [{ dataUrl: r.dataUrl, w: r.width, h: r.height, guess: guess.toUpperCase(), name: file.name.replace(/\.[^.]+$/, "") }];
  }

  function uploadSheets(existing) {
    const inp = h(`<input type="file" accept="application/pdf,image/*" ${existing ? "" : "multiple"} hidden>`);
    document.body.appendChild(inp);
    inp.onchange = async () => {
      const files = [...inp.files]; inp.remove(); if (!files.length) return;
      toast("Processing sheets…");
      let pages = [];
      try { for (const f of files) pages.push(...(await fileToPages(f))); } catch (e) { toast(e.message, "warn"); return; }
      if (existing) {
        const pg = pages[0];
        modal({
          title: `New version of ${existing.number}`, body: `
            <div class="row gap"><label>Revision <input name="rev" value="${existing.versions.length}" required></label>
            <label>Version set / issue name <input name="set" placeholder="ASI-02, Bulletin 3, Conformed set" required data-label="Version set"></label>
            <label>Issue date <input type="date" name="date" value="${today()}"></label></div>
            <p class="muted">Markups, issues and photos carry forward to the new version automatically.</p>`,
          submitLabel: "Publish version",
          onSubmit: (f) => {
            existing.versions.push({ id: U.uid("ver"), rev: f.rev, set: f.set, date: f.date, src: { kind: "image", dataUrl: pg.dataUrl }, w: pg.w, h: pg.h, ppi: pg.ppi || null, scalePxPerFt: null, links: [] });
            existing.current = existing.versions.length - 1;
            store.log(`Published ${existing.number} Rev ${f.rev} (${f.set})`); store.event("upload_version", { sheetId: existing.id }); store.emit();
            location.hash = `#/sheet/${existing.id}`;
          },
        });
        return;
      }
      modal({
        title: `Review ${pages.length} uploaded sheet(s)`, wide: true,
        body: `<p class="muted">Confirm each sheet number and title – just like PlanGrid's sheet review step. Sheets with an existing number become a new version.</p>
          <label>Version set name <input name="set" value="Uploaded ${today()}"></label>
          <table class="tbl"><thead><tr><th>Preview</th><th>Sheet #</th><th>Title</th><th>Discipline</th></tr></thead><tbody>
          ${pages.map((p, i) => `<tr><td><img src="${p.dataUrl}" class="mini"></td><td><input name="num" value="${esc(p.guess || "X-" + (i + 101))}" required data-label="Sheet number"></td><td><input name="title" value="${esc(p.name)}"></td>
            <td><select name="disc">${options(["Roofing", "Waterproofing", "Architectural", "Structural", "Mechanical", "Plumbing", "Civil", "Other"], "Roofing")}</select></td></tr>`).join("")}
          </tbody></table>`,
        submitLabel: "Publish sheets",
        onSubmit: (f) => {
          const arr = (v) => [].concat(v);
          const nums = arr(f.num), titles = arr(f.title), discs = arr(f.disc);
          pages.forEach((p, i) => {
            const num = nums[i].trim().toUpperCase();
            const ver = { id: U.uid("ver"), rev: "0", set: f.set, date: today(), src: { kind: "image", dataUrl: p.dataUrl }, w: p.w, h: p.h, ppi: p.ppi || null, scalePxPerFt: null, links: [] };
            const ex = store.list("sheets").find((s) => s.number === num);
            if (ex) { ver.rev = String(ex.versions.length); ex.versions.push(ver); ex.current = ex.versions.length - 1; }
            else store.add("sheets", { number: num, title: titles[i], discipline: discs[i], tags: [], versions: [ver], current: 0 });
          });
          store.log(`Uploaded ${pages.length} sheet(s)`); store.event("upload_sheet", { count: pages.length }); store.emit();
          toast("Sheets published", "ok");
        },
      });
    };
    inp.click();
  }

  /* ============ ISSUES & PUNCH ============ */
  let issueFilter = { q: "", status: "active", type: "", assignee: "" };
  function issues(root, punchOnly = false) {
    const title = punchOnly ? "Punch List" : "Issues & Tasks";
    root.innerHTML = header(title, `
      <button class="btn" id="csvBtn">⤓ Export CSV</button>
      <button class="btn" id="rptBtn">🖨 Print report</button>
      <button class="btn btn-primary" id="newBtn">+ New ${punchOnly ? "punch item" : "issue / task"}</button>`) + `
      <div class="filters">
        <input type="search" id="fq" placeholder="Search…" value="${esc(issueFilter.q)}">
        <select id="fs"><option value="active">Open + In Review</option><option value="">All statuses</option>${options(ISSUE_STATUS)}</select>
        ${punchOnly ? "" : `<select id="ft"><option value="">All types</option>${options(ISSUE_TYPES, issueFilter.type)}</select>`}
        <select id="fa"><option value="">Anyone</option>${options(people(), issueFilter.assignee)}</select>
      </div>
      <div id="tbl"></div>`;
    $("#fs", root).value = issueFilter.status;
    const rows = () => store.list("issues").filter((i) => {
      if (punchOnly && i.type !== "Punch") return false;
      if (!punchOnly && issueFilter.type && i.type !== issueFilter.type) return false;
      if (issueFilter.status === "active" && !["Open", "In Review"].includes(i.status)) return false;
      if (issueFilter.status && issueFilter.status !== "active" && i.status !== issueFilter.status) return false;
      if (issueFilter.assignee && i.assignee !== issueFilter.assignee) return false;
      const q = issueFilter.q.toLowerCase();
      return !q || `${i.number} ${i.title} ${i.description} ${i.location}`.toLowerCase().includes(q);
    }).sort((a, b) => b.number - a.number);
    const draw = () => {
      const r = rows();
      $("#tbl", root).innerHTML = r.length ? `<table class="tbl click"><thead><tr>${punchOnly ? "<th>✓</th>" : ""}<th>#</th><th>Title</th>${punchOnly ? "" : "<th>Type</th>"}<th>Status</th><th>Priority</th><th>Assignee</th><th>Due</th><th>Location</th><th>Sheet</th></tr></thead><tbody>
        ${r.map((i) => { const sh = i.sheetId && store.find("sheets", i.sheetId); return `<tr data-id="${i.id}">
          ${punchOnly ? `<td><input type="checkbox" class="done" data-done="${i.id}" ${i.status === "Closed" ? "checked" : ""} title="Mark complete"></td>` : ""}
          <td>${i.number}</td><td>${esc(i.title)} ${i.photoIds?.length ? "📷" : ""}</td>${punchOnly ? "" : `<td>${esc(i.type)}</td>`}<td>${statusBadge(i.status)}</td><td>${esc(i.priority || "")}</td><td>${esc(i.assignee || "")}</td>
          <td class="${overdue(i.dueDate, i.status) ? "warn-text" : ""}">${fmtDate(i.dueDate)}</td><td>${esc(i.location || "")}</td><td>${sh ? `<a href="#/sheet/${sh.id}/at/${Math.round(i.x)}/${Math.round(i.y)}">${esc(sh.number)}</a>` : "—"}</td></tr>`; }).join("")}
        </tbody></table>` : `<p class="muted">No ${punchOnly ? "punch items" : "issues"} match these filters.</p>`;
      $$("tr[data-id]", root).forEach((tr) => (tr.onclick = (e) => { if (e.target.closest("a,input")) return; issueForm(store.find("issues", tr.dataset.id)); }));
      $$("[data-done]", root).forEach((c) => (c.onchange = () => { const i = store.find("issues", c.dataset.done); setIssueStatus(i, c.checked ? "Closed" : "Open"); }));
    };
    draw();
    $("#fq", root).oninput = (e) => { issueFilter.q = e.target.value; draw(); };
    $("#fs", root).onchange = (e) => { issueFilter.status = e.target.value; draw(); };
    $("#ft", root) && ($("#ft", root).onchange = (e) => { issueFilter.type = e.target.value; draw(); });
    $("#fa", root).onchange = (e) => { issueFilter.assignee = e.target.value; draw(); };
    $("#newBtn", root).onclick = () => issueForm(null, { type: punchOnly ? "Punch" : "Issue" });
    $("#csvBtn", root).onclick = () => {
      const data = rows().map((i) => ({ Number: i.number, Type: i.type, Title: i.title, Description: i.description, Status: i.status, Priority: i.priority, Assignee: i.assignee, Due: i.dueDate, Location: i.location, Sheet: store.find("sheets", i.sheetId)?.number || "", Watchers: (i.watchers || []).join("; "), DelayDays: i.delayDays ?? "", CostIncrease: i.costImpact ?? "", CreatedBy: i.createdBy, Created: i.createdAt, Closed: i.closedAt || "" }));
      if (!data.length) return toast("Nothing to export", "warn");
      download(`${punchOnly ? "punch-list" : "issues"}-${today()}.csv`, toCSV(data), "text/csv"); store.event("export", { what: "issues_csv" }); toast("CSV downloaded", "ok");
    };
    $("#rptBtn", root).onclick = () => printReport(title, rows());
  }

  function setIssueStatus(i, status) {
    store.update("issues", i.id, { status, closedAt: status === "Closed" ? new Date().toISOString() : null }, `${i.type} #${i.number} → ${status}`);
    if (status === "Closed") store.event("issue_closed", { id: i.id, kind: i.type });
  }

  function issueForm(issue, preset = {}) {
    const isNew = !issue;
    const i = issue || { type: preset.type || "Issue", status: "Open", priority: "Medium", assignee: "", dueDate: "", title: "", description: "", location: "", sheetId: preset.sheetId || "", x: preset.x, y: preset.y, photoIds: [], comments: [], watchers: [], delayDays: "", costImpact: "" };
    const photos = (i.photoIds || []).map((id) => store.find("photos", id)).filter(Boolean);
    const { el } = modal({
      title: isNew ? `New ${i.type}` : `${i.type} #${i.number}`, wide: true, submitLabel: isNew ? "Create" : "Save",
      extraButtons: isNew ? "" : `<button type="button" class="btn btn-danger" id="delIss">Delete</button> ${i.sheetId ? `<a class="btn" href="#/sheet/${i.sheetId}/at/${Math.round(i.x || 0)}/${Math.round(i.y || 0)}" data-close>View on sheet</a>` : ""}`,
      body: `
        <div class="form-grid">
          <label class="span2">Title <input name="title" required data-label="Title" value="${esc(i.title)}" placeholder="Short description of the problem"></label>
          <label>Type <select name="type">${options(ISSUE_TYPES, i.type)}</select></label>
          <label>Status <select name="status">${options(ISSUE_STATUS, i.status)}</select></label>
          <label>Priority <select name="priority">${options(PRIORITY, i.priority)}</select></label>
          <label>Assigned to <select name="assignee"><option value="">— Unassigned —</option>${options(people(), i.assignee)}</select></label>
          <label>Due date <input type="date" name="dueDate" value="${esc(i.dueDate)}"></label>
          <label>Location / room <input name="location" value="${esc(i.location)}" placeholder="e.g. Roof Area B at RTU-3, north side"></label>
          <label>Sheet <select name="sheetId"><option value="">— none —</option>${sheetsSorted().map((s) => `<option value="${s.id}" ${s.id === i.sheetId ? "selected" : ""}>${esc(s.number)} – ${esc(s.title)}</option>`).join("")}</select></label>
          <label class="span2">Description <textarea name="description" rows="3">${esc(i.description)}</textarea></label>
          <div class="span2"><b>Watching</b> <span class="muted small">(people who follow this item and get its updates)</span><div class="watch-grid">${people().map((n) => `<label class="check"><input type="checkbox" name="watchers" value="${esc(n)}" ${(i.watchers || []).includes(n) ? "checked" : ""}> ${esc(n)}</label>`).join("")}</div></div>
          <label>Delay (days) <input type="number" name="delayDays" min="0" step="0.5" value="${esc(i.delayDays ?? "")}" placeholder="0"></label>
          <label>Cost increase ($) <input type="number" name="costImpact" min="0" step="0.01" value="${esc(i.costImpact ?? "")}" placeholder="0.00"></label>
        </div>
        <h3>Photos</h3>
        <div class="photo-strip" id="pstrip">${photos.map((p) => `<img src="${p.dataUrl}" data-pv="${p.id}" title="${esc(p.caption || "")}">`).join("")}<button type="button" class="btn" id="addPh">+ Add photo</button></div>
        ${isNew ? "" : `<h3>Comments</h3>
        <ul class="comments">${(i.comments || []).map((c) => `<li><b>${esc(c.by)}</b> <span class="muted">${fmtDateTime(c.at)}</span><br>${esc(c.text)}</li>`).join("") || "<li class='muted'>No comments yet.</li>"}</ul>
        <label>Add comment <textarea name="comment" rows="2" placeholder="Visible to everyone on the issue"></textarea></label>
        <p class="muted small">Created by ${esc(i.createdBy)} • ${fmtDateTime(i.createdAt)}${i.closedAt ? ` • Closed ${fmtDateTime(i.closedAt)}` : ""}</p>`}`,
      onSubmit: (f) => {
        const pending = el._pendingPhotos || [];
        const data = { title: f.title, type: f.type, status: f.status, priority: f.priority, assignee: f.assignee, dueDate: f.dueDate, location: f.location, description: f.description, sheetId: f.sheetId || null, watchers: f.watchers ? [].concat(f.watchers) : [], delayDays: f.delayDays ?? "", costImpact: f.costImpact ?? "" };
        if (isNew) {
          const rec = store.add("issues", { ...data, number: store.nextNumber("issues"), x: i.x ?? null, y: i.y ?? null, photoIds: pending, comments: [], createdBy: store.get().user.name, closedAt: f.status === "Closed" ? new Date().toISOString() : null }, `Created ${f.type} #${store.nextNumber("issues")}: ${f.title}`);
          pending.forEach((pid) => { const p = store.find("photos", pid); if (p) { p.issueId = rec.id; p.sheetId = p.sheetId || rec.sheetId; } });
          store.event("issue_created", { id: rec.id, kind: rec.type, pinned: rec.x != null });
          toast(`${rec.type} #${rec.number} created`, "ok");
        } else {
          const wasClosed = i.status === "Closed";
          if (f.comment && f.comment.trim()) i.comments.push({ by: store.get().user.name, at: new Date().toISOString(), text: f.comment.trim() }), store.event("comment", { id: i.id });
          i.photoIds = [...(i.photoIds || []), ...pending];
          store.update("issues", i.id, { ...data, closedAt: data.status === "Closed" ? i.closedAt || new Date().toISOString() : null }, `Updated ${i.type} #${i.number}`);
          if (!wasClosed && data.status === "Closed") store.event("issue_closed", { id: i.id, kind: data.type });
        }
        if (PT.viewer.current()) PT.viewer.refresh();
      },
    });
    el._pendingPhotos = [];
    $("#addPh", el).onclick = () => addPhoto({ sheetId: i.sheetId, x: i.x, y: i.y, issueId: issue?.id }, (p) => {
      el._pendingPhotos.push(p.id);
      $("#pstrip", el).insertBefore(h(`<img src="${p.dataUrl}">`), $("#addPh", el));
    });
    $$("[data-pv]", el).forEach((im) => (im.onclick = () => photoViewer(im.dataset.pv)));
    const del = $("#delIss", el);
    if (del) del.onclick = () => U.confirmBox(`Delete ${i.type} #${i.number}?`, () => { store.remove("issues", i.id, `Deleted ${i.type} #${i.number}`); el.remove(); PT.viewer.refresh(); });
  }

  /* ============ RFIs ============ */
  function rfis(root) {
    root.innerHTML = header("RFIs – Requests for Information", `<button class="btn btn-danger" id="delSel" hidden>🗑 Delete selected</button><button class="btn" id="ansBtn" title="Open the RFI answers file your instructor sent">⤒ Import instructor answers</button><button class="btn" id="csvBtn">⤓ Export CSV</button><button class="btn btn-primary" id="newBtn">+ New RFI</button>`) +
      `<p class="muted">Workflow: <b>Draft</b> → <b>Open</b> (sent, ball in court with the reviewer) → <b>Answered</b> → <b>Closed</b> (answer distributed to the field).</p><div id="tbl"></div>`;
    const list = store.list("rfis").sort((a, b) => b.number - a.number);
    $("#tbl", root).innerHTML = list.length ? `<table class="tbl click"><thead><tr><th style="width:34px"><input type="checkbox" id="selAll" title="Select all" aria-label="Select all"></th><th>RFI #</th><th>Subject</th><th>Status</th><th>Ball in court</th><th>Sent</th><th>Due</th><th>Cost?</th><th>Schedule?</th><th>Sheets</th></tr></thead><tbody>
      ${list.map((r) => `<tr data-id="${r.id}"><td class="selcell"><input type="checkbox" data-sel="${r.id}" aria-label="Select RFI-${r.number}"></td><td>RFI-${String(r.number).padStart(3, "0")}</td><td>${esc(r.subject)}</td><td>${statusBadge(r.status)}</td><td>${esc(r.status === "Answered" ? r.createdBy : r.assignedTo || "")}</td><td>${fmtDate(r.sentDate)}</td><td class="${overdue(r.dueDate, r.status) ? "warn-text" : ""}">${fmtDate(r.dueDate)}</td><td>${esc(r.costImpact)}</td><td>${esc(r.scheduleImpact)}</td><td>${(r.sheetIds || []).map((id) => store.find("sheets", id)?.number).filter(Boolean).join(", ")}</td></tr>`).join("")}
      </tbody></table>` : `<p class="muted">No RFIs yet.</p>`;
    $$("tr[data-id]", root).forEach((tr) => (tr.onclick = (e) => { if (e.target.closest(".selcell")) return; rfiForm(store.find("rfis", tr.dataset.id)); }));
    // bulk delete
    const picked = () => $$("input[data-sel]:checked", root).map((c) => c.dataset.sel);
    const upd = () => { const n = picked().length; const b = $("#delSel", root); b.hidden = !n; b.textContent = `🗑 Delete selected (${n})`; };
    $$("input[data-sel]", root).forEach((c) => (c.onchange = upd));
    $("#selAll", root) && ($("#selAll", root).onchange = (e) => { $$("input[data-sel]", root).forEach((c) => (c.checked = e.target.checked)); upd(); });
    $("#delSel", root).onclick = () => {
      const ids = picked(); if (!ids.length) return;
      U.confirmBox(`Delete ${ids.length} RFI${ids.length === 1 ? "" : "s"}? This can't be undone. RFIs you sent to your instructor are removed from their inbox too.`, () => {
        for (const id of ids) { const r = store.find("rfis", id); if (r) store.remove("rfis", id); }
        store.log(`Deleted ${ids.length} RFI${ids.length === 1 ? "" : "s"}`); toast(`Deleted ${ids.length} RFI${ids.length === 1 ? "" : "s"}`, "ok"); route();
      }, "Delete");
    };
    $("#newBtn", root).onclick = () => rfiForm(null);
    $("#ansBtn", root).onclick = importAnswers;
    $("#csvBtn", root).onclick = () => { download(`rfis-${today()}.csv`, toCSV(list.map((r) => ({ Number: r.number, Subject: r.subject, Status: r.status, AssignedTo: r.assignedTo, Sent: r.sentDate || "", Due: r.dueDate, Question: r.question, Answer: r.answer || "" }))), "text/csv"); store.event("export", { what: "rfi_csv" }); };
  }

  function importAnswers() {
    const inp = h(`<input type="file" accept=".json,application/json" hidden>`); document.body.appendChild(inp);
    inp.onchange = async () => { const f = inp.files[0]; inp.remove(); if (f) importAnswersText(await f.text()); };
    inp.click();
  }
  function importAnswersText(text) {
    try {
      const n = store.applyRfiAnswers(JSON.parse(text));
      toast(n ? `${n} RFI answer${n === 1 ? "" : "s"} received – open the RFI to read it` : "No new answers for your RFIs in that file", n ? "ok" : "warn");
      location.hash = "#/rfis"; route();
    } catch (e) { toast(e.message, "warn"); }
  }

  function rfiForm(rfi) {
    const isNew = !rfi;
    const r = rfi || { subject: "", question: "", suggestion: "", status: "Draft", assignedTo: "", dueDate: "", costImpact: "Unknown", scheduleImpact: "Unknown", sheetIds: [], answer: "" };
    // RFIs sent to the instructor are answered ONLY by the instructor (Instructor Dashboard) – apprentices can't write the answer.
    const toInstr = /rodarte|instructor/i.test(r.assignedTo || "") || (store.list("team").find((t) => t.name === r.assignedTo)?.role === "Instructor");
    const locked = toInstr && !store.isInstructor();
    const canAnswer = !isNew && !locked && (r.status === "Open" || r.status === "Answered");
    const statusChoices = locked && !r.answer ? RFI_STATUS.filter((s) => s !== "Answered") : RFI_STATUS;
    const { el } = modal({
      title: isNew ? "New RFI" : `RFI-${String(r.number).padStart(3, "0")}: ${r.subject}`, wide: true, submitLabel: "Save",
      extraButtons: isNew ? `<button type="button" class="btn" id="sendNow">Save & Send (Open)</button>` :
        (r.status === "Draft" ? `<button type="button" class="btn" id="sendNow">Send RFI (Open)</button>` : "") +
        (r.status === "Answered" ? `<button type="button" class="btn" id="closeNow">Close RFI</button>` : "") +
        `<button type="button" class="btn" id="printRfi">🖨 Print</button><button type="button" class="btn btn-danger" id="delRfi">Delete</button>`,
      body: `
        <div class="form-grid">
          <label class="span2">Subject <input name="subject" required data-label="Subject" value="${esc(r.subject)}"></label>
          <label class="span2">Question <textarea name="question" rows="4" required data-label="Question" placeholder="State the conflict clearly. Reference sheet, detail, spec section and location.">${esc(r.question)}</textarea></label>
          <label class="span2">Suggested solution <textarea name="suggestion" rows="2">${esc(r.suggestion)}</textarea></label>
          <label>Assigned to (reviewer) <select name="assignedTo"><option value="">—</option>${options(people(), r.assignedTo)}</select></label>
          <label>Response due <input type="date" name="dueDate" value="${esc(r.dueDate)}"></label>
          ${!isNew && r.status !== "Draft" ? `<label>Sent date <input type="date" name="sentDate" value="${esc(r.sentDate || "")}"></label>` : `<p class="muted small span2">The <b>sent date</b> is filled in automatically when you send the RFI.</p>`}
          <label>Cost impact <select name="costImpact">${options(["Unknown", "Yes", "No"], r.costImpact)}</select></label>
          <label>Schedule impact <select name="scheduleImpact">${options(["Unknown", "Yes", "No"], r.scheduleImpact)}</select></label>
          <label class="span2">Referenced sheets <select name="sheetIds" multiple size="4">${sheetsSorted().map((s) => `<option value="${s.id}" ${(r.sheetIds || []).includes(s.id) ? "selected" : ""}>${esc(s.number)} – ${esc(s.title)}</option>`).join("")}</select></label>
          ${!isNew ? `<label>Status <select name="status">${options(statusChoices, r.status)}</select></label>` : ""}
          ${locked && !isNew ? (r.answer ? `<div class="span2"><b>Official answer</b> <span class="muted small">(from ${esc(r.answeredBy || r.assignedTo)}${r.answeredAt ? ", " + fmtDateTime(r.answeredAt) : ""})</span><p class="answer-box">${esc(r.answer)}</p></div>` : `<p class="muted small span2">Waiting for ${esc(r.assignedTo)} to answer – the answer appears here by itself.</p>`)
            : canAnswer || r.answer ? `<label class="span2">Official answer <textarea name="answer" rows="3" placeholder="Reviewer's response">${esc(r.answer || "")}</textarea></label>` : ""}
        </div>
        ${!isNew ? `<h3>History</h3><ul class="comments">${(r.history || []).map((x) => `<li><span class="muted">${fmtDateTime(x.at)}</span> ${esc(x.text)}</li>`).join("") || "<li class='muted'>—</li>"}</ul>` : ""}`,
      onSubmit: (f, form) => saveRfi(r, f, isNew, form._action),
    });
    const act = (a) => { el.querySelector("form")._action = a; el.querySelector("form").requestSubmit(); };
    $("#sendNow", el) && ($("#sendNow", el).onclick = () => act("send"));
    $("#closeNow", el) && ($("#closeNow", el).onclick = () => act("close"));
    $("#printRfi", el) && ($("#printRfi", el).onclick = () => printRfi(r));
    $("#delRfi", el) && ($("#delRfi", el).onclick = () => U.confirmBox("Delete this RFI?", () => { store.remove("rfis", r.id, `Deleted RFI-${r.number}`); el.remove(); route(); }));
  }
  function saveRfi(r, f, isNew, action) {
    const data = { subject: f.subject, question: f.question, suggestion: f.suggestion, assignedTo: f.assignedTo, dueDate: f.dueDate, costImpact: f.costImpact, scheduleImpact: f.scheduleImpact, sheetIds: f.sheetIds ? [].concat(f.sheetIds) : [] };
    let status = f.status || r.status;
    if (action === "send") { if (!f.assignedTo) { toast("Assign a reviewer before sending", "warn"); return false; } status = "Open"; }
    if (f.sentDate !== undefined) data.sentDate = f.sentDate;
    if (status !== "Draft" && !(data.sentDate || r.sentDate)) data.sentDate = today();
    if (action === "close") status = "Closed";
    const toInstr = /rodarte|instructor/i.test(f.assignedTo || r.assignedTo || "") && !store.isInstructor();
    if (f.answer !== undefined && !(toInstr && !isNew)) data.answer = f.answer;
    if (toInstr && !r.answer && status === "Answered") status = r.status === "Answered" ? "Open" : r.status || "Open"; // only the instructor's answer makes it Answered
    if (data.answer && status === "Open") status = "Answered";
    const hist = (txt) => ({ at: new Date().toISOString(), text: `${store.get().user.name}: ${txt}` });
    if (isNew) {
      const n = store.nextNumber("rfis");
      const rec = store.add("rfis", { ...data, number: n, status, createdBy: store.get().user.name, history: [hist(`created (${status})`)] }, `Created RFI-${n}: ${f.subject}`);
      store.event("rfi_created", { id: rec.id, status });
    } else {
      const prev = r.status;
      r.history = r.history || [];
      if (prev !== status) r.history.push(hist(`${prev} → ${status}`));
      if (data.answer && data.answer !== (r.answer || "")) {
        r.history.push(hist("answered")); data.answeredBy = store.get().user.name; data.answeredAt = new Date().toISOString();
        // instructor answering in the app: the answer also goes straight to the apprentice's own app
        if (store.isInstructor() && r.createdBy && r.createdBy !== store.get().user.name && PT.rfiLive?.enabled())
          PT.rfiLive.sendAnswers([{ id: r.copiedFrom || r.id, answer: data.answer, answeredBy: data.answeredBy, answeredAt: data.answeredAt }]).catch(() => {});
      }
      store.update("rfis", r.id, { ...data, status }, `RFI-${r.number} ${prev !== status ? prev + " → " + status : "updated"}`);
      store.event("rfi_status", { id: r.id, status });
    }
    route();
  }

  /* ============ SUBMITTALS ============ */
  function submittals(root) {
    const list = store.list("submittals").sort((a, b) => String(a.number).localeCompare(String(b.number)));
    root.innerHTML = header("Submittals", `<button class="btn btn-primary" id="newBtn">+ New submittal</button>`) +
      `<p class="muted">Track product data, shop drawings and samples through review. Spec section numbers use CSI MasterFormat (Division 07 = Thermal &amp; Moisture Protection – roofing, waterproofing, flashing).</p>
      <table class="tbl click"><thead><tr><th>Number</th><th>Spec</th><th>Title</th><th>Type</th><th>Status</th><th>Ball in court</th><th>Due</th></tr></thead><tbody>
      ${list.map((s) => `<tr data-id="${s.id}"><td>${esc(s.number)}</td><td>${esc(s.specSection)}</td><td>${esc(s.title)}</td><td>${esc(s.type)}</td><td>${statusBadge(s.status)}</td><td>${esc(s.ballInCourt || "")}</td><td class="${overdue(s.dueDate, s.status) ? "warn-text" : ""}">${fmtDate(s.dueDate)}</td></tr>`).join("") || "<tr><td colspan=7 class='muted'>None yet</td></tr>"}
      </tbody></table>`;
    $$("tr[data-id]", root).forEach((tr) => (tr.onclick = () => subForm(store.find("submittals", tr.dataset.id))));
    $("#newBtn", root).onclick = () => subForm(null);
  }
  function subForm(s) {
    const isNew = !s; s = s || { number: "", specSection: "07 ", title: "", type: "Product Data", status: "Pending", ballInCourt: "", dueDate: "", notes: "" };
    const { el } = modal({
      title: isNew ? "New submittal" : `Submittal ${s.number}`, wide: true,
      extraButtons: isNew ? "" : `<button type="button" class="btn btn-danger" id="delSub">Delete</button>`,
      body: `<div class="form-grid">
        <label>Spec section <input name="specSection" value="${esc(s.specSection)}" required data-label="Spec section" placeholder="07 54 23"></label>
        <label>Submittal number <input name="number" value="${esc(s.number)}" placeholder="07 54 23-01"></label>
        <label class="span2">Title <input name="title" value="${esc(s.title)}" required data-label="Title"></label>
        <label>Type <select name="type">${options(["Product Data", "Shop Drawings", "Samples", "O&M Manual", "Warranty", "Test Report", "Certificate"], s.type)}</select></label>
        <label>Status <select name="status">${options(SUB_STATUS, s.status)}</select></label>
        <label>Ball in court <select name="ballInCourt"><option value="">—</option>${options(people(), s.ballInCourt)}</select></label>
        <label>Due <input type="date" name="dueDate" value="${esc(s.dueDate)}"></label>
        <label class="span2">Reviewer notes <textarea name="notes" rows="3">${esc(s.notes)}</textarea></label></div>`,
      onSubmit: (f) => {
        if (!f.number) f.number = `${f.specSection.trim()}-${String(store.list("submittals").filter((x) => x.specSection === f.specSection).length + 1).padStart(2, "0")}`;
        if (isNew) { store.add("submittals", f, `Created submittal ${f.number}`); store.event("submittal_created"); }
        else store.update("submittals", s.id, f, `Submittal ${s.number}: ${f.status}`);
        route();
      },
    });
    $("#delSub", el) && ($("#delSub", el).onclick = () => U.confirmBox("Delete submittal?", () => { store.remove("submittals", s.id); el.remove(); route(); }));
  }

  /* ============ PHOTOS ============ */
  function photos(root) {
    const list = store.list("photos").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    root.innerHTML = header("Photos", `<button class="btn btn-primary" id="addBtn">+ Add photos</button>`) +
      `<p class="muted">Tip: to pin a photo to a location, open a sheet and use the 📷 tool.</p>
      <div class="photo-grid">${list.map((p) => `<figure data-id="${p.id}"><img src="${p.dataUrl}" loading="lazy"><figcaption>${esc(p.caption || "Untitled")}<br><span class="muted small">${fmtDateTime(p.createdAt)} • ${esc(p.by || "")}${p.sheetId ? " • " + esc(store.find("sheets", p.sheetId)?.number || "") : ""}</span></figcaption></figure>`).join("") || "<p class='muted'>No photos yet.</p>"}</div>`;
    $$("figure[data-id]", root).forEach((f) => (f.onclick = () => photoViewer(f.dataset.id)));
    $("#addBtn", root).onclick = () => addPhoto({}, () => route());
  }

  function addPhoto(ctx = {}, cb) {
    const { el: pick } = modal({
      title: ctx.x != null ? "Add a photo here" : "Add a photo",
      body: `<div class="row gap" style="flex-wrap:wrap"><button type="button" class="btn btn-primary" data-src="camera">📷 Take a photo</button><button type="button" class="btn" data-src="library">🖼 Choose from photos / files</button></div>
        <p class="muted small">For practice, any picture works.</p>`,
    });
    $$("[data-src]", pick).forEach((b) => (b.onclick = () => { const cam = b.dataset.src === "camera"; pick.remove(); openPicker(cam); }));
    function openPicker(camera) {
    const inp = h(`<input type="file" accept="image/*" ${camera ? 'capture="environment"' : ""} multiple hidden>`);
    document.body.appendChild(inp);
    inp.onchange = async () => {
      const files = [...inp.files]; inp.remove(); if (!files.length) return;
      const shots = [];
      for (const f of files) shots.push((await U.shrinkImage(await U.readFileAsDataURL(f), 1400, 0.8)).dataUrl);
      modal({
        title: `Add ${shots.length} photo(s)`, body: `<div class="photo-strip">${shots.map((s) => `<img src="${s}">`).join("")}</div>
          <label>Caption <input name="caption" placeholder="What does this show? e.g. RD-2 clamping ring before strainer set"></label>
          <label>Tags <input name="tags" placeholder="flashing, seam, drain, before-cover, as-built"></label>`,
        submitLabel: "Save",
        onSubmit: (f) => {
          shots.forEach((d, k) => {
            const p = store.add("photos", { dataUrl: d, caption: f.caption, tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean), sheetId: ctx.sheetId || null, x: ctx.x != null ? ctx.x + k * 30 : null, y: ctx.y ?? null, issueId: ctx.issueId || null, by: store.get().user.name }, "Added photo" + (f.caption ? ": " + f.caption : ""));
            if (ctx.issueId) { const i = store.find("issues", ctx.issueId); if (i && !cb) i.photoIds.push(p.id); }
            store.event("photo_added", { pinned: ctx.x != null, issue: !!ctx.issueId });
            cb && cb(p);
          });
          PT.viewer.refresh();
        },
      });
    };
    inp.click();
    }
  }

  function photoViewer(id) {
    const p = store.find("photos", id); if (!p) return;
    const sh = p.sheetId && store.find("sheets", p.sheetId);
    const { el } = modal({
      title: p.caption || "Photo", wide: true,
      body: `<img class="photo-big" src="${p.dataUrl}"><p class="muted">${fmtDateTime(p.createdAt)} • ${esc(p.by || "")} ${(p.tags || []).map((t) => `<span class="badge">${esc(t)}</span>`).join(" ")}</p>
        <label>Caption <input name="caption" value="${esc(p.caption || "")}"></label>
        ${sh ? `<p><a href="#/sheet/${sh.id}/at/${Math.round(p.x)}/${Math.round(p.y)}" data-close>View on ${esc(sh.number)}</a></p>` : ""}`,
      extraButtons: `<button type="button" class="btn" id="mkPh">✏️ Mark up</button><button type="button" class="btn btn-danger" id="delPh">Delete</button><a class="btn" download="photo-${id}.jpg" href="${p.dataUrl}">⤓ Download</a>`,
      onSubmit: (f) => { store.update("photos", id, { caption: f.caption }); route(); },
    });
    $("#mkPh", el).onclick = () => { el.remove(); photoMarkup(id); };
    $("#delPh", el).onclick = () => U.confirmBox("Delete photo?", () => { store.remove("photos", id, "Deleted photo"); store.list("issues").forEach((i) => (i.photoIds = (i.photoIds || []).filter((x) => x !== id))); el.remove(); route(); PT.viewer.refresh(); });
  }

  /* Draw on a photo: freehand pen in a few colors, undo, save. The original is kept so it can be restored. */
  function photoMarkup(id) {
    const p = store.find("photos", id); if (!p) return;
    const { el } = modal({
      title: "Mark up photo", wide: true,
      body: `<div class="row gap" style="flex-wrap:wrap;margin-bottom:6px">${["#e03131", "#f08c00", "#ffd43b", "#1f6fd1", "#ffffff", "#000000"].map((c, k) => `<button type="button" class="swatch ${k ? "" : "on"}" data-c="${c}" style="background:${c}"></button>`).join("")}
          <button type="button" class="btn btn-sm" id="pmUndo">↶ Undo</button>${p.original ? '<button type="button" class="btn btn-sm" id="pmOrig">Restore original</button>' : ""}</div>
        <div style="position:relative;touch-action:none"><canvas id="pmCan" style="width:100%;height:auto;display:block;border-radius:6px;touch-action:none"></canvas></div>
        <p class="muted small">Draw with your finger or the mouse. Circle the problem, add an arrow, then Save.</p>`,
      submitLabel: "Save markup",
      onSubmit: () => {
        const url = can.toDataURL("image/jpeg", 0.85);
        store.update("photos", id, { dataUrl: url, original: p.original || p.dataUrl, markedUp: true });
        store.event("photo_markup", {}); toast("Photo markup saved", "ok"); route(); PT.viewer.refresh();
      },
    });
    const can = $("#pmCan", el), ctx = can.getContext("2d"), img = new Image();
    let color = "#e03131", strokes = [], cur = null;
    const redraw = () => { ctx.drawImage(img, 0, 0, can.width, can.height); for (const st of strokes) { ctx.strokeStyle = st.c; ctx.lineWidth = st.w; ctx.lineCap = ctx.lineJoin = "round"; ctx.beginPath(); st.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); } };
    img.onload = () => { const k = Math.min(1, 1600 / img.naturalWidth); can.width = Math.round(img.naturalWidth * k); can.height = Math.round(img.naturalHeight * k); redraw(); };
    img.src = p.dataUrl;
    const pt = (e) => { const r = can.getBoundingClientRect(); return [(e.clientX - r.left) * can.width / r.width, (e.clientY - r.top) * can.height / r.height]; };
    can.onpointerdown = (e) => { e.preventDefault(); can.setPointerCapture(e.pointerId); cur = { c: color, w: Math.max(4, can.width / 200), pts: [pt(e)] }; strokes.push(cur); redraw(); };
    can.onpointermove = (e) => { if (!cur) return; cur.pts.push(pt(e)); redraw(); };
    can.onpointerup = can.onpointercancel = () => { cur = null; };
    $$(".swatch", el).forEach((b) => (b.onclick = () => { color = b.dataset.c; $$(".swatch", el).forEach((x) => x.classList.toggle("on", x === b)); }));
    $("#pmUndo", el).onclick = () => { strokes.pop(); redraw(); };
    $("#pmOrig", el) && ($("#pmOrig", el).onclick = () => U.confirmBox("Put the original photo back (removes all markup)?", () => { store.update("photos", id, { dataUrl: p.original, original: null, markedUp: false }); el.remove(); route(); toast("Original photo restored", "ok"); }));
  }

  /* ============ DAILY REPORTS / FORMS ============ */
  const FORM_TYPES = ["Daily Report", "Time Sheet", "Daily Safety Inspection", "Pre-Task Plan (JHA)", "Toolbox Talk", "Inspection Request"];
  // Daily Safety Inspection checklist (Cal/OSHA roofing items). Each item: OK / Not OK / N/A + a note.
  const SAFETY_ITEMS = [
    "Tailgate safety meeting held and signed",
    "PPE worn: hard hat, safety glasses, gloves, long sleeves, boots",
    "Fall protection: warning lines set, safety monitor at edge work (Cal/OSHA §1730)",
    "Ladders tied off and 3 ft above the landing",
    "Roof openings, skylights and holes covered and marked",
    "Hazardous material areas (asbestos, etc.) marked off and respected",
    "Material stored away from the roof edge and tied down",
    "Hoist / lift area barricaded below",
    "Heat illness: water, shade, cool-down breaks (Cal/OSHA §3395)",
    "Fire extinguisher and SDS at the access point",
    "Cords and tools in good shape, GFCI in use",
    "Public and building occupants protected below",
    "Housekeeping: debris cleared, drains open at end of day",
  ];
  const JHA_COLS = [["step", "Job step (e.g. Tear-off, Area 1)"], ["hazard", "Hazard (what can hurt someone)"], ["control", "Control (how you prevent it)"]];
  const CLASSIFICATIONS = ["Foreman", "Journeyman", "Apprentice – 1st period", "Apprentice – 2nd period", "Apprentice – 3rd period", "Apprentice – 4th period", "Apprentice – 5th period", "Apprentice – 6th period", "Kettle / Hoist Operator", "Pre-apprentice / Helper"];
  const hrsOf = (w) => { if (w.hours !== "" && w.hours != null && !isNaN(+w.hours)) return +w.hours; const t = (x) => { const m = /^(\d{1,2}):(\d{2})/.exec(x || ""); return m ? +m[1] + m[2] / 60 : null; }; const a = t(w.start), b = t(w.end); return a != null && b != null ? Math.max(0, Math.round((b - a - (+w.lunch || 0) / 60) * 100) / 100) : 0; };
  const tsHours = (r) => (r.workers || []).reduce((s, w) => s + hrsOf(w), 0);
  const reportSummary = (r) => r.type === "Time Sheet" ? `${(r.workers || []).length} worker(s) • ${tsHours(r)} hrs`
    : r.type === "Daily Safety Inspection" ? `${(r.checks || []).filter((c) => c.result === "OK").length} OK, ${(r.checks || []).filter((c) => c.result === "Not OK").length} not OK${r.area ? " • " + r.area : ""}`
    : r.type === "Pre-Task Plan (JHA)" ? `${r.task || ""} • ${(r.jha || []).length} step(s)`.slice(0, 70)
    : (r.workPerformed || r.topic || r.task || "").slice(0, 70);
  function reports(root) {
    const list = store.list("reports").sort((a, b) => b.date.localeCompare(a.date));
    root.innerHTML = header("Daily Reports, Time Sheets & Forms", FORM_TYPES.map((t, k) => `<button class="btn ${k ? "" : "btn-primary"}" data-new="${t}">+ ${t}</button>`).join("")) +
      `<table class="tbl click"><thead><tr><th>Date</th><th>Type</th><th>Summary</th><th>Crew</th><th>Status</th><th>By</th></tr></thead><tbody>
      ${list.map((r) => `<tr data-id="${r.id}"><td>${fmtDate(r.date)}</td><td>${esc(r.type)}</td><td>${esc(reportSummary(r))}${(r.photoIds || []).length ? ` 📷${r.photoIds.length}` : ""}</td><td>${r.type === "Time Sheet" ? (r.workers || []).length : (r.crew || []).reduce((s, c) => s + (+c.count || 0), 0)}</td><td>${statusBadge(r.status)}</td><td>${esc(r.createdBy)}</td></tr>`).join("") || "<tr><td colspan=6 class='muted'>No reports yet.</td></tr>"}
      </tbody></table>`;
    $$("[data-new]", root).forEach((b) => (b.onclick = () => reportForm(null, b.dataset.new)));
    $$("tr[data-id]", root).forEach((tr) => (tr.onclick = () => reportForm(store.find("reports", tr.dataset.id))));
  }

  function crewRows(crew) {
    return (crew.length ? crew : [{ trade: "", company: "", count: "", hours: "" }]).map((c) => `<tr><td><input name="c_trade" value="${esc(c.trade)}" placeholder="Roofer JW / Apprentice"></td><td><input name="c_company" value="${esc(c.company)}"></td><td><input name="c_count" type="number" min="0" value="${esc(c.count)}" style="width:5em"></td><td><input name="c_hours" type="number" min="0" step="0.5" value="${esc(c.hours)}" style="width:5em"></td></tr>`).join("");
  }

  function logRows(prefix, cols, rows) {
    return (rows.length ? rows : [{}]).map((row) => `<tr>${cols.map(([k, ph, w, t]) => `<td><input name="${prefix}_${k}" ${t ? `type="${t}"` : ""} value="${esc(row[k] ?? "")}" placeholder="${esc(ph)}" ${w ? `style="width:${w}"` : ""}></td>`).join("")}</tr>`).join("");
  }
  const MAT_COLS = [["material", "e.g. 60-mil TPO white, 10'×100' rolls"], ["qty", "12", "5em"], ["unit", "rolls", "6em"], ["supplier", "Supplier / delivery ticket #"], ["use", "Where used / notes"]];
  const EQ_COLS = [["name", "e.g. Hot-air robotic welder"], ["qty", "1", "4em"], ["hours", "8", "5em"], ["notes", "Owned / rented, condition, fuel…"]];
  const TS_COLS = [["name", "Worker name"], ["classification", "Journeyman / Apprentice – 2nd period"], ["start", "", "7em", "time"], ["end", "", "7em", "time"], ["lunch", "30", "4.5em"], ["hours", "auto", "5em"], ["costCode", "Cost code / task (e.g. 07 54 23 – TPO field)"]];
  const readLog = (f, prefix, cols) => {
    const arr = (v) => (v === undefined ? [] : [].concat(v));
    const got = cols.map(([k]) => arr(f[`${prefix}_${k}`]));
    cols.forEach(([k]) => delete f[`${prefix}_${k}`]);
    return got[0].map((_, n) => Object.fromEntries(cols.map(([k], c) => [k, got[c][n] ?? ""]))).filter((row) => Object.values(row).some((v) => String(v).trim()));
  };
  const logTable = (id, heads, rows, btn) => `<table class="tbl" id="${id}"><thead><tr>${heads.map((x) => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table><button type="button" class="btn btn-sm" data-addrow="${id}">+ Row</button>`;

  function reportForm(r, type) {
    const isNew = !r; r = r || { type, date: today(), status: "Draft", crew: [], attendees: "" };
    type = r.type;
    let fields = "";
    if (type === "Daily Report") fields = `
      <div class="form-grid">
        <label>Weather <select name="weather">${options(WEATHER, r.weather)}</select></label>
        <div class="row gap"><label>High °F <input name="tempHigh" type="number" value="${esc(r.tempHigh || "")}"></label><label>Low °F <input name="tempLow" type="number" value="${esc(r.tempLow || "")}"></label></div>
      </div>
      <h3>Manpower</h3>
      <table class="tbl" id="crewTbl"><thead><tr><th>Trade / classification</th><th>Company</th><th>#</th><th>Hours</th></tr></thead><tbody>${crewRows(r.crew || [])}</tbody></table>
      <button type="button" class="btn btn-sm" id="addCrew">+ Row</button>
      <h3>Work log</h3>
      <label>Work performed <span class="muted small">(areas, grid lines, quantities installed, what was finished)</span><textarea name="workPerformed" rows="4" required data-label="Work performed">${esc(r.workPerformed || "")}</textarea></label>
      <h3>Material log</h3>
      ${logTable("matTbl", ["Material", "Qty", "Unit", "Supplier / ticket", "Where used / notes"], logRows("m", MAT_COLS, r.materials || []))}
      <h3>Equipment log</h3>
      ${logTable("eqTbl", ["Equipment", "Qty", "Hours used", "Notes"], logRows("e", EQ_COLS, r.equipmentLog?.length ? r.equipmentLog : r.equipment ? [{ name: r.equipment }] : []))}
      <label>Delays / problems <textarea name="delays" rows="2">${esc(r.delays || "")}</textarea></label>
      <label>Safety observations / incidents <textarea name="safety" rows="2">${esc(r.safety || "")}</textarea></label>
      <label>Visitors / inspections <input name="visitors" value="${esc(r.visitors || "")}"></label>
      <label>Notes <span class="muted small">(anything else about the work today – conditions, coordination, what's next)</span><textarea name="notes" rows="3">${esc(r.notes || "")}</textarea></label>
      <h3>Photos</h3>
      <div class="photo-strip" id="rpStrip">${photoStrip(r.photoIds)}<button type="button" class="btn" id="rpAddPh">+ Add photo</button></div>`;
    else if (type === "Time Sheet") fields = `
      <div class="form-grid"><label>Foreman / submitted by <input name="foreman" value="${esc(r.foreman || store.get().user.name)}"></label><label>Job / area <input name="jobArea" value="${esc(r.jobArea || "")}" placeholder="e.g. Roof Area A"></label></div>
      <p class="muted small">Enter start/end and lunch (minutes) – hours are figured for you – or type the hours.</p>
      ${logTable("tsTbl", ["Worker", "Classification", "Start", "End", "Lunch (min)", "Hours", "Cost code / task"], logRows("w", TS_COLS, r.workers || []))}
      <datalist id="clsList">${CLASSIFICATIONS.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
      <p><b>Total hours: <span id="tsTotal">${tsHours(r)}</span></b></p>
      <label>Notes <textarea name="notes" rows="2">${esc(r.notes || "")}</textarea></label>`;
    else if (type === "Daily Safety Inspection") {
      const prev = Object.fromEntries((r.checks || []).map((c) => [c.item, c]));
      const items = [...SAFETY_ITEMS, ...(r.checks || []).map((c) => c.item).filter((x) => !SAFETY_ITEMS.includes(x))];
      fields = `
      <div class="form-grid"><label>Inspected by <input name="inspector" value="${esc(r.inspector || store.get().user.name)}"></label><label>Area / building <input name="area" value="${esc(r.area || "")}" placeholder="e.g. Building 20 roof"></label></div>
      <table class="tbl" id="siTbl"><thead><tr><th>Checklist item</th><th>Result</th><th>Note / what was fixed</th></tr></thead><tbody>
      ${items.map((it) => `<tr><td><input type="hidden" name="s_item" value="${esc(it)}">${esc(it)}</td><td><select name="s_result">${options(["", "OK", "Not OK", "N/A"], prev[it]?.result || "")}</select></td><td><input name="s_note" value="${esc(prev[it]?.note || "")}"></td></tr>`).join("")}
      </tbody></table>
      <label>Corrective actions <span class="muted small">(anything Not OK: what was done, by whom)</span><textarea name="corrective" rows="2">${esc(r.corrective || "")}</textarea></label>
      <label>Notes <textarea name="notes" rows="2">${esc(r.notes || "")}</textarea></label>
      <h3>Photos</h3>
      <div class="photo-strip" id="rpStrip">${photoStrip(r.photoIds)}<button type="button" class="btn" id="rpAddPh">+ Add photo</button></div>`;
    }
    else if (type === "Toolbox Talk") fields = `
      <label>Topic <input name="topic" required data-label="Topic" value="${esc(r.topic || "")}" placeholder="Lockout / Tagout"></label>
      <label>Presented by <input name="presenter" value="${esc(r.presenter || store.get().user.name)}"></label>
      <label>Key points discussed <textarea name="points" rows="4">${esc(r.points || "")}</textarea></label>
      <label>Attendees (one per line) <textarea name="attendees" rows="4">${esc(r.attendees || "")}</textarea></label>`;
    else if (type === "Pre-Task Plan (JHA)") fields = `
      <label>Task <input name="task" required data-label="Task" value="${esc(r.task || "")}" placeholder="Heat-weld TPO flashing at RTU-1 curb"></label>
      <label>Location <input name="location" value="${esc(r.location || "")}"></label>
      <p class="muted small">One row for each step of the job. Add rows until every step, hazard and control is listed.</p>
      ${logTable("jhaTbl", ["Step", "Hazard", "Control"], logRows("j", JHA_COLS, r.jha?.length ? r.jha : [{}, {}, {}, {}, {}]))}
      <label>PPE required <input name="ppe" value="${esc(r.ppe || "Hard hat, safety glasses, gloves, harness & lanyard outside warning line, heat-resistant gloves at welder")}"></label>
      <label>Crew sign-off (one per line) <textarea name="attendees" rows="3">${esc(r.attendees || "")}</textarea></label>`;
    else fields = `
      <label>Inspection type <select name="inspType">${options(["Deck inspection", "Insulation / tapered layout", "Mid-roof manufacturer inspection", "Below-grade WP before backfill", "Flood test (elevator pit)", "Final / warranty inspection"], r.inspType)}</select></label>
      <label>Area / scope <input name="task" value="${esc(r.task || "")}" required data-label="Area / scope"></label>
      <label>Requested date <input type="date" name="reqDate" value="${esc(r.reqDate || "")}"></label>
      <label>Result <select name="result">${options(["Pending", "Passed", "Partial", "Correction notice"], r.result)}</select></label>
      <label>Inspector notes <textarea name="notes" rows="3">${esc(r.notes || "")}</textarea></label>`;
    const { el } = modal({
      title: `${type} – ${fmtDate(r.date)}`, wide: true, submitLabel: "Save draft",
      extraButtons: `<button type="button" class="btn btn-primary" id="submitRpt">Submit</button>${isNew ? "" : `<button type="button" class="btn" id="printRpt">🖨 Print</button><button type="button" class="btn btn-danger" id="delRpt">Delete</button>`}`,
      body: `<label>Date <input type="date" name="date" value="${esc(r.date)}"></label>${fields}`,
      onSubmit: (f, form) => {
        const arr = (v) => (v === undefined ? [] : [].concat(v));
        const rec = { ...f, type };
        if (f.c_trade !== undefined) {
          const t = arr(f.c_trade), co = arr(f.c_company), n = arr(f.c_count), hr = arr(f.c_hours);
          rec.crew = t.map((x, k) => ({ trade: x, company: co[k], count: n[k], hours: hr[k] })).filter((c) => c.trade || c.count);
          ["c_trade", "c_company", "c_count", "c_hours"].forEach((k) => delete rec[k]);
        }
        if (type === "Daily Report" || type === "Daily Safety Inspection") rec.photoIds = [...(r.photoIds || []), ...(el._pendingPhotos || [])];
        if (type === "Daily Safety Inspection") {
          const it = arr(f.s_item), res = arr(f.s_result), nt = arr(f.s_note);
          rec.checks = it.map((x, k) => ({ item: x, result: res[k] || "", note: nt[k] || "" }));
          ["s_item", "s_result", "s_note"].forEach((k) => delete rec[k]);
        }
        if (type === "Daily Report") {
          rec.materials = readLog(rec, "m", MAT_COLS);
          rec.equipmentLog = readLog(rec, "e", EQ_COLS);
          rec.equipment = rec.equipmentLog.map((x) => `${x.name}${x.qty ? ` (${x.qty})` : ""}`).join(", ");
        }
        if (type === "Time Sheet") rec.workers = readLog(rec, "w", TS_COLS).map((w) => ({ ...w, hours: hrsOf(w) }));
        if (f.j_step !== undefined) rec.jha = readLog(rec, "j", JHA_COLS);
        rec.status = form._submit ? "Submitted" : (r.status || "Draft");
        if (isNew) store.add("reports", { ...rec, createdBy: store.get().user.name }, `Created ${type} for ${rec.date}`);
        else store.update("reports", r.id, rec, `Updated ${type} for ${rec.date}`);
        if (isNew && rec.photoIds) rec.photoIds.forEach((pid) => { const p = store.find("photos", pid); if (p) p.reportDate = rec.date; });
        if (rec.status === "Submitted") store.event("report_submitted", { kind: type, crew: (rec.crew || []).length, attendees: (rec.attendees || "").split("\n").filter((x) => x.trim()).length });
        route();
      },
    });
    el._pendingPhotos = [];
    const rp = $("#rpAddPh", el);
    if (rp) rp.onclick = () => addPhoto({}, (p) => { el._pendingPhotos.push(p.id); rp.before(h(`<img src="${p.dataUrl}">`)); });
    $$("[data-pv]", el).forEach((im) => (im.onclick = () => photoViewer(im.dataset.pv)));
    const COLS = { matTbl: ["m", MAT_COLS], eqTbl: ["e", EQ_COLS], tsTbl: ["w", TS_COLS], jhaTbl: ["j", JHA_COLS] };
    const wireCls = () => $$("input[name=w_classification]", el).forEach((x) => x.setAttribute("list", "clsList"));
    wireCls();
    $$("[data-addrow]", el).forEach((b) => (b.onclick = () => { const [px, cols] = COLS[b.dataset.addrow]; $(`#${b.dataset.addrow} tbody`, el).insertAdjacentHTML("beforeend", logRows(px, cols, [{}])); wireCls(); }));
    const tsT = $("#tsTbl", el);
    if (tsT) tsT.oninput = () => {
      const rows = $$("tbody tr", tsT).map((tr) => Object.fromEntries(TS_COLS.map(([k]) => [k, $(`[name=w_${k}]`, tr).value])));
      $("#tsTotal", el).textContent = rows.reduce((s, w) => s + hrsOf(w), 0);
    };
    const addCrew = $("#addCrew", el);
    if (addCrew) addCrew.onclick = () => $("#crewTbl tbody", el).insertAdjacentHTML("beforeend", crewRows([{ trade: "", company: "", count: "", hours: "" }]));
    $("#submitRpt", el).onclick = () => { const form = el.querySelector("form"); form._submit = true; form.requestSubmit(); };
    $("#printRpt", el) && ($("#printRpt", el).onclick = () => printForm(r));
    $("#delRpt", el) && ($("#delRpt", el).onclick = () => U.confirmBox("Delete this report?", () => { store.remove("reports", r.id); el.remove(); route(); }));
  }

  /* ============ DOCUMENTS ============ */
  let docFolder = "";
  function documents(root) {
    const list = store.list("docs");
    const folders = [...new Set(list.map((d) => d.folder))].sort();
    const shown = list.filter((d) => !docFolder || d.folder === docFolder);
    root.innerHTML = header("Documents & Specs", `<button class="btn" id="rcDocs" title="Reedley College specs, Addendum No. 01, appendix and bid documents">🏫 Load Reedley College documents</button> <button class="btn btn-primary" id="upBtn">⤒ Upload file</button>`) + `
      <div class="doc-layout">
        <nav class="folders"><a href="#" data-f="" class="${!docFolder ? "on" : ""}">📁 All files</a>${folders.map((f) => `<a href="#" data-f="${esc(f)}" class="${docFolder === f ? "on" : ""}">📁 ${esc(f)}</a>`).join("")}</nav>
        <div><input type="search" id="dq" placeholder="Search inside documents (e.g. mounting height)…">
        <ul class="doc-list" id="dl"></ul></div>
      </div>`;
    const draw = (q = "") => {
      q = q.toLowerCase();
      $("#dl", root).innerHTML = shown.filter((d) => !q || d.name.toLowerCase().includes(q) || (d.content || "").toLowerCase().includes(q)).map((d) => {
        let hit = "";
        if (q && d.content) { const i = d.content.toLowerCase().indexOf(q); if (i >= 0) hit = `<div class="small muted">…${esc(d.content.slice(Math.max(0, i - 40), i + 60))}…</div>`; }
        return `<li data-id="${d.id}"><span>${d.kind === "text" ? "📄" : d.kind === "pdf" ? "📕" : "🖼"}</span><div><b>${esc(d.name)}</b><div class="small muted">${esc(d.folder)} • ${fmtDate(d.uploadedAt)}</div>${hit}</div></li>`;
      }).join("") || "<li class='muted'>No documents.</li>";
      $$("li[data-id]", root).forEach((li) => (li.onclick = () => docViewer(store.find("docs", li.dataset.id), q)));
    };
    draw();
    $("#dq", root).oninput = (e) => draw(e.target.value);
    $$("[data-f]", root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); docFolder = a.dataset.f; documents(root); }));
    $("#rcDocs", root).onclick = () => loadReedleyDocs();
    $("#upBtn", root).onclick = () => chooseProject("Upload to which project?", "Choose file…", () => {
      const inp = h(`<input type="file" hidden>`); document.body.appendChild(inp);
      inp.onchange = async () => {
        const f = inp.files[0]; inp.remove(); if (!f) return;
        if (f.size > 8e6) return toast("File too large for the practice app (8 MB max)", "warn");
        const isText = /^text\/|json|csv/.test(f.type) || /\.(txt|md|csv)$/i.test(f.name);
        const rec = { name: f.name, kind: isText ? "text" : f.type === "application/pdf" ? "pdf" : "file", uploadedAt: new Date().toISOString(), uploadedBy: store.get().user.name };
        if (isText) rec.content = await f.text(); else rec.dataUrl = await U.readFileAsDataURL(f);
        modal({ title: "Upload to folder", body: `<label>Folder <input name="folder" list="fl" value="${esc(docFolder || "General")}"><datalist id="fl">${[...new Set([...folders, "Materials", "Material Specs & Brochures", "Specifications", "Submittals"])].map((x) => `<option value="${esc(x)}">`).join("")}</datalist></label>`, onSubmit: (v) => { store.add("docs", { ...rec, folder: v.folder || "General" }, `Uploaded ${f.name}`); store.event("doc_uploaded", { folder: v.folder || "General" }); route(); } });
      };
      inp.click();
    });
  }
  function docViewer(d, q = "") {
    let body;
    if (d.kind === "text") {
      let txt = esc(d.content);
      if (q) txt = txt.replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => `<mark>${m}</mark>`);
      body = `<pre class="doc-text">${txt}</pre>`;
    } else if (d.notSynced && !d.dataUrl) body = `<p>This file is on <b>${esc(d.uploadedBy || "a teammate")}</b>'s device. It is too big for live sync (${Math.round((d.size || 0) / 1e5) / 10} MB), so only its name was shared. It still counts for the team. To see it here, ask ${esc(d.uploadedBy || "them")} for a team file.</p>`;
    else if (d.url) body = `<p><a class="btn btn-primary" href="${esc(d.url)}" target="_blank" rel="noopener">Open the PDF (new tab – best on a tablet)</a></p><iframe class="doc-frame" src="${esc(d.url)}"></iframe>`;
    else if (d.kind === "pdf") body = `<iframe class="doc-frame" src="${d.dataUrl}"></iframe>`;
    else if (/^data:image/.test(d.dataUrl)) body = `<img class="photo-big" src="${d.dataUrl}">`;
    else body = `<p>Preview not available. <a download="${esc(d.name)}" href="${d.dataUrl}">Download</a></p>`;
    const { el } = modal({ title: d.name, wide: true, body, cancelLabel: "Close", extraButtons: `<button type="button" class="btn btn-danger" id="delDoc">Delete</button>` });
    store.event("doc_open", { id: d.id });
    $("#delDoc", el).onclick = () => U.confirmBox("Delete document?", () => { store.remove("docs", d.id, `Deleted ${d.name}`); el.remove(); route(); });
  }

  /* ============ TEAM ============ */
  function team(root) {
    const list = store.list("team");
    root.innerHTML = header("Team", `<button class="btn btn-primary" id="addBtn">+ Invite member</button>`) + `<p class="note-made-up">ⓘ ${esc(PT.roster.NOTE)}</p>` +
      [["Project team", list.filter((t) => t.role !== "Apprentice")], [`Class roster – ${PT.roster.CLASS}`, list.filter((t) => t.role === "Apprentice").sort((a, b) => (a.no ?? 99) - (b.no ?? 99) || a.name.localeCompare(b.name))]].filter(([, l]) => l.length).map(([title, l]) =>
        `<h2 class="team-h">${esc(title)} <span class="muted small">(${l.length})</span></h2><div class="team-grid">${l.map((t) => `<div class="card person" data-id="${t.id}"><div class="avatar">${U.initials(t.name)}</div><div><b>${t.no ? `<span class="roster-no">#${t.no}</span> ` : ""}${esc(t.name)}</b><div>${esc(t.role)}</div><div class="muted small">${esc(t.company)}</div><div class="small">${t.email ? `<a href="mailto:${esc(t.email)}">${esc(t.email)}</a>` : ""} ${t.phone ? `<a href="tel:${esc(t.phone)}">${esc(t.phone)}</a>` : ""}</div></div></div>`).join("")}</div>`).join("");
    $$(".person", root).forEach((c) => (c.onclick = () => teamForm(store.find("team", c.dataset.id))));
    $("#addBtn", root).onclick = () => teamForm(null);
  }
  function teamForm(t) {
    const isNew = !t; t = t || { name: "", role: "Journeyman", company: "", email: "", phone: "" };
    const { el } = modal({
      title: isNew ? "Invite team member" : t.name,
      extraButtons: isNew ? "" : `<button type="button" class="btn btn-danger" id="delT">Remove</button>`,
      body: `<div class="form-grid"><label>Name <input name="name" required data-label="Name" value="${esc(t.name)}"></label>
        <label>Role <select name="role">${options(["Apprentice", "Journeyman", "Kettle / Hoist Operator", "Foreman", "General Foreman", "Superintendent", "Project Manager", "Project Engineer", "Architect", "Roof Consultant", "Manufacturer's Rep", "Inspector", "Instructor", "Owner Rep"], t.role)}</select></label>
        <label>Company <span class="row gap"><input name="company" list="coList2" value="${esc(t.company)}" style="flex:1"><button type="button" class="btn btn-sm" id="tRndCo" title="Random practice company">🎲</button></span></label>
        <datalist id="coList2">${PT.roster.COMPANIES.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
        <label>Email <span class="row gap"><input type="email" name="email" value="${esc(t.email)}" style="flex:1"><button type="button" class="btn btn-sm" id="tRndEm" title="Make a practice e-mail">🎲</button></span></label>
        <label>Phone <input name="phone" value="${esc(t.phone)}"></label></div>`,
      onSubmit: (f) => { if (isNew) { store.add("team", f, `Added ${f.name} to the team`); store.event("team_add"); } else store.update("team", t.id, f); route(); },
    });
    const tf = el.querySelector("form");
    $("#tRndCo", el).onclick = () => (tf.elements.company.value = PT.roster.randomCompany(tf.elements.company.value));
    $("#tRndEm", el).onclick = () => (tf.elements.email.value = PT.roster.randomEmail(tf.elements.name.value));
    $("#delT", el) && ($("#delT", el).onclick = () => U.confirmBox(`Remove ${t.name}?`, () => { store.remove("team", t.id, `Removed ${t.name}`); el.remove(); route(); }));
  }

  /* ============ ACTIVITY ============ */
  function activity(root) {
    root.innerHTML = header("Activity log") + `<ul class="activity big">${store.list("activity").map((a) => `<li><span class="muted">${fmtDateTime(a.at)}</span> <b>${esc(a.by)}</b> ${esc(a.text)}</li>`).join("") || "<li class='muted'>Nothing yet.</li>"}</ul>`;
  }

  /* ============ SEARCH ============ */
  function search(root, q) {
    q = decodeURIComponent(q || "").toLowerCase();
    const hit = (s) => String(s || "").toLowerCase().includes(q);
    const sh = store.list("sheets").filter((s) => hit(s.number) || hit(s.title) || (s.tags || []).some(hit));
    const is = store.list("issues").filter((i) => hit(i.title) || hit(i.description) || hit(i.location) || hit("#" + i.number));
    const rf = store.list("rfis").filter((r) => hit(r.subject) || hit(r.question) || hit(r.answer));
    const dc = store.list("docs").filter((d) => hit(d.name) || hit(d.content));
    const ph = store.list("photos").filter((p) => hit(p.caption) || (p.tags || []).some(hit));
    root.innerHTML = header(`Search: “${q}”`) + `
      <h3>Sheets (${sh.length})</h3><ul class="list">${sh.map((s) => `<li><a href="#/sheet/${s.id}">${esc(s.number)} – ${esc(s.title)}</a></li>`).join("")}</ul>
      <h3>Issues & punch (${is.length})</h3><ul class="list">${is.map((i) => `<li><a href="#" data-i="${i.id}">#${i.number} ${esc(i.title)}</a> ${statusBadge(i.status)}</li>`).join("")}</ul>
      <h3>RFIs (${rf.length})</h3><ul class="list">${rf.map((r) => `<li><a href="#" data-r="${r.id}">RFI-${r.number} ${esc(r.subject)}</a></li>`).join("")}</ul>
      <h3>Documents (${dc.length})</h3><ul class="list">${dc.map((d) => `<li><a href="#" data-d="${d.id}">${esc(d.name)}</a></li>`).join("")}</ul>
      <h3>Photos (${ph.length})</h3><div class="photo-strip">${ph.map((p) => `<img src="${p.dataUrl}" data-p="${p.id}">`).join("")}</div>`;
    $$("[data-i]", root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); issueForm(store.find("issues", a.dataset.i)); }));
    $$("[data-r]", root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); rfiForm(store.find("rfis", a.dataset.r)); }));
    $$("[data-d]", root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); docViewer(store.find("docs", a.dataset.d), q); }));
    $$("[data-p]", root).forEach((a) => (a.onclick = () => photoViewer(a.dataset.p)));
  }

  /* ============ SETTINGS ============ */
  function settings(root) {
    const s = store.get();
    root.innerHTML = header("Settings & Data") + `
      <div class="grid2">
        <section class="card"><h2>Your profile</h2>
          <form id="prof" class="form-grid">
            <label>Your name (roster number) <select name="name">
              <option value="">— Pick your roster number —</option>
              ${PT.roster.APPRENTICES.map((a) => `<option value="${esc(a.name)}" ${a.name === s.user.name ? "selected" : ""}>#${a.no} – ${esc(a.name)}</option>`).join("")}
              <option value="${esc(PT.roster.INSTRUCTOR.name)}" ${PT.roster.isInstructorName(s.user.name) ? "selected" : ""}>Instructor – ${esc(PT.roster.INSTRUCTOR.name)}</option>
              ${s.user.name && s.user.name !== "Apprentice" && !PT.roster.APPRENTICES.some((a) => a.name === s.user.name) && !PT.roster.isInstructorName(s.user.name) ? `<option value="${esc(s.user.name)}" selected>${esc(s.user.name)} (not on the class list)</option>` : ""}
            </select></label>
            <label>Company (employer) <span class="row gap"><input name="company" list="coList" value="${esc(s.user.company || "")}" style="flex:1"><button type="button" class="btn btn-sm" id="rndCo" title="Pick a random practice company">🎲</button></span></label>
            <datalist id="coList">${PT.roster.COMPANIES.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
            <label>E-mail <span class="row gap"><input name="email" type="email" value="${esc(s.user.email || "")}" style="flex:1"><button type="button" class="btn btn-sm" id="rndEm" title="Make a practice e-mail">🎲</button></span></label>
            <label>Phone <input name="phone" value="${esc(s.user.phone || "")}" placeholder="559-555-0100"></label>
            <label>Class (curriculum week) <select name="classYear">${U.classOptions(s.user.classYear)}</select></label>
            <label>Role on project <select name="role">${options(["Apprentice", "Journeyman", "Foreman", "Instructor"], s.user.role)}</select></label>
            <div><button class="btn btn-primary">Save profile</button></div>
          </form>
          ${store.isInstructor() ? `<p class="badge st-Closed" style="display:block;white-space:normal">👨‍🏫 <b>Instructor mode is on</b> – you can answer RFIs sent to you, you're on every team project, and Team Project shows all class teams. To leave instructor mode, pick an apprentice name and save.</p>` : ""}
          <p class="note-made-up">ⓘ ${esc(PT.roster.NOTE)}</p>
          <p class="muted small">Your name appears on markups, issues, and reports. Picking your name fills in your employer and a practice e-mail – change them if you like (the app never sends e-mail). 🎲 picks a random practice company or e-mail.</p>
          <p class="small">Instructor: <b>${esc(PT.roster.INSTRUCTOR.name)}</b> · <a href="mailto:${esc(PT.roster.INSTRUCTOR.email)}">${esc(PT.roster.INSTRUCTOR.email)}</a> · <a href="tel:${esc(PT.roster.INSTRUCTOR.phone)}">${esc(PT.roster.INSTRUCTOR.phone)}</a></p>
        </section>
        <section class="card"><h2>Projects</h2>
          <ul class="list">${s.projects.map((p) => `<li>${p.id === s.activeProjectId ? "✅" : ""} <a href="#" data-p="${p.id}">${esc(p.name)}</a> <span class="muted">${esc(p.number || "")}</span></li>`).join("")}</ul>
          <button class="btn" id="newProj">+ New blank project</button>
        </section>
        <section class="card"><h2>Turn in your work</h2>
          ${PT.rfiLive?.enabled() ? `<p><b>📤 Turn in online</b> sends all your work (missions, quizzes, labs, 3A project) straight to your instructor – no file to e-mail. Turn in again any time; your instructor always gets the newest.</p>
          <div class="row gap"><button class="btn btn-primary" id="turnInBtn">📤 Turn in to ${esc(PT.roster.INSTRUCTOR.name)}</button></div>
          <p class="muted small" id="turnInSt">${s.settings.turnedInAt ? "Last turned in " + fmtDateTime(s.settings.turnedInAt) : "Not turned in yet."}</p>
          <hr>` : ""}
          <p class="small">No internet? Export everything to one file and e-mail it to your instructor.</p>
          <div class="row gap"><button class="btn ${PT.rfiLive?.enabled() ? "" : "btn-primary"}" id="expBtn">⤓ Export backup (.json)</button><button class="btn" id="impBtn">⤒ Import backup</button></div>
        </section>
        <section class="card"><h2>Instructors</h2><p>Grade a whole class at once: load every apprentice's backup file, see auto-scored missions and takeoffs, read their RFIs and reports, and keep a gradebook.</p><a class="btn" href="instructor.html" data-tab="pt-dashboard">Open Instructor Dashboard →</a></section>
        <section class="card"><h2>Reset</h2><p>Start over with the original sample project. <b>This erases all your work.</b></p>${store.isInstructor() ? "" : `<button class="btn btn-primary" id="freshNowBtn">Start fresh for a new class</button> `}<button class="btn btn-danger" id="resetBtn">Reset training data</button>
          ${store.isInstructor() ? "" : `<p class="muted small">Start fresh saves your work first (online and on this tablet), then clears the app. Use it if you tapped Keep it but are starting the class again.</p>`}
          <p class="muted small" style="margin-top:10px">When a tablet is opened in a later class week, the app asks whether to start fresh (the old work is saved first).${store.isInstructor() ? ` <button class="btn btn-sm" id="prevBtn">Bring back the previous class's work</button>` : ""}</p></section>
      </div>`;
    $("#prof", root).onsubmit = (e) => {
      e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
      const wantsInstr = PT.roster.isInstructorName(f.name) || f.role === "Instructor";
      if (wantsInstr && !s.user.instructor) {
        // instructor mode needs the passcode from the (confidential) Instructor Packet
        return modal({ title: "Instructor passcode", body: `<p>Instructor mode lets you answer RFIs and join every team. Enter the instructor passcode (in the Instructor Packet).</p><label>Passcode <input name="code" autocomplete="off" autocapitalize="characters" required data-label="Passcode"></label>`,
          submitLabel: "Turn on instructor mode",
          onSubmit: async (m) => {
            if (!(await PT.roster.checkPasscode(m.code))) { toast("Wrong passcode", "warn"); return false; }
            const I = PT.roster.INSTRUCTOR;
            s.user = { ...s.user, ...f, name: I.name, role: "Instructor", company: I.company, email: I.email, phone: I.phone, instructor: true };
            store.log("Instructor mode on"); store.emit(); toast("Instructor mode on", "ok"); PT.app.renderChrome(); route();
          } });
      }
      if (wantsInstr && s.user.instructor) { f.name = PT.roster.INSTRUCTOR.name; f.role = "Instructor"; }
      // only names from the class list (the instructor changes the list itself with "Change Roster Names")
      const pick = PT.roster.APPRENTICES.find((a) => a.name.toLowerCase() === String(f.name || "").trim().toLowerCase());
      if (!wantsInstr) {
        // a name already on this device may stay (the instructor decides); new names must come from the list
        if (!pick && f.name !== s.user.name) return toast("Pick your roster number from the class list. Ask your instructor if your name isn't there.", "warn");
        if (!pick && (!f.name || f.name === "Apprentice")) return toast("Pick your roster number from the class list.", "warn");
        if (pick) f.name = pick.name;
      }
      const oldName = s.user.name;
      const moved = oldName && oldName !== "Apprentice" && oldName !== f.name && !PT.roster.isInstructorName(oldName) ? store.renameUser(oldName, f.name) : 0;
      if (moved) toast(`Moved your work from "${oldName}" to ${f.name}`, "ok");
      s.user = { ...s.user, ...f, instructor: wantsInstr && !!s.user.instructor };
      const me = store.list("team").find((t) => t.name === f.name);
      if (!me) store.add("team", { name: f.name, role: f.role, company: f.company || "Central Valley JATC", email: f.email || "", phone: f.phone || "" });
      else Object.assign(me, { company: f.company || me.company, email: f.email || me.email, phone: f.phone || me.phone });
      store.log(`Profile updated: ${f.name}`); store.event("profile"); toast("Profile saved", "ok"); PT.app.renderChrome();
    };
    const pf = $("#prof", root);
    pf.elements.name.onchange = () => { const a = PT.roster.find(pf.elements.name.value); if (a) { pf.elements.company.value = a.company; if (!pf.elements.email.value || /(27|_27)@gmail\.com$/.test(pf.elements.email.value)) pf.elements.email.value = a.email; pf.elements.role.value = "Apprentice"; } };
    $("#rndCo", root).onclick = () => (pf.elements.company.value = PT.roster.randomCompany(pf.elements.company.value));
    $("#rndEm", root).onclick = () => (pf.elements.email.value = PT.roster.randomEmail(pf.elements.name.value));
    $$("[data-p]", root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); s.activeProjectId = a.dataset.p; store.emit(); location.hash = "#/"; }));
    $("#newProj", root).onclick = () => modal({ title: "New project", body: `<label>Name <input name="name" required data-label="Name"></label><label>Project # <input name="number"></label><label>Address <input name="address"></label>`, onSubmit: (f) => { store.newProject(f.name, f.number, f.address); location.hash = "#/sheets"; PT.app.renderChrome(); } });
    $("#turnInBtn", root) && ($("#turnInBtn", root).onclick = async (e) => {
      if (!s.user.name || s.user.name === "Apprentice") return toast("Set your name first (Your profile, above)", "warn");
      const b = e.target; b.disabled = true; b.textContent = "Sending…";
      try { const r = await PT.rfiLive.turnIn(s); s.settings.turnedInAt = r.at; store.event("turn_in"); store.emit(); toast("Turned in – your instructor has your work", "ok"); $("#turnInSt", root).textContent = "Last turned in " + fmtDateTime(r.at); }
      catch (err) { toast("Couldn't turn in (" + err.message + "). Use Export backup and e-mail the file instead.", "warn"); }
      finally { b.disabled = false; b.textContent = `📤 Turn in to ${PT.roster.INSTRUCTOR.name}`; }
    });
    $("#expBtn", root).onclick = () => { download(`plan-trainer-${s.user.name.replace(/\W+/g, "_")}-${today()}.json`, store.exportJSON(), "application/json"); store.event("export", { what: "backup" }); };
    $("#impBtn", root).onclick = () => {
      const inp = h(`<input type="file" accept=".json,application/json" hidden>`); document.body.appendChild(inp);
      inp.onchange = async () => {
        const f = inp.files[0]; inp.remove(); if (!f) return;
        try {
          const text = await f.text();
          if (/"plan-trainer-rfi-answers"/.test(text.slice(0, 200))) return importAnswersText(text); // instructor's RFI answers, not a backup
          if (/"plan-trainer-team"/.test(text.slice(0, 200))) { PT.team.mergeTexts([text]); PT.app.renderChrome(); return PT.app.route(); } // a teammate's team file
          store.importJSON(text); toast("Backup imported", "ok"); location.hash = "#/"; PT.app.renderChrome();
        } catch (e) { toast(e.message, "warn"); }
      };
      inp.click();
    };
    $("#freshNowBtn", root) && ($("#freshNowBtn", root).onclick = () => U.confirmBox("Start fresh for a new class? Your work is saved first (online and on this tablet), then the app is cleared.", async () => {
      toast("Saving your work…"); await store.newClassWeek(U.weekStart()); PT.app.renderChrome(); location.hash = "#/settings"; route(); toast("Started fresh – pick your roster number in Your profile", "ok"); }));
    $("#prevBtn", root) && ($("#prevBtn", root).onclick = () => U.confirmBox("Replace what is on this tablet now with the work saved from the previous class?", async () => { if (await store.restorePreviousClass()) { toast("Previous class's work restored – export or turn it in now: it clears again next time the app opens", "ok"); PT.app.renderChrome(); route(); } else toast("Nothing saved from a previous class on this tablet", "warn"); }));
    $("#resetBtn", root).onclick = () => U.confirmBox("Erase everything and restore the sample project?", () => { store.resetAll(); location.hash = "#/"; PT.app.renderChrome(); toast("Reset complete"); }, "Erase & reset");
  }

  /* ============ PRINT ============ */
  function printWindow(title, html) {
    const w = window.open("", "_blank");
    if (!w) return toast("Allow pop-ups to print", "warn");
    w.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>
      body{font-family:Arial,sans-serif;margin:24px;color:#111} h1{font-size:20px;margin:0} .sub{color:#555;margin-bottom:16px}
      table{border-collapse:collapse;width:100%;font-size:12px} th,td{border:1px solid #999;padding:5px;text-align:left;vertical-align:top} th{background:#eee}
      .box{border:1px solid #999;padding:8px;margin:8px 0;white-space:pre-wrap} img{max-width:160px;margin:4px}</style></head><body>
      <h1>${esc(title)}</h1><div class="sub">${esc(store.project().name)} • Printed ${new Date().toLocaleString()} by ${esc(store.get().user.name)}</div>${html}
      <script>setTimeout(()=>print(),300)<\/script></body></html>`);
    w.document.close();
    store.event("print", { title });
  }
  function printReport(title, rows) {
    printWindow(title + " Report", `<table><tr><th>#</th><th>Type</th><th>Title / description</th><th>Status</th><th>Assignee</th><th>Due</th><th>Location</th><th>Sheet</th><th>Photos</th></tr>
      ${rows.map((i) => `<tr><td>${i.number}</td><td>${esc(i.type)}</td><td><b>${esc(i.title)}</b><br>${esc(i.description || "")}${(i.watchers || []).length ? `<br><i>Watching: ${esc(i.watchers.join(", "))}</i>` : ""}${i.delayDays || i.costImpact ? `<br><i>Delay: ${esc(i.delayDays || 0)} day(s) • Cost increase: ${money(i.costImpact || 0)}</i>` : ""}</td><td>${esc(i.status)}</td><td>${esc(i.assignee || "")}</td><td>${fmtDate(i.dueDate)}</td><td>${esc(i.location || "")}</td><td>${esc(store.find("sheets", i.sheetId)?.number || "")}</td><td>${(i.photoIds || []).map((id) => store.find("photos", id)).filter(Boolean).map((p) => `<img src="${p.dataUrl}">`).join("")}</td></tr>`).join("")}</table>`);
  }
  function printRfi(r) {
    printWindow(`RFI-${String(r.number).padStart(3, "0")}`, `<table>
      <tr><th>Subject</th><td>${esc(r.subject)}</td><th>Status</th><td>${esc(r.status)}</td></tr>
      <tr><th>From</th><td>${esc(r.createdBy)}</td><th>To</th><td>${esc(r.assignedTo)}</td></tr>
      <tr><th>Sent</th><td>${fmtDate(r.sentDate || r.createdAt)}</td><th>Response due</th><td>${fmtDate(r.dueDate)}</td></tr>
      <tr><th>Cost impact</th><td>${esc(r.costImpact)}</td><th>Schedule impact</th><td>${esc(r.scheduleImpact)}</td></tr>
      <tr><th>Sheets</th><td colspan=3>${(r.sheetIds || []).map((id) => store.find("sheets", id)?.number).join(", ")}</td></tr></table>
      <h3>Question</h3><div class="box">${esc(r.question)}</div><h3>Suggested solution</h3><div class="box">${esc(r.suggestion || "—")}</div>
      <h3>Answer</h3><div class="box">${esc(r.answer || "(awaiting response)")}</div>`);
  }
  function printForm(r) {
    const skip = ["id", "projectId", "createdAt", "updatedAt", "crew", "jha", "type", "materials", "equipmentLog", "workers", "photoIds", "equipment", "checks"];
    let html = `<table>${Object.entries(r).filter(([k]) => !skip.includes(k)).map(([k, v]) => `<tr><th>${esc(k)}</th><td style="white-space:pre-wrap">${esc(v)}</td></tr>`).join("")}</table>`;
    if (r.crew?.length) html += `<h3>Manpower</h3><table><tr><th>Trade</th><th>Company</th><th>#</th><th>Hours</th></tr>${r.crew.map((c) => `<tr><td>${esc(c.trade)}</td><td>${esc(c.company)}</td><td>${esc(c.count)}</td><td>${esc(c.hours)}</td></tr>`).join("")}</table>`;
    if (r.materials?.length) html += `<h3>Material log</h3><table><tr><th>Material</th><th>Qty</th><th>Unit</th><th>Supplier / ticket</th><th>Where used / notes</th></tr>${r.materials.map((m) => `<tr><td>${esc(m.material)}</td><td>${esc(m.qty)}</td><td>${esc(m.unit)}</td><td>${esc(m.supplier)}</td><td>${esc(m.use)}</td></tr>`).join("")}</table>`;
    if (r.equipmentLog?.length) html += `<h3>Equipment log</h3><table><tr><th>Equipment</th><th>Qty</th><th>Hours</th><th>Notes</th></tr>${r.equipmentLog.map((m) => `<tr><td>${esc(m.name)}</td><td>${esc(m.qty)}</td><td>${esc(m.hours)}</td><td>${esc(m.notes)}</td></tr>`).join("")}</table>`;
    else if (r.equipment) html += `<h3>Equipment</h3><div class="box">${esc(r.equipment)}</div>`;
    if (r.workers?.length) html += `<h3>Time sheet</h3><table><tr><th>Worker</th><th>Classification</th><th>Start</th><th>End</th><th>Lunch</th><th>Hours</th><th>Cost code / task</th></tr>${r.workers.map((w) => `<tr><td>${esc(w.name)}</td><td>${esc(w.classification)}</td><td>${esc(w.start)}</td><td>${esc(w.end)}</td><td>${esc(w.lunch)}</td><td>${esc(w.hours)}</td><td>${esc(w.costCode)}</td></tr>`).join("")}<tr><th colspan=5>Total</th><th>${tsHours(r)}</th><td></td></tr></table>`;
    if (r.photoIds?.length) html += `<h3>Photos</h3>${r.photoIds.map((id) => store.find("photos", id)).filter(Boolean).map((p) => `<img src="${p.dataUrl}" title="${esc(p.caption || "")}">`).join("")}`;
    if (r.checks?.length) html += `<h3>Safety checklist</h3><table><tr><th>Item</th><th>Result</th><th>Note</th></tr>${r.checks.map((c) => `<tr><td>${esc(c.item)}</td><td>${esc(c.result)}</td><td>${esc(c.note)}</td></tr>`).join("")}</table>`;
    if (r.jha?.length) html += `<h3>Hazard analysis</h3><table><tr><th>Step</th><th>Hazard</th><th>Control</th></tr>${r.jha.map((j) => `<tr><td>${esc(j.step)}</td><td>${esc(j.hazard)}</td><td>${esc(j.control)}</td></tr>`).join("")}</table>`;
    printWindow(`${r.type} – ${fmtDate(r.date)}`, html);
  }

  const route = () => PT.app.route();

  return { loadReedleyInto, chooseProject, loadReedley, photoMarkup, dashboard, sheets, issues, punch: (root) => issues(root, true), rfis, submittals, photos, reports, documents, team, activity, settings, search, issueForm, rfiForm, addPhoto, photoViewer, uploadSheets, practicePdf, practicePage };
})();
