package jp.co.tradeplatform.importdata;

import static org.junit.jupiter.api.Assertions.*;

import java.io.*;
import java.math.BigDecimal;
import java.util.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.*;
import org.junit.jupiter.api.*;
import org.springframework.web.server.ResponseStatusException;

class InvoiceWorkbookParserTest {
  XSSFWorkbook book;
  XSSFSheet sheet;

  @BeforeEach
  void setup() {
    book = new XSSFWorkbook();
    sheet = book.createSheet("インボイス集計_元データ");
    headers(2, 0);
    row(3, 0, "CONTRACT-1");
  }

  @AfterEach
  void close() throws Exception {
    book.close();
  }

  XSSFCell cell(int r, int c) {
    var row = sheet.getRow(r);
    if (row == null) row = sheet.createRow(r);
    var cell = row.getCell(c);
    return cell == null ? row.createCell(c) : cell;
  }

  void text(int r, int c, String s) {
    cell(r, c).setCellValue(s);
  }

  void number(int r, int c, String s) {
    cell(r, c).getCTCell().setV(s);
  }

  void headers(int r, int offset) {
    String[] labels = {
      "CONTRACT\nNO",
      "NO",
      "GOODS",
      "Model number",
      "MAKER",
      "",
      "Manufacturing\ndate",
      "QQT（SET）",
      "UNIT PRICE (JPY)",
      "TOTAL (JPY)",
      "Contract total",
      "Contract"
    };
    for (int i = 0; i < labels.length; i++)
      if (!labels[i].isEmpty()) text(r, 1 + offset + i, labels[i]);
  }

  void row(int r, int o, String contract) {
    text(r, 1 + o, contract);
    text(r, 2 + o, "1");
    text(r, 3 + o, "Machine");
    text(r, 4 + o, "MODEL");
    text(r, 5 + o, "Maker");
    text(r, 7 + o, "2000-10");
    number(r, 8 + o, "1");
    number(r, 9 + o, "4500000.001234567890");
    number(r, 10 + o, "4500000.001234567890");
    number(r, 11 + o, "4500000.001234567890");
    text(r, 12 + o, "Signing company");
  }

  InvoiceWorkbookParser.Parsed parse() throws Exception {
    var out = new ByteArrayOutputStream();
    book.write(out);
    return new InvoiceWorkbookParser().parse(out.toByteArray());
  }

  @Test
  void decimalAndDateTextAreExact() throws Exception {
    var p = parse();
    var r = p.rows().getFirst();
    assertEquals(new BigDecimal("4500000.001234567890"), r.unitPrice());
    assertEquals("2000-10", r.manufacturingDate());
    assertEquals("SET", r.quantityUnit());
    assertEquals(0, p.errorRows());
    assertEquals(1, p.contractCount());
  }

  @Test
  void mergeInheritanceStopsAtItsBoundary() throws Exception {
    row(4, 0, "");
    row(5, 0, "");
    for (int c : List.of(1, 11, 12)) {
      cell(4, c).setBlank();
      sheet.addMergedRegion(new CellRangeAddress(3, 4, c, c));
    }
    var p = parse();
    assertEquals("CONTRACT-1", p.rows().get(1).contractNo());
    assertEquals("Signing company", p.rows().get(1).contractParty());
    assertEquals(new BigDecimal("4500000.001234567890"), p.rows().get(1).contractTotal());
    assertTrue(p.rows().get(2).contractNo().isEmpty());
    assertEquals(1, p.errorRows());
  }

  @Test
  void missingFormulaCacheIsNullAndHasAnAddressedWarning() throws Exception {
    cell(3, 10).setCellFormula("I4*J4");
    cell(3, 10).getCTCell().unsetV();
    var p = parse();
    assertNull(p.rows().getFirst().total());
    assertEquals(1, p.missingCacheCount());
    assertTrue(
        p.rows().getFirst().warnings().stream()
            .anyMatch(w -> w.contains("K4") && w.contains("保存結果")));
  }

  @Test
  void externalFormulaOnlyUsesItsSavedResult() throws Exception {
    cell(3, 10).setCellFormula("1+1");
    cell(3, 10).getCTCell().getF().setStringValue("[1]INVOICE!J4");
    cell(3, 10).getCTCell().setV("12.34567890123456789");
    var r = parse().rows().getFirst();
    assertEquals(new BigDecimal("12.34567890123456789"), r.total());
    assertTrue(r.warnings().stream().anyMatch(w -> w.contains("外部参照")));
    assertEquals("[1]INVOICE!J4", r.rawCells().get("K").formula());
  }

  @Test
  void movedColumnsAndHeaderRowsUseTheActualLabels() throws Exception {
    book.close();
    book = new XSSFWorkbook();
    sheet = book.createSheet("任意のシート名");
    headers(7, 3);
    row(8, 3, "MOVED-1");
    var p = parse();
    assertEquals(8, p.headerRow());
    assertEquals(9, p.rows().getFirst().sourceRow());
    assertEquals("MOVED-1", p.rows().getFirst().contractNo());
    assertTrue(p.headers().get("manufacturingDate").startsWith("K："));
  }

  @Test
  void noHeaderColumnIsRetainedWithoutGuessing() throws Exception {
    text(3, 6, "unmapped original value");
    var r = parse().rows().getFirst();
    assertEquals("2000-10", r.manufacturingDate());
    assertEquals("unmapped original value", r.rawCells().get("G").value());
    assertTrue(r.warnings().stream().anyMatch(w -> w.contains("G4")));
  }

  @Test
  void aSharedQuantityIsNotDuplicated() throws Exception {
    row(4, 0, "CONTRACT-2");
    cell(4, 8).setBlank();
    sheet.addMergedRegion(new CellRangeAddress(3, 4, 8, 8));
    assertNull(parse().rows().get(1).quantity());
  }

  @Test
  void wrongCurrencyAndDuplicateColumnsAreStructuralErrors() {
    text(2, 9, "UNIT PRICE (USD)");
    assertThrows(ResponseStatusException.class, () -> parse());
    text(2, 9, "UNIT PRICE (JPY)");
    text(2, 6, "MAKER");
    assertThrows(ResponseStatusException.class, () -> parse());
  }

  @Test
  void missingContractIsAKeyErrorButNoRowsAreSilentlyDropped() throws Exception {
    cell(3, 1).setBlank();
    var p = parse();
    assertEquals(1, p.rows().size());
    assertEquals(1, p.errorRows());
    assertFalse(p.rows().getFirst().errors().isEmpty());
  }
}
