# Fornada

**App que organiza clientes, encomendas, precificação, receitas e o financeiro de uma confeitaria real, no computador e no celular.**

> [!IMPORTANT]
> **Projeto pensado e executado com Inteligência Artificial.** Da ideia ao app em uso, todo o desenvolvimento foi feito em parceria com IAs: o **Claude** (Anthropic) planejou a arquitetura, escreveu o código e montou as integrações a partir das minhas instruções. A leitura das receitas dentro do app é feita por um leitor próprio, sem IA. O meu papel foi conduzir: definir o problema e os requisitos com a confeitaria, orientar a IA em cada etapa, testar com dados reais e decidir o que mudar. Veja [Como foi construído](#como-foi-construído).

![Claude](https://img.shields.io/badge/Feito%20com-Claude-D97757?logo=anthropic&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Google Sheets API](https://img.shields.io/badge/Google%20Sheets-API-34A853?logo=googlesheets&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-IA-8E75B2?logo=googlegemini&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-serverless-000000?logo=vercel&logoColor=white)
![Custo](https://img.shields.io/badge/custo-R%24%200-2ea44f)


https://github.com/user-attachments/assets/1ecbb5a3-3d29-4913-a8a4-10ba58398d37


---

## O problema

Criei este app para a **Marbot Ateliê**, a confeitaria da minha namorada. Calcular o preço de cada doce tomava horas: converter "1 xícara" e "1 lata" em gramas, procurar o preço de cada ingrediente, somar embalagem, perda no forno, custos fixos, margem e taxa do cartão — e repetir tudo a cada mudança de preço. As receitas ficavam espalhadas e o controle do dinheiro que entrava e saía era manual.

**O objetivo foi tirar esse tempo e esse estresse do dia a dia:** colar uma receita e receber a ficha de custo pronta, com a receita organizada e o financeiro atualizado sozinho.

## O resultado

- **Precificar uma receita passou de horas para poucos minutos:** cola o texto, responde 2 ou 3 perguntas e a ficha é gravada na planilha.
- **Está em uso de verdade:** mais de 50 receitas em 7 categorias já foram organizadas com o app.
- **Custo zero para operar:** todas as integrações usam planos gratuitos, e sem internet ou sem IA o app continua funcionando.

## Funcionalidades

**Clientes, encomendas e agenda**
- Tela inicial com vendas do mês, valores a receber, próximas encomendas e produtos mais vendidos.
- Login por e-mail e senha: a mesma conta no site (computador e celular) e no app do Windows.
- Cadastro de clientes com WhatsApp, endereço, aniversário, alergias, preferências e histórico de compras.
- Encomendas em três etapas (confirmada, pronta e entregue), com sinal pago e saldo a receber.
- Agenda mensal com aniversários e um limite por dia opcional, que avisa sem impedir.

**Fichas de custo**
- Lê receitas coladas ou em arquivo do Word (`.docx`) ou `.txt`, sem IA e sem enviar nada para fora: separa os ingredientes (por massa, recheios, cobertura) do modo de preparo, e pergunta onde pôr o que não souber classificar.
- Confere cada ingrediente com a planilha de preços; quando não encontra, sugere parecidos, deixa escolher qualquer outro ou cadastrar um novo.
- Converte medidas caseiras e unidades — "150 g de gemas" com ovos cadastrados por unidade vira "≈ 9 ovos", com a conta anotada na ficha.
- Estima o rendimento pelo peso da massa, a perda no cozimento e o tamanho da peça (e refaz a conta com frases como "peças de 20 g").
- Grava a ficha no layout que a confeitaria já usava, com fórmulas vivas: perda, custo fixo, embalagens, margem, taxa do cartão, preço de venda e lucro.
- Navega, edita e apaga fichas.

**Dinheiro (financeiro)**
- Uma tela só, para quem não entende de finanças: quanto sobrou no mês, o que entrou e o que saiu.
- Sinais e saldos das encomendas entram sozinhos; gastos e vendas são anotados em três toques.
- Traz o extrato do banco por arquivo OFX ou CSV, descobre o banco e a conta sozinho e não repete o que já está no app.
- Junta o que foi anotado e o que veio do banco sem contar o mesmo dinheiro duas vezes, e pergunta só o que não sabe, uma coisa por vez.

**Experiência**
- Modo offline (somente leitura), planilha própria na conta Google de cada pessoa e modo demonstração.

## Arquitetura

```mermaid
flowchart LR
    U([Receita em texto]) --> APP

    subgraph APP[App de desktop · Electron + React]
        UI[Telas React] --> CORE[Regras de negócio<br/>conversão · custos · rendimento]
        CORE --> PROXY[Processo principal<br/>proxy HTTPS com lista de domínios]
    end

    UI --> SUPA[(Supabase<br/>contas, encomendas e financeiro)]
    PROXY -.-> GEM[Gemini, opcional<br/>edição do cadastro de ingredientes]
    PROXY --> SHEETS[(Google Sheets<br/>preços e fichas)]
```

## Decisões técnicas que valem destacar

- **Receita lida por código, não por IA.** Regras testáveis e uma tabela de densidades separam ingredientes e preparo e convertem as medidas. O resultado é previsível, funciona sem internet e nenhuma receita sai do aparelho.
- **Nenhuma linha some.** O que o leitor não consegue classificar vira uma pergunta, em vez de ser descartado.
- **A planilha continua sendo a fonte da verdade.** As fichas são escritas com fórmulas que apontam para as abas de ingredientes e parâmetros, então mudar um preço na planilha atualiza todas as fichas — sem depender do app.
- **Segurança no Electron.** `contextIsolation` e `sandbox` ligados, sem `nodeIntegration`; as chamadas ao Google e às IAs passam pelo processo principal, que só aceita HTTPS para uma lista fechada de domínios.
- **Cada conta só vê o que é dela.** A separação é feita por regras no próprio banco (Row Level Security), não só na tela, e há testes que tentam ler e alterar dados de outra conta.
- **Login do Google com acesso mínimo.** Código de autorização com PKCE no navegador padrão e o escopo `drive.file`: o app só vê a planilha que a pessoa escolheu no seletor do Google ou que ele criou. Tokens e chave do cliente ficam no processo principal, criptografados; a tela nunca os recebe. No site, uma função do Supabase guarda a chave e troca o código; o navegador recebe só um acesso de cerca de uma hora.
- **Importação que pode ser repetida.** O extrato entra numa transação só e cada lançamento tem uma chave única no banco: importar o mesmo período duas vezes não duplica nada.
- **Offline.** Respostas de leitura ficam em cache local; sem internet, o app abre em modo somente leitura e bloqueia gravações com uma mensagem clara.

## Stack

| Camada | Tecnologias |
| --- | --- |
| Desktop | Electron 45, empacotado com electron-builder (versão portátil para Windows) |
| Interface | React 18, Vite 6, CSS próprio com tema claro |
| IA | Só no assistente de ingredientes, opcional: Google Gemini (plano gratuito) ou Claude |
| Dados | Google Sheets API, Google Picker |
| Contas e encomendas | Supabase (Postgres, Auth e Row Level Security) |
| Financeiro | Leitura própria de OFX e CSV, funções SQL no Supabase |

Sem framework de UI nem servidor próprio.

## Como foi construído

Projeto idealizado por **Vitor Marquez** e executado com IAs:

- **[Claude](https://claude.ai) (Anthropic):** planejou a arquitetura, escreveu o código, montou as integrações (Google, Supabase), testou no app e publicou cada versão — sempre a partir das minhas conversas e pedidos.
- **Gemini (Google):** IA opcional dentro do app, para editar o cadastro de ingredientes com uma frase.

O meu trabalho foi o de quem conduz o produto: levantar os requisitos com a confeitaria, descrever o comportamento de cada tela, revisar o que a IA entregava, testar com receitas e extratos reais e decidir as próximas mudanças a partir do uso diário. Foi um exercício prático de transformar um processo manual em produto usando IA de forma orientada.

## Como rodar

Pré-requisitos: [Node.js](https://nodejs.org) 22+ (o app de desktop é gerado para Windows).

```bash
npm install
```

```bash
cp .env.example .env.local
```

Cada variável está explicada no [`.env.example`](.env.example). Nenhuma é obrigatória para conhecer o app: abra e escolha o **modo demonstração**.

```bash
npm run dev
```

```bash
npm run app
```

`npm run dev` abre no navegador; `npm run app` abre o app de desktop; `npm run build:web` gera o site; `npm run portable` gera a versão portátil do Windows. O passo a passo das integrações (Supabase, Google Cloud e Gemini) está no [LEIAME.md](LEIAME.md).

## Estrutura

```
src/components/   telas: login, início, agenda, encomendas, clientes, receita, perguntas, revisão, planilha, financeiro, configurações
src/lib/          regras: leitura da receita, conversões, custos, fórmulas, Sheets, financeiro
electron/         janela, login com o Google e proxy HTTPS
supabase/         tabelas e regras de acesso do banco
test/             testes automáticos
site/             páginas de apresentação, política de privacidade e termos
docs/             vídeo de demonstração e a conversa com o Claude
```

Para quem for continuar o projeto, inclusive outras IAs: o contexto está em `AGENTS.md` e o histórico de mudanças em `MUDANCAS.md`, na pasta acima desta. Esses arquivos ficam só no computador do dono, fora do repositório.

## Privacidade

O app só lê e grava a planilha que a pessoa escolheu ou que ele criou na conta Google dela. Clientes, encomendas e financeiro ficam no Supabase, visíveis apenas para a conta que os cadastrou (quem administra o projeto do Supabase também tem acesso ao banco). Chaves e tokens ficam no computador de quem usa e nunca vão para este repositório.

---

Feito por **Vitor Marquez** para a **Marbot Ateliê** · [github.com/VitorMarquezz](https://github.com/VitorMarquezz)
