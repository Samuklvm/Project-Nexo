/*
 * Sync 2.0: as seções que moram no processo principal (a tela manda as dela: preferências da tela, perfil, sessões e
 * atividade).
 *  - `preferenciasapp`: as escolhas do app que valem para todos os PCs (bandeja, gravar sessões sozinho e capas
 *    online). Abrir com o Windows e o idioma ficam de fora: são de cada PC.
 *  - `conversa`: o histórico da Conversa com a IA (só as falas da pessoa e da IA, as 400 mais novas). Ele vai para os
 *    outros PCs como cópia guardada no sync.db; o chat de cada PC não é reescrito por baixo (isso fica para quando a
 *    Conversa ganhar a importação, para não bagunçar uma conversa aberta).
 */
'use strict';

const SHARED_SETTINGS = ['tray', 'autoSession', 'onlineCovers'];
const MAX_MESSAGES = 400;
const ROLES = new Set(['user', 'assistant']);

/** Preferências do app que viajam. */
function appSettings(settings) {
  const out = {};
  for (const key of SHARED_SETTINGS) if (typeof settings?.[key] === 'boolean') out[key] = settings[key];
  return out;
}

/** O que mudou nas preferências do app (só chaves conhecidas, só booleanos, só o que difere). */
function settingsPatch(merged, current) {
  const patch = {};
  for (const key of SHARED_SETTINGS) {
    const value = merged?.[key];
    if (typeof value === 'boolean' && value !== current?.[key]) patch[key] = value;
  }
  return patch;
}

/** conversa.json → lista de falas `{ conv, titulo, role, text, at }`, as mais novas. */
function conversaMessages(data) {
  const out = [];
  for (const conv of Array.isArray(data?.convs) ? data.convs : []) {
    if (!conv || typeof conv.id !== 'string') continue;
    for (const msg of Array.isArray(conv.msgs) ? conv.msgs : []) {
      if (!msg || !ROLES.has(msg.role) || typeof msg.text !== 'string' || !Number.isFinite(msg.at)) continue;
      out.push({ conv: conv.id.slice(0, 80), titulo: String(conv.titulo || '').slice(0, 120), role: msg.role, text: msg.text.slice(0, 20000), at: msg.at });
    }
  }
  return out.toSorted((a, b) => a.at - b.at).slice(-MAX_MESSAGES);
}

/** Lê as seções locais. `readConversa` devolve o JSON da Conversa (ou null). */
async function captureLocal({ settings, readConversa }) {
  const sections = { preferenciasapp: appSettings(settings) };
  try {
    const data = await readConversa();
    if (data) sections.conversa = conversaMessages(data);
  } catch { /* sem Conversa ainda */ }
  return sections;
}

module.exports = { SHARED_SETTINGS, MAX_MESSAGES, appSettings, settingsPatch, conversaMessages, captureLocal };
