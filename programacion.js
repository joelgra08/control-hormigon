/* ===========================================================
   programacion.js — Programación de hormigón (pedidos a futuro)
   Cada fila es un llenado programado: fecha, hora de llegada,
   forma de colocación (volcado / bomba), tipo de hormigón,
   elemento, m3 y notas, cargado por separado para Torre y para
   Basamento. Al exportar a PDF se unifican las dos zonas por día,
   ordenadas por hora, con el total de m3 de cada día — es la
   planilla que se le manda a la hormigonera.

   Permisos: Administrador y Asistente pueden agregar, editar y
   borrar; el resto solo ve y exporta. Como siempre, la seguridad
   real la aplica el servidor (RLS de la tabla "programacion").
   =========================================================== */

const PROG_ZONAS = { TORRE: "Torre", BASAMENTO: "Basamento", ALBANILERIA: "Albañilería" };
const PROG_ORDEN_ZONA = { TORRE: 0, BASAMENTO: 1, ALBANILERIA: 2 };
const PROG_MORTERO = "Mortero 1:5 (M-7,5 - 60 kg/cm²)";
const PROG_BOMBEADO = ["Volcado", "Bomba Lanza", "Bomba de arrastre"];
// Tipos de hormigón del desplegable, en el orden en que se muestran.
const PROG_HORMIGONES = [
  "C20 pp14-20 A15",
  "C25 pp14-20 A15",
  "C25 pp14-20 A18",
  "C30 pp14-20 A15",
  "C45 pp5-14 A15",
  "C35 pp14-20 A18",
  "C35 pp5-14 A15",
  "C45 pp5-14 A18",
  "A definir",
];
const PROG_DIAS = ["DOMINGO", "LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES", "SÁBADO"];
const PROG_MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];
const PROG_MOTIVO_DEFAULT = "Sin llenados por lluvia";

// ---------- Fechas (siempre en hora local, sin pasar por UTC) ----------
function progISO(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function progParse(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function progHoy() { return progISO(new Date()); }
function progSumarDias(iso, n) {
  const d = progParse(iso);
  d.setDate(d.getDate() + n);
  return progISO(d);
}
function progSiguienteHabil(iso) {
  let f = progSumarDias(iso, 1);
  while ([0, 6].includes(progParse(f).getDay())) f = progSumarDias(f, 1);
  return f;
}
function progDiaNombre(iso) { return PROG_DIAS[progParse(iso).getDay()]; }
function progFechaCorta(iso) {
  const d = progParse(iso);
  return `${d.getDate()}-${PROG_MESES[d.getMonth()]}`;
}
function progFechaLarga(iso) { return `${progFechaCorta(iso)}-${progParse(iso).getFullYear()}`; }

function progEsBomba(texto) { return /bomba/i.test(texto || ""); }
function progPuedeEditar() { return puedeAgregar(); }

// ---------- Grupos de llenado ----------
// Un llenado puede juntar varios elementos (por ejemplo, un camión que se
// reparte entre piezas chicas). Cada línea lleva sus m³ netos y un % de
// desperdicio; la fila guarda el total a pedir en "m3" y los nombres juntos
// en "elemento", así la planilla, el PDF y los avisos siguen funcionando igual.
const progR2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const progTotalLinea = (l) => progR2((Number(l.m3) || 0) * (1 + (Number(l.desp) || 0) / 100));
// Los camiones se piden en m³ cerrados: el total del llenado siempre se redondea hacia arriba.
const progPedirCerrado = (suma) => Math.ceil(progR2(suma));
const progFmtPct = (n) => `${String(Number(n) || 0).replace(".", ",")}%`;
function progLineasDeFila(r) {
  if (Array.isArray(r.lineas) && r.lineas.length) return r.lineas;
  return [{ elemento: r.elemento || "", m3: r.m3, desp: 0 }];
}
function progEsGrupo(r) {
  return Array.isArray(r.lineas) && r.lineas.length > 0 && (r.lineas.length > 1 || r.lineas.some((l) => Number(l.desp) > 0));
}
const progExpandidos = new Set(); // ids de los llenados desplegados en la lista

// ---------- Carga ----------
// No usa DB.getAll a propósito: si la tabla todavía no fue creada en el
// servidor, acá se detecta y se avisa en la pestaña, sin tirar un error en
// pantalla cada vez que se recargan los datos. Además trae de a 1000 filas,
// que es el tope por pedido del servidor.
async function cargarProgramacion(obraId) {
  const filas = [];
  const PAGINA = 1000;
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await supabaseClient
      .from("programacion").select("*").eq("obra_id", obraId)
      .order("fecha", { ascending: true }).order("id", { ascending: true })
      .range(desde, desde + PAGINA - 1);
    if (error) {
      console.warn("[Programación] No se pudo leer la tabla:", error);
      state.programacionDisponible = false;
      state.programacion = [];
      return;
    }
    filas.push(...(data || []));
    if (!data || data.length < PAGINA) break;
  }
  state.programacionDisponible = true;
  state.programacion = filas.map(rowFromDb).map((r) => ({ ...r, m3: r.m3 === null || r.m3 === undefined ? null : Number(r.m3) }));
}

// ---------- Consultas ----------
function progOrdenar(a, b) {
  if (a.fecha !== b.fecha) return a.fecha < b.fecha ? -1 : 1;
  if (!!a.sinLlenados !== !!b.sinLlenados) return a.sinLlenados ? 1 : -1;
  const ha = a.hora || "99:99", hb = b.hora || "99:99";
  if (ha !== hb) return ha < hb ? -1 : 1;
  if (a.zona !== b.zona) return (PROG_ORDEN_ZONA[a.zona] ?? 9) - (PROG_ORDEN_ZONA[b.zona] ?? 9);
  return a.id < b.id ? -1 : 1;
}

function progFilas(zona, desde, hasta) {
  return state.programacion.filter((r) => {
    if (zona !== "TODAS" && r.zona !== zona) return false;
    if (desde && r.fecha < desde) return false;
    if (hasta && r.fecha > hasta) return false;
    return true;
  }).sort(progOrdenar);
}

function progAgruparPorDia(filas) {
  const dias = [];
  filas.forEach((r) => {
    let dia = dias[dias.length - 1];
    if (!dia || dia.fecha !== r.fecha) {
      dia = { fecha: r.fecha, filas: [], total: 0 };
      dias.push(dia);
    }
    dia.filas.push(r);
    if (!r.sinLlenados && r.zona !== "ALBANILERIA") dia.total += r.m3 || 0; // el mortero no suma al total de hormigón
  });
  // Un día que tiene llenados programados no muestra el aviso de "sin
  // llenados" de la otra zona: ese aviso solo vale si el día quedó vacío.
  dias.forEach((d) => {
    const conLlenados = d.filas.filter((r) => !r.sinLlenados);
    if (conLlenados.length > 0) d.filasVisibles = conLlenados;
    else {
      const motivos = new Set();
      d.filasVisibles = d.filas.filter((r) => {
        const m = (r.notas || PROG_MOTIVO_DEFAULT).trim().toLowerCase();
        if (motivos.has(m)) return false;
        motivos.add(m);
        return true;
      });
    }
  });
  return dias;
}

// ---------- Formulario ----------
function progForm() { return $("#formProgramacion"); }

// Arma el desplegable de tipo de hormigón. Si el valor que hay que mostrar
// no está en la lista (un llenado cargado antes con otro texto), se agrega
// al final para no perderlo al editar esa fila.
function progRenderHormigones(valor) {
  const sel = progForm().prog_hormigon;
  let actual = valor !== undefined ? (valor || "") : sel.value;
  if (!actual && state.prog.zona === "ALBANILERIA") actual = PROG_MORTERO;
  // Albañilería pide mortero; Torre y Basamento, hormigón.
  const esAlb = state.prog.zona === "ALBANILERIA";
  const opciones = esAlb ? [PROG_MORTERO, "A definir"] : [...PROG_HORMIGONES];
  if (actual && !opciones.includes(actual)) opciones.push(actual);
  sel.innerHTML = "";
  sel.appendChild(el("option", { value: "" }, "Seleccionar..."));
  opciones.forEach((o) => sel.appendChild(el("option", { value: o }, o)));
  sel.value = actual;
}

function progOnSinLlenadosChange() {
  const f = progForm();
  const sin = f.prog_sinLlenados.checked;
  ["prog_hora", "prog_bombeado", "prog_hormigon"].forEach((n) => { f[n].disabled = sin; });
  const wrap = $("#progLineasWrap");
  if (wrap) wrap.style.display = sin ? "none" : "";
  f.prog_notas.placeholder = sin ? PROG_MOTIVO_DEFAULT : "Ej: Llaneado";
  $("#prog_notasLabel").textContent = sin ? "Motivo" : "Notas (una sola por llenado)";
  const hw = $("#progHastaWrap");
  if (hw) {
    const mostrar = sin && !state.prog.editingId;
    hw.style.display = mostrar ? "" : "none";
    if (!mostrar && f.prog_hasta) f.prog_hasta.value = "";
  }
}

// Fechas (YYYY-MM-DD) desde..hasta, ambas incluidas
function progRangoFechas(desde, hasta) {
  const out = [];
  const d = new Date(desde + "T12:00:00");
  const fin = new Date(hasta + "T12:00:00");
  while (d <= fin && out.length < 400) {
    out.push(d.toISOString().slice(0, 10));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

// Marca un período entero como "sin llenados": una fila por día (así cada día
// se puede editar o borrar solo, y el resto de la app lo trata como siempre).
async function progGuardarPeriodoSin(f, desde, hasta) {
  if (hasta < desde) return toast("La fecha \"Hasta\" es anterior a la de inicio", "error");
  const dias = progRangoFechas(desde, hasta);
  if (dias.length > 120) return toast("El período es demasiado largo (máximo 120 días)", "error");
  const motivo = f.prog_notas.value.trim() || "Licencia";
  const zona = state.prog.zona;
  const delZona = state.programacion.filter((r) => r.obraId === state.obraId && r.zona === zona);
  const conLlenados = new Set(delZona.filter((r) => !r.sinLlenados).map((r) => r.fecha));
  const yaMarcados = new Set(delZona.filter((r) => r.sinLlenados).map((r) => r.fecha));
  const aMarcar = dias.filter((d) => !conLlenados.has(d) && !yaMarcados.has(d));
  const conflicto = dias.filter((d) => conLlenados.has(d));
  if (!aMarcar.length) return toast(conflicto.length ? "Todos esos días ya tienen llenados programados" : "Esos días ya estaban marcados", "error");
  let msg = `¿Marcar ${aMarcar.length} día${aMarcar.length > 1 ? "s" : ""} sin llenados (${progFechaCorta(desde)} al ${progFechaCorta(hasta)}) con el motivo "${motivo}"?`;
  if (conflicto.length) msg += `\n\nSe saltean ${conflicto.length} día${conflicto.length > 1 ? "s" : ""} que ya tienen llenados programados.`;
  if (!confirm(msg)) return;
  for (const fecha of aMarcar) {
    const fila = { id: uid("prog"), obraId: state.obraId, zona, fecha, hora: null, bombeado: null, tipoHormigon: null, elemento: null, m3: null, lineas: null, notas: motivo, sinLlenados: true };
    try { await DB.put("programacion", fila); } catch (err) { renderProgramacion(); return; }
    state.programacion.push(fila);
  }
  progResetForm(true);
  renderProgramacion();
  toast(`${aMarcar.length} día${aMarcar.length > 1 ? "s" : ""} marcado${aMarcar.length > 1 ? "s" : ""} sin llenados`, "ok");
}

// Limpia el formulario sin tocar la casilla "Aviso a Cielo Azul" (es una
// preferencia, no un dato del llenado: f.reset() la volvería a tildar).
function progResetConAviso(f) {
  const c = $("#progAvisarMail");
  const estado = c ? c.checked : null;
  f.reset();
  if (c) { c.checked = estado; $("#progAvisarLabel")?.classList.toggle("on", estado); }
}

function progResetForm(mantener) {
  const f = progForm();
  if (!f) return;
  const previo = mantener ? { fecha: f.prog_fecha.value, hora: f.prog_hora.value, bombeado: f.prog_bombeado.value, hormigon: f.prog_hormigon.value } : null;
  progResetConAviso(f);
  state.prog.editingId = null;
  f.prog_fecha.value = previo ? previo.fecha : (f.prog_fecha.value || progHoy());
  if (previo) {
    f.prog_hora.value = previo.hora;
    f.prog_bombeado.value = previo.bombeado;
    f.prog_hormigon.value = previo.hormigon;
  }
  progSetLineas([{}]);
  progOnSinLlenadosChange();
  progActualizarTituloForm();
}

// Líneas del formulario (elemento / m³ netos / % desp)
function progLineaEl(l) {
  const val = (v) => (v === null || v === undefined ? "" : String(v));
  const fila = el("div", { class: "prog-linea" }, [
    el("input", { type: "text", class: "pl-el", placeholder: "Elemento (ej: Losa N106 S1)", autocomplete: "off", value: val(l.elemento) }),
    el("input", { type: "number", step: "0.01", min: "0", class: "pl-m3", placeholder: "m³ netos", value: val(l.m3) }),
    el("input", { type: "number", step: "0.01", min: "0", max: "100", class: "pl-desp", placeholder: "% desp.", value: val(Number(l.desp) ? l.desp : "") }),
    el("span", { class: "pl-tot" }, ""),
    el("button", { type: "button", class: "ghost pl-del", title: "Quitar este elemento" }, "✕"),
  ]);
  return fila;
}

function progSetLineas(lineas) {
  const cont = $("#progLineas");
  if (!cont) return;
  cont.innerHTML = "";
  (lineas && lineas.length ? lineas : [{}]).forEach((l) => cont.appendChild(progLineaEl(l)));
  progActualizarTotalForm();
}

function progActualizarTotalForm() {
  const cont = $("#progLineas");
  if (!cont) return;
  const filas = $all(".prog-linea", cont);
  let total = 0, conDatos = 0;
  filas.forEach((f) => {
    const m3 = Number(f.querySelector(".pl-m3").value), desp = Number(f.querySelector(".pl-desp").value);
    const t = m3 > 0 ? progTotalLinea({ m3, desp }) : 0;
    f.querySelector(".pl-tot").textContent = t ? `${fmtM3(t)} m³` : "";
    f.querySelector(".pl-del").style.visibility = filas.length > 1 ? "visible" : "hidden";
    if (t) { total += t; conDatos++; }
  });
  const pedir = progPedirCerrado(total);
  $("#progTotalForm").textContent = conDatos
    ? `Total a pedir: ${fmtM3(pedir)} m³` + (progR2(total) !== pedir ? ` (suma ${fmtM3(progR2(total))}, redondeado hacia arriba)` : "")
    : "";
}

// Devuelve { lineas } o { error, foco }.
function progLeerLineas() {
  const filas = $all(".prog-linea", $("#progLineas"));
  const out = [];
  for (const f of filas) {
    const inEl = f.querySelector(".pl-el"), inM3 = f.querySelector(".pl-m3"), inD = f.querySelector(".pl-desp");
    const elem = inEl.value.trim();
    if (!elem && inM3.value === "" && inD.value === "") continue;
    const m3 = Number(inM3.value), desp = inD.value === "" ? 0 : Number(inD.value);
    if (!elem) return { error: "Falta el nombre del elemento", foco: inEl };
    if (inM3.value === "" || isNaN(m3) || m3 <= 0) return { error: `Faltan los m³ de "${elem}"`, foco: inM3 };
    if (isNaN(desp) || desp < 0 || desp > 100) return { error: `El % de desperdicio de "${elem}" no es válido (0 a 100)`, foco: inD };
    out.push({ elemento: elem, m3: progR2(m3), desp });
  }
  if (!out.length) return { error: "Falta el elemento", foco: filas[0]?.querySelector(".pl-el") };
  return { lineas: out };
}

function progActualizarTituloForm() {
  const zonaNombre = PROG_ZONAS[state.prog.zona] || "";
  const editando = !!state.prog.editingId;
  $("#progFormTitulo").textContent = `${editando ? "Editar llenado" : "Nuevo llenado"} — ${zonaNombre}`;
  $("#btnProgGuardar").textContent = editando ? "Guardar cambios" : "+ Agregar";
  $("#btnProgCancelar").style.display = editando ? "" : "none";
}

function progCargarEnForm(fila, comoNuevo) {
  if (state.prog.zona !== fila.zona) progSetZona(fila.zona);
  const f = progForm();
  progResetConAviso(f);
  state.prog.editingId = comoNuevo ? null : fila.id;
  f.prog_fecha.value = fila.fecha;
  f.prog_hora.value = fila.hora || "";
  f.prog_bombeado.value = PROG_BOMBEADO.includes(fila.bombeado) ? fila.bombeado : PROG_BOMBEADO[0];
  progRenderHormigones(fila.tipoHormigon || "");
  progSetLineas(fila.sinLlenados ? [{}] : progLineasDeFila(fila));
  f.prog_notas.value = fila.notas || "";
  f.prog_sinLlenados.checked = !!fila.sinLlenados;
  progOnSinLlenadosChange();
  progActualizarTituloForm();
  $("#progFormPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  (fila.sinLlenados ? f.prog_notas : $(".pl-el", $("#progLineas"))).focus();
}

async function progOnSubmit(e) {
  e.preventDefault();
  if (!progPuedeEditar()) return;
  const f = progForm();
  const sin = f.prog_sinLlenados.checked;
  const fecha = f.prog_fecha.value;
  if (!fecha) return toast("Falta la fecha", "error");
  if (sin && !state.prog.editingId && f.prog_hasta && f.prog_hasta.value && f.prog_hasta.value !== fecha) {
    return progGuardarPeriodoSin(f, fecha, f.prog_hasta.value);
  }
  let elemento = null, m3 = null, lineas = null;
  if (!sin) {
    if (!f.prog_hormigon.value) { f.prog_hormigon.focus(); return toast("Falta el tipo de hormigón", "error"); }
    const lec = progLeerLineas();
    if (lec.error) { lec.foco?.focus(); return toast(lec.error, "error"); }
    elemento = lec.lineas.map((l) => l.elemento).join(" + ");
    m3 = progPedirCerrado(lec.lineas.reduce((a, l) => a + progTotalLinea(l), 0));
    // Un llenado de un solo elemento y sin desperdicio se guarda como siempre.
    lineas = lec.lineas.length > 1 || lec.lineas.some((l) => l.desp > 0) ? lec.lineas : null;
  }
  const fila = {
    id: state.prog.editingId || uid("prog"),
    obraId: state.obraId,
    zona: state.prog.zona,
    fecha,
    hora: sin ? null : (f.prog_hora.value || null),
    bombeado: sin ? null : f.prog_bombeado.value,
    tipoHormigon: sin ? null : (f.prog_hormigon.value || null),
    elemento,
    m3,
    lineas,
    notas: f.prog_notas.value.trim() || (sin ? PROG_MOTIVO_DEFAULT : null),
    sinLlenados: sin,
  };
  const editando = !!state.prog.editingId;
  const anterior = editando ? state.programacion.find((r) => r.id === fila.id) : null;
  try {
    await DB.put("programacion", fila);
  } catch (err) { return; } // el aviso de error ya lo mostró la capa de datos
  const idx = state.programacion.findIndex((r) => r.id === fila.id);
  if (idx >= 0) state.programacion[idx] = fila; else state.programacion.push(fila);
  progResetForm(true);
  renderProgramacion();
  toast(editando ? "Llenado actualizado" : "Llenado agregado", "ok");
  progAvisarCambio(editando ? "modificado" : "agregado", fila, anterior);
  if (!sin) $(".pl-el", $("#progLineas"))?.focus();
}

async function progBorrarPeriodo(filas, desde, hasta) {
  if (!confirm(`¿Borrar el período sin llenados del ${progFechaCorta(desde)} al ${progFechaCorta(hasta)} (${filas.length} registros)?`)) return;
  try { for (const f of filas) await DB.delete("programacion", f.id); } catch (err) { renderProgramacion(); return; }
  const ids = new Set(filas.map((f) => f.id));
  state.programacion = state.programacion.filter((r) => !ids.has(r.id));
  renderProgramacion();
  toast("Período borrado", "ok");
}

async function progEditarPeriodo(filas) {
  const actual = filas[0].notas || PROG_MOTIVO_DEFAULT;
  const nuevo = prompt("Motivo del período sin llenados:", actual);
  if (nuevo === null) return;
  const motivo = nuevo.trim() || PROG_MOTIVO_DEFAULT;
  try {
    for (const f of filas) {
      const fila = { ...f, notas: motivo };
      await DB.put("programacion", fila);
      const i = state.programacion.findIndex((r) => r.id === f.id);
      if (i >= 0) state.programacion[i] = fila;
    }
  } catch (err) { renderProgramacion(); return; }
  renderProgramacion();
  toast("Período actualizado", "ok");
}

async function progBorrar(fila) {
  const desc = fila.sinLlenados ? (fila.notas || PROG_MOTIVO_DEFAULT) : `${fila.elemento} (${fmtM3(fila.m3)} m3)`;
  if (!confirm(`¿Borrar de la programación del ${progFechaCorta(fila.fecha)}: ${desc}?`)) return;
  try { await DB.delete("programacion", fila.id); } catch (err) { return; }
  state.programacion = state.programacion.filter((r) => r.id !== fila.id);
  if (state.prog.editingId === fila.id) progResetForm(true);
  renderProgramacion();
  toast("Llenado borrado", "ok");
  progAvisarCambio("eliminado", fila, null);
}

function progPasarAlSiguiente(fila) { return progMoverA(fila, progSiguienteHabil(fila.fecha)); }

// Cambia de día un llenado (botón » o arrastrando la fila a otro día).
async function progMoverA(fila, fecha) {
  if (!progPuedeEditar() || !fecha || fecha === fila.fecha) return;
  const nueva = { ...fila, fecha };
  const anterior = fila;
  try { await DB.put("programacion", nueva); } catch (err) { return; }
  const idx = state.programacion.findIndex((r) => r.id === fila.id);
  if (idx >= 0) state.programacion[idx] = nueva;
  renderProgramacion();
  toast(`Pasado al ${progDiaNombre(nueva.fecha).toLowerCase()} ${progFechaCorta(nueva.fecha)}`, "ok");
  progAvisarCambio("reprogramado", nueva, anterior);
}

// ---------- Vista ----------
let progArrastrandoId = null; // id del llenado que se está arrastrando a otro día

function progSetZona(zona) {
  state.prog.zona = zona;
  if (state.prog.editingId) progResetForm(true);
  const selH = progForm()?.prog_hormigon;
  if (selH) selH.value = ""; // cada zona arranca con su propia lista (mortero en Albañilería)
  renderProgramacion();
}

function progSetRango(desde, hasta) {
  state.prog.desde = desde;
  state.prog.hasta = hasta;
  $("#progDesde").value = desde;
  $("#progHasta").value = hasta;
  renderProgramacion();
}

function renderProgramacion() {
  if (typeof linkPlanLlenadoActualizar === "function") linkPlanLlenadoActualizar();
  const root = $("#progLista");
  if (!root) return;
  const zona = state.prog.zona;
  const unificado = zona === "TODAS";
  const editor = progPuedeEditar();

  // Proveedor de hormigón: elige desde qué fecha mirar (hoy o más adelante, nunca para atrás)
  // y ve los 14 días a partir de ahí.
  if (esProveedorHormigon()) {
    const hoy = progHoy();
    let d = state.prog.desde || hoy;
    if (d < hoy) d = hoy;
    state.prog.desde = d;
    let h = state.prog.hasta || progSumarDias(d, 13);
    if (h < d) h = progSumarDias(d, 13);
    state.prog.hasta = h;
    $("#progDesde").min = hoy;
    $("#progHasta").min = d;
  }

  $all("#progZonaTabs button").forEach((b) => b.classList.toggle("active", b.dataset.zona === zona));
  $("#progNoDisponible").style.display = state.programacionDisponible ? "none" : "block";
  $("#progFormPanel").style.display = (!state.programacionDisponible || unificado) ? "none" : "";
  $("#progAvisoUnificado").style.display = (unificado && editor && state.programacionDisponible) ? "block" : "none";
  if ($("#progDesde").value !== state.prog.desde) $("#progDesde").value = state.prog.desde;
  if ($("#progHasta").value !== state.prog.hasta) $("#progHasta").value = state.prog.hasta;
  if (!unificado) progActualizarTituloForm();
  if (!progForm().prog_fecha.value) progForm().prog_fecha.value = progHoy();
  progRenderHormigones();

  const filas = progFilas(zona, state.prog.desde, state.prog.hasta);
  const dias = progAgruparPorDia(filas);
  root.innerHTML = "";
  renderProgAvance();

  const todas = progFilas("TODAS", state.prog.desde, state.prog.hasta).filter((r) => !r.sinLlenados);
  const suma = (z) => todas.filter((r) => r.zona === z).reduce((a, r) => a + (r.m3 || 0), 0);
  $("#progResumen").textContent = todas.length === 0 ? "" :
    `Total del período: ${fmtM3(suma("TORRE") + suma("BASAMENTO"))} m³ — Torre ${fmtM3(suma("TORRE"))} m³ · Basamento ${fmtM3(suma("BASAMENTO"))} m³`
    + (suma("ALBANILERIA") ? ` · Mortero (albañilería) ${fmtM3(suma("ALBANILERIA"))} m³, aparte` : "");

  // Quien puede editar ve también los días hábiles del rango que todavía
  // están vacíos: son el lugar donde soltar un llenado al arrastrarlo.
  if (editor && state.prog.desde && state.prog.hasta && state.prog.desde <= state.prog.hasta) {
    const porFecha = new Map(dias.map((d) => [d.fecha, d]));
    const completos = [];
    let f = state.prog.desde;
    for (let i = 0; i < 92 && f <= state.prog.hasta; i++, f = progSumarDias(f, 1)) {
      if (porFecha.has(f)) completos.push(porFecha.get(f));
      else if (![0, 6].includes(progParse(f).getDay())) completos.push({ fecha: f, filas: [], filasVisibles: [], total: 0 });
    }
    dias.filter((d) => d.fecha >= f).forEach((d) => completos.push(d));
    dias.length = 0;
    dias.push(...completos);
  }
  $("#progAyudaArrastre").style.display = editor && dias.some((d) => d.filas.length > 0) ? "block" : "none";

  if (dias.length === 0) {
    root.appendChild(el("div", { class: "empty-state" },
      unificado ? "No hay llenados programados en ese rango de fechas."
                : `No hay llenados programados de ${PROG_ZONAS[zona]} en ese rango de fechas.`));
    return;
  }

  // Varios días seguidos "sin llenados" con el mismo motivo (una licencia, por
  // ejemplo) se muestran en un solo recuadro: "del X al Y".
  const motivoSolo = (d) => {
    if (d.filas.length === 0 || d.filas.some((r) => !r.sinLlenados)) return null;
    const ms = new Set(d.filas.map((r) => (r.notas || PROG_MOTIVO_DEFAULT).trim().toLowerCase()));
    return ms.size === 1 ? [...ms][0] : null;
  };
  const items = [];
  dias.forEach((d) => {
    const m = motivoSolo(d);
    const ult = items[items.length - 1];
    if (m && ult && ult.periodo && ult.clave === m && progSumarDias(ult.hasta, 1) === d.fecha) {
      ult.hasta = d.fecha; ult.filas.push(...d.filas); ult.dias.push(d);
    } else if (m) items.push({ periodo: true, clave: m, desde: d.fecha, hasta: d.fecha, filas: [...d.filas], dias: [d] });
    else items.push(d);
  });
  items.forEach((dia) => {
    if (dia.periodo && dia.dias.length >= 2) {
      const bloque = el("div", { class: "prog-dia prog-periodo" });
      bloque.appendChild(el("div", { class: "prog-dia-head" }, [
        el("span", {}, `Del ${progDiaNombre(dia.desde)} ${progFechaCorta(dia.desde)} al ${progDiaNombre(dia.hasta)} ${progFechaCorta(dia.hasta)}`),
        el("span", {}, `${dia.dias.length} días sin llenados`),
      ]));
      const fila0 = dia.filas[0];
      const fila = el("div", { class: "prog-sin prog-periodo-fila" });
      fila.appendChild(el("span", {}, fila0.notas || PROG_MOTIVO_DEFAULT));
      if (editor) {
        const acc = el("span", { class: "prog-acciones" });
        const b1 = el("button", { class: "ghost", type: "button", title: "Cambiar el motivo de todo el período" }, "✎");
        b1.addEventListener("click", () => progEditarPeriodo(dia.filas));
        const b2 = el("button", { class: "ghost danger", type: "button", title: "Borrar el período completo" }, "✕");
        b2.addEventListener("click", () => progBorrarPeriodo(dia.filas, dia.desde, dia.hasta));
        acc.appendChild(b1); acc.appendChild(b2);
        fila.appendChild(acc);
      }
      bloque.appendChild(fila);
      root.appendChild(bloque);
      return;
    }
    if (dia.periodo) dia = dia.dias[0];
    const vacio = dia.filas.length === 0;
    const bloque = el("div", { class: "prog-dia" + (vacio ? " prog-dia-vacio" : "") });
    bloque.appendChild(el("div", { class: "prog-dia-head" }, [
      el("span", {}, `${progDiaNombre(dia.fecha)} ${progFechaCorta(dia.fecha)}`),
      el("span", {}, vacio ? "Sin llenados programados" : `Total ${fmtM3(dia.total)} m³`),
    ]));
    if (editor) {
      // Cada día es un destino donde soltar una fila arrastrada.
      bloque.addEventListener("dragover", (e) => {
        if (!progArrastrandoId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        bloque.classList.add("prog-destino");
      });
      bloque.addEventListener("dragleave", (e) => {
        if (!bloque.contains(e.relatedTarget)) bloque.classList.remove("prog-destino");
      });
      bloque.addEventListener("drop", (e) => {
        e.preventDefault();
        bloque.classList.remove("prog-destino");
        const fila = byId(state.programacion, progArrastrandoId);
        progArrastrandoId = null;
        if (fila) progMoverA(fila, dia.fecha);
      });
    }
    if (vacio) {
      bloque.appendChild(el("div", { class: "prog-soltar" }, "Soltá acá para pasar el llenado a este día"));
      root.appendChild(bloque);
      return;
    }
    const tabla = el("table");
    const cols = ["Hora llegada", "Bombeado", "Tipo hormigón", "Elemento", "m³", "Notas"];
    if (unificado) cols.push("Zona");
    if (editor) cols.push("");
    const clases = { "Hora llegada": "c-hora", "Bombeado": "c-bomb", "Tipo hormigón": "c-tipo", "m³": "c-m3", "Notas": "c-notas", "Zona": "c-zona", "": "c-acc" };
    tabla.appendChild(el("thead", {}, el("tr", {}, cols.map((c) => el("th", clases[c] !== undefined ? { class: clases[c] } : {}, c)))));
    const tbody = el("tbody");
    // En las pestañas Torre / Basamento se muestran todas las filas de esa
    // zona (incluido su aviso de "sin llenados"), para poder editarlas o
    // borrarlas; la vista unificada muestra lo mismo que va a salir en el PDF.
    (unificado ? dia.filasVisibles : dia.filas).forEach((r) => {
      const tr = el("tr", r.sinLlenados ? { class: "prog-sin" } : {});
      if (r.sinLlenados) {
        tr.appendChild(el("td", { colspan: String(cols.length - (editor ? 1 : 0)) }, r.notas || PROG_MOTIVO_DEFAULT));
      } else {
        tr.appendChild(el("td", {}, r.hora || "-"));
        tr.appendChild(el("td", {}, el("span", { class: progEsBomba(r.bombeado) ? "prog-bomba" : "" }, r.bombeado || "-")));
        tr.appendChild(el("td", {}, r.tipoHormigon || "-"));
        const tdEl = el("td", { style: "white-space:normal" });
        if (progEsGrupo(r)) {
          const abierto = progExpandidos.has(r.id);
          tdEl.classList.add("prog-grupo");
          tdEl.title = abierto ? "Tocá para ocultar los elementos" : "Tocá para ver los elementos del llenado";
          tdEl.appendChild(el("span", { class: "prog-chev" }, abierto ? "▾" : "▸"));
          tdEl.appendChild(document.createTextNode(` ${r.elemento || "-"} `));
          tdEl.appendChild(el("span", { class: "prog-tag" }, `${r.lineas.length} elemento${r.lineas.length === 1 ? "" : "s"}`));
          tdEl.addEventListener("click", () => {
            if (progExpandidos.has(r.id)) progExpandidos.delete(r.id); else progExpandidos.add(r.id);
            renderProgramacion();
          });
        } else tdEl.appendChild(document.createTextNode(r.elemento || "-"));
        tr.appendChild(tdEl);
        tr.appendChild(el("td", { style: "text-align:right" }, fmtM3(r.m3)));
        tr.appendChild(el("td", { style: "white-space:normal" }, r.notas || ""));
        if (unificado) tr.appendChild(el("td", {}, PROG_ZONAS[r.zona] || r.zona));
      }
      if (editor) {
        tr.draggable = true;
        tr.classList.add("prog-arrastrable");
        tr.title = "Arrastrá la fila a otro día para reprogramarla";
        tr.addEventListener("dragstart", (e) => {
          progArrastrandoId = r.id;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", r.id);
          tr.classList.add("prog-arrastrando");
          root.classList.add("prog-en-arrastre");
        });
        tr.addEventListener("dragend", () => {
          progArrastrandoId = null;
          tr.classList.remove("prog-arrastrando");
          root.classList.remove("prog-en-arrastre");
          $all(".prog-destino", root).forEach((b) => b.classList.remove("prog-destino"));
        });
        const td = el("td", { class: "prog-acciones" });
        const boton = (txt, titulo, fn, extra = "") => {
          const b = el("button", { class: "ghost" + extra, title: titulo, type: "button" }, txt);
          b.addEventListener("click", fn);
          td.appendChild(b);
        };
        boton("✎", "Editar", () => progCargarEnForm(r, false));
        if (!r.sinLlenados) boton("⧉", "Duplicar (carga los mismos datos como un llenado nuevo)", () => progCargarEnForm(r, true));
        boton("»", "Pasar al día hábil siguiente", () => progPasarAlSiguiente(r));
        boton("✕", "Borrar", () => progBorrar(r), " danger");
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
      if (!r.sinLlenados && progEsGrupo(r) && progExpandidos.has(r.id)) {
        const det = el("table", { class: "prog-detalle-tabla" });
        det.appendChild(el("thead", {}, el("tr", {}, [
          el("th", {}, "Elemento"), el("th", { class: "r" }, "m³ netos"), el("th", { class: "r" }, "Desp."), el("th", { class: "r" }, "m³ a pedir"),
        ])));
        const tb = el("tbody");
        let neto = 0, sumaLin = 0;
        r.lineas.forEach((l) => {
          neto += Number(l.m3) || 0; sumaLin += progTotalLinea(l);
          tb.appendChild(el("tr", {}, [
            el("td", {}, l.elemento), el("td", { class: "r" }, fmtM3(l.m3)),
            el("td", { class: "r" }, Number(l.desp) ? progFmtPct(l.desp) : "-"), el("td", { class: "r" }, fmtM3(progTotalLinea(l))),
          ]));
        });
        tb.appendChild(el("tr", { class: "tot" }, [
          el("td", {}, progR2(sumaLin) !== Number(r.m3) ? `Total a pedir (suma ${fmtM3(progR2(sumaLin))}, redondeado hacia arriba)` : "Total del llenado"), el("td", { class: "r" }, fmtM3(progR2(neto))), el("td", {}, ""), el("td", { class: "r" }, fmtM3(r.m3)),
        ]));
        det.appendChild(tb);
        tbody.appendChild(el("tr", { class: "prog-detalle" }, el("td", { colspan: String(cols.length) }, det)));
      }
    });
    tabla.appendChild(tbody);
    bloque.appendChild(tabla);
    root.appendChild(bloque);
  });
}

// ---------- Avance de hormigón del día ----------
// Para ir pasando a la planta cuánto llegó. Cada llenado programado del día se
// copia acá (hora, hormigón, elemento y m³ pedidos); los m³ pedidos se pueden
// corregir y se anota cuánto llegó. Nada de esto toca la Programación.
// Un llenado se guarda en la tabla "avance_hormigon" recién cuando se edita
// algo; mientras tanto se muestra tal cual está en la Programación.
const progAvanceId = (progId) => `av_${progId}`;
let progAvanceFilas = [];       // filas guardadas del día mostrado
let progAvanceClave = null;     // obra|día de esas filas
let progAvanceDisponible = true;
let progAvanceCarga = 0;

async function progAvanceCargar(fecha) {
  const turno = ++progAvanceCarga;
  const { data, error } = await supabaseClient.from("avance_hormigon").select("*")
    .eq("obra_id", state.obraId).eq("fecha", fecha);
  if (turno !== progAvanceCarga) return; // llegó una respuesta más nueva
  if (error) {
    console.warn("[Avance] No se pudo leer la tabla:", error);
    progAvanceDisponible = false; progAvanceFilas = [];
  } else {
    progAvanceDisponible = true;
    progAvanceFilas = (data || []).map(rowFromDb).map((r) => ({ ...r, pedido: Number(r.pedido) || 0, llego: Number(r.llego) || 0 }));
  }
  progAvanceClave = `${state.obraId}|${fecha}`;
  renderProgAvance();
}

// Filas que se muestran: las guardadas + los llenados programados que todavía no se tocaron.
function progAvanceFilasDelDia(fecha) {
  const guardadas = progAvanceClave === `${state.obraId}|${fecha}` ? progAvanceFilas : [];
  const porProg = new Map(guardadas.filter((g) => g.programacionId).map((g) => [g.programacionId, g]));
  const virtuales = state.programacion
    .filter((r) => r.fecha === fecha && !r.sinLlenados && Number(r.m3) > 0 && !porProg.has(r.id))
    .map((r) => ({
      id: progAvanceId(r.id), obraId: state.obraId, fecha, programacionId: r.id, hora: r.hora || null, zona: r.zona,
      bombeado: r.bombeado || null, tipoHormigon: r.tipoHormigon || null, elemento: r.elemento || "", pedido: Number(r.m3), llego: 0, virtual: true,
    }));
  const ordenH = (x) => progHoraHHMM(x.hora) || "99:99";
  return [...guardadas, ...virtuales].sort((a, b) => (ordenH(a) < ordenH(b) ? -1 : ordenH(a) > ordenH(b) ? 1 : (a.id < b.id ? -1 : 1)));
}

async function progAvanceGuardar(fila, cambios) {
  if (!progPuedeEditar()) return;
  const nueva = { ...fila, ...cambios };
  delete nueva.virtual;
  const db = rowToDb(nueva);
  db.updated_at = new Date().toISOString();
  const { error } = await supabaseClient.from("avance_hormigon").upsert(db);
  if (error) { reportDbError(error, "guardar avance"); return renderProgAvance(); }
  if (progAvanceClave === `${state.obraId}|${nueva.fecha}`) {
    const i = progAvanceFilas.findIndex((g) => g.id === nueva.id);
    if (i >= 0) progAvanceFilas[i] = nueva; else progAvanceFilas.push(nueva);
  }
  renderProgAvance();
}

async function progAvanceRestaurar(fila) {
  if (!progPuedeEditar() || fila.virtual) return;
  const { error } = await supabaseClient.from("avance_hormigon").delete().eq("id", fila.id);
  if (error) return reportDbError(error, "restaurar avance");
  progAvanceFilas = progAvanceFilas.filter((g) => g.id !== fila.id);
  renderProgAvance();
}

function progNumInput(txt) {
  const v = Number(String(txt).trim().replace(/\s/g, "").replace(",", "."));
  return txt.trim() === "" ? 0 : v;
}

function progAvanceResumen(filas) {
  const porTipo = new Map();
  filas.forEach((r) => {
    const t = r.tipoHormigon || "A definir";
    const x = porTipo.get(t) || { tipo: t, pedido: 0, llego: 0 };
    x.pedido += r.pedido; x.llego += r.llego;
    porTipo.set(t, x);
  });
  const orden = (t) => { const i = PROG_HORMIGONES.indexOf(t); return t === PROG_MORTERO ? 998 : (i < 0 ? 997 : i); };
  return [...porTipo.values()].sort((a, b) => orden(a.tipo) - orden(b.tipo));
}

// Imagen del avance de suministro del día en formato "app", compacta, lista para pegar en WhatsApp.
// Para la planta lo importante es la hora y el tipo de hormigón: van grandes; el elemento va chico y en gris.
function progImagenAvance(fecha, filas) {
  const W = 440, ESC = 3, M = 12, GAP = 6;
  const FUENTE = "Calibri, 'Segoe UI', Arial, sans-serif";
  const VERDE = "#2f6b49", TXT = "#142d20", GRIS = "#7a8a81", ROJO = "#b3413a", FONDO = "#f3f5f4", PISTA = "#e6ebe8";
  const n = (v) => { const x = progR2(v); return Number.isInteger(x) ? String(x) : fmtM3(x); };
  const falta = (x) => Math.max(0, progR2(x.pedido - x.llego));
  const medir = document.createElement("canvas").getContext("2d");
  const partir = (txt, ancho, fuente) => {
    medir.font = fuente;
    const lineas = []; let actual = "";
    String(txt || "").split(/\s+/).filter(Boolean).forEach((pal) => {
      const prueba = actual ? `${actual} ${pal}` : pal;
      if (medir.measureText(prueba).width <= ancho || !actual) actual = prueba;
      else { lineas.push(actual); actual = pal; }
    });
    if (actual) lineas.push(actual);
    return lineas.length ? lineas : [""];
  };
  const F_ELEM = `12px ${FUENTE}`;
  const wInt = W - 2 * M, P = 11, wTarj = wInt - 2 * P;
  const res = progAvanceResumen(filas);
  const horm = res.filter((x) => x.tipo !== PROG_MORTERO);
  const totH = (horm.length ? horm : res).reduce((a, x) => ({ p: a.p + x.pedido, l: a.l + x.llego }), { p: 0, l: 0 });

  const tarjetas = filas.map((r) => ({ r, el: partir(r.elemento || "-", wTarj, F_ELEM) }));
  const altoTarj = (t) => 9 + t.el.length * 15 + 3 + 26 + 7 + 6 + 10;
  const ALTO_HD = 32, ALTO_KPI = 50, ALTO_SEC = 24, ALTO_RES = 25;
  const alto = M + ALTO_HD + ALTO_KPI + GAP + tarjetas.reduce((a, t) => a + altoTarj(t) + GAP, 0)
    + ALTO_SEC + (res.length * ALTO_RES + 14) + M;

  const cv = document.createElement("canvas");
  cv.width = Math.round(W * ESC); cv.height = Math.round(alto * ESC);
  const g = cv.getContext("2d");
  g.scale(ESC, ESC);
  const rr = (x, y, w, h, r, fill) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill(); };
  const txt = (t, x, y, fuente, color, align = "left") => { g.font = fuente; g.fillStyle = color; g.textAlign = align; g.textBaseline = "alphabetic"; g.fillText(t, x, y); };
  const barra = (x, y, w, pct) => { rr(x, y, w, 6, 3, PISTA); if (pct > 0) rr(x, y, Math.max(6, w * Math.min(1, pct)), 6, 3, VERDE); };

  g.fillStyle = FONDO; g.fillRect(0, 0, W, alto);
  let y = M;
  const dia = progDiaNombre(fecha);
  txt("Avance de suministro", M + 2, y + 19, `bold 17px ${FUENTE}`, TXT);
  txt(`${dia.charAt(0) + dia.slice(1).toLowerCase()} ${progFechaCorta(fecha)}`, W - M - 2, y + 19, `13px ${FUENTE}`, GRIS, "right");
  y += ALTO_HD;

  const fT = Math.max(0, progR2(totH.p - totH.l));
  rr(M, y, wInt, ALTO_KPI - 6, 11, "#ffffff");
  [["Pedido", totH.p, TXT], ["Llegó", totH.l, TXT], ["Falta", fT, fT > 0 ? ROJO : VERDE]].forEach(([t, v, col], i) => {
    const x = M + P + i * (wTarj / 3);
    txt(t, x, y + 15, `11px ${FUENTE}`, GRIS);
    txt(`${n(v)} m³`, x, y + 34, `bold 18px ${FUENTE}`, col);
  });
  y += ALTO_KPI - 6 + GAP;

  tarjetas.forEach((t) => {
    const r = t.r, h = altoTarj(t), f = falta(r), pct = r.pedido > 0 ? r.llego / r.pedido : 0;
    rr(M, y, wInt, h, 11, "#ffffff");
    let yy = y + 9;
    t.el.forEach((l) => { yy += 15; txt(l, M + P, yy - 3, F_ELEM, GRIS); });
    yy += 3;
    txt(progHoraHHMM(r.hora) || "--:--", M + P, yy + 19, `bold 18px ${FUENTE}`, TXT);
    let x = M + P + 52;
    const tipo = r.tipoHormigon || "A definir";
    g.font = `bold 14px ${FUENTE}`;
    const wTipo = g.measureText(tipo).width + 18;
    rr(x, yy + 1, wTipo, 24, 12, "#e6f1ea");
    txt(tipo, x + 9, yy + 18, `bold 14px ${FUENTE}`, VERDE);
    x += wTipo + 6;
    if (progEsBomba(r.bombeado)) {
      g.font = `bold 11px ${FUENTE}`;
      const wb = g.measureText("Bomba").width + 14;
      rr(x, yy + 4, wb, 18, 9, "#fff200");
      txt("Bomba", x + 7, yy + 17, `bold 11px ${FUENTE}`, "#222");
    }
    txt(f > 0 ? `Faltan ${n(f)} m³` : "Completo", M + P + wTarj, yy + 18, `bold 13px ${FUENTE}`, f > 0 ? ROJO : VERDE, "right");
    yy += 26 + 7;
    const resumen = `${n(r.llego)} de ${n(r.pedido)} m³`;
    barra(M + P, yy, wTarj - 86, pct);
    txt(resumen, M + P + wTarj, yy + 7, `12px ${FUENTE}`, GRIS, "right");
    y += h + GAP;
  });

  txt("POR TIPO DE HORMIGÓN", M + 2, y + 16, `11px ${FUENTE}`, GRIS);
  y += ALTO_SEC;
  rr(M, y, wInt, res.length * ALTO_RES + 14, 11, "#ffffff");
  let yr = y + 7;
  res.forEach((x) => {
    txt(x.tipo, M + P, yr + 17, `13px ${FUENTE}`, TXT);
    txt(`${n(x.llego)} de ${n(x.pedido)} m³`, M + P + wTarj, yr + 17, `13px ${FUENTE}`, TXT, "right");
    yr += ALTO_RES;
  });
  return cv;
}

function renderProgAvance() {
  const panel = $("#progAvancePanel");
  if (!panel) return;
  const ver = state.programacionDisponible && esAdminOControllerOAsistente();
  panel.style.display = ver ? "" : "none";
  if (!ver) return;
  const fecha = state.prog.avanceFecha || (state.prog.avanceFecha = progHoy());
  const inp = $("#progAvanceFecha");
  if (inp && inp.value !== fecha) inp.value = fecha;
  if (progAvanceClave !== `${state.obraId}|${fecha}`) { progAvanceCargar(fecha); }
  const cont = $("#progAvanceTabla");
  cont.innerHTML = "";
  if (!progAvanceDisponible) {
    cont.appendChild(el("div", { class: "empty-state" }, "El avance todavía no está habilitado en el servidor (falta la tabla avance_hormigon)."));
    return;
  }
  const filas = progAvanceFilasDelDia(fecha);
  if (!filas.length) {
    cont.appendChild(el("div", { class: "empty-state" }, "No hay llenados programados para este día."));
    return;
  }
  const editor = progPuedeEditar();
  const tabla = el("table", { class: "prog-avance" });
  tabla.appendChild(el("thead", {}, el("tr", {}, [
    el("th", { style: "width:64px" }, "Hora"), el("th", {}, "Hormigón"), el("th", {}, "Elemento"),
    el("th", { class: "r" }, "Pedido m³"), el("th", { class: "r" }, "Llegó m³"), el("th", { class: "r" }, "Falta m³"), el("th", { class: "barra" }, ""),
  ])));
  const tb = el("tbody");
  filas.forEach((r) => {
    const falta = Math.max(0, progR2(r.pedido - r.llego));
    const pct = r.pedido > 0 ? Math.min(100, Math.round((r.llego / r.pedido) * 100)) : 0;
    const campo = (clave, valor) => {
      if (!editor) return el("span", {}, fmtM3(valor));
      const i = el("input", { type: "text", inputmode: "decimal", class: "av-inp" + (clave === "llego" ? " av-llego" : ""), value: fmtM3(valor), "aria-label": clave === "llego" ? "Llegó" : "Pedido" });
      i.addEventListener("focus", () => i.select());
      i.addEventListener("change", () => {
        const v = progNumInput(i.value);
        if (isNaN(v) || v < 0) { toast("Poné un número de m³ válido", "error"); i.value = fmtM3(valor); return; }
        progAvanceGuardar(r, { [clave]: progR2(v) });
      });
      i.addEventListener("keydown", (e) => { if (e.key === "Enter") i.blur(); });
      return i;
    };
    const tdTipo = el("td", {}, [r.tipoHormigon || "A definir"]);
    if (progEsBomba(r.bombeado)) tdTipo.appendChild(el("span", { class: "prog-bomba", style: "margin-left:6px" }, "Bomba"));
    const tdAcc = el("td", { class: "barra" }, el("div", { class: "prog-barra", title: `${pct}% llegó` }, el("div", { style: `width:${pct}%` })));
    if (editor && !r.virtual) {
      const b = el("button", { type: "button", class: "ghost av-restaurar", title: "Volver a los datos de la Programación" }, "↺");
      b.addEventListener("click", () => progAvanceRestaurar(r));
      tdAcc.appendChild(b);
    }
    tb.appendChild(el("tr", {}, [
      el("td", {}, progHoraHHMM(r.hora) || "-"), tdTipo, el("td", { style: "white-space:normal" }, r.elemento || "-"),
      el("td", { class: "r" }, campo("pedido", r.pedido)), el("td", { class: "r" }, campo("llego", r.llego)),
      el("td", { class: "r" + (falta > 0 ? " resta" : " ok") }, fmtM3(falta)), tdAcc,
    ]));
  });
  tabla.appendChild(tb);
  cont.appendChild(el("div", { class: "table-scroll" }, tabla));

  const res = progAvanceResumen(filas);
  cont.appendChild(el("div", { class: "av-sub" }, "Resumen del día por hormigón"));
  const t2 = el("table", { class: "prog-avance" });
  t2.appendChild(el("thead", {}, el("tr", {}, [el("th", {}, "Hormigón"), el("th", { class: "r" }, "Pedido"), el("th", { class: "r" }, "Llegó"), el("th", { class: "r" }, "Falta")])));
  const tb2 = el("tbody");
  const fila2 = (x, tot) => {
    const f = Math.max(0, progR2(x.pedido - x.llego));
    return el("tr", tot ? { class: "tot" } : {}, [
      el("td", {}, x.tipo), el("td", { class: "r" }, `${fmtM3(progR2(x.pedido))} m³`), el("td", { class: "r" }, `${fmtM3(progR2(x.llego))} m³`),
      el("td", { class: "r" + (f > 0 ? " resta" : " ok") }, `${fmtM3(f)} m³`),
    ]);
  };
  res.forEach((x) => tb2.appendChild(fila2(x, false)));
  const horm = res.filter((x) => x.tipo !== PROG_MORTERO);
  if (horm.length > 1) tb2.appendChild(fila2({ tipo: "Total del día", pedido: horm.reduce((a, x) => a + x.pedido, 0), llego: horm.reduce((a, x) => a + x.llego, 0) }, true));
  t2.appendChild(tb2);
  cont.appendChild(el("div", { class: "table-scroll" }, t2));
}

function esAdminOControllerOAsistente() { return esAdmin() || state.miPerfil?.rol === "controller" || esAsistente(); }

function progAvanceIrDia(dias) {
  state.prog.avanceFecha = progSumarDias(state.prog.avanceFecha || progHoy(), dias);
  renderProgAvance();
}

async function progAvanceCopiar() {
  const fecha = state.prog.avanceFecha || progHoy();
  const filas = progAvanceFilasDelDia(fecha);
  if (!filas.length) return toast("No hay llenados en este día", "error");
  const cv = progImagenAvance(fecha, filas);
  const aBlob = () => new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error("sin imagen"))), "image/png"));
  try {
    // la promesa se pasa directa para no perder el permiso del clic
    await navigator.clipboard.write([new ClipboardItem({ "image/png": aBlob() })]);
    toast("Imagen copiada: pegala en el grupo de WhatsApp (Ctrl+V)", "ok");
  } catch (e) {
    // si el navegador no deja copiar imágenes, se descarga el archivo
    const blob = await aBlob();
    const a = el("a", { href: URL.createObjectURL(blob), download: `${fmtFechaArchivo(fecha)} avance hormigon.png` });
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast("Tu navegador no permite copiar imágenes: se descargó la imagen", "ok");
  }
}

// ---------- Exportar a PDF (Torre + Basamento unificados por día) ----------
function exportarProgramacionPDF() {
  const obra = byId(state.obras, state.obraId);
  const desde = state.prog.desde, hasta = state.prog.hasta;
  if (!desde || !hasta) return toast("Elegí las fechas Desde y Hasta", "error");
  if (desde > hasta) return toast("La fecha Desde es posterior a la fecha Hasta", "error");
  const dias = progAgruparPorDia(progFilas("TODAS", desde, hasta));
  if (dias.length === 0) return toast("No hay llenados programados en ese rango", "error");

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 10;
  const ancho = pageWidth - margin * 2;
  const VERDE_OSCURO = [20, 45, 32], VERDE = [47, 107, 73], VERDE_CLARO = [214, 235, 221];
  let y = margin;

  doc.setFillColor(...VERDE_OSCURO);
  doc.rect(margin, y, ancho, 11, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont(undefined, "bold");
  doc.setFontSize(12);
  doc.text(`PROGRAMACIÓN DE HORMIGÓN - ${(obra?.nombre || "").toUpperCase()}`, margin + 3, y + 7.3);
  doc.setFontSize(10);
  doc.text(`${progFechaLarga(desde)}  al  ${progFechaLarga(hasta)}`, pageWidth - margin - 3, y + 7.3, { align: "right" });
  y += 15;

  const ALTO_FILA = 6.2, ALTO_BARRA = 6.5;
  let totalPeriodo = 0;
  dias.forEach((dia) => {
    totalPeriodo += dia.total;
    // Que un día no quede partido entre dos hojas si entra entero en la siguiente.
    const altoEstimado = ALTO_BARRA + ALTO_FILA * (dia.filasVisibles.length + 2);
    if (y + altoEstimado > pageHeight - margin && y > margin + 20) {
      doc.addPage();
      y = margin;
    }

    doc.setFillColor(...VERDE);
    doc.rect(margin, y, ancho, ALTO_BARRA, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont(undefined, "bold");
    doc.setFontSize(9.5);
    doc.text(`${progDiaNombre(dia.fecha)}   ${progFechaCorta(dia.fecha)}`, margin + 2, y + 4.6);
    y += ALTO_BARRA;

    const body = dia.filasVisibles.map((r) => {
      if (r.sinLlenados) {
        return [{ content: r.notas || PROG_MOTIVO_DEFAULT, colSpan: 7, styles: { halign: "center", fontStyle: "bold", textColor: [179, 65, 58], fillColor: [253, 236, 234] } }];
      }
      const bombeado = { content: r.bombeado || "-", styles: { fontStyle: "bold" } };
      if (progEsBomba(r.bombeado)) bombeado.styles.fillColor = [255, 242, 0];
      return [
        r.hora || "-",
        bombeado,
        { content: r.tipoHormigon || "-", styles: { fontStyle: "bold" } },
        r.elemento || "-",
        `${fmtM3(r.m3)} m3`,
        r.notas || "",
        PROG_ZONAS[r.zona] || r.zona || "",
      ];
    });

    doc.autoTable({
      startY: y,
      head: [["Hora llegada", "Bombeado", "Tipo hormigón", "Elemento", "m3", "Notas", "Zona"]],
      body,
      foot: [[{ content: "Total", colSpan: 4, styles: { halign: "right" } }, `${fmtM3(dia.total)} m3`, "", ""]],
      theme: "grid",
      styles: { fontSize: 8, cellPadding: 1.4, textColor: [28, 38, 32], lineColor: [190, 205, 196], lineWidth: 0.1, overflow: "linebreak" },
      headStyles: { fillColor: VERDE_CLARO, textColor: [20, 45, 32], fontStyle: "bold" },
      footStyles: { fillColor: VERDE_CLARO, textColor: [20, 45, 32], fontStyle: "bold" },
      columnStyles: {
        0: { cellWidth: 22, halign: "right" },
        1: { cellWidth: 28 },
        2: { cellWidth: 27 },
        3: { cellWidth: ancho - 144 },
        4: { cellWidth: 19, halign: "right" },
        5: { cellWidth: 30 },
        6: { cellWidth: 18 },
      },
      didParseCell: (data) => {
        if (data.column.index === 4 && data.section !== "body") data.cell.styles.halign = "right";
      },
      margin: { left: margin, right: margin },
      showFoot: "lastPage",
      rowPageBreak: "avoid",
    });
    y = doc.lastAutoTable.finalY + 4;
  });

  if (y + 8 > pageHeight - margin) { doc.addPage(); y = margin; }
  doc.setTextColor(20, 45, 32);
  doc.setFont(undefined, "bold");
  doc.setFontSize(9.5);
  doc.text(`Total del período: ${fmtM3(totalPeriodo)} m3`, pageWidth - margin, y + 4, { align: "right" });

  const paginas = doc.internal.getNumberOfPages();
  doc.setFont(undefined, "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(110, 125, 116);
  const emitido = new Date();
  const emitidoTxt = `Emitido el ${progFechaLarga(progISO(emitido))} ${String(emitido.getHours()).padStart(2, "0")}:${String(emitido.getMinutes()).padStart(2, "0")}`;
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.text(emitidoTxt, margin, pageHeight - 5);
    doc.text(`Hoja ${p} de ${paginas}`, pageWidth - margin, pageHeight - 5, { align: "right" });
  }

  // Nombre del archivo sin tildes: algunos navegadores descartan el nombre
  // entero si trae caracteres acentuados.
  const nombreObra = (obra?.nombre || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w .-]/g, "").trim();
  doc.save(`${fmtFechaArchivo(desde)} programacion hormigon ${nombreObra}`.trim() + ".pdf");
}

// ---------- Aviso por mail a la hormigonera cuando se modifica la programación ----------
// Abre un borrador en el programa de correo del usuario (mailto:, por
// ejemplo Outlook). No se envía nada solo: el administrador decide si lo manda.
const PROG_MAIL_CC = ["jamonte@zulamian.com", "mcoitino@zulamian.com"];
const PROG_MAIL_PARA = ["hormigonmaldonado@cieloazul.com", "dramirez@cieloazul.com", "hceretta@cieloazul.com"];

function progAvisoActivo() {
  const c = $("#progAvisarMail");
  return !!(esAdmin() && c && c.checked);
}

function progDescLlenado(r) {
  const cuando = progDiaTransito(r.fecha);
  const zona = PROG_ZONAS[r.zona] || r.zona || "";
  if (r.sinLlenados) return `${cuando} - ${zona} - ${r.notas || PROG_MOTIVO_DEFAULT}`;
  return [cuando, progHoraHHMM(r.hora) ? `${progHoraHHMM(r.hora)}hs` : "sin hora", zona, r.elemento,
    r.m3 !== null && r.m3 !== undefined ? `${fmtM3(r.m3)} m3` : "", r.bombeado, r.tipoHormigon].filter(Boolean).join(" - ");
}

// Recuadro de un día (como la tarjeta del PDF) dibujado como imagen PNG:
// se ve igual en cualquier Outlook y con letra grande. La fila que cambió va
// resaltada; una fila borrada aparece tachada. Devuelve el PNG en base64.
function progImagenDia(fecha, idResaltar, borrada) {
  const filas = state.programacion.filter((r) => r.fecha === fecha).sort(progOrdenar);
  const conLlenados = filas.filter((r) => !r.sinLlenados);
  const visibles = conLlenados.length ? conLlenados : filas.slice(0, 1);
  const total = conLlenados.filter((r) => r.zona !== "ALBANILERIA").reduce((a, r) => a + (r.m3 || 0), 0);
  const nombre = PROG_DIAS[progParse(fecha).getDay()];

  const W = 1100, ESC = 2, PAD = 10, LH = 22;
  const FUENTE = "Calibri, 'Segoe UI', Arial, sans-serif";
  const cols = [
    { t: "Hora llegada", w: 120, der: true }, { t: "Bombeado", w: 180 }, { t: "Tipo hormigón", w: 210 },
    { t: "Elemento", w: 240 }, { t: "m³", w: 90, der: true }, { t: "Notas", w: 150 }, { t: "Zona", w: 110 },
  ];
  const medir = document.createElement("canvas").getContext("2d");
  medir.font = `18px ${FUENTE}`;
  const partir = (txt, ancho) => {
    const lineas = []; let actual = "";
    String(txt || "").split(/\s+/).filter(Boolean).forEach((pal) => {
      const prueba = actual ? `${actual} ${pal}` : pal;
      if (medir.measureText(prueba).width <= ancho || !actual) actual = prueba;
      else { lineas.push(actual); actual = pal; }
    });
    if (actual) lineas.push(actual);
    return lineas.length ? lineas : [""];
  };

  const datos = visibles.map((r) => ({ r, bg: r.id === idResaltar ? "#fff4cc" : "#ffffff", tachado: false }));
  if (borrada && borrada.fecha === fecha) datos.push({ r: borrada, bg: "#fdecea", tachado: true });
  const celdas = datos.map((d) => {
    const r = d.r;
    if (r.sinLlenados) return { ...d, sin: true, lineas: partir(r.notas || PROG_MOTIVO_DEFAULT, W - 2 * PAD) };
    return { ...d, cel: [
      [progHoraHHMM(r.hora) || "-"], [r.bombeado || "-"], [r.tipoHormigon || "-"], [r.elemento || "-"],
      [r.m3 === null || r.m3 === undefined ? "" : fmtM3(r.m3)], [r.notas || ""], [PROG_ZONAS[r.zona] || r.zona || ""],
    ].map((c, i) => (i === 3 || i === 5 || i === 2 ? partir(c[0], cols[i].w - 2 * PAD) : c)) };
  });
  const altoFila = (c) => (c.sin ? c.lineas.length : Math.max(...c.cel.map((x) => x.length))) * LH + 16;
  const ALTO_TIT = 50, ALTO_CAB = 40, ALTO_TOT = 40;
  const vacio = celdas.length === 0;
  const alto = ALTO_TIT + ALTO_CAB + (vacio ? 44 : celdas.reduce((a, c) => a + altoFila(c), 0)) + ALTO_TOT;

  const cv = document.createElement("canvas");
  cv.width = W * ESC; cv.height = alto * ESC;
  const g = cv.getContext("2d");
  g.scale(ESC, ESC);
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, alto);
  g.textBaseline = "middle";
  const borde = (x, y, w, h, fondo) => {
    if (fondo) { g.fillStyle = fondo; g.fillRect(x, y, w, h); }
    g.strokeStyle = "#becdc4"; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  };

  g.fillStyle = "#2f6b49"; g.fillRect(0, 0, W, ALTO_TIT);
  g.fillStyle = "#ffffff"; g.font = `bold 24px ${FUENTE}`;
  g.textAlign = "left"; g.fillText(`${nombre}  ${progFechaCorta(fecha)}`, 14, ALTO_TIT / 2);
  g.textAlign = "right"; g.fillText(`Total ${fmtM3(total)} m³`, W - 14, ALTO_TIT / 2);

  let y = ALTO_TIT, x = 0;
  g.font = `bold 18px ${FUENTE}`;
  cols.forEach((c) => {
    borde(x, y, c.w, ALTO_CAB, "#d6ebdd");
    g.fillStyle = "#142d20"; g.textAlign = "center"; g.fillText(c.t, x + c.w / 2, y + ALTO_CAB / 2);
    x += c.w;
  });
  y += ALTO_CAB;

  if (vacio) {
    borde(0, y, W, 44, "#ffffff");
    g.font = `18px ${FUENTE}`; g.fillStyle = "#6e7d74"; g.textAlign = "center";
    g.fillText("Sin llenados programados", W / 2, y + 22); y += 44;
  }
  celdas.forEach((c) => {
    const h = altoFila(c);
    if (c.sin) {
      borde(0, y, W, h, "#fdecea");
      g.font = `bold 18px ${FUENTE}`; g.fillStyle = "#b3413a"; g.textAlign = "center";
      c.lineas.forEach((l, i) => g.fillText(l, W / 2, y + 8 + LH / 2 + i * LH));
    } else {
      x = 0;
      c.cel.forEach((lineas, i) => {
        const col = cols[i];
        const bomba = i === 1 && progEsBomba(c.r.bombeado) && !c.tachado;
        borde(x, y, col.w, h, bomba ? "#fff200" : c.bg);
        g.font = `${bomba ? "bold " : ""}18px ${FUENTE}`;
        g.fillStyle = c.tachado ? "#8a2b2b" : "#1c2620";
        g.textAlign = col.der ? "right" : "left";
        const tx = col.der ? x + col.w - PAD : x + PAD;
        lineas.forEach((l, k) => {
          const ty = y + 8 + LH / 2 + k * LH;
          g.fillText(l, tx, ty);
          if (c.tachado && l) {
            const ancho = g.measureText(l).width;
            g.strokeStyle = "#8a2b2b";
            g.beginPath(); g.moveTo(col.der ? tx - ancho : tx, ty); g.lineTo(col.der ? tx : tx + ancho, ty); g.stroke();
          }
        });
        x += col.w;
      });
    }
    y += h;
  });

  const wTot = cols.slice(0, 4).reduce((a, c) => a + c.w, 0);
  borde(0, y, wTot, ALTO_TOT, "#d6ebdd");
  borde(wTot, y, cols[4].w, ALTO_TOT, "#d6ebdd");
  borde(wTot + cols[4].w, y, W - wTot - cols[4].w, ALTO_TOT, "#d6ebdd");
  g.font = `bold 18px ${FUENTE}`; g.fillStyle = "#142d20";
  g.textAlign = "right"; g.fillText("Total", wTot - PAD, y + ALTO_TOT / 2);
  g.fillText(fmtM3(total), wTot + cols[4].w - PAD, y + ALTO_TOT / 2);
  return cv.toDataURL("image/png").split(",")[1];
}

const PROG_FIRMA_LINEAS = ["Sistema de Control de Hormigón", "Mail enviado automáticamente"];

function progHtmlAviso(tipo, fila, anterior, obraNombre, nImagenes) {
  const rotulo = { agregado: "Se AGREGÓ un llenado", eliminado: "Se ELIMINÓ un llenado", modificado: "Se MODIFICÓ un llenado", reprogramado: "Se REPROGRAMÓ un llenado" }[tipo];
  const detalle = [];
  if (tipo === "modificado" || tipo === "reprogramado") {
    if (anterior) detalle.push(`<b>Antes:</b> ${xmlEsc(progDescLlenado(anterior))}`);
    detalle.push(`<b>Ahora:</b> ${xmlEsc(progDescLlenado(fila))}`);
  } else detalle.push(xmlEsc(progDescLlenado(fila)));
  const imgs = Array.from({ length: nImagenes }, (_, i) => `<p style="margin:0 0 14px 0"><img src="cid:dia${i}@controlhormigon" width="800" alt="Programación del día" style="width:800px;max-width:100%"></p>`).join("");
  return `<html><body style="font-family:Calibri,Arial,sans-serif;font-size:15px;color:#1c2620">
<p>Estimados:</p>
<p>Les informamos que hubo una modificación en la programación de hormigón de la obra <b>${xmlEsc(obraNombre)}</b>.</p>
<p style="margin:0 0 4px 0"><b>${rotulo}:</b></p>
<p style="margin:0 0 14px 14px">${detalle.join("<br>")}</p>
<p style="margin:0 0 6px 0">Así queda la programación ${nImagenes > 1 ? "de los días afectados" : "del día"}:</p>
${imgs}
<p>Saludos.<br><br><span style="color:#5d6b63">${PROG_FIRMA_LINEAS.join("<br>")}</span></p>
</body></html>`;
}

function progBase64Utf8(txt) {
  const bytes = new TextEncoder().encode(txt);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const progPartir76 = (b64) => b64.replace(/(.{76})/g, "$1\r\n");

// Borrador .eml con formato e imágenes embebidas (X-Unsent: 1 hace que
// Outlook lo abra como mensaje nuevo, editable, listo para enviar).
function progDescargarEml(asunto, htmlFn, imagenesB64) {
  const LIM = "----=_ControlHormigon_" + Date.now();
  const partes = [
    `To: ${PROG_MAIL_PARA.join(", ")}`,
    `Cc: ${PROG_MAIL_CC.join(", ")}`,
    `Subject: =?UTF-8?B?${progBase64Utf8(asunto)}?=`,
    "X-Unsent: 1",
    "MIME-Version: 1.0",
    `Content-Type: multipart/related; type="text/html"; boundary="${LIM}"`,
    "",
    `--${LIM}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    progPartir76(progBase64Utf8(htmlFn(imagenesB64.length))),
  ];
  imagenesB64.forEach((b64, i) => {
    partes.push(`--${LIM}`, `Content-Type: image/png; name="dia${i + 1}.png"`, "Content-Transfer-Encoding: base64",
      `Content-ID: <dia${i}@controlhormigon>`, `Content-Disposition: inline; filename="dia${i + 1}.png"`, "", progPartir76(b64));
  });
  partes.push(`--${LIM}--`, "");
  const url = URL.createObjectURL(new Blob([partes.join("\r\n")], { type: "message/rfc822" }));
  const a = el("a", { href: url, download: "Aviso modificacion programacion.eml" });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}

function progAvisarCambio(tipo, fila, anterior) {
  if (!progAvisoActivo()) return;
  const obra = byId(state.obras, state.obraId);
  const obraNombre = obra?.nombre || "";
  const asunto = `Obra ${obraNombre} - Modificación en la programación de hormigón`;
  const modo = $("#progAvisoModo")?.value || "eml";
  if (modo === "eml") {
    const fechas = [fila.fecha];
    if (anterior && anterior.fecha !== fila.fecha) fechas.unshift(anterior.fecha);
    const imagenes = fechas.map((f) => progImagenDia(f, tipo === "eliminado" ? null : fila.id, tipo === "eliminado" ? fila : null));
    setTimeout(() => progDescargarEml(asunto, (n) => progHtmlAviso(tipo, fila, anterior, obraNombre, n), imagenes), 250);
    return;
  }
  const lineas = [];
  if (tipo === "agregado") lineas.push(`Se AGREGÓ un llenado:`, `  ${progDescLlenado(fila)}`);
  else if (tipo === "eliminado") lineas.push(`Se ELIMINÓ un llenado:`, `  ${progDescLlenado(fila)}`);
  else {
    lineas.push(tipo === "reprogramado" ? `Se REPROGRAMÓ un llenado:` : `Se MODIFICÓ un llenado:`);
    if (anterior) lineas.push(`  Antes: ${progDescLlenado(anterior)}`);
    lineas.push(`  Ahora: ${progDescLlenado(fila)}`);
  }
  const cuerpo = `Estimados:\n\nHubo una modificación en la programación de hormigón de la obra ${obraNombre}:\n\n${lineas.join("\n")}\n\nSaludos.\n\n${PROG_FIRMA_LINEAS.join("\n")}`;
  const href = `mailto:${PROG_MAIL_PARA.join(",")}?cc=${PROG_MAIL_CC.join(",")}&subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo.replace(/\n/g, "\r\n"))}`;
  setTimeout(() => {
    const a = el("a", { href });
    document.body.appendChild(a);
    a.click();
    a.remove();
  }, 250);
}

// ---------- Word para Tránsito (media calzada en los días con bomba) ----------
// Se arma el .docx a mano (un .docx es un zip con unos pocos XML), sin
// librerías externas. El zip va "sin comprimir" (STORE), que Word acepta.
const TRANSITO_CALLES = ["Chiverta", "Bvar Artigas"];

function zipCrc32(bytes) {
  if (!zipCrc32.tabla) {
    zipCrc32.tabla = new Uint32Array(256).map((_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = zipCrc32.tabla[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zipSinComprimir(archivos) {
  const enc = new TextEncoder();
  const partes = [], central = [];
  let offset = 0;
  archivos.forEach(({ nombre, contenido }) => {
    const n = enc.encode(nombre), d = enc.encode(contenido), crc = zipCrc32(d);
    const loc = new DataView(new ArrayBuffer(30));
    loc.setUint32(0, 0x04034b50, true); loc.setUint16(4, 20, true); loc.setUint16(6, 0x0800, true);
    loc.setUint16(8, 0, true); loc.setUint16(10, 0, true); loc.setUint16(12, 0x21, true);
    loc.setUint32(14, crc, true); loc.setUint32(18, d.length, true); loc.setUint32(22, d.length, true);
    loc.setUint16(26, n.length, true); loc.setUint16(28, 0, true);
    partes.push(new Uint8Array(loc.buffer), n, d);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true); cen.setUint16(10, 0, true); cen.setUint16(12, 0, true); cen.setUint16(14, 0x21, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, d.length, true); cen.setUint32(24, d.length, true);
    cen.setUint16(28, n.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), n);
    offset += 30 + n.length + d.length;
  });
  const tamCentral = central.reduce((a, b) => a + b.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, tamCentral, true); fin.setUint32(16, offset, true);
  return new Blob([...partes, ...central, new Uint8Array(fin.buffer)],
    { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

const xmlEsc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function wRun(texto, { negrita = false, rojo = false, tam = 24 } = {}) {
  return `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>${negrita ? "<w:b/>" : ""}${rojo ? '<w:color w:val="E8505B"/>' : ""}<w:sz w:val="${tam}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(texto)}</w:t></w:r>`;
}
function wPar(runs, { despues = 0, antes = 0, linea = false } = {}) {
  const borde = linea ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="6" w:color="808080"/></w:pBdr>' : "";
  return `<w:p><w:pPr>${borde}<w:spacing w:before="${antes}" w:after="${despues}"/></w:pPr>${runs}</w:p>`;
}

function progDiaTransito(iso) {
  const d = progParse(iso);
  const nombre = PROG_DIAS[d.getDay()].toLowerCase().replace(/^./, (c) => c.toUpperCase());
  return `${nombre} ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Normaliza "9:00", "09:00:00" o "9.30" a "HH:MM" (así ordenan bien y el
// campo de hora del Word las acepta).
function progHoraHHMM(h) {
  const m = /^(\d{1,2})[:.](\d{2})/.exec(String(h || "").trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
}

function progDiasConBomba() {
  const desde = state.prog.desde, hasta = state.prog.hasta;
  const dias = progAgruparPorDia(progFilas("TODAS", desde, hasta));
  const res = [];
  dias.forEach((dia) => {
    const conBomba = dia.filas.filter((r) => !r.sinLlenados && r.zona !== "ALBANILERIA" && progEsBomba(r.bombeado));
    if (conBomba.length === 0) return;
    const horas = conBomba.map((r) => progHoraHHMM(r.hora)).filter(Boolean).sort();
    res.push({ fecha: dia.fecha, hora: horas[0] || "", detalle: conBomba });
  });
  return res;
}

function abrirModalTransito() {
  if (!esAdmin()) return;
  const desde = state.prog.desde, hasta = state.prog.hasta;
  if (!desde || !hasta) return toast("Elegí las fechas Desde y Hasta", "error");
  if (desde > hasta) return toast("La fecha Desde es posterior a la fecha Hasta", "error");
  const dias = progDiasConBomba();
  if (dias.length === 0) return toast("No hay días con bomba en ese rango de fechas", "error");
  let calleAnterior = TRANSITO_CALLES[0];
  try { calleAnterior = localStorage.getItem("transitoCalle") || calleAnterior; } catch (e) { /* sin storage */ }
  const cont = $("#transitoDias");
  cont.innerHTML = "";
  const lista = el("datalist", { id: "transitoCallesLista" }, TRANSITO_CALLES.map((c) => el("option", { value: c })));
  cont.appendChild(lista);
  dias.forEach((d, i) => {
    const bombas = d.detalle.slice().sort((a, b) => (progHoraHHMM(a.hora) || "99").localeCompare(progHoraHHMM(b.hora) || "99"))
      .map((r) => `${progHoraHHMM(r.hora) || "sin hora"} ${PROG_ZONAS[r.zona] || ""} (${r.bombeado}${r.elemento ? " · " + r.elemento : ""})`).join("  |  ");
    cont.appendChild(el("div", { style: "margin-bottom:10px" }, [
    el("div", { class: "row", style: "align-items:flex-end;gap:10px;flex-wrap:wrap", "data-fecha": d.fecha }, [
      el("label", { style: "display:flex;align-items:center;gap:6px;width:150px;font-weight:600" }, [
        el("input", { type: "checkbox", checked: "checked", class: "tr-incluir" }),
        progDiaTransito(d.fecha),
      ]),
      el("div", { class: "field", style: "flex:1;min-width:140px;margin:0" }, [
        el("label", {}, "Calle"),
        el("input", { type: "text", list: "transitoCallesLista", class: "tr-calle", value: calleAnterior }),
      ]),
      el("div", { class: "field", style: "width:110px;margin:0" }, [
        el("label", {}, "Desde las"),
        el("input", { type: "time", class: "tr-hora", value: d.hora }),
      ]),
    ]),
    el("div", { class: "hint", style: "margin:2px 0 0 0" }, `Bombas programadas: ${bombas}`),
    ]));
  });
  openModal("#modalTransito");
}

function generarWordTransito() {
  const obra = byId(state.obras, state.obraId);
  const filas = $all("#transitoDias [data-fecha]").filter((f) => f.querySelector(".tr-incluir").checked);
  if (filas.length === 0) return toast("Tildá al menos un día", "error");
  const dias = filas.map((f) => ({
    fecha: f.dataset.fecha,
    calle: f.querySelector(".tr-calle").value.trim(),
    hora: f.querySelector(".tr-hora").value,
  }));
  if (dias.some((d) => !d.calle)) return toast("Falta indicar la calle en algún día", "error");
  try { localStorage.setItem("transitoCalle", dias[dias.length - 1].calle); } catch (e) { /* sin storage */ }

  const cuerpo = [];
  cuerpo.push(wPar(wRun(`Programación de media calzada - Obra ${obra?.nombre || ""}`, { negrita: true, tam: 28 }), { despues: 240 }));
  dias.forEach((d, i) => {
    cuerpo.push(wPar(wRun(progDiaTransito(d.fecha), { negrita: true, rojo: true, tam: 26 }), { antes: i === 0 ? 0 : 120 }));
    cuerpo.push(wPar(wRun(`Media calzada por ${d.calle}`)));
    cuerpo.push(wPar(
      wRun("A partir de las ") + wRun(d.hora ? `${d.hora}hs` : "(hora a confirmar)", { rojo: true }),
      { linea: i < dias.length - 1, despues: i < dias.length - 1 ? 120 : 0 }
    ));
  });
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const documento = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${cuerpo.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1701" w:bottom="1417" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const blob = zipSinComprimir([
    { nombre: "[Content_Types].xml", contenido: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { nombre: "_rels/.rels", contenido: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { nombre: "word/document.xml", contenido: documento },
  ]);
  const nombreObra = (obra?.nombre || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w .-]/g, "").trim();
  const a = el("a", { href: URL.createObjectURL(blob), download: `${fmtFechaArchivo(dias[0].fecha)} media calzada ${nombreObra}`.trim() + ".docx" });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  closeModal($("#modalTransito"));
  toast("Word generado");
}

// ---------- Eventos ----------
function bindProgramacionHandlers() {
  const f = progForm();
  if (!f) return;
  const sel = f.prog_bombeado;
  sel.innerHTML = "";
  PROG_BOMBEADO.forEach((b) => sel.appendChild(el("option", { value: b }, b)));
  progRenderHormigones("");

  $all("#progZonaTabs button").forEach((b) => b.addEventListener("click", () => progSetZona(b.dataset.zona)));
  f.addEventListener("submit", progOnSubmit);
  f.prog_sinLlenados.addEventListener("change", progOnSinLlenadosChange);
  $("#btnProgCancelar").addEventListener("click", () => progResetForm(true));
  const contL = $("#progLineas");
  contL.addEventListener("input", progActualizarTotalForm);
  contL.addEventListener("click", (e) => {
    const b = e.target.closest(".pl-del");
    if (!b) return;
    if ($all(".prog-linea", contL).length > 1) b.closest(".prog-linea").remove();
    progActualizarTotalForm();
  });
  $("#btnProgAgregarLinea").addEventListener("click", () => {
    const l = progLineaEl({});
    contL.appendChild(l);
    progActualizarTotalForm();
    l.querySelector(".pl-el").focus();
  });
  $("#btnAvAnt").addEventListener("click", () => progAvanceIrDia(-1));
  $("#btnAvSig").addEventListener("click", () => progAvanceIrDia(1));
  $("#progAvanceFecha").addEventListener("change", (e) => { if (e.target.value) { state.prog.avanceFecha = e.target.value; renderProgAvance(); } });
  $("#btnAvCopiar").addEventListener("click", progAvanceCopiar);

  const onRango = () => {
    if (esProveedorHormigon()) {
      if (!$("#progDesde").value || $("#progDesde").value < progHoy()) $("#progDesde").value = progHoy();
      if (!$("#progHasta").value || $("#progHasta").value < $("#progDesde").value) $("#progHasta").value = progSumarDias($("#progDesde").value, 13);
    }
    state.prog.desde = $("#progDesde").value;
    state.prog.hasta = $("#progHasta").value;
    renderProgramacion();
  };
  $("#progDesde").addEventListener("change", onRango);
  $("#progHasta").addEventListener("change", onRango);
  $("#btnProg14").addEventListener("click", () => progSetRango(progHoy(), progSumarDias(progHoy(), 13)));
  $("#btnProgExportarPDF").addEventListener("click", exportarProgramacionPDF);
  $("#btnProgWordTransito").addEventListener("click", abrirModalTransito);
  $("#btnTransitoGenerar").addEventListener("click", generarWordTransito);
  const chk = $("#progAvisarMail");
  if (chk) {
    try { chk.checked = localStorage.getItem("progAvisarMail") !== "no"; } catch (e) { /* sin storage */ }
    const pintar = () => $("#progAvisarLabel")?.classList.toggle("on", chk.checked);
    pintar();
    chk.addEventListener("change", () => { pintar(); try { localStorage.setItem("progAvisarMail", chk.checked ? "si" : "no"); } catch (e) { /* sin storage */ } });
  }
  const modo = $("#progAvisoModo");
  if (modo) {
    try { modo.value = localStorage.getItem("progAvisoModo") || "eml"; } catch (e) { /* sin storage */ }
    modo.addEventListener("change", () => { try { localStorage.setItem("progAvisoModo", modo.value); } catch (e) { /* sin storage */ } });
  }

  progResetForm(false);
  renderProgramacion();
}
