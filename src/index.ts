// Sitio de dosviajerosalinfinito.com: archivos estáticos (public/) y el formulario: la lista para probar DVALI y las consultas.
// POST /api/lista → valida, chequea Turnstile y manda la anotación por mail a CONTACT_TO
// POST /api/lista/celular → suma si usa iPhone o Android, con el pase que devolvió /api/lista
// POST /api/consulta → mismas verificaciones; manda la consulta por mail y se responde con «Responder»
// (dirección verificada en Email Routing; secreto, no está en el repo).

export interface Env {
  ASSETS: Fetcher;
  EMAIL: SendEmail;
  TURNSTILE_SECRET: string;
  CONTACT_TO: string;
  CONTACT_FROM: string;
}

interface SendEmail {
  send(msg: { from: string; to: string; subject: string; text: string; replyTo?: string }): Promise<unknown>;
}

export interface Anotacion {
  email: string;
  /** Cuándo viaja, en sus palabras; opcional. */
  fechas: string;
}

export interface Consulta extends Anotacion {
  mensaje: string;
}

export const CELULARES = ["iPhone", "Android"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_MAX = 200;
const FECHAS_MAX = 100;
const MENSAJE_MAX = 2000;
const PASE_DURA_MS = 60 * 60 * 1000;

/** Valida la anotación en la lista. Devuelve los datos limpios o el mensaje de error para la persona. */
export function validar(form: FormData): { ok: true; a: Anotacion } | { ok: false; mensaje: string } {
  // Una sola línea: el mail va al asunto y a encabezados.
  const get = (k: string) => String(form.get(k) ?? "").replace(/[\r\n]+/g, " ").trim();
  if (get("sitio")) return { ok: false, mensaje: "No pudimos enviarlo." }; // campo trampa para bots
  const a: Anotacion = { email: get("email"), fechas: get("fechas") };
  if (!EMAIL_RE.test(a.email) || a.email.length > EMAIL_MAX) return { ok: false, mensaje: "Revisá el mail: no parece válido." };
  if (a.fechas.length > FECHAS_MAX) return { ok: false, mensaje: "Contanos la fecha más corta. Por ejemplo: julio 2027." };
  return { ok: true, a };
}

/** Valida una consulta: lo mismo que la lista, más el mensaje (que conserva los saltos de línea). */
export function validarConsulta(form: FormData): { ok: true; a: Consulta } | { ok: false; mensaje: string } {
  const v = validar(form);
  if (!v.ok) return v;
  const mensaje = String(form.get("mensaje") ?? "").replace(/\r\n?/g, "\n").trim();
  if (!mensaje) return { ok: false, mensaje: "Escribí tu consulta." };
  if (mensaje.length > MENSAJE_MAX) return { ok: false, mensaje: "La consulta es muy larga. Probá con un texto más corto." };
  return { ok: true, a: { ...v.a, mensaje } };
}

export function mailConsulta(c: Consulta): { subject: string; text: string } {
  return {
    subject: `Consulta desde la web: ${c.email}`,
    text: [`Email: ${c.email}`, `Cuándo viaja: ${c.fechas || "—"}`, "", c.mensaje].join("\n"),
  };
}

export function mailAnotacion(a: Anotacion): { subject: string; text: string } {
  return {
    subject: `Lista DVALI: ${a.email}`,
    text: [`Email: ${a.email}`, `Cuándo viaja: ${a.fechas || "—"}`].join("\n"),
  };
}

export function mailCelular(email: string, celular: string): { subject: string; text: string } {
  return { subject: `Lista DVALI: ${email} usa ${celular}`, text: [`Email: ${email}`, `Celular: ${celular}`].join("\n") };
}

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64 = (t: string) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const claveDe = (secreto: string) =>
  crypto.subtle.importKey("raw", new TextEncoder().encode(`pase-lista:${secreto}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** Pase firmado para sumar el celular a una anotación ya verificada, sin repetir Turnstile. Vence en 1 hora. */
export async function crearPase(email: string, secreto: string, ahora: number): Promise<string> {
  const datos = new TextEncoder().encode(JSON.stringify({ email, vence: ahora + PASE_DURA_MS }));
  const firma = new Uint8Array(await crypto.subtle.sign("HMAC", await claveDe(secreto), datos));
  return `${b64(datos)}.${b64(firma)}`;
}

/** Devuelve el mail del pase, o null si está vencido o no lo firmamos nosotros. */
export async function leerPase(pase: string, secreto: string, ahora: number): Promise<string | null> {
  try {
    const [d, f] = pase.split(".");
    const datos = deB64(d);
    if (!(await crypto.subtle.verify("HMAC", await claveDe(secreto), deB64(f), datos))) return null;
    const { email, vence } = JSON.parse(new TextDecoder().decode(datos)) as { email: string; vence: number };
    return vence > ahora ? email : null;
  } catch {
    return null;
  }
}

async function turnstileOk(token: string, ip: string | null, secret: string): Promise<boolean> {
  if (!token) return false;
  const body = new FormData();
  body.append("secret", secret);
  body.append("response", token);
  if (ip) body.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
  const j = (await r.json()) as { success?: boolean };
  return j.success === true;
}

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });

async function mandar(env: Env, m: { subject: string; text: string }, replyTo: string): Promise<boolean> {
  try {
    await env.EMAIL.send({ from: env.CONTACT_FROM, to: env.CONTACT_TO, subject: m.subject, text: m.text, replyTo });
    return true;
  } catch (e) {
    console.error("send_email", e);
    return false;
  }
}
const noSalio = () => json(502, { mensaje: "No pudimos enviarlo. Probá de nuevo en un rato." });

const esPersona = (form: FormData, request: Request, env: Env) =>
  turnstileOk(String(form.get("cf-turnstile-response") ?? ""), request.headers.get("CF-Connecting-IP"), env.TURNSTILE_SECRET);
const noVerificado = () => json(400, { mensaje: "No pudimos verificar que no seas un robot. Probá de nuevo." });

async function consultar(form: FormData, request: Request, env: Env): Promise<Response> {
  const v = validarConsulta(form);
  if (!v.ok) return json(400, { mensaje: v.mensaje });
  if (!(await esPersona(form, request, env))) return noVerificado();
  return (await mandar(env, mailConsulta(v.a), v.a.email)) ? json(200, { ok: true }) : noSalio();
}

async function anotar(form: FormData, request: Request, env: Env): Promise<Response> {
  const v = validar(form);
  if (!v.ok) return json(400, { mensaje: v.mensaje });
  if (!(await esPersona(form, request, env))) return noVerificado();
  if (!(await mandar(env, mailAnotacion(v.a), v.a.email))) return noSalio();
  return json(200, { ok: true, pase: await crearPase(v.a.email, env.TURNSTILE_SECRET, Date.now()) });
}

async function sumarCelular(form: FormData, env: Env): Promise<Response> {
  const celular = String(form.get("celular") ?? "");
  const email = await leerPase(String(form.get("pase") ?? ""), env.TURNSTILE_SECRET, Date.now());
  if (!email || !CELULARES.includes(celular)) return json(400, { mensaje: "No pudimos guardar tu celular." });
  return (await mandar(env, mailCelular(email, celular), email)) ? json(200, { ok: true }) : noSalio();
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname === "www.dosviajerosalinfinito.com") {
      url.protocol = "https:";
      url.hostname = "dosviajerosalinfinito.com";
      return Response.redirect(url.toString(), 301);
    }
    if (["/api/lista", "/api/lista/celular", "/api/consulta"].includes(url.pathname)) {
      if (request.method !== "POST") return json(405, { mensaje: "Método no permitido." });
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        return json(400, { mensaje: "No pudimos leer el formulario." });
      }
      if (url.pathname === "/api/consulta") return consultar(form, request, env);
      return url.pathname === "/api/lista" ? anotar(form, request, env) : sumarCelular(form, env);
    }
    return env.ASSETS.fetch(request);
  },
};
