/* ===========================================================
   planta.js — Plano interactivo de la planta tipo (Plan del día)

   Se toca un elemento del plano (pilar, pantalla o sector de losa) y
   se agrega al plan del día, con sus m3, dimensiones y la cota del
   nivel elegido. Volver a tocarlo lo saca del plan.

   Datos tomados de los PDF de la planta tipo de la Torre (Summit).
   Para sumar niveles: agregar una línea a PLANTA_NIVELES.
   Las coordenadas de cada figura (poly) están en píxeles de un
   dibujo a 110 dpi; el SVG de fondo es planta-tipo.svg.
   =========================================================== */

// Niveles de la torre: nivel, NCI (cota, m) y piso.
const PLANTA_NIVELES = [
  { nivel: 102, nci: 9.60, piso: 2 },
  { nivel: 103, nci: 12.48, piso: 3 },
  { nivel: 104, nci: 15.36, piso: 4 },
  { nivel: 105, nci: 18.24, piso: 5 },
  { nivel: 106, nci: 21.12, piso: 6 },
  { nivel: 107, nci: 24.00, piso: 7 },
  { nivel: 108, nci: 26.88, piso: 8 },
  { nivel: 109, nci: 29.76, piso: 9, escNueva: true },
  { nivel: 110, nci: 32.64, piso: 10, ret: true },
  { nivel: 111, nci: 35.52, piso: 11 },
  { nivel: 112, nci: 38.40, piso: 12 },
  { nivel: 113, nci: 41.28, piso: 13 },
  { nivel: 114, nci: 44.16, piso: 14 },
  { nivel: 115, nci: 47.04, piso: 15 },
  { nivel: 116, nci: 49.92, piso: 16, escNueva: true },
  { nivel: 117, nci: 52.80, piso: 17, ret: true },
  { nivel: 118, nci: 55.68, piso: 18 },
  { nivel: 119, nci: 58.56, piso: 19 },
  { nivel: 120, nci: 61.44, piso: 20 },
  { nivel: 121, nci: 64.32, piso: 21 },
  { nivel: 122, nci: 67.20, piso: 22 },
  { nivel: 123, nci: 70.08, piso: 23 },
  { nivel: 124, nci: 72.96, piso: 24 },
  { nivel: 125, nci: 75.84, piso: 25 },
  { nivel: 126, nci: 78.72, piso: 26 },
];
// Variantes de la planta tipo (NCI = 24,00 + (nivel - 107) x 2,88):
//  ret: losa N110 y N117 -> Sector 2 con la esquina retranqueada y el hueco de la escalera nueva
//       (62,93 m3 en vez de 70,87).
//  escNueva: la escalera nueva (1,74 m3, C35) cuelga del piso de abajo (N109 y N116), igual que
//       la escalera de siempre, y se llena junto con la losa S2 de N110 y N117.
const PLANTA_S2_RET = {
  m3: 62.93,
  poly: [
    [[325,118],[316,119],[316,128],[290,128],[290,185],[127.5,185],[127,250],[132,264],[129,320],[104,320],[103,489],[470,489],[473,467],[494,464],[496,456],[494,91],[326,91]],
    [[214,268],[182,268],[182,240],[214,240]],
  ],
};
const PLANTA_ESC_NUEVA = { id: "e_escnueva", codigo: "Escalera nueva", tipo: "E", desc: "Escalera nueva con su viga y pilar", m3: 1.74, poly: [[162,238],[212,238],[212,298],[162,298]] };

// Hormigón mínimo sugerido por tipo (se puede cambiar después en la tabla del plan).
const PLANTA_HORMIGON = { P: "C45", PA: "C45", L: "C35", E: "C35" };
// Desde el nivel 109 pilares, pantallas y núcleos son C35 (losas y escaleras ya eran C35).
function plantaHormigon(tipo, niv) {
  return (tipo === "P" || tipo === "PA") && niv && niv.nivel >= 109 ? "C35" : PLANTA_HORMIGON[tipo];
}
const PLANTA_COD_ELEMENTO = { P: "P", PA: "PA", L: "L", E: "E" };
const PLANTA_ESCALA = 72 / 110; // px a 110 dpi -> unidades del SVG (puntos)

const PLANTA_DATA = {"E":[{"id":"p_C-08","codigo":"C08","tipo":"P","desc":"0,22 x 3,50 (con retorno)","m3":3.138,"poly":[[321,82],[312,86],[312,110],[304,116],[304,187],[310,192],[320,187],[320,127],[328,121],[328,87]],"alturaCm":270},{"id":"p_C-07","codigo":"C07","tipo":"P","desc":"0,22 x 3,50","m3":2.079,"poly":[[434,110],[428,116],[428,188],[438,193],[445,188],[445,116]],"alturaCm":270,"largoCm":350,"anchoCm":22},{"id":"p_C-06","codigo":"C06","tipo":"P","desc":"0,22 x 3,50","m3":2.079,"poly":[[559,110],[552,116],[552,188],[562,193],[570,188],[570,116]],"alturaCm":270,"largoCm":350,"anchoCm":22},{"id":"p_C-05","codigo":"C05","tipo":"P","desc":"0,22 x 3,50 (con retorno)","m3":3.138,"poly":[[676,82],[668,87],[668,121],[676,127],[676,187],[686,192],[693,187],[693,116],[686,110],[685,86]],"alturaCm":270},{"id":"p_C-04","codigo":"C04","tipo":"P","desc":"1,50 x 0,25","m3":1.0935,"poly":[[770,157],[764,162],[764,194],[774,200],[782,194],[782,162]],"alturaCm":270},{"id":"p_D-04A","codigo":"D04A","tipo":"P","desc":"0,25 x 1,80","m3":1.215,"poly":[[732,266],[733,273],[740,277],[774,277],[780,272],[780,264],[774,260],[740,260]],"alturaCm":270,"largoCm":180,"anchoCm":25},{"id":"p_C-09","codigo":"C09","tipo":"P","desc":"1,50 x 0,27","m3":1.0935,"poly":[[154,164],[146,170],[146,200],[156,206],[164,200],[164,170]],"alturaCm":270,"largoCm":150,"anchoCm":27},{"id":"p_D-09","codigo":"D09","tipo":"P","desc":"0,22 x 3,50 (con retorno)","m3":3.138,"poly":[[90,320],[96,326],[127,326],[134,318],[193,318],[200,314],[200,307],[193,302],[126,302],[118,310],[92,311]],"alturaCm":270},{"id":"p_E-05","codigo":"E05","tipo":"P","desc":"0,22 x 2,00","m3":1.188,"poly":[[684,384],[676,390],[676,431],[686,436],[693,431],[693,390]],"alturaCm":270,"largoCm":200,"anchoCm":22},{"id":"p_E-06","codigo":"E06","tipo":"P","desc":"0,22 x 2,00","m3":1.188,"poly":[[559,384],[552,390],[552,432],[562,437],[570,432],[570,390]],"alturaCm":270,"largoCm":200,"anchoCm":22},{"id":"p_E-09","codigo":"E09","tipo":"P","desc":"0,22 x 3,50","m3":2.079,"poly":[[118,425],[118,433],[125,437],[194,437],[200,432],[200,424],[194,420],[125,420]],"alturaCm":270,"largoCm":350,"anchoCm":22},{"id":"p_F-07","codigo":"F07","tipo":"P","desc":"0,22 x 2,00","m3":1.188,"poly":[[392,550],[392,558],[399,562],[438,562],[444,556],[444,548],[438,544],[399,544]],"alturaCm":270,"largoCm":200,"anchoCm":22},{"id":"p_F-09","codigo":"F09","tipo":"P","desc":"0,22 x 3,50","m3":2.079,"poly":[[118,550],[118,558],[125,562],[194,562],[200,556],[200,548],[194,544],[125,544]],"alturaCm":270,"largoCm":350,"anchoCm":22},{"id":"p_G-07","codigo":"G07","tipo":"P","desc":"0,22 x 2,00","m3":1.188,"poly":[[392,674],[392,682],[399,686],[437,686],[444,680],[444,673],[437,669],[399,669]],"alturaCm":270,"largoCm":200,"anchoCm":22},{"id":"p_G-08","codigo":"G08","tipo":"P","desc":"0,25 x 1,80","m3":1.215,"poly":[[275,725],[268,730],[268,768],[278,773],[285,768],[285,730]],"alturaCm":270,"largoCm":180,"anchoCm":25},{"id":"p_G-09","codigo":"G09","tipo":"P","desc":"0,22 x 3,50 (con retorno)","m3":3.138,"poly":[[90,666],[92,676],[118,678],[126,686],[193,686],[200,680],[200,673],[193,669],[134,669],[127,661],[96,661]],"alturaCm":270},{"id":"p_H-09","codigo":"H09","tipo":"P","desc":"0,25 x 1,50","m3":1.0125,"poly":[[164,761],[165,770],[172,774],[200,774],[208,768],[207,760],[200,756],[172,756]],"alturaCm":270,"largoCm":150,"anchoCm":25},{"id":"p_C-09A","codigo":"C09A","tipo":"P","desc":"Ø 0,50","m3":0.53,"poly":[[173,126],[170,134],[162,137],[154,134],[151,126],[154,118],[162,115],[170,118]],"diamCm":50,"alturaCm":270},{"id":"pa_T01 asc. sup. izq.","codigo":"T01 asc. sup. izq.","tipo":"PA","desc":"Tipo 01 e=0,25","m3":5.805,"poly":[[309,300],[352,300],[352,390],[309,390]],"alturaCm":270},{"id":"pa_T02 asc. sup. der.","codigo":"T02 asc. sup. der.","tipo":"PA","desc":"Tipo 02 e=0,25","m3":5.805,"poly":[[596,301],[687,301],[687,345],[596,345]],"alturaCm":270},{"id":"pa_T02 asc. inf. izq.","codigo":"T02 asc. inf. izq.","tipo":"PA","desc":"Tipo 02 e=0,25","m3":5.805,"poly":[[309,589],[352,589],[352,680],[309,680]],"alturaCm":270},{"id":"pa_T04 fachada der.","codigo":"T04 fachada der.","tipo":"PA","desc":"Tipo 04 e=0,20","m3":4.09,"poly":[[845,294],[838,294],[834,298],[834,421],[790,426],[774,422],[770,426],[770,438],[774,444],[842,437],[849,433],[850,298]],"alturaCm":270},{"id":"pa_T05 fachada inf.","codigo":"T05 fachada inf.","tipo":"PA","desc":"Tipo 05 e=0,20","m3":4.09,"poly":[[451,766],[444,762],[429,766],[429,774],[434,780],[428,826],[307,826],[300,830],[300,838],[307,842],[440,841],[445,834]],"alturaCm":270},{"id":"pa_esc","codigo":"T01 escalera nucleo","tipo":"PA","desc":"Tipo 01 e=0,25 (núcleo grande, 1ª etapa)","m3":10.84,"poly":[[440,296],[374,296],[370,298],[370,304],[374,306],[430,307],[430,422],[308,422],[304,426],[306,434],[442,432]],"alturaCm":270},{"id":"e_esc","codigo":"Escalera","tipo":"E","desc":"Tramos de escalera","m3":1.79,"poly":[[376,312],[427,312],[427,375],[376,375]]},{"id":"pa_esct","codigo":"T01 escalera pata","tipo":"PA","desc":"Tipo 01 e=0,25 (pata del medio, 2ª etapa)","m3":1.72,"poly":[[377,374],[378,382],[384,386],[433,386],[440,380],[440,372],[433,368],[384,368]],"alturaCm":270}],"SL":[{"id":"l_s1","codigo":"Sector 1","tipo":"L","desc":"Losa","m3":51.79,"poly":[[101,492],[101,663],[105,667],[129,667],[130,675],[146,675],[148,782],[159,793],[173,797],[271,797],[275,763],[311,763],[313,832],[430,832],[435,829],[439,778],[434,773],[434,615],[456,615],[459,610],[470,494],[467,491]]},{"id":"l_s2","codigo":"Sector 2","tipo":"L","desc":"Losa","m3":70.87,"poly":[[494,91],[326,91],[325,118],[316,119],[316,128],[273,128],[269,95],[161,95],[138,104],[128,117],[127,250],[132,264],[129,320],[104,320],[103,489],[470,489],[473,467],[494,464],[496,456]]},{"id":"l_s3","codigo":"Sector 3","tipo":"L","desc":"Losa","m3":45.28,"poly":[[504,91],[499,98],[499,462],[622,450],[623,425],[781,425],[782,431],[838,424],[838,302],[769,301],[769,265],[804,264],[804,163],[800,148],[777,135],[682,135],[682,122],[674,119],[674,92]]}]};

const plantaUI = { svgListo: false, cargando: false, abierta: false, nivel: null, conBomba: false };

function plantaObraActual() { return byId(state.obras, state.obraId); }
function plantaDisponible() {
  const o = plantaObraActual();
  return !!o && /summit/i.test(o.nombre || "");
}

// Link al Plan de llenado (otra web): solo en la obra Summit; el rol lo filtra el CSS.
function linkPlanLlenadoActualizar() {
  const ok = plantaDisponible();
  document.querySelectorAll(".link-plan-llenado, .btn-importar-plan").forEach((a) => { a.style.display = ok ? "inline-flex" : "none"; });
  document.querySelectorAll(".panel-plan-llenado").forEach((a) => { a.style.display = ok ? "block" : "none"; });
}

function plantaNivelActual() {
  return PLANTA_NIVELES.find((n) => n.nivel === plantaUI.nivel) || PLANTA_NIVELES[0];
}

function plantaNomenclatura(e, niv) {
  const n = niv || plantaNivelActual();
  const tipo = e.tipo === "P" ? "Pilar " : e.tipo === "PA" ? "Pantalla " : "";
  return `N${n.nivel} ${tipo}${e.codigo}`;
}
// Compara sin espacios, guiones ni el sufijo " · P2" de versiones anteriores.
function plantaNorm(t) { return String(t || "").replace(/^\s*N\d{3}\s*(pilar|pantalla)?\s+/i, "").replace(/\s*·\s*P\d+$/, "").replace(/[\s-]/g, "").toLowerCase(); }
function plantaFmt(n) { return String(n).replace(".", ","); }
function plantaFmtCota(n) { return `${n > 0 ? "+" : ""}${plantaFmt(n.toFixed(2))}`; }

// Estado de un elemento para el día y nivel actuales:
// "hoy" (ya está en el plan de este día), "otro" (en el plan de otro día) o "libre".
function plantaEstado(e, niv) {
  const nom = plantaNorm(plantaNomenclatura(e));
  const mismo = state.planDia.filter((r) => plantaNorm(r.nomenclatura) === nom && Math.abs((r.cota ?? 0) - niv.nci) < 0.001);
  const hoy = mismo.find((r) => r.fecha === state.planFecha);
  if (hoy) return { estado: hoy.cargado ? "cargado" : "hoy", fila: hoy };
  const otro = mismo.find((r) => r.fecha !== state.planFecha);
  if (otro) return { estado: "otro", fila: otro };
  return { estado: "libre" };
}

// Una figura puede ser un polígono [[x,y],...] o varios (lista de polígonos).
function plantaPolys(e) { return Array.isArray(e.poly[0][0]) ? e.poly : [e.poly]; }

// Elementos del plano de un nivel (la planta tipo + las variantes de ese nivel).
function plantaTodos(niv) {
  const n = niv || plantaNivelActual();
  const sl = PLANTA_DATA.SL.map((s) => (n.ret && s.codigo === "Sector 2" ? { ...s, m3: PLANTA_S2_RET.m3, poly: PLANTA_S2_RET.poly, desc: "Losa con retranqueo y hueco de escalera nueva" } : s));
  const e = n.escNueva ? PLANTA_DATA.E.concat([PLANTA_ESC_NUEVA]) : PLANTA_DATA.E;
  return sl.concat(e);
}

function plantaTitulo(e, niv, est) {
  const dim = e.desc ? ` (${e.desc})` : "";
  let t = `${e.tipo === "L" ? "Losa" : e.tipo === "P" ? "Pilar" : e.tipo === "E" ? "" : "Pantalla"} ${e.codigo}${dim} — ${plantaFmt(e.m3)} m³`;
  if (est.estado === "hoy") t += " — en el plan de hoy (tocá para sacarlo)";
  else if (est.estado === "cargado") t += " — ya hormigonado hoy, con remitos cargados (tocá para sacarlo del plan)";
  else if (est.estado === "otro") t += ` — ya cargado el ${fmtFechaCorta(est.fila.fecha)}`;
  return t;
}

async function plantaCargarSvg() {
  if (plantaUI.svgListo || plantaUI.cargando) return;
  plantaUI.cargando = true;
  const cont = $("#plantaSvgWrap");
  try {
    const resp = await fetch("planta-tipo.svg");
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    cont.innerHTML = await resp.text();
    const svg = cont.querySelector("svg");
    svg.setAttribute("id", "plantaSvg");
    const NS = "http://www.w3.org/2000/svg";
    // La planta del PDF viene girada: se gira 90° a la izquierda (todo el dibujo
    // y las figuras tocables juntos); los rótulos se des-giran para leerse derechos.
    const rot = document.createElementNS(NS, "g");
    rot.setAttribute("transform", "rotate(-90)");
    while (svg.firstChild) rot.appendChild(svg.firstChild);
    svg.appendChild(rot);
    svg.setAttribute("viewBox", "34 -568 535 520");
    const g = document.createElementNS(NS, "g");
    g.setAttribute("id", "plantaHot");
    g.setAttribute("transform", `scale(${PLANTA_ESCALA})`);
    rot.appendChild(g);
    plantaUI.svgListo = true;
  } catch (err) {
    cont.textContent = "No se pudo cargar el plano de la planta (" + err.message + ").";
  }
  plantaUI.cargando = false;
}

// Agrega "N106 Pilar" al principio de lo ya cargado desde el plano (plan y líneas de remitos).
function plantaPendientesNivel() {
  const sinPref = (t) => !/^\s*N\d{3}\s/i.test(t || "");
  const niv = (c) => PLANTA_NIVELES.find((n) => Math.abs(n.nci - c) < 0.001);
  const palabra = (id) => { const x = state.catalogo.elementos.find((q) => q.id === id); const c = x ? (x.codigo || "").toUpperCase() : ""; return c === "P" ? "Pilar " : c === "PA" ? "Pantalla " : ""; };
  const plan = state.planDia.filter((r) => /Desde el plano/.test(r.observaciones || "") && sinPref(r.nomenclatura) && r.cota != null && niv(r.cota));
  const lin = state.lineas.filter((l) => /Desde el plano/.test(l.observaciones || "") && sinPref(l.nomenclatura) && l.nivelFondo != null && niv(l.nivelFondo));
  return { plan, lin, niv, palabra };
}
async function plantaCorregirNivel() {
  const { plan, lin, niv, palabra } = plantaPendientesNivel();
  if (!plan.length && !lin.length) return;
  if (!confirm(`Se agregará el nivel a ${plan.length} filas del plan y ${lin.length} líneas de remitos cargadas desde el plano. ¿Seguir?`)) return;
  const f = (x, c) => ({ ...x, nomenclatura: `N${niv(c).nivel} ${palabra(x.elementoId)}${x.nomenclatura}` });
  try {
    if (plan.length) await DB.bulkPut("planDia", plan.map((r) => f(r, r.cota)));
    if (lin.length) await DB.bulkPut("remitoLineas", lin.map((l) => f(l, l.nivelFondo)));
  } catch (e) { return; }
  toast("Nivel agregado", "ok");
  if (typeof renderAll === "function") renderAll(); else renderPlanta();
}

function plantaDibujar() {
  const g = $("#plantaHot");
  if (!g) return;
  const NS = "http://www.w3.org/2000/svg";
  const niv = plantaNivelActual();
  g.innerHTML = "";
  let enPlan = 0, m3Plan = 0;
  plantaTodos(niv).forEach((e) => {
    const est = plantaEstado(e, niv);
    if (est.estado === "hoy" || est.estado === "cargado") { enPlan++; m3Plan += est.fila.m3; }
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", plantaPolys(e).map((pl) => "M" + pl.map((q) => q.join(",")).join(" L") + " Z").join(" "));
    p.setAttribute("class", `pl-el pl-${est.estado} pl-t${e.tipo}`);
    p.setAttribute("data-id", e.id);
    p.setAttribute("fill-rule", "evenodd");
    const t = document.createElementNS(NS, "title");
    t.textContent = plantaTitulo(e, niv, est);
    p.appendChild(t);
    p.addEventListener("click", () => plantaClick(e));
    g.appendChild(p);
  });
  // Rótulos (encima de todo, sin capturar el clic)
  plantaTodos().forEach((e) => {
    const pts = [].concat(...plantaPolys(e));
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const tx = document.createElementNS(NS, "text");
    const corto = e.id === "e_escnueva" ? "Esc. nueva" : e.tipo === "E" ? "Escalera" : e.tipo === "PA" ? e.codigo.split(" ")[0] + (e.id === "pa_esc" ? " núcleo" : e.id === "pa_esct" ? " pata" : "") : e.codigo;
    tx.textContent = corto;
    tx.setAttribute("x", e.tipo === "P" ? Math.max(...xs) + 3 : e.id === "pa_esc" ? Math.max(...xs) + 3 : cx);
    tx.setAttribute("y", e.tipo === "P" ? cy : e.tipo === "L" ? cy + 40 : e.id === "pa_esc" ? cy + 30 : cy);
    tx.setAttribute("class", "pl-rot pl-rot" + e.tipo);
    tx.setAttribute("transform", `rotate(90 ${tx.getAttribute("x")} ${tx.getAttribute("y")})`);
    g.appendChild(tx);
  });
  $("#plantaResumen").textContent = enPlan
    ? `Piso ${niv.piso}: ${enPlan} elemento${enPlan === 1 ? "" : "s"} en el plan de este día, ${fmtM3(m3Plan)} m³.`
    : `Piso ${niv.piso}: todavía no hay nada de este piso en el plan de este día.`;
}

// Una fila del plan del día armada desde el plano (mismo formato para el plano y para la importación).
function plantaFilaNueva(e, niv, elem, fecha, orden, bombeado, obs, m3) {
  const vol = m3 != null ? m3 : e.m3;
  let area = null;
  if (e.alturaCm) area = Math.round((vol / (e.alturaCm / 100)) * 10000) / 10000;
  return {
    id: uid("plan"),
    obraId: state.obraId,
    fecha,
    orden,
    cuadrillaId: (planCuadrillaTorre() || {}).id || null,
    elementoId: elem.id,
    nomenclatura: plantaNomenclatura(e, niv),
    cota: niv.nci,
    largoCm: e.diamCm || e.largoCm || null,
    anchoCm: e.diamCm || e.anchoCm || null,
    areaM2: area,
    alturaCm: e.alturaCm || null,
    m3: planR2(vol),
    hormigon: plantaHormigon(e.tipo, niv),
    bombeado: !!bombeado,
    observaciones: obs,
    cargado: false,
  };
}

async function plantaClick(e) {
  if (!puedeAgregar()) return;
  if (!state.planFecha) return toast("Elegí el día", "error");
  const niv = plantaNivelActual();
  const est = plantaEstado(e, niv);
  if (est.estado === "hoy" || est.estado === "cargado") {
    if (est.estado === "cargado" && !confirm(`${plantaNomenclatura(e, niv)} ya tiene remitos cargados. ¿Sacarlo igual del plan de hoy? (los remitos no se borran)`)) return;
    try { await DB.delete("planDia", est.fila.id); } catch (err) { return; }
    state.planDia = state.planDia.filter((r) => r.id !== est.fila.id);
    renderPlanDia();
    return;
  }
  if (est.estado === "otro" &&
      !confirm(`${plantaNomenclatura(e, niv)} ya está cargado en el plan del ${fmtFechaCorta(est.fila.fecha)}. ¿Agregarlo también a este día?`)) return;
  const codigoEl = PLANTA_COD_ELEMENTO[e.tipo];
  const elem = state.catalogo.elementos.find((x) => (x.codigo || "").toUpperCase() === codigoEl);
  if (!elem) return toast(`Falta el elemento "${codigoEl}" en Referencias`, "error");
  const horm = plantaHormigon(e.tipo, niv);
  if (!planHormigonesCatalogo().some((h) => h.codigo === horm)) return toast(`Falta el hormigón ${horm} en Referencias`, "error");
  if (!planCuadrillaTorre()) return toast("Falta una cuadrilla con grupo Torre en Referencias → Cuadrillas", "error");
  const filas = planFilasDelDia();
  const fila = plantaFilaNueva(e, niv, elem, state.planFecha, filas.length ? Math.max(...filas.map((f) => f.orden)) + 1 : 1, plantaUI.conBomba, "Desde el plano");
  try { await DB.put("planDia", fila); } catch (err) { return; }
  state.planDia.push(fila);
  renderPlanDia();
}

function plantaCargarNiveles() {
  const sel = $("#plantaNivel");
  if (!sel) return;
  if (sel.options.length !== PLANTA_NIVELES.length) {
    sel.innerHTML = "";
    PLANTA_NIVELES.forEach((n) => sel.appendChild(el("option", { value: String(n.nivel) }, `Piso ${n.piso} — Nivel ${n.nivel} (NCI ${plantaFmtCota(n.nci)})`)));
  }
  if (plantaUI.nivel === null) {
    let guardado = null;
    try { guardado = parseInt(localStorage.getItem("plantaNivel"), 10); } catch (e) { /* sin storage */ }
    plantaUI.nivel = PLANTA_NIVELES.some((n) => n.nivel === guardado) ? guardado : PLANTA_NIVELES[0].nivel;
  }
  sel.value = String(plantaUI.nivel);
}

// Se llama cada vez que se redibuja el Plan del día.
function renderPlanta() {
  const btn = $("#btnPlantaAbrir");
  if (!btn) return;
  const ok = plantaDisponible();
  btn.style.display = ok ? "" : "none";
  const panel = $("#plantaPanel");
  if (!ok) { panel.style.display = "none"; return; }
  panel.style.display = plantaUI.abierta ? "" : "none";
  btn.textContent = plantaUI.abierta ? "Ocultar plano" : "Plano de la planta";
  if (!plantaUI.abierta) return;
  plantaCargarNiveles();
  const pend = plantaPendientesNivel();
  const b = $("#btnPlantaNivel");
  if (b) { const n = pend.plan.length + pend.lin.length; b.style.display = n && esAdmin() ? "" : "none"; }
  plantaCargarSvg().then(plantaDibujar);
}

function bindPlantaHandlers() {
  const btn = $("#btnPlantaAbrir");
  if (!btn) return;
  btn.addEventListener("click", () => { plantaUI.abierta = !plantaUI.abierta; renderPlanta(); });
  $("#plantaNivel").addEventListener("change", (ev) => {
    plantaUI.nivel = parseInt(ev.target.value, 10);
    try { localStorage.setItem("plantaNivel", String(plantaUI.nivel)); } catch (e) { /* sin storage */ }
    plantaDibujar();
  });
  const bn = $("#btnPlantaNivel"); if (bn) bn.addEventListener("click", plantaCorregirNivel);
  $("#plantaBomba").addEventListener("change", (ev) => { plantaUI.conBomba = ev.target.checked; });
}


// ---------------------------------------------------------------
//  Importar el día desde "Plan de llenado" (joelgra08.github.io/plan-summit)
//  Llega en la URL: ?importarPlan=<base64url de {v, fecha, items:[{c, n, b, m?, t?, nom?}]}>
//  - c: código del elemento en el plano (o nombre libre si t viene), n: nivel, b: con bomba.
//  - Nada se duplica: lo que ya está en el plan de ese día se saltea.
//  - Si algo choca (ya se llenó, o está en el plan de otro día, o falta el nivel) no deja seguir.
// ---------------------------------------------------------------
let plantaImport = null;
function plantaLeerImport() {
  const q = new URLSearchParams(location.search);
  const raw = q.get("importarPlan");
  if (!raw) return null;
  q.delete("importarPlan");
  const limpia = location.pathname + (q.toString() ? "?" + q.toString() : "") + location.hash;
  try { history.replaceState(null, "", limpia); } catch (e) { /* sin history */ }
  try {
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const txt = decodeURIComponent(escape(atob(b64 + "===".slice((b64.length + 3) % 4))));
    const d = JSON.parse(txt);
    if (!d || !d.fecha || !Array.isArray(d.items)) throw new Error("formato");
    return d;
  } catch (e) {
    return { error: "No se pudo leer lo que mandó el Plan de llenado." };
  }
}

// ---- Importar desde plan diario (v3.3.0) ----
// El Plan de llenado (otra web, mismo dueño) se abre oculto con ?datos=1 y manda por postMessage
// los llenados de cada día, en el mismo idioma que el link "Pasar a Control de Hormigón".
function planDiarioLeer() {
  return new Promise((resolve, reject) => {
    const url = (window.PLAN_LLENADO_URL || "https://joelgra08.github.io/plan-summit/") + "?datos=1";
    const origen = new URL(url, location.href).origin;
    const fr = document.createElement("iframe");
    fr.setAttribute("aria-hidden", "true");
    fr.tabIndex = -1;
    fr.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;border:0;visibility:hidden";
    let t = null;
    const limpiar = () => { window.removeEventListener("message", onMsg); clearTimeout(t); fr.remove(); };
    const onMsg = (ev) => {
      if (ev.source !== fr.contentWindow || ev.origin !== origen) return;
      const d = ev.data;
      if (!d || d.tipo !== "plan-dias" || !Array.isArray(d.dias)) return;
      limpiar();
      resolve(d.dias);
    };
    t = setTimeout(() => { limpiar(); reject(new Error("tiempo")); }, 25000);
    window.addEventListener("message", onMsg);
    fr.src = url;
    document.body.appendChild(fr);
  });
}

async function planImportarDesdePlanDiario() {
  if (!puedeAgregar()) return toast("Tu usuario no puede cargar el plan del día.", "error");
  if (!plantaDisponible()) return toast("El Plan de llenado es solo de la obra Summit.", "error");
  const fecha = state.planFecha;
  const btn = $("#btnPlanImportarPlan");
  const txt = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Leyendo el plan…";
  let dias;
  try { dias = await planDiarioLeer(); }
  catch (e) { toast("No pude leer el Plan de llenado. Revisá la conexión y probá de nuevo.", "error"); return; }
  finally { btn.disabled = false; btn.textContent = txt; }
  const dia = dias.find((x) => x.fecha === fecha);
  if (!dia || !dia.items || !dia.items.length) return toast(`El Plan de llenado no tiene llenados para el ${fmtFechaCorta(fecha)}.`, "error");
  plantaImport = plantaRevisarImport({ fecha, items: dia.items });
  plantaMostrarImport();
}

async function plantaImportarDesdeURL() {
  const d = plantaLeerImport();
  if (!d) return;
  if (d.error) return toast(d.error, "error");
  if (!puedeAgregar()) return toast("Tu usuario no puede cargar el plan del día.", "error");
  if (!plantaDisponible()) {
    const summit = state.obras.find((o) => /summit/i.test(o.nombre || ""));
    if (!summit) return toast("No encuentro la obra Summit.", "error");
    await setObraActiva(summit.id);
  }
  plantaImport = plantaRevisarImport(d);
  plantaMostrarImport();
}

const fmtM = (n) => String(planR2(n || 0)).replace(".", ",");

function plantaRevisarImport(d) {
  const errores = [], nuevas = [], saltear = [], actualizar = [], sacar = [], avisos = [];
  const vistos = new Set();
  const claves = new Set();
  const delDiaImp = state.planDia.filter((r) => r.fecha === d.fecha && r.observaciones === "Desde el plan de llenado");
  const misma = (nom, cota) => (r, campo) => plantaNorm(r.nomenclatura) === nom && Math.abs((r[campo] ?? -9999) - cota) < 0.001;
  const elemCat = (cod) => state.catalogo.elementos.find((x) => (x.codigo || "").toUpperCase() === cod);
  if (!planCuadrillaTorre()) errores.push("Falta una cuadrilla con grupo Torre en Referencias → Cuadrillas.");
  for (const it of d.items) {
    const niv = PLANTA_NIVELES.find((n) => n.nivel === it.n);
    const base = it.t ? { tipo: it.t, codigo: it.nom || it.c, m3: it.m || 0 } : plantaTodos(niv).find((x) => x.codigo === it.c);
    const nombre = `N${it.n} ${it.nom || it.c}`;
    if (!base) { errores.push(`${nombre}: no está en el plano de la app.`); continue; }
    if (!niv) { errores.push(`${nombre}: falta el nivel N${it.n} en el plano de la app. Cargalo primero.`); continue; }
    const nom = plantaNomenclatura(base, niv), norm = plantaNorm(nom);
    const clave = norm + "@" + niv.nci;
    claves.add(clave);
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    const elem = elemCat(PLANTA_COD_ELEMENTO[base.tipo]);
    if (!elem) { errores.push(`${nom}: falta el elemento "${PLANTA_COD_ELEMENTO[base.tipo]}" en Referencias.`); continue; }
    const horm = plantaHormigon(base.tipo, niv);
    if (!planHormigonesCatalogo().some((h) => h.codigo === horm)) { errores.push(`${nom}: falta el hormigón ${horm} en Referencias.`); continue; }
    const eq = misma(norm, niv.nci);
    const filas = state.planDia.filter((r) => eq(r, "cota"));
    const hoyF = filas.find((r) => r.fecha === d.fecha);
    if (hoyF) {
      // Ya está en el plan de ese día: solo se actualiza si vino del plan diario y no tiene remitos repartidos.
      if (hoyF.observaciones === "Desde el plan de llenado" && !hoyF.cargado) {
        const nv = plantaFilaNueva(base, niv, elem, d.fecha, hoyF.orden, !!it.b, hoyF.observaciones, it.m != null ? it.m : null);
        const cambios = [];
        if (Math.abs((hoyF.m3 || 0) - nv.m3) > 0.004) cambios.push(`${fmtM(hoyF.m3)} → ${fmtM(nv.m3)} m³`);
        if (!!hoyF.bombeado !== !!it.b) cambios.push(`${hoyF.bombeado ? "Bomba" : "Grúa"} → ${it.b ? "Bomba" : "Grúa"}`);
        if (cambios.length) actualizar.push({ fila: { ...hoyF, m3: nv.m3, areaM2: nv.areaM2, bombeado: !!it.b }, nom, cambios: cambios.join(", ") });
        else saltear.push(nom);
      } else saltear.push(nom);
      continue;
    }
    const lin = state.lineas.find((l) => eq(l, "nivelFondo"));
    if (lin) {
      const rem = byId(state.remitos, lin.remitoId);
      errores.push(`${nom}: ya se llenó${rem ? " el " + fmtFechaCorta(rem.fecha) : ""} (tiene remitos cargados).`);
      continue;
    }
    const otra = filas.find((r) => r.fecha !== d.fecha);
    if (otra) {
      errores.push(otra.cargado ? `${nom}: ya se llenó el ${fmtFechaCorta(otra.fecha)}.` :
        `${nom}: ya está en el plan del ${fmtFechaCorta(otra.fecha)}. Sacalo de ese día antes de pasarlo al ${fmtFechaCorta(d.fecha)}.`);
      continue;
    }
    nuevas.push({ base, niv, elem, nom, bombeado: !!it.b, m3: it.m != null ? it.m : null });
  }
  // Lo que estaba importado del plan diario y ya no está en él (solo Torre importada; Basamento y lo manual no se tocan).
  for (const r of delDiaImp) {
    const clave = plantaNorm(r.nomenclatura) + "@" + r.cota;
    if (claves.has(clave)) continue;
    if (r.cargado) avisos.push(`${r.nomenclatura}: el plan diario ya no lo tiene, pero tiene remitos repartidos; no se toca.`);
    else sacar.push({ fila: r, nom: r.nomenclatura });
  }
  return { fecha: d.fecha, errores, nuevas, saltear, actualizar, sacar, avisos };
}

function plantaMostrarImport() {
  const imp = plantaImport;
  if (!imp) return;
  const lista = $("#impPlanLista");
  lista.innerHTML = "";
  const fmt = (n) => String(planR2(n)).replace(".", ",");
  if (imp.errores.length) {
    $("#impPlanResumen").textContent = `Hay ${imp.errores.length} problema${imp.errores.length === 1 ? "" : "s"} con el plan del ${fmtFechaCorta(imp.fecha)}. Corregilo${imp.errores.length === 1 ? "" : "s"} y volvé a pasarlo desde el Plan de llenado. No se cargó nada.`;
    lista.appendChild(el("ul", { class: "imp-errores" }, imp.errores.map((x) => el("li", {}, x))));
    $("#btnImpConfirmar").style.display = "none";
  } else {
    const m3 = imp.nuevas.reduce((s, x) => s + (x.m3 != null ? x.m3 : x.base.m3), 0);
    const partes = [];
    if (imp.nuevas.length) partes.push(`se agregan ${imp.nuevas.length} (${fmt(m3)} m³)`);
    if (imp.sacar.length) partes.push(`se sacan ${imp.sacar.length}`);
    if (imp.actualizar.length) partes.push(`se actualizan ${imp.actualizar.length}`);
    const hayCambios = partes.length > 0;
    $("#impPlanResumen").textContent = hayCambios
      ? `Plan del ${fmtFechaCorta(imp.fecha)}: ${partes.join(", ")}. Basamento, lo cargado a mano o desde Excel y lo que ya tiene remitos no se tocan.`
      : `El plan del ${fmtFechaCorta(imp.fecha)} ya está igual que el plan diario. No hay nada para cambiar.`;
    if (imp.nuevas.length) lista.appendChild(el("table", { class: "plan-resumen" }, [
      el("tr", {}, ["Se agregan", "m³", "Hormigón", "Colocación"].map((h) => el("th", {}, h))),
      ...imp.nuevas.map((x) => el("tr", {}, [el("td", {}, x.nom), el("td", {}, fmt(x.m3 != null ? x.m3 : x.base.m3)), el("td", {}, plantaHormigon(x.base.tipo, x.niv)), el("td", {}, x.bombeado ? "Bomba" : "Grúa")])),
    ]));
    if (imp.actualizar.length) lista.appendChild(el("table", { class: "plan-resumen" }, [
      el("tr", {}, ["Se actualizan", "Cambio"].map((h) => el("th", {}, h))),
      ...imp.actualizar.map((x) => el("tr", {}, [el("td", {}, x.nom), el("td", {}, x.cambios)])),
    ]));
    if (imp.sacar.length) lista.appendChild(el("table", { class: "plan-resumen" }, [
      el("tr", {}, [el("th", {}, "Se sacan (ya no están en el plan diario)")]),
      ...imp.sacar.map((x) => el("tr", {}, [el("td", {}, x.nom)])),
    ]));
    if (imp.avisos.length) lista.appendChild(el("p", { class: "hint" }, imp.avisos.join(" ")));
    $("#btnImpConfirmar").textContent = "Aplicar cambios";
    $("#btnImpConfirmar").style.display = hayCambios ? "" : "none";
  }
  openModal("#modalImportarPlan");
}

async function plantaConfirmarImport() {
  const imp = plantaImport;
  if (!imp || imp.errores.length || !(imp.nuevas.length || imp.sacar.length || imp.actualizar.length)) return closeModal("#modalImportarPlan");
  const btn = $("#btnImpConfirmar");
  btn.disabled = true;
  try {
    const delDia = state.planDia.filter((r) => r.fecha === imp.fecha);
    let orden = delDia.length ? Math.max(...delDia.map((f) => f.orden)) : 0;
    const filas = imp.nuevas.map((x) => plantaFilaNueva(x.base, x.niv, x.elem, imp.fecha, ++orden, x.bombeado, "Desde el plan de llenado", x.m3));
    if (filas.length) await DB.bulkPut("planDia", filas);
    if (imp.actualizar.length) await DB.bulkPut("planDia", imp.actualizar.map((x) => x.fila));
    for (const x of imp.sacar) await DB.delete("planDia", x.fila.id);
    const idsSacar = new Set(imp.sacar.map((x) => x.fila.id));
    const act = new Map(imp.actualizar.map((x) => [x.fila.id, x.fila]));
    state.planDia = state.planDia.filter((r) => !idsSacar.has(r.id)).map((r) => act.get(r.id) || r);
    state.planDia.push(...filas);
    state.planFecha = imp.fecha;
    closeModal("#modalImportarPlan");
    showTab("plan");
    renderPlanDia();
    toast(`Plan del ${fmtFechaCorta(imp.fecha)} al día: +${filas.length}, −${imp.sacar.length}, ~${imp.actualizar.length}.`, "ok");
  } catch (err) {
    toast("No se pudo cargar al plan. Probá de nuevo.", "error");
  } finally {
    btn.disabled = false;
    plantaImport = null;
  }
}

/* ===========================================================
   Planta pintada para la tarjeta diaria (PDF)
   Dibuja la planta tipo de un nivel con los elementos hormigonados
   ese día pintados de verde (como se marca a mano con resaltador).
   Devuelve un PNG (data URL) o null si el plano no está disponible.
   =========================================================== */
function plantaRotulo(e) {
  return e.id === "e_escnueva" ? "Esc. nueva" : e.tipo === "E" ? "Escalera" : e.tipo === "PA" ? e.codigo.split(" ")[0] + (e.id === "pa_esc" ? " núcleo" : e.id === "pa_esct" ? " pata" : "") : e.codigo;
}

// Agrupa las líneas del día por nivel y marca qué elementos del plano se llenaron.
// Devuelve [{ niv, items: [{ e, m3 }] }] solo con los niveles de la torre que tienen elementos en el plano.
function plantaElementosDelDia(lineas) {
  const porNivel = new Map();
  lineas.forEach((l) => {
    const m = /^\s*N(\d{3})\b/i.exec(l.nomenclatura || "");
    if (!m) return;
    const niv = PLANTA_NIVELES.find((n) => n.nivel === parseInt(m[1], 10));
    if (!niv) return;
    const nom = plantaNorm(l.nomenclatura);
    const e = plantaTodos(niv).find((x) => plantaNorm(plantaNomenclatura(x, niv)) === nom);
    if (!e) return;
    if (!porNivel.has(niv.nivel)) porNivel.set(niv.nivel, { niv, items: new Map() });
    const it = porNivel.get(niv.nivel).items;
    it.set(e.id, { e, m3: (it.get(e.id)?.m3 || 0) + (l.volumen || 0) });
  });
  return [...porNivel.values()]
    .sort((a, b) => a.niv.nivel - b.niv.nivel)
    .map((x) => ({ niv: x.niv, items: [...x.items.values()] }));
}

async function plantaImagenPintada(niv, items) {
  const resp = await fetch("planta-tipo.svg");
  if (!resp.ok) throw new Error("HTTP " + resp.status);
  const doc = new DOMParser().parseFromString(await resp.text(), "image/svg+xml");
  const svg = doc.documentElement;
  const NS = "http://www.w3.org/2000/svg";
  const W = 1700, H = Math.round(W * 520 / 535);
  const rot = doc.createElementNS(NS, "g");
  rot.setAttribute("transform", "rotate(-90)");
  while (svg.firstChild) rot.appendChild(svg.firstChild);
  svg.appendChild(rot);
  svg.setAttribute("viewBox", "34 -568 535 520");
  svg.setAttribute("width", W);
  svg.setAttribute("height", H);
  const bg = doc.createElementNS(NS, "rect");
  bg.setAttribute("x", 34); bg.setAttribute("y", -568); bg.setAttribute("width", 535); bg.setAttribute("height", 520);
  bg.setAttribute("fill", "#ffffff");
  svg.insertBefore(bg, svg.firstChild);
  const g = doc.createElementNS(NS, "g");
  g.setAttribute("transform", `scale(${PLANTA_ESCALA})`);
  rot.appendChild(g);
  const llenos = new Set(items.map((x) => x.e.id));
  const todos = plantaTodos(niv);
  const path = (e, fill, stroke, sw) => {
    const p = doc.createElementNS(NS, "path");
    p.setAttribute("d", plantaPolys(e).map((pl) => "M" + pl.map((q) => q.join(",")).join(" L") + " Z").join(" "));
    p.setAttribute("fill-rule", "evenodd");
    p.setAttribute("fill", fill);
    p.setAttribute("stroke", stroke);
    p.setAttribute("stroke-width", sw);
    g.appendChild(p);
  };
  // Primero lo que no se llenó (contorno rojo fino, como la planta para llenados) y arriba lo pintado.
  todos.filter((e) => !llenos.has(e.id)).forEach((e) => path(e, "none", "#d33a3a", 1));
  todos.filter((e) => llenos.has(e.id)).forEach((e) => path(e, e.tipo === "L" ? "rgba(124,230,40,0.45)" : "rgba(124,230,40,0.85)", "#2b2b2b", 1.5));
  todos.forEach((e) => {
    const pts = [].concat(...plantaPolys(e));
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const x = e.tipo === "P" || e.id === "pa_esc" ? Math.max(...xs) + 3 : cx;
    const y = e.tipo === "P" ? cy : e.tipo === "L" ? cy + 40 : e.id === "pa_esc" ? cy + 30 : cy;
    const t = doc.createElementNS(NS, "text");
    t.textContent = plantaRotulo(e);
    t.setAttribute("x", x); t.setAttribute("y", y);
    t.setAttribute("transform", `rotate(90 ${x} ${y})`);
    t.setAttribute("font-family", "Arial, Helvetica, sans-serif");
    t.setAttribute("font-size", e.tipo === "L" ? 13 : 9);
    t.setAttribute("font-weight", llenos.has(e.id) ? "700" : "400");
    t.setAttribute("fill", llenos.has(e.id) ? "#111" : "#777");
    t.setAttribute("text-anchor", e.tipo === "P" || e.id === "pa_esc" ? "start" : "middle");
    t.setAttribute("dominant-baseline", "middle");
    g.appendChild(t);
  });
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = () => ko(new Error("no se pudo dibujar la planta")); img.src = url; });
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(img, 0, 0, W, H);
    return { url: c.toDataURL("image/jpeg", 0.88), w: W, h: H };
  } finally { URL.revokeObjectURL(url); }
}
