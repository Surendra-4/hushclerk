"""Reads the mail in an .olm archive with Python's zipfile and expat, sharing no code with the reader.

Prints one JSON document: for every message file, its position among the archive's entries, its
fields exactly as the XML states them, and the size and SHA-256 of each attachment's archive
entry. real-archives.test.ts compares the TypeScript reader against it on real exports.

usage: olm-oracle.py <archive.olm>
"""

import hashlib
import json
import sys
import xml.etree.ElementTree as ET
import zipfile

MESSAGES = "/com.microsoft.__Messages/"
ATTACHMENTS = "/com.microsoft.__Attachments/"


def text(email, tag):
    node = email.find(tag)
    return None if node is None else node.text or ""


def addresses(email, tag):
    return [
        {"name": node.get("OPFContactEmailAddressName"), "address": node.get("OPFContactEmailAddressAddress")}
        for node in email.findall(tag + "/emailAddress")
    ]


def attachments(email, archive, names):
    found = []
    for node in email.findall("OPFMessageCopyAttachmentList/messageAttachment"):
        url = node.get("OPFAttachmentURL")
        data = archive.read(url) if url in names else None
        found.append(
            {
                "name": node.get("OPFAttachmentName"),
                "contentType": node.get("OPFAttachmentContentType"),
                "contentId": node.get("OPFAttachmentContentID"),
                "size": None if data is None else len(data),
                "sha256": None if data is None else hashlib.sha256(data).hexdigest(),
            }
        )
    return found


def message(index, name, archive, names):
    email = ET.fromstring(archive.read(name)).find("email")
    body = text(email, "OPFMessageCopyBody")
    html_body = text(email, "OPFMessageCopyHTMLBody")
    return {
        "index": index,
        "path": name,
        "subject": text(email, "OPFMessageCopySubject"),
        "from": addresses(email, "OPFMessageCopyFromAddresses"),
        "sender": addresses(email, "OPFMessageCopySenderAddress"),
        "to": addresses(email, "OPFMessageCopyToAddresses"),
        "cc": addresses(email, "OPFMessageCopyCCAddresses"),
        "bcc": addresses(email, "OPFMessageCopyBCCAddresses"),
        "sent": text(email, "OPFMessageCopySentTime"),
        "received": text(email, "OPFMessageCopyReceivedTime"),
        "messageId": text(email, "OPFMessageCopyMessageID"),
        "hasHtml": text(email, "OPFMessageGetHasHTML"),
        "bodiesMatch": body == html_body,
        "bodySha256": None if html_body is None else hashlib.sha256(html_body.encode("utf-8")).hexdigest(),
        "attachments": attachments(email, archive, names),
    }


def main(path):
    with zipfile.ZipFile(path) as archive:
        names = set(archive.namelist())
        # `index` is the entry's position in the central directory, directory entries counted.
        files = [
            (index, name)
            for index, name in enumerate(archive.namelist())
            if MESSAGES in "/" + name and ATTACHMENTS not in name and name.endswith(".xml")
        ]
        json.dump([message(index, name, archive, names) for index, name in files], sys.stdout)


if __name__ == "__main__":
    main(sys.argv[1])
