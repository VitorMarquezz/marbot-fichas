# Forná (marbot-fichas)

**App de gestão para confeitarias pequenas: clientes, encomendas, agenda, custo das receitas, cardápio e dinheiro, no computador e no celular.**

O app se chama **Forná** (até 26/12/2026, Fornada). O repositório continua com o nome antigo, `marbot-fichas`, porque o projeto nasceu para a confeitaria **Marbot Ateliê**.

- **Site:** https://fornada-confeitaria.pages.dev (dá para ver com dados de exemplo, sem criar conta)
- **Situação:** fase alpha, em desenvolvimento. Veja as [limitações](#limitações).

![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-3FCF8E?logo=supabase&logoColor=white)

## Para quem é

Para quem tem uma confeitaria pequena e cuida de tudo no meio do trabalho. As telas usam palavras do dia a dia, e o app pergunta uma coisa por vez, só quando não consegue descobrir sozinho.

## O que o app faz

**Clientes, encomendas e agenda**
- Tudo começa por um orçamento. Quando o cliente aprova, ele vira encomenda e passa por confirmada, pronta e entregue.
- Controla sinal e saldo. Ao cancelar, pergunta se o dinheiro volta para o cliente.
- Guarda contato, endereço, aniversário, alergias, preferências e histórico de compras de cada cliente.
- Agenda do mês, com lista do que preparar e limite de encomendas por dia, opcional.
- Abre o WhatsApp com a mensagem pronta. Quem confere e envia é a pessoa.
- Se a pessoa quiser, envia as encomendas e os orçamentos para um calendário próprio no Google Agenda, com lembrete no celular.

**Receitas e preços**
- Lê uma receita colada ou em arquivo `.docx`, `.txt` ou PDF com texto, no próprio aparelho e sem IA. Foto de receita (ou PDF que é só imagem) é copiada por IA, e a pessoa confere. O que não souber classificar vira pergunta.
- Compara os ingredientes com a lista de preços da pessoa e converte medidas caseiras, como xícaras, e unidades, como ovos.
- Estima o rendimento e calcula custo, preço de venda e lucro, com perda, embalagens, custo fixo, margem e taxa do cartão.
- Grava a ficha com fórmulas numa planilha do Google Sheets, na conta da própria pessoa.
- Se a pessoa quiser, uma IA escreve um rascunho de receita, que ela confere e corrige antes de usar.

**Ajuda**
- Um chat com IA explica como usar o app, um passo por vez. Só explica: não lê nem muda os dados da conta.

**Cardápio**
- Monta uma página com fotos e preços, aberta por um link. O cliente chama no WhatsApp ou, se a confeitaria ligar essa opção, faz o pedido por um formulário na própria página.
- A confeitaria escolhe logo, foto de capa, cores da marca, letras e o formato dos produtos, separados por categoria e com promoção.

**Dinheiro**
- Mostra quanto entrou, saiu e sobrou no mês, num bolo em camadas (gastos e o que sobrou), com frases curtas.
- Sinais e saldos das encomendas entram sozinhos. Vendas e gastos em dinheiro vivo são anotados à mão.
- Traz o extrato do banco por arquivo OFX ou CSV, sem repetir o que já entrou, e pergunta quando não sabe o que foi um valor.

**Início**
- Cruza o que mais vende com o que mais traz dinheiro e o que mais deixa lucro, numa torta que abre com um toque: tipo de doce, produto e quem comprou.
- Cumprimenta pelo nome da confeitaria, mostra as próximas encomendas, os números do mês, atalhos escolhidos pelas perguntas de boas-vindas e a comparação dos últimos 30 dias com os 30 anteriores.

## Como funciona

```mermaid
flowchart LR
    APP["Forná<br/>site e app do Windows<br/>(React)"]
    APP -->|"clientes, encomendas,<br/>cardápio e dinheiro"| DB[("Supabase<br/>Postgres e Auth")]
    APP -->|"entrada e renovação<br/>do acesso ao Google"| FN["Função google-conta<br/>(Supabase)"]
    FN --> OAUTH["Login do Google"]
    FN --> DB
    APP -->|"dúvidas e pedidos<br/>de rascunho"| AI["Função assistente<br/>(Supabase)"]
    AI --> CF["Cloudflare Workers AI"]
    APP -->|"receitas, com acesso<br/>temporário"| SHEETS[("Google Sheets<br/>da pessoa")]
    APP -->|"encomendas, se ligado"| CAL["Google Agenda<br/>da pessoa"]
```

- **Um código só para as telas.** O site e o app do Windows usam o mesmo código em React. No Windows, o Electron mostra as telas e abre o login no navegador padrão.
- **Sem servidor Node próprio.** O app fala direto com o Supabase usando a chave publicável. O que precisa de chave secreta fica nas funções `google-conta` e `assistente`.
- **Regras separadas das telas.** Contas, leitura de receitas e leitura de extratos ficam em `src/lib/`, com testes em `test/`.
- **As receitas ficam na planilha, não no banco.** As fichas usam fórmulas ligadas aos ingredientes e aos valores gerais, então mudar um preço na planilha atualiza as fichas.
- **Uma entrada só, com o Google.** O login usa código de autorização com PKCE. A mesma autorização pede acesso à planilha e aos calendários criados pelo app. Ver os compromissos pessoais é uma permissão à parte, só de leitura.

## Tecnologias

| Parte | O que usa |
| --- | --- |
| Telas | React 18, Vite 6 e CSS próprio |
| App do Windows | Electron 45, empacotado com electron-builder (versão portátil) |
| Contas e dados | Supabase: Postgres com Row Level Security, Auth, Storage e Edge Functions |
| Google | Login, Google Sheets, seletor de arquivos do Google, Drive (só para achar a planilha do app) e Agenda |
| Assistentes com IA | Cloudflare Workers AI, no plano grátis, com o modelo aberto Gemma 4 |
| Site | Cloudflare Pages |
| Testes | `node --test`, com PGlite (Postgres em memória) para o banco |

## Como rodar

Precisa do [Node.js](https://nodejs.org) 22 ou mais novo.

```bash
git clone https://github.com/VitorMarquezz/marbot-fichas.git
cd marbot-fichas
npm install
npm run dev
```

O endereço é http://localhost:5173. Sem nenhuma configuração, escolha **Só quero ver um exemplo, sem conta**: os dados são inventados e nada é gravado em conta ou planilha.

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Abre a versão do navegador |
| `npm test` | Roda os testes automáticos |
| `npm run build:web` | Gera o site em `dist-web/` |
| `npm run app` | Gera e abre o app do Windows |
| `npm run portable` | Gera a versão portátil para Windows x64, em `release/` |

Para usar contas e planilhas de verdade, copie `.env.example` para `.env.local` e preencha os valores. É preciso também ter projetos próprios no Supabase e no Google Cloud. O passo a passo está no [LEIAME.md](LEIAME.md), que é também o manual de uso. Nunca envie o `.env.local` para o repositório.

## Estrutura

```
src/components/        telas
src/lib/               regras do app: encomendas, receitas, custos, planilha, Google
src/lib/finance/       leitura do extrato e contas da tela Dinheiro
electron/              app do Windows
supabase/migrations/   banco de dados, em arquivos numerados
supabase/functions/    funções google-conta e assistente
site/                  apresentação, política de privacidade e termos de uso
public/                ícones e arquivos servidos junto com o site
test/                  testes automáticos
```

## Privacidade

- **Receitas:** ficam na planilha da pessoa. A receita colada ou anexada é lida no aparelho, sem IA.
- **Assistentes com IA:** são opcionais e avisam antes do primeiro uso. Vai para a Cloudflare só o que a pessoa escrever ali e, no chat, o nome da tela e o aviso de erro das telas de receitas. Clientes, encomendas e dinheiro não vão, e a conversa não é guardada.
- **Clientes, encomendas e dinheiro:** ficam no Supabase. Regras no próprio banco separam os dados de cada confeitaria, e há testes automáticos dessa separação. Quem administra o projeto no Supabase tem acesso ao banco.
- **Google Drive:** o app só alcança a planilha que criou ou que a pessoa escolheu.
- **Acesso ao Google:** o acesso permanente fica cifrado no servidor. O aparelho recebe só um acesso temporário, de cerca de uma hora.
- **Google Agenda:** se a pessoa ligar o envio, vão nome do cliente, produtos, data, hora, endereço da entrega e o lembrete escolhido, das encomendas e dos orçamentos. Alergias, observações, telefone e valores não vão.
- **Cardápio:** quando está no ar, quem tem o link vê a logo, a capa, os dados de contato e atendimento que a confeitaria escrever e os produtos à mostra. Se ela ligar os pedidos pelo link, o que a cliente enviar só aparece para essa confeitaria.
- **No aparelho:** fica uma cópia dos dados para consulta sem internet.

O texto completo está na [política de privacidade](https://fornada-confeitaria.pages.dev/politica). Veja também os [termos de uso](https://fornada-confeitaria.pages.dev/termos).

## Limitações

- O app está em fase alpha. Várias funções recentes ainda não foram testadas com contas reais.
- Sem internet, dá para consultar a cópia guardada, mas não gravar. O site precisa de internet para abrir.
- O extrato entra só por arquivo OFX ou CSV. Não há ligação direta com bancos nem leitura de PDF.
- Receitas em Excel ou `.doc` antigo não são lidas. Da foto e do PDF em imagem, são lidas até duas páginas, e a IA pode errar.
- As encomendas vão do Forná para o Google Agenda, com o app aberto. Mudanças feitas no Google não voltam.
- O pedido pela página do cardápio não cobra o cliente sozinho: o pagamento é combinado com a confeitaria.
- O lucro mostrado é uma estimativa e não inclui, por exemplo, impostos e entrega. O tempo de trabalho só entra se a pessoa calcular e colocar no custo fixo.
- O app de computador é só para Windows e não tem assinatura digital, por isso o Windows pode mostrar um aviso ao abrir.

## Como foi feito

Projeto idealizado e conduzido por **Vitor Marquez**, com o código escrito com ajuda de ferramentas de IA, principalmente o Claude, da Anthropic. Dentro do app, a IA aparece só em recursos opcionais, que pedem o ok da pessoa antes do primeiro uso.
