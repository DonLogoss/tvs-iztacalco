// ============================================================
//  Modo Taller (Just In Time) — TVS Iztacalco
//
//  Pantalla para técnicos y asesores que lleva cada orden de
//  servicio paso a paso. Cada paso tiene un CANDADO: el botón
//  «Siguiente» no se activa hasta que está todo lo que ese paso
//  necesita (fotos, firma, diagnóstico, autorización, calidad…).
//
//    Recepción → Diagnóstico → Cotización → (Esperando Refacción)
//    → En Reparación → Listo → Entregado
//
//  • Botones grandes: Empecé / Terminé / Me falta algo.
//  • «Me falta algo» deja una alerta roja visible para todos.
//  • Cada cambio queda en la bitácora de la orden (quién y cuándo)
//    y en Reportes / Auditoría.
//  • Etiqueta con QR por orden: al escanearla con el celular se
//    abre la orden directo (dirección <página>#taller/<folio>).
//  • «↩ Regresar de fase»: devuelve la orden a cualquier fase anterior con
//    motivo. Si vuelve a Cotización o antes, el cliente autoriza de nuevo;
//    si vuelve a reparación, se repite el control de calidad.
//  • Seguimiento para el cliente: al imprimir la etiqueta sale también
//    un talón «Sigue tu moto» con otro QR, y el botón «📱 Seguimiento»
//    muestra ese QR en pantalla, copia el enlace o lo manda por WhatsApp.
//    El cliente ve el avance en seguimiento.html#<id> sin contraseña
//    (requiere ejecutar seguimiento.sql una vez en Supabase).
//  • Las fotos van en la colección «postventa_fotos» (una por
//    registro) para no hacer pesada la lista de servicios.
//
//  index.html llama a window.TVS_Taller.abrir({servicio}) y deja en
//  window.__tvsTallerCtx el usuario, la auditoría y la recarga.
// ============================================================
(function () {
  "use strict";
  if (window.TVS_Taller) return;

  var COL = "servicios_postventa";
  var COL_FOTOS = "postventa_fotos";
  var ESTADOS = ["Recepción", "Diagnóstico", "Cotización", "Esperando Refacción", "En Reparación", "Listo", "Entregado"];
  var CORTO = {
    "Recepción": "Recepción", "Diagnóstico": "Diagnóstico", "Cotización": "Cotización",
    "Esperando Refacción": "Refacción", "En Reparación": "Reparación", "Listo": "Lista", "Entregado": "Entregada"
  };
  var QUE_HACER = {
    "Recepción": "Asigna técnico, toma las 5 fotos, anota km y gasolina y pide la firma del cliente. Imprime la etiqueta QR y amárrala a la llave.",
    "Diagnóstico": "Revisa la moto, escribe qué tiene y agrega las piezas que necesita.",
    "Cotización": "Pon la mano de obra, manda la cotización al cliente y registra si autorizó o rechazó.",
    "Esperando Refacción": "Marca cada pieza cuando llegue. Cuando estén todas, la moto pasa a reparación.",
    "En Reparación": "Instala las piezas, describe el trabajo y presiona «Terminé». Después, otra persona hace el control de calidad.",
    "Listo": "Avisa al cliente. Al entregar, registra el pago y la firma de quien recoge.",
    "Entregado": "Orden cerrada."
  };
  var FOTOS = [
    { k: "frente", t: "Frente" }, { k: "atras", t: "Atrás" }, { k: "izq", t: "Lado izquierdo" },
    { k: "der", t: "Lado derecho" }, { k: "tablero", t: "Tablero (km)" }
  ];
  var GASOLINA = ["E", "1/4", "1/2", "3/4", "F"];
  var QC = [
    { k: "ruta", t: "Prueba de ruta" }, { k: "frenos", t: "Frenos delantero y trasero" },
    { k: "luces", t: "Luces, direccionales y claxon" }, { k: "fugas", t: "Sin fugas de aceite o gasolina" },
    { k: "apriete", t: "Tornillería apretada" }, { k: "limpieza", t: "Moto limpia, sin herramienta olvidada" }
  ];
  var MOTIVOS = ["Falta una pieza", "Falta herramienta", "Duda técnica", "Necesito autorización", "Otro"];
  var MEDIOS = ["WhatsApp", "Llamada", "En persona"];
  var PAGOS = ["Efectivo", "Tarjeta", "Transferencia", "Garantía (sin cargo)"];
  var GARANTIA = "Garantía (sin cargo)";

  var st = null;      // estado de la ventana abierta
  var abriendo = false;

  // ---------------- utilidades ----------------
  function ctx() { return window.__tvsTallerCtx || {}; }
  function yo() {
    var u = ctx().usuario || {};
    return { username: u.username || "", nombre: u.nombre || u.username || "Usuario" };
  }
  function esAdmin() { return !!ctx().esAdmin; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function clon(o) { return JSON.parse(JSON.stringify(o || {})); }
  function hoy() {
    var d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  }
  function ahora() { return new Date().toISOString(); }
  function dinero(n) {
    return "$" + (Number(n) || 0).toLocaleString("es-MX", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  function fechaCorta(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
    } catch (e) { return String(iso); }
  }
  function fechaDia(ymd) {
    if (!ymd) return "sin fecha";
    try {
      var p = String(ymd).slice(0, 10).split("-");
      return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short" });
    } catch (e) { return String(ymd); }
  }
  function txt(s) { return String(s == null ? "" : s).trim(); }
  // Prepara la parte «taller» de un valor que se va a modificar.
  function T(v) {
    v.taller = v.taller || {};
    var t = v.taller;
    t.fotos = t.fotos || {};
    t.bitacora = t.bitacora || [];
    t.inicio = t.inicio || {};
    t.instaladas = t.instaladas || {};
    t.qc = t.qc || {};
    return t;
  }
  function tl(v) { return (v && v.taller) || {}; }
  function recalcular(v) {
    var piezas = (v.refacciones || []).reduce(function (s, r) {
      return s + (Number(r.precio) || 0) * (Number(r.cantidad) || 0);
    }, 0);
    v.total = piezas + (Number(v.manoObra) || 0);
  }
  function telefonoWa(tel) {
    var d = String(tel || "").replace(/\D/g, "");
    if (d.length === 10) d = "52" + d;
    return d.length >= 11 ? d : "";
  }
  function primerNombre(n) { return txt(n).split(/\s+/)[0] || ""; }

  // ---------------- datos ----------------
  async function listar(col) {
    var out = [], cur;
    do {
      var r = await window.TVS_API("records.list", { collection: col, limit: 100, cursor: cur });
      out = out.concat(r.records || []);
      cur = r.next_cursor;
    } while (cur);
    return out;
  }
  async function cargar() {
    var r = await Promise.all([
      listar(COL),
      listar("productos").catch(function () { return []; }),
      window.TVS_API("usuarios.list").catch(function () { return []; })
    ]);
    st.servicios = r[0];
    st.productos = r[1];
    st.usuarios = r[2] || [];
  }
  function registro(id) {
    for (var i = 0; i < st.servicios.length; i++) if (st.servicios[i].id === id) return st.servicios[i];
    return null;
  }
  function reemplazarLocal(rec) {
    for (var i = 0; i < st.servicios.length; i++) {
      if (st.servicios[i].id === rec.id) { st.servicios[i] = rec; return; }
    }
    st.servicios.push(rec);
  }
  function prodPorSku(sku) {
    for (var i = 0; i < st.productos.length; i++) {
      if (st.productos[i].value && st.productos[i].value.sku === sku) return st.productos[i];
    }
    return null;
  }
  function stockDe(sku) {
    var p = prodPorSku(sku);
    return p ? Number(p.value.stock) || 0 : 0;
  }
  function llegadas(v) {
    return (tl(v).pendientes || []).filter(function (p) { return p.llego; });
  }
  function faltantes(v) {
    var out = [], ya = llegadas(v);
    (v.refacciones || []).forEach(function (r) {
      var n = Number(r.cantidad) || 1, s = stockDe(r.sku);
      // Si la orden regresó de fase, lo que ya llegó para ella no se vuelve a pedir.
      if (ya.some(function (p) { return p.sku === r.sku && p.nombre === r.nombre && (Number(p.cantidad) || 0) >= n; })) return;
      if (n > s) out.push({ sku: r.sku, nombre: r.nombre, cantidad: n, stock: s });
    });
    return out;
  }
  function audit(accion, detalle) {
    try { if (ctx().audit) ctx().audit(accion, detalle, "Postventa"); } catch (e) { /* nada */ }
  }

  // ---------------- reglas de cada paso (candados) ----------------
  function siguiente(v) {
    var e = v.estado, t = tl(v);
    if (e === "Recepción") return "Diagnóstico";
    if (e === "Diagnóstico") return "Cotización";
    if (e === "Cotización") {
      if ((t.autorizacion || {}).respuesta === "rechazó") return "Listo";
      return faltantes(v).length ? "Esperando Refacción" : "En Reparación";
    }
    if (e === "Esperando Refacción") return "En Reparación";
    if (e === "En Reparación") return "Listo";
    if (e === "Listo") return "Entregado";
    return null;
  }

  function requisitos(v) {
    var t = tl(v), R = [];
    function req(ok, texto) { R.push({ ok: !!ok, t: texto }); }
    switch (v.estado) {
      case "Recepción":
        req(t.tecnico && t.tecnico.username, "Técnico asignado");
        req(Number(v.motoKm) > 0, "Kilometraje de entrada");
        req(t.gasolinaRevisada && v.deslinde && v.deslinde.gasolina, "Nivel de gasolina revisado");
        FOTOS.forEach(function (f) { req((t.fotos || {})[f.k], "Foto: " + f.t); });
        req(v.deslinde && v.deslinde.firmaCliente, "Firma del cliente (deslinde)");
        break;
      case "Diagnóstico":
        req(txt(t.diagnostico).length >= 10, "Diagnóstico del técnico (al menos una frase)");
        req((v.refacciones || []).length > 0 || t.sinPiezas, "Piezas necesarias, o «No requiere piezas»");
        break;
      case "Cotización":
        var a = t.autorizacion || {};
        req(Number(v.total) > 0 || v.tipoServicio === "Garantía", "Total mayor a $0 (o servicio en garantía)");
        req(a.respuesta, "Respuesta del cliente: autorizó o rechazó");
        req(a.medio && txt(a.persona), "Cómo respondió y quién");
        if (a.respuesta === "autorizó" && faltantes(v).length) {
          req(t.fechaLlegada, "Fecha estimada de llegada de las piezas que faltan");
        }
        break;
      case "Esperando Refacción":
        var pend = t.pendientes || [];
        if (!pend.length) req(true, "Sin piezas pendientes");
        pend.forEach(function (p) { req(p.llego, "Llegó: " + p.cantidad + "× " + p.nombre); });
        break;
      case "En Reparación":
        if (!t.terminado) {
          (v.refacciones || []).forEach(function (r, i) {
            req((t.instaladas || {})[i], "Instalada: " + r.cantidad + "× " + r.nombre);
          });
          req(txt(t.trabajo).length >= 10, "Trabajo realizado (al menos una frase)");
        } else {
          QC.forEach(function (q) { req((t.qc || {})[q.k], "Calidad: " + q.t); });
          req(esAdmin() || yo().username !== (t.tecnico || {}).username,
            "Lo revisa alguien distinto al técnico" + (t.tecnico ? " (@" + t.tecnico.username + ")" : ""));
        }
        break;
      case "Listo":
        var en = t.entrega || {}, rech = (t.autorizacion || {}).respuesta === "rechazó";
        var montoOk = en.metodo === GARANTIA ||
          (en.monto !== "" && en.monto != null && (rech ? Number(en.monto) >= 0 : Number(en.monto) >= (Number(v.total) || 0)));
        req(en.metodo, "Forma de pago");
        req(montoOk, rech ? "Monto cobrado (revisión)" : "Monto cobrado: " + dinero(v.total) + " o más");
        req(txt(en.recibe), "Nombre de quien recoge");
        req(en.firma, "Firma de quien recoge");
        break;
    }
    return R;
  }

  // Qué hace el botón grande en el paso actual.
  function accion(v) {
    var t = tl(v);
    if (v.estado === "Entregado") return null;
    if (v.estado === "En Reparación" && !t.terminado) return { tipo: "termine", label: "Terminé la reparación" };
    var sig = siguiente(v);
    if (v.estado === "En Reparación") return { tipo: "avanzar", label: "Calidad aprobada → Lista para entregar", sig: sig };
    if (v.estado === "Listo") return { tipo: "avanzar", label: "Entregar la moto", sig: sig };
    return { tipo: "avanzar", label: "Siguiente: " + sig, sig: sig };
  }

  // ---------------- guardar ----------------
  async function guardar(valor, accionAudit, detalleAudit) {
    var rec = registro(st.sel);
    if (!rec) return false;
    st.busy = true; pintar();
    try {
      var nuevo = await window.TVS_API("records.replace", {
        collection: COL, id: rec.id, value: valor, if_version: rec.version
      });
      reemplazarLocal(nuevo);
      st.work = clon(nuevo.value);
      st.dirty = false;
      st.cambios = true;
      if (accionAudit) audit(accionAudit, detalleAudit || "");
      return true;
    } catch (e) {
      if (/CONFLICTO/.test(e.message || "")) {
        try {
          var fresco = await window.TVS_API("records.get", { collection: COL, id: rec.id });
          if (fresco) { reemplazarLocal(fresco); st.work = clon(fresco.value); st.dirty = false; }
        } catch (e2) { /* nada */ }
        aviso("Alguien más actualizó esta orden. Ya se cargó la versión nueva: revisa y vuelve a intentarlo.", "error");
      } else {
        aviso(e.message || "No se pudo guardar", "error");
      }
      return false;
    } finally {
      st.busy = false; pintar();
    }
  }

  function entrada(tipo, extra) {
    var e = { t: tipo, por: yo().username, nombre: yo().nombre, fecha: ahora() };
    for (var k in extra) e[k] = extra[k];
    return e;
  }

  async function avanzar() {
    var v = clon(st.work), prev = v.estado, R = requisitos(v);
    var faltan = R.filter(function (r) { return !r.ok; });
    if (faltan.length) { aviso("Todavía falta: " + faltan.map(function (r) { return r.t; }).join(", "), "error"); return; }
    var sig = siguiente(v);
    if (!sig) return;
    var t = T(v);
    if (prev === "Diagnóstico" && !txt(v.diagnostico)) v.diagnostico = txt(t.diagnostico);
    if (prev === "Cotización") {
      t.autorizacion.fecha = t.autorizacion.fecha || ahora();
      t.autorizacion.registro = yo().username;
      if (sig === "Esperando Refacción") {
        t.pendientes = llegadas(v).concat(faltantes(v).map(function (f) {
          return { sku: f.sku, nombre: f.nombre, cantidad: f.cantidad, llego: false };
        }));
      }
    }
    if (prev === "En Reparación") {
      t.calidad = { por: yo().username, nombre: yo().nombre, fecha: ahora(), items: clon(t.qc) };
    }
    if (prev === "Listo") {
      t.entrega.fecha = ahora();
      t.entrega.por = yo().username;
      v.fechaEntrega = hoy();
    }
    v.estado = sig;
    t.bitacora.push(entrada("estado", { de: prev, a: sig }));
    var ok = await guardar(v, "Taller: " + v.folio + " a " + sig,
      "Servicio " + v.folio + " de " + prev + " a " + sig + " por " + yo().nombre);
    if (ok) aviso("Listo: la orden pasó a «" + sig + "».", "ok");
  }

  async function termine() {
    var v = clon(st.work), R = requisitos(v);
    var faltan = R.filter(function (r) { return !r.ok; });
    if (faltan.length) { aviso("Todavía falta: " + faltan.map(function (r) { return r.t; }).join(", "), "error"); return; }
    var t = T(v);
    t.terminado = { por: yo().username, nombre: yo().nombre, fecha: ahora() };
    t.qc = {};
    t.bitacora.push(entrada("termino", { estado: v.estado }));
    var ok = await guardar(v, "Taller: " + v.folio + " reparación terminada", "Terminó " + yo().nombre + "; falta control de calidad");
    if (ok) aviso("Reparación terminada. Ahora otra persona hace el control de calidad.", "ok");
  }

  async function regresarReparacion(nota) {
    var v = clon(st.work), t = T(v);
    t.bitacora.push(entrada("calidad_rechazada", { nota: nota, tecnico: (t.terminado || {}).username }));
    delete t.terminado;
    t.qc = {};
    var ok = await guardar(v, "Taller: " + v.folio + " calidad rechazada", nota + " — " + yo().nombre);
    if (ok) aviso("Regresó a reparación.", "ok");
  }

  // ---------------- regresar a una fase anterior ----------------
  // Fases a las que se puede regresar, de la más cercana a la más lejana.
  function fasesPrevias(v) {
    var i = ESTADOS.indexOf(v.estado), t = tl(v);
    if (i <= 0) return [];
    if (v.estado === "Entregado" && !esAdmin()) return []; // ya hay pago y firma: solo el Administrador
    var autorizo = (t.autorizacion || {}).respuesta === "autorizó";
    return ESTADOS.slice(0, i).filter(function (e) {
      if (e === "Esperando Refacción") return autorizo && (t.pendientes || []).length > 0;
      if (e === "En Reparación") return autorizo; // sin autorización no hay reparación a la cual volver
      return true;
    }).reverse();
  }
  function avisoFase(v, destino) {
    if (destino === "Listo") return "La orden se reabre. El pago y la firma quedan cargados para que los corrijas.";
    if (destino === "En Reparación") return "Habrá que presionar «Terminé» y hacer el control de calidad otra vez.";
    if (destino === "Esperando Refacción") return "Quita la marca de la pieza que en realidad falta.";
    return ESTADOS.indexOf(v.estado) > ESTADOS.indexOf("Cotización")
      ? "El cliente tendrá que autorizar la cotización otra vez, aunque ya la hubiera autorizado."
      : "";
  }

  async function regresarFase(destino, nota) {
    var v = clon(st.work), t = T(v), prev = v.estado, d = ESTADOS.indexOf(destino), antes = {};
    if (fasesPrevias(v).indexOf(destino) === -1) { aviso("No se puede regresar a «" + destino + "».", "error"); return; }

    // Lo que ya no vale se quita (queda anotado en la bitácora). Fotos, firma del
    // cliente, diagnóstico, piezas, mano de obra y trabajo realizado se conservan.
    if (prev === "Entregado") {
      var e = t.entrega || {};
      antes.entrega = { metodo: e.metodo, monto: e.monto, recibe: e.recibe, fecha: e.fecha };
      t.entregasPrevias = (t.entregasPrevias || []).concat([clon(e)]);
      delete v.fechaEntrega;
    }
    if (destino === "Listo") {
      if (t.entrega) { delete t.entrega.fecha; delete t.entrega.por; }
    } else {
      delete t.entrega;
      delete t.terminado;
      delete t.calidad;
      t.qc = {};
    }
    if (destino === "Esperando Refacción" && t.fechaLlegada && t.fechaLlegada < hoy()) delete t.fechaLlegada;
    if (d <= ESTADOS.indexOf("Cotización")) {
      var a = t.autorizacion || {};
      if (a.respuesta) {
        antes.autorizacion = { respuesta: a.respuesta, medio: a.medio, persona: a.persona, fecha: a.fecha };
        antes.total = Number(v.total) || 0;
      }
      delete t.autorizacion;
      delete t.fechaLlegada;
      t.pendientes = llegadas(v);
      t.instaladas = {};
    }
    // Para que el diagnóstico corregido se copie de nuevo a la hoja al avanzar.
    if (d <= ESTADOS.indexOf("Diagnóstico") && txt(v.diagnostico) === txt(t.diagnostico)) v.diagnostico = "";
    ESTADOS.slice(d).forEach(function (x) { delete t.inicio[x]; });

    v.estado = destino;
    t.bitacora.push(entrada("estado", { de: prev, a: destino, regreso: true, nota: nota, antes: antes }));
    var ok = await guardar(v, "Taller: " + v.folio + " regresó a " + destino,
      "Servicio " + v.folio + " regresó de " + prev + " a " + destino + " por " + yo().nombre + ". Motivo: " + nota);
    if (ok) aviso("La orden regresó a «" + destino + "».", "ok");
    else if (st.msg && /sin seguir los pasos/.test(st.msg.m || "")) {
      aviso("La base de datos todavía no permite regresar fases. El Administrador debe ejecutar otra vez taller-jit.sql en Supabase.", "error");
    }
  }

  async function empece() {
    var v = clon(st.work), t = T(v);
    t.inicio[v.estado] = { por: yo().username, nombre: yo().nombre, fecha: ahora() };
    t.bitacora.push(entrada("inicio", { estado: v.estado }));
    var ok = await guardar(v, "Taller: " + v.folio + " empezó " + v.estado, yo().nombre + " empezó " + v.estado);
    if (ok) aviso("Registrado: empezaste " + v.estado + ".", "ok");
  }

  async function enviarAlerta(motivo, nota) {
    var v = clon(st.work), t = T(v);
    t.alerta = { activa: true, motivo: motivo, nota: nota, por: yo().username, nombre: yo().nombre, fecha: ahora() };
    t.bitacora.push(entrada("alerta", { motivo: motivo, nota: nota }));
    var ok = await guardar(v, "ALERTA taller " + v.folio, motivo + (nota ? ": " + nota : "") + " — " + yo().nombre);
    if (ok) aviso("Alerta enviada. Aparece en rojo para todos hasta que alguien la resuelva.", "ok");
  }

  async function resolverAlerta() {
    var v = clon(st.work), t = T(v);
    if (!t.alerta) return;
    t.alerta.activa = false;
    t.alerta.resuelta = { por: yo().username, nombre: yo().nombre, fecha: ahora() };
    t.bitacora.push(entrada("resuelta", { motivo: t.alerta.motivo }));
    var ok = await guardar(v, "Alerta resuelta " + v.folio, t.alerta.motivo + " — resolvió " + yo().nombre);
    if (ok) aviso("Alerta resuelta.", "ok");
  }

  // ---------------- fotos ----------------
  function comprimir(file, max, calidad) {
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, max / Math.max(w, h));
        var c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * s));
        c.height = Math.max(1, Math.round(h * s));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        try { URL.revokeObjectURL(url); } catch (e) { /* nada */ }
        res(c.toDataURL("image/jpeg", calidad));
      };
      img.onerror = function () {
        try { URL.revokeObjectURL(url); } catch (e) { /* nada */ }
        rej(new Error("No se pudo leer la foto"));
      };
      img.src = url;
    });
  }

  async function cargarFotos(id) {
    if (st.fotos[id]) return;
    st.fotos[id] = {};
    try {
      var lista = await window.TVS_API("records.find", { collection: COL_FOTOS, field: "servicioId", value: id });
      var ref = (tl(registro(id) ? registro(id).value : {}).fotos) || {};
      (lista || []).forEach(function (r) {
        if (r.value && ref[r.value.tipo] === r.id) st.fotos[id][r.value.tipo] = r.value.img;
      });
    } catch (e) { /* sin fotos */ }
    if (st.sel === id) pintar();
  }

  async function subirFoto(k, file) {
    var rec = registro(st.sel);
    if (!rec || !file) return;
    st.busy = true; aviso("Subiendo foto…", "info");
    var data, creado;
    try {
      data = await comprimir(file, 1024, 0.6);
      creado = await window.TVS_API("records.create", {
        collection: COL_FOTOS,
        value: { servicioId: rec.id, folio: rec.value.folio, tipo: k, img: data, por: yo().username, fecha: ahora() },
        idempotency_key: "foto-" + rec.id + "-" + k + "-" + Date.now()
      });
    } catch (e) {
      st.busy = false; aviso(e.message || "No se pudo subir la foto", "error"); return;
    }
    st.busy = false;
    var v = clon(st.work), t = T(v), viejo = t.fotos[k];
    t.fotos[k] = creado.id;
    var ok = await guardar(v, null);
    if (ok) {
      st.fotos[rec.id] = st.fotos[rec.id] || {};
      st.fotos[rec.id][k] = data;
      if (viejo && viejo !== creado.id) {
        window.TVS_API("records.delete", { collection: COL_FOTOS, id: viejo }).catch(function () {});
      }
      aviso("Foto guardada.", "ok");
    }
  }

  // ---------------- WhatsApp ----------------
  function mensajeWa(v) {
    var n = primerNombre(v.clienteNombre), moto = txt(v.motoModelo + " " + (v.motoPlacas || "")), t = tl(v);
    var hola = "Hola" + (n ? " " + n : "") + ", le escribimos de TVS Iztacalco sobre su moto " + moto + " (folio " + v.folio + "). ";
    switch (v.estado) {
      case "Cotización":
        var piezas = (v.refacciones || []).map(function (r) { return r.cantidad + "× " + r.nombre; }).join(", ");
        return hola + "Diagnóstico: " + txt(t.diagnostico || v.diagnostico) + "." +
          (piezas ? " Piezas: " + piezas + "." : "") + " Total: " + dinero(v.total) +
          ". ¿Nos autoriza la reparación? Responda SÍ o NO.";
      case "Esperando Refacción":
        return hola + "Estamos esperando una pieza; llega aproximadamente el " + fechaDia(t.fechaLlegada) + ". Le avisamos en cuanto esté lista.";
      case "Listo":
        return hola + "Su moto ya está lista para entregar. Total: " + dinero(v.total) + ". Lo esperamos.";
      default:
        return hola + "Su moto está en: " + v.estado + ".";
    }
  }
  function linkWa(v) {
    var tel = telefonoWa(v.clienteTelefono);
    if (!tel) return "";
    var msg = mensajeWa(v);
    if (st && st.sel) msg += "\n\nVea cómo va su moto en cualquier momento: " + urlSeguimiento(st.sel);
    return "https://wa.me/" + tel + "?text=" + encodeURIComponent(msg);
  }
  // Mensaje solo con el enlace de seguimiento (botón «📱 Seguimiento»).
  function linkWaSeguimiento(v, id) {
    var tel = telefonoWa(v.clienteTelefono);
    if (!tel || !id) return "";
    var n = primerNombre(v.clienteNombre), moto = txt(v.motoModelo + " " + (v.motoPlacas || ""));
    var msg = "Hola" + (n ? " " + n : "") + ", le escribimos de TVS Iztacalco. Aquí puede ver en todo momento cómo va su moto " +
      moto + " (folio " + v.folio + "): " + urlSeguimiento(id);
    return "https://wa.me/" + tel + "?text=" + encodeURIComponent(msg);
  }

  // ---------------- etiqueta QR ----------------
  function urlOrden(folio) {
    return location.origin + location.pathname + location.search + "#taller/" + encodeURIComponent(folio);
  }
  // Página pública para el cliente (seguimiento.html). Lleva el id interno de la
  // orden, que no se puede adivinar; el folio solo no abre nada.
  function urlSeguimiento(id) {
    try { return new URL("seguimiento.html#" + id, location.href).href; }
    catch (e) { return location.origin + location.pathname.replace(/[^/]*$/, "") + "seguimiento.html#" + id; }
  }
  function svgQR(texto) {
    if (typeof window.qrcode !== "function") return "";
    var q = window.qrcode(0, "M");
    q.addData(texto);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }
  function imprimirEtiqueta(v, id) {
    var svg = svgQR(urlOrden(v.folio));
    var svgCli = id ? svgQR(urlSeguimiento(id)) : "";
    if (!svg) { aviso("Recarga la página (falta qrcode-generator.js)", "error"); return; }
    var viejo = document.getElementById("tvtj-etq");
    if (viejo) viejo.remove();
    var d = document.createElement("div");
    d.id = "tvtj-etq";
    d.innerHTML = '<div class="tvtj-etq-par">' +
      '<div class="tvtj-etq-box">' +
        (svgCli ? '<div class="tvtj-etq-tag">Para la llave · taller</div>' : "") +
        '<div class="tvtj-etq-folio">' + esc(v.folio) + "</div>" +
        '<div class="tvtj-etq-qr">' + svg + "</div>" +
        '<div class="tvtj-etq-moto">' + esc(v.motoModelo) + " · " + esc(v.motoPlacas || "sin placas") + "</div>" +
        '<div class="tvtj-etq-cli">' + esc(v.clienteNombre) + "</div>" +
        '<div class="tvtj-etq-prom">Promesa: ' + esc(fechaDia(v.fechaPromesa)) + "</div>" +
        '<div class="tvtj-etq-pie">Escanea con el celular para abrir la orden</div>' +
      "</div>" +
      (svgCli ?
        '<div class="tvtj-etq-corte" aria-hidden="true">✂</div>' +
        '<div class="tvtj-etq-box">' +
          '<div class="tvtj-etq-tag">Para el cliente</div>' +
          '<div class="tvtj-etq-titulo">Sigue tu moto</div>' +
          '<div class="tvtj-etq-qr">' + svgCli + "</div>" +
          '<div class="tvtj-etq-moto">' + esc(v.motoModelo) + " · " + esc(v.motoPlacas || "sin placas") + "</div>" +
          "<div>Folio <b>" + esc(v.folio) + "</b></div>" +
          '<div class="tvtj-etq-prom">Entrega estimada: ' + esc(fechaDia(v.fechaPromesa)) + "</div>" +
          '<div class="tvtj-etq-pie">Escanea con la cámara de tu celular para ver en qué paso va tu servicio. · TVS Iztacalco</div>' +
        "</div>" : "") +
      "</div>";
    document.body.appendChild(d);
    document.body.classList.add("tvtj-imprimiendo");
    var limpio = false;
    function limpiar() {
      if (limpio) return;
      limpio = true;
      document.body.classList.remove("tvtj-imprimiendo");
      if (d.parentNode) d.parentNode.removeChild(d);
      window.removeEventListener("afterprint", limpiar);
    }
    window.addEventListener("afterprint", limpiar);
    setTimeout(function () {
      try { window.print(); } catch (e) { /* nada */ }
      setTimeout(limpiar, 1500);
    }, 50);
  }

  // ---------------- firma ----------------
  function abrirFirma(destino) {
    st.modal = { tipo: "firma", destino: destino };
    pintar();
    var c = st.el.querySelector(".tvtj-firma-canvas");
    if (!c) return;
    var ctx2 = c.getContext("2d"), dibujando = false, ultimo = null;
    ctx2.lineWidth = 3; ctx2.lineCap = "round"; ctx2.lineJoin = "round"; ctx2.strokeStyle = "#111";
    ctx2.fillStyle = "#fff"; ctx2.fillRect(0, 0, c.width, c.height);
    st.modal.vacia = true;
    function punto(e) {
      var r = c.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (c.width / r.width), y: (e.clientY - r.top) * (c.height / r.height) };
    }
    c.addEventListener("pointerdown", function (e) {
      dibujando = true; ultimo = punto(e); st.modal.vacia = false;
      try { c.setPointerCapture(e.pointerId); } catch (x) { /* nada */ }
      e.preventDefault();
    });
    c.addEventListener("pointermove", function (e) {
      if (!dibujando) return;
      var p = punto(e);
      ctx2.beginPath(); ctx2.moveTo(ultimo.x, ultimo.y); ctx2.lineTo(p.x, p.y); ctx2.stroke();
      ultimo = p; e.preventDefault();
    });
    function fin() { dibujando = false; }
    c.addEventListener("pointerup", fin);
    c.addEventListener("pointercancel", fin);
    c.addEventListener("pointerleave", fin);
  }
  async function guardarFirma() {
    var c = st.el.querySelector(".tvtj-firma-canvas");
    if (!c || st.modal.vacia) { aviso("Primero firma en el recuadro.", "error"); return; }
    var data = c.toDataURL("image/png");
    var v = clon(st.work), t = T(v);
    if (st.modal.destino === "cliente") {
      v.deslinde = v.deslinde || { inventario: {}, gasolina: "", checklist: {}, condicionesGenerales: "", firmaAsesor: "" };
      v.deslinde.firmaCliente = data;
      v.deslinde.fechaFirma = ahora();
    } else {
      t.entrega = t.entrega || {};
      t.entrega.firma = data;
    }
    st.modal = null;
    var ok = await guardar(v, null);
    if (ok) aviso("Firma guardada.", "ok");
  }

  // ---------------- avisos ----------------
  function aviso(m, tipo) {
    st.msg = { m: m, tipo: tipo || "info", n: Date.now() };
    pintarAviso();
    var n = st.msg.n;
    if (tipo !== "error") setTimeout(function () { if (st && st.msg && st.msg.n === n) { st.msg = null; pintarAviso(); } }, 3500);
  }
  function pintarAviso() {
    if (!st || !st.el) return;
    var z = st.el.querySelector(".tvtj-aviso");
    if (!z) return;
    if (!st.msg) { z.className = "tvtj-aviso"; z.innerHTML = ""; return; }
    z.className = "tvtj-aviso tvtj-aviso-" + st.msg.tipo + " tvtj-aviso-on";
    z.innerHTML = '<span>' + esc(st.msg.m) + '</span><button data-a="cerrar-aviso" aria-label="Cerrar">×</button>';
  }

  // ---------------- pintar ----------------
  function semaforo(v) {
    if (v.estado === "Entregado") return { c: "gris", t: "Entregada" };
    var p = String(v.fechaPromesa || "").slice(0, 10), h = hoy();
    if (!p) return { c: "gris", t: "Sin promesa" };
    if (p < h) return { c: "rojo", t: "Vencida: " + fechaDia(p) };
    if (p === h) return { c: "ambar", t: "Promesa hoy" };
    return { c: "verde", t: "Promesa " + fechaDia(p) };
  }

  function filtrados() {
    var me = yo().username, q = txt(st.buscar).toLowerCase();
    return st.servicios.filter(function (r) {
      var v = r.value || {}, t = tl(v);
      if (st.filtro === "activas" && v.estado === "Entregado") return false;
      if (st.filtro === "mias" && (!t.tecnico || t.tecnico.username !== me || v.estado === "Entregado")) return false;
      if (st.filtro === "alerta" && !(t.alerta && t.alerta.activa)) return false;
      if (st.filtro === "listas" && v.estado !== "Listo") return false;
      if (q) {
        var h = [v.folio, v.clienteNombre, v.motoModelo, v.motoPlacas, t.tecnico && t.tecnico.nombre].join(" ").toLowerCase();
        if (h.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(function (a, b) {
      var ta = tl(a.value), tb = tl(b.value);
      var aa = ta.alerta && ta.alerta.activa ? 0 : 1, ab = tb.alerta && tb.alerta.activa ? 0 : 1;
      if (aa !== ab) return aa - ab;
      return String(a.value.fechaPromesa || "9").localeCompare(String(b.value.fechaPromesa || "9"));
    });
  }

  function htmlLista() {
    var me = yo().username, todos = st.servicios;
    function cuenta(f) {
      return todos.filter(function (r) {
        var v = r.value || {}, t = tl(v);
        if (f === "activas") return v.estado !== "Entregado";
        if (f === "mias") return t.tecnico && t.tecnico.username === me && v.estado !== "Entregado";
        if (f === "alerta") return t.alerta && t.alerta.activa;
        if (f === "listas") return v.estado === "Listo";
        return true;
      }).length;
    }
    var chips = [["activas", "En taller"], ["mias", "Mis motos"], ["alerta", "Con alerta"], ["listas", "Listas"], ["todas", "Todas"]]
      .map(function (c) {
        return '<button class="tvtj-chip' + (st.filtro === c[0] ? " tvtj-chip-on" : "") + (c[0] === "alerta" && cuenta("alerta") ? " tvtj-chip-alerta" : "") +
          '" data-a="filtro" data-f="' + c[0] + '">' + c[1] + " <b>" + cuenta(c[0]) + "</b></button>";
      }).join("");
    var lista = filtrados();
    var cards = lista.map(function (r) {
      var v = r.value || {}, t = tl(v), s = semaforo(v), al = t.alerta && t.alerta.activa;
      return '<button class="tvtj-card' + (al ? " tvtj-card-alerta" : "") + '" data-a="abrir" data-id="' + esc(r.id) + '">' +
        '<div class="tvtj-card-top"><span class="tvtj-mono">' + esc(v.folio) + '</span><span class="tvtj-pill tvtj-e-' + ESTADOS.indexOf(v.estado) + '">' + esc(v.estado) + "</span></div>" +
        '<div class="tvtj-card-moto">' + esc(v.motoModelo) + ' <span class="tvtj-dim">' + esc([v.motoColor, v.motoPlacas].filter(Boolean).join(" · ")) + "</span></div>" +
        '<div class="tvtj-dim">' + esc(v.clienteNombre) + " · " + esc(v.tipoServicio || "") + "</div>" +
        '<div class="tvtj-card-pie"><span class="tvtj-sem tvtj-sem-' + s.c + '">' + esc(s.t) + "</span>" +
        "<span>" + (t.tecnico ? "🔧 " + esc(t.tecnico.nombre) : '<span class="tvtj-dim">Sin técnico</span>') + "</span></div>" +
        (al ? '<div class="tvtj-card-al">⚠ ' + esc(t.alerta.motivo) + (t.alerta.nota ? ": " + esc(t.alerta.nota) : "") + "</div>" : "") +
        "</button>";
    }).join("");
    if (!cards) cards = '<div class="tvtj-vacio">No hay motos en esta lista.</div>';
    return '<div class="tvtj-head">' +
        '<div><div class="tvtj-title">🔧 Modo Taller</div><div class="tvtj-dim">@' + esc(me) + " · cada paso con su candado</div></div>" +
        '<button class="tvtj-x" data-a="cerrar" aria-label="Cerrar">×</button></div>' +
      '<input class="tvtj-input tvtj-buscar" data-a="buscar" placeholder="Buscar folio, placas, cliente, técnico…" value="' + esc(st.buscar) + '">' +
      '<div class="tvtj-chips">' + chips + "</div>" +
      '<div class="tvtj-grid">' + cards + "</div>";
  }

  function htmlProgreso(v) {
    var i = ESTADOS.indexOf(v.estado), visitados = {};
    (tl(v).bitacora || []).forEach(function (b) { if (b.t === "estado") { visitados[b.de] = 1; visitados[b.a] = 1; } });
    return '<div class="tvtj-prog">' + ESTADOS.map(function (e, j) {
      var cls = j < i ? (visitados[e] || e !== "Esperando Refacción" ? "hecho" : "saltado") : j === i ? "actual" : "";
      return '<div class="tvtj-prog-p ' + cls + '"><span>' + (j < i && cls === "hecho" ? "✓" : j + 1) + "</span><small>" + esc(CORTO[e]) + "</small></div>";
    }).join("") + "</div>";
  }

  function chk(nombre, on, etiqueta, extra) {
    return '<label class="tvtj-check"><input type="checkbox" data-c="' + nombre + '"' + (extra || "") + (on ? " checked" : "") + "><span>" + etiqueta + "</span></label>";
  }

  function htmlPaso(v) {
    var t = tl(v), h = "";
    var fotos = st.fotos[st.sel] || {};
    switch (v.estado) {
      case "Recepción":
        var opts = '<option value="">— Elegir técnico —</option>' + (st.usuarios || []).filter(function (u) {
          return u.value && u.value.estado !== "Inactivo";
        }).map(function (u) {
          var x = u.value;
          return '<option value="' + esc(x.username) + '"' + (t.tecnico && t.tecnico.username === x.username ? " selected" : "") + ">" +
            esc(x.nombre) + " (@" + esc(x.username) + " · " + esc(x.rol) + ")</option>";
        }).join("");
        h += '<div class="tvtj-campo"><label>Técnico</label><select class="tvtj-input" data-c="tecnico">' + opts + "</select></div>";
        h += '<div class="tvtj-fila2"><div class="tvtj-campo"><label>Kilometraje de entrada</label><input class="tvtj-input" type="number" inputmode="numeric" min="0" data-c="km" value="' + esc(Number(v.motoKm) || "") + '"></div>';
        h += '<div class="tvtj-campo"><label>Gasolina</label><div class="tvtj-seg">' + GASOLINA.map(function (g) {
          var on = t.gasolinaRevisada && v.deslinde && v.deslinde.gasolina === g;
          return '<button data-a="gasolina" data-g="' + g + '" class="' + (on ? "on" : "") + '">' + g + "</button>";
        }).join("") + "</div></div></div>";
        h += '<div class="tvtj-campo"><label>Fotos de la moto (con la cámara del celular)</label><div class="tvtj-fotos">' + FOTOS.map(function (f) {
          var tiene = (t.fotos || {})[f.k], img = fotos[f.k];
          return '<label class="tvtj-foto' + (tiene ? " ok" : "") + '">' +
            (img ? '<img src="' + img + '" alt="">' : '<span class="tvtj-foto-ico">' + (tiene ? "✓" : "📷") + "</span>") +
            "<small>" + f.t + "</small>" +
            '<input type="file" accept="image/*" capture="environment" data-foto="' + f.k + '" hidden></label>';
        }).join("") + "</div></div>";
        var inv = (v.deslinde && v.deslinde.inventario) || {};
        h += '<div class="tvtj-campo"><label>El cliente deja</label><div class="tvtj-checks">' +
          chk("inv-casco", inv.casco, "Casco") + chk("inv-herramientas", inv.herramientas, "Herramientas") +
          chk("inv-documentos", inv.documentos, "Documentos") + "</div></div>";
        var firma = v.deslinde && v.deslinde.firmaCliente;
        h += '<div class="tvtj-campo"><label>Firma del cliente (hoja de deslinde)</label>' +
          (firma ? '<div class="tvtj-firma-ok"><img src="' + firma + '" alt="Firma"><button class="tvtj-btn2" data-a="firma" data-d="cliente">Volver a firmar</button></div>'
            : '<button class="tvtj-btn2" data-a="firma" data-d="cliente">✍ Firmar ahora</button>') + "</div>";
        break;

      case "Diagnóstico":
        h += botonEmpece(v);
        h += '<div class="tvtj-campo"><label>¿Qué tiene la moto? (diagnóstico del técnico)</label><textarea class="tvtj-input" rows="3" data-c="diagnostico" placeholder="Ej. balatas delanteras gastadas al 90%, cadena estirada">' + esc(t.diagnostico || "") + "</textarea></div>";
        h += htmlPiezas(v, true);
        h += '<div class="tvtj-checks">' + chk("sinPiezas", t.sinPiezas, "No requiere piezas") + "</div>";
        break;

      case "Cotización":
        h += htmlPiezas(v, false);
        h += '<div class="tvtj-fila2"><div class="tvtj-campo"><label>Mano de obra $</label><input class="tvtj-input" type="number" inputmode="decimal" min="0" data-c="manoObra" value="' + esc(Number(v.manoObra) || "") + '"></div>' +
          '<div class="tvtj-campo"><label>Total</label><div class="tvtj-total" data-z="total">' + dinero(v.total) + "</div></div></div>";
        var wa = linkWa(v);
        h += wa ? '<a class="tvtj-btn2 tvtj-wa" href="' + esc(wa) + '" target="_blank" rel="noopener">💬 Mandar cotización por WhatsApp</a>'
          : '<div class="tvtj-dim">Sin teléfono válido del cliente para WhatsApp.</div>';
        var a = t.autorizacion || {};
        h += '<div class="tvtj-campo"><label>Respuesta del cliente</label><div class="tvtj-seg tvtj-seg-grande">' +
          '<button data-a="respuesta" data-r="autorizó" class="' + (a.respuesta === "autorizó" ? "on" : "") + '">✓ Autorizó</button>' +
          '<button data-a="respuesta" data-r="rechazó" class="' + (a.respuesta === "rechazó" ? "on rojo" : "") + '">✕ Rechazó</button></div></div>';
        h += '<div class="tvtj-fila2"><div class="tvtj-campo"><label>¿Cómo respondió?</label><select class="tvtj-input" data-c="medio"><option value="">—</option>' +
          MEDIOS.map(function (m) { return "<option" + (a.medio === m ? " selected" : "") + ">" + m + "</option>"; }).join("") + "</select></div>" +
          '<div class="tvtj-campo"><label>¿Quién respondió?</label><input class="tvtj-input" data-c="persona" value="' + esc(a.persona || "") + '" placeholder="Nombre"></div></div>';
        var falt = faltantes(v);
        if (falt.length && a.respuesta !== "rechazó") {
          h += '<div class="tvtj-nota">Faltan piezas en inventario: ' + falt.map(function (f) {
            return esc(f.cantidad + "× " + f.nombre + " (hay " + f.stock + ")");
          }).join(", ") + ". La moto pasará a «Esperando Refacción».</div>";
          h += '<div class="tvtj-campo"><label>¿Cuándo llegan las piezas? (fecha estimada)</label><input class="tvtj-input" type="date" data-c="fechaLlegada" value="' + esc(t.fechaLlegada || "") + '"></div>';
        }
        break;

      case "Esperando Refacción":
        h += '<div class="tvtj-campo"><label>Llegada estimada de la pieza</label><input class="tvtj-input" type="date" data-c="fechaLlegada" value="' + esc(t.fechaLlegada || "") + '"></div>';
        h += '<div class="tvtj-checks tvtj-checks-col">' + (t.pendientes || []).map(function (p, i) {
          return chk("llego-" + i, p.llego, "Llegó " + esc(p.cantidad + "× " + p.nombre));
        }).join("") + "</div>";
        var wa2 = linkWa(v);
        if (wa2) h += '<a class="tvtj-btn2 tvtj-wa" href="' + esc(wa2) + '" target="_blank" rel="noopener">💬 Avisar al cliente que esperamos la pieza</a>';
        break;

      case "En Reparación":
        if (!t.terminado) {
          h += botonEmpece(v);
          if ((v.refacciones || []).length) {
            h += '<div class="tvtj-campo"><label>Piezas instaladas</label><div class="tvtj-checks tvtj-checks-col">' +
              (v.refacciones || []).map(function (r, i) {
                return chk("inst-" + i, (t.instaladas || {})[i], esc(r.cantidad + "× " + r.nombre));
              }).join("") + "</div></div>";
          }
          h += '<div class="tvtj-campo"><label>Trabajo realizado</label><textarea class="tvtj-input" rows="3" data-c="trabajo" placeholder="Ej. cambio de balatas delanteras y ajuste de cadena">' + esc(t.trabajo || "") + "</textarea></div>";
        } else {
          h += '<div class="tvtj-nota">Terminó <b>' + esc(t.terminado.nombre) + "</b> · " + esc(fechaCorta(t.terminado.fecha)) +
            "<br>Control de calidad: lo hace alguien distinto al técnico.</div>";
          h += '<div class="tvtj-checks tvtj-checks-col">' + QC.map(function (q) { return chk("qc-" + q.k, (t.qc || {})[q.k], q.t); }).join("") + "</div>";
          h += '<button class="tvtj-btn2 tvtj-btn-rojo" data-a="regresar">↩ No pasa calidad: regresar a reparación</button>';
        }
        break;

      case "Listo":
        var wa3 = linkWa(v);
        if (wa3) h += '<a class="tvtj-btn2 tvtj-wa" href="' + esc(wa3) + '" target="_blank" rel="noopener">💬 Avisar al cliente que ya está lista</a>';
        var en = t.entrega || {};
        h += '<div class="tvtj-nota">Total de la orden: <b>' + dinero(v.total) + "</b>" +
          ((t.autorizacion || {}).respuesta === "rechazó" ? " · El cliente rechazó la cotización: se entrega sin reparar." : "") + "</div>";
        h += '<div class="tvtj-fila2"><div class="tvtj-campo"><label>Forma de pago</label><select class="tvtj-input" data-c="metodo"><option value="">—</option>' +
          PAGOS.map(function (p) { return "<option" + (en.metodo === p ? " selected" : "") + ">" + p + "</option>"; }).join("") + "</select></div>" +
          '<div class="tvtj-campo"><label>Monto cobrado $</label><input class="tvtj-input" type="number" inputmode="decimal" min="0" data-c="monto" value="' + esc(en.monto == null ? "" : en.monto) + '"></div></div>';
        h += '<div class="tvtj-fila2"><div class="tvtj-campo"><label>¿Quién recoge?</label><input class="tvtj-input" data-c="recibe" value="' + esc(en.recibe || "") + '" placeholder="Nombre"></div>' +
          '<div class="tvtj-campo"><label>Km de salida (opcional)</label><input class="tvtj-input" type="number" inputmode="numeric" data-c="kmSalida" value="' + esc(en.kmSalida || "") + '"></div></div>';
        h += '<div class="tvtj-campo"><label>Firma de quien recoge</label>' +
          (en.firma ? '<div class="tvtj-firma-ok"><img src="' + en.firma + '" alt="Firma"><button class="tvtj-btn2" data-a="firma" data-d="entrega">Volver a firmar</button></div>'
            : '<button class="tvtj-btn2" data-a="firma" data-d="entrega">✍ Firmar ahora</button>') + "</div>";
        break;

      case "Entregado":
        var e2 = t.entrega || {};
        h += '<div class="tvtj-nota">Entregada el ' + esc(fechaCorta(e2.fecha) || v.fechaEntrega || "") +
          (e2.recibe ? " a " + esc(e2.recibe) : "") + (e2.metodo ? " · " + esc(e2.metodo) + " " + dinero(e2.monto) : "") + ".</div>";
        break;
    }
    return h;
  }

  function botonEmpece(v) {
    var ini = (tl(v).inicio || {})[v.estado];
    if (ini) return '<div class="tvtj-nota">▶ Empezó ' + esc(ini.nombre) + " · " + esc(fechaCorta(ini.fecha)) + "</div>";
    return '<button class="tvtj-btn2 tvtj-btn-verde" data-a="empece">▶ Empecé</button>';
  }

  function htmlPiezas(v, editable) {
    var h = '<div class="tvtj-campo"><label>Piezas' + (editable ? " necesarias" : "") + "</label>";
    var filas = (v.refacciones || []).map(function (r, i) {
      var s = stockDe(r.sku), falta = (Number(r.cantidad) || 1) > s;
      return '<div class="tvtj-pieza"><div><div>' + esc(r.nombre) + '</div><small class="' + (falta ? "tvtj-rojo" : "tvtj-dim") + '">' +
        esc(r.sku || "") + " · stock " + s + (falta ? " · FALTA" : "") + " · " + dinero(r.precio) + "</small></div>" +
        (editable ? '<div class="tvtj-cant"><button data-a="menos" data-i="' + i + '">−</button><b>' + esc(r.cantidad) + '</b><button data-a="mas" data-i="' + i + '">+</button><button data-a="quitar" data-i="' + i + '" aria-label="Quitar">🗑</button></div>'
          : "<b>" + esc(r.cantidad) + "×</b>") + "</div>";
    }).join("");
    h += filas || '<div class="tvtj-dim">Sin piezas.</div>';
    if (editable) {
      h += '<input class="tvtj-input" data-a="buscar-pieza" placeholder="Buscar pieza en inventario (nombre o código)…" value="' + esc(st.buscarPieza || "") + '">';
      h += '<div class="tvtj-sugerencias" data-z="sugerencias">' + htmlSugerencias() + "</div>";
      h += '<button class="tvtj-btn2 tvtj-pieza-nueva" data-a="pieza-nueva">+ Pieza nueva (no está en inventario)</button>';
    }
    return h + "</div>";
  }

  function htmlSugerencias() {
    var q = txt(st.buscarPieza).toLowerCase();
    if (q.length < 2) return "";
    var res = st.productos.filter(function (p) {
      var v = p.value || {};
      if (v.categoria === "motos") return false;
      return (String(v.nombre || "") + " " + String(v.sku || "")).toLowerCase().indexOf(q) !== -1;
    }).slice(0, 8);
    if (!res.length) return '<div class="tvtj-dim">No está en el inventario. Si se va a comprar, usa «+ Pieza nueva».</div>';
    return res.map(function (p) {
      var v = p.value;
      return '<button class="tvtj-sug" data-a="agregar" data-id="' + esc(p.id) + '"><span>' + esc(v.nombre) + '</span><small>' +
        esc(v.sku) + " · stock " + esc(v.stock) + " · " + dinero(v.precio) + "</small></button>";
    }).join("");
  }

  function htmlReqs(v) {
    var R = requisitos(v), ac = accion(v);
    if (!ac) return "";
    var faltan = R.filter(function (r) { return !r.ok; }).length;
    var lista = R.map(function (r) {
      return '<li class="' + (r.ok ? "ok" : "no") + '"><span>' + (r.ok ? "✓" : "✕") + "</span>" + esc(r.t) + "</li>";
    }).join("");
    return '<div class="tvtj-candado"><div class="tvtj-candado-t">' + (faltan ? "🔒 Para avanzar falta" : "🔓 Todo listo para avanzar") + "</div><ul>" + lista + "</ul></div>" +
      '<button class="tvtj-go" data-a="' + (ac.tipo === "termine" ? "termine" : "avanzar") + '"' + (faltan || st.busy ? " disabled" : "") + ">" +
      (faltan ? "Faltan " + faltan + (faltan === 1 ? " cosa" : " cosas") : esc(ac.label)) + "</button>";
  }

  function htmlBitacora(v) {
    var b = (tl(v).bitacora || []).slice().reverse();
    if (!b.length) return "";
    var DESC = {
      estado: function (e) {
        if (!e.regreso) return esc(e.de) + " → <b>" + esc(e.a) + "</b>";
        var x = e.antes || {}, au = x.autorizacion, en = x.entrega;
        return "↩ Regresó de " + esc(e.de) + " a <b>" + esc(e.a) + "</b>" + (e.nota ? ": " + esc(e.nota) : "") +
          (au ? '<div class="tvtj-dim">Antes: el cliente ' + esc(au.respuesta) + " " + dinero(x.total) +
            (au.persona ? " (" + esc(au.persona) + (au.medio ? ", " + esc(au.medio) : "") + ")" : "") + "</div>" : "") +
          (en ? '<div class="tvtj-dim">Antes: entregada' + (en.recibe ? " a " + esc(en.recibe) : "") +
            (en.metodo ? ", " + esc(en.metodo) + " " + dinero(en.monto) : "") + "</div>" : "");
      },
      inicio: function (e) { return "▶ Empezó " + esc(e.estado); },
      termino: function () { return "Terminó la reparación"; },
      calidad_rechazada: function (e) { return "↩ No pasó calidad" + (e.nota ? ": " + esc(e.nota) : ""); },
      alerta: function (e) { return '<span class="tvtj-rojo">⚠ ' + esc(e.motivo) + (e.nota ? ": " + esc(e.nota) : "") + "</span>"; },
      resuelta: function (e) { return "✓ Alerta resuelta (" + esc(e.motivo) + ")"; }
    };
    return '<details class="tvtj-bit"><summary>Bitácora (' + b.length + ")</summary><ul>" + b.map(function (e) {
      var f = DESC[e.t] || function () { return esc(e.t); };
      return "<li><small>" + esc(fechaCorta(e.fecha)) + " · @" + esc(e.por) + "</small><div>" + f(e) + "</div></li>";
    }).join("") + "</ul></details>";
  }

  function htmlDetalle() {
    var rec = registro(st.sel);
    if (!rec) return '<div class="tvtj-vacio">No se encontró la orden.</div>';
    var v = st.work, t = tl(v), s = semaforo(v), al = t.alerta && t.alerta.activa;
    var h = '<div class="tvtj-head"><button class="tvtj-back" data-a="volver">← Lista</button>' +
      '<div class="tvtj-head-c"><div class="tvtj-title tvtj-mono">' + esc(v.folio) + '</div><div class="tvtj-dim">' + esc(v.motoModelo) + (v.motoColor ? " · " + esc(v.motoColor) : "") + " · " + esc(v.motoPlacas || "sin placas") + "</div></div>" +
      '<button class="tvtj-x" data-a="cerrar" aria-label="Cerrar">×</button></div>';
    h += htmlProgreso(v);
    if (al) {
      h += '<div class="tvtj-alerta"><div><b>⚠ ' + esc(t.alerta.motivo) + "</b>" + (t.alerta.nota ? "<div>" + esc(t.alerta.nota) + "</div>" : "") +
        "<small>@" + esc(t.alerta.por) + " · " + esc(fechaCorta(t.alerta.fecha)) + '</small></div><button class="tvtj-btn2" data-a="resolver">Ya se resolvió</button></div>';
    }
    h += '<div class="tvtj-info"><div><small>Cliente</small><b>' + esc(v.clienteNombre) + "</b>" + (v.clienteTelefono ? ' <span class="tvtj-dim">' + esc(v.clienteTelefono) + "</span>" : "") + "</div>" +
      "<div><small>Servicio</small><b>" + esc(v.tipoServicio || "") + "</b></div>" +
      '<div><small>Promesa</small><span class="tvtj-sem tvtj-sem-' + s.c + '">' + esc(s.t) + "</span></div>" +
      "<div><small>Técnico</small><b>" + (t.tecnico ? esc(t.tecnico.nombre) : "—") + "</b></div>" +
      (v.descripcionProblema ? '<div class="tvtj-info-full"><small>El cliente reporta</small>' + esc(v.descripcionProblema) + "</div>" : "") + "</div>";
    h += '<div class="tvtj-paso"><div class="tvtj-paso-t">Paso actual: <b>' + esc(v.estado) + '</b></div><div class="tvtj-dim">' + esc(QUE_HACER[v.estado] || "") + "</div>";
    h += '<div class="tvtj-paso-body">' + htmlPaso(v) + "</div>";
    h += '<div data-z="reqs">' + htmlReqs(v) + "</div></div>";
    h += '<div class="tvtj-acc">' +
      (v.estado !== "Entregado" && !al ? '<button class="tvtj-btn2 tvtj-btn-rojo" data-a="falta">⚠ Me falta algo</button>' : "") +
      (fasesPrevias(v).length ? '<button class="tvtj-btn2" data-a="fase">↩ Regresar de fase</button>' : "") +
      '<button class="tvtj-btn2" data-a="etiqueta">🏷 Etiqueta QR</button>' +
      '<button class="tvtj-btn2" data-a="seguimiento">📱 Seguimiento cliente</button>' +
      (st.dirty ? '<button class="tvtj-btn2" data-a="guardar">💾 Guardar avance</button>' : "") +
      "</div>";
    h += htmlBitacora(v);
    return h;
  }

  function htmlModal() {
    var m = st.modal;
    if (!m) return "";
    if (m.tipo === "falta") {
      return '<div class="tvtj-modal"><div class="tvtj-modal-c"><div class="tvtj-title">⚠ ¿Qué te falta?</div>' +
        '<div class="tvtj-seg tvtj-seg-col">' + MOTIVOS.map(function (x) {
          return '<button data-a="motivo" data-m="' + esc(x) + '" class="' + (m.motivo === x ? "on" : "") + '">' + esc(x) + "</button>";
        }).join("") + "</div>" +
        '<textarea class="tvtj-input" rows="2" data-c="nota-alerta" placeholder="Detalle (opcional): qué pieza, qué herramienta…">' + esc(m.nota || "") + "</textarea>" +
        '<div class="tvtj-modal-b"><button class="tvtj-btn2" data-a="modal-cerrar">Cancelar</button><button class="tvtj-go tvtj-go-rojo" data-a="enviar-alerta"' + (m.motivo ? "" : " disabled") + ">Enviar alerta</button></div></div></div>";
    }
    if (m.tipo === "firma") {
      return '<div class="tvtj-modal"><div class="tvtj-modal-c"><div class="tvtj-title">✍ ' + (m.destino === "cliente" ? "Firma del cliente" : "Firma de quien recoge") + "</div>" +
        (m.destino === "cliente" ? '<div class="tvtj-dim tvtj-legal">El cliente acepta las condiciones de la hoja de deslinde de TVS Iztacalco sobre el estado en que deja la moto.</div>' : "") +
        '<canvas class="tvtj-firma-canvas" width="900" height="300"></canvas>' +
        '<div class="tvtj-modal-b"><button class="tvtj-btn2" data-a="modal-cerrar">Cancelar</button><button class="tvtj-btn2" data-a="firma-limpiar">Borrar</button><button class="tvtj-go" data-a="firma-guardar">Guardar firma</button></div></div></div>';
    }
    if (m.tipo === "seguimiento") {
      var u = urlSeguimiento(st.sel), qr = svgQR(u), v = st.work || {}, waS = linkWaSeguimiento(v, st.sel);
      return '<div class="tvtj-modal"><div class="tvtj-modal-c"><div class="tvtj-title">📱 Seguimiento para el cliente</div>' +
        '<div class="tvtj-dim">Que el cliente escanee este código con la cámara de su celular. Verá en qué paso va su moto y la fecha estimada de entrega, sin contraseña.</div>' +
        (qr ? '<div class="tvtj-qr-cli">' + qr + "</div>" : "") +
        '<input class="tvtj-input tvtj-link-cli" readonly value="' + esc(u) + '" aria-label="Enlace de seguimiento">' +
        '<div class="tvtj-seg-cli-b">' +
          '<button class="tvtj-btn2" data-a="seg-copiar">📋 Copiar enlace</button>' +
          (waS ? '<a class="tvtj-btn2 tvtj-wa" href="' + esc(waS) + '" target="_blank" rel="noopener">💬 Enviar por WhatsApp</a>'
            : '<span class="tvtj-dim">Sin teléfono válido del cliente para WhatsApp.</span>') +
          '<a class="tvtj-btn2" href="' + esc(u) + '" target="_blank" rel="noopener">👁 Ver como cliente</a>' +
          '<button class="tvtj-btn2" data-a="etiqueta">🖨 Imprimir talón</button>' +
        "</div>" +
        '<div class="tvtj-modal-b"><button class="tvtj-btn2" data-a="modal-cerrar">Cerrar</button></div></div></div>';
    }
    if (m.tipo === "fase") {
      var w = st.work || {}, avF = m.destino ? avisoFase(w, m.destino) : "";
      return '<div class="tvtj-modal"><div class="tvtj-modal-c"><div class="tvtj-title">↩ ¿A qué fase regresa?</div>' +
        '<div class="tvtj-dim">Ahora está en <b>' + esc(w.estado) + "</b>. Se conservan fotos, firma, diagnóstico, piezas y mano de obra.</div>" +
        '<div class="tvtj-seg tvtj-seg-col">' + fasesPrevias(w).map(function (x) {
          return '<button data-a="fase-elegir" data-m="' + esc(x) + '" class="' + (m.destino === x ? "on" : "") + '">' + esc(x) + "</button>";
        }).join("") + "</div>" +
        (avF ? '<div class="tvtj-nota">' + esc(avF) + "</div>" : "") +
        '<textarea class="tvtj-input" rows="2" data-c="nota-regreso" aria-label="Motivo" placeholder="¿Por qué regresa? Ej. al desarmar se encontró otra falla">' + esc(m.nota || "") + "</textarea>" +
        '<div class="tvtj-rojo" data-z="fase-error" role="alert">' + esc(m.error || "") + "</div>" +
        '<div class="tvtj-modal-b"><button class="tvtj-btn2" data-a="modal-cerrar">Cancelar</button><button class="tvtj-go tvtj-go-rojo" data-a="fase-confirmar"' +
        (m.destino ? "" : " disabled") + ">" + (m.destino ? "Regresar a " + esc(CORTO[m.destino]) : "Elige una fase") + "</button></div></div></div>";
    }
    if (m.tipo === "regresar") {
      return '<div class="tvtj-modal"><div class="tvtj-modal-c"><div class="tvtj-title">↩ ¿Qué no pasó calidad?</div>' +
        '<textarea class="tvtj-input" rows="3" data-c="nota-regreso" placeholder="Ej. el freno trasero sigue rechinando">' + esc(m.nota || "") + "</textarea>" +
        '<div class="tvtj-modal-b"><button class="tvtj-btn2" data-a="modal-cerrar">Cancelar</button><button class="tvtj-go tvtj-go-rojo" data-a="confirmar-regreso">Regresar a reparación</button></div></div></div>';
    }
    return "";
  }

  function pintar() {
    if (!st || !st.el) return;
    var cuerpo = st.el.querySelector(".tvtj-body");
    var scroll = cuerpo ? cuerpo.scrollTop : 0;
    var html;
    if (st.cargando) html = '<div class="tvtj-vacio">Cargando órdenes…</div>';
    else if (st.error) html = '<div class="tvtj-head"><div class="tvtj-title">Modo Taller</div><button class="tvtj-x" data-a="cerrar">×</button></div><div class="tvtj-vacio">' + esc(st.error) + "</div>";
    else html = st.sel ? htmlDetalle() : htmlLista();
    st.el.innerHTML = '<div class="tvtj-body">' + html + "</div>" + htmlModal() + '<div class="tvtj-aviso"></div>' +
      (st.busy ? '<div class="tvtj-busy">Guardando…</div>' : "");
    var nb = st.el.querySelector(".tvtj-body");
    if (nb && st.mantenerScroll) nb.scrollTop = scroll;
    st.mantenerScroll = true;
    pintarAviso();
  }

  // Actualiza solo los candados y el total (sin perder el foco del campo).
  function pintarParcial() {
    var v = st.work;
    var z = st.el.querySelector('[data-z="reqs"]');
    // Solo se redibuja si cambió: si no, un toque en el botón justo después de
    // escribir (el campo pierde el foco) caería sobre un botón ya reemplazado.
    var nuevo = htmlReqs(v);
    if (z && z.getAttribute("data-h") !== nuevo) { z.innerHTML = nuevo; z.setAttribute("data-h", nuevo); }
    var tot = st.el.querySelector('[data-z="total"]');
    if (tot) tot.textContent = dinero(v.total);
    var acc = st.el.querySelector(".tvtj-acc");
    if (acc && st.dirty && !acc.querySelector('[data-a="guardar"]')) {
      acc.insertAdjacentHTML("beforeend", '<button class="tvtj-btn2" data-a="guardar">💾 Guardar avance</button>');
    }
  }

  // ---------------- eventos ----------------
  function marcar() { st.dirty = true; }

  function alEscribir(e) {
    var el = e.target, c = el.getAttribute("data-c"), a = el.getAttribute("data-a");
    if (a === "buscar") { st.buscar = el.value; var g = st.el.querySelector(".tvtj-grid"); if (g) { var tmp = document.createElement("div"); tmp.innerHTML = htmlLista(); var ng = tmp.querySelector(".tvtj-grid"); if (ng) g.innerHTML = ng.innerHTML; } return; }
    if (a === "buscar-pieza") { st.buscarPieza = el.value; var s = st.el.querySelector('[data-z="sugerencias"]'); if (s) s.innerHTML = htmlSugerencias(); return; }
    if (!c || !st.work) return;
    if (c === "nota-alerta") { st.modal.nota = el.value; return; }
    if (c === "nota-regreso") {
      st.modal.nota = el.value; st.modal.error = "";
      var ze = st.el.querySelector('[data-z="fase-error"]'); if (ze) ze.textContent = "";
      return;
    }
    var v = st.work, t = T(v);
    switch (c) {
      case "km": v.motoKm = Number(el.value) || 0; break;
      case "diagnostico": t.diagnostico = el.value; break;
      case "trabajo": t.trabajo = el.value; break;
      case "manoObra": v.manoObra = Number(el.value) || 0; recalcular(v); break;
      case "persona": t.autorizacion = t.autorizacion || {}; t.autorizacion.persona = el.value; break;
      case "recibe": t.entrega = t.entrega || {}; t.entrega.recibe = el.value; break;
      case "monto": t.entrega = t.entrega || {}; t.entrega.monto = el.value === "" ? "" : Number(el.value); break;
      case "kmSalida": t.entrega = t.entrega || {}; t.entrega.kmSalida = Number(el.value) || ""; break;
      default: return;
    }
    marcar(); pintarParcial();
  }

  function alCambiar(e) {
    var el = e.target, c = el.getAttribute("data-c"), foto = el.getAttribute("data-foto");
    if (foto) { if (el.files && el.files[0]) subirFoto(foto, el.files[0]); return; }
    if (!c || !st.work) return;
    var v = st.work, t = T(v), m;
    if (c === "tecnico") {
      var u = (st.usuarios || []).filter(function (x) { return x.value && x.value.username === el.value; })[0];
      t.tecnico = u ? { username: u.value.username, nombre: u.value.nombre } : null;
    } else if (c === "medio") { t.autorizacion = t.autorizacion || {}; t.autorizacion.medio = el.value; }
    else if (c === "fechaLlegada") { t.fechaLlegada = el.value; }
    else if (c === "metodo") { t.entrega = t.entrega || {}; t.entrega.metodo = el.value; }
    else if (c === "sinPiezas") { t.sinPiezas = el.checked; }
    else if ((m = /^inv-(\w+)$/.exec(c))) {
      v.deslinde = v.deslinde || { inventario: {} };
      v.deslinde.inventario = v.deslinde.inventario || {};
      v.deslinde.inventario[m[1]] = el.checked;
    }
    else if ((m = /^llego-(\d+)$/.exec(c))) { if (t.pendientes && t.pendientes[+m[1]]) t.pendientes[+m[1]].llego = el.checked; }
    else if ((m = /^inst-(\d+)$/.exec(c))) { t.instaladas[m[1]] = el.checked; }
    else if ((m = /^qc-(\w+)$/.exec(c))) { t.qc[m[1]] = el.checked; }
    else return; // los campos de texto y número ya se guardan al escribir (evento input)
    marcar(); pintarParcial();
  }

  function agregarPieza(id) {
    var p = st.productos.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var v = st.work;
    v.refacciones = v.refacciones || [];
    var ya = v.refacciones.filter(function (r) { return r.sku === p.value.sku; })[0];
    if (ya) ya.cantidad = (Number(ya.cantidad) || 0) + 1;
    else v.refacciones.push({ sku: p.value.sku, nombre: p.value.nombre, cantidad: 1, precio: Number(p.value.precio) || 0 });
    T(v).sinPiezas = false;
    recalcular(v);
    st.buscarPieza = "";
    marcar(); pintar();
  }

  // Pieza que no está en el inventario: se da de alta (pieza-nueva.js) y se agrega a la orden.
  function abrirPiezaNueva() {
    if (!window.TVS_PiezaNueva) { aviso("Recarga la página (falta pieza-nueva.js)", "error"); return; }
    var v = st.work;
    if (!v) return;
    var orden = st.sel;
    window.TVS_PiezaNueva.abrir({
      nombre: st.buscarPieza || "",
      folio: v.folio,
      productos: st.productos,
      usuario: ctx().usuario,
      audit: ctx().audit,
      alCrear: function (rec, esNueva) {
        if (!st || !st.work || st.sel !== orden) return;
        if (!st.productos.some(function (p) { return p.id === rec.id; })) st.productos.push(rec);
        agregarPieza(rec.id);
        if (esNueva) aviso("Pieza dada de alta en inventario (" + rec.value.sku + ") y agregada. Recuerda guardar.", "ok");
      }
    });
  }

  async function alClic(e) {
    var b = e.target.closest("[data-a]");
    if (!b || !st) return;
    var a = b.getAttribute("data-a");
    if (b.tagName === "INPUT" || b.tagName === "TEXTAREA") return;
    if (b.tagName === "A") return; // enlaces de WhatsApp
    if (st.busy && a !== "cerrar-aviso") return;
    var v = st.work, t, i;
    switch (a) {
      case "cerrar": await cerrar(); break;
      case "cerrar-aviso": st.msg = null; pintarAviso(); break;
      case "filtro": st.filtro = b.getAttribute("data-f"); st.mantenerScroll = false; pintar(); break;
      case "abrir": await abrirOrden(b.getAttribute("data-id")); break;
      case "volver":
        if (st.dirty) { var ok = await guardar(clon(st.work), null); if (!ok) return; }
        st.sel = null; st.work = null; st.buscarPieza = ""; st.mantenerScroll = false; pintar(); break;
      case "guardar":
        if (await guardar(clon(st.work), null)) aviso("Avance guardado.", "ok");
        break;
      case "gasolina":
        t = T(v); v.deslinde = v.deslinde || { inventario: {} };
        v.deslinde.gasolina = b.getAttribute("data-g"); t.gasolinaRevisada = true;
        marcar(); pintar(); break;
      case "respuesta":
        t = T(v); t.autorizacion = t.autorizacion || {}; t.autorizacion.respuesta = b.getAttribute("data-r");
        marcar(); pintar(); break;
      case "agregar": agregarPieza(b.getAttribute("data-id")); break;
      case "pieza-nueva": abrirPiezaNueva(); break;
      case "mas": case "menos": case "quitar":
        i = +b.getAttribute("data-i");
        if (!v.refacciones || !v.refacciones[i]) return;
        if (a === "mas") v.refacciones[i].cantidad = (Number(v.refacciones[i].cantidad) || 0) + 1;
        else if (a === "menos" && (Number(v.refacciones[i].cantidad) || 1) > 1) v.refacciones[i].cantidad = Number(v.refacciones[i].cantidad) - 1;
        else if (a === "quitar" || a === "menos") v.refacciones.splice(i, 1);
        recalcular(v); marcar(); pintar(); break;
      case "avanzar": await avanzar(); break;
      case "termine": await termine(); break;
      case "empece": await empece(); break;
      case "falta": st.modal = { tipo: "falta" }; pintar(); break;
      case "motivo": st.modal.motivo = b.getAttribute("data-m"); pintar(); break;
      case "enviar-alerta":
        if (!st.modal || !st.modal.motivo) return;
        var mm = st.modal; st.modal = null; await enviarAlerta(mm.motivo, txt(mm.nota)); break;
      case "resolver": await resolverAlerta(); break;
      case "regresar": st.modal = { tipo: "regresar" }; pintar(); break;
      case "confirmar-regreso":
        var nota = txt(st.modal && st.modal.nota);
        if (!nota) { aviso("Escribe qué no pasó calidad.", "error"); return; }
        st.modal = null; await regresarReparacion(nota); break;
      case "fase": st.modal = { tipo: "fase" }; pintar(); break;
      case "fase-elegir": st.modal.destino = b.getAttribute("data-m"); pintar(); break;
      case "fase-confirmar":
        var mf = st.modal, motivoF = txt(mf && mf.nota);
        if (!mf || !mf.destino) return;
        if (!motivoF) {
          mf.error = "Escribe por qué regresa la orden."; pintar();
          var campoF = st.el.querySelector('.tvtj-modal [data-c="nota-regreso"]');
          if (campoF) campoF.focus();
          return;
        }
        st.modal = null; await regresarFase(mf.destino, motivoF); break;
      case "modal-cerrar": st.modal = null; pintar(); break;
      case "firma": abrirFirma(b.getAttribute("data-d")); break;
      case "firma-limpiar": abrirFirma(st.modal.destino); break;
      case "firma-guardar": await guardarFirma(); break;
      case "etiqueta": imprimirEtiqueta(st.work, st.sel); break;
      case "seguimiento": st.modal = { tipo: "seguimiento" }; pintar(); break;
      case "seg-copiar": copiarSeguimiento(); break;
    }
  }

  function copiarSeguimiento() {
    var u = urlSeguimiento(st.sel);
    function viejo() {
      var i = st.el.querySelector(".tvtj-link-cli");
      if (!i) return false;
      i.focus(); i.select();
      try { return document.execCommand("copy"); } catch (e) { return false; }
    }
    var p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(u) : Promise.reject();
    p.then(function () { aviso("Enlace copiado. Pégalo en WhatsApp o donde quieras.", "ok"); })
      .catch(function () { var ok = viejo(); aviso(ok ? "Enlace copiado." : "Selecciona el enlace y cópialo.", ok ? "ok" : "info"); });
  }

  function alTecla(e) {
    if (e.key !== "Escape" || !st) return;
    e.stopPropagation();
    if (st.modal) { st.modal = null; pintar(); }
    else if (st.sel) { var b = st.el.querySelector('[data-a="volver"]'); if (b) b.click(); }
    else cerrar();
  }

  async function abrirOrden(id) {
    var rec = registro(id);
    if (!rec) { aviso("No se encontró la orden.", "error"); return; }
    st.sel = id;
    st.work = clon(rec.value);
    st.dirty = false;
    st.modal = null;
    st.buscarPieza = "";
    st.mantenerScroll = false;
    pintar();
    cargarFotos(id);
  }

  async function cerrar() {
    if (!st) return;
    if (st.dirty && st.sel) {
      var ok = await guardar(clon(st.work), null);
      if (!ok && !window.confirm("No se pudo guardar el avance. ¿Cerrar de todos modos?")) return;
    }
    var hubo = st.cambios;
    document.removeEventListener("keydown", alTecla, true);
    if (st.el && st.el.parentNode) st.el.parentNode.removeChild(st.el);
    document.documentElement.classList.remove("tvtj-abierto");
    st = null;
    if (/^#taller/.test(location.hash)) {
      try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { location.hash = ""; }
    }
    if (hubo && ctx().recargar) { try { ctx().recargar(); } catch (e) { /* nada */ } }
  }

  // ---------------- abrir ----------------
  async function abrir(opts) {
    opts = opts || {};
    if (st || abriendo) {
      if (st && opts.servicio) await abrirOrden(opts.servicio.id);
      return;
    }
    if (!window.TVS_API) { alert("Recarga la página (falta supabase-api.js)"); return; }
    abriendo = true;
    estilos();
    st = {
      el: document.createElement("div"), servicios: [], productos: [], usuarios: [], fotos: {},
      filtro: "activas", buscar: "", sel: null, work: null, dirty: false, cambios: false,
      cargando: true, busy: false, msg: null, modal: null
    };
    st.el.id = "tvtj";
    st.el.setAttribute("role", "dialog");
    st.el.setAttribute("aria-label", "Modo Taller");
    document.body.appendChild(st.el);
    document.documentElement.classList.add("tvtj-abierto");
    st.el.addEventListener("click", alClic);
    st.el.addEventListener("input", alEscribir);
    st.el.addEventListener("change", alCambiar);
    document.addEventListener("keydown", alTecla, true);
    pintar();
    try {
      await cargar();
      st.cargando = false;
      var id = opts.servicio ? opts.servicio.id : null;
      if (!id && opts.folio) {
        var f = st.servicios.filter(function (r) { return r.value && r.value.folio === opts.folio; })[0];
        if (f) id = f.id;
        else aviso("No se encontró la orden " + opts.folio + ".", "error");
      }
      if (!id && yo().username) {
        var mias = st.servicios.filter(function (r) {
          var t = tl(r.value);
          return t.tecnico && t.tecnico.username === yo().username && r.value.estado !== "Entregado";
        });
        if (mias.length) st.filtro = "mias";
      }
      if (id) await abrirOrden(id); else pintar();
    } catch (e) {
      if (st) { st.cargando = false; st.error = e.message || "No se pudieron cargar las órdenes"; pintar(); }
    } finally {
      abriendo = false;
    }
  }

  // Dirección #taller o #taller/<folio> (lo que abre el QR de la etiqueta).
  function revisarHash() {
    var m = /^#taller(?:\/(.+))?$/.exec(location.hash || "");
    if (!m || st || abriendo) return;
    if (!ctx().usuario || !window.TVS_AUTH || !window.TVS_AUTH.activa()) return; // espera el inicio de sesión
    var folio = m[1] ? decodeURIComponent(m[1]) : null;
    abrir({ folio: folio });
  }
  window.addEventListener("hashchange", revisarHash);
  setInterval(revisarHash, 1000);

  // ---------------- estilos ----------------
  function estilos() {
    if (document.getElementById("tvtj-css")) return;
    var s = document.createElement("style");
    s.id = "tvtj-css";
    s.textContent = [
      "html.tvtj-abierto,html.tvtj-abierto body{overflow:hidden}",
      "#tvtj{position:fixed;inset:0;z-index:2147483000;background:#0b0c0f;color:#f4f4f5;font:15px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;display:flex;flex-direction:column}",
      "#tvtj *{box-sizing:border-box}",
      "#tvtj .tvtj-body{flex:1;overflow:auto;padding:max(12px,env(safe-area-inset-top)) 14px 40px;max-width:820px;width:100%;margin:0 auto}",
      "#tvtj .tvtj-head{display:flex;align-items:center;gap:10px;justify-content:space-between;margin-bottom:12px}",
      "#tvtj .tvtj-head-c{flex:1;min-width:0}",
      "#tvtj .tvtj-title{font-size:20px;font-weight:800}",
      "#tvtj .tvtj-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}",
      "#tvtj .tvtj-dim{color:#a1a1aa;font-size:13px}",
      "#tvtj .tvtj-rojo{color:#f87171}",
      "#tvtj button{font:inherit;color:inherit;cursor:pointer}",
      "#tvtj .tvtj-x,#tvtj .tvtj-back{background:#1c1d22;border:1px solid #2e3038;border-radius:12px;min-height:44px;padding:0 14px;font-size:16px}",
      "#tvtj .tvtj-x{width:44px;font-size:24px;padding:0}",
      "#tvtj .tvtj-input{width:100%;background:#15161a;border:1px solid #2e3038;border-radius:12px;padding:12px;color:#f4f4f5;font:inherit;font-size:16px}",
      "#tvtj textarea.tvtj-input{resize:vertical}",
      "#tvtj .tvtj-buscar{margin-bottom:10px}",
      "#tvtj .tvtj-chips{display:flex;gap:8px;overflow:auto;padding-bottom:6px;margin-bottom:8px}",
      "#tvtj .tvtj-chip{white-space:nowrap;background:#15161a;border:1px solid #2e3038;border-radius:999px;padding:8px 14px;min-height:40px}",
      "#tvtj .tvtj-chip b{opacity:.7;margin-left:4px}",
      "#tvtj .tvtj-chip-on{background:#d97706;border-color:#f59e0b;color:#fff}",
      "#tvtj .tvtj-chip-alerta:not(.tvtj-chip-on){border-color:#dc2626;color:#fca5a5}",
      "#tvtj .tvtj-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}",
      "#tvtj .tvtj-card{text-align:left;background:#15161a;border:1px solid #2e3038;border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:4px}",
      "#tvtj .tvtj-card:active{transform:scale(.99)}",
      "#tvtj .tvtj-card-alerta{border-color:#dc2626;box-shadow:0 0 0 1px #dc2626 inset}",
      "#tvtj .tvtj-card-top{display:flex;justify-content:space-between;align-items:center;gap:8px}",
      "#tvtj .tvtj-card-moto{font-size:17px;font-weight:700}",
      "#tvtj .tvtj-card-pie{display:flex;justify-content:space-between;gap:8px;font-size:13px;margin-top:4px}",
      "#tvtj .tvtj-card-al{background:#450a0a;color:#fecaca;border-radius:10px;padding:6px 8px;font-size:13px;margin-top:4px}",
      "#tvtj .tvtj-pill{font-size:12px;padding:3px 8px;border-radius:999px;border:1px solid #3f3f46;background:#27272a;white-space:nowrap}",
      "#tvtj .tvtj-e-1{background:#451a03;border-color:#92400e}#tvtj .tvtj-e-2{background:#431407;border-color:#9a3412}",
      "#tvtj .tvtj-e-3{background:#2e1065;border-color:#6d28d9}#tvtj .tvtj-e-4{background:#172554;border-color:#1d4ed8}",
      "#tvtj .tvtj-e-5{background:#052e16;border-color:#15803d}#tvtj .tvtj-e-6{background:#18181b;border-color:#3f3f46;color:#a1a1aa}",
      "#tvtj .tvtj-sem{font-size:12px;padding:2px 8px;border-radius:999px}",
      "#tvtj .tvtj-sem-rojo{background:#7f1d1d;color:#fecaca}#tvtj .tvtj-sem-ambar{background:#78350f;color:#fde68a}",
      "#tvtj .tvtj-sem-verde{background:#14532d;color:#bbf7d0}#tvtj .tvtj-sem-gris{background:#27272a;color:#a1a1aa}",
      "#tvtj .tvtj-vacio{padding:40px 10px;text-align:center;color:#a1a1aa}",
      "#tvtj .tvtj-prog{display:flex;gap:4px;margin:4px 0 14px;overflow:auto}",
      "#tvtj .tvtj-prog-p{flex:1;min-width:52px;text-align:center;font-size:11px;color:#71717a}",
      "#tvtj .tvtj-prog-p span{display:flex;align-items:center;justify-content:center;width:28px;height:28px;margin:0 auto 3px;border-radius:50%;border:2px solid #3f3f46;font-weight:700}",
      "#tvtj .tvtj-prog-p.hecho{color:#86efac}#tvtj .tvtj-prog-p.hecho span{background:#14532d;border-color:#16a34a}",
      "#tvtj .tvtj-prog-p.saltado{opacity:.4}",
      "#tvtj .tvtj-prog-p.actual{color:#fbbf24;font-weight:700}#tvtj .tvtj-prog-p.actual span{background:#d97706;border-color:#fbbf24;color:#fff}",
      "#tvtj .tvtj-alerta{display:flex;gap:10px;justify-content:space-between;align-items:center;background:#450a0a;border:1px solid #dc2626;border-radius:14px;padding:12px;margin-bottom:12px;color:#fecaca}",
      "#tvtj .tvtj-info{display:grid;grid-template-columns:1fr 1fr;gap:10px;background:#15161a;border:1px solid #2e3038;border-radius:14px;padding:12px;margin-bottom:12px}",
      "#tvtj .tvtj-info small{display:block;color:#a1a1aa;font-size:11px;text-transform:uppercase;letter-spacing:.05em}",
      "#tvtj .tvtj-info-full{grid-column:1/-1}",
      "#tvtj .tvtj-paso{background:#111216;border:1px solid #3f3f46;border-radius:16px;padding:14px;margin-bottom:12px}",
      "#tvtj .tvtj-paso-t{font-size:17px;margin-bottom:2px}",
      "#tvtj .tvtj-paso-body{display:flex;flex-direction:column;gap:12px;margin:14px 0}",
      "#tvtj .tvtj-campo>label{display:block;font-size:13px;color:#d4d4d8;margin-bottom:6px;font-weight:600}",
      "#tvtj .tvtj-fila2{display:grid;grid-template-columns:1fr 1fr;gap:10px}",
      "#tvtj .tvtj-seg{display:flex;gap:6px;flex-wrap:wrap}",
      "#tvtj .tvtj-seg button{flex:1;min-height:46px;min-width:48px;background:#15161a;border:1px solid #2e3038;border-radius:12px;font-weight:700}",
      "#tvtj .tvtj-seg button.on{background:#d97706;border-color:#fbbf24;color:#fff}",
      "#tvtj .tvtj-seg button.on.rojo{background:#b91c1c;border-color:#f87171}",
      "#tvtj .tvtj-seg-grande button{min-height:56px;font-size:17px}",
      "#tvtj .tvtj-seg-col{flex-direction:column;margin:12px 0}",
      "#tvtj .tvtj-fotos{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}",
      "#tvtj .tvtj-foto{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;aspect-ratio:1;background:#15161a;border:2px dashed #3f3f46;border-radius:12px;overflow:hidden;cursor:pointer;text-align:center}",
      "#tvtj .tvtj-foto.ok{border-style:solid;border-color:#16a34a}",
      "#tvtj .tvtj-foto img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}",
      "#tvtj .tvtj-foto small{position:relative;z-index:1;font-size:10px;background:rgba(0,0,0,.65);padding:1px 4px;border-radius:6px;margin-top:2px}",
      "#tvtj .tvtj-foto-ico{font-size:22px}",
      "#tvtj .tvtj-checks{display:flex;flex-wrap:wrap;gap:8px}",
      "#tvtj .tvtj-checks-col{flex-direction:column}",
      "#tvtj .tvtj-check{display:flex;align-items:center;gap:10px;background:#15161a;border:1px solid #2e3038;border-radius:12px;padding:10px 12px;min-height:48px;cursor:pointer}",
      "#tvtj .tvtj-check input{width:22px;height:22px;accent-color:#16a34a;flex:none}",
      "#tvtj .tvtj-pieza{display:flex;justify-content:space-between;align-items:center;gap:8px;background:#15161a;border:1px solid #2e3038;border-radius:12px;padding:8px 10px;margin-bottom:6px}",
      "#tvtj .tvtj-pieza small{font-size:12px}",
      "#tvtj .tvtj-btn2.tvtj-pieza-nueva{width:100%;margin-top:8px;border-style:dashed;border-color:#a16207;color:#fcd34d}",
      "#tvtj .tvtj-cant{display:flex;align-items:center;gap:6px}",
      "#tvtj .tvtj-cant button{width:38px;height:38px;border-radius:10px;background:#1c1d22;border:1px solid #2e3038;font-size:18px}",
      "#tvtj .tvtj-sugerencias{display:flex;flex-direction:column;gap:4px;margin-top:6px}",
      "#tvtj .tvtj-sug{display:flex;flex-direction:column;align-items:flex-start;text-align:left;background:#1c1d22;border:1px solid #2e3038;border-radius:10px;padding:8px 10px}",
      "#tvtj .tvtj-sug small{color:#a1a1aa}",
      "#tvtj .tvtj-total{font-size:22px;font-weight:800;padding:8px 0}",
      "#tvtj .tvtj-nota{background:#1c1917;border:1px solid #44403c;border-radius:12px;padding:10px 12px;font-size:14px}",
      "#tvtj .tvtj-btn2{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:46px;padding:8px 16px;text-align:center;line-height:1.25;background:#1c1d22;border:1px solid #3f3f46;border-radius:12px;font-weight:600;text-decoration:none;color:#f4f4f5}",
      "#tvtj .tvtj-wa{background:#14532d;border-color:#16a34a}",
      "#tvtj .tvtj-btn-rojo{border-color:#dc2626;color:#fca5a5}",
      "#tvtj .tvtj-btn-verde{background:#14532d;border-color:#16a34a;min-height:56px;font-size:17px}",
      "#tvtj .tvtj-firma-ok{display:flex;align-items:center;gap:10px}",
      "#tvtj .tvtj-firma-ok img{height:60px;background:#fff;border-radius:8px}",
      "#tvtj .tvtj-candado{background:#15161a;border:1px solid #2e3038;border-radius:14px;padding:12px;margin-bottom:10px}",
      "#tvtj .tvtj-candado-t{font-weight:800;margin-bottom:6px}",
      "#tvtj .tvtj-candado ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}",
      "#tvtj .tvtj-candado li{display:flex;gap:8px;font-size:14px}",
      "#tvtj .tvtj-candado li span{width:20px;flex:none;text-align:center;font-weight:800}",
      "#tvtj .tvtj-candado li.ok{color:#86efac}#tvtj .tvtj-candado li.no{color:#fca5a5}",
      "#tvtj .tvtj-go{width:100%;min-height:60px;border:0;border-radius:14px;background:#d97706;color:#fff;font-size:18px;font-weight:800}",
      "#tvtj .tvtj-go:disabled{background:#27272a;color:#71717a;cursor:not-allowed}",
      "#tvtj .tvtj-go-rojo{background:#b91c1c}",
      "#tvtj .tvtj-acc{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}",
      "#tvtj .tvtj-acc .tvtj-btn2{flex:1}",
      "#tvtj .tvtj-bit{background:#15161a;border:1px solid #2e3038;border-radius:14px;padding:10px 12px}",
      "#tvtj .tvtj-bit summary{cursor:pointer;font-weight:700}",
      "#tvtj .tvtj-bit ul{list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:8px}",
      "#tvtj .tvtj-bit small{color:#a1a1aa}",
      "#tvtj .tvtj-modal{position:fixed;inset:0;background:rgba(0,0,0,.7);display:flex;align-items:flex-end;justify-content:center;padding:12px;z-index:2}",
      "#tvtj .tvtj-modal-c{width:100%;max-width:640px;background:#15161a;border:1px solid #3f3f46;border-radius:18px;padding:16px;max-height:100%;overflow:auto}",
      "#tvtj .tvtj-modal-b{display:flex;gap:8px;margin-top:12px}",
      "#tvtj .tvtj-qr-cli{width:220px;max-width:70vw;margin:12px auto;background:#fff;border-radius:14px;padding:10px}#tvtj .tvtj-qr-cli svg{display:block;width:100%;height:auto}",
      "#tvtj .tvtj-link-cli{width:100%;font-size:13px;color:#a1a1aa}",
      "#tvtj .tvtj-seg-cli-b{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}",
      "@media (max-width:520px){#tvtj .tvtj-seg-cli-b{grid-template-columns:1fr}}",
      "#tvtj .tvtj-modal-b .tvtj-go{flex:2;min-height:50px;font-size:16px}#tvtj .tvtj-modal-b .tvtj-btn2{flex:1}",
      "#tvtj .tvtj-legal{margin:6px 0 10px}",
      "#tvtj .tvtj-firma-canvas{width:100%;height:auto;aspect-ratio:3/1;background:#fff;border-radius:12px;touch-action:none;display:block}",
      "#tvtj .tvtj-aviso{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);max-width:92vw;display:none;gap:10px;align-items:center;padding:10px 14px;border-radius:12px;z-index:3;box-shadow:0 8px 24px rgba(0,0,0,.5)}",
      "#tvtj .tvtj-aviso-on{display:flex}",
      "#tvtj .tvtj-aviso button{background:none;border:0;font-size:20px;line-height:1}",
      "#tvtj .tvtj-aviso-ok{background:#14532d;border:1px solid #16a34a}",
      "#tvtj .tvtj-aviso-error{background:#7f1d1d;border:1px solid #dc2626}",
      "#tvtj .tvtj-aviso-info{background:#1e293b;border:1px solid #334155}",
      "#tvtj .tvtj-busy{position:fixed;top:10px;right:10px;background:#1e293b;border:1px solid #334155;border-radius:10px;padding:6px 10px;font-size:13px;z-index:3}",
      "@media (max-width:520px){#tvtj .tvtj-fila2{grid-template-columns:1fr}#tvtj .tvtj-fotos{grid-template-columns:repeat(3,1fr)}}",
      "#tvtj-etq{display:none}",
      "@media print{body.tvtj-imprimiendo>*:not(#tvtj-etq){display:none!important}body.tvtj-imprimiendo #tvtj-etq{display:block!important}" +
        "#tvtj-etq .tvtj-etq-box{width:7cm;border:1px dashed #000;padding:.4cm;font:12px/1.3 system-ui,sans-serif;color:#000;text-align:center}" +
        "#tvtj-etq .tvtj-etq-folio{font:800 20px ui-monospace,monospace}#tvtj-etq .tvtj-etq-qr{width:4.5cm;margin:.2cm auto}" +
        "#tvtj-etq .tvtj-etq-moto{font-weight:700}#tvtj-etq .tvtj-etq-pie{font-size:9px;margin-top:.2cm}" +
        "#tvtj-etq .tvtj-etq-par{display:flex;align-items:stretch}#tvtj-etq .tvtj-etq-corte{display:flex;align-items:center;padding:0 .25cm;font-size:14px}" +
        "#tvtj-etq .tvtj-etq-tag{font-size:8px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;margin-bottom:.1cm}" +
        "#tvtj-etq .tvtj-etq-titulo{font-size:16px;font-weight:800}#tvtj-etq .tvtj-etq-box{break-inside:avoid}}"
    ].join("\n");
    document.head.appendChild(s);
  }

  window.TVS_Taller = { abrir: abrir, cerrar: cerrar, _reglas: { requisitos: requisitos, siguiente: siguiente } };
})();
