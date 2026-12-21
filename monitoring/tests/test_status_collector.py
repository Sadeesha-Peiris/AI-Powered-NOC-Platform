import unittest

from status_collector import parse_status, timestamp, collect


def host(state=0, checked=1, state_type=1):
    return f"""
hoststatus {{
    host_name=Test-Router
    current_state={state}
    has_been_checked={checked}
    state_type={state_type}
    current_attempt=2
    max_attempts=4
    last_check=1700000000
    next_check=1700000060
    plugin_output=Test output
    check_latency=0.025
    check_execution_time=0.012
}}
"""


def service(state=0, checked=1, state_type=1):
    return f"""
servicestatus {{
    host_name=Test-Router
    service_description=ICMP Ping
    current_state={state}
    has_been_checked={checked}
    state_type={state_type}
    current_attempt=1
    max_attempts=3
    plugin_output=PING TEST
}}
"""


class StatusCollectorTests(unittest.TestCase):

    def test_host_up(self):
        hosts, _ = parse_status(host())
        self.assertEqual(hosts[0]["status"], "UP")

    def test_host_down(self):
        hosts, _ = parse_status(host(1))
        self.assertEqual(hosts[0]["status"], "DOWN")

    def test_host_unreachable(self):
        hosts, _ = parse_status(host(2))
        self.assertEqual(hosts[0]["status"], "UNREACHABLE")

    def test_pending_host(self):
        hosts, _ = parse_status(host(0, 0))
        self.assertEqual(hosts[0]["status"], "PENDING")
        self.assertIsNone(hosts[0]["stateType"])

    def test_service_states(self):
        expected = ["OK", "WARNING", "CRITICAL", "UNKNOWN"]

        for state, name in enumerate(expected):
            with self.subTest(state=state):
                _, services = parse_status(host() + service(state))
                self.assertEqual(services[0]["status"], name)

    def test_pending_service(self):
        _, services = parse_status(host() + service(0, 0))
        self.assertEqual(services[0]["status"], "PENDING")

    def test_soft_state(self):
        _, services = parse_status(host() + service(2, 1, 0))
        self.assertEqual(services[0]["stateType"], "SOFT")

    def test_hard_state(self):
        _, services = parse_status(host() + service(2, 1, 1))
        self.assertEqual(services[0]["stateType"], "HARD")

    def test_attempts(self):
        hosts, _ = parse_status(host())
        self.assertEqual(hosts[0]["currentAttempt"], 2)
        self.assertEqual(hosts[0]["maxAttempts"], 4)

    def test_timestamps(self):
        self.assertIsNone(timestamp(0))
        self.assertEqual(
            timestamp(1700000000),
            "2023-11-14T22:13:20+00:00"
        )

    def test_performance_fields(self):
        hosts, _ = parse_status(host())
        self.assertEqual(hosts[0]["latency"], 0.025)
        self.assertEqual(hosts[0]["executionTime"], 0.012)

    def test_plugin_output(self):
        hosts, _ = parse_status(host())
        self.assertEqual(hosts[0]["pluginOutput"], "Test output")

    def test_empty_status_file(self):
        with self.assertRaises(ValueError):
            parse_status("")

    def test_real_status_collection(self):
        from pathlib import Path

        if not Path("/usr/local/nagios/var/status.dat").is_file():
            self.skipTest("Requires a running local Nagios installation")

        data = collect()

        self.assertEqual(data["schemaVersion"], 1)
        self.assertEqual(data["collectorId"], "nocserver")
        self.assertGreater(len(data["hosts"]), 0)
        self.assertGreater(len(data["services"]), 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
