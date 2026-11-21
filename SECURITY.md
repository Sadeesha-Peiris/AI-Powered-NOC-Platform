# Security practices

- Keep the repository **private** while the team develops; never treat private visibility as a substitute for credential hygiene.
- Do not store SNMP community strings, SNMPv3 secrets, SSH keys, API tokens, `.env` files, service credentials, or production network configurations with secrets.
- Do not commit `/var/lib/noc-monitoring/events.db`, monitoring logs, server backups or VM disk images.
- The Python handler source intentionally includes machine-local paths matching the Ubuntu lab installation; it does **not** contain live database contents.
- Enable GitHub two-factor authentication (2FA) for all teammates; use least privilege for any future deployment credentials.
- Use authenticated HTTPS for backend delivery. Do not expose SNMP or device administrative ports to the internet.
- Run security and integration reviews before any cloud deployment.
