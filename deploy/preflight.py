"""Validate resolved Compose input without writing its secrets to disk or stdout."""
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

try:
    config = json.load(sys.stdin)
    services = config["services"]
except (ValueError, KeyError):
    sys.exit("Could not read the VM Compose configuration.")

api = services["api"]["environment"]
db = services["db"]["environment"]
backup = services["backup"]["environment"]


def require(ok, message):
    if not ok:
        sys.exit(message)


require(re.fullmatch(r"https://[a-z0-9.-]+(?::[0-9]+)?", api["RADAR_ORIGIN"]),
        "Use the public HTTPS origin without a trailing slash.")
origin = urlsplit(api["RADAR_ORIGIN"])
try:
    require(origin.port not in (0, 443), "Use a valid port and omit the default HTTPS port.")
except ValueError:
    sys.exit("Invalid RADAR_ORIGIN port.")
require(all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", part)
            for part in origin.hostname.split(".")), "Invalid RADAR_ORIGIN hostname.")
require(re.fullmatch(r"[a-fA-F0-9]{32,}", db["RADAR_DB_PASSWORD"]),
        "Use a hexadecimal RADAR_DB_PASSWORD of at least 32 characters.")
secrets = [db["RADAR_DB_PASSWORD"], db["POSTGRES_PASSWORD"], api["BETTER_AUTH_SECRET"]]
if api.get("AI_PROVIDER_SECRET"):
    secrets.append(api["AI_PROVIDER_SECRET"])
require(len(set(secrets)) == len(secrets) and all(len(s.strip()) >= 32 for s in secrets),
        "Use separate database, auth and AI secrets of at least 32 characters each.")
require(api["GOOGLE_CLIENT_ID"].strip() and api["GOOGLE_CLIENT_SECRET"].strip(),
        "Supply both Google OAuth values.")
require(api["RADAR_JOBS"] in ("on", "off"), "RADAR_JOBS must be on or off.")
require(not api.get("RADAR_INITIAL_ADMIN") or
        re.fullmatch(r"[a-z0-9._+-]+@berca\.co\.id", api["RADAR_INITIAL_ADMIN"]),
        "Invalid RADAR_INITIAL_ADMIN.")
require(bool(api.get("RADAR_SMTP_USER")) == bool(api.get("RADAR_SMTP_PASSWORD")),
        "SMTP username and password must be set together.")
if api.get("RADAR_SMTP_HOST"):
    require(api["RADAR_SMTP_SECURITY"] in ("starttls", "tls") and api["RADAR_MAIL_FROM"].strip(),
            "Set SMTP security to starttls or tls and supply RADAR_MAIL_FROM.")
    require(re.fullmatch(r"[0-9]{1,5}", api["RADAR_SMTP_PORT"])
            and 1 <= int(api["RADAR_SMTP_PORT"]) <= 65535, "Invalid RADAR_SMTP_PORT.")
for name, low, high in [("HOUR", 0, 23), ("KEEP_DAILY", 1, 9999), ("KEEP_WEEKLY", 0, 9999)]:
    value = backup["RADAR_BACKUP_" + name]
    require(re.fullmatch("[0-9]{1,4}", value) and low <= int(value) <= high,
            "Invalid RADAR_BACKUP_" + name)
path = next(Path(v["source"]) for v in services["backup"]["volumes"] if v["target"] == "/backups")
require(path.is_dir() and path.resolve() != Path("/") and Path.cwd() not in path.resolve().parents
        and path.resolve() != Path.cwd(), "Use an existing backup directory outside the checkout.")
agent = services["datadog-agent"]["environment"]
require(agent["DD_SITE"] in {
    "datadoghq.com", "us3.datadoghq.com", "us5.datadoghq.com", "datadoghq.eu",
    "ap1.datadoghq.com", "ap2.datadoghq.com", "uk1.datadoghq.com",
    "ddog-gov.com", "us2.ddog-gov.com",
}, "Invalid DD_SITE. Use a Datadog site domain.")
require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,252}", agent["DD_HOSTNAME"])
        and agent["DD_HOSTNAME"].lower() not in {"localhost", "127.0.0.1"},
        "Set a unique DD_HOSTNAME.")
require(re.fullmatch(r"[0-9a-fA-F]{32}", agent["DD_API_KEY"]),
        "Invalid DD_API_KEY. Expected 32 hexadecimal characters.")
mode = api["RADAR_WHATSAPP"]
require(mode in ("manual", "managed", "off"), "Invalid RADAR_WHATSAPP.")
require(("waha" in services) == (mode == "managed"),
        "Set COMPOSE_PROFILES=waha only with RADAR_WHATSAPP=managed. Set both together.")
if mode == "managed":
    gateway = services["waha"]["environment"]
    key, mac = api["RADAR_WAHA_API_KEY"], api["RADAR_WAHA_HMAC"]
    require(all(re.fullmatch(r"[a-fA-F0-9]{64}", s) and s not in secrets for s in (key, mac))
            and key != mac, "Generate two independent WAHA keys with openssl rand -hex 32.")
    require(key == gateway["WAHA_API_KEY"] and mac == gateway["WHATSAPP_HOOK_HMAC_KEY"],
            "WAHA and API credentials must match.")
print("VM configuration validated.")
