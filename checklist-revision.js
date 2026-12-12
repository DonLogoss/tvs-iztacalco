// ============================================================
//  Revisar Checklist de Producción — TVS Iztacalco
//
//  Ventana que se abre desde Reportes / Auditoría → Puesta en
//  Producción (botón «Revisar Checklist» o cualquier punto del
//  Checklist de Producción). Muestra los productos que no pasan
//  cada punto del checklist y permite corregirlos ahí mismo:
//    • Códigos únicos  → CODIGO vacío o repetido
//    • Piezas          → productos con 0 piezas
//    • Montos          → MONTO PÚBLICO en $0
//    • Ubicaciones     → sin UBICACIÓN o con SIN-UBI
//  Los contadores se recalculan al guardar. Solo un Administrador
//  puede modificar; los demás usuarios solo pueden revisar.
//  Cada guardado queda en la auditoría.
//
//  index.html llama a window.TVS_Checklist.abrir({...}).
// ============================================================
(function () {
  "use strict";

  var CAMPOS = [
    { f: "sku", h: "CODIGO", tipo: "texto" },
    { f: "stock", h: "PIEZAS", tipo: "entero" },
    { f: "ubicacion", h: "UBICACIÓN", tipo: "texto" },
    { f: "precio", h: "MONTO PÚBLICO", tipo: "dinero" }
  ];
  var ETIQUETA = { sku: "CODIGO", stock: "PIEZAS", ubicacion: "UBICACIÓN", precio: "MONTO" };

  var PESTANAS = [
    { k: "codigos", t: "Códigos únicos", campo: "sku", nivel: "falla",
      ayuda: "Productos sin CODIGO o con un CODIGO repetido. Cada producto necesita un código único." },
    { k: "montos", t: "Montos", campo: "precio", nivel: "falla",
      ayuda: "Productos con MONTO PÚBLICO en $0. Escribe el precio de venta." },
    { k: "ubicaciones", t: "Ubicaciones", campo: "ubicacion", nivel: "revisar",
      ayuda: "Productos sin UBICACIÓN o con SIN-UBI. Indica dónde está guardada la pieza." },
    { k: "piezas", t: "Piezas en 0", campo: "stock", nivel: "revisar",
      ayuda: "Productos con 0 piezas. Están permitidos; confirma que de verdad no hay existencia." }
  ];

  var st = null; // estado de la ventana abierta

  // ---------------- utilidades ----------------
  function txt(v) { return v == null ? "" : String(v); }
  function esc(s) {
    return txt(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function pest(k) {
    for (var i = 0; i < PESTANAS.length; i++) if (PESTANAS[i].k === k) return PESTANAS[i];
    return null;
  }
  function $(sel) { return st && st.el ? st.el.querySelector(sel) : null; }
  function sinUbicacion(v) { return !v.ubicacion || !txt(v.ubicacion).trim() || v.ubicacion === "SIN-UBI"; }

  // Mismas reglas que el panel «Checklist de Producción».
  function evaluar(productos) {
    var cuenta = new Map();
    productos.forEach(function (p) {
      var s = txt(p.value.sku).trim();
      if (s) cuenta.set(s, (cuenta.get(s) || 0) + 1);
    });
    var r = { total: productos.length, cuenta: cuenta, vacios: 0, duplicados: 0,
      codigos: [], piezas: [], montos: [], ubicaciones: [] };
    cuenta.forEach(function (n) { if (n > 1) r.duplicados++; });
    productos.forEach(function (p) {
      var v = p.value, s = txt(v.sku).trim(), id = String(p.id);
      if (!s) { r.vacios++; r.codigos.push(id); } else if (cuenta.get(s) > 1) r.codigos.push(id);
      if (v.stock <= 0) r.piezas.push(id);
      if (v.precio <= 0) r.montos.push(id);
      if (sinUbicacion(v)) r.ubicaciones.push(id);
    });
    var K = r.total;
    r.ok = {
      codigos: K > 0 && r.vacios === 0 && r.duplicados === 0,
      piezas: K > 0 && r.piezas.length < K,
      montos: K > 0 && r.montos.length === 0,
      ubicaciones: K > 0 && r.ubicaciones.length === 0
    };
    r.todoOK = r.ok.codigos && r.ok.piezas && r.ok.montos && r.ok.ubicaciones;
    return r;
  }

  function problemas(p) {
    var v = p.value, s = txt(v.sku).trim(), out = [];
    if (!s) out.push({ t: "Sin código", n: "falla" });
    else if (st.ev.cuenta.get(s) > 1) out.push({ t: "Código repetido ×" + st.ev.cuenta.get(s), n: "falla" });
    if (v.precio <= 0) out.push({ t: "Monto $0", n: "falla" });
    if (sinUbicacion(v)) out.push({ t: "Sin ubicación", n: "revisar" });
    if (v.stock <= 0) out.push({ t: "0 piezas", n: "revisar" });
    return out;
  }

  function primeraPendiente(ev) {
    var orden = ["codigos", "montos", "ubicaciones", "piezas"];
    for (var i = 0; i < orden.length; i++) if (ev[orden[i]].length) return orden[i];
    return "codigos";
  }

  function tomarIds() {
    var ids = st.ev[st.pestana].slice();
    var nom = function (id) { return txt(st.mapa[id].value.nombre).toLowerCase(); };
    if (st.pestana === "codigos") {
      ids.sort(function (a, b) {
        var sa = txt(st.mapa[a].value.sku).trim(), sb = txt(st.mapa[b].value.sku).trim();
        return sa === sb ? nom(a).localeCompare(nom(b)) : sa.localeCompare(sb);
      });
    } else {
      ids.sort(function (a, b) { return nom(a).localeCompare(nom(b)); });
    }
    st.ids = ids;
  }

  function sucios() { return Object.keys(st.edits); }

  function original(p, f) { return txt(p.value[f]); }

  // ---------------- estilos ----------------
  function estilos() {
    if (document.getElementById("tvck-css")) return;
    var css = [
      ".tvck-back{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.72);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px}",
      ".tvck-box{background:var(--surface,#131316);color:var(--text,#f5f5f7);border:1px solid var(--border,#2a2a30);border-radius:18px;width:min(1120px,100%);max-height:calc(100vh - 32px);display:flex;flex-direction:column;box-shadow:0 30px 80px rgba(0,0,0,.6);overflow:hidden}",
      ".tvck-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:18px 20px 12px}",
      ".tvck-title{font-weight:800;font-size:17px;display:flex;align-items:center;gap:8px}",
      ".tvck-sub{font-size:12px;color:var(--text-faint,#71717a);margin-top:3px}",
      ".tvck-sub b{color:var(--text-dim,#a1a1aa)}.tvck-sub b.ok{color:#34d399}.tvck-sub b.pend{color:#fbbf24}",
      ".tvck-x{width:34px;height:34px;border-radius:10px;border:1px solid var(--border,#2a2a30);background:var(--surface-2,#1a1a1e);color:var(--text-dim,#a1a1aa);font-size:20px;line-height:1;cursor:pointer;flex:none}",
      ".tvck-x:hover{color:var(--text,#f5f5f7);border-color:var(--border-strong,#3a3a42)}",
      ".tvck-tabs{display:flex;gap:8px;padding:0 20px 12px;overflow-x:auto}",
      ".tvck-tab{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:12px;border:1px solid var(--border,#2a2a30);background:var(--surface-2,#1a1a1e);color:var(--text-dim,#a1a1aa);font-size:13px;font-weight:600;white-space:nowrap;cursor:pointer}",
      ".tvck-tab:hover{border-color:var(--border-strong,#3a3a42);color:var(--text,#f5f5f7)}",
      ".tvck-tab.on{border-color:#C9A227;color:var(--text,#f5f5f7);background:rgba(201,162,39,.12)}",
      ".tvck-tab .n{font-variant-numeric:tabular-nums;color:var(--text-faint,#71717a)}",
      ".tvck-badge{font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;color:#fff}",
      ".tvck-badge.ok{background:#059669}.tvck-badge.falla{background:#dc2626}.tvck-badge.revisar{background:#d97706}",
      ".tvck-tools{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:0 20px 12px}",
      ".tvck-help{font-size:12px;color:var(--text-dim,#a1a1aa);flex:1 1 320px}",
      ".tvck-search{flex:0 1 320px;min-width:200px}",
      ".tvck-ro{margin:0 20px 12px;padding:8px 12px;border-radius:10px;background:rgba(217,119,6,.12);border:1px solid rgba(217,119,6,.35);color:#fcd34d;font-size:12px}",
      ".tvck-list{flex:1;overflow:auto;padding:0 20px 14px;display:flex;flex-direction:column;gap:8px;min-height:140px}",
      ".tvck-row{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1.1fr) minmax(0,.55fr) minmax(0,.9fr) minmax(0,.8fr) 172px;gap:10px;align-items:end;padding:10px 12px;border-radius:12px;background:rgba(0,0,0,.35);border:1px solid var(--border,#2a2a30)}",
      ".tvck-row.sucio{border-color:#C9A227;background:rgba(201,162,39,.06)}",
      ".tvck-row.hecho{border-color:rgba(16,185,129,.5);background:rgba(6,78,59,.18)}",
      ".tvck-name{align-self:center;min-width:0}",
      ".tvck-nom{font-weight:600;font-size:13px;overflow-wrap:anywhere}",
      ".tvck-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}",
      ".tvck-chip,.tvck-cat{font-size:10px;font-weight:700;padding:1px 6px;border-radius:6px}",
      ".tvck-chip.falla{background:rgba(220,38,38,.18);color:#fca5a5}",
      ".tvck-chip.revisar{background:rgba(217,119,6,.18);color:#fcd34d}",
      ".tvck-cat{font-weight:600;background:var(--surface-3,#242429);color:var(--text-faint,#71717a)}",
      ".tvck-f{display:flex;flex-direction:column;gap:3px;min-width:0}",
      ".tvck-f span{font-size:10px;font-weight:700;letter-spacing:.04em;color:var(--text-faint,#71717a)}",
      ".tvck-f.hl span{color:#C9A227}",
      ".tvck-f input,.tvck-search{width:100%;box-sizing:border-box;background:var(--bg,#0a0a0c);border:1px solid var(--border-strong,#3a3a42);color:var(--text,#f5f5f7);border-radius:9px;padding:7px 9px;font-size:13px;outline:none}",
      ".tvck-f.hl input{border-color:rgba(201,162,39,.6)}",
      ".tvck-f input:focus,.tvck-search:focus{border-color:#C9A227;box-shadow:0 0 0 2px rgba(201,162,39,.25)}",
      ".tvck-f input:disabled{opacity:.75;cursor:not-allowed}",
      ".tvck-act{display:flex;align-items:center;gap:8px;justify-content:flex-end;min-height:34px}",
      ".tvck-ok{font-size:12px;color:#34d399;font-weight:700;white-space:nowrap}",
      ".tvck-err{grid-column:1/-1;font-size:12px;color:#fca5a5}",
      ".tvck-empty{padding:44px 10px;text-align:center;color:var(--text-dim,#a1a1aa);font-size:14px}",
      ".tvck-empty b{display:block;color:#34d399;font-size:16px;margin-bottom:4px}",
      ".tvck-foot{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 20px;border-top:1px solid var(--border,#2a2a30);background:var(--surface-2,#1a1a1e)}",
      ".tvck-msg{font-size:12px;color:var(--text-dim,#a1a1aa);flex:1 1 240px}",
      ".tvck-msg.warn{color:#fcd34d}.tvck-msg.err{color:#fca5a5}.tvck-msg.ok{color:#34d399}",
      ".tvck-btns{display:flex;gap:8px;margin-left:auto}",
      ".tvck-btn{padding:9px 14px;border-radius:11px;border:1px solid var(--border-strong,#3a3a42);background:var(--surface-3,#242429);color:var(--text,#f5f5f7);font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}",
      ".tvck-btn:hover:not(:disabled){filter:brightness(1.15)}",
      ".tvck-btn:disabled{opacity:.45;cursor:not-allowed}",
      ".tvck-prim{background:#C9A227;border-color:#C9A227;color:#000}",
      ".tvck-sm{padding:7px 12px;font-size:12px}",
      "@media (max-width:860px){.tvck-back{padding:0}.tvck-box{border-radius:0;max-height:100vh;height:100vh}.tvck-row{grid-template-columns:1fr 1fr}.tvck-name,.tvck-act{grid-column:1/-1}.tvck-act{justify-content:flex-start}}"
    ].join("\n");
    var s = document.createElement("style");
    s.id = "tvck-css";
    s.textContent = css;
    document.head.appendChild(s);
  }

  // ---------------- dibujo ----------------
  function construir() {
    var back = document.createElement("div");
    back.className = "tvck-back";
    back.setAttribute("role", "dialog");
    back.setAttribute("aria-modal", "true");
    back.setAttribute("aria-label", "Revisar Checklist de Producción");
    back.innerHTML =
      '<div class="tvck-box">' +
        '<div class="tvck-head">' +
          '<div><div class="tvck-title">Revisar Checklist de Producción</div><div class="tvck-sub" data-r="resumen"></div></div>' +
          '<button type="button" class="tvck-x" data-a="cerrar" aria-label="Cerrar" title="Cerrar">×</button>' +
        '</div>' +
        '<div class="tvck-tabs" data-r="tabs" role="tablist"></div>' +
        '<div class="tvck-tools"><div class="tvck-help" data-r="ayuda"></div>' +
          '<input type="search" class="tvck-search" data-r="buscar" placeholder="Buscar concepto, código o ubicación…" autocomplete="off"></div>' +
        (st.ctx.esAdmin ? "" : '<div class="tvck-ro">Solo un Administrador puede corregir el inventario. Puedes revisar la lista, pero no guardar cambios.</div>') +
        '<div class="tvck-list" data-r="lista"></div>' +
        '<div class="tvck-foot"><div class="tvck-msg" data-r="msg"></div>' +
          '<div class="tvck-btns"><button type="button" class="tvck-btn" data-a="cerrar">Cerrar</button>' +
          (st.ctx.esAdmin ? '<button type="button" class="tvck-btn tvck-prim" data-a="todos">Guardar cambios</button>' : "") +
        '</div></div>' +
      "</div>";
    back.addEventListener("click", alClic);
    back.addEventListener("input", alEscribir);
    back.addEventListener("keydown", alTecla);
    document.body.appendChild(back);
    st.el = back;
    st.overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", alEsc, true);
  }

  function pintarEncabezado() {
    var ev = st.ev, pend = 0;
    ["codigos", "montos", "ubicaciones"].forEach(function (k) { if (!ev.ok[k]) pend++; });
    if (!ev.ok.piezas) pend++;
    var r = $('[data-r="resumen"]');
    r.innerHTML = ev.todoOK
      ? ev.total + ' productos • <b class="ok">✓ Listo para Producción</b>'
      : ev.total + " productos • <b class=\"pend\">" + pend + " punto" + (pend === 1 ? "" : "s") + " por revisar</b>";

    var tabs = PESTANAS.map(function (t) {
      var ok = ev.ok[t.k], n = ev[t.k].length;
      var badge = ok ? "OK" : (t.nivel === "falla" ? "FALLA" : "REVISAR");
      var cls = ok ? "ok" : t.nivel;
      return '<button type="button" role="tab" class="tvck-tab' + (st.pestana === t.k ? " on" : "") + '" data-tab="' + t.k + '" aria-selected="' + (st.pestana === t.k) + '">' +
        esc(t.t) + ' <span class="n">' + n + '</span><span class="tvck-badge ' + cls + '">' + badge + "</span></button>";
    }).join("");
    $('[data-r="tabs"]').innerHTML = tabs;
    $('[data-r="ayuda"]').textContent = pest(st.pestana).ayuda;
  }

  function chipsHtml(p) {
    var chips = problemas(p).map(function (c) { return '<span class="tvck-chip ' + c.n + '">' + esc(c.t) + "</span>"; }).join("");
    if (!chips) chips = '<span class="tvck-ok">✓ Sin pendientes</span>';
    if (p.value.categoria) chips += '<span class="tvck-cat">' + esc(p.value.categoria) + "</span>";
    return chips;
  }

  function filaHtml(id) {
    var p = st.mapa[id], v = p.value, e = st.edits[id] || {}, t = pest(st.pestana);
    var ro = !st.ctx.esAdmin, sucio = !!st.edits[id], hecho = st.guardados[id] && !sucio;
    var chips = chipsHtml(p);
    var campos = CAMPOS.map(function (c) {
      var val = Object.prototype.hasOwnProperty.call(e, c.f) ? e[c.f] : original(p, c.f);
      var tipo = c.tipo === "texto" ? 'type="text" autocomplete="off" spellcheck="false"'
        : c.tipo === "entero" ? 'type="number" min="0" step="1" inputmode="numeric"'
        : 'type="number" min="0" step="0.01" inputmode="decimal"';
      return '<label class="tvck-f' + (c.f === t.campo ? " hl" : "") + '"><span>' + c.h + "</span>" +
        "<input " + tipo + ' data-f="' + c.f + '" value="' + esc(val) + '"' + (ro ? " disabled" : "") + "></label>";
    }).join("");
    return '<div class="tvck-row' + (sucio ? " sucio" : "") + (hecho ? " hecho" : "") + '" data-id="' + esc(id) + '">' +
      '<div class="tvck-name"><div class="tvck-nom">' + esc(v.nombre || "(sin concepto)") + '</div><div class="tvck-chips">' + chips + "</div></div>" +
      campos +
      '<div class="tvck-act">' + (hecho ? '<span class="tvck-ok">✓ Guardado</span>' : "") +
        (ro ? "" : '<button type="button" class="tvck-btn tvck-sm" data-a="guardar"' + (sucio ? "" : " disabled") + ">Guardar</button>") +
      "</div>" +
      (st.errores[id] ? '<div class="tvck-err">' + esc(st.errores[id]) + "</div>" : "") +
      "</div>";
  }

  function visibles() {
    var q = st.busqueda.trim().toLowerCase();
    if (!q) return st.ids;
    return st.ids.filter(function (id) {
      var v = st.mapa[id].value;
      return (txt(v.nombre) + " " + txt(v.sku) + " " + txt(v.ubicacion)).toLowerCase().indexOf(q) !== -1;
    });
  }

  function pintarLista() {
    var lista = $('[data-r="lista"]'), ids = visibles();
    if (!st.ids.length) {
      lista.innerHTML = '<div class="tvck-empty"><b>✓ Todo correcto</b>No hay productos pendientes en este punto del checklist.</div>';
    } else if (!ids.length) {
      lista.innerHTML = '<div class="tvck-empty">Ningún producto de esta lista coincide con la búsqueda.</div>';
    } else {
      lista.innerHTML = ids.map(filaHtml).join("");
    }
  }

  function repintarFila(id) {
    var viejo = st.el.querySelector('.tvck-row[data-id="' + cssEsc(id) + '"]');
    if (!viejo) return;
    var tmp = document.createElement("div");
    tmp.innerHTML = filaHtml(id);
    viejo.replaceWith(tmp.firstChild);
  }

  function cssEsc(s) { return window.CSS && CSS.escape ? CSS.escape(s) : txt(s).replace(/["\\]/g, "\\$&"); }

  function pintarPie() {
    var btn = $('[data-a="todos"]');
    if (!btn) return;
    var n = sucios().length;
    btn.textContent = n ? "Guardar cambios (" + n + ")" : "Guardar cambios";
    btn.disabled = !n || st.ocupado;
  }

  function mensaje(texto, tipo) {
    var m = $('[data-r="msg"]');
    if (!m) return;
    m.className = "tvck-msg" + (tipo ? " " + tipo : "");
    m.textContent = texto || "";
  }

  // ---------------- eventos ----------------
  function alClic(ev) {
    if (ev.target === st.el) { intentarCerrar(); return; }
    var tab = ev.target.closest("[data-tab]");
    if (tab) { cambiarPestana(tab.getAttribute("data-tab")); return; }
    var a = ev.target.closest("[data-a]");
    if (!a) return;
    var accion = a.getAttribute("data-a");
    if (accion === "cerrar") intentarCerrar();
    else if (accion === "todos") guardarTodos();
    else if (accion === "guardar") {
      var fila = a.closest(".tvck-row");
      if (fila) guardarFila(fila.getAttribute("data-id"));
    }
  }

  function alEscribir(ev) {
    var t = ev.target;
    if (t.getAttribute("data-r") === "buscar") { st.busqueda = t.value; pintarLista(); return; }
    var f = t.getAttribute("data-f");
    if (!f) return;
    var fila = t.closest(".tvck-row"), id = fila.getAttribute("data-id"), p = st.mapa[id];
    var e = st.edits[id] || {};
    if (t.value === original(p, f)) delete e[f]; else e[f] = t.value;
    if (Object.keys(e).length) st.edits[id] = e; else delete st.edits[id];
    st.avisoCerrar = false;
    var sucio = !!st.edits[id];
    fila.classList.toggle("sucio", sucio);
    if (sucio) fila.classList.remove("hecho");
    var b = fila.querySelector('[data-a="guardar"]');
    if (b) b.disabled = !sucio || st.ocupado;
    pintarPie();
  }

  function alTecla(ev) {
    if (ev.key === "Enter" && ev.target.getAttribute("data-f")) {
      ev.preventDefault();
      var fila = ev.target.closest(".tvck-row");
      if (fila && st.edits[fila.getAttribute("data-id")]) guardarFila(fila.getAttribute("data-id"));
    }
  }

  function alEsc(ev) {
    if (ev.key === "Escape" && st) { ev.preventDefault(); ev.stopPropagation(); intentarCerrar(); }
  }

  function cambiarPestana(k) {
    if (!pest(k) || k === st.pestana) return;
    st.pestana = k;
    tomarIds();
    pintarEncabezado();
    pintarLista();
    var l = $('[data-r="lista"]');
    if (l) l.scrollTop = 0;
  }

  // ---------------- guardar ----------------
  function fallo(id, texto) {
    st.errores[id] = texto;
    return { ok: false, error: texto };
  }

  async function guardarUno(id) {
    var p = st.mapa[id], e = st.edits[id];
    if (!p || !e) return { ok: true, nada: true };
    var v = p.value, nuevo = Object.assign({}, v);
    if ("sku" in e) {
      var s = e.sku.trim();
      if (!s) return fallo(id, "El CODIGO no puede quedar vacío.");
      if (s !== txt(v.sku).trim()) {
        var otro = st.productos.find(function (q) { return String(q.id) !== id && txt(q.value.sku).trim() === s; });
        if (otro) return fallo(id, "El CODIGO " + s + " ya lo tiene «" + txt(otro.value.nombre) + "». Usa otro código.");
      }
      nuevo.sku = s;
    }
    if ("stock" in e) {
      var ts = e.stock.trim(), n = Number(ts);
      if (ts === "" || !Number.isInteger(n) || n < 0) return fallo(id, "PIEZAS debe ser un número entero de 0 o más.");
      nuevo.stock = n;
    }
    if ("ubicacion" in e) {
      var u = e.ubicacion.trim();
      if (!u) return fallo(id, "La UBICACIÓN no puede quedar vacía.");
      nuevo.ubicacion = u;
    }
    if ("precio" in e) {
      var tp = e.precio.trim(), m = Number(tp);
      if (tp === "" || !isFinite(m) || m < 0) return fallo(id, "MONTO PÚBLICO debe ser un número de 0 o más.");
      nuevo.precio = Math.round(m * 100) / 100;
    }
    var cambios = [];
    CAMPOS.forEach(function (c) {
      if (txt(v[c.f]) !== txt(nuevo[c.f])) cambios.push(ETIQUETA[c.f] + " " + (txt(v[c.f]) || "(vacío)") + " → " + txt(nuevo[c.f]));
    });
    if (!cambios.length) { delete st.edits[id]; delete st.errores[id]; return { ok: true, nada: true }; }
    var usuario = st.ctx.usuario || {};
    if (!nuevo.creadoPor && usuario.username) nuevo.creadoPor = usuario.username;
    try {
      await window.TVS_API("records.replace", { collection: "productos", id: p.id, value: nuevo });
    } catch (err) {
      return fallo(id, "No se pudo guardar: " + ((err && err.message) || err));
    }
    p.value = nuevo;
    delete st.edits[id];
    delete st.errores[id];
    st.guardados[id] = true;
    st.cambios++;
    return { ok: true, desc: txt(nuevo.nombre) + " (" + nuevo.sku + "): " + cambios.join(", ") };
  }

  function auditar(accion, detalle) {
    var ctx = st.ctx, u = ctx.usuario || {};
    try {
      if (ctx.audit) ctx.audit(accion, detalle + " — por " + (u.nombre || u.username || "?") + " (@" + (u.username || "?") + ") desde Revisar Checklist", "Inventario");
    } catch (e) { /* no bloquear */ }
  }

  function despuesDeGuardar(ids) {
    st.ev = evaluar(st.productos);
    pintarEncabezado();
    ids.forEach(repintarFila);
    // los demás productos pueden cambiar de estado (p. ej. un código que ya no está repetido)
    st.el.querySelectorAll(".tvck-row").forEach(function (fila) {
      var p = st.mapa[fila.getAttribute("data-id")], c = fila.querySelector(".tvck-chips");
      if (p && c) c.innerHTML = chipsHtml(p);
    });
    pintarPie();
  }

  function bloquear(si) {
    st.ocupado = si;
    st.el.querySelectorAll('[data-a="guardar"]').forEach(function (b) {
      var fila = b.closest(".tvck-row");
      b.disabled = si || !st.edits[fila.getAttribute("data-id")];
    });
    pintarPie();
  }

  async function guardarFila(id) {
    if (!st || st.ocupado) return;
    if (!st.ctx.esAdmin) { mensaje("Solo un Administrador puede modificar el inventario.", "err"); return; }
    bloquear(true);
    mensaje("Guardando…");
    var r = await guardarUno(id);
    if (!st) return;
    bloquear(false);
    despuesDeGuardar([id]);
    if (!r.ok) mensaje(r.error, "err");
    else if (r.nada) mensaje("No había cambios que guardar.");
    else {
      mensaje("✓ Guardado: " + r.desc, "ok");
      auditar("Checklist: editar producto " + txt(st.mapa[id].value.sku), r.desc);
    }
  }

  async function guardarTodos() {
    if (!st || st.ocupado) return;
    if (!st.ctx.esAdmin) { mensaje("Solo un Administrador puede modificar el inventario.", "err"); return; }
    var ids = sucios();
    if (!ids.length) return;
    bloquear(true);
    var bien = [], errores = 0;
    for (var i = 0; i < ids.length; i++) {
      mensaje("Guardando " + (i + 1) + " de " + ids.length + "…");
      var r = await guardarUno(ids[i]);
      if (!st) return;
      if (!r.ok) errores++;
      else if (!r.nada) bien.push(r.desc);
    }
    bloquear(false);
    despuesDeGuardar(ids);
    if (bien.length) {
      var detalle = bien.join("; ");
      if (detalle.length > 1800) detalle = detalle.slice(0, 1800) + "…";
      auditar("Checklist: corregir " + bien.length + " producto" + (bien.length === 1 ? "" : "s"), detalle);
    }
    if (errores) mensaje("Se guardaron " + bien.length + "; " + errores + " con error (revisa los mensajes en rojo).", "err");
    else mensaje("✓ Se guardaron " + bien.length + " producto" + (bien.length === 1 ? "" : "s") + ".", "ok");
  }

  // ---------------- abrir / cerrar ----------------
  function intentarCerrar() {
    if (!st) return;
    if (st.ocupado) { mensaje("Espera a que termine de guardar…", "warn"); return; }
    var n = sucios().length;
    if (n && !st.avisoCerrar) {
      st.avisoCerrar = true;
      mensaje("Tienes " + n + " producto" + (n === 1 ? "" : "s") + " con cambios sin guardar. Pulsa «Cerrar» otra vez para descartarlos.", "warn");
      return;
    }
    cerrarYa();
  }

  function cerrarYa() {
    if (!st) return;
    var ctx = st.ctx, hubo = st.cambios > 0;
    document.removeEventListener("keydown", alEsc, true);
    if (st.el && st.el.parentNode) st.el.parentNode.removeChild(st.el);
    document.body.style.overflow = st.overflow || "";
    st = null;
    if (hubo && ctx.recargar) { try { ctx.recargar(); } catch (e) { /* nada */ } }
  }

  function abrir(ctx) {
    ctx = ctx || {};
    if (st) cerrarYa();
    if (!window.TVS_API) { if (ctx.toast) ctx.toast("Recarga la página (falta supabase-api.js)"); return; }
    estilos();
    var productos = (ctx.productos || []).map(function (p) { return { id: p.id, value: Object.assign({}, p.value) }; });
    var mapa = {};
    productos.forEach(function (p) { mapa[String(p.id)] = p; });
    st = { ctx: ctx, productos: productos, mapa: mapa, edits: {}, guardados: {}, errores: {},
      busqueda: "", ocupado: false, cambios: 0, avisoCerrar: false };
    st.ev = evaluar(productos);
    st.pestana = pest(ctx.pestana) ? ctx.pestana : primeraPendiente(st.ev);
    construir();
    tomarIds();
    pintarEncabezado();
    pintarLista();
    pintarPie();
    var tab = $(".tvck-tab.on");
    if (tab) tab.focus();
  }

  window.TVS_Checklist = {
    abrir: abrir,
    cerrar: intentarCerrar,
    // para pruebas
    _evaluar: evaluar
  };
})();
