# Códigos de parada mais comuns

| Código | Nome | Por onde começar |
| --- | --- | --- |
| 0x0000000A | IRQL_NOT_LESS_OR_EQUAL | Driver que mexeu na memória na hora errada; também memória instável |
| 0x0000001A | MEMORY_MANAGEMENT | Memória: perfil XMP/EXPO, teste de memória do Windows |
| 0x0000003B | SYSTEM_SERVICE_EXCEPTION | Driver, muitas vezes o de vídeo |
| 0x00000050 | PAGE_FAULT_IN_NONPAGED_AREA | Driver ou memória |
| 0x0000007E | SYSTEM_THREAD_EXCEPTION_NOT_HANDLED | Driver: veja o suspeito da lista |
| 0x0000009F | DRIVER_POWER_STATE_FAILURE | Driver que não acordou ou não dormiu junto com o PC |
| 0x000000D1 | DRIVER_IRQL_NOT_LESS_OR_EQUAL | Driver: rede e vídeo são os mais comuns |
| 0x000000EF | CRITICAL_PROCESS_DIED | Arquivos do sistema ou disco |
| 0x00000116 | VIDEO_TDR_FAILURE | O driver de vídeo parou e não voltou: driver, calor, energia da placa |
| 0x00000124 | WHEA_UNCORRECTABLE_ERROR | Hardware: overclock, tensão, calor, energia |
| 0x00000133 | DPC_WATCHDOG_VIOLATION | Um driver demorou demais; também SSD com firmware antigo |
| 0x00000139 | KERNEL_SECURITY_CHECK_FAILURE | Driver que corrompeu memória; memória instável |

Um código não prova a peça com defeito. Ele diz onde o Windows percebeu o problema.
