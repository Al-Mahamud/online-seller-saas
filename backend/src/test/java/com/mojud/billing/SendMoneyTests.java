package com.mojud.billing;

import static org.assertj.core.api.Assertions.assertThat;

import com.mojud.shared.db.system.SystemDatabase;
import com.mojud.support.ApiClient;
import com.mojud.support.ApiResponse;
import com.mojud.support.CapturedMessages;
import com.mojud.support.IntegrationTest;
import com.mojud.support.TestAccounts;
import com.mojud.support.TestAdmins;
import com.mojud.support.TestBusinesses;
import com.mojud.support.TestClock;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;

/**
 * Send Money to Chintaless's own bKash or Nagad number: the owner gives the TrxID, and an admin
 * marks the invoice paid when the money arrives. The test settings set bKash (with a QR code), not Nagad.
 */
@IntegrationTest
class SendMoneyTests {

    @LocalServerPort
    int port;

    @Autowired
    CapturedMessages messages;

    @Autowired
    SystemDatabase systemDatabase;

    @Autowired
    TestClock clock;

    ApiClient owner;
    UUID business;

    @BeforeEach
    void business() {
        owner = new ApiClient(port);
        TestAccounts.signUp(owner, messages);
        business = TestBusinesses.createOnFree(owner, "Send Money Shop");
    }

    @Test
    void theWaysOnOfferFollowTheSettings() {
        ApiResponse options = owner.get("/api/v1/billing/pay-options").expectStatus(200);
        assertThat(options.<Boolean>json("$.online")).isTrue();
        assertThat(options.<Boolean>json("$.bkash")).isTrue();
        assertThat(options.<Boolean>json("$.nagad")).isFalse();
        owner.post("/api/v1/billing/checkout", Map.of("planCode", "STARTER", "months", 1, "payBy", "NAGAD"))
                .expectError(503, "billing.wallet_unavailable");
        owner.post("/api/v1/billing/checkout", Map.of("planCode", "STARTER", "months", 1, "payBy", "BKASH",
                "wallet", "BKASH")).expectError(400, "validation.failed");
    }

    @Test
    void aSendMoneyIsPaidWithItsTrxIdWhenAnAdminSeesItArrive() {
        ApiResponse checkout = owner.post("/api/v1/billing/checkout", Map.of("planCode", "STARTER", "months", 1,
                "payBy", "BKASH")).expectStatus(201);
        String invoice = checkout.json("$.invoiceId");
        assertThat(checkout.<Object>json("$.gatewayUrl")).isNull();
        assertThat(checkout.<Object>json("$.bankTransfer")).isNull();

        ApiResponse open = owner.get("/api/v1/billing/invoices/" + invoice);
        assertThat(open.<String>json("$.payBy")).isEqualTo("BKASH");
        assertThat(open.<String>json("$.sendMoney.wallet")).isEqualTo("BKASH");
        assertThat(open.<String>json("$.sendMoney.number")).isEqualTo("01700000001");
        assertThat(open.<Boolean>json("$.sendMoney.qr")).isTrue();
        assertThat(open.<Object>json("$.trxId")).isNull();
        // Not in the list of invoices until the owner says they've sent it.
        assertThat(owner.get("/api/v1/billing/invoices").<List<String>>json("$.items[*].id")).doesNotContain(invoice);

        HttpResponse<byte[]> qr = owner.download("/api/v1/billing/send-money/BKASH/qr");
        assertThat(qr.statusCode()).isEqualTo(200);
        assertThat(qr.headers().firstValue("Content-Type")).hasValue("image/png");
        assertThat(owner.download("/api/v1/billing/send-money/NAGAD/qr").statusCode()).isEqualTo(404);

        owner.post("/api/v1/billing/invoices/" + invoice + "/trx-id", Map.of("trxId", "not one!"))
                .expectError(400, "validation.failed");
        // Spaces and small letters are forgiven; the latest one counts.
        owner.post("/api/v1/billing/invoices/" + invoice + "/trx-id", Map.of("trxId", "9a7b6c5d4f")).expectStatus(200);
        ApiResponse given = owner.post("/api/v1/billing/invoices/" + invoice + "/trx-id", Map.of("trxId", "9A7B 6C5D 4E"))
                .expectStatus(200);
        assertThat(given.<String>json("$.trxId")).isEqualTo("9A7B6C5D4E");
        assertThat(given.<String>json("$.trxIdAt")).isNotNull();
        assertThat(owner.get("/api/v1/billing/invoices").<List<String>>json("$.items[*].id")).containsExactly(invoice);

        ApiClient admin = admin();
        ApiResponse waiting = admin.get("/api/v1/admin/billing/invoices?status=OPEN&payBy=BANK_TRANSFER,BKASH,NAGAD");
        assertThat(waiting.<List<String>>json("$.items[*].id")).contains(invoice);
        assertThat(waiting.<List<String>>json("$.items[?(@.id == '" + invoice + "')].trxId")).containsExactly("9A7B6C5D4E");
        assertThat(admin.get("/api/v1/admin/billing/invoices?status=OPEN&payBy=BANK_TRANSFER")
                .<List<String>>json("$.items[*].id")).doesNotContain(invoice);
        assertThat(admin.get("/api/v1/admin/metrics").<Integer>json("$.waitingTransfers")).isPositive();

        admin.post("/api/v1/admin/billing/invoices/" + invoice + "/mark-paid", Map.of("reference", "9A7B6C5D4E"))
                .expectStatus(200);
        ApiResponse paid = owner.get("/api/v1/billing/invoices/" + invoice);
        assertThat(paid.<String>json("$.status")).isEqualTo("PAID");
        assertThat(paid.<Object>json("$.sendMoney")).isNull();
        assertThat(owner.get("/api/v1/billing").<String>json("$.status")).isEqualTo("ACTIVE");
        owner.post("/api/v1/billing/invoices/" + invoice + "/trx-id", Map.of("trxId", "9A7B6C5D4E"))
                .expectError(409, "billing.invoice_not_open");

        String csv = new String(admin.download("/api/v1/admin/billing/ledger.csv").body(), StandardCharsets.UTF_8);
        assertThat(csv.lines().filter(line -> line.contains(business.toString())))
                .anyMatch(line -> line.contains(",BKASH,9A7B6C5D4E,499.00,0.00"));
    }

    @Test
    void oneTrxIdPaysOneInvoice() {
        String first = owner.post("/api/v1/billing/checkout", Map.of("planCode", "STARTER", "months", 1, "payBy", "BKASH"))
                .expectStatus(201).json("$.invoiceId");
        owner.post("/api/v1/billing/invoices/" + first + "/trx-id", Map.of("trxId", "AAAA111122")).expectStatus(200);

        ApiClient other = new ApiClient(port);
        TestAccounts.signUp(other, messages);
        TestBusinesses.createOnFree(other, "Other Shop");
        String second = other.post("/api/v1/billing/checkout", Map.of("planCode", "STARTER", "months", 1, "payBy", "BKASH"))
                .expectStatus(201).json("$.invoiceId");
        other.post("/api/v1/billing/invoices/" + second + "/trx-id", Map.of("trxId", "aaaa111122"))
                .expectError(409, "billing.trx_id_used");
        // Not another business's invoice, nor one paid another way.
        other.post("/api/v1/billing/invoices/" + first + "/trx-id", Map.of("trxId", "BBBB111122")).expectStatus(404);
        String bank = owner.post("/api/v1/billing/checkout", Map.of("planCode", "STARTER", "months", 1,
                "payBy", "BANK_TRANSFER")).expectStatus(201).json("$.invoiceId");
        owner.post("/api/v1/billing/invoices/" + bank + "/trx-id", Map.of("trxId", "CCCC111122"))
                .expectError(409, "billing.invoice_not_open");
    }

    private ApiClient admin() {
        return TestAdmins.signIn(port, messages, systemDatabase, clock);
    }
}
