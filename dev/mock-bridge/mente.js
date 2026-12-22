/* Ponte simulada da Caixa de Vidro (18.5d): a linha do tempo de verdade (src/cortex/live-stream.js) com uma tarde de
   exemplo, entregue por uma MessagePort como no app. Um raciocínio ao vivo chega aos pedaços. Não entra no instalador. */
(function () {
  const MIN = 60000;
  let relogio = Date.now() - 200 * MIN;
  const linha = NexoLiveStream.createLiveStream({ now: () => relogio });
  const contar = (min, evento) => { relogio += min * MIN; linha.ver(evento); };

  contar(0, { estado: 'VIGILANCIA_LOCAL', codigo: 'ritmo', texto: 'O PC ficou parado: passei para o ritmo profundo.' });
  contar(12, { estado: 'SURPRESA_DETECTADA', codigo: 'notei', trace: 'inv-7', inv: 7, texto: 'O processador ficou em 92% por 6 minutos, bem acima do normal deste horário (18%).' });
  contar(1, { estado: 'RECUPERANDO_MEMORIA', codigo: 'plano', trace: 'inv-7', inv: 7, texto: 'Vou lembrar o que já sei sobre isso antes de medir.' });
  contar(1, { estado: 'RACIOCINANDO_LIVRE', codigo: 'ia.coordenador', trace: 'inv-7', inv: 7 });
  linha.pensar('inv-7', 'O pico começou junto com o navegador e não com a temperatura. Se fosse calor, o clock teria caído, e ele ficou em 4,6 GHz. Vale medir o plano de energia antes de mexer em qualquer coisa.');
  linha.fechar('inv-7');
  contar(1, { estado: 'VERIFICANDO_CRITICOS', codigo: 'ia.cortou', trace: 'inv-7', inv: 7, cortes: ['a memória está com defeito', 'o SSD perdeu 40% da velocidade'], dados: { cortadas: 2 } });
  contar(2, { estado: 'TESTANDO_HIPOTESE', codigo: 'trabalho.medir', trace: 'inv-7', inv: 7, dados: { alvo: 'Plano de energia' } });
  contar(9, { estado: 'VERIFICANDO_CRITICOS', codigo: 'resultado', trace: 'inv-7', inv: 7, texto: 'Com o plano de energia no máximo, o tempo de resposta caiu de 14 ms para 11 ms, em 8 de 8 rodadas.' });
  contar(1, { estado: 'CONSOLIDANDO_MEMORIA', codigo: 'conclusao', trace: 'inv-7', inv: 7, texto: 'O plano de energia era a causa. Guardei a prova e o jeito de desfazer.' });
  contar(70, { estado: 'RACIOCINANDO_LIVRE', codigo: 'conversa.pensando', trace: 'conversa-1' });
  contar(0, { estado: 'RECUPERANDO_MEMORIA', codigo: 'conversa.lembrou', trace: 'conversa-1', dados: { n: 3 } });
  contar(0, { estado: 'EXECUTANDO_FERRAMENTA', codigo: 'mcp.feito', trace: 'conversa-1', dados: { acao: 'lab_medir' } });
  contar(96, { estado: 'SURPRESA_DETECTADA', codigo: 'notei', trace: 'inv-8', inv: 8, texto: 'A internet oscilou: a resposta foi de 18 ms para 95 ms três vezes na última hora.' });
  contar(3, { estado: 'RACIOCINANDO_LIVRE', codigo: 'ia.coordenador', trace: 'inv-8', inv: 8 });
  const desde = relogio - 190 * MIN;
  relogio = Date.now();
  const resumo = { ...linha.resumo(desde), falas: [{ texto: 'O plano de energia era a causa da lentidão. Guardei a prova e o jeito de desfazer.' }] };

  const frase = 'As três oscilações foram no mesmo minuto do backup na nuvem. Antes de culpar o roteador, vou comparar com o backup parado. '.split(' ');
  let porta = null;
  let largar = () => {};
  let vista = false;
  let digitando = null;
  function fechar() { clearInterval(digitando); largar(); porta?.close(); porta = null; largar = () => {}; }
  function digitar() {
    if (window.__leiturasParadas) { linha.pensar('inv-8', frase.join(' ')); return; } // a foto do teste visual
    let i = 0;
    digitando = setInterval(() => { if (i >= frase.length) { clearInterval(digitando); return; } linha.pensar('inv-8', `${frase[i]} `); i += 1; }, 180);
  }
  const aguardar = async (valor) => valor;
  const antigo = window.nexoDesktop.cortexSetSettings;
  Object.assign(window.nexoDesktop, {
    menteAbrir: () => {
      fechar();
      const { port1, port2 } = new MessageChannel();
      porta = port1;
      port1.onmessage = (e) => { if (e.data?.tipo === 'mais') port1.postMessage({ tipo: 'pagina', ...linha.pagina(e.data.antes) }); };
      largar = linha.conectar((m) => port1.postMessage(m));
      if (!vista) { port1.postMessage({ tipo: 'fora', resumo }); digitar(); }
      vista = true;
      window.postMessage({ nexo: 'mente-porta' }, window.location.origin, [port2]);
      return aguardar({ ok: true });
    },
    menteFechar: () => { fechar(); return aguardar({ ok: true }); },
    menteCancelar: () => { linha.fechar('inv-8'); contar(0, { estado: 'VIGILANCIA_LOCAL', codigo: 'interrompido', trace: 'inv-8', inv: 8 }); return aguardar({ ok: true }); },
    cortexSetSettings: (patch) => {
      if (typeof patch?.pausa === 'boolean') contar(0, { estado: 'VIGILANCIA_LOCAL', codigo: patch.pausa ? 'pausou' : 'voltou' });
      return antigo(patch);
    }
  });
})();
