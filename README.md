# VitrinePlay (nome provisório)

Sistema de vídeos de produtos: cada loja tem perfil com logomarca e nome,
posta vídeos dos produtos, e os clientes seguem a loja, curtem e chamam no
WhatsApp. Feed vertical estilo TikTok, aba "Seguindo", busca de lojas,
perfil público, conta da loja e painel ADM. PWA instalável no celular.

**Peças (tudo no plano grátis, sem cartão):**

| Peça | Onde mora | Para quê |
|---|---|---|
| Código | GitHub do Fernando | este repositório |
| Site no ar | Cloudflare Pages | páginas + API (`/api/*`, Pages Functions) |
| Banco de dados | Neon (projeto `vitrineplay`, São Paulo) | contas, perfis, seguidores, vídeos, curtidas |
| Vídeos e logomarcas | Cloudinary | arquivos + entrega por CDN + capa do vídeo |

> O Cloudflare R2 foi descartado porque exigiu cartão mesmo no plano
> US$ 0. O Cloudinary entra no lugar: plano grátis sem cartão, feito para
> vídeo/imagem. O navegador envia o arquivo **direto ao Cloudinary** com
> uma assinatura gerada pela API (o `api_secret` nunca sai do servidor);
> no Neon guardamos só a URL pública e o `public_id`. Excluir vídeo/logo
> apaga também no Cloudinary, via API assinada.

Login é próprio (e-mail + senha com PBKDF2, sessão JWT em cookie httpOnly).
Papéis: `usuario` (comprador), `loja` (posta vídeos) e `adm`.
Comprador pode ativar a loja depois, sem cadastrar de novo.

## Publicação — passo a passo

### 1. Banco (Neon)
1. Abrir o projeto **vitrineplay** no Neon → **SQL Editor**.
2. Colar o conteúdo inteiro de [`schema.sql`](schema.sql) e rodar (Run).
   Pode rodar de novo sem apagar dados.
3. Copiar a **connection string** (Dashboard → Connect). Ela é secreta:
   vai só na variável `DATABASE_URL` do Pages, nunca no código nem no chat.

### 2. Vídeos e logomarcas (Cloudinary)
1. Criar conta grátis em <https://cloudinary.com> — dá para entrar com
   **Google** ou **GitHub**, sem cartão.
2. No painel (Dashboard), na caixa **Product environment credentials**,
   ficam os três valores:
   - **Cloud name** → variável `CLOUDINARY_CLOUD_NAME`
   - **API Key** → variável `CLOUDINARY_API_KEY`
   - **API Secret** → variável `CLOUDINARY_API_SECRET`
     (clicar no olho para revelar; é segredo — colar só na tela do Pages,
     nunca mandar no chat nem colocar no código)

### 3. Site (Cloudflare Pages)
1. Subir este código para um repositório novo no GitHub do Fernando
   (sugestão: `vitrineplay`).
2. Cloudflare → **Workers & Pages** → **Create** → **Pages** →
   **Connect to Git** → escolher o repositório.
3. Build: framework **None**, build command **vazio**,
   output directory **`public`**. (O `wrangler.toml` já declara isso.)
4. No projeto criado → **Settings → Variables and secrets** → adicionar,
   em Production e Preview:
   - `DATABASE_URL` = connection string do Neon (passo 1.3)
   - `JWT_SECRET` = um texto longo e aleatório (40+ caracteres)
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
     (passo 2.2)
5. **Deployments → Retry/Redeploy** para as variáveis valerem.
   O link sai como `vitrineplay.pages.dev` (ou parecido).

### 4. Virar ADM
1. Fernando se cadastra no site (tipo **Loja**).
2. No SQL Editor do Neon, rodar (trocando pelo e-mail dele):
   ```sql
   update users set role = 'adm' where lower(email) = lower('EMAIL_DELE_AQUI');
   ```
3. Sair e entrar de novo no site: aparece o **Painel ADM** na conta.

## Desenvolvimento local

```sh
npm install
cp .env.example .dev.vars   # preencher com valores de teste (nunca commitar)
npm run dev                 # wrangler pages dev public
npm test                    # testes de auth/Cloudinary (node --test)
```

## Limites do grátis que moldaram o desenho

- **Cloudinary grátis: 25 créditos/mês**, sem cartão. Crédito mistura
  armazenamento, banda de entrega e transformações (1 crédito ≈ 1 GB
  guardado **ou** 1 GB entregue **ou** 1.000 transformações). Na prática:
  algumas centenas de vídeos curtos de produto e alguns milhares de
  visualizações por mês. Arquivo de vídeo até **100 MB** no plano grátis;
  o sistema limita a **2 minutos** por vídeo (ideal até 60 s) para o
  crédito render. Estourou o crédito, a entrega pausa até o mês virar
  (não gera cobrança surpresa no plano grátis).
- A **capa** de cada vídeo é gerada pelo Cloudinary (frame em 0,5 s) —
  conta como transformação, mas é uma por vídeo.
- **Neon grátis: 1 GB** de banco (texto/cadastro — sobra) e o banco
  "dorme" após inatividade; o primeiro acesso depois disso demora ~1 s.
- **Pages grátis:** páginas e banda ilimitadas; Functions contam no
  limite de Workers (100 mil requisições/dia no grátis). Como o upload
  vai direto ao Cloudinary, o Worker só assina — gasta quase nada.
- Vídeo toca no formato enviado (MP4/WebM/MOV), sem qualidade
  adaptativa por enquanto. Se um dia precisar, o próprio Cloudinary
  gera versões menores (custa créditos de transformação).
- Sem confirmação de e-mail nem "esqueci minha senha" nesta versão
  (dá para adicionar com Resend depois).
