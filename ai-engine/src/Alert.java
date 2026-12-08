import java.util.ArrayList;
import java.util.List;

public class Alert {
    public final String alertId;
    public final String deviceName;
    public final String type;
    public final String target;
    public final String originalText;
    public final List<String> facts;   // lines taken from the alert card itself

    public Alert(String alertId, String deviceName, String type, String target,
                 String originalText, List<String> facts) {
        this.alertId = alertId;
        this.deviceName = deviceName;
        this.type = type;
        this.target = target;
        this.originalText = originalText;
        this.facts = facts;
    }

    public Alert(String deviceName, String type, String target, String originalText) {
        this(null, deviceName, type, target, originalText, new ArrayList<>());
    }

    public Alert(String deviceName, String type, String target) {
        this(deviceName, type, target, type.toUpperCase() + " alert on " + deviceName + " (" + target + ")");
    }
}