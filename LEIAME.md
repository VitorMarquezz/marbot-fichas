# Forná

App da confeitaria, no Windows (**Electron.js**, versão portátil) e no navegador: clientes, encomendas, agenda, fichas de custo e financeiro. Para ligar o login, veja [Contas, clientes e encomendas](#contas-clientes-e-encomendas).

Ele também cadastra receitas na planilha de precificação **Claude Marbot** (Google Sheets), com leitura da receita sem IA. Três assistentes com IA são opcionais: a **Ajuda**, o rascunho de receita e a leitura da notinha do supermercado ([seção 4](#4-assistentes-com-ia)).

Na seção **Minhas receitas**, cada tipo de doce (uma aba da planilha) vira um botão no topo e as receitas aparecem numa lista. No computador, a receita escolhida fica aberta ao lado; no celular, ela abre na própria lista. A ficha mostra ingredientes, custo, venda e lucro de cada unidade e lucro total da receita. A lista já mostra o preço e o lucro de 1 unidade. Na planilha do Google, a ficha tem a linha **LUCRO POR UNIDADE**; se as receitas antigas ainda não a tiverem, o app oferece o botão **Colocar em todas as receitas**.

No menu, **Ingredientes** mostra preços e embalagens, e **Como calculo o preço** mostra os valores que entram no preço (aba PARÂMETROS da planilha).

Na seção **Nova receita**, o fluxo é o mesmo que usamos no chat:

1. Você cola a receita (ou anexa um arquivo `.docx`, `.txt`, PDF ou uma foto). O app separa os ingredientes do modo de preparo, e você confere e corrige os campos. O que ele não souber classificar, pergunta onde pôr. O modo de preparo é opcional.
2. O app procura cada ingrediente na aba **INGREDIENTES**, converte para gramas (ou unidades) e estima o rendimento.
3. As dúvidas aparecem como **opções clicáveis**, uma por vez, com a sugestão já marcada: tipo de doce (ou criar outro), rendimento, tamanho de cada unidade, ingredientes não cadastrados e quantidades ambíguas.
4. Você revisa a ficha, com a prévia dos preços calculada pela mesma conta da planilha.
5. O app grava a ficha no modelo da aba **BISCOITOS** (fórmulas, mesclas, menus suspensos e formatos). Depois lê de volta e confere se alguma célula deu erro ou ficou sem preço.

---

## 1. Abrir o app (versão portátil, sem instalar)

1. Descompacte **Forna-Portatil.zip** onde preferir (ex.: `Documentos`). Vai aparecer a pasta **Forna**.
2. Dentro dela, dê dois cliques em **Forna.exe**.
3. Se aparecer "O Windows protegeu o computador", clique em **Mais informações → Executar assim mesmo**. O aviso aparece porque o app não tem assinatura digital paga, e só acontece na primeira vez.

Dica: clique com o botão direito em **Forna.exe → Mostrar mais opções → Enviar para → Área de trabalho (criar atalho)** para abrir pela área de trabalho.

Não precisa instalar nada nem ter Node.js. Para remover, é só apagar a pasta.

Para experimentar antes de configurar: abra o app e clique em **Experimentar com dados de exemplo**. Nesse modo nada é gravado.

---

## 2. Planilha de receitas no Google

As receitas ficam numa planilha da **conta Google de cada pessoa**. O app só vê a planilha que ela escolher ou que ele criar. Funciona no site e no app do Windows.

### Para quem usa

1. Entre no Forná com **Continuar com Google**. A mesma autorização já vale para a planilha e para a agenda. A senha é digitada só na página do Google.
2. O app procura sozinho a planilha que você já usa nele, inclusive em outro aparelho. Se houver mais de uma, abre a última usada. Se não houver nenhuma, na tela **Minhas receitas**, escolha **Criar uma planilha nova** ou **Escolher uma que já tenho**. Se faltarem abas na planilha escolhida, o app pergunta antes de acrescentar.
3. A planilha criada pelo app começa com 5% de perda, 50% de margem e custo fixo de R$ 0,60 por unidade, que é só uma estimativa. Uma unidade média (brownie, fatia) conta como 3 pequenas, e uma grande (bolo inteiro), como 15; esses pesos também são estimativa. Ajuste em **Como calculo o preço**, no botão **Editar valores**. Se não souber quanto colocar, **Não sei calcular, me ajude** faz perguntas sobre a cozinha e separa a parte da confeitaria nas contas da casa. É uma estimativa, sem IA; os consumos usados estão em `src/lib/fixedQuiz.js`. **Quero detalhar meus gastos** deixa ajustar conta por conta.

A ligação continua entre um dia e outro, e em todos os aparelhos. O Google só aparece de novo se você retirar o acesso, ficar seis meses sem usar, escolher uma planilha que já tem ou pedir para ver seus compromissos, ou se o próprio Google exigir.

Para vender no iFood ou no 99Food, abra a receita e escolha o aplicativo em **Vender também nos aplicativos**. O app mostra o preço que deixa o mesmo lucro, em reais, da venda direta. A taxa vale para todas as receitas e fica nas linhas 62 a 64 da aba PARÂMETROS. As taxas sugeridas ficam em `src/lib/appPrices.js`, com a data da consulta. Mensalidade, frete e promoções não entram.

Para apagar um tipo de doce inteiro, escolha a aba em **Minhas receitas** e toque em **Excluir aba**, embaixo da lista. O app mostra quantas receitas saem junto e pede a confirmação. Se apagar sem querer, abra a planilha no Google e use **Arquivo → Histórico de versões**.

Para trocar de planilha ou desconectar, vá até o fim da tela **Minhas receitas**, em **Sua planilha**. Desconectar vale para todos os aparelhos e inclui a agenda. Quem usava a versão antiga conecta de novo uma vez.

### Encomendas no Google Agenda

Na tela **Agenda**, clique em **Conectar ao Google Agenda**. O app cria no seu Google um calendário chamado **Forná: encomendas** e coloca lá cada encomenda e cada orçamento, com o cliente, os produtos, a hora e o endereço da entrega. Alergias, observações, telefone e valores não vão.

- Com o Forná aberto, as mudanças vão sozinhas. Com o app fechado, nada é enviado.
- As encomendas vão só do Forná para o Google. Se você mudar uma encomenda no Google, ela não muda no app.
- Para ver também os seus compromissos no Forná, marque **Mostrar aqui os compromissos do meu Google Agenda**. É só leitura, da sua agenda principal, e nada fica guardado. O Google pede mais uma permissão, uma vez.
- Vão as encomendas e os orçamentos dos últimos 30 dias em diante. O orçamento aparece com "Orçamento" no título, até o cliente aprovar. O que for apagado ou cancelado no Forná sai do Google na próxima atualização.
- Com o Google Agenda ligado, o orçamento e a encomenda têm o campo **Lembrar pelo Google Agenda**. Sem horário marcado, o lembrete chega às 9h. Para o aviso tocar, as notificações do Google Agenda precisam estar ligadas no celular. Precisa do arquivo `010_lembrete.sql` no banco.
- **Desligar** para o envio e deixa o que já está lá. Para tirar tudo, apague o calendário no Google Agenda.
- Desconectar a planilha retira a autorização do Forná no Google, e isso inclui a da agenda. Para voltar, clique em **Atualizar** na Agenda ou em **Conectar com o Google** na Planilha.

### Para quem cuida do app (uma vez só)

1. Acesse **https://console.cloud.google.com**. No topo, clique no seletor de projeto → **Novo projeto** → nome "Forná" → **Criar**. Confira que esse projeto está selecionado.
2. Menu ☰ → **APIs e serviços → Biblioteca** → ative **Google Sheets API**, **Google Picker API** (é a tela de escolher a planilha), **Google Drive API** (é como o app acha a planilha que ele já criou) e **Google Calendar API** (a agenda).
3. Menu ☰ → **Google Auth Platform** → **Começar**: nome do app `Forná`, seu e-mail de suporte, público **Externo**, seu e-mail de contato → **Criar**.
4. Em **Acesso a dados**, deixe só `.../auth/drive.file` (a planilha), `.../auth/calendar.app.created` (só os calendários criados pelo app), `.../auth/calendar.events.owned.readonly` (ver os compromissos, só para quem pedir) e `openid` e `email` (o login). Se houver outros (`spreadsheets`, `drive.appdata`), remova.
5. Em **Público-alvo**, clique em **Publicar app**. Em "Teste", só entram até 100 pessoas cadastradas à mão, e o Google desliga cada uma depois de 7 dias.
6. Em **Clientes → Criar cliente**, crie dois, no mesmo projeto:
   - **App para computador**, para o Windows.
   - **Aplicativo da Web**, para o site. Em **URIs de redirecionamento autorizados**, coloque o endereço do site seguido de `/google`, por exemplo `https://seusite.pages.dev/google`.

As chaves secretas dos dois clientes ficam só no Supabase, nunca no app nem no site.

### Os três links em "Domínio do app" (Google Cloud → Marca)

As páginas saem da pasta `site/` e são publicadas junto com o site:

| Campo | Endereço |
| --- | --- |
| Página inicial | `https://seusite.pages.dev/inicio` |
| Política de Privacidade | `https://seusite.pages.dev/politica` |
| Termos de Serviço | `https://seusite.pages.dev/termos` |

Em **Domínios autorizados**, coloque só o domínio, sem `https://`. Para verificar a marca, confirme o domínio no Google Search Console com a mesma conta do Google Cloud. A página inicial não pode ser a tela de login, por isso o link termina em `/inicio`.

A apresentação do Forná fica em `site/landing/` e aparece em dois lugares: na `/inicio` e na entrada do site, para quem não tem conta aberta. O login abre em `#entrar`, e criar conta passa por `#planos`. Quem já entrou vai direto para o app. No app instalado e no Windows, a entrada é só o login. As imagens ficam em `public/landing/`.

### Ligar a entrada com o Google (uma vez só)

Uma função no Supabase, a `google-conta`, abre a conta da pessoa e guarda o acesso ao Google, cifrado. O site e o app recebem só um acesso de cerca de uma hora. **Siga a ordem: o site novo vem por último.**

1. **Banco:** no **SQL Editor** do Supabase, rode `supabase/migrations/009_google.sql`.
2. **Chave que cifra o acesso:** no PowerShell do Windows, rode a linha abaixo. Ela mostra um texto que termina em `=`. Cole esse texto só no passo 3, sem mandar a ninguém. Se a chave mudar depois, todos precisam conectar o Google de novo.

   ```powershell
   $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
   ```
3. **Supabase → Edge Functions → Secrets:** crie, ou confira se já existem:
   - `GOOGLE_WEB_CLIENT_ID` e `GOOGLE_WEB_CLIENT_SECRET`: do cliente **Aplicativo da Web**.
   - `GOOGLE_DESKTOP_CLIENT_ID` e `GOOGLE_DESKTOP_CLIENT_SECRET`: do cliente **App para computador**.
   - `GOOGLE_TOKEN_KEY`: a chave do passo 2.
   - `SITE_ORIGIN`: o endereço do site, sem barra no fim, por exemplo `https://seusite.pages.dev`.
4. **Supabase → Edge Functions → Deploy a new function → Via Editor:** dê o nome exato `google-conta`, apague o exemplo, cole todo o arquivo `supabase/functions/google-conta/index.ts` e clique em **Deploy function**. Nas configurações da função, desligue **Verify JWT with legacy secret**: quem está entrando ainda não tem conta aberta. A própria função confere cada pedido.
5. **Supabase → Authentication → Sign In / Providers → Google:** ligue. Em **Client IDs**, coloque o ID do **Aplicativo da Web**, uma vírgula e o ID do **App para computador**. A chave secreta é a do **Aplicativo da Web**.
6. **No mesmo lugar, confira:** novos cadastros permitidos (é o que cria a conta no primeiro acesso) e **Confirm email** ligado. Sem essa confirmação, alguém poderia criar uma conta com o e-mail de outra pessoa antes dela.
7. **No Cloudflare** (e no `.env.local`, para testar no computador): preencha `VITE_WEB_GOOGLE_CLIENT_ID` com o ID do **Aplicativo da Web**. Para o Windows, deixe `GOOGLE_CLIENT_ID` no `.env.local` com o ID do **App para computador** e apague a linha `GOOGLE_CLIENT_SECRET`, que não é mais usada.
8. Publique o site e gere o app do Windows de novo. Quando os dois estiverem em uso, apague a função antiga `google-login`.

Para testar no seu computador, acrescente `http://localhost:5173/google.html` nos endereços do cliente da Web e `,http://localhost:5173` no `SITE_ORIGIN`.

**Verificação do Google:** em 22/12/2026, a tela **Acesso a dados** do projeto mostrava `drive.file` e `calendar.app.created` em "não confidenciais", então a entrada não depende da verificação de escopos confidenciais. Só o `calendar.events.owned.readonly` (ver os compromissos) está em "confidenciais" e exige aprovação. Até lá, quem marcar essa opção pode ver o aviso de app não verificado.

---

## 3. Leitura das receitas

**A receita que você cola, ou anexa em Word (`.docx`), texto (`.txt`) ou PDF com texto, é lida no próprio aparelho, sem IA.** Foto de receita, e PDF que é só imagem, são copiados por IA (até duas páginas), com aviso antes do primeiro uso; gasta o mesmo limite do rascunho de receita, e é preciso publicar de novo a função `assistente`. Excel e o Word antigo (`.doc`) não são lidos: copie a receita e cole.

Os ingredientes são cadastrados e editados à mão, na lista da aba Ingredientes.

**Preço antigo:** o app guarda, numa anotação da célula do preço na planilha, o dia em que você conferiu aquele preço. Depois de 60 dias, a tela Ingredientes e as receitas que usam aquele ingrediente avisam. Se o preço continua o mesmo, clique em **Ainda vale**.

---

## Acompanhar o lucro e gerar PDF

- **Lista de compras automática:** além do que as encomendas pedem, entra o que está acabando no estoque: abaixo do mínimo escolhido ou, sem mínimo, com menos de um quarto de um pacote.
- **Notinha em Ingredientes:** o mesmo "Ler notinha" de Compras e estoque; o que é guardado entra no estoque.
- **Receitas e preços:** em **Ingredientes**, escolha se as receitas **atualizam sozinhas** ou **esperam o clique** (botão **Atualizar receita**). Custo digitado à mão na planilha aparece na receita com o mesmo botão, e no modo automático volta a ser fórmula quando aquele preço muda. Trocar o nome de um item pelo app troca também nas receitas. A escolha fica na linha 66 da aba PARÂMETROS.
- **Preço pela notinha:** o app lê o valor pago e o mercado e guarda o valor da última notinha na anotação da célula. O preço da lista **não muda sozinho**: a tela Ingredientes mostra a diferença, e o botão **Atualizar preço** (ou **Atualizar todos**) troca. Mudança grande demais fica fora do "Atualizar todos".
- **Nome no estoque:** trocar o nome de um ingrediente ou embalagem troca também o do estoque.
- **Custo fixo e hora de trabalho:** há um custo fixo para unidade pequena e outro para unidade grande (tortas, bolos, pudins). Em **Como calculo o preço**, **Calcular com a minha hora de trabalho** usa quanto você quer ganhar, as contas, os dias e horas trabalhados e quanto rende cada fornada. Sem valor no custo da unidade grande, ela vale 15 pequenas.
- **Primeiros passos:** no Início, um guia leva a criar a planilha, cadastrar ingredientes, fazer a primeira receita e contar o estoque.
- **Histórico de preço:** fica na anotação da célula do preço, com as últimas 12 compras. Aparece em "Ingredientes" e na receita.
- **Preço que você cobra:** fica na anotação do nome da receita. Sobrando 10 pontos a menos que a margem, o app avisa na receita e no sino.
- **Nota de 0 a 100 e "Comparar receitas":** 70 pontos pela margem e 30 pelo peso dos ingredientes no preço. É uma régua do app, não uma regra do mercado.
- **PDF:** ficha técnica (com ou sem preços) e cardápio, feitos no próprio aparelho.

## 4. Assistentes com IA

### Para quem usa

- **Ajuda**, no botão **Ajuda** do topo, ao lado do sino: um chat que explica como usar o app, um passo por vez. No computador, é uma janela no canto de baixo, à direita, que dá para minimizar sem perder a conversa. No celular, ocupa a parte de baixo. Ele só explica; não vê nem muda os seus dados. Os assuntos (Encomendas, Receitas e preço, Dinheiro, Cardápio, Conta e equipe) têm respostas prontas, que funcionam sem conta, sem internet e sem gastar as perguntas do dia. Quando a resposta cita uma tela, um botão abre essa tela.
- **Me ajude a criar a receita**, em **Nova receita**: responda até três perguntas e receba um rascunho. Confira, corrija ou peça uma mudança, e toque em **Usar este rascunho**. A receita só é guardada no fim do caminho normal, quando você confirma.
- **O que é enviado para a IA (Cloudflare):** o que você escrever ali e, na Ajuda, o nome da tela aberta e o aviso de erro das telas de receitas. Clientes, encomendas, dinheiro, receitas guardadas, e-mail e nome da confeitaria não vão. Não escreva dados de clientes na pergunta.
- **Limite do dia, por conta:** 5 rascunhos de receita (pedir uma mudança também conta) e 11 perguntas na Ajuda. Um não gasta o outro. Foi calculado para 10 contas usarem tudo no mesmo dia sem passar da cota grátis. Somando todas as contas, são 50 rascunhos e 110 perguntas. Quando acaba, o app avisa. Volta às 21h, no horário de Brasília.
- Nada da conversa fica guardado. Para usar a IA, é preciso ter conta e internet.

### Para quem cuida do app (uma vez só)

Nada disso cobra, **desde que a conta do Cloudflare esteja no plano grátis (Workers Free)**. No plano pago (Workers Paid), o que passar da cota grátis é cobrado. **Siga a ordem: o site novo vem por último.**

1. **Banco:** no **SQL Editor** do Supabase, rode `supabase/migrations/013_assistente.sql` e depois `014_limite_receitas.sql`, da mesma pasta. Elas guardam só quantos pedidos cada conta fez no dia. **Rode a 014 e a `028_aviso_e_notinha.sql` antes de publicar a função**, ou os assistentes param de responder. A `015_correcoes.sql` faz o pedido voltar para a conta do dia quando o serviço falha, e acerta o saldo ao desfazer extratos fora de ordem.
2. **Cloudflare:** em **https://dash.cloudflare.com**, confira que a conta está no plano **Free**, sem Workers Paid. Abra **Workers AI → Use REST API**. Copie o **Account ID** e clique em **Create a Workers AI API Token**. A chave precisa só das permissões de Workers AI (Read e Edit). Não ligue o AI Gateway: ele pode registrar as conversas.
3. **Supabase → Edge Functions → Secrets:** crie `CLOUDFLARE_ACCOUNT_ID` (o Account ID) e `CLOUDFLARE_AI_TOKEN` (a chave). Não mande a chave a ninguém. O `SITE_ORIGIN` é o mesmo da `google-conta`.
4. **Supabase → Edge Functions → Deploy a new function → Via Editor:** dê o nome exato `assistente`, apague o exemplo, cole todo o arquivo `supabase/functions/assistente/index.ts` e clique em **Deploy function**. Nas configurações da função, desligue **Verify JWT with legacy secret**, como na `google-conta`: a própria função confere a conta de quem pede.
5. Publique o site e, depois, gere de novo o app do Windows. Antes dos passos acima, os dois assistentes não respondem e só mostram um aviso; o resto do app funciona.

Teste com a sua conta: faça uma pergunta na Ajuda e peça um rascunho de receita. Se aparecer "A IA ainda não está ligada", veja os **Logs** da função: eles mostram só o número do erro do Cloudflare, nunca o que foi escrito.

**Vai ter mais de 10 contas?** Os limites estão em `DAILY`, no começo de `supabase/functions/assistente/index.ts`. Com mais gente, baixe o limite de cada um; o `npm test` refaz a conta da cota grátis.

**Mudou uma tela do app?** O que a Ajuda sabe está no texto `GUIDE`, no começo de `supabase/functions/assistente/index.ts`. Atualize e publique a função de novo. O `npm test` avisa se um botão citado ali deixou de existir.

### Minha semana (plano Pro)

**O que fazer hoje** monta o dia com as encomendas dos próximos 10 dias: horários, folga para imprevistos, entregas, o que falta no estoque, pedidos sem resposta e contas. As contas são do app (`src/lib/today.js`). Com o ok da pessoa, a IA lê esse resumo uma vez por dia, quando a tela é aberta, e sugere a ordem, dicas e o tempo dos doces. Usa a função `assistente` e a cota da Ajuda, sem migração nova. Depois de mudar a função, cole-a de novo no Supabase.

A tela **Minha semana** mostra 3 carrosséis, 1 Reels e um story por dia, marca o que foi feito, monta as imagens do carrossel, tem os roteiros (Churri), as respostas prontas (Bala, sem IA) e a pesquisa semanal (Radar). Precisa da migração `031_minha_semana.sql` e da função `agentes` publicada.

- **Pasta no Drive:** criada quando a pessoa entra com o Google. A limpeza de 30 dias roda quando o app é aberto.
- **Lembretes no Windows:** com avisos ligados, fechar a janela deixa o app perto do relógio.
- **Lembretes no celular:** gere um par de chaves VAPID (`npx web-push generate-vapid-keys`), ponha a pública em `VITE_VAPID_PUBLIC_KEY` no site, publique a função `lembretes` sem "Verify JWT" com os segredos `CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT`, e agende no Supabase (Integrations → Cron) um POST para ela a cada 5 minutos com o cabeçalho `Authorization: Bearer <CRON_SECRET>`.
- **Ainda não faz:** publicar sozinho, ler o Instagram e receber mensagens do Direct ou do WhatsApp. Isso depende da Meta.

### Criar posts (plano Pro)

A tela **Minha semana** só aparece no menu da confeitaria que está no plano Pro. Ela sugere um assunto, o **Cupi** (IA de texto) dá duas ideias e escreve a escolhida, e a **Lumi** (IA de foto) muda a luz e o fundo de uma foto. São 60 criações de texto e 60 fotos por mês, por confeitaria (`LIMITS` e `PHOTO_LIMITS`, no começo de `supabase/functions/agentes/index.ts`, e os mesmos números em `src/lib/posts.js`).

Para ligar, uma vez só:

1. **Banco:** rode `supabase/migrations/030_agentes_ia.sql`.
2. **Chaves:** crie a chave da Claude em [platform.claude.com](https://platform.claude.com), num workspace só do Forná com limite de gasto, e a do Gemini no [Google AI Studio](https://aistudio.google.com), num projeto com cobrança ligada e limite de gasto. O plano gratuito da API do Google não edita imagens.
3. **Supabase → Edge Functions → Secrets:** `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` e, se quiser outro valor, `AGENTES_TETO_USD` (gasto máximo por dia de todas as contas juntas, em dólares; sem ele, 3). Não mande as chaves a ninguém. Sem a do Gemini, só as fotos ficam desligadas.
4. **Deploy a new function → Via Editor:** nome exato `agentes`, com todo o arquivo `supabase/functions/agentes/index.ts`, e **Verify JWT with legacy secret** desligado. Publique de novo também a `assistente`, que explica a tela nova.
5. **Colocar uma confeitaria no Pro**, enquanto não há cobrança automática. No SQL Editor, trocando o e-mail:

```sql
insert into plano_confeitaria (org_id, plano)
select m.org_id, 'pro' from members m join auth.users u on u.id = m.user_id where u.email = 'EMAIL@AQUI' and m.role = 'dono'
on conflict (org_id) do update set plano = 'pro', periodo_inicio = null, periodo_fim = null;
```

Para tirar, troque `'pro'` por `'free'` nos dois lugares. O gasto de cada mês, em dólares: `select date_trunc('month', created_at) as mes, cota, count(*), sum(custo_micros) / 1e6 as dolares from uso_cotas group by 1, 2 order by 1 desc;`

---

## Como a ficha é gravada

- **Aba existente:** a ficha entra 2 linhas abaixo da última linha usada em B:I. Nenhuma outra receita é alterada.
- **Nova aba:** o app duplica a BISCOITOS e apaga tudo da linha 4 para baixo (valores, mesclas e menus suspensos). Depois troca o título de B1 para `MARBOT ATELIÊ  ·  NOME DA ABA` e monta a ficha a partir da linha 4.
- **Ingrediente novo:** entra no fim da tabela B:E da aba INGREDIENTES antes de a ficha ser gravada, para o PROCV já puxar o preço.
- **Embalagem:** as 3 linhas ficam em branco, com menu suspenso, para você escolher na planilha.
- **Modo de preparo:** quando houver, fica numa anotação na célula do nome da receita (passe o mouse nela para ler). Não ocupa linhas nem muda as contas. No app, aparece na ficha aberta e em **Editar receita**.
- **Cores:** nenhuma cor é pintada. A formatação condicional da aba cuida disso.
- **Fórmulas:** o app usa a sintaxe em português (`;` e `0,5`). Se a planilha recusar, ele regrava com a sintaxe internacional e passa a usar essa.

## Segurança

- As receitas coladas ou anexadas em arquivo de texto são lidas no aparelho; foto de receita vai para a IA. Só o que a pessoa escrever nos assistentes com IA vai para a Cloudflare, e a chave da Cloudflare fica só nos segredos do Supabase. No plano Pro, o que a tela Criar posts envia vai para a Anthropic (texto) e o Google (foto), do mesmo jeito.
- O acesso permanente ao Google fica cifrado no servidor e nunca chega ao site nem ao app. O aparelho recebe um acesso de cerca de uma hora, guardado só na memória. O app só vê a planilha escolhida ou criada por ele e o calendário que ele criou.
- Suas configurações ficam em `%APPDATA%\Marbot Fichas`, fora da pasta do app. Por isso, ao trocar a pasta por uma versão nova, nada se perde. Para zerar tudo, apague essa pasta.

---

## Para quem for mexer no código

O app precisa de Node.js 22 ou mais novo.

```bash
npm install
npm run dev        # versão de navegador em http://localhost:5173 (usa ID do cliente "Aplicativo da Web")
npm start          # abre o app Electron
npm test           # confere receitas, preços, gravação, financeiro, encomendas e a separação entre contas
npm run build:web  # gera o site em dist-web
npm run portable   # gera release/Forna-Portatil.zip (Windows x64)
```

Para lançar uma versão nova, mude `version` no `package.json`, rode `npm run portable` e troque a pasta antiga pela nova. Configurações e login são mantidos.

```
electron/      app de desktop (janela, login Google pelo navegador, chamadas às APIs)
build/         ícone do app
supabase/      tabelas e regras de acesso do banco das contas
src/           interface em React (etapas, perguntas, revisão, gravação)
src/lib/       leitura de receitas, planilha, modelo da ficha, prévia de custos, modo demonstração
```

## Contas, clientes e encomendas

O login, os clientes, as encomendas e a agenda ficam num banco de dados online, o **Supabase** (plano grátis). Cada conta só enxerga os próprios dados. A mesma conta entra pelo site, no computador ou no celular, e pelo app do Windows.

### 1. Criar o banco

1. Crie uma conta em **https://supabase.com** e clique em **New project**. Escolha a região **São Paulo** e guarde a senha do banco.
2. No menu, abra **SQL Editor**, e rode os arquivos da pasta `supabase/migrations` em ordem: para cada um, crie uma consulta nova, cole todo o conteúdo e clique em **Run**. Podem ser rodados de novo sem perder dados. Quando o app ganhar um arquivo novo nessa pasta, rode só ele.
3. Em **Settings → API Keys**, copie a chave **publicável** (`sb_publishable_…`). O endereço do projeto (`https://….supabase.co`) aparece no botão **Connect**.
   **Nunca use a chave secreta** (`sb_secret_…`): ela dá acesso a todas as contas. O app se recusa a ser gerado com ela.

### 2. Publicar o site (Cloudflare Pages)

O site está em **https://fornada-confeitaria.pages.dev**. O Cloudflare monta e publica sozinho a cada envio para a branch `main` do GitHub.

1. Em **https://dash.cloudflare.com**, abra **Workers & Pages**, crie um projeto **Pages** ligado ao repositório do GitHub. Comando: `npm run build:web`. Pasta de saída: `dist-web`.
2. Em **Settings → Variables and Secrets** do projeto, na produção, preencha `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY` (a chave **publicável**) e `VITE_WEB_GOOGLE_CLIENT_ID`. Sem elas, o site só abre a demonstração. Elas valem a partir da próxima publicação: em **Deployments**, use **Retry deployment**.
3. No Supabase, em **Authentication → URL Configuration**, coloque `https://fornada-confeitaria.pages.dev` em **Site URL** e `https://fornada-confeitaria.pages.dev/` (com a barra no fim) em **Redirect URLs**. É para lá que os links dos e-mails levam.

No celular, abra o site e use **Adicionar à tela de início**: ele passa a abrir como um aplicativo.

### 3. As contas

- **Conta nova:** nasce no primeiro **Continuar com Google**. Não há cadastro com senha.
- **Quem já tinha conta com e-mail e senha:** entra com o Google que usa o mesmo e-mail e cai na mesma conta, desde que o e-mail esteja confirmado no Supabase. Os dados não mudam.
- **O e-mail da conta não é do Google?** Enquanto a conta ainda está aberta num aparelho, o Forná pergunta e liga a ela o Google que a pessoa escolher. Se ela já saiu, há dois jeitos: criar uma conta Google com esse mesmo e-mail (o Google aceita e-mails de outros provedores), ou o dono mandar um link de recuperação em **Authentication → Users**. O link abre a conta, e o Forná pede para ligar o Google.
- **Não desligue Email** em **Authentication → Sign In / Providers**. O link de recuperação e o painel administrativo dependem dele. Enquanto ele estiver ligado, as senhas antigas ainda valem no servidor, mesmo sem a tela de senha no app. O que fazer com isso está em aberto em `PENDENCIAS.md`.
- **Perdeu o acesso?** A recuperação é a da própria conta Google.
- **Só você vai usar?** Entre primeiro e depois desligue os novos cadastros.

### 4. Ligar o login no app do Windows

No `.env.local`, preencha `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY` e `VITE_APP_URL` (o endereço do site). Depois gere o app com `npm run portable`.

### Bom saber

- **Nome da confeitaria:** a tela **Início** cumprimenta pelo nome. O app pergunta uma vez e dá para pular. Para dizer ou trocar depois, use **Dizer o nome da confeitaria** ou **Mudar nome**, embaixo da saudação. O nome do cardápio é mudado na tela **Cardápio**.
- **Perguntas de boas-vindas:** na primeira vez, o app faz três perguntas (onde trabalha, como vende, o que está mais difícil) e usa as respostas só para escolher os **Atalhos para você**, na tela Início. Nada fica escondido. Dá para pular, e para trocar depois use **Suas respostas**, em **Sua conta**, no fim do menu.
- **Sua evolução**, na tela Início, compara os últimos 30 dias com os 30 anteriores: as vendas e os clientes que voltaram. As vendas contam pela data de entrega ou retirada, até hoje. A comparação só aparece quando há encomendas anotadas por tempo suficiente.
- No plano grátis, o Supabase **pausa o projeto depois de 1 semana sem uso**. Os dados continuam lá: basta reativar no painel.
- Se a internet cair com o app aberto, dá para consultar a última cópia guardada no aparelho e anotar **orçamentos novos**, que vão para a conta quando a conexão volta. O resto fica bloqueado. No site, isso vale depois da primeira abertura com internet.
- **Avisos:** o sino no topo junta pedidos novos, encomendas atrasadas, contas a pagar, entregas de hoje e amanhã e orçamentos sem resposta. Em **Escolher quais aparecem**, desligue o que não quiser. Os avisos aparecem com o app aberto; não chegam como notificação do celular.
- **Instalar o app**, no menu, mostra como colocar o Forná na tela inicial do celular ou do computador.
- **Equipe**, no menu: quem é dono convida pelo e-mail do Google e escolhe o acesso (Gerente, Financeiro ou Produção). **Convidar pelo WhatsApp** e **Convidar pelo e-mail** guardam o convite e abrem a mensagem escrita: confira e envie. O convite vale 30 dias. Quem é da Produção vê o que preparar, os clientes e o estoque, sem preços nem dinheiro. Uma conta que já tem dados de outra confeitaria não entra na equipe, para nada se misturar. Precisa da migração `021_equipe.sql`.
- **Sair** pelo site apaga os dados guardados naquele navegador. No app do Windows, eles são apagados quando outra conta entra.
- **O Dinheiro funciona sem Google:** veja a seção abaixo. A conta Google só é usada em **Minhas receitas**, na **Nova receita** e, se você quiser, na **Agenda**.
- **WhatsApp:** nas encomendas, **Enviar confirmação** e **Avisar que está pronta** abrem a conversa com a mensagem escrita. Nada é enviado sozinho: confira e envie. Alergias, observações e endereço não vão na mensagem.
- **O que preparar**, na Agenda, soma os produtos das encomendas confirmadas do dia ou da semana.
- **Tudo começa em Novo orçamento.** No formulário, o app pergunta se o cliente já aprovou. **Ainda não:** fica em Orçamentos e não conta como venda. **Sim, aprovou:** vira encomenda na hora e dá para anotar o sinal. Se a resposta vier depois, use **Cliente aprovou** ou **Cliente não quis** no cartão do orçamento.
- **Cancelar encomenda:** se o cliente já pagou alguma coisa, o app pergunta se você vai devolver. Se sim, a devolução aparece como saída no Dinheiro, no dia escolhido; se não, o valor continua como entrada. O app só anota, não faz o pagamento. As canceladas ficam em **Ver canceladas**, no fim da tela, onde dá para desfazer. Excluir é diferente: tira a encomenda das telas e o dinheiro dela do Dinheiro.
- **Meus dados**, no menu: recupera clientes e encomendas excluídos, baixa uma cópia (tabelas para o Excel ou tudo num arquivo só) e mostra as últimas mudanças. Precisa da migração `016_proteger_dados.sql`; **rode-a antes de publicar esta versão**. Sem ela, excluir continua apagando de verdade. **Apagar de vez** tira também do histórico, para quando um cliente pedir para sair do cadastro.
- **Uso do app (para quem cuida):** o banco soma, por dia, quantos aparelhos abriram cada tela e quantos avisos de erro apareceram, sem dizer de quem. Para ver, rode no SQL Editor: `select * from public.app_usage order by day desc, n desc;`. Para desligar, troque `ON` por `false` em `src/lib/usage.js`.
- **Pedir de novo**, numa encomenda entregue ou cancelada, copia os produtos para um orçamento novo, sem a data, o sinal e o pagamento.
- Na ficha da receita, **½, 1x, 2x e 3x** mostram as medidas para fazer mais ou menos. A planilha não muda.
- O limite da agenda é opcional e começa desligado. Ligado, ele só avisa: a encomenda pode ser salva do mesmo jeito.

### Seus produtos campeões

O **Início** mostra o produto mais vendido, o que traz mais dinheiro e o que deixa mais lucro. Embaixo, uma torta com uma fatia por tipo de doce: quanto maior a fatia, mais dinheiro trouxe. Toque numa fatia para abrir: "Bolos" vira a torta dos bolos mais vendidos, e tocar num bolo mostra quem mais comprou. A setinha no alto, à esquerda, volta. O tipo é a **Categoria** do produto no Cardápio; sem ela, vale a aba da receita usada ou o começo do nome. O lucro aparece quando o produto tem custo calculado: na encomenda, escolha a **Receita usada** e quanto dela vai em cada 1. Ele usa o custo de hoje da receita. Produto sem receita ligada aparece sem o lucro, porque o app não chuta custo.

## Cardápio

A cliente abre o link, vê fotos e preços e toca em **Fazer encomenda**. Esse botão abre a conversa no WhatsApp ou, se você ligar **Receber pedidos pelo link**, um formulário em três passos.

**Pedidos pelo link:** chegam no alto da tela **Encomendas** e no sino. Nada vira encomenda sozinho. Quando os preços e a taxa já estão certos e a cliente viu os preços, **Aceitar e avisar no WhatsApp** confirma a encomenda e abre a conversa com o aviso escrito. **Fazer o orçamento** abre o formulário já preenchido, com o preço que está no cardápio; **Não vou atender** mostra o recado para você conferir, recusa e abre o WhatsApp com ele escrito. Aceito ou recusado, o pedido fica em **Falta avisar a cliente** até você tocar em **Já avisei**. A cliente também recebe um link do pedido, onde vê a resposta sozinha. Você escolhe a antecedência mínima em **Dados da confeitaria**. Há um limite de 5 pedidos por WhatsApp e 60 por confeitaria em 24 horas, contra pedido falso. O pedido respondido é apagado 60 dias depois. Precisa das migrações `022_pedidos_e_canais.sql` e `023_resposta_do_pedido.sql`.

**Prazo de cada produto** (em **Cardápio**, no lápis do produto): mesmo dia, dias de antecedência ou o prazo geral. Vale o maior prazo do pedido. Precisa da migração `027_prazo_por_produto.sql`.

**Limite contra pedido falso:** em 24 horas, cada confeitaria recebe até 5 pedidos do mesmo telefone e 10 do mesmo endereço de internet. Com 60 pedidos sem resposta, cada endereço ainda manda 2, até o máximo de 300. Responder aos pedidos libera a fila. Precisa da migração `032_limite_de_pedidos.sql`.

**Taxa de entrega** (em **Cardápio**, **Mudar a taxa**): a combinar, fixa ou por bairro. Precisa da migração `025_taxa_de_entrega.sql`.

**Pagamento pelo link** (em **Cardápio**, **Conectar Mercado Pago**): Pix ou cartão, direto na conta da confeitaria. Com ele ligado, **Aceitar e avisar no WhatsApp** já manda o link para pagar; pagou, a encomenda se confirma e o valor entra em **Dinheiro**. Precisa da migração `026_pagamento.sql` e da função `pagamento` (`supabase/functions/pagamento/index.ts`), publicada com **Verify JWT with legacy secret** desligado. Uma vez só, quem cuida do app cria uma aplicação no [Mercado Pago Developers](https://www.mercadopago.com.br/developers/panel/app), de Checkout Pro com a API de Orders, com o endereço de volta `https://SEU-PROJETO.supabase.co/functions/v1/pagamento`, o PKCE ligado e, em Webhooks, o mesmo endereço com `?aviso=1` no fim e o evento **Order**, e guarda em Edge Functions → Secrets: `MP_CLIENT_ID`, `MP_CLIENT_SECRET` e `MP_TOKEN_KEY` (32 bytes sorteados, em base64). A função confere cada pagamento no Mercado Pago antes de confirmar.

1. No menu, abra **Cardápio** e clique em **Montar meu cardápio**. Escreva o nome da confeitaria e o WhatsApp.
2. Em **Novo produto**, coloque foto, nome e preço. Sem preço, aparece "Preço a combinar". Em **Categoria**, escreva o nome que quiser (Bolos, Cookies…); depois é só escolher da lista.
3. Clique em **Colocar no ar** e depois em **Copiar link**. O link é sempre o mesmo, e o que você mudar aparece nele.

- O cardápio fica separado por categoria. As setas ao lado do nome mudam a ordem das categorias; as do produto, a ordem dentro dela. Produto sem categoria aparece no fim, em "Outros".
- **Está na promoção:** marque e escreva o preço novo. O preço normal aparece riscado. Para acabar com a promoção, desmarque.
- **Fotos:** cada produto pode ter até 5. A principal aparece na lista; as outras, quando a cliente abre o produto.
- **Tem mais de um tamanho:** marque e escreva cada tamanho com o seu preço. Na lista aparece "A partir de" com o menor. Na encomenda, cada tamanho já vem com o preço certo.
- **Esconder** tira um produto do link sem apagar. **Tirar do ar** fecha o cardápio inteiro.
- **Aparência:** coloque sua logo e uma foto de capa e escolha as cores, o topo, as letras e o jeito de mostrar os produtos. A prévia muda na hora, e o link só muda quando você salvar. A foto de capa pode ficar atrás do nome ou acima dele. Em **Escolher no Google Fonts**, há mais de 1.600 letras para os títulos e os textos; precisa da migração `019_letras_do_cardapio.sql`. Em **Usar as cores da minha marca**, escreva os códigos das suas cores (como #C2257A); eles ficam guardados.
- **Dados da confeitaria:** nome, WhatsApp, recado, prazo de encomenda, retirada e entrega, horário e Instagram. É ali também que você esconde todos os preços.
- No link, a cliente toca no produto para ver a foto grande, a descrição inteira e perguntar por ele no WhatsApp.
- Quem tem o link vê a logo, os dados da confeitaria e os produtos à mostra. Clientes, encomendas e dinheiro nunca aparecem.
- As fotos são diminuídas no aparelho antes de enviar. Não use foto com o rosto ou os dados de outra pessoa sem ela deixar.
- Precisa dos arquivos `007_cardapio.sql`, `011_cardapio_categoria_promocao.sql`, `012_cardapio_aparencia.sql` e, para mais fotos e tamanhos, `017_fotos_e_tamanhos.sql` no banco, nessa ordem. Se o Supabase pausar por falta de uso, o link para de abrir até você reativar.

## Compras e estoque

A lista sai das encomendas **confirmadas** do período, das receitas da sua planilha e da ligação entre as duas. Por isso, em cada produto da encomenda, escolha a **Receita usada** e diga quanto dela **Cada 1 usa**.

- **Falta conferir:** produto sem receita, receita sem rendimento ou ingrediente sem quantidade não entram na conta, e o app diz qual é e por quê. Ele nunca inventa uma quantidade.
- **Ver a conta:** mostra de qual encomenda veio cada parte da soma.
- Escreva o que já tem, mude quantos pacotes comprar, tire itens e use **Acrescentar item**. Depois, **Copiar lista** ou **Enviar no WhatsApp**. A lista enviada não leva nome de cliente nem preço.
- Se a planilha não diz o tamanho do pacote, a lista mostra a quantidade. A conta não inclui perdas.

**Estoque:** comece com três a cinco ingredientes, em **Acompanhar um item**.

- **Tem agora** só muda com o que você anota (**Comprei**, **Perdi**, **Contei agora**) ou com encomenda que fica pronta. O que as encomendas ainda vão usar aparece separado.
- Quando a encomenda fica **pronta**, os ingredientes acompanhados saem do estoque sozinhos. Se ela voltar para antes de pronta, for cancelada ou mudar, o estoque se acerta. O que não deu para descontar aparece em **Não saiu do estoque**, com o motivo. Precisa da migração `024_estoque_automatico.sql`.
- O total ficou diferente da prateleira? **Contei agora** corrige. Em **Últimas movimentações**, dá para desfazer o que veio depois da última contagem.
- Precisa do arquivo `018_estoque.sql` no banco. Sem ele, a lista de compras funciona, mas o estoque não.

## Canais de venda e entregas

- **De onde veio?**, no orçamento e na encomenda, anota o canal (WhatsApp, Instagram, cardápio, iFood, 99Food e outros) e a taxa que ele cobrou. Em **Dinheiro**, a tabela **De onde vieram as vendas** mostra quanto vendeu e quanto sobrou em cada um. Ela só compara: o resumo do mês continua contando o que entrou e saiu.
- O Forná não se liga ao iFood nem à 99Food. Anote essas vendas à mão.
- **Ver no mapa** abre o endereço no Google Maps. Na Agenda, com duas ou mais entregas no dia, aparece a rota com todas as paradas, na ordem do horário.

## Resumo da semana

Uma tela com quanto entrou em cada dia (de domingo a sábado), os produtos mais vendidos e o que comprar. As setas mostram até 12 semanas para trás; a compra só aparece na semana atual.

- **Entrou** usa a mesma conta da tela Dinheiro, com encomendas, anotações e extrato, sem contar em dobro.
- **Mais vendidos** conta as encomendas da semana pela data de entrega, também as agendadas.
- **Comprar** é a lista de Compras e estoque, com o período escolhido lá e o que você já mudou.

## Dinheiro

A tela mostra quanto **sobrou** no mês, o que entrou e o que saiu. Sinais e saldos das encomendas entram sozinhos.

- **O bolo do mês:** o bolo inteiro é o que entrou, cada camada é um tipo de gasto e a cobertura é o que sobrou. Se os gastos passaram do que entrou, uma linha tracejada mostra até onde o dinheiro deu. Embaixo, um bolinho por mês: toque num deles para abrir o mês.
- **"Ainda pode mudar. Responder 3 perguntas":** o "Sobrou" ainda depende de respostas suas. Toque no aviso para ir até a pergunta. As que você deixar para depois ficam guardadas ali.
- **Anotar venda em dinheiro** e **Anotar gasto em dinheiro:** o que foi pago em notas e moedas. Pix, cartão e boleto chegam pelo extrato do banco.
- Se depois você depositar esse dinheiro, toque em **Depositei ou veio de outra conta minha** quando o app perguntar. Para um saque, toque em **Saquei ou passei para outra conta minha**. Assim nada conta duas vezes.
- **Trazer do banco:** no app ou site do banco, abra o extrato, salve em **OFX** (ou **CSV**) e escolha esse arquivo no Forná. Excel e PDF não servem.
- O que já está no app não entra de novo, e o mesmo dinheiro anotado e visto no banco conta uma vez só.
- Se o app não souber o que foi alguma coisa, ele pergunta. A resposta vale para as próximas vezes, menos nos depósitos de encomenda e quando você só mudou o dinheiro de conta.
- **Já está numa encomenda:** use quando um depósito do banco (da maquininha, por exemplo) é de encomendas que você já marcou como recebidas. O app não soma de novo. O botão só aparece quando o valor cabe nas encomendas recebidas. Se o depósito mistura encomenda e balcão, ainda não dá para separar. A taxa da maquininha não aparece como gasto.
- **Fatura do cartão:** responda **Cartão de crédito**. Ela conta como um gasto só.
- **Supermercado:** o app pergunta na primeira compra em cada um, porque pode ser compra da casa.
- **Empréstimo e retirada pessoal** entram no "Sobrou", com uma frase explicando logo abaixo.
- Em **Ajustes**, no fim da tela, dá para mudar os tipos de gasto e tirar um arquivo que entrou errado.
