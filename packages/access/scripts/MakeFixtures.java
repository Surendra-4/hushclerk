import com.healthmarketscience.jackcess.Column;
import com.healthmarketscience.jackcess.ColumnBuilder;
import com.healthmarketscience.jackcess.DataType;
import com.healthmarketscience.jackcess.Database;
import com.healthmarketscience.jackcess.Database.FileFormat;
import com.healthmarketscience.jackcess.DatabaseBuilder;
import com.healthmarketscience.jackcess.PropertyMap;
import com.healthmarketscience.jackcess.Row;
import com.healthmarketscience.jackcess.Table;
import com.healthmarketscience.jackcess.TableBuilder;
import com.healthmarketscience.jackcess.crypt.PasswordUtil;
import java.io.File;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * Writes the test databases of @odt/access. Every value here is asserted by
 * tests/fixture-*.test.ts, so a change on one side needs the same change on the other.
 * Run it through make-fixtures.sh.
 */
public class MakeFixtures {

  public static void main(String[] args) throws Exception {
    File out = new File(args[0]);
    everyType(new File(out, "every-type.accdb"));
    membersWithPassword(new File(out, "members-password.mdb"));
  }

  private static ColumnBuilder text(String name, int length) {
    return new ColumnBuilder(name, DataType.TEXT).setLengthInUnits(length).setCompressedUnicode(true);
  }

  private static String repeated(String piece, int length) {
    StringBuilder text = new StringBuilder();
    while (text.length() < length) {
      text.append(piece);
    }
    return text.substring(0, length);
  }

  private static byte[] bytes(int length) {
    byte[] data = new byte[length];
    for (int i = 0; i < length; i++) {
      data[i] = (byte) (i * 7 + 1);
    }
    return data;
  }

  /** An .accdb in the newest format, so that it can hold every column type. */
  private static void everyType(File file) throws Exception {
    file.delete();
    try (Database db = new DatabaseBuilder(file).setFileFormat(FileFormat.V2019).create()) {
      students(db);
      everyTypeTable(db);
      awkwardNames(db);
      attendance(db);
      new TableBuilder("Empty table")
          .addColumn(new ColumnBuilder("ID", DataType.LONG).setAutoNumber(true))
          .addColumn(text("Nothing here", 20))
          .toTable(db);
      // Access hides tables named USys..., as it does its own MSys tables.
      new TableBuilder("USysSettings").addColumn(text("Setting", 20)).toTable(db).addRow("hidden");
      db.createLinkedTable("Remote orders", "C:\\Data\\backend.accdb", "Orders");
    }
  }

  private static void students(Database db) throws Exception {
    Table table = new TableBuilder("Students")
        .addColumn(new ColumnBuilder("Student ID", DataType.LONG).setAutoNumber(true))
        .addColumn(text("Full name", 60))
        .addColumn(new ColumnBuilder("Date of birth", DataType.SHORT_DATE_TIME))
        .addColumn(new ColumnBuilder("Class", DataType.BYTE))
        .addColumn(new ColumnBuilder("Fees paid", DataType.MONEY))
        .addColumn(new ColumnBuilder("Boarder", DataType.BOOLEAN))
        .addColumn(new ColumnBuilder("Remarks", DataType.MEMO))
        .addColumn(new ColumnBuilder("Fees doubled", DataType.DOUBLE).setCalculatedInfo("[Fees paid]*2"))
        .addColumn(new ColumnBuilder("Label", DataType.TEXT).setLengthInUnits(80)
            .setCalculatedInfo("[Full name] & \" / class \" & [Class]"))
        .toTable(db);
    table.addRow(Column.AUTO_NUMBER, "Aarav Sharma", LocalDateTime.of(2011, 4, 17, 0, 0), 8,
        new BigDecimal("12500.50"), true, "Scholarship holder");
    table.addRow(Column.AUTO_NUMBER, "\u738b\u5c0f\u660e", LocalDateTime.of(2010, 11, 2, 0, 0), 9,
        BigDecimal.ZERO, false, null);
    table.addRow(Column.AUTO_NUMBER, "Zo\u00eb M\u00fcller-O'Brien", LocalDateTime.of(2012, 1, 30, 0, 0), 7,
        new BigDecimal("9999.9999"), true, "");
    table.addRow(Column.AUTO_NUMBER, "\u0644\u064a\u0644\u0649 \u062d\u0633\u0646", null, null, null, false,
        "Joined mid-term\r\nSecond line");
    table.addRow(Column.AUTO_NUMBER, "\u00c9mile \ud83d\ude00", LocalDateTime.of(2011, 12, 25, 0, 0), 8,
        new BigDecimal("-45.25"), false, "emoji in the name");
  }

  private static void everyTypeTable(Database db) throws Exception {
    Table table = new TableBuilder("Every type")
        .addColumn(text("Key", 20))
        .addColumn(text("Short text", 40))
        .addColumn(new ColumnBuilder("Long text", DataType.MEMO))
        .addColumn(new ColumnBuilder("Rich text", DataType.MEMO)
            .putProperty(PropertyMap.TEXT_FORMAT_PROP, DataType.BYTE, (byte) 1))
        .addColumn(new ColumnBuilder("Web link", DataType.MEMO).setHyperlink(true))
        .addColumn(new ColumnBuilder("Byte", DataType.BYTE))
        .addColumn(new ColumnBuilder("Integer", DataType.INT))
        .addColumn(new ColumnBuilder("Long integer", DataType.LONG))
        .addColumn(new ColumnBuilder("Single", DataType.FLOAT))
        .addColumn(new ColumnBuilder("Double", DataType.DOUBLE))
        .addColumn(new ColumnBuilder("Decimal", DataType.NUMERIC).setPrecision(28).setScale(6))
        .addColumn(new ColumnBuilder("Currency", DataType.MONEY))
        .addColumn(new ColumnBuilder("Yes/No", DataType.BOOLEAN))
        .addColumn(new ColumnBuilder("Date/Time", DataType.SHORT_DATE_TIME))
        .addColumn(new ColumnBuilder("Replication ID", DataType.GUID))
        .addColumn(new ColumnBuilder("Large number", DataType.BIG_INT))
        .addColumn(new ColumnBuilder("Date/Time extended", DataType.EXT_DATE_TIME))
        .addColumn(new ColumnBuilder("OLE object", DataType.OLE))
        .addColumn(new ColumnBuilder("Binary", DataType.BINARY).setLength(16))
        .addColumn(new ColumnBuilder("Auto", DataType.LONG).setAutoNumber(true))
        .toTable(db);

    table.addRow("typical", "Hello, world", "A memo of modest length.",
        "<div><strong>Bold</strong> &amp; <em>italic</em></div>\r\n\r\n<div>Second&nbsp;line &lt;ok&gt;</div>",
        "Example site#https://example.com/path#section#",
        200, -12345, 2000000000, 0.1f, 1234.5678d, new BigDecimal("1234.500000"), new BigDecimal("19.99"), true,
        LocalDateTime.of(2024, 3, 15, 13, 45, 30), "{6B29FC40-CA47-1067-B31D-00DD010662DA}", 42L,
        LocalDateTime.of(2024, 3, 15, 13, 45, 30, 123456700), bytes(3000), bytes(16), Column.AUTO_NUMBER);
    table.addRow("nulls", null, null, null, null, null, null, null, null, null, null, null, false, null, null,
        null, null, null, null, Column.AUTO_NUMBER);
    table.addRow("zeros", "", "", "", "#http://zero.example#",
        0, 0, 0, 0f, 0d, BigDecimal.ZERO, BigDecimal.ZERO, false,
        LocalDateTime.of(1899, 12, 30, 0, 0), "{00000000-0000-0000-0000-000000000000}", 0L,
        LocalDateTime.of(1, 1, 1, 0, 0), new byte[0], new byte[0], Column.AUTO_NUMBER);
    table.addRow("extremes", repeated("0123456789", 40), repeated("Long text. ", 33000),
        "<div>one</div><ul><li>first</li><li>second</li></ul>", "https://plain.example/",
        255, -32768, -2147483648, 3.4028235e38f, 1.7976931348623157e308d,
        new BigDecimal("1234567890123456789012.123456"), new BigDecimal("922337203685477.5807"), true,
        LocalDateTime.of(9999, 12, 31, 23, 59, 59), "{FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF}", 9007199254740993L,
        LocalDateTime.of(9999, 12, 31, 23, 59, 59, 999999900), bytes(9000), bytes(16), Column.AUTO_NUMBER);
    table.addRow("negative", "caf\u00e9", repeated("\u0928\u092e\u0938\u094d\u0924\u0947 ", 3000), null, null,
        1, -1, -1, -0.1f, -1e-7d, new BigDecimal("-0.000001"), new BigDecimal("-0.0001"), false,
        LocalDateTime.of(1850, 5, 1, 6, 0), "{01234567-89AB-CDEF-0123-456789ABCDEF}", Long.MIN_VALUE,
        LocalDateTime.of(1850, 5, 1, 6, 0), bytes(1), bytes(3), Column.AUTO_NUMBER);
    table.addRow("time only", null, null, null, null, null, null, null, null, null, null, null, false,
        LocalDateTime.of(1899, 12, 30, 8, 30), null, null, null, null, null, Column.AUTO_NUMBER);
    table.addRow("date only", null, null, null, null, null, null, null, null, null, null, null, false,
        LocalDateTime.of(2024, 3, 15, 0, 0), null, null, null, null, null, Column.AUTO_NUMBER);
  }

  private static void awkwardNames(Database db) throws Exception {
    Table table = new TableBuilder("Fees & Dues 2024-25")
        .addColumn(new ColumnBuilder("Amount (\u20b9)", DataType.MONEY))
        .addColumn(text("\u5b66\u751f\u59d3\u540d", 30))
        .addColumn(text("\u0418\u043c\u044f \u0443\u0447\u0435\u043d\u0438\u043a\u0430", 30))
        .addColumn(text("E-mail address", 60))
        .addColumn(new ColumnBuilder("% paid", DataType.DOUBLE))
        .addColumn(text("Has, comma", 20))
        .toTable(db);
    table.addRow(new BigDecimal("1500"), "\u674e\u96f7", "\u0410\u043d\u043d\u0430", "anna@example.com", 100d, "a, b");
    table.addRow(new BigDecimal("0.5"), "\u97e9\u6885\u6885", "\u0411\u043e\u0440\u0438\u0441", null, 12.5d, "say \"hi\"");
  }

  /**
   * 1,500 rows, of which every 97th is then deleted and every 251st is rewritten with a note too
   * long to fit where the row was, which makes the engine move it and leave a pointer behind.
   */
  private static void attendance(Database db) throws Exception {
    Table table = new TableBuilder("Attendance")
        .addColumn(new ColumnBuilder("ID", DataType.LONG))
        .addColumn(new ColumnBuilder("Day", DataType.SHORT_DATE_TIME))
        .addColumn(new ColumnBuilder("Student", DataType.LONG))
        .addColumn(new ColumnBuilder("Present", DataType.BOOLEAN))
        .addColumn(text("Note", 255))
        .toTable(db);
    LocalDateTime firstDay = LocalDateTime.of(2024, 1, 1, 0, 0);
    for (int i = 1; i <= 1500; i++) {
      table.addRow(i, firstDay.plusDays((i - 1) % 366), (i * 7) % 500, i % 3 != 0, i % 10 == 0 ? null : "note " + i);
    }
    List<Row> rows = new ArrayList<>();
    for (Row row : table) {
      rows.add(row);
    }
    for (Row row : rows) {
      int id = row.getInt("ID");
      if (id % 97 == 0) {
        table.deleteRow(row);
      } else if (id % 251 == 0) {
        row.put("Note", "moved " + repeated("x", 200));
        table.updateRow(row);
      }
    }
  }

  /** An Access 2000 .mdb with a database password. */
  private static void membersWithPassword(File file) throws Exception {
    file.delete();
    try (Database db = new DatabaseBuilder(file).setFileFormat(FileFormat.V2000).create()) {
      Table table = new TableBuilder("Members")
          .addColumn(new ColumnBuilder("Member no", DataType.LONG))
          .addColumn(text("Name", 50))
          .addColumn(new ColumnBuilder("City", DataType.TEXT).setLengthInUnits(50))
          .addColumn(new ColumnBuilder("Joined", DataType.SHORT_DATE_TIME))
          .addColumn(new ColumnBuilder("Dues", DataType.MONEY))
          .addColumn(new ColumnBuilder("Active", DataType.BOOLEAN))
          .addColumn(new ColumnBuilder("Website", DataType.MEMO).setHyperlink(true))
          .addColumn(new ColumnBuilder("About", DataType.MEMO))
          .toTable(db);
      table.addRow(1, "Meera Nair", "Kochi", LocalDateTime.of(2019, 6, 1, 0, 0), new BigDecimal("1500"), true,
          "#https://meera.example#", "Founder member.");
      table.addRow(2, "S\u00f8ren Kj\u00e6rgaard", "K\u00f8benhavn", LocalDateTime.of(2020, 2, 29, 10, 15),
          BigDecimal.ZERO, false, null, null);
      table.addRow(3, "\u0414\u043c\u0438\u0442\u0440\u0438\u0439 \u0418\u0432\u0430\u043d\u043e\u0432",
          "\u0421\u0430\u043d\u043a\u0442-\u041f\u0435\u0442\u0435\u0440\u0431\u0443\u0440\u0433",
          LocalDateTime.of(2021, 12, 31, 0, 0), new BigDecimal("250.75"), true,
          "Portfolio#https://example.org/d#work#", repeated("About me. ", 5000));
      PasswordUtil.setDatabasePassword(db, "s3cret \u092a\u093e\u0938\u0935\u0930\u094d\u0921");
    }
  }
}
