import { describe, expect, it } from 'vitest';
import { createNsScanner, createScanner, parseXml, XmlSyntaxError, type XmlScanner } from '../src/index';

/** Runs `read` and returns the XmlSyntaxError it must throw. */
function failure(read: () => void): XmlSyntaxError {
  try {
    read();
  } catch (error) {
    if (error instanceof XmlSyntaxError) return error;
    throw error;
  }
  throw new Error('no error was thrown');
}

function drain(scanner: XmlScanner): void {
  while (scanner.next());
}

/** `|` marks the offset the error must carry; it is not part of the input. */
function marked(input: string): { src: string; offset: number } {
  const offset = input.indexOf('|');
  if (offset < 0) throw new Error(`no | in ${input}`);
  return { src: input.slice(0, offset) + input.slice(offset + 1), offset };
}

describe('XmlSyntaxError', () => {
  it('carries a code, the offset and a message that names it', () => {
    const error = failure(() => drain(createScanner('<a><b =""/></a>')));
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('XmlSyntaxError');
    expect(error.code).toBe('xml-syntax');
    expect(error.offset).toBe(6);
    expect(error.message).toBe('Expected an attribute name (at offset 6)');
  });
});

describe('createScanner on malformed markup', () => {
  it.each([
    // A tag cut short by the end of input is reported where it starts.
    ['|<', 'Unterminated tag'],
    ['|<a', 'Unterminated tag'],
    ['|<a ', 'Unterminated tag'],
    ['|<a b', 'Unterminated tag'],
    ['|<a b=', 'Unterminated tag'],
    ['|<a b="1', 'Unterminated tag'],
    ['|<a b="1"', 'Unterminated tag'],
    ['|<a b="1"/', 'Unterminated tag'],
    ['<a>text|</a', 'Unterminated tag'],
    ['<a>text|</', 'Unterminated tag'],
    // Anything else is reported at the character that should not be there.
    ['<| a>', 'Expected an element name'],
    ['<|1a/>', 'Expected an element name'],
    ['<|>', 'Expected an element name'],
    ['<|=a/>', 'Expected an element name'],
    ['a <| b', 'Expected an element name'],
    ['<a|$/>', 'Expected white space, ">" or "/>"'],
    ['<a|"b"/>', 'Expected white space, ">" or "/>"'],
    ['<a b="1"|c="2"/>', 'Expected white space, ">" or "/>"'],
    ['<a b="1"|"/>', 'Expected white space, ">" or "/>"'],
    ['<a |="1"/>', 'Expected an attribute name'],
    ['<a |"b"/>', 'Expected an attribute name'],
    ['<a b|>', 'Expected "=" after the attribute name'],
    ['<a b |c="1">', 'Expected "=" after the attribute name'],
    ['<a b|/>', 'Expected "=" after the attribute name'],
    ['<a b=|1>', 'Expected a quoted attribute value'],
    ['<a b= |>', 'Expected a quoted attribute value'],
    // Characters that look like white space or letters but are neither, to XML.
    ['<a|\u00A0b="1"/>', 'Expected white space, ">" or "/>"'],
    ['<a |\u00A0b="1"/>', 'Expected an attribute name'],
    ['<a b|\u00A0="1"/>', 'Expected "=" after the attribute name'],
    ['<a|\u2028/>', 'Expected white space, ">" or "/>"'],
    ['<|\u00D7/>', 'Expected an element name'],
    ['<|\u0301a/>', 'Expected an element name'],
    ['<|\uFFFEa/>', 'Expected an element name'],
    ['<a|\u3000/>', 'Expected white space, ">" or "/>"'],
    ['<a|\uE000/>', 'Expected white space, ">" or "/>"'],
    ['<a|\u{F0000}/>', 'Expected white space, ">" or "/>"'],
    ['<a b="x|<y"/>', '"<" is not allowed in an attribute value'],
    ["<a b='|<'/>", '"<" is not allowed in an attribute value'],
    ['<a /| >', 'Expected ">" after "/"'],
    ['<a b="1"/|/>', 'Expected ">" after "/"'],
    ['<a></|>', 'Expected an element name'],
    ['<a></| a>', 'Expected an element name'],
    ['<a></a |b>', 'Expected ">" to end the closing tag'],
    ['<a></a|/>', 'Expected ">" to end the closing tag'],
    ['<a></a |x="1">', 'Expected ">" to end the closing tag'],
    ['<a>|<!-- never closed</a>', 'Unterminated comment'],
    ['<a>|<!-- almost --', 'Unterminated comment'],
    ['<a>|<!--->', 'Unterminated comment'],
    ['<!-- a |-- b --><a/>', '"--" is not allowed inside a comment'],
    ['<!-- a |---><a/>', '"--" is not allowed inside a comment'],
    ['<a>|<![CDATA[ never closed ]] ></a>', 'Unterminated CDATA section'],
    ['<a>|<![cdata[x]]></a>', 'Expected a comment, a CDATA section or a DOCTYPE after "<!"'],
    ['|<!ELEMENT a ANY><a/>', 'Expected a comment, a CDATA section or a DOCTYPE after "<!"'],
    ['<a>|<!', 'Expected a comment, a CDATA section or a DOCTYPE after "<!"'],
    ['<!DOCTYPE|a><a/>', 'Expected white space after "<!DOCTYPE"'],
    ['|<!DOCTYPE a [ <!ENTITY e "]>"> <a/>', 'Unterminated DOCTYPE'],
    ['|<!DOCTYPE a SYSTEM "a.dtd><a/>', 'Unterminated DOCTYPE'],
    ['|<!DOCTYPE a [ <!-- ]> <a/>', 'Unterminated DOCTYPE'],
    ['<a>|<?pi never closed</a>', 'Unterminated processing instruction'],
    ['<a>|<?', 'Unterminated processing instruction'],
    ['<a><?|?></a>', 'Expected a processing instruction target'],
    ['<a><?| pi?></a>', 'Expected a processing instruction target'],
    ['<a><?pi|"data"?></a>', 'Expected white space after the processing instruction target'],
    ['<a/>|<?xml version="1.0"?>', 'The XML declaration must open the document'],
    [' |<?xml version="1.0"?><a/>', 'The XML declaration must open the document'],
    ['|<?xml version="1.0" standalone="maybe"?><a/>', 'Malformed XML declaration'],
    ['|<?xml encoding="UTF-8" version="1.0"?><a/>', 'Malformed XML declaration'],
    ['|<?xml version="1.0\'?><a/>', 'Malformed XML declaration'],
    ['|<?xml?><a/>', 'Malformed XML declaration'],
    ['|<?XML version="1.0"?><a/>', 'Malformed XML declaration'],
  ])('%s', (input, message) => {
    const { src, offset } = marked(input);
    const error = failure(() => drain(createScanner(src)));
    expect({ offset: error.offset, message: error.message }).toEqual({
      offset,
      message: `${message} (at offset ${offset})`,
    });
  });

  it('reports the same error again when asked for the token again', () => {
    const scanner = createScanner('<a><b <c/></a>');
    expect(scanner.next()).toBe(true);
    expect(failure(() => scanner.next()).offset).toBe(6);
    expect(failure(() => scanner.next()).offset).toBe(6);
  });

  it('does not check how tags nest, so it reads fragments', () => {
    const scanner = createScanner('</a><b><c/>text</d>');
    const kinds: string[] = [];
    while (scanner.next()) kinds.push(scanner.kind);
    expect(kinds).toEqual(['close', 'open', 'empty', 'text', 'close']);
  });

  it('leaves what only a DTD or the character rules could settle to the reader', () => {
    // Stray ampersands and unknown entities, "]]>" in text, control characters.
    const src = '<a b="&; & &nbsp;">AT&T &nbsp; ]]> \u0001</a>';
    const scanner = createScanner(src);
    scanner.next();
    expect(scanner.attr('b')).toBe('&; & &nbsp;');
    scanner.next();
    expect(scanner.text()).toBe('AT&T &nbsp; ]]> \u0001');
  });
});

describe('createNsScanner on badly nested tags', () => {
  it.each([
    ['<a><b>|</a></b>', 'Closing tag </a> does not match <b>'],
    ['<a><b></b>|</c>', 'Closing tag </c> does not match <a>'],
    ['<w:a xmlns:w="urn:w">|</a>', 'Closing tag </a> does not match <w:a>'],
    ['|</a>', 'Closing tag </a> has no opening tag'],
    ['<a/>|</a>', 'Closing tag </a> has no opening tag'],
    ['<a></a>\n|</a>', 'Closing tag </a> has no opening tag'],
    ['<a>|', 'Unexpected end of input: <a> is not closed'],
    ['<a><b></b><c>text|', 'Unexpected end of input: <c> is not closed'],
    ['<a><b/>|', 'Unexpected end of input: <a> is not closed'],
  ])('%s', (input, message) => {
    const { src, offset } = marked(input);
    const error = failure(() => drain(createNsScanner(src)));
    expect({ offset: error.offset, message: error.message }).toEqual({
      offset,
      message: `${message} (at offset ${offset})`,
    });
  });

  it('passes on what the plain scanner rejects', () => {
    expect(failure(() => drain(createNsScanner('<a><b c=1/></a>'))).offset).toBe(8);
  });
});

describe('parseXml on documents that are not one element', () => {
  it.each([
    ['|', 'No root element'],
    ['  \n|', 'No root element'],
    ['<!-- only a comment -->|', 'No root element'],
    ['<a/>|<b/>', 'More than one root element'],
    ['<a></a>\n|<a></a>', 'More than one root element'],
    ['|text<a/>', 'Text outside the root element'],
    ['<a/> |x', 'Text outside the root element'],
    ['<a/>\n|&#10;', 'Text outside the root element'],
    ['\uFEFF|\uFEFF<a/>', 'Text outside the root element'],
    [' |\uFEFF<a/>', 'Text outside the root element'],
    ['<a/>|<![CDATA[x]]>', 'CDATA section outside the root element'],
    ['|<![CDATA[ ]]><a/>', 'CDATA section outside the root element'],
    ['<a/>|<!DOCTYPE a>', 'DOCTYPE after the start of the root element'],
    ['<a>|<!DOCTYPE a></a>', 'DOCTYPE after the start of the root element'],
    ['<!DOCTYPE a>\n|<!DOCTYPE a><a/>', 'More than one DOCTYPE'],
    ['<a b="1" b="|2"/>', 'Attribute b appears twice in <a>'],
    ['<a><w:b w:c="" x="" w:c=\'|\'/></a>', 'Attribute w:c appears twice in <w:b>'],
    ['<a><b>|</a>', 'Closing tag </a> does not match <b>'],
    ['<a>|', 'Unexpected end of input: <a> is not closed'],
    ['<a>|<b', 'Unterminated tag'],
  ])('%s', (input, message) => {
    const { src, offset } = marked(input);
    const error = failure(() => parseXml(src));
    expect({ offset: error.offset, message: error.message }).toEqual({
      offset,
      message: `${message} (at offset ${offset})`,
    });
  });
});
