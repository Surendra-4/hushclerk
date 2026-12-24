import { inflate } from './inflate';
import { integerOf, isNull, lookup, nameOf, type PdfDict, type PdfObject } from './objects';
import { StructureError } from './structure-error';

/** `/Filter /X` and `/Filter [/X]` mean the same, and so do the two forms of /DecodeParms. */
function single(object: PdfObject | undefined): PdfObject | undefined {
  if (object?.kind !== 'array') return object;
  if (object.items.length > 1) throw new StructureError('a structure stream uses a chain of filters');
  return object.items[0];
}

/** Reverses the PNG row filters (ISO 32000-1 7.4.4.4) that producers apply to cross-reference rows. */
function undoPngPrediction(data: Uint8Array, rowLength: number, pixelLength: number): Uint8Array {
  const rows = Math.floor(data.length / (rowLength + 1));
  const output = new Uint8Array(rows * rowLength);
  for (let row = 0; row < rows; row++) {
    const filter = data[row * (rowLength + 1)];
    const source = row * (rowLength + 1) + 1;
    const target = row * rowLength;
    for (let i = 0; i < rowLength; i++) {
      const left = i >= pixelLength ? output[target + i - pixelLength] : 0;
      const up = row > 0 ? output[target + i - rowLength] : 0;
      const upLeft = row > 0 && i >= pixelLength ? output[target + i - rowLength - pixelLength] : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        // Paeth: whichever neighbour is nearest to left + up - upLeft.
        const toLeft = Math.abs(up - upLeft);
        const toUp = Math.abs(left - upLeft);
        const toUpLeft = Math.abs(left + up - 2 * upLeft);
        predicted = toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft;
      }
      output[target + i] = data[source + i] + predicted;
    }
  }
  return output;
}

/**
 * Decodes the data of a cross-reference stream or an object stream. Those are written unfiltered
 * or with /FlateDecode, optionally with a PNG predictor; anything else is reported as damage.
 */
export function decodeStructureStream(dictionary: PdfDict, data: Uint8Array): Uint8Array {
  const filter = single(lookup(dictionary, 'Filter'));
  if (isNull(filter)) return data;
  // /Fl is the abbreviation meant for inline images; readers accept it on any stream.
  if (nameOf(filter) !== 'FlateDecode' && nameOf(filter) !== 'Fl') {
    throw new StructureError('a structure stream uses a filter other than /FlateDecode');
  }
  const inflated = inflate(data);
  const parameters = single(lookup(dictionary, 'DecodeParms'));
  if (parameters?.kind !== 'dict') return inflated;
  const predictor = integerOf(lookup(parameters, 'Predictor')) ?? 1;
  if (predictor === 1) return inflated;
  if (predictor < 10) throw new StructureError('a structure stream uses the TIFF predictor');
  const columns = integerOf(lookup(parameters, 'Columns')) ?? 1;
  const colors = integerOf(lookup(parameters, 'Colors')) ?? 1;
  const bitsPerComponent = integerOf(lookup(parameters, 'BitsPerComponent')) ?? 8;
  const pixelBits = colors * bitsPerComponent;
  return undoPngPrediction(inflated, Math.ceil((columns * pixelBits) / 8), Math.ceil(pixelBits / 8));
}
