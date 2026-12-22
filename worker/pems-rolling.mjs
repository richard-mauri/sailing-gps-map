export const number = s => /^-?(?:\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
export function check(ok, reason) {
  if (!ok) throw Error(reason);
}

export const timestamp = /^\d\d\/\d\d\/\d{4} (?:[01]\d|2[0-3]):[0-5][05]:00$/;
export function rolling(text) {
  const [stamp,...rows] = text.trimEnd().split(/\r?\n/);
  check(timestamp.test(stamp) && rows.length, 'Bad rolling timestamp or empty file');
  const records = new Map();
  for (const line of rows) {
    const r = line.split(',');
    check(r.length === 11 && /^\d+$/.test(r[0]) && !records.has(r[0]) &&
      r.every(s => s === '' || Number.isFinite(number(s))), 'Unknown rolling row ' + line);
    records.set(r[0],r);
  }
  return {stamp,records};
}
