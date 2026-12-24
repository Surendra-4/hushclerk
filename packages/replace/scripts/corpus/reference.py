"""Find and replace on plain text, written from the product's description of its rules.

The harness uses this, and not the engine, to say what a text should read after the rules have
run: every rule is searched in the original text at once, the earliest match wins, then the
longest, then the rule that comes first, and no rule sees what another wrote.
"""

import json
import os

import regex

# Stands in a text for something no match may cross.
BOUNDARY = "\ufffc"

WORD_CHAR = r"[\p{L}\p{M}\p{N}_]"

# Characters that look the same on the page; with looseTypography each finds the others of its row.
# A line break inside a paragraph counts as a space.
LOOKALIKES = (" \u00a0\u2007\u202f\n\u000b", "'\u2018\u2019", '"\u201c\u201d', "-\u2010\u2011\u2013")


def load_rule_sets():
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "rules.json"), encoding="utf-8") as source:
        return json.load(source)


def _is_all_caps(text):
    return text == text.upper() and sum(1 for char in text if char != char.lower()) >= 2


def _curl_quotes(text):
    text = text.replace("'", "\u2019")
    text = regex.sub(r'(^|[\s\p{Ps}])"', "\\1\u201c", text)
    return text.replace('"', "\u201d")


class _Rule:
    def __init__(self, index, rule, options):
        self.index = index
        self.replace = rule["replace"]
        flags = 0 if rule["matchCase"] else regex.IGNORECASE
        find = rule["find"]
        if rule["regex"]:
            source = f"(?<!{WORD_CHAR})(?:{find})(?!{WORD_CHAR})" if rule["wholeWord"] else find
            self.write = self._expand
        else:
            loose = options["looseTypography"]
            source = "".join(self._literal(char, loose) for char in find)
            if rule["wholeWord"] and regex.fullmatch(WORD_CHAR, find[0]):
                source = f"(?<!{WORD_CHAR})" + source
            if rule["wholeWord"] and regex.fullmatch(WORD_CHAR, find[-1]):
                source += f"(?!{WORD_CHAR})"
            self.follow_caps = options["keepAllCaps"] and not rule["matchCase"] and not _is_all_caps(find)
            self.write = self._adapt
        self.pattern = regex.compile(source, flags)

    @staticmethod
    def _literal(char, loose):
        family = next((members for members in LOOKALIKES if char in members), None) if loose else None
        if family is None:
            return regex.escape(char, special_only=True)
        choice = "[" + "".join(f"\\u{ord(member):04x}" for member in family) + "]"
        # A typed quote is captured, so that the replacement can follow the quote that was found.
        return f"({choice})" if char in "'\"" else choice

    def _adapt(self, match):
        curly = any(group not in ("'", '"') for group in match.groups())
        text = _curl_quotes(self.replace) if curly else self.replace
        return text.upper() if self.follow_caps and _is_all_caps(match.group(0)) else text

    def _expand(self, match):
        # $$, $&, $1 to $99 and $<name>, as String.prototype.replace reads them.
        template, out, at = self.replace, [], 0
        while at < len(template):
            char = template[at]
            following = template[at + 1] if at + 1 < len(template) else ""
            if char != "$" or following == "":
                out.append(char)
                at += 1
            elif following == "$":
                out.append("$")
                at += 2
            elif following == "&":
                out.append(match.group(0))
                at += 2
            elif following == "<" and match.re.groupindex and ">" in template[at + 2 :]:
                close = template.index(">", at + 2)
                name = template[at + 2 : close]
                out.append((match.group(name) or "") if name in match.re.groupindex else "")
                at = close + 1
            elif following.isascii() and following.isdigit():
                digits = following
                second = template[at + 2] if at + 2 < len(template) else ""
                if second.isascii() and second.isdigit() and int(following + second) <= match.re.groups:
                    digits += second
                if 1 <= int(digits) <= match.re.groups:
                    out.append(match.group(int(digits)) or "")
                else:
                    out.append("$" + digits)
                at += 1 + len(digits)
            else:
                out.append("$")
                at += 1
        return "".join(out)

    def search(self, text, start):
        """The first match at or after `start` that is not empty."""
        while start <= len(text):
            match = self.pattern.search(text, start)
            if match is None or match.end() > match.start():
                return match
            start = match.start() + 1
        return None


def compile_rules(rule_set):
    """Prepares a rule set of rules.json for find_matches. A rule with an empty find is left out."""
    return [_Rule(index, rule, rule_set["options"]) for index, rule in enumerate(rule_set["rules"]) if rule["find"]]


def find_matches(rules, text):
    """Every match in `text` as (start, end, rule index, replacement), in order and without overlap."""
    matches = []
    offset = 0
    # Each stretch between boundaries is a text of its own: no match and no lookaround crosses one.
    for stretch in text.split(BOUNDARY):
        candidates = [rule.search(stretch, 0) for rule in rules]
        while True:
            best = None
            for position, candidate in enumerate(candidates):
                if candidate is None:
                    continue
                key = (candidate.start(), candidate.start() - candidate.end(), rules[position].index)
                if best is None or key < best[0]:
                    best = (key, position, candidate)
            if best is None:
                break
            _, position, match = best
            written = rules[position].write(match)
            if written != match.group(0):
                matches.append((offset + match.start(), offset + match.end(), rules[position].index, written))
            for other, candidate in enumerate(candidates):
                if candidate is not None and candidate.start() < match.end():
                    candidates[other] = rules[other].search(stretch, match.end())
        offset += len(stretch) + 1
    return matches


def apply_matches(text, matches):
    """`text` with every one of `matches` written."""
    out = []
    at = 0
    for start, end, _, written in matches:
        out.append(text[at:start])
        out.append(written)
        at = end
    out.append(text[at:])
    return "".join(out)


def compare(before, after, matches):
    """Reads `after` as `before` with some of `matches` written into it.

    Returns (replaced, unreplaced, divergence): how many matches were written, the matches still
    standing as they were, and, when `after` is neither, where the two texts part and with what.
    """
    replaced = 0
    unreplaced = []
    at = 0
    out = 0
    for match in matches:
        start, end, _, written = match
        gap = before[at:start]
        if not after.startswith(gap, out):
            return replaced, unreplaced, _divergence(before, at, after, out)
        out += len(gap)
        if after.startswith(written, out):
            replaced += 1
            out += len(written)
        elif after.startswith(before[start:end], out):
            unreplaced.append(match)
            out += end - start
        else:
            return replaced, unreplaced, _divergence(before, start, after, out)
        at = end
    if after[out:] != before[at:]:
        return replaced, unreplaced, _divergence(before, at, after, out)
    return replaced, unreplaced, None


def _divergence(before, at, after, out):
    return {"before": before[max(0, at - 30) : at + 50], "after": after[max(0, out - 30) : out + 50]}
