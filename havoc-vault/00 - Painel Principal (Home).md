# Havoc — Painel Principal (Memória Técnica)

> **Projeto:** Aplicativo mobile offline-first de topografia de campo e projetos de redes de distribuição elétrica e iluminação pública (padrão **CEMIG / Construtora Remo** — `BET-2024-008`, `019`, `020`).  
> **Desenvolvido por:** Brayan Lima Silva  
> **Repositório GitHub:** https://github.com/potrexlima-art/havoc.git (`branch: main`)  
> **Diretório do Código:** `C:\Users\braya\.gemini\antigravity\scratch\havoc`

---

## Índice do Vault
- [[01 - Visao Geral e Arquitetura do Havoc]]
- [[02 - Aprendizados e Boas Praticas Havoc]]
- [[03 - Registro de Bugs e Correcoes]]

---

## Comandos Essenciais (PowerShell / Windows)
- **TypeScript:** `npx.cmd tsc --noEmit`
- **Testes Unitários (Vitest):** `npm.cmd run test` (20 arquivos, 74 testes passando)
- **Build de Produção:** `npm.cmd run build`
- **Sincronizar Android (Capacitor):** `npx.cmd cap sync android`
- **Gerar APK Debug:**
  ```powershell
  $env:JAVA_HOME='C:\Users\braya\.jdks\jbr-21.0.11'
  $env:ANDROID_HOME='C:\Users\braya\AppData\Local\Android\Sdk'
  Set-Location 'C:\Users\braya\.gemini\antigravity\scratch\havoc\android'
  .\gradlew.bat assembleDebug --no-daemon
  ```

## Último Estado Conhecido
- **Commit mais recente (`main`):** `3714083` (`fix: unify Croqui worldToCanvas projection and zoom/pan-invariant worldOffsetX/Y for labels and DXF`)
- **APK gerado em:** `C:\Users\braya\.gemini\antigravity\scratch\havoc\releases\Havoc.apk` (e `Havoc-debug.apk`)
- **Chave IA:** configurada em `.env.local` (ignorada pelo `.gitignore`, nunca enviada ao GitHub).
