import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const target = process.argv[2] || ".";

const value = (name) => process.env[name] || "";
const config = {
  LANDING_URL: value("LANDING_URL"),
  APP_URL: value("APP_URL"),
  SUPABASE_SITE_URL: value("SUPABASE_SITE_URL"),
};

const outputPath = resolve(process.cwd(), target, "config.js");
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(
  outputPath,
  `window.ESTOQ_CONFIG = ${JSON.stringify(config, null, 2)};\n`,
  "utf8"
);

console.log(`Config gerado em ${outputPath}`);
