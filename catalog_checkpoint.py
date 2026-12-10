"""Create and restore portable, checksummed SQLite checkpoint ZIPs."""

import argparse
from contextlib import closing
import hashlib
import json
from pathlib import Path
import shutil
import sqlite3
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile


def metadata(database):
    with closing(sqlite3.connect(database.resolve(strict=True).as_uri() + "?mode=ro", uri=True)) as db:
        if (db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]
                or db.execute("PRAGMA foreign_key_check").fetchone()
                or db.execute("PRAGMA user_version").fetchone()[0] != 2):
            raise ValueError("Catalog checkpoint failed integrity validation")
        checkpoint = db.execute("SELECT through FROM refresh WHERE singleton=1").fetchone()
        if not checkpoint:
            raise ValueError("Catalog checkpoint has no committed catalog boundary")
    with database.open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
    return {"schema": 2, "through": checkpoint[0], "sha256": digest}


def save(database, archive):
    archive.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=archive.parent) as temporary:
        dest = Path(temporary) / "catalog.db"
        with closing(sqlite3.connect(database.resolve(strict=True).as_uri()+"?mode=ro", uri=True)) as db:
            with closing(sqlite3.connect(dest)) as backup:
                db.backup(backup)
        manifest = metadata(dest)
        bundle = Path(temporary) / "checkpoint.zip"
        with ZipFile(bundle, "w", compression=ZIP_DEFLATED) as package:
            package.write(dest, "catalog.db")
            package.writestr("manifest.json", json.dumps(manifest))
        bundle.replace(archive)
    print(f"Saved catalog checkpoint through {manifest['through']}")


def restore(archive, database):
    if database.exists():
        raise FileExistsError(f"Refusing to replace {database}")
    database.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=database.parent) as temporary, ZipFile(archive) as package:
        if sorted(package.namelist()) != ["catalog.db", "manifest.json"]:
            raise ValueError("Unexpected checkpoint package contents")
        dest = Path(temporary) / "catalog.db"
        with package.open("catalog.db") as source, dest.open("wb") as output:
            shutil.copyfileobj(source, output)
        manifest = json.loads(package.read("manifest.json"))
        if metadata(dest) != manifest:
            raise ValueError("Catalog checkpoint checksum or metadata mismatch")
        dest.replace(database)
    print(f"Restored catalog checkpoint through {manifest['through']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("save", "restore"))
    parser.add_argument("database", type=Path)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    if args.operation == "save":
        save(args.database, args.archive)
    else:
        restore(args.archive, args.database)
