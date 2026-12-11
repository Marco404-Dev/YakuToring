"""Measure documentary retrieval against the academic reference set."""

import argparse
import csv
import sqlite3
import time
from contextlib import closing
from pathlib import Path

from yaku_knowledge import DATABASE, ROOT, Knowledge, embed, team_answer


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--index", type=Path, default=DATABASE)
    args = parser.parse_args()
    with (ROOT / "knowledge/evaluacion.tsv").open(encoding="utf-8", newline="") as file:
        examples = list(csv.DictReader(file, delimiter="\t"))
    team = [item for item in examples if item["fuente"] == "equipo.json"]
    documents = [item for item in examples if item["fuente"] != "equipo.json"]
    with closing(sqlite3.connect(args.index)) as db:
        model = db.execute("SELECT model FROM meta").fetchone()[0]
    started = time.perf_counter()
    vectors = embed([item["pregunta"] for item in documents], model)
    embedding_time = time.perf_counter() - started
    kb = Knowledge(args.index)
    counts = {"lexical": 0, "hybrid": 0}
    for item, vector in zip(documents, vectors):
        for key, options in [("lexical", {"semantic": False}), ("hybrid", {"query_vector": vector})]:
            hits = kb.retrieve(item["pregunta"], limit=4, **options)
            counts[key] += any(row["path"].endswith(item["fuente"]) for row in hits)
    routed = sum(bool(team_answer(item["pregunta"])) for item in team)
    print(f"{len(examples)} preguntas; registro de equipo {routed}/{len(team)}; "
          f"fuente esperada en top 4: léxico {counts['lexical']}/{len(documents)}, "
          f"{model} híbrido {counts['hybrid']}/{len(documents)}. "
          f"Lote de embeddings {embedding_time:.2f} s.")


if __name__ == "__main__":
    main()
