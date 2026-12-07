# 01 - Visão Geral e Arquitetura do Havoc

Voltar para [[00 - Painel Principal (Home)]]

---

## Stack Tecnológica
- **Frontend:** React 19, TypeScript 5.8, Tailwind CSS v4 (`@tailwindcss/vite`), Vite 6 (`vite-plugin-pwa`).
- **Bundler Windows:** `rollup` mapeado para `@rollup/wasm-node@^4.34.9` via `devDependencies` + `overrides` em `package.json`.
- **Mobile Nativo:** Capacitor 7 (`@capacitor/android`, `@capacitor/camera`, `@capacitor/filesystem`, `@capacitor/geolocation`, `@capacitor/share`, `@capacitor-community/speech-recognition`).
- **Desktop Nativo (Windows PC):** Electron 45 + Electron-Builder (`electron/main.js`, `electron/preload.js`, `src/utils/nativePlatform.ts`) com servidor LAN HTTP integrado e diálogos nativos Windows.
- **Banco Local Offline-First + Anti-Crash:** IndexedDB isolado por `serviceId` via `dexie` (`src/db/database.ts`, `src/db/projectService.ts`) + cópias redundantes em `Directory.Data/servicos/service_<id>.json` e `backups/backup_<id>.json` (`.bak`) + fila `Outbox` (`src/lib/syncPersistence.ts`).
- **Geodésia & Mapas:** `proj4` (SIRGAS 2000 UTM Fuso 23S ↔ WGS84 Lat/Lng ↔ Web Mercator), `leaflet`, `geotiff`, `sql.js` (MBTiles).
- **Exportação:** `jspdf` + `jspdf-autotable`, `docx`, `xlsx`, `jszip`, gerador CAD `.DXF` R12/2000 próprio.

---

## Módulos Principais

### 1. Croqui CAD & Projeção Unificada
- **`src/lib/croquiViewport.ts`**: Módulo puro único compartilhado entre editor interativo, prancha limpa `DUAL_SPLIT`, exportador de pranchas 300 DPI e snapshot do relatório técnico:
  - `createCroquiViewport(...)`
  - `worldToCanvas(worldX, worldY, viewport)` / `canvasToWorld(...)`
  - `canvasDeltaToWorldOffset(...)` / `resolveAnchoredLabelCanvasPos(...)`
- **`src/lib/svgCoords.ts`**: Mapeamento exato clique/arraste ↔ `viewBox` SVG (`getScreenCTM().inverse()` + fallback `xMidYMid meet`).
- **`src/components/CroquiWorkspace.tsx`**: Editor interativo de postes, vãos, cercas FAF/FAL, podas, blocos compostos CEMIG, traçado livre/polilinha sobre satélite com decalque CAD limpo, cortes técnicos, **Pinch-to-Zoom multitoque (`0.2x` até `15x`) + Pan** unificados no canvas principal e no espelho `DUAL_SPLIT`, `visualZoomScale` proporcional ao zoom (`Math.max(0.45, Math.min(2.6, Math.pow(zoom, 0.65)))`), caixas de poste e balões IP compactados em ~45% com *leader lines* ao centro `(0,0)`, seletor vegetal de 3 estados (`SEM_INTERFERENCIA`, `PODA_LEVE`, `PODA_PESADA_SUPRESSAO`) e avaliação de afastamento predial nos vãos.

### 2. Paginação Automática em Escala Real (`1:1.000`)
- **`src/lib/sheetPagination.ts`**:
  - Escala padrão **`1:1.000`** (opções `1:500`, `1:1.000`, `1:2.000` e modo *Manual*).
  - Seleção automática do menor formato (`A4 → A3 → A2 → A1`) pela extensão real em metros UTM.
  - Articulação sequencial automática em múltiplas folhas com **10% de sobreposição técnica**, linhas de corte (`"CONTINUA NA FOLHA 02"` / `"CONTINUAÇÃO DA FOLHA 01"`) e carimbo `FOLHA: 01/NN`.

### 3. Exportadores (`.DXF`, PDF, PNG, DOCX, XLSX, CSV, KML/KMZ, Dossiês & Pacote `.ZIP` 12 Itens)
- **`src/lib/exporters/dxfExporter.ts`**: AutoCAD R12/2000 com `TABLES` (`LTYPE`, `STYLE`, `LAYER` incluindo os 15 layers completos `POSTES`, `POSTES_ACO_ORNAMENTAL`, `VAOS_MT`, `VAOS_BT`, `REDE_SUBTERRANEA`, `EQUIPAMENTOS`, `ESTAIS`, `CONTRAPOSTES`, `IP_BALOES`, `PODAS`, `EDIFICACOES`, `CERCAS`, `EIXO_VIA`, `TEXTOS`, `TEXTOS_LIVRES`), fallback Lat/Lng → UTM, simbologia vetorial oficial **CEMIG ND-3.1/ND-3.2**, rótulos deslocados em `(worldX + worldOffsetX, worldY + worldOffsetY)` + *leader lines*, e `PRANCHAS_ARTICULACAO`.
- **`src/lib/exporters/croquiA4Exporter.ts` & `src/lib/sheetPagination.ts`**: Área útil A4 Paisagem exata de **`277mm × 168mm`** full-bleed (`marginMm = 10`, `stampH = 22mm`, sem faixa branca lateral) com carimbo exclusivo **Brayan Silva & Neudson Miranda**, linhas de corte entre folhas e `generateMultiSheetCroquiPdfBlob`.
- **`src/lib/exporters/completePackageExporter.ts`**:
  - **Pacote Completo `.ZIP` com 12 entregáveis padronizados** (`Havoc_${safeName}_${today}.zip`):
    1. `01_Croqui_Satelite_1_${escala}.pdf`
    2. `02_Croqui_CAD_Limpo_1_${escala}.pdf`
    3. `03_Relatorio_Tecnico_Quantitativo.pdf`
    4. `04_Caderno_Fotografico_Postes.pdf`
    5. `05_Relatorio_Tecnico_e_Fotografico_Podas.pdf`
    6. `06_Relatorio_Afastamento_Rede_Predial.pdf`
    7. `07_Projeto_CAD_SIRGAS2000_${nomeServico}.dxf`
    8. `08_Podas_${nomeServico}.kml`
    9. `09_Rede_Completa_${nomeServico}.kml`
    10. `10_Planilha_Levantamento_${nomeServico}.csv`
    11. `11_Backup_Projeto_${nomeServico}.json`
    12. `fotos/Postes/` e `fotos/Podas/` (`PODA_${refId}_Foto_${index}.jpg`)
  - **Dossiê Separado de Podas (`generatePruningsDossierZipBlob`):** Consolida `bundle.prunings`, pontos marcados com tags de poda e vãos com `PODA_LEVE`/`PODA_PESADA_SUPRESSAO`, gerando PDF técnico/fotográfico + KML exclusivo de podas + pasta `fotos/Podas/`.
  - **Relatório Dedicado de Afastamento de Rede Predial (`generateBuildingClearancePdfBlob`):** Consolida avaliações `buildingClearance` de pontos/vãos e registros `bundle.clearances` (`Relatorio_Afastamento_Rede_Predial_${nomeServico}.pdf`).
  - **Apenas Fotos (`generatePhotosOnlyZipBlob`):** Exporta `fotos/Postes/` e `fotos/Podas/`.
- **`src/lib/exporters/spreadsheetExporter.ts`**: Exportação `.CSV` com 14 colunas usando `formatRemoPoleSpec(pt)` (sem esforço `0 daN` ou traços órfãos), incluindo `Iluminacao_Publica` e `Angulo_Deflexao`, mais `.XLSX` multi-abas.
- **`src/lib/exporters/pdfExporter.ts`** + **`src/components/RoadClearanceReportSection.tsx`**: Relatório técnico com seção `3.2. Afastamento e Caracterização Viária` (diagrama transversal + tabela de 6 colunas replicando todos os postes).
- **`src/lib/exporters/exportFileHelper.ts`**: Escrita nativa no Android via `Directory.Documents` (`Havoc/<arquivo>`) + `Directory.Cache` + `Filesystem.getUri` + `Share.share({ files: [uri] })` para anexo físico direto (`.dxf`, `.pdf`, `.zip`, `.havoc`), diálogos nativos Windows no Electron e download Web via `Blob`.

### 4. Tablet 60 FPS, Teclado `adjustPan`, Esforço `daN` Opcional, Afastamento Predial & Modalidade IP
- **Modais Roláveis & Teclado Tablet (`AndroidManifest.xml`, `src/index.css`, `src/App.tsx`):** `android:windowSoftInputMode="adjustPan"`, classe `.havoc-modal-backdrop` (`position: fixed; inset: 0; z-index: 99999; overflow-y: auto; padding-bottom: 45vh`, sem `transform`/`will-change`) e listener global `focusin` (`150ms` → `scrollIntoView({ behavior: 'smooth', block: 'center' })`) em `[data-havoc-modal="true"]`.
- **Esforço Nominal (`daN`) Opcional (`src/types/models.ts`, `src/lib/remoCemigFormatting.ts`, `src/components/PointCaptureModal.tsx`):** `poleLoadDaN?: number | null`; opção `"Nenhum / Não se aplica"` para concreto e ocultação automática (`null`) para `ACO`, `ORNAMENTAL`, `PADRAO_ENTRADA` e `CAIXA_PASSAGEM` (exibindo `Aço 8m`, `Ornamental 4m`, `11m`, `11-300DT`, sem `8m-` ou `0 daN`).
- **Avaliação de Afastamento Predial (`src/components/BuildingClearanceFormSection.tsx`):** Seção reutilizável presente em `PointCaptureModal.tsx` e no modal de vão (`CroquiWorkspace.tsx`) com tipo de edificação/obstáculo, distâncias horizontal/vertical (m), nível de tensão, conformidade CEMIG ND-2.1/ND-2.7 e solução recomendada.
- **`src/components/HybridComboInput.tsx`**: Input controlado com sugestões clicáveis substituindo `<select>` nativo no WebView Android.
- **`src/lib/kmlImporter.ts`**: Parser de `.KML` e `.KMZ` (`JSZip`) suportando `<Point>`, `<LineString>`, `<Polygon>`, `<MultiGeometry>` com *Modo 1 (Camada de Referência)* e *Modo 2 (Converter em Entidades Editáveis)*, botão rápido `KML: ON / OFF` e `fitBounds` automático.
- **`src/lib/deflectionAndSummary.ts`**: Cálculo automático de ângulo de deflexão (`computeVertexDeflections`) entre vãos conectados, suporte a medição manual em campo (`manualLengthM`), modalidade **`ILUMINACAO_PUBLICA`** (`ACO` 4m–12m Engastada/Flangeada, `ORNAMENTAL`, `PADRAO_ENTRADA` `QM/CM`, `CAIXA_PASSAGEM` `CP`, suportes `S1–S4`, rede `SUBTERRANEO` com corte `Asfalto/Terra/Concreto/Pedra`), tags rápidas de inspeção (`INSPECTION_QUICK_TAGS`), travessias (`CROSSING_TYPES`) e resumo quantitativo (`buildQuantitativeSummary`).

### 5. Sincronização LAN em Tempo Real (`250ms`), Autoridade do Host & Reconexão Automática
- **`src/lib/localWifiSync.ts`** + **`src/lib/syncPersistence.ts`**: Envelope obrigatório `{ hostSessionId, activeServiceId, revision }`, eventos `FORCE_LOAD_HOST_SERVICE` / `POINT_UPSERT` / `POINT_DELETE` / `CANVAS_UPDATE` sobre endpoint `/delta` (`LocalSyncPlugin.java`, `electron/main.js`, `vite.config.ts`), transferência separada de fotos (`PhotoSyncQueue`) e reconexão automática em segundo plano (`2s`).

### 6. IA Híbrida & RAG Offline CEMIG
- **`src/lib/cemigRag.ts`**: RAG 100% offline das normas CEMIG (`ND 2.7`, `3.1`, `3.2`, `4.5`, `5.1`, `5.2`, `5.3`, `NBR 15688`, `NBR 5410`, `NR-10`) + suporte online a **Vertex AI Express (`AQ.*`)** e **Gemini AI Studio (`AIza*`)** usando proxy Vite (`/api/vertex-ai`, `/api/gemini-ai`) no navegador e `CapacitorHttp.post` no Android.
