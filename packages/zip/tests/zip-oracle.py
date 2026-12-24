#!/usr/bin/env python3
"""Describes an archive as JSON on stdout, using Python's zipfile as a reader independent of this library.

For every entry: what the central directory says, what the local header says, a hash of the data as
stored (still compressed), and a hash of the content, which zipfile checks against the CRC while it
extracts.

    python3 zip-oracle.py ARCHIVE
"""

import hashlib
import json
import struct
import sys
import zipfile

CHUNK = 1 << 20


def hash_stream(read):
    digest = hashlib.sha256()
    while chunk := read(CHUNK):
        digest.update(chunk)
    return digest.hexdigest()


def local_header(raw, info):
    raw.seek(info.header_offset)
    signature, version, flags, method, _time, _date, crc, compressed, size, name_length, extra_length = struct.unpack(
        "<IHHHHHIIIHH", raw.read(30)
    )
    name = raw.read(name_length)
    extra = raw.read(extra_length)
    remaining = info.compress_size

    def read_stored(limit):
        nonlocal remaining
        chunk = raw.read(min(limit, remaining))
        remaining -= len(chunk)
        return chunk

    return {
        "signature": signature,
        "version": version,
        "flags": flags,
        "method": method,
        "crc32": crc,
        "compressedSize": compressed,
        "size": size,
        "name": name.hex(),
        "extra": extra.hex(),
        "storedSha256": hash_stream(read_stored),
    }


def content_hash(archive, info):
    try:
        with archive.open(info) as source:
            return hash_stream(source.read), None
    except (RuntimeError, NotImplementedError, zipfile.BadZipFile) as error:
        return None, str(error)


def describe(path):
    entries = []
    with open(path, "rb") as raw, zipfile.ZipFile(path) as archive:
        for info in archive.infolist():
            sha256, unreadable = content_hash(archive, info)
            entries.append(
                {
                    "name": info.filename,
                    "size": info.file_size,
                    "compressedSize": info.compress_size,
                    "crc32": info.CRC,
                    "method": info.compress_type,
                    "flags": info.flag_bits,
                    "modified": list(info.date_time),
                    "comment": info.comment.hex(),
                    "extra": info.extra.hex(),
                    "madeBySystem": info.create_system,
                    "versionNeeded": info.extract_version,
                    "internalAttributes": info.internal_attr,
                    "externalAttributes": info.external_attr,
                    "headerOffset": info.header_offset,
                    "local": local_header(raw, info),
                    "sha256": sha256,
                    "unreadable": unreadable,
                }
            )
        return {"comment": archive.comment.hex(), "entries": entries}


if __name__ == "__main__":
    json.dump(describe(sys.argv[1]), sys.stdout)
