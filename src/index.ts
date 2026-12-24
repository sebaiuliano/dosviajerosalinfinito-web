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
  /** Código de país del celular («+54»); vacío si no dejó celular. */
  pais: string;
  /** Celular sin el código de país, solo dígitos (código de área + número); opcional. */
  celular: string;
}

const MOTIVOS = ["Usar la app", "Ayuda para armar el viaje", "Otra cosa"];
const LIMITES: Record<keyof Contacto, number> = { nombre: 100, email: 200, fechas: 100, viajeros: 100, motivo: 50, mensaje: 2000, pais: 5, celular: 40 };
/** Códigos de país del selector del formulario. */
export const PAISES = ["+54", "+598", "+56", "+595", "+591", "+51", "+57", "+52", "+55", "+34", "+1"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Valida el formulario. Devuelve el contacto limpio o el mensaje de error para la persona. */
export function validar(form: FormData): { ok: true; c: Contacto } | { ok: false; mensaje: string } {
  const get = (k: string) => String(form.get(k) ?? "").replace(/\r/g, "").trim();
  if (get("sitio")) return { ok: false, mensaje: "No pudimos enviarlo." }; // campo trampa para bots
  const c: Contacto = { nombre: get("nombre"), email: get("email"), fechas: get("fechas"), viajeros: get("viajeros"), motivo: get("motivo"), mensaje: get("mensaje"), pais: get("pais"), celular: get("celular") };
  if (!c.nombre) return { ok: false, mensaje: "Contanos tu nombre." };
  if (!EMAIL_RE.test(c.email)) return { ok: false, mensaje: "Revisá el mail: no parece válido." };
  for (const k of Object.keys(LIMITES) as (keyof Contacto)[]) {
    if (c[k].length > LIMITES[k]) return { ok: false, mensaje: "Algún campo es demasiado largo." };
  }
  if (!MOTIVOS.includes(c.motivo)) c.motivo = "Otra cosa";
  // Celular (opcional): se guardan solo los dígitos; en Argentina sin el 0 del área ni el 15.
  if (c.celular) {
    if (!PAISES.includes(c.pais)) c.pais = "+54";
    if (/[^\d\s().-]/.test(c.celular)) return { ok: false, mensaje: "Revisá el celular: solo números." };
    let d = c.celular.replace(/\D/g, "");
    if (c.pais === "+54") {
      d = d.replace(/^0/, "").replace(/^9(?=\d{10}$)/, "");
      // «11 15 1234 5678»: el 15 va después del código de área (2 a 4 dígitos); sin él quedan 10 dígitos.
      const k = d.length === 12 ? [2, 3, 4].find((i) => d.slice(i, i + 2) === "15") : undefined;
      if (k !== undefined) d = d.slice(0, k) + d.slice(k + 2);
    }
    if (d.length < 6 || d.length > 14) return { ok: false, mensaje: "Revisá el celular: poné el código de área y el número." };
    c.celular = d;
  } else {
    c.pais = "";
  }
  // Una sola línea en los campos que van al asunto o a encabezados.
  c.nombre = c.nombre.replace(/\n/g, " ");
  c.email = c.email.replace(/\n/g, "");
  return { ok: true, c };
}

/** Link de WhatsApp del celular (en Argentina los celulares llevan un 9 después del 54). */
export function whatsapp(c: Contacto): string {
  const pais = c.pais.slice(1);
  return `https://wa.me/${pais}${c.pais === "+54" ? "9" : ""}${c.celular}`;
}

export function armarMail(c: Contacto): { subject: string; text: string } {
  return {
    subject: `Web: ${c.motivo} · ${c.nombre}`,
    text: [
      `Nombre: ${c.nombre}`,
      `Email: ${c.email}`,
      `Fechas del viaje: ${c.fechas || "—"}`,
      `Cuántos viajan: ${c.viajeros || "—"}`,
      `Celular: ${c.celular ? `${c.pais} ${c.celular} · WhatsApp: ${whatsapp(c)}` : "—"}`,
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
      url.protocol = "https:";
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
