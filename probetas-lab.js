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
