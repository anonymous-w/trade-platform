package jp.co.tradeplatform.importdata;

import static jp.co.tradeplatform.importdata.WorkbookSourceSupport.*;

import java.io.*;
import java.math.BigDecimal;
import java.util.*;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.*;
import org.springframework.web.server.ResponseStatusException;

/** Historical invoice summary, not a formal invoice/export creation payload. */
public final class InvoiceWorkbookParser {
  public record SourceRow(
      int sourceRow,
      String contractNo,
      String sequenceNo,
      String goods,
      String modelNo,
      String maker,
      String manufacturingDate,
      BigDecimal quantity,
      String quantityUnit,
      BigDecimal unitPrice,
      BigDecimal total,
      BigDecimal contractTotal,
      String contractParty,
      String currencyCode,
      List<String> warnings,
      List<String> errors,
      Map<String, PackingWorkbookParser.SourceCell> rawCells) {}

  public record Parsed(
      String sheetName,
      int headerRow,
      Map<String, String> headers,
      List<SourceRow> rows,
      int contractCount,
      int reviewRows,
      int errorRows,
      int formulaCount,
      int missingCacheCount) {}

  private static final Set<String> REQUIRED =
      Set.of(
          "contractNo",
          "sequenceNo",
          "goods",
          "modelNo",
          "maker",
          "manufacturingDate",
          "quantity",
          "unitPrice",
          "total",
          "contractTotal",
          "contractParty");

  private static String classify(String n) {
    if (n.equals("CONTRACTNO") || n.equals("契約番号")) return "contractNo";
    if (Set.of("NO", "NO.", "明細番号", "序号").contains(n)) return "sequenceNo";
    if (n.equals("GOODS") || n.equals("商品名")) return "goods";
    if (Set.of("MODELNUMBER", "MODELNO", "型番").contains(n)) return "modelNo";
    if (n.equals("MAKER") || n.equals("メーカー")) return "maker";
    if (n.equals("MANUFACTURINGDATE") || n.equals("製造年月")) return "manufacturingDate";
    if (Set.of("QQT(SET)", "QTY(SET)", "QUANTITY(SET)").contains(n)) return "quantity";
    if (n.equals("UNITPRICE(JPY)")) return "unitPrice";
    if (n.equals("TOTAL(JPY)")) return "total";
    if (n.equals("CONTRACTTOTAL")) return "contractTotal";
    if (n.equals("CONTRACT")) return "contractParty";
    return null;
  }

  public Parsed parse(byte[] bytes) {
    checkZip(bytes);
    try (XSSFWorkbook book = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
      var layout = locate(book, 1, REQUIRED, InvoiceWorkbookParser::classify, "インボイス集計");
      var sheet = layout.sheet();
      var cols = layout.columns();
      var read = new WorkbookSourceSupport.Reader(sheet);
      int first = Collections.min(cols.values()),
          last = Collections.max(cols.values()),
          formulas = 0,
          missing = 0;
      Set<Integer> known = new HashSet<>(cols.values());
      List<SourceRow> rows = new ArrayList<>();
      Set<String> contracts = new HashSet<>();
      for (int r = layout.dataStart(); r <= sheet.getLastRowNum(); r++) {
        if (!read.hasPhysicalData(r)) continue;
        List<String> warnings = new ArrayList<>(), errors = new ArrayList<>();
        for (Cell item : sheet.getRow(r)) {
          XSSFCell c = (XSSFCell) item;
          if (c.getCellType() == CellType.FORMULA) {
            formulas++;
            if (!c.getCTCell().isSetV() || value(c).isBlank()) missing++;
          }
          if (!value(c).isBlank() && !known.contains(c.getColumnIndex()))
            warnings.add(c.getAddress() + "：見出しのない列の値です。項目に推測対応せず元セルに保持します");
          if (c.getColumnIndex() >= MAX_COLUMNS) throw bad("行 " + (r + 1) + "：64列を超えるデータがあります");
        }
        String contract = read.text(r, cols.get("contractNo"), warnings),
            goods = read.text(r, cols.get("goods"), warnings),
            model = read.text(r, cols.get("modelNo"), warnings);
        if (contract.isBlank()) errors.add("契約番号が空欄で、明示された結合範囲からも確認できません");
        else contracts.add(contract);
        if (goods.isBlank() && model.isBlank()) errors.add("商品名と型番が両方空欄です");
        String sequence = read.text(r, cols.get("sequenceNo"), warnings),
            maker = read.text(r, cols.get("maker"), warnings),
            manufacturing = read.text(r, cols.get("manufacturingDate"), warnings),
            party = read.text(r, cols.get("contractParty"), warnings);
        XSSFCell dateCell = read.resolved(r, cols.get("manufacturingDate"));
        if (dateCell != null
            && dateCell.getCellType() == CellType.NUMERIC
            && DateUtil.isCellDateFormatted(dateCell))
          manufacturing = dateCell.getLocalDateTimeCellValue().toLocalDate().toString();
        if (sequence.isBlank()) warnings.add("明細番号が未記入です");
        if (goods.isBlank()) warnings.add("商品名が未記入です");
        if (model.isBlank()) warnings.add("型番が未記入です");
        if (maker.isBlank()) warnings.add("メーカーが未記入です");
        if (manufacturing.isBlank()) warnings.add("製造年月が未記入です");
        if (party.isBlank()) warnings.add("契約先が未記入です");
        BigDecimal
            quantity = read.number(r, cols.get("quantity"), "数量(SET)", true, false, true, warnings),
            price = read.number(r, cols.get("unitPrice"), "単価(JPY)", false, false, true, warnings),
            total = read.number(r, cols.get("total"), "明細金額(JPY)", false, false, true, warnings);
        // The explicitly merged contract total is contract-level information, not an item total.
        BigDecimal contractTotal =
            read.number(r, cols.get("contractTotal"), "契約総額(JPY)", false, true, true, warnings);
        final int line = r + 1;
        rows.add(
            new SourceRow(
                line,
                contract,
                sequence,
                goods,
                model,
                maker,
                manufacturing,
                quantity,
                "SET",
                price,
                total,
                contractTotal,
                party,
                "JPY",
                warnings.stream().distinct().map(w -> "Excel " + line + "行：" + w).toList(),
                List.copyOf(errors),
                read.raw(r, first, last)));
      }
      if (rows.isEmpty()) throw bad("インボイス明細がありません");
      return new Parsed(
          sheet.getSheetName(),
          layout.headerRow() + 1,
          layout.headers(),
          List.copyOf(rows),
          contracts.size(),
          (int) rows.stream().filter(r -> !r.warnings().isEmpty()).count(),
          (int) rows.stream().filter(r -> !r.errors().isEmpty()).count(),
          formulas,
          missing);
    } catch (ResponseStatusException e) {
      throw e;
    } catch (IOException | RuntimeException e) {
      throw bad("インボイスExcelを読み取れません。形式、暗号化、破損を確認してください");
    }
  }
}
