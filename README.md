# AI-Powered Network Operations Center (NOC) Platform

**Team Innovera | University group software project**

This repository is a shared integration workspace for five independently developed modules. The goal is a web-based, multi-device network monitoring and incident-management platform. The real Cisco C1121X router is the **lab test device**, not the scope limit of the platform.

## Development status

| Area | Current status |
| --- | --- |
| Network monitoring on Ubuntu / Nagios Core | Implemented and lab-tested outside this repository |
| NagiosEventHandler + SQLite event storage | Implemented and tested; source included |
| AlertNormalizer | Implemented and tested; source included |
| Persistent API sender and retry queue | Not implemented yet |
| Backend and central APIs | Teammate-owned; placeholder only |
| NOC frontend | Teammate-owned; placeholder only |
| AI incident analysis | Teammate-owned; placeholder only |
| Prometheus / Grafana | Teammate-owned; placeholder only |
| Team integration / hosting | Not completed |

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
