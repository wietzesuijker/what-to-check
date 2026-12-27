import io
import zipfile

import pytest

from what_to_check.revisions import stream_member


def archive(**members):
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("dir/", "")
        for name, text in members.items():
            z.writestr(name, text)
    return io.BytesIO(raw.getvalue())


def test_streams_only_the_wanted_member():
    text = "\n".join(f"row {i}" for i in range(400_000))
    got = b"".join(stream_member(archive(first="x" * 5000, wanted=text, last="y"), "wanted"))
    assert got.decode() == text


def test_missing_member_is_an_error():
    with pytest.raises(EOFError):
        list(stream_member(archive(first="x"), "wanted"))
