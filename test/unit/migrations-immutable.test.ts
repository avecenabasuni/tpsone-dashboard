// Migrasi yang sudah diterapkan ke remote tidak boleh diubah (Req 18.7,
// structure.md). Hash SHA-256 isi file 0000 sampai 0017 ditulis tetap di sini.
// Jika test ini gagal, kembalikan isi file migrasi lama dan buat migrasi baru.
/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";

// Isi file dibaca saat build oleh Vite (`?raw`), karena runtime Workers tidak
// punya akses file system.
const files = import.meta.glob<string>("../../migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

const EXPECTED: Record<string, string> = {
  "0000_sparkling_golden_guardian.sql":
    "0cfb9b5a56228edde12d66a97a50fb941387efd6b2ee091c8a94a6900b85db55",
  "0001_seed_initial_personnel.sql":
    "a9bc53bb0ae2b494bf398f9bb3dcfb7410a09252558c0d6fc6c6d40fe3635c90",
  "0002_master_data_schema.sql":
    "45e3cb577669be7740147d0a7b7aa6ed5b221995d462bbaa0ce18c18176b36a4",
  "0003_seed_master_data.sql":
    "4dcf7d2681aac51511114d71c740b311ddd71a3a24e767446ee102dd402a8802",
  "0004_customers_sales_people.sql":
    "2625d32da04fe8add361648f2182babf0ffb712a5328a093bf102ca327775e48",
  "0005_projects.sql":
    "339f3f5c2b2fc4a44a420dc419b6305cbfc31dcb64bc5224151f9a81af6d6e9a",
  "0006_familiar_zeigeist.sql":
    "09dc0b9f8145023dadc3efc39745908122fe81f472f967182bd37040a71900c5",
  "0007_project_stages_one_close.sql":
    "9ff5678ff388901be7aaebbdb363b1e7021494460f3e37ad4f1feeb335ae19b8",
  "0008_busy_joystick.sql":
    "a1bd25717b9128ade15cf9a94cb296a7ac1eb2610d730890498093c637f54808",
  "0009_massive_gertrude_yorkes.sql":
    "bc916be808f3c6abc6c37b71be006370f214e6bd93cf1e98d4ed78021e8daf2f",
  "0010_faithful_korvac.sql":
    "0ef5e93fc3848ea50c45fedada80024d85d74f02bf0bafe1ac1209f4e07cf9ba",
  "0011_even_nebula.sql":
    "1f26025286b18a739f944c6765e3be20b21aecc0a0e7542aa1d62a1b893b2ce1",
  "0012_narrow_orphan.sql":
    "83f87aa3282e8ed108450b6bb29a02deff4a20c9c112f1e1b93cc6604cad9994",
  "0013_glamorous_jackpot.sql":
    "e4a9893fdeebdf9bdafff8f6e093d649df1d92d178cdf063bce2c9b981d837ad",
  "0014_volatile_machine_man.sql":
    "d7be5a8ce1f1098d311d9162bcb4eca5bbaa6439615766682338b430d080a3d1",
  "0015_usd_deal_value.sql":
    "ec2d7bcf8779d9c7340cda18a5d23370203b5585d3f07245272fb4f7dcbea090",
  "0016_activity_types.sql":
    "85e0b7d5ea34fa445948d12554a2c247b5e6ecebd9873f8d167f150b70fcb9f7",
  "0017_living_scrambler.sql":
    "4b7ee560383608185777ead62adf7ce69bacd6806b8040a6f9feaf34736948c1",
};

async function sha256(text: string): Promise<string> {
  // Line ending dinormalkan supaya hasil sama di Windows dan CI.
  const bytes = new TextEncoder().encode(text.replace(/\r\n/g, "\n"));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

describe("migrasi lama tidak berubah", () => {
  it("hash file migrasi 0000 sampai 0017 sama dengan nilai tetap", async () => {
    const actual: Record<string, string> = {};
    for (const [path, content] of Object.entries(files)) {
      const name = fileName(path);
      if (name < "0018_") {
        actual[name] = await sha256(content);
      }
    }
    expect(Object.keys(actual)).toHaveLength(18);
    expect(actual).toEqual(EXPECTED);
  });
});
