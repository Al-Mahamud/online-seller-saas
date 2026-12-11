-- Paying by Send Money to Chintaless's own bKash or Nagad number (docs/plans-and-payment.md): the
-- owner sends the money, types the TrxID from the wallet's message, and an admin who sees it arrive
-- marks the invoice paid, as for a bank transfer.
ALTER TABLE invoices DROP CONSTRAINT ck_invoices_pay_by;
ALTER TABLE invoices ADD CONSTRAINT ck_invoices_pay_by CHECK (pay_by IN ('SSLCOMMERZ', 'BANK_TRANSFER', 'BKASH', 'NAGAD'));

ALTER TABLE billing_ledger DROP CONSTRAINT ck_billing_ledger_method;
ALTER TABLE billing_ledger ADD CONSTRAINT ck_billing_ledger_method
    CHECK (method IN ('SSLCOMMERZ', 'BANK_TRANSFER', 'BKASH', 'NAGAD'));

-- The TrxID the owner says the wallet gave them, and when they said so.
ALTER TABLE invoices ADD COLUMN trx_id text;
ALTER TABLE invoices ADD COLUMN trx_id_at timestamptz;
ALTER TABLE invoices ADD CONSTRAINT ck_invoices_trx_id CHECK ((trx_id IS NULL) = (trx_id_at IS NULL));

-- One payment pays one invoice: a TrxID already given for another invoice is refused.
CREATE UNIQUE INDEX ux_invoices_trx_id ON invoices (pay_by, trx_id) WHERE trx_id IS NOT NULL;
