package jp.co.tradeplatform.admin;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class UserManagementValidationTest {
  @Test
  void passwordsRespectBcryptByteLimitWithoutTrimming() {
    assertDoesNotThrow(() -> UserManagementController.validatePassword(" space1!password  "));
    assertDoesNotThrow(() -> UserManagementController.validatePassword("a1!" + "b".repeat(69)));
    assertThrows(
        Exception.class, () -> UserManagementController.validatePassword("a1!" + "b".repeat(70)));
    assertThrows(
        Exception.class, () -> UserManagementController.validatePassword("a1!" + "日".repeat(24)));
    assertThrows(Exception.class, () -> UserManagementController.validatePassword("short"));
    assertThrows(
        Exception.class, () -> UserManagementController.validatePassword("password1!\nwithline"));
  }

  @Test
  void requiresEightCodePointsAndLetterDigitSymbolWithoutRequiringBothCases() {
    for (String value : new String[] {"abc123!@", "ABC123!@", "Ab1! 日本語", "abc12_34"})
      assertDoesNotThrow(() -> UserManagementController.validatePassword(value));
    for (String value :
        new String[] {
          "Ab1!xyz", "abcdefgh!", "1234567!", "abcd1234", "Ab1!😀😀😀", "Abcd1234\u0085!"
        }) assertThrows(Exception.class, () -> UserManagementController.validatePassword(value));
  }

  @Test
  void idsAreStableSafeIdentifiers() {
    assertDoesNotThrow(() -> UserManagementController.validateId("user_01@example.jp"));
    for (String id : new String[] {"a", "../admin", "user/name", "user name", "ユーザー"})
      assertThrows(Exception.class, () -> UserManagementController.validateId(id));
  }
}
