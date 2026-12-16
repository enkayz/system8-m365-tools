"use strict";
(() => {
  const data = JSON.parse(document.getElementById("catalogue-data").textContent);
  const search = document.getElementById("search");
  const category = document.getElementById("category");
  const status = document.getElementById("status");
  const access = document.getElementById("access");
  const count = document.getElementById("result-count");
  const empty = document.getElementById("empty");
  const cards = new Map(Array.from(document.querySelectorAll(".catalogue-card"), el => [el.dataset.id, el]));
  const index = data.records.map(record => ({record, text: [record.name,record.id,record.category,record.group,record.purpose,record.version,record.command || "",record.status,record.status_detail,record.access].join(" ").toLowerCase()}));
  function render() {
    const needle = search.value.trim().toLowerCase();
    let matches = 0;
    for (const {record, text} of index) {
      const show = (!needle || text.includes(needle)) && (!category.value || record.group === category.value) && (!status.value || record.status === status.value) && (!access.value || record.access === access.value);
      cards.get(record.id).hidden = !show;
      if (show) matches += 1;
    }
    count.textContent = matches === data.records.length ? `Showing all ${matches} records` : `Showing ${matches} of ${data.records.length} records`;
    empty.hidden = matches !== 0;
  }
  function clear() { search.value = ""; category.value = ""; status.value = ""; access.value = ""; render(); search.focus(); }
  document.getElementById("filters").addEventListener("submit", event => event.preventDefault());
  search.addEventListener("input", render);
  category.addEventListener("change", render);
  status.addEventListener("change", render);
  access.addEventListener("change", render);
  document.getElementById("clear").addEventListener("click", clear);
  document.getElementById("empty-clear").addEventListener("click", clear);
  render();
  // Operational freshness is separate from the versioned content snapshot.
  // Only this exact same-origin public metadata file is requested.
  const refreshStatus = document.getElementById("catalogue-refresh-status");
  const checkedTime = document.getElementById("catalogue-last-checked");
  if (refreshStatus && checkedTime && typeof fetch === "function") {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    fetch("./refresh.json", {credentials:"omit", cache:"no-store", redirect:"error", signal:controller.signal})
      .then(response => { if (!response.ok) throw new Error("Unavailable"); return response.json(); })
      .then(health => {
        const states = new Set(["healthy","partial","stale","failed"]);
        if (health.schema !== 1 || !states.has(health.state) || typeof health.detail !== "string" || health.detail.length > 300) throw new Error("Invalid status");
        const checked = new Date(health.last_checked_at);
        if (!Number.isFinite(checked.valueOf())) throw new Error("Invalid check time");
        const stale = Date.now() - checked.valueOf() > 45 * 60 * 1000;
        refreshStatus.textContent = stale ? "Automatic refresh is overdue. Showing the last published catalogue." : health.detail;
        checkedTime.dateTime = checked.toISOString();
        checkedTime.textContent = new Intl.DateTimeFormat("en-AU", {timeZone:"Australia/Perth",dateStyle:"medium",timeStyle:"short"}).format(checked) + " Perth";
        const changedTime = document.getElementById("catalogue-last-changed");
        const changed = new Date(health.last_changed_at);
        if (changedTime && health.last_changed_at && Number.isFinite(changed.valueOf())) {
          changedTime.dateTime = changed.toISOString();
          changedTime.textContent = new Intl.DateTimeFormat("en-AU", {timeZone:"Australia/Perth",dateStyle:"medium",timeStyle:"short"}).format(changed) + " Perth";
        }
      })
      .catch(() => { refreshStatus.textContent = "Automatic refresh status unavailable. Showing the last published catalogue."; })
      .finally(() => clearTimeout(timeout));
  }
})();
