'use strict';

function parseCsv(buffer) {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  if (text.includes('\0')) throw new Error('CSV files cannot contain null bytes.');
  const records = [];
  let record = [];
  let value = '';
  let quoted = false;
  let quoteClosed = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          value += '"';
          index += 1;
        } else {
          quoted = false;
          quoteClosed = true;
        }
      } else {
        value += character;
      }
      continue;
    }

    if (quoteClosed && character !== ',' && character !== '\r' && character !== '\n') {
      throw new Error('CSV files cannot contain characters after a closing quote.');
    }
    if (character === '"') {
      if (value) throw new Error('CSV quotes must begin at the start of a field.');
      quoted = true;
    } else if (character === ',') {
      record.push(value);
      value = '';
      quoteClosed = false;
    } else if (character === '\r' || character === '\n') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      record.push(value);
      records.push(record);
      record = [];
      value = '';
      quoteClosed = false;
      if (records.length > 50001) throw new Error('CSV files cannot exceed 50,000 data rows.');
    } else {
      value += character;
    }
  }
  if (quoted) throw new Error('CSV files must close every quoted field.');
  if (value || record.length || quoteClosed) {
    record.push(value);
    records.push(record);
  }
  if (records.length < 2) throw new Error('Choose a CSV file with a header and at least one data row.');
  if (records.length > 50001) throw new Error('CSV files cannot exceed 50,000 data rows.');

  const headers = records.shift().map((header) => header.trim());
  if (headers.some((header) => !header)) throw new Error('Every CSV column needs a header.');
  if (headers.length > 200) throw new Error('CSV files cannot exceed 200 columns.');
  if (new Set(headers.map((header) => header.toLocaleLowerCase())).size !== headers.length) {
    throw new Error('CSV column headers must be unique.');
  }
  const rows = records.map((fields, index) => {
    if (fields.length === 1 && fields[0] === '' && headers.length > 1) {
      fields = Array(headers.length).fill('');
    }
    if (fields.length !== headers.length) {
      throw new Error(`Row ${index + 2} has ${fields.length} columns; expected ${headers.length}.`);
    }
    return Object.fromEntries(headers.map((header, column) => [header, fields[column]]));
  });
  return { headers, rows };
}

module.exports = { parseCsv };
