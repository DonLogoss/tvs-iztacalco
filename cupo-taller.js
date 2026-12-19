// ============================================================
//  Cupo del taller — TVS Iztacalco
//
//  Cuántas motos puede tener la agencia al mismo tiempo en servicio.
//  Ocupan lugar las órdenes en:
//    Recepción, Diagnóstico, Cotización, Esperando Refacción y En Reparación.
//  En «Listo» y «Entregado» ya no cuentan (liberan su lugar).
//
//  • Llenar el cupo NO bloquea nada: solo cambia el aviso a
//    «Cupo lleno» / «Cupo excedido». Se pueden seguir recibiendo motos.
//  • El límite base es 5. Solo un Administrador lo cambia
//    (botón «Cambiar límite» en Postventa) y queda en Reportes / Auditoría.
//  • Se guarda en la colección «configuracion», en el registro con
//    clave «cupo_taller». Candado opcional en la base de datos: cupo-taller.sql
//
//  index.html llama a window.TVS_Cupo.suscribir(fn) y .editar(), y usa
//  window.__tvsTallerCtx para saber quién es el usuario.
// ============================================================
(function () {
  "use strict";
  if (window.TVS_Cupo) return;

  var COL = "configuracion";
  var CLAVE = "cupo_taller";
  var BASE = 5;
  var MAX = 999;
  var CUENTAN = ["Recepción", "Diagnóstico", "Cotización", "Esperando Refacción", "En Reparación"];

  var limite = BASE;
  var registro = null;     // registro guardado en Supabase (o null si nunca se ha cambiado)
  var cargado = false;
  var cargando = null;
  var ultimaCarga = 0;
  var subs = [];

  // ---------------- utilidades ----------------
  function ctx() { return window.__tvsTallerCtx || {}; }
  function esAdmin() { return !!ctx().esAdmin; }
  function usuario() { return ctx().usuario || {}; }
  function valido(n) {
    var s = String(n == null ? "" : n).trim();
    if (!/^\d+$/.test(s)) return null;
    var v = parseInt(s, 10);
    return v >= 1 && v <= MAX ? v : null;
  }
  function sesionActiva() {
    return !!(window.TVS_AUTH && typeof window.TVS_AUTH.activa === "function" && window.TVS_AUTH.activa());
  }
  function avisar() {
    subs.slice().forEach(function (fn) { try { fn(limite); } catch (e) { /* nada */ } });
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ---------------- datos ----------------
  function elegir(recs) {
    // Si por alguna razón hubiera más de uno, gana el más reciente.
    var r = (recs || []).filter(function (x) { return x && x.value && x.value.clave === CLAVE; });
    r.sort(function (a, b) { return String(b.updated_at || "").localeCompare(String(a.updated_at || "")); });
    return r[0] || null;
  }

  function cargar() {
    if (cargando) return cargando;
    if (typeof window.TVS_API !== "function" || !sesionActiva()) return Promise.resolve(limite);
    cargando = window.TVS_API("records.find", { collection: COL, field: "clave", value: CLAVE })
      .then(function (recs) {
        registro = elegir(recs);
        limite = (registro && valido(registro.value.limite)) || BASE;
        cargado = true;
        ultimaCarga = Date.now();
        avisar();
        return limite;
      })
      .catch(function () { return limite; })   // sin internet o sin sesión: se reintenta después
      .then(function (v) { cargando = null; return v; });
    return cargando;
  }

  function contar(servicios) {
    return (servicios || []).filter(function (s) {
      return s && s.value && CUENTAN.indexOf(s.value.estado) !== -1;
    }).length;
  }

  async function guardar(n) {
    if (!esAdmin()) throw new Error("Solo un Administrador puede cambiar el límite.");
    n = valido(n);
    if (!n) throw new Error("Escribe un número entero entre 1 y " + MAX + ".");
    await cargar();                      // trae la versión más reciente antes de cambiarla
    var antes = limite;
    var u = usuario();
    var value = {
      clave: CLAVE,
      limite: n,
      actualizadoPor: u.username || "",
      actualizadoEn: new Date().toISOString()
    };
    var rec;
    if (registro) {
      rec = await window.TVS_API("records.replace", {
        collection: COL, id: registro.id, value: value, if_version: registro.version
      });
    } else {
      rec = await window.TVS_API("records.create", {
        collection: COL, value: value, idempotency_key: COL + ":" + CLAVE
      });
      // Si otro administrador lo creó al mismo tiempo, se devuelve el suyo: se actualiza.
      if (rec && rec.value && valido(rec.value.limite) !== n) {
        rec = await window.TVS_API("records.replace", {
          collection: COL, id: rec.id, value: value, if_version: rec.version
        });
      }
    }
    if (rec) registro = rec;
    limite = n;
    cargado = true;
    ultimaCarga = Date.now();
    avisar();
    if (antes !== n && typeof ctx().audit === "function") {
      try {
        await ctx().audit("Cambiar cupo del taller",
          (u.username || "Administrador") + " cambió el cupo del taller de " + antes + " a " + n + " motos", "Postventa");
      } catch (e) { /* la auditoría no debe impedir el cambio */ }
    }
    return n;
  }

  // ---------------- ventana para cambiar el límite ----------------
  function estilos() {
    if (document.getElementById("tvcupo-css")) return;
    var s = document.createElement("style");
    s.id = "tvcupo-css";
    s.textContent = [
      "#tvcupo{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:16px;font:15px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#f4f4f5}",
      "#tvcupo *{box-sizing:border-box}",
      "#tvcupo .tvcupo-c{width:100%;max-width:400px;background:#131316;border:1px solid #2e3038;border-radius:20px;padding:22px}",
      "#tvcupo .tvcupo-t{font-size:18px;font-weight:800;margin-bottom:6px}",
      "#tvcupo .tvcupo-d{color:#a1a1aa;font-size:13px;margin-bottom:16px}",
      "#tvcupo .tvcupo-l{display:block;font-size:12px;color:#a1a1aa}",
      "#tvcupo .tvcupo-i{display:block;width:100%;margin-top:6px;background:#1c1d22;border:1px solid #2e3038;border-radius:12px;padding:12px;color:#f4f4f5;font:inherit;font-size:22px;font-weight:700}",
      "#tvcupo .tvcupo-i:focus{outline:2px solid #d97706;outline-offset:1px}",
      "#tvcupo .tvcupo-e{min-height:20px;color:#f87171;font-size:13px;margin-top:8px}",
      "#tvcupo .tvcupo-b{display:flex;gap:8px;margin-top:8px}",
      "#tvcupo button{font:inherit;cursor:pointer;min-height:46px;border-radius:12px;padding:0 16px;font-weight:700}",
      "#tvcupo .tvcupo-btn2{background:#1c1d22;border:1px solid #2e3038;color:#f4f4f5}",
      "#tvcupo .tvcupo-go{flex:1;background:#d97706;border:1px solid #f59e0b;color:#fff}",
      "#tvcupo .tvcupo-go:disabled{opacity:.6;cursor:default}"
    ].join("\n");
    document.head.appendChild(s);
  }

  function cerrar() {
    var ov = document.getElementById("tvcupo");
    if (ov) ov.remove();
  }

  function editar() {
    if (!esAdmin()) return;
    estilos();
    cerrar();
    var ov = document.createElement("div");
    ov.id = "tvcupo";
    ov.innerHTML =
      '<div class="tvcupo-c" role="dialog" aria-modal="true" aria-labelledby="tvcupo-t">' +
        '<div class="tvcupo-t" id="tvcupo-t">Cupo del taller</div>' +
        '<div class="tvcupo-d">¿Cuántas motos puede tener la agencia al mismo tiempo en servicio? ' +
          'Cuentan de Recepción a En Reparación; en Listo y Entregado ya no cuentan. ' +
          'Al llenarse solo se muestra el aviso: se pueden seguir recibiendo motos.</div>' +
        '<label class="tvcupo-l">Límite de motos' +
          '<input class="tvcupo-i" type="number" inputmode="numeric" min="1" max="' + MAX + '" step="1" value="' + esc(limite) + '">' +
        '</label>' +
        '<div class="tvcupo-e" aria-live="polite"></div>' +
        '<div class="tvcupo-b">' +
          '<button type="button" class="tvcupo-btn2" data-a="cancelar">Cancelar</button>' +
          '<button type="button" class="tvcupo-go" data-a="guardar">Guardar</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);

    var inp = ov.querySelector(".tvcupo-i");
    var err = ov.querySelector(".tvcupo-e");
    var go = ov.querySelector('[data-a="guardar"]');
    var guardando = false;
    var original = String(limite);
    inp.focus();
    inp.select();

    // Trae el valor más reciente por si otro administrador lo cambió.
    cargar().then(function (v) {
      if (document.getElementById("tvcupo") === ov && inp.value === original) {
        inp.value = String(v);
        original = String(v);
      }
    });

    function enviar() {
      if (guardando) return;
      var n = valido(inp.value);
      if (!n) { err.textContent = "Escribe un número entero entre 1 y " + MAX + "."; inp.focus(); return; }
      guardando = true;
      go.disabled = true;
      go.textContent = "Guardando...";
      err.textContent = "";
      guardar(n).then(function () {
        cerrar();
      }).catch(function (e) {
        guardando = false;
        go.disabled = false;
        go.textContent = "Guardar";
        var m = (e && e.message) || "No se pudo guardar.";
        if (/CONFLICTO/.test(m)) m = "Otro administrador lo acaba de cambiar. Revisa el número y vuelve a guardar.";
        err.textContent = m;
        cargado = false;
        cargar().then(function (v) { inp.value = String(v); original = String(v); });
      });
    }

    ov.addEventListener("click", function (e) {
      var a = e.target.closest ? e.target.closest("[data-a]") : null;
      var accion = a ? a.getAttribute("data-a") : "";
      if (accion === "guardar") enviar();
      else if (!guardando && (accion === "cancelar" || e.target === ov)) cerrar();
    });
    ov.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !guardando) cerrar();
      else if (e.key === "Enter" && e.target === inp) { e.preventDefault(); enviar(); }
    });
  }

  // ---------------- suscripción (la usa index.html) ----------------
  function suscribir(fn) {
    subs.push(fn);
    fn(limite);
    if (!cargado || Date.now() - ultimaCarga > 60000) cargar();
    return function () { subs = subs.filter(function (g) { return g !== fn; }); };
  }

  // Si un administrador cambia el límite en otro equipo, los demás lo ven al
  // regresar a la pestaña o, como máximo, en 5 minutos.
  function refrescar(min) {
    if (subs.length && document.visibilityState !== "hidden" && Date.now() - ultimaCarga > min) cargar();
  }
  document.addEventListener("visibilitychange", function () { refrescar(60000); });
  setInterval(function () { refrescar(5 * 60000 - 1000); }, 5 * 60000);

  window.TVS_Cupo = {
    BASE: BASE,
    CUENTAN: CUENTAN.slice(),
    limite: function () { return limite; },
    contar: contar,
    cargar: cargar,
    suscribir: suscribir,
    editar: editar,
    guardar: guardar
  };
})();
