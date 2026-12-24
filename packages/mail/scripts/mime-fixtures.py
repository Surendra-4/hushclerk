#!/usr/bin/env python3
"""Builds the MIME test fixtures and records what Python reads from them.

    .venv/bin/python packages/mail/scripts/mime-fixtures.py

Writes tests/fixtures/eml/*.eml and tests/fixtures/mbox/*.mbox, and next to each set an
oracle.json holding what Python's email parser (policy=default) and mailbox module read from
those same bytes. The tests compare the readers with that file, so the expected values never
come from the code under test. Output is deterministic: running it again changes nothing.

Where Python and a mail client legitimately differ (Python does not guess at a wrong charset
label, for one), the fixture names the field under "unverified" with the reason, and a test
states the expected value by hand instead.
"""

import base64
import hashlib
import json
import mailbox
import re
import shutil
import tempfile
from datetime import timezone
from email import policy
from email.header import decode_header, make_header
from email.message import EmailMessage
from email.parser import BytesParser
from pathlib import Path

FIXTURES = Path(__file__).resolve().parent.parent / "tests" / "fixtures"

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
)
PDF = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n"


def crlf(text):
    """Source text of a hand-written message: LF in this file, CRLF on the wire."""
    return text.replace("\n", "\r\n")


def frozen(message):
    """Serialises a message built with the email package, with boundaries that do not change between runs."""
    multiparts = [part for part in message.walk() if part.get_content_maintype() == "multipart"]
    for number, part in enumerate(multiparts):
        part.set_boundary(f"=_part_{number}_fixture_=")
    return message.as_bytes()


def envelope(subject, sender, to, date, message_id, wire=policy.SMTP):
    message = EmailMessage(policy=wire)
    message["From"] = sender
    message["To"] = to
    message["Subject"] = subject
    message["Date"] = date
    message["Message-ID"] = message_id
    return message


# --- Well-formed messages, built with the email package -------------------------------------


def plain_ascii():
    message = envelope(
        "Quarterly figures",
        "Asha Verma <asha@example.org>",
        "Ravi Kumar <ravi@example.com>",
        "Tue, 05 Mar 2024 10:20:30 +0530",
        "<plain-1@example.org>",
    )
    message.set_content("Hello Ravi,\n\nThe figures are attached to my next mail.\n\nAsha\n")
    return frozen(message)


def alternative():
    message = envelope(
        "Réunion d’équipe — jeudi",
        "Zoë Müller <zoe@example.org>",
        "Jürgen Groß <juergen@example.com>, team@example.com",
        "Thu, 07 Mar 2024 08:00:00 +0100",
        "<alt-1@example.org>",
    )
    message["Cc"] = "Søren <soren@example.net>"
    message["Reply-To"] = "Bureau <bureau@example.org>"
    message.set_content("Bonjour,\n\nLa réunion est à 10 h — salle « Curie ».\n", cte="quoted-printable")
    message.add_alternative(
        "<html><body><p>Bonjour,</p><p>La réunion est à <b>10&nbsp;h</b> — salle « Curie ».</p></body></html>\n",
        subtype="html",
        cte="quoted-printable",
    )
    return frozen(message)


def attachments():
    message = envelope(
        "Invoice and notes",
        "accounts@example.org",
        "Ravi Kumar <ravi@example.com>",
        "Fri, 08 Mar 2024 17:45:00 +0000",
        "<att-1@example.org>",
    )
    message.set_content("Both files are attached.\n")
    message.add_attachment(PDF, maintype="application", subtype="pdf", filename="invoice-2024-03.pdf")
    message.add_attachment("line one\nline two\n", subtype="plain", filename="notes.txt")
    # A name outside ASCII goes out as an RFC 2231 parameter (filename*=utf-8''...).
    message.add_attachment(b"\x00\x01\x02\x03binary", maintype="application", subtype="octet-stream", filename="€ rates – März.bin")
    return frozen(message)


def inline_images():
    message = envelope(
        "Logo proofs",
        "Design <design@example.org>",
        "ravi@example.com",
        "Sat, 09 Mar 2024 09:00:00 -0500",
        "<inline-1@example.org>",
    )
    message.set_content("The proofs are in the HTML version.\n")
    message.add_alternative(
        '<html><body><p>Proof:</p><img src="cid:logo@fixture"><p>And a link, not an image: cid-free.</p></body></html>\n',
        subtype="html",
    )
    html = message.get_payload()[1]
    html.add_related(PNG, maintype="image", subtype="png", cid="<logo@fixture>", filename="logo.png")
    # Carries a Content-ID like an inline image, but nothing in the HTML shows it.
    html.add_related(PNG, maintype="image", subtype="png", cid="<unused@fixture>", filename="unused.png")
    message.add_attachment(PDF, maintype="application", subtype="pdf", filename="proofs.pdf")
    return frozen(message)


def threading():
    message = envelope(
        "Re: Re: Site visit",
        "ravi@example.com",
        "asha@example.org",
        "Mon, 11 Mar 2024 12:00:00 +0530",
        "<thread-3@example.com>",
    )
    message["In-Reply-To"] = "<thread-2@example.org>"
    message["References"] = "<thread-1@example.com> <thread-2@example.org>"
    message.set_content("Confirmed.\n")
    return frozen(message)


def calendar_invite():
    message = envelope(
        "Invitation: Budget review",
        "Asha Verma <asha@example.org>",
        "ravi@example.com",
        "Tue, 12 Mar 2024 06:30:00 +0000",
        "<cal-1@example.org>",
    )
    message.set_content("You are invited to: Budget review\n")
    message.add_alternative("<html><body><p>You are invited to: <b>Budget review</b></p></body></html>\n", subtype="html")
    ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nSUMMARY:Budget review\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
    message.get_payload().append(_calendar_part(ics))
    return frozen(message)


def _calendar_part(ics):
    part = EmailMessage(policy=policy.SMTP)
    part.set_content(ics, subtype="calendar", cte="7bit")
    part.set_param("method", "REQUEST")
    return part


def lf_line_endings():
    """The same kind of message as a Unix tool saves it: LF only."""
    message = envelope(
        "Saved with LF line ends",
        "asha@example.org",
        "ravi@example.com",
        "Wed, 13 Mar 2024 23:59:59 +0000",
        "<lf-1@example.org>",
        wire=policy.default,
    )
    message.set_content("First line\nSecond line\n")
    message.add_attachment(PDF, maintype="application", subtype="pdf", filename="lf.pdf")
    return frozen(message)


# --- Messages written by hand: exact bytes matter ---------------------------------------------


def rfc2047_headers():
    return crlf(
        "From: =?ISO-8859-1?Q?J=F6rg_M=FCller?= <joerg@example.org>\n"
        "To: =?UTF-8?B?0JjQstCw0L0g0J/QtdGC0YDQvtCy?= <ivan@example.com>,\n"
        " =?utf-8?q?Ren=C3=A9e?= <renee@example.com>\n"
        "Cc: =?Shift_JIS?B?k2OShg==?= <tanaka@example.jp>\n"
        "Subject: =?UTF-8?Q?=E2=9C=88_Flight?= =?UTF-8?Q?_itinerary_?=\n"
        " =?ISO-8859-1?Q?f=FCr?= Mittwoch (ref =?US-ASCII?Q?A=5FB?=)\n"
        "Date: Thu, 14 Mar 2024 07:08:09 +0900 (JST)\n"
        "Message-ID: <words-1@example.org>\n"
        "MIME-Version: 1.0\n"
        "Content-Type: text/plain; charset=us-ascii\n"
        "\n"
        "Encoded words in every address header and in the subject.\n"
    ).encode("ascii")


def charset_message(charset, subject, body, transfer):
    """A text/plain message in a legacy charset, its subject an encoded word in the same charset."""
    encoded_subject = "=?%s?B?%s?=" % (charset, base64.b64encode(subject.encode(charset)).decode("ascii"))
    head = crlf(
        "From: sender@example.org\n"
        "To: reader@example.com\n"
        f"Subject: {encoded_subject}\n"
        "Date: Fri, 15 Mar 2024 10:00:00 +0000\n"
        f"Message-ID: <charset-{charset.lower()}@example.org>\n"
        "MIME-Version: 1.0\n"
        f"Content-Type: text/plain; charset={charset}\n"
        f"Content-Transfer-Encoding: {transfer}\n"
        "\n"
    ).encode("ascii")
    raw = crlf(body).encode(charset)
    if transfer == "base64":
        payload = base64.encodebytes(raw).replace(b"\n", b"\r\n")
    elif transfer == "quoted-printable":
        payload = _quoted_printable(raw)
    else:
        payload = raw
    return head + payload


def _quoted_printable(raw):
    out = bytearray()
    column = 0
    for byte in raw:
        if byte in (0x0D, 0x0A):
            out.append(byte)
            column = 0
            continue
        piece = bytes([byte]) if 0x20 <= byte <= 0x7E and byte != 0x3D else b"=%02X" % byte
        if column + len(piece) > 72:
            out += b"=\r\n"
            column = 0
        out += piece
        column += len(piece)
    return bytes(out)


CHARSETS = {
    "ISO-8859-1": ("Größe und Maße", "Die Größe beträgt 5 m, die Maße stehen im Anhang.\nFrançais: déjà vu.\n", "8bit"),
    "ISO-8859-2": ("Zażółć gęślą jaźń", "Příliš žluťoučký kůň úpěl ďábelské ódy.\n", "quoted-printable"),
    "ISO-8859-15": ("Prix en euros", "Le prix est de 15 € pour l’œuvre.\n".replace("’", "'"), "8bit"),
    "windows-1252": ("“Smart” quotes — and a dash", "It’s priced at €20 — “final” offer…\n", "quoted-printable"),
    "windows-1251": ("Счёт за март", "Здравствуйте!\nСчёт во вложении.\n", "base64"),
    "KOI8-R": ("Привет из прошлого", "Это письмо в кодировке КОИ-8.\n", "8bit"),
    "windows-1256": ("مرحبا", "هذه رسالة تجريبية.\n", "base64"),
    "Shift_JIS": ("会議のお知らせ", "明日の会議は十時からです。\nよろしくお願いします。\n", "base64"),
    "ISO-2022-JP": ("見積書の送付", "見積書を添付いたします。\nご確認ください。\n", "7bit"),
    "EUC-KR": ("회의 일정", "내일 회의는 열 시에 시작합니다.\n", "base64"),
    "GB2312": ("会议通知", "明天的会议十点开始。\n请准时参加。\n", "quoted-printable"),
    "Big5": ("會議通知", "明天的會議十點開始。\n", "base64"),
}

INNER_MESSAGE = crlf(
    "From: Original Sender <original@example.net>\n"
    "To: asha@example.org\n"
    "Subject: Original: delivery schedule\n"
    "Date: Mon, 04 Mar 2024 16:00:00 +0000\n"
    "Message-ID: <inner-1@example.net>\n"
    "MIME-Version: 1.0\n"
    'Content-Type: multipart/mixed; boundary="inner-boundary"\n'
    "\n"
    "--inner-boundary\n"
    "Content-Type: text/plain; charset=utf-8\n"
    "\n"
    "The schedule is attached.\n"
    "--inner-boundary\n"
    'Content-Type: application/pdf; name="schedule.pdf"\n'
    'Content-Disposition: attachment; filename="schedule.pdf"\n'
    "Content-Transfer-Encoding: base64\n"
    "\n"
    + base64.encodebytes(PDF).decode("ascii")
    + "--inner-boundary--\n"
).encode("ascii")


def nested_message():
    """A forwarded message as an attachment. It has no file name of its own, and an attachment that is not the outer message's."""
    head = crlf(
        "From: Asha Verma <asha@example.org>\n"
        "To: ravi@example.com\n"
        "Subject: Fwd: delivery schedule\n"
        "Date: Tue, 05 Mar 2024 09:00:00 +0000\n"
        "Message-ID: <nested-1@example.org>\n"
        "MIME-Version: 1.0\n"
        'Content-Type: multipart/mixed; boundary="outer-boundary"\n'
        "\n"
        "--outer-boundary\n"
        "Content-Type: text/plain; charset=utf-8\n"
        "\n"
        "See the forwarded message.\n"
        "--outer-boundary\n"
        "Content-Type: message/rfc822\n"
        "Content-Disposition: inline\n"
        "\n"
    ).encode("ascii")
    return head + INNER_MESSAGE + b"\r\n--outer-boundary--\r\n"


def address_forms():
    return crlf(
        'From: "Verma, Asha (Finance)" <asha@example.org>\n'
        "To: Board: chair@example.com, Vice Chair <vice@example.com>;, plain@example.com,\n"
        " <angle@example.com>\n"
        "To: second-header@example.com\n"
        "Cc: undisclosed-recipients:;\n"
        "Bcc: hidden@example.com\n"
        "Reply-To: replies@example.org, Other <other@example.org>\n"
        "Subject: Address forms\n"
        "Date: Sat, 16 Mar 2024 01:02:03 -0800\n"
        "Message-ID: <addresses-1@example.org>\n"
        "\n"
        "Groups, quoted names and a repeated To header.\n"
    ).encode("ascii")


def comment_as_name():
    """The RFC 822 habit of giving the name in a comment after the address."""
    return crlf(
        "From: old-style@example.org (Old Style Mailer)\n"
        "To: comment@example.com (Comment Name)\n"
        "Subject: Name in a comment\n"
        "Date: Sat, 16 Mar 2024 02:00:00 +0000\n"
        "\n"
        "Body.\n"
    ).encode("ascii")


def top_level_attachment():
    """A message that is nothing but one file."""
    return crlf(
        "From: scanner@example.org\n"
        "To: ravi@example.com\n"
        "Subject: Scan\n"
        "Date: Sun, 17 Mar 2024 11:11:11 +0000\n"
        "Message-ID: <scan-1@example.org>\n"
        "MIME-Version: 1.0\n"
        'Content-Type: application/pdf; name="scan.pdf"\n'
        "Content-Transfer-Encoding: base64\n"
        'Content-Disposition: attachment; filename="scan.pdf"\n'
        "\n"
        + base64.encodebytes(PDF).decode("ascii")
    ).encode("ascii")


def rfc2231_continuation():
    return crlf(
        "From: files@example.org\n"
        "To: ravi@example.com\n"
        "Subject: Long file names\n"
        "Date: Mon, 18 Mar 2024 12:00:00 +0000\n"
        "Message-ID: <names-1@example.org>\n"
        "MIME-Version: 1.0\n"
        'Content-Type: multipart/mixed; boundary="names"\n'
        "\n"
        "--names\n"
        "Content-Type: text/plain\n"
        "\n"
        "Three ways to write a file name.\n"
        "--names\n"
        "Content-Type: application/octet-stream\n"
        "Content-Disposition: attachment;\n"
        " filename*0*=UTF-8''%E5%B9%B4%E6%AC%A1%E5%A0%B1%E5%91%8A;\n"
        " filename*1*=%E6%9B%B8%20final;\n"
        ' filename*2=" v2.bin"\n'
        "\n"
        "continued\n"
        "--names\n"
        "Content-Type: application/octet-stream\n"
        'Content-Disposition: attachment; filename="=?UTF-8?B?0J7RgtGH0ZHRgi5iaW4=?="\n'
        "\n"
        "encoded word\n"
        "--names\n"
        'Content-Type: application/octet-stream; name="only-a-name.bin"\n'
        "\n"
        "name parameter\n"
        "--names--\n"
    ).encode("ascii")


# --- Damaged and sloppy messages, as real mailboxes hold them ----------------------------------


def no_date():
    return crlf(
        "Received: from mail.example.net (mail.example.net [192.0.2.10])\n"
        "\tby mx.example.com with ESMTPS id abc123\n"
        "\tfor <ravi@example.com>; Tue, 19 Mar 2024 03:04:05 +0200 (EET)\n"
        "Received: from origin.example.net by mail.example.net; Tue, 19 Mar 2024 01:00:00 +0000\n"
        "From: nodate@example.net\n"
        "To: ravi@example.com\n"
        "Subject: No Date header\n"
        "\n"
        "Only the Received headers say when.\n"
    ).encode("ascii")


def bad_date():
    return crlf(
        "From: baddate@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Unreadable date\n"
        "Date: yesterday afternoon\n"
        "\n"
        "Body.\n"
    ).encode("ascii")


def missing_end_boundary():
    return crlf(
        "From: cut@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Cut off before the end\n"
        "Date: Wed, 20 Mar 2024 10:00:00 +0000\n"
        "MIME-Version: 1.0\n"
        'Content-Type: multipart/mixed; boundary="cut"\n'
        "\n"
        "--cut\n"
        "Content-Type: text/plain\n"
        "\n"
        "The text survived.\n"
        "--cut\n"
        'Content-Type: application/octet-stream; name="partial.bin"\n'
        "Content-Transfer-Encoding: base64\n"
        "\n"
        "QUJDREVGR0hJSktMTU5PUA==\n"
    ).encode("ascii")


def no_boundary_parameter():
    return crlf(
        "From: sloppy@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Multipart without a boundary\n"
        "Date: Wed, 20 Mar 2024 11:00:00 +0000\n"
        "MIME-Version: 1.0\n"
        "Content-Type: multipart/mixed\n"
        "\n"
        "This body was meant to have parts.\n"
    ).encode("ascii")


def raw_latin1_headers():
    return (
        b"From: J\xf6rg M\xfcller <joerg@example.org>\r\n"
        b"To: ravi@example.com\r\n"
        b"Subject: Gr\xfc\xdfe aus K\xf6ln\r\n"
        b"Date: Thu, 21 Mar 2024 10:00:00 +0100\r\n"
        b"Content-Type: text/plain; charset=iso-8859-1\r\n"
        b"\r\n"
        b"Sch\xf6ne Gr\xfc\xdfe.\r\n"
    )


def raw_utf8_headers():
    return (
        "From: Иван Петров <ivan@example.com>\r\n"
        "To: ravi@example.com\r\n"
        "Subject: Отчёт за март ✔\r\n"
        "Date: Thu, 21 Mar 2024 12:00:00 +0300\r\n"
        "Content-Type: text/plain; charset=utf-8\r\n"
        "Content-Transfer-Encoding: 8bit\r\n"
        "\r\n"
        "Отчёт готов.\r\n"
    ).encode("utf-8")


def wrong_charset_label():
    """Says US-ASCII, is Windows-1252: what a browser calls US-ASCII anyway."""
    return (
        b"From: label@example.net\r\n"
        b"To: ravi@example.com\r\n"
        b"Subject: Mislabelled body\r\n"
        b"Date: Fri, 22 Mar 2024 10:00:00 +0000\r\n"
        b"Content-Type: text/plain; charset=us-ascii\r\n"
        b"Content-Transfer-Encoding: 8bit\r\n"
        b"\r\n"
        b"\x93Quoted\x94 \x96 costs \x8010.\r\n"
    )


def unknown_charset_label():
    return (
        b"From: label@example.net\r\n"
        b"To: ravi@example.com\r\n"
        b"Subject: Unknown charset\r\n"
        b"Date: Fri, 22 Mar 2024 11:00:00 +0000\r\n"
        b"Content-Type: text/plain; charset=x-unknown\r\n"
        b"Content-Transfer-Encoding: 8bit\r\n"
        b"\r\n"
        + "Actually UTF-8: naïve café ☕\r\n".encode("utf-8")
    )


def header_garbage():
    """A line that is no header ends the header block; what follows is body."""
    return crlf(
        "From: garbage@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Headers end early\n"
        "this line is not a header\n"
        "X-After: never a header\n"
        "\n"
        "Body after the empty line.\n"
    ).encode("ascii")


def mixed_line_endings():
    return (
        b"From: mixed@example.net\r\n"
        b"To: ravi@example.com\n"
        b"Subject: Mixed line endings\r\n"
        b"Date: Sat, 23 Mar 2024 10:00:00 +0000\n"
        b"MIME-Version: 1.0\r\n"
        b'Content-Type: multipart/mixed; boundary="mix"\n'
        b"\n"
        b"--mix\r\n"
        b"Content-Type: text/plain\n"
        b"\r\n"
        b"line with CRLF\r\n"
        b"line with LF\n"
        b"--mix\n"
        b'Content-Type: application/octet-stream; name="mixed.bin"\r\n'
        b"Content-Transfer-Encoding: base64\n"
        b"\r\n"
        b"TUlYRUQ=\r\n"
        b"--mix--\n"
    )


def duplicate_headers():
    return crlf(
        "From: first@example.net\n"
        "From: second@example.net\n"
        "To: ravi@example.com\n"
        "Subject: The first subject\n"
        "Subject: The second subject\n"
        "Date: Sun, 24 Mar 2024 10:00:00 +0000\n"
        "Date: Mon, 25 Mar 2024 10:00:00 +0000\n"
        "Message-ID: <dup-1@example.net>\n"
        "Message-ID: <dup-2@example.net>\n"
        "\n"
        "Of a repeated header the first is the one that counts.\n"
    ).encode("ascii")


def sloppy_base64():
    return crlf(
        "From: sloppy@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Base64 with noise\n"
        "Date: Tue, 26 Mar 2024 10:00:00 +0000\n"
        "MIME-Version: 1.0\n"
        'Content-Type: multipart/mixed; boundary="b64"\n'
        "\n"
        "--b64\n"
        "Content-Type: text/plain\n"
        "\n"
        "Attachment follows.\n"
        "--b64\n"
        'Content-Type: application/octet-stream; name="spaced.bin"\n'
        "Content-Transfer-Encoding: BASE64\n"
        "\n"
        "  SGVs bG8s\n"
        "\n"
        "IHdvcmxk IQ==  \n"
        "--b64\n"
        'Content-Type: application/octet-stream; name="unpadded.bin"\n'
        "Content-Transfer-Encoding: base64\n"
        "\n"
        "SGVsbG8sIHdvcmxkIQ\n"
        "--b64--\n"
    ).encode("ascii")


def sloppy_quoted_printable():
    return crlf(
        "From: sloppy@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Quoted-printable with soft breaks\n"
        "Date: Tue, 26 Mar 2024 11:00:00 +0000\n"
        "MIME-Version: 1.0\n"
        "Content-Type: text/plain; charset=utf-8\n"
        "Content-Transfer-Encoding: quoted-printable\n"
        "\n"
        "A long line that was wrapped with a soft line break right =\n"
        "here, then caf=C3=A9, lowercase hex caf=c3=a9, and an equals sign =3D.\n"
        "Done.\n"
    ).encode("ascii")


def quoted_printable_padding():
    """Blanks at the end of an encoded line were added in transit and are not content (RFC 2045 6.7)."""
    return crlf(
        "From: sloppy@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Quoted-printable with padding\n"
        "Date: Tue, 26 Mar 2024 12:00:00 +0000\n"
        "MIME-Version: 1.0\n"
        "Content-Type: text/plain; charset=utf-8\n"
        "Content-Transfer-Encoding: quoted-printable\n"
        "\n"
        "Padded line:   \n"
        "Kept blanks:=20=20\n"
        "Done.\n"
    ).encode("ascii")


def sloppy_encoded_words():
    return crlf(
        "From: =?utf-8?b?0JDQvdC90LA=?= <anna@example.com>\n"
        "To: ravi@example.com\n"
        "Subject: =?UTF-8?B?44GT44KT44Gr?= =?UTF-8?B?44Gh44Gv?= plain =?x-unknown-charset?Q?caf=C3=A9?=\n"
        "Date: Wed, 27 Mar 2024 10:00:00 +0000\n"
        "Content-Type: text/plain\n"
        "\n"
        "Lowercase encodings, adjacent words and a charset nobody knows.\n"
    ).encode("ascii")


def truncated_attachment():
    """A download that stopped in the middle of the first attachment's base64 text."""
    whole = attachments()
    return whole[: whole.index(base64.b64encode(PDF)[:8]) + 50]


def nameless_parts():
    """Parts without names: the reader has to name the files it offers."""
    return crlf(
        "From: nameless@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Nameless parts\n"
        "Date: Thu, 28 Mar 2024 10:00:00 +0000\n"
        "MIME-Version: 1.0\n"
        'Content-Type: multipart/mixed; boundary="nameless"\n'
        "\n"
        "--nameless\n"
        "Content-Type: text/plain\n"
        "\n"
        "Two files without names.\n"
        "--nameless\n"
        "Content-Type: image/png\n"
        "Content-Transfer-Encoding: base64\n"
        "\n"
        + base64.encodebytes(PNG).decode("ascii")
        + "--nameless\n"
        "Content-Type: application/x-custom\n"
        "\n"
        "opaque\n"
        "--nameless--\n"
    ).encode("ascii")


def digest():
    """multipart/digest: its parts are messages although they do not say so (RFC 2046 5.1.5)."""
    return crlf(
        "From: list@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Digest, 2 messages\n"
        "Date: Fri, 29 Mar 2024 10:00:00 +0000\n"
        "MIME-Version: 1.0\n"
        'Content-Type: multipart/digest; boundary="digest"\n'
        "\n"
        "--digest\n"
        "\n"
        "From: one@example.net\n"
        "Subject: First of the digest\n"
        "\n"
        "One.\n"
        "--digest\n"
        "\n"
        "From: two@example.net\n"
        "Subject: Second of the digest\n"
        "\n"
        "Two.\n"
        "--digest--\n"
    ).encode("ascii")


def format_flowed():
    """RFC 3676: a line that ends in a space continues on the next one."""
    return crlf(
        "From: flowed@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Flowed text\n"
        "Date: Sat, 30 Mar 2024 08:00:00 +0000\n"
        "MIME-Version: 1.0\n"
        "Content-Type: text/plain; charset=us-ascii; format=flowed\n"
        "\n"
        "A paragraph that was wrapped by the sender with soft \n"
        "line breaks, which a reader joins again.\n"
        "> a quoted line that flows \n"
        "> on.\n"
        " space-stuffed line\n"
        "-- \n"
        "signature\n"
    ).encode("ascii")


def html_meta_charset():
    """No charset on the part; the HTML names its own, as a browser would read it."""
    head = crlf(
        "From: html@example.net\n"
        "To: ravi@example.com\n"
        "Subject: HTML that names its own charset\n"
        "Date: Sat, 30 Mar 2024 09:00:00 +0000\n"
        "MIME-Version: 1.0\n"
        "Content-Type: text/html\n"
        "Content-Transfer-Encoding: 8bit\n"
        "\n"
    ).encode("ascii")
    page = '<html><head><meta http-equiv="Content-Type" content="text/html; charset=windows-1251"></head><body><p>Привет, мир</p></body></html>\r\n'
    return head + page.encode("windows-1251")


def apple_mail_inline():
    """Text, a picture shown in place, more text: the picture has no Content-ID, so it is a file."""
    return crlf(
        "From: apple@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Picture between two paragraphs\n"
        "Date: Sat, 30 Mar 2024 10:00:00 +0000\n"
        "MIME-Version: 1.0\n"
        'Content-Type: multipart/mixed; boundary="Apple-Mail=_1"\n'
        "\n"
        "--Apple-Mail=_1\n"
        "Content-Type: text/plain; charset=us-ascii\n"
        "\n"
        "Before the picture.\n"
        "--Apple-Mail=_1\n"
        'Content-Type: image/png; name="photo.png"\n'
        'Content-Disposition: inline; filename="photo.png"\n'
        "Content-Transfer-Encoding: base64\n"
        "\n"
        + base64.encodebytes(PNG).decode("ascii")
        + "--Apple-Mail=_1\n"
        "Content-Type: text/plain; charset=us-ascii\n"
        "\n"
        "After the picture.\n"
        "--Apple-Mail=_1--\n"
    ).encode("ascii")


def cid_percent_encoded():
    """Outlook writes the @ of a content id as %40 in the link."""
    return crlf(
        "From: outlook@example.net\n"
        "To: ravi@example.com\n"
        "Subject: Percent-encoded cid link\n"
        "Date: Sat, 30 Mar 2024 11:00:00 +0000\n"
        "MIME-Version: 1.0\n"
        'Content-Type: multipart/related; boundary="rel"\n'
        "\n"
        "--rel\n"
        "Content-Type: text/html; charset=us-ascii\n"
        "\n"
        '<html><body><img src="cid:image001.png%4001DA7F12.3456ABCD"></body></html>\n'
        "--rel\n"
        'Content-Type: image/png; name="image001.png"\n'
        "Content-ID: <image001.png@01DA7F12.3456ABCD>\n"
        "Content-Transfer-Encoding: base64\n"
        "\n"
        + base64.encodebytes(PNG).decode("ascii")
        + "--rel--\n"
    ).encode("ascii")


DATE_FORMS = {
    "two-digit-year": "5 Mar 99 10:20 EST",
    "two-digit-year-2000s": "5 Mar 04 10:20:30 +0000",
    "no-seconds": "Tue, 5 Mar 2024 10:20 GMT",
    "no-weekday": "05 Mar 2024 23:59:59 -1130",
    "lowercase": "tue, 5 mar 2024 10:20:30 +0000",
    "extra-blanks": "Tue,  5 Mar 2024  10:20:30   +0000",
    "minus-zero-zone": "Tue, 5 Mar 2024 10:20:30 -0000",
    "obsolete-zone": "Tue, 5 Mar 2024 10:20:30 PDT",
}


def date_message(value):
    return crlf(
        "From: dates@example.net\n"
        "To: ravi@example.com\n"
        "Subject: A way to write a date\n"
        f"Date: {value}\n"
        "\n"
        "Body.\n"
    ).encode("ascii")


def build_eml():
    fixtures = {
        "plain-ascii": plain_ascii(),
        "alternative": alternative(),
        "attachments": attachments(),
        "inline-images": inline_images(),
        "threading": threading(),
        "calendar-invite": calendar_invite(),
        "lf-line-endings": lf_line_endings(),
        "rfc2047-headers": rfc2047_headers(),
        "nested-message": nested_message(),
        "address-forms": address_forms(),
        "comment-as-name": comment_as_name(),
        "top-level-attachment": top_level_attachment(),
        "rfc2231-file-names": rfc2231_continuation(),
        "no-date": no_date(),
        "bad-date": bad_date(),
        "missing-end-boundary": missing_end_boundary(),
        "no-boundary-parameter": no_boundary_parameter(),
        "raw-latin1-headers": raw_latin1_headers(),
        "raw-utf8-headers": raw_utf8_headers(),
        "wrong-charset-label": wrong_charset_label(),
        "unknown-charset-label": unknown_charset_label(),
        "header-garbage": header_garbage(),
        "mixed-line-endings": mixed_line_endings(),
        "duplicate-headers": duplicate_headers(),
        "sloppy-base64": sloppy_base64(),
        "sloppy-quoted-printable": sloppy_quoted_printable(),
        "quoted-printable-padding": quoted_printable_padding(),
        "sloppy-encoded-words": sloppy_encoded_words(),
        "truncated-attachment": truncated_attachment(),
        "nameless-parts": nameless_parts(),
        "digest": digest(),
        "format-flowed": format_flowed(),
        "html-meta-charset": html_meta_charset(),
        "apple-mail-inline": apple_mail_inline(),
        "cid-percent-encoded": cid_percent_encoded(),
    }
    for charset, (subject, body, transfer) in CHARSETS.items():
        fixtures[f"charset-{charset.lower()}"] = charset_message(charset, subject, body, transfer)
    for name, value in DATE_FORMS.items():
        fixtures[f"date-{name}"] = date_message(value)
    return fixtures


# Fields where Python's reading is not the expected one, and why. The tests state those by hand.
UNVERIFIED = {
    "no-date": {"date": "Python reads only the Date header; a mail client falls back to the newest Received header."},
    "calendar-invite": {"attachments.content": "The calendar part is handed over as UTF-8 text ending in one line break."},
    "raw-latin1-headers": {
        "subject": "Python leaves raw 8-bit header bytes undecoded.",
        "from": "Python leaves raw 8-bit header bytes undecoded.",
    },
    "comment-as-name": {
        "from": "Python drops comments; mail clients show a comment after a bare address as the name.",
        "to": "Python drops comments; mail clients show a comment after a bare address as the name.",
    },
    "quoted-printable-padding": {"text": "Python keeps blanks at the end of an encoded line; RFC 2045 6.7 has them deleted."},
    "format-flowed": {"text": "Python does not join flowed lines (RFC 3676)."},
    "html-meta-charset": {"html": "Python does not look inside the HTML for its charset."},
    "cid-percent-encoded": {"attachments.inline": "The oracle looks for the content id as written, not percent-encoded."},
    "wrong-charset-label": {"text": "Python decodes strictly as ASCII; browsers read US-ASCII as Windows-1252."},
    "unknown-charset-label": {"text": "Python cannot decode a charset it does not know."},
    "no-boundary-parameter": {"text": "Python has no reading for the body of a multipart that could not be split."},
    "truncated-attachment": {"attachments.content": "The file is cut inside the base64 text; how much of the last group decodes is the decoder's choice."},
}


# --- What Python reads -------------------------------------------------------------------------


def addresses(message, name):
    found = []
    for header in message.get_all(name, []):
        for address in getattr(header, "addresses", ()):
            found.append({"name": address.display_name, "address": address.addr_spec})
    return found


def message_ids(value):
    return re.findall(r"<[^<>\s]+>", str(value)) if value is not None else []


def leaves(part):
    """The parts that hold content. An attached message is one of them: its own parts are not this message's."""
    if part.get_content_maintype() == "multipart" and part.is_multipart():
        for child in part.iter_parts():
            yield from leaves(child)
    else:
        yield part


def is_body_text(part):
    kind = part.get_content_type()
    if part.get_content_maintype() == "multipart":
        kind = "text/plain"  # a multipart that could not be split reads as text
    return kind in ("text/plain", "text/html") and part.get_content_disposition() != "attachment"


def text_of(part):
    try:
        return part.get_content().replace("\r\n", "\n")
    except (LookupError, KeyError, UnicodeError):
        return None


def content_of(part):
    if part.get_content_type() == "message/rfc822":
        return None
    payload = part.get_payload(decode=True)
    return payload if payload is not None else b""


def read_message(raw):
    message = BytesParser(policy=policy.default).parsebytes(raw)

    date = None
    try:
        parsed = message["date"].datetime if message["date"] is not None else None
    except (TypeError, ValueError, AttributeError):
        parsed = None
    if parsed is not None:
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        date = parsed.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    plain, html, attached = [], [], []
    for part in leaves(message):
        if is_body_text(part):
            (html if part.get_content_type() == "text/html" else plain).append(text_of(part))
            continue
        content = content_of(part)
        content_id = part["content-id"]
        nested = part.get_payload(0) if part.get_content_type() == "message/rfc822" else None
        attached.append(
            {
                "fileName": part.get_filename(),
                "contentType": part.get_content_type(),
                "size": None if content is None else len(content),
                "sha256": None if content is None else hashlib.sha256(content).hexdigest(),
                "contentId": None if content_id is None else str(content_id).strip().strip("<>"),
                "attachedSubject": None if nested is None else str(nested["subject"] or ""),
            }
        )

    def joined(pieces):
        if not pieces:
            return None
        return None if any(piece is None for piece in pieces) else "\n".join(pieces)

    html_body = joined(html)
    for item in attached:
        item["inline"] = bool(item["contentId"]) and html_body is not None and ("cid:" + item["contentId"]) in html_body

    sender = addresses(message, "from")
    subject = message["subject"]
    return {
        "subject": "" if subject is None else " ".join(str(subject).split()),
        "from": sender[0] if sender else None,
        "to": addresses(message, "to"),
        "cc": addresses(message, "cc"),
        "bcc": addresses(message, "bcc"),
        "replyTo": addresses(message, "reply-to"),
        "date": date,
        "messageId": (message_ids(message["message-id"]) or [None])[0],
        "inReplyTo": (message_ids(message["in-reply-to"]) or [None])[0],
        "references": message_ids(message["references"]),
        "text": joined(plain),
        "html": html_body,
        "attachments": attached,
    }


def as_json(value):
    """JSON text for the oracle. Python keeps a header byte it could not decode as a lone surrogate;
    those go back to the bytes they stand for and are read as UTF-8, which is what they are when
    they are text at all."""

    def clean(item):
        if isinstance(item, str):
            return item.encode("utf-8", "surrogateescape").decode("utf-8", "replace")
        if isinstance(item, list):
            return [clean(entry) for entry in item]
        if isinstance(item, dict):
            return {key: clean(entry) for key, entry in item.items()}
        return item

    return json.dumps(clean(value), ensure_ascii=False, indent=1) + "\n"


def write_eml_fixtures():
    folder = FIXTURES / "eml"
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    oracle = {}
    for name, raw in build_eml().items():
        (folder / f"{name}.eml").write_bytes(raw)
        oracle[name] = read_message(raw)
        oracle[name]["unverified"] = UNVERIFIED.get(name, {})
    (folder / "oracle.json").write_text(as_json(oracle), encoding="utf-8")
    return len(oracle)


# --- Mailboxes ---------------------------------------------------------------------------------


def labelled(raw, labels_header):
    """A message as Google Takeout stores it: Gmail's headers first, then the message as it arrived."""
    return b"X-GM-THRID: 1234567890123456789\r\n" + labels_header + b"\r\n" + raw


FROM_LINES = crlf(
    "From: fromlines@example.net\n"
    "To: ravi@example.com\n"
    "Subject: Lines that begin with From\n"
    "Date: Sat, 30 Mar 2024 10:00:00 +0000\n"
    "Message-ID: <fromlines-1@example.net>\n"
    "Content-Type: text/plain; charset=us-ascii\n"
    "\n"
    "First paragraph.\n"
    "\n"
    "From here on the plan changes.\n"
    ">From a quoted reply that began with From.\n"
    ">>From twice quoted.\n"
    "From: this looks like a header but is body text\n"
    "\n"
    "From the desk of nobody\n"
).encode("ascii")


def takeout_mailbox():
    """Mimics a Google Takeout export: CRLF, a From line per message, labels on every message, body lines quoted."""
    eml = build_eml()
    messages = [
        (labelled(eml["plain-ascii"], b"X-Gmail-Labels: Inbox,Important,Opened,Category Personal"), "Tue Mar 05 04:50:30 +0000 2024"),
        (labelled(eml["attachments"], b"X-Gmail-Labels: Inbox,Unread,Work/Invoices"), "Fri Mar 08 17:45:00 +0000 2024"),
        (labelled(FROM_LINES, b"X-Gmail-Labels: Sent,Opened"), "Sat Mar 30 10:00:00 +0000 2024"),
        (
            labelled(
                eml["alternative"],
                b"X-Gmail-Labels: =?UTF-8?Q?Archived,Opened,R=C3=A9unions,?=\r\n =?UTF-8?Q?Work/Invoices/2024_=E2=82=AC?=",
            ),
            "Thu Mar 07 07:00:00 +0000 2024",
        ),
        (labelled(eml["nested-message"], b"X-Gmail-Labels: Archived,Work"), "Tue Mar 05 09:00:00 +0000 2024"),
        (labelled(eml["inline-images"], b"X-Gmail-Labels: Inbox,Starred,Opened,Work/Invoices"), "Sat Mar 09 14:00:00 +0000 2024"),
        (labelled(eml["no-date"], b"X-Gmail-Labels: Spam,Unread"), "Tue Mar 19 01:04:05 +0000 2024"),
        (labelled(eml["charset-shift_jis"], b"X-Gmail-Labels: Trash,Opened"), "Fri Mar 15 10:00:00 +0000 2024"),
    ]
    out = bytearray()
    for number, (raw, when) in enumerate(messages):
        quoted = re.sub(rb"(?m)^(>*From )", rb">\1", raw)
        out += b"From 17%017d@xxx %s\r\n" % (number, when.encode("ascii"))
        out += quoted
        out += b"\r\n"
    return bytes(out), [raw for raw, _ in messages]


def python_mailbox():
    """Written by Python's mailbox module: LF line ends, its own separator lines, no labels."""
    eml = build_eml()
    originals = [eml["plain-ascii"], FROM_LINES, eml["attachments"], eml["lf-line-endings"], eml["charset-koi8-r"]]
    with tempfile.TemporaryDirectory() as scratch:
        path = Path(scratch) / "box"
        box = mailbox.mbox(path, create=True)
        for number, raw in enumerate(originals):
            message = mailbox.mboxMessage(raw.replace(b"\r\n", b"\n"))
            message.set_from("MAILER-DAEMON", (2024, 3, 1 + number, 12, 0, 0, 0, 0, 0))
            box.add(message)
        box.close()
        return path.read_bytes()


def without_blank_lines():
    """A writer that does not put an empty line in front of its separators."""
    eml = build_eml()
    out = bytearray()
    for number, name in enumerate(["plain-ascii", "threading", "bad-date"]):
        out += b"From sender@example.org Fri Mar %02d 10:00:00 2024\n" % (number + 1)
        out += eml[name].replace(b"\r\n", b"\n").rstrip(b"\n") + b"\n"
    return bytes(out)


def read_mailbox(raw):
    """Message boundaries as Python's mailbox module finds them, with the mboxrd quoting undone."""
    crlf_file = b"\r\n" in raw
    with tempfile.TemporaryDirectory() as scratch:
        path = Path(scratch) / "box"
        path.write_bytes(raw)
        box = mailbox.mbox(path, create=False)
        entries = []
        for key in box.keys():
            stored = box.get_bytes(key)
            # mailbox looks for an LF-only empty line, so in a CRLF file it leaves the separating
            # empty line on the end of the message.
            if crlf_file and stored.endswith(b"\r\n\r\n"):
                stored = stored[:-2]
            source = re.sub(rb"(?m)^>(>*From )", rb"\1", stored)
            message = BytesParser(policy=policy.default).parsebytes(source)
            labels_header = message["x-gmail-labels"]
            labels = None
            if labels_header is not None:
                decoded = str(make_header(decode_header(str(labels_header))))
                labels = [label.strip() for label in decoded.split(",") if label.strip()]
            entries.append(
                {
                    "sha256": hashlib.sha256(source).hexdigest(),
                    "size": len(source),
                    "labels": labels,
                    "message": read_message(source),
                }
            )
        box.close()
        return entries


def write_mbox_fixtures():
    folder = FIXTURES / "mbox"
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)

    takeout, originals = takeout_mailbox()
    boxes = {"takeout": takeout, "python-mailbox": python_mailbox(), "no-blank-lines": without_blank_lines()}
    oracle = {}
    for name, raw in boxes.items():
        (folder / f"{name}.mbox").write_bytes(raw)
        oracle[name] = read_mailbox(raw)

    # The Takeout mailbox was assembled from known messages: what comes out must be what went in.
    restored = [entry["sha256"] for entry in oracle["takeout"]]
    assert restored == [hashlib.sha256(raw).hexdigest() for raw in originals], "takeout fixture does not round-trip"

    (folder / "oracle.json").write_text(as_json(oracle), encoding="utf-8")
    return len(boxes)


if __name__ == "__main__":
    print(f"{write_eml_fixtures()} .eml fixtures, {write_mbox_fixtures()} mailboxes in {FIXTURES}")
