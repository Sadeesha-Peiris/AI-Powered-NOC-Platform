import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

public class PromptBuilderTest {
    public static void main(String[] args) throws Exception {
        PromptBuilder pb = new PromptBuilder();
        Files.createDirectories(Path.of("testcases"));

        save("interface", pb.buildRCAPrompt(
                new Alert("Router-01", "interface", "Gi0/1"),
                List.of("Packet loss 40% for 10 min.",
                        "CPU 95% (IP Input process 70%).",
                        "Gi0/1: input errors 1240 in 10 min (CRC 1180), negotiated half duplex, speed 1000.",
                        "Neighbor Switch-02 Gi0/24: full duplex.",
                        "Link flaps in last 24h: 0.",
                        "SFP optical levels: normal.",
                        "Config changes in last 7 days: none.")));

        save("disk", pb.buildRCAPrompt(
                new Alert("App-01 (application server)", "disk", "/var"),
                List.of("Disk /var: 94% used, was 71% six hours ago.",
                        "Disk /var/log/app: 38 GB, growing about 4 GB per hour.",
                        "Disk /data: 41% used, stable.",
                        "Memory 88% used (page cache 61%, application processes 27%).",
                        "CPU 14%.",
                        "Application health check: responding normally, response time 120 ms.",
                        "Config change yesterday 16:40: application log level changed from INFO to DEBUG.",
                        "Log rotation job: last successful run 9 days ago.")));

        save("service", pb.buildRCAPrompt(
                new Alert("Web-02 (application server)", "service", "payment-api"),
                List.of("Service payment-api: CRITICAL, connection refused on port 8443, down for 4 min.",
                        "Host ping: OK. SSH: OK.",
                        "Memory 97% used, swap 100% used.",
                        "Kernel log 5 min ago: Out of memory, killed process payment-api.",
                        "Process report-batch: started 10 min ago, using 11 GB of memory.",
                        "Disk usage: 52%.",
                        "CPU 38%.",
                        "Firewall rule changes in last 7 days: none.",
                        "Config changes in last 7 days: none.")));

        // Unknown alert type: no rules, no commands
        System.out.println("--- unknown type ---");
        System.out.println(pb.buildRCAPrompt(new Alert("Printer-01", "unknown", "x"), List.of("Offline for 5 min.")));
    }

    private static void save(String name, String prompt) throws Exception {
        Path p = Path.of("testcases", "prompt-" + name + "-built.txt");
        Files.writeString(p, prompt);
        System.out.println("--- " + name + " ---");
        System.out.println(prompt);
    }
}