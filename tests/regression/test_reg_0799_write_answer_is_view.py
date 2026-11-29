"""Issue #799 root 1 (P-0124): a config write must answer with the stored view.

``GET /config`` returns ``get_legacy_config_view`` (stored config plus a
sparse ``tuning`` block synthesised from the tuning overrides).  Before the
fix the write routes answered with the request body (PUT, upload) or the raw
stored config (PATCH), so the frontend cached something the server would not
return.

INV-W1: a 2xx of ``PUT /config``, ``PATCH /config`` or ``POST /config/upload``
answers ``config`` equal to the next ``GET /config`` (no write in between).
"""

from __future__ import annotations

import copy
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from httpx import Response

pytestmark = pytest.mark.integration


def _defaults(client: TestClient) -> dict[str, Any]:
    res = client.get("/api/workspace/config/defaults?task=binary&target=y")
    assert res.status_code == 200
    return res.json()


def _with_tuning(client: TestClient, tuning: Any) -> dict[str, Any]:
    body = copy.deepcopy(_defaults(client))
    body["tuning"] = tuning
    return body


def _without_tuning(client: TestClient) -> dict[str, Any]:
    return {k: v for k, v in _defaults(client).items() if k != "tuning"}


def _get(client: TestClient) -> dict[str, Any]:
    res = client.get("/api/workspace/config")
    assert res.status_code == 200, res.text
    return res.json()


def _put_ok(client: TestClient, body: dict[str, Any]) -> dict[str, Any]:
    res = client.put("/api/workspace/config", json=body)
    assert res.status_code == 200, res.text
    return res.json()


def _upload(client: TestClient, body: dict[str, Any]) -> Response:
    payload = yaml.safe_dump(body).encode()
    return client.post(
        "/api/workspace/config/upload", files={"file": ("c.yaml", payload)}
    )


def _n_trials(view: dict[str, Any]) -> Any:
    tuning = view.get("tuning") or {}
    return ((tuning.get("optuna") or {}).get("params") or {}).get("n_trials")


# --------------------------------------------------------------------------
# The four reproductions of f3e9e51 (strict xfail before the fix).
# --------------------------------------------------------------------------


def _put_empty_tuning(client: TestClient) -> Response:
    # An empty tuning block is absorbed into overrides; the view omits it.
    return client.put("/api/workspace/config", json=_with_tuning(client, {}))


def _put_derived_direction(client: TestClient) -> Response:
    # The metric-derived direction is dropped on absorb (P-0116 D5), so the
    # view lacks it while the body carries it.
    tuning = {"optuna": {"params": {"direction": "maximize", "n_trials": 7}}}
    return client.put("/api/workspace/config", json=_with_tuning(client, tuning))


def _patch_after_override(client: TestClient) -> Response:
    # The stored config holds no tuning; the view adds it from the overrides.
    tuning = {"optuna": {"params": {"n_trials": 7}}}
    _put_ok(client, _with_tuning(client, tuning))
    ops = [{"op": "set", "path": "training.seed", "value": 5}]
    return client.patch("/api/workspace/config", json={"ops": ops})


def _upload_after_override(client: TestClient) -> Response:
    # Upload keeps ``tuning`` in the stored config, while the view takes it
    # from the (older) overrides.
    first = {"optuna": {"params": {"n_trials": 7}}}
    _put_ok(client, _with_tuning(client, first))
    return _upload(
        client, _with_tuning(client, {"optuna": {"params": {"n_trials": 11}}})
    )


def _check_no_tuning(answered: dict[str, Any]) -> None:
    assert "tuning" not in answered


def _check_no_direction(answered: dict[str, Any]) -> None:
    params = answered["tuning"]["optuna"]["params"]
    assert "direction" not in params
    assert params["n_trials"] == 7


def _check_patch(answered: dict[str, Any]) -> None:
    assert _n_trials(answered) == 7
    assert answered["training"]["seed"] == 5


def _check_upload(answered: dict[str, Any]) -> None:
    """The answer says 7, not the uploaded 11.

    This exposes #799 root 2 (upload writes the raw ``tuning`` block while
    the overrides keep 7); it does not fix it.
    """
    assert _n_trials(answered) == 7


_CASES: list[
    tuple[str, Callable[[TestClient], Response], Callable[[dict[str, Any]], None]]
] = [
    ("put_empty_tuning", _put_empty_tuning, _check_no_tuning),
    ("put_derived_direction", _put_derived_direction, _check_no_direction),
    ("patch_after_override", _patch_after_override, _check_patch),
    ("upload_after_override", _upload_after_override, _check_upload),
]


@pytest.mark.parametrize(
    ("write", "check"),
    [pytest.param(fn, chk, id=name) for name, fn, chk in _CASES],
)
def test_write_answer_config_equals_next_get(
    client: TestClient,
    write: Callable[[TestClient], Response],
    check: Callable[[dict[str, Any]], None],
) -> None:
    res = write(client)
    assert res.status_code == 200, res.text
    answered = res.json()["config"]
    assert answered == _get(client)
    check(answered)


# --------------------------------------------------------------------------
# Table-driven INV-W1 over the three routes.
# --------------------------------------------------------------------------

_RE_TUNE = {"n_rounds": 3, "n_trials": 1}


def _overrides_none(client: TestClient) -> None:
    # A fresh workspace: a PUT without ``tuning`` leaves the overrides None.
    _put_ok(client, _without_tuning(client))


def _overrides_empty(client: TestClient) -> None:
    _put_ok(client, _with_tuning(client, None))


def _overrides_set(client: TestClient) -> None:
    _put_ok(client, _with_tuning(client, {"optuna": {"params": {"n_trials": 7}}}))


_OVERRIDE_STATES: dict[str, Callable[[TestClient], None]] = {
    "overrides_none": _overrides_none,
    "overrides_empty": _overrides_empty,
    "overrides_set": _overrides_set,
}

_ABSENT = object()

_PUT_TUNING_BODIES: dict[str, Any] = {
    "tuning_absent": _ABSENT,
    "tuning_null": None,
    "tuning_empty": {},
    "tuning_re_tune": {
        "optuna": {"params": {"n_trials": 9}},
        "re_tune": _RE_TUNE,
    },
    "tuning_derived_direction": {
        "optuna": {"params": {"direction": "maximize", "n_trials": 9}}
    },
}


@pytest.mark.parametrize("state", list(_OVERRIDE_STATES))
@pytest.mark.parametrize("tuning_name", list(_PUT_TUNING_BODIES))
def test_put_answer_is_the_next_get(
    client: TestClient, state: str, tuning_name: str
) -> None:
    _OVERRIDE_STATES[state](client)
    tuning = _PUT_TUNING_BODIES[tuning_name]
    body = (
        _without_tuning(client) if tuning is _ABSENT else _with_tuning(client, tuning)
    )
    res = client.put("/api/workspace/config", json=body)
    assert res.status_code == 200, res.text
    answered = res.json()["config"]
    assert answered == _get(client)
    # The closed difference: every key but ``tuning`` is the body's.
    assert {k: v for k, v in answered.items() if k != "tuning"} == {
        k: v for k, v in body.items() if k != "tuning"
    }


def _patch_base_put(client: TestClient) -> None:
    _put_ok(client, _without_tuning(client))


def _patch_base_put_override(client: TestClient) -> None:
    _overrides_set(client)


def _patch_base_upload_raw(client: TestClient) -> None:
    res = _upload(
        client, _with_tuning(client, {"optuna": {"params": {"n_trials": 11}}})
    )
    assert res.status_code == 200, res.text


def _patch_base_upload_raw_after_override(client: TestClient) -> None:
    _overrides_set(client)
    _patch_base_upload_raw(client)


_PATCH_BASES: dict[str, Callable[[TestClient], None]] = {
    "no_raw_tuning": _patch_base_put,
    "no_raw_tuning_with_override": _patch_base_put_override,
    "raw_tuning": _patch_base_upload_raw,
    "raw_tuning_with_override": _patch_base_upload_raw_after_override,
}

_PATCH_BODIES: dict[str, dict[str, Any]] = {
    "set_outside": {"ops": [{"op": "set", "path": "training.seed", "value": 5}]},
    "unset_outside": {"ops": [{"op": "unset", "path": "training.seed"}]},
    "merge_outside": {
        "ops": [{"op": "merge", "path": "training", "value": {"seed": 6}}]
    },
    "set_tuning": {
        "ops": [{"op": "set", "path": "tuning.optuna.params.n_trials", "value": 13}]
    },
    "unset_tuning": {"ops": [{"op": "unset", "path": "tuning.optuna.params.n_trials"}]},
    "merge_tuning": {
        "ops": [
            {
                "op": "merge",
                "path": "tuning.optuna.params",
                "value": {"timeout": 30},
            }
        ]
    },
    "ops_empty": {"ops": []},
    "ops_omitted": {},
}


@pytest.mark.parametrize("base", list(_PATCH_BASES))
@pytest.mark.parametrize("patch_name", list(_PATCH_BODIES))
def test_patch_answer_is_the_next_get(
    client: TestClient, base: str, patch_name: str
) -> None:
    _PATCH_BASES[base](client)
    res = client.patch("/api/workspace/config", json=_PATCH_BODIES[patch_name])
    assert res.status_code == 200, res.text
    assert res.json()["config"] == _get(client)


@pytest.mark.parametrize("state", list(_OVERRIDE_STATES))
def test_upload_answer_is_the_next_get(client: TestClient, state: str) -> None:
    _OVERRIDE_STATES[state](client)
    res = _upload(
        client, _with_tuning(client, {"optuna": {"params": {"n_trials": 11}}})
    )
    assert res.status_code == 200, res.text
    answered = res.json()["config"]
    assert answered == _get(client)
    if state != "overrides_set":
        # Root 2 left in place (pinned, not fixed): with no overrides the
        # answer and GET say 11, while the snapshot (and a body-less Tune)
        # still use the catalog default 50.
        assert _n_trials(answered) == 11
        snapshot = client.get("/api/workspace/config/tuning-snapshot").json()
        assert snapshot["tuning_effective"]["n_trials"] == 50


# --------------------------------------------------------------------------
# validation_errors stays the result for the submitted input.
# --------------------------------------------------------------------------


def _warning_body(client: TestClient, tmp_path: Path) -> dict[str, Any]:
    """A body that saves with a non-blocking validation entry.

    MAPE on a regression target holding zeros is a ``severity="warning"``
    advisory (Issue #394), so the answer carries a non-empty
    ``validation_errors``.
    """
    csv_path = tmp_path / "zeros.csv"
    rows = ["x,target"] + [f"{i},{i % 3}" for i in range(30)]
    csv_path.write_text("\n".join(rows) + "\n")
    res = client.post("/api/workspace/data/path", json={"path": str(csv_path)})
    assert res.status_code == 200, res.text
    res = client.get("/api/workspace/config/defaults?task=regression&target=target")
    assert res.status_code == 200, res.text
    body = res.json()
    body["tuning"] = {"optuna": {"params": {"n_trials": 7}}}
    body["evaluation"] = {"metrics": ["mape"]}
    return body


@pytest.mark.parametrize("route", ["put", "upload"])
def test_validation_errors_equal_validate_of_the_submitted_input(
    client: TestClient, tmp_path: Path, route: str
) -> None:
    body = _warning_body(client, tmp_path)
    _put_ok(client, {**body, "tuning": {"optuna": {"params": {"n_trials": 3}}}})
    # Validate first: the write changes the workspace state.
    expected = client.post("/api/workspace/config/validate", json=body)
    assert expected.status_code == 200, expected.text
    assert expected.json()["errors"], "the body must carry a warning"
    res = (
        client.put("/api/workspace/config", json=body)
        if route == "put"
        else _upload(client, body)
    )
    assert res.status_code == 200, res.text
    assert res.json()["validation_errors"] == expected.json()["errors"]
