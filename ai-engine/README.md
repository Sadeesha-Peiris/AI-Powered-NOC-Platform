# AI Engine

The AI engine of the AI-Powered NOC Platform. It analyses monitoring alerts with a **local** language model (Llama 3.1 8B through [Ollama](https://ollama.com)), so no cloud account or API key is needed and no monitoring data leaves the machine.

**Current stage:** the Ollama client and prompt runner, the model definition (`Modelfile`), the response validator, and the prompt builder with its rule packs. Later stages add the alert analyzer, forecasting, and an HTTP service for the web UI.

## What is in this folder

```
ai-engine/
    src/
    OllamaClient.java
    AiMain.java
    ResponseValidator.java
    ValidatorTest.java
    Alert.java
    PromptBuilder.java
    PromptBuilderTest.java
  testcases/
    prompt-interface.txt
    case-sparse.json
    prompt-sparse.txt
    case-disk-norules.json
    prompt-disk.txt
    prompt-interface-built.txt
    prompt-disk-built.txt
    prompt-service-built.txt
```

| File                                                                                        | Purpose                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/OllamaClient.java`                                                                     | Talks to the local Ollama server. `checkHealth()` verifies it is reachable. `generate(prompt)` sends a prompt and returns the model's JSON answer. `generate(prompt, system)` also overrides the system prompt for a single request    |
| `src/AiMain.java`                                                                           | Command-line runner: reads a prompt from a text file, checks the server, prints the model's answer and how long it took                                                                                                                |
| `Modelfile`                                                                                 | Defines the `noc-analyst` model: the NOC-analyst system prompt, low temperature, 4096-token context                                                                                                                                    |
| `get-libs.ps1`                                                                              | Downloads the Jackson JSON libraries into `lib/`                                                                                                                                                                                       |
| `testcases/prompt-interface.txt`                                                            | Sample prompt for an interface-error incident                                                                                                                                                                                          |
| `src/ResponseValidator.java`                                                                | Checks the model's JSON before it reaches users: structure, evidence traced back to the input data, suggested commands checked against the allowed list, and confidence computed from the amount of data instead of trusting the model |
| `src/ValidatorTest.java`                                                                    | Runs the validator on saved model outputs and prints what it corrected                                                                                                                                                                 |
| `src/Alert.java`                                                                            | Plain data class for one alert: id, device, type, target (interface, service or IP), original alert text, and extra facts                                                                                                              |
| `src/RuleLibrary.java`                                                                      | Rule packs and allowed commands per alert type (`interface`, `disk`, `service`, `host`). Unknown types get no rules and no commands                                                                                                    |
| `src/PromptBuilder.java`                                                                    | Assembles `DOMAIN RULES`, `ALLOWED COMMANDS` and `DATA` into the prompt sent to the model                                                                                                                                              |
| `src/PromptBuilderTest.java`                                                                | Builds sample prompts for three incidents and writes them to `testcases/`                                                                                                                                                              |
| `testcases/prompt-*-built.txt`                                                              | Generated sample prompts (interface errors, disk filling, service down). Feed any of them to `AiMain` to try the model                                                                                                                 |
| `testcases/case-*.json`<br/> `testcases/prompt-sparse.txt`<br/> `testcases/prompt-disk.txt` | Real model outputs with known flaws (invented commands, overconfident rating, empty missing data), each paired with the prompt that produced it                                                                                        |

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

### Response validator

`ResponseValidator.validateRCA(rawJson, prompt)` takes the model's raw output and the prompt that produced it, and returns a cleaned result plus a list of what it changed:

- rejects output that is not valid JSON or is missing required fields
- checks that each cause's evidence (numbers and identifiers) appears in the prompt's `DATA` section, and marks unsupported causes as hypotheses
- removes any suggested command that is not in the prompt's `ALLOWED COMMANDS` list (all commands are removed when no list was given)
- removes actions that point at a cause that does not exist
- sets confidence to `low` when fewer than 5 data points were given, and caps it at `medium` when evidence could not be traced
- adds a "more data needed" entry when `missing_data` is empty but confidence is not high

Run the test (from this folder, after the build step above):

```powershell
java -cp "out;lib/*" ValidatorTest testcases\case-sparse.json testcases\prompt-sparse.txt testcases\case-disk-norules.json testcases\prompt-disk.txt
```

Expected: the malformed input is rejected; `case-sparse` has confidence corrected from `high` to `low`; `case-disk-norules` has its three invented commands removed.

### Rule packs and prompt building

`PromptBuilder.buildRCAPrompt(alert, dataLines)` picks the rule pack and allowed commands for the alert's `type` from `RuleLibrary`, then appends the data lines. The generic behaviour is in the `Modelfile`; the alert-specific knowledge is here.

| Type        | Target used in commands          | Covers                               |
| ----------- | -------------------------------- | ------------------------------------ |
| `interface` | interface name, e.g. `Gi0/1`     | errors, duplex mismatch, packet loss |
| `disk`      | not used yet (paths are fixed)   | filling disks, log growth, rotation  |
| `service`   | service name, e.g. `payment-api` | service down, out-of-memory kills    |
| `host`      | IP address                       | host unreachable (ping/SNMP failing) |

To support a new alert type, add its rules in `RuleLibrary.rules()` and its commands in `RuleLibrary.commands()`. Unknown types get no rules or commands, so the validator removes any command the model suggests.

Generate and inspect the sample prompts (from this folder, after the build step):

```powershell
java -cp "out;lib/*" PromptBuilderTest
java -cp "out;lib/*" AiMain testcases\prompt-service-built.txt
```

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

- Output comes from an 8B model and can be wrong. The validator corrects what can be checked mechanically (structure, evidence, commands, confidence). It does not yet demote CPU/memory causes below more specific causes, catch an action whose wording contradicts its command, or flag invented baseline claims such as "vs normal".
- Nothing here connects to Prometheus or PostgreSQL yet. Context will come from a mock data source first, then the real one.
- Rule packs and commands are hardcoded in `RuleLibrary`. The disk pack uses fixed paths from the test incident, and commands cannot yet be run on a parent device (for example the uplink of an unreachable host), because that needs topology data from the platform.

## Licence

Llama 3.1 is released under the [Llama 3.1 Community License](https://llama.meta.com/llama3_1/license/). If this project is ever distributed or offered as a service, review its attribution requirements (for example, displaying "Built with Llama").
