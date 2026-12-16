// =========================================================
//  PROBETAS · resultados de ensayos del laboratorio + PDFs
//  Tablas: resultados_probetas (una fila por probeta y edad), pdfs_probetas.
//  Bucket privado: "probetas".
// =========================================================
const LAB = { obraId: null, cargando: false, res: new Map(), pdfs: [], error: "", subiendo: false };

const LAB_RX = /(?<!\d)(\d{4})\s+(\d{1,2})\s+(\d{2})-(\d{2})-(\d{2})(?:\s+(\d{2,3},\d)\s+(\d{2,3},\d{2})\s+(\d))?(?!\d)/g;

function labNum(s) { return s == null || s === "" ? null : parseFloat(String(s).replace(",", ".")); }
function labFmt(n) { return n == null ? "-" : n.toFixed(2).replace(".", ","); }

// Texto de la planilla -> [{nro, edad, fechaRotura, fechaMoldeo, kn, mpa, tipo}]
function labParseTexto(texto) {
  const out = new Map();
  texto.split("\n").forEach((linea) => {
    LAB_RX.lastIndex = 0;
    let m;
    while ((m = LAB_RX.exec(linea))) {
      const nro = +m[1], edad = +m[2];
      const rot = new Date(Date.UTC(2000 + +m[5], +m[4] - 1, +m[3]));
      const mol = new Date(rot.getTime() - edad * 86400000);
      const iso = (d) => d.toISOString().slice(0, 10);
      const fila = { nro, edad, fechaRotura: iso(rot), fechaMoldeo: iso(mol), kn: labNum(m[6]), mpa: labNum(m[7]), tipo: m[8] ? +m[8] : null };
      const prev = out.get(nro + "|" + edad);
      if (!prev || (fila.mpa != null && prev.mpa == null)) out.set(nro + "|" + edad, fila);
    }
  });
  return [...out.values()];
}

function labCargarScript(src) {
  return new Promise((ok, mal) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => mal(new Error("No se pudo cargar " + src));
    document.head.appendChild(s);
  });
}

async function labTextoPdf(buf) {
  if (!window.pdfjsLib) {
    await labCargarScript("vendor/pdfjs/pdf.min.js");
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdfjs/pdf.worker.min.js";
  }
  const pdf = await window.pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
  const lineas = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const items = tc.items.filter((i) => i.str && i.str.trim()).map((i) => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5] }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    let grupo = [];
    const cerrar = () => { if (grupo.length) lineas.push(grupo.sort((a, b) => a.x - b.x).map((i) => i.s).join(" ")); grupo = []; };
    let yRef = null;
    items.forEach((it) => {
      if (yRef !== null && Math.abs(it.y - yRef) > 3) { cerrar(); yRef = null; }
      if (yRef === null) yRef = it.y;
      grupo.push(it);
    });
    cerrar();
  }
  return lineas.join("\n");
}

async function labTraerTodo(tabla, obraId, orden) {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabaseClient.from(tabla).select("*").eq("obra_id", obraId).order(orden).range(desde, desde + 999);
    if (error) throw error;
    filas.push(...data);
    if (data.length < 1000) break;
  }
  return filas;
}

async function labCargar() {
  const obraId = state.obraId;
  if (!obraId || LAB.cargando) return;
  LAB.cargando = true; LAB.error = "";
  try {
    const [res, pdfs] = await Promise.all([labTraerTodo("resultados_probetas", obraId, "id"), labTraerTodo("pdfs_probetas", obraId, "created_at")]);
    LAB.res = new Map();
    res.forEach((r) => {
      const l = LAB.res.get(r.probeta_nro) || [];
      l.push(r); LAB.res.set(r.probeta_nro, l);
    });
    LAB.res.forEach((l) => l.sort((a, b) => a.edad - b.edad));
    LAB.pdfs = pdfs.reverse();
    LAB.obraId = obraId;
  } catch (e) {
    LAB.error = "Los resultados del laboratorio todavía no están habilitados en el servidor.";
    LAB.obraId = obraId;
  } finally {
    LAB.cargando = false;
  }
  labRenderPanel();
  renderProbetas();
}

function labAsegurar() {
  if (LAB.obraId !== state.obraId && !LAB.cargando) labCargar();
}

function labResistenciaEsp(horm) {
  if (!horm) return null;
  const n = parseFloat(String(horm.resistencia ?? "").replace(/[^\d.,]/g, "").replace(",", "."));
  return isNaN(n) ? null : n;
}

function labFechaCorta(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}`;
}

// Chips con el resultado de cada probeta para la celda de la tabla
function labChips(nro, horm) {
  const lista = LAB.res.get(Number(nro));
  if (!lista || !lista.length) return null;
  const esp = labResistenciaEsp(horm);
  const cont = el("div", { class: "res-lab-lista" });
  lista.forEach((r) => {
    if (r.mpa == null) {
      cont.appendChild(el("span", { class: "res-lab res-pend", title: `Rotura prevista ${r.fecha_rotura || ""}` }, `${r.edad}d · rompe ${labFechaCorta(r.fecha_rotura)}`));
      return;
    }
    let cls = "res-lab";
    if (r.edad >= 28 && esp != null) cls += r.mpa >= esp ? " res-ok" : " res-bajo";
    const tip = `${r.edad} días · rotura ${r.fecha_rotura || ""} · ${r.carga_kn ?? "-"} kN · tipo de rotura ${r.tipo_rotura ?? "-"}`;
    cont.appendChild(el("span", { class: cls, title: tip }, `${r.edad}d · ${labFmt(Number(r.mpa))}`));
  });
  return cont;
}

function labTextoResultados(nro) {
  const lista = LAB.res.get(Number(nro));
  if (!lista) return "";
  return lista.map((r) => r.mpa == null ? `${r.edad}d: pendiente` : `${r.edad}d: ${labFmt(Number(r.mpa))} MPa`).join(" | ");
}

// ---------- PDFs ----------
async function labAbrirPdf(p) {
  const { data, error } = await supabaseClient.storage.from("probetas").createSignedUrl(p.path, 300);
  if (error || !data) { toast("No se pudo abrir el PDF", "error"); return; }
  window.open(data.signedUrl, "_blank");
}

async function labBorrarPdf(p) {
  if (!confirm(`¿Borrar el PDF "${p.nombre}"? Los resultados que ya se leyeron quedan cargados.`)) return;
  await supabaseClient.storage.from("probetas").remove([p.path]);
  const { error } = await supabaseClient.from("pdfs_probetas").delete().eq("id", p.id);
  if (error) return toast("No se pudo borrar", "error");
  LAB.pdfs = LAB.pdfs.filter((x) => x.id !== p.id);
  labRenderPanel();
}

function labPeriodo(nombre) {
  const m = /(Enero|Febrero|Marzo|Abril|Mayo|Junio|Julio|Agosto|Setiembre|Septiembre|Octubre|Noviembre|Diciembre)\s+(\d{4})/i.exec(nombre);
  return m ? `${m[1]} ${m[2]}` : "";
}

async function labSubir(files) {
  if (LAB.subiendo || !files.length) return;
  LAB.subiendo = true; labRenderPanel();
  let totalLeidos = 0, sinLeer = [];
  try {
    for (const file of files) {
      const buf = await file.arrayBuffer();
      let filas = [];
      try { filas = labParseTexto(await labTextoPdf(buf)); } catch (e) { filas = []; }
      const seguro = file.name.replace(/[^\w.\- ]+/g, "_");
      const path = `${state.obraId}/${Date.now()}-${seguro}`;
      const { error: upErr } = await supabaseClient.storage.from("probetas").upload(path, file, { contentType: "application/pdf" });
      if (upErr) { toast(`No se pudo subir ${file.name}`, "error"); continue; }
      const nuevas = filas.filter((f) => {
        if (f.mpa != null) return true;
        const ya = (LAB.res.get(f.nro) || []).find((r) => r.edad === f.edad);
        return !ya; // no pisa un resultado ya cargado con una fila "pendiente"
      }).map((f) => ({
        id: `${state.obraId}|${f.nro}|${f.edad}`, obra_id: state.obraId, probeta_nro: f.nro, edad: f.edad,
        fecha_rotura: f.fechaRotura, fecha_moldeo: f.fechaMoldeo, carga_kn: f.kn, mpa: f.mpa, tipo_rotura: f.tipo,
        archivo: file.name, updated_at: new Date().toISOString(),
      }));
      for (let i = 0; i < nuevas.length; i += 200) {
        const { error } = await supabaseClient.from("resultados_probetas").upsert(nuevas.slice(i, i + 200));
        if (error) { toast("No se pudieron guardar los resultados", "error"); break; }
      }
      const leidos = filas.filter((f) => f.mpa != null).length;
      totalLeidos += leidos;
      if (!filas.length) sinLeer.push(file.name);
      await supabaseClient.from("pdfs_probetas").insert({
        id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()), obra_id: state.obraId, nombre: file.name,
        periodo: labPeriodo(file.name), path, bytes: file.size, filas: leidos,
      });
    }
  } finally {
    LAB.subiendo = false;
  }
  if (sinLeer.length) toast(`PDF guardado, pero no pude leer resultados de: ${sinLeer.join(", ")} (¿es un escaneo?)`, "error");
  else toast(`Listo: ${totalLeidos} resultados leídos`);
  LAB.obraId = null; // fuerza recarga
  labCargar();
}

function labRenderPanel() {
  const cont = $("#labPanel");
  if (!cont) return;
  cont.innerHTML = "";
  if (LAB.error) { cont.appendChild(el("p", { class: "hint" }, LAB.error)); return; }
  const puede = typeof puedeAgregar === "function" && puedeAgregar();
  const n = [...LAB.res.values()].reduce((s, l) => s + l.filter((r) => r.mpa != null).length, 0);
  const det = el("details", { class: "lab-det" });
  if (LAB.abierto) det.setAttribute("open", "");
  det.addEventListener("toggle", () => { LAB.abierto = det.open; });
  det.appendChild(el("summary", {}, `Informes del laboratorio (${LAB.pdfs.length} PDF · ${n} resultados cargados)`));
  const caja = el("div", { class: "lab-caja" });
  if (puede) {
    const inp = el("input", { type: "file", accept: "application/pdf", multiple: "", style: "display:none" });
    inp.addEventListener("change", () => { labSubir([...inp.files]); inp.value = ""; });
    caja.appendChild(inp);
    caja.appendChild(el("button", { class: "primary", onclick: () => inp.click() }, LAB.subiendo ? "Subiendo…" : "⬆ Subir PDF del laboratorio"));
    caja.appendChild(el("p", { class: "hint" }, "Subí las planillas que manda Iglesias: se guardan y se leen los resultados automáticamente."));
  }
  if (!LAB.pdfs.length) caja.appendChild(el("p", { class: "hint" }, "Todavía no hay PDFs cargados."));
  LAB.pdfs.forEach((p) => {
    const fila = el("div", { class: "lab-pdf" }, [
      el("span", { class: "lab-pdf-nombre" }, p.nombre.replace(/^Planilla Resistencia Hormigon\s*-?\s*/i, "")),
      el("span", { class: "hint" }, `${p.filas ?? 0} resultados`),
      el("button", { onclick: () => labAbrirPdf(p) }, "Abrir"),
    ]);
    if (typeof esAdmin === "function" && esAdmin()) fila.appendChild(el("button", { class: "ghost", title: "Borrar PDF", onclick: () => labBorrarPdf(p) }, "🗑"));
    caja.appendChild(fila);
  });
  det.appendChild(caja);
  cont.appendChild(det);
}

// =========================================================
//  PROBETAS · panel de resistencias (tabla, indicadores y gráficos)
// =========================================================
const RES_UI = { filtroHorm: "", soloProblemas: false, limite: 40, charts: {} };
const RES_RATIO_DEF = 0.79; // relación 7d/28d de referencia si todavía no hay datos

function resPromedio(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null; }

// Una fila por remito: resultado a ~7 días y a 28 días, objetivo y estado
function resConstruirFilas(remitos) {
  return remitos.map((r) => {
    const horm = byId(state.catalogo.hormigones, r.hormigonId);
    const esp = labResistenciaEsp(horm);
    const nros = [r.probeta1, r.probeta2, r.probeta3].filter((n) => n !== null && n !== undefined && n !== "").map(Number);
    const res = nros.flatMap((n) => LAB.res.get(n) || []);
    const temprano = res.filter((x) => x.edad <= 10 && x.mpa != null).map((x) => Number(x.mpa));
    const tardio = res.filter((x) => x.edad >= 28 && x.edad <= 31 && x.mpa != null).map((x) => Number(x.mpa));
    const pend28 = res.filter((x) => x.edad >= 28 && x.edad <= 31 && x.mpa == null).map((x) => x.fecha_rotura).sort()[0] || null;
    const elementos = [...new Set(state.lineas.filter((l) => l.remitoId === r.id)
      .map((l) => byId(state.catalogo.elementos, l.elementoId)).filter(Boolean).map((e) => e.nombre))];
    return { r, fecha: r.fecha, horm, hCodigo: horm ? horm.codigo : "-", esp, nros, elementos,
      r7: resPromedio(temprano), r28: resPromedio(tardio), pend28, tieneLab: res.length > 0 };
  }).filter((f) => f.tieneLab);
}

function resEstado(f, ratio) {
  if (f.r28 != null) {
    if (f.esp == null) return { clave: "ok", texto: "Ensayado", est: f.r28 };
    return f.r28 >= f.esp ? { clave: "ok", texto: "Cumple", est: f.r28 } : { clave: "no", texto: `Bajo ${f.esp}`, est: f.r28 };
  }
  if (f.r7 != null) {
    const est = f.r7 / ratio;
    if (f.esp != null && est < f.esp) return { clave: "wa", texto: `Alerta: estimo ${labFmt(est)}`, est };
    return { clave: "pe", texto: f.pend28 ? `Rompe ${labFechaCorta(f.pend28)}` : "Pendiente", est };
  }
  return { clave: "pe", texto: f.pend28 ? `Rompe ${labFechaCorta(f.pend28)}` : "Pendiente", est: null };
}

function resColorBarra(clave) { return { ok: "#0aac23", no: "#ec4647", wa: "#f2a600", pe: "#9c9c9c" }[clave]; }

function resKpi(valor, texto, extra) {
  return el("div", { class: "res-kpi" }, [el("b", extra ? { style: extra } : {}, valor), el("span", {}, texto)]);
}

function resColoresChart() {
  const cs = getComputedStyle(document.documentElement);
  const oscuro = document.documentElement.getAttribute("data-theme") === "dark";
  return { texto: cs.getPropertyValue("--muted").trim() || "#666", grilla: oscuro ? "#303030" : "#e7e7e7" };
}

async function resDibujarCharts(filas, ratio) {
  const c1 = $("#resChart1"), c2 = $("#resChart2");
  if (!c1 || !c2) return;
  const token = (RES_UI.tok = (RES_UI.tok || 0) + 1);
  if (!window.Chart) {
    try {
      RES_UI.cargaChart = RES_UI.cargaChart || labCargarScript("vendor/chartjs/chart.umd.js");
      await RES_UI.cargaChart;
    } catch (e) { RES_UI.cargaChart = null; return; }
  }
  if (token !== RES_UI.tok) return; // llegó un dibujo más nuevo mientras cargaba la librería
  const col = resColoresChart();
  [c1, c2].forEach((c) => { const prev = window.Chart.getChart(c); if (prev) prev.destroy(); });
  const base = (min, max) => ({
    responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } },
    scales: { x: { ticks: { color: col.texto }, grid: { display: false } }, y: { ticks: { color: col.texto }, grid: { color: col.grilla }, min, max } },
  });
  // ---- Gráfico 1: evolución 7 -> 28 días de los últimos llenados del hormigón elegido
  const conAmbos = filas.filter((f) => f.r7 != null && f.r28 != null && f.esp != null);
  const hElegido = RES_UI.filtroHorm || (conAmbos[0] ? conAmbos[0].hCodigo : "");
  const sel = conAmbos.filter((f) => f.hCodigo === hElegido).slice(0, 4);
  $("#resChart1Titulo").textContent = `Evolución 7 a 28 días${hElegido ? " · " + hElegido : ""}`;
  const paleta = [["#257de0", []], ["#f47230", [2, 3]], ["#00b894", [12, 3]], ["#6a4ce2", [8, 3, 2, 3]]];
  const espG = sel[0] ? sel[0].esp : null;
  const ds = sel.map((f, i) => ({
    label: `${f.elementos[0] || "Llenado"} ${labFechaCorta(f.fecha)}`, data: [f.r7, f.r28],
    borderColor: paleta[i][0], backgroundColor: paleta[i][0], borderDash: paleta[i][1], borderWidth: 2, pointRadius: 4, tension: 0,
  }));
  if (espG != null) ds.push({ label: "Pedido", data: [espG, espG], borderColor: col.texto, borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0 });
  const todos = sel.flatMap((f) => [f.r7, f.r28]).concat(espG != null ? [espG] : []);
  const mn = todos.length ? Math.floor(Math.min(...todos) / 5) * 5 - 5 : 0, mx = todos.length ? Math.ceil(Math.max(...todos) / 5) * 5 + 5 : 60;
  RES_UI.charts.c1 = new Chart(c1, { type: "line", data: { labels: ["7 d", "28 d"], datasets: ds }, options: base(mn, mx) });
  $("#resChart1Leyenda").innerHTML = "";
  sel.forEach((f, i) => $("#resChart1Leyenda").appendChild(el("span", {}, [
    el("i", { style: `background:${paleta[i][0]}` }), `${f.elementos.slice(0, 2).join(", ") || "Llenado"} ${labFechaCorta(f.fecha)}`])));
  // ---- Gráfico 2: promedio a 28 d por hormigón contra lo pedido
  const porH = new Map();
  filas.filter((f) => f.r28 != null && f.esp != null).forEach((f) => {
    const g = porH.get(f.hCodigo) || { esp: f.esp, v: [], ok: 0 };
    g.v.push(f.r28); if (f.r28 >= f.esp) g.ok++; porH.set(f.hCodigo, g);
  });
  const claves = [...porH.keys()].sort();
  const o2 = base(0, 60);
  RES_UI.charts.c2 = new Chart(c2, { data: {
    labels: claves.map((k) => `${k} · ${Math.round(100 * porH.get(k).ok / porH.get(k).v.length)}%`),
    datasets: [
      { type: "bar", label: "Promedio 28 d", data: claves.map((k) => +resPromedio(porH.get(k).v).toFixed(1)), backgroundColor: "#257de0", borderRadius: 4, maxBarThickness: 24 },
      { type: "line", label: "Pedido", data: claves.map((k) => porH.get(k).esp), showLine: false, pointRadius: 5, pointBackgroundColor: col.texto, borderColor: col.texto },
    ] }, options: o2 });
  c1.setAttribute("aria-label", `Resistencia a 7 y 28 días de los últimos llenados ${hElegido}`);
  c2.setAttribute("aria-label", "Promedio de resistencia a 28 días por tipo de hormigón contra la resistencia pedida");
}

function labRenderResistencias() {
  const cont = $("#resPanel");
  if (!cont) return;
  const todas = resConstruirFilas(state.remitos.filter((r) => r.probeta1 || r.probeta2 || r.probeta3));
  // relación 7d/28d con todos los llenados que tienen ambos resultados
  const pares = todas.filter((f) => f.r7 != null && f.r28 != null).map((f) => f.r7 / f.r28);
  const ratio = pares.length >= 5 ? resPromedio(pares) : RES_RATIO_DEF;
  const desde = state.probetasFiltro.desde, hasta = state.probetasFiltro.hasta;
  let filas = todas.filter((f) => (!desde || f.fecha >= desde) && (!hasta || f.fecha <= hasta))
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));
  // selector de hormigón
  const codigos = [...new Set(todas.map((f) => f.hCodigo))].sort();
  const selH = $("#resFiltroHorm");
  if (selH && selH.options.length !== codigos.length + 1) {
    selH.innerHTML = "";
    selH.appendChild(el("option", { value: "" }, "Todos los hormigones"));
    codigos.forEach((c) => selH.appendChild(el("option", { value: c }, c)));
  }
  if (selH) selH.value = RES_UI.filtroHorm;
  if (RES_UI.filtroHorm) filas = filas.filter((f) => f.hCodigo === RES_UI.filtroHorm);
  // una hoja por mes: el del remito (cuando se armó la probeta)
  const meses = [...new Set(filas.map((f) => String(f.fecha).slice(0, 7)))].sort();
  if (!meses.includes(RES_UI.mes)) RES_UI.mes = meses.length ? meses[meses.length - 1] : "";
  const idx = meses.indexOf(RES_UI.mes);
  filas = filas.filter((f) => String(f.fecha).slice(0, 7) === RES_UI.mes);
  const estados = filas.map((f) => resEstado(f, ratio));
  const con28 = filas.filter((f) => f.r28 != null);
  const cumplen = filas.filter((f, i) => f.r28 != null && estados[i].clave === "ok").length;
  const alertas = estados.filter((e) => e.clave === "wa").length;
  const kp = $("#resKpis"); kp.innerHTML = "";
  kp.appendChild(resKpi(con28.length ? labFmt(resPromedio(con28.map((f) => f.r28))) + " MPa" : "-", "Promedio a 28 días"));
  kp.appendChild(resKpi(con28.length ? Math.round(100 * cumplen / con28.length) + " %" : "-", `Llenados que cumplen (${con28.length})`));
  kp.appendChild(resKpi(labFmt(ratio), pares.length >= 5 ? "Relación 7 d / 28 d" : "Relación 7 d / 28 d (referencia)"));
  kp.appendChild(resKpi(String(alertas), "Alertas a 7 días", alertas ? "color:#b7791f" : ""));
  const lista = RES_UI.soloProblemas ? filas.map((f, i) => [f, estados[i]]).filter(([, e]) => e.clave === "no" || e.clave === "wa")
    : filas.map((f, i) => [f, estados[i]]);
  const tbody = $("#resTabla tbody"); tbody.innerHTML = "";
  $("#resVacio").style.display = lista.length ? "none" : "block";
  lista.forEach(([f, e]) => {
    const tr = el("tr");
    tr.appendChild(el("td", { title: `Remito ${f.r.remitoNro || "-"}` }, labFechaCorta(f.fecha)));
    tr.appendChild(el("td", { title: `Probetas ${f.nros.join(" · ")}` }, f.elementos.join(", ") || "-"));
    tr.appendChild(el("td", {}, f.hCodigo));
    tr.appendChild(el("td", {}, f.r7 != null ? labFmt(f.r7) : "-"));
    tr.appendChild(el("td", f.r28 == null ? { class: "res-muted" } : {}, f.r28 != null ? el("b", {}, labFmt(f.r28)) : (f.pend28 ? "rompe " + labFechaCorta(f.pend28) : "-")));
    const valor = f.r28 != null ? f.r28 : e.est;
    const barra = el("div", { class: "res-barra" });
    if (valor != null && f.esp != null) {
      barra.appendChild(el("i", { style: `width:${Math.max(4, Math.min(100, valor / (f.esp * 1.25) * 100))}%;background:${resColorBarra(e.clave)}` }));
      barra.appendChild(el("u", { style: "left:80%", title: `Pedido ${f.esp}` }));
    }
    tr.appendChild(el("td", {}, barra));
    tr.appendChild(el("td", {}, el("span", { class: "res-pill res-" + e.clave }, e.texto)));
    tbody.appendChild(tr);
  });
  const MN = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","setiembre","octubre","noviembre","diciembre"];
  const nav = $("#resNav");
  nav.style.display = meses.length ? "flex" : "none";
  if (meses.length) {
    const [y, m] = RES_UI.mes.split("-");
    $("#resMesTxt").textContent = `${MN[+m - 1][0].toUpperCase()}${MN[+m - 1].slice(1)} ${y} · ${filas.length} llenados`;
    $("#resPrev").disabled = idx <= 0;
    $("#resNext").disabled = idx >= meses.length - 1;
    $("#resPrev").dataset.mes = idx > 0 ? meses[idx - 1] : "";
    $("#resNext").dataset.mes = idx < meses.length - 1 ? meses[idx + 1] : "";
  }
  resDibujarCharts(filas, ratio);
}

(function () {
  const sel = document.getElementById("resFiltroHorm");
  if (sel) sel.addEventListener("change", () => { RES_UI.filtroHorm = sel.value; labRenderResistencias(); });
  const chk = document.getElementById("resSoloProblemas");
  if (chk) chk.addEventListener("change", () => { RES_UI.soloProblemas = chk.checked; labRenderResistencias(); });
  ["resPrev", "resNext"].forEach((id) => {
    const b = document.getElementById(id);
    if (b) b.addEventListener("click", () => { if (b.dataset.mes) { RES_UI.mes = b.dataset.mes; labRenderResistencias(); } });
  });
})();
