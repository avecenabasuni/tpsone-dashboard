"""Single-host RADAR deployment. Called by deploy.sh with the maintenance lock held."""
import datetime as dt
import hashlib
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import time

STATE = Path(".radar-vm")
ENV = Path(".env.production")
PROJECT = "radar-vm"
COMPOSE = ["docker", "compose", "--project-name", PROJECT, "--env-file", str(ENV),
           "-f", "compose.vm.yaml"]
APP = ("api", "web")
GIB = 1024 ** 3
USAGE = """Usage: ./deploy.sh [deploy|check|status|history|logs|integrations|backup|restart|rollback|resume]
       ./deploy.sh prune [--confirm]
       ./deploy.sh rollback TAG radar-YYYYMMDD-HHMMSS.dump --confirm
       ./deploy.sh restore TAG radar-YYYYMMDD-HHMMSS.dump --confirm"""


class Failure(Exception):
    pass


def require(ok, message):
    if not ok:
        raise Failure(message)


def run(*args, show=False, env=None, data=None, timeout=None):
    # Config/inspect output can contain credentials. Never include it in exceptions.
    result = subprocess.run(args, text=True, input=data, env=env, timeout=timeout,
                            stdout=None if show else subprocess.PIPE,
                            stderr=None if show else subprocess.PIPE)
    if list(args[:len(COMPOSE)]) == COMPOSE:
        command = f"docker compose {args[len(COMPOSE)]}"
    else:
        command = " ".join(args[:3])
    require(result.returncode == 0, f"Command failed: {command}. Check Docker, permissions and configuration.")
    return (result.stdout or "").strip()


def compose(tag, *args, revision="unknown", show=True):
    return run(*COMPOSE, *args, show=show,
               env=dict(os.environ, RADAR_RELEASE=tag, RADAR_REVISION=revision))


def timestamp():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def save(name, value):
    temp = STATE / (name + ".tmp")
    with temp.open("w") as out:
        json.dump(value, out, sort_keys=True)
        out.flush()
        os.fsync(out.fileno())
    temp.replace(STATE / name)


def read(name):
    path = STATE / name
    return json.loads(path.read_text()) if path.exists() else {}


def event(action, tag, **fields):
    entry = dict(at=timestamp(), action=action, tag=tag, **fields)
    with (STATE / "history.jsonl").open("a") as out:
        print(json.dumps(entry), file=out, flush=True)
        os.fsync(out.fileno())
    print(f"{entry['at']} {action}: {tag}", flush=True)


def valid_tag(tag):
    require(re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}", tag), "Invalid release tag.")
    return tag


def environment():
    require(sys.platform.startswith("linux") and sys.version_info >= (3, 9),
            "Use Linux with Python 3.9 or later.")
    require(ENV.is_file() and not ENV.is_symlink() and ENV.stat().st_mode & 0o077 == 0,
            "Create .env.production and run chmod 600 .env.production.")
    STATE.mkdir(mode=0o700, exist_ok=True)
    require(not STATE.is_symlink() and STATE.stat().st_mode & 0o077 == 0,
            "Use a private .radar-vm directory (mode 700).")
    # A terminal exported for development must not select different credentials or profiles.
    for key in list(os.environ):
        if key.startswith(("RADAR_", "DD_", "COMPOSE_", "GOOGLE_", "AI_PROVIDER_")) or key in (
                "BETTER_AUTH_SECRET", "OPENROUTER_API_KEY"):
            del os.environ[key]
    host = os.getenv("DOCKER_HOST") or run("docker", "context", "inspect", "--format",
                                          "{{.Endpoints.docker.Host}}")
    require(host.startswith("unix://"), "Run directly on the VM with a local Docker Engine.")
    run("docker", "info", "--format", "{{.ServerVersion}}")
    flags = run("docker", "compose", "up", "--help")
    require("--wait-timeout" in flags and "--pull" in flags, "Update Docker Compose for --wait-timeout and --pull.")


def configuration(tag):
    raw = compose(tag, "config", "--format", "json", show=False)
    run(sys.executable, "deploy/preflight.py", data=raw, show=True)
    return json.loads(raw)["services"]


def container(service):
    ids = run("docker", "ps", "-aq", "--filter", f"label=com.docker.compose.project={PROJECT}",
              "--filter", f"label=com.docker.compose.service={service}",
              "--filter", "label=com.docker.compose.oneoff=False").split()
    require(len(ids) <= 1, f"Multiple {service} containers. Inspect the VM before proceeding.")
    return json.loads(run("docker", "inspect", ids[0]))[0] if ids else None


def variables(obj):
    return dict(s.split("=", 1) for s in obj["Config"]["Env"] if "=" in s)


def endpoint(services):
    binding = services["web"]["ports"][0]
    address = ipaddress.IPv4Address(binding["host_ip"])
    require((address.is_private or address.is_loopback) and not address.is_unspecified
            and not address.is_multicast and not address.is_reserved,
            "Bind Nginx to loopback or a private VM address, never all interfaces.")
    port = int(binding["published"])
    require(1 <= port <= 65535, "Set a fixed RADAR_WEB_PORT between 1 and 65535.")
    return str(address), port


def resources(services, building):
    info = json.loads(run("docker", "info", "--format", "{{json .}}"))
    require(info["OSType"] == "linux" and info["NCPU"] >= 2, "Use a Linux Engine with at least 2 CPUs.")
    minimum = (4 + int("waha" in services)) * GIB
    require(info["MemTotal"] >= minimum * 0.9, "Allocate 4 GiB RAM or 5 GiB with WAHA, plus build headroom.")
    backup = next(Path(v["source"]) for v in services["backup"]["volumes"] if v["target"] == "/backups")
    require(backup.stat().st_mode & 0o077 == 0, "Make RADAR_BACKUP_DIR private (chmod 700).")
    root = Path(info["DockerRootDir"])
    require(root.is_dir(), "Docker storage inaccessible. Run as the VM deployment operator.")
    db = container("db")
    size = 0
    if db and db["State"]["Running"]:
        size = int(sql("SELECT pg_database_size('radar')"))
    need = max(GIB, size * 2)
    require(shutil.disk_usage(backup).free >= need, "Insufficient backup space. Archive old files off-site.")
    reserve = need + (need if backup.stat().st_dev == root.stat().st_dev else 0)
    require(shutil.disk_usage(root).free >= reserve + (6 * GIB if building else 0),
            "Insufficient Docker space for build, snapshot and restore. Review ./deploy.sh prune.")
    address, port = endpoint(services)
    web = container("web")
    if web and web["State"]["Running"] and any(
            p["HostIp"] == address and p["HostPort"] == str(port)
            for p in web["NetworkSettings"]["Ports"].get("8080/tcp") or []):
        return
    with socket.socket() as sock:
        try:
            sock.bind((address, port))
        except OSError as exc:
            raise Failure("RADAR_BIND_IP is unavailable or RADAR_WEB_PORT is already occupied.") from exc


def sql(statement):
    return compose("maintenance", "exec", "-T", "db", "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                   "-U", "postgres", "-d", "radar", "-c", statement, show=False)


def schema():
    rows = sql("SELECT version, success, encode(checksum,'hex') FROM _sqlx_migrations ORDER BY version")
    require(rows and all("|t|" in row for row in rows.splitlines()), "Unknown or failed SQLx migrations.")
    return hashlib.sha256(rows.encode()).hexdigest()


def image_ids(tag):
    return {s: run("docker", "image", "inspect", "--format", "{{.Id}}", f"radar-{s}:{tag}") for s in APP}


def manifest(tag):
    release = read("release-" + valid_tag(tag) + ".json")
    require(release and release["images"] == image_ids(tag),
            f"Missing or replaced images for {tag}. Recover the matching images before continuing.")
    return release


def source():
    require(not run("git", "status", "--porcelain", "--untracked-files=normal"),
            "Deploy from a clean Git checkout. Preserve local edits before updating.")
    revision = run("git", "rev-parse", "--verify", "HEAD")
    version = json.loads(Path("package.json").read_text())["version"]
    return valid_tag(f"v{version}-{revision[:12]}"), revision


def build(tag, revision, services):
    if read("release-" + tag + ".json"):
        require(manifest(tag)["revision"] == revision, "Release tag collision.")
    else:
        require(all(not run("docker", "image", "ls", "-q", f"radar-{s}:{tag}") for s in APP),
                "An unmanaged or incomplete image already uses this tag. Inspect it before retrying.")
        compose(tag, "build", *APP, revision=revision)
        require(source() == (tag, revision), "Checkout changed during build. Do not deploy these images.")
        save("release-" + tag + ".json", dict(tag=tag, revision=revision, images=image_ids(tag), built=timestamp()))
        event("built", tag)
    # No network, PostgreSQL or workers during candidate validation. Pass names, never values, on argv.
    values = services["api"]["environment"]
    flags = [arg for name in values for arg in ("-e", name)]
    output = run("docker", "run", "--rm", "--network", "none", "--read-only", *flags,
                 f"radar-api:{tag}", "check-config", env={**os.environ, **values}, timeout=45)
    require(output == "RADAR configuration accepted", "API configuration rejected. Check OAuth, SMTP and secrets.")
    run("docker", "run", "--rm", "--network", "none", "--read-only", "--tmpfs", "/tmp",
        f"radar-web:{tag}", "-t", timeout=45)


def protect_credentials(services, api, db):
    if api:
        actual = variables(api)
        wanted = services["api"]["environment"]
        for key in ("BETTER_AUTH_SECRET", "AI_PROVIDER_SECRET"):
            require(not actual.get(key) or actual[key] == wanted[key],
                    f"Restore the existing {key}. Key rotation requires a separate data migration.")
    if db:
        for key in ("POSTGRES_PASSWORD", "RADAR_DB_PASSWORD"):
            require(variables(db).get(key) == services["db"]["environment"][key],
                    "Database credentials changed. Restore the previous values or coordinate PostgreSQL rotation.")


def current(services):
    api, web, db = (container(s) for s in ("api", "web", "db"))
    active = read("active.json")
    if not api and not web and not active:
        require(not db and not run("docker", "volume", "ls", "-q", "--filter", f"name=^{PROJECT}_pgdata$"),
                "Existing database detected. Recover the matching release instead of a fresh install.")
        require(services["api"]["environment"]["RADAR_INITIAL_ADMIN"], "Set RADAR_INITIAL_ADMIN for first boot.")
        return None
    require(api and web and db and all(c["State"]["Running"] for c in (api, web, db)),
            "Incomplete stack. Inspect ./deploy.sh status and logs before recovery.")
    tag = valid_tag(api["Config"]["Image"].removeprefix("radar-api:"))
    require(not active or active["tag"] == tag, "Active container differs from deployment history.")
    ids = image_ids(tag)
    for name, obj in zip(APP, (api, web)):
        require(obj["Config"]["Image"] == f"radar-{name}:{tag}" and obj["Image"] == ids[name]
                and obj["State"]["Health"]["Status"] == "healthy",
                f"Unhealthy or inconsistent {name} image. Recover the existing stack first.")
    protect_credentials(services, api, db)
    fingerprint = schema()
    if not read("release-" + tag + ".json"):
        # Adopt a running stack from the previous VM script, never arbitrary local tags.
        save("release-" + tag + ".json", dict(tag=tag, images=ids, revision=None, built=timestamp(),
                                               schema=fingerprint))
        event("adopted", tag)
    require(manifest(tag).get("schema") == fingerprint, "Unexpected migration history. Inspect the database.")
    return tag


def up(tag, *services):
    compose(tag, "up", "-d", "--no-build", "--pull", "never", "--no-deps",
            "--wait", "--wait-timeout", "240", *services)


def prepare(tag, services):
    # Resolve dependencies before taking the application offline.
    for service in ("db", "datadog-agent", "waha"):
        if service in services:
            image = services[service]["image"]
            if subprocess.run(["docker", "image", "inspect", image], stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL).returncode:
                run("docker", "pull", image, show=True)
    # Confirm that the container can lock and write to the bind mount even with user remapping.
    compose(tag, "run", "--rm", "--no-deps", "-T", "--entrypoint", "sh", "backup", "-ec",
            'umask 077; f=$(mktemp /backups/.radar-check.XXXXXX); trap \'rm -f "$f"\' EXIT; flock -n "$f" true')
    compose(tag, "up", "-d", "--no-deps", "--force-recreate", "--pull", "never",
            "--wait", "--wait-timeout", "160", "datadog-agent")


def ready(tag, services):
    # Probe the published port, not only the internal API healthcheck.
    address, port = endpoint(services)
    for _ in range(12):
        connection = http.client.HTTPConnection(address, port, timeout=4)
        try:
            connection.request("GET", "/api/ready")
            response = connection.getresponse()
            if response.status == 200 and json.loads(response.read(4096))["status"] == "ok":
                require(image_ids(tag) == {s: container(s)["Image"] for s in APP}, "Unexpected active images.")
                return
        except (OSError, http.client.HTTPException, ValueError, KeyError):
            pass
        finally:
            connection.close()
        time.sleep(2)
    raise Failure("Nginx cannot reach /api/ready. Check API, port binding and database.")


def start(tag, services):
    up(tag, "db")
    if "waha" in services:
        up(tag, "waha")
    else:
        compose(tag, "--profile", "waha", "stop", "waha")
    # SQLx migrations run at API startup. Do not publish web until the API is healthy.
    up(tag, "api")
    up(tag, "web", "backup")
    ready(tag, services)


def archive(tag, action, *args):
    compose(tag, "run", "--rm", "--no-deps", "-T", "--entrypoint", "sh", "backup",
            "/opt/restore.sh", action, *args)


def activate(tag, prior, action):
    release = manifest(tag)
    release["schema"] = schema()
    save("release-" + tag + ".json", release)
    previous = prior if prior != tag else read("active.json").get("previous")
    save("active.json", dict(tag=tag, previous=previous))
    event(action, tag, previous=previous)
    (STATE / "pending.json").unlink(missing_ok=True)


def switch(tag, prior, services, action):
    require(configuration(tag) == services, "Configuration changed during preparation. Review and retry.")
    # Even a one-off Compose command can create project volumes. Record a fresh
    # install first so a failed Agent check can resume without treating them as foreign.
    if not prior:
        save("pending.json", dict(target=tag, prior=None, phase="install"))
    prepare(tag, services)
    require(configuration(tag) == services, "Configuration changed while preparing dependencies. Review and retry.")
    if prior:
        save("pending.json", dict(target=tag, prior=prior, phase="snapshot"))
    event("switching", tag, previous=prior)
    candidate_started = False
    try:
        if prior:
            compose(tag, "stop", "web", "backup", "api")
            archive(tag, "snapshot", prior)
            event("snapshot", prior)
            save("pending.json", dict(target=tag, prior=prior, phase="upgrade"))
        candidate_started = True
        start(tag, services)
        activate(tag, prior, action)
    except (Failure, OSError, ValueError, KeyError, subprocess.TimeoutExpired, KeyboardInterrupt):
        print("Deployment failed. Checking whether the previous release can safely resume.", file=sys.stderr)
        if candidate_started:
            compose(tag, "stop", "web", "backup", "api")
        event("failed", tag, previous=prior)
        if prior:
            old = manifest(prior)
            require(schema() == old["schema"],
                    f"SQLx history changed. Keep maintenance active. Recover {prior} from its verified snapshot.")
            if candidate_started:
                start(prior, services)
            else:
                # A failed snapshot did not replace any application containers.
                compose(prior, "start", "api", "web", "backup")
                ready(prior, services)
            activate(prior, prior, "automatic-rollback")
            print(f"Previous release restored: {prior}. No database restore was performed.", file=sys.stderr)
        raise


def recover(action, tag, filename, services):
    require(re.fullmatch(r"radar-[0-9]{8}-[0-9]{6}\.dump", filename), "Use the dump basename only.")
    expected = manifest(tag).get("schema")
    require(expected, "Recovery requires a release with a recorded migration history.")
    prepare(tag, services)
    up(tag, "db")
    location = tag if action == "rollback" else ""
    archive(tag, "verify", filename, location)
    save("pending.json", dict(target=tag, recovery=filename))
    event("restoring", tag, dump=filename)
    compose(tag, "stop", "web", "backup", "api")
    archive(tag, "restore", filename, location, expected)
    require(schema() == expected, "Restored schema differs from the selected release. Keep maintenance active.")
    start(tag, services)
    activate(tag, None, "restored")


def resume(pending, services):
    # Never retry a destructive restore implicitly, or rerun a failed snapshot as an upgrade.
    require(pending.get("phase") in ("install", "snapshot", "upgrade"),
            "No resumable operation. Inspect history and use explicit recovery for a failed restore.")
    prior = pending.get("prior")
    tag = prior or pending["target"]
    release = manifest(tag)
    protect_credentials(services, container("api"), container("db"))
    if prior:
        require(schema() == release["schema"],
                "Migration history changed. Choose the verified snapshot and use explicit rollback.")
    else:
        require(services["api"]["environment"]["RADAR_INITIAL_ADMIN"], "Keep RADAR_INITIAL_ADMIN for first boot.")
    prepare(tag, services)
    if prior:
        compose(tag, "stop", "web", "backup", "api")
        require(schema() == release["schema"], "Migration history changed. Use explicit rollback.")
    start(tag, services)
    activate(tag, prior, "resumed")


def prune(confirm):
    active = read("active.json")
    require(active and not read("pending.json"), "Cleanup requires a completed deployment.")
    protected = {active["tag"], active.get("previous")}
    for path in sorted(STATE.glob("release-*.json")):
        item = read(path.name)
        tag = valid_tag(item["tag"])
        if tag in protected or not item.get("revision"):
            continue
        removed = []
        for name in APP:
            ref = f"radar-{name}:{tag}"
            if run("docker", "image", "ls", "-q", "--no-trunc", ref) != item["images"][name]:
                continue
            if run("docker", "ps", "-aq", "--filter", f"ancestor={ref}"):
                continue
            print("Remove" if confirm else "Would remove", ref)
            if confirm:
                run("docker", "image", "rm", "--no-prune", ref, show=True)
                removed.append(name)
        if removed:
            # Preserve the manifest so an archived image pair can be loaded and verified later.
            event("pruned", tag, services=removed)


def main(args):
    action = args[0] if args else "deploy"
    extra = args[1:]
    explicit = action in ("restore", "rollback") and len(extra) == 3 and extra[2] == "--confirm"
    require(explicit or (action == "prune" and extra == ["--confirm"]) or
            (not extra and action in ("deploy", "check", "status", "logs", "history", "restart", "resume", "integrations",
                                      "backup", "rollback", "prune")), USAGE)
    environment()
    active, pending = read("active.json"), read("pending.json")
    tag = active.get("tag", "maintenance")
    if action == "history":
        log = STATE / "history.jsonl"
        if log.exists():
            print(log.read_text(), end="")
        return
    if action == "status":
        print("Active:", active, "Pending:", pending, flush=True)
        return compose(tag, "--profile", "waha", "ps", "-a")
    if action == "logs":
        return compose(tag, "logs", "--tail", "100", "api", "web", "db", "backup")
    if action == "integrations":
        require(active and not pending and manifest(tag).get("revision"),
                "Run integration diagnostics on a completed deploy.sh release.")
        api = container("api")
        require(api and api["Image"] == manifest(tag)["images"]["api"], "Unexpected API image.")
        agent = container("datadog-agent")
        healthy = agent and agent["State"].get("Health", {}).get("Status") == "healthy"
        print("Datadog Agent:", "healthy" if healthy else "unavailable", flush=True)
        compose(tag, "exec", "-T", "api", "/usr/local/bin/radar", "check-integrations")
        require(healthy, "Inspect Datadog Agent connectivity and configuration.")
        return
    if action == "prune":
        return prune(bool(extra))
    if explicit:
        tag = valid_tag(extra[0])
    if action == "resume" and pending:
        tag = pending.get("prior") or pending["target"]
    if action == "deploy":
        tag, revision = source()
    services = configuration(tag)
    if action == "backup":
        return compose(tag, "run", "--rm", "--no-deps", "-T", "backup", "once")
    resources(services, action in ("deploy", "check"))
    if action == "check":
        if not container("db"):
            require(services["api"]["environment"]["RADAR_INITIAL_ADMIN"], "Set RADAR_INITIAL_ADMIN for first boot.")
        print("Local prerequisites checked. Remote credentials and service health are checked separately.")
        return
    if explicit:
        return recover(action, tag, extra[1], services)
    if action == "resume":
        return resume(pending, services)
    require(not pending, "Incomplete deployment. Inspect status and history before recovery.")
    if action == "restart":
        require(active, "No recorded active release.")
        require(schema() == manifest(tag)["schema"], "Migration history mismatch.")
        compose(tag, "restart", "--no-deps", "api", "web", "backup")
        ready(tag, services)
        event("restarted", tag)
        return
    prior = current(services)
    if action == "rollback":
        tag = active.get("previous")
        require(prior and tag, "No previous deployment recorded.")
        require(manifest(tag)["schema"] == schema(),
                "Different migrations. Use rollback TAG DUMP --confirm after reviewing data loss.")
        services = configuration(tag)
    else:
        build(tag, revision, services)
    switch(tag, prior, services, action)


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (Failure, OSError, ValueError, KeyError, subprocess.TimeoutExpired, KeyboardInterrupt) as error:
        print(str(error) if isinstance(error, Failure) else
              "Operation interrupted or VM state unavailable. Inspect Docker, files and permissions.", file=sys.stderr)
        if (STATE / "pending.json").exists():
            print("Pending operation. Keep maintenance active and follow docs/docker-vm.md.", file=sys.stderr)
        sys.exit(1)
