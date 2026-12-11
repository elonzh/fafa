import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const image = process.env.FAFA_DOCS_IMAGE ?? "localhost/fafa-docs:verify";
const container = `fafa-docs-verify-${process.pid}-${Date.now()}`;
const baseUrl = normalizeBaseUrl(process.env.FAFA_DOCS_BASE ?? "/");

function normalizeBaseUrl(value) {
  const withLeadingSlash = value.startsWith("/") ? value : `/${value}`;
  return withLeadingSlash.endsWith("/") ? withLeadingSlash : `${withLeadingSlash}/`;
}

function podman(args, options = {}) {
  const result = spawnSync("podman", args, {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: options.capture ? "pipe" : "inherit",
  });
  if (result.status !== 0) {
    const detail = options.capture ? `\n${result.stderr || result.stdout}` : "";
    throw new Error(`podman ${args.join(" ")} failed with status ${result.status}${detail}`);
  }
  return options.capture ? result.stdout.trim() : "";
}

async function waitFor(url, marker) {
  let lastError;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(url);
      const body = await response.text();
      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
      }
      if (!body.includes(marker)) {
        throw new Error(`response did not contain ${JSON.stringify(marker)}`);
      }
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
    }
  }
  throw new Error(`timed out waiting for ${url}: ${lastError}`);
}

let started = false;
try {
  podman([
    "build",
    "--format",
    "docker",
    "--file",
    "apps/docs/Containerfile",
    "--tag",
    image,
    "--build-arg",
    `FAFA_DOCS_BASE=${baseUrl}`,
    ".",
  ]);

  const imageInspect = JSON.parse(podman(["image", "inspect", image], { capture: true }))[0];
  if (imageInspect.Config?.User !== "101:101") {
    throw new Error(`image must run as 101:101, got ${JSON.stringify(imageInspect.Config?.User)}`);
  }
  const healthcheck = imageInspect.Healthcheck ?? imageInspect.Config?.Healthcheck;
  if (!healthcheck?.Test?.includes("CMD-SHELL")) {
    throw new Error("image does not declare a shell health check");
  }

  podman(["run", "--detach", "--rm", "--name", container, "--publish", "127.0.0.1::8080", image]);
  started = true;

  const portOutput = podman(["port", container, "8080/tcp"], { capture: true });
  const port = portOutput.match(/:(\d+)$/)?.[1];
  if (!port) {
    throw new Error(`cannot parse published port from ${JSON.stringify(portOutput)}`);
  }

  const origin = `http://127.0.0.1:${port}`;
  await waitFor(`${origin}/healthz`, "ok");
  await waitFor(`${origin}${baseUrl}`, "从 Markdown 到公众号草稿");
  await waitFor(`${origin}${baseUrl}en/`, "From Markdown to a WeChat draft");
  await waitFor(`${origin}${baseUrl}guide/getting-started`, "快速开始");
  await waitFor(`${origin}${baseUrl}en/guide/getting-started`, "Getting started");
  podman(["healthcheck", "run", container]);

  console.log(`Verified ${image} at ${origin}${baseUrl}`);
} finally {
  if (started) {
    podman(["stop", "--time", "1", container]);
  }
}
