// Página de Drivers no Linux (simulada): abra dev/preview.html?linux
if (window.__nexoPlatform === 'linux') {
  Object.assign(window.nexoDesktop, {
    scanDrivers: async () => ({ platform: 'linux', devices: [], latest: {}, icons: {}, at: Date.now(), linux: {
      at: Date.now(), kernel: '6.14.0-33-generic', kernelNovo: '6.14.0-37-generic', trocado: false, nvidia: '570.169',
      pecas: [
        { slot: '01:00.0', tipo: 'video', nome: 'AD104 [GeForce RTX 4070]', fabricante: 'NVIDIA Corporation', ids: '10DE:2786', driver: 'nvidia', modulos: ['nouveau', 'nvidia'] },
        { slot: '0c:00.0', tipo: 'video', nome: 'Raphael', fabricante: 'Advanced Micro Devices, Inc. [AMD/ATI]', ids: '1002:164E', driver: 'amdgpu', modulos: ['amdgpu'] },
        { slot: '08:00.0', tipo: 'rede', nome: 'MT7922 802.11ax PCI Express Wireless Network Adapter', fabricante: 'MEDIATEK Corp.', ids: '14C3:0616', driver: null, modulos: ['mt7921e'] },
        { slot: '07:00.0', tipo: 'rede', nome: 'RTL8125 2.5GbE Controller', fabricante: 'Realtek Semiconductor Co., Ltd.', ids: '10EC:8125', driver: 'r8169', modulos: ['r8169'] },
        { slot: '0c:00.6', tipo: 'audio', nome: 'Family 17h/19h HD Audio Controller', fabricante: 'Advanced Micro Devices, Inc. [AMD]', ids: '1022:15E3', driver: 'snd_hda_intel', modulos: ['snd_hda_intel'] },
        { slot: '02:00.0', tipo: 'disco', nome: 'NVMe SSD Controller S4LV008[Pascal]', fabricante: 'Samsung Electronics Co Ltd', ids: '144D:A80C', driver: 'nvme', modulos: ['nvme'] }
      ],
      modulos: [{ nome: 'nvidia', versao: '570.169', neste: true, noNovo: false }, { nome: 'xone', versao: '0.3.1', neste: true, noNovo: true }],
      firmware: { estado: 'ok', aparelhos: [
        { id: 'a45df35ac0e948ee180fe216a5f703f32dda163f', nome: 'System Firmware', fabricante: 'LENOVO', versao: '1.18.0', nova: '1.21.0', resumo: '', placaMae: true, falhou: false },
        { id: '71b677ca0f1bc2c5b804fa1d59e52064ce589293', nome: 'SSD 990 PRO 2TB', fabricante: 'Samsung', versao: '4B2QJXD7', nova: null, resumo: '', placaMae: false, falhou: false }
      ] },
      pacotes: { gerenciador: 'apt', novos: [{ nome: 'nvidia-driver-570', de: '570.169-0ubuntu1', para: '570.195.03-0ubuntu1' }, { nome: 'mesa-vulkan-drivers', de: '25.0.7-0ubuntu1', para: '25.2.3-0ubuntu1' }, { nome: 'linux-firmware', de: '20250317', para: '20250901' }] }
    } })
  });
}
