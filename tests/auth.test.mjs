import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hashSenha, conferirSenha, criarToken, lerToken,
  emailValido, usernameValido, normalizarUsername, podeSeguir,
  precoParaCentavos, TIPOS_VIDEO, LIMITE_VIDEO_BYTES,
  assinaturaCloudinary, capaCloudinary, midiaValida, imagensCarrosselValidas,
} from "../functions/_lib.js";

test("senha: hash confere e senha errada falha", async () => {
  const h = await hashSenha("minha-senha-123");
  assert.match(h, /^pbkdf2\$100000\$/);
  assert.equal(await conferirSenha("minha-senha-123", h), true);
  assert.equal(await conferirSenha("outra-senha", h), false);
  const h2 = await hashSenha("minha-senha-123");
  assert.notEqual(h, h2); // salt aleatório
});

test("JWT: cria, lê, rejeita segredo errado e adulteração", async () => {
  const t = await criarToken({ sub: "abc", role: "loja" }, "segredo-teste");
  const p = await lerToken(t, "segredo-teste");
  assert.equal(p.sub, "abc");
  assert.equal(p.role, "loja");
  assert.equal(await lerToken(t, "segredo-errado"), null);
  const adulterado = t.slice(0, -2) + (t.endsWith("aa") ? "bb" : "aa");
  assert.equal(await lerToken(adulterado, "segredo-teste"), null);
  assert.equal(await lerToken("lixo", "segredo-teste"), null);
});

test("validações de cadastro", () => {
  assert.equal(emailValido("loja@email.com"), true);
  assert.equal(emailValido("sem-arroba"), false);
  assert.equal(normalizarUsername("@Minha Loja!"), "minhaloja");
  assert.equal(usernameValido("minhaloja_01"), true);
  assert.equal(usernameValido("ab"), false);
  assert.equal(usernameValido("Com Maiúscula"), false);
});

test("regra de seguir: ninguém segue a si mesmo", () => {
  assert.equal(podeSeguir("u1", "u2"), true);
  assert.equal(podeSeguir("u1", "u1"), false);
  assert.equal(podeSeguir(null, "u2"), false);
  assert.equal(podeSeguir("u1", null), false);
});

test("preço em reais vira centavos", () => {
  assert.equal(precoParaCentavos("149,90"), 14990);
  assert.equal(precoParaCentavos("1.299,00"), 129900);
  assert.equal(precoParaCentavos(""), null);
  assert.equal(precoParaCentavos(null), null);
  assert.equal(precoParaCentavos("abc"), undefined);
  assert.equal(precoParaCentavos("-5"), undefined);
});

test("limites de upload", () => {
  assert.equal(LIMITE_VIDEO_BYTES, 50 * 1024 * 1024);
  assert.equal(TIPOS_VIDEO["video/mp4"], "mp4");
  assert.equal(TIPOS_VIDEO["video/quicktime"], "mov");
  assert.equal(TIPOS_VIDEO["application/pdf"], undefined);
});

test("Cloudinary: assinatura SHA-1 dos parâmetros ordenados + segredo", async () => {
  // vetor calculado à mão: sha1("folder=vitrineplay/u1&public_id=vitrineplay/u1/abc&timestamp=123segredo")
  const { createHash } = await import("node:crypto");
  const esperado = createHash("sha1")
    .update("folder=vitrineplay/u1&public_id=vitrineplay/u1/abc&timestamp=123segredo")
    .digest("hex");
  const obtido = await assinaturaCloudinary(
    { timestamp: 123, public_id: "vitrineplay/u1/abc", folder: "vitrineplay/u1" }, "segredo");
  assert.equal(obtido, esperado);
});

test("Cloudinary: capa derivada e validação de mídia do dono", () => {
  const url = "https://res.cloudinary.com/minhanuvem/video/upload/v1/vitrineplay/u1/abc.mp4";
  assert.equal(capaCloudinary(url),
    "https://res.cloudinary.com/minhanuvem/video/upload/so_0.5,w_480,c_limit,f_jpg/v1/vitrineplay/u1/abc.jpg");
  assert.equal(midiaValida(url, "vitrineplay/u1/abc", "minhanuvem", "u1"), true);
  assert.equal(midiaValida(url, "vitrineplay/outro/abc", "minhanuvem", "u1"), false);
  assert.equal(midiaValida("https://evil.com/x.mp4", "vitrineplay/u1/abc", "minhanuvem", "u1"), false);
  assert.equal(midiaValida(url, "vitrineplay/u1/abc", "outranuvem", "u1"), false);
});

test("carrossel de imagens: 1 a 10 imagens da pasta do dono", () => {
  const img = (n) => ({
    url: `https://res.cloudinary.com/minhanuvem/image/upload/v1/vitrineplay/u1/foto${n}.jpg`,
    public_id: `vitrineplay/u1/foto${n}`,
  });
  assert.equal(imagensCarrosselValidas([img(1)], "minhanuvem", "u1").length, 1);
  assert.equal(imagensCarrosselValidas([img(1), img(2), img(3)], "minhanuvem", "u1").length, 3);
  assert.equal(imagensCarrosselValidas([], "minhanuvem", "u1"), null);
  assert.equal(imagensCarrosselValidas(Array.from({ length: 11 }, (_, i) => img(i)), "minhanuvem", "u1"), null);
  assert.equal(imagensCarrosselValidas([img(1)], "minhanuvem", "outro"), null);
  assert.equal(imagensCarrosselValidas([{ url: "https://exemplo.com/x.jpg", public_id: "vitrineplay/u1/x" }], "minhanuvem", "u1"), null);
});
