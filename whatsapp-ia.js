// ============================================================
//  WhatsApp Auto IA — TVS Iztacalco
//
//  1) El vendedor elige al cliente y escribe la idea.
//  2) La IA de Meta (Meta Model API, vía la función segura de
//     Supabase "whatsapp-ia") redacta el mensaje. Si la IA no está
//     conectada, lo redacta el asesor integrado (plantillas).
//  3) Se revisa, se ajusta y se envía por WhatsApp (wa.me / Web).
//  Cada envío queda guardado en "whatsapp_mensajes", en Auditoría
//  y, si es un prospecto del CRM, como acción "whatsapp".
//
//  index.html expone React y la API de la app en window.__TVS y
//  monta este componente en el módulo "WhatsApp Auto IA".
// ============================================================
(function () {
  "use strict";

  var COLECCION = "whatsapp_mensajes";
  var FUNCION = "whatsapp-ia";
  var LIMITE_WA = 4096;

  var OBJETIVOS = [
    { k: "libre", l: "Libre" },
    { k: "seguimiento", l: "Seguimiento de cotización" },
    { k: "entrega", l: "Moto lista / entrega" },
    { k: "servicio", l: "Recordatorio de servicio" },
    { k: "promocion", l: "Promoción" },
    { k: "agradecimiento", l: "Agradecimiento" },
    { k: "cobranza", l: "Pago pendiente" }
  ];
  var TONOS = [
    { k: "cercano", l: "Cercano" },
    { k: "profesional", l: "Profesional" },
    { k: "entusiasta", l: "Entusiasta" }
  ];
  var LONGITUDES = [
    { k: "normal", l: "Normal" },
    { k: "corto", l: "Corto" }
  ];
  var AJUSTES = [
    { k: "corto", l: "Más corto" },
    { k: "formal", l: "Más formal" },
    { k: "calido", l: "Más cálido" },
    { k: "cta", l: "Cierre más claro" },
    { k: "otra", l: "Otra versión" }
  ];

  // ---------------- utilidades ----------------
  function tvs() { return window.__TVS; }
  function ahora() { return new Date().toISOString(); }
  function sinAcentos(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }
  function primerNombre(n) {
    var p = String(n || "").trim().split(/\s+/)[0] || "";
    return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : "";
  }
  function etiqueta(lista, k) {
    for (var i = 0; i < lista.length; i++) if (lista[i].k === k) return lista[i].l;
    return k;
  }
  function leerLocal(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function guardarLocal(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } }
  function fechaCorta(iso) {
    try {
      return new Date(iso).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
    } catch (e) { return ""; }
  }

  // Devuelve el número en formato internacional sin "+" (ej. 525512345678) o "" si no es válido.
  function normalizarTelefono(t) {
    var d = String(t || "").replace(/\D/g, "");
    if (!d) return "";
    if (d.indexOf("00") === 0) d = d.slice(2);
    if (/^04[45]\d{10}$/.test(d)) d = d.slice(3);          // 044/045 + 10 dígitos (formato antiguo)
    if (d.length === 10) return "52" + d;                   // número mexicano de 10 dígitos
    if (d.length === 13 && d.indexOf("521") === 0) return "52" + d.slice(3); // 52 1 + 10 dígitos
    if (d.length >= 11 && d.length <= 15) return d;         // ya trae lada de país
    return "";
  }
  function enlaceWhatsApp(numero, texto, web) {
    var q = encodeURIComponent(texto || "");
    if (web) return "https://web.whatsapp.com/send?" + (numero ? "phone=" + numero + "&" : "") + "text=" + q;
    return "https://wa.me/" + (numero || "") + "?text=" + q;
  }

  function construirContactos(prospectos, servicios) {
    var out = [];
    (prospectos || []).forEach(function (r) {
      var v = r.value || {};
      out.push({
        key: "p:" + r.id, id: r.id, tipo: "prospecto",
        nombre: v.nombre || "", telefono: v.whatsapp || v.telefono || "",
        detalle: ["CRM", v.interes, v.etapa].filter(Boolean).join(" · "),
        contexto: { interes: v.interes || "", etapa: v.etapa || "" }
      });
    });
    (servicios || []).forEach(function (r) {
      var v = r.value || {};
      out.push({
        key: "s:" + r.id, id: r.id, tipo: "servicio",
        nombre: v.clienteNombre || "", telefono: v.clienteTelefono || "",
        detalle: ["Servicio", v.folio, v.motoModelo, v.estado].filter(Boolean).join(" · "),
        contexto: {
          folio: v.folio || "", moto: v.motoModelo || "", estadoServicio: v.estado || "",
          tipoServicio: v.tipoServicio || "", fechaPromesa: v.fechaPromesa || ""
        }
      });
    });
    return out.filter(function (c) { return c.nombre || c.telefono; });
  }

  // ---------------- asesor integrado (sin IA) ----------------
  var CIERRES = {
    libre: ["Quedo pendiente de su respuesta.", "Cualquier duda, aquí estoy para ayudarle."],
    seguimiento: ["¿Tiene alguna duda sobre la cotización? Con gusto se la resuelvo.", "¿Le gustaría que la revisemos juntos o agendar una visita a la agencia?"],
    entrega: ["¿A qué hora le queda bien pasar? Aquí le esperamos.", "Avíseme a qué hora viene y la tenemos lista para usted."],
    servicio: ["¿Le agendo una cita? Solo dígame qué día le acomoda.", "¿Qué día le queda mejor para traer su moto?"],
    promocion: ["¿Le comparto más detalles?", "Si le interesa, con gusto le doy toda la información."],
    agradecimiento: ["Gracias por su confianza. Cualquier cosa que necesite, aquí estamos.", "¡Gracias por elegir TVS Iztacalco! Aquí estamos para lo que necesite."],
    cobranza: ["¿Me confirma cuándo podría realizar su pago? Con gusto le apoyo.", "Si tiene alguna duda sobre el saldo, aquí estoy para ayudarle."]
  };
  var CUERPOS = {
    seguimiento: "Le escribo para dar seguimiento a la cotización{moto}.",
    entrega: "Le escribo para avisarle que su moto{moto} ya está lista para entrega.",
    servicio: "Le escribo para recordarle que ya le toca el servicio a su moto{moto}.",
    promocion: "Le escribo para compartirle una promoción que tenemos en la agencia.",
    agradecimiento: "Le escribo para agradecerle su confianza en TVS Iztacalco.",
    cobranza: "Le escribo para recordarle amablemente que tiene un pago pendiente con nosotros."
  };
  var VERBO = /^(avis|record|dec|coment|inform|confirm|invit|pregunt|agradec|ofrec|notific|ped|solicit|compart|mand|envi|felicit|salud|d|platic|cont|explic|agend|reagend|cobr)(ar|er|ir)(le|les|lo|la|los|las)?\b/i;

  function pulirIdea(idea) {
    var t = String(idea || "").trim().replace(/\s+/g, " ");
    if (!t) return "";
    t = t.replace(/\bq\b/gi, "que").replace(/\b(xq|pq)\b/gi, "porque").replace(/\btmb\b/gi, "también");
    t = t.replace(/^(quiero|necesito|hay que|me gustar[ií]a|quisiera|favor de)\s+/i, "");
    if (VERBO.test(t)) t = "Le escribo para " + t.charAt(0).toLowerCase() + t.slice(1);
    else if (/^que\s/i.test(t)) t = "Le comento " + t.charAt(0).toLowerCase() + t.slice(1);
    else t = t.charAt(0).toUpperCase() + t.slice(1);
    if (/[0-9a-záéíóúñü)]$/i.test(t)) t += ".";
    return t;
  }

  function redactarLocal(p, variante) {
    var n = primerNombre(p.destinatario.nombre);
    var firma = String(p.firma || "").trim();
    var corto = p.longitud === "corto";
    var ctx = p.destinatario.contexto || {};
    var moto = ctx.moto || ctx.interes || "";
    var saludo = p.tono === "profesional"
      ? (n ? "Buen día, " + n + "." : "Buen día.")
      : "¡Hola" + (n ? " " + n : "") + "! " + (p.tono === "entusiasta" ? "🏍️" : "👋");
    var presentacion = firma ? "Soy " + firma + " de TVS Iztacalco." : "Le escribimos de TVS Iztacalco.";
    var cuerpo = pulirIdea(p.idea) ||
      (CUERPOS[p.objetivo] || "").replace("{moto}", moto ? " " + moto : "");
    var opciones = CIERRES[p.objetivo] || CIERRES.libre;
    var cierre = /\?$/.test(cuerpo) && p.objetivo !== "agradecimiento" ? "" : opciones[variante % opciones.length];

    if (corto) {
      var linea = [cuerpo, cierre].filter(Boolean).join(" ");
      return saludo + " " + linea + (firma ? "\n— " + firma + ", TVS Iztacalco" : "\n— TVS Iztacalco");
    }
    var partes = [saludo + " " + presentacion, cuerpo];
    if (cierre) partes.push(cierre);
    if (p.tono === "profesional") partes.push("Saludos cordiales.");
    return partes.join("\n\n");
  }

  // ---------------- IA de Meta (vía Supabase) ----------------
  async function pedirIA(payload) {
    var cfg = window.TVS_CONFIG || {};
    var base = String(cfg.SUPABASE_URL || "").replace(/\/+$/, "");
    var key = String(cfg.SUPABASE_ANON_KEY || "");
    if (!base || !key) { var e0 = new Error("Supabase no está configurado"); e0.code = "NO_CONFIG"; throw e0; }
    // La función solo responde a usuarios con sesión iniciada.
    var token = window.TVS_AUTH ? await window.TVS_AUTH.token() : null;
    if (!token) { var e1 = new Error("Tu sesión expiró"); e1.status = 401; throw e1; }
    var headers = { "Content-Type": "application/json", apikey: key, Authorization: "Bearer " + token };
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 60000);
    try {
      var r = await fetch(base + "/functions/v1/" + FUNCION, {
        method: "POST", headers: headers, body: JSON.stringify(payload), signal: ctrl.signal
      });
      var data = null;
      try { data = await r.json(); } catch (e) { data = null; }
      if (!r.ok || !data || !data.mensaje) {
        var err = new Error((data && (data.error || data.message || data.msg)) || ("Error " + r.status));
        err.status = r.status;
        err.code = data && data.code;
        throw err;
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function explicarFallo(err) {
    if (!err) return "";
    if (err.name === "AbortError") return "la IA tardó demasiado en responder";
    if (err.code === "NO_KEY") return "falta la llave MODEL_API_KEY en los secretos de Supabase";
    if (err.code === "ORIGIN") return "este dominio no está en ALLOWED_ORIGINS de la función";
    if (err.code === "NO_CONFIG") return "Supabase no está configurado en config.js";
    if (err.status === 404) return "la función \"whatsapp-ia\" aún no está publicada en Supabase";
    if (err.status === 401) return "tu sesión expiró; vuelve a iniciar sesión";
    if (err.status) return err.message;
    return "no se pudo contactar la función \"whatsapp-ia\" (¿ya está publicada en Supabase?)";
  }

  // ---------------- estilos ----------------
  var CSS = [
    ".wai{--wa:#25D366;--wa-ink:#05240f;color:var(--text);font-size:14px}",
    ".wai *{box-sizing:border-box}",
    ".wai-grid{display:grid;gap:20px;grid-template-columns:minmax(0,1fr)}",
    "@media (min-width:1100px){.wai-grid{grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);align-items:start}}",
    ".wai-card{background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:20px}",
    ".wai-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:18px}",
    ".wai-title{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px}",
    ".wai-pill{display:inline-flex;align-items:center;gap:6px;font-size:11px;padding:4px 10px;border-radius:999px;border:1px solid var(--border);color:var(--text-dim);background:var(--surface-2)}",
    ".wai-dot{width:7px;height:7px;border-radius:50%;background:var(--text-faint)}",
    ".wai-dot.ok{background:var(--success)}.wai-dot.off{background:var(--warning)}",
    ".wai-step+.wai-step{margin-top:22px}",
    ".wai-label{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;color:var(--text-dim);text-transform:uppercase;letter-spacing:.04em;margin-bottom:10px}",
    ".wai-num{display:inline-grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--accent-bg);color:var(--accent);font-size:11px}",
    ".wai-input,.wai-select,.wai-text{width:100%;background:var(--surface-2);border:1px solid var(--border);border-radius:12px;color:var(--text);padding:10px 12px;font:inherit;outline:none}",
    ".wai-input:focus,.wai-select:focus,.wai-text:focus{border-color:var(--text-faint)}",
    ".wai-input::placeholder,.wai-text::placeholder{color:var(--text-faint)}",
    ".wai-text{resize:vertical;line-height:1.5;min-height:88px}",
    ".wai-msg{min-height:190px}",
    ".wai-field{display:flex;flex-direction:column;gap:6px;min-width:0}",
    ".wai-field>span{font-size:11px;color:var(--text-faint)}",
    ".wai-row{display:grid;gap:10px;grid-template-columns:minmax(0,1fr);margin-top:10px}",
    "@media (min-width:640px){.wai-row.two{grid-template-columns:1fr 1fr}.wai-row.three{grid-template-columns:1fr 1fr 1.3fr}}",
    ".wai-search{position:relative}",
    ".wai-search .wai-input{padding-left:36px}",
    ".wai-search-ic{position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--text-faint);pointer-events:none}",
    ".wai-list{position:absolute;z-index:30;left:0;right:0;top:calc(100% + 6px);background:var(--surface-2);border:1px solid var(--border-strong);border-radius:12px;max-height:290px;overflow:auto;box-shadow:0 14px 34px rgba(0,0,0,.5)}",
    ".wai-opt{display:block;width:100%;text-align:left;padding:10px 12px;border:0;border-bottom:1px solid var(--border);background:transparent;color:var(--text);cursor:pointer;font:inherit}",
    ".wai-opt:last-child{border-bottom:0}.wai-opt:hover,.wai-opt.on{background:var(--surface-3)}",
    ".wai-opt small{display:block;color:var(--text-faint);font-size:11px;margin-top:2px}",
    ".wai-opt-none{padding:12px;font-size:12px;color:var(--text-faint)}",
    ".wai-sel{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-radius:12px;background:var(--surface-2);border:1px dashed var(--border-strong);font-size:12px;color:var(--text-dim);margin-top:10px}",
    ".wai-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}",
    ".wai-chip{border:1px solid var(--border);background:var(--surface-2);color:var(--text-dim);border-radius:999px;padding:6px 12px;font:inherit;font-size:12px;cursor:pointer}",
    ".wai-chip:hover{border-color:var(--border-strong);color:var(--text)}",
    ".wai-chip.on{background:var(--accent-bg);border-color:var(--accent);color:var(--text)}",
    ".wai-chip:disabled{opacity:.45;cursor:default}",
    ".wai-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:12px;padding:11px 16px;font:inherit;font-weight:600;cursor:pointer;border:1px solid transparent;text-decoration:none;white-space:nowrap}",
    ".wai-btn:disabled,.wai-btn.dis{opacity:.45;cursor:not-allowed}",
    ".wai-btn-ia{background:var(--accent);color:#fff;width:100%;margin-top:14px}",
    ".wai-btn-ia:hover:not(:disabled){background:var(--accent-2)}",
    ".wai-btn-wa{background:var(--wa);color:var(--wa-ink)}",
    ".wai-btn-wa:hover{filter:brightness(1.07)}",
    ".wai-btn-sec{background:var(--surface-2);border-color:var(--border);color:var(--text)}",
    ".wai-btn-sec:hover{border-color:var(--border-strong)}",
    ".wai-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}",
    ".wai-actions .wai-btn-wa{flex:1 1 220px}",
    ".wai-meta{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--text-faint);margin-top:8px}",
    ".wai-note{font-size:12px;line-height:1.45;border-radius:12px;padding:10px 12px;margin-top:14px;border:1px solid rgba(234,179,8,.35);background:rgba(234,179,8,.08);color:#fde68a}",
    ".wai-warn{font-size:11px;color:var(--warning);margin-top:6px}",
    ".wai-link{background:none;border:0;color:var(--text-dim);cursor:pointer;font:inherit;font-size:12px;text-decoration:underline;padding:0}",
    ".wai-spin{animation:wai-spin 1s linear infinite}@keyframes wai-spin{to{transform:rotate(360deg)}}",
    ".wai-hist{display:flex;flex-direction:column;gap:10px;max-height:760px;overflow:auto}",
    ".wai-item{border:1px solid var(--border);border-radius:14px;padding:12px;background:var(--surface-2)}",
    ".wai-item-top{display:flex;justify-content:space-between;gap:8px;font-size:12px}",
    ".wai-item-top b{font-weight:600;color:var(--text);overflow-wrap:anywhere}",
    ".wai-item-msg{font-size:12px;line-height:1.45;color:var(--text-dim);margin-top:6px;white-space:pre-wrap;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}",
    ".wai-item-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px;font-size:11px;color:var(--text-faint)}",
    ".wai-badge{font-size:10px;padding:1px 7px;border-radius:6px;background:var(--surface-3);color:var(--text-dim)}",
    ".wai-badge.ia{background:var(--accent-bg);color:#fca5a5}",
    ".wai-empty{font-size:12px;color:var(--text-faint);text-align:center;padding:30px 8px;line-height:1.5}",
    ".wai-icon-btn{background:var(--surface-2);border:1px solid var(--border);color:var(--text-dim);border-radius:10px;padding:6px;cursor:pointer;display:inline-flex}",
    ".wai-icon-btn:hover{color:var(--text);border-color:var(--border-strong)}"
  ].join("\n");

  function asegurarEstilos() {
    if (document.getElementById("wai-css")) return;
    var st = document.createElement("style");
    st.id = "wai-css";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // ---------------- componente ----------------
  function WhatsAppIA(props) {
    var T = tvs();
    var R = T.React;
    var e = R.createElement;
    var I = T.icons || {};
    var user = props.user || {};
    var esAdmin = user.rol === "Administrador";
    asegurarEstilos();

    var s1 = R.useState(""), busqueda = s1[0], setBusqueda = s1[1];
    var s2 = R.useState(false), lista = s2[0], setLista = s2[1];
    var s3 = R.useState(null), contacto = s3[0], setContacto = s3[1];
    var s4 = R.useState(""), nombre = s4[0], setNombre = s4[1];
    var s5 = R.useState(""), telefono = s5[0], setTelefono = s5[1];
    var s6 = R.useState(""), idea = s6[0], setIdea = s6[1];
    var s7 = R.useState("libre"), objetivo = s7[0], setObjetivo = s7[1];
    var s8 = R.useState("cercano"), tono = s8[0], setTono = s8[1];
    var s9 = R.useState("normal"), longitud = s9[0], setLongitud = s9[1];
    var s10 = R.useState(function () {
      return leerLocal("tvs-wa-firma-" + (user.username || "")) || (/administrador/i.test(user.nombre || "") ? "" : (user.nombre || ""));
    }), firma = s10[0], setFirma = s10[1];
    var s11 = R.useState(""), mensaje = s11[0], setMensaje = s11[1];
    var s12 = R.useState(""), origen = s12[0], setOrigen = s12[1];
    var s13 = R.useState(""), modelo = s13[0], setModelo = s13[1];
    var s14 = R.useState(false), editado = s14[0], setEditado = s14[1];
    var s15 = R.useState(false), cargando = s15[0], setCargando = s15[1];
    var s16 = R.useState({ estado: "desconocido", detalle: "" }), ia = s16[0], setIa = s16[1];
    var s17 = R.useState(0), variante = s17[0], setVariante = s17[1];
    var s18 = R.useState([]), historial = s18[0], setHistorial = s18[1];
    var s19 = R.useState(true), cargandoHist = s19[0], setCargandoHist = s19[1];
    var s20 = R.useState(0), activo = s20[0], setActivo = s20[1];
    var refMensaje = R.useRef(null);

    R.useEffect(function () { cargarHistorial(); }, []);
    R.useEffect(function () { guardarLocal("tvs-wa-firma-" + (user.username || ""), firma); }, [firma]);

    var contactos = R.useMemo(function () {
      return construirContactos(props.prospectos, props.servicios);
    }, [props.prospectos, props.servicios]);

    var coincidencias = R.useMemo(function () {
      var q = sinAcentos(busqueda).trim();
      var qd = busqueda.replace(/\D/g, "");
      var res = !q ? contactos : contactos.filter(function (c) {
        return sinAcentos(c.nombre + " " + c.detalle).indexOf(q) !== -1 ||
          (qd.length >= 3 && String(c.telefono).replace(/\D/g, "").indexOf(qd) !== -1);
      });
      return res.slice(0, 8);
    }, [busqueda, contactos]);

    var numero = normalizarTelefono(telefono);
    var telefonoInvalido = telefono.trim() !== "" && !numero;
    var hayMensaje = mensaje.trim() !== "";

    function avisar(texto) {
      if (!props.toast) return;
      props.toast(texto);
      setTimeout(function () { props.toast(null); }, 2800);
    }

    async function cargarHistorial() {
      setCargandoHist(true);
      try {
        var recs = await T.list(COLECCION);
        recs = recs.filter(function (r) { return esAdmin || (r.value && r.value.username === user.username); });
        recs.sort(function (a, b) { return String(b.value.fecha).localeCompare(String(a.value.fecha)); });
        setHistorial(recs.slice(0, 30));
      } catch (err) {
        setHistorial([]);
      } finally {
        setCargandoHist(false);
      }
    }

    function elegir(c) {
      setContacto(c);
      setNombre(c.nombre);
      setTelefono(c.telefono);
      setBusqueda("");
      setLista(false);
      if (c.tipo === "servicio" && /listo|terminad|entrega/i.test(c.contexto.estadoServicio || "") && objetivo === "libre") setObjetivo("entrega");
      if (c.tipo === "prospecto" && /cotiz|negoci/i.test(c.contexto.etapa || "") && objetivo === "libre") setObjetivo("seguimiento");
    }
    function quitarContacto() { setContacto(null); setNombre(""); setTelefono(""); }

    function teclaBusqueda(ev) {
      if (!lista) return;
      if (ev.key === "ArrowDown") { ev.preventDefault(); setActivo(Math.min(activo + 1, coincidencias.length - 1)); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); setActivo(Math.max(activo - 1, 0)); }
      else if (ev.key === "Enter" && coincidencias[activo]) { ev.preventDefault(); elegir(coincidencias[activo]); }
      else if (ev.key === "Escape") setLista(false);
    }

    async function redactar(ajuste) {
      if (cargando) return;
      if (!ajuste && !idea.trim() && objetivo === "libre") {
        avisar("Escribe la idea del mensaje o elige un objetivo");
        return;
      }
      var nuevoTono = ajuste === "formal" ? "profesional" : ajuste === "calido" ? "cercano" : tono;
      var nuevaLong = ajuste === "corto" ? "corto" : longitud;
      if (nuevoTono !== tono) setTono(nuevoTono);
      if (nuevaLong !== longitud) setLongitud(nuevaLong);
      var nuevaVar = ajuste === "otra" || ajuste === "cta" ? variante + 1 : variante;
      setVariante(nuevaVar);

      var params = {
        idea: idea.trim(),
        objetivo: objetivo,
        objetivoTexto: etiqueta(OBJETIVOS, objetivo),
        tono: nuevoTono,
        longitud: nuevaLong,
        firma: firma.trim(),
        destinatario: {
          nombre: nombre.trim(),
          tipo: contacto ? contacto.tipo : "manual",
          contexto: contacto ? contacto.contexto : {}
        }
      };
      if (ajuste && hayMensaje) { params.borrador = mensaje; params.ajuste = ajuste; }

      setCargando(true);
      try {
        var r = await pedirIA(params);
        setMensaje(String(r.mensaje).slice(0, LIMITE_WA));
        setOrigen("ia");
        setModelo(r.modelo || "");
        setIa({ estado: "ok", detalle: r.modelo || "" });
      } catch (err) {
        setMensaje(redactarLocal(params, nuevaVar));
        setOrigen("asesor");
        setModelo("");
        setIa({ estado: "off", detalle: explicarFallo(err) });
      } finally {
        setEditado(false);
        setCargando(false);
      }
    }

    function escribirMensaje(ev) {
      var v = ev.target.value.slice(0, LIMITE_WA);
      setMensaje(v);
      if (!origen) setOrigen("manual");
      setEditado(true);
    }

    async function copiar() {
      if (!hayMensaje) return;
      try {
        await navigator.clipboard.writeText(mensaje);
        avisar("Mensaje copiado");
      } catch (err) {
        if (refMensaje.current) { refMensaje.current.select(); }
        avisar("Selecciona el texto y cópialo con Ctrl+C");
      }
    }

    async function registrar(canal) {
      var valor = {
        destinatario: nombre.trim(),
        telefono: numero || telefono.trim(),
        tipoDestinatario: contacto ? contacto.tipo : "manual",
        refId: contacto ? contacto.id : null,
        idea: idea.trim(),
        objetivo: objetivo,
        tono: tono,
        mensaje: mensaje.trim(),
        origen: origen || "manual",
        modelo: origen === "ia" ? modelo : "",
        editado: editado,
        canal: canal,
        usuario: user.nombre || "",
        username: user.username || "",
        rol: user.rol || "",
        fecha: ahora()
      };
      try {
        await T.api("records.create", {
          collection: COLECCION, value: valor,
          idempotency_key: "wa-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8)
        });
        if (props.audit) {
          props.audit("WhatsApp enviado",
            (user.username || "") + " envió WhatsApp a " + (valor.destinatario || "contacto") +
            (valor.telefono ? " (" + valor.telefono + ")" : "") + " — " + (valor.origen === "ia" ? "redactado con IA de Meta" : valor.origen === "asesor" ? "redactado por asesor integrado" : "escrito a mano"),
            "whatsapp");
        }
        if (contacto && contacto.tipo === "prospecto") {
          await T.api("records.create", {
            collection: "acciones",
            value: {
              prospectoId: contacto.id, tipo: "whatsapp", fecha: valor.fecha,
              resultado: "Mensaje enviado por WhatsApp", nota: valor.mensaje, proximoPaso: "",
              vendedor: user.nombre || ""
            },
            idempotency_key: "acc-wa-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6)
          });
          if (props.setAcciones) {
            try { props.setAcciones(await T.list("acciones")); } catch (err) { /* se recarga después */ }
          }
        }
        cargarHistorial();
      } catch (err) {
        avisar("Se abrió WhatsApp, pero no se pudo guardar el registro: " + err.message);
      }
    }

    function alEnviar(canal) {
      return function (ev) {
        if (!hayMensaje) { ev.preventDefault(); avisar("Primero redacta o escribe el mensaje"); return; }
        if (telefonoInvalido) { ev.preventDefault(); avisar("Revisa el número: deben ser 10 dígitos"); return; }
        avisar(numero ? "Abriendo WhatsApp… el envío quedó registrado" : "Abriendo WhatsApp: elige el contacto ahí");
        registrar(canal);
      };
    }

    function reusar(r) {
      var v = r.value || {};
      setMensaje(v.mensaje || "");
      setOrigen(v.origen || "manual");
      setModelo(v.modelo || "");
      setEditado(false);
      setContacto(null);
      setNombre(v.destinatario || "");
      setTelefono(v.telefono || "");
      setIdea(v.idea || "");
      if (v.objetivo) setObjetivo(v.objetivo);
      if (v.tono) setTono(v.tono);
      try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (err) { /* */ }
    }

    function icono(C, size, cls) {
      return C ? e(C, { size: size || 16, className: cls || "" }) : null;
    }

    // ---------- vista ----------
    var pill = e("span", { className: "wai-pill", title: ia.detalle || "" },
      e("span", { className: "wai-dot " + (ia.estado === "ok" ? "ok" : ia.estado === "off" ? "off" : "") }),
      ia.estado === "ok" ? "IA de Meta conectada" + (ia.detalle ? " · " + ia.detalle : "")
        : ia.estado === "off" ? "IA de Meta sin conectar · asesor integrado"
          : "IA de Meta");

    var paso1 = e("div", { className: "wai-step" },
      e("div", { className: "wai-label" }, e("span", { className: "wai-num" }, "1"), "Destinatario"),
      e("div", { className: "wai-search" },
        e("span", { className: "wai-search-ic" }, icono(I.Search, 15)),
        e("input", {
          className: "wai-input", value: busqueda, placeholder: "Buscar en CRM o servicios: nombre, moto o teléfono",
          onChange: function (ev) { setBusqueda(ev.target.value); setLista(true); setActivo(0); },
          onFocus: function () { setLista(true); },
          onBlur: function () { setTimeout(function () { setLista(false); }, 150); },
          onKeyDown: teclaBusqueda,
          "aria-label": "Buscar contacto"
        }),
        lista && e("div", { className: "wai-list", role: "listbox" },
          coincidencias.length === 0
            ? e("div", { className: "wai-opt-none" }, contactos.length ? "Sin coincidencias. Escribe el nombre y número abajo." : "Aún no hay prospectos ni servicios. Escribe el nombre y número abajo.")
            : coincidencias.map(function (c, i) {
              return e("button", {
                key: c.key, type: "button", className: "wai-opt" + (i === activo ? " on" : ""),
                onMouseDown: function (ev) { ev.preventDefault(); elegir(c); }
              }, c.nombre || "(sin nombre)", e("small", null, [c.telefono || "sin teléfono", c.detalle].filter(Boolean).join(" · ")));
            }))),
      contacto && e("div", { className: "wai-sel" },
        e("span", null, (contacto.tipo === "prospecto" ? "Prospecto del CRM" : "Cliente de servicio") + " · " + contacto.detalle),
        e("button", { type: "button", className: "wai-link", onClick: quitarContacto }, "Quitar")),
      e("div", { className: "wai-row two" },
        e("label", { className: "wai-field" }, e("span", null, "Nombre del cliente"),
          e("input", { className: "wai-input", value: nombre, placeholder: "Ej. Juan Pérez", onChange: function (ev) { setNombre(ev.target.value); } })),
        e("label", { className: "wai-field" }, e("span", null, "WhatsApp (10 dígitos)"),
          e("input", { className: "wai-input", value: telefono, inputMode: "tel", placeholder: "55 1234 5678", onChange: function (ev) { setTelefono(ev.target.value); } }))),
      telefonoInvalido && e("div", { className: "wai-warn" }, "El número no parece válido: usa 10 dígitos (o lada de país + número)."));

    var paso2 = e("div", { className: "wai-step" },
      e("div", { className: "wai-label" }, e("span", { className: "wai-num" }, "2"), "¿Qué le quieres decir?"),
      e("textarea", {
        className: "wai-text", value: idea, rows: 3, maxLength: 800,
        placeholder: "Escribe la idea con tus palabras. Ej: avisarle que su moto ya está lista y que puede pasar hoy antes de las 7",
        onChange: function (ev) { setIdea(ev.target.value); }
      }),
      e("div", { className: "wai-chips", role: "group", "aria-label": "Objetivo" },
        OBJETIVOS.map(function (o) {
          return e("button", { key: o.k, type: "button", className: "wai-chip" + (objetivo === o.k ? " on" : ""), onClick: function () { setObjetivo(o.k); } }, o.l);
        })),
      e("div", { className: "wai-row three" },
        e("label", { className: "wai-field" }, e("span", null, "Tono"),
          e("select", { className: "wai-select", value: tono, onChange: function (ev) { setTono(ev.target.value); } },
            TONOS.map(function (t) { return e("option", { key: t.k, value: t.k }, t.l); }))),
        e("label", { className: "wai-field" }, e("span", null, "Largo"),
          e("select", { className: "wai-select", value: longitud, onChange: function (ev) { setLongitud(ev.target.value); } },
            LONGITUDES.map(function (t) { return e("option", { key: t.k, value: t.k }, t.l); }))),
        e("label", { className: "wai-field" }, e("span", null, "Firma (tu nombre)"),
          e("input", { className: "wai-input", value: firma, placeholder: "Ej. Carlos", onChange: function (ev) { setFirma(ev.target.value); } }))),
      e("button", { type: "button", className: "wai-btn wai-btn-ia", disabled: cargando, onClick: function () { redactar(null); } },
        cargando ? icono(I.Refresh, 16, "wai-spin") : icono(I.Sparkles, 16),
        cargando ? "La IA está redactando…" : "Redactar mensaje con IA"));

    var meta = origen === "ia" ? "Redactado por IA de Meta" + (modelo ? " · " + modelo : "")
      : origen === "asesor" ? "Redactado por el asesor integrado (sin IA)"
        : origen === "manual" ? "Escrito a mano" : "";

    var paso3 = e("div", { className: "wai-step" },
      e("div", { className: "wai-label" }, e("span", { className: "wai-num" }, "3"), "Revisa y envía"),
      e("textarea", {
        ref: refMensaje, className: "wai-text wai-msg", value: mensaje, disabled: cargando,
        placeholder: "Aquí aparecerá el mensaje redactado. Puedes editarlo o escribirlo tú.",
        onChange: escribirMensaje, "aria-label": "Mensaje de WhatsApp"
      }),
      e("div", { className: "wai-meta" },
        e("span", null, meta + (meta && editado ? " · editado" : "")),
        e("span", null, mensaje.length + " / " + LIMITE_WA)),
      e("div", { className: "wai-chips", role: "group", "aria-label": "Ajustes" },
        AJUSTES.map(function (a) {
          return e("button", { key: a.k, type: "button", className: "wai-chip", disabled: cargando || !hayMensaje, onClick: function () { redactar(a.k); } }, a.l);
        })),
      e("div", { className: "wai-actions" },
        e("a", {
          className: "wai-btn wai-btn-wa" + (!hayMensaje ? " dis" : ""), href: enlaceWhatsApp(numero, mensaje, false),
          target: "_blank", rel: "noopener noreferrer", onClick: alEnviar("whatsapp"), "aria-disabled": !hayMensaje
        }, icono(I.Send || I.Message, 16), numero ? "Enviar por WhatsApp" : "Abrir en WhatsApp"),
        e("a", {
          className: "wai-btn wai-btn-sec" + (!hayMensaje ? " dis" : ""), href: enlaceWhatsApp(numero, mensaje, true),
          target: "_blank", rel: "noopener noreferrer", onClick: alEnviar("whatsapp-web"), "aria-disabled": !hayMensaje
        }, "WhatsApp Web"),
        e("button", { type: "button", className: "wai-btn wai-btn-sec", disabled: !hayMensaje, onClick: copiar }, icono(I.Copy, 16), "Copiar")),
      ia.estado === "off" && e("div", { className: "wai-note" },
        esAdmin
          ? "La IA de Meta aún no responde: " + ia.detalle + ". Mientras tanto el asesor integrado redacta con plantillas. Los pasos para conectarla están en el README del proyecto (sección \"Activar la IA de Meta\")."
          : "La IA de Meta no está disponible en este momento; el mensaje lo redactó el asesor integrado. Avísale al administrador."));

    var composer = e("section", { className: "wai-card" },
      e("div", { className: "wai-head" },
        e("div", { className: "wai-title" }, icono(I.Wand || I.Sparkles, 18), "Redactar y enviar"),
        pill),
      paso1, paso2, paso3);

    var lista2 = cargandoHist
      ? e("div", { className: "wai-empty" }, "Cargando…")
      : historial.length === 0
        ? e("div", { className: "wai-empty" }, "Aún no hay mensajes enviados.", e("br"), "Cada envío queda guardado aquí con tu @usuario.")
        : e("div", { className: "wai-hist" }, historial.map(function (r) {
          var v = r.value || {};
          return e("div", { key: r.id, className: "wai-item" },
            e("div", { className: "wai-item-top" },
              e("b", null, v.destinatario || v.telefono || "Contacto"),
              e("span", { style: { color: "var(--text-faint)", whiteSpace: "nowrap" } }, fechaCorta(v.fecha))),
            v.telefono && e("div", { style: { fontSize: "11px", color: "var(--text-faint)", marginTop: "2px" } }, "+" + String(v.telefono).replace(/^\+/, "")),
            e("div", { className: "wai-item-msg" }, v.mensaje || ""),
            e("div", { className: "wai-item-foot" },
              e("span", null, "@" + (v.username || "?"), " ",
                e("span", { className: "wai-badge" + (v.origen === "ia" ? " ia" : "") }, v.origen === "ia" ? "IA Meta" : v.origen === "asesor" ? "Asesor" : "Manual")),
              e("button", { type: "button", className: "wai-link", onClick: function () { reusar(r); } }, "Reusar")));
        }));

    var aside = e("aside", { className: "wai-card" },
      e("div", { className: "wai-head" },
        e("div", { className: "wai-title" }, icono(I.History, 18), esAdmin ? "Enviados (todos)" : "Mis enviados"),
        e("button", { type: "button", className: "wai-icon-btn", title: "Actualizar", "aria-label": "Actualizar historial", onClick: cargarHistorial }, icono(I.Refresh, 15))),
      lista2);

    return e("div", { className: "wai" }, e("div", { className: "wai-grid" }, composer, aside));
  }

  window.TVS_WhatsAppIA = WhatsAppIA;
  // Para pruebas
  window.TVS_WhatsAppIA_util = { normalizarTelefono: normalizarTelefono, redactarLocal: redactarLocal, pulirIdea: pulirIdea, enlaceWhatsApp: enlaceWhatsApp };
})();
