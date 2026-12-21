// Adaptador: reemplaza el servidor de Meta AI ("actions") por Supabase.
// Implementa records.list / records.create / records.replace / records.delete
// con la misma forma de respuesta que esperaba el programa original.
//
// Inicio de sesión: usa Supabase Auth (window.TVS_AUTH). Cada petición a la
// base de datos lleva la sesión del usuario ("Authorization: Bearer ..."),
// así las reglas RLS de Supabase saben quién está conectado.
// La sesión vive solo en memoria: al recargar la página hay que volver a entrar.
(function () {
  var cfg = window.TVS_CONFIG || {};
  var URL_BASE = (cfg.SUPABASE_URL || "").replace(/\/+$/, "");
  var BASE = URL_BASE + "/rest/v1/records";
  var AUTH = URL_BASE + "/auth/v1";
  var KEY = cfg.SUPABASE_ANON_KEY || "";
  var PAGE = 100;

  function configured() {
    return /^https:\/\/.+\.supabase\.co$/.test(URL_BASE) &&
      KEY && KEY.indexOf("PEGA_AQUI") === -1;
  }

  // ---------------- Sesión (Supabase Auth) ----------------
  var session = null;      // { access_token, refresh_token, expires_at (ms), user }
  var refreshTimer = null;
  var refreshing = null;

  async function authCall(path, body, token) {
    var h = { apikey: KEY, "Content-Type": "application/json" };
    if (token) h.Authorization = "Bearer " + token;
    var r = await fetch(AUTH + path, {
      method: "POST", headers: h, body: body ? JSON.stringify(body) : undefined
    });
    var text = await r.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    return { ok: r.ok, status: r.status, data: data };
  }

  function setSession(d) {
    var segundos = Number(d.expires_in) || 3600;
    session = {
      access_token: d.access_token,
      refresh_token: d.refresh_token,
      expires_at: Date.now() + segundos * 1000,
      user: d.user || (session && session.user) || null
    };
    clearTimeout(refreshTimer);
    // Renovar 2 minutos antes de que caduque.
    refreshTimer = setTimeout(function () { refresh(); }, Math.max(10000, segundos * 1000 - 120000));
  }

  function clearSession() {
    session = null;
    clearTimeout(refreshTimer);
  }

  function refresh() {
    if (!session) return Promise.resolve(false);
    if (refreshing) return refreshing;
    var rt = session.refresh_token;
    refreshing = authCall("/token?grant_type=refresh_token", { refresh_token: rt })
      .then(function (res) {
        if (res.ok && res.data && res.data.access_token) { setSession(res.data); return true; }
        // La sesión fue revocada o caducó: hay que volver a iniciar sesión.
        if (res.status >= 400 && res.status < 500 && session && session.refresh_token === rt) clearSession();
        return false;
      })
      .catch(function () { return false; })  // sin internet: se reintenta en la siguiente petición
      .then(function (ok) { refreshing = null; return ok; });
    return refreshing;
  }

  async function validToken() {
    if (!session) return null;
    if (Date.now() > session.expires_at - 60000) await refresh();
    return session ? session.access_token : null;
  }

  function nombreDesdeCorreo(correo) {
    return String(correo || "").split("@")[0];
  }

  async function login(correo, password) {
    if (!configured()) throw new Error("Falta configurar Supabase en config.js");
    var res;
    try {
      res = await authCall("/token?grant_type=password", {
        email: String(correo || "").trim().toLowerCase(), password: password
      });
    } catch (e) {
      throw new Error("No se pudo conectar con el servidor. Revisa tu internet.");
    }
    if (!res.ok || !res.data || !res.data.access_token) {
      if (res.status === 429) throw new Error("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.");
      throw new Error("Correo o contraseña incorrectos");
    }
    var u = res.data.user || {};
    var meta = u.app_metadata || {};
    if (!meta.rol) {
      try { await authCall("/logout", null, res.data.access_token); } catch (e) { /* nada */ }
      throw new Error("Tu usuario no tiene un rol asignado. Pide al administrador que te lo asigne.");
    }
    setSession(res.data);
    var email = u.email || correo;
    return {
      id: u.id,
      email: email,
      username: nombreDesdeCorreo(email),
      nombre: meta.nombre || nombreDesdeCorreo(email),
      rol: meta.rol
    };
  }

  async function logout() {
    var s = session;
    clearSession();
    if (s) {
      try { await authCall("/logout", null, s.access_token); } catch (e) { /* nada */ }
    }
  }

  // Cambiar la contraseña del usuario que tiene la sesión abierta.
  // Primero comprueba la contraseña actual (así nadie la cambia en un equipo
  // que se quedó abierto) y luego guarda la nueva en Supabase Auth.
  var MIN_PASS = 8;

  function errorAlCambiar(status, data) {
    data = data || {};
    var code = String(data.error_code || "");
    var msg = String(data.msg || data.message || data.error_description || "");
    var razones = (data.weak_password && data.weak_password.reasons) || [];
    if (code === "same_password" || /different from the old/i.test(msg))
      return "La contraseña nueva debe ser distinta a la actual.";
    if (razones.indexOf("pwned") !== -1)
      return "Esa contraseña aparece en filtraciones de internet. Elige otra.";
    if (code === "weak_password" || /password should/i.test(msg))
      return "La contraseña es muy débil. Usa una más larga, con mayúsculas, minúsculas y números.";
    if (code === "reauthentication_needed" || /reauthenticat/i.test(msg))
      return "Por seguridad, cierra sesión, vuelve a entrar e inténtalo de nuevo.";
    if (status === 429) return "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.";
    return "No se pudo cambiar la contraseña" + (msg ? " (" + msg + ")" : " (error " + status + ")") + ".";
  }

  async function cambiarPassword(actual, nueva) {
    if (!configured()) throw new Error("Falta configurar Supabase en config.js");
    var email = session && session.user && session.user.email;
    if (!email) throw new Error("Inicia sesión para continuar.");
    actual = String(actual || "");
    nueva = String(nueva || "");
    if (!actual) throw new Error("Escribe tu contraseña actual.");
    if (nueva.length < MIN_PASS) throw new Error("La contraseña nueva debe tener al menos " + MIN_PASS + " caracteres.");
    if (nueva === actual) throw new Error("La contraseña nueva debe ser distinta a la actual.");

    var res;
    try {
      res = await authCall("/token?grant_type=password", { email: email, password: actual });
    } catch (e) {
      throw new Error("No se pudo conectar con el servidor. Revisa tu internet.");
    }
    if (!res.ok || !res.data || !res.data.access_token) {
      if (res.status === 429) throw new Error("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.");
      throw new Error("La contraseña actual no es correcta.");
    }
    setSession(res.data);   // sesión recién abierta: Supabase la acepta para cambiar la contraseña

    var r, data = null;
    try {
      r = await fetch(AUTH + "/user", {
        method: "PUT",
        headers: { apikey: KEY, "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
        body: JSON.stringify({ password: nueva })
      });
      var text = await r.text();
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    } catch (e) {
      throw new Error("No se pudo conectar con el servidor. Revisa tu internet.");
    }
    if (!r.ok) throw new Error(errorAlCambiar(r.status, data));
    if (data && data.id && session) session.user = data;
    return true;
  }

  window.TVS_AUTH = {
    login: login,
    logout: logout,
    token: validToken,
    activa: function () { return !!session; },
    correo: function () { return (session && session.user && session.user.email) || ""; },
    cambiarPassword: cambiarPassword,
    MIN_PASS: MIN_PASS
  };

  // ---------------- Base de datos (tabla records) ----------------
  function headers(token, extra) {
    var h = { apikey: KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" };
    for (var k in extra) h[k] = extra[k];
    return h;
  }

  async function call(url, opts) {
    var r = await fetch(url, opts);
    var text = await r.text();
    var body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
    if (!r.ok) {
      if (r.status === 401) throw new Error("Tu sesión expiró. Vuelve a iniciar sesión.");
      throw new Error((body && (body.message || body.hint)) || ("Error Supabase " + r.status));
    }
    return body;
  }

  function toRecord(row) {
    return {
      id: row.id, collection: row.collection, value: row.value,
      created_at: row.created_at, updated_at: row.updated_at, version: row.version
    };
  }

  var enc = encodeURIComponent;

  async function api(action, args) {
    if (!configured()) throw new Error("Falta configurar Supabase en config.js");
    var token = await validToken();
    if (!token) throw new Error("Inicia sesión para continuar.");
    args = args || {};
    switch (action) {
      case "records.list": {
        var offset = parseInt(args.cursor || "0", 10) || 0;
        var limit = args.limit || PAGE;
        var rows = await call(
          BASE + "?collection=eq." + enc(args.collection) +
          "&select=*&order=created_at.asc,id.asc&offset=" + offset + "&limit=" + limit,
          { headers: headers(token) });
        return {
          records: rows.map(toRecord),
          next_cursor: rows.length === limit ? String(offset + limit) : undefined
        };
      }
      case "records.create": {
        var payload = { collection: args.collection, value: args.value };
        if (args.idempotency_key) payload.idempotency_key = args.idempotency_key;
        var created = await call(BASE + "?on_conflict=idempotency_key", {
          method: "POST",
          headers: headers(token, { Prefer: "return=representation,resolution=ignore-duplicates" }),
          body: JSON.stringify(payload)
        });
        if (created && created[0]) return toRecord(created[0]);
        if (!args.idempotency_key) return null;
        // Ya existía (misma idempotency_key): devolver el existente.
        var ex = await call(BASE + "?idempotency_key=eq." + enc(args.idempotency_key) + "&select=*",
          { headers: headers(token) });
        return ex[0] ? toRecord(ex[0]) : null;
      }
      case "records.replace": {
        // if_version (opcional): solo guarda si nadie cambió el registro desde esa versión.
        var conVersion = args.if_version != null && args.if_version !== "";
        var upd = await call(
          BASE + "?id=eq." + enc(args.id) + "&collection=eq." + enc(args.collection) +
          (conVersion ? "&version=eq." + enc(args.if_version) : ""), {
            method: "PATCH",
            headers: headers(token, { Prefer: "return=representation" }),
            body: JSON.stringify({ value: args.value })
          });
        if (!upd || !upd[0]) {
          if (conVersion) throw new Error("CONFLICTO: alguien más cambió este registro. Recarga e inténtalo otra vez.");
          throw new Error("Registro no encontrado o sin permiso para cambiarlo");
        }
        return toRecord(upd[0]);
      }
      case "records.get": {
        var one = await call(BASE + "?id=eq." + enc(args.id) + "&collection=eq." + enc(args.collection) + "&select=*",
          { headers: headers(token) });
        return one && one[0] ? toRecord(one[0]) : null;
      }
      case "records.find": {
        // Registros de una colección cuyo campo (de primer nivel) es igual a un valor.
        if (!/^[A-Za-z0-9_]+$/.test(String(args.field || ""))) throw new Error("Campo no válido");
        var found = await call(
          BASE + "?collection=eq." + enc(args.collection) + "&value->>" + args.field + "=eq." + enc(args.value) +
          "&select=*&order=created_at.asc,id.asc&limit=" + (args.limit || 200),
          { headers: headers(token) });
        return (found || []).map(toRecord);
      }
      case "records.delete": {
        await call(BASE + "?id=eq." + enc(args.id) + "&collection=eq." + enc(args.collection), {
          method: "DELETE", headers: headers(token)
        });
        return { id: args.id, deleted: true };
      }
      case "usuarios.list": {
        // Lista de solo lectura (nombre, correo, rol) desde Supabase Auth.
        // La función tvs_usuarios() está en seguridad.sql; nunca devuelve contraseñas.
        var us = await call(URL_BASE + "/rest/v1/rpc/tvs_usuarios", {
          method: "POST", headers: headers(token), body: "{}"
        });
        return (us || []).map(function (u) {
          var email = u.email || "";
          return {
            id: u.id, collection: "usuarios", created_at: u.creado, updated_at: u.creado, version: 1,
            value: {
              nombre: u.nombre || nombreDesdeCorreo(email) || "Usuario",
              username: nombreDesdeCorreo(email),
              email: email,
              rol: u.rol || "",
              estado: u.estado || "Activo",
              ultimoAcceso: u.ultimo_acceso || null,
              creadoEn: u.creado || null
            }
          };
        });
      }
      default:
        throw new Error("Acción no soportada: " + action);
    }
  }

  window.TVS_API = api;

  if (!configured()) {
    document.addEventListener("DOMContentLoaded", function () {
      var d = document.createElement("div");
      d.textContent = "⚠ Supabase no está configurado: edita config.js (ver README.md). El login no funcionará hasta entonces.";
      d.style.cssText = "position:fixed;bottom:0;left:0;right:0;z-index:2147483647;background:#b91c1c;color:#fff;padding:10px 16px;font:14px system-ui;text-align:center";
      document.body.appendChild(d);
    });
  }
})();
