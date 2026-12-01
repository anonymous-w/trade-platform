package jp.co.tradeplatform.importdata;

import java.io.*;
import java.math.BigDecimal;
import java.text.Normalizer;
import java.util.*;
import java.util.function.Function;
import java.util.zip.*;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.*;
import org.apache.poi.xssf.usermodel.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Source-only reader: no evaluator, external workbook resolver, macro or unit conversion. */
public final class WorkbookSourceSupport {
  public static final int MAX_BYTES = 10 * 1024 * 1024, MAX_ROWS = 10000, MAX_COLUMNS = 64;

  private WorkbookSourceSupport() {}

  public record Layout(
      XSSFSheet sheet,
      int headerRow,
      int dataStart,
      Map<String, Integer> columns,
      Map<String, String> headers) {}

  public static String norm(String s) {
    return Normalizer.normalize(s, Normalizer.Form.NFKC)
        .replaceAll("[\\s\\u3000]+", "")
        .toUpperCase(Locale.ROOT);
  }

  public static ResponseStatusException bad(String s) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, s);
  }

  public static void checkZip(byte[] bytes) {
    if (bytes.length == 0 || bytes.length > MAX_BYTES) throw bad("空でない10MB以下の .xlsx を選択してください");
    long total = 0;
    int entries = 0;
    try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
      byte[] buffer = new byte[8192];
      ZipEntry entry;
      while ((entry = zip.getNextEntry()) != null) {
        if (++entries > 2000) throw bad("Excel内のファイル数が上限を超えています");
        if (entry.getName().toLowerCase(Locale.ROOT).contains("vbaproject"))
          throw bad("マクロ付きExcelは取込めません。マクロを含まない .xlsx を選択してください");
        int n;
        while ((n = zip.read(buffer)) != -1) {
          total += n;
          if (total > 40L * 1024 * 1024) throw bad("展開後のExcelサイズが上限を超えています（40MB）");
        }
      }
      if (entries == 0) throw bad(".xlsx形式ではありません");
    } catch (IOException e) {
      throw bad("Excelファイルが破損しています");
    }
  }

  public static String value(XSSFCell cell) {
    if (cell == null) return "";
    boolean formula = cell.getCellType() == CellType.FORMULA;
    if (formula && !cell.getCTCell().isSetV()) return "";
    CellType type = formula ? cell.getCachedFormulaResultType() : cell.getCellType();
    String result =
        switch (type) {
          case STRING -> cell.getStringCellValue();
          case NUMERIC -> Objects.requireNonNullElse(cell.getRawValue(), "");
          case BOOLEAN -> String.valueOf(cell.getBooleanCellValue());
          case ERROR -> FormulaError.forInt(cell.getErrorCellValue()).getString();
          default -> "";
        };
    if (result.length() > 32767 || result.indexOf('\0') >= 0)
      throw bad(cell.getAddress() + "：セルの文字数・内容を確認してください");
    return result;
  }

  public static Layout locate(
      XSSFWorkbook book,
      int depth,
      Set<String> required,
      Function<String, String> classifier,
      String title) {
    List<Layout> candidates = new ArrayList<>();
    for (Sheet candidate : book) {
      XSSFSheet sheet = (XSSFSheet) candidate;
      if (sheet.getLastRowNum() > MAX_ROWS + 30 || sheet.getNumMergedRegions() > 30000)
        throw bad("Excelは明細10000行・結合30000箇所以内で指定してください");
      Layout found = null;
      for (int start = 0; start < Math.min(30, sheet.getLastRowNum() + 1); start++) {
        Map<String, Integer> cols = new LinkedHashMap<>();
        Map<String, String> labels = new LinkedHashMap<>();
        boolean duplicate = false;
        for (int r = start; r < start + depth; r++) {
          XSSFRow row = sheet.getRow(r);
          if (row == null) continue;
          for (Cell item : row) {
            XSSFCell cell = (XSSFCell) item;
            int c = cell.getColumnIndex();
            if (c >= MAX_COLUMNS) continue;
            String label = value(cell), key = classifier.apply(norm(label));
            if (key == null) continue;
            Integer old = cols.putIfAbsent(key, c);
            if (old != null && old != c) duplicate = true;
            labels.merge(
                key,
                CellReference.convertNumToColString(c) + "：" + label,
                (a, b) -> a.equals(b) ? a : a + " / " + b);
          }
        }
        if (cols.keySet().containsAll(required)) {
          if (duplicate) throw bad(title + "の表頭に同じ項目が複数あります。列を一意に指定してください");
          if (sheet.getLastRowNum() - start - depth + 1 > MAX_ROWS) throw bad("Excelは明細10000行までです");
          found =
              new Layout(
                  sheet,
                  start,
                  start + depth,
                  Map.copyOf(cols),
                  Collections.unmodifiableMap(labels));
          break;
        }
      }
      if (found != null) candidates.add(found);
    }
    if (candidates.isEmpty()) throw bad(title + "の表頭を確認してください。必要な列が識別できません（先頭30行を確認）");
    if (candidates.size() > 1) throw bad(title + "の対象シートが複数あります。対象シートだけのファイルを選択してください");
    return candidates.getFirst();
  }

  public static final class Reader {
    public final XSSFSheet sheet;
    private final Map<Long, CellRangeAddress> merges = new HashMap<>();

    public Reader(XSSFSheet sheet) {
      this.sheet = sheet;
      long covered = 0;
      for (CellRangeAddress a : sheet.getMergedRegions()) {
        if (a.getLastRow() > MAX_ROWS + 30 || a.getLastColumn() >= MAX_COLUMNS)
          throw bad("対応範囲外の結合セルがあります（最大64列・明細10000行）");
        covered +=
            (long) (a.getLastRow() - a.getFirstRow() + 1)
                * (a.getLastColumn() - a.getFirstColumn() + 1);
        if (covered > 500000) throw bad("結合範囲が大きすぎます");
        for (int r = a.getFirstRow(); r <= a.getLastRow(); r++)
          for (int c = a.getFirstColumn(); c <= a.getLastColumn(); c++)
            if (merges.put(key(r, c), a) != null) throw bad("結合セル範囲が重複しています");
      }
    }

    private static long key(int r, int c) {
      return ((long) r << 16) | c;
    }

    public XSSFCell cell(int r, int c) {
      if (c < 0) return null;
      XSSFRow row = sheet.getRow(r);
      return row == null ? null : row.getCell(c);
    }

    public CellRangeAddress merge(int r, int c) {
      return c < 0 ? null : merges.get(key(r, c));
    }

    public XSSFCell resolved(int r, int c) {
      CellRangeAddress a = merge(r, c);
      return a == null ? cell(r, c) : cell(a.getFirstRow(), a.getFirstColumn());
    }

    public String own(int r, int c) {
      return value(cell(r, c));
    }

    public String formula(int r, int c) {
      XSSFCell cell = cell(r, c);
      return cell != null && cell.getCellType() == CellType.FORMULA ? cell.getCellFormula() : "";
    }

    public boolean hasPhysicalData(int r) {
      XSSFRow row = sheet.getRow(r);
      if (row == null) return false;
      for (Cell item : row)
        if (!value((XSSFCell) item).isBlank() || item.getCellType() == CellType.FORMULA)
          return true;
      return false;
    }

    public String text(int r, int c, List<String> warnings) {
      XSSFCell cell = resolved(r, c);
      if (cell == null) return "";
      String v = value(cell), formula = formula(cell.getRowIndex(), cell.getColumnIndex());
      if (!formula.isEmpty()) {
        if (v.isBlank()) warnings.add(cell.getAddress() + "：数式の保存結果がありません。再計算せず空欄として保持します");
        if (formula.contains("[")) {
          warnings.add(cell.getAddress() + "：外部参照の保存値です。参照元を確認してください");
          return "";
        }
      }
      if (v.startsWith("#")) {
        warnings.add(cell.getAddress() + "：Excelエラーを含む項目です（原文を保存）");
        return "";
      }
      return v.strip();
    }

    public BigDecimal number(
        int r,
        int c,
        String label,
        boolean positive,
        boolean inherited,
        boolean required,
        List<String> warnings) {
      XSSFCell cell = inherited ? resolved(r, c) : cell(r, c);
      String address = CellReference.convertNumToColString(Math.max(c, 0)) + (r + 1),
          v = value(cell);
      XSSFCell anchor = resolved(r, c);
      if (!required
          && v.isBlank()
          && value(anchor).isBlank()
          && (anchor == null || anchor.getCellType() != CellType.FORMULA)) return null;
      CellRangeAddress a = merge(r, c);
      if (!inherited
          && a != null
          && (a.getFirstRow() != a.getLastRow() || a.getFirstColumn() != a.getLastColumn())) {
        warnings.add(address + "：複数行・列に結合された" + label + "です。明細に複製しません");
        if (r != a.getFirstRow() || c != a.getFirstColumn()) return null;
      }
      String formula =
          cell != null && cell.getCellType() == CellType.FORMULA ? cell.getCellFormula() : "";
      if (!formula.isEmpty() && v.isBlank())
        warnings.add(address + "：" + label + "の数式保存結果がありません。再計算せず空欄として保持します");
      if (formula.contains("[")) warnings.add(address + "：" + label + "は外部参照の保存結果です。参照元を確認してください");
      BigDecimal n = decimal(v, address + " " + label, positive, required, warnings);
      boolean binary =
          cell != null
              && (cell.getCellType() == CellType.NUMERIC
                  || cell.getCellType() == CellType.FORMULA
                      && cell.getCachedFormulaResultType() == CellType.NUMERIC);
      return binary ? excel15(n) : n;
    }

    public Map<String, PackingWorkbookParser.SourceCell> raw(int r, int first, int last) {
      Map<String, PackingWorkbookParser.SourceCell> result = new LinkedHashMap<>();
      XSSFRow row = sheet.getRow(r);
      int limit = row == null ? last : Math.max(last, row.getLastCellNum() - 1);
      for (int c = first; c <= limit; c++) {
        String v = own(r, c), f = formula(r, c);
        CellRangeAddress a = merge(r, c);
        if (!v.isEmpty() || !f.isEmpty() || a != null)
          result.put(
              CellReference.convertNumToColString(c),
              new PackingWorkbookParser.SourceCell(v, f, a == null ? "" : a.formatAsString()));
      }
      return result;
    }
  }

  /**
   * Excel keeps numbers as binary floating point and shows 15 significant digits; the file text has
   * up to 17 (6.2054999999999998 for 6.2055). Values with 16-17 significant digits are rounded to the
   * 15 that Excel shows. Exact decimals written as text, or with more digits, are kept. The original
   * cell text stays in rawCells.
   */
  public static BigDecimal excel15(BigDecimal n) {
    if (n == null || n.signum() == 0) return n;
    int digits = n.stripTrailingZeros().precision();
    if (digits < 16 || digits > 17) return n;
    return n.round(new java.math.MathContext(15, java.math.RoundingMode.HALF_UP)).stripTrailingZeros();
  }

  /** Line breaks, inner spaces, brackets or full-width letters keep a contract from matching other data. */
  public static Optional<String> contractNotice(String contract) {
    if (contract == null || contract.isBlank()) return Optional.empty();
    if (contract.matches("(?s).*[\\s\\u3000].*"))
      return Optional.of("契約番号に改行・空白が含まれています。他の資料（インボイス・期限管理表等）と照合できない場合があります");
    if (contract.matches(".*[()（）\\[\\]［］【】].*"))
      return Optional.of("契約番号に括弧書きが含まれています。注記は別の列に分けると他の資料と照合できます");
    if (!Normalizer.normalize(contract, Normalizer.Form.NFKC).equals(contract))
      return Optional.of("契約番号に全角英数字が含まれています。他の資料の半角表記とは照合できません");
    return Optional.empty();
  }

  public static BigDecimal decimal(
      String v, String label, boolean positive, boolean required, List<String> warnings) {
    if (v.isBlank()) {
      if (required) warnings.add(label + "が未記入です");
      return null;
    }
    try {
      BigDecimal n = new BigDecimal(Normalizer.normalize(v, Normalizer.Form.NFKC).strip());
      if (n.precision() > 40
          || Math.abs(n.scale()) > 30
          || n.signum() < 0
          || (positive && n.signum() == 0)) throw new NumberFormatException();
      if (n.signum() == 0) warnings.add(label + "が0です");
      return n;
    } catch (NumberFormatException e) {
      warnings.add(label + "の値を数値として確定できません（原文を保存）");
      return null;
    }
  }
}
