/*
 * O olhar profundo do Linux (v0.11.20, item 13, opcional): QUAL driver segurou um núcleo do processador. Quando uma placa
 * chama, o driver dela interrompe o que estiver rodando, até o jogo; se ele demora mais de 2 ms, o quadro atrasa. Só o
 * próprio Linux vê isso, por eBPF, e só com administrador: por isso é a pessoa que liga, e desliga junto com o Nexo.
 *
 * Quem lê é o bpftrace da distribuição, instalado pela pessoa, com o roteiro fixo abaixo. Ele só mede (sem --unsafe, o
 * bpftrace recusa qualquer coisa que mude o sistema), filtra dentro do Linux e só conta o que passou do limite.
 *
 * createProfundo({ senha, exe, aoAtrasar, aoMudar }) → { ligar(), desligar(), estado() }
 *   aoAtrasar({ tipo, ms, quem }): tipo é o da marca (src/cortex/marcas.cjs)
 */
'use strict';

const { linuxTool } = require('../system-path.cjs');

const LIMITE_US = 2000; // o mesmo limite do Windows para um driver
const LIGA_ATE_MS = 6 * 3600000; // esquecido ligado, desliga sozinho
const ROTEIRO = `
tracepoint:irq:irq_handler_entry { @i[cpu] = nsecs; @n[cpu] = str(args->name); }
tracepoint:irq:irq_handler_exit /@i[cpu]/ { $d = (nsecs - @i[cpu]) / 1000; if ($d >= ${LIMITE_US}) { printf("i|%llu|%s\\n", $d, @n[cpu]); } delete(@i[cpu]); }
tracepoint:irq:softirq_entry { @s[cpu] = nsecs; }
tracepoint:irq:softirq_exit /@s[cpu]/ { $d = (nsecs - @s[cpu]) / 1000; if ($d >= ${LIMITE_US}) { printf("s|%llu|%d\\n", $d, args->vec); } delete(@s[cpu]); }
BEGIN { printf("v\\n"); }
END { clear(@i); clear(@n); clear(@s); }
`;
// O trabalho que o Linux deixa para depois da chamada, pelo número dele (include/linux/interrupt.h).
const DEPOIS = Object.freeze({ 2: 'softirq-rede', 3: 'softirq-rede', 4: 'softirq-disco', 5: 'softirq-disco' });

/** Uma linha do roteiro → { ligou } | { tipo, ms, quem } | null */
function interpretar(linha) {
  if (linha === 'v') return { ligou: true };
  const [letra, us, resto] = linha.split('|');
  const ms = Number(us) / 1000;
  if (!(ms > 0) || resto === undefined) return null;
  if (letra === 'i') return { tipo: 'irq', ms, quem: resto.trim() || '?' };
  return letra === 's' ? { tipo: DEPOIS[resto] || 'softirq-outro', ms, quem: null } : null;
}

function createProfundo({ senha, exe = linuxTool, aoAtrasar, aoMudar = () => {}, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let peca = null;
  let estado = 'desligado'; // desligado · abrindo · ligado
  let motivo = null; // por que desligou sozinho: recusado · sem-permissao · caiu
  let limite = null;
  const mudar = (novo, porque = null) => { estado = novo; motivo = porque; aoMudar(); };

  function ler(linha) {
    const lido = interpretar(linha);
    if (lido?.ligou) { if (estado === 'abrindo') mudar('ligado'); } else if (lido) aoAtrasar(lido);
  }
  function ligar() {
    if (peca) return true;
    const programa = exe('bpftrace');
    if (!programa) return false;
    const esta = senha.ligar({ programa, args: ['-q', '-B', 'line', '-e', ROTEIRO], aoLer: ler });
    peca = esta;
    mudar('abrindo');
    limite = setTimer(desligar, LIGA_ATE_MS);
    limite?.unref?.();
    void esta.fim.then((fim) => {
      if (peca !== esta) return;
      peca = null;
      clearTimer(limite);
      mudar('desligado', fim.motivo === 'parado' ? null : fim.motivo);
    });
    return true;
  }
  function desligar() { peca?.parar(); }
  return { ligar, desligar, estado: () => ({ instalado: Boolean(exe('bpftrace')), estado, motivo }) };
}

module.exports = { createProfundo, interpretar, LIMITE_US, ROTEIRO };
