-- Painel Admin 2.0 (0.11.17, fatia 17.6b): feature flags / kill switches, rollout canário e registro de auditoria.

-- Uma chave por módulo do app (ex.: 'cortex.autonomo'). enabled = 0 é o kill switch (desliga em todos os PCs na hora
-- da próxima consulta); rollout é a porcentagem dos PCs que recebem o módulo ligado (sorteio estável por PC e chave).
-- min_version/max_version e platforms ('win32,linux') recortam quem entra. Nada aqui identifica pessoa nem PC.
CREATE TABLE IF NOT EXISTS feature_flags (
  key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  rollout INTEGER NOT NULL DEFAULT 100 CHECK (rollout BETWEEN 0 AND 100),
  min_version TEXT,
  max_version TEXT,
  platforms TEXT,
  note TEXT,
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Rollout canário de uma versão: 5% -> 25% -> 100% dos PCs. 'travado' = a trava automática viu pico de erro (ou
-- alguém travou à mão): os PCs fora do grupo param de receber a atualização até alguém retomar.
CREATE TABLE IF NOT EXISTS canary_releases (
  version TEXT PRIMARY KEY,
  stage INTEGER NOT NULL CHECK (stage IN (5, 25, 100)),
  status TEXT NOT NULL CHECK (status IN ('rodando', 'travado', 'concluido')),
  baseline REAL,
  started_at INTEGER NOT NULL,
  stage_at INTEGER NOT NULL,
  locked_reason TEXT,
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Quem fez o quê no painel (e o cron da trava canária). Só o dono lê. Apagado depois de 365 dias.
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  actor TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS audit_log_at ON audit_log (at);
