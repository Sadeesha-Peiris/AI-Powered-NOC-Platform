import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

public class OllamaClient {

    private final String baseUrl;
    private final String model;
    private final int timeoutSeconds;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final ObjectMapper mapper = new ObjectMapper();

    public OllamaClient(String baseUrl, String model, int timeoutSeconds) {
        this.baseUrl = baseUrl;
        this.model = model;
        this.timeoutSeconds = timeoutSeconds;
    }

    public boolean checkHealth() {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(baseUrl + "/api/version"))
                    .timeout(Duration.ofSeconds(3)).GET().build();
            return http.send(req, HttpResponse.BodyHandlers.ofString()).statusCode() == 200;
        } catch (IOException e) {
            return false;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    public String generate(String prompt) throws IOException, InterruptedException {
        return generate(prompt, null);
    }
    public String generate(String prompt, String system) throws IOException, InterruptedException {
        ObjectNode body = mapper.createObjectNode();
        body.put("model", model);
        body.put("prompt", prompt);
        if (system != null) body.put("system", system);
        body.put("stream", false);
        body.put("format", "json");
        body.put("keep_alive", "30m");
        ObjectNode options = body.putObject("options");
        options.put("temperature", 0.2);
        options.put("num_ctx", 4096);
        options.put("num_predict", 700);

        HttpRequest req = HttpRequest.newBuilder(URI.create(baseUrl + "/api/generate"))
                .timeout(Duration.ofSeconds(timeoutSeconds))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)))
                .build();

        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() != 200) {
            throw new IOException("Ollama returned " + res.statusCode() + ": " + res.body());
        }
        JsonNode root = mapper.readTree(res.body());
        return root.path("response").asText();
    }
}