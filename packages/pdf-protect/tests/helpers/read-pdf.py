"""Opens PDFs with another PDF library and prints what that library sees, as JSON.

    read-pdf.py <pypdf|pdfium|mupdf|pdfminer> < jobs.json

The jobs are a JSON array of {"file": ..., "password": ... or null}. The answer is an array with,
for each job, what was read, or {"locked": true} when the library refused the file without the
right password. One process reads many files because starting these libraries is slow.
"""

import json
import sys


def with_pypdf(path, password):
    from pypdf import PdfReader

    reader = PdfReader(path)
    if reader.is_encrypted and not reader.decrypt(password or ""):
        return None
    fields = reader.get_fields() or {}
    links = [
        str(annotation.get_object()["/A"]["/URI"])
        for page in reader.pages
        for annotation in page.get("/Annots", [])
        if "/A" in annotation.get_object() and "/URI" in annotation.get_object()["/A"]
    ]
    return {
        "pages": len(reader.pages),
        "text": [page.extract_text() for page in reader.pages],
        "title": reader.metadata.title if reader.metadata else None,
        "outlines": [item.title for item in reader.outline if not isinstance(item, list)],
        "fields": {name: str(field.value) for name, field in fields.items()},
        "links": links,
    }


def with_pdfium(path, password):
    import pypdfium2 as pdfium

    try:
        document = pdfium.PdfDocument(path, password=password)
    except pdfium.PdfiumError as error:
        if "password" in str(error).lower():
            return None
        raise
    return {
        "pages": len(document),
        "text": [page.get_textpage().get_text_bounded() for page in document],
        "title": document.get_metadata_value("Title"),
        "outlines": [item.get_title() for item in document.get_toc()],
    }


def with_mupdf(path, password):
    import pymupdf

    document = pymupdf.open(path)
    if document.needs_pass and not (password and document.authenticate(password)):
        return None
    return {
        "pages": document.page_count,
        "text": [page.get_text() for page in document],
        "title": document.metadata.get("title"),
        "outlines": [title for _, title, _ in document.get_toc()],
    }


def with_pdfminer(path, password):
    from pdfminer.high_level import extract_pages
    from pdfminer.layout import LTTextContainer
    from pdfminer.pdfdocument import PDFPasswordIncorrect

    try:
        pages = list(extract_pages(path, password=password or ""))
    except PDFPasswordIncorrect:
        return None
    text = ["".join(item.get_text() for item in page if isinstance(item, LTTextContainer)) for page in pages]
    return {"pages": len(pages), "text": text}


READERS = {"pypdf": with_pypdf, "pdfium": with_pdfium, "mupdf": with_mupdf, "pdfminer": with_pdfminer}


def main(argv):
    if len(argv) != 1 or argv[0] not in READERS:
        sys.exit(__doc__)
    answers = []
    for job in json.load(sys.stdin):
        seen = READERS[argv[0]](job["file"], job.get("password"))
        answers.append({"locked": True} if seen is None else {"locked": False, **seen})
    json.dump(answers, sys.stdout)


if __name__ == "__main__":
    main(sys.argv[1:])
