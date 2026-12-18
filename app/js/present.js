/* "Export for presentation": builds a PowerPoint (.pptx) of the team's project work.
   Keynote on the iPad opens it directly (Share → Keynote, or open it from Files).
   One slide per part: title, overview, each task, each RFI, daily reports, photos,
   safety inspections, JHA, material documents, and a closing slide. Speaker notes have
   prompts so each teammate knows what to say. Uses the bundled PptxGenJS (vendor/). */
PT.present = (() => {
  const { toast, fmtDate, download } = PT.util;
  const store = PT.store;
  const NAVY = "16324F", ORANGE = "E8590C", GRAY = "5B6770", LIGHT = "EEF2F6";
  const FONT = "Arial";

  function loadLib() {
    if (window.PptxGenJS) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "vendor/pptxgen.bundle.js?v=3.12.0"; s.onload = res; s.onerror = () => rej(new Error("could not load the slide maker"));
      document.head.appendChild(s);
    });
  }
  const cut = (t, n) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
  const D = (d) => (d ? fmtDate(d) : "—");
  const photo = (id) => store.find("photos", id);

  async function build() {
    await loadLib();
    const S = store.get(), proj = store.project();
    const me = S.user?.name || "";
    const members = proj?.team?.members?.filter((n) => !PT.roster.isInstructorName(n)) || (me ? [me] : []);
    const L = (c) => store.list(c);
    const reports = L("reports").filter((r) => r.status !== "Draft");
    const daily = reports.filter((r) => r.type === "Daily Report").sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const insp = reports.filter((r) => r.type === "Daily Safety Inspection").sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const jha = reports.filter((r) => r.type === "Pre-Task Plan (JHA)");
    const ts = reports.filter((r) => r.type === "Time Sheet");
    const tasks = L("issues").filter((i) => i.type === "Task");
    const rfis = L("rfis").filter((r) => r.status !== "Draft" || r.question);
    const docs = L("docs").filter((d) => !d.seed);

    const p = new window.PptxGenJS();
    p.layout = "LAYOUT_WIDE"; // 13.33 x 7.5 in, same as Keynote widescreen
    p.title = `${proj?.name || "Project"} – team presentation`;
    p.defineSlideMaster({
      title: "BODY", background: { color: "FFFFFF" },
      objects: [
        { rect: { x: 0, y: 0, w: 13.33, h: 0.12, fill: { color: ORANGE } } },
        { text: { text: `${cut(proj?.name || "3A PlanGrid Group Project", 60)}`, options: { x: 0.5, y: 7.0, w: 9, h: 0.35, fontFace: FONT, fontSize: 10, color: GRAY } } },
      ],
      slideNumber: { x: 12.4, y: 7.0, w: 0.6, h: 0.35, fontFace: FONT, fontSize: 10, color: GRAY },
    });
    const body = (title, notes) => {
      const s = p.addSlide({ masterName: "BODY" });
      s.addText(title, { x: 0.5, y: 0.3, w: 12.3, h: 0.8, fontFace: FONT, fontSize: 28, bold: true, color: NAVY });
      if (notes) s.addNotes(notes);
      return s;
    };
    const bullets = (s, items, o = {}) => s.addText(items.filter(Boolean).map((t) => ({ text: t, options: { bullet: true, breakLine: true } })),
      { x: 0.5, y: 1.25, w: 6.2, h: 5.5, fontFace: FONT, fontSize: 16, color: "222222", valign: "top", paraSpaceAfter: 6, ...o });
    const picture = (s, img, o = {}) => {
      if (!img) return;
      const box = { x: 7.0, y: 1.25, w: 5.85, h: 5.5, ...o };
      const r = Math.min(box.w / img.w, box.h / img.h), w = img.w * r, h = img.h * r;
      s.addImage({ data: img.url, x: box.x + (box.w - w) / 2, y: box.y, w, h });
      return box.y + h;
    };
    const caption = (s, img, y) => s.addText(`Sheet ${img.number} – ${cut(img.title, 40)}`, { x: 7.0, y: y + 0.05, w: 5.85, h: 0.3, fontFace: FONT, fontSize: 10, color: GRAY, align: "center" });
    const photoImg = (ph) => new Promise((res) => { const i = new Image(); i.onload = () => res({ url: ph.dataUrl, w: i.naturalWidth || 4, h: i.naturalHeight || 3 }); i.onerror = () => res(null); i.src = ph.dataUrl; });
    const table = (s, head, rows, widths, y = 1.25) => {
      const hdr = head.map((t) => ({ text: t, options: { bold: true, color: "FFFFFF", fill: { color: NAVY } } }));
      s.addTable([hdr, ...rows.map((r) => r.map((t) => ({ text: String(t ?? "") })))], { x: 0.5, y, w: 12.3, colW: widths, fontFace: FONT, fontSize: 12, border: { type: "solid", pt: 0.5, color: "C9D1D9" }, fill: { color: "FFFFFF" }, autoPage: true, autoPageRepeatHeader: true, autoPageLineWeight: 0.1 });
    };

    // 1. title
    const t = p.addSlide(); t.background = { color: NAVY };
    t.addShape(p.ShapeType.rect, { x: 0, y: 5.2, w: 13.33, h: 0.08, fill: { color: ORANGE } });
    t.addText("3A PlanGrid Group Project", { x: 0.7, y: 1.3, w: 12, h: 0.6, fontFace: FONT, fontSize: 20, color: "F4B183" });
    t.addText(proj?.name || "Our project", { x: 0.7, y: 2.0, w: 12, h: 1.4, fontFace: FONT, fontSize: 40, bold: true, color: "FFFFFF" });
    t.addText(members.length ? `Team: ${members.join(", ")}` : "", { x: 0.7, y: 3.6, w: 12, h: 0.6, fontFace: FONT, fontSize: 20, color: "FFFFFF" });
    t.addText(`Central Valley JATC · ${D(new Date().toISOString().slice(0, 10))}`, { x: 0.7, y: 5.5, w: 12, h: 0.5, fontFace: FONT, fontSize: 14, color: "C9D6E3" });
    t.addNotes("Introduce the team and the project. Say who did which part.");

    // 2. overview
    let s = body("What we did", "Walk through the numbers. Mention who worked on what.");
    bullets(s, [
      `${daily.length} daily report${daily.length === 1 ? "" : "s"} (${daily.length ? D(daily[0].date) + " to " + D(daily[daily.length - 1].date) : "none yet"})`,
      `${ts.length} time sheet${ts.length === 1 ? "" : "s"}`,
      `${insp.length} daily safety inspection${insp.length === 1 ? "" : "s"} and ${jha.length} JHA`,
      `${tasks.length} task${tasks.length === 1 ? "" : "s"} pinned on the plans`,
      `${rfis.length} RFI${rfis.length === 1 ? "" : "s"} sent to the instructor`,
      `${docs.length} material document${docs.length === 1 ? "" : "s"} (data sheets, specs)`,
    ], { w: 12.3, fontSize: 20 });

    // 3. tasks
    for (const i of tasks) {
      s = body(`Task: ${cut(i.title, 60)}`, `Explain the task: what the problem is, where it is on the plans, who it's assigned to and why it matters (delay or cost).\n\n${i.description || ""}`);
      bullets(s, [
        i.description ? cut(i.description, 380) : "",
        i.assignee ? `Assigned to: ${i.assignee}` : "", i.dueDate ? `Due: ${D(i.dueDate)}` : "",
        i.status ? `Status: ${i.status}` : "",
        String(i.delayDays ?? "") !== "" ? `Delay: ${i.delayDays} day(s)` : "", String(i.costImpact ?? "") !== "" ? `Cost: ${i.costImpact}` : "",
      ]);
      const img = i.sheetId ? await PT.viewer.sheetImage(i.sheetId, { around: i.x != null ? [i.x, i.y] : null, pin: i.x != null ? [i.x, i.y] : null }) : null;
      const ph = (i.photoIds || []).map(photo).find(Boolean);
      if (img) caption(s, img, picture(s, img, ph ? { h: 3.4 } : {}));
      if (ph) { const pi = await photoImg(ph); picture(s, pi, img ? { y: 5.0, h: 1.9 } : {}); }
    }

    // 4. RFIs
    for (const r of rfis) {
      s = body(`RFI ${r.number ? "#" + r.number : ""}: ${cut(r.subject, 55)}`, "Read the question, show where the conflict is on the plans, and give the answer (or say it's still open).");
      bullets(s, [
        `Question: ${cut(r.question, 330)}`,
        r.assignedTo ? `Sent to: ${r.assignedTo}` : "", `Sent: ${D(r.sentDate)} · Due: ${D(r.dueDate)}`,
        r.answer ? `Answer: ${cut(r.answer, 260)}` : `Status: ${r.status || "Open"}`,
      ]);
      const sid = (r.sheetIds || [])[0];
      const img = sid ? await PT.viewer.sheetImage(sid, {}) : null;
      if (img) caption(s, img, picture(s, img));
    }

    // 5. daily reports table
    if (daily.length) {
      s = body("Daily reports", "Pick one day and explain what the crew did, the materials used and anything that came up.");
      table(s, ["Date", "Work performed", "Crew", "Materials"], daily.map((r) => [D(r.date), cut(r.workPerformed, 160), (r.crew || []).reduce((n, c) => n + (+c.count || 0), 0) || "", cut((r.materials || []).filter((m) => m.material).map((m) => `${m.material}${m.qty ? " " + m.qty + (m.unit ? " " + m.unit : "") : ""}`).join("; "), 110)]), [1.4, 6.0, 0.8, 4.1]);
    }

    // 6. job photos (up to 6 per slide, from reports and tasks)
    const phIds = [...new Set([...daily, ...insp].flatMap((r) => r.photoIds || []))];
    const phs = phIds.map(photo).filter(Boolean);
    for (let k = 0; k < Math.min(phs.length, 12); k += 6) {
      s = body(k ? "Jobsite photos (continued)" : "Jobsite photos", "Explain what each photo shows and why you took it.");
      const grp = phs.slice(k, k + 6);
      for (let j = 0; j < grp.length; j++) {
        const pi = await photoImg(grp[j]); if (!pi) continue;
        const col = j % 3, row = Math.floor(j / 3), bx = 0.5 + col * 4.15, by = 1.25 + row * 2.85;
        const r = Math.min(3.95 / pi.w, 2.35 / pi.h);
        s.addImage({ data: pi.url, x: bx + (3.95 - pi.w * r) / 2, y: by, w: pi.w * r, h: pi.h * r });
        if (grp[j].caption) s.addText(cut(grp[j].caption, 60), { x: bx, y: by + 2.38, w: 3.95, h: 0.3, fontFace: FONT, fontSize: 10, color: GRAY, align: "center" });
      }
    }

    // 7. safety
    if (insp.length) {
      s = body("Daily safety inspections", "Say what you checked each day and what you fixed when something was not OK.");
      table(s, ["Date", "Area", "OK", "Not OK", "Items fixed / notes"], insp.map((r) => {
        const bad = (r.checks || []).filter((c) => c.result === "Not OK");
        return [D(r.date), cut(r.area, 30), (r.checks || []).filter((c) => c.result === "OK").length, bad.length, cut(bad.map((c) => `${c.item}${c.note ? ": " + c.note : ""}`).join("; ") || r.corrective || "", 140)];
      }), [1.4, 2.2, 0.8, 0.9, 7.0]);
    }
    for (const r of jha) {
      s = body(`Jobsite Hazard Analysis${r.task ? ": " + cut(r.task, 45) : ""}`, "Go through each step: the hazard and how the crew controls it.");
      table(s, ["Step", "Hazard", "Control"], (r.jha || []).filter((j) => j.step || j.hazard || j.control).map((j) => [cut(j.step, 70), cut(j.hazard, 90), cut(j.control, 140)]), [3.0, 3.8, 5.5]);
    }

    // 8. documents
    if (docs.length) {
      s = body("Material documents", "Name the products and where they're used on the roof.");
      bullets(s, docs.slice(0, 14).map((d) => cut(d.name, 90)), { w: 12.3 });
    }

    // 9. closing
    const e = p.addSlide(); e.background = { color: NAVY };
    e.addText("Questions?", { x: 0.7, y: 2.6, w: 12, h: 1.2, fontFace: FONT, fontSize: 44, bold: true, color: "FFFFFF" });
    e.addText(members.join(" · "), { x: 0.7, y: 3.9, w: 12, h: 0.6, fontFace: FONT, fontSize: 18, color: "C9D6E3" });

    return { p, name: `${String(proj?.name || "Team project").replace(/[^\w\- ]+/g, "").trim() || "Team project"} - presentation.pptx` };
  }

  function exportDeck() {
    if (PT.views && PT.views.chooseProject) return PT.views.chooseProject("Make slides from which project?", "Make slides", () => makeDeck());
    return makeDeck();
  }
  async function makeDeck() {
    if (!store.project()) return toast("Open your team project first", "warn");
    toast("Building your slides…");
    try {
      const { p, name } = await build();
      const blob = await p.write({ outputType: "blob" });
      const file = new File([blob], name, { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
      store.event("export", { what: "presentation" });
      // iPad: the share sheet lets them pick Keynote directly
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); toast("Pick Keynote to open your slides", "ok"); return; }
        catch (e) { if (e && e.name === "AbortError") return; }
      }
      download(name, blob, file.type);
      toast("Slides downloaded – open the file in Keynote or PowerPoint", "ok");
    } catch (e) { console.error(e); toast("Could not build the slides (" + e.message + ")", "warn"); }
  }

  return { exportDeck, build };
})();
