-- Sync 2.0 (0.11.17, fatia 17.3): deltas por cursor, cofre de contas e aprovação de PC novo.
-- Tudo o que chega aqui já vem cifrado ponta a ponta pelo app (AES-256-GCM com a chave das 24 palavras): o servidor
-- vê só uma etiqueta opaca (HMAC do id), o carimbo HLC, o tamanho e o hash BLAKE3 de cada registro.

-- A versão mais nova de cada registro (Last-Writer-Wins pelo HLC). `seq` cresce a cada gravação: é o cursor que cada
-- PC usa para baixar só o que mudou desde a última vez.
CREATE TABLE IF NOT EXISTS sync_deltas (
  uid TEXT NOT NULL,
  tag TEXT NOT NULL,
  seq INTEGER NOT NULL,
  event TEXT NOT NULL,
  device_id TEXT NOT NULL,
  hlc TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  blob TEXT NOT NULL,
  b3 TEXT NOT NULL,
  size INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (uid, tag)
);
CREATE INDEX IF NOT EXISTS sync_deltas_seq ON sync_deltas (uid, seq);

-- Cursor de cada PC (até onde ele já baixou) e, na linha device_id = '*', o contador de seq da conta e o hash da prova
-- de posse da chave (key_check): quem mostra a prova certa entra sem precisar de outro PC aprovar.
CREATE TABLE IF NOT EXISTS sync_cursors (
  uid TEXT NOT NULL,
  device_id TEXT NOT NULL,
  cursor INTEGER NOT NULL DEFAULT 0,
  key_check TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (uid, device_id)
);

-- Cofre de contas logadas (cifrado com uma subchave só dele). Mesmo formato dos deltas; só PC aprovado lê.
CREATE TABLE IF NOT EXISTS vault_blobs (
  uid TEXT NOT NULL,
  tag TEXT NOT NULL,
  seq INTEGER NOT NULL,
  event TEXT NOT NULL,
  device_id TEXT NOT NULL,
  hlc TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  blob TEXT NOT NULL,
  b3 TEXT NOT NULL,
  size INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (uid, tag)
);
CREATE INDEX IF NOT EXISTS vault_blobs_seq ON vault_blobs (uid, seq);

-- PCs da conta no Sync 2.0. Um PC novo entra 'pendente' com a sua chave pública (ECDH P-384); um PC aprovado embrulha
-- a chave-mestra para ele (wrapped_key) e ele passa a 'aprovado'. 'revogado' não envia nem baixa mais nada.
CREATE TABLE IF NOT EXISTS sync_devices (
  uid TEXT NOT NULL,
  device_id TEXT NOT NULL,
  name_enc TEXT,
  public_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pendente', 'aprovado', 'revogado')),
  wrapped_key TEXT,
  approved_by TEXT,
  app_version TEXT,
  created_at INTEGER NOT NULL,
  approved_at INTEGER,
  last_seen INTEGER,
  PRIMARY KEY (uid, device_id)
);
