"""What Python's standard library reads from the mail files this package writes.

    mail-oracle.py eml FILE...     each file parsed by email (policy=default), as a JSON list
    mail-oracle.py mbox FILE       the messages mailbox.mbox finds, each parsed the same way

Used only by the tests, as an independent reader. Nothing here is part of the product.
"""

import base64
import hashlib
import json
import mailbox
import re
import sys
from email import policy
from email.header import decode_header, make_header
from email.parser import BytesParser
from email.utils import getaddresses

ADDRESS_HEADERS = ["From", "To", "Cc", "Bcc", "Reply-To"]


def rfc2047_names(raw_header):
    """Display names decoded by the older email.header API, with the address each belongs to.

    RFC 2047 6.2 says white space between adjacent encoded words is dropped. The older API does
    that. Python 3.12's policy.default parser does not do it inside display names: it shows a
    name written as two encoded words with a space between them.
    """
    unfolded = raw_header.replace("\r\n", "").replace("\n", "")
    return [(str(make_header(decode_header(name))), spec) for name, spec in getaddresses([unfolded])]


def addresses(message, legacy, name):
    header = message[name]
    if header is None:
        return None
    older = rfc2047_names(str(legacy[name]))
    out = []
    for index, address in enumerate(header.addresses):
        # The older parser is trusted for a name only where it found the same address.
        agrees = len(older) == len(header.addresses) and older[index][1] == address.addr_spec
        out.append(
            {
                "name": address.display_name,
                "rfc2047Name": older[index][0] if agrees else None,
                "local": address.username,
                "domain": address.domain,
            }
        )
    return out


def part_tree(part):
    node = {
        "type": part.get_content_type(),
        "disposition": part.get_content_disposition(),
        "filename": part.get_filename(),
        "contentId": part["Content-ID"],
        "encoding": part["Content-Transfer-Encoding"],
        "params": dict(part["Content-Type"].params) if part["Content-Type"] is not None else {},
        "defects": [type(defect).__name__ for defect in part.defects],
        "headerDefects": {
            name: [str(defect) for defect in value.defects] for name, value in part.items() if value.defects
        },
    }
    if part.is_multipart():
        node["parts"] = [part_tree(child) for child in part.iter_parts()]
        return node
    data = part.get_payload(decode=True) or b""
    node["size"] = len(data)
    node["sha256"] = hashlib.sha256(data).hexdigest()
    if part.get_content_maintype() == "text":
        node["text"] = data.decode(part.get_content_charset() or "ascii")
    elif len(data) <= 4096:
        node["base64"] = base64.b64encode(data).decode("ascii")
    return node


def describe(raw):
    message = BytesParser(policy=policy.default).parsebytes(raw)
    legacy = BytesParser(policy=policy.compat32).parsebytes(raw, headersonly=True)
    lines = raw.split(b"\r\n")
    head = raw.split(b"\r\n\r\n", 1)[0]
    date = message["Date"]
    return {
        "headers": [[name, str(value)] for name, value in message.items()],
        "subject": None if message["Subject"] is None else str(message["Subject"]),
        "date": None if date is None or date.datetime is None else date.datetime.isoformat(),
        "addresses": {name: addresses(message, legacy, name) for name in ADDRESS_HEADERS},
        "messageId": message["Message-ID"],
        "inReplyTo": message["In-Reply-To"],
        "references": message["References"],
        "mimeVersion": message["MIME-Version"],
        "tree": part_tree(message),
        # How the bytes are laid out, which the parser forgives but the standards do not.
        "longestLine": max(len(line) for line in lines),
        "longestHeaderLine": max(len(line) for line in head.split(b"\r\n")),
        "bareLineBreaks": len(re.findall(rb"(?<!\r)\n|\r(?!\n)", raw)),
        "headIsAscii": all(byte < 128 for byte in head),
    }


def main():
    mode = sys.argv[1]
    if mode == "eml":
        out = []
        for path in sys.argv[2:]:
            with open(path, "rb") as file:
                out.append(describe(file.read()))
    elif mode == "mbox":
        box = mailbox.mbox(sys.argv[2], create=False)
        out = []
        for key in box.keys():
            message = box.get_message(key)
            raw = box.get_bytes(key)
            out.append(
                {
                    "from": message.get_from(),
                    "rawBase64": base64.b64encode(raw).decode("ascii"),
                    "parsed": describe(raw.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")),
                }
            )
    else:
        raise SystemExit(f"unknown mode {mode}")
    json.dump(out, sys.stdout)


main()
