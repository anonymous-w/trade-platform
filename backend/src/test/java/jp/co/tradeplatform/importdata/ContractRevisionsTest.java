package jp.co.tradeplatform.importdata;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class ContractRevisionsTest {
  @Test
  void contractNumbersWrittenDifferentlyAreSpotted() {
    String k = ContractRevisions.looseContract("SNK005");
    assertEquals(k, ContractRevisions.looseContract("snk-005"));
    assertEquals(k, ContractRevisions.looseContract("ＳＮＫ００５"));
    assertEquals(k, ContractRevisions.looseContract(" SNK 005\n"));
    assertEquals(k, ContractRevisions.looseContract("SNK－005"));
    assertNotEquals(k, ContractRevisions.looseContract("SNK006"));
    assertNotEquals(k, ContractRevisions.looseContract("SNK005(A)"));
  }
}
