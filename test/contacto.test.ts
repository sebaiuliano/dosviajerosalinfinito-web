import { describe, expect, it } from "vitest";
import worker, { armarMail, validar } from "../src/index";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.append(k, v);
  return f;
};
const base = { nombre: "Ana", email: "ana@example.com", fechas: "julio 2027", viajeros: "2 adultos", motivo: "Usar la app", mensaje: "Hola" };

describe("validar", () => {
  it("acepta un formulario completo", () => {
    const v = validar(form(base));
    expect(v.ok).toBe(true);
  });
  it("pide el nombre", () => {
    expect(validar(form({ ...base, nombre: " " }))).toEqual({ ok: false, mensaje: "Contanos tu nombre." });
  });
  it("rechaza un mail inválido", () => {
    expect(validar(form({ ...base, email: "ana@" })).ok).toBe(false);
  });
  it("rechaza el campo trampa lleno (bots)", () => {
    expect(validar(form({ ...base, sitio: "http://spam" })).ok).toBe(false);
  });
  it("corta campos demasiado largos", () => {
    expect(validar(form({ ...base, mensaje: "x".repeat(2001) })).ok).toBe(false);
  });
  it("un motivo desconocido pasa a «Otra cosa»", () => {
    const v = validar(form({ ...base, motivo: "hack" }));
    expect(v.ok && v.c.motivo).toBe("Otra cosa");
  });
  it("no deja saltos de línea en el nombre (asunto del mail)", () => {
    const v = validar(form({ ...base, nombre: "Ana\nBcc: x@y.com" }));
    expect(v.ok && v.c.nombre).toBe("Ana Bcc: x@y.com");
  });
  it("el celular es opcional", () => {
    const v = validar(form({ ...base, pais: "+54", celular: "" }));
    expect(v.ok && [v.c.pais, v.c.celular]).toEqual(["", ""]);
  });
  it("normaliza un celular argentino con 0 y 15", () => {
    for (const cel of ["011 15 1234-5678", "11 1234 5678", "(011) 15-1234-5678", "9 11 1234 5678"]) {
      const v = validar(form({ ...base, pais: "+54", celular: cel }));
      expect(v.ok && v.c.celular).toBe("1112345678");
    }
    const v = validar(form({ ...base, pais: "+54", celular: "0351 15 123 4567" }));
    expect(v.ok && v.c.celular).toBe("3511234567");
  });
  it("rechaza un celular con letras o muy corto", () => {
    expect(validar(form({ ...base, pais: "+54", celular: "llamame" })).ok).toBe(false);
    expect(validar(form({ ...base, pais: "+54", celular: "1234" })).ok).toBe(false);
  });
  it("un código de país desconocido pasa a +54", () => {
    const v = validar(form({ ...base, pais: "+999", celular: "11 1234 5678" }));
    expect(v.ok && v.c.pais).toBe("+54");
  });
});

describe("armarMail", () => {
  it("incluye el celular y su link de WhatsApp", () => {
    const v = validar(form({ ...base, pais: "+54", celular: "11 15 1234 5678" }));
    if (!v.ok) throw new Error();
    expect(armarMail(v.c).text).toContain("Celular: +54 1112345678 · WhatsApp: https://wa.me/5491112345678");
    const u = validar(form({ ...base, pais: "+598", celular: "99 123 456" }));
    if (!u.ok) throw new Error();
    expect(armarMail(u.c).text).toContain("https://wa.me/59899123456");
  });
  it("arma asunto y cuerpo", () => {
    const v = validar(form(base));
    if (!v.ok) throw new Error();
    const m = armarMail(v.c);
    expect(m.subject).toBe("Web: Usar la app · Ana");
    expect(m.text).toContain("Fechas del viaje: julio 2027");
  });
});

describe("www", () => {
  it("redirige al dominio principal en https, con ruta y parámetros", async () => {
    const r = await worker.fetch(new Request("http://www.dosviajerosalinfinito.com/privacidad?a=1"), {} as never);
    expect(r.status).toBe(301);
    expect(r.headers.get("location")).toBe("https://dosviajerosalinfinito.com/privacidad?a=1");
  });
});
