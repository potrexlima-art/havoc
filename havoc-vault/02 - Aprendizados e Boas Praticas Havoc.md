# 02 - Aprendizados e Boas Práticas Havoc

Voltar para [[00 - Painel Principal (Home)]]

---

## 1. Ambiente Windows & Build
- **Rollup sob Windows Smart App Control (WDAC):** O binário nativo `@rollup/rollup-win32-x64-msvc/rollup.win32-x64-msvc.node` é bloqueado por política de aplicativo (`ERR_DLOPEN_FAILED`). **Solução limpa:** usar `"rollup": "npm:@rollup/wasm-node@^4.34.9"` em `devDependencies` + `"overrides": { "rollup": "$rollup" }` no `package.json`.
- **JDK para Gradle Android:** O JBR do Android Studio (`C:\Program Files\Android\Android Studio\jbr`) funciona diretamente com Gradle 8.13; caso a máquina tenha JBR incompatível (ex.: JDK 25 experimental), apontar `$env:JAVA_HOME` para um JDK 21 (ex.: `C:\Users\<usuario>\.jdks\jbr-21.0.11`).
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
- **Teclado Android sem tela escura nem travamento:** Definir **`android:windowSoftInputMode="adjustPan"`** (e **não** `adjustResize`, que esmaga o viewport `100vh` da WebView em tablets causando tela escura), `android:hardwareAccelerated="true"` e `android:largeHeap="true"` no `AndroidManifest.xml`; usar `.havoc-modal-backdrop` (`position: fixed; inset: 0; z-index: 99999; display: flex; flex-direction: column; justify-content: flex-start; overflow-y: auto; padding-top: 12px; padding-bottom: 45vh; transform: none !important; will-change: auto !important`) + listener global `focusin` (`150ms` → `target.scrollIntoView({ behavior: 'smooth', block: 'center' })`); no mapa Leaflet (`MapWorkspace`), desabilitar `map.dragging` e `map.keyboard` durante `focusin` e substituir `<select>` problemáticos por `HybridComboInput`.
- **Zoom Multitoque (`0.2x–15x`) e Blocos Compactos no Croqui:** Sempre resolver o `<svg>` ativo via `e.currentTarget` (para que o canvas satélite e o espelho `DUAL_SPLIT` respondam de forma idêntica ao pinch de 2 dedos e pan de 1 dedo), escalar blocos via `visualZoomScale = Math.max(0.45, Math.min(2.6, Math.pow(zoom, 0.65)))` e manter caixas de poste/IP compactas (`rx=2.5`, `fontSize` `5.2`/`4.2`) com *leader line* ao centro `(0,0)`.
- **Esforço Nominal (`daN`) Opcional:** `poleLoadDaN` aceita `number | null`. Nunca exibir traço órfão (`8m-`), `undefined` ou `0 daN`; ocultar o campo automaticamente quando o tipo for `ACO`, `ORNAMENTAL`, `PADRAO_ENTRADA` ou `CAIXA_PASSAGEM`, usando `formatRemoPoleSpec(pt)` em todos os relatórios e planilhas.
- **Leaflet & SVG a 60 FPS:** Usar `preferCanvas: true` + viewport culling (`map.getBounds().pad(0.25)`) dentro de `requestAnimationFrame`, `#map` fixo com `transform: translate3d(0,0,0)` e evitar `box-shadow` em marcadores/overlays dinâmicos.
- **Câmera Nativa Blindada:** Usar `Camera.getPhoto` com `width: 1600`, `height: 1600`, `quality: 75`, `CameraResultType.Uri` e `saveToGallery: false`, persistindo imediatamente em `Directory.Data/havoc_media/${serviceId}/`, e evitar atributo `capture` em `<input type="file">`.
- **Croqui A4 Full-Bleed:** Folha A4 Paisagem (`297 × 210 mm`, margem `10 mm`, carimbo `22 mm`) resulta em área útil exata de **`277mm × 168mm`**, eliminando faixas brancas laterais nas pranchas `1:1.000` e `1:500`.
