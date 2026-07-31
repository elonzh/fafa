import { createHash } from "node:crypto";
import { expectedReleaseAssets } from "./release-assets.mjs";

const ACCEPT = "application/vnd.cnb.api+json";

function required(value, name) {
  const normalized = String(value ?? "").trim();
  if (!normalized) throw new Error(`缺少 CNB 发布参数：${name}`);
  return normalized;
}

function encodedRepo(repo) {
  return repo.split("/").map(encodeURIComponent).join("/");
}

async function errorMessage(response) {
  const body = await response.text();
  return body ? `${response.status} ${body.slice(0, 1_000)}` : String(response.status);
}

function assetNames(assets) {
  return Array.isArray(assets) ? assets.map((asset) => String(asset?.name ?? "")) : [];
}

export function expectedPublishedReleaseAssets(version) {
  return [...expectedReleaseAssets(version), "SHA256SUMS"];
}

export function validateReleaseForPublication(release, { tag, commit, version }) {
  const errors = [];
  if (!release?.draft) errors.push("CNB Release 必须保持草稿直到附件验证完成");
  if (release?.tag_name !== tag) errors.push("CNB Release 的标签与发行标签不一致");
  if (release?.tag_commitish !== commit) errors.push("CNB Release 的目标提交与标签提交不一致");

  const expected = expectedPublishedReleaseAssets(version);
  const names = assetNames(release?.assets);
  const counts = new Map();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  for (const name of expected) {
    if (!counts.has(name)) errors.push(`缺少发行物：${name}`);
    if ((counts.get(name) ?? 0) > 1) errors.push(`发行物重名：${name}`);
  }
  for (const name of counts.keys()) {
    if (!expected.includes(name)) errors.push(`存在未声明发行物：${name}`);
  }
  for (const asset of Array.isArray(release?.assets) ? release.assets : []) {
    if (Number(asset?.size ?? 0) <= 0) errors.push(`CNB Release 附件为空：${asset?.name}`);
  }
  return errors;
}

export class CnbReleaseApi {
  constructor({ endpoint, repo, token, fetchImpl = fetch }) {
    this.endpoint = new URL(required(endpoint, "CNB_API_ENDPOINT"));
    if (this.endpoint.protocol !== "https:") throw new Error("CNB API 地址必须使用 HTTPS");
    this.endpoint.pathname = this.endpoint.pathname.replace(/\/$/, "");
    this.repo = required(repo, "CNB_REPO_SLUG");
    this.token = required(token, "CNB_TOKEN");
    this.fetch = fetchImpl;
  }

  url(path) {
    return new URL(`${this.endpoint.pathname}/${encodedRepo(this.repo)}/-/${path}`, this.endpoint).href;
  }

  async request(path, { method = "GET", body, allowNotFound = false } = {}) {
    const response = await this.fetch(this.url(path), {
      method,
      headers: {
        Accept: ACCEPT,
        Authorization: `Bearer ${this.token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (allowNotFound && response.status === 404) return undefined;
    if (!response.ok) throw new Error(`CNB API 请求失败：${await errorMessage(response)}`);
    if (response.status === 204 || response.headers.get("content-length") === "0") return undefined;
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
  }

  assertUploadUrls(uploadUrl, verifyUrl) {
    const upload = new URL(required(uploadUrl, "upload_url"));
    const verify = new URL(required(verifyUrl, "verify_url"));
    if (upload.protocol !== "https:") throw new Error("CNB 预签名上传地址必须使用 HTTPS");
    if (verify.origin !== this.endpoint.origin) {
      throw new Error("CNB 上传确认地址必须与 API 地址同源");
    }
    return { upload: upload.href, verify: verify.href };
  }

  async uploadBytes({ createPath, bytes, name, ttl, overwrite }) {
    const upload = await this.request(createPath, {
      method: "POST",
      body: {
        asset_name: name,
        size: bytes.byteLength,
        ttl,
        ...(overwrite === undefined ? {} : { overwrite }),
      },
    });
    const urls = this.assertUploadUrls(upload?.upload_url, upload?.verify_url);
    const uploaded = await this.fetch(urls.upload, { method: "PUT", body: bytes });
    if (!uploaded.ok) throw new Error(`CNB 附件上传失败：${await errorMessage(uploaded)}`);
    const confirmed = await this.fetch(urls.verify, {
      method: "POST",
      headers: { Accept: ACCEPT, Authorization: `Bearer ${this.token}` },
    });
    if (!confirmed.ok) throw new Error(`CNB 附件确认失败：${await errorMessage(confirmed)}`);
  }

  async uploadCommitAsset({ commit, name, bytes, ttl = 7 }) {
    const sha = required(commit, "CNB_COMMIT");
    const existing = await this.request(`git/commit-assets/${encodeURIComponent(sha)}`);
    const sameName = (Array.isArray(existing) ? existing : []).find((asset) => asset?.name === name);
    if (sameName) {
      const digest = createHash("sha256").update(bytes).digest("hex");
      const algorithm = String(sameName.hash_algo ?? "")
        .toLowerCase()
        .replaceAll("-", "");
      if (
        algorithm === "sha256" &&
        String(sameName.hash_value ?? "").toLowerCase() === digest &&
        Number(sameName.size_in_byte) === bytes.byteLength
      ) {
        return;
      }
      throw new Error(`提交附件已存在且内容不一致：${name}`);
    }
    await this.uploadBytes({
      createPath: `git/commit-assets/${encodeURIComponent(sha)}/asset-upload-url`,
      bytes,
      name,
      ttl,
    });
  }

  async getReleaseByTag(tag) {
    return this.request(`releases/tags/${encodeURIComponent(tag)}`, { allowNotFound: true });
  }

  async createOrReuseDraft({ tag, commit, name, body, prerelease }) {
    const existing = await this.getReleaseByTag(tag);
    if (existing) {
      if (!existing.draft) throw new Error(`CNB Release 已公开，拒绝覆盖：${tag}`);
      if (existing.tag_commitish !== commit) throw new Error(`CNB 草稿 Release 指向其他提交：${tag}`);
      await this.request(`releases/${encodeURIComponent(existing.id)}`, {
        method: "PATCH",
        body: { name, body, draft: true, prerelease, make_latest: "false" },
      });
      return existing.id;
    }
    const created = await this.request("releases", {
      method: "POST",
      body: {
        tag_name: tag,
        target_commitish: commit,
        name,
        body,
        draft: true,
        prerelease,
        make_latest: "false",
      },
    });
    return required(created?.id, "release.id");
  }

  async uploadReleaseAsset({ releaseId, name, bytes }) {
    await this.uploadBytes({
      createPath: `releases/${encodeURIComponent(releaseId)}/asset-upload-url`,
      bytes,
      name,
      ttl: 0,
      overwrite: true,
    });
  }

  async publishRelease({ tag, commit, version }) {
    const release = await this.getReleaseByTag(tag);
    if (!release) throw new Error(`找不到 CNB 草稿 Release：${tag}`);
    const errors = validateReleaseForPublication(release, { tag, commit, version });
    if (errors.length > 0) throw new Error(errors.join("\n"));
    await this.request(`releases/${encodeURIComponent(release.id)}`, {
      method: "PATCH",
      body: { draft: false, make_latest: "true", prerelease: version.includes("-") },
    });
  }
}
