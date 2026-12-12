"""An OCR engine crash must surface as a failure, not as 'blank scan'."""
import pytest

from app.services import text_extraction_service as tes


class _DeadProcess:
    exitcode = 1


class _EmptyQueue:
    def get(self, timeout=None):
        import queue
        raise queue.Empty


def test_crashed_ocr_subprocess_raises():
    with pytest.raises(tes.OCREngineError, match="exit code 1"):
        tes._collect_ocr_result(_DeadProcess(), _EmptyQueue(), "")


def test_clean_exit_without_result_is_treated_as_no_text():
    class _Clean:
        exitcode = 0
    assert tes._collect_ocr_result(_Clean(), _EmptyQueue(), "") is None


def test_document_ends_failed_with_reason_when_ocr_engine_is_down(client, mocker):
    import io
    from PIL import Image
    mocker.patch.object(tes, "_run_paddle_ocr_subprocess_with_scores",
                        side_effect=tes.OCREngineError("OCR engine crashed (exit code 1)"))
    buf = io.BytesIO()
    Image.new("RGB", (200, 120), "white").save(buf, format="PNG")
    r = client.post("/api/v1/documents/upload", files=[("files", ("scan.png", buf.getvalue(), "image/png"))])
    doc_id = r.json()["accepted"][0]["document_id"]
    job = client.get(f"/api/v1/documents/{doc_id}/job-status").json()
    assert job["status"] == "failed"
    assert "OCR engine crashed" in (job["error_message"] or "")
