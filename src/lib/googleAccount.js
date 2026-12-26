// A conta Google da pessoa no Forná: uma autorização só para entrar, usar a planilha e a agenda. Vale para o site e o Windows.
// O acesso permanente fica no servidor (supabase/functions/google-conta). Aqui só existe um acesso de cerca de uma hora,
// na memória, renovado pelo servidor sem abrir o Google. No aparelho fica só a lista do que foi autorizado, sem token.
export const SCOPES = {
  sheet: 'https://www.googleapis.com/auth/drive.file', // só a planilha escolhida ou criada pelo app
  calendar: 'https://www.googleapis.com/auth/calendar.app.created', // só os calendários criados pelo app
  read: 'https://www.googleapis.com/auth/calendar.events.owned.readonly', // compromissos da pessoa, só leitura
};
/** Pedidos já na entrada. Ver os compromissos fica de fora: só quando a pessoa marcar a opção na Agenda. */
export const AT_LOGIN = ['sheet', 'calendar'];

const APIS = {
  sheet: 'https://sheets.googleapis.com/v4/spreadsheets',
  drive: 'https://www.googleapis.com/drive/v3/files', // achar a planilha e cuidar da pasta Forná
  upload: 'https://www.googleapis.com/upload/drive/v3/files', // fotos para a pasta Forná
  calendar: 'https://www.googleapis.com/calendar/v3/calendars',
};
const PERMISSION = { sheet: 'sheet', drive: 'sheet', upload: 'sheet', calendar: 'calendar' }; // o que precisa estar autorizado
const fail = (code, message, extra) => Object.assign(new Error(message), { code, ...extra });
const RECONNECT = 'A ligação com o Google venceu ou foi retirada. Conecte de novo para continuar.';
const SETUP = 'Falta um ajuste no login do Google. Avise quem cuida do app.';
const MISSING = {
  sheet: 'Faltou marcar a permissão da planilha na página do Google. Conecte de novo.',
  calendar: 'Faltou marcar a permissão da agenda na página do Google. Conecte de novo.',
  read: 'O Google não liberou a leitura dos seus compromissos. Marque essa permissão na página do Google e tente de novo.',
};
const SERVER = {
  'signed-out': 'Entre de novo na sua conta do Forná e tente outra vez.',
  'not-configured': SETUP,
  origin: SETUP,
  reconnect: RECONNECT,
  'email-unverified': 'O e-mail dessa conta Google ainda não foi confirmado. Confirme no Google e tente de novo.',
  'signup-closed': 'O cadastro de novas contas está fechado. Peça acesso pelo e-mail forna.app@gmail.com.',
  banned: 'Esta conta está suspensa. Escreva para forna.app@gmail.com.',
  'other-google': 'Você escolheu outra conta Google. Escolha a mesma que usa para entrar no Forná.',
  'google-in-use': 'Essa conta Google já é usada em outra conta do Forná. Escolha outra.',
  'confirm-link': 'O e-mail dessa conta Google é diferente do e-mail da sua conta do Forná.',
  account: 'Não consegui abrir a sua conta do Forná. Tente de novo.',
  storage: 'Não consegui guardar a ligação com o Google. Tente de novo mais tarde.',
};

/**
 * @param {object} o
 * @param {(body:object)=>Promise<{data?:object, error?:string, email?:string}>} o.server chama a função do Supabase
 * @param {(req:{scope:string, prompt?:string, hint?:string, pick?:boolean})=>Promise<{code:string, verifier:string, redirectUri:string, fileId:string}>} o.authorize abre o Google (janela no site, navegador no Windows)
 * @param {()=>void} o.cancel desiste de esperar a pessoa
 * @param {{read:()=>object|null, write:(services:object)=>void, clear:()=>void, leaving?:(v?:boolean)=>boolean}} o.memo lembra, neste aparelho,
 *   o que foi autorizado; `leaving` diz (ou anota) que a pessoa desta conta desconectou e o servidor ainda não soube
 * @param {(session:object)=>Promise<void>} o.onSession a ligação trocou a sessão do Forná
 */
export function createGoogleAccount({ server, authorize, cancel, memo, fetch, onSession = async () => {} }) {
  let access = null; // { token, expiresAt }: só na memória
  let renewing = null;
  let owner = 0; // muda quando a pessoa sai: uma resposta atrasada não pode valer para a próxima

  const services = () => memo.read() || {};
  const forget = () => { owner += 1; access = null; renewing = null; memo.clear(); };

  async function call(body) {
    let r;
    try { r = await server(body); } catch { throw fail('offline', 'Sem conexão com o servidor. Verifique a internet.'); }
    if (r.error) throw fail(r.error, SERVER[r.error] || 'O Google não concluiu a ligação. Tente de novo.', { email: r.email });
    return r.data;
  }

  /** Passa a usar o acesso que o servidor acabou de devolver. */
  function apply(google) {
    access = google.accessToken ? { token: google.accessToken, expiresAt: Date.now() + google.expiresIn * 1000 } : null;
    memo.write(google.services);
    memo.leaving?.(false); // a pessoa conectou de novo: o pedido antigo de desconectar não vale mais
  }

  /** Pede ao servidor para desligar. Sem resposta, fica anotado para repetir antes de qualquer renovação. */
  async function revoke() {
    memo.leaving?.(true);
    const { revoked } = await call({ action: 'revoke' });
    memo.leaving?.(false);
    return { revoked };
  }

  async function token() {
    if (access && access.expiresAt > Date.now() + 60_000) return access.token;
    if (memo.leaving?.()) { await revoke(); throw fail('reconnect', RECONNECT); }
    const me = owner;
    renewing ||= call({ action: 'token' })
      .then((google) => { if (me === owner) apply(google); }, (e) => {
        if (me === owner && e.code === 'reconnect') { access = null; memo.clear(); }
        throw e;
      })
      .finally(() => { if (me === owner) renewing = null; });
    await renewing;
    if (me !== owner || !access) throw fail('reconnect', RECONNECT);
    return access.token;
  }

  /** Pedido a uma API do Google, sem deixar o caminho sair do endereço dela. */
  async function request(service, { path = '', method = 'GET', body, type = 'application/json', binary = false } = {}) {
    const root = new URL(APIS[service]);
    const url = new URL(APIS[service] + path);
    if (url.origin !== root.origin || (url.pathname !== root.pathname && !url.pathname.startsWith(`${root.pathname}/`))) throw new Error('Endereço não permitido.');
    const allowed = () => services()[PERMISSION[service]];
    if (!allowed()) throw fail('reconnect', RECONNECT);
    const send = async () => {
      const bearer = await token();
      if (!allowed()) throw fail('reconnect', RECONNECT); // a renovação mostrou que a permissão foi retirada
      try {
        return await fetch(url.href, { method, headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': type }, body });
      } catch { throw fail('offline', 'Sem conexão com o Google. Verifique a internet.'); }
    };
    let res = await send();
    if (res.status === 401) { access = null; res = await send(); } // venceu antes da hora: renova uma vez
    if (res.status === 401) { access = null; memo.clear(); throw fail('reconnect', RECONNECT); }
    return { status: res.status, body: binary && res.ok ? await res.blob() : await res.text() };
  }

  /**
   * Pede ao Google o que falta. Só abre por um clique da pessoa.
   * @param {object} [o]
   * @param {string[]} [o.want] permissões que precisam sair daqui: 'sheet' | 'calendar' | 'read'
   * @param {string} [o.link] e-mail Google que a pessoa confirmou, para ligar a uma conta com outro e-mail
   * @param {string} [o.hint] e-mail que já vem escolhido na página do Google
   */
  async function connect({ want = ['sheet'], link, hint = link } = {}) {
    const me = owner;
    const have = Object.keys(SCOPES).filter((k) => services()[k]);
    const ask = Object.keys(SCOPES).filter((k) => [...AT_LOGIN, ...have, ...want].includes(k));
    const answer = await authorize({ scope: ['openid', 'email', ...ask.map((k) => SCOPES[k])].join(' '), prompt: 'consent', hint });
    const { google, session } = await call({ action: 'connect', code: answer.code, verifier: answer.verifier, redirectUri: answer.redirectUri, ...(link ? { link } : {}) });
    if (me !== owner) throw fail('cancelled', 'A ligação com o Google foi cancelada.');
    apply(google);
    if (session) await onSession(session);
    const missing = want.find((k) => !google.services[k]);
    if (missing) throw fail(missing === 'read' ? 'read-denied' : 'scope', MISSING[missing]);
  }

  /** A pessoa escolhe uma planilha dela, na página do Google. É o único uso que abre o Google mesmo já conectado. */
  async function pickSheet({ hint } = {}) {
    // o Google não aceita outra permissão junto com a tela de escolha
    const { fileId, ...answer } = await authorize({ scope: SCOPES.sheet, prompt: 'consent', hint, pick: true });
    await call({ action: 'pick', code: answer.code, verifier: answer.verifier, redirectUri: answer.redirectUri });
    if (!fileId) throw fail('nothing-picked', 'Nenhuma planilha foi escolhida. Tente de novo ou crie uma nova.');
    return { fileId };
  }

  return {
    services, apply, connect, pickSheet, request, cancel, forget, call,
    /** Confere com o servidor o que está autorizado. Outro aparelho pode ter conectado ou desconectado. */
    refresh: async () => { try { await token(); } catch { /* sem acesso, ou sem internet: a tela mostra o que sabe */ } return services(); },
    /** Desliga o Google em todos os aparelhos. @returns {Promise<{revoked:boolean, later?:boolean}>} revoked=false: o Google não foi avisado; later: o app tenta de novo na próxima abertura */
    async signOut() {
      cancel();
      forget();
      return revoke().catch(() => ({ revoked: false, later: !!memo.leaving?.() }));
    },
  };
}
