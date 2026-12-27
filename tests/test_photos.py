from io import BytesIO

import pyarrow as pa

from what_to_check.photos import photo_rows

HEAD = "coreid,type,accessURI,rights\n"
ND = "http://creativecommons.org/licenses/by-nc-nd/4.0/legalcode"
ZERO = "http://creativecommons.org/publicdomain/zero/1.0/legalcode"


def rows(text, ids):
    found = photo_rows(BytesIO((HEAD + text).encode()), pa.array(ids, pa.int64()))
    return found.values.tolist()


def test_keeps_only_wanted_photos_with_a_known_licence():
    text = (
        f"1,StillImage,https://observation.org/photos/12.jpg,{ND}\n"
        f"1,StillImage,https://observation.org/photos/11.jpg,{ZERO}\n"
        f"1,StillImage,https://elsewhere.org/photos/13.jpg,{ND}\n"
        "1,StillImage,https://observation.org/photos/14.jpg,All rights reserved\n"
        f"1,Sound,https://observation.org/photos/15.mp3,{ND}\n"
        f"2,StillImage,https://observation.org/photos/16.jpg,{ND}\n"
    )
    assert rows(text, [1]) == [[1, 11, "zero"], [1, 12, "by-nc-nd"]]


def test_no_match_gives_an_empty_table():
    assert rows(f"2,StillImage,https://observation.org/photos/16.jpg,{ND}\n", [1]) == []


def test_finds_the_record_of_a_photo_address():
    text = (
        f"1,StillImage,https://observation.org/photos/12.jpg,{ND}\n"
        f"2,StillImage,https://observation.org/photos/16.jpg,{ND}\n"
    )
    wanted = pa.array(["https://observation.org/photos/16.jpg"])
    found = photo_rows(BytesIO((HEAD + text).encode()), wanted, "accessURI")
    assert found.values.tolist() == [[2, 16, "by-nc-nd"]]
