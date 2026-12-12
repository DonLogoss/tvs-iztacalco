// ============================================================
//  Función segura "whatsapp-ia" (Supabase Edge Function)
//  Redacta mensajes de WhatsApp con la IA de Meta (Meta Model API).
//
//  La llave de Meta vive SOLO aquí, como secreto de Supabase:
//    MODEL_API_KEY        llave de https://dev.meta.ai  (obligatoria)
//  Opcionales:
//    AI_MODEL             modelo (por defecto muse-spark-1.3)
//    AI_BASE_URL          API compatible con OpenAI (por defecto https://api.meta.ai/v1)
//    AI_REASONING_EFFORT  low | medium | high (por defecto low; solo modelos Muse)
//    ALLOWED_ORIGINS      dominios permitidos, separados por coma
//                         (por defecto https://donlogoss.github.io)
//
//  Solo responde a usuarios con sesión iniciada en la página (Supabase Auth)
//  y con un rol asignado: la función comprueba la sesión ella misma, así que
//  "Verify JWT" puede quedar activado o desactivado. Ver README.md.
// ============================================================

const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
const API_KEY = Deno.env.get("MODEL_API_KEY") ?? Deno.env.get("META_API_KEY") ?? "";
const BASE_URL = (Deno.env.get("AI_BASE_URL") ?? "https://api.meta.ai/v1").replace(/\/+$/, "");
const MODEL = Deno.env.get("AI_MODEL") ?? "muse-spark-1.3";
const EFFORT = Deno.env.get("AI_REASONING_EFFORT") ?? "low";
const ALLOWED = (Deno.env.get("ALLOWED_ORIGINS") ?? "https://donlogoss.github.io")
  .split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);

const OBJETIVOS: Record<string, string> = {
  libre: "Mensaje libre según la idea",
  seguimiento: "Dar seguimiento a una cotización y avanzar la venta",
  entrega: "Avisar que la moto está lista / coordinar la entrega",
  servicio: "Recordar o agendar el servicio de la moto",
  promocion: "Compartir una promoción (solo la que menciona la idea)",
  agradecimiento: "Agradecer la compra o la visita",
  cobranza: "Recordar un pago pendiente con amabilidad",
};
const TONOS: Record<string, string> = {
  cercano: "cercano y amable, como un asesor de confianza",
  profesional: "profesional y cortés",
  entusiasta: "entusiasta y con energía, sin exagerar",
};
const AJUSTES: Record<string, string> = {
  corto: "Hazlo más corto y directo (máximo 3 líneas).",
  formal: "Hazlo más formal y profesional.",
  calido: "Hazlo más cálido y cercano.",
  cta: "Haz que el cierre sea una pregunta o un siguiente paso más claro y fácil de responder.",
  otra: "Escribe una versión diferente, con otras palabras, conservando la intención.",
};

const SISTEMA = `Eres el asesor comercial de TVS Iztacalco, una agencia de motocicletas TVS en Iztacalco, Ciudad de México. Conviertes la idea de un vendedor en el mejor mensaje de WhatsApp posible para un cliente o prospecto.

Reglas:
- Español de México, natural y claro, como lo escribiría una persona. Trata al cliente de "usted" salvo que el tono sea cercano y suene más natural tutear.
- Respeta la idea del vendedor. No inventes precios, descuentos, promociones, fechas, horarios, direcciones, requisitos ni datos que no te den. Si falta un dato, redacta sin él; nunca uses corchetes, plantillas ni espacios para rellenar.
- Usa los datos del contexto (nombre, moto, folio, etapa) solo si ayudan al mensaje.
- Saluda usando el primer nombre del cliente si lo tienes.
- Cierra con una pregunta o un siguiente paso claro y fácil de responder.
- Firma con el nombre del asesor (si se da) y "TVS Iztacalco".
- Largo "corto": de 1 a 3 líneas (máximo 50 palabras). Largo "normal": máximo 90 palabras, en párrafos cortos.
- Máximo 2 emojis y solo si van con el tono. Puedes usar *negritas* de WhatsApp para un dato clave, con moderación.
- Nada de presión agresiva, MAYÚSCULAS sostenidas ni promesas que el vendedor no hizo.
- Responde ÚNICAMENTE con el texto final del mensaje, sin comillas, títulos ni explicaciones.`;

function permitido(origin: string): boolean {
  if (!origin) return true; // llamadas sin navegador (pruebas con curl)
  if (ALLOWED.includes("*") || ALLOWED.includes(origin)) return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

// Comprueba con Supabase Auth que la petición trae la sesión de un usuario
// real de la página (con rol asignado). La llave pública sola no basta.
async function usuarioValido(req: Request): Promise<boolean> {
  const auth = req.headers.get("authorization") ?? "";
  const apikey = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!/^Bearer\s+\S+/i.test(auth) || !SUPABASE_URL || !apikey) return false;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: auth, apikey },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return false;
    const u = await r.json().catch(() => null);
    return Boolean(u?.id && u?.app_metadata?.rol);
  } catch {
    return false;
  }
}

function texto(v: unknown, max: number): string {
  // deno-lint-ignore no-control-regex
  return String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}

function construirPeticion(b: Record<string, unknown>): string {
  const d = (b.destinatario ?? {}) as Record<string, unknown>;
  const ctx = (d.contexto ?? {}) as Record<string, unknown>;
  const objetivo = texto(b.objetivo, 30);
  const tono = texto(b.tono, 30);
  const contexto = Object.entries(ctx)
    .map(([k, v]) => [texto(k, 30), texto(v, 80)])
    .filter(([, v]) => v)
    .slice(0, 8)
    .map(([k, v]) => `${k}: ${v}`)
    .join(" · ");
  const tipo = texto(d.tipo, 20);
  const lineas = [
    `Idea del vendedor: ${texto(b.idea, 800) || "(sin idea; guíate por el objetivo)"}`,
    `Objetivo: ${OBJETIVOS[objetivo] ?? OBJETIVOS.libre}`,
    `Tono: ${TONOS[tono] ?? TONOS.cercano}`,
    `Largo: ${texto(b.longitud, 10) === "corto" ? "corto" : "normal"}`,
    `Asesor que firma: ${texto(b.firma, 60) || "(no indicado; firma solo como TVS Iztacalco)"}`,
    `Cliente: ${texto(d.nombre, 80) || "(sin nombre)"}`,
  ];
  if (tipo === "prospecto") lineas.push("Tipo: prospecto del CRM (aún no compra)");
  if (tipo === "servicio") lineas.push("Tipo: cliente con servicio en el taller");
  if (contexto) lineas.push(`Contexto: ${contexto}`);

  const borrador = texto(b.borrador, 4000);
  const ajuste = AJUSTES[texto(b.ajuste, 20)];
  if (borrador && ajuste) {
    lineas.push("", "Borrador actual:", borrador, "", `Ajuste pedido: ${ajuste}`);
  }
  return lineas.join("\n");
}

function limpiarRespuesta(t: string): string {
  let s = t.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  s = s.replace(/^(mensaje|respuesta)\s*:\s*/i, "");
  if (/^["“].*["”]$/s.test(s)) s = s.slice(1, -1).trim();
  return s.slice(0, 4096);
}

Deno.serve(async (req: Request) => {
  const origin = (req.headers.get("origin") ?? "").replace(/\/+$/, "");
  const cors: Record<string, string> = {
    "Access-Control-Allow-Origin": origin && permitido(origin) ? origin : ALLOWED[0] ?? "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });

  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  if (!permitido(origin)) return json({ error: "Origen no permitido", code: "ORIGIN" }, 403);
  if (!(await usuarioValido(req))) return json({ error: "Inicia sesión para usar la IA", code: "AUTH" }, 401);
  if (!API_KEY) return json({ error: "Falta configurar MODEL_API_KEY en Supabase", code: "NO_KEY" }, 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Petición inválida" }, 400);
  }
  if (!texto(body.idea, 800) && !texto(body.borrador, 4000) && (texto(body.objetivo, 30) || "libre") === "libre") {
    return json({ error: "Escribe la idea del mensaje" }, 400);
  }

  const payload: Record<string, unknown> = {
    model: MODEL,
    messages: [
      { role: "system", content: SISTEMA },
      { role: "user", content: construirPeticion(body) },
    ],
    max_completion_tokens: 2000,
  };
  if (EFFORT && /^muse-/i.test(MODEL)) payload.reasoning_effort = EFFORT;

  let r: Response;
  try {
    r = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45000),
    });
  } catch (e) {
    return json({ error: `No se pudo contactar la IA de Meta: ${(e as Error).message}`, code: "UPSTREAM" }, 502);
  }

  const data = await r.json().catch(() => null);
  if (!r.ok) {
    const detalle = data?.error?.message ?? data?.message ?? "";
    const motivo = r.status === 401 || r.status === 403
      ? "la llave MODEL_API_KEY no es válida o no tiene acceso"
      : r.status === 429 ? "se alcanzó el límite de uso de la IA; intenta en un momento"
      : `la IA de Meta respondió ${r.status}`;
    return json({ error: `${motivo}${detalle ? ` (${String(detalle).slice(0, 200)})` : ""}`, code: "UPSTREAM" }, 502);
  }

  const contenido = data?.choices?.[0]?.message?.content;
  const crudo = Array.isArray(contenido)
    ? contenido.map((p: { text?: string }) => p?.text ?? "").join("")
    : String(contenido ?? "");
  const mensaje = limpiarRespuesta(crudo);
  if (!mensaje) return json({ error: "La IA no devolvió texto; intenta de nuevo", code: "EMPTY" }, 502);

  return json({ mensaje, modelo: data?.model ?? MODEL });
});
