# Contributing — Five-person team workflow

1. **Fetch/Pull** the latest `main` before new work.
2. Create a new **feature branch** (for example, `feature/monitoring-api-sender` or `feature/frontend-dashboard`).
3. Work inside the folder for your assigned module. Coordinate any change to `contracts/` before editing shared fields.
4. Test your module. For monitoring: `python3 -m unittest discover -s monitoring/tests -p 'test_*.py' -v`.
5. In GitHub Desktop: write a short **Summary**, **Commit**, then **Publish branch / Push origin**.
6. Choose **Create Pull Request**; explain the change and tests; request at least one teammate's review. Merge only after the agreed tests and review pass.
7. Pull updated `main` before the next task.

Do not commit `.env`, passwords, SNMP secrets, service tokens, private keys, customer/company IP inventories, live databases, log files or VM snapshots. If you accidentally upload a secret, immediately **rotate** it and notify the team; deleting the file in a later commit does not remove it from Git history.

**Shared contracts:** Backend and monitoring owners must agree on `POST /api/alerts/ingest`, authentication, JSON schema, response handling, idempotency and collector identity before live integration.
