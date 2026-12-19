// Only use disposable containers. No application database or credentials required.
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8" }).trim();
const compose = (...args) =>
  docker(
    "compose",
    "-p",
    "radar-parity",
    "run",
    "--rm",
    "-d",
    "--no-deps",
    ...args,
  );
const containers = [];
async function ready(id, check) {
  for (let i = 0; i < 600; i++) {
    if (docker("inspect", "-f", "{{.State.Running}}", id) !== "true") break;
    if (await check()) return;
    await delay(1000);
  }
  throw Error("Timed out waiting for disposable test container");
}
try {
  const db = compose(
    "--name",
    "radar-parity-db",
    "--use-aliases",
    "-e",
    "POSTGRES_DB=radar_parity",
    "-e",
    "PGDATA=/tmp/pgdata",
    "db",
  );
  containers.push(db);
  await ready(
    db,
    () => docker("inspect", "-f", "{{.State.Health.Status}}", db) === "healthy",
  );
  const api = compose(
    "-p",
    "127.0.0.1:31983:3100",
    "-e",
    "DATABASE_URL=postgres://radar:radar_local@db/radar_parity",
    "-e",
    "RADAR_ORIGIN=http://localhost:5173",
    "api",
    "cargo",
    "test",
    "--locked",
    "differential_server",
    "--",
    "--ignored",
    "--nocapture",
  );
  containers.push(api);
  await ready(api, () =>
    fetch("http://127.0.0.1:31983/api/health").then(
      (r) => r.ok,
      () => false,
    ),
  );
  await import("./differential.mjs");
} catch (error) {
  for (const id of containers) {
    try {
      console.error(docker("logs", "--tail", "30", id));
    } catch {
      console.error("Container already exited", id);
    }
  }
  throw error;
} finally {
  for (const id of containers.reverse()) docker("stop", "-t", "2", id);
}
