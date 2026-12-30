/*
 * Novidades de cada versão, para a janela que abre uma vez depois de atualizar (src/view-novidades.js).
 * A versão mais nova vem primeiro. Toda versão publicada precisa de uma entrada aqui (o teste confere).
 * É para quem USA o Nexo: só o que muda para a pessoa. Bastidores do criador (painel do criador, testes, ferramentas de
 * análise do código, servidor por dentro) ficam no CHANGELOG, não aqui (o teste também confere).
 * As versões mais antigas ficam em src/novidades/ (uma parte por faixa de versões) e entram no fim da lista.
 *
 * Aqui fica só o esqueleto; o texto mora em locales/pt-BR/common.json e sai no idioma da tela. Para a 1.2.3:
 *   ['1.2.3', data, emoji, [[emoji, seção, tom, [[emoji, item], ...]], ...]]
 *   novidades.v1-2-3.titulo e .frase; novidades.v1-2-3.<seção>; novidades.v1-2-3.<item>.titulo e .texto.
 *   As seções novidades, melhorias e correcoes já têm nome (novidades.secao.*). Tom: new, up ou fix.
 */
(function (root) {
  const antigas = ['0.11.4-a-0.11.11', '0.8.0-a-0.11.3'].flatMap((nome) => (root.NexoPartes || {})[`novidades/${nome}`] || []);
  const NOTAS = [
    ['0.11.21', '2026-12-30', '🔧', [
      ['📣', 'decima-primeira-parte', 'new', [
        ['🧩', 'mais-parte-cortex'], ['🌐', 'traducao-incompleta']
      ]],
      ['🧰', 'drivers-novos', 'new', [
        ['🎯', 'uma-resposta'], ['🏭', 'direto-da-fonte'], ['⏪', 'voltar-driver'],
        ['🛑', 'drivers-perigosos'], ['🎮', 'espera-o-jogo']
      ]],
      ['🔧', 'um-clique', 'new', [
        ['🪟', 'windows-update'], ['🔊', 'som-parou'], ['🖥️', 'monitor-60'],
        ['🔌', 'usb-travado']
      ]],
      ['🩺', 'avisa-antes', 'new', [
        ['💾', 'copie-hoje'], ['🔋', 'bateria-ssd'], ['🟦', 'tela-azul']
      ]],
      ['🌐', 'internet-certa', 'new', [
        ['🔒', 'dns-criptografado'], ['📦', 'pacotes-somem'], ['⏸️', 'download-espera']
      ]],
      ['⚡', 'melhorias', 'up', [
        ['🏷️', 'selo-atlas'], ['🌊', 'jogo-liso'], ['🪶', 'navegador-leve'],
        ['🎬', 'quem-cria'], ['🏆', 'placar-diario'], ['🤫', 'horas-silencio'],
        ['🐧', 'linux-mais']
      ]],
      ['🛠️', 'correcoes', 'fix', [
        ['🔛', 'tres-recursos'], ['🗂️', 'hp-lenovo'], ['📅', 'data-driver'],
        ['🚀', 'nexo-no-inicio']
      ]]
    ]],
    ['0.11.20', '2026-12-23', '🕵️', [
      ['📣', 'decima-parte', 'new', [
        ['🧩', 'mais-parte-cortex'], ['🌐', 'traducao-incompleta']
      ]],
      ['🕵️', 'quem-travou', 'new', [
        ['🎯', 'nome-culpado'], ['🎞️', 'linha-tempo'], ['⏱️', 'travou-agora'],
        ['🔬', 'investiga-na-hora'], ['🌊', 'nota-fluidez']
      ]],
      ['🪶', 'mais-leve', 'new', [
        ['👻', 'some-da-memoria'], ['🖼️', 'visual-igual']
      ]],
      ['🎮', 'pc-arrumado', 'new', [
        ['🧹', 'arruma-sozinho'], ['❄️', 'placa-fria'], ['📶', 'internet-cheia']
      ]],
      ['🛡️', 'nao-inventa', 'new', [
        ['✅', 'confere-antes'], ['🥊', 'ia-contra-ia'], ['🏷️', 'de-onde-veio']
      ]],
      ['⚡', 'melhorias', 'up', [
        ['🔌', 'portas-usb'], ['🧷', 'placa-encaixe'], ['💽', 'ssd-de-jogo'],
        ['🔥', 'forja-fria'], ['🔋', 'plano-intacto'], ['🐧', 'linux-mais']
      ]],
      ['🛠️', 'correcoes', 'fix', [
        ['🧠', 'memoria-bandeja'], ['🌸', 'fundo-no-jogo'], ['🌐', 'diagnosticar-rede'],
        ['💬', 'erros-limpos'], ['🎬', 'teste-placa']
      ]]
    ]],
    ['0.11.19', '2026-12-23', '🧠', [
      ['📣', 'nona-parte', 'new', [
        ['🧩', 'mais-parte-cortex'], ['🌐', 'traducao-incompleta']
      ]],
      ['🧠', 'dia-inteiro', 'new', [
        ['💭', 'pensa-sempre'], ['💓', 'sente-pc'], ['🌙', 'rele-noite'],
        ['🗞️', 'esteve-fora'], ['🔎', 'busca-sentido']
      ]],
      ['💬', 'conversa-nova', 'new', [
        ['🔁', 'outra-continua'], ['🖼️', 'manda-imagem'], ['⏪', 'volta-atras'],
        ['🔌', 'sem-ia'], ['📜', 've-registros']
      ]],
      ['🐝', 'mais-ias', 'new', [
        ['🗳️', 'ias-conferem'], ['💻', 'ia-local-mais'], ['🔑', 'zai']
      ]],
      ['🛡️', 'cuida-pc', 'new', [
        ['🪟', 'guardiao'], ['🚦', 'reiniciar-calma'], ['🪂', 'queda-volta'],
        ['🚀', 'inicio-rapido']
      ]],
      ['⚡', 'melhorias', 'up', [
        ['🎮', 'plano-jogo'], ['🧪', 'lab-continua'], ['📖', 'receitas'],
        ['🩻', 'exame-travada'], ['🙋', 'voce-primeiro'], ['📚', 'fontes-oficiais'],
        ['🎉', 'novidades-vivas'], ['🫧', 'barra-transparente']
      ]],
      ['🛠️', 'correcoes', 'fix', [
        ['💾', 'reinicio-sem-forcar'], ['📞', 'teste-espera'], ['🧠', 'descartada-nao-volta'],
        ['🗃️', 'conversa-sem-memoria'], ['🌍', 'windows-certo'], ['🐧', 'linux-desligar']
      ]]
    ]],
    ['0.11.18', '2026-12-22', '🌸', [
      ['📣', 'oitava-parte', 'new', [
        ['🧩', 'mais-parte-cortex'], ['🌐', 'traducao-incompleta']
      ]],
      ['🌌', 'cara-nova', 'new', [
        ['🧭', 'mais-arrumado'], ['🌸', 'biome-flowers'], ['🪐', 'inicio-sem-repeticao'],
        ['🧡', 'apoie-criador']
      ]],
      ['🔮', 'mente-cortex', 'new', [
        ['👁️', 'mente-vivo'], ['⏸️', 'pausar-questionar'], ['🌙', 'enquanto-fora'],
        ['🔭', 'conversa-enxerga-mais']
      ]],
      ['🛡️', 'menos-permissao', 'new', [
        ['🔓', 'abre-sem-administrador'], ['🧪', 'testar-sozinho-uma-vez'], ['📥', 'atualizar-pede-permissao']
      ]],
      ['💾', 'pc-protegido', 'new', [
        ['🗂️', 'copia-antes-mudar'], ['🧠', 'memoria-se-cura'], ['🔋', 'pc-nao-dorme']
      ]],
      ['☁️', 'ia-mais-clara', 'new', [
        ['⚖️', 'gratis-ou-chave'], ['💳', 'teto-de-verdade'], ['💻', 'ia-pc-sozinha']
      ]],
      ['⚡', 'melhorias', 'up', [
        ['🗺️', 'mais-no-seu-idioma'], ['🍃', 'modo-leve'], ['🎮', 'jogo-na-hora'],
        ['📈', 'graficos-instantaneos'], ['🔏', 'privacidade-filtro'], ['🐧', 'linux-mais-completo']
      ]],
      ['🛠️', 'correcoes', 'fix', [
        ['💬', 'conversa-sem-comando-cru'], ['🎁', 'novidades-nao-some'], ['🔎', 'palpites-em-frases'],
        ['✍️', 'frase-confirmacao'], ['🪟', 'tela-volta-sozinha'], ['🌡️', 'remover-sensores']
      ]]
    ]],
    ['0.11.17', '2026-12-16', '🦾', [
      ['📣', 'setima-parte', 'new', [
        ['🧩', 'mais-parte-cortex']
      ]],
      ['🦾', 'conversa-comando', 'new', [
        ['🗣️', 'peca-ela-faz'], ['🖥️', 'jarvis-pc'], ['🏠', 'conversa-abre-cortex'], ['🔬', 'medicoes-novas-criadas-pela-ia'],
        ['🌍', 'biblioteca-global-metodos']
      ]],
      ['🧭', 'ia-certa-cada-pedido', 'new', [
        ['🎯', 'escolhe-modelo-sozinho'], ['🛑', 'nada-esbarrar-limite'], ['🩻', 'raio-x-leque-ias'],
        ['🔐', 'openrouter-1-clique-mais-seguro']
      ]],
      ['🔄', 'sync-2-0', 'new', [
        ['🔒', 'criptografado-ponta-ponta'], ['☁️', 'onde-voce-quiser'], ['🧠', 'leva-cortex-junto'], ['💾', 'backup-nexoseed']
      ]],
      ['🌐', '10-idiomas', 'new', [
        ['🗺️', 'nexo-fala-sua-lingua']
      ]],
      ['🎮', 'jogos-deteccao', 'new', [
        ['📚', 'mais-lojas-biblioteca'], ['🛡️', 'guarda-vanguard'], ['👀', 'respeita-voce-esta-fazendo']
      ]],
      ['⚡', 'melhorias', 'up', [
        ['♻️', 'modos-cortex-voltam-depois-reiniciar'], ['⚖️', 'provas-peso-continuo'], ['🧾', 'conferir-download'],
        ['🧱', 'dentro-partes-menores']
      ]],
      ['🛠️', 'correcoes', 'fix', [
        ['🌡️', 'sensores-sem-numero-falso'], ['🛡️', 'administrador-mais-rapido'], ['🧪', 'cortex-mais-certeiro'],
        ['💬', 'conversa'], ['🎯', 'jogos-fantasmas-riot'], ['💳', 'chaves-pagas']
      ]]
    ]],
    ['0.11.16', '2026-12-09', '💭', [
      ['📣', 'sexta-parte', 'new', [
        ['🧩', 'mais-parte-cortex']
      ]],
      ['💬', 'chat-pensa', 'new', [
        ['💭', 'voce-ve-cortex-pensando'], ['🌙', 'pensa-pc-parado'], ['✏️', 'chat-mais-completo'],
        ['🔑', 'chave-paga-anthropic']
      ]],
      ['🧠', 'memoria-humor-aprender-erro', 'new', [
        ['🔎', 'lembra-importa'], ['📝', 'reflexoes'], ['🎭', 'voz-humor'], ['🔁', 'aprende-proprio-erro'],
        ['🙋', 'convites-pela-conversa']
      ]],
      ['📦', 'caixa-preta', 'new', [
        ['🧊', 'congela-quando-trava'], ['🆘', 'travou-agora'], ['🔍', 'ela-reconhece']
      ]],
      ['⚡', 'melhorias', 'up', [
        ['📔', 'ajustes-pesados-pelo-diario'], ['💽', 'medicao-pc-parado-verdade'], ['♿', 'menos-movimento-teclado']
      ]],
      ['🛠️', 'correcoes', 'fix', [
        ['💬', 'chat-lugar'], ['⏱️', 'sem-travar-2-s'], ['🖥️', 'recupera-video'], ['🧪', 'teste-cada-vez'],
        ['🕯️', 'santuario']
      ]]
    ]],
    ['0.11.15', '2026-12-09', '🛡️', [
      ['📣', 'quinta-parte', 'new', [
        ['🧩', 'mais-parte-cortex']
      ]],
      ['🧪', 'laboratorio-profundo', 'new', [
        ['🗝️', 'windows-todo-testar'], ['🔁', 'ajustes-pedem-reinicio'], ['🛡️', 'abre-como-administrador'],
        ['⚖️', 'testes-mais-justos']
      ]],
      ['🤖', 'mais-ias-conversa', 'new', [
        ['➕', 'mais-provedores-gratis'], ['💻', 'ia-seu-proprio-pc'], ['💳', 'chaves-pagas-teto']
      ]],
      ['🧠', 'raciocinio-sem-chute', 'new', [
        ['🌡️', 'sismografo-temperatura'], ['🎯', 'placar-acerto']
      ]],
      ['🩺', 'imunidade-sala-saude', 'new', [
        ['💾', 'saude-ssd'], ['🟦', 'telas-azuis-explicadas'], ['🧰', 'drivers-protecao'], ['🔥', 'calor-clock'],
        ['🎮', 'windows-update-fora-partida']
      ]],
      ['⚡', 'melhorias', 'up', [
        ['🏷️', 'provedor-vista'], ['💬', 'avisos-nos-baloes'], ['🔑', 'administrador-sem-tela-windows'],
        ['🧰', 'instalador-conserta-nexo']
      ]],
      ['🛠️', 'correcoes', 'fix', [
        ['🚪', 'nexo-voltou-abrir'], ['🖱️', 'atalho-mostra-janela'], ['🔏', 'assinatura-digital-caminho']
      ]]
    ]],
    ['0.11.14', '2026-12-08', '🌙', [
      ['📣', 'quarta-parte', 'new', [
        ['🧩', 'mais-parte-cortex']
      ]],
      ['💬', 'conversa', 'new', [
        ['✍️', 'respostas-vivo'], ['🔁', 'continua-mesma-frase'], ['⚡', 'groq-segunda-ia-gratis']
      ]],
      ['✨', 'novidades-cortex', 'new', [
        ['🤫', 'modo-sem-interrupcoes'], ['🕰️', 'ele-escolhe-hora-falar'], ['🔥', 'modo-extremo-ja-ligado-ia'],
        ['🏆', 'mantem-ganhou'], ['🌐', 'descobertas-internet']
      ]],
      ['⚡', 'melhorias', 'up', [
        ['🧠', 'pensando-antes-responder'], ['⏹️', 'parar-guarda-ja-chegou']
      ]],
      ['🛠️', 'correcoes', 'fix', [
        ['🖼️', 'icone-certo-barra-tarefas'], ['🔏', 'assinatura-digital-caminho']
      ]]
    ]],
    ['0.11.13', '2026-12-08', '🧪', [
      ['📣', 'terceira-parte', 'new', [
        ['🧩', 'mais-parte-cortex']
      ]],
      ['✨', 'novidades', 'new', [
        ['🤖', 'comeca-testando-sozinho-ia'], ['🧪', 'sem-limite-diario-testes'], ['💬', 'peca-conversa'],
        ['📏', 'mais-formas-medir']
      ]],
      ['🎨', 'visual', 'up', [
        ['🌸', 'campo-sonho-mais-vivo'], ['✒️', 'fonte-nova-cortex']
      ]],
      ['⚡', 'melhorias', 'up', [
        ['🪟', 'janelas-cabem-tela'], ['🔄', 'atualizacoes-conta-mais-automaticas'], ['🌍', 'escolha-idioma-instalador']
      ]],
      ['🛠️', 'correcoes', 'fix', [
        ['🗑️', 'desinstalacao-abre-desinstalador'], ['🧹', 'medicoes-canceladas-sem-susto'],
        ['🔏', 'assinatura-digital-caminho']
      ]]
    ]],
    ['0.11.12', '2026-12-08', '🎮', [
      ['🛠️', 'correcoes', 'fix', [
        ['🌐', 'login-steam-sem-espera-desnecessaria']
      ]],
      ['⚡', 'melhorias', 'up', [
        ['🔏', 'assinatura-digital-caminho']
      ]]
    ]]
  ];

  const COMUNS = new Set(['novidades', 'melhorias', 'correcoes']);
  /** Sem o texto (idiomas ainda não carregados), vazio: a janela troca a nota pelo cartão simples, nunca mostra a chave. */
  const t = (chave) => { const inteira = `novidades.${chave}`; const dito = root.NexoI18n?.t(inteira); return dito === inteira ? '' : dito || ''; };
  /** Do esqueleto para a nota que a janela e os cartões leem: os textos são lidos na hora, no idioma da tela. */
  function nota([version, date, emoji, secoes]) {
    const v = `v${version.replaceAll('.', '-')}`;
    const item = ([icone, id]) => ({ emoji: icone, get title() { return t(`${v}.${id}.titulo`); }, get text() { return t(`${v}.${id}.texto`); } });
    const secao = ([icone, id, tone, itens]) => ({ emoji: icone, tone, get title() { return t(COMUNS.has(id) ? `secao.${id}` : `${v}.${id}`); }, items: itens.map(item) });
    return { version, date, emoji, get title() { return t(`${v}.titulo`); }, get tagline() { return t(`${v}.frase`); }, sections: secoes.map(secao) };
  }
  root.NexoNovidades = { versions: NOTAS.concat(antigas).map(nota) };
})(typeof window !== 'undefined' ? window : globalThis);
