{
  "targets": [{
    "target_name": "nexo_psi",
    "sources": ["nexo_psi.c"],
    "defines": ["NAPI_VERSION=8", "_GNU_SOURCE"],
    "cflags": ["-Wall", "-Wextra", "-fstack-protector-strong"],
    "ldflags": ["-Wl,-z,relro,-z,now"]
  }]
}
