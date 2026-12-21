import argparse
import ipaddress
import json
import re
from pathlib import Path


HOST_TEMPLATES = {
    "ROUTER": "noc-router",
    "SWITCH": "noc-switch",
    "FIREWALL": "noc-firewall",
    "SERVER": "noc-server",
    "OTHER": "noc-server"
}

SERVICE_COMMANDS = {
    "ICMP": "noc_managed_icmp",
    "SSH": "noc_managed_ssh",
    "TCP": "noc_managed_tcp",
    "HTTP": "noc_managed_http",
    "HTTPS": "noc_managed_https"
}

DEFAULT_PORTS = {
    "SSH": 22,
    "HTTP": 80,
    "HTTPS": 443
}


def integer(value, minimum, maximum):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError("Invalid numeric setting")

    return value


def timing(record):
    check = integer(
        record["check_interval_seconds"], 10, 86400
    )

    retry = integer(
        record["retry_interval_seconds"], 10, 3600
    )

    attempts = integer(
        record["max_check_attempts"], 1, 20
    )

    return (
        f"    check_interval          {check / 60:.8f}\n"
        f"    retry_interval          {retry / 60:.8f}\n"
        f"    max_check_attempts      {attempts}\n"
    )


def validate_source(source):
    if source not in ("EXTERNAL", "PORTAL"):
        raise ValueError("Invalid configuration source")


def generate(settings, collector_id):

    if settings["schemaVersion"] != 1:
        raise ValueError("Unsupported schema version")

    if settings["collectorId"] != collector_id:
        raise ValueError("Collector mismatch")

    if not isinstance(settings["devices"], list):
        raise ValueError("Invalid devices")

    if not isinstance(settings["services"], list):
        raise ValueError("Invalid services")

    output = [
        "# Automatically generated NOC configuration\n"
        "# Do not edit manually\n"
    ]

    hosts = {}

    for device in settings["devices"]:

        source = device["config_source"]
        validate_source(source)

        name = device["name"]

        if name in hosts:
            raise ValueError("Duplicate device")

        hosts[name] = source

        if source != "PORTAL":
            continue

        if not re.fullmatch(
            r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}", name
        ):
            raise ValueError("Invalid host name")

        address = ipaddress.IPv4Address(
            device["ip_address"]
        )

        template = HOST_TEMPLATES[
            device["device_type"]
        ]

        output.append(
            "define host {\n"
            f"    use                     {template}\n"
            f"    host_name               {name}\n"
            f"    alias                   {name}\n"
            f"    address                 {address}\n"
            "    check_command           noc_managed_icmp\n"
            + timing(device) +
            "}\n"
        )

    seen = set()

    for service in settings["services"]:

        source = service["config_source"]
        validate_source(source)

        host = service["host_name"]
        name = service["service_name"]

        if host not in hosts:
            raise ValueError("Unknown service host")

        if service["host_config_source"] != hosts[host]:
            raise ValueError("Host ownership mismatch")

        identity = (host, name)

        if identity in seen:
            raise ValueError("Duplicate service")

        seen.add(identity)

        if source != "PORTAL":
            continue

        if hosts[host] != "PORTAL":
            raise ValueError("External host is protected")

        if not re.fullmatch(
            r"[A-Za-z0-9][A-Za-z0-9 ._/-]{0,127}", name
        ):
            raise ValueError("Invalid service name")

        check_type = service["check_type"]

        command = SERVICE_COMMANDS[check_type]

        if check_type != "ICMP":

            port = service["port"]

            if port is None:
                port = DEFAULT_PORTS.get(check_type)

            port = integer(port, 1, 65535)

            command += f"!{port}"

        output.append(
            "define service {\n"
            "    use                     noc-service\n"
            f"    host_name               {host}\n"
            f"    service_description     {name}\n"
            f"    check_command           {command}\n"
            + timing(service) +
            "}\n"
        )

    return "\n".join(output)


if __name__ == "__main__":

    parser = argparse.ArgumentParser()

    parser.add_argument("settings")
    parser.add_argument("--collector-id", required=True)

    args = parser.parse_args()

    settings = json.loads(
        Path(args.settings).read_text(encoding="utf-8-sig")
    )

    print(generate(settings, args.collector_id))