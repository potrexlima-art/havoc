# Havoc — Painel Principal (Memória Técnica)

> **Projeto:** Aplicativo mobile e desktop offline-first de topografia de campo, croqui e projetos de redes de distribuição elétrica e iluminação pública (padrão oficial **CEMIG ND-2.1 / ND-2.2 / ND-2.7 / ND-2.9 / ND-3.1 / ND-3.2 / ND-5.1 / ND-5.2**, datum **SIRGAS 2000 UTM Fuso 23S**).  
> **Desenvolvido por:** Brayan Silva & Neudson Miranda  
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
- **Testes Unitários (Vitest):** `npm.cmd run test` (27 arquivos, 109 testes passando)
- **Build de Produção:** `npm.cmd run build` (`tsc -b && vite build`)
- **Sincronizar Android (Capacitor):** `npx.cmd cap sync android`
- **Gerar APK Debug:**
  ```powershell
  $env:JAVA_HOME='C:\Users\braya\.jdks\jbr-21.0.11'
  $env:ANDROID_HOME='C:\Users\braya\AppData\Local\Android\Sdk'
  Set-Location 'C:\Users\braya\.gemini\antigravity\scratch\havoc\android'
  .\gradlew.bat assembleDebug --no-daemon
  ```

## Último Estado Conhecido
- **Atualizado em:** `2026-12-07`
- **APK gerado em:** `C:\Users\braya\.gemini\antigravity\scratch\havoc\android\app\build\outputs\apk\debug\app-debug.apk` (`8.886.914 bytes` / `~8,48 MB`, bundle CSS único `style-DR1q6Rst.css`)
- **Chave IA:** configurada em `.env.local` (ignorada pelo `.gitignore`, nunca enviada ao GitHub).
