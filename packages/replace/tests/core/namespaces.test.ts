import { describe, expect, it } from 'vitest';
import {
  canonicalNs,
  NS_CHART,
  NS_CONTENT_TYPES,
  NS_CORE_PROPERTIES,
  NS_CUSTOM_PROPERTIES,
  NS_DIAGRAM,
  NS_DOC_PROPS_VTYPES,
  NS_DRAWING,
  NS_EXTENDED_PROPERTIES,
  NS_MARKUP_COMPATIBILITY,
  NS_MATH,
  NS_OFFICE_RELATIONSHIPS,
  NS_PACKAGE_RELATIONSHIPS,
  NS_PRESENTATION,
  NS_SPREADSHEET,
  NS_WORD,
} from '../../src/core/namespaces';

describe('canonicalNs', () => {
  it.each([
    ['http://purl.oclc.org/ooxml/wordprocessingml/main', NS_WORD],
    ['http://purl.oclc.org/ooxml/drawingml/main', NS_DRAWING],
    ['http://purl.oclc.org/ooxml/presentationml/main', NS_PRESENTATION],
    ['http://purl.oclc.org/ooxml/spreadsheetml/main', NS_SPREADSHEET],
    ['http://purl.oclc.org/ooxml/drawingml/chart', NS_CHART],
    ['http://purl.oclc.org/ooxml/drawingml/diagram', NS_DIAGRAM],
    ['http://purl.oclc.org/ooxml/officeDocument/math', NS_MATH],
    ['http://purl.oclc.org/ooxml/officeDocument/relationships', NS_OFFICE_RELATIONSHIPS],
    ['http://purl.oclc.org/ooxml/officeDocument/extendedProperties', NS_EXTENDED_PROPERTIES],
    ['http://purl.oclc.org/ooxml/officeDocument/customProperties', NS_CUSTOM_PROPERTIES],
    ['http://purl.oclc.org/ooxml/officeDocument/docPropsVTypes', NS_DOC_PROPS_VTYPES],
  ])('maps the Strict namespace %s onto the Transitional constant', (strict, transitional) => {
    expect(canonicalNs(strict)).toBe(transitional);
  });

  it('maps Strict relationship types onto the Transitional ones', () => {
    const strict = 'http://purl.oclc.org/ooxml/officeDocument/relationships';
    expect(canonicalNs(`${strict}/officeDocument`)).toBe(`${NS_OFFICE_RELATIONSHIPS}/officeDocument`);
    expect(canonicalNs(`${strict}/hyperlink`)).toBe(`${NS_OFFICE_RELATIONSHIPS}/hyperlink`);
    expect(canonicalNs(`${strict}/extendedProperties`)).toBe(`${NS_OFFICE_RELATIONSHIPS}/extended-properties`);
    expect(canonicalNs(`${strict}/customProperties`)).toBe(`${NS_OFFICE_RELATIONSHIPS}/custom-properties`);
  });

  it('returns every other URI as it is', () => {
    const others = [
      NS_WORD,
      NS_MARKUP_COMPATIBILITY,
      NS_PACKAGE_RELATIONSHIPS,
      NS_CONTENT_TYPES,
      NS_CORE_PROPERTIES,
      'http://schemas.microsoft.com/office/word/2010/wordml',
      'http://purl.org/dc/elements/1.1/',
      'http://purl.oclc.org/ooxml/',
      'http://purl.oclc.org/ooxml/constructor',
      '',
    ];
    for (const uri of others) expect(canonicalNs(uri)).toBe(uri);
  });
});
