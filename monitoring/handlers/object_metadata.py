import re
from pathlib import Path
from decimal import Decimal
from ipaddress import ip_address

OBJECTS_FILE = Path(
    "/usr/local/nagios/var/objects.cache"
)

INTERVAL_LENGTH = 60

CHECK_TYPES = {
    "check_ping": "ICMP",
    "check_icmp": "ICMP",
    "check_cisco_interface": "SNMP",
    "check_cisco_uptime": "SNMP",
    "check_snmp": "SNMP",
    "check_ssh": "SSH",
    "check_http": "HTTP",
    "check_https": "HTTPS",
    "check_tcp": "TCP",
    "noc_lab_tcp": "TCP",
    "check_noc_simulation_http_18081": "HTTP"
}


def monitoring_settings(fields):

    def seconds(key, minimum, maximum):

        value = (
            Decimal(fields[key]) * INTERVAL_LENGTH
        )

        if value != value.to_integral_value():
            raise ValueError(f"Invalid interval: {key}")

        value = int(value)

        if not minimum <= value <= maximum:
            raise ValueError(f"Unsupported interval: {key}")

        return value

    attempts = int(fields["max_check_attempts"])

    if not 1 <= attempts <= 20:
        raise ValueError("Invalid max attempts")

    return {
        "checkIntervalSeconds": seconds(
            "check_interval", 10, 86400
        ),
        "retryIntervalSeconds": seconds(
            "retry_interval", 10, 3600
        ),
        "maxCheckAttempts": attempts
    }


def parse_objects(text):

    hosts = []
    services = []

    pattern = re.compile(
        r"^define\s+(host|service)\s*\{[ \t]*$"
        r"(.*?)^[ \t]*\}",
        re.MULTILINE | re.DOTALL
    )

    for match in pattern.finditer(text):

        kind, content = match.groups()
        fields = {}

        for line in content.splitlines():
            parts = line.strip().split(None, 1)

            if len(parts) == 2:
                fields[parts[0]] = parts[1]

        try:

            settings = monitoring_settings(fields)

            if kind == "host":

                address = str(
                    ip_address(fields["address"])
                )

                hosts.append({
                    "hostName": fields["host_name"],
                    "ipAddress": address,
                    "deviceType": "OTHER",
                    **settings
                })

            else:

                command = fields["check_command"].split(
                    "!", 1
                )[0]

                services.append({
                    "hostName": fields["host_name"],
                    "serviceName": fields[
                        "service_description"
                    ],
                    "checkType": CHECK_TYPES.get(
                        command, "OTHER"
                    ),
                    "port": None,
                    **settings
                })

        except (KeyError, ValueError, ArithmeticError):
            continue

    return {
        "hosts": hosts,
        "services": services
    }


def collect_metadata():
    return parse_objects(
        OBJECTS_FILE.read_text()
    )


if __name__ == "__main__":
    import json
    print(json.dumps(collect_metadata(), indent=2))
