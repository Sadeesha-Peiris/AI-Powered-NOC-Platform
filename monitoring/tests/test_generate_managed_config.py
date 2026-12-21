import unittest

from monitoring.handlers.generate_managed_config import generate


class ManagedConfigTests(unittest.TestCase):

    def setUp(self):

        timing = {
            "check_interval_seconds": 60,
            "retry_interval_seconds": 30,
            "max_check_attempts": 3
        }

        self.settings = {
            "schemaVersion": 1,
            "collectorId": "nocserver",
            "devices": [
                {
                    "name": "Test-Router",
                    "ip_address": "192.0.2.10",
                    "device_type": "ROUTER",
                    "config_source": "PORTAL",
                    **timing
                },
                {
                    "name": "Existing-Cisco",
                    "ip_address": "192.168.50.1",
                    "device_type": "ROUTER",
                    "config_source": "EXTERNAL",
                    **timing
                }
            ],
            "services": [
                {
                    "host_name": "Test-Router",
                    "service_name": "SSH",
                    "check_type": "SSH",
                    "port": 22,
                    "config_source": "PORTAL",
                    "host_config_source": "PORTAL",
                    **timing
                }
            ]
        }

    def render(self):
        return generate(self.settings, "nocserver")

    def test_generate_host(self):
        self.assertIn("define host", self.render())
        self.assertIn("Test-Router", self.render())

    def test_generate_service(self):
        self.assertIn("define service", self.render())
        self.assertIn("noc_managed_ssh!22", self.render())

    def test_protect_external_device(self):
        self.assertNotIn("Existing-Cisco", self.render())

    def test_interval_conversion(self):
        self.assertIn("1.00000000", self.render())
        self.assertIn("0.50000000", self.render())

    def test_collector_mismatch(self):
        with self.assertRaises(ValueError):
            generate(self.settings, "wrong-collector")

    def test_invalid_ip(self):
        self.settings["devices"][0]["ip_address"] = "invalid"
        with self.assertRaises(ValueError):
            self.render()

    def test_invalid_port(self):
        self.settings["services"][0]["port"] = 70000
        with self.assertRaises(ValueError):
            self.render()

    def test_invalid_name(self):
        self.settings["devices"][0]["name"] = "Invalid\nHost"
        with self.assertRaises(ValueError):
            self.render()

    def test_default_ssh_port(self):
        self.settings["services"][0]["port"] = None
        self.assertIn("noc_managed_ssh!22", self.render())

    def test_duplicate_device(self):
        self.settings["devices"].append(
            self.settings["devices"][0].copy()
        )
        with self.assertRaises(ValueError):
            self.render()

    def test_external_host_protection(self):
        service = self.settings["services"][0]
        service["host_name"] = "Existing-Cisco"
        service["host_config_source"] = "EXTERNAL"

        with self.assertRaises(ValueError):
            self.render()

    def test_remove_managed_device(self):
        self.settings["devices"].pop(0)
        self.settings["services"] = []

        result = self.render()

        self.assertNotIn("define host", result)
        self.assertNotIn("define service", result)


if __name__ == "__main__":
    unittest.main()