import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { crearPase, leerPase, mailAnotacion, mailConsulta, validar, validarConsulta } from "../src/index";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.append(k, v);
  return f;
};
const base = { email: "ana@example.com", fechas: "julio 2027" };
const SECRETO = "secreto-de-prueba";

describe("validar", () => {
  it("acepta mail y fecha", () => {
    expect(validar(form(base))).toEqual({ ok: true, a: base });
  });
  it("la fecha es opcional", () => {
    expect(validar(form({ email: base.email })).ok).toBe(true);
  });
  it("rechaza un mail inválido o demasiado largo", () => {
    expect(validar(form({ ...base, email: "ana@" })).ok).toBe(false);
    expect(validar(form({ ...base, email: `${"a".repeat(200)}@example.com` })).ok).toBe(false);
  });
  it("rechaza un salto de línea en el mail (asunto y encabezados)", () => {
    expect(validar(form({ ...base, email: "ana@example.com\nBcc: x@y.com" })).ok).toBe(false);
  });
  it("rechaza el campo trampa lleno (bots) y una fecha demasiado larga", () => {
    expect(validar(form({ ...base, sitio: "http://spam" })).ok).toBe(false);
    expect(validar(form({ ...base, fechas: "x".repeat(101) })).ok).toBe(false);
  });
});

describe("mail", () => {
  it("lleva el mail en el asunto y la fecha en el cuerpo", () => {
    expect(mailAnotacion(base)).toEqual({ subject: "Lista DVALI: ana@example.com", text: "Email: ana@example.com\nCuándo viaja: julio 2027" });
  });
});

describe("pase", () => {
  it("devuelve el mail mientras está vigente", async () => {
    const p = await crearPase("ana+ñ@example.com", SECRETO, 1000);
    expect(await leerPase(p, SECRETO, 2000)).toBe("ana+ñ@example.com");
  });
  it("no sirve vencido, con otro secreto, alterado o vacío", async () => {
    const p = await crearPase(base.email, SECRETO, 0);
    const otro = await crearPase("otra@example.com", SECRETO, 0);
    expect(await leerPase(p, SECRETO, 60 * 60 * 1000)).toBeNull();
    expect(await leerPase(p, "otro", 1)).toBeNull();
    expect(await leerPase(`${otro.split(".")[0]}.${p.split(".")[1]}`, SECRETO, 1)).toBeNull();
    expect(await leerPase("", SECRETO, 1)).toBeNull();
  });
});

describe("POST /api/lista", () => {
  afterEach(() => vi.unstubAllGlobals());
  const pedir = async (ruta: string, datos: Record<string, string>, env: unknown) =>
    worker.fetch(new Request(`https://dosviajerosalinfinito.com${ruta}`, { method: "POST", body: form(datos) }), env as never);
  const entorno = () => ({ EMAIL: { send: vi.fn(async () => ({})) }, TURNSTILE_SECRET: SECRETO, CONTACT_TO: "a@b.com", CONTACT_FROM: "c@d.com" });
  const turnstile = (success: boolean) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success })));

  it("anota y después suma el celular con el pase", async () => {
    turnstile(true);
    const env = entorno();
    const r = await pedir("/api/lista", { ...base, "cf-turnstile-response": "t" }, env);
    expect(r.status).toBe(200);
    const { pase } = (await r.json()) as { pase: string };
    const c = await pedir("/api/lista/celular", { celular: "iPhone", pase }, env);
    expect(c.status).toBe(200);
    expect(env.EMAIL.send).toHaveBeenLastCalledWith(expect.objectContaining({ subject: "Lista DVALI: ana@example.com usa iPhone" }));
  });
  it("no manda nada si Turnstile no lo aprueba", async () => {
    turnstile(false);
    const env = entorno();
    expect((await pedir("/api/lista", { ...base, "cf-turnstile-response": "t" }, env)).status).toBe(400);
    expect(env.EMAIL.send).not.toHaveBeenCalled();
  });
  it("no suma un celular sin pase o con un valor desconocido", async () => {
    const env = entorno();
    expect((await pedir("/api/lista/celular", { celular: "iPhone", pase: "x.y" }, env)).status).toBe(400);
    const pase = await crearPase(base.email, SECRETO, Date.now());
    expect((await pedir("/api/lista/celular", { celular: "Nokia", pase }, env)).status).toBe(400);
    expect(env.EMAIL.send).not.toHaveBeenCalled();
  });
});

describe("consulta", () => {
  afterEach(() => vi.unstubAllGlobals());
  const consulta = { ...base, mensaje: "Hola\n¿Qué pase me conviene?" };
  const pedir = (datos: Record<string, string>, env: unknown) =>
    worker.fetch(new Request("https://dosviajerosalinfinito.com/api/consulta", { method: "POST", body: form(datos) }), env as never);
  const entorno = () => ({ EMAIL: { send: vi.fn(async () => ({})) }, TURNSTILE_SECRET: SECRETO, CONTACT_TO: "a@b.com", CONTACT_FROM: "c@d.com" });

  it("exige el mensaje, con un máximo, y un mail válido", () => {
    expect(validarConsulta(form(consulta)).ok).toBe(true);
    expect(validarConsulta(form({ ...consulta, mensaje: "  \n " })).ok).toBe(false);
    expect(validarConsulta(form({ ...consulta, mensaje: "x".repeat(2001) })).ok).toBe(false);
    expect(validarConsulta(form({ ...consulta, email: "ana@" })).ok).toBe(false);
    expect(validarConsulta(form({ ...consulta, sitio: "http://spam" })).ok).toBe(false);
  });
  it("el mail conserva los saltos de línea del mensaje, y el asunto no lo incluye", () => {
    expect(mailConsulta(consulta)).toEqual({
      subject: "Consulta desde la web: ana@example.com",
      text: "Email: ana@example.com\nCuándo viaja: julio 2027\n\nHola\n¿Qué pase me conviene?",
    });
  });
  it("la manda con la persona como dirección de respuesta", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true })));
    const env = entorno();
    expect((await pedir({ ...consulta, "cf-turnstile-response": "t" }, env)).status).toBe(200);
    expect(env.EMAIL.send).toHaveBeenCalledWith(expect.objectContaining({ to: "a@b.com", replyTo: "ana@example.com" }));
  });
  it("no manda nada si Turnstile no lo aprueba", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: false })));
    const env = entorno();
    expect((await pedir({ ...consulta, "cf-turnstile-response": "t" }, env)).status).toBe(400);
    expect(env.EMAIL.send).not.toHaveBeenCalled();
  });
});

describe("www", () => {
  it("redirige al dominio principal en https, con ruta y parámetros", async () => {
    const r = await worker.fetch(new Request("http://www.dosviajerosalinfinito.com/privacidad?a=1"), {} as never);
    expect(r.status).toBe(301);
    expect(r.headers.get("location")).toBe("https://dosviajerosalinfinito.com/privacidad?a=1");
  });
});
