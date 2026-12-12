"""The built SPA is served under /ui with a history-API fallback and no path traversal."""
import os

import pytest
from fastapi.testclient import TestClient

import app.main as main


@pytest.fixture
def built_ui(tmp_path, monkeypatch):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<html>spa-index</html>")
    (tmp_path / "assets" / "app.js").write_text("console.log('app')")
    monkeypatch.setattr(main, "static_dir", str(tmp_path))
    return TestClient(main.app)


def test_index_and_assets(built_ui):
    assert "spa-index" in built_ui.get("/ui").text
    assert built_ui.get("/ui/assets/app.js").text == "console.log('app')"


def test_client_routes_fall_back_to_index(built_ui):
    res = built_ui.get("/ui/patients/123/dashboard")
    assert res.status_code == 200 and "spa-index" in res.text


def test_no_traversal_outside_static_dir(built_ui):
    res = built_ui.get("/ui/..%2F..%2Fapp%2Fmain.py")
    assert "spa-index" in res.text  # falls back to index, never serves the file


def test_missing_build_is_explained(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "static_dir", str(tmp_path / "nope"))
    res = TestClient(main.app).get("/ui/anything")
    assert res.status_code == 404 and "npm run build" in res.json()["detail"]
