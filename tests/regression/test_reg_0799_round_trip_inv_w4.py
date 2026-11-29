"""INV-W4 (P-0124): a same-task round trip through the view keeps Tune state.

For each state of probe 2 (the 11 states the UI writes through
``PUT /config`` plus one explicit ``direction`` that disagrees with the
metric), the frontend now caches the answer, which is the view. A later
edit outside ``tuning`` and ``task`` (measured with ``training.seed``) PUTs
that view back. ``GET /config``'s ``tuning``, the snapshot's
``tuning_overrides`` and ``user_set_paths`` must not change.

The two states INV-W4 excludes (an explicit ``direction`` that agrees with
the one derived for the stored task) are listed as strict xfails for
#799 root 2: one built through ``PUT /config/tuning-overrides`` (probe 2's
last row), one reached by a task change (probe 3).
"""

from __future__ import annotations

import copy
from typing import Any

import pytest
from fastapi.testclient import TestClient

pytestmark = pytest.mark.integration


def _defaults(client: TestClient, task: str = "binary") -> dict[str, Any]:
    res = client.get(f"/api/workspace/config/defaults?task={task}&target=y")
    assert res.status_code == 200, res.text
    return res.json()


def _get(client: TestClient) -> dict[str, Any]:
    res = client.get("/api/workspace/config")
    assert res.status_code == 200, res.text
    return res.json()


def _put(client: TestClient, body: dict[str, Any]) -> dict[str, Any]:
    res = client.put("/api/workspace/config", json=body)
    assert res.status_code == 200, res.text
    return res.json()["config"]


def _with_tuning(base: dict[str, Any], tuning: Any) -> dict[str, Any]:
    out = copy.deepcopy(base)
    out["tuning"] = tuning
    return out


def _with_seed(base: dict[str, Any], seed: int) -> dict[str, Any]:
    out = copy.deepcopy(base)
    out["training"] = {**(out.get("training") or {}), "seed": seed}
    return out


def _fingerprint(client: TestClient) -> dict[str, Any]:
    snapshot = client.get("/api/workspace/config/tuning-snapshot").json()
    return {
        "get_tuning": _get(client).get("tuning"),
        "overrides": snapshot["tuning_overrides"],
        "user_set_paths": sorted(
            snapshot["tuning_effective"].get("user_set_paths") or []
        ),
    }


def _space_edit(client: TestClient) -> tuple[str, dict[str, Any]]:
    """One catalog space entry with its upper bound doubled."""
    snapshot = client.get("/api/workspace/config/tuning-snapshot").json()
    space = snapshot["tuning_effective"]["space"]
    for key, entry in space.items():
        edited = copy.deepcopy(entry)
        for bound in ("high", "upper"):
            if isinstance(edited.get(bound), int | float) and not isinstance(
                edited.get(bound), bool
            ):
                edited[bound] = edited[bound] * 2
                return key, edited
    raise AssertionError(f"no numeric space entry to edit in {space!r}")


def _rows(key: str, entry: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {
        "n_trials_7": {"optuna": {"params": {"n_trials": 7}}},
        "timeout_120": {"optuna": {"params": {"timeout": 120}}},
        "timeout_null": {"optuna": {"params": {"timeout": None}}},
        "metric_auc": {"evaluation": {"metrics": ["auc"]}},
        "metrics_auc_logloss": {"evaluation": {"metrics": ["auc", "logloss"]}},
        "metric_precision_at_k_5": {
            "evaluation": {"metrics": [{"precision_at_k": {"k": 5}}]}
        },
        "metrics_empty": {"evaluation": {"metrics": []}},
        "space_edit": {"optuna": {"space": {key: entry}}},
        "space_explicit_empty": {"optuna": {"space": {}}},
        "re_tune_3_rounds": {"re_tune": {"n_rounds": 3}},
        "combo_n_trials_space_metric": {
            "optuna": {"params": {"n_trials": 9}, "space": {key: entry}},
            "evaluation": {"metrics": ["auc"]},
        },
        # Not written by the UI, reachable through PUT /config.
        "direction_maximize_disagreeing_logloss": {
            "optuna": {"params": {"direction": "maximize"}},
            "evaluation": {"metrics": ["logloss"]},
        },
    }


_ROW_NAMES = list(_rows("k", {}))


@pytest.mark.parametrize("row", _ROW_NAMES)
def test_view_round_trip_keeps_tune_state(client: TestClient, row: str) -> None:
    _put(client, _with_tuning(_defaults(client), None))
    key, entry = _space_edit(client)
    tuning = _rows(key, entry)[row]

    # State write, then the answer the frontend caches.
    _put(client, _with_tuning(_get(client), None))
    cached = _put(client, _with_tuning(_get(client), tuning))
    assert cached == _get(client)
    before = _fingerprint(client)

    # An edit outside tuning and task, replayed from the cached view.
    _put(client, _with_seed(cached, 5))
    assert _fingerprint(client) == before
    assert _get(client)["training"]["seed"] == 5


@pytest.mark.xfail(
    strict=True,
    reason="#799 root 2: an agreeing direction set through the overrides "
    "endpoint is dropped by the view's PUT (excluded from INV-W4)",
)
def test_overrides_endpoint_agreeing_direction_survives_round_trip(
    client: TestClient,
) -> None:
    _put(client, _with_tuning(_defaults(client), None))
    res = client.put(
        "/api/workspace/config/tuning-overrides",
        json={"direction": "maximize", "evaluation_metrics": ["auc"]},
    )
    assert res.status_code == 200, res.text
    before = _fingerprint(client)
    _put(client, _with_seed(_get(client), 5))
    assert _fingerprint(client) == before


@pytest.mark.xfail(
    strict=True,
    reason="#799 root 2: an explicit direction that a task change made agree "
    "with the derived one is dropped by the view's PUT (excluded from INV-W4)",
)
def test_direction_agreeing_after_a_task_change_survives_round_trip(
    client: TestClient,
) -> None:
    binary = _defaults(client, "binary")
    regression = {
        k: v for k, v in _defaults(client, "regression").items() if k != "tuning"
    }
    _put(client, _with_tuning(binary, None))
    _put(
        client, _with_tuning(binary, {"optuna": {"params": {"direction": "minimize"}}})
    )
    # Apply to Fit shape: the tuning key omitted, the task changed.
    cached = _put(client, regression)
    before = _fingerprint(client)
    assert before["user_set_paths"] == ["direction"]
    _put(client, _with_seed(cached, 5))
    assert _fingerprint(client) == before
