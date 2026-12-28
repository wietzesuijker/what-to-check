import pyarrow as pa

from what_to_check.abroad import of_country


def test_keeps_one_country_and_drops_observers():
    batch = pa.record_batch(
        {"id": [1, 2, 3], "country": ["NL", "DE", None], "observer": ["a", "b", "c"]}
    )
    assert of_country("DE", batch).to_pylist() == [{"id": 2}]
