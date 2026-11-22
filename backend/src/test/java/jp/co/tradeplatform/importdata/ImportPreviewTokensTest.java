package jp.co.tradeplatform.importdata;

import static org.junit.jupiter.api.Assertions.*;

import java.time.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class ImportPreviewTokensTest {
  private final byte[] secret = new byte[32];
  private final Clock now = Clock.fixed(Instant.parse("2026-11-16T00:00:00Z"), ZoneOffset.UTC);

  @Test
  void previewProofIsBoundToTypeUserAndExactContent() {
    var tokens = new ImportPreviewTokens(secret, now);
    String proof = tokens.issue("invoice", "admin", "file:content");
    assertDoesNotThrow(() -> tokens.verify(proof, "invoice", "admin", "file:content"));
    assertThrows(
        ResponseStatusException.class,
        () -> tokens.verify(proof, "packing", "admin", "file:content"));
    assertThrows(
        ResponseStatusException.class,
        () -> tokens.verify(proof, "invoice", "viewer", "file:content"));
    assertThrows(
        ResponseStatusException.class,
        () -> tokens.verify(proof, "invoice", "admin", "changed:content"));
  }

  @Test
  void missingTamperedAndExpiredProofCannotSave() {
    var tokens = new ImportPreviewTokens(secret, now);
    assertThrows(ResponseStatusException.class, () -> tokens.verify("", "invoice", "admin", "f"));
    String proof = tokens.issue("invoice", "admin", "f");
    assertThrows(
        ResponseStatusException.class, () -> tokens.verify(proof + "00", "invoice", "admin", "f"));
    var future = new ImportPreviewTokens(secret, Clock.offset(now, Duration.ofMinutes(31)));
    assertThrows(
        ResponseStatusException.class, () -> future.verify(proof, "invoice", "admin", "f"));
  }
}
