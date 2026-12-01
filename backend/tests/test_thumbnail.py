from PIL import Image as PILImage

from app.services.upload_service import create_thumbnail


def test_create_thumbnail_converts_rgba_png_to_jpeg(tmp_path):
    source = tmp_path / "transparent.png"
    thumbnail = tmp_path / "thumbnail.jpg"
    PILImage.new("RGBA", (1200, 800), (20, 120, 80, 128)).save(source)

    assert create_thumbnail(str(source), str(thumbnail))

    with PILImage.open(thumbnail) as image:
        assert image.mode == "RGB"
        assert image.width <= 300
        assert image.height <= 300
