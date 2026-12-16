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
})();
