"""Unit tests for api_server prediction, health, and error handling."""

from __future__ import annotations

import asyncio
import logging
import threading
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient

import api_server


@pytest.mark.unit
def test_predict_500_hides_exception_message(caplog: pytest.LogCaptureFixture) -> None:
    mock_model = MagicMock()
    mock_model.predict.side_effect = ValueError("SECRET_INTERNAL_DO_NOT_LEAK")

    with caplog.at_level(logging.ERROR), TestClient(api_server.app) as client:
        api_server.MODEL_CACHE.clear()
        api_server.MODEL_CACHE["no_list_price"] = {
            "model": mock_model,
            "path": Path("dummy.joblib"),
            "model_type": "price_tiered_ensemble",
        }

        response = client.post(
            "/predict",
            json={
                "living_area": 65.0,
                "model": "no_list_price",
            },
        )

    assert response.status_code == 500
    detail = response.json()["detail"]
    assert "correlation_id:" in detail
    assert "SECRET_INTERNAL_DO_NOT_LEAK" not in detail

    assert "SECRET_INTERNAL_DO_NOT_LEAK" in caplog.text
    assert "correlation_id" in caplog.text or "[" in caplog.text


@pytest.mark.unit
def test_predict_accepts_optional_coordinates() -> None:
    mock_model = MagicMock()
    mock_model.predict.return_value = [4_500_000.0]

    with TestClient(api_server.app) as client:
        api_server.MODEL_CACHE.clear()
        api_server.MODEL_CACHE["with_list_price"] = {
            "model": mock_model,
            "path": Path("dummy.joblib"),
            "requires_listing_price": True,
            "model_type": "price_tiered_ensemble",
        }

        response = client.post(
            "/predict",
            json={
                "listing_price": 5_000_000.0,
                "living_area": 65.0,
                "latitude": 59.315,
                "longitude": 18.07,
                "model": "with_list_price",
            },
        )

    assert response.status_code == 200
    sent_frame = mock_model.predict.call_args.args[0]
    assert sent_frame["construction_year"].iloc[0] == 1970
    assert sent_frame["monthly_fee"].iloc[0] == 3000
    assert sent_frame["latitude"].iloc[0] == pytest.approx(59.315)
    assert sent_frame["longitude"].iloc[0] == pytest.approx(18.07)


@pytest.mark.unit
@pytest.mark.parametrize(
    "payload",
    [
        {"living_area": -1},
        {"living_area": 55, "latitude": 91},
        {"living_area": 55, "longitude": -181},
        {"living_area": 55, "model": "old_listing"},
        {"living_area": "nan"},
    ],
)
def test_predict_rejects_invalid_request_fields(payload: dict[str, Any]) -> None:
    with TestClient(api_server.app) as client:
        response = client.post("/predict", json=payload)

    assert 400 <= response.status_code < 500


@pytest.mark.unit
def test_predict_auto_routes_to_no_list_without_listing_price() -> None:
    mock_model = MagicMock()
    mock_model.predict.return_value = [4_250_000.0]

    with TestClient(api_server.app) as client:
        api_server.MODEL_CACHE.clear()
        api_server.MODEL_CACHE["no_list_price"] = {
            "model": mock_model,
            "path": Path("price_prediction_model_no_list_price.joblib"),
            "requires_listing_price": False,
            "model_type": "price_tiered_ensemble",
        }

        response = client.post(
            "/predict",
            json={
                "living_area": 65.0,
                "model": "auto",
            },
        )

    assert response.status_code == 200
    payload = response.json()
    assert payload["model_id"] == "no_list_price"
    assert payload["requires_listing_price"] is False


@pytest.mark.unit
def test_listing_model_requires_listing_price() -> None:
    with TestClient(api_server.app) as client:
        api_server.MODEL_CACHE.clear()
        api_server.MODEL_CACHE["with_list_price"] = {
            "model": MagicMock(),
            "path": Path("price_prediction_model_with_list_price.joblib"),
            "requires_listing_price": True,
            "model_type": "price_tiered_ensemble",
        }

        response = client.post(
            "/predict",
            json={
                "living_area": 65.0,
                "model": "with_list_price",
            },
        )

    assert response.status_code == 400
    assert "requires listing_price" in response.json()["detail"]


@pytest.mark.unit
def test_health_requires_both_production_models() -> None:
    with TestClient(api_server.app) as client:
        api_server.MODEL_CACHE.clear()
        api_server.MODEL_CACHE["with_list_price"] = {
            "model": MagicMock(),
            "path": Path("price_prediction_model_with_list_price.joblib"),
            "requires_listing_price": True,
            "model_type": "price_tiered_ensemble",
        }

        response = client.get("/health")

    assert response.status_code == 503
    assert "no_list_price" in response.json()["detail"]


@pytest.mark.unit
def test_health_responds_while_predicts_in_flight() -> None:
    release_predict = threading.Event()
    predict_started = threading.Event()
    active_predicts = 0
    lock = threading.Lock()

    def slow_predict(_df):
        nonlocal active_predicts
        with lock:
            active_predicts += 1
            predict_started.set()
        try:
            release_predict.wait(timeout=1.0)
        finally:
            with lock:
                active_predicts -= 1
        return [4_500_000.0]

    mock_model = MagicMock()
    mock_model.predict.side_effect = slow_predict

    transport = ASGITransport(app=api_server.app)
    api_server.MODEL_CACHE.clear()
    info = api_server.LoadedModelInfo(
        package_version="1.0.0", commit_sha=None, sha256="ab", data_fingerprint=None
    )
    api_server.MODEL_CACHE["with_list_price"] = {
        "model": mock_model,
        "path": Path("dummy.joblib"),
        "requires_listing_price": True,
        "model_type": "price_tiered_ensemble",
        "info": info,
    }
    api_server.MODEL_CACHE["no_list_price"] = {
        "model": MagicMock(),
        "path": Path("dummy.joblib"),
        "requires_listing_price": False,
        "model_type": "price_tiered_ensemble",
        "info": info,
    }

    body = {"listing_price": 5_000_000.0, "living_area": 65.0, "model": "with_list_price"}

    async def _run() -> None:
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            predict_tasks = [
                asyncio.create_task(client.post("/predict", json=body)) for _ in range(10)
            ]
            assert await asyncio.to_thread(predict_started.wait, 1.0)
            health = await client.get("/health")
            with lock:
                predicts_in_flight = active_predicts
            release_predict.set()
            await asyncio.gather(*predict_tasks)

        assert health.status_code == 200
        assert predicts_in_flight > 0

    asyncio.run(_run())


@pytest.mark.unit
@pytest.mark.parametrize("with_ask", [False, True])
def test_monthly_predict_distinguishes_omissions_from_explicit_defaults(with_ask: bool) -> None:
    model = MagicMock(spec=api_server.MonthlyValuation)
    model.predict.return_value = [4_500_000.0]
    route = api_server.LISTING_MODEL if with_ask else api_server.NO_LIST_MODEL
    payload = {"living_area": 65.0}
    if with_ask:
        payload["listing_price"] = 4_250_000.0
    with TestClient(api_server.app) as client:
        api_server.MODEL_CACHE.clear()
        api_server.MODEL_CACHE[route] = {
            "model": model,
            "path": Path("dummy.joblib"),
            "requires_listing_price": with_ask,
        }
        assert client.post("/predict", json=payload).status_code == 200
        assert set(model.predict.call_args.args[0].columns) == set(payload)
        supplied = dict(
            payload,
            rooms=2,
            monthly_fee=3000,
            construction_year=1970,
            area="Södermalm",
            elevator=False,
        )
        assert client.post("/predict", json=supplied).status_code == 200
        assert model.predict.call_args.args[0].iloc[0].to_dict() == supplied
