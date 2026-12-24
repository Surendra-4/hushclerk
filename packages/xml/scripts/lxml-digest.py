"""Prints what lxml makes of XML documents, as JSON, for comparison with parseXml.

    .venv/bin/python packages/xml/scripts/lxml-digest.py [--text] FILE...

The output has one entry for each file, under the path as given. For an XML file the value is a
digest; for an Office file (a zip) it is an object with a digest for each XML part. A document
lxml rejects gives {"error": message}. With --text the values are the text the digest is taken
of, to see where two readings part.

The digest is the SHA-256 of a canonical text form of the element tree. The form must stay in
step with tests/support/canonical.ts, which builds the same text from parseXml's tree:

    S <namespace> <local name> <depth>        for each element, in document order
    A <namespace> <local name> <value>        its attributes, sorted, without namespace declarations
    T <text directly inside the element>      after its children
    E

with tabs between the fields and a line feed after each line.
"""

import hashlib
import json
import os
import sys
import zipfile
import zlib

from lxml import etree

XML_PART_SUFFIXES = (".xml", ".rels", ".vml")

# A tree takes many times the memory of its document, so the largest parts are left out.
# compare-office-files.ts has the same limit.
MAX_TREE_BYTES = 32_000_000
TOO_LARGE = {"error": "too large to build a tree from"}


def split(name):
    """Namespace and local name of an lxml name, which is "{namespace}local" or just "local"."""
    if name.startswith("{"):
        namespace, _, local = name[1:].partition("}")
        return namespace, local
    return "", name


def canonical(root):
    lines = []

    def visit(element, depth):
        namespace, local = split(element.tag)
        lines.append(f"S\t{namespace}\t{local}\t{depth}")
        attributes = []
        for key, value in element.attrib.items():
            namespace, local = split(key)
            attributes.append((f"{namespace}\t{local}", value))
        for key, value in sorted(attributes):
            lines.append(f"A\t{key}\t{value}")
        text = element.text or ""
        for child in element:
            # Comments and processing instructions are children too; only their tail text counts.
            if isinstance(child.tag, str):
                visit(child, depth + 1)
            text += child.tail or ""
        lines.append(f"T\t{text}")
        lines.append("E")

    visit(root, 1)
    return "\n".join(lines) + "\n"


def describe(data, as_text):
    if len(data) > MAX_TREE_BYTES:
        return TOO_LARGE
    parser = etree.XMLParser(huge_tree=True)
    try:
        root = etree.fromstring(data, parser)
    except etree.XMLSyntaxError as error:
        return {"error": str(error)}
    # lxml raises only when the last thing libxml2 reported is an error. A namespace error
    # followed by a mere warning comes back as a tree, so the log decides here.
    for entry in parser.error_log:
        if entry.level >= etree.ErrorLevels.ERROR:
            return {"error": entry.message}
    text = canonical(root)
    return text if as_text else hashlib.sha256(text.encode("utf-8")).hexdigest()


def describe_part(archive, name, as_text):
    if archive.getinfo(name).file_size > MAX_TREE_BYTES:
        return TOO_LARGE
    try:
        data = archive.read(name)
    except (zipfile.BadZipFile, zlib.error, EOFError, RuntimeError, NotImplementedError) as error:
        return {"error": f"unreadable zip entry: {error}"}
    return describe(data, as_text)


def describe_file(path, as_text):
    try:
        archive = zipfile.ZipFile(path)
    except (zipfile.BadZipFile, UnicodeDecodeError, NotImplementedError):
        # Not an archive, or one too damaged to list: read it as a single XML document.
        if os.path.getsize(path) > MAX_TREE_BYTES:
            return TOO_LARGE
        with open(path, "rb") as file:
            return describe(file.read(), as_text)
    with archive:
        return {
            name: describe_part(archive, name, as_text)
            for name in archive.namelist()
            if name.lower().endswith(XML_PART_SUFFIXES)
        }


def main():
    sys.setrecursionlimit(100000)
    paths = sys.argv[1:]
    as_text = paths[:1] == ["--text"]
    result = {path: describe_file(path, as_text) for path in (paths[1:] if as_text else paths)}
    json.dump(result, sys.stdout, indent=1, sort_keys=True)
    sys.stdout.write("\n")


main()
