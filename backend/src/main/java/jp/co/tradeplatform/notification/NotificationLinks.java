package jp.co.tradeplatform.notification;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * In-app page a notification opens, derived from its event key. Returns null when there is nothing
 * the recipient can open (failures, permanently deleted records, pages the recipient may not see).
 */
public final class NotificationLinks {
  private NotificationLinks() {}

  private static final Pattern DEADLINE = Pattern.compile("^deadline:[a-z]+:(\\d+):.*$");
  private static final Pattern DEADLINE_DATE =
      Pattern.compile("^deadline-(?:report|expiry):[a-z]+:(\\d+):.*$");
  private static final Pattern IMPORT =
      Pattern.compile("^(deadline|invoice|packing)-import:(\\d+)$");
  private static final Pattern UPLOAD = Pattern.compile("^(deadline|invoice|packing)-upload:.*$");
  private static final Pattern MANUAL =
      Pattern.compile("^manual:(deadline|invoice-source):(\\d+)$");
  private static final Pattern REGISTRATION = Pattern.compile("^registration:(\\d+):\\d+$");
  private static final Pattern RECORD =
      Pattern.compile("^record:(source|invoice-source|registration|deadline):(\\d+):(\\d+|purge)$");

  public static String link(String key, String type, boolean admin) {
    if (key == null) return null;
    Matcher m;
    if ((m = DEADLINE.matcher(key)).matches()) return "/monitor/" + m.group(1);
    if ((m = DEADLINE_DATE.matcher(key)).matches()) return "/monitor/" + m.group(1);
    if ((m = IMPORT.matcher(key)).matches()) {
      String batch = m.group(2);
      return switch (m.group(1)) {
        case "deadline" -> "/monitor?batch=" + batch;
        case "invoice" -> "/exports?type=invoice&source=invoice&batch=" + batch;
        default -> "/exports?type=packing&source=packing&batch=" + batch;
      };
    }
    if ((m = UPLOAD.matcher(key)).matches())
      return "/import?type=" + (m.group(1).equals("deadline") ? "monitor" : m.group(1));
    if ((m = MANUAL.matcher(key)).matches()) return detail(m.group(1), m.group(2));
    if ((m = REGISTRATION.matcher(key)).matches()) return detail("registration", m.group(1));
    if ((m = RECORD.matcher(key)).matches()) {
      if (m.group(3).equals("purge")) return null;
      if ("DATA_DELETE".equals(type))
        return admin
            ? "/exports/deleted?scope=" + (m.group(1).equals("deadline") ? "monitor" : "exports")
            : null;
      return detail(m.group(1), m.group(2));
    }
    if (key.startsWith("user-management:")) return admin ? "/admin/users" : null;
    return null;
  }

  private static String detail(String kind, String id) {
    return kind.equals("deadline") ? "/monitor/" + id : "/exports/results/" + kind + "/" + id;
  }
}
