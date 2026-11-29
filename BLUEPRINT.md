## 0. ステータスとスコープ

### スコープ内
- ML ワークフロー（Config→学習→評価→推論→管理）のWeb GUI
- Workspace: 1画面でデータ設定→モデル設定→Fit→結果確認を反復
- Jobs: 全ジョブのライフサイクル管理・結果閲覧・Export
- Inference: 学習済みモデルで新データを分析
- ジョブのディスク永続化（サーバー再起動後も保持）
- 複数 ML バックエンドのアダプター対応（初期は LizyML）

### スコープ外
- ML 本体のロジック（LizyStudio は GUI のみ。各バックエンドライブラリに委譲）
- マルチユーザー・認証・権限管理
- リモートサーバーでのジョブ実行
- ジョブ間の比較機能（初期リリース後に検討）
- モバイル対応

---

## 1. 目的

ML分析ワークフロー（Config編集→学習→評価→推論→管理）を、コードを書かずにブラウザから操作できる GUI を提供する。
`pip install lizystudio && lizystudio` でローカルサーバーが起動し、ブラウザで全操作が完結する。

初期バックエンドは LizyML だが、アダプター層により他の ML ライブラリにも拡張可能な設計とする。

---

## 2. 設計原則

| # | 原則 | 説明 |
|---|------|------|
| 1 | **バックエンドに忠実** | GUI独自のMLロジックを持たない。バックエンドライブラリの公開APIをそのまま呼び出す |
| 2 | **責務分離** | フロントエンド（表示・操作）→ API（HTTP境界）→ Service → Adapter（バックエンド呼び出し）の4層 |
| 3 | **型安全** | Pydantic Schema → OpenAPI → TypeScript型の自動連携チェーンを維持する |
| 4 | **シングルユーザー** | ローカル実行を前提とし、セッション管理は単一インメモリ状態で十分とする |
| 5 | **バックエンドの仕様が正** | ML機能の仕様（Config schema, Result 型等）は各バックエンドライブラリが正。LizyStudio側で再定義しない |
| 6 | **バックエンド非依存** | API・フロントエンドはバックエンド固有の型・概念に直接依存しない。Adapter層で抽象化する |

---

## 3. アーキテクチャ

### 3.1 全体構成

```
┌──────────────┐     HTTP/WS      ┌──────────────────────────────┐
│   Browser    │ ◄──────────────► │       FastAPI Server          │
│  React SPA   │   localhost:8501  │                              │
│ (shadcn/ui)  │                  │  api/      ← Router           │
│              │                  │  services/ ← Session & 調整    │
│              │                  │  backends/ ← Adapter 層        │
│              │                  │  ws/       ← Progress          │
└──────────────┘                  └──────┬───────────────────────┘
                                         │ Python import
                                  ┌──────┴───────────────────────┐
                                  │      BackendAdapter          │
                                  │  (Protocol / 抽象インターフェース)  │
                                  ├──────────────┬───────────────┤
                                  │ LizyML       │  Future       │
                                  │ Adapter      │  Adapters     │
                                  └──────────────┴───────────────┘
```

### 3.2 レイヤー責務

| レイヤー | 場所 | 責務 | 禁止事項 |
|---------|------|------|---------|
| **Page** | `frontend/src/pages/` | 画面レイアウト、ルーティング | API直接呼び出し（api/ 経由にする） |
| **Component** | `frontend/src/components/` | 再利用可能なUI部品 | ビジネスロジック |
| **API Client** | `frontend/src/api/` | HTTP通信、型付きリクエスト/レスポンス | 状態管理 |
| **Router** | `src/lizystudio/api/` | リクエスト検証、レスポンス整形 | バックエンドライブラリの直接呼び出し |
| **Service** | `src/lizystudio/services/` | セッション状態管理、Adapter呼び出しの調整 | HTTP/WebSocket の知識、バックエンド固有の型 |
| **Adapter** | `src/lizystudio/backends/` | バックエンドライブラリの呼び出し、共通型への変換 | HTTP/セッション状態の知識 |
| **WebSocket** | `src/lizystudio/ws/` | リアルタイム進捗配信 | ビジネスロジック |

### 3.3 Backend Adapter 設計

バックエンドライブラリとの接続を抽象化するアダプター層を設ける。

#### 3.3.1 共通型（バックエンド非依存）

Service 層と API 層は以下の共通型のみを扱う。バックエンド固有の型（LizyML の `FitResult` 等）は Adapter 内部に閉じる。

```python
# src/lizystudio/backends/types.py

@dataclass
class BackendInfo:
    """バックエンド識別情報。"""
    name: str                          # "lizyml", "veldraml", ...
    version: str                       # バックエンドのバージョン

@dataclass
class ConfigSchema:
    """Config の JSON Schema。フォーム生成用。"""
    json_schema: dict[str, Any]        # JSON Schema形式

@dataclass(frozen=True)
class IncompatibleMetric:
    """設定済みメトリクスのうち、ロード済み target 列が前提条件を満たさないものの advisory（P-0106）。
    suggested_fix はバックエンド固有の代替を指してよい（lizyml: MAPE→sMAPE/WAPE 等）。
    Service 層が severity="warning" envelope に包む（Fit は止めない）。"""
    metric: str                        # メトリクス名 ("mape" 等)
    message: str                       # 警告文（target 列名を含む）
    suggested_fix: str                 # 修正案

@dataclass
class FitSummary:
    """学習結果のサマリー。"""
    metrics: dict[str, Any]            # メトリクス (構造はバックエンド依存、dictで渡す)
    fold_count: int                    # fold数
    params: list[dict[str, Any]]       # パラメータテーブル (行のリスト)

@dataclass
class TuningSummary:
    """チューニング結果のサマリー。"""
    best_params: dict[str, Any]
    best_score: float
    trials: list[dict[str, Any]]       # trial history (行のリスト)
    metric_name: str                   # 最適化対象メトリクス名 (H-0013)
    direction: str                     # "minimize" | "maximize" (H-0013)
    # Re-tune (Phase A) — いずれも後方互換のため optional。
    # re_tune 未指定の単一ラウンド tune では None が入る (H-0061)。
    rounds: list[dict[str, Any]] | None = None         # 各ラウンドの n_trials / best_score_before / best_score_after / expanded_dims / space_snapshot
    boundary_report: dict[str, Any] | None = None      # 最終ラウンド後の BoundaryReport（per-dim: best_value / position_pct / edge / expanded / new bounds / clamped_to_bound）

@dataclass
class PredictionSummary:
    """推論結果のサマリー。"""
    predictions: pd.DataFrame          # 予測結果テーブル
    warnings: list[str]                # 警告メッセージ

@dataclass
class PlotData:
    """Plotly 図のJSON表現。"""
    plotly_json: str                   # fig.to_json() の結果

@dataclass
class ColumnInfo:
    """カラム分析情報。GET /api/workspace/data/columns のレスポンス要素。(H-0056)"""
    name: str                          # カラム名
    dtype: str                         # 元の dtype (int64, float64, object 等)
    unique_count: int                  # ユニーク値の数
    suggested_type: Literal["numeric", "categorical"]  # §4.2.1 の自動判定ルールに基づく推奨
    suggested_excluded: bool           # 自動除外の推奨 (ID / Const 判定)
    exclude_reason: Literal["id", "constant"] | None  # 除外理由

@dataclass
class ColumnsResponse:
    """カラム一覧レスポンス。(H-0056)"""
    target: str | None                 # 指定された Target カラム名
    suggested_task: Literal["binary", "multiclass", "regression"] | None  # §4.2.1 の自動判定ルールに基づく推奨 Task
    columns: list[ColumnInfo]          # Target 以外の全カラム情報
```

#### 3.3.2 BackendAdapter Protocol

Adapter 契約は capability 別に 5 つの `@runtime_checkable` Protocol に分割され、`BackendAdapter` はそれらを継承した alias として定義される (H-0068)。個別 Protocol を使うことで将来のバックエンド追加時に必要最小のメソッド集合から段階的に実装できる。既存の `adapter: BackendAdapter` 型注釈・`isinstance(x, BackendAdapter)` チェックは継承 alias により継続動作する。

```python
# src/lizystudio/backends/base.py


class ProgressCallback(Protocol):
    """Callable invoked by long-running operations to report progress."""

    def __call__(
        self, *, current: int, total: int, message: str, **extra: Any
    ) -> None: ...


@runtime_checkable
class BackendCore(Protocol):
    """ML モデルの生成・学習・推論・永続化を担う最小契約。"""

    # --- Identification ---
    @property
    def info(self) -> BackendInfo: ...

    # --- Config ---
    def get_config_schema(self) -> ConfigSchema: ...
    def validate_config(self, config: dict[str, Any]) -> list[dict[str, Any]]: ...  # エラー一覧 (空=valid)
    def get_incompatible_metrics(                                                    # P-0106 (#403)
        self, task: str, target_series: pd.Series, metric_names: set[str]
    ) -> list[IncompatibleMetric]: ...
        # task/target 前提条件に反する設定済みメトリクスの advisory（watchlist と suggested_fix prose は backend 所有）。
        # デフォルトは [] — 実装しない backend は不適合メトリクスを宣言しない。Service が severity="warning" に包む。
    def get_tuning_defaults(self, task: str) -> TuningDefaults: ...                  # P-0109
        # backend 自身の catalog (lizyml: search_space_catalog / metric_direction / TASK_DEFAULT_METRICS) から
        # Tune タブの canonical defaults を生成。frontend には adapter-specific 分岐を持たせない (INV-T5)
    def compute_effective_tuning(                                                    # P-0109
        self, task: str, overrides: TuningOverrides
    ) -> TuningConfig: ...
        # (task, overrides) → effective TuningConfig の純関数 merge。GET /workspace/config 応答組み立てと
        # POST /workspace/tune 起動時の effective snapshot 凍結 (INV-T6) で呼ばれる。
        # direction は本メソッドが SSOT (INV-T3) — services 層に hardcoded maximize-metric set を置かない
    def get_default_config(self, task: str, target: str) -> dict[str, Any]: ...  # H-0025
    def load_config_from_file(self, content: bytes, filename: str) -> dict[str, Any]: ...

    # --- Model lifecycle ---
    def create_model(self, config: dict[str, Any], dataframe: pd.DataFrame) -> Any: ...

    def fit(
        self,
        model: Any,
        *,
        params: dict[str, Any] | None = None,  # H-0012
        on_progress: ProgressCallback | None = None,
    ) -> FitSummary: ...

    def tune(
        self,
        model: Any,
        *,
        on_progress: ProgressCallback | None = None,
        re_tune: dict[str, Any] | None = None,       # H-0061 多ラウンド再チューニング
        checkpoint_dir: Any = None,                  # H-0062 試行ごとのチェックポイント
        resume: bool = False,                        # H-0062 Phase B
        storage: str | None = None,                  # P-0099 v3-20b: Optuna persistent storage URL（in-place resume 用）
        study_name: str | None = None,               # P-0099 v3-20b: Optuna study 名（同 study に load_if_exists=True で re-attach）
    ) -> TuningSummary: ...

    def predict(
        self, model: Any, data: pd.DataFrame, *, return_shap: bool = False  # H-0012
    ) -> PredictionSummary: ...

    # --- Checkpoint persistence (H-0062) ---
    def save_checkpoint(self, model: Any, path: Any) -> None: ...
    def load_checkpoint(self, path: Any, *, allowed_root: Any | None = None) -> Any: ...
    def verify_checkpoint_compatibility(self, job_dir: Any) -> None: ...  # H-0068
        # pickle / sidecar 互換性を確認できないときは backends.exceptions.CheckpointIncompatibleError を raise
    def verify_study_continuable(self, storage: str, study_name: str) -> None: ...  # P-0116 D4, P-0117 D3
        # unpause の起動前に、tune(resume=True) が拒否する study を CheckpointIncompatibleError で拒否する
        # lizyml adapter は、SQLite の study の隣の checkpoint sidecar（model_meta.json の lizyml_version）が
        # 今の lizyml と major.minor で違う study も拒否する（P-0117 D3 (A-2)）
    def preflight_checkpoint_dir(self, job_dir: Any) -> None: ...  # H-0062
        # tune 開始前に書き込み権限と picklable 性を検証。問題があれば PICKLE_PREFLIGHT_FAILED を raise

    # --- Persistence ---
    def export_model(self, model: Any, path: str) -> str: ...
    def load_model(self, path: str) -> Any: ...
    def model_info(self, model: Any) -> dict[str, Any]: ...


@runtime_checkable
class BackendEvaluator(Protocol):
    """評価・解釈のための任意 capability。"""

    def evaluate_table(self, model: Any) -> list[dict[str, Any]]: ...
    def split_summary(self, model: Any) -> list[dict[str, Any]]: ...
    def importance(self, model: Any, kind: str = "split") -> dict[str, float]: ...
    def importance_kinds(self, model: Any) -> list[str]: ...       # H-0055
    def learning_curve_metrics(self, model: Any) -> list[str]: ...  # H-0051
    def confusion_matrix(self, model: Any, threshold: float = 0.5) -> dict[str, Any]: ...


@runtime_checkable
class BackendPlotter(Protocol):
    """plotly 図の生成を担う任意 capability。"""

    def plot(self, model: Any, plot_type: str, **kwargs: Any) -> PlotData: ...
    def available_plots(self, model: Any) -> list[str]: ...


@runtime_checkable
class BackendCodeExporter(Protocol):
    """スタンドアロン Python コード書き出し capability。"""

    def export_code(self, model: Any, path: str) -> str: ...


@runtime_checkable
class BackendUiSchemaProvider(Protocol):
    """画面メタデータを提供する任意 capability。"""

    def get_ui_schema(self) -> dict[str, Any]: ...  # H-0026 / H-0055


@runtime_checkable
class BackendAdapter(
    BackendCore,
    BackendEvaluator,
    BackendPlotter,
    BackendCodeExporter,
    BackendUiSchemaProvider,
    Protocol,
):
    """全 capability を備えた完全な ML バックエンド契約。
    既存の `adapter: BackendAdapter` 受け型との互換維持のため継承 alias として残す。"""
```

例外型は `src/lizystudio/backends/exceptions.py` に集約される (H-0068):

- `CancelledError`: 長時間実行のキャンセル要求シグナル。`services.training` および `services._training_core` が identity 互換のまま re-export する。
- `CheckpointIncompatibleError`: `verify_checkpoint_compatibility` が互換性違反を検出した際に raise。旧 `backends.lizyml.PickleIncompatibleError` を置き換え、API / service 層は `backends.lizyml` を直接 import しない。

#### 3.3.3 Adapter 登録

```python
# src/lizystudio/backends/registry.py

# バックエンド名 → Adapter factory のマッピング (H-0068)
# 型は `dict[str, Callable[[], BackendAdapter]]` で、新バックエンドは
# `register_backend("name", factory)` を呼ぶだけで追加できる。
# factory は lazy — 使用時に初めて `LizyMLAdapter()` が生成されるので
# 未使用 backend の重い依存ライブラリはロードされない。
```

起動時のバックエンド選択:
- デフォルトは `lizyml`
- CLI オプション `lizystudio --backend lizyml` で明示指定可能
- 将来的に画面上でバックエンド切り替え UI を追加する余地を残す
- サードパーティ backend は import 時に `register_backend(name, factory)` を呼ぶことで `get_adapter(name)` 経由でアクセス可能になる

### 3.4 状態管理

状態は**揮発（Workspace）**と**永続（Jobs）**の2層に分かれる。

#### 3.4.1 Workspace 状態（揮発・インメモリ）

ブラウザセッション中のみ有効。ブラウザを閉じるとリセットされる。

| 状態 | 型 | ライフサイクル |
|------|-----|--------------|
| `backend` | `BackendAdapter` | サーバー起動時に決定 |
| `workspace_config` | `dict \| None` | Config設定時に生成 |
| `tuning_overrides` | `TuningOverrides \| None` | Tune タブの SSOT (P-0109)。sparse user intent のみ保持。`None` = 未触手 / 空 `TuningOverrides()` = catalog defaults へ明示 clear。effective state は `adapter.compute_effective_tuning(task, overrides)` で都度 compute |
| `workspace_data` | `DataRef \| None` | データ指定時に生成 |
| `workspace_result` | `Job \| None` | 現セッション中の直近fit結果のみ |
| `active_job_id` | `str \| None` | 実行中ジョブのスロット。`JobStore.active_job_id` が単一所有者として保持（P-0089 / Issue #279） |

- `workspace_result` は現セッション中にWorkspaceからfitした場合のみセットされる
- ブラウザ再アクセス時は `workspace_result = None`（右パネル空）
- 過去のJob結果は表示しない（混乱防止）
- **Active job lock (P-0089)**: `active_job_id` がセットされている間、`PUT /api/workspace/config` および `PATCH /api/workspace/config` は 409 `WORKSPACE_LOCKED` を返す。これは UI 上の cross-hook race（CV strategy 切り替え / target 変更等）が走行中ジョブの config を後から書き換えるのを構造的に防ぐ。INV: `meta.json` に保存される config は `claim_active` 直前の workspace config と完全一致する
- **Startup reconciliation (P-0099 v3-22a / R-1.5b、P-0119 Q6)**: `active_job_id` はインメモリだが、サーバ再起動時に `JobStore.recover()`（旧名 `reconcile_at_startup()` は 1 リリースの間 alias）が on-disk `meta.json` をスキャンして再構築する。下の INV-restart-1〜3 を満たす。`recover` は lifespan の起動時、API と launcher が動き出す前にだけ通り、直後の `mark_started()` 以降の呼び出しは `RecoverRefusedError` で拒否される。起動時に `event='server.worker_mode'` の INFO で worker の mode（thread / subprocess）を 1 行出す。
  - **INV-restart-1**: CANCEL file のある `running` / `pending` / `paused` の行は `cancelled` にする（再起動の前に 200 で受け付けた cancel は失われない、INV-LC-4）。CANCEL の無い `running` / `pending` の行は `failed` にする（worker thread / subprocess は前プロセスと共に消えている）。違反: cancel を受け付けた job が再起動で `failed` になる。
  - **INV-restart-2**: CANCEL の無い `paused` の生き残りは高々 1 つ（`created_at` の新しいもの）で、token の無い slot の保持として `active_job_id` に戻る（INV-7）。ほかの `paused` は `failed`。
  - **INV-restart-3**: terminal の行は書き換えない。`recover` は idempotent。
- **Reload restoration (P-0102 / v3-24 / R-2.2)**: `current_job_id` を `GET /api/workspace/status` で露出している。frontend は `?job_id=` 不在時にこれを fallback として 1 回だけ hydrate し（latch は `workspace_reset` までクリアされない）、長時間学習中のリロードで進捗を見失わないようにする。dirty な config form を持つ状態の `beforeunload` は browser default confirm dialog を出す（誤リロード防止）。`current_job_id` が null なら従来どおり空状態。1 名利用前提のため multi-tab 衝突制御は scope 外。

#### 3.4.2 Job 状態（永続・ディスク）

全fit/tuneの実行はJobとして登録・ディスク保存される。

| 状態 | 型 | 説明 |
|------|-----|------|
| `job_id` | `str` | 一意識別子 |
| `status` | `pending \| running \| paused \| completed \| failed \| cancelled` | ジョブの実行状態 (H-0057。`paused` は P-0099 v3-20a で追加 — Tune long-run resumability 用の非 terminal 状態) |
| `backend_name` | `str` | 使用バックエンド名 |
| `config` | `dict` | 使用Config |
| `data_ref` | `DataRef` | データ参照（パス + フィンガープリント） |
| `job_type` | `fit \| tune` | ジョブ種別 |
| `created_at` | `datetime` | 作成日時 |
| `completed_at` | `datetime \| None` | 完了日時 |
| `fit_result` | `FitSummary \| None` | Fit 実行結果。Tune Job の場合は Best Params での自動 fit 結果 |
| `tune_result` | `TuningSummary \| None` | Tune 実行結果（Fit Job の場合は `None`） |
| `model_path` | `Path \| None` | 学習済みモデルの保存パス |
| `error` | `str \| None` | エラーメッセージ（失敗時） |

**状態遷移と不変条件（P-0099 R-1、P-0119）:** Job state machine の合法遷移は以下のみ。status を書くのは P-0119 の遷移 primitive（`services/_job_lifecycle.py` の `JobLifecycle`）の 3 つの形だけである: token なしの **settle**（`pending` / `paused` のみ）、live な run token の **commit**（`commit` / `abort` / `force_release`）、起動時の **recover**。どれも唯一の書き込み点 `JobLifecycle._write_status_locked` を通り、illegal transitions は `IllegalTransitionError`（`AssertionError` の派生）で reject する（runtime guard、`services/_job_lifecycle_types.py:LEGAL_TRANSITIONS`）。`JobStore.update()` は status・`completed_at`・`error` を書かない（結果・warning・model path のみ）。subprocess の子は `meta.json` を一切書かない（status も結果も warning も）。子は run の終わりに `outcome.json` だけを書き、親の reconcile がそれを commit したときに初めて status が見える（下の §3.4.4）。invariant test は `tests/regression/test_inv_*.py` と `test_reg_0613_*.py` / `test_reg_0697_*.py`。

```
[*] → pending          (POST /fit / /tune: 予約 create_and_reserve、retune / resume: create_child)
pending → running      (受付 admit — launcher の入口、join の前。token を発行)
pending → cancelled    (受付前の cancel / reset の settle、CANCEL つきの recover)
pending → failed       (受付前の launch 失敗の settle、CANCEL の無い recover — P-0119 で追加)
running → completed    (commit)
running → failed       (commit / abort / dead child の reconcile commit / recover)
running → cancelled    (CANCEL つきの commit・abort、force_release、recover)
running → paused       (Tune の paused commit、unpause の abort で paused に戻す)
paused  → running      (POST /unpause の受付。restart 時は paused のまま slot だけ戻る)
paused  → cancelled    (paused 中の cancel / reset — token が無いので settle、CANCEL つきの recover)
paused  → failed       (複数 paused の recover)
```

- **INV-1**: `active_job_id` は同時に高々 1 つの job を保持し、持てるのは INV-LC-3 の 3 つ（`pending` の予約、受付を通った live な run、`paused` の job）だけである。release は completion / cancel / exception / SIGKILL / WebSocket 切断 / browser 閉じる の 6 経路すべてで、どれも primitive の commit・settle・abort・force_release が行う（`paused` だけは例外で slot を保持し続ける — `POST /unpause` のための Optuna sqlite を所有しているため）。例外は Q1: thread mode で force-release された worker は次の協調点まで計算を続ける（何も commit しない）。
- **INV-2**: `meta.json` は atomic write（tmpfile + `fsync` + `os.replace` + parent-dir `fsync`、`storage/versions.py:write_versioned_json`）。`kill -9` mid-write でも JSON 整合性が破れない。
- **INV-3**: 上記の合法遷移以外は primitive の唯一の status 書き込み点が `IllegalTransitionError` で reject する（P-0119。旧 `JobStore.set_status` は削除）。
- **INV-4**: `paused` job は trial-level checkpoint（Optuna sqlite `storage` + `study_name`）+ `meta.json` から完全復元可能。`load_if_exists=True` で同 study に re-attach し trial 番号が monotonic に蓄積される（`tests/integration/test_tune_resume_round_trip.py`）。
- **INV-5**: cancel observation は monotonic — `is_cancel_requested(job_id)` が一度 True を返したら、その run の terminal commit まで連続 True。CANCEL を消すのは terminal を書いた commit / settle / abort / recover だけである（P-0119。force_release は子が読むため消さない）。200 で受け付けた cancel は失われない（INV-LC-4）。
- **INV-6**: subprocess crash recovery — 子 process が SIGKILL で死ぬと、親の reconcile が run token の commit として `failed`（CANCEL があれば `cancelled`）を書き、slot を release する（P-0119。専用 watchdog は audit の結果不要と判明）。
- **INV-7**: WebSocket 切断は active slot を release **しない**。進行中 job は subscriber 数に依らず terminal まで走り、restart 越しに paused slot を復元する。
- **INV-8**（subprocess 子の SIGTERM）: SIGTERM handler は single-shot。1 回目の SIGTERM は main thread に `KeyboardInterrupt` を入れ、2 回目は `SIG_DFL` に戻して SIGTERM を送り直し、process を終わらせる（no-op ではない）。親の `proc.kill()` は後ろ盾として残る（`subprocess_runner._install_sigterm_handler`、`tests/regression/test_reg_0153_sigterm_runs_finally.py`）。

**Job lifecycle の不変条件（P-0119、Issue #613 / #697）:** job の status、cancel / pause flag、active slot、job ごとの run token（親の memory にある世代番号）、lifecycle の reset 世代は、親 process の 1 つの lock（`JobLifecycle.lock`）の下でだけ動く。

- **INV-LC-1**: 1 つの job について、受付を通った run は同時に高々 1 つである。違反: 同じ job id の worker が 2 つ起動する。
- **INV-LC-2**: 終端は 1 度だけ書かれ、書き換えられない。終端の通知と metric は、その書き込みに従って 1 度だけ出る。起動時の `recover` が書いた終端も同じで、`recover` はその effects を返し、server の lifespan が broadcaster を作った直後に 1 度だけ出す（metric を 1 回数え、frame は P-0093 の replay cache に入るので、再接続した client に届く）。1 行の書き込みが失敗しても、その行だけを ERROR でログに残して非終端のまま残し（次の起動で再試行）、ほかの行の effects は返して出す。起動は止めない。`force_release` は `cancelled` の書き込みが公開されてから token を失効させ slot を解放する。書き込みが失敗すれば何も失効させず、run 自身の後の commit が終端を書ける。違反: 終端のあとに別の status が書かれる。あるいは、書かれなかった終端の通知、または 2 度目の通知が出る。
- **INV-LC-3**: 親の slot を持てるのは次の 3 つだけである（thread / subprocess の両方）: `create_and_reserve` から受付までの `pending` の予約（同じ request の中）、受付を通った live な run、`paused` の job。違反: live な run の slot が空になる、または別の job が slot を持つ。例外は Q1 の force-release の後の thread だけである。
- **INV-LC-4**: API が 200 で受け付けた cancel は失われず、再起動を越えても残る。受け付けは CANCEL file の書き込みが成功したときだけで、書けなければ cancel は 500 `CANCEL_NOT_PERSISTED` を返し、memory の flag も立てない（pause も同じで 500 `PAUSE_NOT_PERSISTED`）。それより後に書かれる終端は `cancelled` である（Q2: worker が先に結果を出していても `cancelled`。結果の sidecar は disk に残るが、workspace には結果を記録しない — `record_completion` は結果なしで呼ばれ、`current_job_id` はその job を指す）。terminal の書き込みが失敗し続けて run を手放す（`abandon`）ときも CANCEL は消さず、再起動の `recover` が `cancelled` を書く。thread / subprocess の両方で成り立つ。違反: cancel に 200 を返した job が、`failed`・`completed`・`paused` で終わる。
- **INV-LC-5**: 失効した token による操作は捨てられ、ログに残る（`event='lifecycle.stale_commit_dropped'` / `lifecycle.stale_write_dropped` / `lifecycle.stale_frame_dropped` / `lifecycle.stale_outcome_dropped`）。対象は、status の書き込み、slot の解放、flag の消去、通知、結果と warning の書き込み、古い世代の outcome である。worker の progress と warning の frame（thread mode の callback、subprocess の JSONL の中継）は送る時点で token を確かめる: token の失効と frame の送信は同じ emit gate（`JobLifecycle._emit_gate`、lifecycle lock の内側の葉）を通るので、失効の後に frame は出ない。
- **INV-LC-6**: reset が始まったあとは、それより前に取得された reset 世代の受付は通らない。reset 世代は `/fit`・`/tune` では予約と同じ lock の下、retune / resume では `create_child` と同じ lock の下、unpause では request の受信時に取得し、受付に引数で渡す（job の共有の欄には書かない）。

**lock の順序（P-0119）:** `JobLifecycle.lock` → `ActiveJobSlot` の lock → `JobControlFlags` の cancel / pause の lock（葉）。`JobLifecycle.lock` → `JobLifecycle._emit_gate`（葉。frame を送る側は gate だけを取り、lifecycle lock は取らない）。`WorkspaceState` の lock とは交わらない（どちらかを持ったまま他方を取らない）。`ProgressBroadcaster` と metrics は lock の外でだけ呼ぶ: primitive の操作は書くべき通知（`LifecycleEffects`）を返し、呼び出し側が lock を出てから 1 度だけ出す。lock は join・`Popen`・子の wait・broadcast の間は持たない。`meta.json` の書き込みはすべてこの lock の下で行う（status-free の `update()` を含む）。

**reset の順序（P-0119、不変）:** (1) 1 つの lock 区間で lifecycle の reset 世代を進め、active な job を cancel する（live な token には CANCEL、token の無い `pending` / `paused` は settle で `cancelled`）→ (2) lock の外で slot の解放を待ち、解放されなければ `force_release`（token を失効させ、終端でなければ `cancelled` を書き、slot を解放。CANCEL は残す）→ (3) `ws.reset()` が P-0114 の workspace epoch を進める。2 つの世代は所有者・取得点・lock が別なので統合しない。

**API の挙動（P-0119）:** 2 本目の並行 unpause は join を待たずに 400 `JOB_NOT_PAUSED`。reset より古い unpause、受付後の join の失敗は 409 `JOB_CONFLICT`（join の失敗後、job は `paused` に戻る）。retune / resume の受付で slot が他の job に取られていれば 409 `JOB_CONFLICT`（子は `failed` に settle）。token の無い `pending` への cancel は 200 で `cancelled`。準備中の job は `running` なので Pause を受け付け（最初の callback で止まる）、Delete は 400 `JOB_RUNNING` で拒否される。応答の形は変わらない。

#### 3.4.3 DataRef（データ参照）

```python
@dataclass
class DataRef:
    """データの参照情報。データ自体はコピーしない。"""
    source_type: Literal["path", "upload"]
    path: str                          # ローカルパス or アップロード先の一時パス
    filename: str                      # 元のファイル名
    fingerprint: str                   # データのハッシュ（再現性追跡用）
    shape: tuple[int, int]             # (行数, 列数)
```

- `source_type="path"`: ユーザーがローカルパスを指定した場合
- `source_type="upload"`: ブラウザからアップロードした場合（サーバーの一時ディレクトリに保存）

#### 3.4.4 Job 保存場所

```
{jobs_dir}/
├── job_001/
│   ├── meta.json              # job_id, status, config, data_ref, timestamps, parent_job_id (H-0062), warnings (P-0117 D4)
│   ├── model/                 # BackendAdapter.export_model() の出力
│   ├── fit_result.json        # FitSummary のシリアライズ（Fit/Tune 共通）
│   ├── tune_result.json       # TuningSummary のシリアライズ（Tune Job のみ）
│   ├── model.pkl              # cloudpickle checkpoint (Tune Job のみ, H-0062)
│   └── model_meta.json        # pickle schema + lizyml/lightgbm/optuna version info (H-0062)
├── job_002/
│   └── ...
└── ...
```

- デフォルト: `.lizystudio/jobs/`（カレントディレクトリ相対）
- CLI オプション `lizystudio --jobs-dir /path/to/jobs` で変更可能
- 設定ファイルでも指定可能

**H-0062 Phase B 追加ファイル:**
- `model.pkl`: Tune 実行中に各 trial 完了毎に atomic rename で上書き保存される（クラッシュ耐性のための best-effort）。加えて `Model.tune()` が `self._study` をセットしてから `return` する前に、**確定版の最終 save を必ず 1 回実行する**。lizyml の `Model.tune()` は study を関数末尾でのみ内部フィールドに代入する契約のため、毎 trial save だけだと pickle に `_study=None` しか残らず、Re-tune / Resume で `load_checkpoint()` した Model が `lizyml: Cannot resume tuning: no previous tune() call` を発生させる（H-0062 Bugfix 2026-04-14）。再tune / resume 時はこの最終 save をソース・オブ・トゥルースとして `load_checkpoint()` でモデル状態（Optuna study 含む）を復元する。
- `model_meta.json`: pickle schema version + saved_at + lizyml/lightgbm/optuna のバージョン記録。lizyml の major.minor が今の runtime と違うと、`PICKLE_INCOMPATIBLE` で load を拒否する（`pickle_compat.py`、`kind = "lizyml_version_mismatch"`）。たとえば lizyml 0.20 で作った Tune の retune は、lizyml 0.21 では拒否される（job の行は残る。P-0117 D1）。

**`model/` の保存形式（lizyml の `format_version`）:** `model/` は lizyml が書き、形式は lizyml が持つ。lizyml 0.21 は `format_version` 5 で書き、lizyml 0.20 以前はそれを読めない（一方向）。0.21 は形式 1〜4 も読み、予測する。そのため、0.20 で作った job は 0.21 でも開け、推論・export-code・モデルの export ができる（`tests/fixtures/lizyml020/`、P-0117 D1）。ただし、0.21 でモデルを export すると形式 5 になり、0.20 以前では読めない。lizyml を上げる前に job の保存先をバックアップする。
- `meta.json.parent_job_id`: Re-tune / Resume の child job では parent の job_id を参照する。非 child job では `null`。
- **`CANCEL` / `PAUSE`（P-0119）:** cancel / pause の flag file。立てるのも消すのも親の primitive だけである（子は読むだけ）。force-release した終端の job の dir には `CANCEL` が残る場合がある（子が読むため消さない）。終端の job の flag は誰も読まない。
- **subprocess の子が準備中に死んだとき（P-0119、#697 窓1）:** 子の stdout / stderr は親が開いた `execution.log` に追記される。子が `_child_main` の準備（引数の読み込みからデータの読み込みまで）で終われば、`execution.log` にはそれまでに子が書いたもの（空のこともある）だけが残り、`--- captured Python logger records ---` の節は無い。job の status と `error` は親の reconcile の commit が書く（CANCEL があれば `cancelled`、無ければ `failed`、error は `Subprocess exited with code N without persisting a terminal status`）。
- **`outcome.json`（P-0119、Q3）:** subprocess の子の結果。子は `meta.json` を書かず、run の終わりにこの 1 つの file を atomic に書く（status・error・frame の code と message・`fit_result`・`tune_result`・`model_path`、受付が引数で渡した run 世代つき）。親の reconcile が読んで消し、世代が live な token と一致すれば結果を status-free に書いてから status を commit する（cancel が受け付けられていれば `cancelled`、Q2）。一致しなければ古い outcome として捨ててログに残し、outcome の無い場合と同じく `failed`（CANCEL があれば `cancelled`）を commit する。受付は前の run の `outcome.json` を消す。子の warning は JSONL で親に届き、親が token の下で `meta.json` に保存してから送る。子の終端・`paused` の frame は中継しない（親の commit が 1 度だけ出す）。force-release の後も生きている子が書くのは `outcome.json` と checkpoint だけで、親はその outcome を捨てる。
- **`LIZYSTUDIO_TEST_CHILD_BARRIER_DIR`（test 専用）:** 設定されていると、subprocess の子は `setup` / `core_entry` の各点で `<dir>/<point>.reached` を作り、`<dir>/<point>.release` ができるまで待つ（`services/_child_barrier.py`）。本番では設定しない。未設定なら 1 回の `is None` 確認だけで、親は読まない。
- `meta.json.warnings`: job の実行中にバックエンドが出した警告の文面の一覧（P-0117 D4）。lizyml 0.21 の H-0140 のメモリ見積もりの警告（`num_leaves` が 16384 以上か、見積もりが 1 GiB 以上）などが入る。
  - 取り込むのは、job の thread で出た `UserWarning`（とその派生）と、`lizyml` の logger の `WARNING` 以上の記録である。thread と subprocess の両方のモードで、`_run_job_core` が取り込む（`services/_job_warnings.py`）。
  - 取り込みの仕組みは、プロセスの開始時に 1 回だけ入れる（server の lifespan と subprocess の子）。`warnings.showwarning` の dispatcher と `lizyml` の logger の handler を入れ、`lizyml.core.resource_warning` の logger を INFO にする。どれも戻さない。job は自分の thread を登録・解除するだけで、`warnings.showwarning` には触れない。
  - 既知の限界: 別の thread が `warnings.catch_warnings(record=True)` の中にいる間は、Python の warnings の状態がプロセス全体で共有されるため、その間に job が出した警告はその記録先に入り、job には入らない。
  - 同じ場所の同じ警告は Python の `default` の動作で 2 回目が抑止されうるが、学習 job は 1 つの `JobStore` で同時に 1 つしか走らない（active slot）ので、別の job の警告の陰に隠れることはない。
  - 文面だけを保存する。`warnings.warn` の file と行は保存しない。文面の中の絶対パス（POSIX、Windows のドライブと UNC、`file://` URI）は `<path>` に置き換える。置き換えは取り込みの入口で 1 回だけ行うので、`execution.log`・`meta.json`・API・WebSocket は同じ文面になる。
  - 同じ文面は 1 回だけ保存し、最大 50 件、1 件 2000 文字までとする。上限に達したことは job のログに 1 回書く。新しい文面を保存するたびに `meta.json` を書き直す。
  - `execution.log` には、出るたびにすべて残す。Tune の 2 つ目以降の該当 trial の記録（lizyml の `lizyml.core.resource_warning` logger の INFO、`event='tune.trial.memory_warning'`）は、ログだけに残し、警告には加えない（最初の trial の `UserWarning` が既に入っている）。ほかの INFO は取り込まない。
  - 追加のみの項目である。この項目を持たない `meta.json` は `[]` として読む。リストでない値や文字列でない要素は、ログに書いて `[]` として読む。`format_version` は変えない。

**format_version と legacy 保護（P-0103 / v3-25 / R-4.1）:** ディスク上の `meta.json` 等は `storage/versions.py` 経由で読み書きし、`STUDIO_FORMAT_VERSION`（現行 `2` — P-0099 v3-20a で `1`→`2`）の値を `format_version` キーに記録する。

- 旧 version の読み込みは常に許可（in-memory で自動 migration、現状 v0→v1→v2 はすべて identity migration）。
- 旧 version（`format_version < STUDIO_FORMAT_VERSION`）の同名ファイルが既に disk に存在する場合、それを上書きする write は環境変数 `LIZYSTUDIO_ALLOW_LEGACY_WRITE=1` が無いと `LegacyFormatProtectionError` を raise する（INV-fmt-2）。将来の structural change で旧 workspace を silent に破壊するのを防ぐため。
- 新規ファイルや同 version への上書きは常に許可（INV-fmt-3）。
- `format-version-matrix` CI job が `tests/fixtures/legacy_workspaces/{v0,v1}/` の captured fixture を v0→v1→v2 round-trip し、migration の idempotence を gating する（INV-fmt-4 / P-0095 拡張）。

#### 3.4.5 Inference 履歴（永続・ディスク）

推論結果は実行元の Job ディレクトリ配下に永続化される。

| 状態 | 型 | 説明 |
|------|-----|------|
| `inf_id` | `str` | 推論の一意識別子 |
| `job_id` | `str` | 使用した Job の ID |
| `data_ref` | `DataRef` | 推論データの参照 |
| `has_ground_truth` | `bool` | 正解ラベルの有無 |
| `created_at` | `datetime` | 実行日時 |
| `row_count` | `int` | 予測データの行数 |

**保存場所:**

```
{jobs_dir}/{job_id}/inferences/
├── inf_001/
│   ├── meta.json              # inf_id, job_id, data_ref, has_ground_truth, created_at, row_count
│   ├── predictions.parquet    # 予測結果テーブル
│   └── metrics.json           # 評価メトリクス（正解あり時のみ）
├── inf_002/
│   └── ...
└── ...
```

---

## 4. 画面仕様

### 4.1 ナビゲーション構成

3画面構成。サイドバー + メインコンテンツ。

```
┌──────────┬──────────────────────────────────────┐
│          │                                      │
│ Sidebar  │         Main Content Area             │
│ (220px)  │                                      │
│          │                                      │
│ Workspace│                                      │
│ Jobs     │                                      │
│ Inference│                                      │
│          │                                      │
└──────────┴──────────────────────────────────────┘
```

| 画面 | パス | 役割 | 状態の寿命 |
|------|------|------|-----------|
| **Workspace** | `/` | インタラクティブなモデル構築・試行 | セッション限り（揮発） |
| **Jobs** | `/jobs` | ジョブの管理・結果閲覧・Export | ディスク保存（永続） |
| **Inference** | `/inference` | 学習済みモデルで新データを分析 | 操作単位 |

**画面間の導線:**

```
Workspace ── fit ──► Job作成 ──► Jobs一覧に反映
                                   │
                            Job選択 ├── 結果閲覧
                                   ├── Export
                                   └── Inference ▸ へ遷移
```

### 4.2 Workspace (`/`)

**目的:** データ設定→モデル設定→Fit→結果確認を1画面で反復する。

**3パネルレイアウト:**

```
┌───────────────────┬────────────────┬──────────────────────────┐
│  Data Panel (左)   │ Model Panel(中)│  Results Panel (右)       │
│                   │                │                          │
│  [Data Source]     │ Backend:lizyml │  (fit完了後に表示)         │
│  /data/train.csv  │                │                          │
│  1000行 × 20列     │ Model          │  [Metrics] [Plots]       │
│                   │ name: lgbm     │  ┌──────────────────┐    │
│  [Target / Task]   │ lr: 0.1        │  │                  │    │
│  target / Binary  │ num_leaves: 31 │  │  メトリクス表 /    │    │
│                   │                │  │  プロット         │    │
│  [Column Settings] │ [Edit Config]  │  └──────────────────┘    │
│  Features:15 Exc:3│                │                          │
│                   │ [Fit]          │                          │
│  [CV] SKFold k=5  │                │                          │
└───────────────────┴────────────────┴──────────────────────────┘
```

#### 4.2.1 Data Panel（左パネル）

データ読み込みから特徴量定義・CV設定までを段階的に設定する。各セクションは Accordion 形式で折りたたみ可能。

```
┌────────────────────────────────┐
│ ▸ Data Source                   │
│   ● Path  ○ Upload             │
│   [/data/train.csv        ][📁]│
│   1000行 × 20列                │
│                                │
│ ▸ Target / Task                │
│   Target [target           ▼]  │
│   Task   [Binary ▼] ⚡auto     │
│                                │
│ ▸ Column Settings              │
│   ┌────────┬─────┬─────┬─────┐│
│   │Column  │Uniq │Excl │Type ││
│   ├────────┼─────┼─────┼─────┤│
│   │id      │1000 │ ☑   │──[ID]│
│   │const1  │1    │ ☑   │──[C] │
│   │gender  │2    │ ☐   │Cat ▼ │
│   │city    │15   │ ☐   │Cat ▼ │
│   │age     │50   │ ☐   │Num ▼ │
│   │income  │980  │ ☐   │Num ▼ │
│   └────────┴─────┴─────┴─────┘│
│                                │
│ ▸ Cross Validation             │
│   [Stratified KFold ▼] [5]fold │
│                                │
│ ── Features: 15列 ──           │
│ 数値: 10  カテゴリ: 5           │
│ 除外: 3 (ID:1, Const:1, 手動:1)│
└────────────────────────────────┘
```

##### Data Source

| 要素 | 説明 |
|------|------|
| データソース選択 | ローカルパス入力 or ブラウザアップロードの Radio 切替 |
| パス入力 | テキスト入力 + Browse ボタン（サーバー側のファイル一覧） |
| アップロード | CSV/Parquet のドラッグ&ドロップまたはファイル選択 |
| プレビュー | データの形状（行数×列数）。展開で先頭数行表示 |

##### Target / Task

| 要素 | 動作 |
|------|------|
| Target | 全カラムのドロップダウン。ユーザーが必須選択 |
| Task | Target 選択時に自動判定。SegmentGroup（binary / multiclass / regression）で変更可能（H-0059） |

Target を選択すると Column Settings / Cross Validation が自動設定される。

##### Column Settings

Target 以外の全カラムを単一テーブルで表示する。

| 列 | 説明 |
|-----|------|
| Column | カラム名 |
| Uniq | ユニーク数 |
| Excl | 除外チェックボックス。ON で特徴量から除外 |
| Type | Excl OFF 時: Num / Cat のトグルボタン。Excl ON 時: グレーアウト（H-0059） |
| バッジ | 自動除外理由 `[ID]` `[Const]` を表示（手動除外にはバッジなし） |

**自動設定（Target 選択時に一括実行）:**

| 条件 | 設定 |
|------|------|
| ユニーク数 = 行数 | Excl ON + `[ID]` バッジ |
| ユニーク数 = 1 | Excl ON + `[Const]` バッジ |
| dtype が object / string / category / bool | Type = Categorical |
| dtype が数値 かつ ユニーク数 ≤ `max(20, 行数 × 0.05)` | Type = Categorical |
| 上記以外 | Type = Numeric |

ユーザーは自動設定後に任意のカラムの Excl / Type を変更できる。

##### Cross Validation

**Strategy セレクタ（Segment buttons, 折返し可）:**

LizyML の全 8 split method を `capabilities.cv_strategies` から動的表示する。

| Strategy | 表示名 | 説明 |
|----------|--------|------|
| `kfold` | KFold | ランダム分割 |
| `stratified_kfold` | StratifiedKFold | 層化分割（classification デフォルト） |
| `group_kfold` | GroupKFold | グループ境界分割 |
| `stratified_group_kfold` | StratifiedGroup | 層化 + グループ |
| `time_series` | TimeSeriesSplit | 時系列分割 |
| `purged_time_series` | PurgedTimeSeries | 時系列 + パージ + エンバーゴ |
| `group_time_series` | GroupTimeSeries | グループ時系列 |
| `blocked_group_kfold` | BlockedGroup | 期間ブロック × グループ |

Task に応じたデフォルト: binary / multiclass → `stratified_kfold`、regression → `kfold`。

**条件付きフィールド（Strategy に応じて動的表示）:**

| フィールド | 対象 Strategy | コンポーネント | デフォルト |
|-----------|-------------|-------------|----------|
| Folds | 全 Strategy | NumberInput（stepper） | 5 |
| Random State | kfold, stratified_kfold, stratified_group_kfold | NumberInput | 42 |
| Shuffle | kfold | Switch | true |
| Group Column | group_kfold, stratified_group_kfold, group_time_series, blocked_group_kfold | Select（非除外カラム） | null |
| Time Column | time_series, purged_time_series, group_time_series, blocked_group_kfold | Select（非除外カラム） | null |
| Gap | time_series, group_time_series | NumberInput | 0 |
| Purge Gap | purged_time_series | NumberInput | 0 |
| Embargo | purged_time_series | NumberInput | 0 |
| Train Size Max | time_series, purged_time_series, group_time_series | NumberInput（nullable） | null |
| Test Size Max | time_series, purged_time_series, group_time_series | NumberInput（nullable） | null |
| Blocks (col/cutoffs/mode/train_window) | blocked_group_kfold | 専用サブフォーム | null |
| Groups (col/n_splits/stratify/shuffle) | blocked_group_kfold | 専用サブフォーム | null |
| Min Train Rows | blocked_group_kfold | NumberInput（nullable） | null |
| Min Valid Rows | blocked_group_kfold | NumberInput（nullable） | null |

##### Feature Summary

常時表示。Data Panel の設定結果をリアルタイム反映する。

```
特徴量: N列 (数値: X, カテゴリ: Y)
除外: M列 (ID: a, Const: b, 手動: c)
```

##### Task 自動判定ルール（LizyStudio 側で定義）

| 目的変数の条件 | 判定 |
|--------------|------|
| ユニーク数 = 2 | binary |
| dtype が object / category かつ ユニーク数 > 2 | multiclass |
| dtype が数値 かつ ユニーク数 ≤ `max(20, 行数 × 0.05)` | multiclass |
| dtype が数値 かつ ユニーク数 > 上記閾値 | regression |

##### Data Panel → Config 自動反映

Data Panel の設定は Config の `data` / `features` / `split` セクションに自動マッピングされる。

| Data Panel | Config フィールド |
|------------|-----------------|
| Data Source パス | `data.path` |
| Target | `data.target` |
| Task | `data.task` |
| Column Settings (Type=Categorical, Excl OFF) | `features.categorical` |
| Column Settings (Excl=ON) | `features.exclude` |
| CV Strategy | `split.method` |
| CV Folds | `split.n_splits` |
| CV Group column | `data.group_col` |
| CV Time column | `data.time_col` |
| CV Random State | `split.random_state` |
| CV Shuffle | `split.shuffle` |
| CV Gap | `split.gap` |
| CV Purge Gap | `split.purge_gap` |
| CV Embargo | `split.embargo` |
| CV Train Size Max | `split.train_size_max` |
| CV Test Size Max | `split.test_size_max` |
| CV Blocks | `split.blocks` |
| CV Groups | `split.groups` |
| CV Min Train/Valid Rows | `split.min_train_rows`, `split.min_valid_rows` |

##### トリガーフロー

```
Data Load ──► カラム一覧取得、Preview 表示
    │
Target 選択 ──► Task 自動判定
              ├► Column Settings 自動設定 (Excl + Type)
              ├► CV デフォルト設定 (Task に応じた Strategy)
              └► Feature Summary 更新
    │
以降すべて即時編集可能（確認ステップなし）
```

#### 4.2.2 Model Panel（中央パネル）

モデル設定・学習実行を行う。**Fit タブ**と **Tune タブ**でワークフローを完全に分離する。
Fit タブと Tune タブは**同一の Config オブジェクト**を操作するが、Config 内の担当セクションが異なる。

**Config と UI セクションの対応:**

| Config パス | 担当 | 説明 |
|-------------|------|------|
| `task` | Data Panel | Data Panel の Target/Task で決定。Model Panel は読み取り専用で参照 |
| `data.*` | Data Panel | パス・ターゲット等 |
| `features.*` | Data Panel | カラム設定 |
| `split.*` | Data Panel | CV 設定 |
| `model.*` | Fit タブ Model セクション | モデル選択 + ハイパーパラメータ |
| `training.*` | Fit タブ Training セクション | Early stopping 等 |
| `evaluation.*` | Fit タブ Evaluation セクション | メトリクス選択 |
| `calibration` | Fit タブ Calibration セクション | binary 時のみ。`null` = 無効 |
| `tuning.optuna.params.*` | Tune タブ Settings セクション | n_trials, direction, timeout |
| `tuning.optuna.space` | Tune タブ Search Space セクション | パラメータ探索範囲 |

##### パネルヘッダー（sticky）

タブ切替とアクションボタンを同一行に配置し、パネル上部に sticky 固定する。スクロール位置に関係なくボタンが常に操作可能。

```
┌──────────────────────────────────┐
│ ┌─────┬───────┐    [━━ Fit ━━]  │
│ │▶Fit │ Tune  │  lizyml v0.x.x  │ ← sticky header
│ └─────┴───────┘                  │
└──────────────────────────────────┘
```

| 要素 | コンポーネント | 説明 |
|------|-------------|------|
| タブ | shadcn Tabs | Fit / Tune を切替。ボタンラベルはアクティブタブに連動 |
| 実行ボタン | Button (primary) | Fit タブ → `Fit`、Tune タブ → `Tune` |
| Backend 表示 | テキスト（text-xs, muted） | `/api/backends` から取得。`lizyml v{version}`（H-0059） |

##### Fit タブ

指定したハイパーパラメータで学習を実行するワークフロー。Accordion セクションで構成。

```
┌──────────────────────────────────┐
│ ┌─────┬───────┐    [━━ Fit ━━]  │
│ │▶Fit │ Tune  │  lizyml v0.x.x  │ ← sticky
│ └─────┴───────┘                  │
│┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄│
│ ▸ Model               ← config.model │
│   name   [lgbm             ▼]   │ ← discriminator
│   ── Smart Params ──             │
│   auto_num_leaves     [ON ]     │
│   num_leaves_ratio    [1.0  ]   │ ← auto=ON時のみ
│   min_data_in_leaf_ratio [0.01] │
│   min_data_in_bin_ratio  [0.01] │
│   feature_weights     [OFF]     │ ← Toggle → Multi-row editor
│   balanced            [Auto ✓]  │ ← nullable Toggle
│   ── Model Params ──             │
│   objective  [binary|cross_entropy] │ ← Segment buttons
│   metric     ☑auc ☑binary_logloss │ ← Chip buttons
│   n_estimators        [1000 ]   │
│   learning_rate       [0.1  ]   │
│   max_depth           [-1   ]   │
│   ...                            │
│   ── Additional Params ──        │
│   [param_select ▼]  [value] [×] │ ← カタログ選択
│   [＋ Add]                       │
│                                  │
│ ▸ Training             ← config.training │
│   seed                [42   ]   │
│   ▸ Early Stopping              │
│     enabled           [ON ]     │
│     rounds            [150  ]   │
│     validation_ratio  [0.1  ]   │
│     inner_valid [holdout    ▼]  │ ← enabled=ON時のみ
│                                  │
│ ▸ Evaluation           ← config.evaluation │
│   ☑ AUC  ☑ LogLoss              │ ← ui_schema.option_sets.eval_metric から
│   ☐ Accuracy  ☐ F1              │
│                                  │
│ ▸ Calibration          ← config.calibration │
│   [ON|OFF]                      │ ← binary 時のみ表示
│   method [platt           ▼]   │ ← ui_schema.calibration_methods から
│   n_splits            [5    ]   │ ← ※非推奨注記
│                                  │
│ [Import YAML] [Export YAML]      │
│ [Raw Config]                     │
└──────────────────────────────────┘
```

**Model セクション（config.model）— Widget 準拠の3サブグループ構成（H-0030）:**

LizyML の Config Schema は `model` を `oneOf` + discriminator (`model.name`) で定義する。現在 `lgbm`（LGBMConfig）のみ。

| 要素 | コンポーネント | Config パス | 説明 |
|------|-------------|------------|------|
| モデル選択 | Select | `model.name` | `oneOf` の discriminator 値から選択肢を生成。現在は `lgbm` のみ |

Model セクション内を3つのサブグループに Separator で視覚分離する:

**── Smart Params ──**（スキーマフィールド、`model.*` 直下）

JSON Schema から動的生成する LGBMConfig 固有フィールド。

| 要素 | コンポーネント | Config パス | 説明 |
|------|-------------|------------|------|
| auto_num_leaves | Switch | `model.auto_num_leaves` | ON: 自動計算、OFF: 手動 |
| num_leaves_ratio | NumberInput (float) | `model.num_leaves_ratio` | `auto_num_leaves=true` 時のみ表示（conditional_visibility） |
| num_leaves | NumberInput (int) | `model.params.num_leaves` | `auto_num_leaves=false` 時のみ表示 |
| min_data_in_leaf_ratio | NumberInput (float, nullable) | `model.min_data_in_leaf_ratio` | nullable → Auto chip パターン |
| min_data_in_bin_ratio | NumberInput (float, nullable) | `model.min_data_in_bin_ratio` | nullable → Auto chip パターン |
| feature_weights | Toggle + Multi-row editor | `model.feature_weights` | OFF=null。ON: column dropdown + weight stepper の行追加 |
| balanced | Toggle (nullable) | `model.balanced` | OFF=null（Auto）、ON=true |

**Feature Weights Editor（feature_weights Toggle=ON 時）:**

| 要素 | コンポーネント | 説明 |
|------|-------------|------|
| 行 | column Select + NumberInput (weight, default=1.0) + × 削除ボタン | 非除外カラムから選択 |
| 追加ボタン | `[+ Add]` | 新規行を追加。weight > 0 を強制 |

**── Model Params ──**（`model.params` の既知パラメータ、`ui_schema.parameter_hints` から）

`parameter_hints` のうち `kind` に応じたコンポーネントで描画する:

| 要素 | コンポーネント | Config パス | 説明 |
|------|-------------|------------|------|
| objective | Segment buttons（task 別） | `model.params.objective` | `ui_schema.option_sets.objective[task]`（LizyML `LGBMProvider.objective_choices(task)` SSOT — P-0104 Wave 3.1a）から選択肢生成 |
| metric | Chip buttons（multi-select） | `model.params.metric` | `ui_schema.option_sets.metric[task]`（`{native, feval}` — LizyML `LGBMProvider.metric_choices(task)` SSOT）から `native ∪ feval` を選択肢生成。`feval` 由来の項目には "Custom (slow)" バッジ（P-0104 Wave 3.1b / Q2） |
| n_estimators | NumberInput (int, step=100) | `model.params.n_estimators` | |
| learning_rate | NumberInput (float, step=0.001) | `model.params.learning_rate` | |
| max_depth | NumberInput (int, step=1) | `model.params.max_depth` | |
| max_bin | NumberInput (int, step=1) | `model.params.max_bin` | |
| feature_fraction | NumberInput (float, step=0.05) | `model.params.feature_fraction` | |
| bagging_fraction | NumberInput (float, step=0.05) | `model.params.bagging_fraction` | |
| bagging_freq | NumberInput (int, step=1) | `model.params.bagging_freq` | |
| lambda_l1 | NumberInput (float, step=0.0001) | `model.params.lambda_l1` | |
| lambda_l2 | NumberInput (float, step=0.0001) | `model.params.lambda_l2` | |
| first_metric_only | Switch | `model.params.first_metric_only` | |

step 値は `ui_schema.step_map` から取得。値が未設定の場合は placeholder にデフォルト値を表示。空の params は `model.params` に含めない。

**── Additional Params ──**（`ui_schema.additional_params` カタログからの選択）

| 要素 | コンポーネント | 説明 |
|------|-------------|------|
| パラメータ選択 | Select（ドロップダウン） | `ui_schema.additional_params` リストから未使用のパラメータを選択 |
| 値入力 | NumberInput / TextInput | step は `step_map` から。型は `parameter_hints` がある場合はそこから判定 |
| 削除 | × ボタン | 行を削除 |
| 追加 | `[+ Add]` ボタン | 新規行を追加 |

> 注: Model Params と Additional Params の境界は `parameter_hints` に定義されているか否か。`parameter_hints` にあるパラメータは Model Params に常時表示、それ以外は Additional Params でオンデマンド追加。

モデル変更時は全ハイパーパラメータがデフォルト値にリセットされる。

**Training セクション（config.training）:**

| 要素 | コンポーネント | Config パス | 説明 |
|------|-------------|------------|------|
| seed | NumberInput（integer） | `training.seed` | ランダムシード。デフォルト 42 |
| Early Stopping | Accordion（入れ子） | `training.early_stopping` | 以下のフィールドを含む |
| → enabled | Switch | `training.early_stopping.enabled` | ON/OFF |
| → rounds | NumberInput（integer） | `training.early_stopping.rounds` | デフォルト 150。enabled=true 時のみ編集可能 |
| → inner_valid | Select | `training.inner_valid.method` | enabled=true 時のみ表示。選択肢: `ui_schema.inner_valid_options`（holdout / group_holdout / time_holdout）。null の場合は Backend デフォルト |
| → inner_valid_ratio | NumberInput（float, 0.0–0.5） | `training.inner_valid.ratio` | デフォルト 0.2。enabled=true 時のみ編集可能。旧 `early_stopping.validation_ratio` から移動 |

**Evaluation セクション（config.evaluation）:**

`evaluation.metrics` は `MetricEntry[]` 型（`MetricEntry = string | { metric_name: { param: value } }`）。選択肢は `ui_schema.option_sets.eval_metric[task]`（LizyML の eval-metrics registry — `model.params.metric` の LightGBM 生名とは別物）から動的取得する（フロントエンドにハードコードしない）。パラメータ付きメトリクス（例: `{"precision_at_k": {"k": 20}}`）は dict 形式で格納する（LizyML v0.7.0 / H-0065）。

| 要素 | コンポーネント | 説明 |
|------|-------------|------|
| メトリクス | Chip グループ（Toggle） | `ui_schema.option_sets.eval_metric[task]` から選択肢を生成。Task 変更時にデフォルト選択にリセット。クリックで ON/OFF |

Data Panel で Task が変更されたとき、`evaluation.metrics` をそのタスクのデフォルト値にリセットする。空選択の場合は Backend のランタイムデフォルトが使用される。

**Calibration セクション（config.calibration）:**

| 条件 | 表示 |
|------|------|
| Task ≠ binary | セクション非表示 |
| Task = binary かつ calibration = null | セクション表示、トグル OFF、フォーム非表示 |
| Task = binary かつ calibration ≠ null | セクション表示、トグル ON、フォーム表示 |

| 要素 | コンポーネント | Config パス | 説明 |
|------|-------------|------------|------|
| 有効/無効 | Switch | `calibration` | OFF → `calibration = null`、ON → `calibration = {method: "platt", params: {}}`（`ui_schema.defaults.calibration` から初期値） |
| method | Select | `calibration.method` | `ui_schema.calibration_methods` から選択肢生成（platt / isotonic / beta）。デフォルト `platt` |
| n_splits | NumberInput（integer） | `calibration.n_splits` | デフォルト 5。※LizyML v0.2.0 以降では非推奨（outer CV splits を再利用するため無視される）。UI に注記を表示 |

**Fit ボタン有効条件:**

| 条件 | チェック方法 |
|------|------------|
| Data Panel 完了 | `workspace/status` の `has_data = true` |
| Config 設定済み | `model.name` が選択されている |
| Config 検証通過 | `/api/workspace/config/validate` のエラーが 0 件 |
| 実行中でない | `running = false` |

##### Tune タブ

ハイパーパラメータの探索空間を定義し、最適なパラメータを自動探索するワークフロー。全操作がマウスで完結するよう設計する。

Fit タブと Tune タブは**同一の Config オブジェクト**の異なるセクションを編集する。Tune タブは `tuning` セクションを担当し、`model` / `training` は Fit タブの値を共有する。

**intent / effective 分離（P-0109、2026-05-15 着地）:** Tune タブの SSOT は backend adapter が持つ catalog（lizyml の `search_space_catalog` / `metric_direction` / `TASK_DEFAULT_METRICS`）。workspace に persist されるのは `ws.tuning_overrides: TuningOverrides | None` — ユーザーが明示的に設定したフィールドのみ含む sparse な intent。**effective state**（catalog defaults + overrides を merge した完全な `TuningConfig`）は `adapter.compute_effective_tuning(task, overrides)` で都度 compute され、永続化しない。これにより (a) Tune タブ初回マウントで catalog defaults が UI に必ず反映される、(b) catalog 進化が既存 workspace に自動伝播する、(c) tune job 起動時に effective を `job.config.tuning` に snapshot 凍結することで catalog の将来変更によって過去 job の再現性が破れない（INV-T6）、という 3 つの性質が構造的に成立する。frontend には adapter-specific 分岐を一切持たせない（INV-T5）。API surface:

- `GET /api/workspace/config/tuning-snapshot` → `{tuning_effective: dict, tuning_defaults: dict}`（PR-4a #519）
- `PUT /api/workspace/config/tuning-overrides` body は sparse `TuningOverrides`、`ws.tuning_overrides` を outright replace、新 effective を echo（PR-4a #519）
- 既存 `GET/PUT /api/workspace/config` は legacy compat shim 経由でそのまま動作（PR-4b #520）— on-disk persist シェイプは v2 のまま、`STUDIO_FORMAT_VERSION` は 2 据え置き

```
┌──────────────────────────────────┐
│ ┌─────┬───────┐    [━━ Tune ━━] │
│ │ Fit │▶Tune  │  lizyml v0.x.x  │ ← sticky
│ └─────┴───────┘                  │
│┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄│
│ ▸ Settings      ← config.tuning.optuna.params │
│   n_trials  [50 ▼] [100] [200] [カスタム]    │
│   timeout   [None ▼] [300] [600] [カスタム]  │
│                                  │
│ ▸ Search Space  ← config.tuning.optuna.space │
│   ── Model Params ──             │ ← group 分け
│   ┌────────────────┬────────┬──────────┐    │
│   │ Param          │ Mode   │ Summary  │    │
│   ├────────────────┼────────┼──────────┤    │
│   │ objective      │Fixed ▼ │ binary   │    │
│   │▸learning_rate  │Range ▼ │ .01~.3   │    │
│   │  min:[.01] max:[.3] dist:[Log ▼]  │    │
│   │ ...            │        │          │    │
│   ── Smart Params ──                    │
│   │▸num_leaves_ratio│Range ▼│ 0.5~2.0 │    │
│   │ ...            │        │          │    │
│   ── Training ──                        │
│   │ seed           │Fixed ▼ │ 42       │    │
│   │▸early_stop.rounds│Range▼│ 50~300  │    │
│   └────────────────┴────────┴──────────┘    │
│   [＋ Add ▼]                     │ ← additional_params から追加
│                                  │
│ ▸ Evaluation     ← config.tuning.evaluation │
│   Optimization Metric            │
│   [auc] [logloss] [f1]          │ ← Segment(single)
│   Additional Metrics             │
│   ☑ logloss  ☐ accuracy         │ ← Chip(multi)
│                                  │
│ [Import YAML] [Export YAML]      │
│ [Raw Config]                     │
└──────────────────────────────────┘
```

**Settings セクション（config.tuning.optuna.params）:**

| 要素 | コンポーネント | Config パス | 選択肢 | デフォルト |
|------|-------------|------------|--------|----------|
| n_trials | SegmentedControl + カスタム NumberInput | `tuning.optuna.params.n_trials` | `ui_schema.n_trials_presets` から（デフォルト: 10/50/100/200/500）+ カスタム | 50 |
| timeout | SegmentedControl + カスタム NumberInput | `tuning.optuna.params.timeout` | None / 300 / 600 / 1800 / カスタム（秒） | null (None) |

SegmentedControl: プリセット値をボタン群で表示し、「カスタム」を選ぶと NumberInput が出現する。

> 注: `direction` は廃止。Optimization Metric の選択に応じて `ui_schema.metric_direction[task][metric]` から自動判定する（H-0031）。

**Re-tune Settings セクション（config.tuning.re_tune, H-0061 Phase A）:**

LizyML 0.9.0 (H-0068) の **Study Resume + Boundary Expansion** を GUI から利用するためのセクション。
`re_tune` を有効化すると、単一の Tune ジョブ内で Optuna study を継続しつつ、最大 N ラウンドにわたって探索空間を動的に拡張する。`re_tune` 未指定時は従来の単一ラウンド tune として振る舞う。

| 要素 | コンポーネント | Config パス | 選択肢 / 範囲 | デフォルト |
|------|-------------|------------|--------------|----------|
| enabled | Switch | `tuning.re_tune` (null/object) | OFF=null / ON=object | OFF |
| n_rounds | NumberInput (int) | `tuning.re_tune.n_rounds` | 1–10 | 3 |
| expand_boundary | Switch | `tuning.re_tune.expand_boundary` | ON/OFF | ON |
| boundary_threshold | NumberInput (float) | `tuning.re_tune.boundary_threshold` | (0, 0.5) | 0.05 |

> **DoS ガード**: バックエンドは `n_rounds <= 20` および `n_trials <= 10,000` を強制する (H-0061)。GUI 側は n_rounds 10 で上限、実際の API は 20 まで許容するが通常利用はしない。

> **書き込み経路（P-0122 / P-0124）**: Re-tune の Switch は他の Tune タブの編集と同じく `PUT /api/workspace/config` で config 全体を書く。`re_tune` は `TuningOverrides` の外にあり、dict のときだけ保存の config に `{"tuning": {"re_tune": …}}` として残り、`GET /config` に出る。`tuning` key の無い body（Apply to Fit）は `re_tune` を保つ。frontend は、どの `PUT /config` の書き込みでも答え（保存の view）を cache に入れる。undo 履歴に答えを積むのは、履歴を持つ書き手（フォームの編集、preset の読み込み、undo / redo）だけである。Apply to Fit、CV の同期、target の選択は cache だけを更新し、履歴には積まない。preset の読み込みと undo / redo は、`tuning` key の無い entry に `tuning: null` を足して送るので、Re-tune を含む Tune 設定は OFF に戻る。

**Search Space セクション（config.tuning.optuna.space）:**

Search Space は `model.params` のキーに対応する探索範囲を定義する。`tuning.optuna.space` は以下の形式の辞書:

```yaml
# config.tuning.optuna.space の構造
tuning:
  optuna:
    space:
      learning_rate:          # パラメータ名 = model.params のキー
        type: float           # float | int | categorical
        low: 0.01             # Range: 下限
        high: 0.3             # Range: 上限
        log: true             # Range: Log-uniform 分布
      num_leaves:
        type: int
        low: 10
        high: 100
        step: 1               # integer の step（optional）
      boosting_type:
        type: categorical
        choices: [gbdt, dart] # Choice: 選択肢リスト
      n_estimators:           # Fixed = space に含めない（model.params の値を使用）
        # (エントリなし = Fixed)
```

**パラメータ一覧の生成ルール:**

Search Space テーブルに表示するパラメータは `ui_schema.search_space_catalog` から生成し、`group` フィールドでグループ分け表示する（H-0031）。

| ステップ | 処理 |
|---------|------|
| 1 | `search_space_catalog` の全エントリをテーブル行として表示。`group` でグループ分離（── Model Params ──, ── Smart Params ──, ── Training ──） |
| 2 | 各行の初期 Mode は `Fixed`。**Fixed 値は Tune タブ初回遷移時に Fit config から取り込む**（以後は独立して編集可能） |
| 3 | ユーザーが Mode を `Range` / `Choice` に変更すると `tuning.optuna.space` にエントリを追加 |
| 4 | Mode を `Fixed` に戻すと `space` からエントリを削除 |
| 5 | `[+ Add]` ボタンで `ui_schema.additional_params` から追加パラメータを Search Space に追加可能 |

**Mode 選択肢（パラメータ型で決まる）:**

| パラメータ型 | 選択可能な Mode | 判定方法 |
|------------|---------------|---------|
| `float` | Fixed / Range | プリセット定義の型が float |
| `integer` | Fixed / Range | プリセット定義の型が integer |
| `categorical`（文字列選択肢あり） | Fixed / Choice | プリセット定義に `choices` がある場合 |

**Mode = Fixed（全型共通）:**

| 要素 | コンポーネント | 説明 |
|------|-------------|------|
| 値表示 | テキスト（読み取り専用） | `model.params` の現在値を表示。Fit タブで編集する |

Fixed パラメータは `space` に含めず、`model.params` の値がそのまま使われる。行は折りたたみ状態で表示。

**Mode = Range（float / integer）:**

行を展開して以下のフォームを表示。

| 要素 | コンポーネント | space エントリ | 説明 |
|------|-------------|---------------|------|
| min | NumberInput（ステッパー付き） | `low` | 探索範囲の下限 |
| max | NumberInput（ステッパー付き） | `high` | 探索範囲の上限 |
| distribution | Select | `log: true/false` | Uniform（`log: false`）/ Log-uniform（`log: true`） |
| step | NumberInput（integer のみ） | `step` | ステップ幅。省略可。float には表示しない |

Range / Choice / Fixed のデフォルト初期値（P-0104 Wave 2.2 / Issue #459、binary task の canonical spec）。出典は `lizyml_ui_schema.search_space_catalog`。regression / multiclass のデフォルトは後続 Issue で確定する。

**Smart Params グループ:**

| パラメータ | default_mode | low / 値 | high | log | 備考 |
|-----------|-------------|---------|------|-----|------|
| `auto_num_leaves` | Fixed | `True` | — | — | true 時は `num_leaves_ratio`、false 時は `num_leaves` のみ表示 |
| `num_leaves_ratio` | Range | 0.4 | 1.0 | false | `auto_num_leaves=True` で表示 |
| `num_leaves` | Fixed | 256 | — | — | `auto_num_leaves=False` で表示 |
| `min_data_in_leaf_ratio` | Range | 0.01 | 0.2 | false | — |
| `min_data_in_bin_ratio` | Range | 0.01 | 0.2 | false | — |
| `feature_weights` | Fixed | `None`（disabled） | — | — | — |
| `balanced` | Fixed | `True` | — | — | — |

**Model Params グループ:**

| パラメータ | default_mode | low / 値 | high | log | 備考 |
|-----------|-------------|---------|------|-----|------|
| `objective` | Choice | `option_sets.objective[task]`（LizyML `LGBMProvider.objective_choices(task)` SSOT — P-0104 Wave 3.1a。Studio が出さないものは `_REFUSED_OBJECTIVES` で除く。今は空である。binary の `cross_entropy_lambda` は確率を返さないので除いていたが、lizyml 0.19 以降は binary の選択肢に無い — #690、P-0116 D5・子 PR 4） | — | — | regression: `[regression, regression_l1, huber, fair, poisson, quantile, mape, gamma, tweedie]` / binary: `[binary, cross_entropy]` / multiclass: `[multiclass, multiclassova]` |
| `metric` | Choice | `option_sets.metric[task]`（`{native, feval}` — LizyML `LGBMProvider.metric_choices(task)` SSOT）の `native ∪ feval` | — | — | binary native: `[binary_logloss, binary_error, auc, average_precision, cross_entropy, cross_entropy_lambda, kullback_leibler]` / feval（"Custom (slow)" バッジ）: `[f1, brier, ece, precision_at_k, accuracy]` |
| `first_metric_only` | Fixed | `True` | — | — | — |
| `n_estimators` | Range | 500 | 2000 | false | step=100（`step_map`） |
| `learning_rate` | Range | 1e-4 | 1e-2 | **true** | log-uniform |
| `max_depth` | Range | 3 | 9 | false | step=1 |
| `max_bin` | Choice | `[15, 63, 127, 255, 511]` | — | — | 1023 は新 learning_rate 範囲で収束しにくいため除外 |
| `feature_fraction` | Range | 0.5 | 1.0 | false | — |
| `bagging_fraction` | Range | 0.5 | 1.0 | false | — |
| `bagging_freq` | Range | 1 | 10 | false | 0（disabled）は許可しない |
| `lambda_l1` | **Fixed** | 0 | — | — | デフォルトで L1 は無効、L2 のみで正則化 |
| `lambda_l2` | Range | 1e-6 | 1e-2 | **true** | log-uniform |

**Training グループ:**

| パラメータ | default_mode | low / 値 | high | log | 備考 |
|-----------|-------------|---------|------|-----|------|
| `seed` | Fixed | **1120** | — | — | Studio が library default 42 を上書き（Fit / Tune 両タブで統一） |
| `early_stopping.enabled` | Fixed | `True` | — | — | — |
| `early_stopping.rounds` | Range | 50 | 200 | false | n_estimators 500-2000 に対応する短縮レンジ |
| `validation_ratio` | Range | 0.1 | 0.3 | false | — |
| `inner_valid` | Fixed | CV strategy 推奨値 | — | — | Wave 2.3 で `cv-state.ts::recommendedInnerValid(strategy)` 経由のピッカー化 |

> **凡例 default_mode** — Fixed: `tuning.optuna.space` に出さず `model.params` 値で固定。Range: float / integer の探索範囲、log=true で log-uniform。Choice: 列挙からマルチ選択。step は integer の Range で `step_map` から供給。

> **Range Min/Max の妥当性検証（P-0104 Wave 2.4 + 3.1a）** — Range の Min/Max NumberInput は (1) `paramType="integer"` のとき小数入力を拒否（Wave 2.4）、(2) `ui_schema.parameter_bounds[task][param]` の `min`/`max` でクランプ（Wave 3.1a）。さらに backend の `validate_config` が `tuning.optuna.space` を LizyML `parse_space()` に通し、`low >= high` / log-distribution で `low <= 0` の場合は `search_space_invalid` エラーとして「Fix validation errors first」バナーに表示する。

**Mode = Choice（categorical）:**

| 要素 | コンポーネント | space エントリ | 説明 |
|------|-------------|---------------|------|
| 選択肢 | Chip グループ（ON/OFF） | `choices: [...]` | 探索対象の値を複数選択。最低1つ選択必須 |

**Tune Evaluation セクション（config.tuning.evaluation）— H-0031:**

Tune 時の評価メトリクスを Fit の `evaluation.metrics` とは独立して設定する。2段構成:

| 要素 | コンポーネント | Config パス | 説明 |
|------|-------------|------------|------|
| Optimization Metric | Segment buttons（single select） | `tuning.evaluation.metrics[0]` | Optuna の objective として使用されるメトリクス。`ui_schema.option_sets.eval_metric[task]` から選択肢生成。`direction` は `metric_direction[task][metric]` から自動判定 |
| Additional Metrics | Chip buttons（multi-select） | `tuning.evaluation.metrics[1..]` | Optuna が全メトリクスを計算するが objective は metrics[0] のみ。Optimization Metric は候補から除外 |

**Tune ボタン有効条件:**

| 条件 | チェック方法 |
|------|------------|
| Data Panel 完了 | `workspace/status` の `has_data = true` |
| Config 設定済み | `model.name` が選択されている |
| 実行中でない | `running = false` |

> 注: 「探索パラメータあり」の条件は廃止（H-0031）。全 Fixed（empty space）でも Tune 可能。`capabilities.tune.allow_empty_space = true` の場合、LizyML がデフォルトの探索空間を自動生成する。

##### フォーム動的生成

Fit タブのフォームフィールドは Backend の Config JSON Schema から動的に生成する。

**JSON Schema → コンポーネントマッピング:**

| JSON Schema 型 | コンポーネント | 備考 |
|----------------|-------------|------|
| `number` / `integer` | NumberInput（ステッパー付き） | `minimum`/`maximum` がある場合は範囲制約を表示 |
| `boolean` | Switch | |
| `string` + `enum` | Select | enum 値をドロップダウンに |
| `string`（enum なし） | TextInput | |
| `array` of `string \| object` | TagInput / Chip グループ | `evaluation.metrics` 等。LizyML v0.7.0 以降 MetricEntry（`string \| { name: { params } }`）をサポート |
| `anyOf: [T, null]` | T のコンポーネント + 「Auto」チップ | null = Backend デフォルト使用。チップ ON → null を送信 |
| `object` + named properties | Accordion（入れ子） | `training.early_stopping` 等 |
| `object` + `additionalProperties` のみ | Key-Value エディタ | `model.params` 等。後述 |
| `const` | 非表示 | `model.name = "lgbm"`, `config_version = 1` |
| `oneOf` + discriminator | Select（discriminator 値） + 動的フォーム | `model` セクション |

**anyOf null パターンの扱い:**

LizyML の Schema は多くのフィールドを `anyOf: [{type: T}, {type: null}]` で定義する。`null` は「Backend デフォルトに任せる」を意味する。

| 値 | UI 表示 |
|-----|---------|
| `null` | 「Auto」チップが ON。入力フィールドは disabled で placeholder にデフォルト値を表示 |
| 数値/文字列 | 「Auto」チップが OFF。入力フィールドが enabled で値を表示 |

ユーザーが「Auto」チップをクリックすると値を `null` に設定し、Config に `null` を送信する。

**その他のルール:**

- `default` 値 → フォーム初期値
- `description` → ツールチップ表示（info アイコンをフィールド横に配置）
- `config_version` は固定値（`const: 1`）。ユーザーには非表示
- フォーム変更時に 500ms デバウンスして `PUT /api/workspace/config` で自動保存。保存前に `POST /api/workspace/config/validate` でバリデーションし、エラーがある場合は保存せずエラーをインラインで表示
- Accordion セクションの開閉状態はローカル state で管理。Config には影響しない

##### Config Import / Export

Model Panel 下部の sticky footer に配置（タブ共通、常時表示）。どちらのタブから操作しても対象は同じ（フル Config）（H-0059）。

| 操作 | コンポーネント | 説明 |
|------|-------------|------|
| Import YAML | Button → ファイル選択ダイアログ | YAML/JSON ファイルを読み込み、`POST /api/workspace/config/upload` で送信。data / features / split の値は Data Panel の state に反映（Target/Task/CV 等を更新）、model / training / evaluation / calibration / tuning は Model Panel の Config に反映 |
| Export YAML | Button → ダウンロード | `GET /api/workspace/config/download` で現在の全 Config を YAML としてダウンロード |
| Raw Config | Button → Dialog | フル Config を YAML テキストで表示するモーダル。読み取り専用。コピーボタン付き |

##### Undo/Redo + Preset（H-0060）

sticky footer に Config Import/Export と並べて配置する。

| 操作 | コンポーネント | 説明 |
|------|-------------|------|
| Undo | Button (ghost, icon) | Config の変更履歴を1ステップ戻す。履歴がない場合は disabled |
| Redo | Button (ghost, icon) | Undo した変更を1ステップ進める。履歴がない場合は disabled |
| Save Preset | Button (outline) | 現在の Config に名前を付けてローカルストレージに保存 |
| Load Preset | Button (outline) | 保存済み Preset の一覧から選択してロード |

##### デザイン仕様

Model Panel 全体のコンポーネントスタイルを定義する。shadcn/ui + Tailwind CSS で統一。

**Sticky ヘッダー:**

```
┌──────────────────────────────────────────────┐
│ ┌──────────────────┐              [━ Fit ━]  │
│ │ ▶ Fit  │  Tune   │  ┌─────────────────┐   │
│ └──────────────────┘  │lizyml v0.7.1    │   │
│                       └─────────────────┘   │
└──────────────────────────────────────────────┘
  ← TabsList (w-full)     Badge(secondary)
                            Button(default, sm)
```

| 要素 | Tailwind クラス | 備考 |
|------|----------------|------|
| ヘッダー外枠 | `sticky top-0 z-10 border-b bg-background p-3` | パネル内スクロール時に固定 |
| タブ行 | `flex items-center justify-between gap-2` | タブとボタンを左右に配置 |
| TabsList | shadcn `TabsList` + `w-full` を**使わない** → `w-auto` | タブ幅はコンテンツ幅に合わせる |
| TabsTrigger | shadcn `TabsTrigger` + `px-6` | Fit / Tune の2つ |
| 実行ボタン | `Button size="sm"` (default variant) | ラベルはアクティブタブに連動 |
| 実行ボタン (disabled) | `opacity-50 cursor-not-allowed` | 条件未達時は自動で disabled スタイル |
| Backend テキスト | `<span>` + `text-[10px] text-muted-foreground` | タブ行の下、左寄せ。`mt-1.5`（H-0059） |

**Accordion セクション:**

```
▸ Model                              ← AccordionTrigger
  ┌──────────────────────────────┐
  │ name         [lgbm       ▼] │   ← Select (h-8)
  │ ──────────── separator ──── │
  │ auto_num_leaves    [━━ON━]  │   ← Switch
  │ num_leaves_ratio   [1.0   ] │   ← NumberInput
  │ balanced           [Auto ✓] │   ← nullable → Auto chip
  │ ──────────── separator ──── │
  │ LightGBM params              │   ← Label (text-xs, muted)
  │ learning_rate  [0.1      ]  │   ← Input (h-8)
  │ num_leaves     [31       ]  │   ← Input (h-8)
  │ ...                          │
  │ [＋ Add parameter]           │   ← Button ghost, sm
  └──────────────────────────────┘
```

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| Accordion | shadcn `Accordion type="multiple"` | — | 複数セクション同時展開可 |
| セクション名 | `AccordionTrigger` | `text-sm font-medium` | Model / Training / Evaluation / Calibration |
| セクション内容 | `AccordionContent` | `space-y-3 pt-2` | フィールド間のスペース統一 |
| セパレータ | `<Separator />` または `<div>` | `border-t my-3` | スキーマフィールドと params の間 |
| デフォルト開閉 | Model: open, Training: open, Evaluation: open, Calibration: closed | — | `defaultValue={["model","training","evaluation"]}` |

**フォームフィールド共通レイアウト:**

各フィールドは Label + Input の2段構成。ラベルとインプットは同一行に配置するか、幅に応じて縦積みする。

```
┌─────────────────────────────────────┐
│ learning_rate ⓘ        [  0.1    ] │
│ ← Label (text-xs)       Input (h-8)│
│   + tooltip icon         w-24      │
└─────────────────────────────────────┘
```

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| フィールド行 | `<div>` | `flex items-center justify-between gap-2` | ラベル左、入力右 |
| Label | shadcn `Label` | `text-xs text-muted-foreground truncate` | パラメータ名。長い場合は truncate |
| ツールチップアイコン | lucide `Info` (14px) | `h-3.5 w-3.5 text-muted-foreground/60 cursor-help` | `description` がある場合のみ表示 |
| ツールチップ | shadcn `Tooltip` | — | hover で `description` テキスト表示 |

**NumberInput（数値入力）:**

```
┌──────────────────────┐
│ [−] [  0.1      ] [+]│
│  ← stepper buttons    │
│     Input (h-8, w-20) │
└──────────────────────┘
```

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| 外枠 | `<div>` | `flex items-center gap-1` | |
| −/＋ ボタン | `Button variant="outline" size="icon"` | `h-7 w-7` | lucide `Minus` / `Plus` (12px) |
| 入力フィールド | shadcn `Input` | `h-8 w-20 text-center text-xs tabular-nums` | `type="number"`, step は型に応じて設定 |
| float の step | — | — | 0.01（learning_rate 等）、0.1（ratio 等） |
| integer の step | — | — | 1 |

**Switch（真偽値）:**

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| Switch | shadcn `Switch` | デフォルト | ON = primary color、OFF = muted |
| ラベル配置 | Label + Switch | `flex items-center justify-between` | ラベル左、スイッチ右 |

**Select（ドロップダウン）:**

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| Select | shadcn `Select` | — | |
| SelectTrigger | shadcn `SelectTrigger` | `h-8 text-xs` | |
| SelectContent | shadcn `SelectContent` | — | Portal でオーバーフロー回避 |
| SelectItem | shadcn `SelectItem` | `text-xs` | |

**Auto チップ（nullable フィールド）:**

```
┌───────────────────────────────────┐
│ balanced   [Auto ✓]  [  ─  ]     │
│            ← chip     disabled    │
│            primary/sm  when Auto  │
│                                   │
│ balanced   [Auto  ]  [ true ━]   │
│            ← chip     enabled     │
│            outline/sm  when set   │
└───────────────────────────────────┘
```

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| Auto チップ (ON) | `Badge variant="default"` | `cursor-pointer text-xs px-2 py-0.5` | クリックで OFF に切替。値を `null` にリセット |
| Auto チップ (OFF) | `Badge variant="outline"` | `cursor-pointer text-xs px-2 py-0.5` | クリックで ON に切替（Auto = null） |
| 入力フィールド | 型に応じた Input | Auto ON 時: `opacity-40 pointer-events-none` | Auto ON → disabled + placeholder にデフォルト値表示 |

**Evaluation メトリクスチップ:**

```
┌────────────────────────────────────┐
│ ☑ AUC   ☑ LogLoss   ☐ Accuracy   │
│ ☐ F1    ☐ Precision  ☐ Recall    │
│ ← Badge toggles, wrap             │
└────────────────────────────────────┘
```

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| チップ (選択) | `Badge variant="default"` | `cursor-pointer text-xs` | クリックでトグル |
| チップ (非選択) | `Badge variant="outline"` | `cursor-pointer text-xs` | クリックでトグル |
| コンテナ | `<div>` | `flex flex-wrap gap-1.5` | チップを折り返し配置 |

**Calibration トグル:**

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| AccordionTrigger 内トグル | Switch（AccordionTrigger の右端） | `ml-auto` | トグルクリックで `calibration = null ↔ {method: "platt", ...}` |
| OFF 時 | AccordionContent 非表示 | — | Accordion を閉じた状態で固定 |
| ON 時 | AccordionContent 表示 | — | method Select + n_splits NumberInput |

**Model セクション 3グループ構成（H-0030）:**

```
┌──────────────────────────────────────┐
│ name        [lgbm            ▼]     │ ← discriminator
│ ── Smart Params ──                   │ ← Separator + Label
│ auto_num_leaves    [━━ON━]          │
│ num_leaves_ratio   [1.0   ]         │ ← auto=ON時のみ
│ min_data_in_leaf_ratio [0.01]       │
│ min_data_in_bin_ratio  [0.01]       │
│ feature_weights    [OFF]            │ ← Toggle → Multi-row
│ balanced           [Auto ✓]         │
│ ── Model Params ──                   │ ← Separator + Label
│ objective  [binary|cross_entropy]   │ ← Segment buttons
│ metric     ☑auc ☑binary_logloss    │ ← Chip buttons
│ n_estimators [1000 ]                │
│ learning_rate [0.1  ]               │
│ ...                                  │
│ ── Additional Params ──              │ ← Separator + Label
│ [param_select ▼] [value ] [×]       │ ← カタログ選択
│ [＋ Add]                             │
└──────────────────────────────────────┘
```

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| グループ見出し | `<p>` | `text-xs text-muted-foreground font-medium mb-2` | "Smart Params", "Model Params", "Additional Params" |
| セパレータ | `<Separator />` | `border-t my-3` | グループ間の視覚分離 |
| Model Params 行 | Label + NumberInput | 前述のフォームフィールド仕様 | `parameter_hints` から生成。step は `step_map` から |
| Objective | Segment buttons | 前述の SegmentedControl 仕様 | `option_sets.objective[task]` から選択肢 |
| Metric | Chip buttons | 前述のメトリクスチップ仕様 | `option_sets.metric[task]` の `native ∪ feval` から選択肢（`feval` 由来は "Custom (slow)" バッジ） |
| Additional Params 選択 | `Select` | `h-7 w-40 text-xs` | `ui_schema.additional_params` から未使用のパラメータ |
| Additional Params 値 | NumberInput / Input | `h-7 w-24 text-xs text-right` | step は `step_map` から |
| 削除ボタン | `Button variant="ghost" size="icon"` | `h-6 w-6` | lucide `X` (12px) |
| 追加ボタン | `Button variant="ghost" size="sm"` | `text-xs text-muted-foreground` | lucide `Plus` (12px) + "Add" |

**Tune タブ — Settings セクション:**

```
┌──────────────────────────────────────┐
│ n_trials                             │
│ [50] [100] [200] [500] [カスタム▸]   │ ← SegmentedControl
│                          [  150  ]   │ ← カスタム選択時に表示
│                                      │
│ timeout                              │
│ [None] [300] [600] [1800] [カスタム▸]│
└──────────────────────────────────────┘
```

> 注: `direction` は廃止。Optimization Metric 選択時に `metric_direction` マップから自動判定する（H-0031）。

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| SegmentedControl | `<div>` + 複数 `Button` | `flex flex-wrap gap-1` | プリセット値ボタン群 |
| プリセットボタン (選択) | `Button variant="default" size="sm"` | `h-7 text-xs px-3` | |
| プリセットボタン (非選択) | `Button variant="outline" size="sm"` | `h-7 text-xs px-3` | |
| 「カスタム」ボタン | `Button variant="outline" size="sm"` | `h-7 text-xs px-3` | 選択すると NumberInput が出現 |
| カスタム NumberInput | `Input` | `h-8 w-24 text-xs mt-1.5` | `type="number"` |

**Tune タブ — Search Space テーブル:**

```
┌──────────────┬──────────┬──────────────────┐
│ Param        │ Mode     │ Summary          │ ← ヘッダー行
├──────────────┼──────────┼──────────────────┤
│▸learning_rate│ Range  ▼ │ 0.01 ~ 0.3 (log)│ ← サマリー行
│  min  [.01 ] max [.3  ] dist [Log   ▼]    │ ← 展開行
│                                            │
│ n_estimators │ Fixed  ▼ │ 1000             │ ← Fixed は展開不可
│                                            │
│▸boosting_type│ Choice ▼ │ gbdt, dart       │ ← サマリー行
│  ☑ gbdt  ☑ dart  ☐ goss                   │ ← 展開行（チップ群）
└──────────────┴──────────┴──────────────────┘
```

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| テーブル外枠 | `<div>` | `rounded-md border` | |
| ヘッダー行 | `<div>` | `flex items-center border-b bg-muted/50 px-3 py-1.5 text-xs font-medium text-muted-foreground` | 3列: Param / Mode / Summary |
| サマリー行 | `<div>` | `flex items-center px-3 py-2 border-b hover:bg-muted/30 cursor-pointer` | クリックで展開 |
| サマリー行 (Range/Choice) | — | `font-medium text-foreground` | 展開可能を示す `▸` アイコン |
| サマリー行 (Fixed) | — | `text-muted-foreground` | 展開不可。値を直接表示 |
| Mode Select | shadcn `Select` | `h-7 w-24 text-xs` | Fixed / Range / Choice |
| Summary テキスト | `<span>` | `text-xs text-muted-foreground tabular-nums` | Range: `0.01 ~ 0.3 (log)`、Choice: `gbdt, dart` |
| 展開行 | `<div>` | `px-6 py-2 border-b bg-muted/20 space-y-2` | indent + 背景色で視覚的区別 |
| 展開行: Range | NumberInput × 2 + Select | 前述の NumberInput スタイル | min, max, distribution, step |
| 展開行: Choice | Badge 群 | 前述のメトリクスチップと同じスタイル | ON/OFF トグル |
| 展開アイコン | lucide `ChevronRight` / `ChevronDown` | `h-3.5 w-3.5 mr-1.5 transition-transform` | 展開時に回転 |

**Config Import/Export ボタン群:**

```
┌─────────────────────────────────────┐
│ [📥 Import YAML] [📤 Export YAML]  │
│ [📄 Raw Config]                     │
└─────────────────────────────────────┘
```

| 要素 | コンポーネント | Tailwind | アイコン | 備考 |
|------|-------------|----------|---------|------|
| コンテナ | `<div>` | `sticky bottom-0 border-t bg-background p-3 flex flex-wrap gap-2` | — | sticky footer に配置（H-0059） |
| Import YAML | `Button variant="outline" size="sm"` | — | lucide `FileUp` (12px) + `mr-1` | hidden file input をトリガー |
| Export YAML | `Button variant="outline" size="sm"` | — | lucide `Download` (12px) + `mr-1` | `window.open()` でダウンロード |
| Raw Config | `Button variant="outline" size="sm"` | — | lucide `FileText` (12px) + `mr-1` | Dialog をトリガー |

**Raw Config ダイアログ:**

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| Dialog | shadcn `Dialog` | `max-h-[80vh] max-w-2xl overflow-auto` | |
| タイトル | `DialogTitle` | — | "Raw Config (read-only)" |
| YAML テキスト | `<pre>` | `max-h-[60vh] overflow-auto rounded bg-muted p-4 text-xs font-mono` | YAML フォーマット表示 |
| コピーボタン | `Button variant="outline" size="sm"` | `absolute top-2 right-2` | lucide `Copy` (12px)。クリックで `navigator.clipboard.writeText()` → toast "Copied" |

**バリデーションエラー表示:**

| 要素 | コンポーネント | Tailwind | 備考 |
|------|-------------|----------|------|
| エラーコンテナ | `<div>` | `mb-4 rounded-md border border-destructive/50 bg-destructive/10 p-3` | Accordion の上に表示 |
| エラー行 | `<p>` | `text-xs text-destructive` | `{path}: {message}` 形式 |
| インラインエラー | `<p>` | `text-xs text-destructive mt-0.5` | 各フィールドの下にバリデーションエラーを表示（将来対応） |

**レスポンシブ:**

Model Panel は中央パネル（デフォルト幅 35%、min 25%、max 45%）で表示される。
幅が狭い場合（< 300px）は以下を適用:
- フィールド行を縦積みに変更（Label 上、Input 下）
- NumberInput のステッパーボタンを非表示
- SegmentedControl を2行に折り返し

#### 4.2.3 Results Panel（右パネル）

現セッション中の直近の Fit / Tune 結果を表示する。パネルの表示はジョブの状態に応じて6つのモードを持つ（H-0057）。

| モード | 表示条件 | 説明 |
|--------|---------|------|
| 初期状態 | Fit/Tune 未実行 | 操作手順のガイドテキスト |
| Pending | ジョブがキュー待ち | 「Queued」バッジ + 待機メッセージ |
| Running | ジョブ実行中 | プログレスバー + Fold/Trial ログ + Cancel |
| Completed (Fit) | Fit 完了 | Score + Learning Curve + Plots + Accordion |
| Completed (Tune) | Tune 完了 | Optimization History + Best Params + Score + Plots + Accordion |
| Failed | ジョブ失敗 | エラーコード + View Full Log |
| Cancelled | ジョブキャンセル済み | キャンセルメッセージ |

##### 初期状態（未実行）

```
┌────────────────────────────────────┐
│                                    │
│            Results                 │
│                                    │
│   1. Data Panel でデータを設定      │
│   2. Model Panel でモデルを選択     │
│   3. Fit / Tune を実行             │
│                                    │
│   結果がここに表示されます            │
│                                    │
└────────────────────────────────────┘
```

操作手順のガイドテキストを表示。

##### 実行中

```
┌────────────────────────────────────┐
│ Fit #4 ── LightGBM                 │
│                                    │
│ ████████████░░░░░░ Fold 3 / 5      │
│ Elapsed: 00:42                     │
│                                    │
│ Fold 1  AUC=0.889  ✓              │
│ Fold 2  AUC=0.901  ✓              │
│ Fold 3  training...                │
│ Fold 4  ─                          │
│ Fold 5  ─                          │
│                                    │
│ [Cancel]                           │
└────────────────────────────────────┘
```

| 要素 | 説明 |
|------|------|
| ヘッダー | ジョブ種別・番号・モデル名 |
| プログレスバー | 完了 fold / 全 fold。WebSocket で受信し更新 |
| 経過時間 | ジョブ開始からの経過時間 |
| Fold ログ | 完了した fold のメトリクスをリアルタイム追加表示 |
| Cancel | 実行中のジョブを中止 |

Tune 実行中は Fold の代わりに Trial の進捗を表示（`Trial 12 / 100  Best AUC=0.905`）。

##### Fit 完了

タブ分割せず、Score → Learning Curve → 評価プロット → 詳細情報を**1つのスクロールビュー**にまとめる。

```
┌────────────────────────────────────┐
│ Fit #4 ── LightGBM ── ✓ Completed │
│                                    │
│ ── Score ──                        │
│ ┌──────┬───────┬───────┬────────┐ │
│ │      │  IS   │  OOS  │OOS Std │ │ ← CV時
│ ├──────┼───────┼───────┼────────┤ │
│ │ AUC  │ 0.952 │ 0.892 │ 0.012  │ │
│ │ LogL │ 0.198 │ 0.341 │ 0.008  │ │
│ └──────┴───────┴───────┴────────┘ │
│                                    │
│ ── Learning Curve ──               │
│ ┌──────────────────────────────┐   │
│ │       (Plotly chart)         │   │
│ └──────────────────────────────┘   │
│                                    │
│ ── Plots [ROC Curve         ▼] ── │ ← selector
│ ┌──────────────────────────────┐   │
│ │       (Plotly chart)         │   │
│ └──────────────────────────────┘   │
│                                    │
│ ▸ Feature Importance               │ ← Accordion
│   ┌──────────────────────────────┐ │
│   │  (Importance bar chart)      │ │
│   └──────────────────────────────┘ │
│                                    │
│ ▸ Fold Details                     │ ← CV時のみ表示
│   ┌──────┬───────┬───────┬──────┐ │
│   │ Fold │ AUC   │ LogL  │ Size │ │
│   │ 1    │ 0.889 │ 0.343 │ 200  │ │
│   │ 2    │ 0.901 │ 0.331 │ 200  │ │
│   │ ...  │       │       │      │ │
│   └──────┴───────┴───────┴──────┘ │
│                                    │
│ ▸ Parameters                       │ ← Accordion
│   model: LightGBM                  │
│   learning_rate: 0.1               │
│   num_leaves: 31  ...              │
└────────────────────────────────────┘
```

**Score:**

| 列 | 説明 |
|-----|------|
| IS (In Sample) | 学習データでのメトリクス |
| OOS (Out of Sample) | 検証データでのメトリクス（CV 時は OOF 値） |
| OOS Std | OOS の Fold 間標準偏差。**CV 時のみ表示**（CV 無しでは列自体を非表示） |

CV 無し（Holdout 等）の場合:

```
┌──────┬───────┬───────┐
│      │  IS   │  OOS  │
├──────┼───────┼───────┤
│ AUC  │ 0.952 │ 0.878 │
│ LogL │ 0.198 │ 0.361 │
└──────┴───────┴───────┘
```

**Learning Curve:**

常時表示。学習の収束状況を確認する。

**Plots（評価プロット）:**

セレクタ（ドロップダウン）で切替表示。Task に応じて選択肢が変わる。

| プロット | 条件 |
|---------|------|
| OOS 分布 | 全タスク |
| 残差 | regression |
| ROC 曲線 | binary |
| キャリブレーション曲線 | binary + calibration 有効 |
| 確率ヒストグラム | binary |

**Accordion セクション（展開で詳細表示）:**

| セクション | 内容 | 表示条件 |
|-----------|------|---------|
| Fold Details | Fold 別メトリクスとデータサイズのテーブル | CV 時のみ |
| Parameters | 学習に使用したハイパーパラメータ一覧 | params が存在する場合 |

> 注: Feature Importance は Plots セレクタの選択肢として PlotSection 内に統合されている（H-0059）。独立 Accordion ではない。

##### Tune 完了

Fit 完了と同じ評価項目に加え、探索結果（Best Params・収束推移・Trial テーブル）を表示する。Best Params で学習したモデルの評価結果を Fit と同じ形式で確認できる。タブ分割せず**1つのスクロールビュー**にまとめる。

```
┌────────────────────────────────────┐
│ Tune #5 ── LightGBM ── ✓ Completed│
│ Best AUC: 0.905                    │
│                                    │
│ ── Optimization History ──         │
│ ┌──────────────────────────────┐   │
│ │    (convergence plot)        │   │
│ └──────────────────────────────┘   │
│                                    │
│ ── Best Params ──                  │
│ ┌────────────────┬────────────┐   │
│ │ Param          │ Value      │   │
│ ├────────────────┼────────────┤   │
│ │ learning_rate  │ 0.05       │   │
│ │ num_leaves     │ 45         │   │
│ │ n_estimators   │ 1000       │   │
│ │ max_depth      │ 7          │   │
│ └────────────────┴────────────┘   │
│ [Apply to Fit ▸]                   │
│                                    │
│ ── Score ──                        │
│ ┌──────┬───────┬───────┬────────┐ │
│ │      │  IS   │  OOS  │OOS Std │ │
│ ├──────┼───────┼───────┼────────┤ │
│ │ AUC  │ 0.961 │ 0.905 │ 0.010  │ │
│ │ LogL │ 0.172 │ 0.310 │ 0.007  │ │
│ └──────┴───────┴───────┴────────┘ │
│                                    │
│ ── Learning Curve ──               │
│ ┌──────────────────────────────┐   │
│ │       (Plotly chart)         │   │
│ └──────────────────────────────┘   │
│                                    │
│ ── Plots [ROC Curve         ▼] ── │
│ ┌──────────────────────────────┐   │
│ │       (Plotly chart)         │   │
│ └──────────────────────────────┘   │
│                                    │
│ ▸ Trial Results                    │
│   ┌──────┬───────┬──────┬───────┐ │
│   │Trial │ Score │ lr   │ n_lvs │ │
│   │ 1    │ 0.871 │ 0.20 │ 31    │ │
│   │ 2    │ 0.889 │ 0.05 │ 50    │ │
│   │★ 3   │ 0.905 │ 0.05 │ 45    │ │ ← best
│   │ ...  │       │      │       │ │
│   └──────┴───────┴──────┴───────┘ │
│ ▸ Feature Importance               │
│ ▸ Fold Details                     │ ← CV時のみ
│ ▸ Parameters                       │
└────────────────────────────────────┘
```

**Optimization History:** 横軸: Trial 番号、縦軸: スコア。探索の収束推移を確認する Plotly チャート。

**Best Params:**

| 要素 | 説明 |
|------|------|
| パラメータテーブル | 探索で見つかった最適パラメータの一覧 |
| Apply to Fit | Tune 実行時の **全 Config snapshot を復元**（best_params だけでなく全設定）し、Fit タブに切替。Widget 準拠: best_params を model.params に設定した上で、training / evaluation / calibration 等も Tune 時の設定を引き継ぐ |

**Score:** Fit 完了と同じ仕様（IS / OOS / OOS Std）。Best Params で学習したモデルの評価値。

**Learning Curve:** Best Params モデルの学習曲線。Fit 完了と同じ仕様。

**Plots（評価プロット）:** Fit 完了と同じ仕様・同じ選択肢。Best Params モデルの評価プロット。

**Re-tune Dashboard（H-0061 Phase A）:**

`TuningSummary.rounds` が非 null の場合（=`re_tune` 有効で実行された Tune ジョブ）、Optimization History の直下に Re-tune Dashboard を表示する。4 つのパネルで構成し、ユーザーがチューニングの収束状況を直感的に把握できるようにする。

| パネル | コンポーネント | データソース | 表示条件 |
|--------|-------------|-------------|---------|
| Round History | `RoundHistoryTable` | `rounds[*].{n_rounds, best_score_before, best_score_after, expanded_dims}` | `rounds.length >= 1` |
| Search Space Evolution | `SearchSpaceEvolutionPanel` | `rounds[*].space_snapshot` + `boundary_report` | 少なくとも 1 ラウンドが非 null の `space_snapshot` を持つ |
| Boundary Expansion | `BoundaryExpansionPanel` | `boundary_report.dims[*].{best_value, position_pct, edge, expanded, new_low, new_high, clamped_to_bound}` | `boundary_report != null`。`clamped_to_bound=true` の dim には「bounded」バッジ（探索範囲の拡張が LizyML `parameter_bounds` の上限で頭打ちになったことを示す — P-0104 Wave 3.1b） |
| Convergence Signal | `ConvergenceSignalPanel` | 最終ラウンドの `expanded_dims` + `rounds[*].best_score_after` 推移 | `rounds.length >= 1` |

**Convergence の判定ロジック（Studio 側の責務）:**

| 条件 | 表示 |
|------|------|
| 最終ラウンドの `expanded_dims` が空 かつ `rounds.length >= 2` かつ 最終ラウンドの改善量 < `boundary_threshold` | "Converged — proceed to Fit" バナー（緑） |
| 最終ラウンドの `expanded_dims` が非空 | "Active exploration — re-tune may help" バナー（青） |
| それ以外（まだ安定化中） | "Stabilising — consider one more round" ソフトバナー |

**Apply to Fit の動線**: Convergence Signal パネルから直接 `onApplyToFit` コールバックで Tune 時の全 Config を Fit タブに復元できる（既存 Apply to Fit と同じ挙動）。

**Accordion セクション:**

| セクション | 内容 | 表示条件 |
|-----------|------|---------|
| Trial Results | 全 Trial のスコアとパラメータ。Best 行はハイライト表示。スコア降順ソート | 常時 |
| Fold Details | Fold 別メトリクスとデータサイズのテーブル | CV 時のみ |
| Parameters | Best Params の全パラメータ一覧 | params が存在する場合 |

> 注: Feature Importance は Fit 完了と同様に PlotSection 内に統合（H-0059）。

##### エラー

```
┌────────────────────────────────────┐
│ Fit #4 ── LightGBM ── ✗ Failed    │
│                                    │
│ ┌──────────────────────────────┐   │
│ │ BACKEND_ERROR                │   │
│ │ Feature 'age' has            │   │
│ │ unsupported dtype            │   │
│ └──────────────────────────────┘   │
│                                    │
│ [View Full Log]                    │
└────────────────────────────────────┘
```

| 要素 | 説明 |
|------|------|
| エラーコード | `BACKEND_ERROR` 等（§6.1 参照） |
| エラーメッセージ | 要約表示 |
| View Full Log | 完全なエラーログをモーダルで表示 |

##### ヘッダー共通仕様

全状態で Results Panel 上部にヘッダーを表示する。

| 要素 | 説明 |
|------|------|
| ジョブ種別・番号 | `Fit #4` / `Tune #5` |
| モデル名 | `LightGBM` 等 |
| ステータス | `Running` / `✓ Completed` / `✗ Failed` |
| プライマリメトリクス | 完了時のみ。OOF スコア（Fit）/ Best Score（Tune） |
| Export Code ボタン | 完了時のみ。`[Export Code]`。LizyML 非依存のコードを ZIP ダウンロード（H-0027）。`GET /api/jobs/{job_id}/export-code` を `window.open` で呼び出す |

##### Workspace の状態ルール

- Results Panel は現セッション中の直近の Fit / Tune 結果のみ表示する
- ブラウザを閉じて再アクセスした場合、Results Panel は空（初期状態に戻る）
- 過去の Job 結果は Workspace には表示しない（Jobs 画面で閲覧する）

##### Re-tune / Resume / Lineage（H-0062 Phase B、H-0067）

Results Panel の完了/失敗 Tune Job 表示には、以下のアクションが常設される:

| 状態 | UI | 説明 |
|------|----|------|
| Completed (tune) | `Re-tune (+N trials)` ボタン | 同じ job を parent として新 child job を起動。Optuna study を継続 |
| Failed (tune) | `Resume (X trials remaining)` ボタン | 最後の checkpoint から study を復元 |
| 子孫/祖先が存在 | `Lineage` セクション（JobLineageTree） | ツリーノードクリックで Workspace の表示対象 job を切り替え |

実体は `frontend/src/components/retune/` の共有コンポーネント（`RetuneActionButton`, `ResumeActionButton`, `JobLineageTree`）。同じコンポーネントを Jobs 画面（§4.3.2 / §4.3.3）からも import しているため、両画面の挙動は厳密に一致する。

**Workspace と Jobs の使い分け:**

| 画面 | 典型的ワークフロー |
|------|------------------|
| Workspace Results Panel | 「いま回した Tune の結果を見て、追加 N trials 回す」セッション内の継続作業 |
| Jobs 画面 | 「過去の Tune 履歴を辿って、ある地点から系譜を再起動する」アーカイブからの再開作業 |

どちらから起動しても同じ API（`POST /api/jobs/{id}/retune` / `POST /api/jobs/{id}/resume`）を呼び、child job は常に `parent_job_id` 付きで persisted される。

#### 4.2.4 Fit 実行フロー

全 fit/tune はJobとして登録される（§3.4.2）。

```
[Fit] クリック
  ↓
Job作成（status: running）→ ディスク保存
  ↓
バックグラウンドで adapter.fit() 実行
  ↓
  ├── 完了 → Job更新（status: completed）→ Results Panel に結果表示
  └── 失敗 → Job更新（status: failed）→ Results Panel にエラー表示
```

- Fit 実行中も Data Panel / Model Panel は操作可能（パラメータ調整の準備ができる）
- 実行中に別の Fit をクリックした場合は新しいJobとして登録（前のJobは継続）

### 4.3 Jobs (`/jobs`)

**目的:** 全ジョブのライフサイクル管理と結果閲覧。Workspace の Results Panel がセッション内の直近結果のみ表示するのに対し、Jobs 画面はすべての過去結果を永続的に閲覧・管理できる。

**左右2パネルレイアウト:**

```
┌────────────────────┬─────────────────────────────────────┐
│ Jobs               │ Fit #5 ── LightGBM ── ✓ Completed   │
│ (All)(Done)(Run)(F)│                                      │
│ [Type ▼]           │ ── Score ──                          │
│ ────────────────── │ ┌──────┬───────┬───────┬────────┐  │
│ ✓ #5 fit LGB 0.905│ │      │  IS   │  OOS  │OOS Std │  │
│ ● #4 tun LGB  ... │ │ AUC  │ 0.961 │ 0.905 │ 0.010  │  │
│ ✓ #3 fit LGB 0.871│ │ LogL │ 0.172 │ 0.310 │ 0.007  │  │
│ ✓ #2 fit LGB 0.42 │ └──────┴───────┴───────┴────────┘  │
│ ✗ #1 fit LGB  —   │                                      │
│                    │ ── Learning Curve ──                 │
│                    │ ┌─────────────────────────────────┐ │
│                    │ │        (Plotly chart)            │ │
│                    │ └─────────────────────────────────┘ │
│                    │                                      │
│                    │ ── Plots [ROC Curve         ▼] ──   │
│                    │ ┌─────────────────────────────────┐ │
│                    │ │        (Plotly chart)            │ │
│                    │ └─────────────────────────────────┘ │
│                    │                                      │
│                    │ ▸ Feature Importance                 │
│                    │ ▸ Fold Details           ← CV時のみ │
│                    │ ▸ Parameters                         │
│                    │ ▸ Config                 ← Jobs固有 │
│                    │ ▸ Execution Log          ← Jobs固有 │
│                    │                                      │
│                    │ [Inference▸][Export▸][Re-fit▸][Delete]│
└────────────────────┴─────────────────────────────────────┘
```

- **左パネル（固定幅 360px）:** ジョブ一覧。フィルタ + カード形式のリスト。独立スクロール
- **右パネル（残り幅）:** ジョブ詳細。フルハイトの独立スクロール。Workspace Results Panel と同じ表示パターン

#### 4.3.1 ジョブ一覧（左パネル）

##### ヘッダー・フィルタ

```
┌────────────────────┐
│  Jobs              │
│ (All)(Done)(Run)(F)│
│ [Type ▼]           │
└────────────────────┘
```

| 要素 | コンポーネント | 説明 |
|------|--------------|------|
| ステータスフィルタ | SegmentedControl（横1行） | `All` / `Done` / `Run` / `Fail`。デフォルト: `All` |
| タイプフィルタ | Select | `All Types` / `Fit` / `Tune`。デフォルト: `All Types` |

##### ジョブリスト

リスト形式で縦に並ぶ。新しい順（降順）。選択行はハイライト表示。1行1ジョブのコンパクトリスト。

```
┌────────────────────┐
│ ✓ #5 fit LGB 0.905│
│ ● #4 tun LGB  ... │
│ ✓ #3 fit LGB 0.871│
│ ✓ #2 fit LGB 0.42 │
│ ✗ #1 fit LGB  —   │
└────────────────────┘
```

各行: `[Status] [ID] [Type] [Model] [Score]`

**行内の要素:**

| 要素 | 説明 |
|------|------|
| ステータスアイコン | `✓`（green）/ `●`（blue + pulse）/ `✗`（red） |
| ID | `#5` 等。ジョブ連番 |
| Type | `fit`（blue）/ `tun`（violet）。短縮テキスト + 色で区別 |
| モデル名 | 短縮表示（`LGB` / `XGB` / `RF` 等）。ホバーでフルネーム |
| スコア | プライマリメトリクスの OOS 値。Running は `...`、Failed は `—` |
| 時間 | 行には非表示。ホバーで `3m ago (2026-03-09 14:32)` をツールチップ表示 |

**カードの操作:**

| 操作 | 動作 |
|------|------|
| クリック | 右パネルに詳細表示 |
| Running カード | ステータスアイコンが pulse アニメーション |

**空状態:** ジョブが 0 件の場合、カード領域に「No jobs yet. Run Fit or Tune from the Workspace.」と表示。

#### 4.3.2 ジョブ詳細（右パネル）

ジョブ詳細は**1つのスクロールビュー**で表示する（タブ分割しない）。Workspace Results Panel と同じ表示パターンを使用し、Jobs 固有のセクション（Config・Execution Log）を Accordion に追加する。

##### ヘッダー

Workspace Results Panel のヘッダーと同一フォーマット。

| 要素 | 説明 |
|------|------|
| ジョブ種別・番号 | `Fit #5` / `Tune #4` |
| モデル名 | `LightGBM` 等 |
| ステータス | `Running` / `✓ Completed` / `✗ Failed` |
| プライマリメトリクス | 完了時のみ。OOS スコア（Fit）/ Best Score（Tune） |

##### Fit 完了ジョブ

Workspace の Fit 完了表示（§4.2.3）と同一レイアウト:

Score → Learning Curve → Plots（セレクタ、Feature Importance 含む） → Accordion（Fold Details / Parameters）

上記に加え、Jobs 固有の Accordion セクション:

| セクション | 内容 |
|-----------|------|
| Config | ジョブ実行時の Config 全体をツリー表示（読み取り専用） |
| Execution Log | 実行ログのテキスト表示。タイムスタンプ付き（completed 時のみ Accordion 表示） |

> 注: failed / cancelled 時の Execution Log は Accordion ではなく「View Full Log」ダイアログで表示する（H-0060）。

##### Tune 完了ジョブ

Workspace の Tune 完了表示（§4.2.3）と同一レイアウト:

Optimization History → Best Params → Score → Learning Curve → Plots（セレクタ、Feature Importance 含む） → Accordion（Trial Results / Fold Details / Parameters）

上記に加え、Jobs 固有の Accordion セクション（Config / Execution Log）を末尾に追加。Execution Log の表示方式は Fit 完了ジョブと同じ（H-0060）。

**注:** Jobs 画面での Best Params セクションには `Apply to Fit` ボタンを表示しない。代わりにアクションバーの `Re-fit` を使用する。

##### Re-tune / Resume アクション（H-0062 Phase B）

完了した Tune Job と失敗した Tune Job には、既存の Action Bar ボタン群に加えて以下のアクションが表示される:

| 状態 | ボタン | 説明 | 無効化条件 |
|------|--------|------|-----------|
| Completed (tune) | `Re-tune (+N trials)` | Optuna study を継続して追加 N trials を実行。child job として記録 | model.pkl が存在しないとき |
| Failed (tune) | `Resume (X trials remaining)` | 最後の checkpoint から study を復元し残り trials を実行 | 同上 |

いずれのボタンもクリックするとダイアログが開き、n_trials を入力する（デフォルトは元 tune の n_trials / 残り trials）。送信すると `POST /api/jobs/{id}/retune` または `POST /api/jobs/{id}/resume` が呼ばれ、新しい child job が作成される。child job は `parent_job_id` で parent を参照する。

**多世代 resume（H-0062 Decision 2026-04-14 で許可）**: `parent_job_id` を既に持つ child に対する Re-tune / Resume は **許可される**。A → B → C → ... と自由に鎖を伸ばして良い。各 child は自分自身の `model.pkl` を持ち、Optuna study をその時点の状態から継続するため技術的制約はない。UX 上、ユーザーが「最新の結果からさらに tune を続ける」という自然な期待に合わせるための変更。Lineage tree の最大深度 20 は維持（cascade delete 再帰ガードのため）。

##### Lineage Tree 表示（H-0062 Phase B）

`GET /api/jobs/{id}/lineage` は parent ↔ children の関係を表すツリー構造を返す。Jobs 画面では shadcn Collapsible を使った簡易ツリービュー (`JobLineageTree`) で表示する。各ノードは job_id / status バッジ / type ラベルを持ち、クリックで対象 job を選択できる。ツリーの最大深度は 20（cascade delete の再帰ガードと一致）。

##### Cascade Delete (H-0062 Phase B)

`DELETE /api/jobs/{id}` は cascade クエリパラメータで動作を切り替える:

| cascade | 動作 |
|---------|------|
| `false`（デフォルト） | 指定 job のみ削除。children は orphan として残る。ただし active な children（pending/running）がある場合は `PARENT_HAS_ACTIVE_CHILDREN` (409) で拒否 |
| `true` | 指定 job と全 descendant を再帰的に削除。active children は先に cancel を要求してから削除 |

レスポンスには削除された全 job_id のリストが含まれる。UI はこのリストを元にローカル状態を更新する。

##### Running ジョブ

**Tune Running:**

```
┌─────────────────────────────────────────┐
│ Tune #4 ── LightGBM ── ● Running       │
│                                         │
│ ── Progress ──                          │
│ Trial 12 / 50                           │
│ ████████████░░░░░░░░░░░░  24%           │
│ Elapsed: 2m 34s                         │
│ Best so far: AUC 0.891 (Trial #8)       │
│                                         │
│ ▸ Config                                │
│                                         │
│ [Cancel]                                │
└─────────────────────────────────────────┘
```

**Fit Running:**

```
┌─────────────────────────────────────────┐
│ Fit #5 ── LightGBM ── ● Running        │
│                                         │
│ ── Progress ──                          │
│ ████████░░░░░░░░░░░░░░░░  Fitting...    │
│ Elapsed: 0m 45s                         │
│                                         │
│ ▸ Config                                │
│                                         │
│ [Cancel]                                │
└─────────────────────────────────────────┘
```

| 要素 | 説明 |
|------|------|
| Progress | Fit: プログレスバー（取得可能な場合）。Tune: Trial 進捗 `n / total` |
| Elapsed | 経過時間（リアルタイム更新） |
| Best so far | Tune のみ。現時点のベストスコアと Trial 番号 |
| Config | Accordion。実行中の Config を確認可能 |
| Cancel | ジョブのキャンセル。確認ダイアログあり |

##### Failed ジョブ

```
┌─────────────────────────────────────────┐
│ Fit #1 ── LightGBM ── ✗ Failed         │
│                                         │
│ ── Error ──                             │
│ BACKEND_ERROR                           │
│ ValueError: Target column 'y' contains  │
│ NaN values                              │
│ [View Full Log]                         │
│                                         │
│ ▸ Config                                │
│                                         │
│ [Re-fit ▸]  [Delete]                    │
└─────────────────────────────────────────┘
```

| 要素 | 説明 |
|------|------|
| Error | エラーコード + メッセージの要約表示 |
| View Full Log | 完全なエラーログをモーダルで表示 |
| Config | Accordion。失敗したジョブの Config を確認可能 |

##### 未選択状態

左パネルでジョブが未選択の場合、右パネルにプレースホルダーを表示:

```
┌─────────────────────────────────────────┐
│                                         │
│        Select a job to view details     │
│                                         │
└─────────────────────────────────────────┘
```

ページ初回アクセス時は最新のジョブを自動選択する。

#### 4.3.3 ジョブアクション

詳細パネル下部のアクションバーに配置。ジョブの状態により表示するアクションが変わる。

| アクション | 説明 | 表示条件 |
|-----------|------|---------|
| **Inference ▸** | Inference 画面に遷移。このジョブのモデルを自動選択 | Completed（Fit / Tune） |
| **Export ▸** | Export ダイアログを開く | Completed（Fit / Tune） |
| **Re-fit ▸** | Config を Workspace の Model Panel にロードし、Workspace に遷移 | Completed / Failed |
| **Pause** | 実行中 Tune を次の trial 完了時に paused に遷移（ダイアログなし、`PauseCircle` アイコン）(P-0099 v3-20f) | Running（Tune のみ） |
| **Resume** | paused Tune を同じ Optuna study から再開（in-place。ダイアログなし、`PlayCircle` アイコン）。failed→child job を作る既存 **Resume (X trials remaining)**（§4.3.3「Re-tune / Resume アクション」、lineage）とは責務が別 (P-0099 v3-20f) | Paused（Tune のみ） |
| **Delete** | ジョブの削除。確認ダイアログあり | 全状態（Running 以外） |
| **Cancel** | 実行中 / paused ジョブのキャンセル。確認ダイアログあり（paused 用に本文を切り替え）(P-0099 v3-20c) | Running / Paused |

P-0119: 受付が launcher の入口で `running` を書くため、準備中（worker が最初の callback に達する前）の job も Running として表示される。準備中にも Pause（最初の callback で止まる）と Cancel が出て、Delete は出ない（API も 400 `JOB_RUNNING` で拒否）。`pending` は request の中の短い間だけになる。UI の変更は無い。

**Re-fit の動作:**
1. 選択ジョブの Config（data / features / split / model / training / evaluation）を Workspace の各パネルに反映
2. Workspace 画面（`/`）に遷移
3. ユーザーは必要に応じてパラメータを調整し、Fit / Tune を実行

**Delete 確認ダイアログ:**

```
┌────────────────────────────────────────┐
│  Delete Job #5?                        │
│                                        │
│  This action cannot be undone.         │
│  The trained model file will also be   │
│  deleted.                              │
│                                        │
│              [Cancel]  [Delete]         │
└────────────────────────────────────────┘
```

#### 4.3.4 Export（ダイアログ）

Jobs 詳細画面のアクションとして実行する。独立画面は設けない。

```
┌────────────────────────────────────────┐
│  Export Job #5                         │
│                                        │
│  Format                                │
│  ( Model ) ( Report )                  │
│                                        │
│  ── Model ──                           │
│  Includes: pkl + metadata JSON         │
│                                        │
│  Output Path                           │
│  [./exports/job_5_model      ] [📁]    │
│                                        │
│              [Cancel]  [Export]         │
└────────────────────────────────────────┘
```

| 要素 | コンポーネント | 説明 |
|------|--------------|------|
| Format | SegmentedControl | `Model` / `Report`。選択に応じて説明が切替 |
| Model 説明 | Text | `pkl + metadata JSON` — 学習済みモデルとメタデータ |
| Report 説明 | Text | `HTML` — メトリクス・プロットを含む評価レポート |
| Output Path | TextInput + ファイルピッカー | 出力先パス。デフォルト: `./exports/job_{id}_{format}` |
| Export ボタン | Button | 実行 → 成功時にトースト通知 |

### 4.4 Inference (`/inference`)

**目的:** 学習済みモデル（完了した Job）に新データを適用し予測を行う。予測データに正解ラベルが含まれる場合は精度評価、含まれない場合は過去推論との比較と結果ダウンロードが主な用途。

**左右2パネルレイアウト:**

```
┌────────────────────┬─────────────────────────────────────┐
│ Inference          │ Inf #3 ── Job #5 LightGBM           │
│                    │ 500 rows ── Ground Truth: 'y'        │
│ ── Model ──        │                                      │
│ [Job #5        ▼]  │ ── Score ──                          │
│ fit LightGBM       │ ┌──────┬───────┬───────┬───────┐   │
│ AUC 0.905          │ │      │  IS   │  OOS  │  Inf  │   │
│                    │ │ AUC  │ 0.961 │ 0.905 │ 0.879 │   │
│ ── Data ──         │ │ LogL │ 0.172 │ 0.310 │ 0.351 │   │
│ (Path)(Upload)     │ └──────┴───────┴───────┴───────┘   │
│ [/data/new.csv  ]  │                                      │
│                    │ ── Plots [ROC Curve         ▼] ──   │
│ ── Evaluation ──   │ ┌─────────────────────────────────┐ │
│ ✓ Target 'y'       │ │        (Plotly chart)            │ │
│   detected         │ └─────────────────────────────────┘ │
│ [☑ Evaluate]       │                                      │
│                    │ ▸ Prediction Distribution            │
│ ── Options ──      │ ▸ Predictions              [DL CSV]  │
│ [☐ SHAP values]    │ ▸ SHAP Summary                       │
│                    │ ▸ Warnings                           │
│ [Run Inference]    │                                      │
│ ────────────────── │                                      │
│ ── History ──      │                                      │
│ #3 500rows GT  now │                                      │
│ #2 500rows    2h   │                                      │
│ #1 1000rows   1d   │                                      │
└────────────────────┴─────────────────────────────────────┘
```

- **左パネル（固定幅 360px）:** セットアップフォーム + 推論履歴リスト。独立スクロール
- **右パネル（残り幅）:** 推論結果。フルハイトの独立スクロール。正解有無で表示が切り替わる

#### 4.4.1 Setup Panel（左パネル）

##### モデル選択

```
┌────────────────────┐
│ ── Model ──        │
│ [Job #5        ▼]  │
│ fit LightGBM       │
│ AUC 0.905          │
└────────────────────┘
```

| 要素 | コンポーネント | 説明 |
|------|--------------|------|
| Job Select | Select | 完了済み Job（Fit / Tune）のドロップダウン。`#5 fit LightGBM` 形式 |
| Job 情報 | Text | 選択 Job の種別・モデル名・プライマリスコアを表示 |

Jobs 画面から `Inference ▸` で遷移した場合、該当 Job が自動選択される。

##### データソース

Workspace と同じ2way（ローカルパス / アップロード）。

| 要素 | コンポーネント | 説明 |
|------|--------------|------|
| 入力方式 | SegmentedControl | `Path` / `Upload` |
| パス入力 | TextInput | ローカルファイルパス |
| アップロード | Dropzone | CSV / Parquet のドラッグ&ドロップ |

##### 正解ラベル検出・評価設定

データ読み込み時に、学習時の Target カラムと同名のカラムが予測データに存在するかを自動検出する。

```
── 正解ラベルあり ──          ── 正解ラベルなし ──
┌────────────────────┐       ┌────────────────────┐
│ ── Evaluation ──   │       │ ── Evaluation ──   │
│ ✓ Target 'y'       │       │ Target 'y' not     │
│   detected         │       │   found in data    │
│ [☑ Evaluate]       │       │ Prediction only    │
└────────────────────┘       └────────────────────┘
```

| 状態 | 表示 | 動作 |
|------|------|------|
| Target カラムあり | `✓ Target '{col}' detected` + Evaluate チェックボックス（デフォルト ON） | 評価モードで実行 |
| Target カラムなし | `Target '{col}' not found in data` / `Prediction only` | 予測のみモードで実行 |

Evaluate チェックボックスを OFF にすると、正解ラベルが存在しても予測のみモードで実行できる。

##### オプション

| 要素 | コンポーネント | 説明 |
|------|--------------|------|
| SHAP values | Checkbox | SHAP による予測説明を計算。デフォルト OFF |

##### Run ボタン

| 条件 | 状態 |
|------|------|
| Model 未選択 or Data 未指定 | disabled |
| 両方セット済み | enabled。ラベル: `Run Inference` |

##### 推論履歴（History）

セットアップフォームの下に配置。過去の推論実行を1行1件のコンパクトリストで表示。

```
┌────────────────────┐
│ ── History ──      │
│ #3 500rows GT  now │ ← selected
│ #2 500rows    2h   │
│ #1 1000rows   1d   │
└────────────────────┘
```

| 要素 | 説明 |
|------|------|
| ID | 推論連番 `#3` 等 |
| 行数 | 予測データの行数 |
| GT | Ground Truth あり時に表示。正解ラベル付き推論のマーカー |
| 時間 | 相対時間。ホバーで絶対時刻 |
| クリック | 右パネルにその推論結果を表示 |

**空状態:** 履歴 0 件の場合は History セクション自体を非表示。

#### 4.4.2 Results Panel（右パネル）── 正解ラベルあり

正解ラベル付きデータで推論した場合の結果表示。学習時の OOS 評価と同等の精度評価をインフェレンスデータに対して行い、モデルの汎化性能を確認する。

```
┌─────────────────────────────────────┐
│ Inf #3 ── Job #5 LightGBM           │
│ 500 rows ── Ground Truth: 'y'        │
│                                      │
│ ── Score ──                          │
│ ┌──────┬───────┬───────┬───────┐   │
│ │      │  IS   │  OOS  │  Inf  │   │
│ ├──────┼───────┼───────┼───────┤   │
│ │ AUC  │ 0.961 │ 0.905 │ 0.879 │   │
│ │ LogL │ 0.172 │ 0.310 │ 0.351 │   │
│ └──────┴───────┴───────┴───────┘   │
│                                      │
│ ── Plots [ROC Curve         ▼] ──   │
│ ┌─────────────────────────────────┐ │
│ │        (Plotly chart)            │ │
│ └─────────────────────────────────┘ │
│                                      │
│ ▸ Prediction Distribution            │
│ ▸ Predictions              [DL CSV]  │
│ ▸ SHAP Summary                       │
│ ▸ Warnings                           │
└─────────────────────────────────────┘
```

##### ヘッダー

| 要素 | 説明 |
|------|------|
| 推論 ID | `Inf #3` |
| Job 情報 | `Job #5 LightGBM` |
| 行数 | `500 rows` |
| モード | `Ground Truth: '{col}'` — 正解カラム名を表示 |

##### Score

学習時のスコアと推論データでのスコアを3列で並べ、モデル性能の推移を確認する。

| 列 | 説明 |
|----|------|
| IS | 学習時の In Sample スコア（Job の評価結果から取得） |
| OOS | 学習時の Out of Sample スコア（Job の評価結果から取得） |
| Inf | 推論データの正解ラベルに対するスコア |

IS → OOS → Inf の順に並べることで、学習→検証→本番の性能推移を左から右に追える。Inf の値が OOS から大きく劣化している場合、警告色（orange）で表示する。

##### Plots（評価プロット）

Workspace の Fit 完了と同じセレクタパターン。推論データに対する評価プロット。

| プロット | 条件 |
|---------|------|
| 予測分布 | 全タスク |
| 残差 | regression |
| ROC 曲線 | binary |
| キャリブレーション曲線 | binary + calibration 有効 |
| 確率ヒストグラム | binary |
| 混同行列 | binary / multiclass |

##### Accordion セクション

| セクション | 内容 | 表示条件 |
|-----------|------|---------|
| Prediction Distribution | 予測値/確率の分布ヒストグラム（Plotly） | 常時 |
| Predictions | 予測結果テーブル（idx / actual / pred / proba）。ページネーション（50行/ページ）。ヘッダー右に `[Download CSV]` ボタン | 常時 |
| SHAP Summary | SHAP 値のサマリープロット（beeswarm / bar） | SHAP 有効時 |
| Warnings | カラム型不一致、欠損値等の警告一覧 | 警告がある場合のみ |

#### 4.4.3 Results Panel（右パネル）── 正解ラベルなし

正解ラベルがないデータで推論した場合の結果表示。予測結果の確認・ダウンロードと、過去推論との分布比較が主な用途。

```
┌─────────────────────────────────────┐
│ Inf #2 ── Job #5 LightGBM           │
│ 500 rows ── Prediction Only          │
│                                      │
│ ── Predictions ──                    │
│ ┌─────┬──────┬───────┐             │
│ │ idx │ pred │ proba │             │
│ ├─────┼──────┼───────┤             │
│ │ 0   │  1   │ 0.87  │             │
│ │ 1   │  0   │ 0.23  │             │
│ │ 2   │  1   │ 0.91  │             │
│ │ ... │      │       │             │
│ └─────┴──────┴───────┘             │
│ Showing 50 of 500    [1][2]...[10]  │
│ [Download CSV]                       │
│                                      │
│ ── Prediction Distribution ──        │
│ ┌─────────────────────────────────┐ │
│ │      (histogram / Plotly)        │ │
│ └─────────────────────────────────┘ │
│                                      │
│ ── Comparison [Inf #1      ▼] ──    │
│ ┌─────────────────────────────────┐ │
│ │  (overlaid distribution plot)    │ │
│ │  ── current (blue)               │ │
│ │  ── Inf #1  (gray)               │ │
│ └─────────────────────────────────┘ │
│ ┌──────────┬─────────┬──────────┐  │
│ │          │ Current │  Inf #1  │  │
│ ├──────────┼─────────┼──────────┤  │
│ │ Mean     │  0.612  │  0.598   │  │
│ │ Std      │  0.245  │  0.251   │  │
│ │ Positive%│  61.2%  │  59.8%   │  │
│ └──────────┴─────────┴──────────┘  │
│                                      │
│ ▸ SHAP Summary                       │
│ ▸ Warnings                           │
└─────────────────────────────────────┘
```

##### ヘッダー

| 要素 | 説明 |
|------|------|
| 推論 ID | `Inf #2` |
| Job 情報 | `Job #5 LightGBM` |
| 行数 | `500 rows` |
| モード | `Prediction Only` |

##### Predictions テーブル

| 列 | 説明 | 表示条件 |
|----|------|---------|
| idx | 行インデックス | 常時 |
| pred | 予測値 | 常時 |
| proba | 予測確率 | binary / multiclass |

ページネーション表示（50行/ページ）。`actual` 列なし。

##### Prediction Distribution

現在の推論結果の予測値/確率の分布をヒストグラムで常時表示する。

- **binary:** 予測確率の分布
- **multiclass:** クラス別予測件数の棒グラフ
- **regression:** 予測値のヒストグラム

##### Comparison（過去推論との比較）

過去の推論結果を選択し、予測分布を重ね合わせて比較する。

| 要素 | コンポーネント | 説明 |
|------|--------------|------|
| 比較対象セレクタ | Select | 同一 Job の過去推論一覧（`Inf #1 — 1000rows — 1d ago` 形式） |
| 分布重ね合わせ | Plotly chart | 現在（blue）と比較対象（gray）のヒストグラムをオーバーレイ |
| サマリー統計比較 | Table | Mean / Std / Positive% 等を横並びで比較 |

**サマリー統計の項目:**

| 項目 | binary | multiclass | regression |
|------|--------|-----------|------------|
| Mean | 予測確率の平均 | — | 予測値の平均 |
| Std | 予測確率の標準偏差 | — | 予測値の標準偏差 |
| Positive% | 陽性予測の割合 | — | — |
| Class 分布 | — | クラス別予測割合 | — |
| Median | — | — | 予測値の中央値 |
| Min / Max | — | — | 予測値の範囲 |

比較対象が未選択の場合、Comparison セクションはセレクタのみ表示し、プロットとテーブルは非表示。

過去推論が 0 件（初回推論）の場合、Comparison セクション自体を非表示。

##### Accordion セクション

| セクション | 内容 | 表示条件 |
|-----------|------|---------|
| SHAP Summary | SHAP 値のサマリープロット（beeswarm / bar） | SHAP 有効時 |
| Warnings | カラム型不一致、欠損値等の警告一覧 | 警告がある場合のみ |

#### 4.4.4 Download CSV

正解あり・なし共通のアクション。Predictions テーブルの下に配置。

| 要素 | 説明 |
|------|------|
| ボタン | `Download CSV` |
| 内容 | Predictions テーブルの全行（ページネーション対象外の全データ） |
| ファイル名 | `inference_{inf_id}_{job_id}.csv`（自動命名） |
| 含むカラム | idx, actual（正解あり時）, pred, proba（該当時）, SHAP値（有効時は別ファイル） |

---

## 5. API 仕様

### 5.1 共通ルール

- ベースパス: `/api`
- Content-Type: `application/json`（ファイルアップロード除く）
- エラーレスポンス形式:

```json
{
  "error": {
    "code": "JOB_NOT_FOUND",
    "message": "Job not found: job_042",
    "details": {}
  }
}
```

### 5.2 Workspace API

Workspace の揮発状態を管理する。

| メソッド | パス | 説明 |
|---------|------|------|
| GET | `/api/workspace/status` | Workspace の現在状態（data, config, result の有無）+ `files_root: str` で `/api/files` がアクセス可能なルートディレクトリも返す（P-0088 / Issue #256） |
| POST | `/api/workspace/reset` | Workspace 状態をリセット |

#### Config

| メソッド | パス | 説明 |
|---------|------|------|
| GET | `/api/workspace/config/schema` | Config の JSON Schema を返す |
| GET | `/api/workspace/config/defaults` | 完全なデフォルト Config を返す（query: `task`, `target`）(H-0025) |
| GET | `/api/workspace/config` | 現在の Config を返す（legacy compat — `tuning` block は `ws.tuning_overrides` から sparse 投影し、保存済みの dict の `tuning.re_tune` を横に置く。P-0122） |
| PUT | `/api/workspace/config` | Config を更新（バリデーション付き）。保存できたら 200 `{config, validation_errors}`（`validation_errors` は warning / info だけ）、blocking なエラーがあれば保存せず 422 Problem Details（P-0110、§6.1.1）。body 内の `tuning` block は `absorb_legacy_tuning` 経由で `ws.tuning_overrides` に吸収される (P-0109 PR-4b 互換 shim)。`tuning` key の無い body は overrides と保存済みの `re_tune` を保ち、`tuning` key の有る body は両方を置き換える（`re_tune` は dict のときだけ残る。P-0122）。200 の `config` は body ではなく保存の view で、次の `GET /api/workspace/config` と等しい（P-0124 INV-W1）。`validation_errors` は送られた body の検証結果 |
| PATCH | `/api/workspace/config` | Config を部分更新（指定キーのみマージ）（H-0037）。200 の `config` は保存の view で、次の `GET /api/workspace/config` と等しい（P-0124） |
| POST | `/api/workspace/config/validate` | Config dict をバリデーションのみ行う |
| POST | `/api/workspace/config/upload` | YAML/JSON ファイルから読み込み。200 と 422 は `PUT /api/workspace/config` と同じ（200 = 保存済み、blocking なエラーは 422 Problem Details。P-0110）。ファイルが読めない・parse できないときは 400。running-lock の検査は無いので 409 は返さない。200 の `config` は読んだ file ではなく保存の view で、次の `GET /api/workspace/config` と等しい（P-0124）。`validation_errors` は読んだ file の検証結果 |
| GET | `/api/workspace/config/download` | 現在の Config を YAML でダウンロード |
| GET | `/api/workspace/config/tuning-snapshot` | Tune タブ用の effective + defaults 同梱応答 `{tuning_effective, tuning_defaults}`（P-0109 PR-4a / SSOT 読み path） |
| PUT | `/api/workspace/config/tuning-overrides` | sparse `TuningOverrides` を `ws.tuning_overrides` に outright replace。新 effective を echo（P-0109 PR-4a / SSOT 書き path） |

#### Data

| メソッド | パス | 説明 |
|---------|------|------|
| POST | `/api/workspace/data/upload` | CSV/Parquet をアップロード（multipart/form-data） |
| POST | `/api/workspace/data/path` | ローカルパスを指定してデータ読み込み |
| GET | `/api/workspace/data/preview` | 先頭 N 行を返す（query: `rows=50`） |
| GET | `/api/workspace/data/columns` | カラム情報一覧（Target 指定時は自動判定結果を含む。query: `target`） |
| GET | `/api/workspace/data/column-stats/{col}` | 個別カラムの統計・分布情報（H-0046） |
| GET | `/api/workspace/data/split-preview` | CV 分割プレビュー（query: Config の split 設定）（H-0044） |
| GET | `/api/workspace/data/describe` | 数値カラムの基本統計 |

**GET /api/workspace/data/columns レスポンス:**

```json
{
  "target": "y",
  "suggested_task": "binary",
  "columns": [
    {
      "name": "age",
      "dtype": "int64",
      "unique_count": 50,
      "suggested_type": "numeric",
      "suggested_excluded": false,
      "exclude_reason": null
    }
  ]
}
```

| フィールド | 型 | 説明 |
|-----------|-----|------|
| `target` | `str \| null` | 指定された Target カラム名。未指定時は `null` |
| `suggested_task` | `"binary" \| "multiclass" \| "regression" \| null` | §4.2.1 の自動判定ルールに基づく推奨 Task。Target 未指定時は `null` |
| `columns` | `array` | Target 以外の全カラム情報 |
| `name` | `str` | カラム名 |
| `dtype` | `str` | 元の dtype（`int64`, `float64`, `object` 等） |
| `unique_count` | `int` | ユニーク値の数 |
| `suggested_type` | `"numeric" \| "categorical"` | §4.2.1 の自動判定ルールに基づく推奨 Type |
| `suggested_excluded` | `bool` | 自動除外の推奨（ID / Const 判定） |
| `exclude_reason` | `"id" \| "constant" \| null` | 除外理由。自動除外でない場合は `null` |

#### Fit / Tune（Job作成）

| メソッド | パス | 説明 |
|---------|------|------|
| POST | `/api/workspace/fit` | 現在の Config + Data で fit Job を作成・実行 |
| POST | `/api/workspace/tune` | 現在の Config + Data で tune Job を作成・実行 |

レスポンス（共通）: `{ "job_id": "job_042" }`
Workspace の `workspace_result` は完了時に自動更新される。

**Optional `config` body (P-0086 / Issue #251):** `/fit` `/tune` のリクエストボディに `{"config": {...}}` を含めると、`/config` PUT を待たずに fit/tune と同じトランザクション内で workspace config を atomic に上書きしてから実行できる。これは Frontend 側の保留中 PUT と POST `/fit` 間の race window を閉じるためで、body が省略された場合は従来通り workspace の現行 config が使われる（後方互換）。

**Active-job lock (P-0089 / Issue #279):** ジョブが running 中は `PUT /api/workspace/config` / `PATCH /api/workspace/config` が `WORKSPACE_LOCKED` (409) を返す。詳細は §3.4。

#### Validate response envelope (P-0100 / P-0101 / Issue #394)

`POST /api/workspace/config/validate` の `errors[]`、`PUT /api/workspace/config` / `POST /api/workspace/config/upload` の `validation_errors[]`（200 本文と 422 Problem Details の両方。P-0110）の各要素は以下の envelope を返す。実際の key は `path` / `message` / `severity` / `suggested_fix` で、下の例の `loc` / `msg` は旧表記:

```json
{
  "valid": false,
  "errors": [
    {
      "loc": "evaluation.metrics",
      "msg": "MAPE is undefined when target contains zeros (3 rows). Use 'smape' or 'wape' instead (lizyml 0.11.0+).",
      "severity": "warning",
      "suggested_fix": "Use 'smape' or 'wape' instead (lizyml 0.11.0+)"
    }
  ]
}
```

| フィールド | 型 | 説明 |
|---|---|---|
| `severity` | `"error" \| "warning" \| "info"` (default `"error"`) | block 判定に使う。`"error"` のみ `valid=false` にし、`PUT /config` / `POST /config/upload` を 422 にする（P-0110。旧 `saved=false`）。`"warning"` / `"info"` は advisory のみで、200 の `validation_errors` に同居する |
| `suggested_fix` | `str \| null` (default `null`) | 警告に対する具体的な置換アクション。Frontend では yellow banner の二行目に表示 |

**Block 判定ルール (P-0100 / P-0110):** `_blocking_errors([entry, ...])` ヘルパが Service / API 層共通で `severity == "error"` のみを抽出し、`POST /fit` / `POST /tune` / `PUT /config` / `POST /config/upload` の 422 判定に使う。`PUT /config` / `POST /config/upload` の 422 は warning を含む全 entry を `validation_errors` に載せる。`POST /fit` / `POST /tune` の 422 は blocking な entry だけを載せる。`severity` 未設定の旧 ValidationError は backward-compat のため `"error"` 扱い。

**Metric-compat watchlist (P-0101):** `task=regression` のとき以下の組み合わせは `severity="warning"` で auto-disable される:

| Metric | Trigger | suggested_fix |
|---|---|---|
| `mape` | target に 0 が 1 件以上 | `"Use 'smape' or 'wape' instead (lizyml 0.11.0+)"` |
| `rmsle` | target に負値が 1 件以上 | `"Remove 'rmsle' from evaluation.metrics"` |
| `r2` | target が定数 (`nunique() == 1`) | `"Remove 'r2' from evaluation.metrics"` |

警告だが block しないため、ユーザは無視して fit を実行できる（実行時に該当 metric は nan を返す可能性）。後続バックエンドが増えたときの抽象化は Issue #403 で予定。

### 5.3 Jobs API

永続化されたジョブを管理する。

| メソッド | パス | 説明 |
|---------|------|------|
| GET | `/api/jobs` | ジョブ一覧（query: `status=completed`, `sort=created_at`) |
| GET | `/api/jobs/{job_id}` | ジョブ詳細（meta + 結果サマリー）。`warnings: string[]` に job の警告（`meta.json.warnings`、§3.4.4）を返す。無ければ `[]`（P-0117 D4） |
| GET | `/api/jobs/{job_id}/config` | ジョブの Config |
| GET | `/api/jobs/{job_id}/metrics` | メトリクステーブル |
| GET | `/api/jobs/{job_id}/split-summary` | Split サマリー |
| GET | `/api/jobs/{job_id}/importance` | 特徴量重要度（query: `kind=split`） |
| GET | `/api/jobs/{job_id}/importance-kinds` | 利用可能な重要度の種類一覧（H-0058） |
| GET | `/api/jobs/{job_id}/plot/{plot_type}` | Plotly 図 JSON |
| GET | `/api/jobs/{job_id}/plots` | 利用可能なプロットタイプ一覧 |
| GET | `/api/jobs/{job_id}/learning-curve/metrics` | 学習曲線のメトリック名一覧（H-0051） |
| POST | `/api/jobs/{job_id}/export` | モデル/レポートを指定パスにExport |
| GET | `/api/jobs/{job_id}/export-code` | LizyML 非依存コードを ZIP でダウンロード（H-0027） |
| GET | `/api/jobs/{job_id}/log` | 実行ログ取得（H-0006） |
| POST | `/api/jobs/{job_id}/cancel` | Running / Paused / Pending ジョブのキャンセル（H-0011 / P-0099 v3-20c / P-0119）。live な run には CANCEL を立てて 200（その run の終端は `cancelled`）、token の無い `pending` / `paused` は即座に `cancelled` に settle して 200、終端は 400 `JOB_NOT_RUNNING`、CANCEL file を書けなければ 500 `CANCEL_NOT_PERSISTED`（受け付けない） |
| POST | `/api/jobs/{job_id}/pause` | Running Tune を paused に遷移（次の trial 完了時）。Fit ジョブは `JOB_NOT_PAUSEABLE`、live な run が無い（`pending` / `paused` / 終端）か cancel が保留中なら `JOB_NOT_RUNNING`（P-0099 v3-20d / P-0119）。準備中の job も live な run なので受け付け、最初の callback で止まる |
| POST | `/api/jobs/{job_id}/unpause` | Paused Tune を同 job_id で in-place 再開（Optuna `load_if_exists=True` で trial 継続）。data 再ロード必須。paused 以外は `JOB_NOT_PAUSED`、data 未読込は `WORKSPACE_NO_DATA`（P-0099 v3-20d）。継続できない study は起動前に `PICKLE_INCOMPATIBLE` で拒否し、job は paused のまま（P-0116 D4）。別の lizyml の major.minor で一時停止した job も同じく拒否する（checkpoint sidecar `model_meta.json` の `lizyml_version` で判定、P-0117 D3）。受付は join の前の CAS で、2 本目の並行 unpause は待たずに `JOB_NOT_PAUSED`、reset より古い unpause・受付後の join の失敗は 409 `JOB_CONFLICT`（job は `paused` に戻る、P-0119） |
| POST | `/api/jobs/{job_id}/retune` | 完了 Tune を起点に再チューニング子ジョブを作成（H-0062） |
| POST | `/api/jobs/{job_id}/resume` | 失敗/中断 Tune の再開子ジョブを作成（H-0062 Phase B。`unpause` とは別 — こちらは lineage child を作る） |
| GET | `/api/jobs/{job_id}/lineage` | ジョブ系譜のサブツリー（H-0062） |
| DELETE | `/api/jobs/{job_id}` | ジョブを削除（query: `cascade=true` で子孫も削除） |

**POST /api/jobs/{job_id}/export リクエスト:**

```json
{
  "export_type": "model",
  "output_path": "/path/to/output"
}
```

| フィールド | 型 | 説明 |
|-----------|-----|------|
| `export_type` | `"model" \| "report"` | `model`: 学習済みモデル一式。`report`: 結果レポート |
| `output_path` | `str` | 出力先ディレクトリパス |

**レスポンス:**

```json
{
  "exported_path": "/path/to/output/job_042_model",
  "export_type": "model"
}
```

**`plot_type` の値:**

| plot_type | 条件 | `?kind=` |
|-----------|------|----------|
| `learning-curve` | 全タスク | — (`?metrics=` で subplot フィルタ) |
| `importance` | 全タスク | `split` / `gain` / `shap`（`?top_n=` も — P-0097） |
| `oof-distribution` | 全タスク | — |
| `residuals` | regression | `scatter` / `histogram` / `qq` / `all`（既定 `all` = 3-panel layout、Issue #457 / P-0105）。不正値は `400 INVALID_PARAM` |
| `roc-curve` | binary | — |
| `calibration` | binary + calibration有効 | — |
| `probability-histogram` | binary | — |
| `tuning` | tune実行済み | — |

> Residuals の kind selector（`PlotSection` の `SegmentGroup`、`Scatter / Histogram / QQ / All`）は Importance の kind selector と同じ位置に描画され、狭い結果パネルでも 1 panel ずつ読めるようにする（Issue #457）。`all` は従来の 3-panel 表示と完全一致。

### 5.4 Inference API

学習済みモデルで新データを分析する。推論結果は Job ディレクトリ配下に永続化される（§3.4.5 参照）。

#### 実行・アップロード

| メソッド | パス | 説明 |
|---------|------|------|
| POST | `/api/inference/upload` | 推論用データをアップロード（multipart/form-data） |
| POST | `/api/inference/run` | 推論実行 |

**POST /api/inference/run リクエスト:**

```json
{
  "job_id": "job_042",
  "data": {
    "source_type": "path",
    "path": "/data/test.csv"
  },
  "return_shap": false
}
```

データは `source_type: "path"` (ローカルパス) または `source_type: "upload"` (事前アップロード) で指定。
アップロードの場合は先に `/api/inference/upload` でファイルを送信する。

**レスポンス:** `{ "inf_id": "inf_003", "job_id": "job_042" }`

#### 履歴・結果参照

| メソッド | パス | 説明 |
|---------|------|------|
| GET | `/api/inference/history` | 推論履歴一覧（query: `job_id`、省略時は全件） |
| GET | `/api/inference/{inf_id}` | 推論結果サマリー（query: `job_id` 必須。meta + has_ground_truth + row_count） |
| GET | `/api/inference/{inf_id}/predictions` | 予測テーブル（query: `job_id` 必須, `rows=50`, `offset=0`） |
| GET | `/api/inference/{inf_id}/metrics` | 評価メトリクス（query: `job_id` 必須。正解あり時。IS/OOS/Inf の3列） |
| GET | `/api/inference/{inf_id}/plot/{plot_type}` | 評価プロット（query: `job_id` 必須。正解あり時。Plotly JSON） |
| GET | `/api/inference/{inf_id}/download` | 予測結果の CSV ダウンロード（query: `job_id` 必須） |
| GET | `/api/inference/{inf_id}/comparison/{other_inf_id}` | 分布比較統計（query: `job_id` 必須。Mean/Std/Positive% 等） |

### 5.5 WebSocket

| パス | 方向 | 説明 |
|------|------|------|
| `/ws/jobs/{job_id}/progress` | Server → Client | ジョブの進捗メッセージ |

**進捗メッセージ形式:**

```json
{
  "type": "progress",
  "job_id": "job_042",
  "current": 2,
  "total": 5,
  "message": "Fold 2/5 training..."
}
```

```json
{
  "type": "completed",
  "job_id": "job_042",
  "message": "Training completed."
}
```

```json
{
  "type": "error",
  "job_id": "job_042",
  "message": "CONFIG_INVALID: ...",
  "code": "CONFIG_INVALID"
}
```

```json
{
  "type": "paused",
  "job_id": "job_042",
  "trial_number": 7,
  "message": "Paused."
}
```

```json
{
  "type": "warning",
  "job_id": "job_042",
  "message": "LightGBM will train with num_leaves=131072 (derived by auto_num_leaves from max_depth=-1). ..."
}
```

```json
{
  "type": "ping",
  "job_id": "job_042"
}
```

`ping` は 30 秒間隔の keepalive メッセージ（H-0058）。クライアントは受信しても無視してよい（WebSocket 接続維持のため）。

`paused` は Tune が user pause で中断したことを通知する（P-0099 v3-20e）。`trial_number` は最初の paused emit 時点で worker が trial に到達していなければ `null`。**terminal メッセージではない** — pause は resumable なので late-subscriber replay cache（下記 Terminal replay）には載せず、frontend は WS 接続を維持したまま `unpause` 後の live stream 継続に備える。

`warning` は、job が新しい警告を保存したことを通知する（P-0117 D4）。`job.warnings` に加わる文面ごとに 1 回送る（同じ文面は再送しない）。subprocess モードでは、子の JSONL（`{"type": "warning", "message": ...}`）を親の `_forward_progress` が中継する。**terminal メッセージではない**。replay cache には載せないので、後から接続した subscriber は `GET /api/jobs/{job_id}` の `warnings` を読む。

**Schema SSOT (H-0069):** 上記 6 variant は `src/lizystudio/ws/messages.py` の Pydantic discriminated union として単一定義される。サーバ側送信は `WsMessage.model_dump_json(exclude_none=True)` を通り、フロントは生成 `schema.d.ts` から `WsMessage` 型を import する。optional フィールド (`fold_results` / `trial_results`) は値が存在するときだけ wire に現れ、`null` フィールドはシリアライズしない（既存 wire format と bit-identical）。

**Terminal replay (P-0093 / Issue #327):** `completed` / `error` メッセージは `ProgressBroadcaster._last_terminal` に per-jobId でキャッシュされ、subscribe より前に送信された場合でも late subscriber に replay される。TTL は default 5 分（環境変数 `LIZYSTUDIO_WS_TERMINAL_TTL_S` で上書き可）。これにより高速 fit (< 3 秒) の subscribe-vs-send race が解消される。INV-1: terminal メッセージは subscribe タイミングに関わらず subscriber に **少なくとも一度** 届く。INV-2: live broadcast 経路と replay 経路は subscriber の登録タイミングを境に disjoint なので、同一 subscriber への重複配信は発生しない。P-0119: 終端 frame（と `paused`）は、終端を実際に書いた primitive の操作の effects として 1 度だけ出る。subprocess mode では子の exit と reconcile の commit の後に親から出る（子の frame は中継しない）。replay 発生は `lizystudio_progress_terminal_replayed_total` Counter で観測可能。

進捗追跡の内部実装: 子プロセス → 親プロセスの JSONL 経路は `services/subprocess_runner.py` の独自 dict 形式を保持しており、親プロセスの `_forward_progress` が `WsMessage` への変換を担う。JSONL の wire は `job_id` を含まない（子プロセスは自 job を知らない前提）が、外部に露出しない内部通信のため SSOT 対象外。

### 5.6 Backend API

| メソッド | パス | 説明 |
|----------|------|------|
| GET | `/api/backends` | 利用可能なバックエンド一覧 |
| GET | `/api/backends/ui-schema` | UI メタデータ（H-0026） |

### 5.7 Files API

| メソッド | パス | 説明 |
|----------|------|------|
| GET | `/api/files` | ディレクトリ内容一覧（query: `path`）。Data Panel のファイルブラウザ用。CSV/Parquet/TSV に限定 |

**GET /api/backends レスポンス:**

```json
[
  {
    "name": "lizyml",
    "version": "0.7.1"
  }
]
```

**GET /api/backends/ui-schema レスポンス（H-0026, H-0032）:**

```json
{
  "sections": [
    {"key": "model", "title": "Model"},
    {"key": "training", "title": "Training"},
    {"key": "calibration", "title": "Calibration"},
    {"key": "evaluation", "title": "Evaluation"}
  ],
  "option_sets": {
    "objective": {
      "regression": ["regression", "regression_l1", "huber", "fair", "poisson", "quantile", "mape", "gamma", "tweedie"],
      "binary": ["binary", "cross_entropy"],
      "multiclass": ["multiclass", "multiclassova"]
    },
    "metric": {
      "regression": {"native": ["rmse", "mae", "mape", "..."], "feval": ["rmsle", "r2", "smape", "wape"]},
      "binary": {"native": ["binary_logloss", "binary_error", "auc", "..."], "feval": ["f1", "brier", "ece", "precision_at_k", "accuracy"]},
      "multiclass": {"native": ["multi_logloss", "multi_error", "auc_mu", "multiclassova"], "feval": ["f1", "brier", "accuracy"]}
    },
    "eval_metric": {
      "regression": ["rmse", "mae", "mape", "huber", "r2", "..."],
      "binary": ["auc", "logloss", "auc_pr", "brier", "..."],
      "multiclass": ["auc", "logloss", "f1", "..."]
    }
  },
  "metric_direction": {
    "regression": {"mae": "minimize", "r2": "maximize", "...": "..."},
    "binary": {"auc": "maximize", "logloss": "minimize", "...": "..."},
    "multiclass": {"multi_logloss": "minimize", "...": "..."}
  },
  "parameter_bounds": {
    "regression": {"learning_rate": {"min": 1e-8, "max": 1.0}, "n_estimators": {"min": 10, "max": 10000}, "...": "..."},
    "binary": {"learning_rate": {"min": 1e-8, "max": 1.0}, "...": "..."},
    "multiclass": {"learning_rate": {"min": 1e-8, "max": 1.0}, "...": "..."}
  },
  "n_trials_presets": [10, 50, 100, 200, 500],
  "parameter_hints": [
    {"key": "objective", "label": "Objective", "kind": "objective"},
    {"key": "metric", "label": "Metric", "kind": "metric"},
    {"key": "n_estimators", "label": "N Estimators", "kind": "integer", "step": 100},
    {"key": "learning_rate", "label": "Learning Rate", "kind": "number", "step": 0.001},
    "..."
  ],
  "search_space_catalog": [
    {"key": "objective", "title": "Objective", "paramType": "string", "modes": ["fixed", "choice"], "group": "model_params"},
    {"key": "n_estimators", "title": "N Estimators", "paramType": "integer", "modes": ["fixed", "range"], "group": "model_params"},
    {"key": "auto_num_leaves", "title": "Auto Num Leaves", "paramType": "boolean", "modes": ["fixed", "choice"], "group": "smart_params"},
    {"key": "num_leaves_ratio", "title": "Num Leaves Ratio", "paramType": "number", "modes": ["fixed", "range"], "group": "smart_params"},
    {"key": "seed", "title": "Seed", "paramType": "integer", "modes": ["fixed"], "group": "training"},
    "..."
  ],
  "step_map": {
    "n_estimators": 100, "learning_rate": 0.001, "max_depth": 1,
    "feature_fraction": 0.05, "bagging_fraction": 0.05, "..."
  },
  "conditional_visibility": {
    "calibration": {"task": ["binary"]},
    "num_leaves_ratio": {"auto_num_leaves": true},
    "num_leaves": {"auto_num_leaves": false},
    "early_stopping.rounds": {"early_stopping.enabled": true},
    "early_stopping.validation_ratio": {"early_stopping.enabled": true},
    "early_stopping.inner_valid": {"early_stopping.enabled": true}
  },
  "defaults": {
    "calibration": {"method": "platt", "n_splits": 5, "params": {}}
  },
  "calibration_methods": ["platt", "isotonic", "beta"],
  "inner_valid_options": ["holdout", "group_holdout", "time_holdout"],
  "additional_params": ["min_child_weight", "subsample", "colsample_bytree", "..."],
  "capabilities": {
    "cv_strategies": [
      "kfold", "stratified_kfold", "group_kfold", "stratified_group_kfold",
      "time_series", "purged_time_series", "group_time_series", "blocked_group_kfold"
    ],
    "tune": {
      "allow_empty_space": true
    }
  }
}
```

**フィールド説明:**

| フィールド | 説明 |
|-----------|------|
| `sections` | Fit タブの Accordion セクション定義 |
| `option_sets` | Task 別の選択肢リスト。`objective`（`{task: [...]}`）は LizyML `LGBMProvider.objective_choices(task)` の canonical 全列挙（P-0104 Wave 3.1a）、`metric`（`{task: {native, feval}}`）は `LGBMProvider.metric_choices(task)` の `model.params.metric` 選択肢で `feval` 由来は "Custom (slow)" バッジ表示（P-0104 Wave 3.1b / Q2-Q3）、`eval_metric`（`{task: [...]}`）は LizyML eval-metrics registry の post-hoc 評価メトリクス（Tune Evaluation セクション用）。いずれも Studio 側でハードコードしない。`model_metric` は Wave 3.1b で撤廃（`metric` に統合） |
| `parameter_bounds` | Task 別の hyper-parameter 上下限（`{task: {param: {"min": ..., "max": ...}}}`）。LizyML `LGBMProvider.parameter_bounds(task)` を SSOT として読込む（P-0104 Wave 3.1a）。キーは LizyML 正規名（`early_stopping_rounds`）。フロントエンドは `search_space_catalog` のドット記法キー（`early_stopping.rounds`）をアンダースコア記法に正規化して参照し、Tune Search Space の Range Min/Max NumberInput をこの範囲にクランプする。片側だけの範囲もある（lizyml 0.21 以降の `max_depth` は `{"min": -1}` だけ。P-0117 D5）。無い側はクランプしない |
| `parameter_hints` | Model Params セクションに常時表示するパラメータ定義 |
| `search_space_catalog` | Tune Search Space に表示するパラメータ定義（`group` でグループ分け）。各エントリの詳細は下記参照 |
| `step_map` | NumberInput のステップ値マップ |
| `conditional_visibility` | 親フィールドの値に応じた子フィールドの表示/非表示ルール |
| `defaults` | セクション有効化時の初期値 |
| `calibration_methods` | Calibration method の選択肢 |
| `inner_valid_options` | Inner Validation method の選択肢 |
| `additional_params` | Additional Params セクションで追加可能なパラメータ名リスト |
| `capabilities` | バックエンドの動的機能判定。`cv_strategies`: 利用可能な CV strategy、`tune.allow_empty_space`: 全 Fixed での Tune 可否 |

**`search_space_catalog` エントリ仕様:**

| フィールド | 型 | 説明 |
|-----------|-----|------|
| `key` | string | Config 内のパラメータキー（ドット記法対応: `early_stopping.rounds`） |
| `title` | string | UI 表示名 |
| `paramType` | `"string"` \| `"integer"` \| `"number"` \| `"boolean"` | パラメータの型 |
| `modes` | string[] | 利用可能な探索モード。`"fixed"`: 固定値、`"range"`: 範囲探索（low/high）、`"choice"`: 選択肢探索 |
| `group` | `"model_params"` \| `"smart_params"` \| `"training"` | UI グループ分類 |
| `default` | any \| object | デフォルト値。Task 別の場合は `{"binary": val, "regression": val}` 形式 |
| `default_mode` | `"fixed"` \| `"range"` \| `"choice"` \| undefined | Tune タブ初回遷移時のデフォルト Mode（H-0053）。未指定時は `"fixed"` |
| `default_range` | `{low, high, log?, step?}` \| undefined | `default_mode="range"` 時のデフォルト範囲（H-0053） |

**Tune config の `search_space` セクション記述形式:**

```json
{
  "n_estimators": {"mode": "range", "low": 100, "high": 1000},
  "learning_rate": {"mode": "range", "low": 0.001, "high": 0.3},
  "objective": {"mode": "fixed", "value": "huber"},
  "max_depth": {"mode": "choice", "values": [3, 5, 7, 9]}
}
```

### 5.8 Health API

運用基盤（k8s / リバースプロキシ）からプロセスの生死と準備状況を確認するための軽量エンドポイント。Issue #30 Phase 1 / H-0064。

#### GET `/api/health`

Liveness probe。プロセスが応答可能であれば常に `200 OK` を返す。Workspace state や Backend adapter には依存しない。

**Response 200:**
```json
{"status": "ok", "version": "0.2.0"}
```

#### GET `/api/health/ready`

Readiness probe。Backend adapter と JobStore の初期化が完了し、トラフィックを受け付けられる状態かを確認する。

**Response 200 (ready):**
```json
{
  "status": "ready",
  "version": "0.2.0",
  "backend": "lizyml",
  "jobs_dir": true
}
```

**Response 503 (not_ready):**
```json
{
  "status": "not_ready",
  "version": "0.2.0",
  "backend": null,
  "jobs_dir": false
}
```

- `backend`: `request.app.state.workspace.backend.info.name`（取得失敗時は `null`）
- `jobs_dir`: `request.app.state.job_store.base_dir.is_dir()` の結果

#### 運用上の注意

- **liveness は必ず `/api/health` を使う**。`/api/health/ready` は未初期化時に 503 を返すため、liveness probe に設定すると k8s が pod を restart loop に入れる恐れがある。
- **認証不要**。これは probe 用であり、エンドポイントからは backend 名と pkg version しか露出しない（新規に秘匿情報を追加しないこと）。

### 5.9 Metrics API

Prometheus 互換の観測エンドポイント。Issue #30 Phase 2 / H-0065。

#### GET `/api/metrics`

Prometheus text format (version 0.0.4) で 4 系統のメトリクスを返す。認証不要（probe と同じポジショニング）。

**Response 200:**
```
Content-Type: text/plain; version=1.0.0; charset=utf-8

# HELP lizystudio_requests_total HTTP requests handled by LizyStudio
# TYPE lizystudio_requests_total counter
lizystudio_requests_total{method="GET",path="/api/workspace/status",status="200"} 42.0
lizystudio_requests_total{method="POST",path="/api/workspace/fit",status="200"} 3.0

# HELP lizystudio_request_duration_seconds HTTP request latency
# TYPE lizystudio_request_duration_seconds histogram
lizystudio_request_duration_seconds_bucket{method="GET",path="/api/workspace/status",le="0.005"} 40.0
...

# HELP lizystudio_jobs_total ML jobs by terminal status
# TYPE lizystudio_jobs_total counter
lizystudio_jobs_total{job_type="fit",status="completed"} 3.0

# HELP lizystudio_active_jobs Currently running ML jobs (0 or 1)
# TYPE lizystudio_active_jobs gauge
lizystudio_active_jobs 0.0
```

#### メトリクス定義

| Name | Type | Labels | 意味 |
|------|------|--------|------|
| `lizystudio_requests_total` | Counter | `method`, `path`, `status` | HTTP リクエスト総数 |
| `lizystudio_request_duration_seconds` | Histogram | `method`, `path` | HTTP レイテンシ（bucket は prometheus_client default） |
| `lizystudio_jobs_total` | Counter | `job_type`, `status` | ML ジョブ終了カウンタ。`job_type` ∈ `{fit, tune}`、`status` ∈ `{completed, failed, cancelled}` |
| `lizystudio_jobs_duration_seconds` | Histogram | `job_type`, `status` | ML ジョブ所要時間（H-0066）。bucket は ML ワークロード用: `(1, 5, 10, 30, 60, 120, 300, 600, 1800, 3600, +Inf)` 秒 |
| `lizystudio_active_jobs` | Gauge | なし | JobStore active slot の使用状態 (0 または 1) |

#### カーディナリティ方針

- **`path` label は FastAPI の route template を使う**（例: `/api/jobs/{job_id}`）。生の job_id や inf_id を label 化すると長期的に Prometheus の series が爆発するため禁止。
- route に未マッチの path（404 経路）は `path="unmatched"` に集約する。
- 静的ファイル (`/assets/...` / SPA fallback) は label 化せず集約カテゴリで数える（metrics router がアタッチされる前の middleware で扱う）。

#### 計測対象からの除外

- `/api/metrics` 自身の呼び出しは `lizystudio_requests_total` / `lizystudio_request_duration_seconds` に含めない。監視ツール由来のトラフィックが本体メトリクスのベースロードを汚染するのを防ぐため。
- `/api/health` と `/api/health/ready` は計測に含める（probe 頻度も重要な観測情報）。

#### 運用上の注意

- **認証不要** — health / readiness と同じく公開エンドポイント。露出する情報は以下のみ:
  - LizyStudio 定義のカウンタ / ヒストグラム / ゲージ（本節の冒頭表）
  - `prometheus_client` デフォルトレジストリが自動追加する `python_info`（実装 / マイナー / パッチレベル）と `process_*`（RSS、CPU時間、FD数、スタート時刻）

  運用時に Python バージョンやプロセスメモリを外部に出したくない場合は、リバースプロキシで `/api/metrics` を内部ネットワーク限定に制限すること。アプリケーション側では無効化しない（Prometheus のデフォルト挙動を保ち、ツール互換性を優先）。
- **レート制限なし** — Prometheus の scrape 間隔（通常 15s）を前提に設計。外部公開する場合はリバースプロキシ側で rate limit を設定する想定。

---

## 6. エラーハンドリング

### 6.1 エラーコード

| コード | 意味 | HTTPステータス |
|--------|------|---------------|
| `WORKSPACE_NO_CONFIG` | Workspace に Config 未設定 | 400 |
| `WORKSPACE_NO_DATA` | Workspace にデータ未読込 | 400 |
| `WORKSPACE_LOCKED` | Job が running 中の Config 書き込み試行を拒否（P-0089 / Issue #279） | 409 |
| `JOB_NOT_FOUND` | 指定されたジョブが存在しない | 404 |
| `JOB_NOT_COMPLETED` | ジョブが未完了（Inference/Export等の前提） | 400 |
| `JOB_CONFLICT` | active-job スロットを別ジョブが占有中（CRITICAL-2 / `JobStore.create_and_claim_active`） | 409 |
| `VALIDATION_ERROR` | Config バリデーション失敗 | 422 |
| `FILE_INVALID` | ファイルの読み込み失敗 | 400 |
| `PATH_NOT_FOUND` | 指定されたローカルパスが存在しない | 400 |
| `BACKEND_ERROR` | バックエンドライブラリの内部エラー | 500 |
| `BACKEND_INPUT_REJECTED` | バックエンドが利用者のデータを拒否した（P-0117 D2）。例: export-code が書けない列名、保存できないカテゴリ値。`details` は `backend_code`（lizyml の code）、`reason`、`recovery_hint`、`context`（許可した key だけ） | 400 |
| `MODEL_ARTIFACT_INVALID` | 保存されたモデルをバックエンドが読めない（P-0117 D2）。例: 未知の `category_identity_version`、壊れた `identity_columns`、unpickle できない `analysis_context.pkl`（P-0121）。`details` は `BACKEND_INPUT_REJECTED` と同じ形。message は固定の文言で、ローカルのパスを含まない | 409 |
| `EXPORT_ERROR` | `POST /api/jobs/{id}/export`（model と report）の、分類されない失敗（P-0121）。message は固定の `Export failed (<例外の型名>)` で、例外の文字列（利用者のデータの値やパスを含みうる）を含まない。`details` は `{}`。例外と traceback は server の log に残す。分類された拒否（400 `BACKEND_INPUT_REJECTED`、409 `MODEL_ARTIFACT_INVALID` など）は今までどおりそれぞれの code で答える | 500 |
| `INTERNAL_ERROR` | 予期しないエラー | 500 |
| `PICKLE_PREFLIGHT_FAILED` | Tune 開始前の pickle 事前検証失敗（書き込み権限/picklable 検査）(H-0062) | 400 |
| `PICKLE_INCOMPATIBLE` | 保存された checkpoint のバージョンが現行 runtime と非互換 (H-0062)。unpause では、継続できない study（lizyml 0.15 が書いた study など）を job の起動前に拒否する（`details.kind = "study_not_resumable"`、P-0116 D4）。study を書いた lizyml（checkpoint sidecar の `lizyml_version`）が今の lizyml と major.minor で違う job も起動前に拒否する（`details.kind = "lizyml_version_mismatch"`。sidecar が無い・読めないときは `missing_meta` / `corrupt_meta`。P-0117 D3） | 400 |
| `REFIT_REQUIRED` | 旧い backend の版で作ったモデルで、その操作に必要なものが無い。再 Fit が必要（P-0116 D4）。`details.kind` は `shap_per_fold_state_missing`（SHAP の重要度と plot）または `export_param_names`（Tune した job の export-code、`details.names` に該当する名前） | 400 |
| `PARENT_LOCKED` | 同一 parent への Re-tune/Resume が既に実行中 (H-0062) | 409 |
| `PARENT_HAS_ACTIVE_CHILDREN` | DELETE 対象 parent に active children がある（cascade=true 必須）(H-0062) | 409 |
| `CHECKPOINT_MISSING` | Re-tune/Resume 対象 job に model.pkl が存在しない (H-0062) | 400 |
| `JOB_NOT_FAILED` | Resume は failed tune job のみ対象 (H-0062) | 400 |
| `JOB_NOT_RUNNING` | Cancel / Pause は running（または paused — Cancel のみ）job が対象 (P-0099 v3-20c/d) | 400 |
| `JOB_NOT_PAUSEABLE` | Pause は tune job のみ対象（fit job は paused にできない）(P-0099 v3-20d) | 400 |
| `JOB_NOT_PAUSED` | Unpause は paused job のみ対象 (P-0099 v3-20d) | 400 |
| `CANCEL_NOT_PERSISTED` | cancel の CANCEL file を書けなかった。cancel は受け付けていない（P-0119 INV-LC-4） | 500 |
| `PAUSE_NOT_PERSISTED` | pause の PAUSE file を書けなかった。pause は受け付けていない（P-0119） | 500 |

> `LegacyFormatProtectionError`（§3.4.4 / P-0103）は専用エラーコードを持たず、`INTERNAL_ERROR` (500) として surface する。発生条件（旧 format_version の disk ファイル上書き）は通常運用では起きないため。recovery 手順は環境変数 `LIZYSTUDIO_ALLOW_LEGACY_WRITE=1`。

#### 6.1.1 エラー本文の形（P-0110）

`StudioError`（§6.1 のコードを持つエラー）の本文は path で 2 つに分かれる。

| path | media type | 本文 |
|---|---|---|
| `/api/workspace` とその下（`/api/workspace/**`） | `application/problem+json` | RFC 9457 Problem Details |
| それ以外（`/api/jobs/**`、`/api/inference/**`、`/api/files/**` など） | `application/json` | 従来の `{"error": {"code", "message", "details"}}` |

`StudioError` ではない失敗は対象外で、FastAPI / Starlette の既定の本文のまま: 405（`{"detail": "Method Not Allowed"}`）や、処理されない例外の 500。未知の `/api/workspace/...` route への GET は、build 済みの frontend（`STATIC_DIR/index.html`）があるときだけ SPA の catch-all が `StudioError` の 404 `NOT_FOUND` を投げ、Problem Details になる。catch-all は GET だけなので、build があっても未知の route への POST などは 405 `{"detail": "Method Not Allowed"}` になる。build が無いとき（`pnpm build` 前の backend、CI の backend job など）は catch-all が登録されず、FastAPI の 404 `{"detail": "Not Found"}` になる。

- `/api/workspace/**` が 2xx を返したら、副作用（config の保存など）は確定している（INV-API-1）。本文に `saved` は無い。
- Problem Details の member は常にすべて送る: `type`（常に `"about:blank"`）、`title`（HTTP の reason phrase）、`status`、`detail`（旧 `message`）、`code`（§6.1 のコード）、`details`（旧 `details`。`job_id`、`recovery_hint` など）、`validation_errors`（`VALIDATION_ERROR` では entry の配列、それ以外は `null`）。OpenAPI の component は `ProblemDetails`。
- blocking な validation（`severity == "error"` の entry が 1 つ以上）は 422 `VALIDATION_ERROR`。`PUT /api/workspace/config`、`POST /api/workspace/config/upload`、`POST /api/workspace/fit`、`POST /api/workspace/tune` が返す。warning / info だけなら 200 で、entry は 200 本文の `validation_errors` に入る（P-0100 の severity 契約は変えない）。entry の型は OpenAPI の `ValidationEntry`（`path` / `message` / `severity` / `suggested_fix`）。
- 422 のとき保存されないことが保証されるのは `PUT /config` と `POST /config/upload` だけ。`POST /fit` / `POST /tune` は body の `config` を先に validate し、blocking な entry があれば何も保存せず 422 を返す。通れば、後の gate より前に workspace に保存する（P-0086。`tuning` block は Tune overrides に移す）。その後の拒否（400 `WORKSPACE_NO_DATA`、409 `JOB_CONFLICT`、`POST /tune` の materialize 後の config と search-space run gate の 422）は、この保存を取り消さない。
- 409 `WORKSPACE_LOCKED` も Problem Details で、`details.job_id` を持つ。
- request body が parse できない（FastAPI の `RequestValidationError`）422 は、`/api/workspace/**` でも従来の envelope のまま（INV-API-4 の「別途 422」）。OpenAPI では、変換した 4 route の 422 に `application/problem+json`（`ProblemDetails`）と `application/json`（`LegacyErrorEnvelope`）の両方を載せる。
- 同じ `ValidationError` でも、job の relaunch gate（`POST /api/jobs/{id}/unpause`、retune / resume。P-0116 D5）が返すものは `/api/jobs/**` なので従来の envelope（`error.details.errors`）のまま。
- frontend は `api/errors.ts` の accessor（`getErrorCode` / `isWorkspaceLocked` / `getValidationErrors` / `getErrorMessage`）で両方の形を読む。

```json
{
  "type": "about:blank",
  "title": "Unprocessable Entity",
  "status": 422,
  "detail": "Config validation failed",
  "code": "VALIDATION_ERROR",
  "details": {},
  "validation_errors": [
    {
      "path": "split.n_splits",
      "message": "n_splits=1000 is greater than the number of samples in the loaded dataset (n_rows=50). Reduce Folds to at most 50.",
      "severity": "error",
      "suggested_fix": "Set Folds (split.n_splits) to 50 or fewer."
    }
  ]
}
```

`title` は実行中の Python の `http.HTTPStatus` の phrase（Python 3.13 以降の 422 は `"Unprocessable Content"`）。

### 6.2 バックエンドエラーの伝播

バックエンドライブラリのエラー（例: LizyML の `LizyMLError`）は、adapter の 1 つの分類表（`backends/lizyml/error_mapping.py` の `RULES`）で 3 つに分ける（P-0117 D2）。表は code と `context` の形の両方で判定し、最初に合った行を使う。`analysis_context` の行（P-0121）だけは、`user_message` が固定の literal `"Failed to load analysis_context: "` で始まることも見る（`Rule.message_prefix`。`context` が `path` だけの他の raise 箇所と形で区別できないため）。

| 区分 | 条件（lizyml の code と `context`） | Studio の例外 | API | job |
|---|---|---|---|---|
| 入力の誤り | `SERIALIZATION_FAILED` で `surface == "export_code"`（列名）、`column` を持つ（保存できないカテゴリ値）、または `type` と `reason`/`where` を持つ（値）。`DATA_SCHEMA_INVALID` で `column` を持つ | `BackendInputError` | 400 `BACKEND_INPUT_REJECTED` | error code `BACKEND_INPUT_REJECTED` |
| 成果物の破損 | `DESERIALIZATION_FAILED` で、lizyml 0.21.1 の実際の raise 箇所の形に合うもの: `category_identity_version` を持つ（未知の identity version）、`identity_columns` を持つ（壊れた identity_columns）、`file`・`expected`・`actual` をすべて持つ（pickle の SHA-256 が記録と違う。`persistence/loader.py` `_verify_and_read_pkl`）、`format_version`・`supported` をすべて持つ（読めない format_version。`persistence/loader.py` `load`）、code が `DESERIALIZATION_FAILED`・`context` の key がちょうど `{"path"}`・`user_message` が `"Failed to load analysis_context: "` で始まる（unpickle できない `analysis_context.pkl`、reason `unreadable_analysis_context`。`persistence/loader.py` `load`、P-0121） | `BackendArtifactError` | 409 `MODEL_ARTIFACT_INVALID` | error code `MODEL_ARTIFACT_INVALID` |
| それ以外 | 上のどれにも合わないもの。未知の code、未知の `context` の形、`context` が `path` だけのもの（無いディレクトリ、無い・parse できない `metadata.json`、無い・unpickle できない `fit_result.pkl` と `refit_model.pkl`。`analysis_context` の行に合うものを除く）や `file` だけのもの（pickle を読む I/O の失敗）、`MODEL_NOT_FIT`、`CONFIG_INVALID` を含む | 元の例外のまま | 500 `BACKEND_ERROR`（`details.type` だけ） | 今までどおり |

- 保存モデルを読む全経路は、`backend_error_from` か export の `except BackendRefusalError` で、この表の 409 を返す。export（model と report）の分類されない失敗は `BACKEND_ERROR` ではなく、固定の message の 500 `EXPORT_ERROR`（§6.1）になる。入力の誤りの 400 は、この保証の明示の例外で、利用者が読み込ませたデータの値を `error.details.context`（許可した key、200 文字まで）と `error.message`（lizyml の message、上限なし）で返す。
- 入力の誤りの規則は、`context` に `path` があれば使わない（lizyml の message をそのまま渡すため）。
- 入力の誤りの `reason` は、lizyml の `context["reason"]` が token（`[a-z][a-z0-9_]*`）ならそれを使い、そうでなければ行の既定の reason を使う。分類しなかったエラーも、adapter が code と reason を WARNING で log に残す。
- 入力の誤りの `context` は、許可した key（列名、値、その型など）だけを渡す。値は利用者が読み込ませたデータそのものなので、同じ利用者に返してよい。文字列は 200 文字までにする。`path` と `exception` は渡さない。
- 成果物の破損の `context` は、行ごとに安全と分かる値だけを渡す（区切りを含まない file 名、int の `format_version`・`supported`）。lizyml が保存値を `repr()` した文字列（identity の marker など。壊れた marker はパスを含みうる）は渡さない。reason は行の既定の reason に固定する。message は固定の文言で、lizyml の message（成果物の絶対パスを含みうる）を渡さない。
- NaN と無限大の float は文字列にする。そのため、エラーの本文は常に正しい JSON になる。
- 表を使うのは adapter の `fit`、`tune`、`export_model`、`export_code`、`load_model`、`predict` である。`create_model` などそれ以外の method が投げる拒否は、`BACKEND_ERROR` のまま。
- P-0116 の狭い翻訳（`REFIT_REQUIRED`、`TUNING_FAILED`、`SEARCH_SPACE_REFUSED`、`PICKLE_INCOMPATIBLE`）は、この表より内側で先に効く。
- 分類したエラーで失敗した job の `error` は、code、lizyml の code と reason、message、対処を 1 行で持ち、traceback を含まない。traceback は job の `execution.log` に書く（thread と subprocess の両方のモード）。分類しないエラーの `error` は今までどおり traceback を含む。

### 6.3 フロントエンドのエラー表示

- API エラーは Toast（sonner）で画面上部に表示
- バリデーションエラーはフォームフィールドにインラインで表示
- config の書き込み（`PUT /api/workspace/config`、`POST /api/workspace/config/upload`）が 422 を返したら、最初の blocking な entry の message を toast に出し、config の cache は書き換えない（P-0110。旧 `saved=false` の扱いを 4xx に移した）。成功判定は HTTP status だけで行う。409 `WORKSPACE_LOCKED` は info toast にする
- `validation_errors` を Model Panel の errors state（inline 表示と Fit / Tune の可否）に入れるのは、Model Panel 自身の書き込み（form の編集、Import、undo / redo、preset の load）だけ。Data Panel の書き込み（target の変更、CV の同期）、form の auto-reset、Apply to Fit は、toast だけで errors state に入れない。errors state は Model Panel の hook が持っていて、ほかの writer から届かないため
- target の変更、preset の load、undo / redo は、1 回の書き込みの結果で取り消しか確定をする。そのため、config の書き込みが queue か実行中にある間（write funnel の `isFlushing()`）は、これらの control を disabled にし、handler も何もしないで戻る（PR #781 round 2 の owner 判断。書き込みが割り込まないようにする）。拒否された target の変更は、server がまだ持っている選択に control を戻す
- WebSocket の error メッセージは Training 画面のログに表示

---

## 7. フロントエンド設計

### 7.1 状態管理

React の `useState` / `useReducer` をページ単位で使用する。
グローバル状態（セッションステータス）は Context で共有する。

外部状態管理ライブラリ（Redux, Zustand 等）は初期段階では導入しない。
複雑化した場合に HISTORY.md で提案の上で導入を検討する。

### 7.2 API クライアント

`frontend/src/api/client.ts` に共通 fetch ラッパーを配置。
各ドメインの API 関数は `frontend/src/api/` 配下にファイル分割する。

```
frontend/src/api/
├── client.ts          # 共通 fetch ラッパー + エラーハンドリング
├── workspace.ts       # Workspace API (config, data, fit)
├── jobs.ts            # Jobs API
├── inference.ts       # Inference API
└── websocket.ts       # WebSocket クライアント
```

### 7.3 Plotly 連携

- バックエンドは Adapter 経由で `PlotData` (Plotly JSON) を取得して返す
- フロントエンドは `react-plotly.js` の `<Plot>` コンポーネントで表示
- 軽量化のため `plotly.js-dist-min` を使用

---

## 8. テスト戦略

### 8.1 バックエンド

| レベル | 対象 | ツール |
|--------|------|--------|
| Unit | Service 層の個別メソッド | pytest |
| API | 各エンドポイントのリクエスト/レスポンス | pytest + httpx (TestClient) |
| Integration | LizyML との統合動作 | pytest (実際の LizyML 呼び出し) |
| Performance | LizyML fit baseline (mean / stddev) | pytest-benchmark, `tests/bench/` (P-0094 / Issue #27 (a)) — PR CI からは `--benchmark-skip` で除外、nightly workflow が `--benchmark-only` で実行し JSON artefact を upload |

### 8.2 フロントエンド

H-0019 で以下のテストインフラを導入済み:

| レベル | 対象 | ツール |
|--------|------|--------|
| Unit / Component | コンポーネント・フックの個別動作 | Vitest + `@testing-library/react` |
| API モック | TanStack Query + フェッチ境界 | MSW (Mock Service Worker) |
| コンポーネントカタログ | ビジュアル検証・ドキュメント | Storybook + test-runner |
| E2E | 主要ユーザーフロー | Playwright（3 viewport: chromium / tablet / mobile） |
| Visual Regression | UI 変更の差分検出 | Playwright `toHaveScreenshot` + ゴールデン画像 |
| Accessibility | 自動 a11y スキャン | Playwright + axe-core |

コマンド:

- `pnpm test` — Vitest（ウォッチ）
- `pnpm test -- --run` — 一回実行 + coverage（istanbul, 閾値 80/75/80/70）
- `pnpm test:e2e` — Playwright
- `pnpm test:e2e:visual` — ビジュアル回帰
- `pnpm test:e2e:update` — ゴールデン更新
- `pnpm test:e2e:a11y` — アクセシビリティスキャン
- `pnpm test:storybook` — Storybook テストランナー

カバレッジの維持目標は backend と揃え 80% を下限とする（`vitest.config.ts` で CI 強制）。

### 8.3 Flaky テスト運用（Issue #29）

CI の red を抑えつつ本物の regression を見逃さないため、以下のマーカー／仕組みを使う。

#### マーカー

| marker | 用途 | 定義場所 |
|--------|------|----------|
| `@pytest.mark.flaky` | 既知の不安定テスト（タイミング依存など）。`pytest-rerunfailures` が CI 時に rerun | `pyproject.toml` |
| `@pytest.mark.quarantine` | 失敗頻度が高く一時隔離。default run 対象外、CI は non-blocking job で実行 | `pyproject.toml` |
| `@pytest.mark.slow` | 実モデルを学習する高コストテスト | 既存 |

Playwright 側はテストごとの marker 機構がないため、`playwright.config.ts` の `retries` 設定で一括制御する（CI 時のみ chromium=2, tablet/mobile=1）。

#### 運用ルール

1. **ローカルは retry なし** — `uv run pytest` / `pnpm test:e2e` は retry せず、flaky を見える化する。
2. **CI の自動 rerun** — backend は `pytest --reruns 2 --reruns-delay 1`、frontend E2E は Playwright の `retries`。rerun で救われた場合も CI ログ / JUnit に警告が残る。
3. **quarantine の追加** — `pytest.mark.quarantine` を付与するだけで default run から除外される。CI は `backend-quarantine` ジョブ（`continue-on-error: true`）で実行され、失敗しても PR を block しない。
4. **quarantine からの復帰** — 連続 10 回 green の実績を confirm してから marker 削除、対応 PR に根拠を明記する。
5. **追跡の義務** — `flaky` / `quarantine` を付けるときは同時に追跡 Issue を起票する。塩漬けを許容しない。

#### 禁止事項

- 真の regression を flaky 扱いして隠蔽しない。rerun で救われた失敗は必ず原因調査する。
- Playwright の `retries` を test 単位で上書きして特定テストを無制限に retry しない。恒常的に失敗するテストは quarantine もしくは修正する。

---

## 9. ビルドと配布

### 9.1 開発時

```
Terminal 1: uv run lizystudio --reload      (FastAPI, port 8501)
Terminal 2: cd frontend && pnpm dev         (Vite dev, port 5173, proxy → 8501)
```

- フロントエンド開発は Vite の HMR で即時反映
- API 呼び出しは Vite の proxy で FastAPI に転送

### 9.2 プロダクションビルド

```bash
cd frontend && pnpm build    # → src/lizystudio/static/ に出力
uv build                     # → dist/ に wheel を生成
```

- `pnpm build` で Vite がフロントエンドをビルドし `src/lizystudio/static/` に配置
- `hatchling` が `artifacts = ["src/lizystudio/static/**"]` で wheel に含める
- `pip install lizystudio` 後、`lizystudio` コマンドで FastAPI が静的ファイルも配信

### 9.3 PyPI 配布

- 単一パッケージ `lizystudio` として配布
- ビルド済みフロントエンドを含む（ユーザーに Node.js 不要）

---

## 10. ディレクトリ構成

```
LizyStudio/
├── pyproject.toml
├── uv.lock
├── CLAUDE.md
├── BLUEPRINT.md
├── PLAN.md
├── HISTORY.md
├── README.md
├── LICENSE
├── .github/workflows/       # CI + Publish ワークフロー
├── frontend/
│   ├── package.json
│   ├── pnpm-lock.yaml
│   ├── vite.config.ts
│   ├── tsconfig.json
│   ├── biome.json
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── plotly.d.ts
│       ├── api/
│       │   ├── client.ts          # 共通 fetch ラッパー
│       │   ├── generated/         # openapi-typescript 生成型
│       │   │   └── schema.d.ts
│       │   ├── types.ts           # 生成型ベース + フロントエンド固有型
│       │   ├── workspace.ts       # Workspace / Data / Config API
│       │   ├── jobs.ts            # Jobs API
│       │   ├── inference.ts       # Inference API
│       │   ├── files.ts           # Files API
│       │   └── websocket.ts       # WebSocket クライアント
│       ├── components/
│       │   ├── layout/            # AppLayout, Sidebar
│       │   ├── ui/                # shadcn/ui コンポーネント
│       │   ├── shared/            # 画面横断の共有コンポーネント
│       │   ├── workspace/         # Workspace 画面コンポーネント
│       │   │   ├── DataPanel.tsx
│       │   │   ├── ConfigForm.tsx
│       │   │   ├── TuneTab.tsx
│       │   │   ├── ResultsPanel.tsx
│       │   │   ├── FoldDetailsSection.tsx
│       │   │   ├── TuneTrialsSection.tsx
│       │   │   ├── PlotSection.tsx
│       │   │   ├── CvSection.tsx
│       │   │   ├── SearchSpaceTable.tsx
│       │   │   ├── FileBrowser.tsx
│       │   │   └── ...
│       │   ├── jobs/              # Jobs 画面コンポーネント
│       │   │   ├── JobDetail.tsx
│       │   │   ├── CompletedContent.tsx
│       │   │   ├── ExportDialog.tsx
│       │   │   └── ...
│       │   └── inference/         # Inference 画面コンポーネント
│       │       ├── SetupPanel.tsx
│       │       ├── ResultsWithGT.tsx
│       │       ├── ResultsPredOnly.tsx
│       │       ├── PredictionsTable.tsx
│       │       └── ...
│       ├── hooks/                 # カスタムフック
│       ├── lib/                   # ユーティリティ (cn 等)
│       ├── test/                  # テストユーティリティ + MSW モック
│       └── pages/
│           ├── WorkspacePage.tsx   # 3パネル: Data / Model / Results
│           ├── JobsPage.tsx       # ジョブ一覧 + 詳細
│           └── InferencePage.tsx  # 2パネル: Setup / Results
├── src/lizystudio/
│   ├── __init__.py
│   ├── __main__.py
│   ├── _version.py
│   ├── cli.py
│   ├── server.py
│   ├── security.py            # パス検証・アップロード制限 (H-0038 他)
│   ├── metrics.py              # Prometheus メトリクス定義 (H-0065, H-0066)
│   ├── api/
│   │   ├── __init__.py
│   │   ├── workspace.py       # Workspace API (config, data, fit/tune)
│   │   ├── jobs.py            # Jobs API
│   │   ├── retune.py          # Re-tune / Resume / Lineage (H-0062)
│   │   ├── inference.py       # Inference API
│   │   ├── backends.py        # Backend API
│   │   ├── files.py           # Files API
│   │   ├── health.py          # Health API (H-0064)
│   │   ├── metrics_api.py     # /api/metrics Prometheus exposition (H-0065)
│   │   ├── models.py          # Pydantic リクエスト/レスポンスモデル
│   │   └── errors.py          # エラーハンドラ
│   ├── services/
│   │   ├── __init__.py
│   │   ├── workspace.py       # Workspace 揮発状態管理
│   │   ├── data.py            # データ読み込み・カラム分析
│   │   ├── jobs.py            # Job ライフサイクル + ディスク永続化
│   │   ├── training.py        # Fit/Tune スレッドオーケストレーション
│   │   ├── training_retune.py # Re-tune / Resume 実行 (H-0062)
│   │   ├── subprocess_runner.py # Fit/Tune サブプロセス実行 (H-0036)
│   │   ├── openmp_detect.py   # OpenMP ランタイム検出 (H-0036)
│   │   ├── inference.py       # 推論実行 + 永続化
│   │   └── export.py          # Model/Report/Code Export
│   ├── backends/
│   │   ├── __init__.py
│   │   ├── base.py            # BackendAdapter Protocol
│   │   ├── types.py           # 共通型 (FitSummary, PlotData, DataRef 等)
│   │   ├── registry.py        # Adapter 登録・取得
│   │   ├── lizyml/            # LizyML Adapter (mixin 分割)
│   │   │   ├── __init__.py
│   │   │   ├── adapter.py
│   │   │   ├── config_mixin.py
│   │   │   ├── config_compat.py
│   │   │   ├── lifecycle_mixin.py
│   │   │   ├── evaluation_mixin.py
│   │   │   ├── checkpoint_mixin.py  # H-0062 save/load checkpoint
│   │   │   ├── pickle_compat.py
│   │   │   └── serialization.py
│   │   ├── lizyml_ui_schema.py # LizyML UI メタデータ
│   │   ├── lizyml_constants.py # LizyML 定数
│   │   └── lizyml_metrics.py   # LizyML メトリック定義
│   └── ws/
│       ├── __init__.py
│       └── progress.py        # ジョブ進捗 WebSocket
├── tests/
│   ├── __init__.py
│   ├── test_api_workspace.py
│   ├── test_api_jobs.py
│   ├── test_api_inference.py
│   ├── test_services_jobs.py
│   └── test_backends_lizyml.py
└── .claude/skills/            # 実装手順スキル
    ├── api-design/
    ├── backend-adapter/
    ├── frontend-pages/
    ├── frontend-components/
    ├── services/
    ├── state-management/
    ├── build-and-deploy/
    ├── testing/
    ├── history-proposals/
    ├── git-workflow/
    ├── dev-environment/
    ├── release/
    ├── spec-update/
    ├── requirements-audit/
    └── ml-backend-spec-intake/
```

## 11. セキュリティ方針

LizyStudio は localhost 専用のデスクトップツールであるが、以下のセキュリティ方針を適用する。

### 11.1 YAML パース

- `yaml.safe_load` のみ使用する。`yaml.load` は**禁止**
- ユーザー提供の YAML/JSON はバックエンド（Pydantic）でバリデーション後に使用する

### 11.2 ファイルアップロード

- **拡張子��ェック**: `.csv`, `.tsv`, `.parquet` のみ許可
- **アップロードサイズ上限**: `MAX_UPLOAD_BYTES`（デフォルト 100MB）
- **メモリ使用量上限**: `LIZYSTUDIO_MAX_DF_MEMORY`（デフォルト 2GB）— Parquet 等の圧縮ファイルが展開後に大量メモリを消費するケースを防止（H-0038）
- **ファイル名サニタイズ**: `os.path.basename` + パストラ���ーサル防止（`validate_path_within`）
- pandas の `engine='c'` を推奨（eval 系の脆弱性回避）

### 11.3 入力バリデーション

- Config パッチのパスバリデー���ョン: 正規表現 `/^[a-zA-Z_]\w*(\.[a-zA-Z_]\w*)*$/`（H-0037）
- dunder (`__`) インジェクション防止: パッチパスに `__` を含む場合は拒否
- サーバーサイドファイルブラウザのパストラバーサル防止: `validate_path_within` による解決パスの検証

### 11.4 HTTP ヘッダー

本番モードで以下のヘッダーを付与する（H-0039）:

- `Content-Security-Policy`: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://localhost:* wss://localhost:*; img-src 'self' data: blob:; font-src 'self'`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

`connect-src` に `wss://localhost:*` を含めるのは、HTTPS リバースプロキシの背後で Studio を運用した場合に WebSocket が `wss://` にアップグレードされる構成を許容するため。

開発モード（`LIZYSTUDIO_RELOAD=1`）では CSP を緩和し、HMR（Hot Module Replacement）を許可する。

### 11.5 localhost 前提での制限緩和

以下はリモートアクセスが不要なため省略する。将来リモート対応時に追加すること:

- 認証・認可（Authentication / Authorization）
- CSRF トークン
- Rate limiting
- HTTPS 強制

### 11.6 Pickle 永続化と Re-tune (H-0062)

Phase B では `{jobs_dir}/{job_id}/model.pkl` に cloudpickle で Tune Job のモデル状態を保存する。pickle はコード実行を伴うため以下の前提を**明示的な信頼境界**として扱う:

- **書き込み権限**: `jobs_dir` 配下への書き込みは Studio プロセスのオーナーユーザーのみ。マルチユーザー環境で同一 `jobs_dir` を共有することは想定しない。同一マシンの別ユーザーが `model.pkl` を差し替えられる構成は権限昇格として扱う（OS レベルで `chmod 700 jobs_dir` を推奨）。
- **API 経路**: pickle ファイルは HTTP リクエスト経由でアップロード/参照されない。`POST /api/jobs/{id}/retune` と `POST /api/jobs/{id}/resume` は `job_id` をパスから受け取り、`validate_path_within` で `jobs_dir` 内に解決されることを保証してから、その配下の `model.pkl` を `cloudpickle.load()` する。
- **DoS 観点**: lineage tree / cascade delete の幅は無制限だが、子作成は per-parent 排他ロックで直列化されるため self-DoS のみが現実的なリスク。BLUEPRINT §11.5 と同じく、ローカル前提に基づき rate limiting は導入しない。
- **エラー情報**: `PARENT_LOCKED` / `PARENT_HAS_ACTIVE_CHILDREN` のレスポンスには他 child の `job_id` を含めるが、シングルユーザー前提のもと意図的な情報露出として扱う。

---

_Last reconciled: 2026-05-12 against develop @ 82d4ec3 (Issue #453). 2026-05-01 (@ ad4c581): P-0086 (config body) / P-0088 (`files_root`) / P-0089 (active-job lock + `WORKSPACE_LOCKED`) / P-0093 (WS terminal-replay) / P-0094 (perf baseline) / `JOB_CONFLICT` / `preflight_checkpoint_dir`。2026-05-12 (@ 82d4ec3): P-0099 (`paused` job state + state-machine invariants INV-1〜INV-7 + startup reconciliation v3-22a + `POST /jobs/{id}/pause`・`/unpause` + `WsPaused` message + `JOB_NOT_RUNNING`・`JOB_NOT_PAUSEABLE`・`JOB_NOT_PAUSED`) / P-0102 (reload restoration) / P-0103 (`LegacyFormatProtectionError` + `format-version-matrix` CI gate) / P-0104 (Tune workflow 整備) / P-0105 (Residuals kind selector) / P-0106 (metric-compat を `BackendCore` capability の裏へ) を反映。Tier 3 派生 doc（`docs/architecture.md` / `api.md` / `adapter-guide.md`）は #332 で同期済み。_
