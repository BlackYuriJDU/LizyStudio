"""P-0122 / P-0124: the Re-tune write rule, end to end through Tune jobs.

The rule (``absorb_legacy_tuning``): a body with no ``tuning`` key keeps the
overrides and the stored dict ``re_tune``; a body with a ``tuning`` key
replaces the overrides, and ``re_tune`` takes the block's value, dropped when
it is not a dict. ``PUT /config`` and the body of ``POST /fit`` / ``/tune``
follow the same rule. Each case runs the Tune and asserts the job completed
with the number of rounds it actually ran.

The frontend halves (preset load / undo adding ``tuning: null``, the cache
holding the answer) are pinned in Vitest; here the server receives the
bodies those writers send.
"""

from __future__ import annotations

import copy
import csv
import time
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient

pytestmark = pytest.mark.integration

RE_TUNE_3 = {"n_rounds": 3, "n_trials": 1}
RE_TUNE_2 = {"n_rounds": 2, "n_trials": 1}


def _load_data(client: TestClient, tmp_path: Path) -> None:
    csv_path = tmp_path / "train.csv"
    with csv_path.open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["id", "age", "x2", "target"])
        for i in range(60):
            writer.writerow([i, 20 + (i % 37), (i * 7) % 11, i % 2])
    r = client.post("/api/workspace/data/path", json={"path": str(csv_path)})
    assert r.status_code == 200, r.text


def _defaults(client: TestClient) -> dict[str, Any]:
    r = client.get("/api/workspace/config/defaults?task=binary&target=target")
    assert r.status_code == 200, r.text
    return r.json()


def _get(client: TestClient) -> dict[str, Any]:
    r = client.get("/api/workspace/config")
    assert r.status_code == 200, r.text
    return r.json()


def _put(client: TestClient, body: dict[str, Any]) -> dict[str, Any]:
    r = client.put("/api/workspace/config", json=body)
    assert r.status_code == 200, r.text
    return r.json()["config"]


def _re_tune(view: dict[str, Any]) -> Any:
    return (view.get("tuning") or {}).get("re_tune")


def _seed_on(client: TestClient, tmp_path: Path) -> dict[str, Any]:
    """Stored ``re_tune`` (3 rounds) plus overrides (2 trials), as the Tune tab
    writes them; returns the answer the frontend caches."""
    _load_data(client, tmp_path)
    cfg = _defaults(client)
    cfg["tuning"] = {
        "optuna": {"params": {"n_trials": 2, "timeout": None}},
        "evaluation": {"metrics": ["auc"]},
        "re_tune": RE_TUNE_3,
    }
    answer = _put(client, cfg)
    assert _re_tune(answer) == RE_TUNE_3
    assert answer == _get(client)
    return answer


def _wait_terminal(client: TestClient, job_id: str, timeout: float = 180.0) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        job = client.get(f"/api/jobs/{job_id}").json()
        if job["status"] in ("completed", "failed", "cancelled"):
            return job
        time.sleep(0.2)
    raise AssertionError(f"job {job_id} did not finish within {timeout}s")


def _rounds_run(job: dict[str, Any]) -> int:
    assert job["status"] == "completed", job.get("error")
    rounds = job["tune_result"]["rounds"]
    # A single-round Tune reports no round list.
    return 1 if not rounds else len(rounds)


def _start(client: TestClient, kind: str, body: dict[str, Any] | None) -> str:
    payload = None if body is None else {"config": body}
    r = client.post(f"/api/workspace/{kind}", json=payload)
    assert r.status_code == 200, r.text
    return str(r.json()["job_id"])


def _tune_rounds(client: TestClient, body: dict[str, Any] | None = None) -> int:
    job_id = _start(client, "tune", body)
    return _rounds_run(_wait_terminal(client, job_id))


def _job_config(client: TestClient, job_id: str) -> dict[str, Any]:
    r = client.get(f"/api/jobs/{job_id}/config")
    assert r.status_code == 200, r.text
    return r.json()


def _body(view: dict[str, Any], variant: str) -> dict[str, Any]:
    body = copy.deepcopy(view)
    if variant == "tuning_absent":
        body.pop("tuning", None)
    elif variant == "tuning_null":
        body["tuning"] = None
    elif variant == "re_tune_null":
        body["tuning"] = {**(body.get("tuning") or {}), "re_tune": None}
    elif variant == "other_dict":
        body["tuning"] = {**(body.get("tuning") or {}), "re_tune": RE_TUNE_2}
    else:  # pragma: no cover - closed parametrization
        raise AssertionError(variant)
    return body


# (variant, expected stored re_tune, expected rounds)
_MATRIX = [
    ("tuning_absent", RE_TUNE_3, 3),
    ("tuning_null", None, 1),
    ("re_tune_null", None, 1),
    ("other_dict", RE_TUNE_2, 2),
]


@pytest.mark.parametrize("route", ["put", "fit", "tune"])
@pytest.mark.parametrize(("variant", "expected", "rounds"), _MATRIX)
def test_write_rule_reaches_the_tune(
    client: TestClient,
    tmp_path: Path,
    route: str,
    variant: str,
    expected: dict[str, Any] | None,
    rounds: int,
) -> None:
    view = _seed_on(client, tmp_path)
    body = _body(view, variant)
    if route == "put":
        _put(client, body)
        assert _re_tune(_get(client)) == expected
        assert _tune_rounds(client) == rounds
    elif route == "fit":
        fit = _wait_terminal(client, _start(client, "fit", body))
        assert fit["status"] == "completed", fit.get("error")
        assert _re_tune(_get(client)) == expected
        assert _tune_rounds(client) == rounds
    else:
        job_id = _start(client, "tune", body)
        assert _re_tune(_get(client)) == expected
        assert _job_config(client, job_id)["tuning"].get("re_tune") == expected
        assert _rounds_run(_wait_terminal(client, job_id)) == rounds


def test_body_less_tune_runs_the_stored_rounds(
    client: TestClient, tmp_path: Path
) -> None:
    _seed_on(client, tmp_path)
    assert _tune_rounds(client) == 3


def test_retune_stays_visible_through_a_fit_edit_and_reaches_the_tune(
    client: TestClient, tmp_path: Path
) -> None:
    """P-0124 bound criterion: Re-tune ON stays ON in the answer and GET."""
    answer = _seed_on(client, tmp_path)
    # A Fit-tab edit replays the cached answer with one field changed.
    edited = copy.deepcopy(answer)
    edited["training"] = {**(edited.get("training") or {}), "seed": 9}
    answer = _put(client, edited)
    assert _re_tune(answer) == RE_TUNE_3
    assert answer == _get(client)
    job_id = _start(client, "tune", _get(client))
    assert _job_config(client, job_id)["tuning"]["re_tune"] == RE_TUNE_3
    assert _rounds_run(_wait_terminal(client, job_id)) == 3


def _apply_to_fit_body(client: TestClient, job_id: str) -> dict[str, Any]:
    """``buildFitConfig``: the job's config without ``tuning``."""
    job_config = _job_config(client, job_id)
    return {k: v for k, v in job_config.items() if k != "tuning"}


def test_apply_to_fit_keeps_retune_on(client: TestClient, tmp_path: Path) -> None:
    _seed_on(client, tmp_path)
    job_id = _start(client, "tune", _get(client))
    assert _rounds_run(_wait_terminal(client, job_id)) == 3

    answer = _put(client, _apply_to_fit_body(client, job_id))
    assert _re_tune(answer) == RE_TUNE_3
    assert answer == _get(client)

    # The next Tune-tab edit is built from that cached answer.
    tune_edit = copy.deepcopy(answer)
    tune_edit["tuning"]["optuna"]["params"]["n_trials"] = 1
    assert tune_edit["tuning"]["re_tune"] == RE_TUNE_3
    _put(client, tune_edit)
    assert _tune_rounds(client) == 3


def test_apply_to_fit_after_retune_off_runs_one_round(
    client: TestClient, tmp_path: Path
) -> None:
    view = _seed_on(client, tmp_path)
    job_id = _start(client, "tune", view)
    _wait_terminal(client, job_id)
    _put(client, _body(_get(client), "re_tune_null"))

    answer = _put(client, _apply_to_fit_body(client, job_id))
    assert _re_tune(answer) is None
    assert _tune_rounds(client) == 1


def test_apply_to_fit_keeps_an_imported_retune(
    client: TestClient, tmp_path: Path
) -> None:
    """The imported value (2 rounds) survives, not the completed job's 3."""
    view = _seed_on(client, tmp_path)
    job_id = _start(client, "tune", view)
    assert _rounds_run(_wait_terminal(client, job_id)) == 3

    imported = copy.deepcopy(view)
    imported["tuning"]["re_tune"] = RE_TUNE_2
    r = client.post(
        "/api/workspace/config/upload",
        files={"file": ("c.yaml", yaml.safe_dump(imported).encode())},
    )
    assert r.status_code == 200, r.text
    assert _re_tune(r.json()["config"]) == RE_TUNE_2

    answer = _put(client, _apply_to_fit_body(client, job_id))
    assert _re_tune(answer) == RE_TUNE_2
    assert _tune_rounds(client) == 2


def _n_trials(view: dict[str, Any]) -> Any:
    tuning = view.get("tuning") or {}
    return ((tuning.get("optuna") or {}).get("params") or {}).get("n_trials")


def _snapshot_n_trials(client: TestClient) -> Any:
    snapshot = client.get("/api/workspace/config/tuning-snapshot").json()
    return snapshot["tuning_effective"]["n_trials"]


def _with_n_trials(view: dict[str, Any], n: int) -> dict[str, Any]:
    body = copy.deepcopy(view)
    body["tuning"] = {
        **(body.get("tuning") or {}),
        "optuna": {"params": {"n_trials": n}},
    }
    return body


def _off_if_absent(entry: dict[str, Any]) -> dict[str, Any]:
    """What preset load and undo / redo send (P-0122 change 2)."""
    return entry if "tuning" in entry else {**entry, "tuning": None}


def test_reset_survives_undo_and_preset_replay(client: TestClient) -> None:
    """P-0124 bound criterion: the Tune reset survives undo and preset load."""
    old_preset = {**_defaults(client), "tuning": {}}
    first = _put(client, _off_if_absent(old_preset))
    assert "tuning" not in first  # the history entry the answer gives

    _put(client, _with_n_trials(first, 7))
    assert _n_trials(_get(client)) == 7
    # Undo sends the previous entry, which has no tuning key.
    _put(client, _off_if_absent(first))
    assert _n_trials(_get(client)) is None
    assert _snapshot_n_trials(client) == 50

    # Save a preset right after (the cached view) and replay it.
    saved_preset = _get(client)
    assert "tuning" not in saved_preset
    _put(client, _with_n_trials(saved_preset, 7))
    assert _n_trials(_get(client)) == 7
    _put(client, _off_if_absent(saved_preset))
    assert _n_trials(_get(client)) is None
    assert _snapshot_n_trials(client) == 50
