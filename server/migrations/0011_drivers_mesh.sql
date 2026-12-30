-- Lista compartilhada de drivers (0.11.21, fatia 21.5): como cada versão de driver se saiu, por modelo de peça, nos PCs com a
-- telemetria ligada. `peca` é só o modelo do chip ("PCI\VEN_10EC&DEV_8125"), sem número de série nem marca do PC, e `voter` é um
-- resumo com o segredo do servidor do código aleatório do PC (não dá para voltar a ele). Cada PC conta uma vez por peça e versão;
-- mandar de novo troca o resultado.
CREATE TABLE IF NOT EXISTS driver_mesh (
  peca TEXT NOT NULL,
  versao TEXT NOT NULL,
  voter TEXT NOT NULL,
  resultado TEXT NOT NULL CHECK (resultado IN ('bom', 'voltou', 'tela', 'parou', 'travou')),
  guid TEXT,
  at INTEGER NOT NULL,
  PRIMARY KEY (peca, versao, voter)
) WITHOUT ROWID;

-- A lista pronta, refeita uma vez por dia: quem lê não varre a tabela de cima.
CREATE TABLE IF NOT EXISTS driver_mesh_lista (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  texto TEXT NOT NULL,
  at INTEGER NOT NULL
);
