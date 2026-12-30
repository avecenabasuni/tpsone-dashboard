"""Isolated, single-operator RADAR trial. Called with deploy.sh lock held."""
import argparse
import base64
import hmac
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys
import tempfile

STATE = Path(".radar-trial.json")
PROJECT = "radar-trial"
COMPOSE = ["docker", "compose", "--project-name", PROJECT, "--env-file", os.devnull,
           "-f", "compose.trial.yaml"]
PRIVATE = tuple(map(ipaddress.ip_network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))


def https_origin(value):
    value = value.lower().removesuffix("/")
    label = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    if len(value) > 261 or not re.fullmatch(rf"https://(?:{label}\.)+[a-z]{{2,63}}", value):
        raise argparse.ArgumentTypeError("Use https://trial.example.com without a path or port.")
    return value


def validate(state):
    if "origin" in state and https_origin(state["origin"]) != state["origin"]:
        sys.exit("Invalid saved trial origin.")
    ip = ipaddress.IPv4Address(state["bind"])
    if str(ip) != "127.0.0.1" and not any(ip in subnet for subnet in PRIVATE):
        sys.exit("Use 127.0.0.1 or a private IPv4 address on this VM.")
    if not 1024 <= state["port"] <= 65535 or state["seed"] not in ("demo", "empty"):
        sys.exit("Use a port from 1024 to 65535 and demo or empty data.")
    keys = [state[k] for k in ("secret", "db_admin", "db_password")]
    if len(set(keys)) != 3 or not all(re.fullmatch("[a-f0-9]{64}", k) for k in keys):
        sys.exit("Invalid trial secrets. Restore the original trial state file.")
    if not re.fullmatch("[A-Za-z0-9_-]{32}", state["password"]):
        sys.exit("Invalid generated password. Restore the original trial state file.")


def settings(args):
    if STATE.is_symlink():
        sys.exit("Refusing a symbolic link for trial credentials.")
    if STATE.exists():
        info = STATE.stat()
        if not stat.S_ISREG(info.st_mode) or (os.name == "posix" and
                (info.st_uid != os.getuid() or info.st_mode & 0o077)):
            sys.exit("Use the original operator account and chmod 600 .radar-trial.json.")
        state = json.loads(STATE.read_text())
        validate(state)
        for key in ("bind", "port", "seed"):
            value = getattr(args, key)
            if value is not None and value != state[key]:
                sys.exit(f"Existing trial has a different {key}. First-install options cannot overwrite it.")
        return state, False
    if args.action != "deploy":
        sys.exit("Install first with ./deploy.sh trial.")
    volumes = subprocess.check_output(["docker", "volume", "ls", "--format", "{{.Name}}"], text=True)
    if PROJECT + "_pgdata" in volumes.splitlines():
        sys.exit("Trial volume already exists. Restore .radar-trial.json from the original checkout.")
    state = dict(bind=args.bind or "127.0.0.1", port=8080 if args.port is None else args.port,
                 seed=args.seed or "demo", password=secrets.token_urlsafe(24),
                 secret=secrets.token_hex(32), db_admin=secrets.token_hex(32),
                 db_password=secrets.token_hex(32))
    validate(state)
    with STATE.open("x") as out:
        json.dump(state, out)
    return state, True


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(prog="./deploy.sh trial")
    parser.add_argument("action", nargs="?", default="deploy",
                        choices=["deploy", "status", "logs", "stop", "start", "credentials", "demo-full"])
    parser.add_argument("--bind", help="First install only. Default 127.0.0.1")
    parser.add_argument("--port", type=int)
    parser.add_argument("--seed", choices=["demo", "empty"])
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--origin", type=https_origin, help="HTTPS domain protected by Cloudflare Access")
    mode.add_argument("--local-origin", action="store_true", help="Restore the original HTTP address")
    args = parser.parse_args()
    if args.action != "deploy" and (args.origin or args.local_origin):
        parser.error("Change origin with ./deploy.sh trial --origin URL or --local-origin.")
    state, fresh = settings(args)
    if args.origin or args.local_origin:
        if args.origin:
            state["origin"] = args.origin
        else:
            state.pop("origin", None)
        with tempfile.NamedTemporaryFile(mode="w", dir=".", prefix=STATE.name, delete=False) as out:
            json.dump(state, out)
        os.replace(out.name, STATE)
    host = state["bind"]
    port = state["port"]
    origin = state.get("origin", f"http://{host}:{port}")
    verifier = hmac.digest(state["secret"].encode(), state["password"].encode(), "sha256")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("COMPOSE_", "TRIAL_"))}
    env.update(TRIAL_ORIGIN=origin, TRIAL_BIND=host, TRIAL_PORT=str(port), TRIAL_SEED=state["seed"],
               TRIAL_TAG=base64.b64encode(verifier).decode(), TRIAL_SECRET=state["secret"],
               TRIAL_DB_ADMIN=state["db_admin"], TRIAL_DB_PASSWORD=state["db_password"])
    if "origin" in state:
        print("Protect the domain with Cloudflare Access and restrict HTTP ingress to the tunnel connector.")
    elif host != "127.0.0.1":
        print("LAN trial uses HTTP. Restrict access to a trusted test VLAN. Never publish it.")
    if args.action == "demo-full":
        with Path(__file__).with_name("trial-full.sql").open("rb") as sql:
            subprocess.run([*COMPOSE, "exec", "-T", "db", "psql", "-X", "-v", "ON_ERROR_STOP=1",
                            "-U", "radar", "-d", "radar"], stdin=sql, env=env, check=True)
        print("Data demo Berca tersedia. Muat ulang Dashboard dan pilih Semua tim.")
        return
    if args.action != "credentials":
        commands = {
            "deploy": ["up", "--build", "-d", "--wait", "--wait-timeout", "180"],
            "start": ["up", "--no-build", "-d", "--wait", "--wait-timeout", "180"],
            "stop": ["stop"], "logs": ["logs", "--tail", "80"], "status": ["ps", "-a"],
        }
        subprocess.run([*COMPOSE, *commands[args.action]], env=env, check=True)
    if args.action in ("deploy", "start", "credentials"):
        print(f"RADAR trial: {origin}/login   Email: admin@trial.invalid")
        if args.action == "credentials" or (fresh and sys.stdout.isatty()):
            print("Password:", state["password"])
        else:
            print("Retrieve password in a private terminal: ./deploy.sh trial credentials")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError:
        sys.exit("Docker operation failed. Inspect ./deploy.sh trial status and ./deploy.sh trial logs.")
    except (OSError, ValueError, TypeError, KeyError, argparse.ArgumentTypeError):
        sys.exit("Check Docker access, the private bind address and .radar-trial.json permissions/content.")
