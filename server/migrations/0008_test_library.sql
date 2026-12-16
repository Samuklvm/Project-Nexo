-- Biblioteca Global de Métodos de Teste (0.11.17, itens 30 e 31). Um método é um protocolo declarativo de medição
-- (só bench / amostrar / esperar / comparar), publicado sem nada da pessoa: nem conta, nem IP, nem nome do PC.
-- O hash é o BLAKE3 do JSON canônico do protocolo, conferido pelo servidor: o mesmo método publicado por mil PCs é
-- uma linha só (deduplicação), e cada PC soma o que viu em test_method_votes.
CREATE TABLE IF NOT EXISTS test_methods (
  hash TEXT PRIMARY KEY,
  protocol TEXT NOT NULL,
  name TEXT NOT NULL,
  symptom TEXT,
  created_at INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  revoked_at INTEGER,
  revoked_reason TEXT
);
CREATE INDEX IF NOT EXISTS test_methods_revoked ON test_methods (revoked, revoked_at);

-- O que cada PC viu de cada método, por classe de hardware (ex.: "win32|amd|nvme"). `voter` é um resumo com o segredo
-- do servidor do código aleatório do PC (não dá para voltar a ele). Um voto por PC, método e classe; votar de novo
-- substitui (não soma), então um PC não infla o placar.
CREATE TABLE IF NOT EXISTS test_method_votes (
  hash TEXT NOT NULL,
  hw TEXT NOT NULL,
  voter TEXT NOT NULL,
  runs INTEGER NOT NULL,
  decisive INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (hash, hw, voter)
);
CREATE INDEX IF NOT EXISTS test_method_votes_hw ON test_method_votes (hw, hash);
