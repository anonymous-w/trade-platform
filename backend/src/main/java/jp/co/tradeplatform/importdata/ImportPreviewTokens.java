package jp.co.tradeplatform.importdata;

import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Clock;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * A short-lived proof of server-side preview, bound to user/type/content. No business-table writes.
 */
@Component
public final class ImportPreviewTokens {
  private final byte[] secret;
  private final Clock clock;

  public ImportPreviewTokens() {
    this.secret = new byte[32];
    new SecureRandom().nextBytes(secret);
    this.clock = Clock.systemUTC();
  }

  ImportPreviewTokens(byte[] secret, Clock clock) {
    this.secret = secret.clone();
    this.clock = clock;
  }

  public String issue(String type, String user, String fingerprint) {
    long expiry = clock.instant().getEpochSecond() + 1800;
    return expiry + "." + sign(type, user, fingerprint, expiry);
  }

  public void verify(String token, String type, String user, String fingerprint) {
    try {
      String[] parts = token.split("\\.", -1);
      if (parts.length != 2) throw new IllegalArgumentException();
      long expiry = Long.parseLong(parts[0]), now = clock.instant().getEpochSecond();
      if (expiry < now
          || expiry > now + 1860
          || !MessageDigest.isEqual(
              HexFormat.of().parseHex(parts[1]),
              HexFormat.of().parseHex(sign(type, user, fingerprint, expiry))))
        throw new IllegalArgumentException();
    } catch (RuntimeException e) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "プレビューの確認情報がないか期限切れです。選択済みファイルを再度プレビューしてください");
    }
  }

  private String sign(String type, String user, String fingerprint, long expiry) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(secret, "HmacSHA256"));
      return HexFormat.of()
          .formatHex(
              mac.doFinal(
                  (type + "\n" + user + "\n" + fingerprint + "\n" + expiry)
                      .getBytes(StandardCharsets.UTF_8)));
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }
}
