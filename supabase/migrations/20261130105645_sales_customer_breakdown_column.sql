SET LOCAL lock_timeout='3s';
ALTER TABLE public.tally_sales_vreg_snapshot ADD COLUMN customer_breakdown jsonb;
COMMENT ON COLUMN public.tally_sales_vreg_snapshot.customer_breakdown IS 'Customer-wise signed actual and billed quantities and billed amounts, reconciled at existing date/godown/item grain. NULL denotes unavailable attribution.';
ALTER TABLE public.tally_sales_vreg_snapshot ADD CONSTRAINT tally_sales_customer_breakdown_shape CHECK (customer_breakdown IS NULL OR jsonb_typeof(customer_breakdown)='array') NOT VALID;
