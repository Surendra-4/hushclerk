#!/usr/bin/env python3
"""Records what an independent reader makes of the .msg sample files.

    .venv/bin/python -I packages/mail/scripts/mime-msg-oracle.py [folder]

Reads every .msg under packages/mail/corpus/msg (or the folder given) with the Python package
extract-msg and writes what it finds to oracle.json in that folder: subject, sender, recipients,
dates, bodies, attachments and attached messages. tests/msg compares the MSG reader with that
file. Neither the sample files nor the oracle's output are committed.

extract-msg is installed for this purpose only (pip install extract-msg); nothing of it ships.
"""

import hashlib
import json
import logging
import sys
from datetime import timezone
from pathlib import Path

import extract_msg
from extract_msg.enums import AttachmentType

logging.disable(logging.CRITICAL)

DEFAULT_FOLDER = Path(__file__).resolve().parent.parent / "corpus" / "msg"

# PidTagInternetCodepage values and the Python codec for each. HTML stored as bytes is in this code page.
CODECS = {20127: "cp1252", 28591: "cp1252", 28592: "iso8859_2", 65001: "utf-8", 1250: "cp1250", 1251: "cp1251", 1252: "cp1252", 950: "cp950", 932: "cp932", 936: "gbk", 949: "cp949"}


def iso(moment):
    if moment is None:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + "%03dZ" % (moment.microsecond // 1000)


def attempt(read):
    """A property of a damaged file may raise when it is read; the oracle then has no value for it."""
    try:
        return read()
    except Exception:  # noqa: BLE001 - whatever the oracle chokes on, it has no opinion
        return None


def html_of(message):
    """The HTML body as text, and where it came from.

    "property": the HTML property, as bytes in the Internet code page. "text property": the same
    property stored as text. "rtf": recovered from an RTF body that wraps HTML. "generated": the
    message has no HTML, and extract-msg made some from the plain text; there is nothing to compare.
    """
    stored = attempt(lambda: message.getStream("__substg1.0_10130102"))
    body = attempt(lambda: message.htmlBody)
    if not body:
        return None, None
    if stored:
        code_page = attempt(lambda: message.props["3FDE0003"].value)
        return body.decode(CODECS.get(code_page, "utf-8"), "replace"), "property"
    if attempt(lambda: message.getStringStream("__substg1.0_1013")):
        return body.decode("utf-8", "replace"), "text property"
    rtf = attempt(lambda: message.rtfBody) or b""
    return body.decode("utf-8", "replace"), "rtf" if b"\\fromhtml1" in rtf[:1024] else "generated"


def describe(message):
    html, html_source = html_of(message)
    described = {
        "class": attempt(lambda: message.classType),
        "subject": attempt(lambda: message.subject),
        "sender": attempt(lambda: message.sender),
        "date": iso(attempt(lambda: message.date)),
        "messageId": attempt(lambda: message.messageId),
        "inReplyTo": attempt(lambda: message.inReplyTo),
        "body": attempt(lambda: message.body),
        "html": html,
        "htmlSource": html_source,
        "recipients": [],
        "attachments": [],
    }
    for recipient in attempt(lambda: message.recipients) or []:
        described["recipients"].append(
            {
                "type": attempt(lambda: int(recipient.type)),
                "name": attempt(lambda: recipient.name),
                "email": attempt(lambda: recipient.email),
                "smtp": attempt(lambda: recipient.smtpAddress),
            }
        )
    for attachment in attempt(lambda: message.attachments) or []:
        kind = attempt(lambda: attachment.type)
        data = attempt(lambda: attachment.data)
        entry = {
            "kind": None if kind is None else kind.name,
            "name": attempt(lambda: attachment.longFilename) or attempt(lambda: attachment.shortFilename) or attempt(lambda: attachment.displayName),
            "contentId": attempt(lambda: attachment.cid),
            "contentType": attempt(lambda: attachment.mimetype),
            "size": None,
            "sha256": None,
            "message": None,
        }
        if kind == AttachmentType.MSG and data is not None:
            entry["message"] = describe(data)
        elif isinstance(data, bytes):
            entry["size"] = len(data)
            entry["sha256"] = hashlib.sha256(data).hexdigest()
        described["attachments"].append(entry)
    return described


def read(path):
    try:
        message = extract_msg.openMsg(str(path), delayAttachments=False)
    except Exception as error:  # noqa: BLE001 - the oracle rejecting a file is itself the finding
        return {"error": f"{type(error).__name__}: {error}"[:200]}
    try:
        return describe(message)
    finally:
        attempt(message.close)


def main():
    folder = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else DEFAULT_FOLDER
    files = sorted(path for path in folder.rglob("*.msg") if path.is_file())
    oracle = {path.relative_to(folder).as_posix(): read(path) for path in files}

    def clean(item):
        if isinstance(item, str):
            return item.encode("utf-8", "surrogatepass").decode("utf-8", "replace")
        if isinstance(item, list):
            return [clean(entry) for entry in item]
        if isinstance(item, dict):
            return {key: clean(entry) for key, entry in item.items()}
        return item

    (folder / "oracle.json").write_text(json.dumps(clean(oracle), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    failed = sum(1 for entry in oracle.values() if "error" in entry)
    print(f"{len(oracle)} files read, {failed} the oracle could not open; wrote {folder / 'oracle.json'}")


if __name__ == "__main__":
    main()
