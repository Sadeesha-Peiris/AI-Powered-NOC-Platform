import java.nio.file.Files;
import java.nio.file.Path;

public class AiMain {
    public static void main(String[] args) throws Exception {
        if (args.length < 1) {
            System.out.println("Usage: AiMain <prompt-file>");
            return;
        }
        OllamaClient client = new OllamaClient("http://localhost:11434", "noc-analyst", 120);
        if (!client.checkHealth()) {
            System.out.println("Ollama is not reachable.");
            return;
        }
        String prompt = Files.readString(Path.of(args[0]));
        long start = System.currentTimeMillis();
        String result = client.generate(prompt);
        System.out.println(result);
        System.out.println("\nTook " + (System.currentTimeMillis() - start) / 1000.0 + " s");
    }
}