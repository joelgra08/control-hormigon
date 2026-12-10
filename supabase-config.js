/* ===========================================================
   supabase-config.js — Conexión al servidor (Supabase)
   Estos dos valores NO son secretos: la "anon key" está pensada
   para viajar en el navegador de cada usuario. La seguridad real
   la hacen las políticas de permisos (RLS) configuradas del lado
   del servidor, no el hecho de que esta clave sea privada.
   =========================================================== */

const SUPABASE_URL = "https://xtnvirfkhhguawqnufbu.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_3HAucYw5R4N2DwdCi-LiGA_X0227gvN";

// ---------- Solo corre desde la dirección oficial ----------
// Una copia guardada (Ctrl+S, archivo .html en la compu, otro sitio) NO se conecta al servidor:
// se tapa la pantalla con un aviso y no se crea la conexión. (Además, el servidor rechaza
// los pedidos que vienen de un archivo local: ver SQL "[Seguridad] Rechazar origen null".)
const URL_APP_OFICIAL_CFG = "https://joelgra08.github.io/control-hormigon/";
const HOSTS_PERMITIDOS = ["joelgra08.github.io", "localhost", "127.0.0.1"];
const ORIGEN_OFICIAL = (location.protocol === "https:" || location.protocol === "http:") && HOSTS_PERMITIDOS.includes(location.hostname);
if (!ORIGEN_OFICIAL) {
  const avisar = () => {
    const ov = document.createElement("div");
    ov.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#0f1714;display:flex;align-items:center;justify-content:center;padding:20px;font-family:system-ui,sans-serif";
    ov.innerHTML = `<div style="background:#fff;color:#1c2620;border-radius:16px;padding:26px 28px;max-width:440px;width:100%;text-align:center">
      <h3 style="margin:0 0 8px;font-size:19px">Esta copia no se puede usar</h3>
      <p style="margin:0 0 16px;line-height:1.5;color:#5b6b62">La app solo funciona desde su dirección oficial. Abrila desde ahí.</p>
      <a href="${URL_APP_OFICIAL_CFG}" style="display:inline-block;background:#2f6b49;color:#fff;text-decoration:none;font-weight:600;padding:10px 20px;border-radius:9px">Abrir la app oficial</a></div>`;
    document.body.innerHTML = "";
    document.body.appendChild(ov);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", avisar); else avisar();
  throw new Error("Copia no oficial: conexión bloqueada");
}

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});
