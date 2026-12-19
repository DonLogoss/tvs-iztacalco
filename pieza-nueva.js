// ============================================================
//  Pieza nueva — TVS Iztacalco
//
//  Cuando una orden de servicio necesita una pieza que NO está en el
//  inventario (se compra aparte), desde aquí se da de alta:
//    • Queda en Inventario Refacciones (colección «productos») con su
//      COSTO y su MONTO PÚBLICO, y sale en el Excel del inventario.
//    • Entra con 0 piezas (se compró para esa moto), así la orden la marca
//      como «falta» hasta que llega.
//    • Código automático con el mismo formato del inventario: RF-BAL-001.
//    • Queda en Reportes / Auditoría quién la dio de alta.
//
//  Se usa desde Modo Taller (paso Diagnóstico) y desde el formulario de
//  servicio de Postventa:
//    window.TVS_PiezaNueva.abrir({
//      nombre, folio, productos, usuario, audit,
//      alCrear: function (registro, esNueva) { ... }
//    })
// ============================================================
(function () {
  "use strict";
  if (window.TVS_PiezaNueva) return;

  var COL = "productos";
  var PREFIJO = { motos: "MT", refacciones: "RF", accesorios: "AC", cascos: "CS", lubricantes: "LB" };
  var st = null;

  // ---------------- utilidades ----------------
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function txt(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function norm(s) {
    return txt(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  function dinero(n) {
    return "$" + (Number(n) || 0).toLocaleString("es-MX", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  // Acepta «1,250.50», «$350», «350.5». Devuelve null si no es un número válido.
  function numero(s) {
    var t = String(s == null ? "" : s).replace(/[$\s]/g, "").replace(/,/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
    return Math.round(parseFloat(t) * 100) / 100;
  }

  // Mismas 3 letras que usa el generador de códigos del inventario.
  function letras(nombre) {
    if (!nombre) return "GEN";
    var q = String(nombre).trim();
    var partes = q.split(/[\s\-_]+/).filter(function (p) { return p.length > 0; });
    if (!partes.length) return "GEN";
    var z = partes[0].normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]/g, "");
    if (!z.length) z = q.replace(/[^A-Za-z0-9]/g, "").slice(0, 3) || "GEN";
    var y = z.slice(0, 3).toUpperCase();
    if (y.length < 3) y = (z + "XXX").slice(0, 3).toUpperCase();
    return y;
  }

  function skus(productos) {
    var set = {};
    (productos || []).forEach(function (p) {
      var s = p && p.value && p.value.sku;
      if (s) set[String(s).trim().toUpperCase()] = true;
    });
    return set;
  }

  // Siguiente código libre: RF-XXX-001, RF-XXX-002…
  function codigo(nombre, productos, categoria) {
    var base = (PREFIJO[categoria || "refacciones"] || "RF") + "-" + letras(nombre) + "-";
    var usados = skus(productos), max = 0;
    Object.keys(usados).forEach(function (s) {
      if (s.indexOf(base) === 0) {
        var m = /^(\d+)$/.exec(s.slice(base.length));
        if (m) max = Math.max(max, parseInt(m[1], 10));
      }
    });
    var n = max + 1, c;
    do { c = base + String(n).padStart(3, "0"); n++; } while (usados[c]);
    return c;
  }

  function parecidos(nombre, productos) {
    var q = norm(nombre);
    if (q.length < 3) return [];
    var palabras = q.split(" ").filter(function (w) { return w.length >= 3; });
    return (productos || []).filter(function (p) {
      var v = p && p.value;
      if (!v || v.categoria === "motos") return false;
      var n = norm(v.nombre) + " " + norm(v.sku);
      if (n.indexOf(q) !== -1) return true;
      // todas las palabras escritas aparecen en el nombre
      return palabras.length > 1 && palabras.every(function (w) { return n.indexOf(w) !== -1; });
    }).slice(0, 4);
  }

  function igual(nombre, productos) {
    var q = norm(nombre);
    return (productos || []).filter(function (p) {
      return p && p.value && p.value.categoria !== "motos" && norm(p.value.nombre) === q;
    })[0] || null;
  }

  // ---------------- estilos ----------------
  function estilos() {
    if (document.getElementById("tvpn-css")) return;
    var s = document.createElement("style");
    s.id = "tvpn-css";
    s.textContent = [
      "#tvpn{position:fixed;inset:0;z-index:2147483600;background:rgba(0,0,0,.72);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:max(16px,env(safe-area-inset-top)) 12px 24px;font:15px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#f4f4f5}",
      "#tvpn *{box-sizing:border-box}",
      "#tvpn .tvpn-c{width:100%;max-width:460px;margin:auto 0;background:#131316;border:1px solid #2e3038;border-radius:20px;padding:20px}",
      "#tvpn .tvpn-t{font-size:18px;font-weight:800}",
      "#tvpn .tvpn-d{color:#a1a1aa;font-size:13px;margin:4px 0 14px}",
      "#tvpn .tvpn-campo{margin-bottom:12px}",
      "#tvpn label{display:block;font-size:12px;color:#a1a1aa;margin-bottom:5px}",
      "#tvpn label b{color:#f59e0b;font-weight:700}",
      "#tvpn .tvpn-i{display:block;width:100%;background:#1c1d22;border:1px solid #2e3038;border-radius:12px;padding:11px 12px;color:#f4f4f5;font:inherit;font-size:16px}",
      "#tvpn .tvpn-i:focus{outline:2px solid #d97706;outline-offset:1px}",
      "#tvpn .tvpn-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.02em}",
      "#tvpn .tvpn-fila{display:grid;grid-template-columns:1fr 1fr;gap:10px}",
      "#tvpn .tvpn-ayuda{font-size:12px;color:#a1a1aa;margin-top:4px}",
      "#tvpn .tvpn-ojo{font-size:12px;color:#fbbf24;margin-top:4px}",
      "#tvpn .tvpn-ya{background:#1c1a10;border:1px solid #713f12;border-radius:12px;padding:10px;margin-bottom:12px}",
      "#tvpn .tvpn-ya-t{font-size:12px;color:#fcd34d;margin-bottom:6px}",
      "#tvpn .tvpn-ya-i{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-top:1px solid #2e2a1a}",
      "#tvpn .tvpn-ya-i:first-of-type{border-top:0}",
      "#tvpn .tvpn-ya-i small{display:block;color:#a1a1aa;font-size:12px}",
      "#tvpn .tvpn-nota{background:#15161a;border:1px solid #2e3038;border-radius:12px;padding:10px;font-size:13px;color:#d4d4d8;margin-bottom:4px}",
      "#tvpn .tvpn-e{min-height:20px;color:#f87171;font-size:13px;margin:8px 0 4px}",
      "#tvpn .tvpn-b{display:flex;gap:8px}",
      "#tvpn button{font:inherit;cursor:pointer;border-radius:12px;font-weight:700;color:#f4f4f5}",
      "#tvpn .tvpn-btn2{min-height:46px;padding:0 16px;background:#1c1d22;border:1px solid #2e3038}",
      "#tvpn .tvpn-go{flex:1;min-height:46px;padding:0 16px;background:#d97706;border:1px solid #f59e0b;color:#fff}",
      "#tvpn .tvpn-usar{min-height:36px;padding:0 12px;background:#27272a;border:1px solid #3f3f46;font-size:13px;white-space:nowrap}",
      "#tvpn button:disabled{opacity:.6;cursor:default}",
      "@media (max-width:420px){#tvpn .tvpn-fila{grid-template-columns:1fr}}"
    ].join("\n");
    document.head.appendChild(s);
  }

  // ---------------- ventana ----------------
  function cerrar() {
    if (!st) return;
    window.removeEventListener("keydown", st.tecla, true);
    if (st.el && st.el.parentNode) st.el.parentNode.removeChild(st.el);
    var volver = st.foco;
    st = null;
    try { if (volver && volver.focus) volver.focus(); } catch (e) { /* nada */ }
  }

  function abrir(opts) {
    opts = opts || {};
    cerrar();
    estilos();
    st = {
      opts: opts,
      productos: (opts.productos || []).slice(),
      codigoManual: false,
      guardando: false,
      foco: document.activeElement,
      el: document.createElement("div")
    };
    st.el.id = "tvpn";
    var nombre = txt(opts.nombre);
    st.el.innerHTML =
      '<div class="tvpn-c" role="dialog" aria-modal="true" aria-labelledby="tvpn-t">' +
        '<div class="tvpn-t" id="tvpn-t">Pieza nueva (no está en inventario)</div>' +
        '<div class="tvpn-d">Se da de alta en <b>Inventario Refacciones</b> (sale en el Excel) y se agrega a la orden' +
          (opts.folio ? " " + esc(opts.folio) : "") + ".</div>" +
        '<div class="tvpn-campo"><label for="tvpn-nombre">Nombre de la pieza <b>*</b></label>' +
          '<input id="tvpn-nombre" class="tvpn-i" data-c="nombre" autocomplete="off" maxlength="120" placeholder="Ej. Balata trasera Neo NX" value="' + esc(nombre) + '"></div>' +
        '<div data-z="parecidos"></div>' +
        '<div class="tvpn-fila">' +
          '<div class="tvpn-campo"><label for="tvpn-costo">Costo (lo que pagó la agencia) <b>*</b></label>' +
            '<input id="tvpn-costo" class="tvpn-i" data-c="costo" inputmode="decimal" autocomplete="off" placeholder="$0.00"></div>' +
          '<div class="tvpn-campo"><label for="tvpn-precio">Precio al público <b>*</b></label>' +
            '<input id="tvpn-precio" class="tvpn-i" data-c="precio" inputmode="decimal" autocomplete="off" placeholder="$0.00">' +
            '<div data-z="margen"></div></div>' +
        '</div>' +
        '<div class="tvpn-campo"><label for="tvpn-prov">Proveedor (dónde se compró)</label>' +
          '<input id="tvpn-prov" class="tvpn-i" data-c="proveedor" autocomplete="off" maxlength="80" placeholder="Opcional"></div>' +
        '<div class="tvpn-campo"><label for="tvpn-sku">Código</label>' +
          '<input id="tvpn-sku" class="tvpn-i tvpn-mono" data-c="sku" autocomplete="off" maxlength="40">' +
          '<div class="tvpn-ayuda">Se genera solo (formato RF-BAL-001). Puedes cambiarlo si la pieza ya trae código.</div></div>' +
        '<div class="tvpn-nota">Entra al inventario con <b>0 piezas</b>: se compró para esta moto, así que la orden la marca como «falta» hasta que llegue.</div>' +
        '<div class="tvpn-e" aria-live="polite" data-z="error"></div>' +
        '<div class="tvpn-b">' +
          '<button type="button" class="tvpn-btn2" data-a="cancelar">Cancelar</button>' +
          '<button type="button" class="tvpn-go" data-a="guardar">Dar de alta y agregar</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(st.el);

    st.tecla = function (e) {
      if (!st) return;
      if (e.key === "Escape") {
        e.stopPropagation();          // que no cierre también la ventana de abajo (Modo Taller)
        e.preventDefault();
        if (!st.guardando) cerrar();
      } else if (e.key === "Enter" && st.el.contains(e.target) && e.target.tagName === "INPUT") {
        e.preventDefault();
        guardar();
      }
    };
    window.addEventListener("keydown", st.tecla, true);
    st.el.addEventListener("input", alEscribir);
    st.el.addEventListener("click", alClic);

    actualizarCodigo();
    pintarParecidos();
    var primero = st.el.querySelector(nombre ? '[data-c="costo"]' : '[data-c="nombre"]');
    if (primero) primero.focus();

    // Trae el inventario al día (por si alguien dio de alta piezas hace poco).
    if (typeof window.TVS_API === "function") {
      listarProductos().then(function (lista) {
        if (!st || !lista) return;
        st.productos = lista;
        actualizarCodigo();
        pintarParecidos();
      }).catch(function () { /* se usa la lista que ya había */ });
    }
  }

  async function listarProductos() {
    var out = [], cur;
    do {
      var r = await window.TVS_API("records.list", { collection: COL, limit: 100, cursor: cur });
      out = out.concat(r.records || []);
      cur = r.next_cursor;
    } while (cur);
    return out;
  }

  function campo(c) { return st.el.querySelector('[data-c="' + c + '"]'); }
  function zona(z) { return st.el.querySelector('[data-z="' + z + '"]'); }
  function error(m) { var z = zona("error"); if (z) z.textContent = m || ""; }

  function actualizarCodigo() {
    if (!st || st.codigoManual) return;
    var n = txt(campo("nombre").value);
    campo("sku").value = n ? codigo(n, st.productos) : "";
  }

  function pintarParecidos() {
    if (!st) return;
    var lista = parecidos(campo("nombre").value, st.productos);
    var z = zona("parecidos");
    if (!lista.length) { z.innerHTML = ""; return; }
    z.innerHTML = '<div class="tvpn-ya"><div class="tvpn-ya-t">¿Es alguna de estas? Ya están en el inventario:</div>' +
      lista.map(function (p) {
        var v = p.value;
        return '<div class="tvpn-ya-i"><div><div>' + esc(v.nombre) + "</div><small>" + esc(v.sku || "sin código") +
          " · stock " + esc(Number(v.stock) || 0) + " · " + dinero(v.precio) + "</small></div>" +
          '<button type="button" class="tvpn-usar" data-a="usar" data-id="' + esc(p.id) + '">Usar esta</button></div>';
      }).join("") + "</div>";
  }

  function pintarMargen() {
    var c = numero(campo("costo").value), p = numero(campo("precio").value), z = zona("margen");
    if (c != null && p != null && c > 0 && p > 0 && p < c) {
      z.innerHTML = '<div class="tvpn-ojo">Ojo: el precio al público es menor que el costo.</div>';
    } else z.innerHTML = "";
  }

  function alEscribir(e) {
    var c = e.target.getAttribute("data-c");
    if (c === "nombre") { actualizarCodigo(); pintarParecidos(); }
    else if (c === "sku") { st.codigoManual = txt(e.target.value) !== ""; if (!st.codigoManual) actualizarCodigo(); }
    else if (c === "costo" || c === "precio") pintarMargen();
    error("");
  }

  function alClic(e) {
    if (!st) return;
    if (e.target === st.el) { if (!st.guardando) cerrar(); return; }
    var b = e.target.closest ? e.target.closest("[data-a]") : null;
    if (!b) return;
    var a = b.getAttribute("data-a");
    if (a === "cancelar") { if (!st.guardando) cerrar(); }
    else if (a === "guardar") guardar();
    else if (a === "usar") usar(b.getAttribute("data-id"));
  }

  function usar(id) {
    var p = st.productos.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var fn = st.opts.alCrear;
    cerrar();
    if (typeof fn === "function") fn(p, false);
  }

  async function guardar() {
    if (!st || st.guardando) return;
    var nombre = txt(campo("nombre").value);
    var costo = numero(campo("costo").value);
    var precio = numero(campo("precio").value);
    var proveedor = txt(campo("proveedor").value);
    var sku = txt(campo("sku").value).toUpperCase();

    if (nombre.length < 3) { error("Escribe el nombre de la pieza."); campo("nombre").focus(); return; }
    if (costo == null || costo <= 0) { error("Escribe el costo: solo el número, mayor a 0 (ej. 350 o 350.50)."); campo("costo").focus(); return; }
    if (precio == null || precio <= 0) { error("Escribe el precio al público: solo el número, mayor a 0."); campo("precio").focus(); return; }
    var mismo = igual(nombre, st.productos);
    if (mismo) {
      error("Ya existe «" + mismo.value.nombre + "» (" + (mismo.value.sku || "sin código") + "). Usa «Usar esta» arriba.");
      pintarParecidos();
      return;
    }
    if (!sku) sku = codigo(nombre, st.productos);
    if (!/^[A-Z0-9][A-Z0-9\-_.\/]*$/.test(sku)) { error("El código solo puede llevar letras, números y guiones."); campo("sku").focus(); return; }

    st.guardando = true;
    var go = st.el.querySelector('[data-a="guardar"]');
    go.disabled = true;
    go.textContent = "Guardando...";
    error("");
    try {
      // Revisa en la base de datos que el código no esté ocupado.
      var lista = await listarProductos().catch(function () { return null; });
      if (lista) st.productos = lista;
      var mismo2 = igual(nombre, st.productos);
      if (mismo2) throw new Error("Alguien acaba de dar de alta «" + mismo2.value.nombre + "». Usa «Usar esta» arriba.");
      if (skus(st.productos)[sku]) {
        if (st.codigoManual) throw new Error("El código " + sku + " ya existe en el inventario. Cambia el código o déjalo vacío para que se genere solo.");
        sku = codigo(nombre, st.productos);
      }
      var u = st.opts.usuario || {};
      var value = {
        sku: sku,
        nombre: nombre,
        categoria: "refacciones",
        stock: 0,
        stockMin: 0,
        costo: costo,
        precio: precio,
        proveedor: proveedor,
        ubicacion: "SIN-UBI",
        creadoPor: u.username || "",
        altaDesde: "Postventa" + (st.opts.folio ? " " + st.opts.folio : "")
      };
      var rec = await window.TVS_API("records.create", {
        collection: COL, value: value, idempotency_key: "prod-" + sku + "-" + Date.now()
      });
      if (!rec) throw new Error("No se pudo dar de alta la pieza.");
      if (typeof st.opts.audit === "function") {
        try {
          await st.opts.audit("Agregar producto " + sku,
            "Pieza nueva desde Postventa" + (st.opts.folio ? " (orden " + st.opts.folio + ")" : "") + ": " + nombre +
            " CODIGO " + sku + " COSTO $" + costo + " MONTO $" + precio +
            (proveedor ? " PROVEEDOR " + proveedor : "") + " PIEZAS 0 por " + (u.nombre || u.username || ""),
            "Inventario");
        } catch (e) { /* la auditoría no debe impedir el alta */ }
      }
      var fn = st.opts.alCrear;
      cerrar();
      if (typeof fn === "function") fn(rec, true);
    } catch (e) {
      if (!st) return;
      st.guardando = false;
      go.disabled = false;
      go.textContent = "Dar de alta y agregar";
      error((e && e.message) || "No se pudo guardar. Revisa tu internet e inténtalo otra vez.");
      pintarParecidos();
    }
  }

  window.TVS_PiezaNueva = { abrir: abrir, cerrar: cerrar, codigo: codigo };
})();
