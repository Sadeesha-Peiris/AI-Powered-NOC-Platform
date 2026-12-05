import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class ResponseValidator {

    public static class Result {
        public final boolean valid;
        public final String json;
        public final List<String> issues;

        Result(boolean valid, String json, List<String> issues) {
            this.valid = valid;
            this.json = json;
            this.issues = issues;
        }
    }

    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9][A-Za-z0-9/_.:%-]*");
    private static final List<String> LEVELS = List.of("low", "medium", "high");

    private final boolean strictMode; // true: unsupported evidence -> result invalid
    private final ObjectMapper mapper = new ObjectMapper();

    public ResponseValidator(boolean strictMode) {
        this.strictMode = strictMode;
    }

    private static String clean(String s) {
        if (s == null) return "";
        s = s.replace("\uFEFF", "").trim();
        if (s.startsWith("```")) {
            s = s.replaceFirst("^```[a-zA-Z]*\\s*", "").replaceFirst("\\s*```$", "");
        }
        return s.trim();
    }

    public Result validateRCA(String rawJson, String prompt) {
        rawJson = clean(rawJson);
        List<String> issues = new ArrayList<>();

        JsonNode parsed;
        try {
            parsed = mapper.readTree(rawJson);
        } catch (Exception e) {
            return new Result(false, null, List.of("Output is not valid JSON"));
        }
        if (parsed == null || !parsed.isObject()) {
            return new Result(false, null, List.of("Output is not a JSON object"));
        }
        ObjectNode root = (ObjectNode) parsed;

        String problem = checkStructure(root);
        if (problem != null) return new Result(false, null, List.of(problem));

        String data = dataSection(prompt);
        String dataLower = data.toLowerCase();
        List<String> allowed = allowedCommands(prompt);

        // 1. Evidence tracing
        ArrayNode causes = (ArrayNode) root.get("likely_causes");
        boolean unsupported = false;
        for (JsonNode c : causes) {
            ObjectNode cause = (ObjectNode) c;
            String evidence = cause.get("evidence").asText();
            if (evidence.trim().equalsIgnoreCase("none")) {
                if (!cause.get("hypothesis").asBoolean()) {
                    cause.put("hypothesis", true);
                    issues.add("Cause without evidence set to hypothesis: " + cause.get("cause").asText());
                }
                continue;
            }
            List<String> missing = untraceable(evidence, dataLower);
            if (!missing.isEmpty()) {
                unsupported = true;
                cause.put("hypothesis", true);
                issues.add("Evidence not found in data (" + String.join(", ", missing)
                        + ") for cause: " + cause.get("cause").asText());
            }
        }

        // 2. Actions: tests_cause range and command allowlist
        ArrayNode actions = (ArrayNode) root.get("recommended_actions");
        for (int i = actions.size() - 1; i >= 0; i--) {
            ObjectNode a = (ObjectNode) actions.get(i);
            int t = a.get("tests_cause").asInt();
            if (t < 1 || t > causes.size()) {
                issues.add("Removed action with invalid tests_cause: " + a.get("action").asText());
                actions.remove(i);
                continue;
            }
            JsonNode cmdNode = a.get("command");
            if (!cmdNode.isNull() && !cmdNode.asText().isBlank()) {
                String cmd = cmdNode.asText();
                if (!isAllowed(cmd, allowed)) {
                    a.putNull("command");
                    issues.add("Command not on the allowlist, removed: " + cmd);
                }
            }
        }

        // 3. Words the data never used
        String claims = (root.get("summary").asText() + " " + root.get("observations")).toLowerCase();
        String normalPattern = "(?s).*\\b(abnormal|normal)\\b.*";
        if (claims.matches(normalPattern) && !dataLower.matches(normalPattern)) {
            issues.add("Output says normal/abnormal but the data does not");
        }

        // 4. Confidence computed from the evidence, not the model's own opinion
        int points = countDataPoints(data);
        String modelConfidence = root.get("confidence").asText();
        String confidence = modelConfidence;
        if (points < 5) {
            confidence = "low";
        } else if (unsupported && LEVELS.indexOf(modelConfidence) > 1) {
            confidence = "medium";
        }
        if (!confidence.equals(modelConfidence)) {
            root.put("confidence", confidence);
            issues.add("Confidence changed from " + modelConfidence + " to " + confidence
                    + " (" + points + " data points)");
        }

        // 5. Empty missing_data with less than high confidence
        ArrayNode missingData = (ArrayNode) root.get("missing_data");
        if (missingData.size() == 0 && !confidence.equals("high")) {
            missingData.add("More data needed to raise confidence");
            issues.add("missing_data was empty but confidence is not high");
        }

        boolean valid = !(strictMode && unsupported);
        return new Result(valid, root.toPrettyString(), issues);
    }

    private String checkStructure(ObjectNode r) {
        if (!r.path("observations").isArray()) return "Missing or invalid 'observations'";
        JsonNode causes = r.path("likely_causes");
        if (!causes.isArray() || causes.size() == 0 || causes.size() > 3)
            return "'likely_causes' must be an array of 1 to 3 items";
        if (!r.path("summary").isTextual()) return "Missing or invalid 'summary'";
        JsonNode actions = r.path("recommended_actions");
        if (!actions.isArray() || actions.size() > 3)
            return "'recommended_actions' must be an array of at most 3 items";
        if (!LEVELS.contains(r.path("confidence").asText()))
            return "'confidence' must be low, medium or high";
        if (!r.path("missing_data").isArray()) return "Missing or invalid 'missing_data'";
        for (JsonNode c : causes) {
            if (!c.path("cause").isTextual() || !c.path("evidence").isTextual()
                    || !c.path("hypothesis").isBoolean())
                return "A cause is missing 'cause', 'evidence' or 'hypothesis'";
        }
        for (JsonNode a : actions) {
            JsonNode cmd = a.get("command");
            if (!a.path("action").isTextual() || cmd == null
                    || !(cmd.isNull() || cmd.isTextual()) || !a.path("tests_cause").isNumber())
                return "An action is missing 'action', 'command' or 'tests_cause'";
        }
        return null;
    }

    // Identifiers/numbers in the evidence text that do not appear anywhere in the data. //
    private List<String> untraceable(String evidence, String dataLower) {
        List<String> missing = new ArrayList<>();
        Matcher m = TOKEN.matcher(evidence);
        while (m.find()) {
            String t = m.group().replaceAll("[.:,]+$", "");
            boolean identifier = t.length() >= 3 && t.matches(".*[0-9/_-].*");
            if (identifier && !dataLower.contains(t.toLowerCase())) missing.add(t);
        }
        return missing;
    }

    private static String dataSection(String prompt) {
        int i = prompt.lastIndexOf("DATA:");
        return i < 0 ? prompt : prompt.substring(i + 5);
    }

    private static int countDataPoints(String data) {
        int n = 0;
        for (String line : data.split("\\R")) {
            String t = line.trim();
            if (!t.isEmpty() && !t.startsWith("Device")) n++;
        }
        return n;
    }

    private static List<String> allowedCommands(String prompt) {
        List<String> list = new ArrayList<>();
        String header = "ALLOWED COMMANDS:";
        int s = prompt.indexOf(header);
        if (s < 0) return list;
        int e = prompt.indexOf("DATA:", s);
        String block = prompt.substring(s + header.length(), e < 0 ? prompt.length() : e);
        for (String line : block.split("\\R")) {
            String t = line.trim();
            if (t.startsWith("- ")) {
                list.add(t.substring(2).replaceAll("\\s*\\([^)]*\\)\\s*$", "").trim());
            }
        }
        return list;
    }

    private static boolean isAllowed(String cmd, List<String> allowed) {
        String norm = cmd.trim().replaceAll("\\s+", " ");
        for (String a : allowed) {
            if (a.replaceAll("\\s+", " ").equalsIgnoreCase(norm)) return true;
        }
        return false;
    }
}
