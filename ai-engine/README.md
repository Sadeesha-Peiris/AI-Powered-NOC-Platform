# AI Engine

The AI engine of the AI-Powered NOC Platform. It analyses monitoring alerts with a **local** language model (Llama 3.1 8B through [Ollama](https://ollama.com)), so no cloud account or API key is needed and no monitoring data leaves the machine.

**Current stage:** the Ollama client, a command-line prompt runner, the model definition (`Modelfile`), and a sample prompt. Later stages add the response validator, prompt builder, alert analyzer, forecasting, and an HTTP service for the web UI.

## What is in this folder

```
ai-engine/
  README.md
  Modelfile
  get-libs.ps1
  .gitignore
  src/
    OllamaClient.java
    AiMain.java
  testcases/
    prompt-interface.txt
```

| File                             | Purpose                                                                                                                                                                                                                             |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/OllamaClient.java`          | Talks to the local Ollama server. `checkHealth()` verifies it is reachable. `generate(prompt)` sends a prompt and returns the model's JSON answer. `generate(prompt, system)` also overrides the system prompt for a single request |
| `src/AiMain.java`                | Command-line runner: reads a prompt from a text file, checks the server, prints the model's answer and how long it took                                                                                                             |
| `Modelfile`                      | Defines the `noc-analyst` model: the NOC-analyst system prompt, low temperature, 4096-token context                                                                                                                                 |
| `get-libs.ps1`                   | Downloads the Jackson JSON libraries into `lib/`                                                                                                                                                                                    |
| `testcases/prompt-interface.txt` | Sample prompt for an interface-error incident                                                                                                                                                                                       |

## Requirements

- Windows 10/11 with PowerShell (macOS and Linux also work, with different install steps)
- JDK 11 or newer
- [Ollama](https://ollama.com) (setup below)
- About 6 GB of free disk space for the model, and 16 GB of RAM recommended
- An NVIDIA GPU is optional but strongly recommended. The project was developed on a laptop RTX 4050 (6 GB VRAM)

## Setting up the AI model (Ollama + noc-analyst)

Run the commands in this section from this folder (`ai-engine`).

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

## Build and run

Run these from this folder:

```powershell
.\get-libs.ps1
mkdir out -Force
javac -cp "lib/*" -d out (Get-ChildItem src -Filter *.java).FullName
java -cp "out;lib/*" AiMain testcases\prompt-interface.txt
```

Ollama must be running. The output is a single JSON object with `observations`, `likely_causes`, `summary`, `recommended_actions`, `confidence` and `missing_data`. For the sample prompt the top-ranked cause should be the duplex mismatch between the router and the switch. A run takes about 30 seconds on the development laptop.

Compiled classes go to `out/` and the libraries to `lib/`; neither is committed. After changing a `.java` file, run the `javac` line again before `java`.

### Prompt file format

A prompt is plain text with up to three sections, in this order:

```
DOMAIN RULES:      (optional) rules for this kind of alert
ALLOWED COMMANDS:  (optional) the only commands the model may suggest
DATA:              the alert and context the analysis is based on
```

The general behaviour (output format, evidence-only reasoning, confidence rules) lives in the `Modelfile`. The alert-specific parts go in the prompt, which later stages build automatically.

## Configuration

- `AiMain.java` sets the server URL (`http://localhost:11434`), the model name (`noc-analyst`) and the 120-second timeout.
- `OllamaClient.java` sets the per-request options: temperature 0.2, 4096-token context, a cap of 700 generated tokens, and keeping the model loaded for 30 minutes.

Later stages move these settings into one place.

## Performance notes

- On the development laptop (RTX 4050, 6 GB), the 8B model runs roughly 75% on the GPU and 25% on the CPU. Generation is about 12-13 tokens/s, so one analysis takes about 30 seconds. The first request after the model has been idle also pays a load time.
- `ollama ps` shows the CPU/GPU split of a loaded model.

## Troubleshooting

- **"Ollama is not reachable":** start the Ollama tray app, or run `ollama serve`.
- **`CUDA error: shared object initialization failed`:** the GPU runner crashed. Kill leftover processes (`Get-Process | Where-Object { $_.Name -like "*ollama*" -or $_.Name -like "*llama-server*" } | Stop-Process -Force`), reboot if needed, and update the NVIDIA driver.
- **The model downloads again into the wrong folder:** set the model location in the Ollama tray Settings (step 2) and restart Ollama.
- **Output ignores new Modelfile rules:** an older session is still running. Run `/bye` and start a fresh one.
- **`package com.fasterxml.jackson... does not exist`:** run `.\get-libs.ps1` first, and keep `-cp "lib/*"` in the `javac` command.
- **`javac` is not recognized:** install a JDK (11 or newer) and open a new PowerShell window.

## Status and limitations

- Output comes from an 8B model and can be wrong. Later stages add a validator that checks structure, evidence, and suggested commands.
- Nothing here connects to Prometheus or PostgreSQL yet. Context will come from a mock data source first, then the real one.

## Licence

Llama 3.1 is released under the [Llama 3.1 Community License](https://llama.meta.com/llama3_1/license/). If this project is ever distributed or offered as a service, review its attribution requirements (for example, displaying "Built with Llama").
