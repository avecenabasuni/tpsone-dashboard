import { readFileSync, writeFileSync } from "node:fs";

const {
  VITE_DD_SITE: site,
  VITE_DD_RUM_APPLICATION_ID: id,
  VITE_DD_RUM_CLIENT_TOKEN: token,
} = process.env;
if (id || token) {
  if (!id?.trim() || !token?.trim())
    throw new Error("Set both Browser RUM credentials.");
  if (
    !/^(?:(?:us3\.|us5\.|ap1\.|ap2\.|uk1\.)?datadoghq\.com|datadoghq\.eu|(?:us2\.)?ddog-gov\.com)$/.test(
      site,
    )
  ) {
    throw new Error("Invalid Datadog site.");
  }
  const intake = `https://browser-intake-${site.replace(/\.(?=.*\.)/g, "-")}`;
  const config = readFileSync("nginx.conf", "utf8");
  const directive = "connect-src 'self';";
  if (!config.includes(directive))
    throw new Error("Missing connect-src in nginx.conf");
  writeFileSync(
    "nginx.conf",
    config.replace(directive, `connect-src 'self' ${intake};`),
  );
}
