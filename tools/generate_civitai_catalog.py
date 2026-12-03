#!/usr/bin/env python3
"""Regenerate the bundled CivitAI creator catalog (DEAS Library cards).

    python3 tools/generate_civitai_catalog.py                      # owner's catalog
    python3 tools/generate_civitai_catalog.py --username SomeUser \
        --out src-tauri/downloads/someuser.toml

Why this exists: hand-patching the catalog is how models silently go missing.
Two rules are load-bearing and were both learned from a broken catalog:

* `nsfw=true` must be on every listing request, or CivitAI drops every
  NSFW-flagged model (about two thirds of this creator's models).
* Listing pages must be followed through `metadata.nextPage` (a cursor URL);
  CivitAI sends no `Link` header, and `page=` alone is clamped once the cursor
  is gone, so a `page=2` retry re-serves page 1.

After regenerating: update `strict_catalog_and_extension` in
`src-tauri/src/downloads_tests.rs` (entry total, bundled count) and run
`cargo test --lib downloads`.
"""

from __future__ import annotations

import argparse
import datetime as dt
import re
import sys
import time
import urllib.error
import urllib.request

HOSTS = ("https://civitai.com", "https://civitai.red")
USER_AGENT = "DEAS-library-catalog (https://github.com/darksidewalker/DEAS)"
PER_MODEL_SLEEP = 0.3

# CivitAI types that are not ComfyUI model files.
EXCLUDED_TYPES = {"Other"}

# CivitAI baseModel labels (raw and short) whose checkpoints are UNet-only, i.e. they
# belong in ComfyUI diffusion_models, not checkpoints.
UNET_ONLY_BASES = {
    "MiniMax H3",
    "Krea 2",
    "Anima",
    "MOSS Image",
    "Wan 2.1",
    "Wan 2.2",
    "LTX 2.0",
    "LTX 2.3",
    "Wan Video 2.2 I2V-A14B",
    "Wan Video 2.2 T2V-A14B",
    "Wan Video 2.2 TI2V-5B",
    "Wan Video 14B i2v 720p",
    "Wan Video 14B t2v",
    "Wan Video 1.3B t2v",
    "LTXV 2.3",
    "LTXV 2.0",
}
# Families whose previews are clips; the Library media filter uses this.
VIDEO_BASES = {"MiniMax H3", "LTX 2.3", "LTX 2.0", "Wan 2.1", "Wan 2.2"}

BASE_LABELS = {
    "Wan Video 2.2 I2V-A14B": "Wan 2.2",
    "Wan Video 2.2 T2V-A14B": "Wan 2.2",
    "Wan Video 2.2 TI2V-5B": "Wan 2.2",
    "Wan Video 14B i2v 720p": "Wan 2.1",
    "Wan Video 14B t2v": "Wan 2.1",
    "Wan Video 1.3B t2v": "Wan 2.1",
    "LTXV 2.3": "LTX 2.3",
    "LTXV 2.0": "LTX 2.0",
}

LORA_TYPES = {"LORA", "LoCon", "DoRA"}
# Same folder mapping as `civitai_category` in src-tauri/src/downloads_providers.rs.
TYPE_TARGETS = {
    "Checkpoint": "checkpoints",
    "TextualInversion": "embeddings",
    "VAE": "vae",
    "Controlnet": "controlnet",
    "Upscaler": "upscale_models",
    "Workflows": "workflows",
}

# Per-model corrections CivitAI's own metadata cannot state. Keys are CivitAI model IDs.
OVERRIDES: dict[str, dict[str, str]] = {
    # Published as a "Checkpoint" with baseModel "Other"; the file is the converted
    # ComfyUI-native MiniMax H3 regenerate LoRA used by H3 Hi-Res Regenerate.
    "3051321": {"base": "MiniMax H3", "target": "loras"},
}


def fetch(url: str, *, method: str = "GET", status_only: bool = False) -> object:
    """GET JSON (with host fallback), or return the status code for a probe."""
    last = None
    for attempt in range(4):
        for host in HOSTS:
            target = url.replace(HOSTS[0], host, 1) if url.startswith(HOSTS[0]) else url
            request = urllib.request.Request(
                target, headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
                method=method,
            )
            try:
                with urllib.request.urlopen(request, timeout=60) as answer:
                    if status_only:
                        return answer.status
                    import json

                    return json.loads(answer.read())
            except urllib.error.HTTPError as error:
                last = error.code
                if status_only:
                    return error.code
                if error.code == 429:
                    time.sleep(3 * (attempt + 1))
            except (urllib.error.URLError, TimeoutError) as error:
                last = error
        time.sleep(1 + attempt)
    raise SystemExit(f"fetch failed for {url}: {last}")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: N802
        return None


def download_needs_login(url: str) -> bool:
    """Anonymous HEAD on the download URL: 401/403 means the creator gated it."""
    opener = urllib.request.build_opener(NoRedirect())
    for host in HOSTS:
        target = url.replace(HOSTS[0], host, 1) if url.startswith(HOSTS[0]) else url
        request = urllib.request.Request(
            target, headers={"User-Agent": USER_AGENT}, method="HEAD"
        )
        try:
            with opener.open(request, timeout=45) as answer:
                if answer.status in (401, 403):
                    return True
        except urllib.error.HTTPError as error:
            if error.code in (401, 403, 307, 308):
                return error.code in (401, 403)
    return False


def plain(name: str) -> str:
    """Label-safe name: emoji and other non-ASCII art are dropped."""
    return re.sub(r"\s+", " ", re.sub(r"[^\x20-\x7e]", " ", name)).strip()


def preview(version: dict) -> tuple[str | None, bool]:
    """A still thumbnail and whether it came from a clip. Clips become their transcoded
    JPEG poster: an anim=false URL still redirects to the WebM, and autoplaying
    <video> cards crash WebKitGTK."""
    for image in version.get("images") or []:
        url = image.get("url") or ""
        if not url.startswith("https://image.civitai.com/"):
            continue
        is_video = image.get("type") in ("video", "audio") or re.search(
            r"\.(mp4|webm|mov)(/|$)", url, re.I
        )
        if is_video:
            root, _, leaf = url.rstrip("/").rpartition("/")
            still = re.sub(r"\.(mp4|webm|mov)$", ".jpeg", leaf, flags=re.I)
            folder, _, _ = root.rpartition("/")
            return f"{folder}/anim=false,transcode=true,width=450/{still}", True
        return url.replace("/original=true/", "/width=450/"), False
    return None, False


def entry(model: dict, version: dict) -> dict:
    model_id = str(model["id"])
    base_raw = version.get("baseModel") or ""
    base = BASE_LABELS.get(base_raw, base_raw)
    thumb, _ = preview(version)
    override = OVERRIDES.get(model_id, {})
    base = override.get("base", base)
    kind = "workflow" if model.get("type") == "Workflows" else "model"
    if kind == "workflow":
        target = "workflows"
    elif model.get("type") in LORA_TYPES:
        target = "loras"
    elif model.get("type") == "Checkpoint" and (
        base_raw in UNET_ONLY_BASES or base in UNET_ONLY_BASES
    ):
        target = "diffusion_models"
    else:
        target = TYPE_TARGETS.get(model.get("type") or "", "other")
    # `media` labels the model family for the Library filter, not what the card thumbnail
    # happens to be: an image family whose cover is a clip stays "image".
    media = None if kind == "workflow" else ("video" if base in VIDEO_BASES else "image")
    target = override.get("target", target)
    out = {
        "id": f"civitai-{model_id}",
        "label": f"{plain(model.get('name', ''))} · {version.get('name', '')}",
        "base": base,
        "providerId": "civitai",
        "scope": "model",
        "locator": model_id,
        "publishedAt": version.get("publishedAt") or version.get("createdAt") or "",
        "kind": kind,
        "target": target,
        "preview": thumb,
        "auth": bool(
            (version.get("availability") not in (None, "Public"))
            or version.get("paidAccess")
            or download_needs_login(version.get("downloadUrl") or "")
        ),
        "nsfw": bool(model.get("nsfw")) or int(model.get("nsfwLevel") or 0) >= 4,
    }
    if media:
        out["media"] = media
    return out


def listing(username: str) -> list[dict]:
    """Full creator listing: nsfw=true plus the cursor chain, or models go missing."""
    url = f"{HOSTS[0]}/api/v1/models?username={username}&limit=100&nsfw=true&sort=Newest"
    models: list[dict] = []
    while url:
        page = fetch(url)
        models.extend(page.get("items") or [])
        url = (page.get("metadata") or {}).get("nextPage")
        if url:
            time.sleep(PER_MODEL_SLEEP)
    return models


def entry_toml(item: dict) -> list[str]:
    lines = ["[[entries]]"]
    for key in (
        "id",
        "label",
        "base",
        "providerId",
        "scope",
        "locator",
        "publishedAt",
        "kind",
        "target",
        "media",
        "preview",
        "auth",
        "nsfw",
    ):
        if key not in item:
            continue
        value = item[key]
        if isinstance(value, bool):
            # Absence is the documented default (false); only write what is true.
            if value:
                lines.append(f"{key} = true")
        elif isinstance(value, str):
            lines.append(f'{key} = "{value}"')
    lines.append("")
    return lines


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--username", default="darksidewalker")
    parser.add_argument(
        "--out", default="src-tauri/downloads/darksidewalker.toml"
    )
    args = parser.parse_args()

    models = listing(args.username)
    print(f"{args.username}: {len(models)} listed models")
    entries: list[dict] = []
    for model in models:
        if model.get("type") in EXCLUDED_TYPES:
            print(f"  skip {model['id']} {model.get('type')}: {model.get('name')!r}")
            continue
        detail = fetch(f"{HOSTS[0]}/api/v1/models/{model['id']}")
        versions = detail.get("modelVersions") or []
        if not versions:
            print(f"  skip {model['id']}: no public version")
            continue
        built = entry(detail, versions[0])
        if built["preview"] is None:
            del built["preview"]
        print(
            f"  {built['id']:<18} {built['target']:<16} auth={built['auth']!s:<5} "
            f"nsfw={built['nsfw']!s:<5} {built['label']}"
        )
        entries.append(built)
        time.sleep(PER_MODEL_SLEEP)

    entries.sort(key=lambda e: e["publishedAt"], reverse=True)
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    lines = [
        f"# Generated by tools/generate_civitai_catalog.py --username {args.username} on {stamp}.",
        "# Every public CivitAI model of this creator (latest version per model); nsfw=true on the",
        "# listing plus the metadata.nextPage cursor chain, or CivitAI hides models.",
        "# preview: 450px still or video poster; auth: anonymous download returned 401/403 at generation",
        "# time; nsfw: model flag from the API; type Other (tools, product pages) is not a model file.",
        "version = 1",
        "providers = []",
        "",
    ]
    for item in entries:
        lines.extend(entry_toml(item))
    with open(args.out, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines).rstrip() + "\n")
    print(f"wrote {args.out}: {len(entries)} entries")
    return 0


if __name__ == "__main__":
    sys.exit(main())
