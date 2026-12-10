import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { Sql } from "postgres";

const capRecordSchema = z.object({
  cap: z.string().regex(/^[0-9]{5}$/),
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
});
export type CapRecord = z.infer<typeof capRecordSchema>;

export function parseCapCsv(contents: string): CapRecord[] {
  const [header, ...lines] = contents.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (header?.trim().toLowerCase() !== "cap,lat,lon") {
    throw new Error("CAP CSV header must be exactly cap,lat,lon");
  }
  return lines.map((line, index) => {
    const parts = line.split(",");
    if (parts.length !== 3) throw new Error(`Invalid CAP CSV row ${index + 2}`);
    const [cap, lat, lon] = parts;
    return capRecordSchema.parse({ cap, lat: Number(lat), lon: Number(lon) });
  });
}

export async function importCapCsv(sql: Sql, contents: string): Promise<number> {
  const records = parseCapCsv(contents);
  await sql.begin(async (transaction) => {
    for (const record of records) {
      await transaction`
        insert into cap_centroids (cap, lat, lon) values (${record.cap}, ${record.lat}, ${record.lon})
        on conflict (cap) do update set lat = excluded.lat, lon = excluded.lon
      `;
    }
  });
  return records.length;
}

export async function importCapCsvFile(sql: Sql, path: string): Promise<number> {
  return importCapCsv(sql, await readFile(path, "utf8"));
}
