/*
 * A memória de espera do Windows (v0.11.20, item 65): arquivos já lidos que ele guarda e solta quando alguém precisa. Num
 * PC saudável isso é bom, e esvaziar só faz o disco trabalhar de novo. O Nexo só esvazia se a pessoa ligou o ajuste, com
 * quase nada livre e muita coisa guardada, e nunca com o jogo na frente: ele leria tudo do disco outra vez, bem na hora.
 *
 *   precisaLimpar({ total, livre, espera })  → bytes; a mesma conta de privilege-host/ContaDeMemoria.cs
 *   createEspera({ ligada, limpar, jogoNaFrente }) → { cuidar(lida, pidDoJogo) }: bytes soltos, ou 0 se não era a hora
 *     lida   → { memoria: { total, livre, espera }, frente } (sensor-host/JogoAberto.cs, "memoria")
 *     limpar → o verbo memory-standby do serviço
 */
'use strict';

const GB = 1024 ** 3;
const INTERVALO_MS = 10 * 60000;

const precisaLimpar = ({ total, livre, espera } = {}) => [total, livre, espera].every(Number.isFinite) && total > 0
  && livre < Math.min(total / 20, 1.5 * GB) && espera >= total * 0.3;

function createEspera({ ligada = () => false, limpar = async () => null, jogoNaFrente = () => null, agora = Date.now } = {}) {
  let ultima = -Infinity;
  return {
    ligada,
    async cuidar(lida, pidDoJogo) {
      const naFrente = !Number.isInteger(lida?.frente) || lida.frente === pidDoJogo || jogoNaFrente() === true;
      if (naFrente || !precisaLimpar(lida.memoria) || agora() - ultima < INTERVALO_MS) return 0;
      ultima = agora();
      const r = await limpar().catch(() => null); // sem o serviço, ou ele recusou: nada muda
      return r?.limpou === true ? Math.max(0, r.depois?.livre - r.antes?.livre) || 0 : 0;
    }
  };
}

module.exports = { createEspera, precisaLimpar };
