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

## 4. Tablet Android, 60 FPS & WebView (Lições de Campo)
- **CSS & Scripts 100% Offline:** Sempre manter `base: './'`, `build.cssCodeSplit: false` e `target: 'es2020'` no `vite.config.ts`, garantindo um único arquivo `.css` carregado em qualquer smartphone ou tablet via `file://` / WebView.
- **Teclado Android sem travamento:** Definir `android:windowSoftInputMode="adjustResize"`, `android:hardwareAccelerated="true"` e `android:largeHeap="true"` no `AndroidManifest.xml`; no mapa Leaflet (`MapWorkspace`), desabilitar `map.dragging` e `map.keyboard` durante `focusin` em `<input>`/`<textarea>`, renderizar modais via `createPortal(..., document.body)` com `zIndex: 99999` sem `backdrop-blur` pesado, e substituir `<select>` problemáticos por `HybridComboInput`.
- **Leaflet & SVG a 60 FPS:** Usar `preferCanvas: true` + viewport culling (`map.getBounds().pad(0.25)`) dentro de `requestAnimationFrame`, `#map` fixo com `transform: translate3d(0,0,0)` e evitar `box-shadow` em marcadores/overlays dinâmicos.
- **Câmera Nativa Blindada:** Usar `Camera.getPhoto` com `width: 1600`, `height: 1600`, `quality: 75`, `CameraResultType.Uri` e `saveToGallery: false`, persistindo imediatamente em `Directory.Data/havoc_media/${serviceId}/`, e evitar atributo `capture` em `<input type="file">`.
- **Croqui A4 Full-Bleed:** Folha A4 Paisagem (`297 × 210 mm`, margem `10 mm`, carimbo `22 mm`) resulta em área útil exata de **`277mm × 168mm`**, eliminando faixas brancas laterais nas pranchas `1:1.000` e `1:500`.
