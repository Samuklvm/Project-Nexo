{
  "targets": [{
    "target_name": "nexo_shm",
    "sources": ["nexo_shm.c"],
    "defines": ["NAPI_VERSION=8"],
    "conditions": [["OS=='win'", { "msvs_settings": { "VCCLCompilerTool": { "WarningLevel": 4, "RuntimeLibrary": 0 } } }]]
  }]
}
