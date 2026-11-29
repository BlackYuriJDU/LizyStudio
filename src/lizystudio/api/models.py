"""Pydantic response models for OpenAPI schema generation (H-0043).

These models are used as ``response_model`` on FastAPI endpoints so that
openapi-typescript produces concrete TypeScript types instead of
``Record<string, unknown>``.

Models that may carry extra backend-specific fields use
``ConfigDict(extra="allow")`` to avoid validation errors while still
declaring the known fields.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

# --- Data ---


class DataRefResponse(BaseModel):
    model_config = ConfigDict(extra="allow")

    source_type: Literal["path", "upload"]
    path: str
    filename: str
    fingerprint: str
    shape: list[int]


class DataLoadResponse(BaseModel):
    model_config = ConfigDict(extra="allow")

    data_ref: DataRefResponse
    memory_usage_bytes: int


class ColumnInfoResponse(BaseModel):
    name: str
    dtype: str
    unique_count: int
    suggested_type: Literal["numeric", "categorical"]
    suggested_excluded: bool
    exclude_reason: Literal["id", "constant"] | None = None


class ColumnsResponseModel(BaseModel):
    target: str | None
    suggested_task: Literal["binary", "multiclass", "regression"] | None = None
    columns: list[ColumnInfoResponse]


class PreviewResponseModel(BaseModel):
    columns: list[str]
    data: list[dict[str, Any]]
    total_rows: int
    total_cols: int


class ValueCountResponse(BaseModel):
    value: str
    count: int


class ColumnStatsResponse(BaseModel):
    name: str
    dtype: str
    unique_count: int
    total_count: int
    null_count: int
    value_counts: list[ValueCountResponse]


class FoldInfoResponse(BaseModel):
    fold: int
    train_size: int
    valid_size: int


class SplitPreviewResponseModel(BaseModel):
    strategy: str
    n_splits: int
    folds: list[FoldInfoResponse]


# --- Workspace status ---


class StatusDataRef(BaseModel):
    """Subset of DataRef returned by GET /status."""

    filename: str
    shape: list[int]


class WorkspaceStatusResponse(BaseModel):
    has_data: bool
    has_config: bool
    has_result: bool
    data_ref: StatusDataRef | None = None
    current_job_id: str | None = None
    # P-0088 / Issue #256: expose the active files root so E2E harnesses
    # (and anyone else running automated traffic) can fingerprint the
    # backend env and bail out on mismatch instead of attacking a dev
    # server that will reject every /tmp path.
    files_root: str


# --- Config ---


class ValidationEntry(BaseModel):
    """One config validation entry (P-0100 severity contract, P-0110).

    The shape ``services.workspace.validate_config`` normalizes every
    backend and workspace-aware validator to. ``severity == "error"``
    blocks a save, Fit and Tune; ``"warning"`` / ``"info"`` only advise.
    """

    path: str
    message: str
    severity: Literal["error", "warning", "info"] = "error"
    suggested_fix: str | None = None


class ConfigUpdateResponse(BaseModel):
    """200 body of ``PUT /config`` and ``POST /config/upload`` (P-0110).

    A 200 means the config was saved (INV-API-1), so there is no
    ``saved`` flag. ``validation_errors`` holds only non-blocking
    entries (``severity`` ``"warning"`` / ``"info"``, P-0100); a blocking
    entry answers 422 :class:`ProblemDetails` instead.

    P-0124: ``config`` is the stored view, the same body the next
    ``GET /config`` returns, not the submitted input. ``validation_errors``
    is the result for the submitted input (the PUT body or the read file).
    """

    config: dict[str, Any]
    validation_errors: list[ValidationEntry]


class ProblemDetails(BaseModel):
    """RFC 9457 error body of the workspace endpoints (P-0110).

    Served as ``application/problem+json``. ``type`` is always
    ``about:blank`` (Decision Q2), so ``title`` is the HTTP reason
    phrase; ``code`` is the LizyStudio error code (BLUEPRINT §6.1).
    Every member is always sent; ``validation_errors`` is a list on
    ``VALIDATION_ERROR`` and null otherwise.
    """

    type: str = "about:blank"
    title: str
    status: int
    detail: str
    code: str
    details: dict[str, Any] = Field(default_factory=dict)
    validation_errors: list[ValidationEntry] | None = None


class LegacyErrorBody(BaseModel):
    """The ``error`` member of :class:`LegacyErrorEnvelope`."""

    code: str
    message: str
    details: dict[str, Any] = Field(default_factory=dict)


class LegacyErrorEnvelope(BaseModel):
    """The pre-P-0110 ``{"error": {code, message, details}}`` body.

    Still served as ``application/json`` by every router outside
    ``/api/workspace``, and on every path for a request body that fails
    to parse (FastAPI ``RequestValidationError``, INV-API-4).
    """

    error: LegacyErrorBody


_PROBLEM_DESCRIPTIONS: dict[int, str] = {
    400: "Request refused (RFC 9457 Problem Details)",
    409: "Conflict, e.g. WORKSPACE_LOCKED or JOB_CONFLICT (RFC 9457 Problem Details)",
    422: (
        "Blocking config validation: application/problem+json VALIDATION_ERROR "
        "with validation_errors (RFC 9457 Problem Details). A request body "
        "that fails to parse answers application/json with the legacy error "
        "envelope instead."
    ),
}

_PROBLEM_REF = {"$ref": "#/components/schemas/ProblemDetails"}
_LEGACY_REF = {"$ref": "#/components/schemas/LegacyErrorEnvelope"}


def problem_responses(*status_codes: int) -> dict[int | str, dict[str, Any]]:
    """OpenAPI ``responses`` entries for a workspace route's error bodies (P-0110).

    Each entry points at the ``ProblemDetails`` component under the
    ``application/problem+json`` media type. A 422 also lists the
    ``LegacyErrorEnvelope`` under ``application/json``: a request body
    that fails to parse answers that way on these routes too. Both
    components are registered by ``server._install_ws_message_schema``'s
    OpenAPI hook, because a ``responses`` entry with a ``model`` would be
    filed under ``application/json`` only.
    """
    responses: dict[int | str, dict[str, Any]] = {}
    for code in status_codes:
        content: dict[str, Any] = {"application/problem+json": {"schema": _PROBLEM_REF}}
        if code == 422:
            content["application/json"] = {"schema": _LEGACY_REF}
        responses[code] = {
            "description": _PROBLEM_DESCRIPTIONS[code],
            "content": content,
        }
    return responses


class ConfigPatchResponse(BaseModel):
    """200 body of ``PATCH /config``.

    P-0124: ``config`` is the stored view, the same body the next
    ``GET /config`` returns.
    """

    config: dict[str, Any]


class ValidationResponse(BaseModel):
    valid: bool
    errors: list[dict[str, Any]]


# --- Tune intent/effective split (P-0109 PR-4a) ---


class TuningSnapshotResponse(BaseModel):
    """Response for ``GET /api/workspace/config/tuning-snapshot``.

    The triple the frontend Tune tab consumes to render its rows
    without racing on the WriteFunnel write path (P-0109 PR-5 deletes
    the three useEffects that compose the legacy seed-then-edit flow).

    * ``tuning_effective`` — the catalog defaults merged with the user's
      currently-persisted sparse intent. ``user_set_paths`` carries the
      provenance the Tune-tab "modified" badge renders against (PR-6c).
    * ``tuning_defaults`` — the pure backend catalog defaults for the
      current task. Useful as the "reset" reference point in the UI.
    * ``tuning_overrides`` — the persisted sparse intent (PR-6c). The
      frontend uses this to compute a merged body for ``PUT
      /config/tuning-overrides`` without re-deriving overrides from
      ``user_set_paths``.

    All three sides are returned as plain dicts so the frontend can
    consume them with the existing openapi-typescript-generated types —
    without importing backend-side Pydantic / dataclass shapes.
    """

    model_config = ConfigDict(extra="allow")

    tuning_effective: dict[str, Any]
    tuning_defaults: dict[str, Any]
    tuning_overrides: dict[str, Any]


class TuningOverridesUpdateResponse(BaseModel):
    """Response for ``PUT /api/workspace/config/tuning-overrides``.

    Echoes the resulting effective config so the caller can refresh its
    local Tune-tab state in a single round-trip.
    """

    model_config = ConfigDict(extra="allow")

    tuning_effective: dict[str, Any]


# --- Jobs ---


class JobStartResponse(BaseModel):
    job_id: str


class WorkspaceFitRequest(BaseModel):
    """Request body for ``POST /api/workspace/fit`` (P-0086, Issue #251).

    When ``config`` is provided it overwrites ``ws.config`` atomically at
    fit time, closing the race window between an in-flight ``PUT /config``
    and the subsequent ``POST /fit``. The UI sends the latest merged
    config here so user edits (e.g. an Exclude toggle) are guaranteed to
    be reflected in the fitted model regardless of PUT timing.

    When omitted, the endpoint falls back to the current ``ws.config``
    for backward compatibility with callers that still use the old
    PUT-then-POST flow (curl, external clients, legacy E2E).
    """

    model_config = ConfigDict(extra="forbid")

    config: dict[str, Any] | None = None


class WorkspaceTuneRequest(BaseModel):
    """Request body for ``POST /api/workspace/tune`` (P-0086, Issue #251).

    Mirrors :class:`WorkspaceFitRequest`. Tuning-specific defaults are
    still injected inside the endpoint after the body.config is applied.
    """

    model_config = ConfigDict(extra="forbid")

    config: dict[str, Any] | None = None


class FitResultResponse(BaseModel):
    """Training result summary (mirror of :class:`FitSummary`).

    ``metrics`` is a backend-dependent nested mapping (e.g. LizyML emits
    ``{"raw": {"oof": {...}}, "formatted": [...]}``). ``extra='allow'``
    keeps forward-compatibility for additional backend-specific keys.
    """

    model_config = ConfigDict(extra="allow")

    metrics: dict[str, Any]
    fold_count: int
    params: list[dict[str, Any]]


class TuneResultResponse(BaseModel):
    """Hyperparameter tuning summary (mirror of :class:`TuningSummary`).

    The multi-round re-tune path (H-0061) populates ``rounds`` and
    ``boundary_report``; legacy single-round tuning leaves them ``None``.
    """

    model_config = ConfigDict(extra="allow")

    best_params: dict[str, Any]
    best_score: float
    trials: list[dict[str, Any]]
    metric_name: str
    direction: str
    rounds: list[dict[str, Any]] | None = None
    boundary_report: dict[str, Any] | None = None


class JobSummaryResponse(BaseModel):
    """Metadata row returned by ``GET /api/jobs``.

    All optional fields are declared ``X | None = None`` (required with a
    null default) so generated TypeScript types expose them as
    ``key: T | null`` rather than ``key?: T | null``, matching the actual
    response shape — :func:`_job_summary` always populates every key.
    """

    job_id: str
    # P-0099 v3-20a: ``paused`` joins the existing five statuses for
    # R-1.4 (Tune long-run resumability, Issue #360). Legal transitions
    # are pinned in ``tests/regression/test_inv_state_machine.py``.
    status: Literal[
        "pending",
        "running",
        "completed",
        "failed",
        "cancelled",
        "paused",
    ]
    backend_name: str
    job_type: Literal["fit", "tune"]
    created_at: str
    completed_at: str | None = None
    error: str | None = None
    model_name: str = ""
    primary_score: float | None = None
    # H-0062 lineage: null for root jobs, set for Re-tune / Resume children.
    parent_job_id: str | None = None


class JobDetailResponse(JobSummaryResponse):
    """Full job payload returned by ``GET /api/jobs/{job_id}``.

    ``fit_result`` / ``tune_result`` use concrete Pydantic models so the
    generated TS types declare ``metrics``, ``fold_count``, ``best_params``
    etc. instead of :code:`Record<string, unknown>`.
    """

    config: dict[str, Any] | None = None
    fit_result: FitResultResponse | None = None
    tune_result: TuneResultResponse | None = None
    # P-0117 D4: the distinct backend warnings the job raised (message text
    # only, at most 50; ``[]`` for a job written before the field).
    # ``get_job`` always fills it; the default keeps the field additive for
    # clients (and the frontend's JobDetail fixtures) that predate it.
    warnings: list[str] = Field(default_factory=list)


class PlotResponseModel(BaseModel):
    plotly_json: str


# --- Job lifecycle / actions (H-0085, Issue #236) ---


class JobLogResponse(BaseModel):
    """GET /api/jobs/{job_id}/log."""

    log: str


class CancelJobResponse(BaseModel):
    """POST /api/jobs/{job_id}/cancel."""

    status: str


class PauseJobResponse(BaseModel):
    """POST /api/jobs/{job_id}/pause (P-0099 v3-20d, R-1.4)."""

    status: str


class UnpauseJobResponse(BaseModel):
    """POST /api/jobs/{job_id}/unpause (P-0099 v3-20d, R-1.4)."""

    status: str
    job_id: str


class DeleteJobResponse(BaseModel):
    """DELETE /api/jobs/{job_id}."""

    status: str
    # Present when cascade=true was passed; plain delete returns the target id.
    removed_job_ids: list[str] | None = None


class ExportJobResponse(BaseModel):
    """POST /api/jobs/{job_id}/export."""

    exported_path: str
    export_type: str


class ExportCodeResponse(BaseModel):
    """GET /api/jobs/{job_id}/export-code."""

    code: str
    filename: str


class RetuneJobResponse(BaseModel):
    """POST /api/jobs/{job_id}/retune and /resume.

    Both endpoints return the child job id and its parent reference.
    """

    job_id: str
    parent_job_id: str


class LineageNodeResponse(BaseModel):
    """Node in the lineage tree (H-0062). Self-referential — children
    are declared via ``model_rebuild`` below because BaseModel forward-
    references within the same module need an explicit rebuild call in
    Python versions pydantic targets."""

    job_id: str
    status: str
    job_type: str
    # Concrete type resolved after class body (see ``model_rebuild`` call).
    children: list[LineageNodeResponse]
    truncated: bool | None = None


LineageNodeResponse.model_rebuild()


class LineageResponse(BaseModel):
    """GET /api/jobs/{job_id}/lineage."""

    tree: LineageNodeResponse


# --- Backends ---


class BackendInfoResponse(BaseModel):
    name: str
    version: str


# --- Inference (C-2) ---


class InferenceRunResponse(BaseModel):
    """Response from ``POST /api/inference/run``."""

    inf_id: str
    job_id: str


class InferenceUploadResponse(BaseModel):
    """Response from ``POST /api/inference/upload``."""

    upload_path: str
    filename: str


class InferenceDataRefResponse(BaseModel):
    """DataRef embedded inside :class:`InferenceRecordResponse`.

    Uses ``extra='allow'`` so fields like ``mtime`` that the backend
    may record on uploads still round-trip without validation errors.
    """

    model_config = ConfigDict(extra="allow")

    source_type: Literal["path", "upload"]
    path: str
    filename: str
    fingerprint: str
    shape: list[int]


class InferenceRecordResponse(BaseModel):
    """Persisted inference record (history entry / GET by id)."""

    inf_id: str
    job_id: str
    data_ref: InferenceDataRefResponse
    has_ground_truth: bool
    created_at: str
    row_count: int
    warnings: list[str]


class PredictionsResponse(BaseModel):
    """Paginated predictions table returned by ``/predictions``."""

    columns: list[str]
    data: list[dict[str, Any]]
    total_rows: int


class InferenceMetricsResponse(BaseModel):
    """Inference metrics — regression vs. classification share one shape.

    The exact metric set is backend- and task-dependent. The known keys
    emitted by :func:`lizystudio.services.inference.evaluate_predictions`
    are declared here so the generated TypeScript type exposes concrete
    fields, while ``extra='allow'`` keeps forward-compatibility when a
    backend adds a new metric (e.g. ``f1`` for multiclass).  All fields
    are optional because no single task emits every one of them.
    """

    model_config = ConfigDict(extra="allow")

    # Regression
    mae: float | None = None
    rmse: float | None = None
    # Classification (binary / multiclass)
    accuracy: float | None = None
    auc: float | None = None
    logloss: float | None = None


class ComparisonGroupStats(BaseModel):
    """Summary statistics for one inference run in a comparison.

    Optional keys (``median`` for regression, ``positive_pct`` for
    binary classification) appear only when the task warrants them —
    ``extra='allow'`` lets them flow through without validation errors.
    """

    model_config = ConfigDict(extra="allow")

    mean: float
    std: float
    min: float
    max: float
    count: int


class ComparisonStatsResponse(BaseModel):
    """Response from ``GET /api/inference/{inf_id}/comparison/{other_inf_id}``."""

    model_config = ConfigDict(extra="allow")

    current: ComparisonGroupStats
    other: ComparisonGroupStats
    current_proba: ComparisonGroupStats | None = None
    other_proba: ComparisonGroupStats | None = None


# --- UI Schema (H-0026 / C-5) ---


class UiSection(BaseModel):
    """Top-level section in the config editor (Model / Training / ...)."""

    key: str
    title: str


class ParameterHintResponse(BaseModel):
    """Label/step/default metadata for a single config parameter.

    ``default`` is backend-dependent — scalar, list, or task-keyed dict —
    so it is typed as ``Any`` rather than narrowed.
    """

    model_config = ConfigDict(extra="allow")

    key: str
    label: str
    kind: str
    step: float | None = None
    default: Any | None = None
    description: str | None = None


class SearchSpaceRangeDefault(BaseModel):
    """Default ``range`` mode values for a tunable parameter."""

    low: float
    high: float
    log: bool


class SearchSpaceCatalogEntryResponse(BaseModel):
    """One entry in ``search_space_catalog`` — a tunable parameter.

    ``default``/``default_choices`` are heterogeneous (boolean, number,
    string) so they stay typed as ``Any``.
    """

    model_config = ConfigDict(extra="allow")

    key: str
    title: str
    paramType: str
    modes: list[str]
    group: str | None = None
    default: Any | None = None
    default_mode: Literal["fixed", "range", "choice"] | None = None
    default_range: SearchSpaceRangeDefault | None = None
    default_choices: list[Any] | None = None


class UiCapabilitiesTune(BaseModel):
    """Backend capability flags for the Tune tab."""

    allow_empty_space: bool


class UiCapabilities(BaseModel):
    """Backend-declared capabilities consumed by the Workspace UI."""

    model_config = ConfigDict(extra="allow")

    cv_strategies: list[str]
    tune: UiCapabilitiesTune
    cv_strategy_fields: dict[str, list[str]] | None = None
    cv_defaults: dict[str, Any] | None = None
    cv_default_strategy: dict[str, str] | None = None


class UiSchemaResponse(BaseModel):
    """Response from ``GET /api/backends/ui-schema`` (H-0026).

    Mirrors the dict produced by :func:`build_ui_schema` in
    ``backends/lizyml_ui_schema.py``. Frontend re-exports this type via
    the generated ``schema.d.ts`` so the 3-way drift between backend
    dict / OpenAPI / ``frontend/src/api/types.ts`` is eliminated (C-5).
    """

    model_config = ConfigDict(extra="allow")

    sections: list[UiSection]
    # ``option_sets`` is a heterogeneous map. ``objective`` / ``eval_metric``
    # are ``{task: [name, ...]}``; ``metric`` (P-0104 Wave 3.1b) is the
    # nested ``{task: {"native": [...], "feval": [...]}}`` shape sourced
    # from ``LGBMProvider.metric_choices(task)``. The ``model_metric`` key
    # was removed in Wave 3.1b (Q3 — folded into ``metric``).
    option_sets: dict[str, dict[str, list[str] | dict[str, list[str]]]]
    metric_direction: dict[str, dict[str, str]] | None = None
    # P-0104 Wave 3.1a / Issue #461: ``{task: {param: {"min": ..., "max": ...}}}``
    # straight from LizyML ``LGBMProvider.parameter_bounds(task)``. Keys use
    # LizyML's canonical parameter names (``early_stopping_rounds``); the
    # frontend maps the dotted ``search_space_catalog`` key onto it.
    parameter_bounds: dict[str, dict[str, dict[str, float]]] | None = None
    parameter_hints: list[ParameterHintResponse]
    search_space_catalog: list[SearchSpaceCatalogEntryResponse]
    step_map: dict[str, float]
    conditional_visibility: dict[str, dict[str, Any]]
    defaults: dict[str, dict[str, Any]]
    inner_valid_options: list[str]
    n_trials_presets: list[int] | None = None
    capabilities: UiCapabilities | None = None
    calibration_methods: list[str] | None = None
    additional_params: list[str] | None = None
    special_search_space_fields: dict[str, str] | None = None
