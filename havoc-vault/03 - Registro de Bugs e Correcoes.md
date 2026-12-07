# 03 - Registro de Bugs e Correções

Voltar para [[00 - Painel Principal (Home)]]

---

### [2026-12-07] Teclado Tablet (`adjustPan` + Rolagem Inteligente), Pinch-to-Zoom `0.2x–15x`, Esforço `daN` Opcional, Afastamento Predial, Dossiê de Podas & Pacote `.ZIP` 12 Itens
- **Melhorias & Correções Integradas:**
  - **Fim da Tela Escura ao Abrir Teclado no Tablet (`AndroidManifest.xml`, `src/index.css`, `src/App.tsx`, modais):** Alterado `android:windowSoftInputMode="adjustPan"` (evitando esmagamento do viewport `100vh` da WebView causado pelo `adjustResize`), criada a classe `.havoc-modal-backdrop` (`position: fixed; inset: 0; z-index: 99999; display: flex; flex-direction: column; justify-content: flex-start; overflow-y: auto; padding-top: 12px; padding-bottom: 45vh; transform: none !important; will-change: auto !important`) aplicada a todos os modais/portais (`data-havoc-modal="true"`), e adicionado listener global `focusin` que rola suavemente o campo focado para o centro após `150ms` (`scrollIntoView({ behavior: 'smooth', block: 'center' })`).
  - **Pinch-to-Zoom (`0.2x` a `15x`) & Blocos Compactos (-45%) no Croqui (`CroquiWorkspace.tsx`):** Suporte multitoque (2 dedos zoom, 1 dedo pan) e mouse/wheel tanto no canvas satélite quanto no espelho `DUAL_SPLIT` via `e.currentTarget`, `visualZoomScale = Math.max(0.45, Math.min(2.6, Math.pow(zoom, 0.65)))` e redução de ~45% nas caixas de poste e balões IP (`rx=2.5`, `strokeWidth=1`, `fontSize` `5.2`/`4.2`) com linha de chamada ao centro `(0,0)`.
  - **Esforço Nominal (`daN`) Opcional (`models.ts`, `remoCemigFormatting.ts`, `deflectionAndSummary.ts`, `spreadsheetExporter.ts`, `PointCaptureModal.tsx`):** `poleLoadDaN?: number | null`; ocultado automaticamente (`null`) para `ACO`, `ORNAMENTAL`, `PADRAO_ENTRADA` e `CAIXA_PASSAGEM` e opcional (`"Nenhum / Não se aplica"`) para postes de concreto, gerando rótulos limpos (`Aço 8m`, `Ornamental 4m`, `11m`, `11-300DT`, sem `8m-` ou `0 daN`).
  - **Afastamento de Rede Predial (`BuildingClearanceFormSection.tsx`, `PointCaptureModal.tsx`, `CroquiWorkspace.tsx`, `completePackageExporter.ts`, `FieldModulesPanel.tsx`):** Formulário técnico integrado em pontos e vãos + gerador dedicado `generateBuildingClearancePdfBlob` (`Relatorio_Afastamento_Rede_Predial_${nomeServico}.pdf` e item `06` do ZIP) + botão `"Exportar PDF Afastamento Predial"`.
  - **Dossiê Separado de Podas & Pacote `.ZIP` Completo de 12 Itens (`completePackageExporter.ts`, `FieldModulesPanel.tsx`, `tabletKmlIpAndZipPackage.test.ts`):** Consolidação unificada `collectConsolidatedPrunings` (registros `prunings` + tags de ponto + vãos `PODA_LEVE`/`PODA_PESADA_SUPRESSAO`), KML exclusivo de podas (`generatePruningsOnlyKmlString`), PDF técnico e fotográfico de podas, botão `"Exportar Apenas Dossiê de Podas (.ZIP)"` e pacote `.ZIP` completo com os 12 entregáveis oficiais (`01` a `11` + `fotos/Postes/` e `fotos/Podas/`).
- **Validação:** **27 arquivos de teste / 109 testes passando (`vitest run`)**, `tsc -b && vite build` com código `0` (`style-BxrTjKNz.css`), `npx.cmd cap sync android` OK e APK compilado (`app-debug.apk` / `Havoc-debug.apk`, `8.893.133 bytes`).

### [2026-12-07] Otimização Tablet 60 FPS, KML/KMZ Offline, Iluminação Pública (IP), Edição de Vãos, DXF 15 Camadas & Pacote `.ZIP`
- **Melhorias & Correções Integradas:**
  - **Tablet, Teclado & Boot Seguro (`vite.config.ts`, `AndroidManifest.xml`, `index.css`, `App.tsx`, `HybridComboInput.tsx`):** Empacotamento offline (`base: './'`, `cssCodeSplit: false`, `target: 'es2020'`), `adjustResize` + `hardwareAccelerated` + `largeHeap`, camadas GPU `translate3d`, guarda de teclado `focusin`/`focusout` no Leaflet, modais via `createPortal` (`zIndex: 99999`) sem `backdrop-blur`, componente híbrido `HybridComboInput` e guardião de boot de 2000ms com botão `"Entrar Agora"`.
  - **Mapa 60 FPS, KML/KMZ & Texto Livre (`kmlImporter.ts`, `MapWorkspace.tsx`):** Renderização em `preferCanvas: true` + `requestAnimationFrame` + viewport culling (`pad(0.25)`), importador completo de `.KML`/`.KMZ` (Modo Referência e Modo Entidades Editáveis) com `fitBounds` e botão `KML: ON / OFF`, ferramenta `Texto (T)` georreferenciada e atalho `Coord. Manual`.
  - **Coordenada Manual Bidirecional, Modalidade IP & Deflexão (`PointCaptureModal.tsx`, `ServicesManagerModal.tsx`, `deflectionAndSummary.ts`):** Conversão instantânea UTM 23S ↔ Lat/Lon + cota Z, tipos `ACO` (4–12m Engastada/Flangeada), `ORNAMENTAL`, `PADRAO_ENTRADA` (`QM/CM`) e `CAIXA_PASSAGEM` (`CP`), suportes `S1–S4`/chicotes, `INSPECTION_QUICK_TAGS` e cálculo automático do ângulo de deflexão nos vértices.
  - **Croqui Avançado & Travamento (`CroquiWorkspace.tsx`, `CroquiSymbols.tsx`, `croquiCadTools.ts`):** Distância medida em campo (`manualLengthM` + `"Usar Auto"`), rede `AEREO` vs `SUBTERRANEO` com tipo de corte (`Asfalto/Terra/Concreto/Pedra`), travessias (`CROSSING_TYPES` + alerta CEMIG de altura mínima), interferência vegetal, camada KML com toggle PDF e proteção `isManuallyPositioned` ao auto-organizar rótulos.
  - **Exportação Completa (`sheetPagination.ts`, `croquiA4Exporter.ts`, `dxfExporter.ts`, `kmlExporter.ts`, `spreadsheetExporter.ts`, `completePackageExporter.ts`, `FieldModulesPanel.tsx`):** Área útil A4 Paisagem exata de **`277mm × 168mm`** full-bleed, DXF com 15 camadas (`POSTES_ACO_ORNAMENTAL`, `REDE_SUBTERRANEA`, `TEXTOS_LIVRES`, etc.), CSV com 14 colunas, KML com textos livres e **Pacote Completo `.ZIP`** (10 itens) + `"Exportar Apenas Fotos (.ZIP)"` + Resumo Quantitativo.
- **Validação:** **27 arquivos de teste / 109 testes passando (`vitest run`)**, `tsc -b && vite build` com código `0` (`style-DR1q6Rst.css`), `npx.cmd cap sync android` OK e APK compilado (`app-debug.apk`, `8.886.914 bytes`).

### [2026-12-04] Padrão CEMIG ND-3.1/ND-3.2, Autoria Exclusiva, Reconexão Wi-Fi/Auto-Backup, Gestão de Serviços e Zoom Legível
- **Melhorias & Correções Definitivas:**
  - **Autoria Exclusiva (`Brayan Silva e Neudson Miranda`):** Removidas menções a construtoras terceiras nos carimbos, rodapés PDF, título Electron e metadados DXF (`CROQUI GEORREFERENCIADO — PADRÃO TÉCNICO CEMIG (ND-3.1 / ND-3.2)`).
  - **Geometria Vetorial ND-3.1 (`CroquiSymbols.tsx`, `dxfExporter.ts`, `PointCaptureModal.tsx`):** Trafo axial com triângulo equilátero de vértice na ponta da haste (`L=10m`), ramo perpendicular 40% apenas com PR-MT + Terra (sem chave na haste), presets com `75 kVA` padrão + Número do Trafo + `P-` Particular, **Chave Fusível** desenhada na linha do vão da rede, **Seccionamento BT (`—||—`)** na borda do poste e **Setas de Encabeçamento** curtas sem `daN`.
  - **Isolamento por `serviceId`, Reconexão Automática & Auto-Backup (`projectService.ts`, `syncPersistence.ts`, `localWifiSync.ts`, `ServicesManagerModal.tsx`, `App.tsx`):** Cada serviço mantém armazenamento isolado (`havoc_service_<id>` + `Directory.Data/servicos/service_<id>.json` e `backups/backup_<id>.json` `.bak`), fila `Outbox`, reconexão Wi-Fi em 2s, sync delta em `250ms`, autoridade do Host (`FORCE_LOAD_HOST_SERVICE` salvando o serviço anterior do Cliente antes de trocar), botão **Concluir Serviço** e pop-up modal obrigatório de confirmação na exclusão manual.
  - **Zoom Legível, PDF Full-Area & `.DXF` Físico (`CroquiWorkspace.tsx`, `croquiA4Exporter.ts`, `exportFileHelper.ts`, `file_paths.xml`):** `visualZoomScale` proporcional ao zoom in sem encolher blocos, remoção do painel lateral no PDF `1:500`/`1:1.000` sem caixas escuras gigantes, e anexo físico `.dxf` no Android via `Filesystem.getUri` + `Share.share({ files: [uri] })`.
  - **Validação:** 26 suítes (104/104 testes passando), APK Android (`Havoc-debug.apk`) e executáveis Windows (`Havoc-Setup-Windows.exe` / `Havoc-Portable-Windows.exe`) gerados.

### [2026-12-03] Deslocamento e sobreposição de rótulos ao dar zoom, pan ou exportar Croqui
- **Sintoma:** Rótulos arrastados pelo usuário no Croqui ficavam deslocados ou amontoados ao alterar zoom/pan ou ao exportar prancha/relatório.
- **Causa raiz:** `getEffectiveLabelOffset` só convertia `dE`/`dN` quando `exportSheetOverride` estava ativo, usando `dx`/`dy` em pixels no restante dos casos e somando em cima dos recálculos automáticos de `labelLayouts`.
- **Correção:** Criado `src/lib/croquiViewport.ts` com `worldToCanvas(worldX + worldOffsetX, worldY + worldOffsetY, viewport)` e `canvasDeltaToWorldOffset`. Todos os arrastes de rótulos agora salvam apenas `(worldOffsetX, worldOffsetY)` em metros UTM e o editor, `DUAL_SPLIT`, exportação 300 DPI, relatório e `.DXF` consomem a mesma função pura.
- **Commit:** `3714083`

### [2026-12-02] Paginação automática `1:1.000` e rótulos de afastamento arrastáveis (Padrão Remo/CEMIG)
- **Implementação:** Criado `src/lib/sheetPagination.ts` (`planRealScaleSheets`) com seleção automática `A4 → A3 → A2 → A1`, fatiamento sequencial com 10% de sobreposição, linhas de corte `"CONTINUA NA FOLHA XX"` / `"CONTINUAÇÃO DA FOLHA YY"`, mini-mapa de articulação e PDF multipágina (`generateMultiSheetCroquiPdfBlob`), além de rótulos arrastáveis de afastamento (`curb:*`, `clearance:*`, `pole:*`, `span:*`) com *leader lines*.
- **Commit:** `c50c8e5`

### [2026-12-02] Cliques de desenho no Croqui deslocados (~240 px nas bordas)
- **Sintoma:** Ao clicar no SVG do Croqui com ferramentas de desenho, o vértice aparecia longe do cursor.
- **Causa raiz:** `<svg viewBox="0 0 920 650">` com `preserveAspectRatio="xMidYMid meet"` criava ~240 px de margem lateral em telas largas, e os handlers usavam `((clientX - rect.left) / rect.width) * W`. Além disso, elementos existentes chamavam `stopPropagation()`.
- **Correção:** Criado `src/lib/svgCoords.ts` (`clientPointToSvgCoords` via `getScreenCTM().inverse()` + `mapRectPointWithMeet`), proteção de `stopPropagation()` durante ferramentas de desenho, captura de ponteiro na caneta livre e mira CAD ao vivo.

### [2026-12-02] Bloqueio de `rollup.win32-x64-msvc.node` no Windows (`ERR_DLOPEN_FAILED`)
- **Sintoma:** `vite build` e `vitest run` falhavam com *"Uma política de Controle de Aplicativo bloqueou este arquivo"*.
- **Causa raiz:** Windows Smart App Control bloqueou o addon `.node` sem assinatura do Rollup padrão.
- **Correção:** Adicionado `"rollup": "npm:@rollup/wasm-node@^4.34.9"` em `devDependencies` + `"overrides": { "rollup": "$rollup" }` no `package.json`.

### [2026-12-02] Exportação `.DXF` silenciosa no Android e `NaN` em podas/cercas sem UTM
- **Sintoma:** Botão `.DXF` não baixava no Android e podas/ramais/cercas sem `easting`/`northing` pré-calculados geravam `NaN` no arquivo.
- **Correção:** Substituído download `<a download>` por `Filesystem.writeFile` + `Share.share` no Android (`exportFileHelper.ts`), corrigido `pointMap` → `safeCoordsByPointId` / `resolveSafeUtm` em `dxfExporter.ts`, e adicionados `TABLE LTYPE` + `TABLE STYLE` válidos para AutoCAD R12/2000.
