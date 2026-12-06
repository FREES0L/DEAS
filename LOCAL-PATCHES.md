# Local patches

Freesol's DEAS runs from this branch, `stabilitymatrix-folder-aliases`, on
top of upstream `darksidewalker/DEAS`. This file is the ledger of every
change the branch carries, kept so a later decision can be made per patch:
send it upstream, keep it local, or drop it because upstream fixed the
problem their own way. It stays on this branch and never goes into an
upstream pull request.

## Keeping it

- **New change:** every commit added to this branch gets an entry below in
  the same commit: what broke in Freesol's words, the fix, its commits, and
  the AMD-only and status fields.
- **Upstream rewrites its history.** Its `main` shares no commit with the
  branch's old base, so a plain `git rebase origin/main` replays all of
  upstream and conflicts everywhere. Replay only the local commits:
  `git rebase --onto origin/main <upstream tip the branch sits on>`
  (the commit under the first local patch). The tip before each rebase is
  kept as `backup/pre-<version>-rebase`.
- **Rebase or evaluation:** for every entry, check upstream's commits,
  issues and pull requests since the date in its status. Then update the
  status line with the date and upstream version you checked. An entry
  upstream has fixed comes off the branch; move it to Retired with the
  upstream commit or version that fixed it.

Status values: `local` (not sent), `sent: <PR url>`, `merged: <version>`,
`fixed upstream: <commit or version>`, `keep local: <reason>`.

## Active

### 1. StabilityMatrix folder names

- **Broke:** Studio saw only LoRAs from `/mnt/ai/models`; checkpoints,
  diffusion models, VAEs, text encoders and upscalers were invisible,
  because DEAS knew only 2 of StabilityMatrix's folder names.
- **Fix:** a 14-entry alias table (`StableDiffusion`, `DiffusionModels`,
  `TextEncoders`, `ESRGAN` and the rest) used for both category lookup and
  model locations. `src-tauri/src/settings.rs`.
- **Commits:** dcefaf26 (was eddd4a8 on the 0.3.3 base)
- **AMD-only:** no
- **Status:** local, checked 2026-12-06 against v0.3.89 (8b868e69):
  upstream `settings.rs` still has none of these names. Replayed unchanged.

### 2. AMD GPU detection on the in-tree driver

- **Broke:** setup recommended CPU and said it "cannot run nvidia-smi":
  the in-tree amdgpu driver has no `/sys/module/amdgpu/version`.
- **Fix:** a loaded amdgpu module without that file reports the driver as
  `in-kernel`, not the kernel version, so a kernel update does not force a
  backend reinstall. `src-tauri/src/amd.rs`.
- **Commits:** a7ae87bc (was b06962a)
- **AMD-only:** yes
- **Status:** local, checked 2026-12-06 against v0.3.89 (8b868e69):
  upstream `amd.rs` still reads only `/sys/module/amdgpu/version`. Replayed
  unchanged. Upstream 0.3.77 made a driver change a log line for NVIDIA; the
  `in-kernel` value keeps that true for AMD without their change.

### 3. AMD through setup, install and start

- **Broke:** with detection fixed, each later step still refused AMD in
  turn: setup failed with "Invalid native defaults response", install with
  "Approved backend is not executable", Start ran the NVIDIA probe, and
  launch failed with "Unsupported backend". Upstream's docs say AMD support
  had not been run on a real Radeon.
- **Fix:** setup accepts an AMD recommendation (plus the
  `setup.detectedAmd` string in 6 locales); backend validation and
  environment reopen admit AMD; Start probes with the AMD probe; launch adds
  no device flag for AMD (`HIP_VISIBLE_DEVICES=0` is already set).
  `AiOSetup.tsx`, `backend.rs`, `install.rs`.
- **Commits:** d7da0d16, b1dcff1b, 2ab895b2 (were 4bea0c0, 01a3dad, 90d5680),
  plus the 0.3.89 rebase commit: `setup.detectedAmd` in the 2 locales upstream
  added (ru, ko-KR), and the install-defaults test accepts an AMD
  recommendation on a host with a Radeon
- **AMD-only:** yes
- **Status:** local, checked 2026-12-06 against v0.3.89 (8b868e69):
  upstream `backend.rs` still admits only CPU and NVIDIA in
  `Approved::validate`, the start probe and the launch arm. Rewritten on the
  rebase: upstream replaced the start check with a multi-GPU UUID lookup and
  `start_hardware_gate` (NVIDIA driver floor), so AMD now has its own branch
  beside it in `Lifecycle::start`: `probe_amd`, same card and gfx target
  required, a driver change logged.
- **Proof:** R9700 (gfx1201), ROCm torch 2.13.0+rocm10.0.0; 1024² at 28
  steps in 11.5 s warm (0.3.3 build). Only image generation has been run;
  video, H3, music and masking are untested on AMD.

### 4. Model library goes stale; video covers missing

- **Broke:** most model tiles showed a blank square instead of the
  preview. The library index was rebuilt only on an explicit Reload, and
  LoRA Manager had since moved 241 models and downloaded 363 more, so tiles
  pointed at files that no longer existed. Models whose cover is an `.mp4`
  (68 of them) never had a preview at all.
- **Fix:** a plain load walks only the model directories and rescans when
  any changed after the snapshot's scan began (index schema 2 records that
  time). `.mp4` and `.webm` covers count as previews after images, and
  tiles show them as the cached ffmpeg still frame from
  `native_media_reference_thumbnail`.
  `downloads_models_index.rs`, `ModelPreview.tsx`.
- **Commits:** 6fc8b4de (was 7d1e02f), plus the 0.3.89 rebase commit: a
  snapshot without a scan time is honored (the agent API's hand-written test
  fixtures have none), and upstream's schema pin test expects 5
- **AMD-only:** no
- **Status:** partly fixed upstream, checked 2026-12-06 against v0.3.89
  (8b868e69). Upstream now indexes `.mp4` covers and plays them in the
  details view (PR #46, `89fa6059`), and 0.3.64 re-checks the library when
  family rules change. Still local: the folder-change rescan (index schema
  is now 5, upstream is at 4; a folder-scoped refresh keeps the snapshot
  scan time), `.webm` covers, and the still frame on tiles, where upstream
  shows the placeholder on Linux (`StillCover` in `ModelPreview.tsx`).

### 5. VRAM headroom and fast-disk for the owned backend

- **Broke:** DEAS starts its AMD backend with no memory flag, and its
  startup allowlist has none that holds ComfyUI's Dynamic VRAM back. A
  39-frame 512x768 MiniMax H3 clip took the card from 2 GB to 26,231 MiB,
  where the VRAM watchdog killed the backend (2026-12-06). Without the
  watchdog a full card takes Hyprland and every app with it (Garden
  tripwire `gpu-vram-full-kills-hyprland`).
- **Fix:** `deas-startup.json` accepts `vramHeadroom` (GB, `--vram-headroom`)
  and `fastDisk` (`--fast-disk`). File only: the Startup panel does not show
  them, and saving that panel writes the file without them. The environment
  carries `{"flags": ["--use-pytorch-cross-attention"], "reserveVram": 8,
  "vramHeadroom": 5, "fastDisk": true}`. `src-tauri/src/startup.rs`.
- **Commits:** the commit that adds this entry
- **AMD-only:** no (any card shared with a desktop)
- **Status:** local, checked 2026-12-06 against v0.3.89 (8b868e69)
- **Proof:** with the file above, MiniMax H3 I2VA 832x1248, 124 frames, 6
  steps ran through the agent API in 364 s, card peak 21,798 MiB (a 21 GB
  torch cap node was also loaded, `freesol_vram_cap.py` in the
  environment's `custom_nodes`, cap read from `<environment>/vram-cap-gb`).

## Checks on the 0.3.89 rebase (2026-12-06)

`cargo test`: 2154 pass. `generate_key_hit_running_attaches_the_live_cycle`
fails only under load and passes alone. `llm::tests::remote_errors_are_redacted_without_fallback_policy`
hangs on this machine; no patch touches `llm`. `vitest`: 2661 of 2663 pass
in the full run; the H3 Continuity IPC fixture times out under an idle CPU
weight and passes alone. `tsc --noEmit` is clean.

## Retired

None yet.
