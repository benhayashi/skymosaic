from pathlib import Path
import pytest
from fastapi.testclient import TestClient
import backend.api.app as api_module
from backend.api.app import app, stitcher
from backend.config import APP_VERSION

client = TestClient(app)


def test_api_config():
    response = client.get("/api/config")
    assert response.status_code == 200
    data = response.json()
    assert "observer" in data
    assert "cameras" in data
    assert "stitching" in data
    assert "startup_mode" in data
    assert data["startup_mode"] in ["live_testing", "feed", "long_exposure"]


def test_api_cameras_list():
    response = client.get("/api/cameras")
    assert response.status_code == 200
    cams = response.json()
    assert isinstance(cams, list)
    assert len(cams) >= 1


def test_api_astrometry_stars():
    response = client.get("/api/astrometry/stars")
    assert response.status_code == 200
    data = response.json()
    assert "stars" in data
    assert len(data["stars"]) > 0


def test_api_live_stitched_frame():
    response = client.get("/api/sky/live.jpg")
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    assert len(response.content) > 1000


def test_api_camera_frame():
    response = client.get("/api/cameras/cam_north/frame")
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"


def test_api_mode_switch():
    # Test GET mode
    res = client.get("/api/mode")
    assert res.status_code == 200
    assert "mode" in res.json()

    # Test POST mode change to long_exposure
    res_post = client.post("/api/mode", json={"mode": "long_exposure"})
    assert res_post.status_code == 200
    assert res_post.json()["mode"] == "long_exposure"

    # Switch back to feed
    res_back = client.post("/api/mode", json={"mode": "feed"})
    assert res_back.status_code == 200
    assert res_back.json()["mode"] == "feed"


def test_api_tracking_targets():
    res = client.get("/api/tracking/targets")
    assert res.status_code == 200
    data = res.json()
    assert "targets" in data
    assert "weather" in data
    assert "targets_count" in data


def test_api_tracking_adsb():
    res = client.get("/api/tracking/adsb")
    assert res.status_code == 200
    data = res.json()
    assert "aircraft" in data
    assert "count" in data


def test_api_tracking_satellites():
    res = client.get("/api/tracking/satellites")
    assert res.status_code == 200
    data = res.json()
    assert "satellites" in data


def test_api_weather_conditions():
    res = client.get("/api/weather/sky_conditions")
    assert res.status_code == 200
    data = res.json()
    assert "sun" in data
    assert "weather" in data
    assert "cloud_cover_percent" in data["weather"]


def test_api_unidentified_events():
    res = client.get("/api/events/unidentified")
    assert res.status_code == 200
    data = res.json()
    assert "events" in data
    assert "count" in data


def test_api_camera_flip():
    # Toggle horizontal flip for cam_north
    res = client.post("/api/cameras/cam_north/flip", json={"axis": "horizontal"})
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["flip_horizontal"] is True

    # Toggle back to false
    res2 = client.post("/api/cameras/cam_north/flip", json={"axis": "horizontal"})
    assert res2.status_code == 200
    assert res2.json()["flip_horizontal"] is False


def test_system_diagnostics_and_logs():
    v_res = client.get("/api/system/version")
    assert v_res.status_code == 200
    v_data = v_res.json()
    assert "version" in v_data
    assert v_data["version"] == APP_VERSION

    d_res = client.get("/api/system/diagnostic")
    assert d_res.status_code == 200
    d_data = d_res.json()
    assert d_data["version"] == APP_VERSION
    assert "cameras_status" in d_data
    assert "platform" in d_data
    assert "uptime_seconds" in d_data

    l_res = client.get("/api/system/logs")
    assert l_res.status_code == 200
    assert "text/plain" in l_res.headers["content-type"]


def test_diagnostic_redacts_secrets():
    orig_cfg = api_module.app_config.model_copy(deep=True)
    try:
        mutated = api_module.app_config.model_copy(deep=True)
        mutated.cameras[0].url_or_path = "rtsp://admin:supersecret@192.168.1.50:554/stream1"
        mutated.plugins.vision_masking.api_key = "sk-test-secret-key"
        api_module.app_config = mutated

        res = client.get("/api/system/diagnostic")
        assert res.status_code == 200
        body = res.text
        assert "supersecret" not in body
        assert "sk-test-secret-key" not in body
        assert "***" in body
        data = res.json()
        assert data["config"]["plugins"]["vision_masking"]["api_key"] == "***"
        assert data["config"]["cameras"][0]["url_or_path"] == "rtsp://***:***@192.168.1.50:554/stream1"
        assert data["cameras_status"][0]["url_or_path"] == "rtsp://***:***@192.168.1.50:554/stream1"
    finally:
        api_module.app_config = orig_cfg


def test_media_serving_blocks_config_and_traversal():
    assert client.get("/data/config.json").status_code == 404
    assert client.get("/data/archive/../../etc/passwd").status_code == 404

    archive_dir = Path(api_module.app_config.data_dir) / "archive"
    archive_dir.mkdir(parents=True, exist_ok=True)
    sample_file = archive_dir / "_test_media_serve.jpg"
    sample_file.write_bytes(b"\xff\xd8\xff\xe0test\xff\xd9")
    try:
        res = client.get(f"/data/archive/{sample_file.name}")
        assert res.status_code == 200
        assert res.content.startswith(b"\xff\xd8\xff")
    finally:
        if sample_file.exists():
            sample_file.unlink()


def test_detect_stars_rejects_outside_data_dir():
    res = client.post("/api/calibration/detect_stars", json={"image_path": "/etc/passwd"})
    assert res.status_code == 400


def test_live_frame_query_params_do_not_mutate_config():
    orig_ts = stitcher.config.stitching.overlay_timestamp
    orig_fmt = stitcher.config.stitching.time_format
    res = client.get("/api/sky/live.jpg?timestamp=false&time_format=local")
    assert res.status_code == 200
    assert stitcher.config.stitching.overlay_timestamp == orig_ts
    assert stitcher.config.stitching.time_format == orig_fmt


def test_add_camera_rejects_invalid_id():
    res = client.post("/api/cameras", json={"id": "../evil", "name": "Bad Cam"})
    assert res.status_code == 400


def test_security_headers_present():
    res = client.get("/api/system/version")
    assert res.status_code == 200
    assert res.headers.get("x-content-type-options") == "nosniff"
    assert res.headers.get("x-frame-options") == "SAMEORIGIN"
    assert res.headers.get("referrer-policy") == "strict-origin-when-cross-origin"



