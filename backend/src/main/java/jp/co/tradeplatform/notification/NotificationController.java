package jp.co.tradeplatform.notification;

import java.security.Principal;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/notifications")
public class NotificationController {
  private final JdbcTemplate db;

  public NotificationController(JdbcTemplate db) {
    this.db = db;
  }

  @GetMapping
  public Map<String, Object> list(
      Principal user,
      @RequestParam(required = false) Long before,
      @RequestParam(defaultValue = "20") int size,
      Authentication auth) {
    if (size < 1 || size > 100 || (before != null && before < 1))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "ページ条件を確認してください");
    boolean admin =
        auth != null
            && auth.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN"));
    var args = new ArrayList<Object>();
    args.add(user.getName());
    if (before != null) args.add(before);
    args.add(size + 1);
    var rows =
        db.query(
            "SELECT notification_id,event_type,message,created_at,read_at,event_key FROM"
                + " t_notification WHERE recipient_id=?"
                + (before == null ? "" : " AND notification_id<?")
                + " ORDER BY notification_id DESC LIMIT ?",
            (rs, n) -> {
              Map<String, Object> row = new LinkedHashMap<>();
              row.put("id", rs.getLong(1));
              row.put("type", rs.getString(2));
              row.put("message", rs.getString(3));
              row.put("createdAt", rs.getTimestamp(4).toInstant().toString());
              row.put(
                  "readAt",
                  rs.getTimestamp(5) == null ? null : rs.getTimestamp(5).toInstant().toString());
              row.put("link", NotificationLinks.link(rs.getString(6), rs.getString(2), admin));
              return row;
            },
            args.toArray());
    boolean more = rows.size() > size;
    if (more) rows = rows.subList(0, size);
    var counts = unread(user);
    return Map.of(
        "rows",
        rows,
        "hasMore",
        more,
        "unreadCount",
        counts.get("unreadCount"),
        "readCount",
        counts.get("readCount"));
  }

  @GetMapping("/unread-count")
  public Map<String, Long> unread(Principal user) {
    return db.queryForObject(
        "SELECT count(*) FILTER(WHERE read_at IS NULL),count(*) FILTER(WHERE read_at IS NOT NULL)"
            + " FROM t_notification WHERE recipient_id=?",
        (rs, n) -> Map.of("unreadCount", rs.getLong(1), "readCount", rs.getLong(2)),
        user.getName());
  }

  @PostMapping("/{id}/read")
  public Map<String, Boolean> read(@PathVariable long id, Principal user) {
    int changed =
        db.update(
            "UPDATE t_notification SET read_at=COALESCE(read_at,CURRENT_TIMESTAMP) WHERE"
                + " notification_id=? AND recipient_id=?",
            id,
            user.getName());
    if (changed == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "通知が見つかりません");
    return Map.of("ok", true);
  }

  @PostMapping("/read-all")
  public Map<String, Boolean> readAll(Principal user) {
    db.update(
        "UPDATE t_notification SET read_at=CURRENT_TIMESTAMP WHERE recipient_id=? AND read_at IS"
            + " NULL",
        user.getName());
    return Map.of("ok", true);
  }

  @DeleteMapping("/{id}")
  public Map<String, Long> delete(@PathVariable long id, Principal user) {
    int changed =
        db.update(
            "DELETE FROM t_notification WHERE notification_id=? AND recipient_id=?",
            id,
            user.getName());
    if (changed == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "通知が見つかりません");
    return Map.of("deletedCount", (long) changed);
  }

  @DeleteMapping("/read")
  public Map<String, Long> deleteRead(Principal user) {
    int changed =
        db.update(
            "DELETE FROM t_notification WHERE recipient_id=? AND read_at IS NOT NULL",
            user.getName());
    return Map.of("deletedCount", (long) changed);
  }
}
