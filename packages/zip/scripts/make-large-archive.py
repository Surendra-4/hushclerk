#!/usr/bin/env python3
"""Writes an archive of more than 4 GB with Python's zipfile and prints, as JSON, what it holds.

Used by zip64-check.ts. Two entries are larger than 2^32 bytes, one stored and one deflated, and
a small entry follows them, so sizes and an offset all need ZIP64 fields.

    python3 make-large-archive.py OUT.zip
"""

import json
import sys
import zipfile
import zlib

LARGE = 4_300_000_000
BLOCK = 1 << 20


def numbered_blocks(total, make):
    """Yields `total` bytes in blocks; block number i is make(i), the last one cut to fit."""
    index = 0
    while total > 0:
        block = make(index)[:total]
        yield block
        total -= len(block)
        index += 1


def write_entry(archive, name, method, blocks):
    info = zipfile.ZipInfo(name, date_time=(2026, 1, 2, 3, 4, 6))
    info.compress_type = method
    size = 0
    crc = 0
    with archive.open(info, "w", force_zip64=True) as target:
        for block in blocks:
            target.write(block)
            size += len(block)
            crc = zlib.crc32(block, crc)
    return {"name": name, "size": size, "crc32": crc, "method": method}


def main():
    entries = []
    with zipfile.ZipFile(sys.argv[1], "w") as archive:
        entries.append(write_entry(archive, "small-first.txt", zipfile.ZIP_DEFLATED, [b"first\n" * 100]))
        # A pattern that differs from block to block, so a misplaced block changes the CRC.
        pattern = numbered_blocks(LARGE, lambda index: index.to_bytes(8, "little") * (BLOCK // 8))
        entries.append(write_entry(archive, "big-stored.bin", zipfile.ZIP_STORED, pattern))
        # Mostly zeros, so more than 4 GB deflates to a few megabytes.
        sparse = numbered_blocks(LARGE + 12345, lambda index: index.to_bytes(8, "little") + bytes(BLOCK - 8))
        entries.append(write_entry(archive, "big-deflated.bin", zipfile.ZIP_DEFLATED, sparse))
        entries.append(write_entry(archive, "after.txt", zipfile.ZIP_DEFLATED, [b"after the large entries\n"]))
    json.dump(entries, sys.stdout)


if __name__ == "__main__":
    main()
