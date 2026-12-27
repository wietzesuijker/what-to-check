import zipfile

import duckdb

from what_to_check import ingest

HEAD = (
    "id,occurrenceID,basisOfRecord,scientificName,taxonRank,kingdom,family,vernacularName,"
    "previousIdentifications,individualCount,lifeStage,sex,decimalLongitude,decimalLatitude,"
    "geodeticDatum,dataGeneralizations,coordinateUncertaintyInMeters,continent,country,countryCode,"
    "stateProvince,locality,habitat,recordedBy,eventID,eventDate,eventTime,year,month,day,"
    "startDayOfYear,endDayOfYear,samplingProtocol,eventType,identificationVerificationStatus,"
    "dynamicProperties,occurrenceStatus,rightsHolder,license,modified"
).split(",")


def line(**kw):
    return ",".join('"' + str(kw.get(c, "")).replace('"', '""') + '"' for c in HEAD)


def test_keeps_dutch_rows_and_tolerates_empty_and_quoted_fields(tmp_path):
    rows = [
        line(
            id=1,
            countryCode="NL",
            year=2020,
            modified="2023-12-13T19:28:00.000+00:00",
            locality='De "Hoge", Veluwe',
        ),
        line(id=2, scientificName="B b", countryCode="DE"),
        line(id=3, countryCode="NL"),
    ]
    archive = tmp_path / "a.zip"
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr("Occurrence.txt", "\n".join([",".join(HEAD), *rows]) + "\n")
        z.writestr(
            "Multimedia.txt",
            "coreid,identifier,type,Owner,creator,accessURI,format,variantLiteral,rights\n"
            "1,x,StillImage,o,c,u,image/jpeg,b,http://c/licenses/by-nc-nd/4.0/\n"
            "1,y,StillImage,o,c,u,image/jpeg,b,http://c/licenses/by/4.0/\n",
        )
    ingest.main(archive, tmp_path / "out")
    got = duckdb.sql(f"SELECT id, year FROM '{tmp_path}/out/occurrence.parquet' ORDER BY id")
    assert got.fetchall() == [(1, 2020), (3, None)]
    assert duckdb.sql(f"SELECT * FROM '{tmp_path}/out/media.parquet'").fetchall() == [(1, 2, True)]
