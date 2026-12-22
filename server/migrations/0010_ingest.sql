-- Fila do POST /v1/ingest: cada envelope do app entra com UMA gravação e um cron grava o resto em seguida.
-- `corpo` já chega aqui conferido e limpo (nunca o que veio cru da rede) e é apagado assim que é gravado no lugar certo.
-- `origem` é o código anônimo da instalação OU 'pc:' + o código embaralhado do sinal de vida, nunca os dois no mesmo
-- envelope. Sem ROWID e com a hora do sinal de vida cortada no dia, a fila não guarda a ordem de chegada que ligaria um
-- ao outro. A linha vazia fica 2 dias, para uma repetição do mesmo envio não contar duas vezes.
CREATE TABLE IF NOT EXISTS ingest_raw (
  origem TEXT NOT NULL,
  id TEXT NOT NULL,
  dia TEXT NOT NULL,
  recebido INTEGER NOT NULL,
  corpo TEXT NOT NULL,
  email TEXT,
  email_ok INTEGER NOT NULL DEFAULT 1,
  gravado INTEGER NOT NULL DEFAULT 0 CHECK (gravado IN (0, 1)),
  tentativas INTEGER NOT NULL DEFAULT 0,
  pego_em INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (origem, id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS ingest_raw_fila ON ingest_raw (recebido) WHERE gravado = 0;

-- Resumos por dia que ficam depois que a telemetria de 120 dias é apagada. 'hll' = quantos PCs diferentes (HyperLogLog),
-- 'tdigest' = distribuição de uma medida. Não têm código de PC nem dá para voltar a um.
CREATE TABLE IF NOT EXISTS sketch_daily (
  dia TEXT NOT NULL,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('hll', 'tdigest')),
  dados TEXT NOT NULL,
  PRIMARY KEY (dia, nome)
) WITHOUT ROWID;
