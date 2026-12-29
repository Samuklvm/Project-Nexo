/*
 * Imunidade: a coleta (só leitura) e as duas ações com volta. A análise mora em src/cortex/imunidade.js (pura), que a
 * tela roda com o hábito do cérebro e os minutos do "o que limitou".
 *
 * Windows (o Nexo roda como administrador):
 *  - NVMe: registro de saúde lido direto do controlador (IOCTL_STORAGE_QUERY_PROPERTY, protocolo NVMe, página de log
 *    02h, 512 bytes). Controlador atrás do Intel RST (erro 1117, sem stornvme): cai para o WMI/CIM
 *    (Get-StorageReliabilityCounter).
 *  - Tela azul: os arquivos de %SystemRoot%\Minidump lidos aqui mesmo em Node (parseKernelDump). Despejo de kernel não
 *    é o formato MDMP do MiniDumpReadDumpStream (esse é para programas): o cabeçalho é o "PAGEDU64" e o código de
 *    parada fica nele. No despejo pequeno (triage), a lista de drivers e a pilha também: os endereços da pilha que
 *    caem dentro de um driver apontam o suspeito. O leitor se calibra (passo e posição dos campos conferidos em todos
 *    os drivers); se algo não fecha, fica só o código de parada.
 *  - Eventos de 30 dias: WHEA-Logger, Display 4101 (driver de vídeo que parou), Kernel-Processor-Power 37 (7 dias).
 *  - Drivers carregados: assinatura Authenticode (Get-AuthenticodeSignature), HVCI rodando (Win32_DeviceGuard), lista
 *    de bloqueio (VulnerableDriverBlocklistEnable), EnableCertPaddingCheck. Só o NOME do arquivo sai daqui.
 *  - Cache de shader: tamanho e quantidade de arquivos de cada pasta conhecida. Driver de vídeo: versão (a data em que o
 *    Nexo viu a versão mudar começa a carência).
 *  - Windows Update: próximas execuções das tarefas do UpdateOrchestrator, serviço trabalhando, reinício pendente,
 *    despertadores, adiamento atual.
 *  - Bateria (0.11.21): capacidade e ciclos pelo driver dela (sensor-host --battery).
 * Linux: /proc/sys/kernel/tainted e /sys/module/<m>/taint; discos pelo UDisks2 ou nvme-cli; bateria em
 * /sys/class/power_supply; erros de memória do kernel (EDAC) e do rasdaemon; caches do Mesa, da NVIDIA e da Steam.
 *
 * Ações (sempre a pedido da pessoa):
 *  - adiar(horas): adia o Windows Update por algumas horas (os mesmos valores que a tela de Configurações grava),
 *    guardando o que havia antes; desfazer() devolve. Nunca desliga o Windows Update.
 *  - limparShader(id): apaga só os ARQUIVOS de dentro de um cache (nunca a pasta raiz), e só se o oráculo deixar. Com { ate }, só os
 *    que não mudaram depois dessa hora.
 */
const { WINDOWS_SCRIPT, parseKernelDump, triageModules } = require('./imunidade/despejo.cjs');
const { PAUSE_SCRIPT, UNPAUSE_SCRIPT } = require('./imunidade/windows-update.cjs');
const { hashLite } = require('./imunidade/base.cjs');
const { createImunidade, parseWindows } = require('./imunidade/windows.cjs');

module.exports = { createImunidade, parseKernelDump, triageModules, parseWindows, WINDOWS_SCRIPT, PAUSE_SCRIPT, UNPAUSE_SCRIPT, hashLite };
