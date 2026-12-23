# Onion's True Listener

<p align="center">
  <img src="assets/screenshot.png" alt="Onion's True Listener — pixel-art push-to-talk dictation UI" width="620">
</p>

Local push-to-talk dictation for Windows. Hold a hotkey, speak (Ukrainian / English /
mixed), release — the text is pasted into whatever field your cursor is in.
Your voice and text never leave your machine.

> A fun project, mostly vibe-coded. Open source under MIT — do whatever you want with it.

## Features

- 🎙️ **Push-to-talk in any app** — just select hotkey (combinations work as well) and press it while focused on any input field.
- ⚡ **Runs on your GPU** — CUDA (RTX 50xx), Vulkan (other NVIDIA / AMD / Intel), or CPU.
- 🧠 **Models (⚙)** — **Large-v3** is best for mixed Ukrainian + English;
  **Parakeet Ultra** is good as well (~10× faster).
- 📖 **Dictionary (⚙)** — auto-replace words the model keeps getting wrong.
- 📼 **History (≡)** — the last 20 dictations with audio, stored locally; check if model gets smth wrong constantly and adjust dictionary.
- 🧹 **Cleanup (CLEAN)** — optional second pass with a local LLM. (**Try without it first** you might not need it):
  the plain transcript is usually good enough, and cleanup only adds delay.

The network is used only to download models and to check for new ones at startup.

## Download & run

1. Grab `onions-true-listener-<ver>-win-x64.zip` from [Releases](../../releases), extract it.
2. Run **`Onion's True Listener.exe`**.
3. First launch: **choose a model** — it downloads once (~0.5–3 GB) into your user-data folder.
4. Put the cursor anywhere, **hold F9**, speak, release.

Needs Windows x64. CLEAN also needs [this model](https://huggingface.co/ggml-org/gemma-3-4b-it-GGUF/resolve/main/gemma-3-4b-it-Q4_K_M.gguf)
(2.5 GB) placed by hand in `%APPDATA%\OnionsTrueListener\models`.

## Run from source

```sh
npm install
npm start
```

> On an RTX 50xx, CUDA needs three CUDA 12.9 DLLs (`cudart64_12`, `cublas64_12`,
> `cublasLt64_12`) in `node_modules/@fugood/node-whisper-win32-x64-cuda/`
> (from <https://developer.download.nvidia.com/compute/cuda/redist/>). Without them
> the app just uses **Vulkan** — no setup needed. A model placed at
> `models/ggml-<name>.bin` is used directly (skips the download).

## Build

```sh
npm run build      # -> dist/onions-true-listener-<ver>-win-x64.zip
```

(The `winCodeSign` "cannot create symbolic link" warning during the build is
harmless — we build a `dir` target and zip it ourselves, no signing needed.)

## Docs

- [ROADMAP.md](./ROADMAP.md) — what's planned next (real-time streaming, macOS/Linux, QoL).
- [PLATFORMS.md](./PLATFORMS.md) — cross-platform engineering plan.
- [IMPLEMENTATION.md](./IMPLEMENTATION.md) — status, decisions, gotchas.

## License

MIT
