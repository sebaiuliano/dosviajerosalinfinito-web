// Sitio de dosviajerosalinfinito.com: archivos estáticos (public/) y el formulario de contacto.
// POST /api/contacto → valida, chequea Turnstile y manda el pedido por mail a CONTACT_TO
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

export interface Contacto {
  nombre: string;
  email: string;
  fechas: string;
  viajeros: string;
  motivo: string;
  mensaje: string;
}

const MOTIVOS = ["Usar la app", "Ayuda para armar el viaje", "Otra cosa"];
const LIMITES: Record<keyof Contacto, number> = { nombre: 100, email: 200, fechas: 100, viajeros: 100, motivo: 50, mensaje: 2000 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Valida el formulario. Devuelve el contacto limpio o el mensaje de error para la persona. */
export function validar(form: FormData): { ok: true; c: Contacto } | { ok: false; mensaje: string } {
  const get = (k: string) => String(form.get(k) ?? "").replace(/\r/g, "").trim();
  if (get("sitio")) return { ok: false, mensaje: "No pudimos enviarlo." }; // campo trampa para bots
  const c: Contacto = { nombre: get("nombre"), email: get("email"), fechas: get("fechas"), viajeros: get("viajeros"), motivo: get("motivo"), mensaje: get("mensaje") };
  if (!c.nombre) return { ok: false, mensaje: "Contanos tu nombre." };
  if (!EMAIL_RE.test(c.email)) return { ok: false, mensaje: "Revisá el mail: no parece válido." };
  for (const k of Object.keys(LIMITES) as (keyof Contacto)[]) {
    if (c[k].length > LIMITES[k]) return { ok: false, mensaje: "Algún campo es demasiado largo." };
  }
  if (!MOTIVOS.includes(c.motivo)) c.motivo = "Otra cosa";
  // Una sola línea en los campos que van al asunto o a encabezados.
  c.nombre = c.nombre.replace(/\n/g, " ");
  c.email = c.email.replace(/\n/g, "");
  return { ok: true, c };
}

export function armarMail(c: Contacto): { subject: string; text: string } {
  return {
    subject: `Web: ${c.motivo} · ${c.nombre}`,
    text: [
      `Nombre: ${c.nombre}`,
      `Email: ${c.email}`,
      `Fechas del viaje: ${c.fechas || "—"}`,
      `Cuántos viajan: ${c.viajeros || "—"}`,
      `Qué necesita: ${c.motivo}`,
      "",
      c.mensaje || "(sin mensaje)",
    ].join("\n"),
  };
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname === "www.dosviajerosalinfinito.com") {
      url.hostname = "dosviajerosalinfinito.com";
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname === "/api/contacto") {
      if (request.method !== "POST") return json(405, { mensaje: "Método no permitido." });
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        return json(400, { mensaje: "No pudimos leer el formulario." });
      }
      const v = validar(form);
      if (!v.ok) return json(400, { mensaje: v.mensaje });
      const token = String(form.get("cf-turnstile-response") ?? "");
      if (!(await turnstileOk(token, request.headers.get("CF-Connecting-IP"), env.TURNSTILE_SECRET))) {
        return json(400, { mensaje: "No pudimos verificar que no seas un robot. Probá de nuevo." });
      }
      const m = armarMail(v.c);
      try {
        await env.EMAIL.send({ from: env.CONTACT_FROM, to: env.CONTACT_TO, subject: m.subject, text: m.text, replyTo: v.c.email });
      } catch (e) {
        console.error("send_email", e);
        return json(502, { mensaje: "No pudimos enviarlo. Probá de nuevo en un rato." });
      }
      return json(200, { ok: true });
    }
    return env.ASSETS.fetch(request);
  },
};
