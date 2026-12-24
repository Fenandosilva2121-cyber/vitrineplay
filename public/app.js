// VitrinePlay (nome provisório) — frontend mobile-first, rotas por hash
// (atualizar a página mantém a tela: #/seguindo, #/loja/@x, #/conta...)
"use strict";

const app = document.getElementById("app");
let EU = null; // perfil logado ou null
let observador = null;
let somLigado = localStorage.getItem("vp-som") === "1";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const preco = (centavos) => centavos == null ? "" :
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const inicial = (nome) => esc((nome || "?").trim().charAt(0).toUpperCase());

function aviso(texto) {
  const el = document.getElementById("aviso");
  el.textContent = texto;
  el.classList.add("mostrar");
  clearTimeout(aviso._t);
  aviso._t = setTimeout(() => el.classList.remove("mostrar"), 2600);
}

async function api(caminho, opcoes = {}) {
  const r = await fetch("/api" + caminho, {
    headers: opcoes.body instanceof FormData ? {} : { "content-type": "application/json" },
    ...opcoes,
    body: opcoes.body && !(opcoes.body instanceof FormData)
      ? JSON.stringify(opcoes.body) : opcoes.body,
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(dados.erro || "Algo deu errado. Tente de novo.");
  return dados;
}

function avatarHtml(perfil, classe = "avatar") {
  return perfil.logo_url
    ? `<img class="${classe}" src="${esc(perfil.logo_url)}" alt="Logomarca de ${esc(perfil.display_name)}">`
    : `<div class="${classe}" aria-hidden="true">${inicial(perfil.display_name)}</div>`;
}

function botaoSeguir(loja) {
  if (EU && EU.id === loja.id) return "";
  return `<button class="btn-seguir ${loja.eu_sigo ? "seguindo" : ""}"
    data-seguir="${loja.id}">${loja.eu_sigo ? "Seguindo" : "Seguir"}</button>`;
}

async function alternarSeguir(botao) {
  if (!EU) { location.hash = "#/entrar"; return; }
  botao.disabled = true;
  try {
    const r = await api(`/seguir/${botao.dataset.seguir}`, { method: "POST" });
    document.querySelectorAll(`[data-seguir="${botao.dataset.seguir}"]`).forEach((b) => {
      b.textContent = r.seguindo ? "Seguindo" : "Seguir";
      b.classList.toggle("seguindo", r.seguindo);
    });
    document.querySelectorAll("[data-seguidores]").forEach((el) => el.textContent = r.seguidores);
  } catch (e) { aviso(e.message); }
  botao.disabled = false;
}

document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-seguir]");
  if (b) alternarSeguir(b);
});

// ---------- Feed ----------
function cardVideo(v) {
  const loja = v.loja;
  const whats = (loja.whatsapp && !loja.affiliate_mode && v.show_whatsapp !== false)
    ? `<a class="sacola-compra whats-compra" target="_blank" rel="noopener" aria-label="Chamar no WhatsApp" title="Chamar no WhatsApp"
         href="https://wa.me/${esc(loja.whatsapp)}?text=${encodeURIComponent("Olá! Vi o vídeo \"" + v.title + "\" no VitrinePlay e quero saber mais.")}">💬</a>` : "";
  const imagens = (v.media_type === "imagens" && Array.isArray(v.image_urls))
    ? v.image_urls.filter((i) => i && i.url) : [];
  const midia = imagens.length
    ? `<div class="story" data-story>
         ${imagens.length > 1 ? `<div class="story-barras">${imagens.map(() =>
           `<span class="story-barra"><i></i></span>`).join("")}</div>` : ""}
         ${imagens.map((i, n) =>
           `<img class="story-img ${n === 0 ? "ativa" : ""}" src="${esc(i.url)}" alt="${esc(v.title)}" loading="lazy">`).join("")}
       </div>`
    : `<video src="${esc(v.video_url)}" ${v.cover_url ? `poster="${esc(v.cover_url)}"` : ""}
      loop ${somLigado ? "" : "muted"} playsinline preload="metadata"></video>`;
  return `<section class="video-card" data-video="${v.id}">
    ${midia}
    <div class="video-lateral">
      <div class="video-loja">
        <a class="perfil-botao" href="#/loja/${esc(loja.username)}" aria-label="Ver perfil de ${esc(loja.display_name)}">${avatarHtml(loja)}</a>
        <a class="nome" href="#/loja/${esc(loja.username)}">${esc(loja.display_name)}</a>
        <div class="user">@${esc(loja.username)}</div>
        <div class="video-seguidores"><span data-seguidores>${loja.seguidores}</span> seguidores</div>
        ${botaoSeguir(loja)}
      </div>
      <div class="video-acoes">
        <button class="acao ${v.eu_curti ? "curtido" : ""}" data-curtir="${v.id}" aria-label="Curtir">
          ♥<small data-curtidas>${v.curtidas}</small></button>
        ${imagens.length ? "" : `<button class="acao" data-som aria-label="Som ligado/desligado">🔇</button>`}
        <button class="acao" data-compartilhar="${esc(loja.username)}" aria-label="Compartilhar loja">↗</button>
      </div>
      <div class="video-titulo">${esc(v.title)}</div>
      ${v.description ? `<div class="video-desc">${esc(v.description)}</div>` : ""}
      ${v.affiliate_url ? `<a class="sacola-compra" target="_blank" rel="noopener sponsored" aria-label="Comprar pelo link" title="Comprar pelo link" href="${esc(v.affiliate_url)}">🛍️</a>` : ""}
      ${whats}
    </div>
    ${v.price_cents != null ? `<div class="video-preco-barra"><span class="video-preco">${preco(v.price_cents)}</span></div>` : ""}
  </section>`;
}

// Carrossel tipo story: barrinhas em cima, passa sozinho a cada 3,5s,
// toque na direita avanca, na esquerda volta, segurar pausa.
function ligarStory(el) {
  const imgs = [...el.querySelectorAll(".story-img")];
  const barras = [...el.querySelectorAll(".story-barra i")];
  const DUR = 3500;
  let i = 0, timer = null, fim = 0, restante = DUR, visivel = false, segurando = false;
  function mostrar(n) {
    i = (n + imgs.length) % imgs.length;
    imgs.forEach((img, j) => img.classList.toggle("ativa", j === i));
    barras.forEach((bar, j) => {
      bar.style.width = j < i ? "100%" : "0%";
      bar.parentElement.classList.toggle("atual", j === i);
      bar.parentElement.classList.toggle("feita", j < i);
    });
    restante = DUR;
    if (timer) fim = Date.now() + DUR;
  }
  function pararTimer() { if (timer) { clearInterval(timer); timer = null; } }
  function tocar() {
    if (timer || imgs.length < 2) return;
    fim = Date.now() + restante;
    timer = setInterval(() => {
      const falta = fim - Date.now();
      if (barras[i]) barras[i].style.width =
        Math.min(100, Math.max(0, (1 - falta / DUR) * 100)) + "%";
      if (falta <= 0) mostrar(i + 1);
    }, 50);
  }
  function pausar() {
    if (timer) restante = Math.max(0, fim - Date.now());
    pararTimer();
  }
  let toqueX = null, toqueT = 0, suprimirClique = false;
  el.addEventListener("pointerdown", (ev) => {
    toqueX = ev.clientX; toqueT = Date.now(); segurando = true; pausar();
  });
  el.addEventListener("pointerup", (ev) => {
    segurando = false;
    if (Date.now() - toqueT > 280) suprimirClique = true;
    if (toqueX != null && Math.abs(ev.clientX - toqueX) > 45) {
      suprimirClique = true;
      mostrar(i + (ev.clientX < toqueX ? 1 : -1));
    }
    toqueX = null;
    if (visivel) tocar();
  });
  el.addEventListener("pointercancel", () => {
    segurando = false; toqueX = null; if (visivel) tocar();
  });
  el.addEventListener("click", (ev) => {
    if (suprimirClique) { suprimirClique = false; return; }
    const r = el.getBoundingClientRect();
    mostrar(i + (ev.clientX - r.left < r.width * 0.4 ? -1 : 1));
    if (visivel && !segurando) tocar();
  });
  barras.forEach((bar, j) => {
    bar.parentElement.addEventListener("click", (ev) => {
      ev.stopPropagation();
      suprimirClique = false;
      mostrar(j);
      if (visivel && !segurando) tocar();
    });
  });
  return {
    setVisivel(v) {
      visivel = v;
      if (v && !segurando) tocar(); else pausar();
    },
    destruir() { pararTimer(); },
  };
}

function ligarFeed() {
  if (observador) observador.disconnect();
  observador = new IntersectionObserver((entradas) => {
    for (const e of entradas) {
      const video = e.target.querySelector("video");
      if (e.target._story) e.target._story.setVisivel(e.isIntersecting && e.intersectionRatio > 0.6);
      if (!video) continue;
      if (e.isIntersecting && e.intersectionRatio > 0.6) {
        video.muted = !somLigado;
        video.play().catch(() => { video.muted = true; video.play().catch(() => {}); });
        const b = e.target.querySelector("[data-som]");
        if (b) b.textContent = video.muted ? "🔇" : "🔊";
      }
      else video.pause();
    }
  }, { threshold: [0.6] });
  document.querySelectorAll(".feed-lista .video-card").forEach((card) => {
    observador.observe(card);
    ligarCard(card);
  });
}

function ligarCard(card) {
    const video = card.querySelector("video");
    if (video) {
      video.addEventListener("click", () => video.paused ? video.play() : video.pause());
      card.querySelector("[data-som]")?.addEventListener("click", (ev) => {
      somLigado = video.muted;
      localStorage.setItem("vp-som", somLigado ? "1" : "0");
      document.querySelectorAll(".video-card video").forEach((v) => v.muted = !somLigado);
      document.querySelectorAll("[data-som]").forEach((b) => b.textContent = somLigado ? "🔊" : "🔇");
        if (somLigado) video.play().catch(() => {});
      });
    }
    const storyEl = card.querySelector("[data-story]");
    if (storyEl) card._story = ligarStory(storyEl);
    card.querySelector("[data-curtir]").addEventListener("click", async (ev) => {
      if (!EU) { location.hash = "#/entrar"; return; }
      const botao = ev.currentTarget;
      try {
        const r = await api(`/videos/${botao.dataset.curtir}/curtir`, { method: "POST" });
        botao.classList.toggle("curtido", r.curtiu);
        botao.querySelector("[data-curtidas]").textContent = r.curtidas;
      } catch (err) { aviso(err.message); }
    });
    card.querySelector("[data-compartilhar]").addEventListener("click", async (ev) => {
      const link = `${location.origin}/#/loja/${ev.currentTarget.dataset.compartilhar}`;
      if (navigator.share) navigator.share({ title: "VitrinePlay", url: link }).catch(() => {});
      else { await navigator.clipboard.writeText(link).catch(() => {}); aviso("Link da loja copiado!"); }
    });

}

// Bolinhas de story no topo do feed: clicar abre o carrossel em tela cheia.
function abrirStory(v) {
  const viewer = document.createElement("div");
  viewer.className = "story-viewer";
  viewer.innerHTML = `<button class="story-fechar" aria-label="Fechar">✕</button>${cardVideo(v)}`;
  document.body.appendChild(viewer);
  const card = viewer.querySelector(".video-card");
  ligarCard(card);
  if (card._story) card._story.setVisivel(true);
  viewer.querySelector(".story-fechar").onclick = () => {
    if (card._story) card._story.destruir();
    viewer.remove();
  };
}

async function telaFeed(seguindo) {
  app.className = "feed";
  app.innerHTML = `<div class="vazio"><h2>Carregando vídeos…</h2></div>`;
  try {
    const { videos, carrosseis: listaCarrosseis, tem_mais } = await api(seguindo ? "/seguindo" : "/feed");
    if (!videos.length) {
      app.innerHTML = `<div class="vazio"><h2>${seguindo ? "Nada por aqui ainda" : "Nenhum vídeo ainda"}</h2>
        <p>${seguindo
          ? "Siga lojas para ver os vídeos delas nesta aba."
          : "As lojas ainda não postaram. Se você tem loja, poste o primeiro vídeo!"}</p>
        <a class="btn pequeno" style="margin-top:18px" href="#/${seguindo ? "buscar" : "conta?enviar=1"}">
          ${seguindo ? "Buscar lojas" : "Postar produto"}</a></div>`;
      return;
    }
    const trava = tem_mais ? `<section class="video-card"><div class="vazio" style="height:100%">
      <h2>Quer ver mais vídeos? 👀</h2>
      <p>Você viu 10 vídeos sem login. Faça login ou crie sua conta grátis para ver todos os vídeos e ofertas.</p>
      <a class="btn" style="margin-top:18px" href="#/entrar">Entrar</a>
      <a class="btn secundario" style="margin-top:10px" href="#/entrar?criar=1">Criar conta grátis</a>
      </div></section>` : "";
    const carrosseis = seguindo ? [] : (listaCarrosseis || []).filter((v) => v.image_urls?.length);
    const bandeja = carrosseis.length ? `<section class="story-bandeja">${carrosseis.map((v) => `
      <button class="story-bolinha" data-abrir-story="${v.id}" aria-label="Abrir story: ${esc(v.title)}">
        <span class="story-anel"><img src="${esc(v.image_urls[0].url)}" alt=""></span>
        <span class="story-rotulo">${esc(v.title)}</span>
      </button>`).join("")}</section>` : "";
    app.innerHTML = `${bandeja}<div class="feed-lista">${videos.map(cardVideo).join("")}${trava}</div>`;
    ligarFeed();
    const porId = new Map(carrosseis.map((v) => [v.id, v]));
    document.querySelectorAll("[data-abrir-story]").forEach((b) =>
      b.addEventListener("click", () => abrirStory(porId.get(b.dataset.abrirStory))));
  } catch (e) {
    if (!EU && seguindo) { location.hash = "#/entrar"; return; }
    app.innerHTML = `<div class="vazio"><h2>Ops</h2><p>${esc(e.message)}</p></div>`;
  }
}

// ---------- Busca ----------
async function telaBuscar() {
  app.className = "";
  app.innerHTML = `<div class="pagina"><h1>Buscar lojas</h1>
    <input id="busca" type="search" placeholder="Nome da loja ou @usuário" autocomplete="off">
    <div id="resultado"><p class="suave" style="margin-top:16px">Carregando lojas…</p></div></div>`;
  const resultado = document.getElementById("resultado");
  let timer;
  async function buscar(q) {
    try {
      const { lojas } = await api("/lojas?q=" + encodeURIComponent(q));
      resultado.innerHTML = lojas.length ? lojas.map((l) => `
        <div class="loja-linha">
          <a href="#/loja/${esc(l.username)}">${avatarHtml(l)}</a>
          <div class="info">
            <a class="nome" href="#/loja/${esc(l.username)}">${esc(l.display_name)}</a>
            <div class="user">@${esc(l.username)} · ${l.seguidores} seguidores</div>
          </div>${botaoSeguir(l)}
        </div>`).join("")
        : `<p class="suave" style="margin-top:16px">Nenhuma loja encontrada.</p>`;
    } catch (e) { resultado.innerHTML = `<p class="suave">${esc(e.message)}</p>`; }
  }
  document.getElementById("busca").addEventListener("input", (ev) => {
    clearTimeout(timer);
    timer = setTimeout(() => buscar(ev.target.value), 300);
  });
  buscar("");
}

// ---------- Perfil público ----------
async function telaLoja(username) {
  app.className = "";
  app.innerHTML = `<div class="vazio"><h2>Carregando perfil…</h2></div>`;
  try {
    const { loja, videos } = await api("/lojas/" + encodeURIComponent(username));
    app.innerHTML = `<div class="pagina">
      <div class="perfil-topo">
        ${avatarHtml(loja)}
        <h1>${esc(loja.display_name)}</h1>
        <div class="suave">@${esc(loja.username)}</div>
        ${loja.bio ? `<p style="margin-top:10px">${esc(loja.bio)}</p>` : ""}
        <div class="numeros">
          <div><b>${videos.length}</b><span>vídeos</span></div>
          <div><b data-seguidores>${loja.seguidores}</b><span>seguidores</span></div>
          <div><b>${loja.seguindo}</b><span>seguindo</span></div>
        </div>
        ${EU && EU.id === loja.id
          ? `<a class="btn pequeno secundario" href="#/conta">Editar minha conta</a>`
          : botaoSeguir(loja)}
        ${loja.whatsapp && !loja.affiliate_mode ? `<div><a class="btn-whats" target="_blank" rel="noopener"
          href="https://wa.me/${esc(loja.whatsapp)}">💬 WhatsApp da loja</a></div>` : ""}
      </div>
      <div class="grade">${videos.map((v) => `
        <button class="mini" data-abrir="${v.id}">
          ${v.cover_url ? `<img src="${esc(v.cover_url)}" alt="">`
            : `<video src="${esc(v.video_url)}#t=0.1" muted playsinline preload="metadata"></video>`}
          ${v.media_type === "imagens" ? `<span class="mini-carrossel">🖼️ ${v.image_urls?.length || 1}</span>` : ""}
          ${v.status === "oculto" ? `<span class="oculto">oculto</span>` : ""}
          <span class="mini-titulo">${esc(v.title)}${v.price_cents != null ? " · " + preco(v.price_cents) : ""}</span>
        </button>`).join("") || `<p class="suave">Nenhum vídeo postado ainda.</p>`}
      </div></div>`;
    ligarGrade(videos);
  } catch (e) {
    app.innerHTML = `<div class="vazio"><h2>Perfil não encontrado</h2><p>${esc(e.message)}</p></div>`;
  }
}

function ligarGrade(videos) {
  const porId = new Map((videos || []).map((v) => [v.id, v]));
  document.querySelectorAll("[data-abrir]").forEach((b) =>
    b.addEventListener("click", () => {
      const v = porId.get(b.dataset.abrir);
      if (!v) return;
      const imagens = (v.media_type === "imagens" && Array.isArray(v.image_urls))
        ? v.image_urls.filter((i) => i && i.url) : [];
      const modal = document.createElement("div");
      modal.className = "modal";
      modal.innerHTML = `<div class="caixa">
        <button class="fechar" aria-label="Fechar">✕</button>
        ${imagens.length
          ? `<div class="story" data-story>
               ${imagens.length > 1 ? `<div class="story-barras modal-barras">${imagens.map(() =>
                 `<span class="story-barra"><i></i></span>`).join("")}</div>` : ""}
               ${imagens.map((i, n) =>
                 `<img class="story-img ${n === 0 ? "ativa" : ""}" src="${esc(i.url)}" alt="${esc(v.title)}">`).join("")}
             </div>`
          : `<video src="${esc(v.video_url)}" controls autoplay playsinline></video>`}
        <div class="modal-info"><b>${esc(v.title)}</b>
          ${v.price_cents != null ? `<span class="modal-preco">${preco(v.price_cents)}</span>` : ""}
          ${v.affiliate_url ? `<a class="sacola-compra" target="_blank" rel="noopener sponsored"
            aria-label="Comprar pelo link" title="Comprar pelo link" href="${esc(v.affiliate_url)}">🛍️</a>` : ""}
        </div></div>`;
      const storyEl = modal.querySelector("[data-story]");
      const story = storyEl ? ligarStory(storyEl) : null;
      if (story) story.setVisivel(true);
      const fechar = () => { if (story) story.destruir(); modal.remove(); };
      modal.querySelector(".fechar").onclick = fechar;
      modal.onclick = (ev) => { if (ev.target === modal) fechar(); };
      document.body.appendChild(modal);
    }));
}

// ---------- Login / Cadastro ----------
function telaEntrar() {
  app.className = "";
  app.innerHTML = `<div class="pagina"><h1>Entrar</h1>
    <form id="form-entrar" class="cartao">
      <label for="email">E-mail</label>
      <input id="email" type="email" required autocomplete="email" placeholder="voce@email.com">
      <label for="senha">Senha</label>
      <input id="senha" type="password" required autocomplete="current-password" placeholder="Sua senha">
      <div class="erro" id="erro"></div>
      <button class="btn" type="submit">Entrar</button>
    </form>
    <p class="link-centro">Ainda não tem conta? <a href="#/cadastro">Criar conta grátis</a></p></div>`;
  document.getElementById("form-entrar").onsubmit = async (ev) => {
    ev.preventDefault();
    const erro = document.getElementById("erro");
    try {
      const r = await api("/auth/login", { method: "POST", body: {
        email: document.getElementById("email").value,
        password: document.getElementById("senha").value } });
      EU = r.perfil;
      aviso(`Bem-vindo(a), ${EU.display_name}!`);
      location.hash = "#/";
    } catch (e) { erro.textContent = e.message; erro.style.display = "block"; }
  };
}

function telaCadastro() {
  app.className = "";
  let tipo = "usuario";
  app.innerHTML = `<div class="pagina"><h1>Criar conta grátis</h1>
    <form id="form-cadastro" class="cartao">
      <label>Você é…</label>
      <div class="tipo-escolha">
        <button type="button" data-tipo="usuario" class="ativo">🛍️ Comprador<small>ver vídeos e seguir lojas</small></button>
        <button type="button" data-tipo="loja">🏪 Loja<small>postar vídeos dos produtos</small></button>
      </div>
      <label for="nome" id="rotulo-nome">Seu nome</label>
      <input id="nome" required maxlength="60" placeholder="Como você quer aparecer">
      <label for="username">Usuário (@)</label>
      <input id="username" required maxlength="30" placeholder="ex.: minhaloja"
        autocapitalize="none" title="3 a 30 letras, números ou _">
      <label for="whats">WhatsApp (opcional)</label>
      <input id="whats" type="tel" placeholder="DDD + número">
      <label for="email">E-mail</label>
      <input id="email" type="email" required autocomplete="email" placeholder="voce@email.com">
      <label for="senha">Senha</label>
      <input id="senha" type="password" required minlength="6" autocomplete="new-password"
        placeholder="Pelo menos 6 caracteres">
      <div class="erro" id="erro"></div>
      <button class="btn" type="submit">Criar conta</button>
    </form>
    <p class="link-centro">Já tem conta? <a href="#/entrar">Entrar</a></p></div>`;
  document.querySelectorAll("[data-tipo]").forEach((b) => b.onclick = () => {
    tipo = b.dataset.tipo;
    document.querySelectorAll("[data-tipo]").forEach((x) => x.classList.toggle("ativo", x === b));
    document.getElementById("rotulo-nome").textContent =
      tipo === "loja" ? "Nome da loja (nome do perfil)" : "Seu nome";
  });
  document.getElementById("form-cadastro").onsubmit = async (ev) => {
    ev.preventDefault();
    const erro = document.getElementById("erro");
    try {
      const r = await api("/auth/register", { method: "POST", body: {
        tipo,
        display_name: document.getElementById("nome").value,
        username: document.getElementById("username").value,
        whatsapp: document.getElementById("whats").value,
        email: document.getElementById("email").value,
        password: document.getElementById("senha").value } });
      EU = r.perfil;
      aviso("Conta criada! 🎉");
      location.hash = tipo === "loja" ? "#/conta" : "#/";
    } catch (e) { erro.textContent = e.message; erro.style.display = "block"; }
  };
}

// ---------- Minha conta ----------
async function telaConta(params) {
  if (!EU) { location.hash = "#/entrar"; return; }
  app.className = "";
  const ehLoja = ["loja", "adm"].includes(EU.role);
  app.innerHTML = `<div class="pagina">
    <div class="perfil-topo">
      ${avatarHtml(EU)}
      <h1>${esc(EU.display_name)}</h1>
      <div class="suave">@${esc(EU.username)} · ${esc(EU.email)}</div>
      <div class="suave">${EU.role === "adm" ? "Administrador" : ehLoja ? "Conta de loja" : "Conta de comprador"}</div>
      <div class="numeros">
        <div><b data-seguidores>${EU.seguidores}</b><span>seguidores</span></div>
        <div><b>${EU.seguindo}</b><span>seguindo</span></div>
      </div>
      <a class="chip" href="#/loja/${esc(EU.username)}">Ver meu perfil público</a>
      ${EU.role === "adm" ? `<a class="chip" href="#/adm">Painel ADM</a>` : ""}
    </div>

    ${!ehLoja ? `<div class="cartao"><h2>Quer vender aqui?</h2>
      <p class="suave">Ative sua loja para postar vídeos dos seus produtos, com logomarca e botão de seguir.</p>
      <button class="btn" id="virar-loja">Ativar minha loja grátis</button></div>` : ""}

    <div class="cartao"><h2>Editar perfil</h2>
      <form id="form-perfil">
        <label for="perfil-nome">${ehLoja ? "Nome da loja" : "Seu nome"}</label>
        <input id="perfil-nome" required maxlength="60" value="${esc(EU.display_name)}">
        <label for="perfil-bio">Descrição</label>
        <textarea id="perfil-bio" maxlength="300" placeholder="Conte sobre ${ehLoja ? "sua loja" : "você"}…">${esc(EU.bio)}</textarea>
        <label for="perfil-whats">WhatsApp</label>
        <input id="perfil-whats" type="tel" value="${esc(EU.whatsapp)}" placeholder="DDD + número">
        <label class="interruptor"><input id="perfil-afiliado" type="checkbox" ${EU.affiliate_mode ? "checked" : ""}> Modo afiliado: esconder o WhatsApp e mostrar só o link de afiliado nos vídeos</label>
        <div class="erro" id="erro-perfil"></div>
        <button class="btn secundario" type="submit">Salvar perfil</button>
      </form>
      <label for="logo-arquivo" style="margin-top:18px">Logomarca / foto do perfil</label>
      ${EU.logo_url ? `<img class="logo-preview" src="${esc(EU.logo_url)}" alt="Logomarca atual">` : ""}
      <input id="logo-arquivo" type="file" accept="image/*">
      <button class="btn secundario" id="btn-logo" type="button">Enviar logomarca</button>
    </div>

    <div class="cartao"><h2>Trocar senha</h2>
      <form id="form-senha">
        <label for="senha-atual">Senha atual</label>
        <input id="senha-atual" type="password" required autocomplete="current-password">
        <label for="senha-nova">Nova senha</label>
        <input id="senha-nova" type="password" required minlength="6" autocomplete="new-password">
        <div class="erro" id="erro-senha"></div>
        <button class="btn secundario" type="submit">Trocar senha</button>
      </form></div>

    <div class="cartao"><h2>📱 App no celular</h2>
      <p class="suave">Instale o VitrinePlay na tela inicial para abrir como aplicativo, sem passar pelo navegador.</p>
      <button class="btn" id="btn-instalar" type="button">Instalar o app</button></div>
    <button class="btn perigo" id="sair">Sair da conta</button>
  </div>`;

  const virar = document.getElementById("virar-loja");
  if (virar) virar.onclick = async () => {
    try {
      const r = await api("/perfil/virar-loja", { method: "POST" });
      EU = r.perfil; aviso("Loja ativada! Agora poste seu primeiro vídeo 🎉"); rotear();
    } catch (e) { aviso(e.message); }
  };

  document.getElementById("form-perfil").onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      const r = await api("/perfil", { method: "PUT", body: {
        display_name: document.getElementById("perfil-nome").value,
        bio: document.getElementById("perfil-bio").value,
        whatsapp: document.getElementById("perfil-whats").value,
        affiliate_mode: document.getElementById("perfil-afiliado").checked } });
      EU = r.perfil; aviso("Perfil salvo!"); rotear();
    } catch (e) {
      const erro = document.getElementById("erro-perfil");
      erro.textContent = e.message; erro.style.display = "block";
    }
  };

  document.getElementById("btn-logo").onclick = async () => {
    const arquivo = document.getElementById("logo-arquivo").files[0];
    if (!arquivo) { aviso("Escolha a imagem da logomarca primeiro."); return; }
    try {
      const img = await reduzirImagem(arquivo, 512);
      const enviada = await enviarAoCloudinary(img, "logo");
      const r = await api("/perfil/logo", { method: "POST", body: {
        logo_url: enviada.secure_url, logo_public_id: enviada.public_id } });
      EU = r.perfil; aviso("Logomarca atualizada!"); rotear();
    } catch (e) { aviso(e.message); }
  };

  document.getElementById("form-senha").onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      await api("/auth/senha", { method: "POST", body: {
        atual: document.getElementById("senha-atual").value,
        nova: document.getElementById("senha-nova").value } });
      aviso("Senha trocada! ✅"); ev.target.reset();
    } catch (e) {
      const erro = document.getElementById("erro-senha");
      erro.textContent = e.message; erro.style.display = "block";
    }
  };
  document.getElementById("btn-instalar").onclick = async () => {
    if (window.__instalarPWA) { window.__instalarPWA.prompt(); await window.__instalarPWA.userChoice; window.__instalarPWA = null; }
    else aviso("No menu do navegador (⋮), toque em \u201cInstalar aplicativo\u201d ou \u201cAdicionar à tela inicial\u201d.");
  };
  document.getElementById("sair").onclick = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    EU = null; location.hash = "#/";
  };

}


// ---------- Enviar vídeo (botão central) ----------
async function telaEnviar() {
  if (!EU) { location.hash = "#/entrar"; return; }
  app.className = "";
  const ehLoja = ["loja", "adm"].includes(EU.role);
  if (!ehLoja) {
    app.innerHTML = `<div class="pagina"><div class="cartao"><h2>Quer vender aqui?</h2>
      <p class="suave">Ative sua loja para postar vídeos dos seus produtos, com logomarca e botão de seguir.</p>
      <button class="btn" id="virar-loja">Ativar minha loja grátis</button></div></div>`;
    document.getElementById("virar-loja").onclick = async () => {
      try { const r = await api("/perfil/virar-loja", { method: "POST" });
        EU = r.perfil; aviso("Loja ativada! Agora poste seu primeiro vídeo 🎉"); rotear();
      } catch (e) { aviso(e.message); }
    };
    return;
  }
  app.innerHTML = `<div class="pagina">
    <div class="cartao" id="enviar">
      <h2>📹 Enviar produto</h2>
      <form id="form-video" data-tipo="video">
        <div class="tipo-escolha" id="tipo-envio">
          <button type="button" data-tipo-envio="video" class="ativo">📹 Vídeo<small>vídeo do produto</small></button>
          <button type="button" data-tipo-envio="imagens">🖼️ Carrossel<small>imagens tipo story</small></button>
        </div>
        <div id="campo-video">
          <label for="video-arquivo">Vídeo (até 2 minutos; o ideal é até 60 segundos)</label>
          <label class="btn secundario" for="video-arquivo" id="btn-escolher-video">📁 Escolher vídeo do celular</label>
          <div class="suave" id="nome-arquivo"></div>
          <input id="video-arquivo" type="file" accept="video/*">
        </div>
        <div id="campo-imagens" hidden>
          <label for="imagens-arquivo">Imagens do carrossel (até 10, na ordem que vão passar)</label>
          <label class="btn secundario" for="imagens-arquivo">🖼️ Escolher imagens do celular</label>
          <div class="previa-imagens" id="previa-imagens"></div>
          <div class="suave" id="nome-imagens"></div>
          <input id="imagens-arquivo" type="file" accept="image/*" multiple>
        </div>
        <label for="video-titulo">Título do produto</label>
        <input id="video-titulo" required maxlength="120" placeholder="Ex.: Tênis de corrida nº 38 ao 43">
        <label for="video-preco">Preço (opcional)</label>
        <input id="video-preco" inputmode="decimal" placeholder="Ex.: 149,90">
        <label for="video-afiliado">Link de afiliado (opcional)</label>
        <input id="video-afiliado" type="url" inputmode="url" placeholder="Cole o link do produto (Shopee, Amazon…)">
        <label class="interruptor"><input id="video-whats" type="checkbox" checked> Mostrar botão de WhatsApp neste vídeo</label>
        <label for="video-desc">Descrição (opcional)</label>
        <textarea id="video-desc" maxlength="500" placeholder="Detalhes, tamanhos, entrega…"></textarea>
        <div class="erro" id="erro-video"></div>
        <div class="sucesso" id="ok-video"></div>
        <button class="btn" type="submit" id="btn-enviar">Publicar vídeo</button>
      </form></div>
    <div class="cartao"><h2>Minhas postagens</h2><div id="meus-videos">
      <p class="suave">Carregando…</p></div></div>
  </div>`;
  document.getElementById("form-video").onsubmit = enviarVideo;
  document.getElementById("video-arquivo").onchange = (ev) => {
    const f = ev.target.files[0];
    document.getElementById("nome-arquivo").textContent = f ? "Selecionado: " + f.name : "";
  };
  document.querySelectorAll("[data-tipo-envio]").forEach((b) => b.onclick = () => {
    const tipo = b.dataset.tipoEnvio;
    document.getElementById("form-video").dataset.tipo = tipo;
    document.querySelectorAll("[data-tipo-envio]").forEach((x) =>
      x.classList.toggle("ativo", x === b));
    document.getElementById("campo-video").hidden = tipo !== "video";
    document.getElementById("campo-imagens").hidden = tipo !== "imagens";
    document.getElementById("btn-enviar").textContent =
      tipo === "imagens" ? "Publicar carrossel" : "Publicar vídeo";
  });
  document.getElementById("imagens-arquivo").onchange = (ev) => {
    const arquivos = [...ev.target.files].slice(0, 10);
    document.getElementById("nome-imagens").textContent = arquivos.length
      ? `${arquivos.length} imagem(ns) selecionada(s), na ordem escolhida.` : "";
    document.getElementById("previa-imagens").innerHTML = arquivos.map((f) =>
      `<img src="${URL.createObjectURL(f)}" alt="">`).join("");
  };
  carregarMeusVideos();
}

// Envia o arquivo direto ao Cloudinary com assinatura do servidor.
async function enviarAoCloudinary(arquivo, tipo, aoProgredir) {
  const ass = await api("/upload/assinatura", { method: "POST", body: { tipo } });
  const form = new FormData();
  form.append("file", arquivo);
  form.append("api_key", ass.api_key);
  form.append("timestamp", String(ass.timestamp));
  form.append("folder", ass.folder);
  form.append("public_id", ass.public_id);
  form.append("signature", ass.signature);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST",
      `https://api.cloudinary.com/v1_1/${ass.cloud_name}/${ass.resource_type}/upload`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && aoProgredir)
        aoProgredir(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      try {
        const r = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300 && r.secure_url) resolve(r);
        else reject(new Error(r.error?.message || "Falha no envio do arquivo."));
      } catch { reject(new Error("Falha no envio do arquivo.")); }
    };
    xhr.onerror = () => reject(new Error("Sem conexão para enviar. Tente de novo."));
    xhr.send(form);
  });
}

function duracaoDoVideo(arquivo) {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.src = URL.createObjectURL(arquivo);
    video.onloadedmetadata = () => { URL.revokeObjectURL(video.src); resolve(video.duration || 0); };
    video.onerror = () => resolve(0);
    setTimeout(() => resolve(0), 6000);
  });
}

async function reduzirImagem(arquivo, maxLado) {
  try {
    const bmp = await createImageBitmap(arquivo);
    const escala = Math.min(1, maxLado / Math.max(bmp.width, bmp.height));
    if (escala === 1 && arquivo.size < 1024 * 1024) return arquivo;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * escala);
    canvas.height = Math.round(bmp.height * escala);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise((res) => canvas.toBlob(
      (b) => res(b || arquivo), "image/jpeg", 0.88));
  } catch { return arquivo; }
}

async function enviarVideo(ev) {
  ev.preventDefault();
  const erro = document.getElementById("erro-video");
  const ok = document.getElementById("ok-video");
  const botao = document.getElementById("btn-enviar");
  erro.style.display = "none"; ok.style.display = "none";
  const falhar = (msg) => { erro.textContent = msg; erro.style.display = "block"; };
  const dadosComuns = () => ({
    title: document.getElementById("video-titulo").value,
    price: document.getElementById("video-preco").value,
    description: document.getElementById("video-desc").value,
    affiliate_url: document.getElementById("video-afiliado").value,
    show_whatsapp: document.getElementById("video-whats").checked,
  });
  if (ev.target.dataset.tipo === "imagens") {
    const arquivos = [...document.getElementById("imagens-arquivo").files].slice(0, 10);
    if (!arquivos.length) return falhar("Escolha pelo menos 1 imagem do carrossel.");
    botao.disabled = true;
    try {
      const imagens = [];
      for (let n = 0; n < arquivos.length; n++) {
        botao.textContent = `Enviando imagem ${n + 1} de ${arquivos.length}…`;
        const reduzida = await reduzirImagem(arquivos[n], 1600);
        const enviada = await enviarAoCloudinary(reduzida, "imagem");
        imagens.push({ url: enviada.secure_url, public_id: enviada.public_id });
      }
      botao.textContent = "Publicando…";
      await api("/videos", { method: "POST", body: {
        ...dadosComuns(), media_type: "imagens", images: imagens } });
      ok.textContent = "Carrossel publicado! 🎉 Ele já aparece no feed, tipo story.";
      ok.style.display = "block";
      ev.target.reset();
      document.getElementById("previa-imagens").innerHTML = "";
      document.getElementById("nome-imagens").textContent = "";
      carregarMeusVideos();
    } catch (e) { falhar(e.message); }
    botao.disabled = false; botao.textContent = "Publicar carrossel";
    return;
  }
  const arquivo = document.getElementById("video-arquivo").files[0];
  if (!arquivo) return falhar("Escolha o arquivo de vídeo.");
  if (arquivo.size > 100 * 1024 * 1024)
    return falhar("Vídeo muito grande (máx. 100 MB). Grave até uns 60 segundos.");
  botao.disabled = true; botao.textContent = "Conferindo o vídeo…";
  const duracao = await duracaoDoVideo(arquivo);
  if (duracao > 120) {
    botao.disabled = false; botao.textContent = "Publicar vídeo";
    return falhar("Vídeo muito longo (máx. 2 minutos). O ideal é até 60 segundos.");
  }
  try {
    const enviado = await enviarAoCloudinary(arquivo, "video",
      (pct) => { botao.textContent = `Enviando vídeo… ${pct}%`; });
    botao.textContent = "Publicando…";
    await api("/videos", { method: "POST", body: {
      ...dadosComuns(),
      video_url: enviado.secure_url,
      video_public_id: enviado.public_id } });
    ok.textContent = "Vídeo publicado! 🎉 Ele já aparece no feed.";
    ok.style.display = "block";
    ev.target.reset();
    carregarMeusVideos();
  } catch (e) {
    falhar(e.message);
  }
  botao.disabled = false; botao.textContent = "Publicar vídeo";
}

async function carregarMeusVideos() {
  const caixa = document.getElementById("meus-videos");
  if (!caixa) return;
  try {
    const { videos } = await api("/meus-videos");
    caixa.innerHTML = videos.length ? videos.map((v) => `
      <div class="meu-video">
        ${v.cover_url ? `<img src="${esc(v.cover_url)}" alt="">` : `<div class="sem-capa"></div>`}
        <div class="info">
          <b>${esc(v.title)}</b>
          <div class="suave">${v.media_type === "imagens" ? `🖼️ carrossel ${v.image_urls?.length || 1} fotos · ` : "📹 vídeo · "}
            ${v.price_cents != null ? preco(v.price_cents) + " · " : ""}
            ♥ ${v.curtidas} · ${v.status === "oculto" ? "oculto" : "no ar"}</div>
          <div class="acoes-linha">
            <button class="chip" data-alternar="${v.id}" data-status="${v.status}">
              ${v.status === "oculto" ? "Mostrar" : "Ocultar"}</button>
            <button class="chip perigo" data-excluir="${v.id}">Excluir</button>
          </div>
        </div>
      </div>`).join("")
      : `<p class="suave">Nenhum vídeo ainda. Envie o primeiro acima! 👆</p>`;
    caixa.querySelectorAll("[data-alternar]").forEach((b) => b.onclick = async () => {
      await api(`/videos/${b.dataset.alternar}`, { method: "PATCH",
        body: { status: b.dataset.status === "oculto" ? "ativo" : "oculto" } });
      carregarMeusVideos();
    });
    caixa.querySelectorAll("[data-excluir]").forEach((b) => b.onclick = async () => {
      if (b.dataset.confirmar !== "1") { b.dataset.confirmar = "1"; b.textContent = "Confirmar exclusão?"; return; }
      await api(`/videos/${b.dataset.excluir}`, { method: "DELETE" });
      aviso("Vídeo excluído."); carregarMeusVideos();
    });
  } catch (e) { caixa.innerHTML = `<p class="suave">${esc(e.message)}</p>`; }
}

// ---------- ADM ----------
async function telaAdm() {
  if (!EU || EU.role !== "adm") { location.hash = "#/conta"; return; }
  app.className = "";
  app.innerHTML = `<div class="pagina"><h1>Painel ADM</h1><p class="suave">Carregando…</p></div>`;
  try {
    const [{ usuarios }, { videos }] = await Promise.all([
      api("/adm/usuarios"), api("/adm/videos")]);
    app.innerHTML = `<div class="pagina"><h1>Painel ADM</h1>
      <div class="cartao"><h2>Usuários e lojas (${usuarios.length})</h2>
        <table><tr><th>Perfil</th><th>Papel</th><th>Seguidores</th><th>Vídeos</th></tr>
        ${usuarios.map((u) => `<tr>
          <td><a href="#/loja/${esc(u.username)}"><b>${esc(u.display_name)}</b></a>
            <div class="suave">@${esc(u.username)}<br>${esc(u.email)}</div></td>
          <td><select class="papel" data-papel="${u.id}">
            ${["usuario", "loja", "adm"].map((p) =>
              `<option value="${p}" ${u.role === p ? "selected" : ""}>${p}</option>`).join("")}
          </select></td>
          <td>${u.seguidores}</td><td>${u.videos}</td></tr>`).join("")}
        </table></div>
      <div class="cartao"><h2>Vídeos recentes (${videos.length})</h2>
        ${videos.map((v) => `<div class="meu-video">
          ${v.cover_url ? `<img src="${esc(v.cover_url)}" alt="">` : `<div class="sem-capa"></div>`}
          <div class="info"><b>${esc(v.title)}</b>
            <div class="suave">@${esc(v.loja.username)} · ♥ ${v.curtidas} ·
              ${v.status === "oculto" ? "oculto" : "no ar"}</div>
            <div class="acoes-linha">
              <button class="chip" data-alternar="${v.id}" data-status="${v.status}">
                ${v.status === "oculto" ? "Mostrar" : "Ocultar"}</button>
              <button class="chip perigo" data-excluir="${v.id}">Excluir</button>
            </div></div></div>`).join("") || `<p class="suave">Nenhum vídeo.</p>`}
      </div></div>`;
    app.querySelectorAll("[data-papel]").forEach((s) => s.onchange = async () => {
      await api(`/adm/usuarios/${s.dataset.papel}/papel`,
        { method: "PUT", body: { role: s.value } });
      aviso("Papel atualizado.");
    });
    app.querySelectorAll("[data-alternar]").forEach((b) => b.onclick = async () => {
      await api(`/videos/${b.dataset.alternar}`, { method: "PATCH",
        body: { status: b.dataset.status === "oculto" ? "ativo" : "oculto" } });
      telaAdm();
    });
    app.querySelectorAll("[data-excluir]").forEach((b) => b.onclick = async () => {
      if (b.dataset.confirmar !== "1") { b.dataset.confirmar = "1"; b.textContent = "Confirmar exclusão?"; return; }
      await api(`/videos/${b.dataset.excluir}`, { method: "DELETE" });
      telaAdm();
    });
  } catch (e) {
    app.innerHTML = `<div class="vazio"><h2>Ops</h2><p>${esc(e.message)}</p></div>`;
  }
}

// ---------- Roteador ----------
function marcarMenu(rota) {
  document.querySelectorAll("#menu-inferior a, #topo .abas a").forEach((a) =>
    a.classList.toggle("ativa", a.dataset.rota === rota));
}

async function rotear() {
  if (observador) observador.disconnect();
  const bruto = location.hash.replace(/^#/, "") || "/";
  const [caminho, query] = bruto.split("?");
  const params = new URLSearchParams(query || "");
  window.scrollTo(0, 0);
  if (caminho === "/" || caminho === "") { marcarMenu("feed"); return telaFeed(false); }
  if (caminho === "/seguindo") { marcarMenu("seguindo"); return telaFeed(true); }
  if (caminho === "/buscar") { marcarMenu("buscar"); return telaBuscar(); }
  if (caminho.startsWith("/loja/")) { marcarMenu(""); return telaLoja(caminho.slice(6)); }
  if (caminho === "/entrar") { marcarMenu("conta"); return telaEntrar(); }
  if (caminho === "/cadastro") { marcarMenu("conta"); return telaCadastro(); }
  if (caminho === "/conta") { marcarMenu("conta"); return telaConta(params); }
  if (caminho === "/enviar") { marcarMenu("enviar"); return telaEnviar(); }
  if (caminho === "/adm") { marcarMenu("conta"); return telaAdm(); }
  location.hash = "#/";
}

window.addEventListener("hashchange", rotear);
document.addEventListener("pointerdown", () => {
  if (!somLigado) return;
  document.querySelectorAll(".video-card video").forEach((v) => { if (!v.paused) v.muted = false; });
  document.querySelectorAll("[data-som]").forEach((b) => b.textContent = "🔊");
}, { once: false });
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); window.__instalarPWA = e;
  if (localStorage.getItem("vp-instalar-depois")) return;
  if (window.matchMedia("(display-mode: standalone)").matches) return;
  const pop = document.createElement("div");
  pop.id = "pop-instalar";
  pop.innerHTML = `<div class="pop-caixa">
    <img src="/icons/icon-192.png" alt="">
    <div><b>Instale o VitrinePlay</b><span>Abre como aplicativo, direto da tela inicial.</span></div>
    <button class="btn" id="pop-sim">Instalar</button>
    <button class="pop-nao" id="pop-nao" aria-label="Agora não">✕</button></div>`;
  document.body.appendChild(pop);
  document.getElementById("pop-sim").onclick = async () => {
    pop.remove();
    if (window.__instalarPWA) { window.__instalarPWA.prompt(); await window.__instalarPWA.userChoice; window.__instalarPWA = null; }
  };
  document.getElementById("pop-nao").onclick = () => {
    localStorage.setItem("vp-instalar-depois", "1"); pop.remove();
  };
});

(async () => {
  try { EU = (await api("/me")).perfil; } catch { EU = null; }
  rotear();
  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("/sw.js").catch(() => {});
})();
