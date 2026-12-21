// "Entrar com o Google" no site, pelo Supabase, com código e PKCE (o fluxo implícito não é usado).
// O cliente principal continua no modo dele, porque os links de e-mail precisam abrir em qualquer aparelho.
// Por isso o login do Google usa um segundo cliente, só para buscar o código, e entrega a conta aberta ao principal.

/**
 * @param {object} o
 * @param {object} o.main cliente do Supabase que o app usa
 * @param {()=>object} o.make cria o segundo cliente (flowType 'pkce')
 * @param {string} o.back endereço do site, para onde o Google devolve a pessoa
 */
export function createGoogleLogin({ main, make, back }) {
  async function start() {
    // só o necessário para saber quem é; o acesso à planilha é pedido depois, à parte
    const { error } = await make().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back, scopes: 'openid email', queryParams: { prompt: 'select_account' } } });
    if (error) throw new Error('O login com o Google não está disponível agora. Entre com e-mail e senha.');
  }

  /** Na volta do Google, abre a conta. @param {URLSearchParams} query @returns {Promise<string>} aviso para a tela, ou '' */
  async function finish(query) {
    if (query.get('error')) {
      if (query.get('error') === 'access_denied' && !query.get('error_code')) return 'Você não autorizou a entrada com o Google. Nada mudou.';
      if (query.get('error_code') === 'signup_disabled') return 'O cadastro de novas contas está fechado. Peça acesso a quem cuida do sistema.';
      return 'O Google não concluiu a entrada. Tente de novo.';
    }
    const code = query.get('code');
    if (!code) return '';
    try {
      const { data, error } = await make().auth.exchangeCodeForSession(code);
      if (error) throw error;
      const { access_token, refresh_token } = data.session;
      const { error: failed } = await main.auth.setSession({ access_token, refresh_token });
      if (failed) throw failed;
      return '';
    } catch {
      return 'Não consegui concluir a entrada com o Google. Tente de novo.';
    }
  }

  return { start, finish };
}
