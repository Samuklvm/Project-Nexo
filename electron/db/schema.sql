-- Schema canônico da memória do Cortex (v0.11.18, item 19), aplicado dentro do memoria.db (user_version 2).
-- As tabelas eternas de antes (minutos, eventos, maquina, registros) continuam iguais: estas se somam a elas.
-- Tudo aqui pode ser refeito a partir das eternas, menos o livro-caixa da IA, que só aceita INSERT.

-- Gêmeo Digital: as peças do PC e o que liga uma à outra
CREATE TABLE IF NOT EXISTS digital_twin_nodes (id TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT, data TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS digital_twin_edges (src TEXT NOT NULL, dst TEXT NOT NULL, kind TEXT NOT NULL, weight REAL, data TEXT, at INTEGER NOT NULL, PRIMARY KEY (src, dst, kind));
CREATE INDEX IF NOT EXISTS idx_twin_edges_dst ON digital_twin_edges (dst, kind);

-- Blocos de memória endereçados pelo conteúdo (BLAKE3, 64 hex): o mesmo conteúdo é uma linha só e nunca muda
CREATE TABLE IF NOT EXISTS memory_blocks (hash TEXT PRIMARY KEY CHECK (length(hash) = 64), kind TEXT NOT NULL, bytes INTEGER NOT NULL, data BLOB NOT NULL, at INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS bloco_imutavel BEFORE UPDATE ON memory_blocks BEGIN SELECT RAISE(ABORT, 'bloco imutavel'); END;

-- Índice auxiliar CJK (item 21): pares de caracteres de japonês, coreano e chinês, que não têm espaço entre palavras
CREATE TABLE IF NOT EXISTS episodic_cjk (gram TEXT NOT NULL, id INTEGER NOT NULL, PRIMARY KEY (gram, id)) WITHOUT ROWID;

-- Incidentes da Caixa-Preta (espelho dos eventos 'incidente', com o motivo e os sinais em colunas)
CREATE TABLE IF NOT EXISTS blackbox_incidents (id INTEGER PRIMARY KEY, evento INTEGER UNIQUE, at INTEGER NOT NULL, motivo TEXT NOT NULL, jogo INTEGER NOT NULL DEFAULT 0, sinais TEXT, data TEXT);
CREATE INDEX IF NOT EXISTS idx_blackbox_at ON blackbox_incidents (at);

-- Laboratório: o que cada rodada mudou na memória e o histórico das rodadas
CREATE TABLE IF NOT EXISTS lab_experiments (id INTEGER PRIMARY KEY, registro INTEGER UNIQUE, at INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL);

-- Calibração: cada previsão do Cortex com a nota de Brier calculada pelo próprio banco
CREATE TABLE IF NOT EXISTS calibration_predictions (id INTEGER PRIMARY KEY, registro INTEGER UNIQUE, at INTEGER NOT NULL, p REAL NOT NULL CHECK (p >= 0 AND p <= 1), y INTEGER CHECK (y IN (0, 1)), brier REAL, origem TEXT, resolvida_em INTEGER);
CREATE INDEX IF NOT EXISTS idx_calibracao_at ON calibration_predictions (at);
CREATE TRIGGER IF NOT EXISTS brier_ao_inserir AFTER INSERT ON calibration_predictions WHEN NEW.y IS NOT NULL
BEGIN UPDATE calibration_predictions SET brier = (NEW.p - NEW.y) * (NEW.p - NEW.y), resolvida_em = COALESCE(NEW.resolvida_em, NEW.at) WHERE id = NEW.id; END;
CREATE TRIGGER IF NOT EXISTS previsao_resolvida_fica BEFORE UPDATE OF y, p ON calibration_predictions WHEN OLD.y IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'previsao ja resolvida'); END;
CREATE TRIGGER IF NOT EXISTS brier_ao_resolver AFTER UPDATE OF y ON calibration_predictions WHEN NEW.y IS NOT NULL AND OLD.y IS NULL
BEGIN UPDATE calibration_predictions SET brier = (NEW.p - NEW.y) * (NEW.p - NEW.y), resolvida_em = COALESCE(NEW.resolvida_em, CAST(strftime('%s', 'now') AS INTEGER) * 1000) WHERE id = NEW.id; END;

-- Forja: métodos de teste e outros artefatos que o Cortex compõe
CREATE TABLE IF NOT EXISTS forge_artifacts (id TEXT PRIMARY KEY, kind TEXT NOT NULL, hash TEXT, status TEXT NOT NULL DEFAULT 'rascunho', data TEXT, at INTEGER NOT NULL, atualizado INTEGER);

-- Cotas dos modelos de IA (guarda Zero-429): quanto já foi usado em cada janela
CREATE TABLE IF NOT EXISTS model_pool_quotas (provedor TEXT NOT NULL, modelo TEXT NOT NULL, janela TEXT NOT NULL, usado INTEGER NOT NULL DEFAULT 0, limite INTEGER, reinicia_em INTEGER, at INTEGER NOT NULL, PRIMARY KEY (provedor, modelo, janela));

-- Livro-caixa da IA (fronteira 4: API paga só com opt-in e teto local): só entra, nunca muda nem sai
CREATE TABLE IF NOT EXISTS ai_budget_ledger (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, provedor TEXT NOT NULL, modelo TEXT, tokens_in INTEGER NOT NULL DEFAULT 0, tokens_out INTEGER NOT NULL DEFAULT 0, custo_micro INTEGER NOT NULL DEFAULT 0 CHECK (custo_micro >= 0), motivo TEXT);
CREATE INDEX IF NOT EXISTS idx_ledger_at ON ai_budget_ledger (at);
CREATE TRIGGER IF NOT EXISTS ledger_sem_update BEFORE UPDATE ON ai_budget_ledger BEGIN SELECT RAISE(ABORT, 'livro-caixa eterno'); END;
CREATE TRIGGER IF NOT EXISTS ledger_sem_delete BEFORE DELETE ON ai_budget_ledger BEGIN SELECT RAISE(ABORT, 'livro-caixa eterno'); END;
