/* Pricing page: reads the fee table from the database and runs the fee estimator */
(async () => {
  const fees = await api("/api/fees");
  const f = (k) => fees[k].amount;
  document.getElementById("fee-cards").innerHTML = `
    <div class="card"><h3>Registration</h3>${formatMoney(f("registration_fee"))}<br>plus ${formatMoney(f("per_product_fee"))} per product</div>
    <div class="card"><h3>Renewal</h3>${formatMoney(f("renewal_fee"))}<br>plus ${formatMoney(f("renewal_per_product_fee"))} per product</div>
    <div class="card"><h3>Audit</h3>${formatMoney(f("audit_fee"))} per auditor<br>plus travel, stay and other expenses</div>
    <div class="card"><h3>GST</h3>${f("gst_percent")}% on all fees</div>`;

  const out = document.getElementById("estimate");
  const calc = () => {
    const renewal = document.querySelector('input[name="mode"]:checked').value === "renewal";
    const products = Math.max(1, Number(document.getElementById("products").value) || 1);
    const auditors = Math.max(1, Number(document.getElementById("auditors").value) || 1);
    const base = renewal ? f("renewal_fee") : f("registration_fee");
    const perProduct = renewal ? f("renewal_per_product_fee") : f("per_product_fee");
    const subtotal = base + perProduct * products + f("audit_fee") * auditors;
    const gst = subtotal * f("gst_percent") / 100;
    out.innerHTML = `Subtotal ${formatMoney(subtotal)} + GST ${formatMoney(gst)} = <strong>${formatMoney(subtotal + gst)}</strong><br><small>Travel, stay and other expenses for the auditors are extra.</small>`;
  };
  document.querySelectorAll("#estimator input").forEach((el) => el.addEventListener("input", calc));
  calc();
})();
