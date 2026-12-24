import { beforeAll, describe, expect, it } from 'vitest';
import { apply, RENAME, rule } from '../excel/helpers';
import { oraclesInstalled, readWithOracles, type Reading } from '../excel/oracle';

const RULES = [RENAME, rule('acme-pvt.example', 'nova-tech.example')];
const FILES = ['properties-workbook.xlsx', 'properties-document.docx', 'properties-deck.pptx'];

/** As for the workbooks: the rewritten files are read by programs that share no code with the engine. */
describe.skipIf(!oraclesInstalled)('rewritten properties and link addresses, read by other programs', () => {
  let readings: Record<string, Reading>;

  beforeAll(async () => {
    const outputs = new Map<string, Blob>();
    for (const name of FILES) outputs.set(name, (await apply(`common/${name}`, RULES)).output);
    readings = await readWithOracles('common', outputs);
  }, 300_000);

  it('every part of every file is well-formed', () => {
    expect(Object.keys(readings)).toEqual(FILES);
    for (const [name, reading] of Object.entries(readings)) expect(reading.rejected, name).toEqual([]);
  });

  it('openpyxl, python-docx and python-pptx load the new properties', () => {
    expect(readings['properties-workbook.xlsx'].model.properties).toEqual({
      title: 'Nova Technologies budget',
      subject: 'Budget of Nova Technologies',
      author: 'Nova Technologies',
      keywords: 'Nova Technologies, budget',
      comments: 'Prepared by Nova Technologies finance',
      last_modified_by: 'Nova Technologies IT',
      category: 'Nova Technologies reports',
    });
    expect(readings['properties-workbook.xlsx'].model.custom).toEqual({
      Client: 'Nova Technologies',
      'Acme Pvt Ltd code': 'AC-7',
      Version: 3,
    });
    expect(readings['properties-document.docx'].model.properties).toEqual({
      title: 'Nova Technologies annual review',
      subject: 'Review of Nova Technologies',
      author: 'Nova Technologies',
      keywords: 'Nova Technologies, review',
      comments: 'Prepared by Nova Technologies',
      last_modified_by: 'Nova Technologies IT',
      category: 'Nova Technologies reports',
    });
    expect(readings['properties-deck.pptx'].model.properties).toMatchObject({
      title: 'Nova Technologies quarterly update',
      author: 'Nova Technologies',
      category: 'Nova Technologies decks',
    });
  });

  it('LibreOffice carries the new properties into the files it exports', () => {
    for (const [file, title, subject] of [
      ['properties-workbook.xlsx', 'Nova Technologies budget', 'Budget of Nova Technologies'],
      ['properties-document.docx', 'Nova Technologies annual review', 'Review of Nova Technologies'],
      ['properties-deck.pptx', 'Nova Technologies quarterly update', 'Results of Nova Technologies'],
    ]) {
      expect(readings[file].pdf?.info, file).toMatchObject({ Title: title, Subject: subject, Author: 'Nova Technologies' });
    }
  });

  it('the libraries follow the new link addresses, and the attached template keeps its path', () => {
    const workbook = readings['properties-workbook.xlsx'].model.sheets ?? {};
    expect(workbook['Acme Pvt Ltd'].links).toEqual({
      A1: 'https://www.nova-tech.example/about?team=Nova Technologies&ref=1',
      A2: 'mailto:info@nova-tech.example',
    });
    expect(readings['properties-document.docx'].model.links).toEqual([
      'file://files.acme-pvt.example/templates/Acme Pvt Ltd.dotx',
      'https://www.nova-tech.example/reports/Acme%20Pvt%20Ltd.pdf',
    ]);
    expect(readings['properties-deck.pptx'].model.links).toEqual(['https://www.nova-tech.example/investors']);
  });
});
