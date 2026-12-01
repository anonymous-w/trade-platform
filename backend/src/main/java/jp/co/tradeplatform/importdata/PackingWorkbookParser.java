package jp.co.tradeplatform.importdata;

import static jp.co.tradeplatform.importdata.WorkbookSourceSupport.*;

import java.io.*;
import java.math.*;
import java.util.*;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.*;
import org.springframework.web.server.ResponseStatusException;

/** Header-aware source archive parser. Cached values only; no blanket fill-down. */
public final class PackingWorkbookParser {
  public static final int MAX_BYTES = WorkbookSourceSupport.MAX_BYTES,
      MAX_ROWS = WorkbookSourceSupport.MAX_ROWS;

  public record SourceCell(String value, String formula, String mergedRange) {}

  public record SourceRow(
      int sourceRow,
      String sequenceNo,
      String contractNo,
      String equipmentName,
      String modelNo,
      String partName,
      String partCode,
      BigDecimal quantity,
      String quantityUnit,
      BigDecimal widthMm,
      BigDecimal depthMm,
      BigDecimal heightMm,
      BigDecimal weightKg,
      BigDecimal volumeM3,
      BigDecimal freightAmount,
      String containerText,
      String departurePort,
      String destinationPort,
      List<String> warnings,
      List<String> errors,
      Map<String, SourceCell> rawCells) {}

  public record Parsed(
      String sheetName,
      int headerRow,
      Map<String, String> headers,
      List<SourceRow> rows,
      int contractCount,
      int reviewRows,
      int errorRows) {}

  private static String classify(String n) {
    if (n.contains("契約番号") || n.equals("CONTRACTNO")) return "contractNo";
    if (Set.of("序号", "序號", "明細番号", "NO", "NO.").contains(n)) return "sequenceNo";
    if (n.contains("設備名称")) return "equipmentName";
    if (Set.of("型番", "MODELNUMBER", "MODELNO").contains(n)) return "modelNo";
    if (n.contains("分解部名称") || n.contains("拆开部名称")) return "partName";
    if (n.contains("包装番号")) return "partCode";
    if (Set.of("数量", "PCS", "QUANTITY").contains(n)) return "quantity";
    if (Set.of("(W)", "W(MM)", "幅W(MM)").contains(n)) return "widthMm";
    if (Set.of("(D)", "D(MM)", "奥行D(MM)").contains(n)) return "depthMm";
    if (Set.of("(H)", "H(MM)", "高さH(MM)").contains(n)) return "heightMm";
    if (n.equals("KG") || n.startsWith("重量")) return "weightKg";
    if (n.startsWith("体積") || n.equals("M3")) return "volumeM3";
    if (n.contains("コンテナ")) return "containerText";
    if (n.contains("出発港")) return "departurePort";
    if (n.contains("目的港")) return "destinationPort";
    if (Set.of("運送費", "運賃", "FREIGHT").contains(n)) return "freightAmount";
    return null;
  }

  public Parsed parse(byte[] bytes) {
    checkZip(bytes);
    try (XSSFWorkbook book = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
      var layout =
          locate(
              book,
              2,
              Set.of(
                  "contractNo",
                  "equipmentName",
                  "modelNo",
                  "partName",
                  "quantity",
                  "widthMm",
                  "depthMm",
                  "heightMm",
                  "weightKg",
                  "volumeM3",
                  "containerText",
                  "departurePort",
                  "destinationPort"),
              PackingWorkbookParser::classify,
              "パッキングリスト集計");
      var sheet = layout.sheet();
      var cols = layout.columns();
      var read = new WorkbookSourceSupport.Reader(sheet);
      int contractCol = cols.get("contractNo"),
          equipmentCol = cols.get("equipmentName"),
          modelCol = cols.get("modelNo"),
          partCol = cols.get("partName"),
          qtyCol = cols.get("quantity");
      int codeCol = cols.getOrDefault("partCode", qtyCol - partCol == 2 ? partCol + 1 : -1),
          first = Collections.min(cols.values()),
          last = Collections.max(cols.values());
      Set<Integer> shifted = new HashSet<>();
      for (CellRangeAddress area : sheet.getMergedRegions())
        if (area.getFirstColumn() == equipmentCol
            && area.getLastColumn() == modelCol
            && modelCol == equipmentCol + 1) {
          var contractArea = read.merge(area.getFirstRow(), contractCol);
          int start = contractArea == null ? area.getFirstRow() : contractArea.getFirstRow(),
              end = contractArea == null ? area.getLastRow() : contractArea.getLastRow();
          for (int r = start; r <= end; r++) shifted.add(r);
        }
      List<SourceRow> rows = new ArrayList<>();
      Set<String> contracts = new HashSet<>();
      for (int r = layout.dataStart(); r <= sheet.getLastRowNum(); r++) {
        if (!read.hasPhysicalData(r)) continue;
        for (Cell item : sheet.getRow(r))
          if (!value((XSSFCell) item).isBlank()
              && (item.getColumnIndex() < first || item.getColumnIndex() > last))
            throw bad("行 " + (r + 1) + "：見出しのない範囲にデータがあります。表頭と列構成を確認してください");
        List<String> warnings = new ArrayList<>(), errors = new ArrayList<>();
        Map<String, SourceCell> raw = read.raw(r, first, last);
        String contract = read.text(r, contractCol, warnings),
            equipment = read.text(r, equipmentCol, warnings);
        boolean moved = shifted.contains(r);
        String model = read.text(r, moved ? partCol : modelCol, warnings),
            part = read.text(r, moved ? codeCol : partCol, warnings);
        var codeArea = read.merge(r, codeCol);
        String code =
            moved || (codeArea != null && codeArea.getFirstColumn() != codeCol)
                ? ""
                : read.text(r, codeCol, warnings);
        if (moved) warnings.add("設備名がD:E結合の形式：表頭と結合範囲に合わせ型番と分解部名称を読込み。元資料を確認してください");
        if (contract.isEmpty()) errors.add("契約番号が空欄で、明示された結合範囲からも確認できません");
        else contracts.add(contract);
        WorkbookSourceSupport.contractNotice(contract).ifPresent(warnings::add);
        if (equipment.isEmpty()) warnings.add("設備名称が未記入・未確定です（空欄を前行から推測していません）");
        if (model.isEmpty()) warnings.add("型番が未記入・未確定です");
        if (part.isEmpty()) warnings.add("分解部名称が未記入です");
        String qtyText = read.own(r, qtyCol),
            unit = layout.headers().get("quantity").contains("PCS") ? "PCS" : null;
        if (!moved
            && norm(code).matches("[1-9][0-9]*")
            && norm(qtyText).matches("[A-Z]+-?[0-9]+")) {
          String saved = qtyText;
          qtyText = code;
          code = saved;
          warnings.add("G/H列の数量と包装番号を入替えて読込みました。元資料を確認してください");
        }
        boolean pallet = norm(qtyText).matches("[1-9][0-9]*PALLET");
        if (pallet) {
          unit = "PALLET";
          qtyText = norm(qtyText).replace("PALLET", "");
          warnings.add("数量単位はPALLETです。PCSとして集計しないでください");
        }
        if (unit == null) warnings.add("数量の単位を表頭から確認できません。原文を確認してください");
        BigDecimal qty =
            (!qtyText.equals(read.own(r, qtyCol)))
                ? decimal(qtyText, "数量", true, true, warnings)
                : read.number(r, qtyCol, "数量", true, false, true, warnings);
        if (qty != null && qty.stripTrailingZeros().scale() > 0) warnings.add("数量に小数があります");
        BigDecimal
            width = read.number(r, cols.get("widthMm"), "W(mm)", true, false, true, warnings),
            depth = read.number(r, cols.get("depthMm"), "D(mm)", true, false, true, warnings),
            height = read.number(r, cols.get("heightMm"), "H(mm)", true, false, true, warnings);
        BigDecimal
            weight = read.number(r, cols.get("weightKg"), "重量(kg)", false, false, true, warnings),
            volume = read.number(r, cols.get("volumeM3"), "体積(m³)", false, false, true, warnings);
        if (width != null && depth != null && height != null && volume != null) {
          BigDecimal calculated = width.multiply(depth).multiply(height).movePointLeft(9),
              tolerance =
                  calculated.abs().multiply(new BigDecimal("0.01")).max(new BigDecimal("0.001"));
          if (volume.subtract(calculated).abs().compareTo(tolerance) > 0
              && (qty == null
                  || volume
                          .subtract(calculated.multiply(qty))
                          .abs()
                          .compareTo(tolerance.multiply(qty.max(BigDecimal.ONE)))
                      > 0)) warnings.add("記載体積と寸法からの計算値が一致しません（単位・数量を確認）。記載値を保持しています");
        }
        String container = read.text(r, cols.get("containerText"), warnings);
        if (container.isEmpty()) warnings.add("コンテナ記載なし");
        else if (!norm(container).matches("(?:[24]0(?:GP|HQ|HC|FR|OT)[*X×][1-9][0-9]*)+"))
          warnings.add("コンテナは原文保存です。箱型・数量・航空便等を確認してください");
        BigDecimal freight =
            cols.containsKey("freightAmount")
                ? read.number(r, cols.get("freightAmount"), "運送費", false, false, false, warnings)
                : null;
        // Prefix every reason with its actual source row, including warnings from legacy layouts.
        String sequence = read.text(r, cols.getOrDefault("sequenceNo", -1), warnings),
            departure = read.text(r, cols.get("departurePort"), warnings),
            destination = read.text(r, cols.get("destinationPort"), warnings);
        if (cols.containsKey("sequenceNo") && sequence.isBlank()) warnings.add("明細番号が未記入です");
        final int line = r + 1;
        List<String> reasons =
            warnings.stream().distinct().map(w -> "Excel " + line + "行：" + w).toList();
        rows.add(
            new SourceRow(
                line,
                sequence,
                contract,
                equipment,
                model,
                part,
                code,
                qty,
                unit,
                width,
                depth,
                height,
                weight,
                volume,
                freight,
                container,
                departure,
                destination,
                reasons,
                errors.stream().map(e -> "Excel " + line + "行：" + e).toList(),
                raw));
      }
      if (rows.isEmpty()) throw bad("包装明細がありません");
      return new Parsed(
          sheet.getSheetName(),
          layout.headerRow() + 1,
          layout.headers(),
          List.copyOf(rows),
          contracts.size(),
          (int) rows.stream().filter(r -> !r.warnings().isEmpty()).count(),
          (int) rows.stream().filter(r -> !r.errors().isEmpty()).count());
    } catch (ResponseStatusException e) {
      throw e;
    } catch (IOException | RuntimeException e) {
      throw bad("Excelを読み取れません。破損・暗号化・形式を確認してください");
    }
  }
}
