import java.nio.file.Files;
import java.nio.file.Path;

public class ValidatorTest {
    public static void main(String[] args) throws Exception {
        ResponseValidator v = new ResponseValidator(false);

        System.out.println("--- malformed JSON ---");
        ResponseValidator.Result bad = v.validateRCA("{ not json", "DATA:\nx");
        System.out.println("valid=" + bad.valid + " issues=" + bad.issues);

        for (int i = 0; i + 1 < args.length; i += 2) {
            String json = Files.readString(Path.of(args[i]));
            String prompt = Files.readString(Path.of(args[i + 1]));
            ResponseValidator.Result r = v.validateRCA(json, prompt);
            System.out.println("\n--- " + args[i] + " ---");
            System.out.println("valid=" + r.valid);
            r.issues.forEach(s -> System.out.println("  ISSUE: " + s));
            System.out.println(r.json);
        }
    }
}