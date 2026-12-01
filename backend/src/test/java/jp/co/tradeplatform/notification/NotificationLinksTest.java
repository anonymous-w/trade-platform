package jp.co.tradeplatform.notification;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class NotificationLinksTest {
  private static String link(String key, String type) {
    return NotificationLinks.link(key, type, false);
  }

  @Test
  void businessNotificationsOpenTheirRecordOrBatch() {
    assertEquals("/monitor/4", link("deadline:overdue:4:1:2025-12-31", "DEADLINE"));
    assertEquals("/monitor/5", link("deadline-report:final:5:2026-12-08", "DEADLINE"));
    assertEquals("/monitor/6", link("deadline-expiry:first:6:2026-12-30", "DEADLINE"));
    assertEquals("/monitor?batch=7", link("deadline-import:7", "DATA_IMPORT"));
    assertEquals(
        "/exports?type=invoice&source=invoice&batch=3", link("invoice-import:3", "DATA_IMPORT"));
    assertEquals(
        "/exports?type=packing&source=packing&batch=9", link("packing-import:9", "DATA_IMPORT"));
    assertEquals("/import?type=monitor", link("deadline-upload:abc", "FILE_UPLOAD"));
    assertEquals(
        "/exports/results/invoice-source/12", link("manual:invoice-source:12", "DATA_UPDATE"));
    assertEquals("/monitor/5", link("manual:deadline:5", "DATA_UPDATE"));
    assertEquals("/exports/results/registration/8", link("registration:8:2", "DATA_UPDATE"));
    assertEquals("/exports/results/source/31", link("record:source:31:4", "DATA_UPDATE"));
    assertEquals("/monitor/2", link("record:deadline:2:3", "DATA_UPDATE"));
  }

  @Test
  void deletedRecordsOpenTheRecycleBinOnlyForAdministrators() {
    assertNull(link("record:registration:9:2", "DATA_DELETE"));
    assertEquals(
        "/exports/deleted?scope=exports",
        NotificationLinks.link("record:registration:9:2", "DATA_DELETE", true));
    assertEquals(
        "/exports/deleted?scope=monitor",
        NotificationLinks.link("record:deadline:2:3", "DATA_DELETE", true));
    assertNull(NotificationLinks.link("record:registration:9:purge", "DATA_DELETE", true));
  }

  @Test
  void failuresAndUnknownKeysHaveNoLink() {
    assertNull(link("failure:0b1c", "OPERATION_FAILED"));
    assertNull(link("user-management:x", "DATA_UPDATE"));
    assertEquals("/admin/users", NotificationLinks.link("user-management:x", "DATA_UPDATE", true));
    assertNull(link("record:source:abc:1", "DATA_UPDATE"));
    assertNull(link(null, "DATA_UPDATE"));
  }
}
