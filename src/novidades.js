/*
 * Novidades de cada versão, para a janela que abre uma vez depois de atualizar (src/view-novidades.js).
 * A versão mais nova vem primeiro. Toda versão publicada precisa de uma entrada aqui (o teste confere).
 * É para quem USA o Nexo: só o que muda para a pessoa. Bastidores do criador (painel do criador, testes, ferramentas de
 * análise do código, servidor por dentro) ficam no CHANGELOG, não aqui (o teste também confere).
 * As versões mais antigas ficam em src/novidades/ (uma parte por faixa de versões) e entram no fim da lista.
 */
(function (root) {
  const antigas = ['0.11.4-a-0.11.11', '0.8.0-a-0.11.3'].flatMap((nome) => (root.NexoPartes || {})[`novidades/${nome}`] || []);
  root.NexoNovidades = {
    versions: [
      {
        version: '0.11.17', date: '2026-12-16', emoji: '🦾', title: 'O Cortex que põe a mão na massa',
        tagline: 'A Conversa controla o app e o PC, o Nexo fala 10 idiomas, sincroniza criptografado entre seus PCs e escolhe a IA certa para cada pedido.',
        sections: [
          { emoji: '📣', title: 'A sétima parte', tone: 'new', items: [
            { emoji: '🧩', title: 'Mais uma parte do Cortex', text: 'Esta é a sétima parte da atualização grande do Cortex, lançada em partes menores. As próximas vêm em seguida.' }
          ] },
          { emoji: '🦾', title: 'A Conversa no comando', tone: 'new', items: [
            { emoji: '🗣️', title: 'Peça e ela faz', text: '"Testa o disco", "verifica a Imunidade", "diagnostica a rede": a IA faz e mostra um cartão com o resultado medido. O que mexe em algo pede confirmação e ganha Desfazer.' },
            { emoji: '🖥️', title: 'Jarvis do PC', text: 'Abrir site, pasta ou programa, trazer uma janela para a frente, volume, brilho, plano de energia e fechar programas, sempre com confirmação e tudo no Diário.' },
            { emoji: '🏠', title: 'A Conversa abre o Cortex', text: 'Ela virou a primeira sala, com uma barra ao vivo: ritmo, teste rodando, permissão e atalhos para as outras salas.' },
            { emoji: '🔬', title: 'Medições novas criadas pela IA', text: 'Quando os testes do catálogo não separam duas explicações, a IA cria uma medição nova (só leitura e testes) e o Cortex roda com o PC parado.' },
            { emoji: '🌍', title: 'Biblioteca Global de Métodos', text: 'Os métodos que resolveram casos podem ser compartilhados de forma anônima (só com "Ajudar a melhorar o Nexo" ligado), e cada Nexo baixa os melhores para o hardware dele.' }
          ] },
          { emoji: '🧭', title: 'A IA certa para cada pedido', tone: 'new', items: [
            { emoji: '🎯', title: 'Escolhe o modelo sozinho', text: 'Comando vai para o modelo grátis mais rápido; causa raiz vai para o que pensa melhor. Ele mede cada resposta e aprende com o uso.' },
            { emoji: '🛑', title: 'Nada de esbarrar no limite', text: 'O Nexo lê a cota que sobra e guarda para a Conversa; quando um provedor lota, troca de modelo na hora.' },
            { emoji: '🩻', title: 'Raio-X do Leque de IAs', text: 'Em Ajustes, IA na nuvem: no que cada modelo é forte, o tempo até a primeira palavra, os acertos, a cota e o porquê da última escolha.' },
            { emoji: '🔐', title: 'OpenRouter em 1 clique, mais seguro', text: 'O login pelo navegador confere que a resposta é do mesmo pedido e só aceita uma chave no formato certo.' }
          ] },
          { emoji: '🔄', title: 'Sync 2.0', tone: 'new', items: [
            { emoji: '🔒', title: 'Criptografado de ponta a ponta', text: 'Só os seus PCs leem os dados. Recuperação por 24 palavras; entrar em outro PC por elas ou aprovando pelo PC que já está no cofre.' },
            { emoji: '☁️', title: 'Por onde você quiser', text: 'Servidor do Nexo, pasta do app no Google Drive ou no OneDrive, ou direto pela rede de casa. Funciona offline e envia quando a conexão volta.' },
            { emoji: '🧠', title: 'Leva o Cortex junto', text: 'Memória do Cortex, histórico da Conversa, preferências e, se você quiser, o cofre de contas com as chaves de IA. Você escolhe o que sincroniza.' },
            { emoji: '💾', title: 'Backup .nexoseed', text: 'Um arquivo cifrado com senha para pendrive ou PC sem internet.' }
          ] },
          { emoji: '🌐', title: '10 idiomas', tone: 'new', items: [
            { emoji: '🗺️', title: 'O Nexo fala a sua língua', text: 'Português, inglês, espanhol, francês, alemão, italiano, japonês, coreano, chinês e russo, ou Automático, seguindo o Windows. Bandeja, notificações e a IA também.' }
          ] },
          { emoji: '🎮', title: 'Jogos e detecção', tone: 'new', items: [
            { emoji: '📚', title: 'Mais lojas na Biblioteca', text: 'Riot (VALORANT, League of Legends), Battle.net (Diablo IV, Overwatch 2, Call of Duty e outros) e Lutris no Linux.' },
            { emoji: '🛡️', title: 'Guarda do Vanguard', text: 'Com o Riot Vanguard instalado, a tela Jogos avisa de uma configuração do Windows que atrapalha e corrige com um clique.' },
            { emoji: '👀', title: 'Respeita o que você está fazendo', text: 'Reunião, gravação, live ou compilação em curso: o Nexo não testa nada pesado nessa hora.' }
          ] },
          { emoji: '⚡', title: 'Melhorias', tone: 'up', items: [
            { emoji: '♻️', title: 'Os modos do Cortex voltam depois de reiniciar', text: 'A permissão, o "testar mesmo em uso" e o "Sem interrupções" ficam guardados. O modo extremo sempre pede você de novo.' },
            { emoji: '⚖️', title: 'Provas com peso contínuo', text: 'Quanto mais clara a diferença perto do ruído da medição, mais a prova pesa; sem corte fixo de "forte" ou "fraco".' },
            { emoji: '🧾', title: 'Conferir o download', text: 'Cada versão traz o SHA256SUMS.txt com a soma de todos os instaladores.' },
            { emoji: '🧱', title: 'Por dentro, partes menores', text: 'O app foi reorganizado em partes menores e mais fáceis de consertar. Nada muda no uso.' }
          ] },
          { emoji: '🛠️', title: 'Correções', tone: 'fix', items: [
            { emoji: '🌡️', title: 'Sensores sem número falso', text: 'Quando o contador da placa de vídeo falha, aparece "sem dado", nunca 0 nem um valor velho.' },
            { emoji: '🛡️', title: 'Administrador mais rápido', text: 'O pedido de UAC aparece no máximo uma vez por abertura, e a verificação caiu de até 16 s para 3 s.' },
            { emoji: '🧪', title: 'Cortex mais certeiro', text: 'Medição com menos de 3 rodadas não conta como "igual", testes sem relação com o sintoma não rodam e trocar a permissão corta o teste em andamento.' },
            { emoji: '💬', title: 'Conversa', text: 'Resposta cortada pelo limite aparece como incompleta, e pergunta não é mais confundida com comando.' },
            { emoji: '🎯', title: 'Jogos fantasmas da Riot', text: 'Jogos que sobraram de uma desinstalação não aparecem mais.' },
            { emoji: '💳', title: 'Chaves pagas', text: 'Modelos pagos só aparecem se o provedor os listar na sua conta, e erro de pagamento ou permissão não é tentado de novo.' }
          ] }
        ]
      },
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
      }
    ].concat(antigas)
  };
})(typeof window !== 'undefined' ? window : globalThis);
