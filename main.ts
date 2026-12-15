// Fastest Nested JSON Flattener to Dotted CSV (Node 22, standard library).
//
// Reads /input/<id>.in (MAKEFUN_INPUT_DIR outside the grader): a JSON array
// of row objects, nested at most 32 deep, at most 4 MiB. Writes
// /output/<id>.out: header of every dotted column name sorted in
// JavaScript's default string order, then one CSV line per row, LF ends,
// RFC 4180 quoting only where a field holds a comma, quote, LF or CR.
//
// Speed: JSON.parse does the decoding in native code; each row is flattened
// in one iterative walk that registers columns in a Map (name -> index) as
// they first appear, so no name is ever looked up twice by string hashing
// beyond the Map itself. Cells are rendered once, at flatten time: strings
// raw, numbers/booleans via String() (identical to JSON.stringify for
// finite numbers), arrays via JSON.stringify, null as the empty cell.
// After the column sort, an index remap places each row's cells into a
// pre-sized array and lines are built with join, never by concatenation
// in a loop over columns.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir).find((f) => f.endsWith('.in'));
const rows = JSON.parse(readFileSync(join(inDir, name), 'utf8'));

function escapeCell(s) {
  // Manual scan beats a regex test on the short strings that dominate:
  // most cells need no quoting and return untouched after one pass.
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 44 || c === 34 || c === 10 || c === 13) { // , " LF CR
      return '"' + s.replaceAll('"', '""') + '"';
    }
  }
  return s;
}

const colIndex = new Map(); // column name -> first-seen index
const flatRows = new Array(rows.length);

for (let r = 0; r < rows.length; r++) {
  const cells = []; // [columnIndex, renderedCell, ...] pairs, flattened
  // Iterative walk: stack of [object, prefix]. Children are pushed in
  // reverse key order only for determinism; column order comes from the
  // final sort, so walk order does not affect the output.
  const stack = [[rows[r], '']];
  while (stack.length > 0) {
    const [obj, prefix] = stack.pop();
    const keys = Object.keys(obj);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const value = obj[key];
      const colName = prefix === '' ? key : prefix + '.' + key;
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        stack.push([value, colName]);
      } else {
        let idx = colIndex.get(colName);
        if (idx === undefined) {
          idx = colIndex.size;
          colIndex.set(colName, idx);
        }
        let cell;
        if (value === null) cell = '';
        else if (typeof value === 'string') cell = escapeCell(value);
        else if (Array.isArray(value)) cell = escapeCell(JSON.stringify(value));
        else cell = String(value); // number or boolean: never needs quoting
        cells.push(idx, cell);
      }
    }
  }
  flatRows[r] = cells;
}

const columns = [...colIndex.keys()].sort(); // default UTF-16 code-unit order
const nCols = columns.length;
const remap = new Int32Array(nCols);
for (let pos = 0; pos < nCols; pos++) remap[colIndex.get(columns[pos])] = pos;

const lines = new Array(rows.length + 1);
lines[0] = columns.map(escapeCell).join(',');
for (let r = 0; r < rows.length; r++) {
  const cells = flatRows[r];
  const line = new Array(nCols).fill('');
  for (let i = 0; i < cells.length; i += 2) {
    line[remap[cells[i]]] = cells[i + 1];
  }
  lines[r + 1] = line.join(',');
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, name.slice(0, -3) + '.out'), lines.join('\n') + '\n');
