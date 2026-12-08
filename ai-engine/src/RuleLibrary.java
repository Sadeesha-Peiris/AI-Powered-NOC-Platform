import java.util.ArrayList;
import java.util.List;

public class RuleLibrary {

    public static String rules(String type) {
        if (type.equals("interface")) {
            return String.join("\n",
                    "1. Rising input errors or CRC errors with packet loss point to the physical/link layer first (cable, SFP, duplex mismatch, loop).",
                    "2. A duplex or speed difference between the two ends of a link directly explains CRC errors and drops.",
                    "3. High CPU alongside interface errors is usually a symptom.");
        }
        if (type.equals("disk")) {
            return String.join("\n",
                    "1. Page cache (buff/cache) is reclaimable memory. Do not treat high memory use as a fault when most of it is cache.",
                    "2. A log directory growing steadily after a log-level or config change points to that change. A missing or stale log rotation job makes it worse.",
                    "3. Estimate time until the disk is full from the growth rate and capacity. If capacity is unknown, list it in missing_data.",
                    "4. Do not recommend deleting files blindly or restarting the application as a first step.");
        }
        if (type.equals("service")) {
            return String.join("\n",
                    "1. A process killed by the OOM killer is the victim, not the cause. The cause is whatever consumed the memory. Name the largest consumer.",
                    "2. Host ping and SSH OK only mean the host is reachable, not that the service is healthy.",
                    "3. Connection refused with no firewall or config changes points to the service not running, not to the network.",
                    "4. Never recommend rebooting the host. Restart only the killed service, after the memory consumer is dealt with.");
        }
        if (type.equals("host")) {
            return String.join("\n",
                    "1. Ping and SNMP both failing means the device is unreachable from the monitoring server. It does not prove the device itself failed.",
                    "2. If the uplink, parent device or other devices behind the same path are also down, the cause is probably upstream, not the device.",
                    "3. Check the path and upstream status before suspecting hardware or power at the device.",
                    "4. Never recommend a remote reboot or power cycle as a first step.");
        }
        return "";
    }

    public static List<String> commands(String type, String target) {
        List<String> list = new ArrayList<>();
        if (type.equals("interface")) {
            list.add("show interfaces " + target);
            list.add("show interfaces " + target + " transceiver detail");
            list.add("show logging | include " + target);
            list.add("show spanning-tree interface " + target);
        } else if (type.equals("disk")) {
            list.add("df -h /var");
            list.add("ls -lh /var/log/app");
            list.add("systemctl status logrotate.timer");
            list.add("journalctl -u logrotate --since \"10 days ago\"");
        } else if (type.equals("service")) {
            list.add("systemctl restart " + target + " (disruptive: only after the memory consumer is stopped)");
            list.add("systemctl status " + target);
            list.add("journalctl -k | grep -i \"out of memory\"");
            list.add("ps aux --sort=-%mem | head");
            list.add("free -h");
        } else if (type.equals("host")) {
            list.add("ping -c 4 " + target);
            list.add("traceroute " + target);
            list.add("nmap -sn " + target);
        }
        return list;
    }
}