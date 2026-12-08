import java.util.List;
import java.util.Locale;

public class PromptBuilder {

    public String buildRCAPrompt(Alert alert, List<String> dataLines) {
        StringBuilder sb = new StringBuilder();

        String rules = RuleLibrary.rules(alert.type);
        if (!rules.isEmpty()) {
            sb.append("DOMAIN RULES:\n").append(rules).append("\n\n");
        }

        List<String> commands = RuleLibrary.commands(alert.type, alert.target);
        if (!commands.isEmpty()) {
            sb.append("ALLOWED COMMANDS:\n");
            for (String c : commands) sb.append("- ").append(c).append("\n");
            sb.append("\n");
        }

        sb.append("DATA:\nDevice ").append(alert.deviceName).append(".\n");
        for (String line : dataLines) sb.append(line).append("\n");
        return sb.toString();
    }

    public String buildPredictionPrompt(String metricId, double latest, double slopePerHour,
                                        double threshold, Double hoursToThreshold, int horizonHours) {
        StringBuilder sb = new StringBuilder();
        sb.append("FACTS (computed by the monitoring system, do not recalculate):\n");
        sb.append("Metric: ").append(metricId).append("\n");
        sb.append(String.format(Locale.ROOT, "Latest value: %.1f\n", latest));
        sb.append(String.format(Locale.ROOT, "Rate of change: %+.1f per hour\n", slopePerHour));
        sb.append(String.format(Locale.ROOT, "Threshold: %.0f\n", threshold));
        if (hoursToThreshold == null) {
            sb.append("Estimated hours until threshold: none, the value is not rising\n");
        } else {
            sb.append(String.format(Locale.ROOT, "Estimated hours until threshold: %.1f\n", hoursToThreshold));
            sb.append("Forecast horizon: ").append(horizonHours).append(" hours\n");
            sb.append("Breach expected within horizon: ").append(hoursToThreshold <= horizonHours ? "yes" : "no").append("\n");
        }
        sb.append("\nTask: explain these facts to an operator in at most 2 sentences. Use only these numbers.\n");
        return sb.toString();
    }

    public String buildChatPrompt(Alert alert, List<String> dataLines, String analysisText,
                                  List<String[]> history, String question) {
        StringBuilder sb = new StringBuilder();
        String rules = RuleLibrary.rules(alert.type);
        if (!rules.isEmpty()) sb.append("DOMAIN RULES:\n").append(rules).append("\n\n");

        sb.append("ALERT CONTEXT:\nDevice ").append(alert.deviceName).append(".\n");
        for (String line : dataLines) sb.append(line).append("\n");

        List<String> commands = RuleLibrary.commands(alert.type, alert.target);
        sb.append("\nALLOWED COMMANDS (the only commands you may mention):\n");
        if (commands.isEmpty()) {
            sb.append("none\n");
        } else {
            for (String c : commands) sb.append("- ").append(c).append("\n");
        }

        if (analysisText != null && !analysisText.isEmpty()) {
            sb.append("\nEARLIER ANALYSIS (computed by the system):\n").append(analysisText).append("\n");
        }
        if (!history.isEmpty()) {
            sb.append("\nCONVERSATION SO FAR:\n");
            for (String[] turn : history) {
                sb.append(turn[0].equals("user") ? "User: " : "Assistant: ").append(turn[1]).append("\n");
            }
        }
        sb.append("\nUSER QUESTION:\n").append(question).append("\n");
        return sb.toString();
    }
}