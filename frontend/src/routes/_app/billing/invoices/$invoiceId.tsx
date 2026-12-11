import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@/api/business";
import { InvoicePage } from "@/features/billing/InvoicePage";
import { loadPageTexts } from "@/i18n/pages";

export const Route = createFileRoute("/_app/billing/invoices/$invoiceId")({
  beforeLoad: ({ context }) => requirePermission(context.business, "SETTINGS"),
  // How to Send Money to bKash or Nagad.
  loader: () => loadPageTexts("pay"),
  component: InvoicePage,
});
