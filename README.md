# AI-Powered Network Operations Center (NOC) Platform

**Team Innovera | University group software project**

This repository is a shared integration workspace for five independently developed modules. The goal is a web-based, multi-device network monitoring and incident-management platform. The real Cisco C1121X router is the **lab test device**, not the scope limit of the platform.

## Development status

| Area                                       | Current status                                     |
| ------------------------------------------ | -------------------------------------------------- |
| Network monitoring on Ubuntu / Nagios Core | Implemented and lab-tested outside this repository |
| NagiosEventHandler + SQLite event storage  | Implemented and tested; source included            |
| AlertNormalizer                            | Implemented and tested; source included            |
| Persistent API sender and retry queue      | Not implemented yet                                |
| Backend and central APIs                   | Teammate-owned; placeholder only                   |
| NOC frontend                               | Teammate-owned; placeholder only                   |
| AI incident analysis                       | Teammate-owned; placeholder only                   |
| Prometheus / Grafana                       | Teammate-owned; placeholder only                   |
| Team integration / hosting                 | Not completed                                      |

The source under `monitoring/` comes from the previously tested local development modules. The project is **not** a fully integrated or deployed application yet.

## Folder structure

```text
monitoring/           Nagios integration code and test suite (implemented)
backend/              Backend teammate's module (placeholder)
frontend/             Frontend teammate's module (placeholder)
ai-engine/            AI teammate's module (placeholder)
observability/        Prometheus/Grafana or other assigned work (placeholder)
contracts/            Proposed JSON API contract (draft)
docs/                 Integration plan and development notes
.github/workflows/    Automated Python monitoring tests
```

Team members should confirm ownership before contributing; folder names do not replace the group's formal responsibility assignments.

## Quick check (no Node.js or Docker required)

Install Python 3 and run from the repository root:

```bash
python3 -m unittest discover -s monitoring/tests -p 'test_*.py' -v
```

This tests the Python modules using temporary data. **Do not upload live Nagios configurations containing credentials, SQLite event databases, logs, VM disks, `.env` files or API tokens.**

## Local monitored-device setup

The existing Ubuntu VM remains the working Nagios installation. These source files are a **version-controlled copy**, not an automated replacement of installed code. See [monitoring/README.md](monitoring/README.md) before updating the server.

## Collaboration

See [START-HERE.md](START-HERE.md) to publish the repository through GitHub Desktop and [CONTRIBUTING.md](CONTRIBUTING.md) for a beginner-friendly branch/pull-request workflow. See [contracts/alert-ingest-draft.md](contracts/alert-ingest-draft.md) for the provisional integration interface.

## Setting up the AI model (Ollama + noc-analyst)

The AI engine talks to a local model served by [Ollama](https://ollama.com). No cloud account or API key is needed, and no data leaves the machine.

### Requirements

- Windows 10/11 (macOS and Linux also work, with different install steps)
- About 6 GB of free disk space for the model, and 16 GB of RAM recommended
- An NVIDIA GPU is optional but strongly recommended. The project was developed on a laptop RTX 4050 (6 GB VRAM)

### Steps

**1. Install Ollama**

Download and run `OllamaSetup.exe` from https://ollama.com/download/windows, then check:

```powershell
ollama --version
```

**2. (Optional) Store models on another drive**

If your C: drive is short on space, right-click the Ollama tray icon, open **Settings**, and set **Model location** to a folder on another drive. Do this before downloading the model.

**3. Download the base model** (about 4.9 GB)

```powershell
ollama pull llama3.1:8b
```

**4. Create the custom model from the Modelfile**

Run this in the folder that contains `Modelfile`:

```powershell
ollama create noc-analyst -f Modelfile
```

The Modelfile builds on `llama3.1:8b` and adds the NOC-analyst system prompt, a low temperature (0.2), and a 4096-token context window. It reuses the downloaded weights, so this takes seconds.

**5. Verify**

```powershell
ollama list
ollama show noc-analyst --system
```

`noc-analyst` should be listed, and the second command should print the system prompt.

**6. Smoke test**

```powershell
ollama run noc-analyst
```

Then, at the prompt:

```
/set format json
```

```
"""
DATA:
Device Router-01.
Packet loss 40% for 10 min.
CPU 95%.
Gi0/1: input errors rising.
"""
```

The reply should be a single JSON object with `observations`, `likely_causes`, `summary`, `recommended_actions`, `confidence` and `missing_data`. Sparse data like this should come back with low or medium confidence. Type `/bye` to exit.

### Updating the model

Edit `Modelfile`, then run the same `ollama create noc-analyst -f Modelfile` command again. Exit any open `ollama run` session first, because a running session keeps the old prompt.

### Performance notes

- On the development laptop (RTX 4050, 6 GB), the 8B model is roughly 75% on the GPU and 25% on the CPU. Generation runs at about 12-13 tokens/s, so one analysis takes about 30 seconds. The first request after the model has been idle also pays a load time.
- `ollama ps` shows the CPU/GPU split of a loaded model.
- Each analysis call waits up to 120 seconds, retries once, and then falls back to the plain alert text.

### Troubleshooting

- **"Ollama is not reachable"** in the engine: start the Ollama tray app, or run `ollama serve`.
- **`CUDA error: shared object initialization failed`:** the GPU runner crashed. Kill leftover processes (`Get-Process | Where-Object { $_.Name -like "*ollama*" -or $_.Name -like "*llama-server*" } | Stop-Process -Force`), reboot if needed, and update the NVIDIA driver.
- **The model downloads again into the wrong folder:** set the model location in the Ollama tray Settings (step 2) and restart Ollama.
- **Output ignores the new rules:** an older session is still running. Run `/bye` and start a fresh one.

### Licence

Llama 3.1 is released under the [Llama 3.1 Community License](https://llama.meta.com/llama3_1/license/). If this project is ever distributed or offered as a service, review its attribution requirements (for example, displaying "Built with Llama").
