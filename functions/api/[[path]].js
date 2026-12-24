// API do VitrinePlay — Cloudflare Pages Functions (rota única /api/*)
// Banco: Neon Postgres (DATABASE_URL). Mídia: Cloudinary (upload assinado).
import { neon } from "@neondatabase/serverless";
import {
  json, erro, hashSenha, conferirSenha, criarToken, cookieSessao, COOKIE_SAIR,
  usuarioDaRequisicao, emailValido, usernameValido, normalizarUsername,
  normalizarWhatsapp, podeSeguir, precoParaCentavos,
  assinaturaCloudinary, capaCloudinary, midiaValida, imagensCarrosselValidas,
} from "../_lib.js";

let migrado = false;
async function migrar(sql) {
  if (migrado) return;
  await sql`alter table videos add column if not exists affiliate_url text`;
  await sql`alter table videos add column if not exists show_whatsapp boolean not null default true`;
  await sql`alter table profiles add column if not exists affiliate_mode boolean not null default false`;
  await sql`alter table videos add column if not exists media_type text not null default 'video'`;
  await sql`alter table videos add column if not exists image_urls jsonb`;
  migrado = true;
}

function db(env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL não configurada");
  return neon(env.DATABASE_URL);
}

async function corpoJson(request) {
  try { return await request.json(); } catch { return {}; }
}

function perfilPublico(r) {
  return {
    id: r.id, role: r.role, username: r.username, display_name: r.display_name,
    logo_url: r.logo_url || null,
    bio: r.bio || "", whatsapp: r.whatsapp || "", affiliate_mode: Boolean(r.affiliate_mode),
    seguidores: Number(r.seguidores || 0), seguindo: Number(r.seguindo || 0),
    eu_sigo: Boolean(r.eu_sigo),
  };
}

function videoPublico(r) {
  return {
    id: r.id, title: r.title, description: r.description || "",
    price_cents: r.price_cents, status: r.status, created_at: r.created_at,
    video_url: r.video_url, affiliate_url: r.affiliate_url || null,
    media_type: r.media_type || "video",
    image_urls: Array.isArray(r.image_urls) ? r.image_urls : [],
    show_whatsapp: r.show_whatsapp !== false,
    cover_url: r.cover_url || null,
    curtidas: Number(r.curtidas || 0), eu_curti: Boolean(r.eu_curti),
    loja: perfilPublico(r),
  };
}

const SELECT_VIDEO = `
  select v.id, v.title, v.description, v.price_cents, v.video_url, v.cover_url, v.affiliate_url, v.show_whatsapp, v.media_type, v.image_urls,
         v.status, v.created_at,
         u.id as loja_id, u.role, p.username, p.display_name, p.logo_url, p.bio, p.whatsapp, p.affiliate_mode,
         (select count(*) from likes l where l.video_id = v.id) as curtidas,
         (select count(*) from follows f where f.following_id = u.id) as seguidores,
         (select count(*) from follows f where f.follower_id = u.id) as seguindo
  from videos v
  join users u on u.id = v.owner_id
  join profiles p on p.user_id = u.id`;

async function enriquecer(sql, rows, meuId) {
  // id da loja vem como loja_id; eu_curti/eu_sigo consultados em lote
  let curtidos = new Set(), seguidos = new Set();
  if (meuId && rows.length) {
    const ids = rows.map((r) => r.id);
    const donos = [...new Set(rows.map((r) => r.loja_id))];
    const [l, f] = await Promise.all([
      sql`select video_id from likes where user_id = ${meuId} and video_id = any(${ids})`,
      sql`select following_id from follows where follower_id = ${meuId} and following_id = any(${donos})`,
    ]);
    curtidos = new Set(l.map((x) => x.video_id));
    seguidos = new Set(f.map((x) => x.following_id));
  }
  return rows.map((r) => videoPublico({
    ...r, id: r.id, eu_curti: curtidos.has(r.id), eu_sigo: seguidos.has(r.loja_id),
  })).map((v, i) => ({ ...v, loja: { ...v.loja, id: rows[i].loja_id } }));
}

async function meuPerfil(sql, userId) {
  const rows = await sql`
    select u.id, u.email, u.role, p.username, p.display_name, p.logo_url, p.bio, p.whatsapp, p.affiliate_mode,
      (select count(*) from follows f where f.following_id = u.id) as seguidores,
      (select count(*) from follows f where f.follower_id = u.id) as seguindo
    from users u join profiles p on p.user_id = u.id where u.id = ${userId}`;
  if (!rows.length) return null;
  const r = rows[0];
  return { ...perfilPublico(r), email: r.email };
}

async function apagarDoCloudinary(env, publicId, tipo) {
  if (!publicId || !env.CLOUDINARY_CLOUD_NAME) return;
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await assinaturaCloudinary(
    { public_id: publicId, timestamp }, env.CLOUDINARY_API_SECRET);
  const form = new FormData();
  form.append("public_id", publicId);
  form.append("timestamp", String(timestamp));
  form.append("api_key", env.CLOUDINARY_API_KEY);
  form.append("signature", signature);
  await fetch(`https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${tipo}/destroy`,
    { method: "POST", body: form }).catch(() => {});
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const caminho = "/" + (Array.isArray(params.path) ? params.path.join("/") : params.path || "");
  const metodo = request.method;
  const url = new URL(request.url);

  try {
    const sql = db(env);
    await migrar(sql);
    const sessao = await usuarioDaRequisicao(request, env);
    const meuId = sessao?.sub || null;

    // ---------- Auth ----------
    if (caminho === "/auth/register" && metodo === "POST") {
      const b = await corpoJson(request);
      const email = String(b.email || "").trim().toLowerCase();
      const senha = String(b.password || "");
      const tipo = b.tipo === "loja" ? "loja" : "usuario";
      const nome = String(b.display_name || "").trim().slice(0, 60);
      const username = normalizarUsername(b.username);
      if (!emailValido(email)) return erro("E-mail inválido.");
      if (senha.length < 6) return erro("A senha precisa de pelo menos 6 caracteres.");
      if (!nome) return erro("Informe seu nome ou o nome da loja.");
      if (!usernameValido(username)) return erro("Usuário inválido: use 3 a 30 letras minúsculas, números ou _.");
      const existe = await sql`select id from users where lower(email) = ${email}`;
      if (existe.length) return erro("Este e-mail já tem conta. Faça login.", 409);
      const existeUser = await sql`select user_id from profiles where lower(username) = ${username}`;
      if (existeUser.length) return erro("Este @usuário já está em uso. Escolha outro.", 409);
      const hash = await hashSenha(senha);
      const [u] = await sql`insert into users (email, password_hash, role)
                            values (${email}, ${hash}, ${tipo}) returning id`;
      try {
        await sql`insert into profiles (user_id, username, display_name, whatsapp)
                  values (${u.id}, ${username}, ${nome}, ${normalizarWhatsapp(b.whatsapp)})`;
      } catch (e) {
        await sql`delete from users where id = ${u.id}`;
        throw e;
      }
      const token = await criarToken({ sub: u.id, role: tipo }, env.JWT_SECRET);
      return json({ ok: true, perfil: await meuPerfil(sql, u.id) }, 201,
        { "set-cookie": cookieSessao(token) });
    }

    if (caminho === "/auth/login" && metodo === "POST") {
      const b = await corpoJson(request);
      const email = String(b.email || "").trim().toLowerCase();
      const rows = await sql`select id, password_hash, role from users where lower(email) = ${email}`;
      if (!rows.length || !(await conferirSenha(String(b.password || ""), rows[0].password_hash)))
        return erro("E-mail ou senha incorretos.", 401);
      const token = await criarToken({ sub: rows[0].id, role: rows[0].role }, env.JWT_SECRET);
      return json({ ok: true, perfil: await meuPerfil(sql, rows[0].id) }, 200,
        { "set-cookie": cookieSessao(token) });
    }

    if (caminho === "/auth/senha" && metodo === "POST") {
      if (!meuId) return erro("Faça login.", 401);
      const b = await corpoJson(request);
      const atual = String(b.atual || ""), nova = String(b.nova || "");
      if (nova.length < 6) return erro("A nova senha precisa de pelo menos 6 caracteres.");
      const rows = await sql`select password_hash from users where id = ${meuId}`;
      if (!rows.length || !(await conferirSenha(atual, rows[0].password_hash)))
        return erro("Senha atual incorreta.", 401);
      await sql`update users set password_hash = ${await hashSenha(nova)} where id = ${meuId}`;
      return json({ ok: true });
    }

    if (caminho === "/auth/logout" && metodo === "POST")
      return json({ ok: true }, 200, { "set-cookie": COOKIE_SAIR });

    if (caminho === "/me" && metodo === "GET") {
      if (!meuId) return json({ perfil: null });
      return json({ perfil: await meuPerfil(sql, meuId) });
    }

    // ---------- Feed / Seguindo / Busca ----------
    if ((caminho === "/feed" || caminho === "/seguindo") && metodo === "GET") {
      if (caminho === "/seguindo" && !meuId) return erro("Faça login para ver quem você segue.", 401);
      let limite = Math.min(Number(url.searchParams.get("limite")) || 50, 50);
      if (caminho === "/feed" && !meuId) limite = Math.min(limite, 10);
      // Feed e so video: carrossel aparece nas bolinhas de story, nao misturado.
      const rows = caminho === "/feed"
        ? await sql.query(`${SELECT_VIDEO} where v.status = 'ativo'
             and coalesce(v.media_type, 'video') <> 'imagens'
             order by v.created_at desc limit $1`, [limite])
        : await sql.query(`${SELECT_VIDEO} where v.status = 'ativo'
             and coalesce(v.media_type, 'video') <> 'imagens'
             and v.owner_id in (select following_id from follows where follower_id = $1)
             order by v.created_at desc limit $2`, [meuId, limite]);
      let tem_mais = false;
      if (caminho === "/feed" && !meuId) {
        const total = await sql`select count(*)::int as n from videos
          where status = 'ativo' and coalesce(media_type, 'video') <> 'imagens'`;
        tem_mais = total[0].n > rows.length;
      }
      let carrosseis = [];
      if (caminho === "/feed") {
        const crows = await sql.query(`${SELECT_VIDEO} where v.status = 'ativo'
          and v.media_type = 'imagens' order by v.created_at desc limit 120`);
        carrosseis = await enriquecer(sql, crows, meuId);
      }
      return json({ videos: await enriquecer(sql, rows, meuId), carrosseis, tem_mais, logado: !!meuId });
    }

    if (caminho === "/lojas" && metodo === "GET") {
      const q = `%${String(url.searchParams.get("q") || "").trim().toLowerCase()}%`;
      const rows = await sql`
        select u.id, u.role, p.username, p.display_name, p.logo_url, p.bio, p.whatsapp, p.affiliate_mode,
          (select count(*) from follows f where f.following_id = u.id) as seguidores,
          (select count(*) from follows f where f.follower_id = u.id) as seguindo,
          exists(select 1 from follows f where f.follower_id = ${meuId} and f.following_id = u.id) as eu_sigo
        from users u join profiles p on p.user_id = u.id
        where u.role in ('loja', 'adm')
          and (lower(p.display_name) like ${q} or lower(p.username) like ${q})
        order by seguidores desc limit 50`;
      return json({ lojas: rows.map(perfilPublico) });
    }

    const mLoja = caminho.match(/^\/lojas\/([a-z0-9_]{3,30})$/);
    if (mLoja && metodo === "GET") {
      const rows = await sql`
        select u.id, u.role, p.username, p.display_name, p.logo_url, p.bio, p.whatsapp, p.affiliate_mode,
          (select count(*) from follows f where f.following_id = u.id) as seguidores,
          (select count(*) from follows f where f.follower_id = u.id) as seguindo,
          exists(select 1 from follows f where f.follower_id = ${meuId} and f.following_id = u.id) as eu_sigo
        from users u join profiles p on p.user_id = u.id
        where lower(p.username) = ${mLoja[1]}`;
      if (!rows.length) return erro("Perfil não encontrado.", 404);
      const dono = rows[0];
      const vids = await sql.query(
        `${SELECT_VIDEO} where v.owner_id = $1 and (v.status = 'ativo' or $2 = $1)
         order by v.created_at desc limit 60`, [dono.id, meuId]);
      return json({ loja: perfilPublico(dono), videos: await enriquecer(sql, vids, meuId) });
    }

    // ---------- Seguir / Curtir (toggle) ----------
    const mSeguir = caminho.match(/^\/seguir\/([0-9a-f-]{36})$/);
    if (mSeguir && metodo === "POST") {
      if (!meuId) return erro("Faça login para seguir.", 401);
      if (!podeSeguir(meuId, mSeguir[1])) return erro("Você não pode seguir a si mesmo.");
      const alvo = await sql`select id from users where id = ${mSeguir[1]}`;
      if (!alvo.length) return erro("Perfil não encontrado.", 404);
      const ja = await sql`select 1 from follows where follower_id = ${meuId} and following_id = ${mSeguir[1]}`;
      if (ja.length) await sql`delete from follows where follower_id = ${meuId} and following_id = ${mSeguir[1]}`;
      else await sql`insert into follows (follower_id, following_id) values (${meuId}, ${mSeguir[1]})`;
      const [c] = await sql`select count(*)::int as n from follows where following_id = ${mSeguir[1]}`;
      return json({ seguindo: !ja.length, seguidores: c.n });
    }

    const mCurtir = caminho.match(/^\/videos\/([0-9a-f-]{36})\/curtir$/);
    if (mCurtir && metodo === "POST") {
      if (!meuId) return erro("Faça login para curtir.", 401);
      const v = await sql`select id from videos where id = ${mCurtir[1]} and status = 'ativo'`;
      if (!v.length) return erro("Vídeo não encontrado.", 404);
      const ja = await sql`select 1 from likes where user_id = ${meuId} and video_id = ${mCurtir[1]}`;
      if (ja.length) await sql`delete from likes where user_id = ${meuId} and video_id = ${mCurtir[1]}`;
      else await sql`insert into likes (user_id, video_id) values (${meuId}, ${mCurtir[1]})`;
      const [c] = await sql`select count(*)::int as n from likes where video_id = ${mCurtir[1]}`;
      return json({ curtiu: !ja.length, curtidas: c.n });
    }

    // ---------- Minha conta ----------
    if (caminho === "/perfil" && metodo === "PUT") {
      if (!meuId) return erro("Faça login.", 401);
      const b = await corpoJson(request);
      const nome = String(b.display_name || "").trim().slice(0, 60);
      if (!nome) return erro("Informe o nome do perfil.");
      await sql`update profiles set display_name = ${nome},
                  bio = ${String(b.bio || "").slice(0, 300)},
                  whatsapp = ${normalizarWhatsapp(b.whatsapp)},
                  affiliate_mode = ${b.affiliate_mode === true},
                  updated_at = now() where user_id = ${meuId}`;
      return json({ ok: true, perfil: await meuPerfil(sql, meuId) });
    }

    if (caminho === "/perfil/virar-loja" && metodo === "POST") {
      if (!meuId) return erro("Faça login.", 401);
      await sql`update users set role = 'loja' where id = ${meuId} and role = 'usuario'`;
      const perfil = await meuPerfil(sql, meuId);
      const token = await criarToken({ sub: meuId, role: perfil.role }, env.JWT_SECRET);
      return json({ ok: true, perfil }, 200, { "set-cookie": cookieSessao(token) });
    }

    // Upload assinado: o navegador envia o arquivo direto ao Cloudinary
    // (não passa pelo Worker). Aqui só geramos a assinatura.
    if (caminho === "/upload/assinatura" && metodo === "POST") {
      if (!meuId) return erro("Faça login.", 401);
      if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET)
        return erro("Cloudinary ainda não configurado no servidor.", 503);
      const b = await corpoJson(request);
      const tipo = (b.tipo === "logo" || b.tipo === "imagem") ? "image" : "video";
      if (b.tipo !== "logo") {
        const perfil = await meuPerfil(sql, meuId);
        if (!perfil || !["loja", "adm"].includes(perfil.role))
          return erro("Só contas de loja podem postar produtos. Ative sua loja na conta.", 403);
      }
      const timestamp = Math.floor(Date.now() / 1000);
      const folder = `vitrineplay/${meuId}`;
      const publicId = `${folder}/${crypto.randomUUID()}`;
      const signature = await assinaturaCloudinary(
        { folder, public_id: publicId, timestamp }, env.CLOUDINARY_API_SECRET);
      return json({
        cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY,
        timestamp, folder, public_id: publicId, signature, resource_type: tipo,
      });
    }

    if (caminho === "/perfil/logo" && metodo === "POST") {
      if (!meuId) return erro("Faça login.", 401);
      const b = await corpoJson(request);
      if (!midiaValida(b.logo_url, b.logo_public_id, env.CLOUDINARY_CLOUD_NAME, meuId))
        return erro("Imagem inválida. Envie de novo.");
      const [antes] = await sql`select logo_public_id from profiles where user_id = ${meuId}`;
      await sql`update profiles set logo_url = ${b.logo_url},
                  logo_public_id = ${b.logo_public_id}, updated_at = now()
                where user_id = ${meuId}`;
      if (antes?.logo_public_id && antes.logo_public_id !== b.logo_public_id)
        await apagarDoCloudinary(env, antes.logo_public_id, "image");
      return json({ ok: true, perfil: await meuPerfil(sql, meuId) });
    }

    // ---------- Vídeos: enviar, meus, excluir/ocultar ----------
    if (caminho === "/videos" && metodo === "POST") {
      if (!meuId) return erro("Faça login.", 401);
      const perfil = await meuPerfil(sql, meuId);
      if (!perfil || !["loja", "adm"].includes(perfil.role))
        return erro("Só contas de loja podem enviar vídeos. Ative sua loja na conta.", 403);
      const b = await corpoJson(request);
      const titulo = String(b.title || "").trim().slice(0, 120);
      if (!titulo) return erro("Informe o título do produto.");
      const preco = precoParaCentavos(b.price);
      if (preco === undefined) return erro("Preço inválido.");
      let afiliado = String(b.affiliate_url || "").trim().slice(0, 500);
      if (afiliado && !/^https?:\/\//i.test(afiliado)) afiliado = "https://" + afiliado;
      if (afiliado) { try { new URL(afiliado); } catch { return erro("Link de afiliado inválido."); } }
      const mostrarWhats = b.show_whatsapp !== false;
      const descricao = String(b.description || "").slice(0, 500);
      if (b.media_type === "imagens") {
        const imagens = imagensCarrosselValidas(b.images, env.CLOUDINARY_CLOUD_NAME, meuId);
        if (!imagens) return erro("Carrossel inválido: envie de 1 a 10 imagens de novo.");
        const [v] = await sql`insert into videos
            (owner_id, title, description, price_cents, video_url, video_public_id, cover_url,
             affiliate_url, show_whatsapp, media_type, image_urls)
          values (${meuId}, ${titulo}, ${descricao}, ${preco},
                  ${imagens[0].url}, ${imagens[0].public_id}, ${imagens[0].url},
                  ${afiliado || null}, ${mostrarWhats}, 'imagens',
                  ${JSON.stringify(imagens)}::jsonb) returning id`;
        return json({ ok: true, id: v.id }, 201);
      }
      if (!midiaValida(b.video_url, b.video_public_id, env.CLOUDINARY_CLOUD_NAME, meuId))
        return erro("Vídeo inválido. Envie de novo.");
      const [v] = await sql`insert into videos
          (owner_id, title, description, price_cents, video_url, video_public_id, cover_url, affiliate_url, show_whatsapp)
        values (${meuId}, ${titulo}, ${descricao},
                ${preco}, ${b.video_url}, ${b.video_public_id},
                ${capaCloudinary(b.video_url)}, ${afiliado || null}, ${mostrarWhats}) returning id`;
      return json({ ok: true, id: v.id }, 201);
    }

    if (caminho === "/meus-videos" && metodo === "GET") {
      if (!meuId) return erro("Faça login.", 401);
      const rows = await sql.query(
        `${SELECT_VIDEO} where v.owner_id = $1 order by v.created_at desc limit 100`, [meuId]);
      return json({ videos: await enriquecer(sql, rows, meuId) });
    }

    const mVideo = caminho.match(/^\/videos\/([0-9a-f-]{36})$/);
    if (mVideo && (metodo === "DELETE" || metodo === "PATCH")) {
      if (!meuId) return erro("Faça login.", 401);
      const perfil = await meuPerfil(sql, meuId);
      const [v] = await sql`select id, owner_id, video_public_id, status, media_type, image_urls from videos where id = ${mVideo[1]}`;
      if (!v) return erro("Vídeo não encontrado.", 404);
      if (v.owner_id !== meuId && perfil.role !== "adm") return erro("Sem permissão.", 403);
      if (metodo === "DELETE") {
        await sql`delete from videos where id = ${v.id}`;
        if (v.media_type === "imagens" && Array.isArray(v.image_urls)) {
          for (const img of v.image_urls) await apagarDoCloudinary(env, img.public_id, "image");
        } else await apagarDoCloudinary(env, v.video_public_id, "video");
        return json({ ok: true });
      }
      const b = await corpoJson(request);
      const status = b.status === "oculto" ? "oculto" : "ativo";
      await sql`update videos set status = ${status} where id = ${v.id}`;
      return json({ ok: true, status });
    }

    // ---------- ADM ----------
    if (caminho.startsWith("/adm/")) {
      if (!meuId) return erro("Faça login.", 401);
      const perfil = await meuPerfil(sql, meuId);
      if (!perfil || perfil.role !== "adm") return erro("Só o ADM acessa aqui.", 403);
      if (caminho === "/adm/usuarios" && metodo === "GET") {
        const rows = await sql`
          select u.id, u.email, u.role, u.created_at, p.username, p.display_name, p.logo_url,
            (select count(*) from follows f where f.following_id = u.id) as seguidores,
            (select count(*) from videos v where v.owner_id = u.id) as videos
          from users u join profiles p on p.user_id = u.id order by u.created_at desc limit 200`;
        return json({ usuarios: rows.map((r) => ({ ...perfilPublico(r), email: r.email, videos: Number(r.videos) })) });
      }
      if (caminho === "/adm/videos" && metodo === "GET") {
        const rows = await sql.query(`${SELECT_VIDEO} order by v.created_at desc limit 200`, []);
        return json({ videos: await enriquecer(sql, rows, meuId) });
      }
      const mPapel = caminho.match(/^\/adm\/usuarios\/([0-9a-f-]{36})\/papel$/);
      if (mPapel && metodo === "PUT") {
        const b = await corpoJson(request);
        if (!["usuario", "loja", "adm"].includes(b.role)) return erro("Papel inválido.");
        await sql`update users set role = ${b.role} where id = ${mPapel[1]}`;
        return json({ ok: true });
      }
    }

    return erro("Rota não encontrada.", 404);
  } catch (e) {
    console.error(e);
    if (String(e.message).includes("DATABASE_URL") || !env.JWT_SECRET)
      return erro("Sistema ainda não configurado (DATABASE_URL/JWT_SECRET).", 503);
    return erro("Erro interno. Tente de novo.", 500);
  }
}
