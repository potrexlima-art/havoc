# 04 - Guia de Continuidade e Novo PC (Handoff IA)

Voltar para [[00 - Painel Principal (Home)]]

---

> [!IMPORTANT]
> Este documento esquematiza **tudo o que um novo PC e uma nova conversa com a IA precisam saber** para continuar o desenvolvimento do **Havoc** imediatamente, sem perder nenhuma regra técnica da **CEMIG**, padrão arquitetural ou histórico de correções.

---

## 1. Identidade e Regras Inegociáveis do Projeto

- **Nome do Sistema:** **Havoc — Engenharia & Topografia de Redes**
- **Autoria Exclusiva (obrigatória em todos os cabeçalhos, carimbos A4–A1, rodapés PDF, metadados DXF e UI):**
  - `CROQUI GEORREFERENCIADO — PADRÃO TÉCNICO CEMIG (ND-2.1 / ND-2.2 / ND-2.7 / ND-2.9 / ND-3.1 / ND-3.2 / ND-5.1 / ND-5.2)`
  - `Havoc — Engenharia & Topografia de Redes | Desenvolvido por Brayan Silva e Neudson Miranda`
  - **Proibido:** qualquer menção a construtoras ou empresas terceirizadas (como "Construtora Remo" ou "Padrão Remo") em textos visíveis, carimbos ou metadados exportados.
- **Sistema Geodésico Padrão:** **SIRGAS 2000 / UTM Fuso 23S** (`EPSG:31983`), com conversão bidirecional exata para WGS84 (`Lat/Lon`) via `proj4`.
- **Dispositivos Alvo Testados:**
  - **Smartphones Android:** POCO C85 (HyperOS) & Samsung Galaxy A16 (One UI) — com sync LAN em tempo real (`250ms`), câmera blindada (`largeHeap="true"`, checkpoint pré-câmera e fila de mídia).
  - **Tablets Android:** Layout fluido 60 FPS, teclado virtual com `adjustPan` + modais roláveis (`padding-bottom: 45vh` + `scrollIntoView` centralizado em `150ms`), `Pinch-to-Zoom` (`0.2x` até `15x`).
  - **Desktop Windows:** Web / PWA / Electron (`electron/main.js`).

---

## 2. Como Configurar o Projeto em Outro PC (Passo a Passo)

### A. Clonar o Repositório (Código + Vault do Obsidian Integrado)
```powershell
git clone https://github.com/potrexlima-art/havoc.git
Set-Location .\havoc
npm.cmd install
```
> O próprio repositório já inclui a pasta **`havoc-vault/`** (basta abrir essa pasta como Vault no **Obsidian**) e os binários atualizados **`Havoc-debug.apk`** e **`releases/Havoc.apk`**.

### B. Configurar Variáveis Locais (Opcional — IA Online)
Se quiser usar IA online (Gemini / Vertex AI) além do RAG CEMIG 100% offline, crie `.env.local` na raiz (nunca vai para o GitHub):
```env
VITE_GEMINI_API_KEY=SUA_CHAVE_AQUI
```

### C. Configurar `android/local.properties` no Novo PC
Se for compilar o `.APK` no novo PC, verifique/crie `android/local.properties` apontando para o Android SDK da máquina nova:
```properties
sdk.dir=C\:\\Users\\SEU_USUARIO\\AppData\\Local\\Android\\Sdk
```

### D. Comandos de Validação, Build e Geração de APK
```powershell
# 1. Rodar suíte completa de testes (27 arquivos / 109 testes)
npm.cmd test

# 2. Compilar TypeScript + Bundle Vite Offline (base: './', CSS único)
npm.cmd run build

# 3. Sincronizar assets com o projeto Android Capacitor
npx.cmd cap sync android

# 4. Compilar o APK Android via Gradle
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
Set-Location .\android
.\gradlew.bat assembleDebug --no-daemon
Set-Location ..
Copy-Item .\android\app\build\outputs\apk\debug\app-debug.apk .\Havoc-debug.apk -Force
Copy-Item .\android\app\build\outputs\apk\debug\app-debug.apk .\releases\Havoc.apk -Force
```

---

## 3. Mapa Esquematizado dos Arquivos Críticos do Código

| Domínio | Arquivos Principais | Responsabilidade |
| :--- | :--- | :--- |
| **Entrada & Estado Global** | `src/App.tsx`, `src/main.tsx`, `src/index.css`, `vite.config.ts` | Boot seguro (2000ms), gerenciamento de `activeServiceId`, sync LAN, listener global `focusin` (`150ms` `scrollIntoView`), classe `.havoc-modal-backdrop` (`z-index: 99999`, `padding-bottom: 45vh`). |
| **Modelos & Catálogos CEMIG** | `src/types/models.ts`, `src/lib/cemigNormsCatalog.ts`, `src/lib/remoCemigFormatting.ts`, `src/lib/deflectionAndSummary.ts` | Tipagem completa (`SurveyPoint`, `NetworkSpan`, `BuildingClearanceAssessment`, `poleLoadDaN?: number \| null`), formatação limpa `formatRemoPoleSpec` (sem `0 daN` ou traços órfãos), deflexão automática e quantitativos. |
| **Captura de Ponto, Vão & Afastamento Predial** | `src/components/PointCaptureModal.tsx`, `src/components/BuildingClearanceFormSection.tsx`, `src/components/HybridComboInput.tsx` | Coordenada manual bidirecional (UTM 23S ↔ Lat/Lon), modalidade Rede vs IP (`ACO`, `ORNAMENTAL`, `PADRAO_ENTRADA`, `CAIXA_PASSAGEM`), esforço `daN` opcional, câmera nativa blindada e avaliação de afastamento predial. |
| **Mapa 60 FPS & Importador KML/KMZ** | `src/components/MapWorkspace.tsx`, `src/lib/kmlImporter.ts` | Leaflet Canvas (`preferCanvas: true` + viewport culling), importador `.KML`/`.KMZ` offline (Modo Referência ou Entidades Editáveis), ferramenta Texto Livre (`T`). |
| **Croqui CAD Vetorial & Símbolos ND-3.1** | `src/components/CroquiWorkspace.tsx`, `src/components/CroquiSymbols.tsx`, `src/lib/croquiViewport.ts`, `src/lib/svgCoords.ts`, `src/lib/sheetPagination.ts` | Pinch-to-Zoom (`0.2x–15x`) no satélite e no espelho `DUAL_SPLIT`, blocos compactos (-45%) com *leader lines*, trafo axial invertido ND-3.1, chave no vão, seccionamento BT, cercas FAF/FAL e paginação automática `1:500`/`1:1.000`/`1:2.000` (`277mm × 168mm` A4 full-bleed). |
| **Exportadores Oficiais & Pacote `.ZIP` (12 Itens)** | `src/lib/exporters/completePackageExporter.ts`, `src/lib/exporters/croquiA4Exporter.ts`, `src/lib/exporters/dxfExporter.ts`, `src/lib/exporters/kmlExporter.ts`, `src/lib/exporters/spreadsheetExporter.ts`, `src/components/FieldModulesPanel.tsx` | Pacote `.ZIP` completo (12 itens), Dossiê Separado de Podas (`.ZIP` com PDF + KML exclusivo + `fotos/Podas/`), PDF dedicado de Afastamento Predial, DXF 15 camadas AutoCAD R12/2000, CSV 14 colunas e compartilhamento nativo Android (`exportFileHelper.ts`). |
| **Persistência, Câmera & Sync Wi-Fi LAN** | `src/db/database.ts`, `src/db/projectService.ts`, `src/lib/syncPersistence.ts`, `src/lib/localWifiSync.ts`, `src/lib/nativeCameraService.ts`, `android/app/src/main/AndroidManifest.xml` | Isolamento estrito por `serviceId`, backups redundantes `.json`/`.bak`, `adjustPan`, `largeHeap="true"`, recuperação `appRestoredResult` da câmera e sync LAN `250ms` Host/Cliente. |
| **Testes Automatizados** | `src/lib/__tests__/*.test.ts` (destaque: `tabletKmlIpAndZipPackage.test.ts`) | 27 suítes / 109 testes Vitest cobrindo geodésia, viewport, paginação, símbolos CEMIG, KML, DXF, PDFs e pacote `.ZIP` de 12 itens. |

---

## 4. Estrutura Oficial do Pacote `.ZIP` Completo (12 Entregáveis)

Gerado por `generateCompleteProjectZipBlob` em `src/lib/exporters/completePackageExporter.ts`:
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
12. Pastas de mídia separadas: `fotos/Postes/` e `fotos/Podas/` (`PODA_${refId}_Foto_${index}.jpg`)

---

## 5. Prompt Pronto para Iniciar Nova Conversa em Outro PC

> [!TIP]
> Ao abrir o projeto **Havoc** em outro computador e iniciar uma nova conversa com a IA, copie e cole o bloco abaixo:

```text
Estamos trabalhando no aplicativo Havoc (repositório clonado localmente).
Antes de qualquer alteração:
1. Leia todos os arquivos da pasta `havoc-vault/` (`00 - Painel Principal (Home).md`, `01 - Visao Geral e Arquitetura do Havoc.md`, `02 - Aprendizados e Boas Praticas Havoc.md`, `03 - Registro de Bugs e Correcoes.md` e `04 - Guia de Continuidade e Novo PC (Handoff IA).md`) para carregar toda a arquitetura, regras técnicas e histórico de decisões.
2. Mantenha estritamente o padrão técnico oficial da CEMIG (ND-2.1 / ND-2.2 / ND-2.7 / ND-2.9 / ND-3.1 / ND-3.2 / ND-5.1 / ND-5.2), datum SIRGAS 2000 UTM Fuso 23S e autoria exclusiva de Brayan Silva & Neudson Miranda (sem nenhuma menção a construtoras terceirizadas).
3. Sempre valide alterações rodando `npm.cmd test` e `npm.cmd run build`, e mantenha a pasta `havoc-vault/` atualizada ao concluir novas entregas.
```
