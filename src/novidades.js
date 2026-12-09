/*
 * Novidades de cada versão, para a janela que abre uma vez depois de atualizar (src/view-novidades.js).
 * A versão mais nova vem primeiro. Toda versão publicada precisa de uma entrada aqui (o teste confere).
 * É para quem USA o Nexo: só o que muda para a pessoa. Bastidores do criador (painel do criador, testes, ferramentas de
 * análise do código, servidor por dentro) ficam no CHANGELOG, não aqui (o teste também confere).
 */
(function (root) {
  root.NexoNovidades = {
    versions: [
      {
        version: '0.11.16', date: '2026-12-09', emoji: '💭', title: 'O Cortex que pensa sem parar',
        tagline: 'O Cortex mostra o raciocínio, pensa sozinho com o PC parado, lembra do que importa, aprende com o próprio erro e ganha uma caixa-preta.',
        sections: [
          { emoji: '📣', title: 'A sexta parte', tone: 'new', items: [
            { emoji: '🧩', title: 'Mais uma parte do Cortex', text: 'Esta é a sexta parte da atualização grande do Cortex, lançada em partes menores. As próximas vêm em seguida.' }
          ] },
          { emoji: '💬', title: 'Um chat que pensa', tone: 'new', items: [
            { emoji: '💭', title: 'Você vê o Cortex pensando', text: '"Pensando… 8 s" enquanto ele raciocina e, depois, "Pensou por 8 s" com o resumo do raciocínio, que fica só com você.' },
            { emoji: '🌙', title: 'Pensa com o PC parado', text: 'Sem jogo e na tomada, ele reflete sozinho com a IA grátis e prepara a resposta que você deve pedir. Aparece em "Enquanto o PC estava parado, pensei…".' },
            { emoji: '✏️', title: 'Chat mais completo', text: 'Tabelas e código com Copiar, editar a última pergunta, Esc para parar, escolher quem responde, exportar, fixar conversas e "ir para o fim".' },
            { emoji: '🔑', title: 'Chave paga da Anthropic', text: 'Claude Haiku, Sonnet e Opus ao lado da OpenAI e do Google, só depois das grátis e até o teto do mês.' }
          ] },
          { emoji: '🧠', title: 'Memória, humor e aprender com o erro', tone: 'new', items: [
            { emoji: '🔎', title: 'Lembra do que importa', text: 'A memória do Cortex ganhou busca, e a cada pergunta ele escolhe as lembranças que mais pesam para ela.' },
            { emoji: '📝', title: 'Reflexões', text: 'Quando acontece coisa importante o bastante, ele escreve conclusões de alto nível, como "isso voltou 4 vezes: é um padrão deste PC".' },
            { emoji: '🎭', title: 'Voz com humor', text: 'O jeito de falar muda com o que acontece e volta devagar ao normal. Muda só o tom, nunca os fatos.' },
            { emoji: '🔁', title: 'Aprende com o próprio erro', text: 'Previsão errada é reinvestigada, e o que dependia dela é corrigido e testado de novo.' },
            { emoji: '🙋', title: 'Convites pela Conversa', text: 'Cada pedido de teste diz o objetivo, quanto leva e como volta, com "Testar agora", "Depois", "Não" e "Parar o teste".' }
          ] },
          { emoji: '📦', title: 'Caixa-preta', tone: 'new', items: [
            { emoji: '🧊', title: 'Congela quando trava', text: 'Enquanto a sessão grava, os últimos 2 minutos de cada travada ficam guardados, com o que eles mostram.' },
            { emoji: '🆘', title: '"Travou agora!"', text: 'Botão na sessão ao vivo, item na bandeja e atalho Ctrl+Alt+F11, que funciona com o jogo na frente.' },
            { emoji: '🔍', title: 'O que ela reconhece', text: 'Memória da placa estourando, compositor do Windows pesando, áudio estalando por DPC, mouse em 8 kHz e shader recompilando depois de driver novo.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '📔', title: 'Ajustes pesados pelo Diário', text: 'O que foi mexido há pouco vira suspeito mais forte; assim o Cortex prova a causa mesmo com dezenas de ajustes possíveis.' },
            { emoji: '💽', title: 'Medição com o PC parado de verdade', text: 'A referência agora olha o disco também, não só o processador.' },
            { emoji: '♿', title: 'Menos movimento e teclado', text: 'Com "reduzir movimento", as transições do Cortex param; as setas andam pelas opções do pacto.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '💬', title: 'Chat no lugar', text: 'A conversa não passa mais por baixo dos botões da vigília, e o nome do modelo não sai cortado.' },
            { emoji: '⏱️', title: 'Sem travar por 2 s', text: '"Quem está usando mais agora" não trava mais o Nexo.' },
            { emoji: '🖥️', title: 'Recupera o vídeo', text: 'O Nexo volta a desenhar a janela quando o processo de vídeo cai depois da análise profunda.' },
            { emoji: '🧪', title: 'Um teste de cada vez', text: 'O laboratório do Cortex não começa junto com benchmark, análise profunda ou teste com reinício.' },
            { emoji: '🕯️', title: 'Santuário', text: 'O texto não sai mais em itálico.' }
          ] }
        ]
      },
      {
        version: '0.11.15', date: '2026-12-09', emoji: '🛡️', title: 'Laboratório profundo e Imunidade',
        tagline: 'O Cortex abre o Windows todo para testar, ganha mais IAs grátis, para de chutar e vigia o SSD, as telas azuis, os drivers e o calor.',
        sections: [
          { emoji: '📣', title: 'A quinta parte', tone: 'new', items: [
            { emoji: '🧩', title: 'Mais uma parte do Cortex', text: 'Esta é a quinta parte da atualização grande do Cortex, lançada em partes menores. As próximas vêm em seguida.' }
          ] },
          { emoji: '🧪', title: 'Laboratório profundo', tone: 'new', items: [
            { emoji: '🗝️', title: 'O Windows todo para testar', text: 'Ajustes do registro viram testes do Laboratório. Cada um guarda o valor de antes e volta sozinho se algo der errado; o que ganhar fica, com volta em um clique no Diário.' },
            { emoji: '🔁', title: 'Ajustes que pedem reinício', text: 'Serviços, rede e placa de vídeo: o Cortex prepara o teste, mas quem manda reiniciar é sempre você.' },
            { emoji: '🛡️', title: 'Abre como administrador', text: 'O Windows pede a permissão uma vez ao abrir, e os ajustes de sistema rodam sem perguntar de novo. Quem recusar usa o app normalmente.' },
            { emoji: '⚖️', title: 'Testes mais justos', text: 'Lados alternados, espera a temperatura voltar ao normal e só conta um ganho quando ele aparece com folga.' }
          ] },
          { emoji: '🤖', title: 'Mais IAs na Conversa', tone: 'new', items: [
            { emoji: '➕', title: 'Mais provedores grátis', text: 'NVIDIA NIM, Cloudflare Workers AI, Google AI Studio e Mistral entram depois do OpenRouter e do Groq, cada um com a sua chave cifrada neste PC.' },
            { emoji: '💻', title: 'IA no seu próprio PC', text: 'Ligue um llama.cpp que você já tenha rodando; ele fica no fim da fila.' },
            { emoji: '💳', title: 'Chaves pagas com teto', text: 'OpenAI e Google pagos só depois de todos os grátis e até o teto do mês que você escolher.' }
          ] },
          { emoji: '🧠', title: 'Raciocínio sem chute', tone: 'new', items: [
            { emoji: '🌡️', title: 'Sismógrafo da temperatura', text: 'Avisa quando o patamar da temperatura muda de verdade, não por um pico isolado.' },
            { emoji: '🎯', title: 'Placar de acerto', text: 'Antes de cada teste o Cortex diz a chance de acertar e depois confere. A Conversa ajusta a certeza a esse placar.' }
          ] },
          { emoji: '🩺', title: 'Imunidade, na sala Saúde', tone: 'new', items: [
            { emoji: '💾', title: 'Saúde do SSD', text: 'Desgaste, erros e temperatura do SSD NVMe, com a estimativa de fim da vida útil.' },
            { emoji: '🟦', title: 'Telas azuis explicadas', text: 'Qual driver causou, se foi hardware e se está se repetindo.' },
            { emoji: '🧰', title: 'Drivers e proteção', text: 'Drivers vulneráveis ou sem assinatura e o estado da proteção do Windows.' },
            { emoji: '🔥', title: 'Calor e clock', text: 'Por que o clock caiu e se a temperatura subiu ao longo das semanas (poeira ou pasta).' },
            { emoji: '🎮', title: 'Windows Update fora da partida', text: 'Avisa quando uma atualização está marcada para a hora em que você joga, com "Concluir antes de jogar" e "Adiar 2 horas".' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🏷️', title: 'Provedor à vista', text: 'A Conversa mostra por qual provedor veio cada resposta.' },
            { emoji: '💬', title: 'Avisos nos balões', text: 'Os avisos da Imunidade aparecem nos balões do Cortex, com o botão "Ver na sala Saúde".' },
            { emoji: '🔑', title: 'Administrador sem a tela do Windows', text: 'O Nexo fica em Arquivos de Programas e abre como administrador pelo atalho ou com o Windows, sem a tela de permissão. A troca de pasta pede a permissão uma vez e leva tudo junto.' },
            { emoji: '🧰', title: 'O instalador conserta o Nexo', text: 'Rodar o instalador de novo por cima grava os arquivos do app de novo. Seus dados e ajustes ficam.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '🚪', title: 'O Nexo voltou a abrir', text: 'A janela abre na hora e só então o Windows pede a permissão de administrador, na frente de tudo. Sem pedir de novo toda vez.' },
            { emoji: '🖱️', title: 'Atalho mostra a janela', text: 'Com o Nexo na bandeja como administrador, clicar no atalho volta a mostrar a janela.' },
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] }
        ]
      },
      {
        version: '0.11.14', date: '2026-12-08', emoji: '🌙', title: 'O Cortex ao vivo e sem interrupções',
        tagline: 'A Conversa responde ao vivo, o Cortex sabe a hora de falar (ou ficar quieto), ganha o Groq como segunda IA grátis e vai mais fundo na otimização.',
        sections: [
          { emoji: '📣', title: 'A quarta parte', tone: 'new', items: [
            { emoji: '🧩', title: 'Mais uma parte do Cortex', text: 'Esta é a quarta parte da atualização grande do Cortex, lançada em partes menores. As próximas vêm em seguida.' }
          ] },
          { emoji: '💬', title: 'Conversa', tone: 'new', items: [
            { emoji: '✍️', title: 'Respostas ao vivo', text: 'A resposta aparece palavra por palavra enquanto o Cortex escreve, com uma brasinha no fim do texto.' },
            { emoji: '🔁', title: 'Continua da mesma frase', text: 'Se o modelo grátis cair no meio, outro continua exatamente de onde parou, sem repetir e sem recomeçar.' },
            { emoji: '⚡', title: 'Groq, uma segunda IA grátis', text: 'Em Ajustes → Conexões, cole uma chave grátis do Groq. Ele entra quando o OpenRouter está ocupado ou sem cota, ou funciona sozinho. A chave fica cifrada neste PC.' }
          ] },
          { emoji: '✨', title: 'Novidades do Cortex', tone: 'new', items: [
            { emoji: '🤫', title: 'Modo "Sem interrupções"', text: 'Uma chave no topo do Cortex (ou peça na Conversa: "não me interrompa"). Ele guarda os pedidos e avisos e, ao desligar, mostra um resumo só daquele período.' },
            { emoji: '🕰️', title: 'Ele escolhe a hora de falar', text: 'Com jogo aberto ele espera; logo depois de fechar um jogo, espera 3 minutos; usando o PC em outra coisa, só o importante aparece.' },
            { emoji: '🔥', title: 'Modo extremo já ligado com a IA', text: 'Com a IA conectada, o Cortex testa também os ajustes arriscados sozinho, com o PC parado e as mesmas travas: tudo volta ao original e o que pede reinício espera você.' },
            { emoji: '🏆', title: 'Mantém o que ganhou', text: 'O modo extremo testa vários ajustes juntos; a combinação que vencer fica ativa como o plano "Nexo — Ajustado", com volta em um clique no Diário de alterações.' },
            { emoji: '🌐', title: 'Descobertas na internet', text: 'Uma vez por dia, com o PC parado, a IA procura dicas para o seu sistema e processador. Nada roda direto: o que o Laboratório sabe testar é medido antes, e você vê tudo em "Descobertas da IA na internet".' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🧠', title: 'Pensando antes de responder', text: 'Modelos que raciocinam mostram que estão pensando; o raciocínio fica escondido e fora do histórico.' },
            { emoji: '⏹️', title: 'Parar guarda o que já chegou', text: 'Parar no meio mantém a parte já escrita na conversa, em vez de apagar tudo.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '🖼️', title: 'Ícone certo na barra de tarefas', text: 'O ícone e o nome do Nexo voltam a aparecer certos na barra de tarefas do Windows, nítidos em qualquer tamanho.' },
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] }
        ]
      },
      {
        version: '0.11.13', date: '2026-12-08', emoji: '🧪', title: 'O Cortex mais autônomo',
        tagline: 'Com a IA conectada, o Cortex já começa testando sozinho, não tem mais teto de testes por dia e segue os seus pedidos na Conversa.',
        sections: [
          { emoji: '📣', title: 'A terceira parte', tone: 'new', items: [
            { emoji: '🧩', title: 'Mais uma parte do Cortex', text: 'Esta é a terceira parte da atualização grande do Cortex, lançada em partes menores. As próximas vêm em seguida.' }
          ] },
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '🤖', title: 'Começa testando sozinho com a IA', text: 'Com a IA na nuvem conectada, o modo recomendado vira "Testar sozinho com o PC parado" e já vale antes de você escolher. Sem IA, ele só observa. Dá para trocar quando quiser.' },
            { emoji: '🧪', title: 'Sem limite diário de testes', text: 'O contador mostra quantos testes rodaram de fato hoje; cada um ainda passa pelas mesmas travas de segurança.' },
            { emoji: '💬', title: 'Peça na Conversa', text: 'Diga "pode continuar testando mesmo eu usando o PC" e ele testa com você no PC; "espere o PC ficar parado" volta ao normal. Jogo, bateria, calor e programas pesados continuam parando os testes.' },
            { emoji: '📏', title: 'Mais formas de medir', text: 'Latência da memória e gravação no disco, além de testes de quadros, latência e timer no Linux.' }
          ] },
          { emoji: '🎨', title: 'Visual', tone: 'up', items: [
            { emoji: '🌸', title: 'Campo do Sonho mais vivo', text: 'Flores que acendem e apagam devagar e grãos de luz dourados e ciano em três profundidades.' },
            { emoji: '✒️', title: 'Fonte nova no Cortex', text: 'O texto do Cortex usa a Alegreya Sans, que combina com os títulos e continua fácil de ler.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🪟', title: 'Janelas que cabem na tela', text: 'O Nexo abre maximizado e ajusta janelas auxiliares e pop-ups à área disponível. Conteúdo longo rola dentro da janela, sem cortar os botões.' },
            { emoji: '🔄', title: 'Atualizações e conta mais automáticas', text: 'O app procura atualizações ao abrir e a cada cinco minutos. Com a sincronização ligada, conectar a conta atualiza os dados sem outro clique.' },
            { emoji: '🌍', title: 'Escolha o idioma no instalador', text: 'Escolha um dos dez idiomas como preferência inicial. Algumas áreas já estão traduzidas; a tradução completa fica para uma próxima atualização.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '🗑️', title: 'Desinstalação abre o desinstalador', text: 'O botão abre o desinstalador do Windows e espera a conclusão; se você cancelar, o Nexo continua instalado.' },
            { emoji: '🧹', title: 'Medições canceladas sem susto', text: 'Parar uma medição não aparece mais como falha, e o teste de disco nunca sobrescreve um arquivo e sempre apaga o dele.' },
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] }
        ]
      },
      {
        version: '0.11.12', date: '2026-12-08', emoji: '🎮', title: 'Login Steam mais confiável',
        tagline: 'Se o navegador não abrir durante o login Steam, o Nexo avisa na hora em vez de deixar a tentativa esperando.',
        sections: [
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '🌐', title: 'Login Steam sem espera desnecessária', text: 'Se o navegador não puder abrir, o Nexo encerra a tentativa e mostra o erro na hora; antes, ela podia ficar esperando até cinco minutos.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] }
        ]
      },
      {
        version: '0.11.11', date: '2026-12-04', emoji: '💬', title: 'A sala Conversa',
        tagline: 'Converse com o Cortex: pergunte sobre lentidões, travadas, as peças do PC ou o que ele já investigou.',
        sections: [
          { emoji: '📣', title: 'O resto da segunda parte', tone: 'new', items: [
            { emoji: '🧩', title: 'Completa a segunda parte', text: 'A sala Conversa era para ter vindo junto com a 0.11.10, a segunda parte da atualização do Cortex. Ela chega agora e completa essa parte.' }
          ] },
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '💬', title: 'Converse com o Cortex', text: 'Na nova sala Conversa, ele responde com o que sabe deste PC e diz quando algo é só suspeita. Por enquanto ele só conversa: mudar algo continua pelos botões do Nexo.' },
            { emoji: '🗂️', title: 'Várias conversas', text: 'Nova conversa, busca, renomear e apagar. Em cada resposta: copiar, 👍/👎 e gerar de novo.' },
            { emoji: '🌌', title: 'O Campo do Sonho', text: 'Um cenário novo com flores que brilham, vagalumes e estrelas cadentes, e as cores do Cortex passam para tons de luar.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🔤', title: 'Mais fácil de ler', text: 'A letra de livro de histórias ficou só nos títulos e nos pensamentos do Cortex; o resto usa a fonte normal do app.' },
            { emoji: '🛡️', title: 'Privacidade', text: 'O botão de olho mostra o que vai junto com cada pergunta. As conversas ficam só no PC.' },
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] }
        ]
      },
      {
        version: '0.11.10', date: '2026-12-04', emoji: '🌉', title: 'A ponte para a IA',
        tagline: 'A segunda parte da atualização do Cortex: uma conexão opcional com uma IA na nuvem, sempre no melhor modelo grátis, e um Cortex mais seguro.',
        sections: [
          { emoji: '📣', title: 'Segunda parte', tone: 'new', items: [
            { emoji: '🧩', title: 'A série do Cortex continua', text: 'Esta é a segunda parte da atualização grande do Cortex, que estou lançando em partes menores. Ela prepara o terreno para a IA e corrige o que apareceu depois da primeira.' }
          ] },
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '☁️', title: 'IA na nuvem (opcional)', text: 'Em Ajustes → Conexões, conecte a sua própria conta do OpenRouter pelo navegador ou colando uma chave. A chave fica cifrada neste PC.' },
            { emoji: '🏆', title: 'Sempre o melhor modelo grátis', text: 'O Nexo escolhe o modelo grátis mais capaz, mostra por quê e confere a cada uso se ele continua grátis. Se deixar de ser, troca e avisa.' },
            { emoji: '⏳', title: 'Cota grátis à vista', text: 'Quantas perguntas grátis já foram usadas hoje, e a hora em que a cota volta. Modelo lotado? Ele passa para o próximo sem gastar a cota à toa.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🧪', title: '"Testar agora" mais seguro', text: 'Abrir um jogo ou tirar da tomada corta o teste na hora e o ajuste volta ao original. Mexer no mouse não corta mais.' },
            { emoji: '🛡️', title: 'Privacidade', text: 'Antes de qualquer texto sair do PC, somem nome de usuário, pastas pessoais, e-mails, chaves, IPs e endereços MAC.' },
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '💤', title: 'Sem ficar preso no modo pesado', text: 'Se o sistema não disser há quanto tempo o PC está parado, o Cortex volta ao modo leve em vez de ficar preso.' },
            { emoji: '🐧', title: 'Disco no Linux', text: 'O uso do disco do sistema aparece com NVMe sem partição, LVM e disco criptografado.' },
            { emoji: '♿', title: 'Acessibilidade', text: 'Efeitos decorativos escondidos dos leitores de tela, e a vigília respeita "reduzir movimento".' }
          ] }
        ]
      },
      {
        version: '0.11.9', date: '2026-12-03', emoji: '🏛️', title: 'As salas do Cortex',
        tagline: 'A primeira parte de uma atualização grande: o Cortex virou o coração do Nexo, com salas, câmaras e uma vigília que mostra o que ele está fazendo.',
        sections: [
          { emoji: '📣', title: 'Uma atualização em partes', tone: 'new', items: [
            { emoji: '🧩', title: 'Esta é a primeira parte', text: 'Eu estava planejando uma atualização grande para melhorar o Cortex e as funções dele. Em vez de esperar tudo ficar pronto, resolvi lançar em partes menores, e esta é a primeira. As próximas vêm em seguida.' }
          ] },
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '🏛️', title: 'As salas do Cortex', text: 'Análise e otimização, Sessões, Laboratório (antiga Otimização extrema) e Saúde (antiga Manutenção) agora são salas do Cortex. Os caminhos antigos levam direto para a sala certa.' },
            { emoji: '🌌', title: 'Câmaras e a vigília', text: 'Cada sala tem o próprio cenário, que se mexe com o mouse, e uma linha dizendo o que o Cortex está fazendo. Na lateral, lanternas acendem com o que ele está fazendo ou vigiando.' },
            { emoji: '🔭', title: 'Análise sozinho, com cuidado', text: 'O Cortex roda a análise profunda sozinho, no máximo 1 vez por dia, só com o PC livre, na tomada e sem jogo. O que ele acha vira pista, e os ajustes de energia de risco baixo são provados antes de ele recomendar.' },
            { emoji: '⚗️', title: 'Modo extremo dentro do Cortex', text: 'Na sala Laboratório, uma chave desligada por padrão libera testes de risco moderado e alto, com ponto de restauração e as travas de sempre.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '📜', title: 'Sessões que não se perdem', text: 'Cada sessão fica para sempre na memória do Cortex, sem o limite de 10. Uma sessão com problema de verdade pode abrir uma investigação.' },
            { emoji: '🕯️', title: 'Saúde do PC', text: 'Otimizar unidade e verificar arquivos do sistema viraram habilidades do Cortex. Quando precisa de administrador, ele pede para você aprovar em vez de abrir a janela sozinho.' },
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '⏱️', title: 'Teste que sempre termina', text: 'Um teste de desempenho que travava no meio não fica mais "em andamento" para sempre.' },
            { emoji: '🖋️', title: 'Visual do Cortex', text: 'Sem letras soltas nos títulos, ícones na lista de testes, texto numa letra mais legível e página mais larga em telas grandes.' }
          ] }
        ]
      },
      {
        version: '0.11.8', date: '2026-11-25', emoji: '🔎', title: 'Um Cortex mais esperto',
        tagline: 'Depois do primeiro teste de campo, o Cortex só investiga o que é problema e testa de verdade com o PC parado.',
        sections: [
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🎯', title: 'Só o que é problema', text: 'A carga do próprio jogo e curiosidades do tipo "a placa de vídeo sobe quando o processador sobe" não viram mais investigação. As antigas são arquivadas como "não é problema", sem apagar nada.' },
            { emoji: '🧪', title: 'Testa de verdade com o PC parado', text: 'Enquanto espera um problema repetir, o Cortex já roda os testes que ajudam e faz todas as medidas de referência.' },
            { emoji: '⏳', title: 'Adia em vez de desistir', text: 'Com o PC quente, na bateria ou ocupado, o teste fica para depois (no máximo 3 vezes por dia), sem encher o diário de "Adiado".' },
            { emoji: '🎮', title: 'Lembra dos seus jogos', text: 'O Cortex guarda os jogos que viu mesmo depois de fechar o app, e os sinais ganharam nomes certos, como "Temperatura mais alta do PC".' },
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] }
        ]
      },
      {
        version: '0.11.7', date: '2026-11-25', emoji: '🧠', title: 'Cortex, o cérebro novo do Nexo',
        tagline: 'Uma memória que nunca esquece e um detetive que investiga o que deixa o seu PC lento, dizendo só o que testou.',
        sections: [
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '🧠', title: 'Cortex', text: 'O cérebro novo do Nexo, com página própria no menu lateral. Ele guarda como o seu PC se comporta, percebe travadas e quedas de desempenho e investiga a causa com hipóteses e testes. A memória fica só neste PC.' },
            { emoji: '🔍', title: 'Diário de investigações', text: 'Cada investigação vira uma pergunta, com as hipóteses, os testes, as provas e o que o Cortex pensou. Ele conclui com honestidade: suspeita, apoiada por teste ou "não achei".' },
            { emoji: '🌙', title: 'Leve enquanto você joga', text: 'Enquanto você usa o PC, o Cortex só observa de leve. Investiga a fundo só com o PC parado e sem jogo aberto, e volta ao leve na hora em que você volta.' },
            { emoji: '📚', title: 'A Biblioteca da Memória', text: 'A página do Cortex tem um cenário em camadas que se mexe com o mouse, um globo que pulsa quando ele pensa e criaturas que ganham cor quando uma causa é provada. Inspirada em Hollow Knight: Silksong.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🎚️', title: 'Você escolhe até onde ele vai', text: 'Só observar, Pedir antes de testar ou Testar sozinho com o PC parado (só risco baixo, no máximo 3 por dia, sempre voltando ao original). Os testes aparecem no Diário de alterações.' },
            { emoji: '🎨', title: 'Barra lateral no tom de cada página', text: 'O Cortex em tinta e ouro, os Ajustes com a luz de vela do Santuário e a Otimização extrema em vermelho, com transição suave.' },
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] }
        ]
      },
      {
        version: '0.11.6', date: '2026-11-18', emoji: '🏮', title: 'Drivers sem janelas e o Santuário',
        tagline: 'Os drivers agora baixam e instalam sozinhos, sem abrir janelas. E os Ajustes viraram o Santuário: um salão de lanternas desenhado a pena.',
        sections: [
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '⬇️', title: 'Baixar e instalar, sem janelas', text: 'Um clique baixa do site oficial, confere a assinatura e instala sozinho, recusando a telemetria onde dá. Na NVIDIA vai só o driver, sem o NVIDIA App. A chave "Instalar sem janelas" desliga.' },
            { emoji: '🔴', title: 'AMD com um clique', text: 'O botão "Instalar o mais novo da AMD" usa o instalador oficial da AMD e instala sem janela. Placa de vídeo sem driver agora é reconhecida pelo código da peça.' },
            { emoji: '🔄', title: 'Atualizar tudo e backup', text: 'Instala todas as atualizações na ordem certa, com ponto de restauração antes, e guarda um backup dos drivers para restaurar quando precisar.' },
            { emoji: '🌌', title: 'Constelação dos drivers', text: 'O topo da página de Drivers virou um céu, com uma estrela por driver. Tem também busca, filtro do que precisa de atenção, histórico de versões e "Bom para os seus jogos" na NVIDIA.' },
            { emoji: '🏮', title: 'Ajustes: o Santuário', text: 'Um salão de fantasia sombria desenhado a pena, com lanternas, sinos, runas e brasas. Arte própria do Nexo, no clima de fantasia sombria desenhada à mão.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🔎', title: 'Achar qualquer ajuste', text: 'Barra fixa com as seções e uma busca de ajustes, também pelo Ctrl+K. Cada mudança tem "Desfazer" e cada seção, "Restaurar o padrão".' },
            { emoji: '🪄', title: 'Encantos', text: 'Três jeitos prontos de deixar o Nexo, com um toque: Espetáculo, Modo jogo e Vela baixa. Na bateria ou jogando, o Nexo fica leve sozinho e volta depois.' },
            { emoji: '🕯️', title: 'Mapa da privacidade e cópia dos ajustes', text: 'Uma lanterna com um fio para cada lugar que pode receber dados, e um arquivo para guardar e trazer de volta os seus ajustes.' },
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] }
        ]
      },
      {
        version: '0.11.5', date: '2026-11-18', emoji: '🏭', title: 'Drivers do fabricante do seu PC',
        tagline: 'A página de Drivers conhece o seu PC pelo modelo exato e baixa os pacotes oficiais do fabricante dele com um clique. E parou de chutar.',
        sections: [
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '🏭', title: 'Drivers do fabricante do seu PC', text: 'O Nexo identifica o modelo exato do seu PC e lê a lista oficial de drivers da Dell, HP, Lenovo e ASUS/ROG. Cada pacote que serve para uma peça vira um cartão "Pacote oficial" com o botão Baixar.' },
            { emoji: '🧬', title: 'BIOS nova só como aviso', text: 'Quando sai uma BIOS nova, o quadro do PC avisa e leva à página de suporte. O Nexo nunca baixa BIOS, e o vídeo continua sempre com NVIDIA, AMD ou Intel.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🎯', title: 'Sem chute', text: 'Quando o fabricante não publica a versão mais recente, o cartão diz "Confira no site" em vez de adivinhar pela idade do driver. O topo da página conta só o que o Nexo sabe.' },
            { emoji: '🛡️', title: 'Instalação mais segura', text: 'Listas e pacotes só do fabricante, assinados e por HTTPS; o Nexo confere que o arquivo instalado é o mesmo que baixou e cria o ponto de restauração só depois de conferir o pacote.' },
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] }
        ]
      },
      {
        version: '0.11.4', date: '2026-11-18', emoji: '🌸', title: 'Flores, código aberto e drivers com um clique',
        tagline: 'O Nexo agora é código aberto e baixa o driver oficial certo para o seu PC com um clique. E o fundo virou um campo de flores azuis sob o céu do Nexo.',
        sections: [
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '⬇️', title: 'Drivers com um clique', text: 'O Nexo baixa o driver oficial certo para o seu PC (NVIDIA, Visual C++, DirectX e .NET), com barra de progresso e fila, confere a assinatura do fabricante e abre o instalador oficial, com ponto de restauração opcional numa chave no topo da página.' },
            { emoji: '📊', title: 'Contagem de uso anônima', text: 'Agora dá para saber quantas pessoas usam o Nexo, sem nada pessoal: só um "este PC abriu hoje" por dia, com um código embaralhado. Você pode desligar em Ajustes > Privacidade e dados.' },
            { emoji: '🌸', title: 'Fundo novo, animado', text: 'Um campo de flores azuis que brilham sob o céu do Nexo, com capim balançando, pétalas no vento e vaga-lumes. Pausa com o app fora de foco e fica parado no Modo Leve, com movimento reduzido ou com um papel de parede seu.' },
            { emoji: '💙', title: 'O Nexo agora é código aberto', text: 'O código do Nexo é livre, sob a licença GPL-3.0: qualquer pessoa pode ler, estudar e ajudar a melhorar.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🐞', title: 'Relatórios de erro opcionais', text: 'Continuam ligados por padrão, mas agora dá para desligar em Ajustes > Privacidade e dados.' },
            { emoji: '🛰️', title: 'Vigias de erro', text: 'O Nexo agora avisa o criador também quando algo funciona de um jeito estranho, sem nada pessoal, para corrigir antes que vire erro. Vai junto dos relatórios de erro, que dá para desligar em Ajustes.' },
            { emoji: '🔏', title: 'Assinatura digital a caminho', text: 'A assinatura do Nexo já foi pedida e chega numa atualização futura. Até lá, o Windows pode avisar ao instalar; as notas da versão explicam como abrir.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '🗺️', title: 'Mapa do sistema', text: 'Não dá mais erro ao trocar de tela.' },
            { emoji: '🎮', title: 'Segundo plano durante os jogos', text: 'O cartão em Sessões voltou a funcionar.' },
            { emoji: '🐧', title: 'Ver processos no Linux', text: 'Abre o monitor do sistema da sua área de trabalho; sem nenhum instalado, avisa em vez de dar erro.' }
          ] }
        ]
      },
      {
        version: '0.11.3', date: '2026-11-12', emoji: '🌌', title: 'Análise e otimização',
        tagline: 'O Nexo agora resolve o que encontra: verificação completa de 10 minutos, um botão para cada problema, otimização que mede e desfaz o que piorar e a página de Drivers.',
        sections: [
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '🧭', title: 'Análise e otimização numa tela só', text: 'A análise encontra, explica e resolve: cada achado que pede ação tem um botão (ajuste automático, BIOS guiada com reinício direto nela, driver oficial, rede, passo a passo).' },
            { emoji: '🔬', title: 'Verificação completa', text: 'No mínimo 10 minutos testando de verdade: estabilidade da memória, placa de vídeo sob carga, gravação no disco, drivers, 30 dias de eventos com o código de cada tela azul, um minuto de rede, o que roda por trás e carga no processador.' },
            { emoji: '🕵️', title: 'Causa provável', text: 'Com tela azul, desligamento ou travada, o Nexo cruza as pistas de todas as etapas e diz o que mais provavelmente causa (memória, placa de vídeo, driver, disco, processador, fonte ou calor), por quê e o que fazer.' },
            { emoji: '🚀', title: 'Otimizar este PC', text: 'Monta um plano para este PC (jogo escolhido, rede, energia, o que abre com o Windows e o sistema), aplica tudo com uma permissão só, mede antes e depois e desfaz sozinho o que piorar. O que só vale depois de reiniciar é conferido quando você reinicia.' },
            { emoji: '🧩', title: 'Página de Drivers', text: 'Cada driver do PC com o ícone oficial do fabricante, para que serve, a versão instalada e a mais recente, e o botão para o site oficial. Também o que os jogos usam: Visual C++, DirectX 9, .NET, Vulkan e PhysX. Nunca pelo Windows Update.' },
            { emoji: '🌠', title: 'O espaço inteiro', text: 'A Análise vira o espaço: céu animado em Full HD ou 4K (estrelas cintilando, nebulosa, aurora, estrelas cadentes), constelações de verdade e estrelas de quatro pontas. Para no Modo Leve e com movimento reduzido.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🧹', title: 'Manutenção reúne tudo', text: 'Limpeza segura, plano de energia e o que abre com o sistema agora ficam em Manutenção.' },
            { emoji: '🎯', title: 'Ping por jogo', text: 'A otimização acha o jogo (o Roblox inclusive, pela pasta de versões) e cuida da prioridade, da placa de vídeo certa em notebook e da prioridade dos pacotes de rede dele.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '🔗', title: 'Link da Intel', text: 'O botão do assistente de drivers da Intel não abria a página.' }
          ] }
        ]
      },
      {
        version: '0.11.2', date: '2026-11-11', emoji: '🔭', title: 'Análise profunda',
        tagline: 'O Nexo entende o seu PC peça por peça, vê o que pesa por trás do jogo e monta um plano feito para a sua máquina.',
        sections: [
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '🔭', title: 'Análise profunda', text: 'Em Análise: no mínimo 60 segundos (mais, quando precisa) olhando o PC a fundo. Lê as peças, 30 dias de eventos do sistema, o que roda por trás e faz um teste de carga curto. Não muda nada no PC e dá para deixar um jogo aberto.' },
            { emoji: '🧩', title: 'Cada peça entendida, não só listada', text: 'O chipset da placa-mãe e o que ele permite, a geração do processador e o caminho de upgrade do soquete, a velocidade de cada pente pelo código dele, o link da placa de vídeo e do SSD, a porta e a taxa do monitor.' },
            { emoji: '🎮', title: 'O que pesa por trás do jogo', text: 'O jogo, os launchers (Steam, Epic, Riot…) e o próprio Nexo ficam de fora da conta: a lista mostra o que atrapalha por trás deles, com o tipo de cada programa e o que fazer.' },
            { emoji: '🗺️', title: 'Um plano para este PC', text: 'O que fazer na BIOS, o que o laboratório testa e mede neste PC e o que acompanhar, montado a partir das peças. Cada nova análise compara com a anterior.' },
            { emoji: '🌌', title: 'A constelação do seu PC', text: 'Cada peça é uma estrela que acende e ganha o nome quando é examinada. No fim, a carta celeste do PC mostra a nota, o que já está certo e onde há algo para ajustar.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🔎', title: 'Reconhece muito mais peças', text: 'Do Core 2 ao Core Ultra, Ryzen, Xeon de placas X79/X99, Steam Deck e Snapdragon; placas de vídeo de jogo, de estação de trabalho e integradas; chipsets, pentes de memória, SSDs, HDs e placas de rede de dezenas de marcas.' },
            { emoji: '⚡', title: 'A análise de antes continua', text: 'O botão "Rápida" mede os programas na hora, como antes.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '📏', title: 'Medição de desempenho mais justa', text: 'O teste do plano de energia agora alterna os dois planos (o aquecimento do processador pesa igual dos dois lados), e o laboratório não chama de "piorou" um ajuste com ganho total positivo.' },
            { emoji: '🧪', title: 'Tabela do laboratório', text: 'Quatro colunas dos resultados mostravam "undefined" no lugar do nome do teste.' }
          ] }
        ]
      },
      {
        version: '0.11.1', date: '2026-11-10', emoji: '🛡️', title: 'Revisão completa',
        tagline: 'Medições mais honestas, o modo extremo sem alarme falso, relatórios de erro sempre ligados e o app mais seguro de ponta a ponta.',
        sections: [
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '🧭', title: 'O que limita o seu PC', text: 'As sessões gravadas dizem o que segurou o PC: o processador, um núcleo só, a placa de vídeo (e se foi energia, calor, memória de vídeo cheia ou clock baixo), a memória ou um limite de quadros. GPU em 100% com clock baixo não é mais "falta de placa".' },
            { emoji: '🐞', title: 'Relatórios de erro sempre ligados', text: 'Os erros do app vão sempre para o criador corrigir, com os últimos passos antes de cada um e sem o seu nome de usuário, as suas pastas ou o que você digitou. Só os erros de depois desta atualização. A telemetria continua opcional.' },
            { emoji: '📧', title: 'O seu e-mail, do seu jeito', text: 'Com a conta Google entrada no Nexo, o e-mail vai junto para o criador avisar quando corrigir. Desmarcar em Ajustes > Privacidade e dados tira o e-mail também dos relatórios que já foram.' },
            { emoji: '📊', title: 'Telemetria do dia em curso', text: 'Com a telemetria ligada, o resumo de hoje vai parcial (no máximo a cada 3 horas) e o completo o substitui quando o dia acaba. Continua anônimo.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🌡️', title: 'Leituras que não congelam', text: 'Com um jogo na frente, temperatura, clock e placa de vídeo continuam atualizando, e uma leitura velha não entra no histórico como se fosse de agora.' },
            { emoji: '🎞️', title: 'FPS da sessão inteira', text: 'Sessões longas são medidas até o fim (antes, só os primeiros minutos), e o "1% baixo" é a média do pior 1%, como no CapFrameX.' },
            { emoji: '🎯', title: 'Jogos com anticheat', text: 'Jogo em tela cheia com o caminho protegido agora é reconhecido, e a sessão automática começa em uns 3 segundos.' },
            { emoji: '🧠', title: 'Aprendizado que não volta atrás', text: 'O aprendizado é salvo antes do histórico, e um turbo de um núcleo só não vira mais a régua do clock.' },
            { emoji: '🔒', title: 'Mais seguro', text: 'O app inteiro passou por uma revisão de segurança: os programas do Windows são chamados sempre pelo caminho oficial, as telas não rodam nenhum código de fora do Nexo e o login com o Google tem prazo e vale uma vez só.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '🧪', title: 'Modo extremo não aborta no começo', text: 'Cada ajuste é comparado com a temperatura normal do mesmo teste no plano original. Antes, o próprio aquecimento contava como culpa do ajuste e o teste parava sem ter mudado nada.' },
            { emoji: '⚠️', title: 'Erro do Windows no ajuste certo', text: 'No modo extremo, só conta o erro que aconteceu durante o teste daquele ajuste; um erro antigo não culpa o ajuste seguinte.' },
            { emoji: '📈', title: 'Placa de vídeo no limite de verdade', text: 'A carga da placa é a do núcleo 3D, não a do decodificador de vídeo ou da memória dela.' },
            { emoji: '💾', title: 'Um segundo de memória alta', text: 'Um pico de 1 segundo de RAM não marca mais a sessão inteira como "memória no limite".' },
            { emoji: '📝', title: 'Registro de erros', text: 'Conta todas as ocorrências, não passa do tamanho limite e "Apagar" só diz que apagou quando apagou.' }
          ] }
        ]
      },
      {
        version: '0.11.0', date: '2026-11-07', emoji: '🪐', title: 'Mais espaço e mais leve',
        tagline: 'Entrar com a Steam, diagnóstico de rede, recursos em grupos e o céu bem mais leve na placa de vídeo.',
        sections: [
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '🎮', title: 'Entrar com a Steam', text: 'Login oficial da Steam, sem senha no Nexo e sem precisar de chave: jogos da conta, tempo de jogo e conquistas, mesmo sem a Steam instalada. Em Ajustes > Contas e conexões.' },
            { emoji: '🌐', title: 'Internet lenta? Diagnóstico de rede', text: 'Em Manutenção: mede o DNS, o IPv6, o proxy, o cabo e um site de verdade, e sugere a correção (como trocar o DNS), com volta pelo Diário.' },
            { emoji: '🗂️', title: 'Recursos em grupos', text: 'Fixados, Leituras, Ferramentas e Ações, cada grupo com duas linhas e um "ver mais". Cartões maiores, com mais respiro.' },
            { emoji: '🔄', title: 'Cor e céu viajam entre PCs', text: 'A sincronização agora leva a cor de destaque e as opções do céu junto das preferências.' },
            { emoji: '📊', title: 'Telemetria mais útil', text: 'O resumo do dia agora chega completo, depois que o dia acaba, e ajuda a achar o que falha e o que pesa. Sempre anônima e opcional; a lista está em Política completa.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🎮', title: 'Bem mais leve na placa de vídeo', text: 'A aurora, o anel do índice e outros detalhes animados agora andam junto com o céu, a no máximo 30 quadros, e os cartões não usam mais desfoque próprio. Numa placa integrada, o modo Completo pesava uns 30% de uso.' },
            { emoji: '🌙', title: 'Mapa do sistema descansa', text: 'Com outro app na frente, o mapa do Início para de girar, como o resto do céu.' },
            { emoji: '🧮', title: 'Programas somados', text: '"Programa que mais pesa" e "Quem mais ocupa memória" somam os processos de mesmo nome (o Chrome e o Discord abrem vários).' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '💾', title: 'Memória no Hardware', text: 'A memória aparecia como "12 B" em vez de 12 GB, e alguns sensores apareciam como "SmallData".' },
            { emoji: '📉', title: 'Memória livre', text: 'A barra mostrava a parte usada; agora mostra a livre, com a porcentagem.' },
            { emoji: '🧷', title: 'Alterações ativas', text: 'Esvaziar a Lixeira e limpar temporários não contam mais como alteração ativa (não há o que desfazer).' },
            { emoji: '➖', title: 'Sem "-0,0"', text: 'Tendências quase paradas aparecem como 0,0.' }
          ] }
        ]
      },
      {
        version: '0.10.0', date: '2026-11-07', emoji: '🌌', title: 'Noite viva',
        tagline: 'O Nexo ganhou vida: céu animado, cores à sua escolha e mais de 370 recursos novos espalhados pelas telas.',
        sections: [
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '🌠', title: 'Céu vivo', text: 'Estrelas que piscam, estrelas cadentes e, de vez em quando, uma chuva de meteoros. Clique duas vezes no céu vazio para soltar uma.' },
            { emoji: '🪲', title: 'Vagalumes', text: 'Luzinhas que vagam perto das flores e chegam perto do mouse. Dá para desligar ou mudar a quantidade em Ajustes.' },
            { emoji: '🎨', title: 'Sete cores de destaque', text: 'Estrela, Nebulosa, Meteoro, Aurora, Vagalume, Brasa e Lua: o neon do app inteiro muda junto.' },
            { emoji: '🧩', title: 'Mais de 30 recursos em cada tela', text: 'Leituras, ferramentas e atalhos novos no fim de cada uma das 12 telas, com busca, filtros e estrela para fixar os favoritos.' },
            { emoji: '🕰️', title: 'Céu que acompanha a hora', text: 'Anoitecer, madrugada e amanhecer mudam o tom do fundo.' },
            { emoji: '📰', title: 'Esta janela!', text: 'Toda atualização agora mostra o que mudou. Você pode reabrir em Atualizações.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '🪟', title: 'Interface repaginada', text: 'Vidro mais profundo, títulos com brilho, botões novos e uma barra lateral com neon.' },
            { emoji: '🚀', title: 'Leve de verdade', text: 'O céu desenha no máximo 30 quadros por segundo, para com o app fora de foco e se ajusta sozinho em PCs mais fracos.' }
          ] }
        ]
      },
      {
        version: '0.9.0', date: '2026-11-06', emoji: '☁️', title: 'Servidor do Nexo',
        tagline: 'Sincronização entre PCs com o seu login do Google, relatórios de erro e telemetria diária. Tudo opcional.',
        sections: [
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '🔄', title: 'Sincronização entre PCs', text: 'Cada PC guarda uma cópia criptografada; você escolhe de qual PC e o que trazer.' },
            { emoji: '🐞', title: 'Relatórios de erro', text: 'Agrupados, sem o seu nome de usuário nem as suas pastas. O e-mail vai só se você quiser.' },
            { emoji: '📊', title: 'Telemetria diária', text: 'Anônima, uma vez por dia, desligada por padrão.' },
            { emoji: '📝', title: 'Registro de erros', text: 'Em Ajustes: veja, copie e apague o que deu errado no app.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '🔑', title: 'Login com Google', text: 'As versões publicadas saíam sem a configuração do Google. Agora funciona direto.' }
          ] }
        ]
      },
      {
        version: '0.8.1', date: '2026-11-05', emoji: '🩹', title: 'Correções',
        tagline: 'Temperaturas, laboratório, Atlas, Manutenção e notas da atualização.',
        sections: [
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '🌡️', title: 'Limites do SSD', text: 'Os limites de aviso e crítico apareciam como temperatura. Agora aparecem como "Limite (fixo)".' },
            { emoji: '🧪', title: 'Laboratório', text: 'A conferência conta só o que vale no seu processador.' },
            { emoji: '🗺️', title: 'Atlas', text: 'Com os grupos novos do laboratório, o Raio-X e o teste com reinício.' },
            { emoji: '💽', title: 'Manutenção', text: 'Mostra a temperatura e o tipo do disco.' }
          ] }
        ]
      },
      {
        version: '0.8.0', date: '2026-11-04', emoji: '🔬', title: 'Raio-X e teste com reinício',
        tagline: '109 configurações do Windows lidas e explicadas, e testes que atravessam reinícios.',
        sections: [
          { emoji: '✨', title: 'Novidades', tone: 'new', items: [
            { emoji: '🩻', title: 'Raio-X do PC', text: '109 configurações com o valor atual, o padrão do Windows e o que muda, com reversão pelo Diário.' },
            { emoji: '🔁', title: 'Teste com reinício', text: 'Mede ajustes que só valem depois de reiniciar, alternando A e B.' }
          ] }
        ]
      }
    ]
  };
})(typeof window !== 'undefined' ? window : globalThis);
