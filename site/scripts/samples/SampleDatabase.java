import com.healthmarketscience.jackcess.Column;
import com.healthmarketscience.jackcess.ColumnBuilder;
import com.healthmarketscience.jackcess.DataType;
import com.healthmarketscience.jackcess.Database;
import com.healthmarketscience.jackcess.Database.FileFormat;
import com.healthmarketscience.jackcess.DatabaseBuilder;
import com.healthmarketscience.jackcess.PropertyMap;
import com.healthmarketscience.jackcess.Table;
import com.healthmarketscience.jackcess.TableBuilder;
import java.io.File;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * Writes the sample database of the Access to Excel page: the customers, products and orders of a
 * made-up company. Every table is well under what an export holds without a licence. The people are
 * invented, the companies say what they are, and addresses that end in .example belong to nobody. The
 * columns are as short as what they hold, so that the screen shows the first ones whole. The Access
 * 2000 format makes the smallest file: an empty database in a later one is two to four times as large.
 *
 * Run it through packages/access/scripts/with-jackcess.sh; site/scripts/samples.ts says how.
 */
public class SampleDatabase {

  private static final String[][] CUSTOMERS = {
    // Company, contact, e-mail address, region
    {"Nova Technologies", "Ravi Dutta", "ravi@nova.example", "North"},
    {"Example Traders", "Nina Okoro", "nina@trade.example", "East"},
    {"Sample Foods", "Kiran Vora", "kiran@food.example", "South"},
    {"Demo Textiles", "Leela Moss", "leela@wear.example", "West"},
    {"Example Motors", "Hugo Ferris", "hugo@motor.example", "North"},
    {"Sample Printing", "Clara Wynne", "clara@ink.example", "East"},
    {"Demo Data Services", "Anil Barua", "anil@data.example", "South"},
    {"Example Tools", "Daniel Roche", "dan@tools.example", "West"},
    {"Sample and Sons", "Grace Obeng", "grace@sons.example", "North"},
    {"Demo Dairy", "Yusuf Ansell", "yusuf@milk.example", "South"},
  };

  private static final Object[][] PRODUCTS = {
    // Code, product, category, price, in stock
    {"CH-101", "Office chair", "Seating", "85.00", 46},
    {"CH-102", "Visitor chair", "Seating", "48.00", 60},
    {"DK-201", "Standing desk", "Desks", "240.00", 18},
    {"DK-202", "Writing desk", "Desks", "155.00", 9},
    {"CB-301", "Filing cabinet", "Storage", "130.00", 12},
    {"CB-302", "Bookcase", "Storage", "110.00", 7},
    {"LT-401", "Desk lamp", "Lighting", "18.50", 85},
    {"PP-501", "Printer paper", "Supplies", "4.35", 320},
  };

  private static final String[] STATUSES = {"Delivered", "Delivered", "Delivered", "Sent", "Packed"};
  private static final int ORDERS = 64;

  public static void main(String[] args) throws Exception {
    File file = new File(args[0]);
    file.delete();
    try (Database db = new DatabaseBuilder(file).setFileFormat(FileFormat.V2000).create()) {
      customers(db);
      orders(db);
      products(db);
      notice(db);
    }
  }

  /** What the file is and what its licence asks for, in the file's own properties, where it goes wherever the file goes. */
  private static void notice(Database db) throws Exception {
    PropertyMap summary = db.getSummaryProperties();
    summary.put("Title", "Sample database");
    summary.put("Comments", "Made-up data from Hushclerk. Written with Jackcess 5.0.4, whose empty database it starts from: "
        + "Copyright 2005 Health Market Science, Inc. and 2012-2013 James Ahlborn. Apache License, Version 2.0: "
        + "http://www.apache.org/licenses/LICENSE-2.0");
    summary.save();
  }

  private static ColumnBuilder text(String name, int length) {
    return new ColumnBuilder(name, DataType.TEXT).setLengthInUnits(length).setCompressedUnicode(true);
  }

  private static void customers(Database db) throws Exception {
    Table table = new TableBuilder("Customers")
        .addColumn(new ColumnBuilder("Customer ID", DataType.LONG).setAutoNumber(true))
        .addColumn(text("Company", 60))
        .addColumn(text("Contact", 12))
        .addColumn(text("E-mail", 40))
        .addColumn(text("Region", 20))
        .addColumn(new ColumnBuilder("Customer since", DataType.SHORT_DATE_TIME))
        .addColumn(new ColumnBuilder("Active", DataType.BOOLEAN))
        .toTable(db);
    LocalDate first = LocalDate.of(2021, 2, 8);
    for (int i = 0; i < CUSTOMERS.length; i++) {
      String[] customer = CUSTOMERS[i];
      table.addRow(Column.AUTO_NUMBER, customer[0], customer[1], customer[2], customer[3],
          first.plusDays(i * 173L).atStartOfDay(), i != 6);
    }
  }

  private static void products(Database db) throws Exception {
    Table table = new TableBuilder("Products")
        .addColumn(text("Code", 10))
        .addColumn(text("Product", 60))
        .addColumn(text("Category", 30))
        .addColumn(new ColumnBuilder("Price", DataType.MONEY))
        .addColumn(new ColumnBuilder("In stock", DataType.LONG))
        .toTable(db);
    for (Object[] product : PRODUCTS) {
      table.addRow(product[0], product[1], product[2], new BigDecimal((String) product[3]), product[4]);
    }
  }

  /** An order every working day or so. What was ordered, and by whom, only has to look varied. */
  private static void orders(Database db) throws Exception {
    Table table = new TableBuilder("Orders")
        .addColumn(new ColumnBuilder("Order no", DataType.LONG))
        .addColumn(new ColumnBuilder("Order date", DataType.SHORT_DATE_TIME))
        .addColumn(new ColumnBuilder("Customer ID", DataType.LONG))
        .addColumn(text("Company", 60))
        .addColumn(text("Product code", 10))
        .addColumn(new ColumnBuilder("Quantity", DataType.LONG))
        .addColumn(new ColumnBuilder("Amount", DataType.MONEY))
        .addColumn(text("Status", 20))
        .toTable(db);
    LocalDate day = LocalDate.of(2026, 9, 1);
    for (int i = 0; i < ORDERS; i++) {
      int customer = (i * 7 + i / 5) % CUSTOMERS.length;
      Object[] product = PRODUCTS[(i * 5 + i / 3) % PRODUCTS.length];
      int quantity = 1 + (i * 3) % 12;
      BigDecimal amount = new BigDecimal((String) product[3]).multiply(BigDecimal.valueOf(quantity));
      String status = i < ORDERS - STATUSES.length ? "Delivered" : STATUSES[i - (ORDERS - STATUSES.length)];
      LocalDateTime date = day.plusDays(i + i / 5).atStartOfDay();
      table.addRow(1001 + i, date, customer + 1, CUSTOMERS[customer][0], product[0], quantity, amount, status);
    }
  }
}
