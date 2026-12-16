/*
 * Árvore de processos (v0.11.17, item 46): pai -> filhos a partir de { pid, ppid, nome, caminho? }, sem abrir processo
 * nenhum. Cuidados: PID reaproveitado (o "pai" pode ser outro programa que ganhou o mesmo número; quando há hora de
 * criação, um pai mais novo que o filho não conta), ciclos e o PID 0/4 do Windows (Idle/System), que viram raiz.
 */
const PROFUNDIDADE_MAX = 32;

const base = (nome) => String(nome || '').trim().toLowerCase().replace(/\.exe$/, '');

/** Normaliza a lista crua (Windows ou /proc) e descarta o que não tem PID válido. */
function normalizar(lista) {
  const out = [];
  for (const p of lista || []) {
    const pid = Number(p?.pid);
    if (!Number.isInteger(pid) || pid < 0) continue;
    const ppid = Number(p.ppid);
    out.push({ pid, ppid: Number.isInteger(ppid) && ppid >= 0 ? ppid : null, nome: String(p.nome || p.name || '').slice(0, 120), caminho: p.caminho || p.path || null, inicio: Number(p.inicio) || null });
  }
  return out;
}

/** montarArvore(lista) -> { porPid, filhos(pid), pai(pid), ancestrais(pid), descendentes(pid), raizes } */
function montarArvore(lista) {
  const procs = normalizar(lista);
  const porPid = new Map(procs.map((p) => [p.pid, p]));
  const paiDe = new Map();
  const filhosDe = new Map();
  for (const p of procs) {
    const pai = p.ppid === null || p.ppid === p.pid || p.pid <= 4 ? null : porPid.get(p.ppid);
    // Pai criado depois do filho = PID reaproveitado: o pai de verdade já morreu.
    const valido = pai && !(pai.inicio && p.inicio && pai.inicio > p.inicio);
    if (!valido) continue;
    paiDe.set(p.pid, pai.pid);
    if (!filhosDe.has(pai.pid)) filhosDe.set(pai.pid, []);
    filhosDe.get(pai.pid).push(p.pid);
  }
  const ancestrais = (pid) => {
    const out = [];
    const vistos = new Set([pid]);
    let atual = paiDe.get(pid);
    while (atual !== undefined && !vistos.has(atual) && out.length < PROFUNDIDADE_MAX) {
      out.push(porPid.get(atual));
      vistos.add(atual);
      atual = paiDe.get(atual);
    }
    return out;
  };
  const descendentes = (pid) => {
    const out = [];
    const vistos = new Set([pid]);
    const fila = [...(filhosDe.get(pid) || [])];
    while (fila.length && out.length < 4096) {
      const atual = fila.shift();
      if (vistos.has(atual)) continue;
      vistos.add(atual);
      out.push(porPid.get(atual));
      fila.push(...(filhosDe.get(atual) || []));
    }
    return out;
  };
  return {
    porPid,
    filhos: (pid) => (filhosDe.get(pid) || []).map((f) => porPid.get(f)),
    pai: (pid) => porPid.get(paiDe.get(pid)) || null,
    ancestrais, descendentes,
    raizes: procs.filter((p) => !paiDe.has(p.pid))
  };
}

/** Algum ancestral (até `limite` níveis) tem um destes nomes? Devolve o primeiro que bater, ou null. */
function ancestralCom(arvore, pid, nomes, limite = 6) {
  const alvo = nomes instanceof Set ? nomes : new Set([...nomes].map(base));
  for (const p of arvore.ancestrais(pid).slice(0, limite)) if (alvo.has(base(p.nome))) return p;
  return null;
}

/** /proc/<pid>/stat -> { pid, ppid, nome, inicio } (o nome vem entre parênteses e pode ter espaços e parênteses). */
function lerStatLinux(texto) {
  const t = String(texto || '');
  const abre = t.indexOf('(');
  const fecha = t.lastIndexOf(')');
  if (abre < 1 || fecha < abre) return null;
  const resto = t.slice(fecha + 2).split(' ');
  const pid = Number(t.slice(0, abre).trim());
  const ppid = Number(resto[1]);
  if (!Number.isInteger(pid) || !Number.isInteger(ppid)) return null;
  return { pid, ppid, nome: t.slice(abre + 1, fecha), inicio: Number(resto[19]) || null };
}

module.exports = { montarArvore, ancestralCom, lerStatLinux, normalizar, base };
