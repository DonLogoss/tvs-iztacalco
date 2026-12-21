// ============================================================
//  Cambiar mi contraseña — TVS Iztacalco
//
//  Cada usuario cambia SU PROPIA contraseña sin entrar a Supabase:
//  pide la contraseña actual, la nueva y confirmarla.
//  • Botón con llave junto a «Cerrar sesión» (computadora) y
//    «Cambiar mi contraseña» en el menú del celular.
//  • La contraseña se guarda solo en Supabase Auth (cifrada).
//    Esta página nunca la guarda ni la escribe en la auditoría;
//    en Reportes / Auditoría solo queda «X cambió su contraseña».
//  • Si alguien OLVIDÓ su contraseña, esto no sirve (pide la actual):
//    el administrador le pone una nueva desde Supabase (ver README.md).
//
//  index.html llama a window.TVS_Password.abrir().
//  Usa window.TVS_AUTH (supabase-api.js) y window.__tvsTallerCtx.
// ============================================================
(function () {
  "use strict";
  if (window.TVS_Password) return;

  function ctx() { return window.__tvsTallerCtx || {}; }
  function auth() { return window.TVS_AUTH || {}; }
  function minimo() { return auth().MIN_PASS || 8; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function estilos() {
    if (document.getElementById("tvpass-css")) return;
    var s = document.createElement("style");
    s.id = "tvpass-css";
    s.textContent = [
      "#tvpass{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:16px;font:15px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#f4f4f5}",
      "#tvpass *{box-sizing:border-box}",
      "#tvpass .tvpass-c{width:100%;max-width:400px;max-height:100%;overflow:auto;background:#131316;border:1px solid #2e3038;border-radius:20px;padding:22px}",
      "#tvpass .tvpass-t{font-size:18px;font-weight:800;margin-bottom:4px}",
      "#tvpass .tvpass-d{color:#a1a1aa;font-size:13px;margin-bottom:16px;word-break:break-all}",
      "#tvpass .tvpass-l{display:block;font-size:12px;color:#a1a1aa;margin-bottom:12px}",
      "#tvpass .tvpass-i{display:block;width:100%;margin-top:6px;background:#1c1d22;border:1px solid #2e3038;border-radius:12px;padding:12px;color:#f4f4f5;font:inherit;font-size:16px}",
      "#tvpass .tvpass-i:focus{outline:2px solid #d97706;outline-offset:1px}",
      "#tvpass .tvpass-v{display:flex;align-items:center;gap:8px;font-size:13px;color:#a1a1aa;cursor:pointer;user-select:none}",
      "#tvpass .tvpass-v input{width:18px;height:18px;accent-color:#d97706}",
      "#tvpass .tvpass-e{min-height:20px;color:#f87171;font-size:13px;margin-top:8px}",
      "#tvpass .tvpass-ok{background:#052e1c;border:1px solid #065f46;color:#6ee7b7;border-radius:12px;padding:12px;font-size:14px;margin-bottom:12px}",
      "#tvpass .tvpass-b{display:flex;gap:8px;margin-top:8px}",
      "#tvpass button{font:inherit;cursor:pointer;min-height:46px;border-radius:12px;padding:0 16px;font-weight:700}",
      "#tvpass .tvpass-btn2{background:#1c1d22;border:1px solid #2e3038;color:#f4f4f5}",
      "#tvpass .tvpass-go{flex:1;background:#d97706;border:1px solid #f59e0b;color:#fff}",
      "#tvpass .tvpass-go:disabled{opacity:.6;cursor:default}",
      "#tvpass .tvpass-u{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}"
    ].join("\n");
    document.head.appendChild(s);
  }

  function cerrar() {
    var ov = document.getElementById("tvpass");
    if (ov) ov.remove();
  }

  function abrir() {
    var a = auth();
    if (typeof a.cambiarPassword !== "function" || typeof a.activa !== "function" || !a.activa()) {
      alert("Inicia sesión para cambiar tu contraseña.");
      return;
    }
    estilos();
    cerrar();
    var correo = typeof a.correo === "function" ? a.correo() : "";
    var min = minimo();
    var ov = document.createElement("div");
    ov.id = "tvpass";
    ov.innerHTML =
      '<form class="tvpass-c" role="dialog" aria-modal="true" aria-labelledby="tvpass-t" novalidate>' +
        '<div class="tvpass-t" id="tvpass-t">Cambiar mi contraseña</div>' +
        '<div class="tvpass-d">' + (correo ? "Usuario: " + esc(correo) : "") + "</div>" +
        // Campo oculto para que el navegador o el gestor de contraseñas sepa de qué cuenta es.
        '<input class="tvpass-u" type="email" name="username" autocomplete="username" tabindex="-1" aria-hidden="true" readonly value="' + esc(correo) + '">' +
        '<label class="tvpass-l">Contraseña actual' +
          '<input class="tvpass-i" type="password" name="actual" autocomplete="current-password" required>' +
        "</label>" +
        '<label class="tvpass-l">Contraseña nueva (mínimo ' + min + " caracteres)" +
          '<input class="tvpass-i" type="password" name="nueva" autocomplete="new-password" minlength="' + min + '" required>' +
        "</label>" +
        '<label class="tvpass-l">Repite la contraseña nueva' +
          '<input class="tvpass-i" type="password" name="repite" autocomplete="new-password" minlength="' + min + '" required>' +
        "</label>" +
        '<label class="tvpass-v"><input type="checkbox" data-a="ver"> Mostrar contraseñas</label>' +
        '<div class="tvpass-e" aria-live="polite"></div>' +
        '<div class="tvpass-b">' +
          '<button type="button" class="tvpass-btn2" data-a="cancelar">Cancelar</button>' +
          '<button type="submit" class="tvpass-go">Guardar</button>' +
        "</div>" +
      "</form>";
    document.body.appendChild(ov);

    var form = ov.querySelector("form");
    var campos = form.querySelectorAll(".tvpass-i");
    var actual = form.elements.actual;
    var nueva = form.elements.nueva;
    var repite = form.elements.repite;
    var err = form.querySelector(".tvpass-e");
    var go = form.querySelector(".tvpass-go");
    var guardando = false;
    actual.focus();

    function fallo(msg, campo) {
      err.textContent = msg;
      if (campo) { campo.focus(); campo.select(); }
    }

    function listo() {
      // Borra lo escrito y deja solo el aviso.
      for (var i = 0; i < campos.length; i++) campos[i].value = "";
      form.innerHTML =
        '<div class="tvpass-t" id="tvpass-t">Cambiar mi contraseña</div>' +
        '<div class="tvpass-ok" role="status">✓ Listo, tu contraseña cambió. La próxima vez que entres usa la nueva.</div>' +
        '<div class="tvpass-b"><button type="button" class="tvpass-go" data-a="cancelar">Cerrar</button></div>';
      var b = form.querySelector("button");
      if (b) b.focus();
    }

    function enviar() {
      if (guardando) return;
      err.textContent = "";
      if (!actual.value) return fallo("Escribe tu contraseña actual.", actual);
      if (nueva.value.length < min) return fallo("La contraseña nueva debe tener al menos " + min + " caracteres.", nueva);
      if (nueva.value !== repite.value) return fallo("Las dos contraseñas nuevas no son iguales.", repite);
      if (nueva.value === actual.value) return fallo("La contraseña nueva debe ser distinta a la actual.", nueva);

      guardando = true;
      go.disabled = true;
      go.textContent = "Guardando...";
      auth().cambiarPassword(actual.value, nueva.value).then(function () {
        guardando = false;
        listo();
        var c = ctx();
        var u = c.usuario || {};
        if (typeof c.audit === "function") {
          try {
            Promise.resolve(c.audit("Cambio de contraseña",
              (u.nombre || u.username || "Usuario") + " cambió su contraseña", "auth")).catch(function () {});
          } catch (e) { /* la auditoría no debe impedir el cambio */ }
        }
      }).catch(function (e) {
        guardando = false;
        go.disabled = false;
        go.textContent = "Guardar";
        var m = (e && e.message) || "No se pudo cambiar la contraseña.";
        fallo(m, /contraseña actual/i.test(m) ? actual : nueva);
      });
    }

    form.addEventListener("submit", function (e) { e.preventDefault(); enviar(); });
    form.addEventListener("change", function (e) {
      if (e.target.getAttribute("data-a") !== "ver") return;
      for (var i = 0; i < campos.length; i++) campos[i].type = e.target.checked ? "text" : "password";
    });
    // Cerrar al tocar fuera solo si el toque empezó fuera (no al seleccionar texto).
    var tocoFuera = false;
    ov.addEventListener("mousedown", function (e) { tocoFuera = e.target === ov; });
    ov.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest('[data-a="cancelar"]') : null;
      if (!guardando && (b || (e.target === ov && tocoFuera))) cerrar();
    });
    ov.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !guardando) cerrar();
    });
  }

  window.TVS_Password = { abrir: abrir, cerrar: cerrar };
})();
