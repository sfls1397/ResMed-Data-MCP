function pad(value: string | number, length: number): string {
  return String(value).padEnd(length, " ");
}

export function buildSummary(labels: string[], values: number[]): Buffer {
  const signalCount = labels.length;
  const header = [
    pad("0", 8), pad("patient", 80), pad("recording", 80), pad("22.09.26", 8), pad("00.00.00", 8),
    pad(256 + signalCount * 256, 8), pad("", 44), pad(1, 8), pad(1, 8), pad(signalCount, 4)
  ].join("");
  const fields: [number, Array<string | number>][] = [
    [16, labels], [80, labels.map(() => "")], [8, labels.map(() => "")], [8, labels.map(() => 0)],
    [8, labels.map(() => 32767)], [8, labels.map(() => 0)], [8, labels.map(() => 32767)],
    [80, labels.map(() => "")], [8, labels.map(() => 1)], [32, labels.map(() => "")]
  ];
  const signalHeaders = fields.map(([width, items]) => items.map((item) => pad(item, width)).join("")).join("");
  const data = Buffer.alloc(signalCount * 2);
  values.forEach((value, index) => data.writeInt16LE(value, index * 2));
  return Buffer.concat([Buffer.from(header + signalHeaders, "latin1"), data]);
}
