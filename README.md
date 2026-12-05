# AI-Powered NOC Platform

Team Innovera | University of Moratuwa

## Overview

A web-based AI-powered Network Operations Center platform for monitoring network devices, managing alerts and incidents, analyzing performance and providing AI-assisted root-cause analysis.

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

## Technologies

- Frontend: React
- Backend: Node.js and Express
- AI Engine: Java and Ollama
- Network Monitoring: Nagios Core and Netdata
- Metrics: Prometheus
- Visualization: Grafana
- Real-time Communication: Socket.IO
- Deployment: Docker Compose
- Version Control: Git and GitHub

## Team Responsibilities

| Member    | Module                                            | Branch             |
| --------- | ------------------------------------------------- | ------------------ |
| Sadeesha  | Nagios and device management                      | feature/monitoring |
| Chathushi | Portal, alerts and reporting                      | feature/portal     |
| Manula    | AI engine                                         | feature/ai         |
| Supun     | Backend, security, Prometheus, Grafana and Docker | feature/backend    |
| Kaveena   | Netdata, metrics and notifications                | feature/metrics    |

## AI Engine

Local-LLM alert analysis (Ollama + Llama 3.1 8B). Setup, build and run: [ai-engine/README.md](ai-engine/README.md)

## Development Status

Under development.

## Collaboration

See [START-HERE.md](START-HERE.md) to publish the repository through GitHub Desktop and [CONTRIBUTING.md](CONTRIBUTING.md) for a beginner-friendly branch/pull-request workflow. See [contracts/alert-ingest-draft.md](contracts/alert-ingest-draft.md) for the provisional integration interface.
