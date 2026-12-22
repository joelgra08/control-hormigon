/* ===========================================================
   auth.js — Login, sesión y permisos por rol.
   La seguridad REAL vive en el servidor (Row Level Security):
   esto solo decide qué botones mostrar para que la experiencia
   sea prolija. Si algo igual se intenta sin permiso, el servidor
   lo rechaza y aparece un aviso de error.
   =========================================================== */

const ROLES_INFO = {
  administrador: "Administrador",
  controller: "Controller",
  asistente: "Asistente",
  probetas: "Probetas",
  proyecto_ejecutivo: "Proyecto Ejecutivo",
  proveedor_hormigon: "Proveedor de hormigón",
};

function esAdmin() { return state.miPerfil?.rol === "administrador"; }
function esAsistente() { return state.miPerfil?.rol === "asistente"; }
function esProbetas() { return state.miPerfil?.rol === "probetas"; }
function esProyectoEjecutivo() { return state.miPerfil?.rol === "proyecto_ejecutivo"; }
function esProveedorHormigon() { return state.miPerfil?.rol === "proveedor_hormigon"; }
function puedeAgregar() { return esAdmin() || esAsistente(); } // remitos y pedidos de hierro

function mostrarLogin(mensaje) {
  $("#app").style.display = "none";
  $("#loginOverlay").style.display = "flex";
  $("#loginError").textContent = mensaje || "";
  $("#loginError").style.display = mensaje ? "block" : "none";
}

function ocultarLogin() {
  $("#loginOverlay").style.display = "none";
  $("#app").style.display = "block";
  const po = $("#pantallaObras");
  if (po) { po.classList.add("po-gris", "po-cargando"); po.style.display = "flex"; $("#poTitulo").textContent = ""; $("#poSub").textContent = ""; $("#poLista").innerHTML = ""; }
}

async function cargarMiPerfil(userId) {
  const { data, error } = await supabaseClient.from("perfiles").select("*").eq("id", userId).maybeSingle();
  if (error) {
    console.error(error);
    return null;
  }
  if (!data) return null;
  return { nombre: data.nombre, puesto: data.puesto, rol: data.rol };
}

async function iniciarSesion(email, password) {
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if (error) {
    mostrarLogin(error.message === "Invalid login credentials" ? "Email o contraseña incorrectos" : error.message);
    return false;
  }
  const perfil = await cargarMiPerfil(data.user.id);
  if (!perfil || !perfil.rol) {
    await supabaseClient.auth.signOut();
    mostrarLogin("Tu cuenta todavía no tiene un rol asignado. Pedile al administrador que te lo asigne.");
    return false;
  }
  state.miPerfil = perfil;
  return true;
}

async function cerrarSesion() {
  await supabaseClient.auth.signOut();
  state.miPerfil = null;
  location.reload();
}

function aplicarPermisosUI() {
  const rol = state.miPerfil?.rol || "";
  document.body.dataset.rol = rol;
  const info = $("#miUsuarioInfo");
  if (info) info.textContent = `${state.miPerfil.nombre || ""} · ${ROLES_INFO[rol] || rol}`;

  // Probetas: solo puede ver/usar la pestaña de Probetas.
  if (esProbetas()) {
    showTab("probetas");
  }

  // Proyecto Ejecutivo: solo puede ver Tarjeta diaria y Resumen mensual.
  if (esProyectoEjecutivo()) {
    showTab("tarjeta");
  }

  // Proveedor de hormigón: solo puede ver la Programación, vista Unificado,
  // siempre de los próximos 14 días desde hoy (ver styles.css para lo que
  // se le oculta: Torre/Basamento, fechas y exportar PDF).
  if (esProveedorHormigon()) {
    state.prog.zona = "TODAS";
    showTab("programacion");
    if (typeof renderProgramacion === "function") renderProgramacion();
  }

  // Quien puede cargar datos (administrador y asistente) abre la app en la
  // pestaña Plan. Sin animación de deslizamiento al arrancar.
  if (puedeAgregar() && !esProbetas() && !esProyectoEjecutivo() && !esProveedorHormigon()) {
    $all("nav.tabs button").forEach((b) => b.classList.remove("active"));
    showTab("plan");
  }

  // Campos que solo el administrador puede editar (temperatura del día,
  // horas/feriados del mes): el resto los ve pero no los puede tocar.
  const tarjetaTemp = $("#tarjetaTemperatura");
  if (tarjetaTemp) tarjetaTemp.disabled = !esAdmin();
  const pmHoras = $("#pm_horas");
  if (pmHoras) pmHoras.disabled = !esAdmin();
  const pmFeriados = $("#pm_feriados");
  if (pmFeriados) pmFeriados.disabled = !esAdmin();

  mostrarBienvenidaV3();
}

// ---------- Cartel de bienvenida a la versión 3 ----------
// Se muestra las primeras 3 veces que cada usuario entra (el conteo queda en este navegador).
const BIENVENIDA_V3_VECES = 3;
async function mostrarBienvenidaV3() {
  try {
    const { data } = await supabaseClient.auth.getSession();
    const uid = data && data.session && data.session.user ? data.session.user.id : (state.miPerfil && state.miPerfil.nombre) || "x";
    const clave = "bienvenidaV3_" + uid;
    const veces = parseInt(localStorage.getItem(clave) || "0", 10) || 0;
    if (veces >= BIENVENIDA_V3_VECES) return;
    const ov = $("#bienvenidaV3");
    if (!ov) return;
    localStorage.setItem(clave, String(veces + 1));
    const nota = $("#bienvenidaV3Nota");
    if (nota) nota.textContent = veces + 1 < BIENVENIDA_V3_VECES ? `Este aviso te va a aparecer ${BIENVENIDA_V3_VECES - (veces + 1)} ${BIENVENIDA_V3_VECES - (veces + 1) === 1 ? "vez" : "veces"} más.` : "Esta fue la última vez que te mostramos este aviso.";
    ov.classList.add("show");
    $("#btnBienvenidaV3").onclick = () => ov.classList.remove("show");
  } catch (e) { /* sin storage: no se muestra */ }
}

function bindLoginForm() {
  $("#formLogin").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#loginEmail").value.trim();
    const password = $("#loginPassword").value;
    const btn = $("#btnLogin");
    btn.disabled = true;
    btn.textContent = "Entrando...";
    const ok = await iniciarSesion(email, password);
    btn.disabled = false;
    btn.textContent = "Entrar";
    if (ok) {
      ocultarLogin();
      await continuarInicioLuegoDeLogin();
    }
  });
  $("#btnLogout").addEventListener("click", cerrarSesion);
}
