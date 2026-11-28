## フェーズ一覧

### v1（完了）

Phase 0〜30 は v1 で完了済み。バックエンド（Python / FastAPI / Adapter 層）は BLUEPRINT 準拠で実装済み（commit `77470cf`）。

### v2 再開発フェーズ（テックスタック刷新）

バックエンドは v1 から復元して維持。フロントエンドのみ Tailwind + shadcn/ui + Biome で再構築する。

| Phase | 名前 | 依存 | 状態 |
|-------|------|------|------|
| v2-0 | v2 ドキュメント整備 | — | ✅ |
| v2-1 | バックエンド復元 + 開発環境 | v2-0 | ✅ |
| v2-2 | フロントエンド基盤（Tailwind + shadcn/ui + Biome） | v2-1 | ✅ |
| v2-3 | API 型生成（openapi-typescript） | v2-2 | ✅ |
| v2-4 | Workspace 画面 — Data Panel | v2-3 | ✅ |
| v2-5 | Workspace 画面 — Model Panel | v2-4 | ✅ |
| v2-6 | Workspace 画面 — Results Panel + WebSocket | v2-5 | ✅ |
| v2-7 | テスト基盤（Vitest + Storybook + MSW） | v2-2 | ✅ |
| v2-8 | pre-commit + CI/CD（GitHub Actions + gh-action-pypi-publish） | v2-2 | ✅ |
| v2-9 | Jobs 画面再実装 | v2-6 | ✅ |
| v2-10 | Inference 画面再実装 | v2-9 | ✅ |
| v2-11 | E2E テスト（Playwright）+ 最終監査 | v2-10, v2-7, v2-8 | ✅ |
| v2-12 | Workspace 仕様差分是正 | v2-6 | ✅ |
| v2-13 | API 契約整合（Workspace / Jobs / Inference） | v2-12 | ✅ |
| v2-14 | Jobs 画面実装（§4.3 フル準拠） | v2-13, v2-9 | ✅ |
| v2-15 | Inference 画面実装（§4.4 フル準拠） | v2-14, v2-10 | ✅ |
| v2-16 | API 型生成・テスト基盤の実運用化 | v2-15, v2-7 | ✅ |
| v2-17 | 最終統合監査（requirements-audit 再実施） | v2-16, v2-11 | ✅ |
| v2-18 | LizyML-Widget 画面仕様統合 + LizyML v0.4.0 対応 | v2-5 | ✅ |
| v2-19 | LizyML v0.4.0 対応 — export_code API（H-0027） | v2-14 | ✅ |
| v2-20 | LizyML v0.4.0 対応 — Tune 進捗コールバック（H-0028） | v2-6 | ✅ |

### v3 機能拡張フェーズ（H-0035〜H-0053）

バックエンド基盤強化 → API 拡張 → フロントエンド UX 改善の順序で実施する。

| Phase | 名前 | 対象 Proposal | 依存 | 状態 |
|-------|------|--------------|------|------|
| v3-1 | バックエンド基盤強化（スレッド管理 + セキュリティ） | H-0038, H-0039, H-0040, H-0042 | — | ✅ |
| v3-2 | OpenMP デーモンスレッド劣化対策 | H-0036 | v3-1 | ✅ |
| v3-3 | API 拡張（Config パッチ + エラーコード） | H-0037, H-0041 | v3-1 | ✅ |
| v3-4 | WebSocket 再接続 + Fold 進捗表示 | H-0035, H-0047 | v3-1 | ✅ |
| v3-5 | openapi-typescript 生成型の実活用 | H-0043 | v3-3 | ✅ |
| v3-6 | Workspace UX 改善（Config ロック + セグメントボタン） | H-0048, H-0049 | v3-4 | ✅ |
| v3-7 | カラム値分布バー + CV Fold Preview | H-0044, H-0046 | v3-5 | ✅ |
| v3-8 | BlockedGroupKFold 専用 2軸エディタ | H-0045 | v3-7 | ✅ |
| v3-9 | Jobs 詳細画面の統一（KPI + LC フィルター + Importance） | H-0050, H-0051, H-0052 | v3-5 | ✅ |
| v3-10 | Search Space デフォルト Range 自動ポピュレート | H-0053 | v3-3 | ✅ |
| v3-11 | Re-tune Dashboard Phase A（Study Resume + Boundary Expansion 可視化） | H-0061 | v3-6 | ✅ |
| v3-12 | Re-tune Dashboard Phase B（Job lineage + Incremental checkpoint + Re-tune/Resume actions） | H-0062 | v3-11 | ✅ |
| v3-13 | Workspace 信頼性 Sprint（fit/tune body / UI-Pydantic drift contract / running lock / cross-hook funnel） | P-0086〜P-0092 | v3-9, v3-12 | ✅ |
| v3-14 | GUI E2E カバレッジ強化（Phase D 残）— B-1/B-2/B-4/B-5/B-6/B-8 + Phase C generator | gui-e2e-plan.md | v3-13 | 🟡 進行中 |

> 詳細な未着手バックログ・命名体系の Glossary は [docs/ROADMAP.md](docs/ROADMAP.md) を参照。

---

## Phase v2-0: v2 ドキュメント整備 ✅

**成果物:**
- HISTORY.md に H-0017〜H-0022（テックスタック変更 Proposal）を起票・accepted
- BLUEPRINT.md / CLAUDE.md のテックスタック記載を更新
- PLAN.md に v2 フェーズを追加

---

## Phase v2-1: バックエンド復元 + 開発環境

**依存:** v2-0

**方針:** v1 最終コミット（`77470cf`）からバックエンド Python コードを復元する。バックエンドは BLUEPRINT 準拠済みのため、コード変更は行わない。

**成果物:**
- `pyproject.toml`（v1 から復元 + pre-commit を dev deps に追加）
- `src/lizystudio/` 全ファイル（v1 から復元）
- `tests/` 全ファイル（v1 から復元）
- `uv sync` 完了
- `.pre-commit-config.yaml`（Ruff + Biome フック）

**タスク:**
1. `git checkout 77470cf -- pyproject.toml src/ tests/` でバックエンド復元
2. `pyproject.toml` に `pre-commit` を dev deps 追加
3. `uv sync` で依存解決
4. `uv run pytest` でバックエンドテスト通過確認
5. `uv run ruff check .` / `uv run mypy src/lizystudio/` 通過確認

**DoD:**
- [ ] `uv run pytest` パス
- [ ] `uv run ruff check .` パス
- [ ] `uv run mypy src/lizystudio/` パス
- [ ] `uv run lizystudio --help` が動作する

---

## Phase v2-2: フロントエンド基盤（Tailwind + shadcn/ui + Biome）

**依存:** v2-1

**成果物:**
- Vite + React 19 + TypeScript スキャフォールド
- Tailwind CSS v4 + shadcn/ui 初期化
- Biome 設定
- react-hook-form + zod
- lucide-react（アイコン）
- sonner（トースト）
- @tanstack/react-query
- react-router-dom
- react-plotly.js + plotly.js-dist-min
- 基本レイアウト（AppLayout + Sidebar）
- API クライアント基盤（`apiFetch`）

**タスク:**
1. `pnpm create vite frontend -- --template react-ts`
2. Tailwind CSS v4 セットアップ（`@tailwindcss/vite`）
3. `pnpm dlx shadcn@latest init` → 基本コンポーネント追加
   - button, input, select, checkbox, switch, dialog, accordion, tabs, table, badge, card, label, separator, dropdown-menu, progress, toast(sonner), tooltip, scroll-area, popover, command
4. `biome.json` 作成、`pnpm check` / `pnpm format` スクリプト定義
5. 依存追加: react-hook-form, zod, @hookform/resolvers, @tanstack/react-query, react-router-dom, react-plotly.js, plotly.js-dist-min, lucide-react, sonner
6. `frontend/src/lib/utils.ts`（cn ユーティリティ — shadcn/ui 標準）
7. `frontend/src/components/layout/AppLayout.tsx` — Sidebar + メインコンテンツ
8. `frontend/src/components/layout/Sidebar.tsx` — 3画面ナビゲーション
9. `frontend/src/App.tsx` — React Router + QueryClientProvider + ルーティング
10. `frontend/src/api/client.ts` — apiFetch ラッパー
11. `frontend/src/pages/WorkspacePage.tsx` — 空ページ（プレースホルダ）
12. `frontend/src/pages/JobsPage.tsx` — 空ページ
13. `frontend/src/pages/InferencePage.tsx` — 空ページ
14. Vite config に proxy 設定（`/api` → `localhost:8501`）

**DoD:**
- [ ] `pnpm build` 成功
- [ ] `pnpm check` が Biome で実行され成功
- [ ] Sidebar + 空ページのレイアウトがブラウザで確認できる
- [ ] ESLint / Mantine 関連ファイルが存在しない

---

## Phase v2-3: API 型生成（openapi-typescript）

**依存:** v2-2

**成果物:**
- openapi-typescript による型自動生成
- 生成型を使用する型安全な API クライアント

**タスク:**
1. `openapi-typescript` を devDependencies に追加
2. `pnpm generate:api` スクリプト定義
   - バックエンドサーバーを一時起動 → `/openapi.json` 取得 → 型生成 → サーバー停止
   - 生成先: `frontend/src/api/generated/schema.d.ts`
3. 型安全な API クライアント関数を生成型ベースで実装
   - `frontend/src/api/workspace.ts` — Workspace / Data API
   - `frontend/src/api/config.ts` — Config API
   - `frontend/src/api/jobs.ts` — Jobs API
   - `frontend/src/api/websocket.ts` — WebSocket クライアント
4. React Query カスタムフック（`frontend/src/hooks/`）
   - `useWorkspaceStatus`, `useDataColumns`, `useDataPreview`
   - `useConfig`, `useConfigSchema`, `useConfigValidation`
   - `useJob`, `useJobs`

**DoD:**
- [ ] `pnpm generate:api` で TypeScript 型が生成される
- [ ] API クライアントが生成型を参照している
- [ ] `pnpm build` 成功（型エラーなし）

---

## Phase v2-4: Workspace 画面 — Data Panel

**依存:** v2-3

**成果物:**
- Data Panel（BLUEPRINT §4.2.1 準拠）
  - Data Source（パス / アップロード）
  - Target / Task（自動検出 + 手動変更）
  - Column Settings テーブル（Excl + Type）
  - Cross Validation 設定
  - Feature Summary

**タスク:**
1. `frontend/src/components/workspace/DataPanel.tsx`
   - 5 セクション（Accordion 形式）
   - Data Source: Path 入力 + Load ボタン / ファイルアップロード（ドラッグ&ドロップ）
   - Target / Task: Select + 自動判定表示
   - Column Settings: shadcn Table（Checkbox + Select）
   - Cross Validation: Select（Strategy）+ Input（Folds）+ Select（Group column）
   - Feature Summary: 常時表示（数値・カテゴリ・除外の内訳）
2. Data Panel → Config 自動反映ロジック
   - Target 選択時: Task 自動判定、Column Settings 自動設定、CV デフォルト設定
   - Config フィールドへのマッピング（`data.path`, `data.target`, `data.task`, `features.*`, `split.*`）
3. `frontend/src/pages/WorkspacePage.tsx` に 3 パネルレイアウト + Data Panel 組込み

**DoD:**
- [ ] CSV パス指定 + Load でデータが読み込まれる
- [ ] Target 選択時に Task / Column Settings / CV が自動設定される
- [ ] Column Settings で Excl / Type の手動変更ができる
- [ ] Feature Summary がリアルタイム更新される
- [ ] Data Panel の設定が Config に自動反映される
- [ ] `pnpm build` + `pnpm check` 成功

---

## Phase v2-5: Workspace 画面 — Model Panel

**依存:** v2-4

**成果物:**
- Model Panel（BLUEPRINT §4.2.2 準拠）
  - Sticky ヘッダー（Fit/Tune タブ + 実行ボタン + Backend バッジ）
  - Fit タブ（JSON Schema 動的フォーム: Model / Training / Evaluation / Calibration）
  - Tune タブ（Model + Settings + Search Space）
  - Config Import / Export / Raw Config

**タスク:**
1. `frontend/src/components/workspace/ModelPanel.tsx`
   - Sticky ヘッダー: Tabs + Button + Badge
   - Backend 名・バージョンバッジ（`/api/backends` から取得）
2. `frontend/src/components/workspace/ConfigForm.tsx`
   - JSON Schema → フォーム動的生成（react-hook-form + zod）
   - 型マッピング: number→Input, boolean→Switch, enum→Select, string→Input, array→TagsInput
   - Accordion セクション（Model / Training / Evaluation / Calibration）
   - Calibration は binary 時のみ表示
3. `frontend/src/components/workspace/SearchSpace.tsx`
   - パラメータ型別 Mode（Fixed / Range / Choice）
   - Range: min/max/distribution/step
   - Choice: チップグループ
4. Config Import（YAML/JSON）/ Export（YAML）/ Raw Config（YAML モーダル）
5. Fit/Tune ボタン有効条件の実装

**DoD:**
- [ ] JSON Schema からフォームが動的生成される
- [ ] Fit タブの全セクションが動作する
- [ ] Tune タブの Search Space で Mode 切替が動作する
- [ ] Calibration が binary 時のみ表示される
- [ ] Config Import / Export / Raw Config が動作する
- [ ] Fit/Tune ボタンの有効条件が仕様通り
- [ ] `pnpm build` + `pnpm check` 成功

---

## Phase v2-6: Workspace 画面 — Results Panel + WebSocket

**依存:** v2-5

**成果物:**
- Results Panel（BLUEPRINT §4.2.3 準拠）
  - 初期状態（ガイドテキスト）
  - 実行中（プログレスバー + Fold/Trial ログ + Cancel）
  - Fit 完了（Score + Learning Curve + Plots + Accordion）
  - Tune 完了（Optimization History + Best Params + Score + Plots + Accordion）
  - エラー（エラーコード + View Full Log）
- WebSocket 進捗連携
- Workspace 3 パネルレイアウト完成

**タスク:**
1. `frontend/src/components/workspace/ResultsPanel.tsx`
   - 4 状態の切替表示
   - ヘッダー: `Fit/Tune #N — {model} — Status`
2. `frontend/src/components/workspace/ScoreTable.tsx` — IS / OOS / OOS Std
3. `frontend/src/components/workspace/PlotlyChart.tsx` — Plotly JSON ラッパー
4. `frontend/src/components/workspace/PlotSelector.tsx` — プロットセレクタ
5. Accordion セクション: Feature Importance / Fold Details / Parameters / Trial Results
6. `frontend/src/api/websocket.ts` — WebSocket 接続 + メッセージハンドリング
7. Running 状態: プログレスバー + Elapsed + Fold/Trial ログ + Cancel
8. Tune: Apply to Fit → Fit タブ切替
9. Workspace 状態ルール: ブラウザ再アクセス時は Results 空

**DoD:**
- [ ] Fit 実行 → Running → 完了 → 結果表示が動作する
- [ ] Tune 実行 → 完了 → Best Params + Apply to Fit が動作する
- [ ] WebSocket で進捗がリアルタイム更新される
- [ ] エラー時にエラーコード + View Full Log が表示される
- [ ] Cancel が動作する
- [ ] ブラウザ再アクセスで Results が空になる
- [ ] `pnpm build` + `pnpm check` 成功
- [ ] `uv run lizystudio` 起動 → ブラウザで Workspace の全操作が完結する

---

## Phase v2-7: テスト基盤（Vitest + Storybook + MSW）

**依存:** v2-2（v2-6 と並行可能）

**成果物:**
- Vitest 設定 + @testing-library/react
- Storybook 設定 + 主要コンポーネントのストーリー
- MSW ハンドラー設定

**DoD:**
- [ ] `pnpm test` が Vitest で実行され成功する
- [ ] `pnpm storybook` で Storybook が起動する
- [ ] MSW でモック API が動作する

---

## Phase v2-8: pre-commit + CI/CD

**依存:** v2-2（v2-6 と並行可能）

**成果物:**
- `.pre-commit-config.yaml`（Ruff + Biome）
- `.github/workflows/ci.yml`
- `.github/workflows/publish.yml`（pypa/gh-action-pypi-publish）

**DoD:**
- [ ] `uv run pre-commit run --all-files` 成功
- [ ] CI ワークフローが全ステップを定義
- [ ] publish ワークフローが gh-action-pypi-publish を使用

---

## Phase v2-9: Jobs 画面再実装

**依存:** v2-6

**成果物:**
- Jobs 画面（BLUEPRINT §4.3 準拠）
- Workspace Results Panel コンポーネントの再利用

**DoD:**
- [ ] BLUEPRINT §4.3 の全要素が実装されている
- [ ] フィルタ・ソート・Export・Re-fit・Delete が動作する

---

## Phase v2-10: Inference 画面再実装

**依存:** v2-9

**成果物:**
- Inference 画面（BLUEPRINT §4.4 準拠）

**DoD:**
- [ ] BLUEPRINT §4.4 の全要素が実装されている
- [ ] GT あり/なしの表示分岐が動作する

---

## Phase v2-11: E2E テスト + 最終監査

**依存:** v2-10, v2-7, v2-8

**成果物:**
- Playwright E2E テスト（主要導線 3 本）
- requirements-audit 再実行と乖離ゼロ確認
- 全品質ゲート通過

**DoD:**
- [ ] Playwright E2E テストが 3 導線で成功する
- [ ] `pnpm test` / `pnpm build` / `pnpm check` 成功
- [ ] `uv run pytest` / `uv run ruff check .` / `uv run mypy src/lizystudio/` 成功
- [ ] requirements-audit で P0/P1 差分 0 件

---

## Phase v2-12: Workspace 仕様差分是正（requirements-audit 2026-03-11）

**依存:** v2-6

**監査で確認した主な不足:**
- Data Panel の Path 入力が `TextInput + Browse` 仕様でなく `Browse` のみ
- Task が編集可能な Select ではなく Badge 表示のみ
- CV Folds が NumberInput ではなく Slider
- Model Panel ヘッダーに Backend 名/Version バッジがない
- Tune タブがプレースホルダー（Search Space UI 未実装）
- Raw Config が YAML ではなく JSON 表示
- Results Running 表示に Fold/Trial ログが不足
- `cancelled` 状態の表示分岐がない（Running 表示のまま残るケースあり）

**成果物:**
- BLUEPRINT §4.2.1 / §4.2.2 / §4.2.3 準拠の Workspace UI

**タスク:**
1. `frontend/src/components/workspace/DataPanel.tsx` を仕様準拠に修正
   - Path: `TextInput + Browse` の両方を提供
   - Task: `Select` で手動変更可能にする
   - CV Folds: `NumberInput` に置換
2. `frontend/src/components/workspace/ModelPanel.tsx` を仕様準拠に修正
   - Sticky Header に Backend badge（`lizyml vX.Y.Z`）を追加
   - Tune タブ Search Space Editor（Mode=Fixed/Range/Choice）を実装
   - Raw Config を YAML 表示に変更
3. `frontend/src/components/workspace/ResultsPanel.tsx` を仕様準拠に修正
   - Running: Fold/Trial の進捗ログ表示
   - `cancelled` 状態の明示表示（Running から遷移）
4. `frontend/src/pages/WorkspacePage.tsx` に Workspace 状態復元方針を実装
   - `workspace/status` を使った表示初期化（仕様に合わせて復元または空表示を統一）

**DoD:**
- [ ] Data Panel が §4.2.1 の入力仕様（Path/Task/Folds）を満たす
- [ ] Model Panel が §4.2.2 の Tune UI と Backend badge を満たす
- [ ] Results Panel が Running/Cancelled 表示要件を満たす
- [ ] Raw Config が YAML 表示で確認できる

---

## Phase v2-13: API 契約整合（Workspace / Jobs / Inference）

**依存:** v2-12

**注意（変更ゲート）:**
- API 変更を含むため、実装前に `HISTORY.md` へ Proposal を追加する

**監査で確認した主な不足:**
- Inference API が `job_id` query 必須（BLUEPRINT §5.4 は `{inf_id}` 単独参照）
- `DELETE /api/jobs/{job_id}` が Running でも実行可能
- `POST /api/jobs/{job_id}/export` の `report` が出力先未作成で 500 になる
- Cancel リクエスト後に `running` が長時間継続するケースあり
- `frontend/src/api/jobs.ts` が `split_summary`（underscore）を呼び 404
- `GET /api/workspace/data/describe` が `include=\"all\"` で非数値列も返す

**成果物:**
- BLUEPRINT §5.2 / §5.3 / §5.4 に準拠した API 契約

**タスク:**
1. Inference 参照系 API を `{inf_id}` 単独で解決可能にする（`job_id` query を不要化）
2. Running Job の Delete を 400 で拒否
3. Export report で出力ディレクトリを自動作成し 200 応答を保証
4. Cancel 実行後の状態遷移を保証（`running` -> `cancelled`）
5. `frontend/src/api/jobs.ts` の `split-summary` パス修正
6. `data/describe` を数値カラム統計に限定

**DoD:**
- [ ] Inference API が BLUEPRINT §5.4 のパス定義で動作する
- [ ] Running Job の Delete が拒否される
- [ ] Model / Report Export がどちらも成功する
- [ ] Cancel 後に Job が `cancelled` へ遷移する
- [ ] Jobs 画面側で Fold Details API が 404 にならない

---

## Phase v2-14: Jobs 画面実装（§4.3 フル準拠）

**依存:** v2-13, v2-9

**成果物:**
- `frontend/src/pages/JobsPage.tsx` を BLUEPRINT §4.3 準拠で実装

**タスク:**
1. 左パネル（360px 固定）: ステータス/タイプフィルタ + ジョブリスト
2. 右パネル: Workspace Results 相当 + Jobs 固有 Accordion（Config / Execution Log）
3. アクションバー: Inference / Export / Re-fit / Delete / Cancel の条件分岐
4. Export ダイアログ（Model/Report + Output Path）
5. 初回アクセス時の最新 Job 自動選択と未選択プレースホルダー

**DoD:**
- [ ] §4.3.1〜§4.3.4 の画面要素が実装される
- [ ] Running/Completed/Failed ごとの表示・操作条件が仕様通り
- [ ] Re-fit で Workspace に Config を引き継げる

---

## Phase v2-15: Inference 画面実装（§4.4 フル準拠）

**依存:** v2-14, v2-10

**成果物:**
- `frontend/src/pages/InferencePage.tsx` を BLUEPRINT §4.4 準拠で実装

**タスク:**
1. Setup Panel: Job Select / Data Source(Path+Upload) / Evaluation / SHAP / Run / History
2. Results Panel（GT あり）: Score(IS/OOS/Inf) / Plots / Predictions / SHAP / Warnings
3. Results Panel（GT なし）: Predictions / Distribution / Comparison / Download
4. History クリックで結果切替、Jobs 画面からの遷移パラメータ反映

**DoD:**
- [ ] GT あり/なしの2モードが仕様通り表示切替される
- [ ] Comparison と Download CSV が動作する
- [ ] History の表示条件（0件時は非表示）を満たす

---

## Phase v2-16: API 型生成・テスト基盤の実運用化

**依存:** v2-15, v2-7

**監査で確認した主な不足:**
- `frontend/src/api/types.ts` の手書き型を利用しており生成型を未使用
- `pnpm test` / `pnpm storybook` がプレースホルダー
- `vitest` / `storybook` / `msw` が `package.json` に未導入

**成果物:**
- 生成型ベース API クライアント + 実運用テスト基盤

**タスク:**
1. `frontend/src/api/generated/schema.d.ts` を参照する API 型へ移行
2. 手書き型（`frontend/src/api/types.ts`）を段階的に廃止
3. Vitest + MSW + Storybook の依存・設定・実行スクリプトを実装
4. API 契約テスト（Inference/job_id query 不要化、split-summary など）を追加

**DoD:**
- [ ] API クライアントが生成型を参照してビルド成功する
- [x] `pnpm test` が Vitest で実行される（89 tests passing）
- [ ] `pnpm storybook` が実際に起動する
- [x] API 契約テストで主要エンドポイントを検証できる（api-contract.test.ts）
- [x] `generate:api` スクリプトが正しい URL を参照する
- [x] CvSection 純関数テスト（cv-section.test.ts）が通過する

---

## Phase v2-17: 最終統合監査（requirements-audit 再実施）

**依存:** v2-16, v2-11

**成果物:**
- BLUEPRINT / HISTORY / AGENTS 準拠の監査完了レポート

**DoD:**
- [ ] requirements-audit で **未実装 0 / 重大乖離 0**
- [ ] Playwright 目視検証（Workspace / Jobs / Inference）を再実施
- [ ] API 実動検証（正常系/エラー系）ログを残す

---

## Phase v2-18: LizyML-Widget 画面仕様統合 + LizyML v0.4.0 対応（H-0029〜H-0032）

**依存:** v2-5（Model Panel 実装済み）
**変更ゲート:** H-0029〜H-0032（全 accepted）

**背景:** LizyML v0.4.0 対応 + LizyML-Widget の画面仕様を踏襲して BLUEPRINT を更新済み。

**成果物:**
- `pyproject.toml` のバージョン制約更新（`>=0.4.0,<0.5.0`）✅ 実施済み
- BLUEPRINT 更新 ✅ 実施済み（§4.2.1 CV, §4.2.2 Fit/Tune, §5.6 UI Schema）
- HISTORY Proposal H-0029〜H-0032 ✅ 起票・accepted 済み
- Backend: `lizyml_ui_schema.py` に capabilities, additional_params, calibration_methods, group 追加
- Frontend: Widget 準拠の全 UI コンポーネント更新

**タスク（Backend）:**
1. `lizyml_ui_schema.py` に `capabilities` セクション追加（`cv_strategies` 8種, `tune.allow_empty_space`）
2. `lizyml_ui_schema.py` に `additional_params`, `calibration_methods` リスト追加
3. `search_space_catalog` に `group` フィールド追加
4. `conditional_visibility` に `early_stopping.*` 連動条件追加
5. `calibration.n_splits` 非推奨の注記対応

**タスク（Frontend — Data Panel）:**
6. CV Strategy を 8 種 Segment buttons に拡張（`capabilities.cv_strategies` から動的）
7. Strategy ごとの条件付きフィールド実装（time_col, purge_gap, embargo, blocks/groups 等）
8. Folds を NumberInput（stepper）に変更

**タスク（Frontend — Fit タブ）:**
9. Model セクションを Smart Params / Model Params / Additional Params の3グループに分離
10. Feature Weights Editor 実装（Toggle + Multi-row editor）
11. Inner Validation の Select 表示（Training セクション内、enabled=ON 時）
12. Objective を Segment buttons に変更
13. Additional Params をカタログドロップダウン選択に変更
14. Evaluation / Calibration を `ui_schema` から動的取得に統一

**タスク（Frontend — Tune タブ）:**
15. Search Space テーブルのグループ分け表示
16. Tune 専用 Evaluation セクション追加（Optimization Metric + Additional Metrics）
17. direction 自動判定（`metric_direction` マップ）
18. Empty space 許可（Tune ボタン条件変更）
19. Fixed 値の Fit config 取り込み

**タスク（テスト）:**
20. Backend: UI schema の新フィールドテスト
21. Frontend: 新コンポーネントの Vitest テスト
22. 品質ゲート通過: `uv run pytest` + `uv run mypy` + `pnpm build` + `pnpm check`

**DoD:**
- [ ] Data Panel の CV が 8 種対応し条件付きフィールドが動的表示される
- [ ] Fit タブが Widget 準拠の3グループ構成
- [ ] Feature Weights Editor が動作する
- [ ] Tune タブが Widget 準拠の Evaluation + グループ分け
- [ ] `GET /api/backends/ui-schema` が capabilities 等を含む
- [ ] 全品質ゲート通過

---

## Phase v2-19: LizyML v0.4.0 対応 — export_code API（H-0027）

**依存:** v2-14（Jobs 画面実装後）
**変更ゲート:** H-0027（accepted 後に実装開始）

**背景:** LizyML v0.3.0 の `Model.export_code(path)` で LizyML 非依存のコードを生成可能になった。Jobs 画面から ZIP ダウンロードとして提供する。

**成果物:**
- `BackendAdapter` Protocol に `export_code()` メソッド追加
- `POST /api/jobs/{job_id}/export-code` エンドポイント
- Jobs 画面 Export セクションに「Export Code」ボタン

**タスク:**
1. `src/lizystudio/backends/base.py` — `export_code(model, path) -> str` メソッド追加
2. `src/lizystudio/backends/lizyml.py` — `model.export_code(path)` 呼び出し実装
3. `src/lizystudio/services/export.py` — `export_code_as_zip()` サービス関数
4. `src/lizystudio/api/jobs.py` — `POST /api/jobs/{job_id}/export-code` エンドポイント（ZIP レスポンス）
5. Frontend: Jobs 画面 Export ダイアログに「Export Code」オプション追加
6. テスト: Adapter / API / Service 各層のテスト
7. 品質ゲート通過

**DoD:**
- [ ] `POST /api/jobs/{job_id}/export-code` が ZIP を返す
- [ ] ZIP に `train.py`, `predict.py`, `requirements.txt` が含まれる
- [ ] Jobs 画面から Export Code がダウンロードできる
- [ ] `uv run pytest` + `uv run mypy` + `pnpm build` 通過

---

## Phase v2-20: LizyML v0.4.0 対応 — Tune 進捗コールバック（H-0028）

**依存:** v2-6（Results Panel + WebSocket 実装後）
**変更ゲート:** H-0028（accepted 後に実装開始）

**背景:** LizyML v0.1.3 の `TuneProgressInfo` を使い、Trial 単位の進捗をリアルタイムで WebSocket に配信する。

**成果物:**
- `LizyMLAdapter.tune()` が Trial 単位で `on_progress` を呼び出す

**タスク:**
1. `src/lizystudio/backends/lizyml.py` の `tune()` 内で `model.tune(progress_callback=fn)` を使用
2. `TuneProgressInfo.current_trial` / `total_trials` を `ProgressCallback` の `current` / `total` にマッピング
3. `message` に `best_score`, `latest_score`, `latest_state` を含める
4. テスト: モック `TuneProgressInfo` で `on_progress` 呼び出し回数を検証
5. 品質ゲート通過

**DoD:**
- [ ] Tune 実行中に Trial 単位の進捗が WebSocket に送信される
- [ ] Results Panel のプログレスバーが Trial 単位で更新される
- [ ] 既存テストが壊れない

---

# v3 機能拡張フェーズ

v2 で構築した基盤の上に、Widget 運用知見の移植・UX 改善・セキュリティ強化を行う。

---

## Phase v3-1: バックエンド基盤強化（スレッド管理 + セキュリティ）

**対象:** H-0038, H-0039, H-0040, H-0042

**依存:** なし（v2 完了が前提）

**方針:** 後続フェーズの土台となるバックエンド品質改善をまとめて実施。スレッド管理の安定化、メモリ保護、HTTP セキュリティヘッダー、セキュリティ方針文書化の 4 本を並行で進める。

**成果物:**
- `WorkspaceState._job_thread` によるスレッド join 保証（H-0040）
- DataFrame メモリ上限チェック（H-0038）
- CSP / X-Content-Type-Options / X-Frame-Options ミドルウェア（H-0039）
- BLUEPRINT.md §7 セキュリティ方針セクション（H-0042）

**タスク:**
1. **H-0040: ワーカースレッド join 漏れ対策**
   1. `WorkspaceState` に `_job_thread: threading.Thread | None` フィールドを追加
   2. `start_fit_async` / `start_tune_async` の冒頭で `_job_thread.join(timeout=5)` を実行
   3. join タイムアウト時のログ警告を追加
   4. `cancel_requested` 時にもスレッド参照を保持
   5. テスト: 連続 Fit でスレッドリソースが蓄積しないことを検証
2. **H-0038: DataFrame メモリ上限チェック**
   1. `security.py` に `check_dataframe_memory(df, max_bytes)` を追加
   2. `load_dataframe` 後に `df.memory_usage(deep=True).sum()` でチェック
   3. 環境変数 `LIZYSTUDIO_MAX_DF_MEMORY` 対応（デフォルト 2GB）
   4. 上限超過時は `FileInvalidError` を raise（ファイルサイズ + メモリ使用量をメッセージに含む）
   5. `/api/workspace/data/load` レスポンスに `memory_usage_bytes` を追加
   6. テスト: 上限超過データと正常データの両方を検証
3. **H-0039: CSP ヘッダー追加**
   1. `server.py` に CSP ミドルウェアを追加
   2. 本番モード CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://localhost:*; img-src 'self' data: blob:; font-src 'self'`
   3. `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY` を同時追加
   4. 開発モード（`--reload`）では CSP を緩和（HMR 対応）
   5. テスト: レスポンスヘッダーの検証 + Plotly レンダリングが CSP でブロックされないことを確認
4. **H-0042: セキュリティ方針文書化**
   1. BLUEPRINT.md に §7 セキュリティ方針セクションを追加
   2. YAML パース方針、ファイルアップロード手順、入力バリデーション、HTTP ヘッダー、localhost 前提の制限緩和を記載
5. 品質ゲート通過（`uv run pytest` + `uv run ruff check .` + `uv run mypy src/lizystudio/`）

**DoD:**
- [ ] 連続 Fit でスレッドが蓄積しない（`threading.active_count()` が安定）
- [ ] メモリ上限超過データで `FileInvalidError` が返る
- [ ] 本番モードで CSP / X-Content-Type-Options / X-Frame-Options ヘッダーが付与される
- [ ] 開発モードで HMR が正常動作する
- [ ] BLUEPRINT.md §7 にセキュリティ方針が記載されている
- [ ] 既存テストが全パス + 新規テスト追加

---

## Phase v3-2: OpenMP デーモンスレッド劣化対策

**対象:** H-0036

**依存:** v3-1（H-0040 のスレッド join 基盤が前提）

**方針:** OpenMP 検出時にサブプロセスベースのジョブワーカーにフォールバック。Widget の `subprocess_runner.py` パターンを移植する。

**成果物:**
- OpenMP 検出ユーティリティ（`services/openmp_detect.py`）
- サブプロセスジョブワーカー（`services/subprocess_runner.py`）
- `LIZYSTUDIO_FORCE_SUBPROCESS` 環境変数サポート

**タスク:**
1. `services/openmp_detect.py` を新規作成: `libomp.so` / `libgomp.so` の存在チェック関数
2. `services/subprocess_runner.py` を新規作成: テンポラリファイル経由で結果を返却するサブプロセスワーカー
3. `services/training.py` の `start_fit_async` / `start_tune_async` を修正: OpenMP 検出時または `LIZYSTUDIO_FORCE_SUBPROCESS=1` 時にサブプロセスワーカーを使用
4. サブプロセスワーカーの進捗コールバック統合（WebSocket への進捗転送）
5. テスト: `LIZYSTUDIO_FORCE_SUBPROCESS=1` でのフルフロー検証
6. 品質ゲート通過

**DoD:**
- [ ] `LIZYSTUDIO_FORCE_SUBPROCESS=1` でサブプロセスモードが強制される
- [ ] サブプロセスモードで Fit/Tune が正常完了する
- [ ] 進捗が WebSocket に転送される
- [ ] 非 OpenMP 環境で既存動作が維持される
- [ ] 既存テストが全パス

---

## Phase v3-3: API 拡張（Config パッチ + エラーコード）

**対象:** H-0037, H-0041

**依存:** v3-1（セキュリティ基盤が前提）

**方針:** API の表現力を拡張する。Config パッチプロトコル（PATCH エンドポイント）とエラーコード拡充を実施。

**成果物:**
- `PATCH /api/workspace/config` エンドポイント（set / unset / merge op）
- `CONFIG_BUILD_ERROR`、`CONFIG_IMPORT_ERROR`、`EXPORT_ERROR` エラーコード

**タスク:**
1. **H-0037: Config パッチプロトコル**
   1. `services/workspace.py` にパッチ適用ロジックを追加（`apply_config_patch`）
   2. パスバリデーション: 正規表現 + dunder 拒否
   3. `api/workspace.py` に `PATCH /api/workspace/config` エンドポイントを追加
   4. リクエストボディ: `{ "ops": [{ "op": "set"|"unset"|"merge", "path": "...", "value": ... }] }`
   5. エラーレスポンス: `INVALID_PATCH` (HTTP 422)
   6. テスト: 正常パッチ、不正パス、不正 op の検証
2. **H-0041: エラーコード拡充**
   1. `api/errors.py` に `ConfigBuildError`（400）、`ConfigImportError`（400）、`ExportError`（500）を追加
   2. `api/workspace.py` の config 関連エンドポイントで新エラーコードを使用
   3. `api/jobs.py` の export エンドポイントで `ExportError` を使用
   4. テスト: 各エラーコードが正しい HTTP ステータスとレスポンスを返すことを検証
3. OpenAPI スキーマ再生成（`pnpm generate:api`）
4. 品質ゲート通過

**DoD:**
- [ ] `PATCH /api/workspace/config` が正しく Config を部分更新する
- [ ] 不正パス/op で 422 が返る
- [ ] 新エラーコード 3 種が正しい HTTP ステータスで返る
- [ ] 既存 `PUT /api/workspace/config` が引き続き動作する
- [ ] OpenAPI スキーマが更新されている
- [ ] 既存テストが全パス + 新規テスト追加

---

## Phase v3-4: WebSocket 再接続 + Fold 進捗表示

**対象:** H-0035, H-0047

**依存:** v3-1（スレッド管理基盤が前提）

**方針:** WebSocket の信頼性向上と、Fold ごとのリアルタイムスコア表示を同時に実装。両方とも WebSocket + ResultsPanel に関わるため一括で進める。

**成果物:**
- WebSocket 指数バックオフ再接続ロジック
- `FoldProgressList` コンポーネント
- WebSocket 進捗メッセージの `fold_results` フィールド

**タスク:**
1. **H-0035: WebSocket 再接続**
   1. `frontend/src/api/websocket.ts` に指数バックオフ再接続を追加（1s → 2s → 4s → 8s → max 30s、最大 10 回）
   2. 再接続成功後に `GET /api/jobs/{job_id}` でジョブ状態を復元
   3. `onReconnect` コールバックを追加
   4. 最大リトライ超過時にトースト通知
   5. テスト: 再接続シーケンスの単体テスト
2. **H-0047: Fold 進捗リアルタイムスコア表示**
   1. `services/training.py` の進捗コールバックで fold 完了時に `fold_results` を含める
   2. `ws/progress.py` の WebSocket メッセージに `fold_results` フィールドを追加
   3. `frontend/src/components/workspace/FoldProgressList.tsx` を新規作成
   4. `ResultsPanel.tsx` の Running 状態に `FoldProgressList` を組み込み
   5. Storybook ストーリー追加
   6. テスト: fold_results の逐次更新を検証
3. 品質ゲート通過（バックエンド + フロントエンド）

**DoD:**
- [ ] WebSocket 切断後に自動再接続が発火する
- [ ] 再接続成功後にジョブ状態が正しく復元される
- [ ] Fold 完了時にスコアがリアルタイム表示される
- [ ] 最大リトライ超過時にユーザー通知が表示される
- [ ] Storybook に FoldProgressList ストーリーが存在する
- [ ] 既存テストが全パス + 新規テスト追加

---

## Phase v3-5: openapi-typescript 生成型の実活用

**対象:** H-0043

**依存:** v3-3（API 拡張後の最新 OpenAPI スキーマが前提）

**方針:** 手書き型（`types.ts`）から `generated/schema.d.ts` への段階的移行。API 関数の import 先を変更し、手書き型を削減する。

**現状（部分完了）:** バックエンドの FastAPI エンドポイントが `response_model` を宣言していないため、生成される `schema.d.ts` のレスポンス型はすべて `{[key: string]: unknown}` となっている。型移行は backend に `response_model` を追加した後に実施する。現時点では CI チェック（スキーマ同期確認）のみ完了。

**完了済み:**
- [x] `pnpm generate:api` で最新スキーマ生成・コミット
- [x] CI チェックスクリプト `frontend/scripts/check-api-types.sh` 追加
- [x] `package.json` に `check:api-types` スクリプト追加
- [x] `types.ts` に状況説明ドキュメントコメント追加
- [x] PLAN.md 更新

**残タスク（backend response_model 追加後）:**
- [ ] バックエンド各エンドポイントに Pydantic `response_model` を追加
- [ ] `pnpm generate:api` で型付きスキーマを再生成
- [ ] `frontend/src/api/workspace.ts` の型を `generated/schema.d.ts` に移行
- [ ] `frontend/src/api/jobs.ts` の型を移行
- [ ] `frontend/src/api/inference.ts` の型を移行
- [ ] `frontend/src/api/types.ts` から手書き API レスポンス型を削除（re-export のみ残す）
- [ ] コンポーネント側の import パスを必要に応じて調整

**DoD（完全完了時）:**
- [ ] API 関数が `generated/schema.d.ts` の型を直接参照している
- [ ] `types.ts` に手書きの API レスポンス型が存在しない
- [ ] `pnpm check` が全パス
- [ ] `pnpm test` が全パス

---

## Phase v3-6: Workspace UX 改善（Config ロック + セグメントボタン）

**対象:** H-0048, H-0049

**依存:** v3-4（WebSocket 再接続基盤が前提。Running 状態の正確な検出に必要）

**方針:** Workspace の操作性改善。Running 中の Config 編集ロック（誤操作防止）と Search Space の固定値エディタ改善を実施。

**成果物:**
- Running 中の Config フォーム操作ロック + インフォバー
- Search Space Fixed モードの少数 enum セグメントボタン化

**タスク:**
1. **H-0049: Running 中の Config 編集ロック**
   1. `ModelPanel.tsx` / `TuneTab.tsx` に Running 状態検出を追加
   2. Running 中: `pointer-events: none` + `opacity: 0.6` を Config フォームに適用
   3. フォーム上部にインフォバー（shadcn Alert, info variant）を表示
   4. Fit/Tune ボタンを "Running..." + disabled に変更
   5. Cancel ボタンのみ操作可能に維持
   6. テスト: Running 状態でのフォーム操作不可を検証
2. **H-0048: Search Space Fixed セグメントボタン**
   1. `SearchSpaceTable.tsx` の `FixedValueEditor` に分岐ロジックを追加
   2. enum 4 個以下 → shadcn ToggleGroup (`size="sm"`)
   3. enum 5 個以上 → Select ドロップダウン（現状維持）
   4. 閾値 `MAX_SEGMENT_OPTIONS = 4` を定数として抽出
   5. Storybook ストーリー追加
   6. テスト: 各パターンの表示切替を検証
3. 品質ゲート通過

**DoD:**
- [ ] Running 中に Config フォームが操作不可になる
- [ ] Cancel ボタンは操作可能
- [ ] 4 個以下の enum がセグメントボタンで表示される
- [ ] 5 個以上の enum は Select のまま
- [ ] Storybook にストーリーが追加されている
- [ ] 既存テストが全パス + 新規テスト追加

---

## Phase v3-7: カラム値分布バー + CV Fold Preview

**対象:** H-0044, H-0046

**依存:** v3-5（型生成の実活用が前提。API レスポンス型の整合性確保）

**方針:** CV 設定の視覚化コンポーネント群を構築。分布バーと Fold プレビューは後続の BlockedGroupKFold エディタ（v3-8）の部品となる。

**成果物:**
- `DistributionBar` コンポーネント（カテゴリ / 数値対応）
- `FoldPreview` コンポーネント（Train/Valid/Unused 色分け + テーブル）
- `GET /api/workspace/data/column-stats/{col}` レスポンスに `value_counts` 追加

**タスク:**
1. **H-0046: カラム値分布バー**
   1. `services/data.py` に `get_column_value_counts(col, top_n=20)` を追加
   2. `api/workspace.py` の `column-stats/{col}` レスポンスに `value_counts` を追加
   3. `frontend/src/components/workspace/DistributionBar.tsx` を新規作成
   4. カテゴリカル: 上位 N 値 + "other" セグメント（色分け）
   5. 数値: ヒストグラム風バー（ビン分割）
   6. ホバーツールチップ（値 + 件数）
   7. `DataPanel.tsx` の Column Settings テーブルに行展開（Accordion）で表示
   8. Storybook ストーリー追加
2. **H-0044: CV Fold Preview**
   1. split-preview エンドポイントのレスポンス確認（または新設）
   2. `frontend/src/components/workspace/FoldPreview.tsx` を新規作成
   3. サマリーバッジ: `"Total: {N} folds ({T} time × {G} groups)"`
   4. 期間フロー図: Train（青）/ Valid（橙）/ Unused（灰）カラーブロック
   5. 詳細テーブル: Fold #、構造、Train サイズ、Valid サイズ
   6. CvSection 下部に配置、CV 設定変更時に debounce 500ms でリフレッシュ
   7. Storybook ストーリー追加
3. 品質ゲート通過

**DoD:**
- [ ] カラム選択時に分布バーが表示される
- [ ] ホバーで値と件数が確認できる
- [ ] CV 設定後に Fold プレビューが表示される
- [ ] Train/Valid/Unused が色分けされている
- [ ] Storybook に両コンポーネントのストーリーが存在する
- [ ] 既存テストが全パス + 新規テスト追加

---

## Phase v3-8: BlockedGroupKFold 専用 2軸エディタ

**対象:** H-0045

**依存:** v3-7（FoldPreview + DistributionBar が部品として必要）

**方針:** Widget の `BlockedGroupKFold.tsx` パターンを移植。Blocks（時間軸）× Groups（エンティティ軸）の 2 軸設定を直感的に行えるエディタを構築する。

**成果物:**
- `BlockedGroupKFoldEditor` コンポーネント
- CvSection での条件分岐（strategy === `blocked_group_kfold` 時にエディタ切替）

**タスク:**
1. `frontend/src/components/workspace/BlockedGroupKFoldEditor.tsx` を新規作成
2. **Blocks サブセクション:**
   - カラム選択（Select）
   - ユニーク値分布バー（v3-7 の DistributionBar を使用）
   - カットオフ値チップ選択（クリックトグル、最終値は常に ON + disabled）
   - 結果の期間一覧（P0〜Pn）と各期間行数
   - モード切替: Expanding / Sliding（SegmentGroup）
   - Train Window: NumberInput（Sliding 時のみ表示）
3. **Groups サブセクション:**
   - カラム選択（Blocks カラムを除外）
   - n_splits: NumberInput (2-10)
   - stratify: SegmentGroup (auto / on / off)
   - shuffle: Switch
4. **Min Rows サブセクション:**
   - Min Train Rows / Min Valid Rows: NumberInput（nullable）
5. v3-7 の FoldPreview を統合（エディタ下部に表示）
6. `CvSection.tsx` に条件分岐を追加
7. Storybook ストーリー追加
8. テスト: 各サブセクションの操作と Config 出力の検証
9. 品質ゲート通過

**DoD:**
- [ ] BlockedGroupKFold 選択時に専用エディタが表示される
- [ ] カットオフ地点をチップで視覚的に選択できる
- [ ] Expanding/Sliding モードの切替が機能する
- [ ] Groups カラム選択で Blocks カラムが除外される
- [ ] FoldPreview と統合されている
- [ ] Storybook にストーリーが追加されている
- [ ] 既存テストが全パス + 新規テスト追加

---

## Phase v3-9: Jobs 詳細画面の統一（KPI + LC フィルター + Importance）

**対象:** H-0050, H-0051, H-0052

**依存:** v3-5（型生成の実活用が前提）

**方針:** Jobs 詳細画面と Workspace ResultsPanel の表示コンポーネントを共通化。KPI カード、LC メトリクスフィルター、Importance Kind セレクターの 3 点を一括で実装する。

**成果物:**
- `shared/MetricCards.tsx` 共通コンポーネント
- Jobs 詳細画面の KPI カード表示
- Jobs 詳細画面の LC メトリクスフィルター
- Jobs 詳細画面の Importance Kind セレクター

**タスク:**
1. **H-0050: KPI カード表示統一**
   1. `frontend/src/components/shared/MetricCards.tsx` を新規作成（ResultsPanel から抽出）
   2. `ResultsPanel.tsx` を `MetricCards` 使用に変更
   3. `CompletedContent.tsx` に `MetricCards` を追加
   4. ScoreSection をアコーディオン内に移動（"View Details" で展開）
   5. Storybook ストーリー追加
2. **H-0051: LC メトリクスフィルター**
   1. `CompletedContent.tsx` の PlotSection に `lcMetrics` state を追加
   2. Learning Curve 選択時にメトリクス chip フィルターを表示
   3. ResultsPanel と同じフィルター UI を共用
   4. テスト: chip 選択でプロットが更新されることを検証
3. **H-0052: Importance Kind セレクター**
   1. `CompletedContent.tsx` に `importanceKind` state を追加
   2. Importance 選択時に Kind セレクター（Segment group: Split / Gain / SHAP）を表示
   3. ResultsPanel と同じセレクター UI を共用
   4. テスト: Kind 切替でプロットが更新されることを検証
4. 品質ゲート通過

**DoD:**
- [ ] Jobs 詳細画面で KPI カードが表示される
- [ ] ResultsPanel と同じ `MetricCards` コンポーネントを使用している
- [ ] LC メトリクスフィルターが機能する
- [ ] Importance Kind セレクターが機能する
- [ ] Storybook に MetricCards ストーリーが追加されている
- [ ] 既存テストが全パス + 新規テスト追加

---

## Phase v3-10: Search Space デフォルト Range 自動ポピュレート

**対象:** H-0053

**依存:** v3-3（API 拡張完了が前提。CatalogEntry 型拡張が必要）

**方針:** Studio のハードコード `RANGE_DEFAULTS` を廃止し、Adapter 契約（`search_space_catalog`）から Range デフォルトを取得するよう変更。将来の Adapter 追加時に Studio 側のコード変更を不要にする。

**成果物:**
- `CatalogEntry` 型に `default_mode` / `default_range` フィールド追加
- LizyML Adapter に主要パラメータの Range デフォルト設定
- Studio の `RANGE_DEFAULTS` ハードコード削除

**タスク:**
1. `backends/types.py` の `CatalogEntry` に `default_mode: Literal["fixed", "range", "choice"] = "fixed"` と `default_range: RangeDefault | None = None` を追加
2. `backends/lizyml.py` の `search_space_catalog` に主要パラメータの Range デフォルトを設定:
   - `learning_rate`: `{ low: 0.01, high: 0.3, log: true }`
   - `num_leaves`: `{ low: 15, high: 127, log: false }`
   - `n_estimators`: `{ low: 50, high: 500, log: false }`
   - `max_depth`: `{ low: 3, high: 12, log: false }`
3. OpenAPI スキーマ再生成
4. `frontend/src/components/workspace/SearchSpaceTable.tsx` の `RANGE_DEFAULTS` / `KNOWN_PARAMS` を廃止
5. Adapter 契約の `default_mode` / `default_range` を参照するように変更
6. テスト: Adapter からのデフォルト取得、Studio のハードコード不在を検証
7. 品質ゲート通過

**DoD:**
- [ ] `search_space_catalog` のエントリに `default_mode` が含まれる
- [ ] Studio の SearchSpaceTable が Adapter 契約から Range デフォルトを取得する
- [ ] Studio の `RANGE_DEFAULTS` ハードコードが削除されている
- [ ] 既存テストが全パス + 新規テスト追加

---

## Phase v3-11: Re-tune Dashboard Phase A（H-0061）

**対象:** H-0061

**依存:** v3-6（Workspace UX 改善完了が前提）、lizyml >= 0.9.0（H-0068）

**方針:** LizyML 0.9.0 の Study Resume + Boundary Expansion（H-0068）を Studio の GUI から利用できるようにする。Phase A では **単一ジョブ内の multi-round 実行** に絞り、真の Job 間 resume（Model pickle + Job lineage）は Phase B（H-0062）で別 Proposal として扱う。

**成果物:**
- `TuningSummary` に `rounds` / `boundary_report` フィールド追加（後方互換）
- `LizyMLAdapter.tune()` の `re_tune` パラメータ対応（multi-round ループ + `TuningResult` シリアライズ）
- `POST /api/workspace/tune` で `tuning.re_tune` を受理
- Re-tune Settings アコーディオン（`RetuneSettingsSection.tsx`）
- Re-tune Dashboard（`RetuneDashboard.tsx` + 4 子パネル）
  - `RoundHistoryTable.tsx`
  - `SearchSpaceEvolutionPanel.tsx`
  - `BoundaryExpansionPanel.tsx`
  - `ConvergenceSignalPanel.tsx`
- `BLUEPRINT.md` §3.3.1 / §4.2.2 への仕様反映

**タスク:**
1. lizyml 依存を `>=0.9.0,<0.10.0` に pin 引き上げ
2. 共通型 `TuningSummary` に optional フィールド追加 + Adapter Protocol 更新
3. `LizyMLAdapter.tune()` の re_tune ループ実装 + n_rounds/n_trials の DoS ガード (20/10_000)
4. API モデルで `re_tune` Pydantic スキーマ追加
5. Frontend retune/ 配下に 5 コンポーネント新設（TDD 駆動）
6. `ResultsCompletedView` / `TuneTrialsSection` への Dashboard 統合
7. Learning Curve metric filter のバックエンド駆動化（H-0061 に巻き込まれた pre-existing bug）
8. BLUEPRINT / HISTORY / PLAN の仕様同期
9. 品質ゲート通過（pytest / mypy / ruff / vitest / biome / pnpm build）

**DoD:**
- [x] `TuningSummary` に `rounds` / `boundary_report` が追加されている（いずれも optional）
- [x] `POST /api/workspace/tune` に `tuning.re_tune={n_rounds, expand_boundary, boundary_threshold}` を含む Config を送信すると multi-round 実行が走る
- [x] Re-tune Dashboard 4 パネルが Tune 完了画面に表示される
- [x] 最終ラウンドで `expanded_dims` が空かつ改善量が閾値未満なら "Converged — proceed to Fit" バナーが表示される
- [x] `re_tune` 未指定の従来 Tune に影響がない
- [x] Learning Curve metric filter が backend の `fit_result.history` ベースに修正されている（副次修正）
- [x] pytest / mypy / ruff / vitest / biome / pnpm build がすべて緑
- [x] Backend カバレッジ 80%+ を維持
- [x] BLUEPRINT §3.3.1 / §4.2.2 に仕様が反映されている

**Phase B (H-0062) で対応する項目:**
- 完了ジョブからの Re-tune (+N trials) ボタン（Job 間 resume）
- Model pickle 永続化 + `parent_job_id` によるジョブ系譜
- Lineage ツリー表示 UI

---

## Phase v3-12: Re-tune Dashboard Phase B（H-0062）

**対象:** H-0062

**依存:** v3-11（Phase A 完了が前提）, lizyml >= 0.9.0（H-0068）

**方針:** Phase A の単一ジョブ内 multi-round 実行を、**Job 間 resume + Incremental checkpoint** に拡張する。Tune 実行中の各 trial 完了時に model.pkl を atomic rename で保存することで、途中クラッシュからの復旧と完了済みジョブからの追加実行を同一の経路で実現する。

**成果物:**
- `BackendAdapter.save_checkpoint` / `load_checkpoint` Protocol 追加
- `LizyMLAdapter` での cloudpickle ベース実装 + atomic rename
- `model_meta.json` (pickle schema + version info) の永続化
- `preflight_pickle_check` (tune 開始前の最小限検査)
- `Job.parent_job_id` フィールド + lineage ツリー / cascade delete
- 同一 parent からの並行 Re-tune を防ぐ exclusive lock
- `POST /api/jobs/{id}/retune` / `POST /api/jobs/{id}/resume` エンドポイント
- `DELETE /api/jobs/{id}?cascade=bool` 拡張
- 4 新エラーコード（PICKLE_PREFLIGHT_FAILED / PICKLE_INCOMPATIBLE / PARENT_LOCKED / PARENT_HAS_ACTIVE_CHILDREN）
- Frontend: `RetuneActionButton` / `ResumeActionButton` / `JobLineageTree`
- BLUEPRINT §3.4.4 / §4.3 / §6.1 への仕様反映

**タスク:**
1. cloudpickle を pyproject.toml に明示宣言
2. Protocol に `save_checkpoint` / `load_checkpoint` 追加
3. LizyMLAdapter で cloudpickle + atomic rename 実装、`_bridge` callback で trial 完了時に hook
4. Pre-flight check 実装
5. `Job.parent_job_id` 追加 + JobStore lineage helpers (get_child_job_ids / get_lineage_tree / has_active_children)
6. Per-parent exclusive lock (in-memory)
7. Cascade delete + 4 新エラーコード
8. 新 API endpoints (retune / resume / lineage / cascade DELETE)
9. `start_retune_async` ヘルパー (parent pickle を child にコピー → load → tune resume)
10. Frontend: 3 新コンポーネント + ResultsCompletedView / ResultsPanel への統合
11. 品質ゲート通過

**DoD:**
- [x] Tune 実行中、各 trial 完了時に `{job_id}/model.pkl` が atomic rename で更新される
- [x] SIGKILL されても直前までの trial は無傷で残る (incremental checkpoint)
- [x] Pre-flight が書き込み権限/picklable 検査で tune 前に失敗を検出
- [x] `model_meta.json` に lizyml/lightgbm/optuna バージョンと pickle schema が記録される
- [x] Re-tune/Resume 時のメジャーバージョン不一致が `PICKLE_INCOMPATIBLE` で拒否される
- [x] `POST /api/jobs/{id}/retune` が completed tune job から child job を作成
- [x] `POST /api/jobs/{id}/resume` が failed tune job から child job を作成し、残り trials を実行
- [x] 同一 parent への 2つ目の Re-tune/Resume が `PARENT_LOCKED` (409) で拒否される
- [x] Cascade delete が parent と全 descendant を再帰的に削除
- [x] Active children がある parent への DELETE は `?cascade=true` 必須
- [x] `[Re-tune (+N trials)]` ボタンが Tune 完了画面に表示
- [x] `[Resume (X trials remaining)]` ボタンが Failed Tune 画面に表示
- [x] `parent_job_id` を持つ child job では両ボタンが disabled + tooltip
- [x] Lineage tree が Jobs 画面で parent ↔ children 関係を表示
- [x] Phase A の re_tune 実行が影響を受けない（後方互換）
- [x] pytest / mypy / ruff / vitest / biome / pnpm build がすべて緑
- [x] BLUEPRINT §3.4.4 / §4.3 / §6.1 に仕様が反映されている


---

## Phase v3-13: Workspace 信頼性 Sprint（P-0086〜P-0092）✅

**期間:** 2026-04-25 〜 2026-04-30

**対象 Proposal:** P-0086 / P-0087 (Phase 1+2) / P-0088 / P-0089 / P-0090 / P-0091 / P-0092

**動機:** post-#271 smoke で複数の cross-hook write race と silent rejection を観測。Workspace の write path を「観察できる単一 funnel」に集約し、ConfigForm / useConfigSync / useTargetSelection / useModelPanelData / useDataPanel / WorkspacePage の 6 writer を順次 funnel 経由化することで、設計レベルで race 条件を解消した。

**成果物:**
- `useConfigWriteFunnel.ts` + `useConfigWriteFunnelContext.tsx`（FIFO + per-reason 直列化 + same-reason coalesce）
- `cv-state.ts` で CV state machine を ConfigForm から抽出
- `B-3 workspace-cv.spec.ts` で 7 strategy 巡回が green（P-0092 hypothesis 検証）
- `tests/regression/test_reg_0279_workspace_locked_during_run.py` でバックエンド INV-1〜INV-4 をロック
- `tests/contract/test_ui_schema_pydantic_alignment.py` で UI schema ↔ Pydantic drift をロック（P-0087 Phase 1+2）
- `/api/workspace/status` に `files_root` 追加（P-0088）+ E2E globalSetup で env fingerprint 検証
- `/fit` `/tune` に optional `config` body を追加（P-0086）

**主要 PR:** #260〜#264, #281〜#287, #288, #289, #290〜#295, #296, #298 系（後続 hardening は #300/#303/#306〜#310）

**DoD:**
- [x] B-3 e2e spec が 7/7 strategy で green（P-0092 hypothesis 証明）
- [x] `tests/contract/` で UI schema drift がブロック可能
- [x] `tests/regression/` で running-lock の INV-1〜INV-4 がロック
- [x] post-merge 監査の H-1〜H-4 / G-1〜G-8 / Issue #298 が解消（HISTORY.md §P-0092 follow-ups 参照）
- [x] pytest / mypy / ruff / vitest / biome / pnpm build がすべて緑

---

## Phase v3-14: GUI E2E カバレッジ強化（gui-e2e-plan.md Phase D 残）✅

**動機:** Phase A の Config field × E2E カバレッジが約 18% にとどまる。残 80% のフィールド（B-1/B-2/B-4/B-5/B-6/B-8 + Phase C generator）を計画的に埋める。

**対象 Proposal/Plan:** `docs/gui-e2e-plan.md` Phase B 残 + Phase C generator、`docs/ROADMAP.md` §3 で進捗管理

**サブフェーズ:** 規模が大きいため、各 PR 単位で独立に進めて OK（HISTORY.md の Proposal は不要、ROADMAP.md §3 で進捗追跡）

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-14a | B-4 Feature Weights editor spec | ✅ | #312 |
| v3-14b | B-5 Column Settings spec | ✅ | #313 |
| v3-14c | B-1 Jobs UI spec | ✅ | #316 |
| v3-14d | B-6 Preset Load reflection 拡張 | ✅ | #314 |
| v3-14e | Phase C fixture loop 起動（22 フィールド） | ✅ | #317〜#325 |
| v3-14f | B-8 mobile spec + Issue #304 完全クローズ | ✅ | #318 + Issue #304 closed 2026-04-30 |
| v3-14g | B-2 Inference history click 拡張 | ✅ | #315 |
| v3-14h | B-3b BlockedGroupKFold 専用 spec | 🔴 deferred | funnel state 問題で当面 component test 経由（`docs/ROADMAP.md` §4.1 参照） |

**DoD:**
- [x] Phase A マトリクスの主要 22/40 field をカバー（残り 18 は UI 露出無し / 隠しフィールド / 複合 UI のため対象外、`docs/ROADMAP.md` §4.2 末尾「カバー困難」表参照）
- [x] Issue #304 の DataPanel skip / mobile skip がすべて整理（DataPanel 2 件は削除 + 代替カバー記載、mobile 6 件は B-8 へのポインタ付き）
- [x] Phase C generator が fixture 行追加だけで新規フィールド E2E をカバーできる状態
- [x] CI の e2e-chromium が安定して green

---

## Phase v3-15: WebSocket terminal-replay（P-0093 / Issue #327）✅

**期間:** 2026-05-01

**対象 Proposal:** P-0093

**動機:** 高速 Fit (< 3 秒) で `ProgressBroadcaster.send()` が subscribe 前 message を破棄し、UI の terminal-detection が 2〜4 秒遅延（`useJob` polling fallback 経由）。直近 Workspace 運用ログで「同一 config・8 秒間隔の連続 Fit」が観測され、ユーザーの再試行行動を裏付けた。

**成果物:**
- `ProgressBroadcaster._last_terminal` per-jobId cache + TTL ベース lazy GC
- `subscribe()` が cache 内 terminal を queue の first message として注入
- `MetricsRegistry.progress_terminal_replayed_total` Counter 追加
- 環境変数 `LIZYSTUDIO_WS_TERMINAL_TTL_S` で TTL 上書き（default 300 秒）
- `tests/test_progress.py::TestTerminalReplay` 7 ケース（INV-1 / INV-2 / INV-3 / metric / TTL env）

**主要 PR:** TBD（fix/issue-327-ws-terminal-replay）

**DoD:**
- [x] `tests/test_progress.py` 全 30 件 green（既存 23 + 新規 7）
- [x] `tests/test_metrics_registry.py` / `tests/test_metrics_api.py` 全 green
- [x] mypy / ruff / ruff format 全 green
- [x] HISTORY.md P-0093 Proposal が Approved
- [x] BLUEPRINT 変更不要（wire format 変更なし、内部実装のみ）
- [ ] CI（develop ブランチ）で e2e 含む全 gate green（PR 作成後に確認）

---

## Phase v3-16: pytest-benchmark performance baseline（P-0094 / Issue #27 (a)）✅

**期間:** 2026-05-01

**対象 Proposal:** P-0094

**動機:** B/C coupling refactor 後の services/training/jobs に perf regression 検知装置がない。LizyML adapter の fit 1 cycle のベースライン (mean / stddev) を継続測定する。

**サブフェーズ:**

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-16a | P-0094 Proposal 起票 | ✅ | #333 |
| v3-16b | 実装：`pyproject.toml` + `tests/bench/` + nightly.yml job | ✅ | #334 |

**DoD:**
- [x] HISTORY.md P-0094 が **Approved**（PR #334 で Decision 行を Pending → Approved に更新）
- [x] `pyproject.toml` に `pytest-benchmark>=4.0` 追加 + `[tool.pytest.ini_options]` の addopts に `--benchmark-skip`
- [x] `tests/bench/test_bench_lizyml_fit.py` で 100k 行 synthetic CSV → fit 1 cycle の bench
- [x] `.github/workflows/nightly.yml` に bench job 追加、JSON artefact upload（90-day retention）
- [x] CI 標準 PR の backend ジョブ実行時間が増えていない（addopts skip 効果確認、local: `pytest -q` で bench 1 skipped）
- [x] nightly bench job 初回 baseline 取得は次の nightly 実行で確認予定（local: mean ≈ 13.5 s / stddev ≈ 1.5 s on 3 rounds）

---

## Phase v3-17: v0.5 R-1.1 — Slot release invariant 6 経路検証（P-0099 INV-1 / INV-5）

**期間:** v0.5 着手後 1 週間（LizyML #105 と独立）

**対象 Proposal:** P-0099

**Entry criteria:**
- HISTORY.md P-0099 が **Approved**（user 承認）
- Issues #358 / #359 / #360 / #384 に P-0099 の child label が貼られている

**動機:** v0.4 までで slot release 系 regression が 5 連続発生（P-0086〜P-0091 周辺）した根本原因は不変条件の事前文書化不在。v0.5 R-1.4 で `paused` 状態を追加する前に、6 経路（normal / cancel / exception / SIGKILL / WebSocket切断 / browser閉じる）すべてで `active_job_id` が release されることを invariant test で固定する。

**サブフェーズ:**

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-17a | INV-1 / INV-5 の invariant test を `tests/regression/test_inv_slot_release.py` に書く（RED phase） | 🟢 path 1/2/3/5 + INV-5 monotonic + concurrent slot ownership = 7 tests pass、path 4 (SIGKILL) は xfail strict (v3-19 待ち) | feat/v3-17-r11-slot-release-invariant |
| v3-17b | 既存 release 経路の audit + 抜け落ちを修正（GREEN phase） | 🟢 audit 完了 — paths 1/2/3 は `_run_job_core.finally`、path 5 は `ProgressBroadcaster.subscribe/unsubscribe` が active slot に touch しない設計を test で固定。抜け落ちは path 4 のみで v3-19 へ送る | 同上 |
| v3-17c | Playwright で WS切断 / browser閉じる経路を E2E 化 | 🟢 完了 — `frontend/tests/e2e/slot-release-paths.spec.ts` で path 5 (WS disconnect) + path 6 (page close) を実機 verification。INV-1 + INV-7 を `POST /workspace/fit` の 409/200 応答で count-based assertion 化 | feat/v3-17c-slot-release-playwright |

**DoD:**
- [x] `tests/regression/test_inv_slot_release.py` で 6 経路の invariant test を 1 ファイル化、path 1/2/3/5 が green、path 4 は `xfail(strict=True)` で v3-19 entry を pin
- [x] `tests/regression/test_inv_slot_release.py` 内の `test_inv5_cancel_observation_monotonic_*` 2 関数で `is_cancel_requested` の monotonic 性 (single-thread + 8-thread concurrent reader) を確認 (INV-5)
- [x] Playwright `frontend/tests/e2e/slot-release-paths.spec.ts` で WS切断 + browser閉じるの 2 経路を実機 verification（v3-17c）— `POST /workspace/fit` の 409/200 応答で「terminal まで slot 保持」を count-based assertion 化
- [ ] `services/jobs.py:JobStore` に `assert _active_job_id is None or _active_job_id == job_id` 等の runtime guard が encode 済 — 既存の release_active は意図的に permissive (sliently no-op on wrong-owner) なので、v3-19 (subprocess crash watchdog) と同じ PR で wrong-owner release を warning log に格上げする方針で defer

**Exit criteria:** 上記 DoD すべて green。次は v3-18。

---

## Phase v3-18: v0.5 R-1.2 — Cancel + completion interleaving defense-in-depth（P-0099 INV-5）

**期間:** v3-17 完了後 0.5 週間（rescope 済 — 当初 1 週間想定）

**対象 Proposal:** P-0099 INV-5（write-side defense-in-depth）

**動機 (rescope, 2026-05-06):** 当初 v3-18 は Issue #358 を cancel race の reproducer として固定する想定だったが、audit 結果 #358 は frontend の cv.strategy revert (config-sync race、cancel race ではない) で 2026-05-03 に PR #368 で close 済。実装コードの cancel-write は cooperative cancel として構造的に正しい（`_run_job_core` の cb が `CancelledError` を raise → `except` で `status="cancelled"`、completion 経路と排他、`clear_cancel` は finally 内で `release_active` の後 → INV-5 monotonic は structural 保証）。v3-17 で read-side INV-5 は既にカバー済。

このため v3-18 は **cancel + completion interleaving の write-side を defense-in-depth で test pin する 0.5 週フェーズ** に再 scope する。memory `feedback_count_budget_assertions` の lesson を踏まえ count-based assertion を採用、「storm/race の test は count しろ、eventually settle で済ませるな」。

**Entry criteria:** v3-17 完了。

**サブフェーズ:**

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-18a | `tests/regression/test_inv_cancel_completion_interleaving.py` で 3 件の interleaving test を pin（cb 間 cancel→cancelled / 16 並行 count-balance / post-terminal cancel non-mutation） | 🟢 完了 | feat/v3-18-r12-cancel-race-rescope |
| ~~v3-18b~~ | ~~Issue #358 reproducer~~ | ❌ 不要 — #358 は別バグ系で PR #368 で close 済 | — |
| ~~v3-18c~~ | ~~services/training.py で cancel observation を pre-terminal-write に固定~~ | ❌ 不要 — 既存の cooperative cancel 設計で structural 保証済（audit 結果） | — |

**DoD:**
- [x] cancel-between-cb-calls の cooperative-cancel が `status="cancelled"` を produce する deterministic test
- [x] 16 並行 cancel-during-completion で `count(cancelled) + count(completed) == n_runs` の count-based assertion
- [x] post-terminal `request_cancel` が persisted `completed` を mutate しない negative test
- [x] PLAN.md / ROADMAP.md / HISTORY.md の Issue #358 / #359 drift 整理（#358 = frontend bug, fixed by #368; #359 = job-num drift, fixed by #366）

---

## Phase v3-19: v0.5 R-1.3 — Subprocess crash 復旧 + atomic meta.json（P-0099 INV-2 / INV-6）

**期間:** v3-18 完了後 1 週間

**対象 Proposal:** P-0099

**動機:** OpenMP detection で subprocess に行く経路は kill -9 で死ぬと親が状態を見失う既知のリスク。`meta.json` の atomic write も子プロセスが mid-write で死ぬと file が壊れる。R-1.4 (Tune resume) で trial-level checkpoint を書く前に、書き込み一貫性を保証する。

**Audit (2026-05-06):**
- 既存の `meta.json` 書き込みは `lizystudio/storage/versions.py:write_versioned_json` (`tmp + os.replace`) に集約済 (H-0082, Issue #232)。**fsync が欠けていた** ため kill -9 でカーネル buffer flush 前にプロセスが死ねば canonical path が空 / 部分のまま rename される。
- subprocess crash recovery は既に `services/subprocess_runner.py:run_job_in_subprocess` の post-`proc.wait()` reconcile 経路 (lines 250-274) + `_run_subprocess_job.finally` の `release_active` (`services/_training_core.py:362-363`) で構造的に正しい。新たな active polling watchdog の追加は不要 — `proc.wait()` が OS の child reap を同期点として機能するため。

**Entry criteria:** v3-18 完了。

**サブフェーズ:**

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-19a | `lizystudio/storage/versions.py:write_versioned_json` に `fh.flush() + os.fsync(fd) + os.replace + parent-dir fsync` を追加 (INV-2 durable bytes 強化、当初の "services/jobs.py:_write_meta_atomic" は audit で誤参照と判明) | 🟢 完了 | feat/v3-19-r13-subprocess-crash-recovery |
| v3-19b | `tests/regression/test_inv_meta_json_atomic.py` で fsync ordering + crash simulation (5 + parent-dir tolerance) の 6 件テストを landing | 🟢 完了 | 同上 |
| ~~v3-19c~~ | ~~subprocess crash watchdog を services/training.py に追加~~ | ❌ 不要 — audit で既存 reconcile path が INV-6 を満たすと判明 | — |
| v3-19d | `tests/regression/test_inv_subprocess_crash_recovery.py` で 3 件テスト (abnormal exit reconcile / real Popen + os.kill / cancel-before-kill = cancelled wins)、加えて `test_inv_slot_release.py::test_inv1_path4_*` の `xfail(strict=True)` を green に flip | 🟢 完了 | 同上 |

**DoD:**
- [x] INV-2 invariant test green — `test_inv_meta_json_atomic.py` 6 件すべて pass
- [x] INV-6 invariant test green — `test_inv_subprocess_crash_recovery.py` 3 件 + `test_inv_slot_release.py` path 4 が xfail から green へ flip
- [x] `meta.json` write 経路がすべて `write_versioned_json` 経由 (grep で confirm)、新 fsync は同関数 1 箇所に集中
- [x] subprocess crash recovery の bounded time = 既存 `proc.wait(_WAIT_TIMEOUT)` + reconcile で 15s 以内 (path 4 + INV-6 real Popen test で確認)
- [ ] ~~watchdog polling interval~~ — 不要に縮退 (audit 結論)

---

## Phase v3-20: v0.5 R-1.4 — Tune long-run resumability（P-0099 INV-3 / INV-4 / Issue #360）

**期間:** v3-19 完了後 3 週間。**上流ブロッカー (LizyML #105) は lizyml 0.12.0 (2026-05-06) で解消済。**

**対象 Proposal:** P-0099 + Issue #360

**動機:** v0.4 で識別された最大の業務リスク (`docs/v0.4-business-readiness-plan.md` §0)。24h+ Tune 中に SIGKILL / network 切断 / browser リロードで進捗が完全消失する問題を構造的に解消する。

**設計レビュー資料:** `docs/v3-20-tune-resume-design.md` (Approved 2026-05-06、推奨案 5 件すべて採用)

**採用された設計判断:**
- API: 案 B — 既存 `/resume` (failed→child job, H-0062) は変更せず、新規 `POST /jobs/{id}/unpause` を追加
- paused 中の Cancel UX: 案 a — UI 明示 + Cancel 経路は INV-1 release path として有効
- format_version: v3-20 で v1→v2 を導入し v3-25 で migration matrix CI gate
- Playwright: 1 trial=1s mock で resume シナリオを E2E、24h 実機は defer
- Optuna storage: SQLite (`sqlite:///`) で着手、lock 競合は実装中に再評価

**Entry criteria:**
- v3-19 完了
- ✅ lizyml 0.12.0 + LizyStudio `pyproject.toml` `>=0.12.0,<0.13.0` bump 済（本 phase 開始前に bundle 済）
- ✅ `Tuner` / `Model.tune()` の `storage` / `study_name` 引数経由で永続化可能（LizyML H-0072）
- ~~`LIZYSTUDIO_TUNE_RESUME_ENABLED` feature flag~~ → **不要に縮退**（lizyml 0.12.0 で常時利用可能）

**サブフェーズ:** (各 PR で develop に積む)

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-20-prep | 設計レビュー資料を `docs/v3-20-tune-resume-design.md` に landing | 🟢 | feat/v3-20-prep-design-doc |
| v3-20a | format_version 1→2 migration + `Job.status` に `"paused"` 追加 + Pydantic `JobStatus` Literal 拡張 | 🟢 | #417 |
| v3-20b | `backends/lizyml/lifecycle_mixin.py` で `tune(storage=, study_name=)` passthrough + `BackendAdapter` Protocol に新引数 | 🟢 | #418 |
| v3-20c | `JobStore.request_pause/is_pause_requested/clear_pause` + `PausedError` + `_run_job_core` の paused 分岐 (finally で release_active を skip) + `JobStore.set_status` runtime guard + `cancel_job` paused 対応 + `has_active_children` paused 包含 | 🟢 | feat/v3-20c-pause-primitives |
| v3-20d | `POST /api/jobs/{id}/pause` + `POST /api/jobs/{id}/unpause` API + service layer wiring + subprocess parent finally paused-skip | 🟢 | feat/v3-20d-pause-unpause-api |
| v3-20e | `WsPaused` message + frontend WS `case "paused"` handler + openapi-typescript 再生成 | 🟢 | feat/v3-20e-wspaused-message |
| v3-20f | Frontend Jobs UI Pause/Resume buttons + component test (PauseActionButton + UnpauseActionButton + JobDetail isPaused branch) | 🟢 | feat/v3-20f-frontend-pause-resume-buttons |
| v3-20g | INV-4 backend round-trip integration test + Playwright `tests/e2e/tune-resume.spec.ts` (3 scenarios: pause→unpause→completed, pause-on-fit-rejected, unpause-on-completed-rejected) | 🟢 | feat/v3-20g-playwright-tune-resume-e2e |

**DoD:**
- [ ] INV-3 / INV-4 の invariant test green (`tests/regression/test_inv_paused_roundtrip.py` + `tests/regression/test_inv_state_machine.py`)
- [ ] Issue #360 が close 済
- [ ] format_version=2 への migration が CI で round-trip 検証 (v3-25 phase で gate に昇格)
- [ ] CHANGELOG (v0.5 draft) に `paused` 状態が Added で記載
- [ ] `Model.tune(storage=, study_name=)` 経由で trial 永続化、process kill → restart で同 study_name へ resume が e2e 検証済 (v3-22 R-1.5b で server restart も併せて確認)
- [ ] BLUEPRINT.md §3.4 (Job lifecycle) に `paused` 状態と新 API endpoint が反映

---

## ~~Phase v3-21: v0.5 R-1.5 — Issue #359 job-num drift 解消~~（subsumed）

**状態:** ❌ 不要 — Issue #359 は 2026-05-03 に PR #366 (`fix(inference): derive dropdown #N from allJobs not completedJobs`) で close 済。当初 v3-21 は `meta.json` に不変 `job_num` を保存する v0.5 path を想定していたが、PR #366 は **frontend 側の dropdown 番号導出を `completedJobs` から `allJobs` に切替える**ことで failed/cancelled job 含む全 job を一貫した番号で扱うアプローチを採用済。実装が既に問題を解決しているため、本フェーズは v0.5 の作業対象から除外する。

**正式番号は欠番として保持** — 後続 phase の参照 (v3-22 / v3-23 / v3-24 / v3-25 / v3-26) はそのまま使用可。新規 phase は v3-27 以降を採番（採番ガイダンス参照）。

---

## Phase v3-22: v0.5 R-1.5b — Server Restart Recovery（P-0099 INV-7 / Issue #384）

**期間:** v3-20 完了後 1 週間

**対象:** P-0099 + Issue #384 (#360 ブロック解除後)

**動機:** サーバ再起動後に running / paused job が UI に正しく復元されること。LizyML #105 + R-1.4 が完了している前提で、再起動シナリオを E2E 化する。

**Entry criteria:** v3-20 完了 (#360 解消)。

**サブフェーズ:**

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-22a | server lifespan startup で paused jobs を `meta.json` から再 attach + orphaned running/pending を failed に reconcile + 多重 paused は newest 残し他 failed | 🟢 | feat/v3-22a-startup-reconcile |
| v3-22b | `tests/regression/test_inv_ws_disconnect_does_not_release.py` で INV-7 検証 (same-process baseline + cross-restart Scenario A 走行 orphan reconcile + Scenario B paused slot 復元 + 16 cycle robustness) | 🟢 | feat/v3-22b-inv7-ws-disconnect-test |
| v3-22c | Playwright `tests/e2e/server-restart-recovery.spec.ts` で実 restart シナリオ | 🟡 | — |

**DoD:**
- [ ] Issue #384 が close 済
- [ ] INV-7 の invariant test green

---

## Phase v3-23: v0.5 R-2.1 — WebSocket 再接続戦略

**期間:** v3-22 完了後 1 週間

**対象:** `docs/v0.4-business-readiness-plan.md` §3.1

**動機:** Long-run Tune (24h) でネットワーク断絶からの復帰を確実にする。exponential backoff、最大 reconnect interval 5min。

**Entry criteria:** v3-22 完了。

**サブフェーズ:**

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-23a | Frontend `connectJobProgress` の reconnect ロジック: MAX_DELAY 5min + MAX_RETRIES 無制限 + ±15% jitter | 🟢 | feat/v3-23-ws-reconnect-strategy |
| v3-23b | Missed messages 受信は既存 backend `_last_terminal` cache (5min TTL) + frontend `useJobProgress` polling fallback で実装済 → 新 resume token 機構は不要 (doc-only) | 🟢 | feat/v3-23-ws-reconnect-strategy |
| v3-23c | Playwright `tests/e2e/ws-reconnect.spec.ts` で `context.setOffline()` 10s simulation → tune completion 維持 + INV-7 + INV-4 trial count 維持 | 🟢 | feat/v3-23-ws-reconnect-strategy |

**DoD:**
- [ ] 10s 切断後 progress 続行、最終 status 一致
- [ ] 5min 切断後でも reconnect 試行は継続、復帰時に missed messages 受信

---

## Phase v3-24: v0.5 R-2.2 — ブラウザリロード状態復元

**期間:** v3-23 完了後 1 週間

**対象:** `docs/v0.4-business-readiness-plan.md` §3.2

**動機:** リロード時に data + config + 進行中 job がそのまま見える状態を実現。1 名利用前提なので multi-tab 衝突制御は scope 外。

**Entry criteria:** v3-23 完了。

**サブフェーズ:**

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-24a | Frontend で workspace state を localStorage / IndexedDB に persist（or 既存 GET /status を活用） | 🟡 | — |
| v3-24b | `beforeunload` で form ダーティ警告（dirty config を保存しないとロストする旨） | 🟡 | — |
| v3-24c | Playwright で reload 後の data + config + running job 復元を Visual diff verification | 🟡 | — |

**DoD:**
- [ ] reload 後 30s 以内に form / data / progress が前と同じ状態
- [ ] dirty config がある状態で reload 試行 → confirm ダイアログ表示

---

## Phase v3-25: v0.5 R-4.1 — format_version migration matrix CI gate

**期間:** v3-20 完了後（並行可）、1 週間

**対象:** P-0095 拡張 + `docs/v0.4-business-readiness-plan.md` §5.1

**動機:** R-1.4 で format_version を 1→2 に bump する。過去 workspace を新 CLI が壊さない保証を CI で gating する。

**Entry criteria:** v3-20 完了 (format_version=2 が定義済)。

**サブフェーズ:**

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-25a | `tests/regression/test_format_version_migration_matrix.py` で v0 → v1 → v2 の round-trip | 🟡 | — |
| v3-25b | CI workflow で過去 fixture (v0 / v1) を fetch + load + 新 release で save → load → 同値 assertion | 🟡 | — |
| v3-25c | 古い format_version を read-only で開く保護 (CLI の write モードで明示的にエラー) | 🟡 | — |

**DoD:**
- [ ] CI で migration matrix が gating
- [ ] 古い workspace を新 CLI で開いても `LIZYSTUDIO_ALLOW_LEGACY_READ=1` 無しに data destruction が起きない

---

## Phase v3-26: v0.5 R-4.2 — Pickle compatibility test（P-0095 拡張）

**期間:** v3-25 と並行可、1 週間

**対象:** `docs/v0.4-business-readiness-plan.md` §5.2

**動機:** lizyml minor バンプ時に Pickle 互換切れが起きると過去のモデルが load できなくなる。Nightly CI で過去 N=3 minor version の互換性を確認する。

**Entry criteria:** v3-25 完了。

**サブフェーズ:**

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-26a | `.github/workflows/nightly.yml` に pickle compat job 追加 | 🟢 | feat/v3-26-pickle-compat-nightly |
| v3-26b | `tests/bench/test_bench_pickle_compat.py` で過去 lizyml 版で fit → 現行で load の round-trip | 🟢 | feat/v3-26-pickle-compat-nightly |
| v3-26c | `cloudpickle` 互換切れ検出時の明示エラー (`PICKLE_INCOMPATIBLE`) — P-0107 envelope (kind + recovery_hint + suggested_fix) | 🟢 | feat/v3-26-pickle-compat-nightly |

**DoD:**
- [x] Nightly CI で過去 3 minor version すべて expected envelope で reject（silent load なし、`scripts/pickle_compat_matrix.sh`）
- [x] 互換切れ時のエラーメッセージが recovery_hint と suggested_fix を含む（P-0107 envelope、P-0100 と同パターン）

---

## v0.5 Exit Criteria

`docs/v0.4-business-readiness-plan.md` §7 を本 v3-17〜v3-26 で消化する。すべての DoD が green、かつ:

- [ ] 24h Tune が SIGKILL / network 切断 / browser リロードで再開可能（INV-3 / INV-4）
- [ ] ブラウザリロード後に data + config + 進行中 job が完全復元（v3-24）
- [ ] format_version migration matrix が CI で gating（v3-25）
- [ ] Slot release が 6 経路全てで test カバー済（INV-1）
- [ ] 業務利用 KPI (`docs/business-use-definition.md` v0.2 §16) 達成

---

## Phase v3-27: P-0119 — job lifecycle transition primitive（Issue #613 / #697）

HISTORY P-0119（2026-11-20 accepted, Option A; Q1 は重なりを受け入れ、Q2〜Q6 は既定）。job の status・cancel / pause flag・active slot・run token・lifecycle の reset 世代を、親の `JobStore` の 1 つの lock の下の遷移 primitive（`services/_job_lifecycle.py`）でだけ動かす。当初は 2 PR に分ける計画だったが、PR #768 の CI（subprocess mode の e2e）で、PR-A 単独では子の status の書き込みが親の commit より先に見えて unpause / retune が 409 になることが分かり、PR-B を同じ PR に入れた（2026-11-20、#768）。

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-27a (PR-A) | primitive（admit / start / commit / abort / settle / cancel / pause / reset / force_release / recover）と、親側のすべての書き手の付け替え。`update()` は status-free。子は 子の暫定の status writer に限定（`running` は書かない、flag と slot に触れない）。retune / resume の受付は slot が他の job に取られていれば 409 `JOB_CONFLICT`。`pending -> failed` を合法化。Q2 で cancel が勝つと sidecar は残し、workspace には結果を記録しない。完了は結果を status-free に書いてから status を commit | ✅ merged 2026-11-20 | #768 |
| v3-27b (PR-B) | 子は status を書かず、run 世代つきの outcome file を書く。親は世代の一致する outcome だけを commit。子の暫定の status writer と子の終端 frame の転送を削除 | ✅ merged 2026-11-20（#768 に同梱） | #768 |

**受け入れ（P-0119 Acceptance Criteria の 21 項目）:** PR-A の範囲で 16（Race A・Race B・窓1・窓4・pause・launch の失敗・reset と予約・再起動・#697 窓1・#697 窓2・窓2・subprocess の retune の slot・#765 の片割れ・競合する commit・互換 2 件）、PR-B で 5（窓3 の両 mode・通知・古い outcome・fence を外す確認・status の書き手の census）。

**DoD (#768 = PR-A + PR-B):**
- [x] PR-B の項目（窓3 の両 mode・通知・古い outcome・fence を外す確認・status の書き手の census）と、CI の e2e の回帰（unpause / retune の 409）を `tests/regression/test_reg_0613_prb_child_outcome.py` などで再現してから直した
- [x] P-0119 の PR-A 項目のテスト（`tests/regression/test_reg_0613_*.py`、`test_reg_0697_child_windows.py`）が緑。先に develop に対して RED を取った
- [x] 既存テストの期待の変更は P-0119 を引用して書き直した（削除なし）
- [x] `pnpm generate:api` の差分が空（API の形は不変）
- [x] Codex review APPROVE、CI 緑（3 round と delta check、develop `5bb6b20`。v0.8.1 で release）

---

## Phase v3-28: P-0120 — Python の下限を 3.11 に上げる（Issue #775）

HISTORY P-0120（2026-11-20 accepted）。Python 3.10（EOL 2026-10）を対応範囲から外し、lock した環境で pandas の major が分かれないようにする。pandas の下限は Studio に足さない。読めない job への 4xx は別の Issue で扱う。

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-28a | `requires-python >=3.11`・classifiers・ruff `py311`（`UP017` / `UP041` の書き換え）・PR matrix `[3.11, 3.12]`・Nightly matrix `[3.11..3.14]`・`uv.lock`・CONTRIBUTING / README / コメント・Ruleset の必須 check の差し替え | ✅ merged 2026-11-21（0.9.0 で release） | #776 |

**DoD:**
- [x] P-0120 の Acceptance Criteria を満たす（merge の後の Nightly の項目を除く。下の項目で追う）
- [ ] merge の後で最初の、変更のある夜の Nightly で backend の全脚が緑（Nightly は main の workflow file で動くので、本 release が main に入った後でないと確かめられない）

**0.9.0 の範囲（2026-11-27）:** P-0120（本 phase、#776）、P-0110（RFC 9457 Problem Details、#781、Issue #536）、P-0121（読めない保存モデルの 409 と export のエラーの sanitize、#784、Issue #777）を 0.9.0 で release する。次の 2 件は 0.9.0 に含めない（owner 2026-11-27）。
- P-0111（#528）: PR #787 は draft に戻した。REPLACE を client の cache から seed すると、他の書き手と競合するため。
- #734 / P-0122: Proposal の再設計が要る。`tuning` key が省かれたときの規則が、どちらの向きでも破れるため。branch は archive tag をつけて保留した。

---

## Phase v3-29: P-0124 + P-0122 — config の書き込みの答えを保存の view にし、Re-tune を Tune job に届ける（Issue #799 root 1 / #734）

HISTORY P-0124 と P-0122（2026-11-29 accepted）。`PUT /config`・`PATCH /config`・upload の 2xx の答えを、次の `GET /config` と同じ保存の view にする（INV-W1 / INV-W2 / INV-W4）。#734 の最小の変更（`e527b65` / `0470900` と、preset の読み込みと undo / redo の `tuning: null`）を同じ PR に入れる。#799 root 2 と P-0123（#788）は範囲外。

| サブフェーズ | 内容 | 状態 | PR |
|---|---|---|---|
| v3-29a | P-0124 と P-0122 を 1 つの PR で実装し、squash merge する（#783 の merge `ec71b15` の上） | ⏳ 未着手 | — |

**DoD:**
- [ ] P-0124 と P-0122 の Acceptance Criteria を、1 つの PR の CI で満たす

---

## 採番ガイダンス（v3-28 以降）

- 新規 Proposal は **P-0102** 以降を起票（P-0101 = 2026-05-05 metric-compat watchlist Decision、P-0099 = 2026-05-06 R-1 invariants）。
- 仕様変更を伴う作業は HISTORY.md に Proposal → 本 PLAN.md にフェーズ追加（`v3-27` = P-0119、`v3-28` = P-0120、`v3-29` = P-0124 + P-0122、次は `v3-30`...）の順で進める。
- 詳細な未着手バックログは `docs/ROADMAP.md` を参照。
- v0.6+ 候補: 第 2 backend (Issue #403)、Tailwind v4 (#125)、P-0087 Phase 3、LLM 統合、PyTorch backend、監査ログ・認証。
