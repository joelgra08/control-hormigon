/* ===========================================================
   armaduras.js — Remitos de Armaduras Argentinas (cortado y doblado + mallas)
   Solo registro de lo recibido: un remito por fila, con sus líneas y el
   remito escaneado adjunto. No lleva pedidos ni facturas.
   Tabla: armaduras_remitos (líneas y archivos van como JSON dentro de la fila).
   =========================================================== */

const armUI = { lineas: [], archivos: [], editandoId: null, editandoLineaId: null, filtro: { desde: "", hasta: "", item: "", nivel: "" } };

async function cargarArmaduras(obraId) {
  const { data, error } = await supabaseClient.from("armaduras_remitos").select("*").eq("obra_id", obraId).order("fecha", { ascending: true }).range(0, 4999);
  if (error) { console.warn("[Armaduras] No se pudo leer la tabla:", error); state.armadurasDisponible = false; state.armaduras = []; return; }
  state.armadurasDisponible = true;
  state.armaduras = (data || []).map(rowFromDb).map((r) => ({
    ...r,
    totalKg: r.totalKg == null ? null : Number(r.totalKg),
    lineas: Array.isArray(r.lineas) ? r.lineas : [],
    archivos: Array.isArray(r.archivos) ? r.archivos : [],
  }));
}

const armKg = (n) => Number(n || 0).toLocaleString("es-UY", { maximumFractionDigits: 0 });
const armSuma = (r) => (r.lineas || []).reduce((a, l) => a + Number(l.kg || 0), 0);
const armTotal = (r) => (r.totalKg == null ? armSuma(r) : Number(r.totalKg));

function armResetForm() {
  armUI.lineas = []; armUI.archivos = []; armUI.editandoId = null; armUI.editandoLineaId = null;
  const f = $("#formArmaduras");
  if (!f) return;
  f.reset();
  $("#arm_fecha").value = todayISO();
  $("#formArmadurasTitulo").textContent = "Nuevo remito de Armaduras Argentinas";
  $("#btnGuardarArm").textContent = "Guardar remito";
  $("#btnCancelarArm").style.display = "none";
  armResetLineaForm();
  renderArmArchivos();
  renderArmLineasForm();
}

function armResetLineaForm() {
  armUI.editandoLineaId = null;
  ["armL_pedido", "armL_nivel", "armL_detalle", "armL_kg", "armL_obs"].forEach((id) => { const e = $("#" + id); if (e) e.value = ""; });
  $("#armL_item").value = "CyD";
  $("#btnAgregarArmLinea").textContent = "+ Agregar línea";
  $("#btnCancelarArmLinea").style.display = "none";
  $("#armLineaTitulo").textContent = "Agregar línea";
}

function renderArmArchivos() {
  const c = $("#armArchivoActual");
  if (!c) return;
  c.innerHTML = "";
  if (armUI.archivos.length === 0) { c.textContent = "Sin remito adjunto todavía."; return; }
  armUI.archivos.forEach((a, i) => {
    const ver = el("button", { type: "button", class: "ghost", style: "margin:2px" }, "Ver");
    ver.addEventListener("click", () => abrirFactura(a.path));
    const quitar = el("button", { type: "button", class: "ghost danger", style: "margin:2px", title: "Quitar" }, "✕");
    quitar.addEventListener("click", () => { armUI.archivos.splice(i, 1); renderArmArchivos(); });
    c.appendChild(el("div", {}, [document.createTextNode(a.nombre + " "), ver, quitar]));
  });
}

function renderArmLineasForm() {
  const tbody = $("#tablaArmLineasForm tbody");
  if (!tbody) return;
  tbody.innerHTML = "";
  const vacio = armUI.lineas.length === 0;
  $("#armLineasEmpty").style.display = vacio ? "block" : "none";
  $("#armLineasWrap").style.display = vacio ? "none" : "block";
  armUI.lineas.forEach((l) => {
    const tr = el("tr");
    [l.item, l.pedido || "-", l.nivel || "-", l.detalle, armKg(l.kg), l.obs || "-"].forEach((t) => tr.appendChild(el("td", {}, String(t))));
    const td = el("td");
    const ed = el("button", { type: "button", class: "ghost", title: "Editar" }, "✎");
    ed.addEventListener("click", () => {
      armUI.editandoLineaId = l.id;
      $("#armL_item").value = l.item; $("#armL_pedido").value = l.pedido || ""; $("#armL_nivel").value = l.nivel || "";
      $("#armL_detalle").value = l.detalle || ""; $("#armL_kg").value = l.kg; $("#armL_obs").value = l.obs || "";
      $("#btnAgregarArmLinea").textContent = "Actualizar línea";
      $("#btnCancelarArmLinea").style.display = "";
      $("#armLineaTitulo").textContent = "Editar línea";
    });
    const del = el("button", { type: "button", class: "ghost danger", title: "Quitar" }, "✕");
    del.addEventListener("click", () => { armUI.lineas = armUI.lineas.filter((x) => x.id !== l.id); renderArmLineasForm(); });
    td.appendChild(ed); td.appendChild(del);
    tr.appendChild(td);
    tbody.appendChild(tr);
  });
}

function onAgregarArmLinea() {
  const kg = Number($("#armL_kg").value);
  const detalle = $("#armL_detalle").value.trim();
  if (!detalle) return toast("Falta el detalle de la línea", "error");
  if (!(kg > 0)) return toast("Falta el peso (kg) de la línea", "error");
  const l = {
    id: armUI.editandoLineaId || uid("arl"),
    item: $("#armL_item").value, pedido: $("#armL_pedido").value.trim(), nivel: $("#armL_nivel").value.trim(),
    detalle, kg, obs: $("#armL_obs").value.trim(),
  };
  const i = armUI.lineas.findIndex((x) => x.id === l.id);
  if (i >= 0) armUI.lineas[i] = l; else armUI.lineas.push(l);
  armResetLineaForm();
  renderArmLineasForm();
}

async function onSubmitArmaduras(e) {
  e.preventDefault();
  if (!state.armadurasDisponible) return toast("Falta correr el script de Supabase (27_armaduras_remitos.sql).", "error");
  const fecha = $("#arm_fecha").value, nro = $("#arm_nro").value.trim();
  if (!fecha) return toast("Falta la fecha", "error");
  if (!nro) return toast("Falta el número de remito", "error");
  if (armUI.lineas.length === 0) return toast("Agregá al menos una línea al remito", "error");
  const duplicado = state.armaduras.find((r) => String(r.nro) === nro && r.id !== armUI.editandoId);
  if (duplicado && !confirm(`Ya hay un remito N° ${nro} cargado (${fmtFechaCorta(duplicado.fecha)}). ¿Guardar igual?`)) return;

  const id = armUI.editandoId || uid("arm");
  const totalTxt = $("#arm_totalKg").value.trim();
  const archivos = [...armUI.archivos];
  const errores = [];
  const input = $("#arm_archivo");
  if (input.files && input.files.length > 0) {
    for (const file of input.files) {
      const path = `${state.obraId}/${id}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${file.name}`;
      const { error } = await supabaseClient.storage.from("facturas").upload(path, file, { upsert: true });
      if (error) errores.push(`${file.name} (${error.message})`);
      else archivos.push({ path, nombre: file.name, tipo: file.type || "" });
    }
  }
  const fila = {
    id, obraId: state.obraId, fecha, nro,
    totalKg: totalTxt === "" ? null : Number(totalTxt),
    observaciones: $("#arm_observaciones").value.trim(),
    lineas: armUI.lineas, archivos,
  };
  try { await DB.put("armadurasRemitos", fila); } catch (err) { return; }
  const eraNuevo = !armUI.editandoId;
  await loadObraData(state.obraId);
  armResetForm();
  renderArmaduras();
  if (errores.length) toast(`Remito guardado, pero no se pudo subir: ${errores.join(" · ")}`, "error");
  else toast(eraNuevo ? "Remito registrado" : "Remito actualizado", "ok");
}

function editarArmaduras(id) {
  const r = byId(state.armaduras, id);
  if (!r) return;
  armUI.editandoId = id;
  armUI.lineas = (r.lineas || []).map((l) => ({ ...l }));
  armUI.archivos = (r.archivos || []).map((a) => ({ ...a }));
  $("#arm_fecha").value = r.fecha; $("#arm_nro").value = r.nro || "";
  $("#arm_totalKg").value = r.totalKg == null ? "" : r.totalKg;
  $("#arm_observaciones").value = r.observaciones || "";
  $("#arm_archivo").value = "";
  $("#formArmadurasTitulo").textContent = `Editar remito N° ${r.nro}`;
  $("#btnGuardarArm").textContent = "Actualizar remito";
  $("#btnCancelarArm").style.display = "";
  armResetLineaForm();
  renderArmArchivos();
  renderArmLineasForm();
  $("#formArmaduras").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function borrarArmaduras(id) {
  const r = byId(state.armaduras, id);
  if (!r || !confirm(`¿Borrar el remito N° ${r.nro} (con sus líneas y el archivo adjunto)?`)) return;
  const paths = (r.archivos || []).map((a) => a.path);
  try { await DB.delete("armadurasRemitos", id); } catch (e) { return; }
  if (paths.length) await supabaseClient.storage.from("facturas").remove(paths);
  state.armaduras = state.armaduras.filter((x) => x.id !== id);
  cacheGuardar(snapshotCache());
  renderArmaduras();
  toast("Remito borrado", "ok");
}

function armFiltrados() {
  const f = armUI.filtro;
  const nivel = f.nivel.toLowerCase();
  return state.armaduras.map((r) => {
    const lineas = (r.lineas || []).filter((l) => (!f.item || l.item === f.item) && (!nivel || (l.nivel || "").toLowerCase().includes(nivel)));
    return { r, lineas };
  }).filter(({ r, lineas }) => {
    if (f.desde && r.fecha < f.desde) return false;
    if (f.hasta && r.fecha > f.hasta) return false;
    if ((f.item || nivel) && lineas.length === 0) return false;
    return true;
  }).sort((a, b) => (a.r.fecha < b.r.fecha ? 1 : a.r.fecha > b.r.fecha ? -1 : String(b.r.nro).localeCompare(String(a.r.nro))));
}

function renderArmaduras() {
  const tbody = $("#tablaArm tbody");
  if (!tbody) return;
  $("#armNoDisponible").style.display = state.armadurasDisponible === false ? "block" : "none";
  tbody.innerHTML = "";
  const rows = armFiltrados();
  const hay = rows.length > 0;
  $("#armEmpty").style.display = hay || state.armadurasDisponible === false ? "none" : "block";
  $("#tablaArmWrap").style.display = hay ? "block" : "none";

  // Resumen de kg recibidos (de lo que está a la vista)
  let cyd = 0, malla = 0;
  rows.forEach(({ lineas }) => lineas.forEach((l) => { if (l.item === "Malla") malla += Number(l.kg); else cyd += Number(l.kg); }));
  $("#armResumen").innerHTML = hay
    ? `<strong>${rows.length}</strong> remito(s) · CyD: <strong>${armKg(cyd)} kg</strong> · Mallas: <strong>${armKg(malla)} kg</strong> · Total: <strong>${armKg(cyd + malla)} kg</strong>`
    : "";

  rows.forEach(({ r, lineas }) => {
    const tr = el("tr", { class: "hierro-fila" });
    tr.appendChild(el("td", {}, fmtFechaCorta(r.fecha)));
    tr.appendChild(el("td", {}, String(r.nro || "-")));
    const tdL = el("td", { style: "white-space:normal" });
    const cab = el("div", { class: "hierro-cab" });
    const flecha = el("span", { class: "hierro-flecha" }, "▸");
    cab.appendChild(flecha);
    cab.appendChild(document.createTextNode(` ${lineas.length} ${lineas.length === 1 ? "línea" : "líneas"} — tocá para ver el detalle`));
    const lista = el("ul", { class: "hierro-lista", style: "display:none" },
      lineas.map((l) => el("li", {}, [
        el("span", { class: "hierro-it" }, `${l.item}${l.pedido ? " · " + l.pedido : ""}${l.nivel ? " · " + l.nivel : ""} — ${l.detalle}`),
        el("strong", {}, ` ${armKg(l.kg)} kg`),
        ...(l.obs ? [el("span", { class: "hierro-obs" }, l.obs)] : []),
      ])));
    if (r.observaciones) lista.appendChild(el("li", { class: "hierro-obs-pedido" }, [el("strong", {}, "Observaciones: "), document.createTextNode(r.observaciones)]));
    tdL.appendChild(cab); tdL.appendChild(lista);
    tr.addEventListener("click", (ev) => {
      if (ev.target.closest("button, a")) return;
      const abierto = lista.style.display !== "none";
      lista.style.display = abierto ? "none" : "";
      flecha.textContent = abierto ? "▸" : "▾";
    });
    tr.appendChild(tdL);
    const tdKg = el("td", {}, armKg(armTotal(r)));
    if (r.totalKg != null && Math.round(r.totalKg) !== Math.round(armSuma(r))) {
      tdKg.appendChild(el("div", { class: "hint", title: "El total del remito no coincide con la suma de sus líneas" }, `⚠ líneas suman ${armKg(armSuma(r))}`));
    }
    tr.appendChild(tdKg);
    const tdA = el("td");
    const archivos = r.archivos || [];
    if (archivos.length) archivos.forEach((a, i) => {
      const b = el("button", { class: "ghost", title: a.nombre, style: "margin:2px" }, archivos.length > 1 ? `Remito ${i + 1}` : "Ver remito");
      b.addEventListener("click", () => abrirFactura(a.path));
      tdA.appendChild(b);
    }); else tdA.appendChild(document.createTextNode("-"));
    tr.appendChild(tdA);
    const tdAcc = el("td");
    if (esAdmin()) {
      const ed = el("button", { class: "ghost", title: "Editar" }, "✎");
      ed.addEventListener("click", () => editarArmaduras(r.id));
      const del = el("button", { class: "ghost danger", title: "Borrar" }, "✕");
      del.addEventListener("click", () => borrarArmaduras(r.id));
      tdAcc.appendChild(ed); tdAcc.appendChild(del);
    } else tdAcc.appendChild(document.createTextNode("-"));
    tr.appendChild(tdAcc);
    tbody.appendChild(tr);
  });
}

function bindArmadurasHandlers() {
  if (!$("#formArmaduras")) return;
  $("#formArmaduras").addEventListener("submit", onSubmitArmaduras);
  $("#btnCancelarArm").addEventListener("click", armResetForm);
  $("#btnAgregarArmLinea").addEventListener("click", onAgregarArmLinea);
  $("#btnCancelarArmLinea").addEventListener("click", armResetLineaForm);
  const f = armUI.filtro;
  [["armDesde", "desde"], ["armHasta", "hasta"], ["armFiltroItem", "item"], ["armFiltroNivel", "nivel"]].forEach(([id, k]) => {
    $("#" + id).addEventListener("input", (e) => { f[k] = e.target.value; renderArmaduras(); });
  });
  $("#btnLimpiarArm").addEventListener("click", () => {
    f.desde = f.hasta = f.item = f.nivel = "";
    ["armDesde", "armHasta", "armFiltroItem", "armFiltroNivel"].forEach((id) => { $("#" + id).value = ""; });
    renderArmaduras();
  });
}
