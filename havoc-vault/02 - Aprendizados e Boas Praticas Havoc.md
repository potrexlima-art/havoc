# 02 - Aprendizados e Boas Práticas Havoc

Voltar para [[00 - Painel Principal (Home)]]

---

## 1. Ambiente Windows & Build
- **Rollup sob Windows Smart App Control (WDAC):** O binário nativo `@rollup/rollup-win32-x64-msvc/rollup.win32-x64-msvc.node` é bloqueado por política de aplicativo (`ERR_DLOPEN_FAILED`). **Solução limpa:** usar `"rollup": "npm:@rollup/wasm-node@^4.34.9"` em `devDependencies` + `"overrides": { "rollup": "$rollup" }` no `package.json`.
- **JDK para Gradle Android:** O JBR padrão do Android Studio pode ser JDK 25 (incompatível com Gradle 8.11/8.13). Sempre definir `$env:JAVA_HOME='C:\Users\braya\.jdks\jbr-21.0.11'` antes de rodar `.\gradlew.bat assembleDebug`.
- **PowerShell:** Usar `npm.cmd` / `npx.cmd` e `;` (não `&&`) ao encadear comandos no PowerShell.

## 2. Coordenadas, Canvas SVG e Exportação
- **Nunca usar `getBoundingClientRect()` ingênuo em `<svg viewBox>`:** O padrão `preserveAspectRatio="xMidYMid meet"` adiciona faixas laterais/verticais (*letterboxing*). Usar sempre `clientPointToSvgCoords` e `clientDeltaToSvgDelta` (`src/lib/svgCoords.ts`) baseados em `svg.getScreenCTM().inverse()`.
- **Nunca salvar deslocamentos de rótulos/blocos em pixels de tela:** Pixels dependem de `zoom` e `pan`. Converter imediatamente `deltaScreen → deltaSvg → worldOffsetX/Y (metros UTM)` e renderizar tudo (editor, PDF, relatório e `.DXF`) pela mesma função pura `worldToCanvas(worldX + worldOffsetX, worldY + worldOffsetY, viewport)`.
- **Exportação `.DXF` segura:** Sempre sanitizar coordenadas via `resolveSafeUtm` (fallback Lat/Lng → UTM 23S) e `safeNum`, evitando `NaN` em podas, ramais e cercas; normalizar travessões `—`/`–` para `-` em `cleanDxfText` mantendo `²` e `°`.

## 3. Android (Capacitor) & Segurança de Chaves
- **Downloads no Android WebView:** Links `<a download>` com `Blob` falham na WebView Android. Sempre usar `exportFileNativeOrWeb` / `exportTextFileNativeOrWeb` (`Filesystem.writeFile` + `Share.share`).
- **Chaves de API:** Guardar `VITE_GEMINI_API_KEY` apenas em `.env.local` (coberto por `.env.*` no `.gitignore`), nunca commitar chaves no código-fonte.
- **Vertex AI Express (`AQ.*`) no navegador:** Requisições diretas do browser para `aiplatform.googleapis.com` sofrem bloqueio CORS; usar proxy `/api/vertex-ai` no Vite para dev/preview e `CapacitorHttp.post` no Android nativo.
