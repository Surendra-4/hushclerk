#!/usr/bin/env python3
"""Builds the archives in tests/fixtures and the manifest.json that says what they hold.

The archives come from Python's zipfile (one from Info-ZIP's zip, one from python-docx), so the
tests read files that this library did not write. Run on the server, from the repository root,
into a folder the sync leaves alone, then copy the result to tests/fixtures on the Mac:

    .venv/bin/python packages/zip/scripts/make-fixtures.py packages/zip/.tmp/fixtures
"""

import hashlib
import io
import json
import os
import random
import struct
import subprocess
import sys
import tempfile
import warnings
import zipfile
from pathlib import Path

STORED = zipfile.ZIP_STORED
DEFLATED = zipfile.ZIP_DEFLATED
BZIP2 = zipfile.ZIP_BZIP2


def text(lines):
    return "".join(f"line {i}: the quick brown fox jumps over the lazy dog\n" for i in range(lines)).encode()


def noise(size, seed):
    rng = random.Random(seed)
    return bytes(rng.getrandbits(8) for _ in range(size))


def words(size, seed):
    rng = random.Random(seed)
    vocabulary = ["invoice", "total", "paragraph", "sheet", "slide", "table", "cell", "row", "page", "note"]
    out = io.StringIO()
    while out.tell() < size:
        out.write(rng.choice(vocabulary))
        out.write(rng.choice([" ", " ", ", ", ".\n"]))
    return out.getvalue()[:size].encode()


BASIC = [
    ("readme.txt", text(40), (2024, 2, 29, 23, 59, 58)),
    ("data/bytes.bin", bytes(range(256)) * 8, (1980, 1, 1, 0, 0, 0)),
    ("data/noise.bin", noise(3000, 7), (2107, 12, 31, 23, 59, 58)),
    ("empty.txt", b"", (2001, 9, 9, 1, 46, 40)),
    ("folder/", b"", (2019, 6, 15, 12, 30, 0)),
    ("folder/nested/words.txt", words(20000, 11), (2019, 6, 15, 12, 30, 2)),
]


def member(name, date_time, method):
    info = zipfile.ZipInfo(name, date_time=date_time)
    info.compress_type = method
    return info


class Unseekable:
    """A sink that cannot seek or tell, which makes zipfile write data descriptors."""

    def __init__(self, raw):
        self.raw = raw

    def write(self, data):
        return self.raw.write(data)

    def flush(self):
        self.raw.flush()


def build_basic(method):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data, date_time in BASIC:
            archive.writestr(member(name, date_time, method), data)
    return buffer.getvalue()


def build_zip64_forced():
    """Local headers carry ZIP64 fields although nothing is large, as when the size is not known in advance."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for index, (name, data, date_time) in enumerate(BASIC):
            if name.endswith("/"):
                archive.writestr(member(name, date_time, STORED), data)
                continue
            info = member(name, date_time, DEFLATED if index % 2 == 0 else STORED)
            with archive.open(info, "w", force_zip64=True) as target:
                target.write(data)
    return buffer.getvalue()


def build_zip64_directory():
    """The structures of an archive past 4 GB, in a small file: zipfile's limits are lowered while it
    writes, so the central directory holds ZIP64 sizes and offsets and ends with a ZIP64 end record."""
    limits = (zipfile.ZIP64_LIMIT, zipfile.ZIP_FILECOUNT_LIMIT)
    zipfile.ZIP64_LIMIT, zipfile.ZIP_FILECOUNT_LIMIT = 64, 2
    try:
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr(member("tiny-first.txt", (2020, 1, 2, 3, 4, 6), STORED), b"first one\n")
            archive.writestr(member("big-deflated.txt", (2020, 1, 2, 3, 4, 8), DEFLATED), text(60))
            archive.writestr(member("tiny-later.txt", (2020, 1, 2, 3, 4, 10), STORED), b"later")
            archive.writestr(member("big-stored.bin", (2020, 1, 2, 3, 4, 12), STORED), noise(700, 3))
            archive.writestr(member("words.txt", (2020, 1, 2, 3, 4, 14), DEFLATED), words(5000, 5))
    finally:
        zipfile.ZIP64_LIMIT, zipfile.ZIP_FILECOUNT_LIMIT = limits
    return buffer.getvalue()


def build_streamed():
    """Written to a sink that cannot seek: sizes and CRC follow the data, local headers hold zeros."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(Unseekable(buffer), "w") as archive:
        for index, (name, data, date_time) in enumerate(BASIC):
            info = member(name, date_time, DEFLATED if index % 2 == 0 else STORED)
            if name.endswith("/"):
                archive.writestr(info, data)
                continue
            with archive.open(info, "w", force_zip64=index == 1) as target:
                target.write(data)
    return buffer.getvalue()


def walk_directory(data):
    """Yields (record offset, name bytes, local header offset) for each central directory record."""
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        at, count = archive.start_dir, len(archive.infolist())
    for _ in range(count):
        name_length, extra_length, comment_length = struct.unpack_from("<HHH", data, at + 28)
        (local,) = struct.unpack_from("<I", data, at + 42)
        yield at, bytes(data[at + 46 : at + 46 + name_length]), local
        at += 46 + name_length + extra_length + comment_length


def clear_utf8_flag(data, name):
    """What macOS and Info-ZIP on Linux write: a UTF-8 name without flag bit 11."""
    data = bytearray(data)
    for record, stored_name, local in walk_directory(bytes(data)):
        if stored_name == name:
            for flags_at in (record + 8, local + 6):
                (flags,) = struct.unpack_from("<H", data, flags_at)
                struct.pack_into("<H", data, flags_at, flags & ~0x800)
            return bytes(data)
    raise AssertionError(f"{name!r} not found")


def build_names():
    cp437_short = b"caf\x82-\x9a.txt"
    cp437_all = bytes(range(0x80, 0x100)) + b".txt"
    unflagged = "unflagged-żółw.txt"
    plan = [
        # (name zipfile writes, bytes that replace it afterwards, name a reader should report)
        ("ascii.txt", None, "ascii.txt"),
        ("日本語/ファイル.txt", None, "日本語/ファイル.txt"),
        ("emoji-\U0001f600.txt", None, "emoji-\U0001f600.txt"),
        (unflagged, None, unflagged),
        ("S" * len(cp437_short), cp437_short, cp437_short.decode("cp437")),
        ("A" * len(cp437_all), cp437_all, cp437_all.decode("cp437")),
    ]
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for index, (written, _, expected) in enumerate(plan):
            archive.writestr(member(written, (2022, 5, 6, 7, 8, 2 * index), DEFLATED), f"named {expected}\n".encode())
    data = buffer.getvalue()
    for written, replacement, _ in plan:
        if replacement is not None:
            assert data.count(written.encode()) == 2
            data = data.replace(written.encode(), replacement)
    data = clear_utf8_flag(data, unflagged.encode())
    return data, [expected for _, _, expected in plan]


def build_comments():
    """Things a rewrite has to carry over, or drop: comments, Unix permissions, extra fields."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.comment = "archive comment ✓".encode()

        script = member("bin/run.sh", (2023, 3, 4, 5, 6, 8), DEFLATED)
        script.create_system = 3
        script.external_attr = 0o100755 << 16
        script.comment = b"runs the thing"
        archive.writestr(script, b"#!/bin/sh\necho hi\n")

        padded = member("padded.txt", (2023, 3, 4, 5, 6, 10), DEFLATED)
        padded.create_system = 3
        padded.external_attr = 0o100640 << 16
        padded.comment = "ünïcode comment".encode()
        # An extra field longer than a reader would guess, in the local header and the directory alike.
        padded.extra = struct.pack("<HH", 0x7A7A, 300) + bytes(300)
        archive.writestr(padded, text(30))

        stored = member("stored-with-extra.bin", (2023, 3, 4, 5, 6, 12), STORED)
        stored.create_system = 0
        stored.external_attr = 0x20
        stored.extra = struct.pack("<HH", 0x7A7A, 200) + bytes(200)
        archive.writestr(stored, noise(500, 9))

        folder = member("docs/", (2023, 3, 4, 5, 6, 14), STORED)
        folder.create_system = 3
        folder.external_attr = (0o40755 << 16) | 0x10
        archive.writestr(folder, b"")
    return buffer.getvalue()


def build_bzip2():
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(member("packed.txt", (2021, 7, 8, 9, 10, 12), BZIP2), text(50))
        archive.writestr(member("normal.txt", (2021, 7, 8, 9, 10, 14), DEFLATED), text(5))
    return buffer.getvalue()


def build_duplicates():
    buffer = io.BytesIO()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr(member("same.txt", (2021, 1, 1, 1, 1, 2), DEFLATED), b"first\n")
            archive.writestr(member("other.txt", (2021, 1, 1, 1, 1, 4), DEFLATED), b"other\n")
            archive.writestr(member("same.txt", (2021, 1, 1, 1, 1, 6), DEFLATED), b"second\n")
    return buffer.getvalue()


def build_encrypted():
    """Traditional PKWARE encryption, from Info-ZIP's zip: zipfile cannot write it."""
    stamp = 1_700_000_000
    with tempfile.TemporaryDirectory() as folder:
        for name, data in (("secret.txt", b"top secret\n" * 20), ("plain.txt", b"not secret\n")):
            path = Path(folder, name)
            path.write_bytes(data)
            os.utime(path, (stamp, stamp))
        target = Path(folder, "out.zip")
        subprocess.run(["zip", "-X", "-q", "-P", "hunter2", target.name, "secret.txt"], cwd=folder, check=True)
        subprocess.run(["zip", "-X", "-q", target.name, "plain.txt"], cwd=folder, check=True)
        return target.read_bytes()


def build_docx():
    import docx

    document = docx.Document()
    document.add_heading("Quarterly report", level=1)
    document.add_paragraph("The total for ACME Corp is due on Friday.")
    document.add_paragraph("ACME Corp has agreed to the terms.")
    table = document.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "Client"
    table.cell(0, 1).text = "ACME Corp"
    table.cell(1, 0).text = "Amount"
    table.cell(1, 1).text = "1,200"
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def describe(data, names=None, contents=None):
    """The manifest entry for an archive: what zipfile reads from it, plus a hash of each content."""
    entries = []
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for index, info in enumerate(archive.infolist()):
            encrypted = bool(info.flag_bits & 1)
            if contents is not None:
                content = contents[index]
            elif encrypted or info.compress_type not in (STORED, DEFLATED):
                content = None
            else:
                content = archive.read(info)
            name = names[index] if names is not None else info.filename
            entries.append(
                {
                    "name": name,
                    "isDirectory": name.endswith("/"),
                    "size": info.file_size,
                    "compressedSize": info.compress_size,
                    "crc32": info.CRC,
                    "method": info.compress_type,
                    "modified": list(info.date_time),
                    "encrypted": encrypted,
                    "sha256": None if content is None else hashlib.sha256(content).hexdigest(),
                }
            )
    return {"entries": entries}


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    names_data, names = build_names()
    bzip2_contents = [text(50), text(5)]
    encrypted_contents = [b"top secret\n" * 20, b"not secret\n"]
    archives = {
        "stored.zip": (build_basic(STORED), None, None),
        "deflated.zip": (build_basic(DEFLATED), None, None),
        "zip64-forced.zip": (build_zip64_forced(), None, None),
        "zip64-directory.zip": (build_zip64_directory(), None, None),
        "streamed.zip": (build_streamed(), None, None),
        "names.zip": (names_data, names, [f"named {name}\n".encode() for name in names]),
        "comments.zip": (build_comments(), None, None),
        "bzip2.zip": (build_bzip2(), None, bzip2_contents),
        "duplicates.zip": (build_duplicates(), None, None),
        "encrypted.zip": (build_encrypted(), None, encrypted_contents),
    }
    manifest = {}
    for filename, (data, expected_names, contents) in archives.items():
        (out / filename).write_bytes(data)
        manifest[filename] = describe(data, expected_names, contents)
    (out / "sample.docx").write_bytes(build_docx())
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    for path in sorted(out.iterdir()):
        print(f"{path.stat().st_size:8d}  {path.name}")


if __name__ == "__main__":
    main()
