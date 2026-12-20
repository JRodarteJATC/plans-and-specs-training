// End-to-end smoke test: walks through the core training missions the way an apprentice would.
const { test, expect } = require("@playwright/test");

const X = (f) => 150 + f * 12.5, Y = (f) => 230 + f * 12.5; // sheet units for sample plans

async function sheetId(page, number) {
  return page.evaluate((n) => PT.store.list("sheets").find((s) => s.number === n).id, number);
}
async function toScreen(page, x, y) {
  return page.evaluate(([x, y]) => {
    const V = PT.viewer.current(), r = document.querySelector("#canvasWrap").getBoundingClientRect();
    return [r.left + V.tx + x * V.z, r.top + V.ty + y * V.z];
  }, [x, y]);
}
async function clickSheet(page, x, y) { const [sx, sy] = await toScreen(page, x, y); await page.mouse.click(sx, sy); }
async function dragSheet(page, a, b) {
  const [sx, sy] = await toScreen(page, ...a), [ex, ey] = await toScreen(page, ...b);
  await page.mouse.move(sx, sy); await page.mouse.down(); await page.mouse.move(ex, ey, { steps: 8 }); await page.mouse.up();
}
const done = (page) => page.evaluate(() => Object.keys(PT.store.get().training.completed));

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.errors = errors;
  await page.goto("/");
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase("plan-trainer"); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
  await expect(page.locator("#nav a")).toHaveCount(16);
});

test("all sample sheets render", async ({ page }) => {
  for (const n of ["R-001", "R-101", "R-102", "R-501", "R-601", "W-101", "W-501"]) {
    await page.goto(`/#/sheet/${await sheetId(page, n)}`);
    await expect.poll(() => page.evaluate(() => document.querySelector("#sheetImg").naturalWidth)).toBeGreaterThan(0);
  }
  expect(page.errors).toEqual([]);
});

test("measure, area and count missions", async ({ page }) => {
  await page.goto(`/#/sheet/${await sheetId(page, "R-101")}`);
  await page.waitForTimeout(400);
  await page.click("[data-tool=measure]");
  await dragSheet(page, [X(0), Y(0)], [X(100), Y(0)]);
  await page.click("[data-tool=area]");
  for (const [a, b] of [[60, 0], [100, 0], [100, 64], [60, 64]]) await clickSheet(page, X(a), Y(b));
  await page.keyboard.press("Enter");

  await page.click("[data-tool=count]");
  for (const p of await page.evaluate(() => PT.samples.answers.penetrationPts(1))) await clickSheet(page, p.x, p.y);
  await page.keyboard.press("Enter");
  await page.fill(".modal input[name=label]", "Pipe penetrations");
  await page.click(".modal button[type=submit]");

  await expect.poll(() => done(page)).toEqual(expect.arrayContaining(["measure_parapet", "area_b", "count_pipes", "mk_any"]));
  expect(page.errors).toEqual([]);
});

test("issue, RFI, daily report and compare", async ({ page }) => {
  await page.goto("/#/settings");
  await page.selectOption("#prof select[name=name]", "Adrian Castillo");
  await page.click("#prof button.btn-primary");

  await page.goto(`/#/sheet/${await sheetId(page, "R-101")}`);
  await page.waitForTimeout(400);
  await page.click("[data-tool=issue]");
  await clickSheet(page, X(50), Y(10));
  await page.fill(".modal input[name=title]", "Blister in membrane near RTU-2");
  await page.selectOption(".modal select[name=assignee]", "Maria Lopez");
  await page.fill(".modal input[name=dueDate]", "2026-12-01");
  await page.click(".modal button[type=submit]");

  await page.click("#cmpBtn");
  await page.click(".modal button[type=submit]");
  await expect(page.locator("#cmpLegend")).toBeVisible();

  await page.goto("/#/rfis");
  await page.click("#newBtn");
  await page.fill(".modal input[name=subject]", "RTU-4 cricket not on tapered plan");
  await page.fill(".modal textarea[name=question]", "R-101 Rev 1 note 6 requires a cricket at RTU-4; R-102 not revised.");
  await page.selectOption(".modal select[name=assignedTo]", "Priya Shah");
  await page.selectOption(".modal select[name=sheetIds]", [await sheetId(page, "R-101")]);
  await page.click("#sendNow");

  await page.goto("/#/reports");
  await page.click("[data-new='Daily Report']");
  await page.fill(".modal input[name=c_trade]", "Apprentice");
  await page.fill(".modal input[name=c_count]", "2");
  await page.fill(".modal textarea[name=workPerformed]", "Installed insulation Area A");
  await page.click("#submitRpt");

  await expect.poll(() => done(page)).toEqual(expect.arrayContaining(["profile", "issue_pin", "compare", "rfi_send", "daily"]));
  expect(page.errors).toEqual([]);
});

test("instructor dashboard loads a backup file", async ({ page }) => {
  await page.goto("/#/settings");
  await page.selectOption("#prof select[name=name]", "Ricardo Mendoza");
  await page.click("#prof button.btn-primary");
  await page.waitForTimeout(300);
  const json = await page.evaluate(() => PT.store.exportJSON());
  await page.goto("/instructor.html");
  const chooser = page.waitForEvent("filechooser");
  await page.click("#pickBtn");
  await (await chooser).setFiles({ name: "dash.json", mimeType: "application/json", buffer: Buffer.from(json) });
  await expect(page.locator("[data-stu='ricardo mendoza']")).toBeVisible();
  await page.click("[data-stu='ricardo mendoza']");
  await expect(page.locator(".modal h2")).toHaveText("Ricardo Mendoza");
  expect(page.errors).toEqual([]);
});

test("quiz answered in app is auto-graded by the dashboard", async ({ page }) => {
  await page.goto("/#/settings");
  await page.selectOption("#prof select[name=name]", "Samuel Vargas");
  await page.click("#prof button.btn-primary");
  await page.goto("/#/quiz/quiz2");
  for (let q = 1; q <= 7; q++) await page.check(`input[name='${q}'][value='0']`);
  await page.check("input[name='8'][value='0']");
  await page.click("button[type=submit]");
  await page.waitForTimeout(300);
  const json = await page.evaluate(() => PT.store.exportJSON());
  // test-only key: every quiz2 answer is option 0 (the real key lives in the private repo)
  const key = { type: "plan-trainer-grading-key", sets: { quiz2: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((i) => [String(i), { a: 0 }]).concat([["8", { a: [0] }]])) } };
  await page.goto("/instructor.html");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const chooser = page.waitForEvent("filechooser");
  await page.click("#pickBtn");
  await (await chooser).setFiles([
    { name: "key.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(key)) },
    { name: "student.json", mimeType: "application/json", buffer: Buffer.from(json) },
  ]);
  await expect(page.locator("td[title^='Quiz 2']")).toHaveText(/8\/8/);
  expect(page.errors).toEqual([]);
});

test("short-answer and number questions are saved under the right question", async ({ page }) => {
  await page.goto("/#/quiz/att");
  await page.fill("[name='1']", "Primer");
  await page.fill("[name='2']", "Spec writer");
  await page.fill("[name='4']", "8");
  await page.click("#qSave");
  const a = await page.evaluate(() => { const s = PT.store.get(); return s.quizzes[PT.store.pid()].att.answers; });
  expect(a).toMatchObject({ 1: "Primer", 2: "Spec writer", 4: 8 });
  expect(page.errors).toEqual([]);
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");

test("3A project: daily report logs, time sheet, task watchers and RFI sent date", async ({ page }) => {
  await page.goto("/#/settings");
  await page.selectOption("#prof select[name=name]", "Marco Salazar");
  await page.click("#prof button.btn-primary");

  // Daily report with material + equipment logs, notes and a photo
  await page.goto("/#/reports");
  await page.click("[data-new='Daily Report']");
  await page.fill(".modal input[name=c_trade]", "Apprentice");
  await page.fill(".modal input[name=c_count]", "2");
  await page.fill(".modal textarea[name=workPerformed]", "Installed base sheet and cap sheet Area A grid 1-4, 6 squares.");
  await page.fill(".modal input[name=m_material]", "SBS cap sheet");
  await page.fill(".modal input[name=m_qty]", "6");
  await page.click(".modal [data-addrow=matTbl]");
  await page.locator(".modal input[name=m_material]").nth(1).fill("Primer");
  await page.fill(".modal input[name=e_name]", "Hoist");
  await page.fill(".modal textarea[name=notes]", "GC moved the dumpster; lost 30 minutes of hoisting.");
  await page.click("#rpAddPh");
  const ch = page.waitForEvent("filechooser");
  await page.click("[data-src=library]");
  await (await ch).setFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
  await page.fill(".modal input[name=caption]", "Cap sheet at RD-1");
  await page.locator(".modal button[type=submit]").last().click();
  await expect(page.locator("#rpStrip img")).toHaveCount(1);
  await page.click("#submitRpt");

  // Time sheet
  await page.click("[data-new='Time Sheet']");
  await page.fill(".modal input[name=w_name]", "Marco Salazar");
  await page.fill(".modal input[name=w_classification]", "Apprentice – 2nd period");
  await page.fill(".modal input[name=w_start]", "06:00");
  await page.fill(".modal input[name=w_end]", "14:30");
  await page.fill(".modal input[name=w_lunch]", "30");
  await expect(page.locator("#tsTotal")).toHaveText("8");
  await page.click("#submitRpt");

  // Daily Safety Inspection: every checklist item marked, a note, submitted
  await page.click("[data-new='Daily Safety Inspection']");
  const res = page.locator(".modal select[name=s_result]");
  const nItems = await res.count();
  expect(nItems).toBeGreaterThanOrEqual(12);
  for (let k = 0; k < nItems; k++) await res.nth(k).selectOption(k === 3 ? "Not OK" : "OK");
  await page.locator(".modal input[name=s_note]").nth(3).fill("Ladder not tied off – tied off at 7:20");
  await page.fill(".modal input[name=area]", "Building 20 roof");
  await page.click("#submitRpt");

  // JHA with more than the old 4 rows
  await page.click("[data-new='Pre-Task Plan (JHA)']");
  await page.fill(".modal input[name=task]", "Reroof Building 20");
  await page.click(".modal [data-addrow=jhaTbl]");
  const steps = page.locator(".modal input[name=j_step]");
  expect(await steps.count()).toBe(6);
  for (let k = 0; k < 6; k++) {
    await steps.nth(k).fill("Step " + (k + 1));
    await page.locator(".modal input[name=j_hazard]").nth(k).fill("Hazard " + (k + 1));
    await page.locator(".modal input[name=j_control]").nth(k).fill("Control number " + (k + 1));
  }
  await page.click("#submitRpt");

  const reps = await page.evaluate(() => PT.store.list("reports").filter((r) => r.createdBy === "Marco Salazar"));
  const si = reps.find((r) => r.type === "Daily Safety Inspection"), jh = reps.find((r) => r.type === "Pre-Task Plan (JHA)");
  expect(si.checks.filter((c) => c.result).length).toBe(nItems);
  expect(si.checks[3]).toMatchObject({ result: "Not OK", note: "Ladder not tied off – tied off at 7:20" });
  expect(jh.jha.length).toBe(6);
  const dr = reps.find((r) => r.type === "Daily Report"), ts = reps.find((r) => r.type === "Time Sheet");
  expect(dr.materials.map((m) => m.material)).toEqual(["SBS cap sheet", "Primer"]);
  expect(dr.equipmentLog[0].name).toBe("Hoist");
  expect(dr.photoIds.length).toBe(1);
  expect(ts.workers[0].hours).toBe(8);

  // Task with instructor watching, delay and cost
  await page.goto("/#/issues");
  await page.click("#newBtn");
  await page.fill(".modal input[name=title]", "Relocate conduit at RTU-2 before flashing");
  await page.selectOption(".modal select[name=type]", "Task");
  await page.selectOption(".modal select[name=assignee]", "Maria Lopez");
  await page.check(".modal input[name=watchers][value='Juan Rodarte']");
  await page.fill(".modal input[name=delayDays]", "1");
  await page.fill(".modal input[name=costImpact]", "450");
  await page.click(".modal button[type=submit]");
  await expect.poll(() => page.evaluate(() => PT.store.list("issues").some((i) => i.type === "Task"))).toBe(true);
  const task = await page.evaluate(() => PT.store.list("issues").find((i) => i.type === "Task"));
  expect(task).toMatchObject({ watchers: ["Juan Rodarte"], delayDays: "1", costImpact: "450" });

  // RFI sent to the instructor gets a sent date
  await page.goto("/#/rfis");
  await page.click("#newBtn");
  await page.fill(".modal input[name=subject]", "Drain sump depth at RD-1");
  await page.fill(".modal textarea[name=question]", "Detail 3/R-501 shows a 1.5 inch sump but the tapered plan shows 1 inch. Which governs?");
  await page.selectOption(".modal select[name=assignedTo]", "Juan Rodarte");
  await page.fill(".modal input[name=dueDate]", "2026-12-01");
  await page.click("#sendNow");
  await expect.poll(() => page.evaluate(() => PT.store.list("rfis").some((r) => r.assignedTo === "Juan Rodarte"))).toBe(true);
  const rfi = await page.evaluate(() => PT.store.list("rfis").find((r) => r.assignedTo === "Juan Rodarte"));
  expect(rfi.sentDate).toBeTruthy();
  expect(rfi.status).toBe("Open");

  // Fill in the rest programmatically and check the dashboard rubric reaches 100
  await page.evaluate(() => {
    const S = PT.store, me = "Marco Salazar", sh = S.list("sheets").find((s) => s.number === "R-101");
    const ph = S.list("photos")[0].id;
    for (let d = 2; d <= 5; d++) {
      const t0 = new Date(PT.util.today() + "T12:00:00"); t0.setDate(t0.getDate() - d); // four other days, never today's
      const date = t0.toISOString().slice(0, 10);
      S.add("reports", { type: "Daily Report", date, status: "Submitted", createdBy: me, crew: [{ trade: "JW", count: "3" }], workPerformed: "Installed tapered insulation and cover board, Area B grid 5-8.", materials: [{ material: "Polyiso", qty: "20" }], equipmentLog: [{ name: "Hoist" }], notes: "Wind picked up after lunch; covered stock and tied down.", photoIds: d < 4 ? [ph] : [] });
      S.add("reports", { type: "Time Sheet", date, status: "Submitted", createdBy: me, workers: [{ name: me, classification: "Apprentice", hours: 8 }] });
      S.add("reports", { type: "Daily Safety Inspection", date, status: "Submitted", createdBy: me, checks: Array.from({ length: 13 }, (_, k) => ({ item: "Item " + k, result: "OK", note: "" })) });
    }
    const first = S.list("reports").find((r) => r.type === "Daily Report" && r.createdBy === me && /^Installed base sheet/.test(r.workPerformed)); // the one made in the form above (whatever today's date is)
    const ts = S.list("reports").find((r) => r.type === "Time Sheet" && r.createdBy === me && r.date === first.date); ts.workers[0].classification = "Apprentice";
    S.add("docs", { name: "Cap sheet data.pdf", folder: "Materials", kind: "pdf", uploadedBy: me });
    S.add("docs", { name: "Primer SDS.pdf", folder: "Materials", kind: "pdf", uploadedBy: me });
    S.add("docs", { name: "Polyiso data sheet.pdf", folder: "Materials", kind: "pdf", uploadedBy: me });
    S.add("markups", { sheetId: sh.id, type: "cloud", layer: "published", createdBy: me, points: [[0, 0], [10, 10]] });
    for (const i of S.list("issues").filter((x) => x.createdBy === me)) Object.assign(i, { sheetId: sh.id, x: 300, y: 300, description: "Conduit sits where the new base flashing goes; electrician must relocate first.", photoIds: [ph] });
    for (let k = 0; k < 2; k++) S.add("issues", { type: "Task", number: 90 + k, title: "Task " + k, assignee: "Maria Lopez", watchers: ["Juan Rodarte"], description: "Detailed description of the task with location and what to do.", photoIds: [ph], sheetId: sh.id, x: 200, y: 200, delayDays: "0", costImpact: "0", createdBy: me, status: "Open" });
    for (const r of S.list("rfis").filter((x) => x.createdBy === me)) r.sheetIds = [sh.id];
    for (let k = 0; k < 2; k++) S.add("rfis", { number: 50 + k, subject: "RFI subject " + k, question: "A real field question that references the plans and a detail, with dimensions.", assignedTo: "Juan Rodarte", status: "Open", sentDate: "2026-10-02", dueDate: "2026-10-09", sheetIds: [sh.id], createdBy: me });
  });
  const json = await page.evaluate(() => PT.store.exportJSON());
  await page.goto("/instructor.html");
  const chooser = page.waitForEvent("filechooser");
  await page.click("#pickBtn");
  await (await chooser).setFiles({ name: "p.json", mimeType: "application/json", buffer: Buffer.from(json) });
  await expect(page.locator("td[title^='3A PlanGrid']")).toHaveText(/100\/100/);
  expect(page.errors).toEqual([]);
});

test("scale: calibrate from a detail's graphic scale bar, pick a scale, drag grips, touch magnifier", async ({ page }) => {
  // R-501 details are "AS NOTED": calibrate on detail 1's bar (0 to 1'-0" at 3" = 1'-0" = 150 units)
  await page.goto(`/#/sheet/${await sheetId(page, "R-501")}`);
  await page.waitForTimeout(400);
  await page.click("[data-tool=calibrate]");
  // detail 1 panel: x=50,y=50,w=720,h=520 -> bar starts at x+w-60-150 = 560, y+h-34 = 536
  await dragSheet(page, [560, 540], [710, 540]);
  await page.fill(".modal input[name=len]", "1'");
  await page.click(".modal button[type=submit]");
  await expect.poll(() => page.evaluate(() => PT.store.list("sheets").find((s) => s.number === "R-501").versions[0].scalePxPerFt)).toBeCloseTo(150, 0);
  // the green calibration line has grips; drag one end 150 units further -> 1 ft now = 300 units
  const cal = page.locator("[data-h='1'][data-cal] circle").last();
  await expect(cal).toBeVisible();
  const [ex, ey] = await toScreen(page, 710, 540), [fx, fy] = await toScreen(page, 860, 540);
  await page.mouse.move(ex, ey); await page.mouse.down(); await page.mouse.move(fx, fy, { steps: 6 }); await page.mouse.up();
  await expect.poll(() => page.evaluate(() => PT.store.list("sheets").find((s) => s.number === "R-501").versions[0].scalePxPerFt)).toBeCloseTo(300, 0);

  // Pick a scale from the list on R-102 (1/4" = 1'-0" -> 12.5 units/ft at 50 units per paper inch)
  await page.goto(`/#/sheet/${await sheetId(page, "R-102")}`);
  await page.waitForTimeout(400);
  await page.click("[data-tool=calibrate]");
  await page.click("#optScaleList");
  await page.selectOption(".modal select[name=preset]", { label: `1/8" = 1'-0"` });
  await page.click(".modal button[type=submit]");
  await expect.poll(() => page.evaluate(() => PT.store.list("sheets").find((s) => s.number === "R-102").versions[0].scalePxPerFt)).toBeCloseTo(6.25, 2);
  await page.click("#optScaleList");
  await page.selectOption(".modal select[name=preset]", { label: `1/4" = 1'-0"` });
  await page.click(".modal button[type=submit]");
  await expect.poll(() => page.evaluate(() => PT.store.list("sheets").find((s) => s.number === "R-102").versions[0].scalePxPerFt)).toBeCloseTo(12.5, 2);

  // Measure the 16' graphic scale bar on R-101 -> 16'-0", then drag the end grip to 8' -> 8'-0"
  await page.goto(`/#/sheet/${await sheetId(page, "R-101")}`);
  await page.waitForTimeout(400);
  await page.click("[data-tool=measure]");
  await dragSheet(page, [380, 1142], [580, 1142]); // drawingTitle(170,1120): bar at x+210 = 380, 16' * 12.5 = 200
  const val = () => page.evaluate(() => PT.store.list("markups").filter((m) => m.type === "measure").pop().value);
  await expect.poll(val).toBeCloseTo(16, 1);
  const [gx, gy] = await toScreen(page, 580, 1142), [hx, hy] = await toScreen(page, 480, 1142);
  await page.mouse.move(gx, gy); await page.mouse.down(); await page.mouse.move(hx, hy, { steps: 6 }); await page.mouse.up();
  await expect.poll(val).toBeCloseTo(8, 1);

  // Touch: the magnifier appears while the finger is down and hides when it lifts
  const [tx, ty] = await toScreen(page, 300, 600);
  await page.evaluate(([x, y]) => {
    const w = document.querySelector("#canvasWrap");
    const ev = (type, dx) => w.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "touch", clientX: x + dx, clientY: y, bubbles: true, isPrimary: true, button: 0 }));
    ev("pointerdown", 0); ev("pointermove", 40);
    window.__loupe = !document.querySelector("#loupe").classList.contains("hidden");
    ev("pointerup", 40);
  }, [tx, ty]);
  expect(await page.evaluate(() => window.__loupe)).toBe(true);
  await expect(page.locator("#loupe")).toBeHidden();
  expect(page.errors).toEqual([]);
});

test("text tool: edit existing text, and a lost pointer-up never blocks the other tools", async ({ page }) => {
  await page.goto(`/#/sheet/${await sheetId(page, "R-101")}`);
  await page.waitForTimeout(400);
  await page.click("[data-tool=text]");
  await clickSheet(page, 400, 400);
  await page.fill(".modal textarea[name=text]", "FIELD NOTE");
  await page.click(".modal button[type=submit]");
  // clicking the text again with the Text tool edits it instead of adding another
  await clickSheet(page, 420, 392);
  await expect(page.locator(".modal h2")).toHaveText("Edit text");
  await page.fill(".modal textarea[name=text]", "FIELD NOTE 2");
  await page.click(".modal button[type=submit]");
  const texts = await page.evaluate(() => PT.store.list("markups").filter((m) => m.type === "text").map((m) => m.text));
  expect(texts).toEqual(["FIELD NOTE 2"]);
  // simulate a press whose "up" never arrives (what used to freeze the tools)
  await page.click("[data-tool=line]");
  const [sx, sy] = await toScreen(page, 300, 700);
  await page.evaluate(([x, y]) => document.querySelector("#canvasWrap").dispatchEvent(new PointerEvent("pointerdown", { pointerId: 42, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, bubbles: true })), [sx, sy]);
  await dragSheet(page, [500, 500], [700, 500]);
  await expect.poll(() => page.evaluate(() => PT.store.list("markups").filter((m) => m.type === "line").length)).toBe(1);
  expect(page.errors).toEqual([]);
});

test("RFI round trip: apprentice sends to instructor, instructor answers in dashboard, apprentice imports answer", async ({ page }) => {
  await page.goto("/#/settings");
  await page.selectOption("#prof select[name=name]", "Tony Guzman");
  await page.click("#prof button.btn-primary");
  await page.goto("/#/rfis");
  await page.click("#newBtn");
  await page.fill(".modal input[name=subject]", "Cricket at RTU-4 missing on R-102");
  await page.fill(".modal textarea[name=question]", "R-101 Rev 1 note 6 requires a cricket at RTU-4 but R-102 was not revised. Please provide cricket size and slope.");
  await page.selectOption(".modal select[name=assignedTo]", "Juan Rodarte");
  await page.fill(".modal input[name=dueDate]", "2026-12-01");
  await page.click("#sendNow");
  await expect.poll(() => page.evaluate(() => PT.store.list("rfis").some((r) => r.assignedTo === "Juan Rodarte"))).toBe(true);
  const backup = await page.evaluate(() => PT.store.exportJSON());
  await page.waitForTimeout(600); // let the app save before leaving the page

  await page.goto("/instructor.html");
  await page.evaluate(() => localStorage.clear()); await page.reload();
  const ch = page.waitForEvent("filechooser"); await page.click("#pickBtn");
  await (await ch).setFiles({ name: "rfi.json", mimeType: "application/json", buffer: Buffer.from(backup) });
  await expect(page.locator("#inboxBtn")).toContainText("1 to answer");
  await page.click("#inboxBtn");
  await expect(page.locator(".rfi-card")).toContainText("Cricket at RTU-4");
  await page.fill(".rfi-card textarea[data-ans]", "Provide a 1/2\" per foot cricket, 4' wide, on the upslope side of RTU-4.");
  const dl = page.waitForEvent("download"); await page.click("#dlAns");
  const file = await (await dl).path();
  const answers = require("fs").readFileSync(file);

  await page.goto("/#/rfis");
  await expect(page.locator("#ansBtn")).toBeVisible();
  const ch2 = page.waitForEvent("filechooser"); await page.click("#ansBtn");
  await (await ch2).setFiles({ name: "rfi-answers.json", mimeType: "application/json", buffer: answers });
  await expect.poll(() => page.evaluate(() => PT.store.list("rfis").find((r) => r.assignedTo === "Juan Rodarte")?.status)).toBe("Answered");
  const r = await page.evaluate(() => PT.store.list("rfis").find((r) => r.assignedTo === "Juan Rodarte"));
  expect(r.answer).toContain("1/2");
  expect(r.answeredBy).toBe("Juan Rodarte");
  expect(page.errors).toEqual([]);
});

test("long forms keep their buttons on screen (tablet) and the class roster is on the team", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.goto("/#/issues");
  await page.click("#newBtn");
  for (const sel of [".modal button[type=submit]", ".modal footer button[data-close]"]) {
    const b = await page.locator(sel).boundingBox();
    expect(b.y + b.height).toBeLessThanOrEqual(700);
  }
  await page.keyboard.press("Escape");
  await page.goto("/#/team");
  await expect(page.locator(".person")).toHaveCount(5 + 1 + 16);
  await expect(page.locator(".person", { hasText: "Juan Rodarte" })).toContainText("jrodarte@centralvalleyjatc.com");
  await expect(page.locator(".person", { hasText: "Ivan Contreras" })).toContainText("Sequoia Commercial Roofing");
  await expect(page.locator(".person", { hasText: "Tony Guzman" }).locator(".roster-no")).toHaveText("#5");
  expect(await page.locator(".roster-no").allTextContents()).toEqual(Array.from({ length: 16 }, (_, i) => `#${i + 1}`));
  await expect(page.locator(".note-made-up")).toContainText("made up");
  // profile: picking your name fills employer + practice e-mail
  await page.goto("/#/settings");
  await page.selectOption("#prof select[name=name]", "Tony Guzman");
  await page.dispatchEvent("#prof select[name=name]", "change");
  await expect(page.locator("#prof input[name=company]")).toHaveValue("San Joaquin Roof & Deck Co.");
  await expect(page.locator("#prof input[name=email]")).toHaveValue("tony.guzman.roofer27@gmail.com");
  await page.click("#rndCo");
  await expect(page.locator("#prof input[name=company]")).not.toHaveValue("San Joaquin Roof & Deck Co.");
  await page.click("#rndEm");
  await expect(page.locator("#prof input[name=email]")).toHaveValue(/27@gmail\.com$|_27@gmail\.com$/);
  expect(page.errors).toEqual([]);
});

test("practice plans load in one tap as their own project, with a practice exercise", async ({ page }) => {
  test.setTimeout(180000);
  await page.goto("/#/sheets");
  await page.click("#ppBtn");
  await expect.poll(() => page.evaluate(() => PT.store.list("sheets").length), { timeout: 150000 }).toBe(11);
  const info = await page.evaluate(() => ({ p: PT.store.project().name, nums: PT.store.list("sheets").map((s) => s.number), q: !!PT.quizzes.find("practice") }));
  expect(info.p).toContain("practice");
  expect(info.nums).toEqual(["G001", "A101D", "A101", "A501", "A502", "M101", "M102D", "M102", "M501", "M502", "M503"]);
  expect(info.q).toBe(true);
  await page.goto("/#/"); await page.goto("/#/sheets"); await page.click("#ppBtn"); // second tap just switches back, no duplicates
  expect(await page.evaluate(() => PT.store.get().sheets.filter((s) => (s.tags || []).includes("Practice set")).length)).toBe(11);
  expect(page.errors).toEqual([]);
});

test("zooming in redraws the sheet sharp (practice plans from the PDF, sample sheets from the drawing)", async ({ page }) => {
  test.setTimeout(180000);
  const sharp = () => page.evaluate(() => {
    const V = PT.viewer.current(), s = V.sharp, el = document.querySelector("#stage canvas.sharp"); if (!s || !el) return null;
    const r = document.querySelector("#canvasWrap").getBoundingClientRect();
    const d = el.getContext("2d").getImageData(0, 0, el.width, el.height).data; let dark = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i] < 90) dark++;
    return { n: document.querySelectorAll("#stage canvas.sharp").length, perUnit: s.k / V.z, dark,
      covers: s.x0 <= Math.max(0, -V.tx / V.z) + 1 && s.y0 <= Math.max(0, -V.ty / V.z) + 1 && s.x1 >= Math.min(V.ver.w, (r.width - V.tx) / V.z) - 1 && s.y1 >= Math.min(V.ver.h, (r.height - V.ty) / V.z) - 1,
      under: el.nextElementSibling.id, pxPerUnit: s.k, picture: document.querySelector("#sheetImg").naturalWidth / V.ver.w };
  });
  const zoomIn = async (n) => { for (let i = 0; i < n; i++) await page.click("#zoomIn"); };

  // built-in sample sheet: nothing extra when the whole sheet fits, a redraw when zoomed in
  await page.goto(`/#/sheet/${await sheetId(page, "R-101")}`);
  await expect.poll(() => page.evaluate(() => document.querySelector("#sheetImg").naturalWidth)).toBeGreaterThan(0);
  await page.waitForTimeout(400);
  expect(await sharp()).toBeNull();
  await zoomIn(7);
  await expect.poll(sharp).not.toBeNull();
  let s = await sharp();
  expect(s.n).toBe(1); expect(s.covers).toBe(true); expect(s.under).toBe("overlay"); expect(s.dark).toBeGreaterThan(50);
  expect(s.perUnit).toBeGreaterThan(0.9);

  // practice plans: the PDF is kept on the device and the part on screen is redrawn from it
  await page.goto("/#/sheets"); await page.click("#ppBtn");
  await expect.poll(() => page.evaluate(() => PT.store.list("sheets").length), { timeout: 150000 }).toBe(11);
  expect(await page.evaluate(async () => (await PT.store.kvGet("practice-pdf")).byteLength)).toBeGreaterThan(1e6);
  const before = await page.evaluate(() => JSON.stringify(PT.store.list("sheets").map((x) => [x.id, x.versions[0].w, x.versions[0].h])));
  await page.goto(`/#/sheet/${await sheetId(page, "A101")}`);
  await expect.poll(() => page.evaluate(() => document.querySelector("#sheetImg").naturalWidth)).toBeGreaterThan(0);
  await zoomIn(8);
  await expect.poll(sharp, { timeout: 20000 }).not.toBeNull();
  await expect.poll(async () => (await sharp()).covers, { timeout: 20000 }).toBe(true);
  s = await sharp();
  expect(s.pxPerUnit).toBeGreaterThan(s.picture * 1.5); // more detail than the stored picture
  expect(s.dark).toBeGreaterThan(50); expect(s.under).toBe("overlay");
  // pan: the redraw follows
  const box = await page.locator("#canvasWrap").boundingBox();
  await page.mouse.move(box.x + 400, box.y + 300); await page.mouse.down(); await page.mouse.move(box.x + 100, box.y + 120, { steps: 6 }); await page.mouse.up();
  await expect.poll(async () => (await sharp())?.covers, { timeout: 20000 }).toBe(true);
  // fit: practice sheets are still drawn from the PDF (the stored picture is low resolution), at the size on screen
  await page.click("#zoomFit");
  await expect.poll(async () => { const x = await sharp(); return !!x && x.covers && x.perUnit > 0.9 && x.perUnit < 1.1; }, { timeout: 20000 }).toBe(true);
  // comparing versions shows a different picture, so the redraw is taken away
  await page.evaluate(() => { PT.viewer.current().compare = { url: "x" }; document.querySelector("#zoomIn").click(); });
  await expect.poll(sharp).toBeNull();
  await page.evaluate(() => { PT.viewer.current().compare = null; document.querySelector("#zoomIn").click(); });
  await expect.poll(sharp, { timeout: 20000 }).not.toBeNull();

  // a device that loaded the plans before this update has no PDF saved: it is fetched again quietly
  await page.evaluate(() => new Promise((res) => { const q = indexedDB.open("plan-trainer", 1); q.onsuccess = () => { const tx = q.result.transaction("kv", "readwrite"); tx.objectStore("kv").delete("practice-pdf"); tx.oncomplete = res; }; }));
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!document.querySelector("#sheetImg")?.naturalWidth)).toBe(true);
  await zoomIn(8);
  await expect.poll(sharp, { timeout: 60000 }).not.toBeNull();
  await expect.poll(() => page.evaluate(async () => (await PT.store.kvGet("practice-pdf"))?.byteLength || 0), { timeout: 20000 }).toBeGreaterThan(1e6);
  // sheet sizes (and so every markup and measurement) are untouched
  expect(await page.evaluate(() => JSON.stringify(PT.store.list("sheets").map((x) => [x.id, x.versions[0].w, x.versions[0].h])))).toBe(before);
  expect(page.errors).toEqual([]);
});

test("apprentices can't answer RFIs sent to the instructor; duplicate answers don't repeat", async ({ page }) => {
  await page.goto("/#/settings"); await page.selectOption("#prof select[name=name]", "Luis Herrera"); await page.click("#prof button.btn-primary");
  await page.goto("/#/rfis"); await page.click("#newBtn");
  await page.fill(".modal input[name=subject]", "Curb height"); await page.fill(".modal textarea[name=question]", "Is 8 in. enough at RTU-4?");
  await page.selectOption(".modal select[name=assignedTo]", "Juan Rodarte"); await page.click("#sendNow");
  const id = await page.evaluate(() => PT.store.list("rfis").find((r) => r.subject === "Curb height").id);
  await page.click(`tr[data-id="${id}"]`);
  await expect(page.locator(".modal textarea[name=answer]")).toHaveCount(0);
  expect(await page.locator(".modal select[name=status] option").allTextContents()).not.toContain("Answered");
  await expect(page.locator(".modal")).toContainText("Waiting for Juan Rodarte");
  await page.selectOption(".modal select[name=status]", "Open"); await page.click(".modal button[type=submit]");
  // the same RFI copied into a team gets two answers (own id + original id): newest wins, applied once
  await page.evaluate((id) => { const r = PT.store.find("rfis", id); PT.store.get().rfis.push({ ...r, id: "copy1", copiedFrom: id }); }, id);
  const ans = (id2) => ({ type: "plan-trainer-rfi-answers", answers: [{ id, answer: "Raise to 14 in.", answeredBy: "Juan Rodarte", answeredAt: "2026-10-01T10:00:00Z" }, { id: "copy1", answer: "old", answeredBy: "Juan Rodarte", answeredAt: "2026-09-30T10:00:00Z" }] });
  const n1 = await page.evaluate((a) => PT.store.applyRfiAnswers(a), ans());
  const n2 = await page.evaluate((a) => PT.store.applyRfiAnswers(a), ans());
  expect(n1).toBe(2); expect(n2).toBe(0);
  expect(await page.evaluate(() => PT.store.get().rfis.filter((r) => r.subject === "Curb height").map((r) => r.status + ":" + r.answer))).toEqual(["Answered:Raise to 14 in.", "Answered:Raise to 14 in."]);
  expect(page.errors).toEqual([]);
});

test("practice plans: if the download is blocked, the app explains and lets you pick the saved PDF", async ({ page }) => {
  test.setTimeout(180000);
  await page.route(/jatc-training-center-practice-plans\.pdf/, (r) => r.abort("failed"));
  await page.goto("/#/sheets");
  await page.click("#ppBtn");
  await expect(page.locator(".pp-fallback")).toBeVisible({ timeout: 30000 });
  await expect(page.locator(".pp-fallback")).toContainText("Choose the saved PDF");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#ppPick")]);
  await chooser.setFiles(require("path").join(__dirname, "..", "app", "plans", "jatc-training-center-practice-plans.pdf"));
  await expect.poll(() => page.evaluate(() => PT.store.list("sheets").length), { timeout: 150000 }).toBe(11);
  expect(page.errors.filter((e) => !/Failed to fetch|ERR_FAILED/.test(e))).toEqual([]);
});

test("class roster: when the instructor renames a roster number, the Team page shows the new name (no duplicate)", async ({ page }) => {
  await page.goto("/#/team");
  await expect(page.locator(".person", { hasText: "Adrian Castillo" }).locator(".roster-no")).toHaveText("#1");
  const before = await page.locator(".person").count();
  await page.route("**/js/roster.js*", async (r) => { const res = await r.fetch(); r.fulfill({ response: res, body: (await res.text()).replace('[1, "Adrian Castillo"', '[1, "Pat Sample"') }); });
  await page.reload();
  await expect(page.locator(".person", { hasText: "Pat Sample" }).locator(".roster-no")).toHaveText("#1");
  await expect(page.locator(".person", { hasText: "Pat Sample" })).toContainText("pat.sample.roofer27@gmail.com");
  await expect(page.locator(".person", { hasText: "Adrian Castillo" })).toHaveCount(0);
  await expect(page.locator(".person")).toHaveCount(before);
  expect(page.errors).toEqual([]);
});

test("length box: type the real length or area and the markup resizes to the sheet scale", async ({ page }) => {
  await page.goto(`/#/sheet/${await sheetId(page, "R-101")}`);
  await page.waitForTimeout(400);
  await page.click("[data-tool=measure]");
  await dragSheet(page, [X(0), Y(0)], [X(96), Y(0)]);              // a little short of the 100' parapet
  await expect(page.locator("#selLen")).toBeVisible();
  await page.fill("#selLen", "100'-0\"");
  await page.click("#selLenSet");
  const m = await page.evaluate(() => PT.store.list("markups").filter((x) => x.type === "measure").pop());
  expect(Math.abs(m.value - 100)).toBeLessThan(0.05);
  expect(await done(page)).toContain("measure_parapet");
  // area: type square feet
  await page.click("[data-tool=area]");
  for (const [a, b] of [[60, 0], [98, 0], [98, 64], [60, 64]]) await clickSheet(page, X(a), Y(b));
  await page.keyboard.press("Enter");
  const area = await page.evaluate(() => PT.store.list("markups").filter((x) => x.type === "area").pop());
  await page.evaluate((id) => PT.viewer.current() && document.querySelector(`[data-mk="${id}"]`)?.click(), area.id);
  await page.fill("#selLen", "2560");
  await page.click("#selLenSet");
  const a2 = await page.evaluate((id) => PT.store.find("markups", id).value, area.id);
  expect(Math.abs(a2 - 2560)).toBeLessThan(1);
  // undo puts it back
  await page.keyboard.press("Control+z");
  expect(Math.abs(await page.evaluate((id) => PT.store.find("markups", id).value, area.id) - 2560)).toBeGreaterThan(5);
  expect(page.errors).toEqual([]);
});

test("measured quiz answers a little off still count", async ({ page }) => {
  await page.goto("/instructor.html");
  const r = await page.evaluate(() => {
    const q = { id: "x", type: "num", unit: "LF", measured: true }, q2 = { id: "y", type: "num", unit: "inches" };
    const sc = PT.grading._scoreQuestion || null;
    return sc ? [sc(q, 103, { v: 100 }, 1).status, sc(q, "98'-6\"", { v: 100 }, 1).status, sc(q, 110, { v: 100 }, 1).status, sc(q2, 7.5, { v: 8 }, 1).status] : null;
  });
  expect(r).toEqual(["ok", "ok", "wrong", "wrong"]);
});

test("export for presentation builds a PowerPoint of the team's work", async ({ page }) => {
  test.setTimeout(150000);
  await page.goto("/");
  const info = await page.evaluate(async () => {
    const S = PT.store, sheet = S.list("sheets").find((s) => s.number === "R-101");
    S.add("issues", { type: "Task", title: "Re-flash RTU-4 curb", description: "Curb is too short for 8 inch base flashing on the low side. Raise curb.", assignee: "Ana", sheetId: sheet.id, x: 1000, y: 700, status: "Open", delayDays: 2, costImpact: "$450" });
    S.add("rfis", { number: 1, subject: "RTU-4 curb height", question: "Detail 4/R-501 shows 8 inches of flashing but the taper leaves 5 inches. Which governs?", status: "Open", sentDate: "2026-12-15", dueDate: "2026-12-17", sheetIds: [sheet.id] });
    S.add("reports", { type: "Daily Report", status: "Submitted", date: "2026-12-15", workPerformed: "Tore off Area A, installed polyiso", materials: [{ material: "Polyiso 2in", qty: 40, unit: "boards" }], crew: [{ trade: "Roofer", count: 5 }] });
    S.add("reports", { type: "Daily Safety Inspection", status: "Submitted", date: "2026-12-15", area: "Roof Area A", checks: [{ item: "Warning line", result: "OK" }, { item: "Ladder tied off", result: "Not OK", note: "tied off at 9:10" }] });
    S.add("reports", { type: "Pre-Task Plan (JHA)", status: "Submitted", date: "2026-12-15", task: "Tear-off", jha: [{ step: "Tear-off", hazard: "Falls at edge", control: "Warning line 6 ft, monitor" }] });
    const { p, name } = await PT.present.build();
    const b = await p.write({ outputType: "base64" });
    return { name, b, slides: p.slides.length };
  });
  expect(info.slides).toBeGreaterThanOrEqual(8);
  require("fs").writeFileSync("test-results/presentation.pptx", Buffer.from(info.b, "base64"));
  expect(page.errors).toEqual([]);
});

test("double-click a measurement opens the length box", async ({ page }) => {
  await page.goto(`/#/sheet/${await sheetId(page, "R-101")}`);
  await page.waitForTimeout(400);
  await page.click("[data-tool=measure]");
  await dragSheet(page, [X(0), Y(0)], [X(96), Y(0)]);
  await page.click("[data-tool=select]");
  const [sx, sy] = await toScreen(page, X(48), Y(0));
  await page.mouse.dblclick(sx, sy);
  await expect(page.locator('#lenPop input')).toBeVisible();
  // tapping anywhere else closes it without changing anything
  await page.locator("#sidePanel").click({ position: { x: 10, y: 10 } });
  await expect(page.locator("#lenPop")).toHaveCount(0);
  await page.mouse.dblclick(sx, sy);
  await page.fill('#lenPop input', "100'");
  await page.keyboard.press("Enter");
  await expect(page.locator("#lenPop")).toHaveCount(0);
  const m = await page.evaluate(() => PT.store.list("markups").filter((x) => x.type === "measure").pop());
  expect(Math.abs(m.value - 100)).toBeLessThan(0.05);
  expect(page.errors).toEqual([]);
});

test("made-up name: only class-list names are accepted, and fixing the name moves the work over", async ({ page }) => {
  // an older version let someone type any name
  await page.evaluate(() => { const S = PT.store; S.get().user.name = "Bob Builder"; S.add("issues", { type: "Task", title: "Bob's task", createdBy: "Bob Builder", status: "Open" }); S.add("team", { name: "Bob Builder", role: "Apprentice", company: "x" }); S.emit(); });
  await page.goto("/#/settings");
  await page.waitForTimeout(600); // let the "Set your name" mission toast redraw the page first
  // the old name can stay (shown as not on the class list) ...
  await expect(page.locator("#prof select[name=name] option:checked")).toHaveText("Bob Builder (not on the class list)");
  // ... but a new made-up name is refused
  await page.evaluate(() => { const o = new Option("Sponge Bob", "Sponge Bob", true, true); document.querySelector("#prof select[name=name]").add(o); });
  await page.click("#prof button.btn-primary");
  expect(await page.evaluate(() => PT.store.get().user.name)).toBe("Bob Builder");
  await page.waitForTimeout(400);
  await page.selectOption("#prof select[name=name]", "Adrian Castillo");
  await page.click("#prof button.btn-primary");
  const r = await page.evaluate(() => ({ me: PT.store.get().user.name, task: PT.store.list("issues").find((i) => i.title === "Bob's task").createdBy, bob: PT.store.list("team").some((t) => t.name === "Bob Builder") }));
  expect(r).toEqual({ me: "Adrian Castillo", task: "Adrian Castillo", bob: false });
  expect(page.errors).toEqual([]);
});

test("instructor dashboard loads only this week's turn-ins unless you pick more", async ({ page }) => {
  const stub = `;(() => { const now = new Date(), old = new Date(Date.now() - 40 * 864e5);
    const mk = (name, at) => ({ slug: name.toLowerCase().replace(/\\W+/g, "-"), name, classYear: "3A", at: at.toISOString(), chunks: 1, size: 1 });
    const subs = [mk("Adrian Castillo", now), mk("Old Class Person", old)];
    Object.assign(PT.rfiLive, { enabled: () => true, startInstructor: () => {}, turnIns: async () => subs,
      fetchTurnIn: async (s) => { const st = JSON.parse(window.__base); st.user = { ...st.user, name: s.name, classYear: "3A" }; return st; } }); })();`;
  await page.route("**/js/rfi-live.js*", async (r) => { const res = await r.fetch(); r.fulfill({ response: res, body: (await res.text()) + stub }); });
  await page.goto("/");
  const base = await page.evaluate(() => PT.store.exportJSON());
  await page.goto("/instructor.html");
  await page.evaluate((b) => { localStorage.removeItem("pt-instr-range"); window.__base = b; }, base);
  await page.click("#cloudBtn");
  await expect(page.locator("#main")).toContainText("Adrian Castillo");
  await expect(page.locator("#main")).not.toContainText("Old Class Person");
  await page.selectOption("#rangeSel", "all");
  await expect(page.locator("#main")).toContainText("Old Class Person");
  await page.selectOption("#rangeSel", "week");
  await expect(page.locator("#main")).not.toContainText("Old Class Person");
});

test("photo pin on a sheet (camera or library) and drawing on the photo", async ({ page }) => {
  await page.goto(`/#/sheet/${await sheetId(page, "R-101")}`);
  await page.waitForTimeout(400);
  await page.click("[data-tool=photo]");
  await clickSheet(page, X(30), Y(20));
  await expect(page.locator("[data-src=camera]")).toBeVisible();
  const ch = page.waitForEvent("filechooser");
  await page.click("[data-src=library]");
  await (await ch).setFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
  await page.fill(".modal input[name=caption]", "Blister near RTU-2");
  await page.locator(".modal button[type=submit]").last().click();
  const ph = await page.evaluate(() => PT.store.list("photos").filter((p) => p.caption === "Blister near RTU-2").map((p) => [p.sheetId != null, p.x != null]));
  expect(ph).toEqual([[true, true]]);
  // mark up the photo
  const id = await page.evaluate(() => PT.store.list("photos").find((p) => p.caption === "Blister near RTU-2").id);
  await page.evaluate((id) => PT.views.photoViewer(id), id);
  await page.click("#mkPh");
  const can = page.locator("#pmCan"); await expect(can).toBeVisible();
  const b = await can.boundingBox();
  await page.mouse.move(b.x + 5, b.y + 5); await page.mouse.down(); await page.mouse.move(b.x + b.width - 5, b.y + b.height - 5, { steps: 5 }); await page.mouse.up();
  await page.locator(".modal button[type=submit]").last().click();
  const r = await page.evaluate((id) => { const p = PT.store.find("photos", id); return [p.markedUp, !!p.original, p.dataUrl !== p.original]; }, id);
  expect(r).toEqual([true, true, true]);
  expect(page.errors).toEqual([]);
});

test("hyperlink: first tap selects it, Edit link changes where it goes, tap again opens it", async ({ page }) => {
  const ids = await page.evaluate(() => { const L = PT.store.list("sheets"); return { r101: L.find((s) => s.number === "R-101").id, r102: L.find((s) => s.number === "R-102").id, r601: L.find((s) => s.number === "R-601").id }; });
  await page.evaluate(([ids, pts]) => PT.store.add("markups", { sheetId: ids.r101, type: "link", layer: "published", color: "#1f6fd1", points: pts, target: ids.r102, createdBy: "x" }), [ids, [[X(20), Y(10)], [X(40), Y(25)]]]);
  await page.goto(`/#/sheet/${ids.r101}`);
  await page.waitForTimeout(400);
  await page.click("[data-tool=select]");
  await clickSheet(page, X(30), Y(17));
  await expect(page.locator("#selEditLink")).toBeVisible();      // selected, not opened
  await page.click("#selEditLink");
  await page.selectOption(".modal select[name=target]", ids.r601);
  await page.locator(".modal button[type=submit]").last().click();
  expect(await page.evaluate(() => PT.store.list("markups").find((m) => m.type === "link").target)).toBe(ids.r601);
  await page.waitForTimeout(500);
  await clickSheet(page, X(30), Y(17));                          // tap the selected link: opens it
  await expect.poll(() => page.evaluate(() => location.hash)).toContain(ids.r601);
  expect(page.errors).toEqual([]);
});

test("trainer and Instructor Dashboard open in their own tabs and switch back without reloading", async ({ page, context }) => {
  await page.goto("/#/settings");
  const [dash] = await Promise.all([context.waitForEvent("page"), page.click("a[data-tab=pt-dashboard]")]);
  await dash.waitForURL(/instructor\.html/);  // the tab opens blank, then goes to the dashboard
  await dash.evaluate(() => (window.__stay = 1));                      // proves the dashboard tab isn't reloaded later
  const pages0 = context.pages().length;
  await dash.click("a[data-tab=pt-app]");                               // back to the trainer: the existing tab, not a new one
  await page.waitForTimeout(400);
  expect(context.pages().length).toBe(pages0);
  await page.click("a[data-tab=pt-dashboard]");                         // and to the dashboard again: same tab, still loaded
  await page.waitForTimeout(400);
  expect(context.pages().length).toBe(pages0);
  expect(await dash.evaluate(() => window.__stay)).toBe(1);
});

test("Reedley College plans: one tap loads 8 named sheets, sharp zoom, no duplicates", async ({ page }) => {
  test.setTimeout(240000);
  await page.goto("/#/sheets");
  await page.click("#rcBtn");
  await expect.poll(() => page.evaluate(() => PT.store.list("sheets").filter((s) => (s.tags || []).includes("Reedley set")).length), { timeout: 200000 }).toBe(8);
  const info = await page.evaluate(() => ({ p: PT.store.project().name, nums: PT.store.list("sheets").map((s) => s.number) }));
  expect(info.p).toContain("Reedley");
  expect(info.nums).toEqual(["G000", "A100", "A501", "A502", "A503", "A800", "A801", "A802"]);
  // the specs, addendum and bid documents come with them, and every file is really there
  const docs = await page.evaluate(() => PT.store.list("docs").filter((d) => d.id.startsWith("rcd-")).map((d) => d.url));
  expect(docs.length).toBe(11);
  for (const u of docs) expect((await page.request.get(u)).status()).toBe(200);
  await page.goto("/#/documents");
  await page.click("text=Division 07");
  await expect(page.locator(".modal iframe.doc-frame")).toHaveAttribute("src", /div-07/);
  await page.locator(".modal [data-close]").first().click(); await page.click("#rcDocs");   // already there: no duplicates
  expect(await page.evaluate(() => PT.store.list("docs").filter((d) => d.id.startsWith("rcd-")).length)).toBe(11);
  const id = await page.evaluate(() => PT.store.list("sheets").find((s) => s.number === "A502").id);
  await page.goto(`/#/sheet/${id}`);
  await page.waitForTimeout(500);
  for (let k = 0; k < 4; k++) await page.click("button:has-text('Zoom in')");
  await expect.poll(() => page.evaluate(() => !!PT.viewer.current().sharp), { timeout: 30000 }).toBe(true);
  await page.goto("/#/sheets"); await page.click("#rcBtn");
  expect(await page.evaluate(() => PT.store.get().sheets.filter((s) => (s.tags || []).includes("Reedley set")).length)).toBe(8);
  expect(page.errors).toEqual([]);
});

test("Reedley College plans: if the download is blocked, pick the PDF from Canvas", async ({ page }) => {
  test.setTimeout(240000);
  await page.route("**/reedley-college-roofing-plans.pdf*", (r) => r.abort());
  await page.goto("/#/sheets");
  await page.click("#rcBtn");
  await expect(page.locator("#rcPick")).toBeVisible({ timeout: 30000 });
  const ch = page.waitForEvent("filechooser"); await page.click("#rcPick");
  await (await ch).setFiles("app/plans/reedley-college-roofing-plans.pdf");
  await expect.poll(() => page.evaluate(() => PT.store.list("sheets").filter((s) => (s.tags || []).includes("Reedley set")).length), { timeout: 200000 }).toBe(8);
  expect(page.errors.filter((e) => !/Failed to fetch|ERR_FAILED|network/i.test(e))).toEqual([]);
});

test("work done in another project (Reedley) can go into the team: ask when sending the team file", async ({ page }) => {
  test.setTimeout(240000);
  await page.goto("/#/settings");
  await page.selectOption("#prof select[name=name]", "Adrian Castillo"); await page.click("#prof button.btn-primary");
  // Reedley loaded outside the team, an RFI made there
  await page.goto("/#/sheets"); await page.click("#rcBtn");
  await expect.poll(() => page.evaluate(() => PT.store.list("sheets").filter((s) => s.id.startsWith("rc-")).length), { timeout: 200000 }).toBe(8);
  const rp = await page.evaluate(() => { const S = PT.store, sh = S.list("sheets").find((s) => s.number === "A502");
    S.add("rfis", { number: 1, subject: "Reedley RFI", question: "Which adhesive for the backer sheet? Section 07 52 16 2.5 C is blank.", status: "Open", createdBy: "Adrian Castillo", sheetIds: [sh.id] });
    S.add("markups", { sheetId: sh.id, type: "cloud", layer: "published", color: "#e03131", points: [[100, 100], [300, 200]], createdBy: "Adrian Castillo" });
    return S.project().id; });
  // then a team project
  const tid = await page.evaluate(() => { PT.store.newTeamProject({ name: "Team Reedley", members: ["Luis Herrera"] }); return PT.store.project().id; });
  await page.goto("/#/teamproject");
  await expect(page.locator(`[data-movein="${tid}"]`)).toBeVisible();          // the card says there is work elsewhere
  await page.click(`[data-send="${tid}"]`);
  await expect(page.locator(".modal input[name=mv]")).toBeChecked();             // Reedley work is checked
  await page.locator(".modal button[type=submit]").last().click();
  const r = await page.evaluate(([tid, rp]) => { const st = PT.store.get();
    return { rfiTeam: st.rfis.filter((x) => x.projectId === tid && x.subject === "Reedley RFI").length, rfiOld: st.rfis.filter((x) => x.projectId === rp && x.subject === "Reedley RFI").length,
      sheets: st.sheets.filter((s) => s.projectId === tid && s.id.startsWith(`rc-${tid}-`)).length, rfiSheet: st.sheets.find((s) => s.id === st.rfis.find((x) => x.projectId === tid && x.subject === "Reedley RFI").sheetIds[0])?.number,
      mk: st.markups.filter((m) => m.projectId === tid && m.type === "cloud").length, docs: st.docs.filter((d) => d.projectId === tid && d.id.startsWith("rcd-")).length }; }, [tid, rp]);
  expect(r).toEqual({ rfiTeam: 1, rfiOld: 0, sheets: 8, rfiSheet: "A502", mk: 1, docs: 11 });
  // and uploads ask which project
  await page.goto("/#/documents"); await page.click("#upBtn");
  await expect(page.locator(".modal select[name=pid]")).toBeVisible();
  expect(page.errors).toEqual([]);
});

test("dashboard: backup files from earlier classes are skipped unless you pick more weeks", async ({ page }) => {
  await page.goto("/#/settings");
  await page.selectOption("#prof select[name=name]", "Adrian Castillo"); await page.click("#prof button.btn-primary");
  await page.waitForTimeout(300);
  const json = await page.evaluate(() => { const s = JSON.parse(PT.store.exportJSON()), old = new Date(Date.now() - 40 * 864e5).toISOString();
    s.user.name = "Old Class Person"; s.events.forEach((e) => (e.at = old)); s.settings.turnedInAt = old;
    for (const c of ["reports", "issues", "rfis", "markups", "docs", "photos"]) (s[c] || []).forEach((r) => { r.updatedAt = old; r.createdAt = old; });
    return JSON.stringify(s); });
  const now = await page.evaluate(() => PT.store.exportJSON());
  await page.goto("/instructor.html");
  await page.evaluate(() => localStorage.removeItem("pt-instr-range")); await page.reload();
  const drop = async (files) => { const ch = page.waitForEvent("filechooser"); await page.click("#pickBtn"); await (await ch).setFiles(files); };
  await drop([{ name: "old.json", mimeType: "application/json", buffer: Buffer.from(json) }, { name: "now.json", mimeType: "application/json", buffer: Buffer.from(now) }]);
  await expect(page.locator("#main")).toContainText("Adrian Castillo");
  await expect(page.locator("#main")).not.toContainText("Old Class Person");
  await page.selectOption("#rangeSel", "all");
  await drop([{ name: "old.json", mimeType: "application/json", buffer: Buffer.from(json) }]);
  await expect(page.locator("#main")).toContainText("Old Class Person");
});

test("a new class week: the app asks before starting fresh (keep it, or start fresh with the old work saved)", async ({ page }) => {
  await page.goto("/#/settings");
  await page.selectOption("#prof select[name=name]", "Adrian Castillo"); await page.click("#prof button.btn-primary");
  await page.waitForTimeout(300);
  await page.evaluate(() => PT.store.add("rfis", { number: 9, subject: "Old week RFI", question: "q", status: "Draft", createdBy: "Adrian Castillo" }));
  await page.waitForTimeout(800); await page.reload();
  await expect(page.locator(".modal")).toHaveCount(0);                      // same week: nothing asked
  await page.evaluate(() => { const st = PT.store.get(), old = new Date(Date.now() - 14 * 864e5).toISOString();
    st.events.forEach((e) => (e.at = old)); for (const c of ["reports", "issues", "rfis", "docs", "photos"]) st[c].forEach((r) => { r.createdAt = old; r.updatedAt = old; }); PT.store.emit(); });
  await page.waitForTimeout(800); await page.reload();
  await expect(page.locator(".modal")).toContainText("Work from an earlier class");
  await page.locator(".modal [data-close]").last().click();                 // Keep it
  expect(await page.evaluate(() => PT.store.list("rfis").some((x) => x.subject === "Old week RFI"))).toBe(true);
  await page.waitForTimeout(800); await page.reload();
  await expect(page.locator(".modal")).toHaveCount(0);                      // not asked again this week
  await page.evaluate(() => { delete PT.store.get().settings.keepOldWeek; PT.store.emit(); });
  await page.waitForTimeout(800); await page.reload();
  await page.click("#freshBtn");                                            // Start fresh
  await expect.poll(() => page.evaluate(() => PT.store.get().user.name)).toBe("Apprentice");
  const r = await page.evaluate(async () => ({ rfi: PT.store.list("rfis").some((x) => x.subject === "Old week RFI"), kept: !!(await PT.store.kvGet("previous-class")) }));
  expect(r).toEqual({ rfi: false, kept: true });
});

test("dashboard: save a class archive and open it again later", async ({ page }) => {
  await page.goto("/#/settings");
  await page.selectOption("#prof select[name=name]", "Ricardo Mendoza"); await page.click("#prof button.btn-primary");
  await page.waitForTimeout(300);
  const json = await page.evaluate(() => PT.store.exportJSON());
  await page.goto("/instructor.html");
  let ch = page.waitForEvent("filechooser"); await page.click("#pickBtn"); await (await ch).setFiles({ name: "r.json", mimeType: "application/json", buffer: Buffer.from(json) });
  await expect(page.locator("#main")).toContainText("Ricardo Mendoza");
  const dl = page.waitForEvent("download"); await page.click("#archBtn");
  const arch = require("fs").readFileSync(await (await dl).path());
  await page.click("#clrBtn");
  await expect(page.locator("#main")).not.toContainText("Ricardo Mendoza");
  ch = page.waitForEvent("filechooser"); await page.click("#pickBtn"); await (await ch).setFiles({ name: "archive.json", mimeType: "application/json", buffer: arch });
  await expect(page.locator("#main")).toContainText("Ricardo Mendoza");
});
