#!/usr/bin/env python3
"""Builds the .msg test fixtures in tests/fixtures/msg.

    .venv/bin/python -I packages/mail/scripts/mime-msg-fixtures.py
    .venv/bin/python -I packages/mail/scripts/mime-msg-oracle.py packages/mail/tests/fixtures/msg

Each file is assembled property by property ([MS-OXMSG]) and written with the compound file
writer of the Python package extract-msg, with RTF bodies compressed by compressed_rtf. So the
fixtures come from an implementation that is not the reader under test. The second command
then records, in oracle.json, what extract-msg reads back from them.

The files exercise what Outlook does in the field: Exchange senders and recipients known by an
X.500 name, HTML that exists only inside the compressed RTF body, HTML as bytes in a code page,
text older than Unicode, attached messages inside attached messages, a clear-signed message.
Output is deterministic.
"""

import base64
import shutil
import struct
from datetime import datetime, timezone
from pathlib import Path

import compressed_rtf
from extract_msg.ole_writer import OleWriter

FIXTURES = Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "msg"

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)
PDF = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n"

PT_LONG = 0x0003
PT_BOOLEAN = 0x000B
PT_OBJECT = 0x000D
PT_STRING8 = 0x001E
PT_UNICODE = 0x001F
PT_SYSTIME = 0x0040
PT_BINARY = 0x0102

READABLE_WRITABLE = 0x06
FILETIME_EPOCH = datetime(1601, 1, 1, tzinfo=timezone.utc)


class MapiObject:
    """One message, recipient or attachment: its fixed-size properties and its value streams."""

    def __init__(self, code_page=None):
        # A code page makes every text property 8-bit text in it, as Outlook wrote before Unicode.
        self.codec = None if code_page is None else f"cp{code_page}"
        self.entries = []
        self.streams = {}
        self.attached = None

    def long(self, tag, value):
        self.entries.append(struct.pack("<HHIiI", PT_LONG, tag, READABLE_WRITABLE, value, 0))
        return self

    def flag(self, tag, value):
        self.entries.append(struct.pack("<HHIHHI", PT_BOOLEAN, tag, READABLE_WRITABLE, int(value), 0, 0))
        return self

    def time(self, tag, moment):
        ticks = int((moment - FILETIME_EPOCH).total_seconds() * 10_000_000)
        self.entries.append(struct.pack("<HHIQ", PT_SYSTIME, tag, READABLE_WRITABLE, ticks))
        return self

    def text(self, tag, value):
        if self.codec is None:
            kind, data, terminator = PT_UNICODE, value.encode("utf-16-le"), 2
        else:
            kind, data, terminator = PT_STRING8, value.encode(self.codec), 1
        self._stream(kind, tag, data, len(data) + terminator)
        return self

    def binary(self, tag, data):
        self._stream(PT_BINARY, tag, data, len(data))
        return self

    def message(self, tag, attached):
        """An attached message: an object property whose value is a storage."""
        self.entries.append(struct.pack("<HHIII", PT_OBJECT, tag, READABLE_WRITABLE, 0xFFFFFFFF, 1))
        self.attached = (f"__substg1.0_{tag:04X}{PT_OBJECT:04X}", attached)
        return self

    def _stream(self, kind, tag, data, size):
        self.entries.append(struct.pack("<HHIII", kind, tag, READABLE_WRITABLE, size, 0))
        self.streams[f"__substg1.0_{tag:04X}{kind:04X}"] = data

    def write(self, writer, path, header):
        writer.addEntry(path + ["__properties_version1.0"], header + b"".join(self.entries))
        for name, data in self.streams.items():
            writer.addEntry(path + [name], data)


class Message(MapiObject):
    def __init__(self, code_page=None):
        super().__init__(code_page)
        self.recipients = []
        self.attachments = []

    def recipient(self, kind, name, address_type, address, smtp=None):
        recipient = MapiObject(None if self.codec is None else int(self.codec[2:]))
        recipient.long(0x3000, len(self.recipients)).long(0x0C15, kind).text(0x3001, name)
        recipient.text(0x3002, address_type).text(0x3003, address)
        if smtp is not None:
            recipient.text(0x39FE, smtp)
        self.recipients.append(recipient)
        return self

    def attachment(self):
        attachment = MapiObject(None if self.codec is None else int(self.codec[2:]))
        attachment.long(0x0E21, len(self.attachments))
        self.attachments.append(attachment)
        return attachment

    def file(self, name, data, mime=None, content_id=None):
        attachment = self.attachment().long(0x3705, 1).binary(0x3701, data)
        if name is not None:
            attachment.text(0x3707, name).text(0x3704, name[:12]).text(0x3001, name)
        if mime is not None:
            attachment.text(0x370E, mime)
        if content_id is not None:
            attachment.text(0x3712, content_id).flag(0x7FFE, True).long(0x3714, 4)
        return self

    def attach(self, display_name, attached):
        self.attachment().long(0x3705, 5).text(0x3001, display_name).message(0x3701, attached)
        return self

    def write_into(self, writer, path, top_level):
        counts = struct.pack("<8xIIII", len(self.recipients), len(self.attachments), len(self.recipients), len(self.attachments))
        # A file's own message has eight more reserved bytes in its header than an attached one.
        self.write(writer, path, counts + (b"\0" * 8 if top_level else b""))
        for number, recipient in enumerate(self.recipients):
            recipient.write(writer, path + [f"__recip_version1.0_#{number:08X}"], b"\0" * 8)
        for number, attachment in enumerate(self.attachments):
            storage = path + [f"__attach_version1.0_#{number:08X}"]
            attachment.write(writer, storage, b"\0" * 8)
            if attachment.attached is not None:
                name, attached = attachment.attached
                attached.write_into(writer, storage + [name], top_level=False)

    def save(self, name):
        writer = OleWriter()
        self.write_into(writer, [], top_level=True)
        # The named-property map every .msg has; these messages use no named properties.
        for stream in ("__substg1.0_00020102", "__substg1.0_00030102", "__substg1.0_00040102"):
            writer.addEntry(["__nameid_version1.0", stream], b"")
        writer.write(str(FIXTURES / name))


def utc(year, month, day, hour, minute, second):
    return datetime(year, month, day, hour, minute, second, tzinfo=timezone.utc)


def crlf(text):
    return text.replace("\n", "\r\n")


EXCHANGE_NAME = "/O=EXAMPLE/OU=EXCHANGE ADMINISTRATIVE GROUP (FYDIBOHF23SPDLT)/CN=RECIPIENTS/CN="

# What Outlook makes of an HTML message it renders itself: RTF that carries the HTML along.
# Markup is in \htmltag groups; text between tags is RTF text; \htmlrtf ... \htmlrtf0 is RTF only.
ENCAPSULATED_HTML = (
    r"{\rtf1\ansi\ansicpg1252\fromhtml1 \fbidis \deff0{\fonttbl" "\r\n"
    r"{\f0\fswiss Arial;}" "\r\n"
    r"{\f1\fmodern Courier New;}" "\r\n"
    r"{\f2\fnil\fcharset2 Symbol;}" "\r\n"
    r"{\f3\fswiss\fcharset128 MS Gothic;}}" "\r\n"
    r"{\colortbl\red0\green0\blue0;\red0\green0\blue255;}" "\r\n"
    r"{\*\generator Fixture 1.0;}" "\r\n"
    r"\uc1\pard\plain\deftab360 \f0\fs24 " "\r\n"
    r"{\*\htmltag19 <html>}\htmlrtf \par\htmlrtf0" "\r\n"
    r"{\*\htmltag34 <head>}" "\r\n"
    r'{\*\htmltag161 <meta http-equiv="Content-Type" content="text/html; charset=utf-8">}' "\r\n"
    r"{\*\htmltag241 <style>}{\*\htmltag241 p \{ margin: 0 \}\par .q \{ color: #555 \}}{\*\htmltag249 </style>}" "\r\n"
    r"{\*\htmltag41 </head>}" "\r\n"
    r'{\*\htmltag50 <body lang="EN-GB">}\htmlrtf \lang2057 \htmlrtf0' "\r\n"
    r"{\*\htmltag64 <p>}\htmlrtf {\htmlrtf0 Dear Ravi, caf\'e9 \u8211 ? costs 5\~\'80 &amp; \{braces\} \\ backslash " "\r\n"
    r"{\*\htmltag84 <b>}\htmlrtf {\b \htmlrtf0 bold\htmlrtf }\htmlrtf0" "\r\n"
    r"{\*\htmltag92 </b>}" "\r\n"
    r"{\*\htmltag84 <br>}\htmlrtf \line \htmlrtf0" "\r\n"
    r'{\*\htmltag84 <a href="https://example.org/a?b=1&amp;c=2">}\htmlrtf {\field{\*\fldinst{HYPERLINK "https://example.org/a?b=1&c=2"}}'
    r"{\fldrslt\cf1\ul \htmlrtf0 a link\htmlrtf }\htmlrtf0 \htmlrtf }\htmlrtf0" "\r\n"
    r"{\*\htmltag92 </a>}" "\r\n"
    r'{\*\htmltag84 <img src="cid:logo@fixture.example" width="1" height="1">}\htmlrtf {\pict\wmetafile8 0100090000}\htmlrtf0' "\r\n"
    r"\htmlrtf\par}\htmlrtf0" "\r\n"
    r"{\*\htmltag72 </p>}" "\r\n"
    r"{\*\htmltag64 <p>}\htmlrtf {\htmlrtf0 \f3 \'93\'fa\'96\'7b\'8c\'ea\f0  and \u-10179 ?\u-8704 ? done\htmlrtf\par}\htmlrtf0" "\r\n"
    r"{\*\htmltag72 </p>}" "\r\n"
    r"{\*\htmltag58 </body>}" "\r\n"
    r"{\*\htmltag27 </html>}}" "\r\n"
).encode("ascii")

PLAIN_RTF = rb"{\rtf1\ansi\ansicpg1252\deff0{\fonttbl{\f0\fswiss Arial;}}\viewkind4\uc1\pard\f0\fs20 Plain \b rich\b0  text\par}"


def exchange_received():
    """Received through Exchange: X.500 names everywhere, the HTML only inside the RTF."""
    message = Message()
    message.text(0x001A, "IPM.Note").text(0x0037, "Budget review")
    message.time(0x0039, utc(2024, 3, 5, 10, 20, 30)).time(0x0E06, utc(2024, 3, 5, 10, 20, 33))
    # The sender, twice over: who sent it and whom it was sent for, both known by their Exchange name.
    for name, kind, address, smtp in ((0x0C1A, 0x0C1E, 0x0C1F, 0x5D01), (0x0042, 0x0064, 0x0065, 0x5D02)):
        message.text(name, "Asha Verma").text(kind, "EX").text(address, EXCHANGE_NAME + "ASHA")
        message.text(smtp, "asha.verma@example.org")
    message.text(
        0x007D,
        crlf(
            "Received: from mail.example.org (192.0.2.25) by mx.example.com;\n"
            " Tue, 5 Mar 2024 10:20:31 +0000\n"
            "From: Asha Verma <asha.verma@example.org>\n"
            'To: Ravi Kumar <ravi@example.com>, "Meera Nair" <meera.nair@example.com>\n'
            "Cc: Team <team@example.com>\n"
            "Reply-To: Finance Desk <finance@example.org>\n"
            "Subject: Budget review\n"
            "Date: Tue, 5 Mar 2024 10:20:30 +0000\n"
            "Message-ID: <budget-1@example.org>\n"
            "In-Reply-To: <budget-0@example.com>\n"
            "References: <budget-root@example.com> <budget-0@example.com>\n"
            "MIME-Version: 1.0\n"
        ),
    )
    message.text(0x1000, crlf("Dear Ravi,\n\nthe budget is attached.\n"))
    message.binary(0x1009, compressed_rtf.compress(ENCAPSULATED_HTML, compressed=True))
    message.long(0x3FDE, 65001)
    message.recipient(1, "Ravi Kumar", "EX", EXCHANGE_NAME + "RAVI", smtp="ravi@example.com")
    # No Internet address in the file except in the transport headers.
    message.recipient(1, "Meera Nair", "EX", EXCHANGE_NAME + "MEERA")
    message.recipient(2, "Team", "SMTP", "team@example.com")
    message.recipient(3, "'audit@example.com'", "SMTP", "audit@example.com")
    message.file("Budget 2024.pdf", PDF, mime="application/pdf")
    message.file("logo.png", PNG, mime="image/png", content_id="logo@fixture.example")
    message.save("exchange-received.msg")


def sent_html():
    """A sent item: the HTML as bytes in the Internet code page, no transport headers."""
    message = Message()
    message.text(0x001A, "IPM.Note").text(0x0037, "Grüße aus Köln — 日本語")
    message.time(0x0039, utc(2024, 3, 7, 8, 0, 0))
    message.text(0x0C1A, "Zoë Müller").text(0x0C1E, "SMTP").text(0x0C1F, "zoe@example.org")
    message.text(0x1035, "<sent-1@example.org>").text(0x1042, "<orig-1@example.com>")
    message.text(0x1039, "<root-1@example.com> <orig-1@example.com>")
    message.text(0x1000, crlf("Hallo Jürgen,\n\nGrüße — 日本語.\n"))
    message.binary(0x1013, "<html><body><p>Hallo Jürgen,</p><p>Grüße — 日本語.</p></body></html>".encode("utf-8"))
    message.long(0x3FDE, 65001)
    message.recipient(1, "Jürgen Groß", "SMTP", "juergen@example.com")
    message.recipient(2, "juergen.zwei@example.com", "SMTP", "juergen.zwei@example.com")
    # No media type on the first, no name on the second: the reader has to supply them.
    message.file("notes.txt", b"line one\r\nline two\r\n")
    message.file(None, PNG, mime="image/png")
    message.save("sent-html.msg")


def legacy_cyrillic():
    """Written before Outlook stored Unicode: 8-bit text, in the code page of the writer's language."""
    message = Message(code_page=1251)
    # Old Outlook marks the "RE: " in front of a subject: U+0001, then the length of the prefix plus one.
    message.text(0x001A, "IPM.Note").text(0x0037, "\x01\x05RE: Счёт за март")
    message.long(0x3FF1, 1049).long(0x3FDE, 1251)
    message.time(0x0039, utc(2002, 3, 15, 10, 0, 0))
    message.text(0x0C1A, "Иван Петров").text(0x0C1E, "SMTP").text(0x0C1F, "ivan@example.ru")
    message.text(0x1000, crlf("Здравствуйте!\nСчёт во вложении.\n"))
    message.binary(0x1013, "<html><body><p>Здравствуйте!</p></body></html>".encode("cp1251"))
    message.recipient(1, "Анна Смирнова", "SMTP", "anna@example.ru")
    message.file("счёт.txt", "Итого: 100".encode("cp1251"), mime="text/plain")
    message.save("legacy-cyrillic.msg")


def attached_messages():
    """A forward with the original attached, which has an attachment and an attached message of its own."""
    innermost = Message()
    innermost.text(0x001A, "IPM.Note").text(0x0037, "Directions")
    innermost.text(0x0C1A, "Meera Nair").text(0x0C1E, "SMTP").text(0x0C1F, "meera.nair@example.com")
    innermost.time(0x0039, utc(2024, 3, 1, 9, 0, 0))
    innermost.text(0x1000, crlf("Take the second exit.\n"))
    innermost.recipient(1, "Asha Verma", "SMTP", "asha.verma@example.org")

    original = Message()
    original.text(0x001A, "IPM.Note").text(0x0037, "Site visit")
    original.text(0x0C1A, "Ravi Kumar").text(0x0C1E, "SMTP").text(0x0C1F, "ravi@example.com")
    original.time(0x0039, utc(2024, 3, 2, 12, 0, 0))
    original.text(0x1000, crlf("The plan is attached.\n"))
    original.binary(0x1013, b"<html><body><p>The plan is attached.</p></body></html>").long(0x3FDE, 20127)
    original.recipient(1, "Asha Verma", "SMTP", "asha.verma@example.org")
    original.recipient(2, "Meera Nair", "SMTP", "meera.nair@example.com")
    original.file("plan.pdf", PDF, mime="application/pdf")
    original.attach("Directions", innermost)

    forward = Message()
    forward.text(0x001A, "IPM.Note").text(0x0037, "FW: Site visit")
    # An Exchange sender whose Internet address is nowhere but in the transport headers.
    forward.text(0x0C1A, "Asha Verma").text(0x0C1E, "EX").text(0x0C1F, EXCHANGE_NAME + "ASHA")
    forward.text(0x0042, "Asha Verma").text(0x0064, "EX").text(0x0065, EXCHANGE_NAME + "ASHA")
    forward.text(
        0x007D,
        crlf(
            "Microsoft Mail Internet Headers Version 2.0\n"
            "Received: from mail.example.org by mx.example.com; Mon, 4 Mar 2024 08:00:01 +0000\n"
            "From: Asha Verma <asha.verma@example.org>\n"
            "To: Finance <finance@example.com>\n"
            "Subject: FW: Site visit\n"
            "Date: Mon, 4 Mar 2024 08:00:00 +0000\n"
            "Message-ID: <forward-1@example.org>\n"
        ),
    )
    forward.time(0x0E06, utc(2024, 3, 4, 8, 0, 2))
    forward.text(0x1000, crlf("See the attached message.\n"))
    forward.recipient(1, "Finance", "SMTP", "finance@example.com")
    # Outlook's name for an attached message is no file name.
    forward.attach("Site visit (12 KB)", original)
    forward.file("outer.txt", b"outer")
    forward.save("attached-messages.msg")


def clear_signed():
    """S/MIME clear-signed: the envelope has one attachment, the signed MIME entity with the real content."""
    entity = crlf(
        'Content-Type: multipart/signed; protocol="application/x-pkcs7-signature";\n'
        ' micalg=SHA1; boundary="signed"\n'
        "\n"
        "--signed\n"
        'Content-Type: multipart/mixed; boundary="inner"\n'
        "\n"
        "--inner\n"
        "Content-Type: text/plain; charset=utf-8\n"
        "\n"
        "The signed text.\n"
        "--inner\n"
        'Content-Type: application/pdf; name="signed.pdf"\n'
        'Content-Disposition: attachment; filename="signed.pdf"\n'
        "Content-Transfer-Encoding: base64\n"
        "\n"
        + base64.encodebytes(PDF).decode("ascii")
        + "--inner--\n"
        "--signed\n"
        'Content-Type: application/x-pkcs7-signature; name="smime.p7s"\n'
        "Content-Transfer-Encoding: base64\n"
        'Content-Disposition: attachment; filename="smime.p7s"\n'
        "\n"
        + base64.encodebytes(b"not a real signature, the reader does not verify it").decode("ascii")
        + "--signed--\n"
    ).encode("ascii")
    message = Message()
    message.text(0x001A, "IPM.Note.SMIME.MultipartSigned").text(0x0037, "Signed contract")
    message.text(0x0C1A, "Asha Verma").text(0x0C1E, "SMTP").text(0x0C1F, "asha.verma@example.org")
    message.time(0x0039, utc(2024, 3, 8, 17, 45, 0))
    message.recipient(1, "Ravi Kumar", "SMTP", "ravi@example.com")
    message.file("smime.p7m", entity, mime="multipart/signed")
    message.save("clear-signed.msg")


def rich_text_draft():
    """A rich-text draft: RTF that is not HTML in disguise, nobody's address, no dates."""
    message = Message()
    message.text(0x001A, "IPM.Note").text(0x0037, "Draft in rich text")
    message.text(0x0E04, "Ravi Kumar; meera.nair@example.com").text(0x0E03, "Team")
    message.text(0x1000, crlf("Plain rich text\n"))
    # Stored uncompressed, which the compressed-RTF container also allows.
    message.binary(0x1009, compressed_rtf.compress(PLAIN_RTF, compressed=False))
    message.save("rich-text-draft.msg")


def sent_on_behalf():
    """Sent by an assistant for a director: the sender's address is not the author's."""
    message = Message()
    message.text(0x001A, "IPM.Note").text(0x0037, "On behalf of the director")
    message.time(0x0039, utc(2024, 3, 11, 9, 0, 0))
    message.text(0x0042, "Devika Rao").text(0x0064, "EX").text(0x0065, EXCHANGE_NAME + "DEVIKA")
    message.text(0x0C1A, "Arjun Mehta").text(0x0C1E, "EX").text(0x0C1F, EXCHANGE_NAME + "ARJUN")
    message.text(0x5D01, "arjun.mehta@example.org")
    message.text(0x1000, crlf("Sent for Devika.\n"))
    message.recipient(1, "Ravi Kumar", "SMTP", "ravi@example.com")
    message.save("sent-on-behalf.msg")


def one_person_two_forms():
    """The author under an Exchange name, the sender under an Internet address: the same person."""
    message = Message()
    message.text(0x001A, "IPM.Note").text(0x0037, "One person, two forms")
    message.time(0x0039, utc(2024, 3, 11, 10, 0, 0))
    message.text(0x0042, "Asha Verma").text(0x0064, "EX").text(0x0065, EXCHANGE_NAME + "ASHA")
    message.text(0x0C1A, "Asha Verma").text(0x0C1E, "SMTP").text(0x0C1F, "asha.verma@example.org")
    message.text(0x1000, crlf("Body.\n"))
    message.recipient(1, "Ravi Kumar", "SMTP", "ravi@example.com")
    message.save("one-person-two-forms.msg")


def word_document():
    """Not a message at all, but in the same container: what an old .doc looks like from outside."""
    writer = OleWriter()
    writer.addEntry(["WordDocument"], b"\xec\xa5\xc1\x00" + b"\0" * 508)
    writer.addEntry(["1Table"], b"\0" * 64)
    writer.write(str(FIXTURES / "word-document.doc"))


if __name__ == "__main__":
    shutil.rmtree(FIXTURES, ignore_errors=True)
    FIXTURES.mkdir(parents=True)
    builders = (
        exchange_received,
        sent_html,
        legacy_cyrillic,
        attached_messages,
        clear_signed,
        rich_text_draft,
        sent_on_behalf,
        one_person_two_forms,
        word_document,
    )
    for build in builders:
        build()
    print(f"{len(list(FIXTURES.iterdir()))} files in {FIXTURES}")
