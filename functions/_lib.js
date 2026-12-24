// Helpers compartilhados das Pages Functions do VitrinePlay.
// Sem dependências: só WebCrypto (disponível no Workers e no Node 20+).

const enc = new TextEncoder();
const dec = new TextDecoder();

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extraHeaders },
  });
}

export function erro(mensagem, status = 400) {
  return json({ erro: mensagem }, status);
}

function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str) {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

// ---------- Senha: PBKDF2-SHA256 com salt aleatório ----------
const ITERACOES = 100_000;

export async function hashSenha(senha) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(senha), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERACOES }, key, 256);
  return `pbkdf2$${ITERACOES}$${b64url(salt)}$${b64url(bits)}`;
}

export async function conferirSenha(senha, guardado) {
  try {
    const [tipo, iter, saltB64, hashB64] = String(guardado).split("$");
    if (tipo !== "pbkdf2") return false;
    const salt = b64urlDecode(saltB64);
    const esperado = b64urlDecode(hashB64);
    const key = await crypto.subtle.importKey("raw", enc.encode(senha), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations: Number(iter) }, key, 256);
    const obtido = new Uint8Array(bits);
    if (obtido.length !== esperado.length) return false;
    let diff = 0;
    for (let i = 0; i < obtido.length; i++) diff |= obtido[i] ^ esperado[i];
    return diff === 0;
  } catch {
    return false;
  }
}

// ---------- Sessão: JWT HS256 em cookie httpOnly ----------
async function chaveHmac(segredo) {
  return crypto.subtle.importKey("raw", enc.encode(segredo),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function criarToken(payload, segredo, dias = 30) {
  const header = b64url(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const corpo = b64url(enc.encode(JSON.stringify({
    ...payload, exp: Math.floor(Date.now() / 1000) + dias * 86400,
  })));
  const assinatura = await crypto.subtle.sign("HMAC", await chaveHmac(segredo),
    enc.encode(`${header}.${corpo}`));
  return `${header}.${corpo}.${b64url(assinatura)}`;
}

export async function lerToken(token, segredo) {
  try {
    const [header, corpo, assinatura] = String(token).split(".");
    if (!header || !corpo || !assinatura) return null;
    const ok = await crypto.subtle.verify("HMAC", await chaveHmac(segredo),
      b64urlDecode(assinatura), enc.encode(`${header}.${corpo}`));
    if (!ok) return null;
    const payload = JSON.parse(dec.decode(b64urlDecode(corpo)));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function cookieSessao(token) {
  return `sessao=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${30 * 86400}`;
}
export const COOKIE_SAIR = "sessao=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0";

export async function usuarioDaRequisicao(request, env) {
  const cookie = request.headers.get("cookie") || "";
  const m = cookie.match(/(?:^|;\s*)sessao=([^;]+)/);
  if (!m || !env.JWT_SECRET) return null;
  const payload = await lerToken(decodeURIComponent(m[1]), env.JWT_SECRET);
  return payload && payload.sub ? payload : null;
}

// ---------- Validações ----------
export const emailValido = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || "").trim());
export const usernameValido = (u) => /^[a-z0-9_]{3,30}$/.test(String(u || ""));
export const normalizarUsername = (u) =>
  String(u || "").trim().toLowerCase().replace(/^@/, "").replace(/[^a-z0-9_]/g, "");
export const somenteDigitos = (s) => String(s || "").replace(/\D/g, "");
export const normalizarWhatsapp = (s) => {
  const d = somenteDigitos(s);
  return (d.length === 10 || d.length === 11) ? "55" + d : d.slice(0, 15);
};

// Regra de seguir: ninguém segue a si mesmo; seguir de novo desfaz (toggle).
export function podeSeguir(seguidorId, seguidoId) {
  return Boolean(seguidorId && seguidoId && seguidorId !== seguidoId);
}

export const LIMITE_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB
export const LIMITE_IMAGEM_BYTES = 5 * 1024 * 1024; // 5 MB
export const TIPOS_VIDEO = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };
export const TIPOS_IMAGEM = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export function precoParaCentavos(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = Number(String(valor).replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return undefined; // inválido
  return Math.round(n * 100);
}

// ---------- Cloudinary: assinatura de upload/exclusão ----------
// Assinatura = SHA-1 hex dos parâmetros ordenados (chave=valor&...) + api_secret.
export async function assinaturaCloudinary(params, apiSecret) {
  const texto = Object.keys(params).sort()
    .filter((k) => params[k] !== undefined && params[k] !== "")
    .map((k) => `${k}=${params[k]}`).join("&") + apiSecret;
  const hash = await crypto.subtle.digest("SHA-1", enc.encode(texto));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Capa do vídeo gerada pelo próprio Cloudinary (frame em 0,5s, largura 480).
export function capaCloudinary(videoUrl) {
  if (!videoUrl || !videoUrl.includes("/upload/")) return null;
  return videoUrl
    .replace("/upload/", "/upload/so_0.5,w_480,c_limit,f_jpg/")
    .replace(/\.(mp4|webm|mov|m4v)$/i, ".jpg");
}

// Só aceitamos mídia da nossa nuvem Cloudinary, na pasta do próprio usuário.
export function midiaValida(url, publicId, cloudName, userId) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" &&
      u.hostname === "res.cloudinary.com" &&
      u.pathname.startsWith(`/${cloudName}/`) &&
      String(publicId || "").startsWith(`vitrineplay/${userId}/`);
  } catch { return false; }
}

// Carrossel de imagens: 1 a 10 imagens, todas da nossa nuvem e da pasta do dono.
// Devolve a lista limpa [{url, public_id}] ou null se algo estiver errado.
export const MAX_IMAGENS_CARROSSEL = 10;
export function imagensCarrosselValidas(imagens, cloudName, userId) {
  if (!Array.isArray(imagens) || imagens.length < 1 || imagens.length > MAX_IMAGENS_CARROSSEL)
    return null;
  const limpas = imagens.map((i) => ({ url: String(i?.url || ""), public_id: String(i?.public_id || "") }));
  return limpas.every((i) => midiaValida(i.url, i.public_id, cloudName, userId)) ? limpas : null;
}
