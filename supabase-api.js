// Adaptador: reemplaza el servidor de Meta AI ("actions") por Supabase.
// Implementa records.list / records.create / records.replace / records.delete
// con la misma forma de respuesta que esperaba el programa original.
(function () {
  var cfg = window.TVS_CONFIG || {};
  var BASE = (cfg.SUPABASE_URL || "").replace(/\/+$/, "") + "/rest/v1/records";
  var KEY = cfg.SUPABASE_ANON_KEY || "";
  var PAGE = 100;

  function configured() {
    return /^https:\/\/.+\.supabase\.co$/.test((cfg.SUPABASE_URL || "").replace(/\/+$/, "")) &&
      KEY && KEY.indexOf("PEGA_AQUI") === -1;
  }

  function headers(extra) {
    var h = { apikey: KEY, "Content-Type": "application/json" };
    // Las llaves nuevas (sb_publishable_...) no son JWT: solo van en "apikey".
    // Las llaves anon antiguas (eyJ...) sí se mandan también como Bearer.
    if (KEY.indexOf("eyJ") === 0) h.Authorization = "Bearer " + KEY;
    for (var k in extra) h[k] = extra[k];
    return h;
  }

  async function call(url, opts) {
    var r = await fetch(url, opts);
    var text = await r.text();
    var body = text ? JSON.parse(text) : null;
    if (!r.ok) throw new Error((body && (body.message || body.hint)) || ("Error Supabase " + r.status));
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
    args = args || {};
    switch (action) {
      case "records.list": {
        var offset = parseInt(args.cursor || "0", 10) || 0;
        var limit = args.limit || PAGE;
        var rows = await call(
          BASE + "?collection=eq." + enc(args.collection) +
          "&select=*&order=created_at.asc,id.asc&offset=" + offset + "&limit=" + limit,
          { headers: headers() });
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
          headers: headers({ Prefer: "return=representation,resolution=ignore-duplicates" }),
          body: JSON.stringify(payload)
        });
        if (created && created[0]) return toRecord(created[0]);
        // Ya existía (misma idempotency_key): devolver el existente.
        var ex = await call(BASE + "?idempotency_key=eq." + enc(args.idempotency_key) + "&select=*",
          { headers: headers() });
        return ex[0] ? toRecord(ex[0]) : null;
      }
      case "records.replace": {
        var upd = await call(
          BASE + "?id=eq." + enc(args.id) + "&collection=eq." + enc(args.collection), {
            method: "PATCH",
            headers: headers({ Prefer: "return=representation" }),
            body: JSON.stringify({ value: args.value })
          });
        if (!upd || !upd[0]) throw new Error("Registro no encontrado");
        return toRecord(upd[0]);
      }
      case "records.delete": {
        await call(BASE + "?id=eq." + enc(args.id) + "&collection=eq." + enc(args.collection), {
          method: "DELETE", headers: headers()
        });
        return { id: args.id, deleted: true };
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
