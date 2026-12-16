"""Render a stored document's first page as an image (for review and source views)."""
import logging
import os
from typing import Optional

from PIL import Image

logger = logging.getLogger(__name__)


def resolve_doc_path(raw_uri: str) -> str:
    """Convert a raw_uri to an absolute filesystem path using StorageProvider."""
    from app.services import upload_service
    filename = os.path.basename(raw_uri)
    path = upload_service.storage_provider.get_path(filename)
    if not path:
        raise FileNotFoundError(f"Document file not found: {filename}")
    return path


def render_document_image(raw_uri: str, filetype: str) -> Image.Image:
    """
    Return a PIL Image for the document.
    PDFs are converted from page 1; images are opened directly.
    """
    abs_path = resolve_doc_path(raw_uri)

    if not os.path.exists(abs_path):
        raise FileNotFoundError(f"Document file not found at: {abs_path}")

    ft = (filetype or "").lower().strip(".")
    if ft == "pdf":
        try:
            import pymupdf as fitz
            pdf_doc = fitz.open(abs_path)
            if pdf_doc.page_count == 0:
                raise ValueError("PDF produced no pages")
            page = pdf_doc.load_page(0)
            pix = page.get_pixmap(dpi=150)
            img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
            return img
        except Exception as e:
            logger.warning(f"PyMuPDF failed ({e}); falling back to blank image")
            img = Image.new("RGB", (800, 1100), color=(240, 240, 240))
            return img
    else:
        return Image.open(abs_path).convert("RGB")


def crop_region(img: Image.Image, bbox: Optional[dict], padding: float = 0.02) -> Image.Image:
    """
    Crop the image to the bounding box region with padding.
    bbox keys: x, y, width, height — all normalised 0-1 floats.
    If bbox is None or invalid, returns the full image.
    """
    if not bbox:
        return img

    try:
        w, h = img.size
        x = float(bbox.get("x", 0))
        y = float(bbox.get("y", 0))
        bw = float(bbox.get("width", 1))
        bh = float(bbox.get("height", 1))

        # Apply padding
        x1 = max(0.0, x - padding)
        y1 = max(0.0, y - padding)
        x2 = min(1.0, x + bw + padding)
        y2 = min(1.0, y + bh + padding)

        left = int(x1 * w)
        top = int(y1 * h)
        right = int(x2 * w)
        bottom = int(y2 * h)

        cropped = img.crop((left, top, right, bottom))
        return cropped if cropped.size[0] > 0 and cropped.size[1] > 0 else img
    except Exception:
        return img




def jpeg_bytes(img: Image.Image) -> bytes:
    import io
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=88, optimize=True)
    return buf.getvalue()
