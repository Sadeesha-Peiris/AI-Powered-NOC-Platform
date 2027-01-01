# AI-Powered NOC Platform

An AI-powered Network Operations Center (NOC) platform designed to monitor network devices, analyse alerts, identify potential issues, and provide insights through a centralized web interface.

## Overview

The platform integrates traditional network monitoring with AI-based analysis to help IT teams monitor infrastructure, manage incidents, and understand network performance.

## Key Features

- **Centralized Dashboard** – Overview of network health, devices, alerts, and incidents.
- **Network Monitoring** – Nagios-based host and service availability monitoring.
- **Performance Monitoring** – Netdata, Prometheus, and Grafana integration.
- **Device Management** – Manage network devices and monitored services.
- **Alert Management** – Centralized alert and incident handling.
- **AI Analysis** – AI-powered alert explanations, root cause analysis, and recommendations.
- **Notifications** – Planned notification integration for important alerts and incidents.
- **Docker Deployment** – Containerized deployment for easier setup and integration.

## Technology Stack

| Component | Technologies |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Backend | Node.js |
| AI Engine | Java, Ollama |
| Database | PostgreSQL |
| Network Monitoring | Nagios Core |
| Performance Monitoring | Netdata, Prometheus |
| Visualization | Grafana |
| Deployment | Docker, Docker Compose |

## Architecture

```mermaid
flowchart TD
    A[Network Devices and Servers] --> B[Nagios]
    A --> C[Netdata and Exporters]
    B --> D[Collector]
    C --> E[Prometheus]
    E --> F[Grafana]
    D --> G[Backend API]
    G --> H[PostgreSQL]
    G --> I[AI Engine]
    I --> J[Ollama]
    G --> K[Web Dashboard]
    F --> K
```

## Team Responsibilities

| Member | Responsibilities | Branch |
|---|---|---|
| Sadeesha | Dashboard, Nagios, device/service monitoring and application Docker integration | `feature/monitoring` |
| Chathushi | Portal, device inventory, tenant settings, alerts and reporting | `feature/portal` |
| Manula | AI engine, alert analysis and recommendations | `feature/ai` |
| Supun | Backend, APIs, security, collectors, Prometheus and Grafana infrastructure | `feature/backend` |
| Kaveena | Netdata, performance metrics and notification integration | `feature/metrics` |

---
**Team Innovera**  
*AI-Powered Network Operations Center Platform*

