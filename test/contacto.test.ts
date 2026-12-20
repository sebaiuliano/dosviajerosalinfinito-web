import { describe, expect, it } from "vitest";
import { armarMail, validar } from "../src/index";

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
});

describe("armarMail", () => {
  it("arma asunto y cuerpo", () => {
    const v = validar(form(base));
    if (!v.ok) throw new Error();
    const m = armarMail(v.c);
    expect(m.subject).toBe("Web: Usar la app · Ana");
    expect(m.text).toContain("Fechas del viaje: julio 2027");
  });
});
