import pandas as pd

from what_to_check import training


def test_counts_images_with_automatic_labels(tmp_path, monkeypatch):
    monkeypatch.setattr(training, "MIN_IMAGES", 2)
    head = "identifier,datasetKey,speciesKey\n"
    own, other = training.OBSERVATION_ORG, "inaturalist"
    address = "https://observation.org/photos/{}.jpg"
    listed = [(1, own, 7), (2, own, 7), (3, own, 7), (4, other, 7)]
    text = head + "".join(f"{address.format(n)},{source},{kind}\n" for n, source, kind in listed)
    (tmp_path / "train_id.csv").write_text(text)
    for split in ("val_id", "test_id"):
        (tmp_path / f"{split}.csv").write_text(f"{head}{address.format(1)},{own},7\n")
    images = training.listed_images(tmp_path)
    assert len(images) == 5

    # Photo 3 belongs to a record that is no longer in the archive.
    photos = pd.DataFrame({"id": [10, 11, 12], "photo": [1, 2, 3], "licence": "by"})
    pd.DataFrame(
        {"id": [10, 11], "year": 2023, "status": ["Approved | Automated", "Approved | Expert"]}
    ).to_parquet(tmp_path / "occurrence.parquet")
    got = training.summarise(images, photos, tmp_path / "occurrence.parquet")
    assert got["splits"] == [("test_id", 1, 1), ("train_id", 2, 1), ("val_id", 1, 1)]
    assert got["years"] == [(2023, 2, 1)]
    assert got["species"] == [1, 0.5, 1]
